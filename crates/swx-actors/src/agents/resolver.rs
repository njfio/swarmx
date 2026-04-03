use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{error, info};

use crate::actor::Actor;

/// The ResolverAgent receives feedback messages and decides whether to amend or defer.
pub struct ResolverAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl ResolverAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for ResolverAgent {
    fn id(&self) -> AgentId {
        AgentId::Resolver
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let feedback = match &msg.payload {
            MessagePayload::Feedback(f) => f.clone(),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ResolverAgent processing feedback");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage::new(Role::System, "You are a feedback triage agent for a multi-agent project. Each task is a SUB-TASK that handles only a small part of the project.\n\nGiven review feedback, decide:\n- AMEND: If the feedback cites a concrete problem in the sub-task's changed files or deliverables. This includes build/typecheck/test failures, browser/runtime verification failures, duplicate declarations, missing exports, missing files the task promised, or defects explicitly tied to files changed by the task.\n- DEFER: Only if the feedback is clearly about future work owned by other sub-tasks, whole-project completeness, or hypothetical concerns not caused by this sub-task's output.\n\nIMPORTANT:\n- Treat blocker-severity feedback as AMEND unless the feedback itself explicitly says it is unrelated to this sub-task.\n- The task may be reviewed inside a shared worktree. Unrelated failures elsewhere in the repo are not enough to amend unless the feedback ties them to this sub-task's files.\n- Do not use DEFER just because the project is incomplete; use DEFER only when the issue is clearly outside this sub-task's scope.\n\nRespond with either 'AMEND: [specific instructions]' or 'DEFER: [reason]'."),
            ChatMessage::new(Role::User, format!(
                "Feedback severity: {:?}\nDescription: {}\nEvidence: {}\nRecommendation: {}",
                feedback.severity, feedback.description, feedback.evidence, feedback.recommendation
            )),
        ];

        let task_id_str = task_id.to_string();
        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&self.id()).await;

        match self
            .gateway
            .chat(&self.id(), &task_id_str, &messages, &[])
            .await
        {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done {
                            input_tokens,
                            output_tokens,
                            ..
                        } => {
                            self.gateway
                                .record_usage_for_agent(
                                    &task_id_str,
                                    "resolver",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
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
        let (state, detail) = if trimmed.starts_with("AMEND") {
            let instructions = trimmed
                .strip_prefix("AMEND:")
                .unwrap_or(trimmed)
                .trim()
                .to_string();
            ("amend".to_string(), instructions)
        } else if trimmed.starts_with("DEFER") {
            let reason = trimmed
                .strip_prefix("DEFER:")
                .unwrap_or(trimmed)
                .trim()
                .to_string();
            ("defer".to_string(), reason)
        } else {
            // Default based on severity
            let default_state = match feedback.severity {
                Severity::Blocker | Severity::Major => "amend",
                Severity::Minor | Severity::Suggestion => "defer",
            };
            (default_state.to_string(), trimmed.to_string())
        };

        let response_msg = Message::new(
            self.id(),
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state,
                detail: Some(detail),
            },
        );

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::artifact::CodeLocation;
    use swx_core::id::TaskId;
    use swx_core::message::Feedback;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text(text)]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn feedback_msg(task_id: TaskId, severity: Severity) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Resolver,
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
                description: "Missing error handling".into(),
                evidence: "Implementation summary".into(),
                recommendation: "Add error handling".into(),
            }),
        )
    }

    #[tokio::test]
    async fn resolver_decides_amend() {
        let gateway = mock_gateway_with_response("AMEND: Add try-catch blocks for all API calls");
        let mut agent = ResolverAgent::new(gateway);

        let msg = feedback_msg(TaskId::new(), Severity::Major);
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Resolver);
        assert_eq!(responses[0].to, AgentId::Conductor);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "amend");
            assert!(detail.as_deref().unwrap_or("").contains("try-catch"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn resolver_decides_defer() {
        let gateway =
            mock_gateway_with_response("DEFER: Minor style issue, can be addressed later");
        let mut agent = ResolverAgent::new(gateway);

        let msg = feedback_msg(TaskId::new(), Severity::Minor);
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Resolver);
        assert_eq!(responses[0].to, AgentId::Conductor);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "defer");
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn resolver_parse_failure_defaults_by_severity() {
        let gateway = mock_gateway_with_response("I'm not sure what to do here");
        let mut agent = ResolverAgent::new(gateway);

        let msg = feedback_msg(TaskId::new(), Severity::Blocker);
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Resolver);
        assert_eq!(responses[0].to, AgentId::Conductor);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "amend");
        } else {
            panic!("expected Status payload");
        }
    }
}
