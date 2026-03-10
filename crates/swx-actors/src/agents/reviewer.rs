use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The ReviewerAgent evaluates implementation handoffs and returns approval or feedback.
pub struct ReviewerAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl ReviewerAgent {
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
impl Actor for ReviewerAgent {
    fn id(&self) -> AgentId {
        AgentId::Reviewer
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (description, handoff_summary) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary } => {
                (description.clone(), handoff_summary.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ReviewerAgent processing review request");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a code review agent. Given a task description and the implementation summary, evaluate whether the work is complete, correct, and addresses all requirements. If the work looks good, respond with 'APPROVED: [brief reason]'. If there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description of the issue]'.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: format!("Task: {}\n\nImplementation summary:\n{}", description, handoff_summary),
            },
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
        let response_msg = if trimmed.starts_with("APPROVED") {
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
        } else if trimmed.starts_with("ISSUES") {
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
                    recommendation: "Address the identified issues".into(),
                }),
            )
        } else {
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_error".into(),
                    detail: Some("failed to parse review response".into()),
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

    fn review_request_msg(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Reviewer,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add JWT auth middleware".into(),
                handoff_summary: "Implemented JWT middleware with token validation".into(),
            },
        )
    }

    #[tokio::test]
    async fn reviewer_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Implementation looks correct");
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("correct"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn reviewer_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] Missing error handling for invalid tokens",
        );
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("error handling"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn reviewer_parse_failure_sends_error() {
        let gateway = mock_gateway_with_response(
            "I think the code looks fine but has some issues maybe",
        );
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_error");
        } else {
            panic!("expected Status payload");
        }
    }
}
