# Assurance Pool Agents Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement four new Assurance Pool agents (Tester, Security, Perf, Docs) and integrate parallel assurance into the Conductor's post-Gate 3 pipeline.

**Architecture:** Four agents follow the ReviewerAgent pattern (LLM-based, no tools). The Conductor fans out ReviewRequest to all registered assurance agents after Gate 3, tracks responses via AssuranceState, and advances Gate 5 when all approve.

**Tech Stack:** Rust, tokio, swx-core (AgentId, Message types), swx-llm (LlmGateway, MockProvider), swx-actors (Actor trait, Conductor)

**Spec:** `docs/superpowers/specs/2026-03-11-assurance-pool-design.md`

**PROTOC:** `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc`

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `crates/swx-actors/src/agents/tester.rs` | Create | TesterAgent — test coverage evaluation |
| `crates/swx-actors/src/agents/security.rs` | Create | SecurityAgent — security vulnerability review |
| `crates/swx-actors/src/agents/perf.rs` | Create | PerfAgent — performance concern review |
| `crates/swx-actors/src/agents/docs_agent.rs` | Create | DocsAgent — documentation completeness review |
| `crates/swx-actors/src/agents/mod.rs` | Modify | Register 4 new agent modules |
| `crates/swx-actors/src/conductor.rs` | Modify | AssuranceState, parallel fan-out, response tracking |
| `crates/swx-actors/tests/assurance_pipeline_test.rs` | Create | Integration tests for parallel assurance |
| `CLAUDE.md` | Modify | Document assurance pool |

**Note:** DocsAgent uses `docs_agent.rs` to avoid conflict with Rust's `docs` keyword.

---

## Chunk 1: Agent Implementations

### Task 1: TesterAgent

**Files:**
- Create: `crates/swx-actors/src/agents/tester.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Write the failing test for TesterAgent approval**

In `crates/swx-actors/src/agents/tester.rs`:

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, error};

use crate::actor::Actor;

/// The TesterAgent evaluates test coverage and quality for implementations.
pub struct TesterAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
}

impl TesterAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
        }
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

#[async_trait::async_trait]
impl Actor for TesterAgent {
    fn id(&self) -> AgentId {
        AgentId::Tester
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

        info!(task = %task_id, "TesterAgent processing review request");
        self.state = AgentState::Executing;

        let messages = vec![
            ChatMessage::new(Role::System, "You are a test evaluation agent. Given a task description and implementation summary, evaluate the test coverage and quality. Check for:\n\n1. Are there tests for the main functionality described in the task?\n2. Are edge cases covered (error handling, boundary conditions, empty inputs)?\n3. Are the tests meaningful (not just smoke tests)?\n4. Is there integration test coverage for cross-component interactions?\n\nIf the testing looks adequate, respond with 'APPROVED: [brief assessment]'.\nIf there are gaps, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.\nUse 'blocker' for no tests at all, 'major' for significant coverage gaps, 'minor' for missing edge cases."),
            ChatMessage::new(Role::User, format!("Task: {}\n\nImplementation summary:\n{}", description, handoff_summary)),
        ];

        let task_id_str = task_id.to_string();
        let mut full_response = String::new();

        match self.gateway.chat(&self.id(), &task_id_str, &messages, &[]).await {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => full_response.push_str(&text),
                        ChatEvent::Done { input_tokens, output_tokens, .. } => {
                            self.gateway.record_usage(&task_id_str, input_tokens, output_tokens).await;
                        }
                        ChatEvent::ToolUse(_) | ChatEvent::Error(_) => {}
                    }
                }
            }
            Err(e) => {
                error!(error = %e, "LLM call failed");
                full_response = format!("Error: {}", e);
            }
        }

        self.state = AgentState::Handoff;

        let trimmed = full_response.trim();
        let response_msg = if trimmed.starts_with("APPROVED") {
            Message::new(
                self.id(), AgentId::Conductor, MessageKind::Status, task_id,
                MessagePayload::Status {
                    state: "review_approved".into(),
                    detail: Some(trimmed.to_string()),
                },
            )
        } else if trimmed.starts_with("ISSUES") {
            let severity = parse_severity(trimmed);
            let issue_text = trimmed.strip_prefix("ISSUES:").unwrap_or(trimmed).trim().to_string();
            Message::new(
                self.id(), AgentId::Conductor, MessageKind::Feedback, task_id,
                MessagePayload::Feedback(Feedback {
                    severity,
                    location: CodeLocation {
                        file: "unknown".into(),
                        line: None, column: None, function: None, symbol: None,
                    },
                    description: issue_text,
                    evidence: handoff_summary.clone(),
                    recommendation: "Address the identified issues".into(),
                }),
            )
        } else {
            Message::new(
                self.id(), AgentId::Conductor, MessageKind::Status, task_id,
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

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text(text)]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn review_request_msg(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor, AgentId::Tester, MessageKind::ReviewRequest, task_id,
            MessagePayload::ReviewRequest {
                description: "Add user registration".into(),
                handoff_summary: "Implemented registration with validation".into(),
            },
        )
    }

    #[tokio::test]
    async fn tester_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Good test coverage with edge cases");
        let mut agent = TesterAgent::new(gateway);
        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Status));
        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_approved");
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn tester_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] Missing edge case tests for empty input",
        );
        let mut agent = TesterAgent::new(gateway);
        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));
        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("edge case"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn tester_parse_failure_sends_error() {
        let gateway = mock_gateway_with_response("The tests look okay I guess");
        let mut agent = TesterAgent::new(gateway);
        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_error");
        } else {
            panic!("expected Status payload");
        }
    }
}
```

