# SwarmX Foundation Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working vertical slice — daemon + CLI that can accept a task, route it through one agent (with mock LLM), and stream output back.

**Architecture:** Rust workspace with 8 crates. Core types shared via `swx-core`. Actor framework in `swx-actors` with tokio channels for mailboxes. gRPC over Unix domain socket connects CLI to daemon. SQLite for persistence, mock LLM for testing.

**Tech Stack:** Rust 2021 edition, tokio, axum, tonic (gRPC), rusqlite, clap, serde, ulid

**Spec:** `docs/prd/2026-03-09-swarmx-prd.md`

**Scope:** This is Plan 1 of 6. Covers PRD §3-4, §6, §7, §10-11, §15, §16, §20-21. Excludes: dashboard (Plan 5), MCP (Plan 6), self-improvement (Plan 3), code intelligence (Plan 4), full agent roster (Plan 2).

---

## Chunk 1: Workspace + Core Types

### Task 1: Initialize Cargo Workspace

**Files:**
- Create: `Cargo.toml` (workspace root)
- Create: `crates/swx-core/Cargo.toml`
- Create: `crates/swx-core/src/lib.rs`

- [ ] **Step 1: Create workspace Cargo.toml**

```toml
[workspace]
resolver = "2"
members = [
    "crates/swx-core",
    "crates/swx-store",
    "crates/swx-git",
    "crates/swx-llm",
    "crates/swx-sandbox",
    "crates/swx-actors",
    "crates/swxd",
    "crates/swx",
]

[workspace.package]
edition = "2021"
license = "MIT"
repository = "https://github.com/njfio/swarmx"

[workspace.dependencies]
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
ulid = { version = "1", features = ["serde"] }
chrono = { version = "0.4", features = ["serde"] }
thiserror = "2"
anyhow = "1"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
```

- [ ] **Step 2: Create swx-core crate**

`crates/swx-core/Cargo.toml`:
```toml
[package]
name = "swx-core"
version = "0.1.0"
edition.workspace = true

[dependencies]
serde.workspace = true
serde_json.workspace = true
ulid.workspace = true
chrono.workspace = true
thiserror.workspace = true
```

`crates/swx-core/src/lib.rs`:
```rust
pub mod id;
pub mod task;
pub mod message;
pub mod agent;
pub mod artifact;
pub mod config;
```

- [ ] **Step 3: Verify workspace compiles**

Run: `cargo check -p swx-core`
Expected: Compiles (with warnings about empty modules)

- [ ] **Step 4: Commit**

```bash
git add Cargo.toml crates/swx-core/
git commit -m "chore: initialize cargo workspace with swx-core crate"
```

---

### Task 2: Core ID Types

**Files:**
- Create: `crates/swx-core/src/id.rs`

- [ ] **Step 1: Write failing test for ID types**

Add to `crates/swx-core/src/id.rs`:
```rust
use serde::{Deserialize, Serialize};
use std::fmt;
use ulid::Ulid;

macro_rules! define_id {
    ($name:ident) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
        pub struct $name(pub Ulid);

        impl $name {
            pub fn new() -> Self {
                Self(Ulid::new())
            }

            pub fn from_string(s: &str) -> Result<Self, ulid::DecodeError> {
                Ok(Self(Ulid::from_string(s)?))
            }

            pub fn timestamp_ms(&self) -> u64 {
                self.0.timestamp_ms()
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "{}", self.0)
            }
        }

        impl Default for $name {
            fn default() -> Self {
                Self::new()
            }
        }
    };
}

define_id!(TaskId);
define_id!(EpicId);
define_id!(MessageId);
define_id!(ProjectId);
define_id!(WorktreeId);

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct SkillId(pub String);

impl fmt::Display for SkillId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_id_roundtrip() {
        let id = TaskId::new();
        let s = id.to_string();
        let parsed = TaskId::from_string(&s).unwrap();
        assert_eq!(id, parsed);
    }

    #[test]
    fn task_id_serde_json() {
        let id = TaskId::new();
        let json = serde_json::to_string(&id).unwrap();
        let parsed: TaskId = serde_json::from_str(&json).unwrap();
        assert_eq!(id, parsed);
    }

    #[test]
    fn task_id_has_timestamp() {
        let before = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64;
        let id = TaskId::new();
        let after = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64;
        assert!(id.timestamp_ms() >= before);
        assert!(id.timestamp_ms() <= after);
    }

    #[test]
    fn skill_id_display() {
        let id = SkillId("code-change-verification".to_string());
        assert_eq!(id.to_string(), "code-change-verification");
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-core -- id`
Expected: 4 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-core/src/id.rs
git commit -m "feat(core): add ULID-based ID types with serde support"
```

---

### Task 3: AgentId Enum

**Files:**
- Create: `crates/swx-core/src/agent.rs`

- [ ] **Step 1: Write AgentId enum with tests**

```rust
use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentId {
    // Orchestration
    Conductor,
    // Planning
    Spec,
    Architect,
    Planner,
    // Execution
    Frontend,
    Backend,
    Api,
    Data,
    Infra,
    Integrator,
    // Specialist (on-demand)
    Refactor,
    Debug,
    Migrate,
    A11y,
    I18n,
    // Assurance
    Tester,
    Reviewer,
    Security,
    Perf,
    Docs,
    // Delivery
    Merger,
    Resolver,
    // Evolution
    Reflection,
    SkillEvolver,
    ScaffoldEvolver,
    MemoryConsolidator,
}

impl fmt::Display for AgentId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = serde_json::to_value(self)
            .ok()
            .and_then(|v| v.as_str().map(String::from))
            .unwrap_or_else(|| format!("{:?}", self));
        write!(f, "@{}", s)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Idle,
    Activated,
    Executing,
    Handoff,
    Crashed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentPool {
    Orchestration,
    Planning,
    Execution,
    Specialist,
    Assurance,
    Delivery,
    Evolve,
}

