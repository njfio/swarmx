use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use crate::provider::*;

pub struct OpenRouterProvider {
    client: Client,
    api_key: String,
}

impl OpenRouterProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: Client::builder()
                .timeout(Duration::from_secs(120))
                .build()
                .expect("failed to build HTTP client"),
            api_key,
        }
    }

    pub fn from_env(env_var: &str) -> anyhow::Result<Self> {
        let key = std::env::var(env_var)
            .map_err(|_| anyhow::anyhow!("environment variable {} not set", env_var))?;
        Ok(Self::new(key))
    }
}

// OpenAI-compatible request/response types for OpenRouter

#[derive(Debug, Serialize)]
struct OpenRouterRequest {
    model: String,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    messages: Vec<OaiMessage>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tools: Vec<OaiTool>,
    /// Request token usage data in the response.
    include: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct OaiMessage {
    role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    content: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_calls: Option<Vec<OaiToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_call_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct OaiToolCall {
    id: String,
    #[serde(rename = "type")]
    call_type: String,
    function: OaiFunction,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct OaiFunction {
    name: String,
    arguments: String,
}

#[derive(Debug, Serialize)]
struct OaiTool {
    #[serde(rename = "type")]
    tool_type: String,
    function: OaiToolDef,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<OaiCacheControl>,
}

#[derive(Debug, Serialize)]
struct OaiToolDef {
    name: String,
    description: String,
    parameters: serde_json::Value,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct OaiCacheControl {
    #[serde(rename = "type")]
    control_type: String,
}

#[derive(Debug, Deserialize)]
struct OpenRouterResponse {
    #[serde(default)]
    choices: Option<Vec<Choice>>,
    usage: Option<OaiUsage>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    message: ChoiceMessage,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChoiceMessage {
    content: Option<String>,
    tool_calls: Option<Vec<OaiToolCall>>,
}

#[derive(Debug, Deserialize)]
struct OaiUsage {
    prompt_tokens: u64,
    completion_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_input_tokens: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct OpenRouterError {
    error: OaiErrorDetail,
}

#[derive(Debug, Deserialize)]
struct OaiErrorDetail {
    message: String,
}

#[async_trait]
impl LlmProvider for OpenRouterProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        let oai_messages: Vec<OaiMessage> = messages
            .iter()
            .flat_map(|m| {
                let mut msgs = Vec::new();

                // Main message
                let role = match m.role {
                    Role::System => "system",
                    Role::User => "user",
                    Role::Assistant => "assistant",
                };

                // If this message has tool_results, emit them as separate tool-role messages
                if !m.tool_results.is_empty() {
                    for tr in &m.tool_results {
                        msgs.push(OaiMessage {
                            role: "tool".into(),
                            content: Some(serde_json::Value::String(tr.content.clone())),
                            tool_calls: None,
                            tool_call_id: Some(tr.tool_use_id.clone()),
                        });
                    }
                    return msgs;
                }

                // If this message has tool_calls (assistant requesting tools)
                if !m.tool_calls.is_empty() {
                    let tc: Vec<OaiToolCall> = m
                        .tool_calls
                        .iter()
                        .map(|c| OaiToolCall {
                            id: c.id.clone(),
                            call_type: "function".into(),
                            function: OaiFunction {
                                name: c.name.clone(),
                                arguments: serde_json::to_string(&c.input).unwrap_or_default(),
                            },
                        })
                        .collect();

                    msgs.push(OaiMessage {
                        role: role.into(),
                        content: if m.content.is_empty() {
                            None
                        } else {
                            Some(serde_json::Value::String(m.content.clone()))
                        },
                        tool_calls: Some(tc),
                        tool_call_id: None,
                    });
                    return msgs;
                }

                // Plain text message
                let content_value = if matches!(m.role, Role::System) {
                    // System messages use content-blocks format for cache_control passthrough
                    serde_json::json!([{
                        "type": "text",
                        "text": m.content.clone(),
                        "cache_control": {"type": "ephemeral"}
                    }])
                } else {
                    serde_json::Value::String(m.content.clone())
                };

                msgs.push(OaiMessage {
                    role: role.into(),
                    content: Some(content_value),
                    tool_calls: None,
                    tool_call_id: None,
                });

                msgs
            })
            .collect();

        let oai_tools: Vec<OaiTool> = tools
            .iter()
            .enumerate()
            .map(|(i, t)| OaiTool {
                tool_type: "function".into(),
                function: OaiToolDef {
                    name: t.name.clone(),
                    description: t.description.clone(),
                    parameters: t.input_schema.clone(),
                },
                cache_control: if i == tools.len() - 1 {
                    Some(OaiCacheControl {
                        control_type: "ephemeral".into(),
                    })
                } else {
                    None
                },
            })
            .collect();

        let request = OpenRouterRequest {
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            messages: oai_messages,
            tools: oai_tools,
            include: vec!["usage".into()],
        };

        debug!(model = %config.model, "calling OpenRouter API");

        // Retry loop: if the response is missing the `choices` field, retry
        // the request once before returning an error.
        let mut last_error: Option<anyhow::Error> = None;
        let (response, choice) = loop {
            let resp = self
                .client
                .post("https://openrouter.ai/api/v1/chat/completions")
                .header("Authorization", format!("Bearer {}", self.api_key))
                .header("HTTP-Referer", "https://github.com/swarmx")
                .header("X-Title", "SwarmX")
                .header("Content-Type", "application/json")
                .json(&request)
                .send()
                .await?;

            if !resp.status().is_success() {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                // Try to extract a cleaner error message
                if let Ok(err) = serde_json::from_str::<OpenRouterError>(&body) {
                    anyhow::bail!("OpenRouter API error {}: {}", status, err.error.message);
                }
                anyhow::bail!("OpenRouter API error {}: {}", status, body);
            }

            let body_bytes = resp
                .bytes()
                .await
                .map_err(|e| anyhow::anyhow!("Failed to read OpenRouter response body: {}", e))?;
            let body_text = String::from_utf8_lossy(&body_bytes);
            let parsed: OpenRouterResponse = serde_json::from_str(&body_text).map_err(|e| {
                let preview = if body_text.len() > 500 {
                    format!("{}...(truncated)", &body_text[..500])
                } else {
                    body_text.to_string()
                };
                anyhow::anyhow!(
                    "Failed to parse OpenRouter response: {}. Body: {}",
                    e,
                    preview
                )
            })?;

            if let Some(choices) = parsed.choices {
                if let Some(first_choice) = choices.into_iter().next() {
                    break (parsed.usage, first_choice);
                }
            }

            // choices field was missing or empty
            if last_error.is_some() {
                // Second attempt also failed — return the original error
                anyhow::bail!(
                    "Failed to parse OpenRouter response: missing field `choices` (persisted after retry)"
                );
            }
            warn!("OpenRouter response missing choices, retrying...");
            last_error = Some(anyhow::anyhow!(
                "Failed to parse OpenRouter response: missing field `choices`"
            ));
        };

        let finish_reason = choice.finish_reason.unwrap_or_default();
        let stop_reason = match finish_reason.as_str() {
            "stop" => StopReason::EndTurn,
            "tool_calls" => StopReason::ToolUse,
            "length" => StopReason::MaxTokens,
            _ => StopReason::EndTurn,
        };

        let usage = response.unwrap_or(OaiUsage {
            prompt_tokens: 0,
            completion_tokens: 0,
            cache_creation_input_tokens: None,
            cache_read_input_tokens: None,
        });
        let input_tokens = usage.prompt_tokens;
        if let Some(created) = usage.cache_creation_input_tokens {
            debug!(
                cache_creation_tokens = created,
                "prompt cache: new cache entry created"
            );
        }
        if let Some(read) = usage.cache_read_input_tokens {
            debug!(cache_read_tokens = read, "prompt cache: cache hit");
        }
        let output_tokens = usage.completion_tokens;

        let content = choice.message.content;
        let tool_calls = choice.message.tool_calls;

        let stream = async_stream::stream! {
            if let Some(text) = content {
                if !text.is_empty() {
                    yield ChatEvent::TextDelta(text);
                }
            }
            if let Some(calls) = tool_calls {
                for tc in calls {
                    let input: serde_json::Value = serde_json::from_str(&tc.function.arguments)
                        .unwrap_or(serde_json::Value::Object(serde_json::Map::new()));
                    yield ChatEvent::ToolUse(ToolCall {
                        id: tc.id,
                        name: tc.function.name,
                        input,
                    });
                }
            }
            yield ChatEvent::Done {
                stop_reason,
                input_tokens,
                output_tokens,
            };
        };

        Ok(Box::pin(stream))
    }

    fn name(&self) -> &str {
        "openrouter"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_message_content_blocks_with_cache_control() {
        let content = serde_json::json!([{
            "type": "text",
            "text": "You are a backend agent.",
            "cache_control": {"type": "ephemeral"}
        }]);
        let msg = OaiMessage {
            role: "system".into(),
            content: Some(content.clone()),
            tool_calls: None,
            tool_call_id: None,
        };
        let json = serde_json::to_value(&msg).unwrap();
        let arr = json["content"].as_array().unwrap();
        assert_eq!(arr[0]["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn cache_control_on_last_tool() {
        let tool = OaiTool {
            tool_type: "function".into(),
            function: OaiToolDef {
                name: "write_file".into(),
                description: "Write a file".into(),
                parameters: serde_json::json!({}),
            },
            cache_control: Some(OaiCacheControl {
                control_type: "ephemeral".into(),
            }),
        };
        let json = serde_json::to_value(&tool).unwrap();
        assert_eq!(json["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn non_system_messages_plain_string() {
        let msg = OaiMessage {
            role: "user".into(),
            content: Some(serde_json::Value::String("hello".into())),
            tool_calls: None,
            tool_call_id: None,
        };
        let json = serde_json::to_value(&msg).unwrap();
        assert_eq!(json["content"], "hello");
    }

    #[test]
    fn usage_with_cache_fields() {
        let json = r#"{"prompt_tokens": 100, "completion_tokens": 50, "cache_creation_input_tokens": 200, "cache_read_input_tokens": 300}"#;
        let usage: OaiUsage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.prompt_tokens, 100);
        assert_eq!(usage.cache_creation_input_tokens.unwrap(), 200);
    }

    #[test]
    fn usage_without_cache_fields() {
        let json = r#"{"prompt_tokens": 100, "completion_tokens": 50}"#;
        let usage: OaiUsage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.prompt_tokens, 100);
        assert!(usage.cache_creation_input_tokens.is_none());
    }
}