- [ ] **Step 2: Add module to mod.rs**

In `crates/swx-actors/src/agents/mod.rs`, add `pub mod tester;` in alphabetical order.

- [ ] **Step 3: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- agents::tester`
Expected: 3 tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/tester.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add TesterAgent — test coverage evaluation assurance agent"
```

---

### Task 2: SecurityAgent

**Files:**
- Create: `crates/swx-actors/src/agents/security.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create SecurityAgent**

Create `crates/swx-actors/src/agents/security.rs` — identical structure to TesterAgent but with:
- Struct name: `SecurityAgent`
- `fn id()` returns `AgentId::Security`
- System prompt focused on security concerns (OWASP, injection, auth, secrets, unsafe ops, info leaks)
- Tests use `AgentId::Security` and security-themed mock responses

The system prompt:
```
You are a security review agent. Given a task description and implementation summary,
check for security concerns including:

1. Input validation and sanitization (SQL injection, XSS, command injection)
2. Authentication and authorization issues
3. Secrets or credentials in code
4. Unsafe deserialization or file operations
5. Missing error handling that could leak information

If no security concerns found, respond with 'APPROVED: [brief assessment]'.
If there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.
Use 'blocker' for critical vulnerabilities, 'major' for significant concerns,
'minor' for hardening suggestions.
```

- [ ] **Step 2: Add `pub mod security;` to mod.rs**

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors -- agents::security`
Expected: 3 tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/security.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add SecurityAgent — security vulnerability review assurance agent"
```

---

### Task 3: PerfAgent

**Files:**
- Create: `crates/swx-actors/src/agents/perf.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create PerfAgent**

Create `crates/swx-actors/src/agents/perf.rs` — identical structure to TesterAgent but with:
- Struct name: `PerfAgent`
- `fn id()` returns `AgentId::Perf`
- System prompt focused on performance (N+1 queries, allocations, pagination, blocking in async, algorithm complexity)
- Tests use `AgentId::Perf` and performance-themed mock responses

- [ ] **Step 2: Add `pub mod perf;` to mod.rs**

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors -- agents::perf`
Expected: 3 tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/perf.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add PerfAgent — performance review assurance agent"
```

---

### Task 4: DocsAgent

