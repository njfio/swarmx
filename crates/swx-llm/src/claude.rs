use std::time::Duration;

use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tracing::debug;

use crate::provider::*;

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
    system: Option<String>,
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
        let system_text: Option<String> = {
            let sys_parts: Vec<&str> = messages.iter()
                .filter(|m| matches!(m.role, Role::System))
                .map(|m| m.content.as_str())
                .collect();
            if sys_parts.is_empty() { None } else { Some(sys_parts.join("\n\n")) }
        };

        let claude_messages: Vec<ClaudeMessage> = messages.iter()
            .filter(|m| !matches!(m.role, Role::System))
            .map(|m| {
                ClaudeMessage {
                    role: match m.role {
                        Role::User | Role::System => "user".into(),
                        Role::Assistant => "assistant".into(),
                    },
                    content: serde_json::Value::String(m.content.clone()),
                }
            }).collect();

        let claude_tools: Vec<ClaudeTool> = tools.iter().map(|t| {
            ClaudeTool {
                name: t.name.clone(),
                description: t.description.clone(),
                input_schema: t.input_schema.clone(),
            }
        }).collect();

        let request = ClaudeRequest {
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            system: system_text,
            messages: claude_messages,
            tools: claude_tools,
        };

        debug!(model = %config.model, "calling Claude API");

        let resp = self.client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .json(&request)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            anyhow::bail!("Claude API error {}: {}", status, body);
        }

        let response: ClaudeResponse = resp.json().await?;

        let stop_reason = match response.stop_reason.as_str() {
            "end_turn" => StopReason::EndTurn,
            "tool_use" => StopReason::ToolUse,
            "max_tokens" => StopReason::MaxTokens,
            _ => StopReason::EndTurn,
        };

        let input_tokens = response.usage.input_tokens;
        let output_tokens = response.usage.output_tokens;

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
