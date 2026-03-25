use std::sync::Arc;
use std::path::PathBuf;
use swx_memory::skills::SkillRegistry;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::streaming::StreamFanOut;
use crate::tools::{build_planning_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a requirements specification agent. Given a task description and access to the codebase, produce a structured specification.

Your output MUST use these exact markdown headers and follow this structure:

## Acceptance Criteria
Numbered list of testable, unambiguous criteria. Each criterion must be verifiable by an automated test or clear manual check. Use the format:
1. MUST: [required behavior]
2. MUST: [required behavior]
3. SHOULD: [recommended behavior]

## Data Design
Define the data models, schemas, or type structures this feature requires. Include:
- Entity names and their fields with types
- Relationships between entities
- Validation rules and constraints
- Example: `User { id: UUID, email: String (unique, valid email), created_at: DateTime }`

If the task doesn't involve data modeling, write 'N/A — no new data structures required.'

## API Contracts
Define the interfaces between components that this feature creates or modifies:
- Function signatures with parameter types and return types
- REST endpoints with method, path, request/response shapes
- Event/message formats if applicable
- Example: `POST /api/users { email: string, password: string } → 201 { id: string }`

If the task doesn't involve API changes, write 'N/A — no new interfaces required.'

## Edge Cases
Potential failure modes and boundary conditions. For each:
- Describe the scenario
- State the expected behavior

## Non-Functional Requirements
Performance, security, compatibility, and observability constraints.

## Scope
What is explicitly in scope and out of scope for this task.

Analyze the existing code with read_file, list_files, and search_files to understand current patterns, data structures, and conventions before writing the spec.";

pub struct SpecAgent {
    state: AgentState,
    runner: AgentRunner,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl SpecAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway).with_max_iterations(15),
            skill_registry: None,
        }
    }

    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.runner.set_stream_fanout(fanout);
        self
    }

    pub fn with_skill_registry(mut self, registry: Arc<SkillRegistry>) -> Self {
        self.skill_registry = Some(registry);
        self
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
        let (tools, skills_tracker) = build_planning_tools(sandbox, self.skill_registry.clone(), None);
        let task_id_str = task_id.to_string();
        let result = self.runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools, skills_tracker).await;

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
            MockResponse::text("## Acceptance Criteria\n1. MUST: The system must do X\n\n## Data Design\nN/A — no new data structures required.\n\n## API Contracts\nN/A — no new interfaces required.\n\n## Edge Cases\n- Empty input handling\n\n## Non-Functional Requirements\n- Performance: respond within 100ms\n\n## Scope\nIn scope: feature X. Out of scope: feature Y."),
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