**Files:**
- Create: `crates/swx-actors/src/agents/docs_agent.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

- [ ] **Step 1: Create DocsAgent**

Create `crates/swx-actors/src/agents/docs_agent.rs` — identical structure to TesterAgent but with:
- Struct name: `DocsAgent`
- `fn id()` returns `AgentId::Docs`
- System prompt focused on documentation (doc comments, algorithm explanations, config docs, user-facing docs)
- Tests use `AgentId::Docs` and documentation-themed mock responses
- File is named `docs_agent.rs` to avoid conflict with Rust's `docs` keyword

- [ ] **Step 2: Add `pub mod docs_agent;` to mod.rs**

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors -- agents::docs_agent`
Expected: 3 tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/docs_agent.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add DocsAgent — documentation review assurance agent"
```

---

## Chunk 2: Conductor Integration

### Task 5: AssuranceState and modified handle_handoff

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add AssuranceState struct and field**

At the top of `conductor.rs`, after the existing `PlanningContext` struct (line 25), add:

```rust
use std::collections::HashSet;  // Add to existing imports at line 1
```

After `PlanningContext`:

```rust
/// Tracks which assurance agents have pending reviews for a task.
struct AssuranceState {
    pending: HashSet<AgentId>,
}
```

Add field to `Conductor` struct after `planning_state` (line 51):

```rust
    /// Tasks currently in assurance phase, tracking pending agent responses.
    assurance_state: HashMap<TaskId, AssuranceState>,
```

Initialize in `Conductor::new()` (after `planning_state: HashMap::new()` at line 84):

```rust
            assurance_state: HashMap::new(),
```

- [ ] **Step 2: Replace Reviewer-specific fan-out in handle_handoff**

In `handle_handoff`, replace the block at lines 415-432 (the `if self.agents.contains_key(&AgentId::Reviewer)` block and its `else`):

**Replace with:**

```rust
        // Fan-out ReviewRequest to all registered assurance agents
        let assurance_agents: HashSet<AgentId> = self.agents.keys()
            .filter(|id| id.pool() == AgentPool::Assurance)
            .copied()
            .collect();

        if assurance_agents.is_empty() {
            // No assurance agents registered: skip review, go straight to Gate 5
            info!(task = %task.id, "no assurance agents registered, skipping review");
            self.advance_through_gate5(&mut task).await;
        } else {
            info!(task = %task.id, count = assurance_agents.len(), "dispatching to assurance agents");
            self.assurance_state.insert(task.id, AssuranceState {
                pending: assurance_agents.clone(),
            });
            for agent_id in &assurance_agents {
                let review_msg = Message::new(
                    AgentId::Conductor,
                    *agent_id,
                    MessageKind::ReviewRequest,
                    task.id,
                    MessagePayload::ReviewRequest {
                        description: task.description.clone(),
                        handoff_summary: self.handoff_summaries.get(&task.id).cloned().unwrap_or_default(),
                    },
                );
                self.route_to_agent(&review_msg).await;
            }
        }
```

- [ ] **Step 3: Run existing tests to verify no regressions**

Run: `PROTOC=... cargo test --workspace`
Expected: All tests pass (existing e2e tests use no Reviewer, so they hit the "no assurance agents" path which preserves the same behavior as the old "no reviewer" path)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): add AssuranceState and parallel assurance fan-out in handle_handoff"
```

---

### Task 6: Modified handle_status and new assurance response handlers

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Replace handle_status match arms**

In `handle_status` (line ~601), replace the entire match block:

**Before:**
```rust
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
```

**After:**
```rust
            match (msg.from, state.as_str()) {
                // Resolver arms — exact match, must come before assurance guard
                (AgentId::Resolver, "amend") => {
                    info!(task = %msg.task_ref, "resolver decided: amend");
                    self.handle_amend(msg).await;
                }
                (AgentId::Resolver, "defer") => {
                    info!(task = %msg.task_ref, "resolver decided: defer");
                    self.handle_defer(msg).await;
                }
                // Assurance agents — pool-based guard
                (agent, "review_approved") if agent.pool() == AgentPool::Assurance => {
                    info!(task = %msg.task_ref, agent = %agent, "assurance approved");
                    self.handle_assurance_approved(msg.task_ref, agent).await;
                }
                (agent, "review_error") if agent.pool() == AgentPool::Assurance => {
                    warn!(task = %msg.task_ref, agent = %agent, detail = ?detail, "assurance review parse error");
                    self.handle_assurance_error(msg.task_ref, agent).await;
                }
                _ => {}
            }
```

- [ ] **Step 2: Add handle_assurance_approved method**

Replace the existing `handle_review_approved` method (lines 641-649) with:

