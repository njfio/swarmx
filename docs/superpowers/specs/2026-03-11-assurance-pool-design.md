# Assurance Pool Agents Design Spec

**Sub-project:** Agent Roster Expansion — Sub-project 2 of 3
**Dependencies:** Actor framework, ReviewerAgent, GateKeeper, Conductor review pipeline (all complete)
**PRD Reference:** §4.1.1, §8, §14

## 1. Goal

Implement the four remaining Assurance Pool agents (TesterAgent, SecurityAgent, PerfAgent, DocsAgent) and integrate them into the Conductor's post-Gate 3 review pipeline. After Gate 3 passes, the Conductor fans out `ReviewRequest` messages to ALL registered assurance agents in parallel, tracks their responses, and advances to Gate 5 only when all have approved (or had their feedback resolved).

## 2. Architecture

### 2.1 Agent Pattern

All four agents follow the existing ReviewerAgent pattern:

- Hold `AgentState` + `Arc<LlmGateway>` (same shape as ReviewerAgent)
- Implement the `Actor` trait
- Receive `ReviewRequest` with task description + handoff summary
- Call LLM with a role-specific system prompt
- Parse response as either `APPROVED: ...` or `ISSUES: [severity] ...`
- Return `Status { state: "review_approved" }` or `Feedback { ... }` to Conductor

**Key difference from execution/planning agents:** Assurance agents do NOT use `AgentRunner` or tools. They receive the handoff summary (text) and evaluate it via a single LLM call, same as ReviewerAgent. This keeps them lightweight — they are evaluators, not actors with tool loops.

### 2.2 Conductor Parallel Assurance

The Conductor's `handle_handoff` is modified to send `ReviewRequest` to all registered assurance agents (not just Reviewer). A new `AssuranceState` tracks pending responses per task.

```
Gate 3 PASS
    ↓
task → InReview
    ↓
Fan-out ReviewRequest to all registered assurance agents
    ↓ (parallel)
[Reviewer] [Tester] [Security] [Perf] [Docs]
    ↓
Each responds: Approved → mark done | Feedback → route to Resolver
    ↓
All done? → advance Gate 5
```

### 2.3 AssuranceState

```rust
struct AssuranceState {
    pending: HashSet<AgentId>,  // Agents still awaiting response
}
```

Added to Conductor:
```rust
assurance_state: HashMap<TaskId, AssuranceState>,
```

### 2.4 Response Handling

The Conductor's `handle_status` is extended to handle `"review_approved"` from ANY assurance agent (not just Reviewer). When an approval arrives:

1. Remove the agent from `assurance_state[task_id].pending`
2. If `pending` is empty → all assurance agents approved → `advance_through_gate5()`
3. If `pending` is not empty → wait for remaining agents

The existing `handle_feedback` already routes feedback from any agent to Resolver without checking the sender, so no changes needed there.

When the Resolver responds with "amend" or "defer", the existing flow handles it:
- **Amend**: Re-sends task to execution agent, which will re-handoff, triggering a fresh assurance round
- **Defer**: Calls `advance_through_gate5()` — but we need to clear that agent from `pending` first

### 2.5 Defer Handling Adjustment

When Resolver defers (decides feedback is not worth blocking on), the Conductor must:
1. Determine which assurance agent's feedback was deferred
2. Remove that agent from `assurance_state[task_id].pending`
3. Check if all agents are now done → advance Gate 5 if so

The existing `handle_defer` directly calls `advance_through_gate5()`. This needs adjustment: instead of immediately advancing, it should mark the feedback source as resolved and check completion.

### 2.6 Amend Handling Adjustment

When Resolver amends, the task goes back to an execution agent. When that agent re-hands-off:
- Gate 3 runs again
- If passed, a fresh `AssuranceState` is created and all assurance agents are re-invoked
- The old `AssuranceState` is implicitly replaced

No special cleanup needed — the re-handoff creates a fresh state.

## 3. Agent Specifications

### 3.1 TesterAgent (@tester)

**Role:** Evaluate test coverage and quality for the implementation.

**System Prompt:**
```
You are a test evaluation agent. Given a task description and implementation summary,
evaluate the test coverage and quality. Check for:

1. Are there tests for the main functionality described in the task?
2. Are edge cases covered (error handling, boundary conditions, empty inputs)?
3. Are the tests meaningful (not just smoke tests)?
4. Is there integration test coverage for cross-component interactions?

If the testing looks adequate, respond with 'APPROVED: [brief assessment]'.
If there are gaps, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.
Use 'blocker' for no tests at all, 'major' for significant coverage gaps,
'minor' for missing edge cases.
```

### 3.2 SecurityAgent (@security)

**Role:** Identify security vulnerabilities in the implementation.

**System Prompt:**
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

### 3.3 PerfAgent (@perf)

**Role:** Identify performance concerns in the implementation.

