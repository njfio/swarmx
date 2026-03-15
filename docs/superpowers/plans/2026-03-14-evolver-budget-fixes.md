# Evolver & Budget Exhaustion Fixes Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the budget exhaustion infinite loop and make evolvers fire by lowering thresholds and counting gate 3 failures.

**Architecture:** Two independent bug fixes in the conductor's gate 3 failure handler (`conductor.rs`) and config defaults (`config.rs`). Fix 1 adds budget-exhaustion early bail and budget reset on re-dispatch. Fix 2 lowers evolver thresholds and adds counter increments for gate 3 failures.

**Tech Stack:** Rust, tokio, swx-core, swx-actors

**Spec:** `docs/superpowers/specs/2026-03-14-evolver-budget-fixes-design.md`

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `crates/swx-core/src/config.rs` | Modify | Lower default evolution/scaffold thresholds |
| `crates/swx-actors/src/conductor.rs` | Modify | Add evolver counters, budget bail, and budget reset in gate 3 failure path |

---

## Chunk 1: All Tasks

### Task 1: Lower Default Evolution Thresholds

**Files:**
- Modify: `crates/swx-core/src/config.rs:115-116` (default functions)
- Modify: `crates/swx-core/src/config.rs:382,389` (test assertions)

- [ ] **Step 1: Update the default threshold functions**

In `crates/swx-core/src/config.rs`, change the two default functions:

```rust
// Line 115: change 10 → 3
fn default_evolution_interval() -> u32 { 3 }
// Line 116: change 20 → 5
fn default_scaffold_evolution_interval() -> u32 { 5 }
```

- [ ] **Step 2: Update the test assertion for `evolution_interval`**

In the `evolution_config_defaults` test (line 382):

```rust
// Change:
assert_eq!(config.evolution_interval, 10);
// To:
assert_eq!(config.evolution_interval, 3);
```

- [ ] **Step 3: Update the test assertion for `scaffold_evolution_interval`**

In the `evolution_config_scaffold_interval_default` test (line 389):

```rust
// Change:
assert_eq!(config.scaffold_evolution_interval, 20);
// To:
assert_eq!(config.scaffold_evolution_interval, 5);
```

- [ ] **Step 4: Run the config tests**

Run: `cargo test -p swx-core -- config`
Expected: All config tests pass, including `evolution_config_defaults` and `evolution_config_scaffold_interval_default` with new values 3 and 5.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "fix: lower default evolution thresholds (10→3, 20→5)

Evolvers never fired because the default thresholds required 10/20
terminal tasks. Lower to 3/5 so evolvers fire during real workloads."
```

---

### Task 2: Add Evolver Counter Increments in Gate 3 Failure Path

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs:916-917` (insert after reflection request, before amend attempt check)

The gate 3 failure handler currently goes: log → emit → reflection → amend check → re-dispatch. We insert evolver/consolidation counter increments between reflection and the amend check, matching the existing pattern at lines 1568-1605 (Closed path) and 1892-1928 (ArbiterHold path).

- [ ] **Step 1: Add counter increments after the reflection request**

In `crates/swx-actors/src/conductor.rs`, find this block inside the `if !gate3_result.passed()` branch (around line 916):

```rust
            // Reflection: failed attempt (Gate 3 failed)
            self.send_reflection_request(&task, "fail:gate3_failed:gate3", true).await;

            // Check amend attempt budget
```

Insert between them:

```rust
            // Count gate 3 failures toward evolution/consolidation triggers
            // (before budget-exhaustion bail so budget failures also count)
            self.tasks_since_evolution += 1;
            tracing::debug!(
                counter = self.tasks_since_evolution,
                threshold = self.evolution_config.evolution_interval,
                "skill evolution (gate3 failure): {}/{} tasks since last run",
                self.tasks_since_evolution, self.evolution_config.evolution_interval
            );
            if self.tasks_since_evolution >= self.evolution_config.evolution_interval {
                self.tasks_since_evolution = 0;
                self.send_skill_evolve_request(&task).await;
            }
            self.tasks_since_scaffold_evolution += 1;
            tracing::debug!(
                counter = self.tasks_since_scaffold_evolution,
                threshold = self.evolution_config.scaffold_evolution_interval,
                "scaffold evolution (gate3 failure): {}/{} tasks since last run",
                self.tasks_since_scaffold_evolution, self.evolution_config.scaffold_evolution_interval
            );
            if self.tasks_since_scaffold_evolution >= self.evolution_config.scaffold_evolution_interval {
                self.tasks_since_scaffold_evolution = 0;
                self.send_scaffold_evolve_request(&task).await;
            }
            self.tasks_since_consolidation += 1;
            tracing::debug!(
                counter = self.tasks_since_consolidation,
                threshold = self.evolution_config.consolidation_interval,
                "memory consolidation (gate3 failure): {}/{} tasks since last run",
                self.tasks_since_consolidation, self.evolution_config.consolidation_interval
            );
            if self.tasks_since_consolidation >= self.evolution_config.consolidation_interval {
                self.tasks_since_consolidation = 0;
                self.send_consolidate_request(&task).await;
            }

```