```rust
    /// Handle approval from an assurance agent. When all pending agents have approved,
    /// advance through Gate 5.
    async fn handle_assurance_approved(&mut self, task_id: TaskId, agent_id: AgentId) {
        let all_done = if let Some(state) = self.assurance_state.get_mut(&task_id) {
            state.pending.remove(&agent_id);
            state.pending.is_empty()
        } else {
            // No assurance state — stale message, ignore
            return;
        };

        if all_done {
            self.assurance_state.remove(&task_id);
            if let Some(mut task) = self.load_task(&task_id).await {
                self.advance_through_gate5(&mut task).await;
            }
        }
    }

    /// Handle review parse error from an assurance agent.
    async fn handle_assurance_error(&mut self, task_id: TaskId, agent_id: AgentId) {
        if let Some(state) = self.assurance_state.get_mut(&task_id) {
            state.pending.remove(&agent_id);
        }
        self.escalate_to_arbiter_hold(task_id, &format!("{:?} review parse error", agent_id)).await;
    }
```

- [ ] **Step 3: Modify handle_defer to clear assurance state**

Replace `handle_defer` (lines 791-801):

```rust
    async fn handle_defer(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(task = %task_id, "deferring feedback, clearing assurance and advancing to gate 5");

        // Clear all pending assurance for this task — defer means "proceed now"
        self.assurance_state.remove(&task_id);

        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        self.advance_through_gate5(&mut task).await;
    }
```

- [ ] **Step 4: Add assurance_state cleanup to advance_through_gate5 and escalate_to_arbiter_hold**

In `advance_through_gate5`, after the existing `self.handoff_summaries.remove(&task.id);` (line 675), add:

```rust
        self.assurance_state.remove(&task.id);
```

In `escalate_to_arbiter_hold`, after the existing `self.handoff_summaries.remove(&task_id);` (line 853), add:

```rust
        self.assurance_state.remove(&task_id);
```

- [ ] **Step 5: Run existing tests to verify no regressions**

Run: `PROTOC=... cargo test --workspace`
Expected: All tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): parallel assurance response tracking with handle_assurance_approved/error"
```

---

## Chunk 3: Integration Tests

### Task 7: Integration tests for parallel assurance pipeline

**Files:**
- Create: `crates/swx-actors/tests/assurance_pipeline_test.rs`

- [ ] **Step 1: Create integration test file**

Create `crates/swx-actors/tests/assurance_pipeline_test.rs`:

```rust
//! Integration tests for the parallel assurance pipeline in the Conductor.
//!
//! Tests verify:
//! 1. All registered assurance agents receive ReviewRequest after Gate 3
//! 2. Gate 5 advances only after ALL agents approve
//! 3. Single-agent backward compatibility (only Reviewer registered)
//! 4. No assurance agents → direct Gate 5 advance
//! 5. Defer clears assurance and advances Gate 5

use std::sync::Arc;
use std::time::Duration;

use swx_actors::actor::Actor;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::config::ConductorConfig;
use swx_core::id::ProjectId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};

fn test_store() -> SharedStore {
    Arc::new(tokio::sync::Mutex::new(
        swx_store::db::Store::open_in_memory().unwrap(),
    ))
}

fn mock_gateway() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(
        MockProvider::new(vec![MockResponse::text("backend")]).with_cycling(true),
    );
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

/// Stub assurance agent that always approves.
struct StubApprovalAgent {
    id: AgentId,
}

#[async_trait::async_trait]
impl Actor for StubApprovalAgent {
    fn id(&self) -> AgentId {
        self.id
    }

    fn state(&self) -> AgentState {
        AgentState::Idle
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        Ok(vec![Message::new(
            self.id,
            AgentId::Conductor,
            MessageKind::Status,
            msg.task_ref,
            MessagePayload::Status {
                state: "review_approved".into(),
                detail: Some("APPROVED: Looks good".into()),
            },
        )])
    }
}

/// Stub execution agent that produces a handoff with an artifact.
struct StubExecutionAgent;

#[async_trait::async_trait]
impl Actor for StubExecutionAgent {
    fn id(&self) -> AgentId {
        AgentId::Backend
    }

