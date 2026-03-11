# Planning Pool Agents Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the three Planning Pool agents (SpecAgent, ArchitectAgent, PlannerAgent) and integrate them into the Conductor's task pipeline with Gates 1-2.

**Architecture:** Planning agents follow the same Actor+AgentRunner pattern as execution agents (BackendAgent), but use a read-only tool set (read_file, list_files, search_files only). The Conductor gains a `planning_state` HashMap and branches its `handle_handoff` method to route planning agent outputs through an inline gate check → next planning stage pipeline, before dispatching sub-tasks to execution agents.

**Tech Stack:** Rust, async-trait, tokio, serde, swx-core, swx-llm (MockProvider for tests)

---

## Chunk 1: Foundation (Tasks 1-4)

### Task 1: build_planning_tools()

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs:91-103`
- Test: `crates/swx-actors/src/tools/mod.rs` (inline tests)

- [ ] **Step 1: Write the failing test**

Add to the `#[cfg(test)] mod tests` block in `crates/swx-actors/src/tools/mod.rs`:

```rust
#[test]
fn build_planning_tools_registers_read_only() {
    let dir = tempfile::tempdir().unwrap();
    let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
    let registry = build_planning_tools(sandbox);
    let defs = registry.definitions();
    assert_eq!(defs.len(), 3);
    let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
    assert!(names.contains(&"read_file"));
    assert!(names.contains(&"list_files"));
    assert!(names.contains(&"search_files"));
    // Must NOT contain write tools
    assert!(!names.contains(&"write_file"));
    assert!(!names.contains(&"edit_file"));
    assert!(!names.contains(&"run_command"));
    assert!(!names.contains(&"git_status"));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-actors build_planning_tools_registers_read_only`
Expected: FAIL — `build_planning_tools` not found

- [ ] **Step 3: Write minimal implementation**

Add this function in `crates/swx-actors/src/tools/mod.rs` right after `build_execution_tools`:

```rust
/// Create a ToolRegistry with read-only tools for planning agents.
pub fn build_planning_tools(sandbox: Arc<sandbox::Sandbox>) -> ToolRegistry {
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox)));
    registry
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p swx-actors build_planning_tools_registers_read_only`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs
git commit -m "feat(tools): add build_planning_tools() for read-only agent tool set"
```

---

### Task 2: SpecAgent

**Files:**
- Create: `crates/swx-actors/src/agents/spec.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: `crates/swx-actors/src/agents/spec.rs` (inline tests)

- [ ] **Step 1: Write the failing test**

Create `crates/swx-actors/src/agents/spec.rs` with just the test first:

```rust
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
            MockResponse::text("## Acceptance Criteria\n1. Feature works\n\n## Edge Cases\n- None\n\n## Non-Functional Requirements\n- Fast\n\n## Scope\nIn: feature\nOut: nothing"),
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
            MessagePayload::TaskAssign { description: "Add user authentication".into(), worktree_path: None },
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
            MessagePayload::Status { state: "test".into(), detail: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
```

- [ ] **Step 2: Add module export**

Add to `crates/swx-actors/src/agents/mod.rs`:

