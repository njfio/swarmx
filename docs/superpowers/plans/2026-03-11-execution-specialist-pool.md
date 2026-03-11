# Execution + Specialist Pool Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the 7 remaining execution-pattern agents (Infra, Integrator, Refactor, Debug, Migrate, A11y, I18n), fix Conductor routing to include specialists, extend the TaskRouter, and register all agents in the daemon.

**Architecture:** All 7 agents are thin wrappers around `AgentRunner` with role-specific system prompts, following the identical BackendAgent pattern. The Conductor's `execution_agents()` is renamed to `routable_agents()` and extended to include `AgentPool::Specialist`. The TaskRouter gets 7 new entries in `parse_agent_name()` and `agent_domain()`.

**Tech Stack:** Rust, tokio, async-trait, swx-core, swx-llm, swx-actors

---

## Chunk 1: New Agent Implementations

### Task 1: InfraAgent

**Files:**
- Create: `crates/swx-actors/src/agents/infra.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

**Scene-setting:** Copy the BackendAgent pattern exactly. The only differences are: the `SYSTEM_PROMPT` const, the `AgentId` variant returned by `id()`, and the agent name in the log line. The struct fields, constructor, `handle()` body, test helper, and test structure are identical.

**Reference:** `crates/swx-actors/src/agents/backend.rs` — this is the template to copy.

- [ ] **Step 1: Create `infra.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are an infrastructure implementation agent. You write Dockerfiles, CI/CD pipeline configurations, infrastructure-as-code (Terraform, CloudFormation), deployment configs, and container orchestration manifests. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct InfraAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl InfraAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for InfraAgent {
    fn id(&self) -> AgentId { AgentId::Infra }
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

        info!(task = %task_id, "InfraAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would set up the Dockerfile with multi-stage builds."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn infra_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = InfraAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Infra, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Set up Dockerfile for the service".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Infra);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Dockerfile"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod infra;` to `agents/mod.rs`**

Add in alphabetical order (after `frontend`, before `perf`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- infra_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/infra.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add InfraAgent — infrastructure implementation agent"
```

---

### Task 2: IntegratorAgent

**Files:**
- Create: `crates/swx-actors/src/agents/integrator.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

**Scene-setting:** Same pattern as Task 1. Only the system prompt and AgentId differ.

- [ ] **Step 1: Create `integrator.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are an integration implementation agent. You build third-party API integrations, webhooks, OAuth flows, external service clients, and SDK wrappers. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct IntegratorAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl IntegratorAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for IntegratorAgent {
    fn id(&self) -> AgentId { AgentId::Integrator }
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

        info!(task = %task_id, "IntegratorAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would implement the Stripe webhook handler with signature verification."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn integrator_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = IntegratorAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Integrator, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Integrate Stripe webhook for payment events".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Integrator);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Stripe"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod integrator;` to `agents/mod.rs`**

Add in alphabetical order (after `infra`, before `perf`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- integrator_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/integrator.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add IntegratorAgent — third-party API integration agent"
```

---

### Task 3: RefactorAgent

**Files:**
- Create: `crates/swx-actors/src/agents/refactor.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

**Scene-setting:** First specialist agent. Same BackendAgent pattern. The only difference is this is in `AgentPool::Specialist` (handled by `AgentId::Refactor.pool()`), not `AgentPool::Execution`.

- [ ] **Step 1: Create `refactor.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a refactoring agent. You restructure existing code to improve clarity and maintainability: extract functions, rename symbols, move code between modules, split large files, and simplify complex logic. Use the provided tools to read, write, and edit files. Run tests after each change to ensure nothing breaks.";

pub struct RefactorAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl RefactorAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for RefactorAgent {
    fn id(&self) -> AgentId { AgentId::Refactor }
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

        info!(task = %task_id, "RefactorAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would extract the validation logic into a separate module."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn refactor_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = RefactorAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Refactor, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Extract validation logic into its own module".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Refactor);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("validation"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod refactor;` to `agents/mod.rs`**

Add in alphabetical order (after `planner`, before `resolver`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- refactor_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/refactor.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add RefactorAgent — code restructuring specialist agent"
```

---

### Task 4: DebugAgent

**Files:**
- Create: `crates/swx-actors/src/agents/debug_agent.rs` (note: `debug_agent` not `debug` — avoids Rust keyword; precedent: `docs_agent.rs`)
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create `debug_agent.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a debugging agent. You perform root cause analysis for failing tests and deployments. Read error logs, trace execution paths, identify failure points, and propose targeted fixes. Use the provided tools to read files, search for patterns, and run commands to reproduce and diagnose issues.";

pub struct DebugAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl DebugAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for DebugAgent {
    fn id(&self) -> AgentId { AgentId::Debug }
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

        info!(task = %task_id, "DebugAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("The test failure is caused by a race condition in the connection pool."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn debug_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = DebugAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Debug, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Debug failing connection pool test".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Debug);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("race condition"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod debug_agent;` to `agents/mod.rs`**

Add in alphabetical order (after `data`, before `docs_agent`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- debug_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/debug_agent.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add DebugAgent — root cause analysis specialist agent"
```

---

### Task 5: MigrateAgent

**Files:**
- Create: `crates/swx-actors/src/agents/migrate.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create `migrate.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a migration agent. You handle database schema migrations, API version migrations, and data format transformations. Write backwards-compatible migration scripts, update ORM models, and ensure data integrity during transitions. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct MigrateAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl MigrateAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for MigrateAgent {
    fn id(&self) -> AgentId { AgentId::Migrate }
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

        info!(task = %task_id, "MigrateAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would create an up/down migration adding the email_verified column."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn migrate_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = MigrateAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Migrate, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Add email_verified column to users table".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Migrate);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("email_verified"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod migrate;` to `agents/mod.rs`**

Add in alphabetical order (after `integrator`, before `perf`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- migrate_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/migrate.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add MigrateAgent — schema/API migration specialist agent"
```

---

### Task 6: A11yAgent

**Files:**
- Create: `crates/swx-actors/src/agents/a11y.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create `a11y.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are an accessibility agent. You audit and remediate accessibility issues: WCAG compliance, ARIA attributes, keyboard navigation, screen reader compatibility, color contrast, and focus management. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct A11yAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl A11yAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for A11yAgent {
    fn id(&self) -> AgentId { AgentId::A11y }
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

        info!(task = %task_id, "A11yAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would add ARIA labels to all interactive elements in the form."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn a11y_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = A11yAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::A11y, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Add ARIA labels to the signup form".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::A11y);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("ARIA"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod a11y;` to `agents/mod.rs`**

Add in alphabetical order (first entry, before `api`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- a11y_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/a11y.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add A11yAgent — accessibility specialist agent"
```

---

### Task 7: I18nAgent

**Files:**
- Create: `crates/swx-actors/src/agents/i18n.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create `i18n.rs` with the full agent implementation**

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are an internationalization agent. You set up i18n frameworks, extract hardcoded strings into translation files, create locale configurations, and handle pluralization, date formatting, and number formatting for multiple languages. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct I18nAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl I18nAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for I18nAgent {
    fn id(&self) -> AgentId { AgentId::I18n }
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

        info!(task = %task_id, "I18nAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);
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
            MockResponse::text("I would extract all hardcoded strings into en.json and set up i18next."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn i18n_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = I18nAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::I18n, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Extract hardcoded strings and set up i18n".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::I18n);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("i18n") || h.summary.contains("strings"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add `pub mod i18n;` to `agents/mod.rs`**

Add in alphabetical order (after `frontend`, before `infra`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- i18n_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/i18n.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add I18nAgent — internationalization specialist agent"
```

---

## Chunk 2: Conductor + TaskRouter + Daemon

### Task 8: Conductor — Rename `execution_agents()` to `routable_agents()`

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

**Scene-setting:** The Conductor's `execution_agents()` method (line ~124) filters registered agents by `AgentPool::Execution`. Specialist agents are `AgentPool::Specialist` and would never be routed to without this fix. Rename the method and extend the filter.

- [ ] **Step 1: Rename `execution_agents` to `routable_agents` and extend filter**

In `crates/swx-actors/src/conductor.rs`, find:

```rust
    /// Returns the list of registered execution agent IDs.
    fn execution_agents(&self) -> Vec<AgentId> {
        self.agents.keys()
            .filter(|id| matches!(id.pool(), swx_core::agent::AgentPool::Execution))
            .copied()
            .collect()
    }
```

Replace with:

```rust
    /// Returns the list of registered routable agent IDs (Execution + Specialist pools).
    fn routable_agents(&self) -> Vec<AgentId> {
        self.agents.keys()
            .filter(|id| matches!(id.pool(),
                swx_core::agent::AgentPool::Execution | swx_core::agent::AgentPool::Specialist
            ))
            .copied()
            .collect()
    }
```

- [ ] **Step 2: Update all call sites**

Search for `self.execution_agents()` in conductor.rs and replace each occurrence with `self.routable_agents()`. There should be exactly one call site, in the task routing logic.

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors`
Expected: All existing tests pass (no behavioral change for Execution-pool agents).

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "refactor(conductor): rename execution_agents to routable_agents, include Specialist pool"
```

---

### Task 9: TaskRouter — Extend agent recognition and fix domain overlaps

**Files:**
- Modify: `crates/swx-actors/src/router.rs`

**Scene-setting:** The TaskRouter's `parse_agent_name()` recognizes 4 agents and `agent_domain()` returns descriptions for 4 agents. Extend both to include the 7 new agents. Fix domain overlaps: remove "migrations" from Data's domain, remove "accessibility" from Frontend's domain.

- [ ] **Step 1: Extend `parse_agent_name()` with 7 new entries**

In `crates/swx-actors/src/router.rs`, find `parse_agent_name()` and replace its match body:

```rust
fn parse_agent_name(s: &str) -> Option<AgentId> {
    match s.trim().to_lowercase().as_str() {
        "frontend" | "@frontend" => Some(AgentId::Frontend),
        "backend" | "@backend" => Some(AgentId::Backend),
        "api" | "@api" => Some(AgentId::Api),
        "data" | "@data" => Some(AgentId::Data),
        "infra" | "@infra" => Some(AgentId::Infra),
        "integrator" | "@integrator" => Some(AgentId::Integrator),
        "refactor" | "@refactor" => Some(AgentId::Refactor),
        "debug" | "@debug" => Some(AgentId::Debug),
        "migrate" | "@migrate" => Some(AgentId::Migrate),
        "a11y" | "@a11y" => Some(AgentId::A11y),
        "i18n" | "@i18n" => Some(AgentId::I18n),
        _ => None,
    }
}
```

- [ ] **Step 2: Extend `agent_domain()` with 7 new entries and fix overlaps**

Replace the entire `agent_domain()` function:

```rust
/// Return the domain description for a routable agent (used in routing prompts).
fn agent_domain(id: &AgentId) -> Option<&'static str> {
    match id {
        AgentId::Frontend => Some("UI components, layouts, styling, CSS, React"),
        AgentId::Backend => Some("server logic, business rules, application code"),
        AgentId::Api => Some("REST/GraphQL endpoints, middleware, request validation, routing"),
        AgentId::Data => Some("database models, queries, schema design, ORM entities"),
        AgentId::Infra => Some("Dockerfiles, CI/CD pipelines, deployment configs, infrastructure-as-code, containers"),
        AgentId::Integrator => Some("third-party API integration, webhooks, OAuth, external service clients"),
        AgentId::Refactor => Some("code restructuring, extract/rename/move operations, simplifying complex code"),
        AgentId::Debug => Some("debugging failing tests, root cause analysis, error tracing, targeted bug fixes"),
        AgentId::Migrate => Some("database schema migrations, API version migrations, data format transformations"),
        AgentId::A11y => Some("accessibility audit, WCAG compliance, ARIA attributes, keyboard navigation"),
        AgentId::I18n => Some("internationalization, string extraction, translation files, locale formatting"),
        _ => None,
    }
}
```

Update the doc comment above `parse_agent_name` from "Only execution agents are valid routing targets" to "Execution and specialist agents are valid routing targets".

- [ ] **Step 3: Update test helper `available_agents()`**

Replace the existing `available_agents()` in the test module:

```rust
fn available_agents() -> Vec<AgentId> {
    vec![
        AgentId::Frontend, AgentId::Backend, AgentId::Api, AgentId::Data,
        AgentId::Infra, AgentId::Integrator,
        AgentId::Refactor, AgentId::Debug, AgentId::Migrate, AgentId::A11y, AgentId::I18n,
    ]
}
```

- [ ] **Step 4: Add test for new agent parsing**

Add this test to the existing `mod tests` block in `router.rs`:

```rust
    #[test]
    fn parse_agent_name_recognizes_new_agents() {
        assert_eq!(parse_agent_name("infra"), Some(AgentId::Infra));
        assert_eq!(parse_agent_name("@integrator"), Some(AgentId::Integrator));
        assert_eq!(parse_agent_name("refactor"), Some(AgentId::Refactor));
        assert_eq!(parse_agent_name("@debug"), Some(AgentId::Debug));
        assert_eq!(parse_agent_name("migrate"), Some(AgentId::Migrate));
        assert_eq!(parse_agent_name("a11y"), Some(AgentId::A11y));
        assert_eq!(parse_agent_name("@i18n"), Some(AgentId::I18n));
        assert_eq!(parse_agent_name("nonexistent"), None);
    }
```

- [ ] **Step 5: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- router`
Expected: All router tests pass (existing + new).

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/router.rs
git commit -m "feat(router): extend TaskRouter to recognize 7 new execution/specialist agents"
```

---

### Task 10: Daemon — Register all implemented agents

**Files:**
- Modify: `crates/swxd/src/main.rs`

**Scene-setting:** Currently only 6 agents are registered (Backend, Frontend, Api, Data, Reviewer, Resolver). Register all 20 implemented agents. The new agents all follow the same constructor pattern: `XxxAgent::new(gateway.clone())`.

- [ ] **Step 1: Add use statements for all new agents**

Add these imports after the existing `use swx_actors::agents::*` block at the top of `main.rs`:

```rust
use swx_actors::agents::infra::InfraAgent;
use swx_actors::agents::integrator::IntegratorAgent;
use swx_actors::agents::refactor::RefactorAgent;
use swx_actors::agents::debug_agent::DebugAgent;
use swx_actors::agents::migrate::MigrateAgent;
use swx_actors::agents::a11y::A11yAgent;
use swx_actors::agents::i18n::I18nAgent;
use swx_actors::agents::spec::SpecAgent;
use swx_actors::agents::architect::ArchitectAgent;
use swx_actors::agents::planner::PlannerAgent;
use swx_actors::agents::tester::TesterAgent;
use swx_actors::agents::security::SecurityAgent;
use swx_actors::agents::perf::PerfAgent;
use swx_actors::agents::docs_agent::DocsAgent;
```

- [ ] **Step 2: Instantiate and register all new agents**

After the existing agent registrations (after the `conductor.register_agent` block for resolver), add:

```rust
    // Execution agents
    let infra = InfraAgent::new(gateway.clone());
    let integrator = IntegratorAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(infra), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(integrator), outbox_tx.clone()));

    // Specialist agents
    let refactor = RefactorAgent::new(gateway.clone());
    let debug_ag = DebugAgent::new(gateway.clone());
    let migrate = MigrateAgent::new(gateway.clone());
    let a11y = A11yAgent::new(gateway.clone());
    let i18n = I18nAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(refactor), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(debug_ag), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(migrate), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(a11y), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(i18n), outbox_tx.clone()));

    // Planning agents
    let spec_agent = SpecAgent::new(gateway.clone());
    let architect = ArchitectAgent::new(gateway.clone());
    let planner = PlannerAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(spec_agent), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(architect), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(planner), outbox_tx.clone()));

    // Assurance agents
    let tester = TesterAgent::new(gateway.clone());
    let security = SecurityAgent::new(gateway.clone());
    let perf = PerfAgent::new(gateway.clone());
    let docs = DocsAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(tester), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(security), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(perf), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(docs), outbox_tx.clone()));
```

- [ ] **Step 3: Update agent count in log line and daemon_status**

Change `info!("6 agents registered");` to `info!("20 agents registered");`

Change `active_agents: 6,` to `active_agents: 20, // Backend, Frontend, Api, Data, Reviewer, Resolver + Infra, Integrator + 5 Specialist + 3 Planning + 4 Assurance`

- [ ] **Step 4: Run build**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo build -p swxd`
Expected: Compiles successfully.

- [ ] **Step 5: Run full workspace tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(swxd): register all 20 implemented agents at daemon startup"
```

---

### Task 11: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

**Scene-setting:** Update the swx-actors description to mention the new Execution and Specialist agents. Update the message flow diagram. Update the agent count in daemon_status.

- [ ] **Step 1: Update swx-actors description**

In the swx-actors bullet point, after the Assurance module description and before the Evolve module description, add:

```
**Execution agents**: `InfraAgent` (@infra — Dockerfiles, CI/CD, IaC), `IntegratorAgent` (@integrator — third-party API integration, webhooks). Together with Backend, Frontend, Api, Data, these form the complete Execution Pool. **Specialist agents**: `RefactorAgent` (@refactor — code restructuring), `DebugAgent` (@debug — root cause analysis), `MigrateAgent` (@migrate — schema/API migrations), `A11yAgent` (@a11y — accessibility), `I18nAgent` (@i18n — internationalization). Specialist agents use the same execution pattern (AgentRunner + tools) and are always-registered. The Conductor's `routable_agents()` method includes both Execution and Specialist pools for TaskRouter classification.
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude-md): document execution completion and specialist pool agents"
```
