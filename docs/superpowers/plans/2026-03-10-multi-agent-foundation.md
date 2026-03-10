# Multi-Agent Foundation Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand SwarmX from a single BackendAgent to a multi-agent system with LLM-based task routing, four execution agents, a reviewer, a resolver, and a full amend cycle.

**Architecture:** TaskRouter classifies tasks via LLM and routes to the appropriate execution agent. After Gate 3 passes, Conductor sends a ReviewRequest to the Reviewer. Reviewer approves (Gate 5 proceeds) or sends Feedback, which Conductor forwards to Resolver. Resolver decides amend or defer. Amend cycle re-sends TaskAssign with feedback context, bounded by configurable max attempts.

**Tech Stack:** Rust, tokio, async-trait, swx-core types, swx-llm LlmGateway with MockProvider, TOML for ConductorConfig.

---

## Chunk 1: Core Types and Config

### Task 1: Add ReviewRequest to message types

**Files:**
- Modify: `crates/swx-core/src/message.rs:46-55` (MessageKind enum)
- Modify: `crates/swx-core/src/message.rs:59-77` (MessagePayload enum)
- Test: `crates/swx-core/src/message.rs` (inline tests)

- [ ] **Step 1: Write the failing test**

Add this test at the bottom of the `mod tests` block in `crates/swx-core/src/message.rs` (after line 164):

```rust
#[test]
fn review_request_payload_serde() {
    let payload = MessagePayload::ReviewRequest {
        description: "Add auth".into(),
        handoff_summary: "Implemented JWT middleware".into(),
    };
    let json = serde_json::to_string(&payload).unwrap();
    assert!(json.contains("\"type\":\"review_request\""));
    let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
    if let MessagePayload::ReviewRequest { description, handoff_summary } = parsed {
        assert_eq!(description, "Add auth");
        assert_eq!(handoff_summary, "Implemented JWT middleware");
    } else {
        panic!("expected ReviewRequest payload");
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-core review_request_payload_serde`
Expected: FAIL — `ReviewRequest` is not a variant of `MessagePayload`

- [ ] **Step 3: Add ReviewRequest variant to MessageKind**

In `crates/swx-core/src/message.rs`, add `ReviewRequest` after `ArbiterCommand` in the `MessageKind` enum (line 54):

```rust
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
    ReviewRequest,
}
```

- [ ] **Step 4: Add ReviewRequest variant to MessagePayload**

In `crates/swx-core/src/message.rs`, add `ReviewRequest` after `ArbiterCommand(ArbiterCommand)` in the `MessagePayload` enum (line 76):

```rust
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
    ReviewRequest {
        description: String,
        handoff_summary: String,
    },
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cargo test -p swx-core review_request_payload_serde`
Expected: PASS

- [ ] **Step 6: Run all swx-core tests**

Run: `cargo test -p swx-core`
Expected: All tests pass (existing serde roundtrips still work)

- [ ] **Step 7: Commit**

```bash
git add crates/swx-core/src/message.rs
git commit -m "feat(core): add ReviewRequest message kind and payload"
```

---

### Task 2: Add ConductorConfig

**Files:**
- Modify: `crates/swx-core/src/config.rs:143` (after `dirs()` function, before tests)
- Test: `crates/swx-core/src/config.rs` (inline tests)

- [ ] **Step 1: Write the failing test**

Add this test at the bottom of the `mod tests` block in `crates/swx-core/src/config.rs` (after line 206):

```rust
#[test]
fn conductor_config_defaults() {
    let config = ConductorConfig::default();
    assert_eq!(config.max_amend_attempts, 3);
}

#[test]
fn conductor_config_from_toml() {
    let toml_str = r#"
[conductor]
max_amend_attempts = 5
"#;
    let project: ProjectFile = toml::from_str(toml_str).unwrap();
    assert_eq!(project.conductor.max_amend_attempts, 5);
}

#[test]
fn conductor_config_missing_section_uses_default() {
    let toml_str = "";
    let project: ProjectFile = toml::from_str(toml_str).unwrap();
    assert_eq!(project.conductor.max_amend_attempts, 3);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-core conductor_config`
Expected: FAIL — `ConductorConfig` and `ProjectFile` do not exist

- [ ] **Step 3: Add ConductorConfig and ProjectFile structs**

In `crates/swx-core/src/config.rs`, add these structs after the `dirs()` function (after line 143, before `#[cfg(test)]`):

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConductorConfig {
    #[serde(default = "default_max_amend_attempts")]
    pub max_amend_attempts: u8,
}

fn default_max_amend_attempts() -> u8 { 3 }

impl Default for ConductorConfig {
    fn default() -> Self {
        Self {
            max_amend_attempts: default_max_amend_attempts(),
        }
    }
}