impl AgentId {
    pub fn pool(&self) -> AgentPool {
        match self {
            Self::Conductor => AgentPool::Orchestration,
            Self::Spec | Self::Architect | Self::Planner => AgentPool::Planning,
            Self::Frontend | Self::Backend | Self::Api
            | Self::Data | Self::Infra | Self::Integrator => AgentPool::Execution,
            Self::Refactor | Self::Debug | Self::Migrate
            | Self::A11y | Self::I18n => AgentPool::Specialist,
            Self::Tester | Self::Reviewer | Self::Security
            | Self::Perf | Self::Docs => AgentPool::Assurance,
            Self::Merger | Self::Resolver => AgentPool::Delivery,
            Self::Reflection | Self::SkillEvolver
            | Self::ScaffoldEvolver | Self::MemoryConsolidator => AgentPool::Evolve,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_id_display() {
        assert_eq!(AgentId::Backend.to_string(), "@backend");
        assert_eq!(AgentId::SkillEvolver.to_string(), "@skill_evolver");
    }

    #[test]
    fn agent_id_serde_roundtrip() {
        let id = AgentId::Frontend;
        let json = serde_json::to_string(&id).unwrap();
        assert_eq!(json, "\"frontend\"");
        let parsed: AgentId = serde_json::from_str(&json).unwrap();
        assert_eq!(id, parsed);
    }

    #[test]
    fn agent_pool_mapping() {
        assert_eq!(AgentId::Conductor.pool(), AgentPool::Orchestration);
        assert_eq!(AgentId::Frontend.pool(), AgentPool::Execution);
        assert_eq!(AgentId::Tester.pool(), AgentPool::Assurance);
        assert_eq!(AgentId::Merger.pool(), AgentPool::Delivery);
        assert_eq!(AgentId::Reflection.pool(), AgentPool::Evolve);
        assert_eq!(AgentId::Refactor.pool(), AgentPool::Specialist);
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-core -- agent`
Expected: 3 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-core/src/agent.rs
git commit -m "feat(core): add AgentId enum with pool mapping"
```

---

### Task 4: Task and TaskState Types

**Files:**
- Create: `crates/swx-core/src/task.rs`

- [ ] **Step 1: Write Task types with state machine tests**

```rust
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

use crate::agent::AgentId;
use crate::artifact::Artifact;
use crate::id::{EpicId, ProjectId, SkillId, TaskId, WorktreeId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Critical,
    High,
    Normal,
    Low,
}

impl Default for Priority {
    fn default() -> Self {
        Self::Normal
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum TaskState {
    Created,
    Assigned,
    InProgress,
    InReview,
    Approved,
    Merged,
    Verified,
    Closed,
    Blocked { reason: String },
    Escalated { reason: String },
    ArbiterHold { reason: String },
    Cancelled,
    Amending { attempt: u8 },
    Reverting,
}

impl TaskState {
    /// Returns valid next states from current state.
    pub fn valid_transitions(&self) -> Vec<TaskState> {
        use TaskState::*;
        match self {
            Created => vec![Assigned, Cancelled],
            Assigned => vec![InProgress, Blocked { reason: String::new() }, Cancelled],
            InProgress => vec![
                InReview,
                Blocked { reason: String::new() },
                Escalated { reason: String::new() },
                ArbiterHold { reason: String::new() },
                Cancelled,
            ],
            InReview => vec![
                Approved,
                Amending { attempt: 0 },
                ArbiterHold { reason: String::new() },
            ],
            Approved => vec![Merged, ArbiterHold { reason: String::new() }],
            Merged => vec![Verified, Reverting],
            Verified => vec![Closed],
            Amending { .. } => vec![InProgress],
            Blocked { .. } => vec![Assigned, Cancelled],
            Escalated { .. } => vec![Assigned, Cancelled],
            ArbiterHold { .. } => vec![Assigned, InProgress, Cancelled],
            Reverting => vec![Amending { attempt: 0 }, Cancelled],
            Closed | Cancelled => vec![],
        }
    }

    pub fn can_transition_to(&self, target: &TaskState) -> bool {
        self.valid_transitions().iter().any(|s| {
            std::mem::discriminant(s) == std::mem::discriminant(target)
        })
    }

    pub fn is_terminal(&self) -> bool {
        matches!(self, TaskState::Closed | TaskState::Cancelled)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: TaskId,
    pub epic: Option<EpicId>,
    pub title: String,
    pub description: String,
    pub agent: Option<AgentId>,
    pub state: TaskState,
    pub priority: Priority,
    pub acceptance_criteria: Vec<String>,
    pub inputs: Vec<Artifact>,
    pub outputs: Vec<Artifact>,
    pub constraints: Vec<String>,
    pub context_files: Vec<PathBuf>,
    pub depends_on: Vec<TaskId>,
    pub blocks: Vec<TaskId>,
    pub project: ProjectId,
    pub worktree: Option<WorktreeId>,
    pub branch: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub token_budget: Option<u64>,
    pub tokens_used: u64,
}

impl Task {
    pub fn new(title: String, description: String, project: ProjectId) -> Self {
        let now = Utc::now();
        Self {
            id: TaskId::new(),
            epic: None,
            title,
            description,
            agent: None,
            state: TaskState::Created,
            priority: Priority::default(),
            acceptance_criteria: vec![],
            inputs: vec![],
            outputs: vec![],
            constraints: vec![],
            context_files: vec![],
            depends_on: vec![],
            blocks: vec![],
            project,
            worktree: None,
            branch: None,
            created_at: now,
            updated_at: now,
            token_budget: None,
            tokens_used: 0,
        }
    }

    pub fn transition(&mut self, new_state: TaskState) -> Result<(), TaskTransitionError> {
        if !self.state.can_transition_to(&new_state) {
            return Err(TaskTransitionError {
                from: self.state.clone(),
                to: new_state,
            });
        }
        self.state = new_state;
        self.updated_at = Utc::now();
        Ok(())
    }
}

#[derive(Debug, thiserror::Error)]
#[error("invalid task transition from {from:?} to {to:?}")]
pub struct TaskTransitionError {
    pub from: TaskState,
    pub to: TaskState,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_state_created_to_assigned() {
        let state = TaskState::Created;
        assert!(state.can_transition_to(&TaskState::Assigned));
    }

    #[test]
    fn task_state_created_cannot_skip_to_merged() {
        let state = TaskState::Created;
        assert!(!state.can_transition_to(&TaskState::Merged));
    }

    #[test]
    fn task_state_closed_is_terminal() {
        assert!(TaskState::Closed.is_terminal());
        assert!(TaskState::Cancelled.is_terminal());
        assert!(!TaskState::InProgress.is_terminal());
    }

    #[test]
    fn task_transition_updates_state() {
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        assert!(matches!(task.state, TaskState::Created));
        task.transition(TaskState::Assigned).unwrap();
        assert!(matches!(task.state, TaskState::Assigned));
    }

    #[test]
    fn task_transition_rejects_invalid() {
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        let result = task.transition(TaskState::Merged);
        assert!(result.is_err());
    }

    #[test]
    fn task_state_serde_roundtrip() {
        let state = TaskState::Blocked { reason: "waiting on API".into() };
        let json = serde_json::to_string(&state).unwrap();
        let parsed: TaskState = serde_json::from_str(&json).unwrap();
        assert_eq!(state, parsed);
    }

    #[test]
    fn arbiter_hold_transition() {
        let state = TaskState::InProgress;
        assert!(state.can_transition_to(&TaskState::ArbiterHold {
            reason: "veto".into()
        }));
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-core -- task`
Expected: 7 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-core/src/task.rs
git commit -m "feat(core): add Task type with state machine transitions"
```

---

### Task 5: Message, Artifact, and Remaining Core Types

**Files:**
- Create: `crates/swx-core/src/message.rs`
- Create: `crates/swx-core/src/artifact.rs`

- [ ] **Step 1: Write Artifact types**

`crates/swx-core/src/artifact.rs`:
```rust
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactAction {
    Created,
    Modified,
    Reviewed,
    Deleted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
/// SHA-256 checksum as hex string.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sha256(pub String);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Artifact {
    pub path: PathBuf,
    pub action: ArtifactAction,
    pub checksum: Sha256,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeLocation {
    pub file: PathBuf,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub function: Option<String>,
    pub symbol: Option<String>,
}
```

- [ ] **Step 2: Write Message types**

`crates/swx-core/src/message.rs`:
```rust
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::agent::AgentId;
use crate::artifact::{Artifact, CodeLocation};
use crate::id::{MessageId, TaskId};
use crate::task::Priority;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: MessageId,
    pub timestamp: DateTime<Utc>,
    pub from: AgentId,
    pub to: AgentId,
    pub kind: MessageKind,
    pub task_ref: TaskId,
    pub priority: Priority,
    pub persisted: bool,
    pub payload: MessagePayload,
}

impl Message {
    pub fn new(
        from: AgentId,
        to: AgentId,
        kind: MessageKind,
        task_ref: TaskId,
        payload: MessagePayload,
    ) -> Self {
        Self {
            id: MessageId::new(),
            timestamp: Utc::now(),
            from,
            to,
            kind,
            task_ref,
            priority: Priority::Normal,
            persisted: true,
            payload,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MessageKind {
    TaskAssign,
    Handoff,
    Feedback,
    Query,
    Escalation,
    Status,
    ToolRequest,
    ArbiterCommand,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum MessagePayload {
    TaskAssign {
        description: String,
    },
    Handoff(Handoff),
    Feedback(Feedback),
    Query {
        question: String,
    },
    Escalation {
        reason: String,
        context: String,
    },
    Status {
        state: String,
        detail: Option<String>,
    },
    ArbiterCommand(ArbiterCommand),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Handoff {
    pub summary: String,
    pub artifacts: Vec<Artifact>,
    pub limitations: Vec<String>,
    pub next_focus: Vec<String>,
    pub deviations: Vec<String>,
    /// Verification report from code-change-verification skill. Populated in Plan 2+.
    pub verification_report: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Blocker,
    Major,
    Minor,
    Suggestion,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Feedback {
    pub severity: Severity,
    pub location: CodeLocation,
    pub description: String,
    pub evidence: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "command", rename_all = "snake_case")]
pub enum ArbiterCommand {
    Redirect { message: String },
    Pause,
    Resume,
    Veto { reason: String, revert: bool },
    LiftVeto,
    Approve,
    Reject { reason: String },
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::id::TaskId;

    #[test]
    fn message_serde_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "implement auth".into(),
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert_eq!(msg.from, parsed.from);
    }

    #[test]
    fn handoff_payload_serde() {
        let payload = MessagePayload::Handoff(Handoff {
            summary: "done".into(),
            artifacts: vec![],
            limitations: vec!["no tests yet".into()],
            next_focus: vec!["add tests".into()],
            deviations: vec![],
            verification_report: None,
        });
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"handoff\""));
    }

    #[test]
    fn arbiter_veto_serde() {
        let cmd = ArbiterCommand::Veto {
            reason: "breaks API".into(),
            revert: true,
        };
        let json = serde_json::to_string(&cmd).unwrap();
        assert!(json.contains("\"revert\":true"));
    }
}
```

- [ ] **Step 3: Run all core tests**

Run: `cargo test -p swx-core`
Expected: All tests pass (ID: 4, agent: 3, task: 7, message: 3, artifact: 0 = 17 total)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-core/src/message.rs crates/swx-core/src/artifact.rs
git commit -m "feat(core): add Message, Artifact, and Handoff types"
```

---

### Task 6: Configuration Types

**Files:**
- Create: `crates/swx-core/src/config.rs`
- Modify: `crates/swx-core/Cargo.toml` (add `toml` dep)

- [ ] **Step 1: Add toml dependency**

Add to `crates/swx-core/Cargo.toml` under `[dependencies]`:
```toml
toml = "0.8"
```

- [ ] **Step 2: Write config types with parsing test**

`crates/swx-core/src/config.rs`:
```rust
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Config {
    pub daemon: DaemonConfig,
    pub llm: LlmConfig,
    pub sandbox: SandboxConfig,
    #[serde(default)]
    pub evolution: EvolutionConfig,
    #[serde(default)]
    pub indexer: IndexerConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonConfig {
    #[serde(default = "default_socket")]
    pub socket: PathBuf,
    #[serde(default = "default_http_port")]
    pub http_port: u16,
    #[serde(default = "default_log_level")]
    pub log_level: String,
}

fn default_socket() -> PathBuf {
    let uid = unsafe { libc::getuid() };
    PathBuf::from(format!("/run/user/{}/swx.sock", uid))
}

fn default_http_port() -> u16 { 7443 }
fn default_log_level() -> String { "info".into() }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmConfig {
    pub default_provider: String,
    pub default_model: String,
    #[serde(default)]
    pub session_budget: Option<u64>,
    #[serde(default = "default_task_budget")]
    pub task_budget_default: u64,
    #[serde(default = "default_alert_threshold")]
    pub alert_threshold: f64,
    #[serde(default)]
    pub claude: Option<ClaudeConfig>,
    #[serde(default)]
    pub model_routing: HashMap<String, String>,
}

fn default_task_budget() -> u64 { 500_000 }
fn default_alert_threshold() -> f64 { 0.8 }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClaudeConfig {
    #[serde(default = "default_api_key_env")]
    pub api_key_env: String,
    #[serde(default = "default_max_concurrent")]
    pub max_concurrent_requests: usize,
}

fn default_api_key_env() -> String { "ANTHROPIC_API_KEY".into() }
fn default_max_concurrent() -> usize { 8 }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SandboxConfig {
    #[serde(default = "default_pool_size")]
    pub worktree_pool_size: usize,
    #[serde(default = "default_max_cpu")]
    pub max_cpu_per_agent: usize,
    #[serde(default = "default_max_ram")]
    pub max_ram_per_agent: String,
    #[serde(default = "default_timeout")]
    pub command_timeout: String,
}

fn default_pool_size() -> usize { 6 }
fn default_max_cpu() -> usize { 2 }
fn default_max_ram() -> String { "4GB".into() }
fn default_timeout() -> String { "30m".into() }

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EvolutionConfig {
    #[serde(default = "default_true")]
    pub auto_apply_enabled: bool,
    #[serde(default)]
    pub arbiter_approval_required: Vec<String>,
    #[serde(default = "default_rollback_threshold")]
    pub rollback_threshold: f64,
}

fn default_true() -> bool { true }
fn default_rollback_threshold() -> f64 { 0.1 }

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct IndexerConfig {
    #[serde(default = "default_embedding_model")]
    pub embedding_model: String,
    #[serde(default = "default_chunk_max")]
    pub chunk_max_tokens: usize,
    #[serde(default = "default_true")]
    pub reindex_on_change: bool,
}

fn default_embedding_model() -> String { "voyage-code-3".into() }
fn default_chunk_max() -> usize { 512 }

impl Config {
    pub fn load(path: &Path) -> anyhow::Result<Self> {
        let content = std::fs::read_to_string(path)?;
        let config: Config = toml::from_str(&content)?;
        Ok(config)
    }

    pub fn default_path() -> PathBuf {
        dirs().join("config.toml")
    }
}

/// Returns ~/.swx/ directory path
pub fn dirs() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    PathBuf::from(home).join(".swx")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_CONFIG: &str = r#"
[daemon]
http_port = 7443
log_level = "info"

[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
session_budget = 5_000_000
task_budget_default = 500_000

[llm.claude]
api_key_env = "ANTHROPIC_API_KEY"
max_concurrent_requests = 8

[llm.model_routing]
spec = "claude-opus-4-6"
tester = "claude-sonnet-4-6"

[sandbox]
worktree_pool_size = 6
max_cpu_per_agent = 2
max_ram_per_agent = "4GB"
command_timeout = "30m"

[evolution]
auto_apply_enabled = true
rollback_threshold = 0.1

[indexer]
embedding_model = "voyage-code-3"
chunk_max_tokens = 512
"#;

    #[test]
    fn parse_sample_config() {
        let config: Config = toml::from_str(SAMPLE_CONFIG).unwrap();
        assert_eq!(config.daemon.http_port, 7443);
        assert_eq!(config.llm.default_model, "claude-opus-4-6");
        assert_eq!(config.llm.session_budget, Some(5_000_000));
        assert_eq!(config.sandbox.worktree_pool_size, 6);
        assert_eq!(config.llm.model_routing.get("tester").unwrap(), "claude-sonnet-4-6");
    }

    #[test]
    fn config_defaults() {
        let minimal = r#"
[daemon]
[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
[sandbox]
"#;
        let config: Config = toml::from_str(minimal).unwrap();
        assert_eq!(config.daemon.http_port, 7443);
        assert_eq!(config.sandbox.worktree_pool_size, 6);
        assert_eq!(config.llm.task_budget_default, 500_000);
    }
}
```

- [ ] **Step 3: Add libc dependency to swx-core Cargo.toml**

Add under `[dependencies]`:
```toml
libc = "0.2"
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-core -- config`
Expected: 2 tests pass

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/
git commit -m "feat(core): add Config types with TOML parsing"
```

---

## Chunk 2: Storage Layer (SQLite)

### Task 7: SQLite Database Setup

**Files:**
- Create: `crates/swx-store/Cargo.toml`
- Create: `crates/swx-store/src/lib.rs`
- Create: `crates/swx-store/src/db.rs`

- [ ] **Step 1: Create swx-store crate**

`crates/swx-store/Cargo.toml`:
```toml
[package]
name = "swx-store"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
rusqlite = { version = "0.32", features = ["bundled", "serde_json"] }
serde.workspace = true
serde_json.workspace = true
chrono.workspace = true
thiserror.workspace = true
tracing.workspace = true
```

`crates/swx-store/src/lib.rs`:
```rust
pub mod db;
pub mod tasks;
pub mod messages;
pub mod events;
```

- [ ] **Step 2: Write database initialization with migration**

`crates/swx-store/src/db.rs`:
```rust
use rusqlite::Connection;
use std::path::Path;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum StoreError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("not found: {0}")]
    NotFound(String),
}

pub type StoreResult<T> = Result<T, StoreError>;

pub struct Store {
    pub(crate) conn: Connection,
}

impl Store {
    pub fn open(path: &Path) -> StoreResult<Self> {
        let conn = Connection::open(path)?;
        let store = Self { conn };
        store.initialize()?;
        Ok(store)
    }

    pub fn open_in_memory() -> StoreResult<Self> {
        let conn = Connection::open_in_memory()?;
        let store = Self { conn };
        store.initialize()?;
        Ok(store)
    }

    fn initialize(&self) -> StoreResult<()> {
        self.conn.execute_batch("PRAGMA journal_mode=WAL;")?;
        self.conn.execute_batch("PRAGMA foreign_keys=ON;")?;
        self.migrate()?;
        Ok(())
    }

    fn migrate(&self) -> StoreResult<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_version (
                version INTEGER PRIMARY KEY
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                epic_id TEXT,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                agent TEXT,
                state TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'normal',
                project_id TEXT NOT NULL,
                worktree_id TEXT,
                branch TEXT,
                token_budget INTEGER,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                data TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                from_agent TEXT NOT NULL,
                to_agent TEXT NOT NULL,
                kind TEXT NOT NULL,
                task_ref TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'normal',
                payload TEXT NOT NULL,
                FOREIGN KEY (task_ref) REFERENCES tasks(id)
            );

            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                kind TEXT NOT NULL,
                task_id TEXT,
                agent_id TEXT,
                data TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_tasks_state ON tasks(state);
            CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
            CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_ref);
            CREATE INDEX IF NOT EXISTS idx_events_task ON events(task_id);
            CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
            "
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_in_memory() {
        let store = Store::open_in_memory().unwrap();
        // Verify tables exist
        let count: i64 = store.conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='tasks'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn wal_mode_enabled() {
        let store = Store::open_in_memory().unwrap();
        let mode: String = store.conn
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        // In-memory databases use "memory" mode, not WAL
        assert!(mode == "wal" || mode == "memory");
    }
}
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-store -- db`
Expected: 2 tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-store/
git commit -m "feat(store): add SQLite database setup with WAL mode"
```

---

### Task 8: Task CRUD Operations

**Files:**
- Create: `crates/swx-store/src/tasks.rs`

- [ ] **Step 1: Write task storage with tests**

`crates/swx-store/src/tasks.rs`:
```rust
use rusqlite::params;
use swx_core::id::{ProjectId, TaskId};
use swx_core::task::{Task, TaskState};

use crate::db::{Store, StoreError, StoreResult};

impl Store {
    pub fn insert_task(&self, task: &Task) -> StoreResult<()> {
        let data = serde_json::to_string(task)?;
        let state_json = serde_json::to_string(&task.state)?;
        let priority_json = serde_json::to_string(&task.priority)?;
        let agent_json = task.agent.map(|a| serde_json::to_string(&a).unwrap());

        self.conn.execute(
            "INSERT INTO tasks (id, epic_id, title, description, agent, state, priority,
             project_id, worktree_id, branch, token_budget, tokens_used, data, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                task.id.to_string(),
                task.epic.map(|e| e.to_string()),
                task.title,
                task.description,
                agent_json,
                state_json,
                priority_json,
                task.project.to_string(),
                task.worktree.map(|w| w.to_string()),
                task.branch,
                task.token_budget,
                task.tokens_used,
                data,
                task.created_at.to_rfc3339(),
                task.updated_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_task(&self, id: &TaskId) -> StoreResult<Task> {
        let data: String = self.conn.query_row(
            "SELECT data FROM tasks WHERE id = ?1",
            params![id.to_string()],
            |row| row.get(0),
        ).map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                StoreError::NotFound(format!("task {}", id))
            }
            other => StoreError::Db(other),
        })?;
        let task: Task = serde_json::from_str(&data)?;
        Ok(task)
    }

    pub fn update_task(&self, task: &Task) -> StoreResult<()> {
        let data = serde_json::to_string(task)?;
        let state_json = serde_json::to_string(&task.state)?;
        let agent_json = task.agent.map(|a| serde_json::to_string(&a).unwrap());

        let rows = self.conn.execute(
            "UPDATE tasks SET agent = ?1, state = ?2, tokens_used = ?3,
             data = ?4, updated_at = ?5 WHERE id = ?6",
            params![
                agent_json,
                state_json,
                task.tokens_used,
                data,
                task.updated_at.to_rfc3339(),
                task.id.to_string(),
            ],
        )?;
        if rows == 0 {
            return Err(StoreError::NotFound(format!("task {}", task.id)));
        }
        Ok(())
    }

    pub fn list_tasks(
        &self,
        project: Option<&ProjectId>,
        state_filter: Option<&str>,
    ) -> StoreResult<Vec<Task>> {
        let mut sql = "SELECT data FROM tasks WHERE 1=1".to_string();
        let mut param_values: Vec<Box<dyn rusqlite::types::ToSql>> = vec![];

        if let Some(pid) = project {
            sql.push_str(&format!(" AND project_id = ?{}", param_values.len() + 1));
            param_values.push(Box::new(pid.to_string()));
        }
        if let Some(state) = state_filter {
            sql.push_str(&format!(" AND state LIKE ?{}", param_values.len() + 1));
            param_values.push(Box::new(format!("%{}%", state)));
        }
        sql.push_str(" ORDER BY created_at DESC");

        let params_refs: Vec<&dyn rusqlite::types::ToSql> =
            param_values.iter().map(|b| b.as_ref()).collect();

        let mut stmt = self.conn.prepare(&sql)?;
        let tasks = stmt
            .query_map(params_refs.as_slice(), |row| {
                let data: String = row.get(0)?;
                Ok(data)
            })?
            .filter_map(|r| r.ok())
            .filter_map(|data| serde_json::from_str::<Task>(&data).ok())
            .collect();
        Ok(tasks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;
    use swx_core::task::Task;

    fn test_store() -> Store {
        Store::open_in_memory().unwrap()
    }

    #[test]
    fn insert_and_get_task() {
        let store = test_store();
        let project = ProjectId::new();
        let task = Task::new("test task".into(), "do something".into(), project);
        store.insert_task(&task).unwrap();
        let loaded = store.get_task(&task.id).unwrap();
        assert_eq!(loaded.id, task.id);
        assert_eq!(loaded.title, "test task");
    }

    #[test]
    fn get_nonexistent_task() {
        let store = test_store();
        let result = store.get_task(&TaskId::new());
        assert!(matches!(result, Err(StoreError::NotFound(_))));
    }

    #[test]
    fn update_task_state() {
        let store = test_store();
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        store.insert_task(&task).unwrap();
        task.transition(TaskState::Assigned).unwrap();
        store.update_task(&task).unwrap();
        let loaded = store.get_task(&task.id).unwrap();
        assert!(matches!(loaded.state, TaskState::Assigned));
    }

    #[test]
    fn list_tasks_by_project() {
        let store = test_store();
        let p1 = ProjectId::new();
        let p2 = ProjectId::new();
        store.insert_task(&Task::new("a".into(), "d".into(), p1)).unwrap();
        store.insert_task(&Task::new("b".into(), "d".into(), p1)).unwrap();
        store.insert_task(&Task::new("c".into(), "d".into(), p2)).unwrap();

        let tasks = store.list_tasks(Some(&p1), None).unwrap();
        assert_eq!(tasks.len(), 2);
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-store -- tasks`
Expected: 4 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-store/src/tasks.rs
git commit -m "feat(store): add task CRUD operations"
```

---

### Task 9: Message Storage and Event Log

**Files:**
- Create: `crates/swx-store/src/messages.rs`
- Create: `crates/swx-store/src/events.rs`

- [ ] **Step 1: Write message storage**

`crates/swx-store/src/messages.rs`:
```rust
use rusqlite::params;
use swx_core::id::{MessageId, TaskId};
use swx_core::message::Message;

use crate::db::{Store, StoreResult};

impl Store {
    pub fn insert_message(&self, msg: &Message) -> StoreResult<()> {
        let payload = serde_json::to_string(&msg.payload)?;
        let kind = serde_json::to_string(&msg.kind)?;
        let priority = serde_json::to_string(&msg.priority)?;

        self.conn.execute(
            "INSERT INTO messages (id, timestamp, from_agent, to_agent, kind, task_ref, priority, payload)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                msg.id.to_string(),
                msg.timestamp.to_rfc3339(),
                serde_json::to_string(&msg.from)?,
                serde_json::to_string(&msg.to)?,
                kind,
                msg.task_ref.to_string(),
                priority,
                payload,
            ],
        )?;
        Ok(())
    }

    pub fn get_messages_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<Message>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, timestamp, from_agent, to_agent, kind, task_ref, priority, payload
             FROM messages WHERE task_ref = ?1 ORDER BY timestamp ASC"
        )?;
        let messages = stmt.query_map(params![task_id.to_string()], |row| {
            let id: String = row.get(0)?;
            let timestamp: String = row.get(1)?;
            let from: String = row.get(2)?;
            let to: String = row.get(3)?;
            let kind: String = row.get(4)?;
            let task_ref: String = row.get(5)?;
            let priority: String = row.get(6)?;
            let payload: String = row.get(7)?;
            Ok((id, timestamp, from, to, kind, task_ref, priority, payload))
        })?
        .filter_map(|r| r.ok())
        .filter_map(|(id, ts, from, to, kind, task_ref, priority, payload)| {
            Some(Message {
                id: MessageId::from_string(&id).ok()?,
                timestamp: ts.parse().ok()?,
                from: serde_json::from_str(&from).ok()?,
                to: serde_json::from_str(&to).ok()?,
                kind: serde_json::from_str(&kind).ok()?,
                task_ref: TaskId::from_string(&task_ref).ok()?,
                priority: serde_json::from_str(&priority).ok()?,
                payload: serde_json::from_str(&payload).ok()?,
            })
        })
        .collect();
        Ok(messages)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::agent::AgentId;
    use swx_core::message::{MessageKind, MessagePayload};

    #[test]
    fn insert_and_query_messages() {
        let store = Store::open_in_memory().unwrap();
        let task_id = TaskId::new();

        // Insert parent task first (FK constraint)
        let task = swx_core::task::Task::new("t".into(), "d".into(), swx_core::id::ProjectId::new());
        let mut task_with_id = task;
        task_with_id.id = task_id;
        store.insert_task(&task_with_id).unwrap();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign { description: "do it".into() },
        );
        store.insert_message(&msg).unwrap();

        let loaded = store.get_messages_for_task(&task_id).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].from, AgentId::Conductor);
    }
}
```

- [ ] **Step 2: Write event log**

`crates/swx-store/src/events.rs`:
```rust
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use swx_core::agent::AgentId;
use swx_core::id::TaskId;

