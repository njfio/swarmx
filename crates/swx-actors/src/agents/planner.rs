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

const SYSTEM_PROMPT: &str = "You are a task decomposition agent. Given a specification, architecture decision (including data design and API contracts), and access to the codebase, produce a list of concrete sub-tasks for execution agents.

Use read_file, list_files, and search_files to understand the codebase. There is no iteration limit — read as many files as you need. When you have finished researching and are ready to deliver your plan, call the submit_deliverable tool with the full task plan content. Do not produce the plan as a text response — always use submit_deliverable.

A required planning-quality skill may be preloaded into the task description. Treat any `## Preloaded Required Skill` section as mandatory workflow guidance. If file locations are unclear, activate `new-file-placement` before locking the `Files:` lines.

IMPORTANT: The planning documents (spec, architecture, data design, API contracts) will be materialized as files in `.swx/runtime-docs/` in the worktree. Execution agents can read these files. You do NOT need to repeat the full spec in each sub-task — instead, reference the relevant sections.

Each sub-task must have:
1. DESCRIPTION — what to implement, referencing specific contracts from the architecture
2. AGENT — which execution agent should handle it (backend, frontend, api, data, infra, integrator, refactor, debug, migrate, a11y, i18n)
3. FILES — specific files to create or modify
4. CONTRACTS — which API contracts or data models from the architecture this sub-task implements
5. DEPENDENCIES — which other sub-tasks must complete first (use sub-task numbers)

CRITICAL RULES:

1. SUB-TASK #1 MUST create shared types + project scaffolding (Dependencies: none):
   - Create the SINGLE source-of-truth types file (e.g., src/types/index.ts or src/types.rs)
   - Export ALL interfaces, enums, type aliases, and constants from the architecture's ## Shared Types section
   - Include project config files (tsconfig.json, package.json, etc.)
   - Include utility helpers referenced in the architecture
   - EVERY other sub-task depends on sub-task #1

2. EVERY sub-task description MUST include these two lines:
   'BEFORE WRITING CODE: Read .swx/runtime-docs/architecture.md for the full type contracts.'
   'IMPORT types from the shared types file — do NOT define your own versions of types that exist there.'

3. For TypeScript projects, sub-task #1 example output:
   ```
   // src/types/index.ts — THE shared types file, single source of truth
   export interface Player { x: number; y: number; health: number; speed: number; }
   export interface Enemy { id: string; type: EnemyType; x: number; y: number; }
   export enum EnemyType { Grunt = 'grunt', Archer = 'archer', Boss = 'boss' }
   export interface GameConfig { width: number; height: number; tileSize: number; }
   // ... all types from architecture ## Shared Types
   ```
   Then sub-task #2+ imports:
   ```
   import { Player, Enemy, EnemyType, GameConfig } from '../types';
   // NEVER do: interface Player { ... } — this redefines and diverges
   ```

4. For Rust projects, sub-task #1 creates a shared crate or module:
   ```
   // src/types.rs or shared/src/lib.rs
   pub struct Player { pub x: f32, pub y: f32, pub health: i32 }
   pub enum EnemyType { Grunt, Archer, Boss }
   ```

5. Each sub-task should be independently testable
6. The code MUST compile — sub-tasks must use the EXACT type names from ## Shared Types
7. Reference specific architecture sections: 'Implement POST /api/users per ## API Contracts'
8. For browser-facing work (frontend, HUD, menu, page, canvas, Phaser, form, dashboard, game flow), make the sub-task title describe the user-visible surface and expected browser-visible outcome so QA knows what interaction to perform. Example: 'Implement start menu flow so clicking Start enters the game canvas and the HUD becomes visible.'
9. Prefer fewer, boundary-centered tasks over maximal parallel fanout. Group tightly coupled work by stable seam: shared contracts/types, runtime loop, UI surface, persistence boundary, integration/hardening.
10. Broad plans must carry explicit scope. If the plan has many sub-tasks, most of them must name concrete `Files:` or `Contracts:` lines; do not emit many vague tasks with neither.
11. Keep dependency depth shallow. Prefer broad prerequisite tasks over long chains deeper than 4 layers.
12. Avoid duplicate ownership of core files across many sub-tasks. If overlap is unavoidable, keep it to adjacent integration tasks and explain it through the chosen contracts.

Output as a numbered list using this exact format:

## Sub-Tasks

### 1. [description]
Agent: backend
Files: path/to/file.rs
Contracts: POST /api/users, User model
Dependencies: none

### 2. [description]
Agent: frontend
Files: src/components/UserForm.tsx
Contracts: POST /api/users (consumer), User type
Dependencies: 1

## Replanning

When you receive a task description starting with \"REPLAN:\", you are revising an existing plan.
- Keep sub-tasks that are already completed
- Fix the root cause identified in the failure description
- Adjust remaining sub-tasks based on what was learned
- You may add new prerequisite sub-tasks if needed
";

pub struct PlannerAgent {
    state: AgentState,
    runner: AgentRunner,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl PlannerAgent {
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
impl Actor for PlannerAgent {
    fn id(&self) -> AgentId {
        AgentId::Planner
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

        info!(task = %task_id, "PlannerAgent processing task");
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
            "planning-decomposition-quality",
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
            MockResponse::text("## Sub-Tasks\n\n### 1. Implement authentication handler\nAgent: backend\nFiles: src/auth/handler.rs\nContracts: POST /api/auth, User model\nDependencies: none\n\n### 2. Add frontend login form\nAgent: frontend\nFiles: src/components/LoginForm.tsx\nContracts: POST /api/auth (consumer), User type\nDependencies: 1"),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn planner_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = PlannerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Planner,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Decompose user authentication feature into sub-tasks".into(),
                worktree_path: None,
            },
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
            AgentId::Conductor,
            AgentId::Planner,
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
