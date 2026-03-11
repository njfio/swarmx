# MergerAgent Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the MergerAgent delivery agent that performs deterministic git merge operations after Gate 5 passes, with Conductor routing and mock-based testing.

**Architecture:** MergerAgent receives MergeRequest messages from the Conductor after Gate 5, performs git merge via a trait-abstracted GitMerger, and reports success/failure. The Conductor routes to @merger if registered, otherwise falls back to direct Merged transition.

**Tech Stack:** Rust, tokio, async-trait, swx-core, swx-git, swx-actors

---

## Chunk 1: Message Types + MergerAgent

### Task 1: Add MergeRequest message types to swx-core

**Files:**
- Modify: `crates/swx-core/src/message.rs`

**Scene-setting:** Add `MergeRequest` to both the `MessageKind` enum and `MessagePayload` enum. These are the wire types the Conductor sends to the MergerAgent.

**Reference:** `crates/swx-core/src/message.rs` — contains `MessageKind` enum (line 46) and `MessagePayload` enum (line 71).

- [ ] **Step 1: Add `MergeRequest` to `MessageKind` enum**

In `crates/swx-core/src/message.rs`, find the `MessageKind` enum. Add `MergeRequest,` after `BranchComplete,` (the last current variant):

```rust
    BranchComplete,
    MergeRequest,
}
```

- [ ] **Step 2: Add `MergeRequest` variant to `MessagePayload` enum**

In `crates/swx-core/src/message.rs`, find the `MessagePayload` enum. Add this variant before the closing `}` of the enum (after `BranchComplete { ... }`):

```rust
    MergeRequest {
        branch: String,
        target: String,
    },
```

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core`
Expected: All existing tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-core/src/message.rs
git commit -m "feat(core): add MergeRequest message kind and payload variant"
```

---

### Task 2: Create MergerAgent with GitMerger trait

**Files:**
- Create: `crates/swx-actors/src/agents/merger.rs`
- Modify: `crates/swx-actors/src/agents/mod.rs`

**Scene-setting:** The MergerAgent is a delivery agent that performs deterministic git operations — no LLM needed. It uses a `GitMerger` trait for testability. The struct holds `AgentState` + `Box<dyn GitMerger>`. The default implementation `DefaultGitMerger` will use `swx_git::ops::git()` to run git commands.

**Key difference from other agents:** No `Arc<LlmGateway>`, no `AgentRunner`. This is a purely mechanical agent.

- [ ] **Step 1: Create `merger.rs` with GitMerger trait, MergeError, and MergerAgent**

