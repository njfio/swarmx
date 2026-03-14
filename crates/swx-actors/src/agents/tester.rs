use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The TesterAgent evaluates test coverage and quality for implementation handoffs.
pub struct TesterAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl TesterAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

fn parse_severity(text: &str) -> Severity {
    let lower = text.to_lowercase();
    if lower.contains("blocker") {
        Severity::Blocker
    } else if lower.contains("major") {
        Severity::Major
    } else if lower.contains("minor") {
        Severity::Minor
    } else {
        Severity::Suggestion
    }
}

#[async_trait::async_trait]
impl Actor for TesterAgent {
    fn id(&self) -> AgentId {
        AgentId::Tester
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (description, handoff_summary, acceptance_criteria) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary, acceptance_criteria } => {
                (description.clone(), handoff_summary.clone(), acceptance_criteria.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "TesterAgent processing test coverage evaluation");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let messages = vec![
            ChatMessage::new(Role::System, "You are a test evaluation agent. Given a task description and implementation summary, evaluate the test coverage and quality. Check for:\n\n1. Are there tests for the main functionality described in the task?\n2. Are edge cases covered (error handling, boundary conditions, empty inputs)?\n3. Are the tests meaningful (not just smoke tests)?\n4. Is there integration test coverage for cross-component interactions?\n\nIf acceptance criteria are provided, verify that each criterion has corresponding test coverage. For each criterion, state whether it is TESTED, PARTIALLY TESTED, or NOT TESTED.\n\nIf the testing looks adequate, respond with 'APPROVED: [brief assessment]'.\nIf there are gaps, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.\nUse 'blocker' for no tests at all, 'major' for significant coverage gaps, 'minor' for missing edge cases."),
            ChatMessage::new(Role::User, format!("Task: {}{}\n\nImplementation summary:\n{}", description, criteria_section, handoff_summary)),
        ];

        let task_id_str = task_id.to_string();
        let mut full_response = String::new();

        match self.gateway.chat(&self.id(), &task_id_str, &messages, &[]).await {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done { input_tokens, output_tokens, .. } => {
                            self.gateway.record_usage(&task_id_str, input_tokens, output_tokens).await;
                        }
                        ChatEvent::ToolUse(tc) => {
                            info!(tool = %tc.name, "tool call (not yet implemented)");
                        }
                        ChatEvent::Error(e) => {
                            error!(error = %e, "LLM error");
                        }
                    }
                }
            }
            Err(e) => {
                error!(error = %e, "LLM call failed");
                full_response = format!("Error: {}", e);
            }
        }

        self.state = AgentState::Handoff;

        let trimmed = full_response.trim();
        let upper = trimmed.to_uppercase();
        let response_msg = if upper.contains("ISSUES") || upper.contains("REJECTED") || upper.contains("FAIL") {
            let severity = parse_severity(trimmed);
            let issue_text = trimmed
                .strip_prefix("ISSUES:")
                .unwrap_or(trimmed)
                .trim()
                .to_string();
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Feedback,
                task_id,
                MessagePayload::Feedback(Feedback {
                    severity,
                    location: CodeLocation {
                        file: "unknown".into(),
                        line: None,
                        column: None,
                        function: None,
                        symbol: None,
                    },
                    description: issue_text,
                    evidence: handoff_summary.clone(),
                    recommendation: "Address the identified testing gaps".into(),
                }),
            )
        } else {
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_approved".into(),
                    detail: Some(trimmed.to_string()),
                },
            )
        };

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn test_request_msg(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Tester,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add JWT auth middleware with token validation".into(),
                handoff_summary: "Implemented JWT middleware with unit tests for happy path and token expiry".into(),
                acceptance_criteria: None,
            },
        )
    }

    #[tokio::test]
    async fn tester_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Test coverage is adequate for main functionality and edge cases");
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("adequate"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn tester_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] No tests for invalid token scenarios or empty input handling",
        );
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("invalid token"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn tester_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response(
            "The tests look okay but could use some more coverage maybe",
        );
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_approved");
        } else {
            panic!("expected Status payload");
        }
    }
}
