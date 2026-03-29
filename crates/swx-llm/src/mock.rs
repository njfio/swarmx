use async_trait::async_trait;
use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::Duration;

use crate::provider::*;

/// A mock LLM provider for deterministic testing.
pub struct MockProvider {
    responses: Mutex<VecDeque<MockResponse>>,
    latency: Duration,
    cycling: bool,
}

#[derive(Clone)]
pub struct MockResponse {
    pub text: Option<String>,
    pub tool_calls: Vec<ToolCall>,
    pub stop_reason: StopReason,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

impl MockResponse {
    pub fn text(text: impl Into<String>) -> Self {
        Self {
            text: Some(text.into()),
            tool_calls: vec![],
            stop_reason: StopReason::EndTurn,
            input_tokens: 100,
            output_tokens: 50,
        }
    }

    pub fn with_tool_call(mut self, name: &str, input: serde_json::Value) -> Self {
        self.tool_calls.push(ToolCall {
            id: format!("tool_{}", self.tool_calls.len()),
            name: name.to_string(),
            input,
        });
        self.stop_reason = StopReason::ToolUse;
        self
    }

    pub fn done() -> Self {
        Self {
            text: Some("Task complete.".into()),
            tool_calls: vec![],
            stop_reason: StopReason::EndTurn,
            input_tokens: 100,
            output_tokens: 20,
        }
    }
}

impl MockProvider {
    pub fn new(responses: Vec<MockResponse>) -> Self {
        Self {
            responses: Mutex::new(VecDeque::from(responses)),
            latency: Duration::from_millis(0),
            cycling: false,
        }
    }

    pub fn with_latency(mut self, latency: Duration) -> Self {
        self.latency = latency;
        self
    }

    pub fn with_cycling(mut self, cycling: bool) -> Self {
        self.cycling = cycling;
        self
    }
}

#[async_trait]
impl LlmProvider for MockProvider {
    async fn chat(
        &self,
        _messages: &[ChatMessage],
        _tools: &[ToolDefinition],
        _config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        let mut responses = self.responses.lock().unwrap();
        let response = responses
            .pop_front()
            .ok_or_else(|| anyhow::anyhow!("MockProvider: no more responses queued"))?;

        if self.cycling {
            responses.push_back(response.clone());
        }
        drop(responses);

        let latency = self.latency;
        let stream = async_stream::stream! {
            if !latency.is_zero() {
                tokio::time::sleep(latency).await;
            }
            if let Some(text) = response.text {
                yield ChatEvent::TextDelta(text);
            }
            for tc in response.tool_calls {
                yield ChatEvent::ToolUse(tc);
            }
            yield ChatEvent::Done {
                stop_reason: response.stop_reason,
                input_tokens: response.input_tokens,
                output_tokens: response.output_tokens,
            };
        };
        Ok(Box::pin(stream))
    }

    fn name(&self) -> &str {
        "mock"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_stream::StreamExt;

    #[tokio::test]
    async fn mock_provider_text_response() {
        let provider = MockProvider::new(vec![MockResponse::text("Hello, I'll implement that.")]);

        let stream = provider
            .chat(&[], &[], &ModelConfig::default())
            .await
            .unwrap();

        let events: Vec<ChatEvent> = stream.collect().await;
        assert_eq!(events.len(), 2); // TextDelta + Done

        match &events[0] {
            ChatEvent::TextDelta(t) => assert!(t.contains("Hello")),
            other => panic!("expected TextDelta, got {:?}", other),
        }
    }

    #[tokio::test]
    async fn mock_provider_tool_call() {
        let provider = MockProvider::new(vec![MockResponse::text("Let me write that file.")
            .with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() {}"
                }),
            )]);

        let stream = provider
            .chat(&[], &[], &ModelConfig::default())
            .await
            .unwrap();
        let events: Vec<ChatEvent> = stream.collect().await;

        let tool_events: Vec<_> = events
            .iter()
            .filter(|e| matches!(e, ChatEvent::ToolUse(_)))
            .collect();
        assert_eq!(tool_events.len(), 1);
    }

    #[tokio::test]
    async fn mock_provider_exhausted() {
        let provider = MockProvider::new(vec![]);
        let result = provider.chat(&[], &[], &ModelConfig::default()).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn mock_provider_cycling() {
        let provider =
            MockProvider::new(vec![MockResponse::text("response one")]).with_cycling(true);

        // First call
        let stream = provider
            .chat(&[], &[], &ModelConfig::default())
            .await
            .unwrap();
        let events: Vec<ChatEvent> = stream.collect().await;
        assert_eq!(events.len(), 2);

        // Second call should succeed (recycled)
        let stream = provider
            .chat(&[], &[], &ModelConfig::default())
            .await
            .unwrap();
        let events: Vec<ChatEvent> = stream.collect().await;
        assert_eq!(events.len(), 2);

        // Third call should also succeed
        let result = provider.chat(&[], &[], &ModelConfig::default()).await;
        assert!(result.is_ok());
    }

    #[test]
    fn chat_message_tool_fields_backward_compat() {
        // Old format (no tool fields) should deserialize fine
        let json = r#"{"role":"user","content":"hello"}"#;
        let msg: ChatMessage = serde_json::from_str(json).unwrap();
        assert_eq!(msg.content, "hello");
        assert!(msg.tool_calls.is_empty());
        assert!(msg.tool_results.is_empty());

        // New format with tool fields should roundtrip
        let msg_with_tools = ChatMessage {
            role: Role::Assistant,
            content: "Let me write that.".into(),
            tool_calls: vec![ToolCall {
                id: "tc_1".into(),
                name: "write_file".into(),
                input: serde_json::json!({"path": "src/main.rs"}),
            }],
            tool_results: vec![],
        };
        let json = serde_json::to_string(&msg_with_tools).unwrap();
        let parsed: ChatMessage = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.tool_calls.len(), 1);
        assert_eq!(parsed.tool_calls[0].name, "write_file");

        // Empty vecs should not appear in JSON
        let plain = ChatMessage {
            role: Role::User,
            content: "hello".into(),
            tool_calls: vec![],
            tool_results: vec![],
        };
        let json = serde_json::to_string(&plain).unwrap();
        assert!(!json.contains("tool_calls"));
        assert!(!json.contains("tool_results"));
    }
}