/// Top-level struct for parsing `.swx/project.toml`.
#[derive(Debug, Deserialize)]
pub struct ProjectFile {
    #[serde(default)]
    pub conductor: ConductorConfig,
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p swx-core conductor_config`
Expected: PASS (all 3 tests)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "feat(core): add ConductorConfig with max_amend_attempts"
```

---

## Chunk 2: Execution Agents

These three agents follow the exact same pattern as `BackendAgent` in `crates/swx-actors/src/agents/backend.rs`. Each has:
- A struct with `state: AgentState` and `gateway: Arc<LlmGateway>`
- `fn new(gateway: Arc<LlmGateway>) -> Self`
- `Actor` impl: `id()` returns the correct `AgentId`, `handle()` processes `TaskAssign` → LLM call → `Handoff`
- A synthetic artifact in the handoff to satisfy Gate 3
- One unit test with a `MockProvider`

### Task 3: FrontendAgent

**Files:**
- Create: `crates/swx-actors/src/agents/frontend.rs`
- Test: inline in the same file

- [ ] **Step 1: Write the complete agent file with test**

Create `crates/swx-actors/src/agents/frontend.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The FrontendAgent handles UI and client-side implementation tasks.
pub struct FrontendAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl FrontendAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for FrontendAgent {
    fn id(&self) -> AgentId {
        AgentId::Frontend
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

        info!(task = %task_id, "FrontendAgent processing task");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a frontend implementation agent. You specialize in building UI components, layouts, styling, and client-side logic. Respond with a summary of what you would implement.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: description,
            },
        ];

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
                limitations: vec!["Plan 2B: no tool execution yet".into()],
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
            MockResponse::text("I would implement a responsive dashboard with React components."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn frontend_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = FrontendAgent::new(gateway);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Frontend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Build a responsive dashboard".into(),
            },
        );

        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Frontend);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));

        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("dashboard"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/agents/mod.rs`, add:

```rust
pub mod backend;
pub mod frontend;
```

- [ ] **Step 3: Run test to verify it passes**

Run: `cargo test -p swx-actors frontend_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/frontend.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(actors): add FrontendAgent"
```

---

### Task 4: ApiAgent

**Files:**
- Create: `crates/swx-actors/src/agents/api.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: inline in the same file

- [ ] **Step 1: Write the complete agent file with test**

Create `crates/swx-actors/src/agents/api.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The ApiAgent handles REST/GraphQL endpoint implementation tasks.
pub struct ApiAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl ApiAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for ApiAgent {
    fn id(&self) -> AgentId {
        AgentId::Api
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

        info!(task = %task_id, "ApiAgent processing task");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are an API implementation agent. You specialize in designing and implementing REST/GraphQL endpoints, middleware, request validation, and routing. Respond with a summary of what you would implement.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: description,
            },
        ];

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
                limitations: vec!["Plan 2B: no tool execution yet".into()],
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
            MockResponse::text("I would implement RESTful endpoints with proper validation."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn api_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = ApiAgent::new(gateway);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Api,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Create REST endpoints for user management".into(),
            },
        );

        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Api);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));

        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("endpoints"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/agents/mod.rs`, add `pub mod api;` so it reads:

```rust
pub mod backend;
pub mod frontend;
pub mod api;
```

- [ ] **Step 3: Run test to verify it passes**

Run: `cargo test -p swx-actors api_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/api.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(actors): add ApiAgent"
```

---

### Task 5: DataAgent

**Files:**
- Create: `crates/swx-actors/src/agents/data.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: inline in the same file

- [ ] **Step 1: Write the complete agent file with test**

Create `crates/swx-actors/src/agents/data.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The DataAgent handles database and data layer implementation tasks.
pub struct DataAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl DataAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for DataAgent {
    fn id(&self) -> AgentId {
        AgentId::Data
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

        info!(task = %task_id, "DataAgent processing task");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a data layer implementation agent. You specialize in database models, migrations, queries, schema design, and ORM configuration. Respond with a summary of what you would implement.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: description,
            },
        ];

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
                limitations: vec!["Plan 2B: no tool execution yet".into()],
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
            MockResponse::text("I would design the schema with proper migrations and indexes."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn data_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = DataAgent::new(gateway);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Data,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Design user table schema with indexes".into(),
            },
        );

        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Data);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));

        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("schema"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/agents/mod.rs`, add `pub mod data;` so it reads:

```rust
pub mod backend;
pub mod frontend;
pub mod api;
pub mod data;
```

- [ ] **Step 3: Run test to verify it passes**

Run: `cargo test -p swx-actors data_agent_handles_task`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/data.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(actors): add DataAgent"
```

---

## Chunk 3: Assurance Agents

### Task 6: ReviewerAgent

**Files:**
- Create: `crates/swx-actors/src/agents/reviewer.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: inline in the same file

The Reviewer receives `ReviewRequest` messages and responds with either a `Status` (review_approved/review_error) or `Feedback` message. It uses the LLM to evaluate work quality.

- [ ] **Step 1: Write the complete agent file with tests**

Create `crates/swx-actors/src/agents/reviewer.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error, warn};

use crate::actor::Actor;

/// The ReviewerAgent evaluates work done by execution agents.
pub struct ReviewerAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl ReviewerAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
    }
}

#[async_trait::async_trait]
impl Actor for ReviewerAgent {
    fn id(&self) -> AgentId {
        AgentId::Reviewer
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (description, handoff_summary) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary } => {
                (description.clone(), handoff_summary.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ReviewerAgent reviewing task");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a code review agent. Given a task description and the implementation summary, evaluate whether the work is complete, correct, and addresses all requirements. If the work looks good, respond with 'APPROVED: [brief reason]'. If there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description of the issue]'.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: format!(
                    "Task: {}\n\nImplementation summary:\n{}",
                    description, handoff_summary
                ),
            },
        ];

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

        // Parse the response
        let trimmed = full_response.trim();
        let response_msg = if trimmed.starts_with("APPROVED") {
            let detail = trimmed.strip_prefix("APPROVED:").unwrap_or(trimmed).trim();
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_approved".into(),
                    detail: Some(detail.to_string()),
                },
            )
        } else if trimmed.starts_with("ISSUES") {
            let issue_text = trimmed.strip_prefix("ISSUES:").unwrap_or(trimmed).trim();
            let severity = parse_severity(issue_text);

            Message::new(
                self.id(),
                AgentId::Conductor,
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
                    description: issue_text.to_string(),
                    evidence: handoff_summary,
                    recommendation: "Address the identified issues".into(),
                }),
            )
        } else {
            // Fail-closed: parse failure → review_error → ArbiterHold
            warn!(task = %task_id, response = %trimmed, "failed to parse review response");
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_error".into(),
                    detail: Some("failed to parse review response".into()),
                },
            )
        };

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
    }
}

fn parse_severity(text: &str) -> Severity {
    let lower = text.to_lowercase();
    if lower.contains("blocker") {
        Severity::Blocker
    } else if lower.contains("major") {
        Severity::Major
    } else if lower.contains("minor") {
        Severity::Minor
    } else {
        Severity::Suggestion
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn review_request_msg(task_id: swx_core::id::TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Reviewer,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add auth middleware".into(),
                handoff_summary: "Implemented JWT validation".into(),
            },
        )
    }

    #[tokio::test]
    async fn reviewer_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Implementation looks correct");
        let mut agent = ReviewerAgent::new(gateway);
        let task_id = TaskId::new();

        let responses = agent.handle(review_request_msg(task_id)).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_ref().unwrap().contains("correct"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn reviewer_finds_issues() {
        let gateway = mock_gateway_with_response("ISSUES: [severity: major] Missing error handling for invalid tokens");
        let mut agent = ReviewerAgent::new(gateway);
        let task_id = TaskId::new();

        let responses = agent.handle(review_request_msg(task_id)).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(f) = &responses[0].payload {
            assert_eq!(f.severity, Severity::Major);
            assert!(f.description.contains("error handling"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn reviewer_parse_failure_sends_error() {
        let gateway = mock_gateway_with_response("I think the code looks fine but has some issues maybe");
        let mut agent = ReviewerAgent::new(gateway);
        let task_id = TaskId::new();

        let responses = agent.handle(review_request_msg(task_id)).await.unwrap();
        assert_eq!(responses.len(), 1);

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_error");
        } else {
            panic!("expected Status payload with review_error");
        }
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/agents/mod.rs`, add `pub mod reviewer;` so it reads:

```rust
pub mod backend;
pub mod frontend;
pub mod api;
pub mod data;
pub mod reviewer;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-actors reviewer`
Expected: PASS (all 3 tests: `reviewer_approves`, `reviewer_finds_issues`, `reviewer_parse_failure_sends_error`)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/reviewer.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(actors): add ReviewerAgent with fail-closed parse logic"
```

---

### Task 7: ResolverAgent

**Files:**
- Create: `crates/swx-actors/src/agents/resolver.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`
- Test: inline in the same file

The Resolver receives `Feedback` messages and responds with `Status` (amend or defer).

- [ ] **Step 1: Write the complete agent file with tests**

Create `crates/swx-actors/src/agents/resolver.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The ResolverAgent triages feedback and decides amend vs. defer.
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

        info!(task = %task_id, "ResolverAgent triaging feedback");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: "You are a feedback triage agent. Given review feedback about a task, decide whether the executing agent should amend their work (fix the issues) or whether the issues should be deferred (logged as known issues for later). For blocking or major issues, prefer amendment. For minor or cosmetic issues, prefer deferral. Respond with either 'AMEND: [instructions for the agent]' or 'DEFER: [reason for deferring]'.".into(),
            },
            ChatMessage {
                role: Role::User,
                content: format!(
                    "Feedback severity: {:?}\nDescription: {}\nRecommendation: {}",
                    feedback.severity, feedback.description, feedback.recommendation
                ),
            },
        ];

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

        // Parse the response
        let trimmed = full_response.trim();
        let (state, detail) = if trimmed.starts_with("AMEND") {
            let instructions = trimmed.strip_prefix("AMEND:").unwrap_or(trimmed).trim();
            ("amend", instructions.to_string())
        } else if trimmed.starts_with("DEFER") {
            let reason = trimmed.strip_prefix("DEFER:").unwrap_or(trimmed).trim();
            ("defer", reason.to_string())
        } else {
            // Parse failure: default based on severity
            match feedback.severity {
                Severity::Blocker | Severity::Major => ("amend", full_response.clone()),
                Severity::Minor | Severity::Suggestion => ("defer", full_response.clone()),
            }
        };

        let response_msg = Message::new(
            self.id(),
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: state.into(),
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
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn feedback_msg(task_id: TaskId, severity: Severity) -> Message {
        Message::new(
            AgentId::Reviewer,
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
        let task_id = TaskId::new();

        let responses = agent.handle(feedback_msg(task_id, Severity::Major)).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Resolver);

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "amend");
            assert!(detail.as_ref().unwrap().contains("try-catch"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn resolver_decides_defer() {
        let gateway = mock_gateway_with_response("DEFER: Minor style issue, can be addressed later");
        let mut agent = ResolverAgent::new(gateway);
        let task_id = TaskId::new();

        let responses = agent.handle(feedback_msg(task_id, Severity::Minor)).await.unwrap();
        assert_eq!(responses.len(), 1);

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "defer");
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn resolver_parse_failure_defaults_by_severity() {
        // Blocker severity + unparseable response → defaults to amend
        let gateway = mock_gateway_with_response("I'm not sure what to do here");
        let mut agent = ResolverAgent::new(gateway);
        let task_id = TaskId::new();

        let responses = agent.handle(feedback_msg(task_id, Severity::Blocker)).await.unwrap();
        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "amend");
        } else {
            panic!("expected Status payload");
        }
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/agents/mod.rs`, add `pub mod resolver;` so it reads:

```rust
pub mod backend;
pub mod frontend;
pub mod api;
pub mod data;
pub mod reviewer;
pub mod resolver;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-actors resolver`
Expected: PASS (all 3 tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/resolver.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(actors): add ResolverAgent with severity-based fallback"
```

---

## Chunk 4: Task Router

### Task 8: TaskRouter

**Files:**
- Create: `crates/swx-actors/src/router.rs`
- Modify: `crates/swx-actors/src/lib.rs`
- Test: inline in the same file

The TaskRouter uses the LLM to classify which execution agent should handle a task.

- [ ] **Step 1: Write the complete router file with tests**

Create `crates/swx-actors/src/router.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::AgentId;
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, warn};

/// Routes tasks to the appropriate execution agent via LLM classification.
pub struct TaskRouter {
    gateway: Arc<LlmGateway>,
}

impl TaskRouter {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self { gateway }
    }

    /// Classify a task description to determine which agent should handle it.
    pub async fn classify(
        &self,
        description: &str,
        available: &[AgentId],
    ) -> AgentId {
        let agent_list = available
            .iter()
            .filter_map(|id| agent_domain(id).map(|domain| format!("- {} -- {}", id, domain)))
            .collect::<Vec<_>>()
            .join("\n");

        let messages = vec![
            ChatMessage {
                role: Role::System,
                content: format!(
                    "Given this task description, which agent should handle it?\nAvailable agents:\n{}\nRespond with ONLY the agent name, nothing else.",
                    agent_list
                ),
            },
            ChatMessage {
                role: Role::User,
                content: description.to_string(),
            },
        ];

        let mut full_response = String::new();

        match self.gateway.chat(&AgentId::Conductor, "routing", &messages, &[]).await {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done { input_tokens, output_tokens, .. } => {
                            self.gateway.record_usage("routing", input_tokens, output_tokens).await;
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                warn!(error = %e, "routing LLM call failed, falling back to Backend");
                return AgentId::Backend;
            }
        }

        // Parse: take first whitespace-delimited token, lowercase, match
        let first_token = full_response
            .trim()
            .split_whitespace()
            .next()
            .unwrap_or("");

        match parse_agent_name(first_token) {
            Some(id) if available.contains(&id) => {
                info!(agent = %id, "task routed");
                id
            }
            _ => {
                warn!(response = %full_response, "unrecognized agent, falling back to Backend");
                AgentId::Backend
            }
        }
    }
}

/// Map a lowercase agent name string to an AgentId.
/// Only execution agents are valid routing targets.
fn parse_agent_name(s: &str) -> Option<AgentId> {
    match s.trim().to_lowercase().as_str() {
        "frontend" | "@frontend" => Some(AgentId::Frontend),
        "backend" | "@backend" => Some(AgentId::Backend),
        "api" | "@api" => Some(AgentId::Api),
        "data" | "@data" => Some(AgentId::Data),
        _ => None,
    }
}

/// Return the domain description for an execution agent (used in routing prompts).
fn agent_domain(id: &AgentId) -> Option<&'static str> {
    match id {
        AgentId::Frontend => Some("UI components, layouts, styling, CSS, React, accessibility"),
        AgentId::Backend => Some("server logic, business rules, application code"),
        AgentId::Api => Some("REST/GraphQL endpoints, middleware, request validation, routing"),
        AgentId::Data => Some("database models, migrations, queries, schema design"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn available_agents() -> Vec<AgentId> {
        vec![AgentId::Frontend, AgentId::Backend, AgentId::Api, AgentId::Data]
    }

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn routes_to_frontend() {
        let gateway = mock_gateway_with_response("frontend");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Build a login page", &available_agents()).await;
        assert_eq!(result, AgentId::Frontend);
    }

    #[tokio::test]
    async fn routes_to_data() {
        let gateway = mock_gateway_with_response("data");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Create user table migration", &available_agents()).await;
        assert_eq!(result, AgentId::Data);
    }

    #[tokio::test]
    async fn falls_back_to_backend_on_gibberish() {
        let gateway = mock_gateway_with_response("I think maybe the quantum flux capacitor agent");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Do something", &available_agents()).await;
        assert_eq!(result, AgentId::Backend);
    }

    #[tokio::test]
    async fn handles_at_prefix() {
        let gateway = mock_gateway_with_response("@api");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Add REST endpoint", &available_agents()).await;
        assert_eq!(result, AgentId::Api);
    }
}
```

- [ ] **Step 2: Add module declaration**

In `crates/swx-actors/src/lib.rs`, add `pub mod router;` so it reads:

```rust
pub mod actor;
pub mod mailbox;
pub mod conductor;
pub mod agents;
pub mod gatekeeper;
pub mod router;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-actors router`
Expected: PASS (all 4 tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/router.rs crates/swx-actors/src/lib.rs
git commit -m "feat(actors): add TaskRouter with LLM-based classification"
```

---

## Chunk 5: Conductor Pipeline Refactor

### Task 9: Refactor Conductor for multi-agent pipeline

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (complete rewrite)
- Test: inline tests in the same file

This is the largest task. The Conductor gains:
- A `TaskRouter` for classifying incoming tasks
- A `ConductorConfig` for amend limits
- `handoff_summaries: HashMap<TaskId, String>` for passing context to reviewer
- `handle_task_assign()` — classify and route
- `handle_status()` — sender-based dispatch (reviewer approved/error, resolver amend/defer)
- `handle_feedback()` — forward to Resolver
- Updated `handle_handoff()` — Gate 3 → InReview → send ReviewRequest (no Gate 5 here)
- `handle_review_approved()` — Gate 5 → Approved → Merged + cleanup
- `handle_amend()` — amend cycle with limit check
- `handle_defer()` — log deferral, run Gate 5
- `escalate_to_arbiter_hold()` — transition task + cleanup

**Important:** The `Conductor::new()` signature changes. This task includes updating the inline unit test but NOT the e2e tests (that's Task 10).

- [ ] **Step 1: Rewrite conductor.rs**

Replace the entire contents of `crates/swx-actors/src/conductor.rs` with:

```rust
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use swx_core::agent::AgentId;
use swx_core::config::ConductorConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn, error};

use crate::actor::ActorHandle;
use crate::gatekeeper::{GateKeeper, SharedStore};
use crate::router::TaskRouter;

/// The Conductor orchestrates task routing, gate enforcement, and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, ActorHandle>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    store: SharedStore,
    gatekeeper: GateKeeper,
    router: TaskRouter,
    config: ConductorConfig,
    /// Map of task_id -> worktree path for gate checks.
    worktree_paths: HashMap<TaskId, PathBuf>,
    /// Map of task_id -> handoff summary for reviewer context.
    handoff_summaries: HashMap<TaskId, String>,
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
        store: SharedStore,
        gateway: Arc<LlmGateway>,
        config: ConductorConfig,
    ) -> Self {
        let gatekeeper = GateKeeper::new(store.clone());
        let router = TaskRouter::new(gateway);
        Self {
            agents: HashMap::new(),
            inbox,
            event_tx,
            store,
            gatekeeper,
            router,
            config,
            worktree_paths: HashMap::new(),
            handoff_summaries: HashMap::new(),
        }
    }

    pub fn register_agent(&mut self, handle: ActorHandle) {
        info!(agent = %handle.id, "registered agent");
        self.agents.insert(handle.id, handle);
    }

    /// Set worktree path for a task (used by gate checks).
    pub fn set_worktree_path(&mut self, task_id: TaskId, path: PathBuf) {
        self.worktree_paths.insert(task_id, path);
    }

    /// Returns the list of registered execution agent IDs.
    fn execution_agents(&self) -> Vec<AgentId> {
        self.agents.keys()
            .filter(|id| matches!(id.pool(), swx_core::agent::AgentPool::Execution))
            .copied()
            .collect()
    }

    /// Run the conductor's message routing loop.
    pub async fn run(&mut self) {
        info!("conductor started");

        while let Some(msg) = self.inbox.recv().await {
            // Broadcast all messages to event bus
            let _ = self.event_tx.send(msg.clone());

            match msg.kind {
                MessageKind::TaskAssign => {
                    self.handle_task_assign(&msg).await;
                }
                MessageKind::Handoff => {
                    self.handle_handoff(&msg).await;
                }
                MessageKind::Feedback => {
                    self.handle_feedback(&msg).await;
                }
                MessageKind::Status => {
                    self.handle_status(&msg).await;
                }
                MessageKind::ReviewRequest => {
                    // ReviewRequest only goes outbound (Conductor -> Reviewer), never inbound
                    warn!("unexpected ReviewRequest received by conductor");
                }
                MessageKind::Escalation => {
                    warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
                }
                MessageKind::ArbiterCommand => {
                    self.handle_arbiter_command(&msg).await;
                }
                _ => {
                    self.route_to_agent(&msg).await;
                }
            }
        }

        info!("conductor stopped");
    }

    async fn route_to_agent(&self, msg: &Message) {
        if let Some(handle) = self.agents.get(&msg.to) {
            if let Err(e) = handle.send(msg.clone()).await {
                error!(agent = %msg.to, error = %e, "failed to route message");
            }
        } else {
            warn!(agent = %msg.to, "no agent registered for routing target");
        }
    }

    /// Handle incoming TaskAssign: classify via router and forward to agent.
    async fn handle_task_assign(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let description = match &msg.payload {
            MessagePayload::TaskAssign { description } => description.clone(),
            _ => return,
        };

        // Classify via router
        let available = self.execution_agents();
        let target = if available.is_empty() {
            AgentId::Backend
        } else {
            self.router.classify(&description, &available).await
        };

        info!(task = %task_id, agent = %target, "task routed");

        // Update task.agent in Store
        if let Some(mut task) = self.load_task(&task_id).await {
            task.agent = Some(target);
            self.update_task_in_store(&task).await;
        }

        // Forward to the classified agent
        let routed_msg = Message::new(
            AgentId::Conductor,
            target,
            MessageKind::TaskAssign,
            task_id,
            msg.payload.clone(),
        );
        self.route_to_agent(&routed_msg).await;
    }

    /// Handle a handoff: copy artifacts, run Gate 3, send to reviewer.
    async fn handle_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(from = %msg.from, task = %task_id, "handoff received");

        // Load task from store
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => {
                error!(task = %task_id, "failed to load task for handoff");
                return;
            }
        };

        // Copy artifacts from handoff into task.outputs
        if let MessagePayload::Handoff(ref handoff) = msg.payload {
            task.outputs = handoff.artifacts.clone();
        }

        // Gate 3: Implementation Complete
        let worktree = self.worktree_paths.get(&task_id).cloned();
        let worktree_path = worktree.unwrap_or_else(|| PathBuf::from("."));

        let gate3_result = self.gatekeeper.check_gate3(&task, &worktree_path).await;

        if !gate3_result.passed() {
            info!(task = %task.id, "gate 3 failed, sending feedback to agent");

            if let Some(agent) = task.agent {
                let status_msg = Message::new(
                    AgentId::Conductor,
                    agent,
                    MessageKind::Status,
                    task.id,
                    MessagePayload::Status {
                        state: "gate3_failed".into(),
                        detail: Some(truncate_output(&gate3_result.output, 2000)),
                    },
                );
                self.route_to_agent(&status_msg).await;
            }

            self.update_task_in_store(&task).await;
            return;
        }

        // Gate 3 passed -> advance to InReview
        info!(task = %task.id, "gate 3 passed, advancing to InReview");
        let _ = task.transition(TaskState::InReview);
        self.update_task_in_store(&task).await;

        // Store handoff summary for reviewer
        if let MessagePayload::Handoff(ref h) = msg.payload {
            self.handoff_summaries.insert(task.id, h.summary.clone());
        }

        // Send ReviewRequest to @reviewer
        if self.agents.contains_key(&AgentId::Reviewer) {
            let review_msg = Message::new(
                AgentId::Conductor,
                AgentId::Reviewer,
                MessageKind::ReviewRequest,
                task.id,
                MessagePayload::ReviewRequest {
                    description: task.description.clone(),
                    handoff_summary: self.handoff_summaries.get(&task.id).cloned().unwrap_or_default(),
                },
            );
            self.route_to_agent(&review_msg).await;
        } else {
            // No reviewer registered: skip review, go straight to Gate 5
            info!(task = %task.id, "no reviewer registered, skipping review");
            self.advance_through_gate5(&mut task).await;
        }
    }

    /// Handle Status messages — dispatch based on sender and state.
    async fn handle_status(&mut self, msg: &Message) {
        if let MessagePayload::Status { ref state, ref detail } = msg.payload {
            match (msg.from, state.as_str()) {
                (AgentId::Reviewer, "review_approved") => {
                    info!(task = %msg.task_ref, "review approved");
                    self.handle_review_approved(msg).await;
                }
                (AgentId::Reviewer, "review_error") => {
                    warn!(task = %msg.task_ref, detail = ?detail, "review parse error, escalating");
                    self.escalate_to_arbiter_hold(msg.task_ref, "review parse error").await;
                }
                (AgentId::Resolver, "amend") => {
                    info!(task = %msg.task_ref, "resolver decided: amend");
                    self.handle_amend(msg).await;
                }
                (AgentId::Resolver, "defer") => {
                    info!(task = %msg.task_ref, "resolver decided: defer");
                    self.handle_defer(msg).await;
                }
                _ => {
                    // Other status messages are broadcast-only (already handled above)
                }
            }
        }
    }

    /// Handle Feedback messages — forward to Resolver.
    async fn handle_feedback(&self, msg: &Message) {
        info!(from = %msg.from, task = %msg.task_ref, "feedback received, routing to resolver");
        let resolver_msg = Message::new(
            msg.from,
            AgentId::Resolver,
            MessageKind::Feedback,
            msg.task_ref,
            msg.payload.clone(),
        );
        self.route_to_agent(&resolver_msg).await;
    }

    /// Review approved: run Gate 5, advance to Merged.
    async fn handle_review_approved(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        self.advance_through_gate5(&mut task).await;
    }

    /// Run Gate 5 and advance task to Approved -> Merged.
    async fn advance_through_gate5(&mut self, task: &mut Task) {
        let gate5_result = self.gatekeeper.check_gate5(task).await;

        if !gate5_result.passed() {
            info!(task = %task.id, output = %gate5_result.output, "gate 5 failed");
            return;
        }

        info!(task = %task.id, "gate 5 passed, advancing to Approved");
        let _ = task.transition(TaskState::Approved);
        self.update_task_in_store(task).await;

        info!(task = %task.id, "advancing to Merged (git merge deferred)");
        let _ = task.transition(TaskState::Merged);
        self.update_task_in_store(task).await;

        // Cleanup
        self.handoff_summaries.remove(&task.id);
    }

    /// Handle amend: re-send task to execution agent with feedback.
    async fn handle_amend(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let feedback_detail = match &msg.payload {
            MessagePayload::Status { detail, .. } => detail.clone().unwrap_or_default(),
            _ => String::new(),
        };

        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        // Get current amend attempt count
        let current_attempt = match &task.state {
            TaskState::Amending { attempt } => *attempt,
            TaskState::InReview => 0,
            _ => 0,
        };

        let max = self.config.max_amend_attempts;

        if current_attempt >= max {
            // At limit: escalate to ArbiterHold
            let reason = format!("max amendment attempts ({}) exceeded", max);
            warn!(task = %task_id, %reason);
            self.escalate_to_arbiter_hold(task_id, &reason).await;
            return;
        }

        let new_attempt = current_attempt + 1;
        info!(task = %task_id, attempt = new_attempt, max = max, "amending task");

        // InReview -> Amending
        let _ = task.transition(TaskState::Amending { attempt: new_attempt });
        self.update_task_in_store(&task).await;

        // Amending -> InProgress
        let _ = task.transition(TaskState::InProgress);
        self.update_task_in_store(&task).await;

        // Re-send TaskAssign to original agent with feedback context
        if let Some(agent) = task.agent {
            let amended_description = format!(
                "[Amendment attempt {}/{}]: {}\n\nOriginal task: {}",
                new_attempt, max, feedback_detail, task.description
            );
            let assign_msg = Message::new(
                AgentId::Conductor,
                agent,
                MessageKind::TaskAssign,
                task_id,
                MessagePayload::TaskAssign {
                    description: amended_description,
                },
            );
            self.route_to_agent(&assign_msg).await;
        }
    }

    /// Handle defer: log deferral, run Gate 5 to advance.
    async fn handle_defer(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(task = %task_id, "deferring feedback, advancing to gate 5");

        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        self.advance_through_gate5(&mut task).await;
    }

    /// Escalate task to ArbiterHold state.
    async fn escalate_to_arbiter_hold(&mut self, task_id: TaskId, reason: &str) {
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        let _ = task.transition(TaskState::ArbiterHold {
            reason: reason.to_string(),
        });
        self.update_task_in_store(&task).await;

        // Cleanup
        self.handoff_summaries.remove(&task_id);
    }

    async fn load_task(&self, task_id: &TaskId) -> Option<Task> {
        let store = self.store.lock().await;
        match store.get_task(task_id) {
            Ok(t) => Some(t),
            Err(e) => {
                error!(task = %task_id, error = %e, "failed to load task");
                None
            }
        }
    }

    async fn update_task_in_store(&self, task: &Task) {
        let store = self.store.lock().await;
        if let Err(e) = store.update_task(task) {
            error!(task = %task.id, error = %e, "failed to update task in store");
        }
    }

    async fn handle_arbiter_command(&self, msg: &Message) {
        if let MessagePayload::ArbiterCommand(ref cmd) = msg.payload {
            info!(command = ?cmd, task = %msg.task_ref, "arbiter command");
        }
    }

    /// Get a task from the store.
    pub async fn get_task(&self, id: &TaskId) -> Option<Task> {
        self.load_task(id).await
    }
}

