use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use crate::provider::*;
use crate::resilience::{with_retry, RetryConfig};

pub struct ClaudeProvider {
    client: Client,
    api_key: String,
}

impl ClaudeProvider {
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

// Claude API request/response types
#[derive(Debug, Serialize)]
struct ClaudeRequest {
    model: String,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<Vec<SystemBlock>>,
    messages: Vec<ClaudeMessage>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tools: Vec<ClaudeTool>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ClaudeMessage {
    role: String,
    content: serde_json::Value,
}

#[derive(Debug, Serialize)]
struct ClaudeTool {
    name: String,
    description: String,
    input_schema: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<CacheControl>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct CacheControl {
    #[serde(rename = "type")]
    control_type: String,
}

#[derive(Debug, Serialize, Clone)]
struct SystemBlock {
    #[serde(rename = "type")]
    block_type: String,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<CacheControl>,
}

#[derive(Debug, Deserialize)]
struct ClaudeResponse {
    content: Vec<ContentBlock>,
    stop_reason: String,
    usage: Usage,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum ContentBlock {
    #[serde(rename = "text")]
    Text { text: String },
    #[serde(rename = "tool_use")]
    ToolUse { id: String, name: String, input: serde_json::Value },
}

#[derive(Debug, Deserialize)]
struct Usage {
    input_tokens: u64,
    output_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_input_tokens: Option<u64>,
}

#[async_trait]
impl LlmProvider for ClaudeProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        // Extract system messages into the top-level system parameter
        let system_blocks: Option<Vec<SystemBlock>> = {
            let sys_parts: Vec<&str> = messages.iter()
                .filter(|m| matches!(m.role, Role::System))
                .map(|m| m.content.as_str())
                .collect();
            if sys_parts.is_empty() {
                None
            } else {
                Some(vec![SystemBlock {
                    block_type: "text".into(),
                    text: sys_parts.join("\n\n"),
                    cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
                }])
            }
        };

        let claude_messages: Vec<ClaudeMessage> = messages.iter()
            .filter(|m| !matches!(m.role, Role::System))
            .flat_map(|m| {
                let role: String = match m.role {
                    Role::User | Role::System => "user".into(),
                    Role::Assistant => "assistant".into(),
                };

                // User message with tool_results → tool_result content blocks
                if !m.tool_results.is_empty() {
                    let blocks: Vec<serde_json::Value> = m.tool_results.iter().map(|tr| {
                        serde_json::json!({
                            "type": "tool_result",
                            "tool_use_id": tr.tool_use_id,
                            "content": tr.content,
                            "is_error": tr.is_error,
                        })
                    }).collect();
                    return vec![ClaudeMessage {
                        role,
                        content: serde_json::Value::Array(blocks),
                    }];
                }

                // Assistant message with tool_calls → content blocks with tool_use
                if !m.tool_calls.is_empty() {
                    let mut blocks: Vec<serde_json::Value> = Vec::new();
                    if !m.content.is_empty() {
                        blocks.push(serde_json::json!({"type": "text", "text": m.content}));
                    }
                    for tc in &m.tool_calls {
                        blocks.push(serde_json::json!({
                            "type": "tool_use",
                            "id": tc.id,
                            "name": tc.name,
                            "input": tc.input,
                        }));
                    }
                    return vec![ClaudeMessage {
                        role,
                        content: serde_json::Value::Array(blocks),
                    }];
                }

                // Plain text message
                vec![ClaudeMessage {
                    role,
                    content: serde_json::Value::String(m.content.clone()),
                }]
            }).collect();

        let claude_tools: Vec<ClaudeTool> = tools.iter().enumerate().map(|(i, t)| {
            ClaudeTool {
                name: t.name.clone(),
                description: t.description.clone(),
                input_schema: t.input_schema.clone(),
                cache_control: if i == tools.len() - 1 {
                    Some(CacheControl { control_type: "ephemeral".into() })
                } else {
                    None
                },
            }
        }).collect();

        let request = ClaudeRequest {
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            system: system_blocks,
            messages: claude_messages,
            tools: claude_tools,
        };

