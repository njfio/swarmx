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
                .timeout(Duration::from_secs(300))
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
    stream: bool,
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

// Non-streaming response types (kept for reference and tests)
#[allow(dead_code)]
#[derive(Debug, Deserialize)]
struct ClaudeResponse {
    content: Vec<ContentBlock>,
    stop_reason: String,
    usage: Usage,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum ContentBlock {
    #[serde(rename = "text")]
    Text { text: String },
    #[serde(rename = "tool_use")]
    ToolUse {
        id: String,
        name: String,
        input: serde_json::Value,
    },
}

#[allow(dead_code)]
#[derive(Debug, Deserialize, Default)]
struct Usage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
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
            let sys_parts: Vec<&str> = messages
                .iter()
                .filter(|m| matches!(m.role, Role::System))
                .map(|m| m.content.as_str())
                .collect();
            if sys_parts.is_empty() {
                None
            } else {
                Some(vec![SystemBlock {
                    block_type: "text".into(),
                    text: sys_parts.join("\n\n"),
                    cache_control: Some(CacheControl {
                        control_type: "ephemeral".into(),
                    }),
                }])
            }
        };

        let claude_messages: Vec<ClaudeMessage> = messages
            .iter()
            .filter(|m| !matches!(m.role, Role::System))
            .flat_map(|m| {
                let role: String = match m.role {
                    Role::User | Role::System => "user".into(),
                    Role::Assistant => "assistant".into(),
                };

                // User message with tool_results → tool_result content blocks
                if !m.tool_results.is_empty() {
                    let blocks: Vec<serde_json::Value> = m
                        .tool_results
                        .iter()
                        .map(|tr| {
                            serde_json::json!({
                                "type": "tool_result",
                                "tool_use_id": tr.tool_use_id,
                                "content": tr.content,
                                "is_error": tr.is_error,
                            })
                        })
                        .collect();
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
            })
            .collect();

        let claude_tools: Vec<ClaudeTool> = tools
            .iter()
            .enumerate()
            .map(|(i, t)| ClaudeTool {
                name: t.name.clone(),
                description: t.description.clone(),
                input_schema: t.input_schema.clone(),
                cache_control: if i == tools.len() - 1 {
                    Some(CacheControl {
                        control_type: "ephemeral".into(),
                    })
                } else {
                    None
                },
            })
            .collect();

        let request = ClaudeRequest {
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            system: system_blocks,
            messages: claude_messages,
            tools: claude_tools,
            stream: true,
        };

        debug!(model = %config.model, "calling Claude API (streaming)");

        let retry_config = RetryConfig {
            max_retries: 3,
            initial_backoff: Duration::from_secs(1),
            max_backoff: Duration::from_secs(60),
            backoff_multiplier: 2.0,
        };

        let request_json = serde_json::to_vec(&request)?;

        // Get raw response for streaming — retry on 429/529
        let response = with_retry(&retry_config, || {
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
                    let retry_after = resp
                        .headers()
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

                Ok(resp)
            }
        })
        .await?;

        // Parse SSE stream from response body
        let stream = async_stream::stream! {
            use futures::StreamExt;

            let mut byte_stream = response.bytes_stream();
            let mut buffer = String::new();
            let mut input_tokens = 0u64;
            let mut output_tokens = 0u64;
            let mut stop_reason = StopReason::EndTurn;

            // Accumulator for tool_use blocks being streamed
            let mut current_tool_id = String::new();
            let mut current_tool_name = String::new();
            let mut current_tool_input_json = String::new();

            while let Some(chunk_result) = byte_stream.next().await {
                let chunk = match chunk_result {
                    Ok(bytes) => match String::from_utf8(bytes.to_vec()) {
                        Ok(s) => s,
                        Err(_) => continue,
                    },
                    Err(e) => {
                        yield ChatEvent::Error(format!("stream read error: {}", e));
                        break;
                    }
                };

                buffer.push_str(&chunk);

                // Process complete SSE events (terminated by double newline)
                while let Some(event_end) = buffer.find("\n\n") {
                    let event_block = buffer[..event_end].to_string();
                    buffer = buffer[event_end + 2..].to_string();

                    // Parse SSE: extract event type and data
                    let mut event_type = String::new();
                    let mut data = String::new();

                    for line in event_block.lines() {
                        if let Some(et) = line.strip_prefix("event: ") {
                            event_type = et.to_string();
                        } else if let Some(d) = line.strip_prefix("data: ") {
                            data = d.to_string();
                        }
                    }

                    if data.is_empty() {
                        continue;
                    }

                    let parsed: serde_json::Value = match serde_json::from_str(&data) {
                        Ok(v) => v,
                        Err(_) => continue,
                    };

                    match event_type.as_str() {
                        "message_start" => {
                            // Extract usage from message_start.message.usage
                            if let Some(usage) = parsed.get("message").and_then(|m| m.get("usage")) {
                                input_tokens = usage.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                                if let Some(created) = usage.get("cache_creation_input_tokens").and_then(|v| v.as_u64()) {
                                    debug!(cache_creation_tokens = created, "prompt cache: new cache entry created");
                                }
                                if let Some(read) = usage.get("cache_read_input_tokens").and_then(|v| v.as_u64()) {
                                    debug!(cache_read_tokens = read, "prompt cache: cache hit");
                                }
                            }
                        }
                        "content_block_start" => {
                            // content_block_start can start a text or tool_use block
                            if let Some(cb) = parsed.get("content_block") {
                                let block_type = cb.get("type").and_then(|v| v.as_str()).unwrap_or("");
                                if block_type == "tool_use" {
                                    current_tool_id = cb.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                    current_tool_name = cb.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                    current_tool_input_json.clear();
                                }
                            }
                        }
                        "content_block_delta" => {
                            if let Some(delta) = parsed.get("delta") {
                                let delta_type = delta.get("type").and_then(|v| v.as_str()).unwrap_or("");
                                match delta_type {
                                    "text_delta" => {
                                        if let Some(text) = delta.get("text").and_then(|v| v.as_str()) {
                                            yield ChatEvent::TextDelta(text.to_string());
                                        }
                                    }
                                    "input_json_delta" => {
                                        if let Some(partial) = delta.get("partial_json").and_then(|v| v.as_str()) {
                                            current_tool_input_json.push_str(partial);
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                        "content_block_stop" => {
                            // If we were accumulating a tool_use, emit it
                            if !current_tool_id.is_empty() {
                                let input: serde_json::Value = serde_json::from_str(&current_tool_input_json)
                                    .unwrap_or(serde_json::Value::Object(Default::default()));
                                yield ChatEvent::ToolUse(ToolCall {
                                    id: std::mem::take(&mut current_tool_id),
                                    name: std::mem::take(&mut current_tool_name),
                                    input,
                                });
                                current_tool_input_json.clear();
                            }
                        }
                        "message_delta" => {
                            // Extract stop_reason and output token usage
                            if let Some(delta) = parsed.get("delta") {
                                if let Some(sr) = delta.get("stop_reason").and_then(|v| v.as_str()) {
                                    stop_reason = match sr {
                                        "end_turn" => StopReason::EndTurn,
                                        "tool_use" => StopReason::ToolUse,
                                        "max_tokens" => StopReason::MaxTokens,
                                        _ => StopReason::EndTurn,
                                    };
                                }
                            }
                            if let Some(usage) = parsed.get("usage") {
                                output_tokens = usage.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(output_tokens);
                            }
                        }
                        "message_stop" => {
                            // Stream is done
                        }
                        "error" => {
                            let err_msg = parsed.get("error")
                                .and_then(|e| e.get("message"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("unknown streaming error");
                            yield ChatEvent::Error(err_msg.to_string());
                        }
                        "ping" => {
                            // Keep-alive, ignore
                        }
                        _ => {}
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
            cache_control: Some(CacheControl {
                control_type: "ephemeral".into(),
            }),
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
                cache_control: Some(CacheControl {
                    control_type: "ephemeral".into(),
                }),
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
        let claude_messages: Vec<ClaudeMessage> = messages
            .iter()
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
            })
            .collect();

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
        let claude_messages: Vec<ClaudeMessage> = messages
            .iter()
            .filter(|m| !matches!(m.role, Role::System))
            .flat_map(|m| {
                let role: String = match m.role {
                    Role::User | Role::System => "user".into(),
                    Role::Assistant => "assistant".into(),
                };
                if !m.tool_results.is_empty() {
                    let blocks: Vec<serde_json::Value> = m
                        .tool_results
                        .iter()
                        .map(|tr| {
                            serde_json::json!({
                                "type": "tool_result",
                                "tool_use_id": tr.tool_use_id,
                                "content": tr.content,
                                "is_error": tr.is_error,
                            })
                        })
                        .collect();
                    return vec![ClaudeMessage {
                        role,
                        content: serde_json::Value::Array(blocks),
                    }];
                }
                vec![ClaudeMessage {
                    role,
                    content: serde_json::Value::String(m.content.clone()),
                }]
            })
            .collect();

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

    #[test]
    fn request_includes_stream_flag() {
        let request = ClaudeRequest {
            model: "claude-sonnet-4-20250514".into(),
            max_tokens: 4096,
            temperature: None,
            system: None,
            messages: vec![],
            tools: vec![],
            stream: true,
        };
        let json = serde_json::to_value(&request).unwrap();
        assert_eq!(json["stream"], true);
    }
}