fn truncate_output(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...[truncated]", s.chars().take(max).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mailbox;
    use swx_core::agent::AgentState;
    use swx_core::config::ConductorConfig;
    use swx_core::id::ProjectId;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn test_store() -> SharedStore {
        std::sync::Arc::new(tokio::sync::Mutex::new(
            swx_store::db::Store::open_in_memory().unwrap(),
        ))
    }

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text("backend"),
        ]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    struct StubAgent {
        id: AgentId,
    }

    #[async_trait::async_trait]
    impl crate::actor::Actor for StubAgent {
        fn id(&self) -> AgentId { self.id }
        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![Message::new(
                self.id,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary: "done".into(),
                    artifacts: vec![Artifact {
                        path: "src/lib.rs".into(),
                        action: ArtifactAction::Created,
                        checksum: Sha256("abc".into()),
                        description: "impl".into(),
                    }],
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
    async fn conductor_creates_task_and_routes() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(
            inbox_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let agent_handle = mailbox::spawn(
            Box::new(StubAgent { id: AgentId::Backend }),
            outbox_tx,
        );
        conductor.register_agent(agent_handle);

        // Insert task into store
        let mut task = Task::new("test".into(), "do it".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        task.agent = Some(AgentId::Backend);
        {
            let s = store.lock().await;
            s.insert_task(&task).unwrap();
        }

        // Verify task is in store
        let loaded = conductor.get_task(&task.id).await;
        assert!(loaded.is_some());
        assert!(matches!(loaded.unwrap().state, TaskState::Assigned));
    }

    /// Helper: create a conductor with channels, returning (conductor, conductor_tx, outbox_rx, store)
    async fn setup_conductor_with_agents(
        config: ConductorConfig,
    ) -> (
        tokio::task::JoinHandle<()>,
        mpsc::Sender<Message>,
        broadcast::Receiver<Message>,
        SharedStore,
    ) {
        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel(64);
        let (event_tx, event_rx) = broadcast::channel(64);
        let (outbox_tx, mut outbox_rx) = mpsc::channel(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway.clone(),
            config,
        );

        // Register stub execution agent
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent { id: AgentId::Backend }),
            outbox_tx.clone(),
        ));

        // Register stub reviewer that approves
        struct ApproveReviewer;
        #[async_trait::async_trait]
        impl crate::actor::Actor for ApproveReviewer {
            fn id(&self) -> AgentId { AgentId::Reviewer }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reviewer,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: "review_approved".into(),
                        detail: Some("looks good".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState { AgentState::Idle }
        }
        conductor.register_agent(mailbox::spawn(
            Box::new(ApproveReviewer),
            outbox_tx.clone(),
        ));

        // Register stub resolver
        struct AmendResolver;
        #[async_trait::async_trait]
        impl crate::actor::Actor for AmendResolver {
            fn id(&self) -> AgentId { AgentId::Resolver }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Resolver,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: "amend".into(),
                        detail: Some("fix the issues".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState { AgentState::Idle }
        }
        conductor.register_agent(mailbox::spawn(
            Box::new(AmendResolver),
            outbox_tx.clone(),
        ));

        // Forward outbox -> conductor
        let conductor_tx_clone = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = conductor_tx_clone.send(msg).await;
            }
        });

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        (conductor_handle, conductor_tx, event_rx, store)
    }

    /// Helper: insert a task in InProgress state with worktree
    async fn insert_in_progress_task(store: &SharedStore) -> Task {
        let mut task = Task::new("test".into(), "do stuff".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        {
            let s = store.lock().await;
            s.insert_task(&task).unwrap();
        }
        task
    }

    #[tokio::test]
    async fn review_approved_advances_to_merged() {
        use std::time::Duration;
        use std::fs;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Create temp worktree for gate checks
        let worktree_dir = tempfile::tempdir().unwrap();
        let swx_dir = worktree_dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(swx_dir.join("verification.toml"), "[verification]\ncommands = [\"echo ok\"]\n").unwrap();

        // We can't call set_worktree_path after spawning conductor, so worktree will default to "."
        // Gate 3 will pass because artifacts exist and verification is skipped (no .swx in ".")

        // Send a Handoff directly (simulating agent completing work)
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: "done".into(),
                artifacts: vec![Artifact {
                    path: "src/lib.rs".into(),
                    action: ArtifactAction::Created,
                    checksum: Sha256("abc".into()),
                    description: "impl".into(),
                }],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                verification_report: None,
            }),
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll store for Merged state
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_merged = false;
        while std::time::Instant::now() < deadline {
            let s = store.lock().await;
            if let Ok(t) = s.get_task(&task_id) {
                if matches!(t.state, TaskState::Merged) {
                    reached_merged = true;
                    break;
                }
            }
            drop(s);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(reached_merged, "expected task to reach Merged after review approval");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn review_feedback_triggers_amend_cycle() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Simulate: task is in InReview (after Gate 3 passed)
        {
            let s = store.lock().await;
            let mut t = s.get_task(&task_id).unwrap();
            let _ = t.transition(TaskState::InReview);
            s.update_task(&t).unwrap();
        }

        // Send Feedback from Reviewer -> Conductor will forward to Resolver
        // Resolver stub sends "amend" -> Conductor should transition InReview -> Amending -> InProgress
        let feedback_msg = Message::new(
            AgentId::Reviewer,
            AgentId::Conductor,
            MessageKind::Feedback,
            task_id,
            MessagePayload::Feedback(swx_core::message::Feedback {
                severity: swx_core::message::Severity::Major,
                location: swx_core::artifact::CodeLocation {
                    file: "unknown".into(),
                    line: None,
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "Missing error handling".into(),
                evidence: "summary".into(),
                recommendation: "fix it".into(),
            }),
        );
        conductor_tx.send(feedback_msg).await.unwrap();

        // Poll store for InProgress state (amend cycle completes)
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut back_to_in_progress = false;
        while std::time::Instant::now() < deadline {
            let s = store.lock().await;
            if let Ok(t) = s.get_task(&task_id) {
                if matches!(t.state, TaskState::InProgress) {
                    back_to_in_progress = true;
                    break;
                }
            }
            drop(s);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(back_to_in_progress, "expected task to return to InProgress after amend");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn amend_limit_escalates_to_arbiter_hold() {
        use std::time::Duration;

        // Set max_amend_attempts = 1
        let config = ConductorConfig { max_amend_attempts: 1 };
        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(config).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Put task in InReview state
        {
            let s = store.lock().await;
            let mut t = s.get_task(&task_id).unwrap();
            let _ = t.transition(TaskState::InReview);
            s.update_task(&t).unwrap();
        }

        // Send amend Status from Resolver (attempt 1 — should succeed since 0 < 1)
        let amend_msg = Message::new(
            AgentId::Resolver,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: "amend".into(),
                detail: Some("fix it".into()),
            },
        );
        conductor_tx.send(amend_msg).await.unwrap();

        // Wait for task to go back to InProgress (first amend succeeds)
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        loop {
            let s = store.lock().await;
            if let Ok(t) = s.get_task(&task_id) {
                if matches!(t.state, TaskState::InProgress) {
                    break;
                }
            }
            drop(s);
            if std::time::Instant::now() > deadline { panic!("first amend did not succeed"); }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        // Now put task back in InReview for second amend attempt
        {
            let s = store.lock().await;
            let mut t = s.get_task(&task_id).unwrap();
            let _ = t.transition(TaskState::InReview);
            s.update_task(&t).unwrap();
        }

        // Send second amend — should exceed limit (attempt 1 >= max 1)
        let amend_msg2 = Message::new(
            AgentId::Resolver,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: "amend".into(),
                detail: Some("fix more".into()),
            },
        );
        conductor_tx.send(amend_msg2).await.unwrap();

        // Poll for ArbiterHold
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_hold = false;
        while std::time::Instant::now() < deadline {
            let s = store.lock().await;
            if let Ok(t) = s.get_task(&task_id) {
                if matches!(t.state, TaskState::ArbiterHold { .. }) {
                    reached_hold = true;
                    break;
                }
            }
            drop(s);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(reached_hold, "expected task to reach ArbiterHold after exceeding amend limit");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `cargo build -p swx-actors`
Expected: BUILD SUCCESS

- [ ] **Step 3: Run conductor unit test**

Run: `cargo test -p swx-actors conductor`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(actors): refactor Conductor for multi-agent pipeline with router, review, and amend cycle"
```

---

## Chunk 6: Daemon Wiring and Test Updates

### Task 10: Update swxd daemon to spawn all agents

**Files:**
- Modify: `crates/swxd/src/main.rs`

The daemon needs to:
1. Load `ConductorConfig` from `.swx/project.toml` (or default)
2. Pass `gateway.clone()` and `config` to `Conductor::new()`
3. Spawn all 6 agents (Backend, Frontend, Api, Data, Reviewer, Resolver)
4. Register all with Conductor
5. Change `create_task` to route via Conductor instead of hardcoding `AgentId::Backend`

- [ ] **Step 1: Update swxd imports**

In `crates/swxd/src/main.rs`, update the imports at the top (lines 1-18) to:

```rust
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::agents::frontend::FrontendAgent;
use swx_actors::agents::api::ApiAgent;
use swx_actors::agents::data::DataAgent;
use swx_actors::agents::reviewer::ReviewerAgent;
use swx_actors::agents::resolver::ResolverAgent;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::config::{ConductorConfig, ProjectFile};
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::db::Store;
use tokio::sync::{broadcast, mpsc, Mutex};
use tonic::{transport::Server, Request, Response, Status};
use tracing::info;
```

- [ ] **Step 2: Update create_task to route via Conductor**

In `crates/swxd/src/main.rs`, update the `create_task` method in `SwxService` (around lines 36-79). Change the task creation to not hardcode `AgentId::Backend`, and send `TaskAssign` to `AgentId::Conductor`:

```rust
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

        let task = Task::new(title, req.description.clone(), project_id);
        let task_id = task.id;

        // Write task to store
        {
            let store = self.store.lock().await;
            store.insert_task(&task)
                .map_err(|e| Status::internal(format!("store error: {}", e)))?;
        }

        // Send TaskAssign to conductor (router will classify and assign agent)
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign { description: req.description },
        );
        self.conductor_tx.send(msg).await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::CreateTaskResponse {
            task_id: task_id.to_string(),
            state: "created".into(),
        }))
    }
