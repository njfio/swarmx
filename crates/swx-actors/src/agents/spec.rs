use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_planning_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a requirements specification agent. Given a task description and access to the codebase, produce a structured specification with:

1. Acceptance Criteria — numbered list of testable criteria
2. Edge Cases — potential failure modes and boundary conditions
3. Non-Functional Requirements — performance, security, compatibility constraints
4. Scope — what is in scope and explicitly out of scope

Analyze the existing code to understand current patterns and constraints.
Output MUST use these exact markdown headers: \"## Acceptance Criteria\", \"## Edge Cases\", \"## Non-Functional Requirements\", \"## Scope\".";

pub struct SpecAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl SpecAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for SpecAgent {
    fn id(&self) -> AgentId { AgentId::Spec }
    fn state(&self) -> AgentState { self.state }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;
        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign { description, worktree_path } => {
                (description.clone(), worktree_path.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "SpecAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_planning_tools(sandbox);
        let task_id_str = task_id.to_string();
        let result = self.runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools).await;

        self.state = AgentState::Handoff;
        let handoff = build_handoff(self.id(), task_id, result);
        self.state = AgentState::Idle;
        Ok(vec![handoff])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_core::message::MessageKind;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text("## Acceptance Criteria\n1. The system must do X\n\n## Edge Cases\n- Empty input handling\n\n## Non-Functional Requirements\n- Performance: respond within 100ms\n\n## Scope\nIn scope: feature X. Out of scope: feature Y."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn spec_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = SpecAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Spec, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Define requirements for user authentication".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Spec);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Acceptance Criteria"));
        } else {
            panic!("expected Handoff payload");
        }
    }

    #[tokio::test]
    async fn spec_agent_ignores_non_task_assign() {
        let gateway = mock_gateway();
        let mut agent = SpecAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Spec, MessageKind::Status, TaskId::new(),
            MessagePayload::Status { state: "ping".into(), detail: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
