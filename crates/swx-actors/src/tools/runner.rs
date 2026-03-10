use std::sync::Arc;

use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason, ToolCall};
use tokio_stream::StreamExt;
use tracing::{error, info, warn};

use super::{AgentRunResult, ToolRegistry};

pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,
}

impl AgentRunner {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            gateway,
            max_iterations: 50,
        }
    }

    pub fn with_max_iterations(mut self, max: u32) -> Self {
        self.max_iterations = max;
        self
    }

    pub async fn run(
        &self,
        agent_id: &AgentId,
        task_id: &str,
        system_prompt: &str,
        user_message: &str,
        tools: &ToolRegistry,
    ) -> AgentRunResult {
        let mut messages = vec![
            ChatMessage::new(Role::System, system_prompt),
            ChatMessage::new(Role::User, user_message),
        ];
        let tool_defs = tools.definitions();
        let mut iterations = 0u32;
        let mut total_input = 0u64;
        let mut total_output = 0u64;
        let mut last_text = String::new();
        let mut artifacts = Vec::new();

        loop {
            iterations += 1;
            let mut turn_text = String::new();
            let mut turn_tool_calls: Vec<ToolCall> = Vec::new();
            let mut stop_reason = StopReason::EndTurn;

            match self.gateway.chat(agent_id, task_id, &messages, &tool_defs).await {
                Ok(stream) => {
                    tokio::pin!(stream);
                    while let Some(event) = stream.next().await {
                        match event {
                            ChatEvent::TextDelta(text) => {
                                turn_text.push_str(&text);
                            }
                            ChatEvent::ToolUse(tc) => {
                                turn_tool_calls.push(tc);
                            }
                            ChatEvent::Done {
                                stop_reason: sr,
                                input_tokens,
                                output_tokens,
                            } => {
                                stop_reason = sr;
                                total_input += input_tokens;
                                total_output += output_tokens;
                                self.gateway.record_usage(task_id, input_tokens, output_tokens).await;
                            }
                            ChatEvent::Error(e) => {
                                error!(error = %e, "LLM error during agent run");
                            }
                        }
                    }
                }
                Err(e) => {
                    error!(error = %e, "LLM call failed");
                    return AgentRunResult {
                        summary: format!("LLM error: {}", e),
                        artifacts,
                        iterations,
                        total_input_tokens: total_input,
                        total_output_tokens: total_output,
                    };
                }
            }

            if !turn_text.is_empty() {
                last_text = turn_text.clone();
            }

            if stop_reason == StopReason::ToolUse && !turn_tool_calls.is_empty() {
                let mut tool_results = Vec::new();
                for tc in &turn_tool_calls {
                    info!(tool = %tc.name, id = %tc.id, "executing tool call");
                    let result = tools.execute(&tc.name, &tc.id, tc.input.clone()).await;
                    // Track artifacts for write/edit tools
                    if !result.is_error
                        && (tc.name == "write_file" || tc.name == "edit_file")
                    {
                        if let Some(path_str) = tc.input["path"].as_str() {
                            let action = if tc.name == "write_file" {
                                ArtifactAction::Created
                            } else {
                                ArtifactAction::Modified
                            };
                            artifacts.push(Artifact {
                                path: path_str.into(),
                                action,
                                checksum: Sha256("placeholder".into()),
                                description: format!("{} by agent", tc.name),
                            });
                        }
                    }
                    tool_results.push(result);
                }

                // Append assistant message with tool calls
                messages.push(ChatMessage {
                    role: Role::Assistant,
                    content: turn_text,
                    tool_calls: turn_tool_calls,
                    tool_results: vec![],
                });
                // Append user message with tool results
                messages.push(ChatMessage {
                    role: Role::User,
                    content: String::new(),
                    tool_calls: vec![],
                    tool_results,
                });

                if iterations >= self.max_iterations {
                    warn!(
                        iterations,
                        max = self.max_iterations,
                        "agent runner hit max iterations"
                    );
                    break;
                }
                continue;
            }

            if stop_reason == StopReason::MaxTokens {
                warn!("agent response truncated (MaxTokens)");
            }
            break;
        }

        AgentRunResult {
            summary: last_text,
            artifacts,
            iterations,
            total_input_tokens: total_input,
            total_output_tokens: total_output,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::read_file::ReadFileTool;
    use crate::tools::sandbox::Sandbox;
    use crate::tools::write_file::WriteFileTool;
    use swx_llm::mock::{MockProvider, MockResponse};
    use tempfile::tempdir;

    fn mock_gateway(responses: Vec<MockResponse>) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(responses));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn no_tool_turn() {
        let gateway = mock_gateway(vec![MockResponse::text(
            "Task complete. I've analyzed the requirements.",
        )]);
        let runner = AgentRunner::new(gateway);
        let registry = ToolRegistry::new();

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Analyze the requirements.",
                &registry,
            )
            .await;

        assert!(result.summary.contains("analyzed"));
        assert_eq!(result.iterations, 1);
        assert!(result.artifacts.is_empty());
    }

    #[tokio::test]
    async fn single_tool_turn() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: LLM calls write_file
            MockResponse::text("I'll create the file.").with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() {}"
                }),
            ),
            // Turn 2: LLM says done after seeing tool result
            MockResponse::text("File created successfully."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Create src/main.rs",
                &registry,
            )
            .await;

        assert!(result.summary.contains("created"));
        assert_eq!(result.iterations, 2);
        assert_eq!(result.artifacts.len(), 1);
        assert!(result.artifacts[0].path.to_str().unwrap().contains("src/main.rs"));
        // Verify file actually exists
        assert!(dir.path().join("src/main.rs").exists());
    }

    #[tokio::test]
    async fn multi_turn_loop() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox.clone())));
        registry.register(Arc::new(ReadFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: write file
            MockResponse::text("Writing file...").with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "data.txt",
                    "content": "hello"
                }),
            ),
            // Turn 2: read it back
            MockResponse::text("Reading file...").with_tool_call(
                "read_file",
                serde_json::json!({
                    "path": "data.txt"
                }),
            ),
            // Turn 3: done
            MockResponse::text("All done. File contains hello."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Create data.txt and verify contents.",
                &registry,
            )
            .await;

        assert_eq!(result.iterations, 3);
        assert_eq!(result.artifacts.len(), 1); // only write_file creates artifacts
    }

    #[tokio::test]
    async fn max_iterations_safety() {
        // Mock that always returns tool calls (infinite loop without safety)
        // Enable cycling so we never run out of responses
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text("calling tool...").with_tool_call(
                "echo",
                serde_json::json!({"text": "loop"}),
            )])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let runner = AgentRunner::new(gateway).with_max_iterations(3);

        // Use an echo tool that always succeeds
        struct EchoTool;
        #[async_trait::async_trait]
        impl crate::tools::Tool for EchoTool {
            fn name(&self) -> &str {
                "echo"
            }
            fn description(&self) -> &str {
                "echo"
            }
            fn parameters_schema(&self) -> serde_json::Value {
                serde_json::json!({})
            }
            async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
                Ok(params["text"].as_str().unwrap_or("").to_string())
            }
        }

        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Do something.",
                &registry,
            )
            .await;

        assert_eq!(result.iterations, 3); // stopped at max
    }
}