        debug!(model = %config.model, "calling Claude API");

        let retry_config = RetryConfig {
            max_retries: 3,
            initial_backoff: Duration::from_secs(1),
            max_backoff: Duration::from_secs(60),
            backoff_multiplier: 2.0,
        };

        let request_json = serde_json::to_vec(&request)?;
        let response: ClaudeResponse = with_retry(&retry_config, || {
            let body = request_json.clone();
            let client = self.client.clone();
            let api_key = self.api_key.clone();
            async move {
                let resp = client
                    .post("https://api.anthropic.com/v1/messages")
                    .header("x-api-key", &api_key)
                    .header("anthropic-version", "2024-10-22")
                    .header("content-type", "application/json")
                    .body(body)
                    .send()
                    .await?;

                let status = resp.status();
                if status.as_u16() == 429 || status.as_u16() == 529 {
                    let retry_after = resp.headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.parse::<f64>().ok())
                        .unwrap_or(1.0);
                    let body = resp.text().await.unwrap_or_default();
                    warn!(status = %status, "retryable Claude API error: {}", body);
                    anyhow::bail!("retry_after:{}", retry_after);
                }

                if !status.is_success() {
                    let body = resp.text().await.unwrap_or_default();
                    anyhow::bail!("Claude API error {}: {}", status, body);
                }

                resp.json::<ClaudeResponse>().await.map_err(Into::into)
            }
        }).await?;

        let stop_reason = match response.stop_reason.as_str() {
            "end_turn" => StopReason::EndTurn,
            "tool_use" => StopReason::ToolUse,
            "max_tokens" => StopReason::MaxTokens,
            _ => StopReason::EndTurn,
        };

        let input_tokens = response.usage.input_tokens;
        let output_tokens = response.usage.output_tokens;

        if let Some(created) = response.usage.cache_creation_input_tokens {
            debug!(cache_creation_tokens = created, "prompt cache: new cache entry created");
        }
        if let Some(read) = response.usage.cache_read_input_tokens {
            debug!(cache_read_tokens = read, "prompt cache: cache hit");
        }