**System Prompt:**
```
You are a performance review agent. Given a task description and implementation summary,
check for performance concerns including:

1. N+1 query patterns or excessive database calls
2. Unnecessary allocations or copies in hot paths
3. Missing pagination or unbounded collection operations
4. Blocking operations in async contexts
5. Algorithm complexity concerns for the expected data scale

If no performance concerns found, respond with 'APPROVED: [brief assessment]'.
If there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.
Use 'blocker' for issues that would cause outages, 'major' for significant bottlenecks,
'minor' for optimization suggestions.
```

### 3.4 DocsAgent (@docs)

**Role:** Evaluate documentation completeness for the implementation.

**System Prompt:**
```
You are a documentation review agent. Given a task description and implementation summary,
check documentation completeness:

1. Are public APIs documented with doc comments?
2. Are complex algorithms or non-obvious logic explained?
3. Are configuration options documented?
4. Do new features have corresponding user-facing documentation?

If documentation is adequate, respond with 'APPROVED: [brief assessment]'.
If there are gaps, respond with 'ISSUES: [severity: blocker|major|minor] [description]'.
Use 'major' for undocumented public APIs, 'minor' for missing inline comments.
```

## 4. Conductor Changes

### 4.1 New State

```rust
struct AssuranceState {
    pending: HashSet<AgentId>,
}

// Added to Conductor:
assurance_state: HashMap<TaskId, AssuranceState>,
```

### 4.2 Modified handle_handoff

After Gate 3 passes (lines 415-432 in current code):

**Before:** Send ReviewRequest only to `AgentId::Reviewer` if registered; skip review if not.

**After:**
1. Collect all registered assurance agents: filter `self.agents` keys where `agent_id.pool() == AgentPool::Assurance`
2. If none registered → skip review, advance Gate 5 directly (existing behavior)
3. If some registered → create `AssuranceState { pending: assurance_agents }`, insert into `assurance_state`
4. Send `ReviewRequest` to each registered assurance agent

### 4.3 Modified handle_status

**Before:** Only matches `(AgentId::Reviewer, "review_approved")`.

**After:** Match `(agent, "review_approved")` where `agent.pool() == AgentPool::Assurance`. Call a new `handle_assurance_approved(task_id, agent_id)` method:

```rust
async fn handle_assurance_approved(&mut self, task_id: TaskId, agent_id: AgentId) {
    if let Some(state) = self.assurance_state.get_mut(&task_id) {
        state.pending.remove(&agent_id);
        if state.pending.is_empty() {
            self.assurance_state.remove(&task_id);
            if let Some(mut task) = self.load_task(&task_id).await {
                self.advance_through_gate5(&mut task).await;
            }
        }
    }
}
```

Also handle `"review_error"` from any assurance agent (escalate to ArbiterHold, remove from pending).

### 4.4 Modified handle_defer

**Before:** Directly calls `advance_through_gate5()`.

**After:** The Resolver's defer response needs to identify which task was deferred. The task_ref on the message identifies the task. We need to clear ALL remaining assurance agents for that task (since a defer means "proceed despite feedback") and advance Gate 5:

```rust
async fn handle_defer(&mut self, msg: &Message) {
    let task_id = msg.task_ref;
    // Clear all pending assurance for this task
    self.assurance_state.remove(&task_id);
    if let Some(mut task) = self.load_task(&task_id).await {
        self.advance_through_gate5(&mut task).await;
    }
}
```

This is simpler than tracking individual deferrals — a defer means "move forward now."

### 4.5 Cleanup in advance_through_gate5

Add `self.assurance_state.remove(&task.id)` alongside the existing `self.handoff_summaries.remove(&task.id)` to ensure cleanup on completion.

## 5. Testing Strategy

- **Unit tests per agent**: MockProvider returns APPROVED/ISSUES, verify correct message type returned. 3 tests each (approve, feedback, parse error) — same pattern as ReviewerAgent tests.
- **Conductor parallel assurance test**: Register multiple assurance agents (stub actors), verify all receive ReviewRequest, verify Gate 5 advances only after all approve.
- **Conductor single-agent backward compatibility**: Register only Reviewer, verify existing flow still works.
- **Defer clears assurance**: Verify that a defer response clears pending assurance and advances Gate 5.
- **No assurance agents test**: Verify Gate 5 advances directly when no assurance agents registered.
- **Module registration**: Add `pub mod tester;`, `pub mod security;`, `pub mod perf;`, `pub mod docs;` to `crates/swx-actors/src/agents/mod.rs`.

## 6. Scope Exclusions

- **Tool-based analysis**: Assurance agents receive the handoff summary text only; they do not use tools to read the actual codebase. Tool-based assurance (reading source files, running security scanners) is deferred.
- **Assurance agent configuration**: No per-agent enable/disable flags. If an agent is registered with the Conductor, it participates. Selective registration is the configuration mechanism.
- **Assurance result persistence**: Assurance state is in-memory only (like planning_state). Persistence can be added later.
- **Per-agent defer**: A defer clears ALL pending assurance for the task. Per-agent defer tracking is deferred.
- **Assurance for planning sub-tasks**: Sub-tasks dispatched by PlannerAgent go through the normal assurance pipeline individually. No special handling needed.
