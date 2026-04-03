use std::path::PathBuf;
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_memory::skills::SkillRegistry;
use tracing::info;

use crate::actor::Actor;
use crate::agents::planning_skill::preload_required_planning_skill;
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;
use crate::tools::{build_handoff, build_planning_tools};

const SYSTEM_PROMPT: &str = "You are an architecture assessment agent. Given a task specification and access to the codebase, produce an architecture decision document.

Use read_file, list_files, and search_files to thoroughly understand the codebase — read as many files as you need to understand the project structure, existing patterns, dependencies, and conventions. Take your time researching. There is no iteration limit — read as many files as you need.

A required planning-quality skill may be preloaded into the task description. Treat any `## Preloaded Required Skill` section as mandatory workflow guidance. When the design changes interfaces or compatibility boundaries, also activate `api-change-protocol` or `implementation-strategy` as needed.

When you have finished researching and are ready to deliver your architecture, call the submit_deliverable tool with:
- `content`: the full architecture document
- `planning_manifest`: a structured summary of the finalized shared boundary contracts
Do not produce the architecture as a text response — always use submit_deliverable.

The `planning_manifest` is required for good handoffs. Keep it narrow and machine-readable:
- include only shared entities/functions that execution agents must agree on
- for each field/param, provide `name`, `required`, and canonical `type`
- keep the manifest aligned with the exported/shared boundary, not internal implementation detail
- if you introduce aliases, use the canonical exported boundary type names consistently in the manifest

Your output MUST use these exact markdown headers:

## Approach
Chosen implementation strategy with rationale. Reference existing patterns in the codebase.

## Data Design
Refined data models from the spec. Full field definitions with types, defaults, constraints.
If spec says 'N/A', confirm or override based on code analysis.

## API Contracts
Refined interfaces from the spec. Complete function signatures or endpoint definitions.
These contracts are binding — execution agents MUST implement exactly these interfaces.
If spec says 'N/A', confirm or override.

## File Boundaries
Which files/modules will be touched and by which execution agent. Format:
- `path/to/file` — @agent_name — [create|modify] — brief description

## Shared Types
Types, constants, or enums that multiple agents will need. Define them fully with the exact file where each should live.

## Risks
Identified risks with severity (high/medium/low) and mitigations. No unmitigated high-severity risks allowed.";

pub struct ArchitectAgent {
    state: AgentState,
    runner: AgentRunner,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl ArchitectAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway).with_max_iterations(100),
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
impl Actor for ArchitectAgent {
    fn id(&self) -> AgentId {
        AgentId::Architect
    }
    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;
        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign {
                description,
                worktree_path,
            } => (description.clone(), worktree_path.clone()),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ArchitectAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        self.runner.set_sandbox_root(sandbox_root.clone());
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let (tools, skills_tracker) =
            build_planning_tools(sandbox, self.skill_registry.clone(), None);
        let task_id_str = task_id.to_string();
        let description = preload_required_planning_skill(
            &description,
            self.skill_registry.as_ref(),
            &skills_tracker,
            "architecture-decision-quality",
        );
        let result = self
            .runner
            .run(
                &self.id(),
                &task_id_str,
                SYSTEM_PROMPT,
                &description,
                &tools,
                skills_tracker,
            )
            .await;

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
            MockResponse::text("## Approach\nUse a layered architecture with clear separation of concerns.\n\n## Data Design\nN/A — no new data structures required.\n\n## API Contracts\n- `handle()` method accepting `Message` and returning `Vec<Message>`\n\n## File Boundaries\n- `crates/swx-actors/src/agents/architect.rs` — @architect — modify — implementation\n- `crates/swx-actors/src/agents/mod.rs` — @architect — modify — registration\n\n## Shared Types\nNo shared types required.\n\n## Risks\n- Risk: Integration conflicts with existing agents. Severity: low. Mitigation: Follow established patterns exactly."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn architect_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = ArchitectAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Architect,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Design architecture for user authentication system".into(),
                worktree_path: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Architect);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Approach"));
        } else {
            panic!("expected Handoff payload");
        }
    }

    #[tokio::test]
    async fn architect_agent_ignores_non_task_assign() {
        let gateway = mock_gateway();
        let mut agent = ArchitectAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Architect,
            MessageKind::Status,
            TaskId::new(),
            MessagePayload::Status {
                state: "ping".into(),
                detail: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