```

- [ ] **Step 3: Update main() to load ConductorConfig, spawn all agents, and pass gateway to Conductor**

Replace the main function (lines 197-274) with:

```rust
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

    // Open store
    let store_path = swx_core::config::dirs().join("swx.db");
    std::fs::create_dir_all(store_path.parent().unwrap())?;
    let store = Store::open(&store_path)?;
    let shared_store: SharedStore = Arc::new(Mutex::new(store));
    info!(path = %store_path.display(), "store opened");

    // Load ConductorConfig from .swx/project.toml (or default)
    let conductor_config = match std::fs::read_to_string(".swx/project.toml") {
        Ok(contents) => {
            match toml::from_str::<ProjectFile>(&contents) {
                Ok(pf) => {
                    info!(max_amend = pf.conductor.max_amend_attempts, "loaded project config");
                    pf.conductor
                }
                Err(e) => {
                    info!(error = %e, "failed to parse project.toml, using defaults");
                    ConductorConfig::default()
                }
            }
        }
        Err(_) => {
            info!("no .swx/project.toml found, using default conductor config");
            ConductorConfig::default()
        }
    };

    // Setup LLM gateway
    let mut gateway = LlmGateway::new("claude-opus-4-6".into(), Some(5_000_000));

    if std::env::var("ANTHROPIC_API_KEY").is_ok() {
        let claude = swx_llm::claude::ClaudeProvider::from_env("ANTHROPIC_API_KEY")?;
        gateway.add_provider("claude", Arc::new(claude));
        info!("using Claude API provider");
    } else {
        let mock = MockProvider::new(vec![
            MockResponse::text("I would implement this feature with proper error handling, tests, and documentation."),
        ]).with_cycling(true);
        gateway.add_provider("mock", Arc::new(mock));
        info!("using mock LLM provider (set ANTHROPIC_API_KEY for real API)");
    }
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(256);
    let (event_tx, _) = broadcast::channel::<Message>(256);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(256);

    // Create conductor with store, gateway, and config
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx.clone(),
        shared_store.clone(),
        gateway.clone(),
        conductor_config,
    );

    // Spawn all agents
    let backend = BackendAgent::new(gateway.clone());
    let frontend = FrontendAgent::new(gateway.clone());
    let api = ApiAgent::new(gateway.clone());
    let data = DataAgent::new(gateway.clone());
    let reviewer = ReviewerAgent::new(gateway.clone());
    let resolver = ResolverAgent::new(gateway.clone());

    conductor.register_agent(mailbox::spawn(Box::new(backend), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(frontend), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(api), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(data), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(reviewer), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(resolver), outbox_tx.clone()));

    info!("6 agents registered");

    tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox -> conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // gRPC server
    let addr: SocketAddr = "127.0.0.1:50051".parse()?;
    let service = SwxService {
        conductor_tx,
        event_rx: event_tx,
        store: shared_store,
        start_time: Instant::now(),
        gateway,
    };

    info!(addr = %addr, "gRPC server listening");
    Server::builder()
        .add_service(SwarmXServer::new(service))
        .serve(addr)
        .await?;

    Ok(())
}
```

- [ ] **Step 4: Update daemon_status to report correct agent count**

In the `daemon_status` method, change `active_agents: 1` to `active_agents: 6`:

```rust
    async fn daemon_status(
        &self,
        _request: Request<pb::Empty>,
    ) -> Result<Response<pb::DaemonStatusResponse>, Status> {
        Ok(Response::new(pb::DaemonStatusResponse {
            running: true,
            uptime_seconds: self.start_time.elapsed().as_secs(),
            active_agents: 6,
            active_tasks: 0,
            session_tokens: self.gateway.session_tokens_used(),
        }))
    }