```rust
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_git::ops::git;
use tracing::{info, error};

use crate::actor::Actor;

/// Error types for merge operations.
#[derive(Debug, Clone)]
pub enum MergeError {
    Conflict(String),
    GitError(String),
}

impl std::fmt::Display for MergeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            MergeError::Conflict(msg) => write!(f, "merge conflict: {}", msg),
            MergeError::GitError(msg) => write!(f, "git error: {}", msg),
        }
    }
}

/// Trait abstracting git merge operations for testability.
#[async_trait::async_trait]
pub trait GitMerger: Send + Sync {
    async fn merge_squash(&self, branch: &str, target: &str) -> Result<String, MergeError>;
}

/// Default implementation using swx_git::ops::git().
pub struct DefaultGitMerger;

#[async_trait::async_trait]
impl GitMerger for DefaultGitMerger {
    async fn merge_squash(&self, branch: &str, target: &str) -> Result<String, MergeError> {
        // Checkout target branch
        git(&["checkout", target])
            .map_err(|e| MergeError::GitError(format!("checkout {}: {}", target, e)))?;

        // Pull latest
        let _ = git(&["pull", "origin", target]);

        // Squash merge the task branch
        match git(&["merge", "--squash", branch]) {
            Ok(_) => {}
            Err(e) => {
                // Abort merge on conflict
                let _ = git(&["merge", "--abort"]);
                return Err(MergeError::Conflict(format!(
                    "conflict merging {} into {}: {}",
                    branch, target, e
                )));
            }
        }

        // Commit the squash merge
        let commit_msg = format!("merge: {} into {}", branch, target);
        git(&["commit", "-m", &commit_msg])
            .map_err(|e| MergeError::GitError(format!("commit failed: {}", e)))?;

        // Get the commit SHA
        let sha = git(&["rev-parse", "HEAD"])
            .map_err(|e| MergeError::GitError(format!("rev-parse failed: {}", e)))?;

        Ok(sha.trim().to_string())
    }
}

/// The MergerAgent performs deterministic git merge operations after Gate 5.
pub struct MergerAgent {
    state: AgentState,
    merger: Arc<dyn GitMerger>,
}

impl MergerAgent {
    pub fn new() -> Self {
        Self {
            state: AgentState::Idle,
            merger: Arc::new(DefaultGitMerger),
        }
    }

    /// Create a MergerAgent with a custom GitMerger (for testing).
    pub fn with_merger(merger: Arc<dyn GitMerger>) -> Self {
        Self {
            state: AgentState::Idle,
            merger,
        }
    }
}

#[async_trait::async_trait]
impl Actor for MergerAgent {
    fn id(&self) -> AgentId {
        AgentId::Merger
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (branch, target) = match &msg.payload {
            MessagePayload::MergeRequest { branch, target } => {
                (branch.clone(), target.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, branch = %branch, target = %target, "MergerAgent processing merge");
        self.state = AgentState::Executing;

        let result = self.merger.merge_squash(&branch, &target).await;

        self.state = AgentState::Handoff;

        let response = match result {
            Ok(sha) => {
                info!(task = %task_id, sha = %sha, "merge successful");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_complete".into(),
                        detail: Some(sha),
                    },
                )
            }
            Err(MergeError::Conflict(desc)) => {
                error!(task = %task_id, error = %desc, "merge conflict");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_conflict".into(),
                        detail: Some(desc),
                    },
                )
            }
            Err(MergeError::GitError(desc)) => {
                error!(task = %task_id, error = %desc, "merge error");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_error".into(),
                        detail: Some(desc),
                    },
                )
            }
        };

        self.state = AgentState::Idle;
        Ok(vec![response])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;

    struct MockGitMerger {
        result: Result<String, MergeError>,
    }

    #[async_trait::async_trait]
    impl GitMerger for MockGitMerger {
        async fn merge_squash(&self, _branch: &str, _target: &str) -> Result<String, MergeError> {
            self.result.clone()
        }
    }

    fn make_merge_request(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Merger,
            MessageKind::MergeRequest,
            task_id,
            MessagePayload::MergeRequest {
                branch: "task/01JARXYZ-add-auth".into(),
                target: "develop".into(),
            },
        )
    }

    #[tokio::test]
    async fn merger_handles_successful_merge() {
        let merger = Arc::new(MockGitMerger {
            result: Ok("abc123def".into()),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = make_merge_request(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Merger);
        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "merge_complete");
            assert_eq!(detail.as_deref(), Some("abc123def"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn merger_handles_conflict() {
        let merger = Arc::new(MockGitMerger {
            result: Err(MergeError::Conflict("conflicting changes in auth.rs".into())),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = make_merge_request(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "merge_conflict");
            assert!(detail.as_deref().unwrap().contains("auth.rs"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn merger_ignores_non_merge_request() {
        let merger = Arc::new(MockGitMerger {
            result: Ok("should not be called".into()),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Merger,
            MessageKind::Status,
            TaskId::new(),
            MessagePayload::Status {
                state: "something".into(),
                detail: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
```

- [ ] **Step 2: Add `pub mod merger;` to `agents/mod.rs`**

Add in alphabetical order (after `migrate`, before `perf`).

- [ ] **Step 3: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- merger`
Expected: 3 tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/merger.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add MergerAgent with GitMerger trait for testable merge operations"
```

---

## Chunk 2: Conductor Integration + Daemon Registration

### Task 3: Conductor — Route to @merger after Gate 5

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

**Scene-setting:** Currently `advance_through_gate5()` directly transitions `Approved → Merged`. We need to:
1. After transitioning to `Approved`, check if @merger is registered
2. If registered: send `MergeRequest` and return (wait for response)
3. If NOT registered: fall through to existing direct Merged transition (backward compat)
4. Add status handlers for `merge_complete`, `merge_conflict`, `merge_error`

The post-merge logic (reflection, skill evolve, scaffold evolve, consolidation, cleanup) needs to be extracted into a helper since it's shared between the direct-merge path and the merger-response path.

- [ ] **Step 1: Extract post-merge logic into a helper method**

In `conductor.rs`, extract lines 714-740 of `advance_through_gate5` (everything after `self.update_task_in_store(task).await` for the Merged transition) into a new method:

```rust
    /// Post-merge cleanup: reflection, evolution triggers, state cleanup.
    async fn post_merge_actions(&mut self, task: &Task) {
        // Cleanup
        self.handoff_summaries.remove(&task.id);
        self.assurance_state.remove(&task.id);

        // Reflection: terminal state (task completed successfully)
        self.send_reflection_request(task, "pass", false).await;

        // Check if it's time to trigger skill evolution
        self.tasks_since_evolution += 1;
        if self.tasks_since_evolution >= self.evolution_config.evolution_interval {
            self.tasks_since_evolution = 0;
            self.send_skill_evolve_request(task).await;
        }

        // Check if it's time to trigger scaffold evolution
        self.tasks_since_scaffold_evolution += 1;
        if self.tasks_since_scaffold_evolution >= self.evolution_config.scaffold_evolution_interval {
            self.tasks_since_scaffold_evolution = 0;
            self.send_scaffold_evolve_request(task).await;
        }

        // Check if it's time to trigger memory consolidation
        self.tasks_since_consolidation += 1;
        if self.tasks_since_consolidation >= self.evolution_config.consolidation_interval {
            self.tasks_since_consolidation = 0;
            self.send_consolidate_request(task).await;
        }
    }
```