use crate::db::{Store, StoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Event {
    pub id: i64,
    pub timestamp: String,
    pub kind: String,
    pub task_id: Option<String>,
    pub agent_id: Option<String>,
    pub data: serde_json::Value,
}

impl Store {
    pub fn append_event(
        &self,
        kind: &str,
        task_id: Option<&TaskId>,
        agent_id: Option<&AgentId>,
        data: &serde_json::Value,
    ) -> StoreResult<i64> {
        self.conn.execute(
            "INSERT INTO events (timestamp, kind, task_id, agent_id, data)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Utc::now().to_rfc3339(),
                kind,
                task_id.map(|t| t.to_string()),
                agent_id.map(|a| serde_json::to_string(a).unwrap()),
                serde_json::to_string(data)?,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_events_for_task(&self, task_id: &TaskId, limit: usize) -> StoreResult<Vec<Event>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, timestamp, kind, task_id, agent_id, data
             FROM events WHERE task_id = ?1
             ORDER BY id DESC LIMIT ?2"
        )?;
        let events = stmt.query_map(params![task_id.to_string(), limit as i64], |row| {
            Ok(Event {
                id: row.get(0)?,
                timestamp: row.get(1)?,
                kind: row.get(2)?,
                task_id: row.get(3)?,
                agent_id: row.get(4)?,
                data: serde_json::from_str(&row.get::<_, String>(5)?).unwrap_or_default(),
            })
        })?
        .filter_map(|r| r.ok())
        .collect();
        Ok(events)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_and_query_events() {
        let store = Store::open_in_memory().unwrap();
        let task_id = TaskId::new();
        let data = serde_json::json!({"action": "file_write", "path": "src/main.rs"});

        store.append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data).unwrap();
        store.append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data).unwrap();

        let events = store.get_events_for_task(&task_id, 10).unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].kind, "tool_call");
    }
}
```

- [ ] **Step 3: Run all store tests**

Run: `cargo test -p swx-store`
Expected: All tests pass (db: 2, tasks: 4, messages: 1, events: 1 = 8 total)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-store/src/messages.rs crates/swx-store/src/events.rs
git commit -m "feat(store): add message storage and event log"
```

---

## Chunk 3: LLM Gateway

### Task 10: LlmProvider Trait and MockProvider

**Files:**
- Create: `crates/swx-llm/Cargo.toml`
- Create: `crates/swx-llm/src/lib.rs`
- Create: `crates/swx-llm/src/provider.rs`
- Create: `crates/swx-llm/src/mock.rs`

- [ ] **Step 1: Create swx-llm crate**

`crates/swx-llm/Cargo.toml`:
```toml
[package]
name = "swx-llm"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
tokio.workspace = true
serde.workspace = true
serde_json.workspace = true
thiserror.workspace = true
tracing.workspace = true
anyhow.workspace = true
async-trait = "0.1"
tokio-stream = "0.1"
reqwest = { version = "0.12", features = ["json", "stream"] }
```

`crates/swx-llm/src/lib.rs`:
```rust
pub mod provider;
pub mod mock;
// claude and gateway modules added in Tasks 11 and 12
```

- [ ] **Step 2: Write LlmProvider trait**

`crates/swx-llm/src/provider.rs`:
```rust
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tokio_stream::Stream;
use std::pin::Pin;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    System,
    User,
    Assistant,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolDefinition {
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub input: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolResult {
    pub tool_use_id: String,
    pub content: String,
    pub is_error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelConfig {
    pub model: String,
    pub max_tokens: u32,
    pub temperature: Option<f32>,
}

impl Default for ModelConfig {
    fn default() -> Self {
        Self {
            model: "claude-opus-4-6".into(),
            max_tokens: 16384,
            temperature: None,
        }
    }
}

#[derive(Debug, Clone)]
pub enum ChatEvent {
    TextDelta(String),
    ToolUse(ToolCall),
    Done {
        stop_reason: StopReason,
        input_tokens: u64,
        output_tokens: u64,
    },
    Error(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopReason {
    EndTurn,
    ToolUse,
    MaxTokens,
}

pub type ChatStream = Pin<Box<dyn Stream<Item = ChatEvent> + Send>>;

#[async_trait]
pub trait LlmProvider: Send + Sync {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream>;

    fn name(&self) -> &str;
}
```

