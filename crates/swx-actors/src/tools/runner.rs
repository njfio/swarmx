use std::collections::VecDeque;
use std::sync::Arc;

use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason, ToolCall};
use tokio_stream::StreamExt;
use tracing::{error, info, warn};

use crate::streaming::{StreamEvent, StreamFanOut};

use super::{AgentRunResult, ToolRegistry};

/// Maximum recent tool calls to track for loop detection.
const LOOP_HISTORY_SIZE: usize = 10;
/// Number of identical calls that triggers a loop correction.
const LOOP_THRESHOLD: usize = 3;
/// Maximum correction attempts before auto-stop.
const MAX_CORRECTIONS: u32 = 3;

/// Tracks a tool call signature for loop detection.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct ToolCallSignature {
    name: String,
    /// Canonical JSON string of parameters for comparison.
    params_hash: String,
}

impl ToolCallSignature {
    fn from_tool_call(tc: &ToolCall) -> Self {
        // Use canonical (sorted) JSON string for deterministic comparison
        let params_hash = canonical_json(&tc.input);
        Self {
            name: tc.name.clone(),
            params_hash,
        }
    }
}

/// Produce a canonical JSON string for comparison (sorted keys).
fn canonical_json(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Object(map) => {
            let mut pairs: Vec<_> = map.iter().collect();
            pairs.sort_by_key(|(k, _)| (*k).clone());
            let parts: Vec<String> = pairs
                .into_iter()
                .map(|(k, v)| format!("\"{}\":{}", k, canonical_json(v)))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        serde_json::Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(canonical_json).collect();
            format!("[{}]", parts.join(","))
        }
        other => other.to_string(),
    }
}

/// Detects infinite loops by tracking recent tool calls.
struct LoopDetector {
    history: VecDeque<ToolCallSignature>,
    corrections: u32,
}

impl LoopDetector {
    fn new() -> Self {
        Self {
            history: VecDeque::with_capacity(LOOP_HISTORY_SIZE + 1),
            corrections: 0,
        }
    }

    /// Record a tool call and return true if a loop is detected.
    fn record(&mut self, sig: ToolCallSignature) -> bool {
        self.history.push_back(sig.clone());
        if self.history.len() > LOOP_HISTORY_SIZE {
            self.history.pop_front();
        }

        // Count occurrences of this signature in history
        let count = self.history.iter().filter(|s| **s == sig).count();
        count >= LOOP_THRESHOLD
    }

    /// Record a correction attempt. Returns true if max corrections exceeded.
    fn record_correction(&mut self) -> bool {
        self.corrections += 1;
        self.corrections > MAX_CORRECTIONS
    }

    /// Get the number of corrections so far.
    fn correction_count(&self) -> u32 {
        self.corrections
    }
}

pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,
    stream_fanout: Option<StreamFanOut>,
}

