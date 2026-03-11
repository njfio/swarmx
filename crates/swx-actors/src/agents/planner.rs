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

const SYSTEM_PROMPT: &str = "You are a task decomposition agent. Given a task specification, architecture decision, and access to the codebase, produce a list of concrete sub-tasks that can be dispatched to execution agents. Each sub-task must have:

1. DESCRIPTION — what to implement
2. AGENT — which execution agent should handle it (any registered execution agent)
3. FILES — specific files to create or modify
4. DEPENDENCIES — which other sub-tasks must complete first (use sub-task numbers)

Prefer parallel sub-tasks where possible. Each sub-task should be independently testable. Output as a numbered list of sub-tasks using this exact format:

## Sub-Tasks

### 1. [description]
Agent: backend
Files: path/to/file.rs
Dependencies: none

### 2. [description]
Agent: frontend
Files: src/components/foo.tsx
Dependencies: 1";

pub struct PlannerAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl PlannerAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for PlannerAgent {
    fn id(&self) -> AgentId { AgentId::Planner }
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

        info!(task = %task_id, "PlannerAgent processing task");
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
            MockResponse::text("## Sub-Tasks\n\n### 1. Implement authentication handler\nAgent: backend\nFiles: src/auth/handler.rs\nDependencies: none\n\n### 2. Add frontend login form\nAgent: frontend\nFiles: src/components/LoginForm.tsx\nDependencies: 1"),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn planner_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = PlannerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Planner, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Decompose user authentication feature into sub-tasks".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Planner);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Sub-Tasks"));
            assert!(h.summary.contains("### 1."));
        } else {
            panic!("expected Handoff payload");
        }
    }

    #[tokio::test]
    async fn planner_agent_ignores_non_task_assign() {
        let gateway = mock_gateway();
        let mut agent = PlannerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Planner, MessageKind::Status, TaskId::new(),
            MessagePayload::Status { state: "ping".into(), detail: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
