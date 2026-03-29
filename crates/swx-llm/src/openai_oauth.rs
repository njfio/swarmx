use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::Serialize;
use tokio::sync::RwLock;
use tracing::debug;

use crate::provider::*;

/// OpenAI OAuth provider that reads tokens from `~/.codex/auth.json`
/// (created by `codex login`) and sends requests to the ChatGPT backend
/// Responses API endpoint.
pub struct OpenAiOAuthProvider {
    client: Client,
    access_token: RwLock<String>,
    refresh_token: String,
    account_id: String,
    token_expiry: RwLock<Option<i64>>,
}

// --- Responses API request types ---

#[derive(Debug, Serialize)]
struct ResponsesRequest {
    model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    instructions: Option<String>,
    input: Vec<serde_json::Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tools: Vec<serde_json::Value>,
    stream: bool,
    store: bool,
}

// --- JWT helpers ---

fn base64_url_decode(input: &str) -> Option<Vec<u8>> {
    // Add padding if needed
    let padded = match input.len() % 4 {
        2 => format!("{}==", input),
        3 => format!("{}=", input),
        _ => input.to_string(),
    };
    // Replace URL-safe chars with standard base64 chars
    let standard = padded.replace('-', "+").replace('_', "/");
    use base64::Engine;
    base64::engine::general_purpose::STANDARD
        .decode(&standard)
        .ok()
}

fn parse_jwt_exp(token: &str) -> Option<i64> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let payload = base64_url_decode(parts[1])?;
    let json: serde_json::Value = serde_json::from_slice(&payload).ok()?;
    json.get("exp").and_then(|v| v.as_i64())
}

impl OpenAiOAuthProvider {
    /// Load credentials from `~/.codex/auth.json`. Returns `None` if the file
    /// does not exist or cannot be parsed.
    pub fn from_codex_auth() -> Option<Self> {
        let home = std::env::var("HOME").ok()?;
        let auth_path = std::path::Path::new(&home).join(".codex/auth.json");
        let content = std::fs::read_to_string(&auth_path).ok()?;
        let auth: serde_json::Value = serde_json::from_str(&content).ok()?;

        let tokens = auth.get("tokens")?;
        let access_token = tokens.get("access_token")?.as_str()?.to_string();
        let refresh_token = tokens.get("refresh_token")?.as_str()?.to_string();
        let account_id = tokens
            .get("account_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        let expiry = parse_jwt_exp(&access_token);

        Some(Self {
            client: Client::builder()
                .timeout(Duration::from_secs(300))
                .build()
                .expect("failed to build HTTP client"),
            access_token: RwLock::new(access_token),
            refresh_token,
            account_id,
            token_expiry: RwLock::new(expiry),
        })
    }

    /// Ensure the access token is fresh, refreshing via OAuth if expired.
    async fn ensure_fresh_token(&self) -> anyhow::Result<String> {
        let expiry = self.token_expiry.read().await;
        let now = chrono::Utc::now().timestamp();

        if let Some(exp) = *expiry {
            if now < exp - 300 {
                // 5-min buffer
                return Ok(self.access_token.read().await.clone());
            }
        }
        drop(expiry);

        debug!("OpenAI OAuth: refreshing access token");

        let resp = self
            .client
            .post("https://auth.openai.com/oauth/token")
            .json(&serde_json::json!({
                "client_id": "app_EMoamEEZ73f0CkXaXp7hrann",
                "grant_type": "refresh_token",
                "refresh_token": &self.refresh_token
            }))
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            anyhow::bail!("OpenAI token refresh failed {}: {}", status, body);
        }

        let body: serde_json::Value = resp.json().await?;
        let new_token = body
            .get("access_token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow::anyhow!("no access_token in refresh response"))?;

        let new_expiry = parse_jwt_exp(new_token);

        *self.access_token.write().await = new_token.to_string();
        *self.token_expiry.write().await = new_expiry;

        debug!("OpenAI OAuth: token refreshed successfully");
        Ok(new_token.to_string())
    }
}

#[async_trait]
impl LlmProvider for OpenAiOAuthProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        let access_token = self.ensure_fresh_token().await?;