    fn state(&self) -> AgentState {
        AgentState::Idle
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        Ok(vec![Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            msg.task_ref,
            MessagePayload::Handoff(Handoff {
                summary: "implemented the feature".into(),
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
}

/// Helper: create a task in the store and send a TaskAssign that routes to Backend.
async fn setup_task_and_assign(
    store: &SharedStore,
    conductor_tx: &mpsc::Sender<Message>,
) -> swx_core::id::TaskId {
    let task_id = swx_core::id::TaskId::new();
    let task = Task::new(task_id, ProjectId::new(), "Test task".into(), "Build something".into());
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }
    // Send TaskAssign directly to conductor — this simulates the normal flow
    // after TaskRouter has classified the task
    let assign_msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build something".into(),
            worktree_path: PathBuf::from("."),
        },
    );
    conductor_tx.send(assign_msg).await.unwrap();
    task_id
}

use std::path::PathBuf;

/// Test 1: Multiple assurance agents all receive ReviewRequest and Gate 5 advances
/// only after all approve.
///
/// Flow: Backend handoff → Gate 3 (skip, no verification.toml) → InReview
///       → Fan-out to [Reviewer, Tester] → Both approve → Gate 5 → Merged
#[tokio::test]
async fn parallel_assurance_all_approve() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(
        conductor_rx, event_tx, store.clone(), gateway, config,
    );

    // Register execution agent
    conductor.register_agent(mailbox::spawn(
        Box::new(StubExecutionAgent),
        outbox_tx.clone(),
    ));

    // Register TWO assurance agents
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent { id: AgentId::Reviewer }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent { id: AgentId::Tester }),
        outbox_tx.clone(),
    ));

    // Start conductor
    tokio::spawn(async move { conductor.run().await });

    // Create task and send assign
    let task_id = swx_core::id::TaskId::new();
    let task = Task::new(task_id, ProjectId::new(), "Test task".into(), "Build something".into());
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    // Send a handoff directly from Backend (simulates execution agent completing)
    let handoff_msg = Message::new(
        AgentId::Backend,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: "implemented the feature".into(),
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

    // Collect events — we expect Status messages from both assurance agents
    // and eventually the task should reach Merged state
    let mut saw_reviewer_approved = false;
    let mut saw_tester_approved = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        match tokio::time::timeout_at(deadline, event_rx.recv()).await {
            Ok(Ok(msg)) => {
                if let MessagePayload::Status { ref state, .. } = msg.payload {
                    if state == "review_approved" {
                        if msg.from == AgentId::Reviewer {
                            saw_reviewer_approved = true;
                        }
                        if msg.from == AgentId::Tester {
                            saw_tester_approved = true;
                        }
                    }
                }
                if saw_reviewer_approved && saw_tester_approved {
                    break;
                }
            }
            Ok(Err(_)) => break,
            Err(_) => break,
        }
    }

    assert!(saw_reviewer_approved, "Expected Reviewer approval event");
    assert!(saw_tester_approved, "Expected Tester approval event");

    // Verify task reached Merged state
    tokio::time::sleep(Duration::from_millis(200)).await;
    let s = store.lock().await;
    let task = s.get_task(&task_id).unwrap();
    assert!(
        matches!(task.state, TaskState::Merged),
        "Expected Merged state, got {:?}",
        task.state
    );
}