- [ ] **Step 2: Modify `advance_through_gate5` to route to @merger**

Replace the current body after the `Approved` transition + store update with:

```rust
        // Route to @merger if registered, otherwise direct merge
        if self.agents.contains_key(&AgentId::Merger) {
            // Send MergeRequest to Merger agent
            let branch = task.branch.clone().unwrap_or_else(|| format!("task/{}", task.id));
            let merge_msg = Message::new(
                AgentId::Conductor,
                AgentId::Merger,
                MessageKind::MergeRequest,
                task.id,
                MessagePayload::MergeRequest {
                    branch,
                    target: "develop".into(),
                },
            );
            info!(task = %task.id, "routing to @merger for git merge");
            self.route_to_agent(&merge_msg).await;
            return;
        }

        // No merger registered — direct merge (backward compat)
        info!(task = %task.id, "advancing to Merged (no @merger registered, direct transition)");
        if let Err(e) = task.transition(TaskState::Merged) {
            error!(task = %task.id, error = %e, "failed to transition task to Merged");
            return;
        }
        self.update_task_in_store(task).await;
        self.post_merge_actions(task).await;
```

- [ ] **Step 3: Add merge status handlers to `handle_status()`**

In the `match (msg.from, state.as_str())` block in `handle_status()`, add these arms BEFORE the assurance guard arms (after the Resolver arms):

```rust
                // Merger arms — exact match
                (AgentId::Merger, "merge_complete") => {
                    info!(task = %msg.task_ref, "merge completed successfully");
                    self.handle_merge_complete(msg).await;
                }
                (AgentId::Merger, "merge_conflict") | (AgentId::Merger, "merge_error") => {
                    let detail = detail.clone().unwrap_or_else(|| "unknown merge failure".into());
                    error!(task = %msg.task_ref, detail = %detail, "merge failed");
                    self.handle_merge_failed(msg).await;
                }
```

- [ ] **Step 4: Implement `handle_merge_complete` and `handle_merge_failed`**

Add these methods to the Conductor impl:

```rust
    /// Handle merge completion from MergerAgent.
    async fn handle_merge_complete(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        if let Err(e) = task.transition(TaskState::Merged) {
            error!(task = %task_id, error = %e, "failed to transition task to Merged after merge_complete");
            return;
        }
        self.update_task_in_store(&task).await;
        self.post_merge_actions(&task).await;
    }

    /// Handle merge failure from MergerAgent — escalate to ArbiterHold.
    async fn handle_merge_failed(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let detail = if let MessagePayload::Status { detail, .. } = &msg.payload {
            detail.clone().unwrap_or_else(|| "merge failed".into())
        } else {
            "merge failed".into()
        };

        self.escalate_to_arbiter_hold(task_id, &format!("merge failure: {}", detail)).await;
    }
```

- [ ] **Step 5: Add `use` for `MessageKind::MergeRequest`**

Make sure `MessageKind` and `MessagePayload::MergeRequest` are available. They should be via the existing `use swx_core::message::*` or similar. Check that the conductor has the needed imports — likely no new imports needed since it already imports from `swx_core::message`.

- [ ] **Step 6: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors`
Expected: All existing tests pass (backward compat: no merger registered = direct Merged transition).

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): route to @merger after Gate 5, with fallback to direct merge"
```

---

### Task 4: Daemon registration + CLAUDE.md update

**Files:**
- Modify: `crates/swxd/src/main.rs`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Register MergerAgent in daemon**

In `crates/swxd/src/main.rs`, add the import:
```rust
use swx_actors::agents::merger::MergerAgent;
```

After the existing agent registrations, add:
```rust
    // Delivery: Merger
    let merger = MergerAgent::new();
    conductor.register_agent(mailbox::spawn(Box::new(merger), outbox_tx.clone()));
```

Update `info!("20 agents registered");` to `info!("21 agents registered");`
Update `active_agents: 20,` to `active_agents: 21,`

- [ ] **Step 2: Update CLAUDE.md**

In the swx-actors bullet's delivery/agent documentation, add a note about MergerAgent. Also update the message flow diagram to show the merger route.

- [ ] **Step 3: Build and test**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swxd/src/main.rs CLAUDE.md
git commit -m "feat(swxd): register MergerAgent, update docs for delivery pipeline"
```