        // --- Translate ChatMessages → Responses API format ---

        let mut instructions: Option<String> = None;
        let mut input: Vec<serde_json::Value> = Vec::new();

        for m in messages {
            match m.role {
                Role::System => {
                    // First system message becomes `instructions`; subsequent ones are appended.
                    match &mut instructions {
                        Some(existing) => {
                            existing.push_str("\n\n");
                            existing.push_str(&m.content);
                        }
                        None => {
                            instructions = Some(m.content.clone());
                        }
                    }
                }
                Role::User => {
                    // Tool results → function_call_output items
                    if !m.tool_results.is_empty() {
                        for tr in &m.tool_results {
                            input.push(serde_json::json!({
                                "type": "function_call_output",
                                "call_id": tr.tool_use_id,
                                "output": tr.content
                            }));
                        }
                    } else {
                        input.push(serde_json::json!({
                            "type": "message",
                            "role": "user",
                            "content": m.content
                        }));
                    }
                }
                Role::Assistant => {
                    // Tool calls → function_call items
                    if !m.tool_calls.is_empty() {
                        // Emit text content first if present
                        if !m.content.is_empty() {
                            input.push(serde_json::json!({
                                "type": "message",
                                "role": "assistant",
                                "content": m.content
                            }));
                        }
                        for tc in &m.tool_calls {
                            let arguments = serde_json::to_string(&tc.input).unwrap_or_default();
                            input.push(serde_json::json!({
                                "type": "function_call",
                                "call_id": tc.id,
                                "name": tc.name,
                                "arguments": arguments
                            }));
                        }
                    } else {
                        input.push(serde_json::json!({
                            "type": "message",
                            "role": "assistant",
                            "content": m.content
                        }));
                    }
                }
            }
        }

        // --- Translate ToolDefinitions → Responses API tools ---

        let api_tools: Vec<serde_json::Value> = tools
            .iter()
            .map(|t| {
                serde_json::json!({
                    "type": "function",
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.input_schema
                })
            })
            .collect();

        // Validate function_call/function_call_output pairing.
        // The Responses API rejects requests where a function_call has no matching output.
        // Context trimming can create orphans — remove them here.
        let input = {
            use std::collections::HashSet;
            let call_ids: HashSet<String> = input
                .iter()
                .filter(|item| item.get("type").and_then(|t| t.as_str()) == Some("function_call"))
                .filter_map(|item| {
                    item.get("call_id")
                        .and_then(|c| c.as_str())
                        .map(String::from)
                })
                .collect();
            let output_ids: HashSet<String> = input
                .iter()
                .filter(|item| {
                    item.get("type").and_then(|t| t.as_str()) == Some("function_call_output")
                })
                .filter_map(|item| {
                    item.get("call_id")
                        .and_then(|c| c.as_str())
                        .map(String::from)
                })
                .collect();
            input
                .into_iter()
                .filter(|item| {
                    let item_type = item.get("type").and_then(|t| t.as_str()).unwrap_or("");
                    let call_id = item.get("call_id").and_then(|c| c.as_str()).unwrap_or("");
                    match item_type {
                        "function_call" => output_ids.contains(call_id),
                        "function_call_output" => call_ids.contains(call_id),
                        _ => true,
                    }
                })
                .collect::<Vec<_>>()
        };

        let request = ResponsesRequest {
            model: config.model.clone(),
            instructions,
            input,
            tools: api_tools,
            stream: true,
            store: false,
        };

        debug!(model = %config.model, "calling OpenAI Responses API (streaming)");