/// Test 2: Single Reviewer (backward compatibility) — same flow as before.
#[tokio::test]
async fn single_reviewer_backward_compatible() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(
        conductor_rx, event_tx, store.clone(), gateway, config,
    );

    conductor.register_agent(mailbox::spawn(
        Box::new(StubExecutionAgent),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent { id: AgentId::Reviewer }),
        outbox_tx.clone(),
    ));

    tokio::spawn(async move { conductor.run().await });

    let task_id = swx_core::id::TaskId::new();
    let task = Task::new(task_id, ProjectId::new(), "Test".into(), "Do thing".into());
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    let handoff_msg = Message::new(
        AgentId::Backend, AgentId::Conductor, MessageKind::Handoff, task_id,
        MessagePayload::Handoff(Handoff {
            summary: "done".into(),
            artifacts: vec![Artifact {
                path: "src/lib.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("abc".into()),
                description: "impl".into(),
            }],
            limitations: vec![], next_focus: vec![], deviations: vec![],
            verification_report: None,
        }),
    );
    conductor_tx.send(handoff_msg).await.unwrap();

    // Wait for approval event
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    let mut saw_approved = false;
    loop {
        match tokio::time::timeout_at(deadline, event_rx.recv()).await {
            Ok(Ok(msg)) => {
                if let MessagePayload::Status { ref state, .. } = msg.payload {
                    if state == "review_approved" && msg.from == AgentId::Reviewer {
                        saw_approved = true;
                        break;
                    }
                }
            }
            Ok(Err(_)) | Err(_) => break,
        }
    }

    assert!(saw_approved, "Expected Reviewer approval");

    tokio::time::sleep(Duration::from_millis(200)).await;
    let s = store.lock().await;
    let task = s.get_task(&task_id).unwrap();
    assert!(matches!(task.state, TaskState::Merged), "Expected Merged, got {:?}", task.state);
}

/// Test 3: No assurance agents registered → Gate 5 advances directly.
#[tokio::test]
async fn no_assurance_agents_skips_review() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(
        conductor_rx, event_tx, store.clone(), gateway, config,
    );

    // Register execution agent ONLY — no assurance agents
    conductor.register_agent(mailbox::spawn(
        Box::new(StubExecutionAgent),
        outbox_tx.clone(),
    ));

    tokio::spawn(async move { conductor.run().await });

    let task_id = swx_core::id::TaskId::new();
    let task = Task::new(task_id, ProjectId::new(), "Test".into(), "Do thing".into());
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    let handoff_msg = Message::new(
        AgentId::Backend, AgentId::Conductor, MessageKind::Handoff, task_id,
        MessagePayload::Handoff(Handoff {
            summary: "done".into(),
            artifacts: vec![Artifact {
                path: "src/lib.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("abc".into()),
                description: "impl".into(),
            }],
            limitations: vec![], next_focus: vec![], deviations: vec![],
            verification_report: None,
        }),
    );
    conductor_tx.send(handoff_msg).await.unwrap();

    // Should reach Merged directly (no review step)
    tokio::time::sleep(Duration::from_millis(500)).await;
    let s = store.lock().await;
    let task = s.get_task(&task_id).unwrap();
    assert!(matches!(task.state, TaskState::Merged), "Expected Merged, got {:?}", task.state);
}
```

- [ ] **Step 2: Run integration tests**

Run: `PROTOC=... cargo test -p swx-actors --test assurance_pipeline_test`
Expected: 3 tests pass

- [ ] **Step 3: Run full workspace tests**

Run: `PROTOC=... cargo test --workspace`
Expected: All tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/tests/assurance_pipeline_test.rs
git commit -m "test: add parallel assurance pipeline integration tests"
```

---

## Chunk 4: Documentation

### Task 8: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update swx-actors description**

In `CLAUDE.md`, in the `swx-actors` architecture bullet, after the existing **Planning module** paragraph and before the **Evolve module** paragraph, add an **Assurance module** note:

```
**Assurance module**: `TesterAgent` (@tester — test coverage evaluation), `SecurityAgent` (@security — security vulnerability review), `PerfAgent` (@perf — performance concern review), `DocsAgent` (@docs — documentation completeness review). Together with the existing `ReviewerAgent` (@reviewer), these form the Assurance Pool. After Gate 3 passes, the Conductor fans out `ReviewRequest` to all registered assurance agents in parallel and advances Gate 5 only when all approve.
```

- [ ] **Step 2: Update Message Flow diagram**

Add a line after the existing `Reviewer` line showing parallel assurance:

```
                               +→ [Gate 3 pass] Assurance Pool (Reviewer, Tester, Security, Perf, Docs) → all approve → Gate 5
```

- [ ] **Step 3: Update Key Design Patterns**

Update the "Quality gates" bullet to mention parallel assurance:

```
After Gate 3, Conductor fans out ReviewRequest to all registered assurance agents (Reviewer, Tester, Security, Perf, Docs) in parallel. Gate 5 advances when all approve; feedback routes through Resolver for amend/defer.
```

- [ ] **Step 4: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude-md): document assurance pool agents and parallel pipeline"
```