- [ ] **Step 3: Write MockProvider**

`crates/swx-llm/src/mock.rs`:
```rust
use async_trait::async_trait;
use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::Duration;
use tokio_stream::StreamExt;

use crate::provider::*;

/// A mock LLM provider for deterministic testing.
pub struct MockProvider {
    responses: Mutex<VecDeque<MockResponse>>,
    latency: Duration,
}

pub struct MockResponse {
    pub text: Option<String>,
    pub tool_calls: Vec<ToolCall>,
    pub stop_reason: StopReason,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

impl MockResponse {
    pub fn text(text: impl Into<String>) -> Self {
        Self {
            text: Some(text.into()),
            tool_calls: vec![],
            stop_reason: StopReason::EndTurn,
            input_tokens: 100,
            output_tokens: 50,
        }
    }

    pub fn with_tool_call(mut self, name: &str, input: serde_json::Value) -> Self {
        self.tool_calls.push(ToolCall {
            id: format!("tool_{}", self.tool_calls.len()),
            name: name.to_string(),
            input,
        });
        self.stop_reason = StopReason::ToolUse;
        self
    }

    pub fn done() -> Self {
        Self {
            text: Some("Task complete.".into()),
            tool_calls: vec![],
            stop_reason: StopReason::EndTurn,
            input_tokens: 100,
            output_tokens: 20,
        }
    }
}

impl MockProvider {
    pub fn new(responses: Vec<MockResponse>) -> Self {
        Self {
            responses: Mutex::new(VecDeque::from(responses)),
            latency: Duration::from_millis(0),
        }
    }

    pub fn with_latency(mut self, latency: Duration) -> Self {
        self.latency = latency;
        self
    }
}

#[async_trait]
impl LlmProvider for MockProvider {
    async fn chat(
        &self,
        _messages: &[ChatMessage],
        _tools: &[ToolDefinition],
        _config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        let response = self.responses
            .lock()
            .unwrap()
            .pop_front()
            .ok_or_else(|| anyhow::anyhow!("MockProvider: no more responses queued"))?;

        let latency = self.latency;
        let stream = async_stream::stream! {
            if !latency.is_zero() {
                tokio::time::sleep(latency).await;
            }
            if let Some(text) = response.text {
                yield ChatEvent::TextDelta(text);
            }
            for tc in response.tool_calls {
                yield ChatEvent::ToolUse(tc);
            }
            yield ChatEvent::Done {
                stop_reason: response.stop_reason,
                input_tokens: response.input_tokens,
                output_tokens: response.output_tokens,
            };
        };
        Ok(Box::pin(stream))
    }

    fn name(&self) -> &str {
        "mock"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio_stream::StreamExt;

    #[tokio::test]
    async fn mock_provider_text_response() {
        let provider = MockProvider::new(vec![
            MockResponse::text("Hello, I'll implement that."),
        ]);

        let stream = provider
            .chat(&[], &[], &ModelConfig::default())
            .await
            .unwrap();

        let events: Vec<ChatEvent> = stream.collect().await;
        assert_eq!(events.len(), 2); // TextDelta + Done

        match &events[0] {
            ChatEvent::TextDelta(t) => assert!(t.contains("Hello")),
            other => panic!("expected TextDelta, got {:?}", other),
        }
    }

    #[tokio::test]
    async fn mock_provider_tool_call() {
        let provider = MockProvider::new(vec![
            MockResponse::text("Let me write that file.")
                .with_tool_call("write_file", serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() {}"
                })),
        ]);

        let stream = provider.chat(&[], &[], &ModelConfig::default()).await.unwrap();
        let events: Vec<ChatEvent> = stream.collect().await;

        let tool_events: Vec<_> = events.iter().filter(|e| matches!(e, ChatEvent::ToolUse(_))).collect();
        assert_eq!(tool_events.len(), 1);
    }

    #[tokio::test]
    async fn mock_provider_exhausted() {
        let provider = MockProvider::new(vec![]);
        let result = provider.chat(&[], &[], &ModelConfig::default()).await;
        assert!(result.is_err());
    }
}
```

- [ ] **Step 4: Add async-stream dependency**

Add to `crates/swx-llm/Cargo.toml` under `[dependencies]`:
```toml
async-stream = "0.3"
```

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-llm -- mock`
Expected: 3 tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-llm/
git commit -m "feat(llm): add LlmProvider trait and MockProvider"
```

---

### Task 11: Claude Provider

**Files:**
- Create: `crates/swx-llm/src/claude.rs`

- [ ] **Step 1: Write ClaudeProvider (real API client)**

`crates/swx-llm/src/claude.rs`:
```rust
use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tracing::debug;

use crate::provider::*;

pub struct ClaudeProvider {
    client: Client,
    api_key: String,
}

impl ClaudeProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            client: Client::new(),
            api_key,
        }
    }

    pub fn from_env(env_var: &str) -> anyhow::Result<Self> {
        let key = std::env::var(env_var)
            .map_err(|_| anyhow::anyhow!("environment variable {} not set", env_var))?;
        Ok(Self::new(key))
    }
}

// Claude API request/response types
#[derive(Debug, Serialize)]
struct ClaudeRequest {
    model: String,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<String>,
    messages: Vec<ClaudeMessage>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tools: Vec<ClaudeTool>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ClaudeMessage {
    role: String,
    content: serde_json::Value,
}

#[derive(Debug, Serialize)]
struct ClaudeTool {
    name: String,
    description: String,
    input_schema: serde_json::Value,
}

#[derive(Debug, Deserialize)]
struct ClaudeResponse {
    content: Vec<ContentBlock>,
    stop_reason: String,
    usage: Usage,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum ContentBlock {
    #[serde(rename = "text")]
    Text { text: String },
    #[serde(rename = "tool_use")]
    ToolUse { id: String, name: String, input: serde_json::Value },
}

#[derive(Debug, Deserialize)]
struct Usage {
    input_tokens: u64,
    output_tokens: u64,
}

#[async_trait]
impl LlmProvider for ClaudeProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        // Extract system messages into the top-level system parameter
        let system_text: Option<String> = {
            let sys_parts: Vec<&str> = messages.iter()
                .filter(|m| matches!(m.role, Role::System))
                .map(|m| m.content.as_str())
                .collect();
            if sys_parts.is_empty() { None } else { Some(sys_parts.join("\n\n")) }
        };

        let claude_messages: Vec<ClaudeMessage> = messages.iter()
            .filter(|m| !matches!(m.role, Role::System))
            .map(|m| {
                ClaudeMessage {
                    role: match m.role {
                        Role::User | Role::System => "user".into(),
                        Role::Assistant => "assistant".into(),
                    },
                    content: serde_json::Value::String(m.content.clone()),
                }
            }).collect();

        let claude_tools: Vec<ClaudeTool> = tools.iter().map(|t| {
            ClaudeTool {
                name: t.name.clone(),
                description: t.description.clone(),
                input_schema: t.input_schema.clone(),
            }
        }).collect();

        let request = ClaudeRequest {
            model: config.model.clone(),
            max_tokens: config.max_tokens,
            temperature: config.temperature,
            system: system_text,
            messages: claude_messages,
            tools: claude_tools,
        };

        debug!(model = %config.model, "calling Claude API");

        let resp = self.client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .json(&request)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            anyhow::bail!("Claude API error {}: {}", status, body);
        }

        let response: ClaudeResponse = resp.json().await?;

        let stop_reason = match response.stop_reason.as_str() {
            "end_turn" => StopReason::EndTurn,
            "tool_use" => StopReason::ToolUse,
            "max_tokens" => StopReason::MaxTokens,
            _ => StopReason::EndTurn,
        };

        let input_tokens = response.usage.input_tokens;
        let output_tokens = response.usage.output_tokens;

        let stream = async_stream::stream! {
            for block in response.content {
                match block {
                    ContentBlock::Text { text } => {
                        yield ChatEvent::TextDelta(text);
                    }
                    ContentBlock::ToolUse { id, name, input } => {
                        yield ChatEvent::ToolUse(ToolCall { id, name, input });
                    }
                }
            }
            yield ChatEvent::Done {
                stop_reason,
                input_tokens,
                output_tokens,
            };
        };

        Ok(Box::pin(stream))
    }

    fn name(&self) -> &str {
        "claude"
    }
}
```

Note: This uses the non-streaming Messages API for simplicity. Streaming can be added later.

- [ ] **Step 2: Add claude module to lib.rs**

Add to `crates/swx-llm/src/lib.rs`:
```rust
pub mod claude;
```

- [ ] **Step 3: Verify it compiles**

Run: `cargo check -p swx-llm`
Expected: Compiles (no runtime test — requires API key)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-llm/src/claude.rs crates/swx-llm/src/lib.rs
git commit -m "feat(llm): add ClaudeProvider for Anthropic Messages API"
```

---

### Task 12: LLM Gateway (Routing + Token Tracking)

**Files:**
- Create: `crates/swx-llm/src/gateway.rs`

- [ ] **Step 1: Write Gateway with routing and budget enforcement**

`crates/swx-llm/src/gateway.rs`:
```rust
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;
use tracing::{info, warn};

use crate::provider::*;
use swx_core::agent::AgentId;

/// Central LLM access point. Routes agents to providers, tracks tokens, enforces budgets.
pub struct LlmGateway {
    providers: HashMap<String, Arc<dyn LlmProvider>>,
    model_routing: HashMap<String, String>, // agent_name -> model_id
    default_model: String,
    session_tokens: AtomicU64,
    session_budget: Option<u64>,
    task_budgets: RwLock<HashMap<String, (u64, u64)>>, // task_id -> (budget, used)
}

impl LlmGateway {
    pub fn new(default_model: String, session_budget: Option<u64>) -> Self {
        Self {
            providers: HashMap::new(),
            model_routing: HashMap::new(),
            default_model,
            session_tokens: AtomicU64::new(0),
            session_budget,
            task_budgets: RwLock::new(HashMap::new()),
        }
    }

    pub fn add_provider(&mut self, name: &str, provider: Arc<dyn LlmProvider>) {
        self.providers.insert(name.to_string(), provider);
    }

    pub fn set_model_routing(&mut self, routing: HashMap<String, String>) {
        self.model_routing = routing;
    }

    pub fn model_for_agent(&self, agent: &AgentId) -> String {
        let agent_key = serde_json::to_value(agent)
            .ok()
            .and_then(|v| v.as_str().map(String::from))
            .unwrap_or_default();

        self.model_routing
            .get(&agent_key)
            .cloned()
            .unwrap_or_else(|| self.default_model.clone())
    }

    pub async fn set_task_budget(&self, task_id: &str, budget: u64) {
        self.task_budgets.write().await.insert(task_id.to_string(), (budget, 0));
    }

    pub async fn chat(
        &self,
        agent: &AgentId,
        task_id: &str,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
    ) -> anyhow::Result<ChatStream> {
        // Check session budget
        if let Some(budget) = self.session_budget {
            let used = self.session_tokens.load(Ordering::Relaxed);
            if used >= budget {
                anyhow::bail!("session token budget exhausted ({}/{})", used, budget);
            }
            let threshold = (budget as f64 * 0.8) as u64;
            if used >= threshold {
                warn!(used, budget, "session token budget at {}%", (used * 100) / budget);
            }
        }

        // Check task budget
        {
            let budgets = self.task_budgets.read().await;
            if let Some((budget, used)) = budgets.get(task_id) {
                if used >= budget {
                    anyhow::bail!("task token budget exhausted ({}/{})", used, budget);
                }
            }
        }

        let model = self.model_for_agent(agent);
        let config = ModelConfig {
            model: model.clone(),
            ..Default::default()
        };

        // Find provider (for now, always use first available)
        let provider = self.providers.values().next()
            .ok_or_else(|| anyhow::anyhow!("no LLM provider configured"))?;

        info!(agent = %agent, model = %model, task = %task_id, "LLM request");

        let stream = provider.chat(messages, tools, &config).await?;

        // Token tracking is handled by the caller via record_usage() after stream completes.
        Ok(stream)
    }

    pub async fn record_usage(&self, task_id: &str, input_tokens: u64, output_tokens: u64) {
        let total = input_tokens + output_tokens;
        self.session_tokens.fetch_add(total, Ordering::Relaxed);

        let mut budgets = self.task_budgets.write().await;
        if let Some((_budget, used)) = budgets.get_mut(task_id) {
            *used += total;
        }
    }

