# Evolver & Budget Exhaustion Fixes Design

> **For agentic workers:** This spec covers two bug fixes in the SwarmX conductor. They are independent and can be implemented in any order.

**Goal:** Fix the budget exhaustion infinite loop and make evolvers actually fire by lowering thresholds and counting gate 3 failures.

**Scope:** Changes to `swx-actors` (conductor) and `swx-core` (config defaults). No changes to agent logic, LLM providers, or the tool layer.

---

## Fix 1: Budget Exhaustion Infinite Loop

### Problem

When an agent exhausts its token budget on the first iteration, it returns an empty `AgentRunResult` (no artifacts). Gate 3 fails with "no artifacts in task outputs". The conductor re-dispatches the task to the same agent — but never calls `set_task_budget()` to reset the token counter. The agent immediately hits the same exhausted budget. This repeats up to `max_amend_attempts` (3) times, burning zero useful work and spamming logs.

The initial dispatch paths (lines 610, 657, 1029, 1320 in conductor.rs) all call `gateway.set_task_budget()`. The gate 3 failure re-dispatch path (lines 951-996) does not.

### Design

Two changes in the gate 3 failure handler in `conductor.rs`:

**1. Early bail on budget exhaustion:** Before entering the amend cycle, check the incoming handoff message payload for budget exhaustion. If the agent couldn't even complete iteration 1 due to budget, retrying with the same budget is pointless. Escalate to ArbiterHold immediately.

Detection: read the `summary` field directly from `msg.payload` (the `Handoff` struct), which is in scope throughout `handle_handoff`. The `handoff_summaries` map is NOT populated until after gate 3 passes (line 1012), so it cannot be used here. The runner sets the summary to `"Agent stopped: session token budget exhausted (...)"` or `"Agent stopped: task token budget exhausted (...)"` when budget is the cause. Check for `"budget exhausted"` in the summary.

**Note:** This detection only works reliably when budget is exhausted before the agent produces any text output. If the agent produces partial text in prior iterations, the summary will be that text, not the budget error string. However, the primary scenario (first-iteration budget exhaustion causing the tight loop) is covered.

```rust
// In the gate 3 failure handler, before the amend attempt check:
// Read summary from the handoff message payload (not handoff_summaries map,
// which is only populated after gate 3 passes at line 1012).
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

**2. Reset task budget on re-dispatch:** For non-budget failures that do enter the amend cycle, reset the task budget before re-dispatching so the agent gets a fresh token allocation. This must be inside the `if let Some(agent) = task.agent` block where `assign_msg` is constructed.

```rust
// Inside the `if let Some(agent) = task.agent` block,
// after building assign_msg, before route_to_agent_nonblocking:
self.gateway.set_task_budget(&task.id.to_string(), self.task_budget_default).await;
self.route_to_agent_nonblocking(&assign_msg);
```

### Files Changed

| File | Change |
|------|--------|
| `crates/swx-actors/src/conductor.rs` | Add budget-exhaustion early bail (~8 lines) and `set_task_budget` call (~1 line) in gate 3 failure handler |

### Testing

- Unit test: verify that a handoff payload with summary containing "budget exhausted" causes immediate escalation (no amend cycle)
- Unit test: verify that a non-budget gate 3 failure still enters the amend cycle normally
- Unit test: verify `set_task_budget` is called before re-dispatch for non-budget failures

---

## Fix 2: Evolver Thresholds & Gate 3 Failure Counting

### Problem

SkillEvolver and ScaffoldEvolver never fire because:
1. Default thresholds are too high (10 and 20 completed tasks)
2. The counters only increment on terminal states (Closed and ArbiterHold) — gate 3 failures that enter the amend cycle don't count, even though they represent exactly the failure patterns evolvers should analyze

### Design

**1. Lower default thresholds:**

In `config.rs`:
- `default_evolution_interval()`: 10 → 3
- `default_scaffold_evolution_interval()`: 20 → 5

Rationale: 3 and 5 are low enough to fire during real workloads while still batching multiple failures for pattern analysis. The consolidation interval is already 5, so scaffold evolution now fires at the same cadence — reasonable since both analyze failure patterns. These are still configurable via `.swx/project.toml` `[evolution]` section.

**2. Count gate 3 failures toward all evolution counters:**

In the gate 3 failure handler (after the early budget-exhaustion bail from Fix 1, before the amend logic), increment all three counters (skill evolution, scaffold evolution, and consolidation) and check thresholds — using the same pattern as the existing terminal-state paths at lines 1568-1605 and 1892-1928.

Budget-exhausted tasks that bail early from Fix 1 will also increment these counters, since budget exhaustion may itself be a systemic pattern that evolvers should detect. The counter increments are placed before the bail check.

```rust
// Count gate 3 failures toward evolution/consolidation triggers
// (placed before the budget-exhaustion bail so budget failures also count)
self.tasks_since_evolution += 1;
if self.tasks_since_evolution >= self.evolution_config.evolution_interval {
    self.tasks_since_evolution = 0;
    self.send_skill_evolve_request(&task).await;
}
self.tasks_since_scaffold_evolution += 1;
if self.tasks_since_scaffold_evolution >= self.evolution_config.scaffold_evolution_interval {
    self.tasks_since_scaffold_evolution = 0;
    self.send_scaffold_evolve_request(&task).await;
}
self.tasks_since_consolidation += 1;
if self.tasks_since_consolidation >= self.evolution_config.consolidation_interval {
    self.tasks_since_consolidation = 0;
    self.send_consolidation_request(&task).await;
}
```

### Order of operations in the gate 3 failure handler

1. Log gate 3 failure, emit state change, send reflection
2. **Increment evolver + consolidation counters** (new — all gate 3 failures count)
3. Check for budget exhaustion → bail to ArbiterHold if detected
4. Check amend attempt limit → bail to ArbiterHold if exceeded
5. Reset task budget → re-dispatch to agent

### Files Changed

| File | Change |
|------|--------|
| `crates/swx-core/src/config.rs` | Change default thresholds: 10→3, 20→5. Update 2 test assertions. |
| `crates/swx-actors/src/conductor.rs` | Add counter increments + threshold checks in gate 3 failure path (~15 lines) |

### Testing

- Existing config tests updated for new defaults (3 and 5)
- The evolver counter logic is identical to the existing terminal-state paths which are already tested

---

## Combined Impact

| Before | After |
|--------|-------|
| Budget-exhausted tasks loop 3 times doing nothing | Budget-exhausted tasks escalate immediately to ArbiterHold |
| Non-budget gate 3 retries start with exhausted budget | Retries get fresh token allocation |
| Evolvers need 10/20 terminal tasks to fire | Evolvers need 3/5 events (including gate 3 failures) |
| Gate 3 failures don't count toward evolvers | Gate 3 failures (including budget exhaustion) count |
| Consolidation only triggers on terminal states | Consolidation also triggers on gate 3 failures |

---

## Non-Goals

- **Context efficiency improvements**: The broader problem of wasteful context assembly (ContextBuilder verbosity, amend re-dispatch not extracting useful info from prior attempts) is a separate effort.
- **Budget auto-scaling**: Automatically increasing budget for complex tasks is out of scope.
- **Reflection agent fixes**: The reflection agent also fails on budget exhaustion in the logs, but it uses fire-and-forget error handling (logs warning, continues). No change needed.