```

- [ ] **Step 5: Add toml dependency to swxd Cargo.toml**

Check if `toml` is already a dependency of swxd. If not, add it:

Run: `grep toml crates/swxd/Cargo.toml`

If missing, add `toml = "0.8"` to `[dependencies]` in `crates/swxd/Cargo.toml`.

- [ ] **Step 6: Verify it compiles**

Run: `cargo build -p swxd`
Expected: BUILD SUCCESS

- [ ] **Step 7: Commit**

```bash
git add crates/swxd/src/main.rs crates/swxd/Cargo.toml
git commit -m "feat(swxd): spawn all 6 agents and route via TaskRouter"
```

---

### Task 11: Update existing e2e tests for new Conductor::new signature

**Files:**
- Modify: `crates/swx-actors/tests/e2e_task.rs`

Both existing tests need:
1. `gateway` and `ConductorConfig::default()` passed to `Conductor::new()`
2. The `task_flows_through_backend_agent` test must use `.with_cycling(true)` on its mock (because the router now consumes a mock response before the BackendAgent does)
3. The `task_flows_through_backend_agent` test must insert the task into the store before sending `TaskAssign` (because `handle_task_assign` calls `load_task` to set `task.agent`)

- [ ] **Step 1: Update e2e_task.rs imports**

Add the missing import at the top:

```rust
use swx_core::config::ConductorConfig;
```

- [ ] **Step 2: Update `task_flows_through_backend_agent` test**

The mock provider must use `.with_cycling(true)` because the router consumes a response during classification, and the BackendAgent needs another response for its LLM call. Also, the task must be inserted into the store before sending `TaskAssign`, and its state must be `InProgress` so gate transitions work.

Replace the full `task_flows_through_backend_agent` test body with:

```rust
#[tokio::test]
async fn task_flows_through_backend_agent() {
    // Setup mock LLM — MUST use cycling since router + agent both call gateway.chat()
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider("mock", Arc::new(MockProvider::new(vec![
        MockResponse::text("Implemented the feature with proper error handling."),
    ]).with_cycling(true)));
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor and register agent
    let store = test_store();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway.clone(), ConductorConfig::default());
    let backend = BackendAgent::new(gateway);
    let agent_handle = mailbox::spawn(Box::new(backend), outbox_tx);
    conductor.register_agent(agent_handle);

    // Give conductor ownership to its run loop (avoids deadlock)
    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox -> conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Create a task and insert into store (required by handle_task_assign)
    let mut task = Task::new(
        "Add rate limiting".into(),
        "Add rate limiting to /api/users endpoint".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    let task_id = task.id;

    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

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

- [ ] **Step 3: Update `task_pipeline_with_gates` test**

Change the `Conductor::new` call from:
```rust
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone());
```
to:
```rust
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway.clone(), ConductorConfig::default());
```

Note: This test already uses `.with_cycling(true)` and inserts the task into the store, so only the `Conductor::new` signature needs updating.

- [ ] **Step 4: Run both e2e tests**

Run: `cargo test -p swx-actors --test e2e_task`
Expected: PASS (both tests)

- [ ] **Step 5: Run all workspace tests**

Run: `cargo test --workspace`
Expected: All tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/tests/e2e_task.rs
git commit -m "test: update e2e tests for new Conductor::new signature"
```

---

### Task 12: Multi-agent pipeline integration test

**Files:**
- Modify: `crates/swx-actors/tests/e2e_task.rs`

This test validates the full multi-agent pipeline: task routed, processed by execution agent, reviewed and approved, Gate 5 passes, task reaches Merged.

- [ ] **Step 1: Add the integration test**

Append this test to `crates/swx-actors/tests/e2e_task.rs`:

```rust
#[tokio::test]
async fn multi_agent_pipeline() {
    use std::fs;
    use swx_actors::agents::frontend::FrontendAgent;
    use swx_actors::agents::reviewer::ReviewerAgent;
    use swx_actors::agents::resolver::ResolverAgent;

    // Setup mock LLM with cycling
    // The mock will return the same text for all agents.
    // Router will get "backend" (default cycling response) but we override with a
    // specific response sequence: "frontend" for router, then agent/review responses.
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider("mock", Arc::new(MockProvider::new(vec![
        // Router classification response
        MockResponse::text("frontend"),
        // FrontendAgent implementation response
        MockResponse::text("Implemented responsive login form with accessibility."),
        // ReviewerAgent review response
        MockResponse::text("APPROVED: Implementation looks correct and complete."),
    ]).with_cycling(true)));
    let gateway = Arc::new(gateway);

    // Setup store
    let store = test_store();

    // Create a temp worktree with verification config
    let worktree_dir = tempfile::tempdir().unwrap();
    let swx_dir = worktree_dir.path().join(".swx");
    fs::create_dir_all(&swx_dir).unwrap();
    fs::write(
        swx_dir.join("verification.toml"),
        "[verification]\ncommands = [\"echo ok\"]\n",
    ).unwrap();

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor with config
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway.clone(),
        ConductorConfig::default(),
    );

    // Create and insert task into store
    let mut task = Task::new(
        "Build login page".into(),
        "Build a responsive login page with form validation".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    let task_id = task.id;

    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    // Register worktree path for gate checks
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    // Spawn agents
    let frontend = FrontendAgent::new(gateway.clone());
    let reviewer = ReviewerAgent::new(gateway.clone());
    let resolver = ResolverAgent::new(gateway.clone());

    conductor.register_agent(mailbox::spawn(Box::new(frontend), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(reviewer), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(resolver), outbox_tx.clone()));

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox -> conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a responsive login page with form validation".into(),
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Poll store for Merged state (all steps happen asynchronously)
    let mut reached_merged = false;
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while std::time::Instant::now() < deadline {
        let s = store.lock().await;
        if let Ok(t) = s.get_task(&task_id) {
            if matches!(t.state, swx_core::task::TaskState::Merged) {
                reached_merged = true;
                break;
            }
        }
        drop(s);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(reached_merged, "expected task to reach Merged state via multi-agent pipeline");

    // Verify the task was assigned to an agent
    let s = store.lock().await;
    let final_task = s.get_task(&task_id).unwrap();
    assert!(final_task.agent.is_some(), "expected task to have an assigned agent");

    // Verify gate results
    let gate_results = s.get_gate_results_for_task(&task_id).unwrap();
    assert!(gate_results.iter().any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && r.passed()));
    assert!(gate_results.iter().any(|r| r.gate == swx_core::gate::GateId::Gate5MergeReady && r.passed()));

    // Cleanup
    drop(s);
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
```

- [ ] **Step 2: Run the integration test**

Run: `cargo test -p swx-actors --test e2e_task multi_agent_pipeline`
Expected: PASS

- [ ] **Step 3: Run all tests**

Run: `cargo test --workspace`
Expected: All tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/tests/e2e_task.rs
git commit -m "test: add multi-agent pipeline integration test"
```

---

## Chunk 7: Final Verification and Cleanup

### Task 13: Update CLAUDE.md and verify

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update CLAUDE.md architecture section**

Update the swx-actors description in `CLAUDE.md` to reflect the new multi-agent capability:

Replace the `swx-actors` bullet in the Architecture section with:
```
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (Store-backed message router with gate pipeline, LLM-based TaskRouter, reviewer/amend cycle), `GateKeeper` service, `TaskRouter` (LLM classification), agent implementations (Backend, Frontend, Api, Data, Reviewer, Resolver).
```

Update the Message Flow diagram:
```
CLI (swx) -> gRPC -> swxd -> Conductor -> TaskRouter -> Agent -> LlmGateway -> Claude API
                                 |              |
                                 |   Reviewer <-+ (ReviewRequest)
                                 |       |
                                 +<------+ (Status/Feedback)
                                 |
                                 +-> Resolver (Feedback)
                                        |
                                 +<-----+ (amend/defer)
```

- [ ] **Step 2: Run full workspace build and tests**

Run: `cargo build --workspace && cargo test --workspace`
Expected: BUILD SUCCESS, all tests pass

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md for multi-agent architecture"
```