        let stream = async_stream::stream! {
            for block in response.content {
                match block {
                    ContentBlock::Text { text } => {
                        yield ChatEvent::TextDelta(text);
                    }
                    ContentBlock::ToolUse { id, name, input } => {
                        yield ChatEvent::ToolUse(ToolCall { id, name, input });
                    }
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
        "claude"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_control_in_system_block() {
        let system = vec![SystemBlock {
            block_type: "text".into(),
            text: "You are a backend agent.".into(),
            cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
        }];
        let json = serde_json::to_value(&system).unwrap();
        let arr = json.as_array().unwrap();
        assert_eq!(arr.len(), 1);
        let block = &arr[0];
        assert_eq!(block["type"], "text");
        assert!(block["cache_control"].is_object());
        assert_eq!(block["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn cache_control_on_last_tool_only() {
        let tools = vec![
            ClaudeTool {
                name: "read_file".into(),
                description: "Read a file".into(),
                input_schema: serde_json::json!({}),
                cache_control: None,
            },
            ClaudeTool {
                name: "write_file".into(),
                description: "Write a file".into(),
                input_schema: serde_json::json!({}),
                cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
            },
        ];
        let json = serde_json::to_value(&tools).unwrap();
        let arr = json.as_array().unwrap();
        assert!(arr[0]["cache_control"].is_null());
        assert_eq!(arr[1]["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn empty_tools_no_cache_control() {
        let tools: Vec<ClaudeTool> = vec![];
        let json = serde_json::to_value(&tools).unwrap();
        assert!(json.as_array().unwrap().is_empty());
    }

    #[test]
    fn usage_with_cache_fields() {
        let json = r#"{"input_tokens": 100, "output_tokens": 50, "cache_creation_input_tokens": 200, "cache_read_input_tokens": 300}"#;
        let usage: Usage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.input_tokens, 100);
        assert_eq!(usage.cache_creation_input_tokens.unwrap(), 200);
        assert_eq!(usage.cache_read_input_tokens.unwrap(), 300);
    }

    #[test]
    fn usage_without_cache_fields() {
        let json = r#"{"input_tokens": 100, "output_tokens": 50}"#;
        let usage: Usage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.input_tokens, 100);
        assert!(usage.cache_creation_input_tokens.is_none());
        assert!(usage.cache_read_input_tokens.is_none());
    }

    #[test]
    fn tool_use_message_serialization() {
        use crate::provider::{ChatMessage, Role, ToolCall};
        // Assistant message with tool_calls should produce content blocks
        let msg = ChatMessage {
            role: Role::Assistant,
            content: "Let me read that file.".into(),
            tool_calls: vec![ToolCall {
                id: "tc_1".into(),
                name: "read_file".into(),
                input: serde_json::json!({"path": "src/main.rs"}),
            }],
            tool_results: vec![],
        };
        let messages = vec![msg];
        let claude_messages: Vec<ClaudeMessage> = messages.iter()
            .filter(|m| !matches!(m.role, Role::System))
            .flat_map(|m| {
                let role: String = match m.role {
                    Role::User | Role::System => "user".into(),
                    Role::Assistant => "assistant".into(),
                };
                if !m.tool_calls.is_empty() {
                    let mut blocks: Vec<serde_json::Value> = Vec::new();
                    if !m.content.is_empty() {
                        blocks.push(serde_json::json!({"type": "text", "text": m.content}));
                    }
                    for tc in &m.tool_calls {
                        blocks.push(serde_json::json!({
                            "type": "tool_use",
                            "id": tc.id,
                            "name": tc.name,
                            "input": tc.input,
                        }));
                    }
                    return vec![ClaudeMessage {
                        role,
                        content: serde_json::Value::Array(blocks),
                    }];
                }
                vec![ClaudeMessage {
                    role,
                    content: serde_json::Value::String(m.content.clone()),
                }]
            }).collect();

        assert_eq!(claude_messages.len(), 1);
        let cm = &claude_messages[0];
        assert_eq!(cm.role, "assistant");
        let blocks = cm.content.as_array().unwrap();
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0]["type"], "text");
        assert_eq!(blocks[0]["text"], "Let me read that file.");
        assert_eq!(blocks[1]["type"], "tool_use");
        assert_eq!(blocks[1]["id"], "tc_1");
        assert_eq!(blocks[1]["name"], "read_file");
    }

    #[test]
    fn tool_result_message_serialization() {
        use crate::provider::{ChatMessage, Role, ToolResult};
        // User message with tool_results should produce tool_result content blocks
        let msg = ChatMessage {
            role: Role::User,
            content: String::new(),
            tool_calls: vec![],
            tool_results: vec![ToolResult {
                tool_use_id: "tc_1".into(),
                content: "file contents here".into(),
                is_error: false,
            }],
        };
        let messages = vec![msg];
        let claude_messages: Vec<ClaudeMessage> = messages.iter()
            .filter(|m| !matches!(m.role, Role::System))
            .flat_map(|m| {
                let role: String = match m.role {
                    Role::User | Role::System => "user".into(),
                    Role::Assistant => "assistant".into(),
                };
                if !m.tool_results.is_empty() {
                    let blocks: Vec<serde_json::Value> = m.tool_results.iter().map(|tr| {
                        serde_json::json!({
                            "type": "tool_result",
                            "tool_use_id": tr.tool_use_id,
                            "content": tr.content,
                            "is_error": tr.is_error,
                        })
                    }).collect();
                    return vec![ClaudeMessage {
                        role,
                        content: serde_json::Value::Array(blocks),
                    }];
                }
                vec![ClaudeMessage {
                    role,
                    content: serde_json::Value::String(m.content.clone()),
                }]
            }).collect();

        assert_eq!(claude_messages.len(), 1);
        let cm = &claude_messages[0];
        assert_eq!(cm.role, "user");
        let blocks = cm.content.as_array().unwrap();
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0]["type"], "tool_result");
        assert_eq!(blocks[0]["tool_use_id"], "tc_1");
        assert_eq!(blocks[0]["content"], "file contents here");
        assert_eq!(blocks[0]["is_error"], false);
    }
}