    pub fn session_tokens_used(&self) -> u64 {
        self.session_tokens.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mock::{MockProvider, MockResponse};

    #[tokio::test]
    async fn gateway_routes_to_provider() {
        let mut gw = LlmGateway::new("claude-opus-4-6".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::done()]));
        gw.add_provider("mock", mock);

        let stream = gw.chat(
            &AgentId::Backend,
            "task-1",
            &[],
            &[],
        ).await.unwrap();

        let events: Vec<ChatEvent> = tokio_stream::StreamExt::collect(stream).await;
        assert!(!events.is_empty());
    }

    #[tokio::test]
    async fn gateway_model_routing() {
        let mut gw = LlmGateway::new("claude-opus-4-6".into(), None);
        let mut routing = HashMap::new();
        routing.insert("tester".into(), "claude-sonnet-4-6".into());
        gw.set_model_routing(routing);

        assert_eq!(gw.model_for_agent(&AgentId::Tester), "claude-sonnet-4-6");
        assert_eq!(gw.model_for_agent(&AgentId::Backend), "claude-opus-4-6");
    }

    #[tokio::test]
    async fn gateway_session_budget_enforcement() {
        let mut gw = LlmGateway::new("claude-opus-4-6".into(), Some(100));
        let mock = Arc::new(MockProvider::new(vec![]));
        gw.add_provider("mock", mock);

        // Simulate having used 100 tokens already
        gw.session_tokens.store(100, Ordering::Relaxed);

        let result = gw.chat(&AgentId::Backend, "task-1", &[], &[]).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().to_string().contains("budget exhausted"));
    }

    #[tokio::test]
    async fn gateway_token_tracking() {
        let gw = LlmGateway::new("test".into(), None);
        gw.set_task_budget("task-1", 1000).await;
        gw.record_usage("task-1", 200, 100).await;
        assert_eq!(gw.session_tokens_used(), 300);
    }
}
```

- [ ] **Step 2: Add gateway module to lib.rs**

Add to `crates/swx-llm/src/lib.rs`:
```rust
pub mod gateway;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-llm`
Expected: All tests pass (mock: 3, gateway: 4 = 7 total)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-llm/src/gateway.rs crates/swx-llm/src/lib.rs
git commit -m "feat(llm): add LlmGateway with routing and token budget enforcement"
```

---

## Chunk 4: Git Operations + Sandbox

### Task 13: Git Command Wrapper

**Files:**
- Create: `crates/swx-git/Cargo.toml`
- Create: `crates/swx-git/src/lib.rs`
- Create: `crates/swx-git/src/ops.rs`

- [ ] **Step 1: Create swx-git crate**

`crates/swx-git/Cargo.toml`:
```toml
[package]
name = "swx-git"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
tokio.workspace = true
thiserror.workspace = true
tracing.workspace = true
```

`crates/swx-git/src/lib.rs`:
```rust
pub mod ops;
pub mod worktree;
```

- [ ] **Step 2: Write git command execution**

`crates/swx-git/src/ops.rs`:
```rust
use std::path::{Path, PathBuf};
use std::process::Output;
use thiserror::Error;
use tokio::process::Command;

#[derive(Error, Debug)]
pub enum GitError {
    #[error("git command failed: {stderr}")]
    CommandFailed { stderr: String, code: Option<i32> },
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("not a git repository: {0}")]
    NotARepo(PathBuf),
}

pub type GitResult<T> = Result<T, GitError>;

/// Execute a git command in the given directory.
pub async fn git(repo: &Path, args: &[&str]) -> GitResult<String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .await?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(GitError::CommandFailed {
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
            code: output.status.code(),
        })
    }
}

/// Check if a path is inside a git repository.
pub async fn is_repo(path: &Path) -> bool {
    git(path, &["rev-parse", "--git-dir"]).await.is_ok()
}

/// Get the root of the git repository.
pub async fn repo_root(path: &Path) -> GitResult<PathBuf> {
    let root = git(path, &["rev-parse", "--show-toplevel"]).await?;
    Ok(PathBuf::from(root))
}

/// Get current branch name.
pub async fn current_branch(repo: &Path) -> GitResult<String> {
    git(repo, &["rev-parse", "--abbrev-ref", "HEAD"]).await
}

/// Create and checkout a new branch.
pub async fn create_branch(repo: &Path, branch: &str) -> GitResult<()> {
    git(repo, &["checkout", "-b", branch]).await?;
    Ok(())
}

/// Get short diff stat.
pub async fn diff_stat(repo: &Path) -> GitResult<String> {
    git(repo, &["diff", "--stat"]).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        git(&path, &["init"]).await.unwrap();
        git(&path, &["config", "user.email", "test@test.com"]).await.unwrap();
        git(&path, &["config", "user.name", "Test"]).await.unwrap();
        fs::write(path.join("README.md"), "# test").unwrap();
        git(&path, &["add", "."]).await.unwrap();
        git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn is_repo_true() {
        let (_dir, path) = temp_repo().await;
        assert!(is_repo(&path).await);
    }

    #[tokio::test]
    async fn is_repo_false() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!is_repo(dir.path()).await);
    }

    #[tokio::test]
    async fn current_branch_is_main_or_master() {
        let (_dir, path) = temp_repo().await;
        let branch = current_branch(&path).await.unwrap();
        assert!(branch == "main" || branch == "master");
    }

    #[tokio::test]
    async fn create_and_switch_branch() {
        let (_dir, path) = temp_repo().await;
        create_branch(&path, "task/test-123").await.unwrap();
        let branch = current_branch(&path).await.unwrap();
        assert_eq!(branch, "task/test-123");
    }
}
```

- [ ] **Step 3: Add tempfile to dev-deps**

Add to `crates/swx-git/Cargo.toml`:
```toml
[dev-dependencies]
tempfile = "3"
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-git -- ops`
Expected: 4 tests pass

- [ ] **Step 5: Commit**

```bash
git add crates/swx-git/
git commit -m "feat(git): add git command wrapper with branch operations"
```

---

### Task 14: Git Worktree Management

**Files:**
- Create: `crates/swx-git/src/worktree.rs`

- [ ] **Step 1: Write worktree operations**

`crates/swx-git/src/worktree.rs`:
```rust
use std::path::{Path, PathBuf};
use tracing::info;

use crate::ops::{git, GitResult};

#[derive(Debug, Clone)]
pub struct Worktree {
    pub path: PathBuf,
    pub branch: String,
}

/// List all worktrees for a repository.
pub async fn list(repo: &Path) -> GitResult<Vec<Worktree>> {
    let output = git(repo, &["worktree", "list", "--porcelain"]).await?;
    let mut worktrees = Vec::new();
    let mut current_path: Option<PathBuf> = None;
    let mut current_branch: Option<String> = None;

    for line in output.lines() {
        if let Some(path) = line.strip_prefix("worktree ") {
            if let (Some(p), Some(b)) = (current_path.take(), current_branch.take()) {
                worktrees.push(Worktree { path: p, branch: b });
            }
            current_path = Some(PathBuf::from(path));
        } else if let Some(branch) = line.strip_prefix("branch refs/heads/") {
            current_branch = Some(branch.to_string());
        } else if line == "detached" {
            current_branch = Some("(detached)".to_string());
        }
    }
    if let (Some(p), Some(b)) = (current_path, current_branch) {
        worktrees.push(Worktree { path: p, branch: b });
    }

    Ok(worktrees)
}

/// Create a new worktree with a new branch.
pub async fn create(repo: &Path, worktree_dir: &Path, branch: &str) -> GitResult<Worktree> {
    git(repo, &[
        "worktree", "add", "-b", branch,
        &worktree_dir.to_string_lossy(),
    ]).await?;

    info!(path = %worktree_dir.display(), branch, "created worktree");

    Ok(Worktree {
        path: worktree_dir.to_path_buf(),
        branch: branch.to_string(),
    })
}

/// Remove a worktree.
pub async fn remove(repo: &Path, worktree_dir: &Path) -> GitResult<()> {
    git(repo, &["worktree", "remove", "--force", &worktree_dir.to_string_lossy()]).await?;
    info!(path = %worktree_dir.display(), "removed worktree");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        ops::git(&path, &["init"]).await.unwrap();
        ops::git(&path, &["config", "user.email", "t@t.com"]).await.unwrap();
        ops::git(&path, &["config", "user.name", "T"]).await.unwrap();
        fs::write(path.join("f.txt"), "x").unwrap();
        ops::git(&path, &["add", "."]).await.unwrap();
        ops::git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn create_and_list_worktree() {
        let (dir, repo) = temp_repo().await;
        let wt_path = dir.path().join("wt-1");

        let wt = create(&repo, &wt_path, "task/test-1").await.unwrap();
        assert_eq!(wt.branch, "task/test-1");
        assert!(wt_path.exists());

        let worktrees = list(&repo).await.unwrap();
        // Main worktree + our new one
        assert!(worktrees.len() >= 2);
        assert!(worktrees.iter().any(|w| w.branch == "task/test-1"));
    }

    #[tokio::test]
    async fn remove_worktree() {
        let (dir, repo) = temp_repo().await;
        let wt_path = dir.path().join("wt-rm");

        create(&repo, &wt_path, "task/rm-test").await.unwrap();
        assert!(wt_path.exists());

        remove(&repo, &wt_path).await.unwrap();
        assert!(!wt_path.exists());
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-git -- worktree`
Expected: 2 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-git/src/worktree.rs
git commit -m "feat(git): add worktree create/list/remove operations"
```

---

### Task 15: Sandbox Profiles and Worktree Pool

**Files:**
- Create: `crates/swx-sandbox/Cargo.toml`
- Create: `crates/swx-sandbox/src/lib.rs`
- Create: `crates/swx-sandbox/src/profiles.rs`
- Create: `crates/swx-sandbox/src/pool.rs`

- [ ] **Step 1: Create swx-sandbox crate**

`crates/swx-sandbox/Cargo.toml`:
```toml
[package]
name = "swx-sandbox"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
swx-git = { path = "../swx-git" }
tokio.workspace = true
thiserror.workspace = true
tracing.workspace = true

[dev-dependencies]
tempfile = "3"
```

`crates/swx-sandbox/src/lib.rs`:
```rust
pub mod profiles;
pub mod pool;
```

- [ ] **Step 2: Write sandbox profiles**

`crates/swx-sandbox/src/profiles.rs`:
```rust
use serde::{Deserialize, Serialize};
use swx_core::agent::AgentId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SandboxProfile {
    ReadOnly,
    Standard,
    Network,
    EvolveSkill,
    EvolveScaffold,
}

impl SandboxProfile {
    pub fn for_agent(agent: &AgentId) -> Self {
        match agent {
            AgentId::Reviewer | AgentId::Security | AgentId::Perf => Self::ReadOnly,
            AgentId::Integrator => Self::Network,
            AgentId::SkillEvolver => Self::EvolveSkill,
            AgentId::ScaffoldEvolver => Self::EvolveScaffold,
            _ => Self::Standard,
        }
    }

    pub fn can_write(&self) -> bool {
        !matches!(self, Self::ReadOnly)
    }

    pub fn has_network(&self) -> bool {
        matches!(self, Self::Network)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reviewer_is_readonly() {
        assert_eq!(SandboxProfile::for_agent(&AgentId::Reviewer), SandboxProfile::ReadOnly);
    }

    #[test]
    fn backend_is_standard() {
        assert_eq!(SandboxProfile::for_agent(&AgentId::Backend), SandboxProfile::Standard);
    }

    #[test]
    fn integrator_has_network() {
        let profile = SandboxProfile::for_agent(&AgentId::Integrator);
        assert!(profile.has_network());
    }
}
```

- [ ] **Step 3: Write worktree pool**

`crates/swx-sandbox/src/pool.rs`:
```rust
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use swx_core::id::WorktreeId;
use swx_git::worktree;
use thiserror::Error;
use tokio::sync::Mutex;
use tracing::info;

#[derive(Error, Debug)]
pub enum PoolError {
    #[error("pool exhausted: all {0} worktrees in use")]
    Exhausted(usize),
    #[error("worktree not found: {0}")]
    NotFound(WorktreeId),
    #[error("git error: {0}")]
    Git(#[from] swx_git::ops::GitError),
}

#[derive(Debug)]
struct PoolEntry {
    id: WorktreeId,
    path: PathBuf,
    branch: String,
    in_use: bool,
}

pub struct WorktreePool {
    repo: PathBuf,
    base_dir: PathBuf,
    max_size: usize,
    entries: Mutex<HashMap<WorktreeId, PoolEntry>>,
}

impl WorktreePool {
    pub fn new(repo: PathBuf, base_dir: PathBuf, max_size: usize) -> Self {
        Self {
            repo,
            base_dir,
            max_size,
            entries: Mutex::new(HashMap::new()),
        }
    }