impl AgentRunner {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            gateway,
            max_iterations: 50,
            stream_fanout: None,
        }
    }

    pub fn with_max_iterations(mut self, max: u32) -> Self {
        self.max_iterations = max;
        self
    }

    /// Set a stream fan-out for broadcasting live LLM events to subscribers.
    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.stream_fanout = Some(fanout);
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
        let mut loop_detector = LoopDetector::new();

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
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::TextDelta {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        text: text.clone(),
                                    });
                                }
                                turn_text.push_str(&text);
                            }
                            ChatEvent::ToolUse(tc) => {
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::ToolCall {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        tool_name: tc.name.clone(),
                                        tool_id: tc.id.clone(),
                                    });
                                }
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
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::TurnComplete {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        input_tokens,
                                        output_tokens,
                                        iteration: iterations,
                                    });
                                }
                            }
                            ChatEvent::Error(e) => {
                                error!(error = %e, "LLM error during agent run");
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::Error {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        error: e.clone(),
                                    });
                                }
                            }
                        }
                    }
                }
                Err(e) => {
                    error!(error = %e, "LLM call failed");
                    if let Some(ref fanout) = self.stream_fanout {
                        fanout.send(StreamEvent::Error {
                            agent_id: agent_id.to_string(),
                            task_id: task_id.to_string(),
                            error: e.to_string(),
                        });
                    }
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
                // Check for loop detection before executing tools
                let mut loop_detected = false;
                for tc in &turn_tool_calls {
                    let sig = ToolCallSignature::from_tool_call(tc);
                    if loop_detector.record(sig) {
                        loop_detected = true;
                    }
                }

                if loop_detected {
                    if loop_detector.record_correction() {
                        warn!(
                            corrections = loop_detector.correction_count(),
                            "loop detection: max corrections exceeded, stopping agent"
                        );
                        last_text = "Agent stopped: repeated tool call loop detected after multiple correction attempts.".into();
                        break;
                    }

                    warn!(
                        corrections = loop_detector.correction_count(),
                        "loop detection: injecting correction prompt"
                    );

                    // Append assistant message with tool calls (but don't execute them)
                    messages.push(ChatMessage {
                        role: Role::Assistant,
                        content: turn_text,
                        tool_calls: turn_tool_calls,
                        tool_results: vec![],
                    });
                    // Inject correction prompt instead of tool results
                    messages.push(ChatMessage {
                        role: Role::User,
                        content: format!(
                            "LOOP DETECTED: You have made the same tool call {} or more times. \
                             This is correction attempt {} of {}. \
                             You MUST try a different approach or conclude your work. \
                             Do not repeat the same tool call.",
                            LOOP_THRESHOLD,
                            loop_detector.correction_count(),
                            MAX_CORRECTIONS,
                        ),
                        tool_calls: vec![],
                        tool_results: vec![],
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

                let mut tool_results = Vec::new();
                for tc in &turn_tool_calls {
                    info!(tool = %tc.name, id = %tc.id, "executing tool call");
                    let result = tools.execute(&tc.name, &tc.id, tc.input.clone()).await;
                    if let Some(ref fanout) = self.stream_fanout {
                        fanout.send(StreamEvent::ToolResult {
                            agent_id: agent_id.to_string(),
                            task_id: task_id.to_string(),
                            tool_name: tc.name.clone(),
                            tool_id: tc.id.clone(),
                            is_error: result.is_error,
                        });
                    }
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

        if let Some(ref fanout) = self.stream_fanout {
            fanout.send(StreamEvent::RunComplete {
                agent_id: agent_id.to_string(),
                task_id: task_id.to_string(),
                total_iterations: iterations,
                total_input_tokens: total_input,
                total_output_tokens: total_output,
            });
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

    #[test]
    fn canonical_json_sorts_keys() {
        let val = serde_json::json!({"z": 1, "a": 2, "m": 3});
        let result = canonical_json(&val);
        assert_eq!(result, r#"{"a":2,"m":3,"z":1}"#);
    }

    #[test]
    fn canonical_json_nested_objects() {
        let val = serde_json::json!({"b": {"z": 1, "a": 2}, "a": 3});
        let result = canonical_json(&val);
        assert_eq!(result, r#"{"a":3,"b":{"a":2,"z":1}}"#);
    }

    #[test]
    fn loop_detector_no_loop_with_varied_calls() {
        let mut detector = LoopDetector::new();
        for i in 0..10 {
            let sig = ToolCallSignature {
                name: format!("tool_{}", i),
                params_hash: "{}".into(),
            };
            assert!(!detector.record(sig));
        }
    }

    #[test]
    fn loop_detector_triggers_on_threshold() {
        let mut detector = LoopDetector::new();
        let sig = ToolCallSignature {
            name: "read_file".into(),
            params_hash: r#"{"path":"foo.txt"}"#.into(),
        };
        assert!(!detector.record(sig.clone())); // 1st
        assert!(!detector.record(sig.clone())); // 2nd
        assert!(detector.record(sig)); // 3rd — triggers
    }

    #[test]
    fn loop_detector_different_params_no_loop() {
        let mut detector = LoopDetector::new();
        for i in 0..5 {
            let sig = ToolCallSignature {
                name: "read_file".into(),
                params_hash: format!(r#"{{"path":"file{}.txt"}}"#, i),
            };
            assert!(!detector.record(sig));
        }
    }

    #[test]
    fn loop_detector_correction_limit() {
        let mut detector = LoopDetector::new();
        assert!(!detector.record_correction()); // 1
        assert!(!detector.record_correction()); // 2
        assert!(!detector.record_correction()); // 3
        assert!(detector.record_correction()); // 4 — exceeds MAX_CORRECTIONS (3)
    }

    #[tokio::test]
    async fn loop_detection_stops_repeated_calls() {
        // Mock that always returns the same tool call (cycling)
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text("calling tool...").with_tool_call(
                "echo",
                serde_json::json!({"text": "same"}),
            )])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let runner = AgentRunner::new(gateway).with_max_iterations(50);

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

        // Should stop well before max_iterations (50) due to loop detection
        // 3 calls to trigger loop + up to 3 corrections (each needing 3 more calls) + final stop
        // But since cycling always gives same call, it should be:
        // iter 1,2: normal (calls 1,2), iter 3: loop detected (correction 1),
        // iter 4,5: normal (history reset matters - but history retains), iter 5: loop (correction 2),
        // Actually: iter 3 triggers loop (3 identical in history), correction 1 injected
        // iter 4: LLM gives same call again, that's call 4 in history (still 3+ identical), loop again, correction 2
        // iter 5: same, correction 3
        // iter 6: same, correction 4 > MAX_CORRECTIONS, break
        assert!(result.iterations < 50, "should stop before max iterations");
        assert!(
            result.summary.contains("loop detected"),
            "summary should mention loop: {}",
            result.summary
        );
    }
}