```rust
pub mod spec;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-actors spec_agent`
Expected: PASS (2 tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/spec.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add SpecAgent — requirements specification planning agent"
```

---

### Task 3: ArchitectAgent

**Files:**
- Create: `crates/swx-actors/src/agents/architect.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: `crates/swx-actors/src/agents/architect.rs` (inline tests)

- [ ] **Step 1: Write the agent with tests**

Create `crates/swx-actors/src/agents/architect.rs`:

```rust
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

const SYSTEM_PROMPT: &str = "You are an architecture assessment agent. Given a task specification and access to the codebase, produce an architecture decision with:

1. Approach — chosen implementation strategy with rationale
2. Contracts — interfaces, types, or APIs that will be created or modified
3. File Boundaries — which files/modules will be touched and by which agent
4. Risks — identified risks with severity (high/medium/low) and mitigations

Analyze existing code structure and patterns. Follow established conventions.
Output MUST use these exact markdown headers: \"## Approach\", \"## Contracts\", \"## File Boundaries\", \"## Risks\". No unmitigated high-severity risks.";

pub struct ArchitectAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl ArchitectAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for ArchitectAgent {
    fn id(&self) -> AgentId { AgentId::Architect }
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

        info!(task = %task_id, "ArchitectAgent processing task");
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
            MockResponse::text("## Approach\nUse middleware pattern\n\n## Contracts\n- AuthMiddleware trait\n\n## File Boundaries\n- src/auth.rs (backend)\n\n## Risks\n- [low] Token expiry: add refresh logic"),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn architect_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = ArchitectAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Architect, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Design auth system".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Architect);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Approach"));
            assert!(h.summary.contains("Contracts"));
        } else {
            panic!("expected Handoff payload");
        }
    }

    #[tokio::test]
    async fn architect_agent_ignores_non_task_assign() {
        let gateway = mock_gateway();
        let mut agent = ArchitectAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Architect, MessageKind::Status, TaskId::new(),
            MessagePayload::Status { state: "test".into(), detail: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
```

- [ ] **Step 2: Add module export**

Add to `crates/swx-actors/src/agents/mod.rs`:

```rust
pub mod architect;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors architect_agent`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/architect.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add ArchitectAgent — architecture assessment planning agent"
```

---

### Task 4: PlannerAgent

**Files:**
- Create: `crates/swx-actors/src/agents/planner.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: `crates/swx-actors/src/agents/planner.rs` (inline tests)

- [ ] **Step 1: Write the agent with tests**

Create `crates/swx-actors/src/agents/planner.rs`:

```rust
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
            MockResponse::text("## Sub-Tasks\n\n### 1. Add auth middleware\nAgent: backend\nFiles: src/auth.rs\nDependencies: none\n\n### 2. Add login page\nAgent: frontend\nFiles: src/pages/login.tsx\nDependencies: 1"),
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
            MessagePayload::TaskAssign { description: "Plan auth implementation".into(), worktree_path: None },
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
            MessagePayload::Status { state: "test".into(), detail: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
```

- [ ] **Step 2: Add module export**

Add to `crates/swx-actors/src/agents/mod.rs` (final state):

```rust
pub mod api;
pub mod architect;
pub mod backend;
pub mod data;
pub mod frontend;
pub mod planner;
pub mod resolver;
pub mod reviewer;
pub mod spec;
```

- [ ] **Step 3: Run all agent tests**

Run: `cargo test -p swx-actors -- spec_agent architect_agent planner_agent`
Expected: PASS (4 tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/planner.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add PlannerAgent — task decomposition planning agent"
```

---

## Chunk 2: Gate Checks & Sub-Task Parsing (Tasks 5-6)

### Task 5: Gate 1 & Gate 2 Check Functions

**Files:**
- Create: `crates/swx-actors/src/planning.rs`
- Modify: `crates/swx-actors/src/lib.rs`
- Test: `crates/swx-actors/src/planning.rs` (inline tests)

The gate checks and sub-task parsing live in a new `planning` module in swx-actors, separate from the conductor. This keeps the conductor from growing larger and makes the functions independently testable.

- [ ] **Step 1: Write failing tests for check_gate1**

Create `crates/swx-actors/src/planning.rs`:

```rust
/// Planning pipeline utilities: gate checks and sub-task parsing.

/// Check Gate 1: Spec Complete.
/// Returns Ok(()) if the spec output contains all required sections,
/// or Err(reason) describing what's missing.
pub fn check_gate1(summary: &str) -> Result<(), String> {
    let mut missing = Vec::new();

    if !summary.contains("## Acceptance Criteria") {
        missing.push("## Acceptance Criteria");
    } else {
        // Must have at least one numbered item
        let after_ac = summary.split("## Acceptance Criteria").nth(1).unwrap_or("");
        // Check for a line starting with a digit followed by a period
        let has_numbered = after_ac.lines()
            .take_while(|l| !l.starts_with("## "))
            .any(|l| {
                let trimmed = l.trim();
                trimmed.len() > 1 && trimmed.chars().next().map_or(false, |c| c.is_ascii_digit())
                    && trimmed.contains('.')
            });
        if !has_numbered {
            missing.push("## Acceptance Criteria (needs at least one numbered item)");
        }
    }

    if !summary.contains("## Edge Cases") {
        missing.push("## Edge Cases");
    }
    if !summary.contains("## Non-Functional Requirements") {
        missing.push("## Non-Functional Requirements");
    }
    if !summary.contains("## Scope") {
        missing.push("## Scope");
    }

    if missing.is_empty() {
        Ok(())
    } else {
        Err(format!("Gate 1 failed — missing sections: {}", missing.join(", ")))
    }
}

/// Check Gate 2: Architecture Approved.
/// Returns Ok(()) if the architecture output contains all required sections
/// and no unmitigated high-severity risks.
pub fn check_gate2(summary: &str) -> Result<(), String> {
    let mut missing = Vec::new();

    if !summary.contains("## Approach") {
        missing.push("## Approach");
    }
    if !summary.contains("## Contracts") {
        missing.push("## Contracts");
    }
    if !summary.contains("## File Boundaries") {
        missing.push("## File Boundaries");
    }
    if !summary.contains("## Risks") {
        missing.push("## Risks");
    }

    if !missing.is_empty() {
        return Err(format!("Gate 2 failed — missing sections: {}", missing.join(", ")));
    }

    // Check for unmitigated high-severity risks
    let risks_section = summary.split("## Risks").nth(1).unwrap_or("");
    for line in risks_section.lines() {
        let lower = line.to_lowercase();
        if lower.contains("[high]") && !lower.contains("mitigation") && !lower.contains("mitigated") {
            return Err(format!(
                "Gate 2 failed — unmitigated high-severity risk: {}",
                line.trim()
            ));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- Gate 1 tests ---

    #[test]
    fn gate1_passes_valid_spec() {
        let spec = "## Acceptance Criteria\n1. Users can log in\n2. Session persists\n\n## Edge Cases\n- Invalid password\n\n## Non-Functional Requirements\n- <200ms response\n\n## Scope\nIn: auth\nOut: OAuth";
        assert!(check_gate1(spec).is_ok());
    }

    #[test]
    fn gate1_fails_missing_section() {
        let spec = "## Acceptance Criteria\n1. Works\n\n## Edge Cases\n- None";
        let err = check_gate1(spec).unwrap_err();
        assert!(err.contains("Non-Functional Requirements"));
        assert!(err.contains("Scope"));
    }

    #[test]
    fn gate1_fails_no_numbered_items() {
        let spec = "## Acceptance Criteria\n- Users can log in\n\n## Edge Cases\n- None\n\n## Non-Functional Requirements\n- Fast\n\n## Scope\nIn: all";
        let err = check_gate1(spec).unwrap_err();
        assert!(err.contains("numbered item"));
    }

    #[test]
    fn gate1_fails_empty_input() {
        let err = check_gate1("").unwrap_err();
        assert!(err.contains("Acceptance Criteria"));
    }

    // --- Gate 2 tests ---

    #[test]
    fn gate2_passes_valid_architecture() {
        let arch = "## Approach\nMiddleware pattern\n\n## Contracts\n- AuthTrait\n\n## File Boundaries\n- src/auth.rs\n\n## Risks\n- [low] Token expiry: mitigation via refresh";
        assert!(check_gate2(arch).is_ok());
    }

    #[test]
    fn gate2_fails_missing_section() {
        let arch = "## Approach\nDo stuff\n\n## Contracts\n- Thing";
        let err = check_gate2(arch).unwrap_err();
        assert!(err.contains("File Boundaries"));
        assert!(err.contains("Risks"));
    }

    #[test]
    fn gate2_fails_unmitigated_high_risk() {
        let arch = "## Approach\nDirect DB access\n\n## Contracts\n- DbPool\n\n## File Boundaries\n- src/db.rs\n\n## Risks\n- [high] SQL injection possible\n- [low] Slow queries: add indexes";
        let err = check_gate2(arch).unwrap_err();
        assert!(err.contains("unmitigated high-severity risk"));
    }

    #[test]
    fn gate2_passes_mitigated_high_risk() {
        let arch = "## Approach\nDirect DB\n\n## Contracts\n- DbPool\n\n## File Boundaries\n- src/db.rs\n\n## Risks\n- [high] SQL injection: mitigation via parameterized queries";
        assert!(check_gate2(arch).is_ok());
    }
}
```

- [ ] **Step 2: Add module export**

Add to `crates/swx-actors/src/lib.rs`:

```rust
pub mod planning;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- gate1 gate2`
Expected: PASS (8 tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/planning.rs crates/swx-actors/src/lib.rs
git commit -m "feat(planning): add Gate 1/2 inline check functions with tests"
```

---

### Task 6: Sub-Task Parsing

**Files:**
- Modify: `crates/swx-actors/src/planning.rs`

- [ ] **Step 1: Write failing tests for parse_sub_tasks**

Add to the bottom of the `planning.rs` file (above `#[cfg(test)]`):

```rust
/// A parsed sub-task definition from PlannerAgent output.
#[derive(Debug, Clone, PartialEq)]
pub struct SubTaskDef {
    pub description: String,
    pub agent_hint: Option<String>,
    pub files: Vec<String>,
}

/// Parse PlannerAgent output into sub-task definitions.
/// Looks for `### N.` headers and extracts Agent/Files lines.
/// Falls back to a single sub-task with the entire summary if no headers found.
pub fn parse_sub_tasks(summary: &str) -> Vec<SubTaskDef> {
    let mut tasks = Vec::new();
    let mut current_desc = String::new();
    let mut current_agent: Option<String> = None;
    let mut current_files: Vec<String> = Vec::new();
    let mut in_task = false;

    for line in summary.lines() {
        // Check for ### N. header (e.g., "### 1. Add auth middleware")
        if line.starts_with("### ") {
            let after_hash = line.trim_start_matches('#').trim();
            if after_hash.chars().next().map_or(false, |c| c.is_ascii_digit()) {
                // Save previous task if any
                if in_task && !current_desc.is_empty() {
                    tasks.push(SubTaskDef {
                        description: current_desc.trim().to_string(),
                        agent_hint: current_agent.take(),
                        files: std::mem::take(&mut current_files),
                    });
                }
                // Start new task: strip "N. " prefix
                let desc = after_hash
                    .splitn(2, ". ")
                    .nth(1)
                    .unwrap_or(after_hash)
                    .to_string();
                current_desc = desc;
                in_task = true;
                continue;
            }
        }

        if in_task {
            let trimmed = line.trim();
            if let Some(agent) = trimmed.strip_prefix("Agent:") {
                current_agent = Some(agent.trim().to_lowercase());
            } else if let Some(files) = trimmed.strip_prefix("Files:") {
                current_files = files.split(',').map(|f| f.trim().to_string()).filter(|f| !f.is_empty()).collect();
            }
            // Skip Dependencies: and other lines
        }
    }

    // Push last task
    if in_task && !current_desc.is_empty() {
        tasks.push(SubTaskDef {
            description: current_desc.trim().to_string(),
            agent_hint: current_agent,
            files: current_files,
        });
    }

    // Fallback: if no tasks parsed, treat entire summary as one task
    if tasks.is_empty() && !summary.trim().is_empty() {
        tasks.push(SubTaskDef {
            description: summary.trim().to_string(),
            agent_hint: None,
            files: vec![],
        });
    }

    tasks
}
```

Add these tests to the `#[cfg(test)]` block:

```rust
    // --- Sub-task parsing tests ---

    #[test]
    fn parse_well_formed_sub_tasks() {
        let input = "## Sub-Tasks\n\n### 1. Add auth middleware\nAgent: backend\nFiles: src/auth.rs, src/middleware.rs\nDependencies: none\n\n### 2. Add login page\nAgent: frontend\nFiles: src/pages/login.tsx\nDependencies: 1";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].description, "Add auth middleware");
        assert_eq!(tasks[0].agent_hint.as_deref(), Some("backend"));
        assert_eq!(tasks[0].files, vec!["src/auth.rs", "src/middleware.rs"]);
        assert_eq!(tasks[1].description, "Add login page");
        assert_eq!(tasks[1].agent_hint.as_deref(), Some("frontend"));
    }

    #[test]
    fn parse_sub_tasks_fallback_no_headers() {
        let input = "Just implement the whole thing as a single backend task.";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].description, input);
        assert!(tasks[0].agent_hint.is_none());
        assert!(tasks[0].files.is_empty());
    }

    #[test]
    fn parse_sub_tasks_empty_input() {
        let tasks = parse_sub_tasks("");
        assert!(tasks.is_empty());
    }

    #[test]
    fn parse_sub_tasks_missing_agent_line() {
        let input = "### 1. Do the thing\nFiles: src/foo.rs\n\n### 2. Do other thing\nAgent: api";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 2);
        assert!(tasks[0].agent_hint.is_none());
        assert_eq!(tasks[0].files, vec!["src/foo.rs"]);
        assert_eq!(tasks[1].agent_hint.as_deref(), Some("api"));
    }
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-actors -- parse_sub_tasks parse_well`
Expected: PASS (4 tests)

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/src/planning.rs
git commit -m "feat(planning): add parse_sub_tasks() for PlannerAgent output parsing"
```

---

## Chunk 3: Conductor Integration (Tasks 7-8)

### Task 7: ConductorConfig planning_enabled

**Files:**
- Modify: `crates/swx-core/src/config.rs:161-178`

- [ ] **Step 1: Write the failing test**

Add to the `#[cfg(test)] mod tests` block in `crates/swx-core/src/config.rs`:

```rust
    #[test]
    fn conductor_config_planning_disabled_by_default() {
        let config = ConductorConfig::default();
        assert!(!config.planning_enabled);
    }

    #[test]
    fn conductor_config_planning_from_toml() {
        let toml_str = r#"
[conductor]
planning_enabled = true
"#;
        let project: ProjectFile = toml::from_str(toml_str).unwrap();
        assert!(project.conductor.planning_enabled);
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-core conductor_config_planning`
Expected: FAIL — `planning_enabled` field not found

- [ ] **Step 3: Add planning_enabled field**

In `crates/swx-core/src/config.rs`, modify the `ConductorConfig` struct:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConductorConfig {
    #[serde(default = "default_max_amend_attempts")]
    pub max_amend_attempts: u8,
    #[serde(default)]
    pub tree_search: TreeSearchConfig,
    #[serde(default)]
    pub planning_enabled: bool,
}
```

And update the `Default` impl:

```rust
impl Default for ConductorConfig {
    fn default() -> Self {
        Self {
            max_amend_attempts: default_max_amend_attempts(),
            tree_search: TreeSearchConfig::default(),
            planning_enabled: false,
        }
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-core conductor_config`
Expected: PASS (all conductor config tests)

- [ ] **Step 5: Run full workspace build**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo build --workspace`
Expected: BUILD SUCCESS (all struct literals using `..Default::default()` will pick up the new field automatically)

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "feat(config): add planning_enabled flag to ConductorConfig (default: false)"
```

---

### Task 8: Conductor Planning Pipeline

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`
- Test: `crates/swx-actors/tests/planning_pipeline_test.rs`

This is the largest task. It adds PlanningContext tracking and modifies `handle_task_assign` and `handle_handoff` to support the planning pipeline.

- [ ] **Step 1: Add PlanningContext struct and field to Conductor**

At the top of `crates/swx-actors/src/conductor.rs`, add the import:

```rust
use swx_core::agent::AgentPool;
use crate::planning::{check_gate1, check_gate2, parse_sub_tasks};
```

Add struct definition above the `Conductor` struct:

```rust
/// Accumulated context for tasks in the planning phase.
struct PlanningContext {
    original_description: String,
    worktree_path: Option<PathBuf>,
    spec_output: Option<String>,
    architecture_output: Option<String>,
}
```

Add field to `Conductor` struct:

```rust
    /// Tasks currently in planning phase, with accumulated context.
    planning_state: HashMap<TaskId, PlanningContext>,
```

Initialize in `Conductor::new`:

```rust
    planning_state: HashMap::new(),
```

- [ ] **Step 2: Add planning_agents_registered helper**

Add this method to `impl Conductor`:

```rust
    /// Check if all three planning agents (Spec, Architect, Planner) are registered.
    fn planning_agents_registered(&self) -> bool {
        self.agents.contains_key(&AgentId::Spec)
            && self.agents.contains_key(&AgentId::Architect)
            && self.agents.contains_key(&AgentId::Planner)
    }
```

- [ ] **Step 3: Modify handle_task_assign for planning**

In `handle_task_assign`, add planning check at the very beginning of the method, right after extracting `description`:

```rust
    async fn handle_task_assign(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let description = match &msg.payload {
            MessagePayload::TaskAssign { description, .. } => description.clone(),
            _ => return,
        };

        // Planning pipeline: if enabled and all planning agents registered, route to SpecAgent
        if self.config.planning_enabled && self.planning_agents_registered() {
            info!(task = %task_id, "planning enabled, routing to SpecAgent");
            let worktree_path = match &msg.payload {
                MessagePayload::TaskAssign { worktree_path, .. } => worktree_path.clone(),
                _ => None,
            };
            self.planning_state.insert(task_id, PlanningContext {
                original_description: description.clone(),
                worktree_path: worktree_path.clone(),
                spec_output: None,
                architecture_output: None,
            });
            let spec_msg = Message::new(
                AgentId::Conductor,
                AgentId::Spec,
                MessageKind::TaskAssign,
                task_id,
                MessagePayload::TaskAssign {
                    description,
                    worktree_path,
                },
            );
            self.route_to_agent(&spec_msg).await;
            return;
        } else if self.config.planning_enabled && !self.planning_agents_registered() {
            warn!(task = %task_id, "planning enabled but not all planning agents registered, falling through to normal routing");
        }

        // ... existing routing logic (unchanged) ...
```

- [ ] **Step 4: Modify handle_handoff for planning agents**

In `handle_handoff`, add a check at the top (right after loading the task) for planning agent handoffs:

```rust
    async fn handle_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(from = %msg.from, task = %task_id, "handoff received");

        // Planning pipeline: if handoff is from a planning agent, handle in planning flow
        if msg.from.pool() == AgentPool::Planning {
            self.handle_planning_handoff(msg).await;
            return;
        }

        // ... existing Gate 3 flow (unchanged) ...
```

- [ ] **Step 5: Add handle_planning_handoff method**

Add this new method to `impl Conductor`:

```rust
    /// Handle handoff from a planning agent (Spec, Architect, or Planner).
    async fn handle_planning_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let summary = match &msg.payload {
            MessagePayload::Handoff(h) => h.summary.clone(),
            _ => return,
        };

        match msg.from {
            AgentId::Spec => {
                // Gate 1 check
                if let Err(reason) = check_gate1(&summary) {
                    warn!(task = %task_id, %reason, "gate 1 failed");
                    self.planning_state.remove(&task_id);
                    self.escalate_to_arbiter_hold(task_id, &reason).await;
                    return;
                }

                info!(task = %task_id, "gate 1 passed, routing to ArchitectAgent");
                if let Some(ctx) = self.planning_state.get_mut(&task_id) {
                    ctx.spec_output = Some(summary.clone());

                    // Build accumulated context for architect
                    let description = format!(
                        "# Original Task\n{}\n\n# Specification\n{}",
                        ctx.original_description, summary
                    );
                    let worktree_path = ctx.worktree_path.clone();
                    let arch_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Architect,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign { description, worktree_path },
                    );
                    self.route_to_agent(&arch_msg).await;
                }
            }
            AgentId::Architect => {
                // Gate 2 check
                if let Err(reason) = check_gate2(&summary) {
                    warn!(task = %task_id, %reason, "gate 2 failed");
                    self.planning_state.remove(&task_id);
                    self.escalate_to_arbiter_hold(task_id, &reason).await;
                    return;
                }

                info!(task = %task_id, "gate 2 passed, routing to PlannerAgent");
                if let Some(ctx) = self.planning_state.get_mut(&task_id) {
                    ctx.architecture_output = Some(summary.clone());

                    // Build full accumulated context for planner
                    let description = format!(
                        "# Original Task\n{}\n\n# Specification\n{}\n\n# Architecture\n{}",
                        ctx.original_description,
                        ctx.spec_output.as_deref().unwrap_or(""),
                        summary
                    );
                    let worktree_path = ctx.worktree_path.clone();
                    let plan_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Planner,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign { description, worktree_path },
                    );
                    self.route_to_agent(&plan_msg).await;
                }
            }
            AgentId::Planner => {
                info!(task = %task_id, "planning complete, parsing sub-tasks");
                let ctx = self.planning_state.remove(&task_id);
                let sub_tasks = parse_sub_tasks(&summary);

                // Get context for sub-task descriptions
                let parent_context = if let Some(ref ctx) = ctx {
                    format!(
                        "# Parent Task\n{}\n\n# Specification\n{}\n\n# Architecture\n{}",
                        ctx.original_description,
                        ctx.spec_output.as_deref().unwrap_or(""),
                        ctx.architecture_output.as_deref().unwrap_or("")
                    )
                } else {
                    String::new()
                };

                let worktree_path = ctx.as_ref().and_then(|c| c.worktree_path.clone());

                // Get parent task's project_id for sub-tasks
                let project_id = if let Some(parent_task) = self.load_task(&task_id).await {
                    parent_task.project
                } else {
                    swx_core::id::ProjectId::new()
                };

                for sub in &sub_tasks {
                    let sub_description = if parent_context.is_empty() {
                        sub.description.clone()
                    } else {
                        format!("{}\n\n---\n\n# Sub-Task\n{}", parent_context, sub.description)
                    };

                    // Create a new Task in the store for each sub-task
                    let sub_task = Task::new(
                        sub.description.clone(),
                        sub_description.clone(),
                        project_id,
                    );
                    let sub_task_id = sub_task.id;
                    {
                        let store = self.store.lock().await;
                        if let Err(e) = store.insert_task(&sub_task) {
                            error!(error = %e, "failed to insert sub-task");
                            continue;
                        }
                    }

                    // Route sub-task directly to execution agent (skips planning pipeline)
                    self.route_sub_task(sub_task_id, &sub_description, &worktree_path, &sub.agent_hint).await;
                }

                info!(task = %task_id, count = sub_tasks.len(), "dispatched sub-tasks");
            }
            _ => {
                warn!(from = %msg.from, task = %task_id, "unexpected planning handoff source");
            }
        }
    }

    /// Route a sub-task to an execution agent, optionally using the agent hint.
    async fn route_sub_task(
        &mut self,
        task_id: TaskId,
        description: &str,
        worktree_path: &Option<PathBuf>,
        agent_hint: &Option<String>,
    ) {
        // Try to use agent hint, fall back to router classification
        let target = if let Some(hint) = agent_hint {
            match hint.as_str() {
                "frontend" => AgentId::Frontend,
                "backend" => AgentId::Backend,
                "api" => AgentId::Api,
                "data" => AgentId::Data,
                "infra" => AgentId::Infra,
                "integrator" => AgentId::Integrator,
                _ => {
                    let available = self.execution_agents();
                    if available.is_empty() { AgentId::Backend } else {
                        self.router.classify(description, &available).await
                    }
                }
            }
        } else {
            let available = self.execution_agents();
            if available.is_empty() { AgentId::Backend } else {
                self.router.classify(description, &available).await
            }
        };

        info!(task = %task_id, agent = %target, "sub-task routed");

        // Update task.agent in store
        if let Some(mut task) = self.load_task(&task_id).await {
            task.agent = Some(target);
            self.update_task_in_store(&task).await;
        }

        let routed_msg = Message::new(
            AgentId::Conductor,
            target,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: description.to_string(),
                worktree_path: worktree_path.clone(),
            },
        );
        self.route_to_agent(&routed_msg).await;
    }
```

- [ ] **Step 6: Run full workspace build**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo build --workspace`
Expected: BUILD SUCCESS

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): integrate planning pipeline with PlanningContext, gate checks, sub-task dispatch"
```

- [ ] **Step 8: Write integration test**

Create `crates/swx-actors/tests/planning_pipeline_test.rs`:

```rust
//! Integration test: full planning pipeline flow.
//! TaskAssign → SpecAgent → Gate 1 → ArchitectAgent → Gate 2 → PlannerAgent → sub-task dispatch.

use std::sync::Arc;
use std::time::Duration;

use swx_core::agent::AgentId;
use swx_core::config::ConductorConfig;
use swx_core::id::ProjectId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};

use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::agents::spec::SpecAgent;
use swx_actors::agents::architect::ArchitectAgent;
use swx_actors::agents::planner::PlannerAgent;
use swx_actors::agents::backend::BackendAgent;
use swx_actors::mailbox;

fn test_store() -> SharedStore {
    Arc::new(tokio::sync::Mutex::new(
        swx_store::db::Store::open_in_memory().unwrap(),
    ))
}

fn planning_gateway() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![
        // Response 1: SpecAgent output (passes Gate 1)
        MockResponse::text("## Acceptance Criteria\n1. Auth works\n2. Sessions persist\n\n## Edge Cases\n- Bad password\n\n## Non-Functional Requirements\n- Fast\n\n## Scope\nIn: auth\nOut: OAuth"),
        // Response 2: ArchitectAgent output (passes Gate 2)
        MockResponse::text("## Approach\nMiddleware\n\n## Contracts\n- AuthMiddleware\n\n## File Boundaries\n- src/auth.rs\n\n## Risks\n- [low] Token expiry: mitigation via refresh"),
        // Response 3: PlannerAgent output
        MockResponse::text("## Sub-Tasks\n\n### 1. Implement auth middleware\nAgent: backend\nFiles: src/auth.rs\nDependencies: none"),
        // Response 4+: BackendAgent responses (cycling)
        MockResponse::text("Implemented the auth middleware."),
    ]).with_cycling(true));
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

#[tokio::test]
async fn full_planning_pipeline_flow() {
    let gateway = planning_gateway();
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let store = test_store();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway.clone(), config);

    // Register all planning agents + backend execution agent
    let spec = SpecAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(spec), outbox_tx.clone()));

    let arch = ArchitectAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(arch), outbox_tx.clone()));

    let plan = PlannerAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(plan), outbox_tx.clone()));

    let backend = BackendAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(backend), outbox_tx.clone()));

    // Spawn conductor
    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Create task
    let mut task = Task::new("Add authentication".into(), "Implement user auth".into(), ProjectId::new());
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor, MessageKind::TaskAssign, task_id,
        MessagePayload::TaskAssign { description: "Implement user auth".into(), worktree_path: None },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for events — we should see handoffs from Spec, Architect, Planner
    // Note: route_to_agent sends directly to agent mailbox (not broadcast),
    // so we can only observe Handoffs that come back through the outbox relay.
    // The Backend's Handoff confirms the full pipeline completed.
    let mut saw_spec_handoff = false;
    let mut saw_architect_handoff = false;
    let mut saw_planner_handoff = false;
    let mut saw_backend_handoff = false;

    let timeout = tokio::time::sleep(Duration::from_secs(10));
    tokio::pin!(timeout);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    match (msg.from, msg.kind) {
                        (AgentId::Spec, MessageKind::Handoff) => saw_spec_handoff = true,
                        (AgentId::Architect, MessageKind::Handoff) => saw_architect_handoff = true,
                        (AgentId::Planner, MessageKind::Handoff) => saw_planner_handoff = true,
                        (AgentId::Backend, MessageKind::Handoff) => {
                            saw_backend_handoff = true;
                            break;
                        }
                        _ => {}
                    }
                }
            }
            _ = &mut timeout => {
                break;
            }
        }
    }

    assert!(saw_spec_handoff, "expected Spec handoff");
    assert!(saw_architect_handoff, "expected Architect handoff");
    assert!(saw_planner_handoff, "expected Planner handoff");
    assert!(saw_backend_handoff, "expected Backend handoff (sub-task completed)");
}

#[tokio::test]
async fn planning_disabled_skips_pipeline() {
    let gateway = planning_gateway();
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let store = test_store();
    let config = ConductorConfig {
        planning_enabled: false, // disabled
        ..Default::default()
    };
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway.clone(), config);

    // Register planning agents + backend
    let spec = SpecAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(spec), outbox_tx.clone()));
    let arch = ArchitectAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(arch), outbox_tx.clone()));
    let plan = PlannerAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(plan), outbox_tx.clone()));
    let backend = BackendAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(backend), outbox_tx.clone()));

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let mut task = Task::new("Add feature".into(), "Do stuff".into(), ProjectId::new());
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor, MessageKind::TaskAssign, task_id,
        MessagePayload::TaskAssign { description: "Do stuff".into(), worktree_path: None },
    );
    conductor_tx.send(msg).await.unwrap();

    // With planning disabled, task goes to Backend directly (via TaskRouter).
    // We verify by seeing the Backend Handoff (not a Spec Handoff).
    let mut saw_backend_handoff = false;
    let mut saw_spec_handoff = false;

    let timeout = tokio::time::sleep(Duration::from_secs(5));
    tokio::pin!(timeout);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    match (msg.from, msg.kind) {
                        (AgentId::Backend, MessageKind::Handoff) => {
                            saw_backend_handoff = true;
                            break;
                        }
                        (AgentId::Spec, MessageKind::Handoff) => {
                            saw_spec_handoff = true;
                            break;
                        }
                        _ => {}
                    }
                }
            }
            _ = &mut timeout => {
                break;
            }
        }
    }

    assert!(saw_backend_handoff, "expected Backend handoff (direct routing)");
    assert!(!saw_spec_handoff, "task should NOT route through Spec when planning disabled");
}

#[tokio::test]
async fn gate1_failure_escalates() {
    // SpecAgent returns output that fails Gate 1 (missing sections)
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![
        MockResponse::text("Here is my analysis. No headers."),
    ]).with_cycling(true));
    gw.add_provider("mock", mock);
    let gateway = Arc::new(gw);

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let store = test_store();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway.clone(), config);

    let spec = SpecAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(spec), outbox_tx.clone()));
    let arch = ArchitectAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(arch), outbox_tx.clone()));
    let plan = PlannerAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(plan), outbox_tx.clone()));

    let _conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let mut task = Task::new("Bad spec task".into(), "This will fail gate 1".into(), ProjectId::new());
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor, MessageKind::TaskAssign, task_id,
        MessagePayload::TaskAssign { description: "This will fail gate 1".into(), worktree_path: None },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for spec handoff to be processed, then check task state
    tokio::time::sleep(Duration::from_secs(3)).await;

    let s = store.lock().await;
    let task = s.get_task(&task_id).unwrap();
    assert!(
        matches!(task.state, TaskState::ArbiterHold { .. }),
        "expected ArbiterHold after Gate 1 failure, got {:?}",
        task.state
    );
}
```

- [ ] **Step 9: Run integration tests**

Run: `cargo test -p swx-actors --test planning_pipeline_test`
Expected: PASS (3 tests)

- [ ] **Step 10: Run full workspace test suite**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: PASS (all tests)

- [ ] **Step 11: Commit**

```bash
git add crates/swx-actors/tests/planning_pipeline_test.rs
git commit -m "test: add planning pipeline integration tests (full flow, disabled, gate failure)"
```

---

## Chunk 4: Documentation & Finalization (Task 9)

### Task 9: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update CLAUDE.md**

Update the `swx-actors` description to mention planning agents and the planning pipeline.

In the bullet point for `swx-actors`, after the line about `SolutionTreeAgent`, add:

```
**Planning module**: `check_gate1`, `check_gate2` (inline structure validation for planning pipeline), `parse_sub_tasks` (PlannerAgent output parser), `SubTaskDef` struct. Three planning agents (SpecAgent, ArchitectAgent, PlannerAgent) form a requirements-to-implementation pipeline. Conductor gains `planning_state` HashMap and `planning_enabled` config flag (default: false) for opt-in planning pipeline.
```

Update the Message Flow diagram to show the planning pipeline:

```
CLI (swx) → gRPC → swxd → Conductor → TaskRouter → Agent → LlmGateway → Claude API
                               ↑              |
                               |              | (if planning_enabled)
                               |    SpecAgent ←-+ (Gate 1)
                               |    ArchitectAgent ←-+ (Gate 2)
                               |    PlannerAgent ←-+ (sub-task dispatch)
                               |              |
                               |    Reviewer ←-+ (ReviewRequest)
                               |        |
                               +←-------+ (Status/Feedback)
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md with planning pool agents and pipeline"
```

- [ ] **Step 3: Run final full workspace test**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: PASS (all tests)