    /// Acquire a worktree for a task. Creates one if pool isn't full.
    pub async fn acquire(&self, branch_name: &str) -> Result<(WorktreeId, PathBuf), PoolError> {
        let mut entries = self.entries.lock().await;

        if entries.values().filter(|e| e.in_use).count() >= self.max_size {
            return Err(PoolError::Exhausted(self.max_size));
        }

        let id = WorktreeId::new();
        let wt_path = self.base_dir.join(id.to_string());

        worktree::create(&self.repo, &wt_path, branch_name).await?;

        info!(id = %id, branch = branch_name, "acquired worktree from pool");

        entries.insert(id, PoolEntry {
            id,
            path: wt_path.clone(),
            branch: branch_name.to_string(),
            in_use: true,
        });

        Ok((id, wt_path))
    }

    /// Release a worktree back to the pool (removes it).
    pub async fn release(&self, id: &WorktreeId) -> Result<(), PoolError> {
        let mut entries = self.entries.lock().await;
        let entry = entries.remove(id)
            .ok_or(PoolError::NotFound(*id))?;

        worktree::remove(&self.repo, &entry.path).await?;
        info!(id = %id, "released worktree to pool");
        Ok(())
    }

    pub async fn active_count(&self) -> usize {
        self.entries.lock().await.values().filter(|e| e.in_use).count()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_git::ops;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        ops::git(&path, &["init"]).await.unwrap();
        ops::git(&path, &["config", "user.email", "t@t.com"]).await.unwrap();
        ops::git(&path, &["config", "user.name", "T"]).await.unwrap();
        fs::write(path.join("f.txt"), "x").unwrap();
        ops::git(&path, &["add", "."]).await.unwrap();
        ops::git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn acquire_and_release() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = WorktreePool::new(repo, base, 4);

        let (id, path) = pool.acquire("task/test-1").await.unwrap();
        assert!(path.exists());
        assert_eq!(pool.active_count().await, 1);

        pool.release(&id).await.unwrap();
        assert_eq!(pool.active_count().await, 0);
    }

    #[tokio::test]
    async fn pool_exhaustion() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = WorktreePool::new(repo, base, 1);

        pool.acquire("task/a").await.unwrap();
        let result = pool.acquire("task/b").await;
        assert!(matches!(result, Err(PoolError::Exhausted(1))));
    }
}
```

- [ ] **Step 4: Run all sandbox tests**

Run: `cargo test -p swx-sandbox`
Expected: 5 tests pass (profiles: 3, pool: 2)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-sandbox/
git commit -m "feat(sandbox): add sandbox profiles and worktree pool"
```

---

## Chunk 5: Actor Framework

### Task 16: Actor Trait and Mailbox

**Files:**
- Create: `crates/swx-actors/Cargo.toml`
- Create: `crates/swx-actors/src/lib.rs`
- Create: `crates/swx-actors/src/actor.rs`
- Create: `crates/swx-actors/src/mailbox.rs`

- [ ] **Step 1: Create swx-actors crate**

`crates/swx-actors/Cargo.toml`:
```toml
[package]
name = "swx-actors"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
swx-store = { path = "../swx-store" }
swx-llm = { path = "../swx-llm" }
swx-sandbox = { path = "../swx-sandbox" }
swx-git = { path = "../swx-git" }
tokio.workspace = true
serde.workspace = true
serde_json.workspace = true
thiserror.workspace = true
tracing.workspace = true
anyhow.workspace = true
async-trait = "0.1"
tokio-stream = "0.1"
```

`crates/swx-actors/src/lib.rs`:
```rust
pub mod actor;
pub mod mailbox;
// conductor and agents modules added in Tasks 17 and 18
```

- [ ] **Step 2: Write Actor trait**

`crates/swx-actors/src/actor.rs`:
```rust
use async_trait::async_trait;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::Message;
use tokio::sync::watch;

/// Core trait that all agents implement.
#[async_trait]
pub trait Actor: Send + Sync {
    /// The agent's identity.
    fn id(&self) -> AgentId;

    /// Handle an incoming message. Returns a list of outgoing messages.
    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>>;

    /// Current state.
    fn state(&self) -> AgentState;
}

/// Handle to a running actor. Used by the supervisor to communicate.
pub struct ActorHandle {
    pub id: AgentId,
    pub sender: tokio::sync::mpsc::Sender<Message>,
    pub state_rx: watch::Receiver<AgentState>,
    pub join_handle: tokio::task::JoinHandle<()>,
}

impl ActorHandle {
    /// Send a message to this actor.
    pub async fn send(&self, msg: Message) -> anyhow::Result<()> {
        self.sender.send(msg).await
            .map_err(|_| anyhow::anyhow!("actor {} mailbox closed", self.id))?;
        Ok(())
    }

    /// Get the actor's current state.
    pub fn state(&self) -> AgentState {
        *self.state_rx.borrow()
    }

    /// Check if the actor task is still running.
    pub fn is_alive(&self) -> bool {
        !self.join_handle.is_finished()
    }
}
```

- [ ] **Step 3: Write Mailbox (actor run loop)**

`crates/swx-actors/src/mailbox.rs`:
```rust
use swx_core::agent::AgentState;
use swx_core::message::Message;
use tokio::sync::{mpsc, watch};
use tracing::{error, info, warn};

use crate::actor::{Actor, ActorHandle};

const MAILBOX_SIZE: usize = 64;

/// Spawn an actor as a tokio task with a mailbox.
/// Returns an ActorHandle for the supervisor to use.
pub fn spawn(
    mut actor: Box<dyn Actor>,
    outbox: mpsc::Sender<Message>,
) -> ActorHandle {
    let id = actor.id();
    let (tx, mut rx) = mpsc::channel::<Message>(MAILBOX_SIZE);
    let (state_tx, state_rx) = watch::channel(AgentState::Idle);

    let join_handle = tokio::spawn(async move {
        info!(agent = %id, "actor started");

        while let Some(msg) = rx.recv().await {
            let _ = state_tx.send(AgentState::Executing);

            match actor.handle(msg).await {
                Ok(responses) => {
                    for resp in responses {
                        if let Err(e) = outbox.send(resp).await {
                            error!(agent = %id, error = %e, "failed to send response");
                        }
                    }
                    let _ = state_tx.send(actor.state());
                }
                Err(e) => {
                    error!(agent = %id, error = %e, "actor handle error");
                    let _ = state_tx.send(AgentState::Crashed);
                    break;
                }
            }
        }

        info!(agent = %id, "actor stopped");
    });

    ActorHandle {
        id,
        sender: tx,
        state_rx,
        join_handle,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actor::Actor;
    use swx_core::agent::AgentId;
    use swx_core::id::TaskId;
    use swx_core::message::{MessageKind, MessagePayload};

    /// Minimal test actor that echoes messages.
    struct EchoActor;

    #[async_trait::async_trait]
    impl Actor for EchoActor {
        fn id(&self) -> AgentId { AgentId::Backend }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                msg.task_ref,
                MessagePayload::Status {
                    state: "done".into(),
                    detail: Some("echo".into()),
                },
            )])
        }

        fn state(&self) -> AgentState { AgentState::Idle }
    }

    #[tokio::test]
    async fn spawn_and_send_message() {
        let (outbox_tx, mut outbox_rx) = mpsc::channel(16);
        let handle = spawn(Box::new(EchoActor), outbox_tx);

        assert!(handle.is_alive());
        assert_eq!(handle.state(), AgentState::Idle);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign { description: "test".into() },
        );
        handle.send(msg).await.unwrap();

        let response = outbox_rx.recv().await.unwrap();
        assert_eq!(response.from, AgentId::Backend);
        assert_eq!(response.to, AgentId::Conductor);
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors -- mailbox`
Expected: 1 test passes

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/
git commit -m "feat(actors): add Actor trait, ActorHandle, and mailbox spawn"
```

---

### Task 17: Conductor Actor

**Files:**
- Create: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Write Conductor that routes messages between agents**

`crates/swx-actors/src/conductor.rs`:
```rust
use std::collections::HashMap;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn, error};

use crate::actor::ActorHandle;

/// The Conductor orchestrates task routing and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, ActorHandle>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    tasks: HashMap<TaskId, Task>,
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
    ) -> Self {
        Self {
            agents: HashMap::new(),
            inbox,
            event_tx,
            tasks: HashMap::new(),
        }
    }

    pub fn register_agent(&mut self, handle: ActorHandle) {
        info!(agent = %handle.id, "registered agent");
        self.agents.insert(handle.id, handle);
    }

    /// Run the conductor's message routing loop.
    pub async fn run(&mut self) {
        info!("conductor started");

        while let Some(msg) = self.inbox.recv().await {
            // Broadcast all messages to event bus (for CLI/dashboard)
            let _ = self.event_tx.send(msg.clone());

            match msg.kind {
                MessageKind::ArbiterCommand => {
                    self.handle_arbiter_command(msg).await;
                }
                MessageKind::Handoff => {
                    self.handle_handoff(msg).await;
                }
                MessageKind::Feedback => {
                    self.handle_feedback(msg).await;
                }
                MessageKind::TaskAssign => {
                    // Track task if not already tracked (e.g., from gRPC create_task)
                    if !self.tasks.contains_key(&msg.task_ref) {
                        let task = Task::new(
                            "task".into(),
                            match &msg.payload {
                                MessagePayload::TaskAssign { description } => description.clone(),
                                _ => String::new(),
                            },
                            swx_core::id::ProjectId::new(),
                        );
                        self.tasks.insert(msg.task_ref, task);
                    }
                    self.route_to_agent(msg).await;
                }
                MessageKind::Status => {
                    // Status messages are broadcast-only, already sent above
                }
                MessageKind::Escalation => {
                    warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
                    // In Plan 1, escalations are logged. Full handling in Plan 2.
                }
                _ => {
                    self.route_to_agent(msg).await;
                }
            }
        }

        info!("conductor stopped");
    }

    async fn route_to_agent(&self, msg: Message) {
        if let Some(handle) = self.agents.get(&msg.to) {
            if let Err(e) = handle.send(msg.clone()).await {
                error!(agent = %msg.to, error = %e, "failed to route message");
            }
        } else {
            warn!(agent = %msg.to, "no agent registered for routing target");
        }
    }

    async fn handle_handoff(&mut self, msg: Message) {
        info!(from = %msg.from, task = %msg.task_ref, "handoff received");
        // For Plan 1, a handoff from an execution agent completes the task.
        // Full pipeline routing (execution → assurance → delivery) is Plan 2.
        if let Some(task) = self.tasks.get_mut(&msg.task_ref) {
            let _ = task.transition(TaskState::InReview);
        }
    }

    async fn handle_feedback(&self, msg: Message) {
        // Route feedback to Resolver. In Plan 1, just log it.
        info!(from = %msg.from, task = %msg.task_ref, "feedback received");
    }

    async fn handle_arbiter_command(&mut self, msg: Message) {
        match &msg.payload {
            MessagePayload::ArbiterCommand(cmd) => {
                info!(command = ?cmd, task = %msg.task_ref, "arbiter command");
            }
            _ => {}
        }
    }

    /// Create a new task and route it to the specified agent.
    pub async fn create_task(&mut self, mut task: Task, target_agent: AgentId) {
        task.agent = Some(target_agent);
        let _ = task.transition(TaskState::Assigned);
        let task_id = task.id;
        self.tasks.insert(task_id, task.clone());

        let msg = Message::new(
            AgentId::Conductor,
            target_agent,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: task.description.clone(),
            },
        );
        self.route_to_agent(msg).await;
    }

    pub fn get_task(&self, id: &TaskId) -> Option<&Task> {
        self.tasks.get(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mailbox;
    use swx_core::agent::AgentState;
    use swx_core::id::ProjectId;

    struct StubAgent {
        id: AgentId,
    }

    #[async_trait::async_trait]
    impl crate::actor::Actor for StubAgent {
        fn id(&self) -> AgentId { self.id }
        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            // Immediately hand off back to conductor
            Ok(vec![Message::new(
                self.id,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(swx_core::message::Handoff {
                    summary: "done".into(),
                    artifacts: vec![],
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    verification_report: None,
                }),
            )])
        }
        fn state(&self) -> AgentState { AgentState::Idle }
    }

    #[tokio::test]
    async fn conductor_routes_task_to_agent() {
        let (inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(inbox_rx, event_tx);

        let agent_handle = mailbox::spawn(
            Box::new(StubAgent { id: AgentId::Backend }),
            outbox_tx,
        );
        conductor.register_agent(agent_handle);

        let task = Task::new("test".into(), "do it".into(), ProjectId::new());
        conductor.create_task(task.clone(), AgentId::Backend).await;

        // Verify the task was created and assigned
        let stored = conductor.get_task(&task.id).unwrap();
        assert!(matches!(stored.state, TaskState::Assigned));
        assert_eq!(stored.agent, Some(AgentId::Backend));
    }
}
```

- [ ] **Step 2: Add conductor module to lib.rs**

Add to `crates/swx-actors/src/lib.rs`:
```rust
pub mod conductor;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- conductor`
Expected: 1 test passes

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs crates/swx-actors/src/lib.rs
git commit -m "feat(actors): add Conductor actor with task routing"
```

---

### Task 18: First Agent Implementation (BackendAgent)

**Files:**
- Create: `crates/swx-actors/src/agents/mod.rs`
- Create: `crates/swx-actors/src/agents/backend.rs`

- [ ] **Step 1: Write BackendAgent with LLM execution loop**

`crates/swx-actors/src/agents/mod.rs`:
```rust
pub mod backend;
```

`crates/swx-actors/src/agents/backend.rs`:
```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason};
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
                artifacts: vec![],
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
    use std::collections::HashMap;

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
```

- [ ] **Step 2: Add agents module to lib.rs**

Add to `crates/swx-actors/src/lib.rs`:
```rust
pub mod agents;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- backend`
Expected: 1 test passes

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/ crates/swx-actors/src/lib.rs
git commit -m "feat(actors): add BackendAgent with LLM execution loop"
```

---

## Chunk 6: Daemon Binary

### Task 19: Protobuf Service Definition

**Files:**
- Create: `proto/swx.proto`

- [ ] **Step 1: Write gRPC proto (minimal subset for Plan 1)**

`proto/swx.proto`:
```protobuf
syntax = "proto3";
package swx;

service SwarmX {
  rpc CreateTask(CreateTaskRequest) returns (CreateTaskResponse);
  rpc GetTask(GetTaskRequest) returns (TaskResponse);
  rpc ListTasks(ListTasksRequest) returns (stream TaskResponse);
  rpc WatchTask(WatchTaskRequest) returns (stream TaskEvent);
  rpc DaemonStatus(Empty) returns (DaemonStatusResponse);
  rpc CancelTask(CancelTaskRequest) returns (TaskResponse);
}

message Empty {}

message CreateTaskRequest {
  string description = 1;
  string project_id = 2;
  optional string title = 3;
}

message GetTaskRequest {
  string task_id = 1;
}

message CancelTaskRequest {
  string task_id = 1;
}

message ListTasksRequest {
  optional string project_id = 1;
  optional string state_filter = 2;
}

message WatchTaskRequest {
  string task_id = 1;
}

message TaskResponse {
  string id = 1;
  string title = 2;
  string description = 3;
  string state = 4;
  optional string agent = 5;
  uint64 tokens_used = 6;
  string created_at = 7;
  string updated_at = 8;
}

message TaskEvent {
  string task_id = 1;
  string kind = 2;
  string agent_id = 3;
  string data = 4;
  string timestamp = 5;
}

message CreateTaskResponse {
  string task_id = 1;
  string state = 2;
}

message DaemonStatusResponse {
  bool running = 1;
  uint64 uptime_seconds = 2;
  uint32 active_agents = 3;
  uint32 active_tasks = 4;
  uint64 session_tokens = 5;
}
```

- [ ] **Step 2: Commit**

```bash
git add proto/
git commit -m "feat(proto): add gRPC service definition for Plan 1 subset"
```

---

### Task 20: Daemon Binary (swxd)

**Files:**
- Create: `crates/swxd/Cargo.toml`
- Create: `crates/swxd/src/main.rs`
- Create: `crates/swxd/build.rs`

- [ ] **Step 1: Create swxd crate**

`crates/swxd/Cargo.toml`:
```toml
[package]
name = "swxd"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
swx-store = { path = "../swx-store" }
swx-llm = { path = "../swx-llm" }
swx-actors = { path = "../swx-actors" }
swx-sandbox = { path = "../swx-sandbox" }
swx-git = { path = "../swx-git" }
tokio.workspace = true
serde.workspace = true
serde_json.workspace = true
anyhow.workspace = true
tracing.workspace = true
tracing-subscriber.workspace = true
tonic = "0.12"
prost = "0.13"
tokio-stream = "0.1"

[build-dependencies]
tonic-build = "0.12"
```

- [ ] **Step 2: Create build.rs for proto compilation**

`crates/swxd/build.rs`:
```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    tonic_build::compile_protos("../../proto/swx.proto")?;
    Ok(())
}
```

- [ ] **Step 3: Write daemon main with gRPC server**

`crates/swxd/src/main.rs`:
```rust
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::conductor::Conductor;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};
use tonic::{transport::Server, Request, Response, Status};
use tracing::{info, error};