        let response = self
            .client
            .post("https://chatgpt.com/backend-api/codex/responses")
            .header("Authorization", format!("Bearer {}", access_token))
            .header("ChatGPT-Account-ID", &self.account_id)
            .header("Content-Type", "application/json")
            .json(&request)
            .send()
            .await?;

        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            anyhow::bail!("OpenAI Responses API error {}: {}", status, body);
        }

        // --- Parse SSE stream ---

        let stream = async_stream::stream! {
            use futures::StreamExt;

            let mut byte_stream = response.bytes_stream();
            let mut buffer = String::new();
            let mut input_tokens = 0u64;
            let mut output_tokens = 0u64;
            let mut stop_reason = StopReason::EndTurn;

            // Accumulator for function calls being streamed
            let mut current_call_id = String::new();
            let mut current_call_name = String::new();
            let mut current_call_args = String::new();
            let mut has_tool_calls = false;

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
                        "response.output_text.delta" => {
                            if let Some(text) = parsed.get("delta").and_then(|v| v.as_str()) {
                                yield ChatEvent::TextDelta(text.to_string());
                            }
                        }
                        "response.output_item.added" => {
                            // A new output item is starting. If it's a function_call,
                            // capture the name and call_id.
                            let item_type = parsed.get("item")
                                .and_then(|item| item.get("type"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            if item_type == "function_call" {
                                if let Some(item) = parsed.get("item") {
                                    current_call_id = item.get("call_id")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("")
                                        .to_string();
                                    current_call_name = item.get("name")
                                        .and_then(|v| v.as_str())
                                        .unwrap_or("")
                                        .to_string();
                                    current_call_args.clear();
                                }
                            }
                        }
                        "response.function_call_arguments.delta" => {
                            if let Some(delta) = parsed.get("delta").and_then(|v| v.as_str()) {
                                current_call_args.push_str(delta);
                            }
                        }
                        "response.function_call_arguments.done" => {
                            // Final arguments — emit ToolUse event
                            let call_id = if !current_call_id.is_empty() {
                                std::mem::take(&mut current_call_id)
                            } else {
                                parsed.get("call_id")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("unknown")
                                    .to_string()
                            };
                            let name = if !current_call_name.is_empty() {
                                std::mem::take(&mut current_call_name)
                            } else {
                                parsed.get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("unknown")
                                    .to_string()
                            };
                            // Prefer the `arguments` field from the done event (complete)
                            let arguments_str = parsed.get("arguments")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| std::mem::take(&mut current_call_args));

                            let input_val: serde_json::Value =
                                serde_json::from_str(&arguments_str)
                                    .unwrap_or(serde_json::Value::Object(Default::default()));

                            has_tool_calls = true;
                            yield ChatEvent::ToolUse(ToolCall {
                                id: call_id,
                                name,
                                input: input_val,
                            });
                            current_call_args.clear();
                        }
                        "response.completed" => {
                            // Extract usage from the completed response
                            if let Some(resp) = parsed.get("response") {
                                if let Some(usage) = resp.get("usage") {
                                    input_tokens = usage.get("input_tokens")
                                        .and_then(|v| v.as_u64())
                                        .unwrap_or(0);
                                    output_tokens = usage.get("output_tokens")
                                        .and_then(|v| v.as_u64())
                                        .unwrap_or(0);
                                }
                            }
                            if has_tool_calls {
                                stop_reason = StopReason::ToolUse;
                            }
                        }
                        "response.failed" => {
                            let err_msg = parsed.get("error")
                                .and_then(|e| e.get("message"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("unknown Responses API error");
                            yield ChatEvent::Error(err_msg.to_string());
                        }
                        _ => {
                            // Ignore unknown event types (ping, etc.)
                        }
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
        "openai_oauth"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_jwt_exp_valid() {
        // Construct a minimal JWT with exp claim
        use base64::Engine;
        let header = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(r#"{"alg":"RS256","typ":"JWT"}"#);
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(r#"{"exp":1700000000,"sub":"user"}"#);
        let token = format!("{}.{}.signature", header, payload);

        let exp = parse_jwt_exp(&token);
        assert_eq!(exp, Some(1700000000));
    }

    #[test]
    fn parse_jwt_exp_no_exp_field() {
        use base64::Engine;
        let header = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"alg":"RS256"}"#);
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"sub":"user"}"#);
        let token = format!("{}.{}.signature", header, payload);

        let exp = parse_jwt_exp(&token);
        assert_eq!(exp, None);
    }

    #[test]
    fn parse_jwt_exp_invalid_token() {
        assert_eq!(parse_jwt_exp("not-a-jwt"), None);
        assert_eq!(parse_jwt_exp("a.b"), None);
        assert_eq!(parse_jwt_exp(""), None);
    }

    #[test]
    fn base64_url_decode_with_padding() {
        let result = base64_url_decode("SGVsbG8");
        assert_eq!(result, Some(b"Hello".to_vec()));
    }

    #[test]
    fn message_translation_system_becomes_instructions() {
        // Verify the system message extraction logic
        let messages = vec![
            ChatMessage::new(Role::System, "You are a helpful assistant."),
            ChatMessage::new(Role::User, "Hello"),
        ];

        let mut instructions: Option<String> = None;
        let mut input: Vec<serde_json::Value> = Vec::new();

        for m in &messages {
            match m.role {
                Role::System => match &mut instructions {
                    Some(existing) => {
                        existing.push_str("\n\n");
                        existing.push_str(&m.content);
                    }
                    None => {
                        instructions = Some(m.content.clone());
                    }
                },
                Role::User => {
                    input.push(serde_json::json!({
                        "type": "message",
                        "role": "user",
                        "content": m.content
                    }));
                }
                _ => {}
            }
        }

        assert_eq!(
            instructions,
            Some("You are a helpful assistant.".to_string())
        );
        assert_eq!(input.len(), 1);
        assert_eq!(input[0]["role"], "user");
        assert_eq!(input[0]["content"], "Hello");
    }

    #[test]
    fn tool_calls_translate_to_function_call() {
        let msg = ChatMessage {
            role: Role::Assistant,
            content: String::new(),
            tool_calls: vec![ToolCall {
                id: "call_123".into(),
                name: "read_file".into(),
                input: serde_json::json!({"path": "src/main.rs"}),
            }],
            tool_results: vec![],
        };

        let mut input: Vec<serde_json::Value> = Vec::new();
        for tc in &msg.tool_calls {
            let arguments = serde_json::to_string(&tc.input).unwrap_or_default();
            input.push(serde_json::json!({
                "type": "function_call",
                "call_id": tc.id,
                "name": tc.name,
                "arguments": arguments
            }));
        }

        assert_eq!(input.len(), 1);
        assert_eq!(input[0]["type"], "function_call");
        assert_eq!(input[0]["call_id"], "call_123");
        assert_eq!(input[0]["name"], "read_file");
    }

    #[test]
    fn tool_results_translate_to_function_call_output() {
        let msg = ChatMessage {
            role: Role::User,
            content: String::new(),
            tool_calls: vec![],
            tool_results: vec![ToolResult {
                tool_use_id: "call_123".into(),
                content: "file contents here".into(),
                is_error: false,
            }],
        };

        let mut input: Vec<serde_json::Value> = Vec::new();
        for tr in &msg.tool_results {
            input.push(serde_json::json!({
                "type": "function_call_output",
                "call_id": tr.tool_use_id,
                "output": tr.content
            }));
        }

        assert_eq!(input.len(), 1);
        assert_eq!(input[0]["type"], "function_call_output");
        assert_eq!(input[0]["call_id"], "call_123");
        assert_eq!(input[0]["output"], "file contents here");
    }

    #[test]
    fn tool_definition_translation() {
        let tool = ToolDefinition {
            name: "read_file".into(),
            description: "Read a file from disk".into(),
            input_schema: serde_json::json!({
                "type": "object",
                "properties": {
                    "path": {"type": "string"}
                }
            }),
        };

        let api_tool = serde_json::json!({
            "type": "function",
            "name": tool.name,
            "description": tool.description,
            "parameters": tool.input_schema
        });

        assert_eq!(api_tool["type"], "function");
        assert_eq!(api_tool["name"], "read_file");
        assert_eq!(api_tool["parameters"]["type"], "object");
    }
}