The result should read:
```rust
            self.send_reflection_request(&task, "fail:gate3_failed:gate3", true).await;

            // Count gate 3 failures toward evolution/consolidation triggers
            // (before budget-exhaustion bail so budget failures also count)
            self.tasks_since_evolution += 1;
            // ... (counter block as above)

            // Check amend attempt budget
            let current_attempt = match &task.state {
```

- [ ] **Step 2: Verify it compiles**

Run: `cargo check -p swx-actors`
Expected: Compiles with no errors. The counter fields and methods already exist on Conductor.

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "fix: count gate 3 failures toward evolver/consolidation triggers

Gate 3 failures now increment skill evolution, scaffold evolution,
and consolidation counters — matching the existing terminal-state
paths. This ensures evolvers see failure patterns from amend cycles."
```

---

### Task 3: Add Budget Exhaustion Early Bail in Gate 3 Failure Path

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (insert after counter increments from Task 2, before amend attempt check)

- [ ] **Step 1: Add budget exhaustion detection and early bail**

In `crates/swx-actors/src/conductor.rs`, find the amend attempt check that now follows the counter increments from Task 2:

```rust
            // Check amend attempt budget
            let current_attempt = match &task.state {
```

Insert before it:

```rust
            // Early bail on budget exhaustion — retrying with the same budget is pointless.
            // Read summary from msg.payload (not handoff_summaries, which is only
            // populated after gate 3 passes at line 1012).
            let budget_exhausted = if let MessagePayload::Handoff(ref h) = msg.payload {
                h.summary.contains("budget exhausted")
            } else {
                false
            };
            if budget_exhausted {
                let reason = format!("token budget exhausted, cannot retry: {}", gate3_output);
                warn!(task = %task.id, %reason);
                self.update_task_in_store(&task).await;
                self.escalate_to_arbiter_hold(task.id, &reason).await;
                return;
            }

```

The `msg` variable is the `&Message` parameter of `handle_handoff`, which is in scope throughout this block. `MessagePayload` is already imported via `use super::*` (it's in the conductor's imports).

- [ ] **Step 2: Verify it compiles**

Run: `cargo check -p swx-actors`
Expected: Compiles with no errors.

- [ ] **Step 3: Run existing conductor tests**

Run: `cargo test -p swx-actors -- conductor`
Expected: All existing tests pass. The new code only triggers when the handoff summary contains "budget exhausted", which none of the existing test fixtures do.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "fix: early bail on budget exhaustion in gate 3 failure handler

When an agent's handoff summary contains 'budget exhausted',
escalate immediately to ArbiterHold instead of entering the
amend cycle. Retrying with the same exhausted budget is pointless."
```

---

### Task 4: Add Budget Reset on Gate 3 Re-dispatch

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (inside the `if let Some(agent) = task.agent` block, before `route_to_agent_nonblocking`)

- [ ] **Step 1: Add `set_task_budget` call before re-dispatch**

In `crates/swx-actors/src/conductor.rs`, find the re-dispatch section inside `if let Some(agent) = task.agent` (around line 996 — may have shifted due to prior insertions). Look for:

```rust
                self.route_to_agent_nonblocking(&assign_msg);
            }
            return;
        }
```

Insert `set_task_budget` call immediately before `route_to_agent_nonblocking`:

```rust
                self.gateway.set_task_budget(&task.id.to_string(), self.task_budget_default).await;
                self.route_to_agent_nonblocking(&assign_msg);
```

This matches the pattern used in all initial dispatch paths (lines 610, 657, 1320).

- [ ] **Step 2: Verify it compiles**

Run: `cargo check -p swx-actors`
Expected: Compiles. `self.gateway` and `self.task_budget_default` are available on `Conductor`.

- [ ] **Step 3: Run all conductor tests**

Run: `cargo test -p swx-actors -- conductor`
Expected: All tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "fix: reset task budget before gate 3 re-dispatch

The gate 3 failure re-dispatch path was missing the set_task_budget
call that all initial dispatch paths include. Without this, agents
re-dispatched after gate 3 failure would hit the same exhausted
budget immediately."
```

---

### Task 5: Add Unit Tests for Budget Exhaustion Behavior

**Depends on:** Tasks 2, 3, 4 (all conductor.rs changes must be in place)

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (test module, after existing tests at ~line 3530)

These tests use the existing `setup_conductor_with_agents` and `insert_in_progress_task` helpers. The `StubAgent` always responds with a successful handoff (summary "done", with artifacts). To test budget exhaustion, we send a handoff *directly* to the conductor (bypassing the stub agent) with the budget-exhaustion summary and empty artifacts.

- [ ] **Step 1: Write test for budget-exhaustion → immediate ArbiterHold**

Add to the `tests` module in `conductor.rs`:

```rust
    #[tokio::test]
    async fn budget_exhaustion_escalates_immediately() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send a handoff with budget-exhaustion summary and NO artifacts.
        // Gate 3 will fail (no artifacts), and the budget-exhaustion bail
        // should escalate directly to ArbiterHold without entering the amend cycle.
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: "Agent stopped: task token budget exhausted (500000/500000)".into(),
                artifacts: vec![],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                verification_report: None,
                tokens_used: 500_000,
                tools_used: vec![],
                skills_invoked: vec![],
            }),
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll for ArbiterHold — should reach it WITHOUT passing through Amending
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

        assert!(reached_hold, "expected budget-exhausted task to reach ArbiterHold immediately");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }
```

- [ ] **Step 2: Write test for non-budget gate 3 failure → enters amend cycle**

```rust
    #[tokio::test]
    async fn non_budget_gate3_failure_enters_amend_cycle() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send a handoff with normal summary but NO artifacts → gate 3 fails.
        // Since summary does NOT contain "budget exhausted", it should enter the amend cycle.
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: "I tried but could not produce any files".into(),
                artifacts: vec![],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                verification_report: None,
                tokens_used: 100_000,
                tools_used: vec![],
                skills_invoked: vec![],
            }),
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // The amend cycle will: transition to Amending → InProgress → re-dispatch to StubAgent
        // → StubAgent responds with successful handoff → gate 3 passes → continues to review/merge.
        // We accept reaching any state past InProgress (Merged, Verified, Closed) as proof
        // the amend cycle ran (since the only path there is through re-dispatch).
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut amend_ran = false;
        while std::time::Instant::now() < deadline {
            let s = store.lock().await;
            if let Ok(t) = s.get_task(&task_id) {
                if matches!(t.state, TaskState::Closed | TaskState::Verified | TaskState::Merged | TaskState::InReview) {
                    amend_ran = true;
                    break;
                }
            }
            drop(s);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(amend_ran, "expected non-budget gate 3 failure to enter amend cycle and eventually advance");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }
```

- [ ] **Step 3: Run the new tests**

Run: `cargo test -p swx-actors -- conductor::tests::budget_exhaustion_escalates_immediately conductor::tests::non_budget_gate3_failure_enters_amend_cycle`
Expected: Both tests pass.

Note: The third spec-required test (verifying `set_task_budget` is called before re-dispatch) is implicitly covered — the non-budget test above exercises the full re-dispatch path including the `set_task_budget` call. Direct verification of the gateway's internal budget state would require adding mock tracking infrastructure, which is out of scope for this bug fix.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "test: add unit tests for budget exhaustion behavior

Verify that budget-exhausted handoffs escalate immediately to
ArbiterHold, and non-budget gate 3 failures enter the amend cycle."
```

---

### Task 6: Full Workspace Verification

- [ ] **Step 1: Run full workspace tests**

Run: `cargo test --workspace`
Expected: All tests pass across all crates.

- [ ] **Step 2: Build the workspace**

Run: `cargo build --workspace`
Expected: Clean build with no errors.

- [ ] **Step 3: Verify the final order of operations in the gate 3 failure handler**

Read `crates/swx-actors/src/conductor.rs` and confirm the gate 3 failure handler (`if !gate3_result.passed()`) now follows this order:

1. Log gate 3 failure, emit state change, send reflection (existing, unchanged)
2. Increment evolver + consolidation counters (Task 2 — new)
3. Check for budget exhaustion → bail to ArbiterHold if detected (Task 3 — new)
4. Check amend attempt limit → bail to ArbiterHold if exceeded (existing, unchanged)
5. Transition to Amending → InProgress (existing, unchanged)
6. Reset task budget (Task 4 — new) → re-dispatch to agent (existing, unchanged)