pub mod pb {
    tonic::include_proto!("swx");
}

use pb::swarm_x_server::{SwarmX, SwarmXServer};

/// Shared task state accessible by both the gRPC handlers and the conductor.
type SharedTasks = Arc<tokio::sync::RwLock<HashMap<TaskId, Task>>>;

struct SwxService {
    conductor_tx: mpsc::Sender<Message>,
    event_rx: broadcast::Sender<Message>,
    tasks: SharedTasks,
    start_time: Instant,
    gateway: Arc<LlmGateway>,
}

#[tonic::async_trait]
impl SwarmX for SwxService {
    async fn create_task(
        &self,
        request: Request<pb::CreateTaskRequest>,
    ) -> Result<Response<pb::CreateTaskResponse>, Status> {
        let req = request.into_inner();
        let project_id = if req.project_id.is_empty() {
            ProjectId::new()
        } else {
            ProjectId::from_string(&req.project_id)
                .map_err(|e| Status::invalid_argument(format!("invalid project_id: {}", e)))?
        };

        let title = req.title.unwrap_or_else(|| {
            req.description.chars().take(60).collect::<String>()
        });

        let mut task = Task::new(title, req.description.clone(), project_id);
        task.agent = Some(AgentId::Backend);
        let _ = task.transition(swx_core::task::TaskState::Assigned);
        let task_id = task.id;

        // Store task in shared state for get_task lookups
        self.tasks.write().await.insert(task_id, task);

        // Send a TaskAssign message to conductor via channel (no lock needed).
        // The conductor's run loop picks it up and routes to BackendAgent.
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign { description: req.description },
        );
        self.conductor_tx.send(msg).await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::CreateTaskResponse {
            task_id: task_id.to_string(),
            state: "assigned".into(),
        }))
    }

    async fn get_task(
        &self,
        request: Request<pb::GetTaskRequest>,
    ) -> Result<Response<pb::TaskResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let tasks = self.tasks.read().await;
        let task = tasks.get(&task_id)
            .ok_or_else(|| Status::not_found("task not found"))?;

        Ok(Response::new(task_to_proto(task)))
    }

    type ListTasksStream = tokio_stream::wrappers::ReceiverStream<Result<pb::TaskResponse, Status>>;

    async fn list_tasks(
        &self,
        _request: Request<pb::ListTasksRequest>,
    ) -> Result<Response<Self::ListTasksStream>, Status> {
        // Plan 1: return empty stream. Full implementation in Plan 2.
        let (tx, rx) = mpsc::channel(1);
        drop(tx);
        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
    }

    type WatchTaskStream = tokio_stream::wrappers::ReceiverStream<Result<pb::TaskEvent, Status>>;

    async fn watch_task(
        &self,
        request: Request<pb::WatchTaskRequest>,
    ) -> Result<Response<Self::WatchTaskStream>, Status> {
        let req = request.into_inner();
        let task_id = req.task_id;
        let mut event_rx = self.event_rx.subscribe();
        let (tx, rx) = mpsc::channel(64);

        tokio::spawn(async move {
            while let Ok(msg) = event_rx.recv().await {
                if msg.task_ref.to_string() == task_id {
                    let event = pb::TaskEvent {
                        task_id: task_id.clone(),
                        kind: format!("{:?}", msg.kind),
                        agent_id: msg.from.to_string(),
                        data: serde_json::to_string(&msg.payload).unwrap_or_default(),
                        timestamp: msg.timestamp.to_rfc3339(),
                    };
                    if tx.send(Ok(event)).await.is_err() {
                        break;
                    }
                }
            }
        });

        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
    }

    async fn daemon_status(
        &self,
        _request: Request<pb::Empty>,
    ) -> Result<Response<pb::DaemonStatusResponse>, Status> {
        Ok(Response::new(pb::DaemonStatusResponse {
            running: true,
            uptime_seconds: self.start_time.elapsed().as_secs(),
            active_agents: 1, // Plan 1: just BackendAgent
            active_tasks: 0,
            session_tokens: self.gateway.session_tokens_used(),
        }))
    }

    async fn cancel_task(
        &self,
        _request: Request<pb::CancelTaskRequest>,
    ) -> Result<Response<pb::TaskResponse>, Status> {
        Err(Status::unimplemented("cancel not yet implemented"))
    }
}

fn task_to_proto(task: &Task) -> pb::TaskResponse {
    pb::TaskResponse {
        id: task.id.to_string(),
        title: task.title.clone(),
        description: task.description.clone(),
        state: serde_json::to_string(&task.state).unwrap_or_default(),
        agent: task.agent.map(|a| a.to_string()),
        tokens_used: task.tokens_used,
        created_at: task.created_at.to_rfc3339(),
        updated_at: task.updated_at.to_rfc3339(),
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("swxd=info".parse()?)
                .add_directive("swx_actors=info".parse()?)
        )
        .init();

    info!("swxd starting...");

    // Setup LLM gateway
    let mut gateway = LlmGateway::new("claude-opus-4-6".into(), Some(5_000_000));

    // Use MockProvider if no API key, ClaudeProvider if available
    if std::env::var("ANTHROPIC_API_KEY").is_ok() {
        let claude = swx_llm::claude::ClaudeProvider::from_env("ANTHROPIC_API_KEY")?;
        gateway.add_provider("claude", Arc::new(claude));
        info!("using Claude API provider");
    } else {
        let mock = MockProvider::new(vec![
            MockResponse::text("I would implement this feature with proper error handling, tests, and documentation. Here's my plan:\n\n1. Create the module structure\n2. Write the core logic\n3. Add error types\n4. Write unit tests\n\nTask complete."),
        ]);
        gateway.add_provider("mock", Arc::new(mock));
        info!("using mock LLM provider (set ANTHROPIC_API_KEY for real API)");
    }
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(256);
    let (event_tx, _) = broadcast::channel::<Message>(256);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(256);

    // Shared task state for gRPC handlers
    let tasks: SharedTasks = Arc::new(tokio::sync::RwLock::new(HashMap::new()));

    // Create conductor
    let mut conductor = Conductor::new(conductor_rx, event_tx.clone());

    // Spawn BackendAgent
    let backend = BackendAgent::new(gateway.clone());
    let backend_handle = mailbox::spawn(Box::new(backend), outbox_tx.clone());
    conductor.register_agent(backend_handle);

    // Give conductor ownership to its run loop (avoids deadlock)
    tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox messages to conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Start gRPC server (Plan 1: TCP. Unix domain socket deferred to Plan 2.)
    let addr: SocketAddr = "127.0.0.1:50051".parse()?;
    let service = SwxService {
        conductor_tx: conductor_tx.clone(),
        event_rx: event_tx.clone(),
        tasks: tasks.clone(),
        start_time: Instant::now(),
        gateway: gateway.clone(),
    };

    info!(addr = %addr, "gRPC server listening");
    Server::builder()
        .add_service(SwarmXServer::new(service))
        .serve(addr)
        .await?;

    Ok(())
}
```

- [ ] **Step 4: Verify daemon compiles**

Run: `cargo build -p swxd`
Expected: Compiles successfully

- [ ] **Step 5: Commit**

```bash
git add crates/swxd/ proto/
git commit -m "feat(daemon): add swxd binary with gRPC server and actor system boot"
```

---

## Chunk 7: CLI Binary

### Task 21: CLI Crate Setup and Daemon Commands

**Files:**
- Create: `crates/swx/Cargo.toml`
- Create: `crates/swx/build.rs`
- Create: `crates/swx/src/main.rs`
- Create: `crates/swx/src/commands/mod.rs`
- Create: `crates/swx/src/commands/daemon.rs`

- [ ] **Step 1: Create swx CLI crate**

`crates/swx/Cargo.toml`:
```toml
[package]
name = "swx"
version = "0.1.0"
edition.workspace = true

[dependencies]
swx-core = { path = "../swx-core" }
tokio.workspace = true
anyhow.workspace = true
tracing.workspace = true
tracing-subscriber.workspace = true
serde_json.workspace = true
clap = { version = "4", features = ["derive"] }
tonic = "0.12"
prost = "0.13"
tokio-stream = "0.1"

[build-dependencies]
tonic-build = "0.12"
```

`crates/swx/build.rs`:
```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    tonic_build::compile_protos("../../proto/swx.proto")?;
    Ok(())
}
```

- [ ] **Step 2: Write CLI main with clap**

`crates/swx/src/main.rs`:
```rust
use clap::{Parser, Subcommand};

