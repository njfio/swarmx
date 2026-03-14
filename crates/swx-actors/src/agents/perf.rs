use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The PerfAgent evaluates performance concerns for implementation handoffs.
pub struct PerfAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl PerfAgent {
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
impl Actor for PerfAgent {
    fn id(&self) -> AgentId {
        AgentId::Perf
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

        info!(task = %task_id, "PerfAgent processing performance review");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let messages = vec![
            ChatMessage::new(Role::System, "You are a performance review agent. Given a task description and implementation summary, check for performance concerns including:\n\n1. N+1 query patterns or excessive database calls\n2. Unnecessary allocations or copies in hot paths\n3. Missing pagination or unbounded collection operations\n4. Blocking operations in async contexts\n5. Algorithm complexity concerns for the expected data scale\n\nIf Non-Functional Requirements are provided, check that performance-related NFRs (response time, throughput, resource limits) are addressed.\n\nIf no performance concerns found, respond with 'APPROVED: [brief assessment]'.\nIf there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.\nUse 'blocker' for issues that would cause outages, 'major' for significant bottlenecks, 'minor' for optimization suggestions."),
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
                    recommendation: "Address the identified performance concerns".into(),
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
            AgentId::Perf,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Implement user search with pagination and caching".into(),
                handoff_summary: "Added paginated search with Redis caching layer and connection pooling for database queries".into(),
                acceptance_criteria: None,
            },
        )
    }

    #[tokio::test]
    async fn perf_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Implementation uses proper pagination, connection pooling, and caching strategies");
        let mut agent = PerfAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Perf);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("proper"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn perf_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] N+1 query pattern detected in nested loops without pagination limits",
        );
        let mut agent = PerfAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Perf);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("N+1"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn perf_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response(
            "The performance looks okay but might need optimization eventually",
        );
        let mut agent = PerfAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Perf);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_approved");
        } else {
            panic!("expected Status payload");
        }
    }
}
