use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The BackendAgent handles implementation tasks using the LLM.
pub struct BackendAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl BackendAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for BackendAgent {
    fn id(&self) -> AgentId {
        AgentId::Backend
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let description = match &msg.payload {
            MessagePayload::TaskAssign { description } => description.clone(),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "BackendAgent processing task");
        self.state = AgentState::Executing;

        // Build messages for LLM
        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a backend implementation agent. You write code to implement features. Respond with a summary of what you would implement.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: description,
            },
        ];

        // Call LLM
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

        // Send handoff back to Conductor
        let handoff = Message::new(
            self.id(),
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: full_response,
                artifacts: vec![Artifact {
                    path: "work-output.txt".into(),
                    action: ArtifactAction::Created,
                    checksum: Sha256("placeholder".into()),
                    description: "Agent work output".into(),
                }],
                limitations: vec!["Plan 1: no tool execution yet".into()],
                next_focus: vec![],
                deviations: vec![],
                verification_report: None,
            }),
        );

        self.state = AgentState::Idle;
        Ok(vec![handoff])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text("I would implement the auth middleware with JWT validation."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn backend_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = BackendAgent::new(gateway);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Add JWT auth middleware".into(),
            },
        );

        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Backend);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));

        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("JWT"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