mod commands;

pub mod pb {
    tonic::include_proto!("swx");
}

#[derive(Parser)]
#[command(name = "swx", about = "SwarmX CLI - AI agent swarm for code")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Manage the swxd daemon
    Daemon {
        #[command(subcommand)]
        action: DaemonAction,
    },
    // Task and Watch subcommands added in Tasks 22 and 23
}

#[derive(Subcommand)]
enum DaemonAction {
    /// Show daemon status
    Status,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter("swx=info")
        .init();

    let cli = Cli::parse();

    match cli.command {
        Commands::Daemon { action } => match action {
            DaemonAction::Status => commands::daemon::status().await?,
        },
    }

    Ok(())
}
```

- [ ] **Step 3: Write daemon status command**

`crates/swx/src/commands/mod.rs`:
```rust
pub mod daemon;
// task and watch modules added in Tasks 22 and 23
```

`crates/swx/src/commands/daemon.rs`:
```rust
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;

pub async fn status() -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running? Start with: swxd"))?;

    let resp = client.daemon_status(Empty {}).await?.into_inner();

    println!("SwarmX Daemon Status");
    println!("  Running:        {}", if resp.running { "yes" } else { "no" });
    println!("  Uptime:         {}s", resp.uptime_seconds);
    println!("  Active agents:  {}", resp.active_agents);
    println!("  Active tasks:   {}", resp.active_tasks);
    println!("  Session tokens: {}", resp.session_tokens);

    Ok(())
}
```

- [ ] **Step 4: Commit**

```bash
git add crates/swx/
git commit -m "feat(cli): add swx binary with clap and daemon status command"
```

---

### Task 22: Task Create and Show Commands

**Files:**
- Create: `crates/swx/src/commands/task.rs`

- [ ] **Step 1: Write task create and show commands**

`crates/swx/src/commands/task.rs`:
```rust
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::{CreateTaskRequest, GetTaskRequest};

pub async fn create(description: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    println!("Creating task...");

    let resp = client.create_task(CreateTaskRequest {
        description: description.to_string(),
        project_id: String::new(), // Will use default
        title: None,
    }).await?.into_inner();

    println!("Task created: {}", resp.task_id);
    println!("State: {}", resp.state);
    println!();
    println!("Watch with: swx watch {}", resp.task_id);

    Ok(())
}

pub async fn show(task_id: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.get_task(GetTaskRequest {
        task_id: task_id.to_string(),
    }).await?.into_inner();

    println!("Task: {}", resp.id);
    println!("  Title:       {}", resp.title);
    println!("  State:       {}", resp.state);
    println!("  Agent:       {}", resp.agent.unwrap_or_else(|| "unassigned".into()));
    println!("  Tokens used: {}", resp.tokens_used);
    println!("  Created:     {}", resp.created_at);
    println!("  Updated:     {}", resp.updated_at);

    Ok(())
}
```

- [ ] **Step 2: Add task module to commands/mod.rs**

Add to `crates/swx/src/commands/mod.rs`:
```rust
pub mod task;
```

- [ ] **Step 3: Add Task subcommand to main.rs**

Add to the `Commands` enum in `crates/swx/src/main.rs`:
```rust
    /// Create and manage tasks
    Task {
        #[command(subcommand)]
        action: TaskAction,
    },
```

Add `TaskAction` enum:
```rust
#[derive(Subcommand)]
enum TaskAction {
    /// Create a task from natural language
    Create {
        /// Task description
        description: String,
    },
    /// Show task details
    Show {
        /// Task ID
        task_id: String,
    },
}
```

Add to the `match cli.command` block:
```rust
        Commands::Task { action } => match action {
            TaskAction::Create { description } => {
                commands::task::create(&description).await?;
            }
            TaskAction::Show { task_id } => {
                commands::task::show(&task_id).await?;
            }
        },
```

- [ ] **Step 4: Verify it compiles**

Run: `cargo check -p swx`
Expected: Compiles

- [ ] **Step 5: Commit**

```bash
git add crates/swx/src/commands/task.rs crates/swx/src/commands/mod.rs crates/swx/src/main.rs
git commit -m "feat(cli): add task create and show commands"
```

---

### Task 23: Watch Command (Streaming Events)

**Files:**
- Create: `crates/swx/src/commands/watch.rs`

- [ ] **Step 1: Write watch command**

`crates/swx/src/commands/watch.rs`:
```rust
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::WatchTaskRequest;
use tokio_stream::StreamExt;

pub async fn watch(target: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    println!("Watching task {}...", target);
    println!("(Ctrl+C to detach)\n");

    let mut stream = client.watch_task(WatchTaskRequest {
        task_id: target.to_string(),
    }).await?.into_inner();

    while let Some(event) = stream.next().await {
        match event {
            Ok(ev) => {
                println!("[{}] {} | {} | {}",
                    ev.timestamp.chars().take(19).collect::<String>(),
                    ev.agent_id,
                    ev.kind,
                    truncate(&ev.data, 120),
                );
            }
            Err(e) => {
                eprintln!("Stream error: {}", e);
                break;
            }
        }
    }

    println!("\nStream ended.");
    Ok(())
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max).collect::<String>())
    }
}
```

- [ ] **Step 2: Add watch module to commands/mod.rs**

Add to `crates/swx/src/commands/mod.rs`:
```rust
pub mod watch;
```

- [ ] **Step 3: Add Watch subcommand to main.rs**

Add to the `Commands` enum in `crates/swx/src/main.rs`:
```rust
    /// Watch a task or agent in real-time
    Watch {
        /// Task ID or @agent-id
        target: String,
    },
```

Add to the `match cli.command` block:
```rust
        Commands::Watch { target } => {
            commands::watch::watch(&target).await?;
        }
```

- [ ] **Step 4: Verify CLI compiles**

Run: `cargo build -p swx`
Expected: Compiles successfully

- [ ] **Step 5: Commit**

```bash
git add crates/swx/src/commands/watch.rs crates/swx/src/commands/mod.rs crates/swx/src/main.rs
git commit -m "feat(cli): add watch command for streaming task events"
```

---

## Chunk 8: Integration Test + Wrap-up

### Task 24: End-to-End Integration Test

**Files:**
- Create: `tests/e2e_task.rs`

- [ ] **Step 1: Add integration test Cargo config**

Add to workspace root `Cargo.toml` under `[workspace]`:
```toml
[workspace.dependencies]
# ... existing deps ...
tonic = "0.12"
prost = "0.13"
```

- [ ] **Step 2: Write end-to-end test**

`tests/e2e_task.rs`:
```rust
//! End-to-end test: create a task, have the BackendAgent process it via mock LLM,
//! verify the conductor receives the handoff.

use std::sync::Arc;
use std::time::Duration;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::conductor::Conductor;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::id::ProjectId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};

#[tokio::test]
async fn task_flows_through_backend_agent() {
    // Setup mock LLM
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider("mock", Arc::new(MockProvider::new(vec![
        MockResponse::text("Implemented the feature with proper error handling."),
    ])));
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor and register agent
    let mut conductor = Conductor::new(conductor_rx, event_tx);
    let backend = BackendAgent::new(gateway);
    let agent_handle = mailbox::spawn(Box::new(backend), outbox_tx);
    conductor.register_agent(agent_handle);

    // Give conductor ownership to its run loop (avoids deadlock)
    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Create a task and send it via the conductor channel
    let task = Task::new(
        "Add rate limiting".into(),
        "Add rate limiting to /api/users endpoint".into(),
        ProjectId::new(),
    );
    let task_id = task.id;

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Add rate limiting to /api/users endpoint".into(),
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for events (with timeout)
    let mut got_handoff = false;
    let timeout = tokio::time::sleep(Duration::from_secs(5));
    tokio::pin!(timeout);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if msg.task_ref == task_id && matches!(msg.kind, MessageKind::Handoff) {
                        got_handoff = true;
                        break;
                    }
                }
            }
            _ = &mut timeout => {
                break;
            }
        }
    }

    assert!(got_handoff, "expected handoff event from BackendAgent");

    // Cleanup
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
```

- [ ] **Step 3: Run integration test**

Run: `cargo test --test e2e_task`
Expected: 1 test passes

- [ ] **Step 4: Commit**

```bash
git add tests/
git commit -m "test: add end-to-end integration test for task→agent→handoff flow"
```

---

### Task 25: CLAUDE.md for SwarmX

**Files:**
- Create: `CLAUDE.md`

- [ ] **Step 1: Write CLAUDE.md**

```markdown
# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Test

```bash
# Build everything
cargo build --workspace

# Run all tests
cargo test --workspace

# Run tests for a specific crate
cargo test -p swx-core
cargo test -p swx-store
cargo test -p swx-llm
cargo test -p swx-actors
cargo test -p swx-git
cargo test -p swx-sandbox

# Run integration tests
cargo test --test e2e_task

# Build daemon and CLI binaries
cargo build -p swxd -p swx

# Run the daemon (foreground, mock LLM)
cargo run -p swxd

# Run the daemon (real Claude API)
ANTHROPIC_API_KEY=sk-ant-... cargo run -p swxd

# Use the CLI
cargo run -p swx -- daemon status
cargo run -p swx -- task create "description"
cargo run -p swx -- watch <task-id>
```

## Architecture

SwarmX is a Rust workspace with these crates:

- **swx-core** — Shared types (Task, Message, AgentId, Config). No async, no IO.
- **swx-store** — SQLite persistence (rusqlite, WAL mode). Task/message/event CRUD.
- **swx-llm** — LLM provider abstraction. `LlmProvider` trait, `ClaudeProvider`, `MockProvider`, `LlmGateway` (routing, token tracking, budgets).
- **swx-git** — Git CLI wrapper. Worktree create/list/remove.
- **swx-sandbox** — Sandbox profiles (read-only, standard, network, evolve-*) and worktree pool.
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (message router), agent implementations.
- **swxd** — Daemon binary. Boots actor system, gRPC server (tonic).
- **swx** — CLI binary (clap). Connects to swxd via gRPC.

### Message Flow

```
CLI (swx) → gRPC → swxd → Conductor → Agent → LlmGateway → Claude API
                                ↑          |
                                └──────────┘ (handoff back)
```

### Key Design Patterns

- **Actor model**: Each agent is a tokio task with a bounded mpsc mailbox. Supervisor spawns/monitors.
- **Event sourcing**: All messages logged. Task history reconstructable.
- **Mock-first development**: `MockProvider` enables testing without API calls. Set `ANTHROPIC_API_KEY` for real LLM.

## Conventions

- IDs are ULIDs (monotonic, sortable, encode time)
- TaskState is a state machine with enforced transitions
- Messages use typed ACE envelopes
- Config: `~/.swx/config.toml` (global), `{project}/.swx/project.toml` (per-project)

## PRD Reference

Full spec at `docs/prd/2026-03-09-swarmx-prd.md`
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add CLAUDE.md with build commands and architecture overview"
```

---

### Task 26: Verify Full Workspace Build

- [ ] **Step 1: Run full workspace build**

Run: `cargo build --workspace`
Expected: All 8 crates compile

- [ ] **Step 2: Run full test suite**

Run: `cargo test --workspace`
Expected: All tests pass (~30+ tests across all crates)

- [ ] **Step 3: Final commit**

```bash
git add -A
git commit -m "chore: Plan 1 Foundation complete - all crates building and tests passing"
```

- [ ] **Step 4: Push to remote**

```bash
git push origin master
```

---

## Summary

Plan 1 produces a **working vertical slice** with:

| Component | Deliverable |
|-----------|------------|
| `swx-core` | All core types: Task, TaskState (with state machine), Message, AgentId, Config |
| `swx-store` | SQLite persistence with WAL mode, task/message CRUD, event log |
| `swx-llm` | LlmProvider trait, MockProvider, ClaudeProvider, LlmGateway with routing + budgets |
| `swx-git` | Git command wrapper, worktree create/list/remove |
| `swx-sandbox` | Sandbox profiles, worktree pool with acquire/release |
| `swx-actors` | Actor trait, mailbox spawn, Conductor with message routing, BackendAgent |
| `swxd` | Daemon binary with gRPC server, actor system bootstrap |
| `swx` | CLI binary: `daemon status`, `task create`, `task show`, `watch` |

**Total: 8 crates, ~26 tasks, ~70 steps, ~30+ tests, 1 integration test**

**Next plans:**
- Plan 2: Full Agent Pipeline (all agents, quality gates, file ownership)
- Plan 3: Self-Improvement Engine (EvolvePool, skills runtime)
- Plan 4: Code Intelligence (tree-sitter, LSP, embeddings)
- Plan 5: Dashboard (Tauri + React)
- Plan 6: MCP + GitHub Integration
