# MergerAgent Design Spec

**Sub-project:** Agent Roster Expansion — Sub-project 4 of 4
**Dependencies:** Actor framework, swx-git, GateKeeper, Conductor Gate 5 pipeline (all complete)
**PRD Reference:** §4.1.1, §8 (Gate 5), §13.2-13.5

## 1. Goal

Implement the MergerAgent (@merger) to perform deterministic git merge operations after Gate 5 passes, completing the delivery pipeline. The Conductor routes to @merger instead of directly transitioning to Merged state.

## 2. Architecture

### 2.1 Agent Pattern

MergerAgent is a **delivery agent** that performs deterministic git operations — no LLM needed. Unlike execution agents (which use AgentRunner + tools) and assurance agents (which use LlmGateway), the merger operates directly on the git repository.

```rust
pub struct MergerAgent {
    state: AgentState,
}
```

- Holds only `AgentState` (no LlmGateway, no AgentRunner)
- Implements the `Actor` trait
- Receives `MergeRequest` with branch name + merge target
- Performs git operations via `swx_git::ops`
- Returns `Status` message to Conductor (success or failure)

### 2.2 New Message Types

Add to `swx-core/src/message.rs`:

**MessageKind variant:**
```rust
MergeRequest,
```

**MessagePayload variant:**
```rust
MergeRequest {
    branch: String,    // Task branch to merge (e.g., "task/01JARXYZ-add-auth")
    target: String,    // Target branch (e.g., "develop" or "main")
},
```

### 2.3 MergerAgent Implementation

The agent's `handle()` method:

1. Extract `MergeRequest { branch, target }` from message payload
2. Get the repo root from the current working directory (or a configured path)
3. Execute git operations:
   - `git fetch origin`
   - `git checkout {target}`
   - `git pull origin {target}`
   - `git merge --squash {branch}`
   - Check for conflicts (non-zero exit code)
   - If clean: `git commit -m "merge: {branch} into {target}"`
   - If conflict: `git merge --abort`
4. Return result:
   - Success: `Status { state: "merge_complete", detail: Some(commit_sha) }`
   - Conflict: `Status { state: "merge_conflict", detail: Some(conflict_description) }`
   - Error: `Status { state: "merge_error", detail: Some(error_message) }`

**Important:** For testability, the git operations are abstracted behind a trait:

```rust
#[async_trait::async_trait]
pub trait GitMerger: Send + Sync {
    async fn merge_squash(&self, branch: &str, target: &str) -> Result<String, MergeError>;
}
```

Where `MergeError` is:
```rust
pub enum MergeError {
    Conflict(String),
    GitError(String),
}
```

The default implementation (`DefaultGitMerger`) uses `swx_git::ops::git()` to execute git commands. Tests use a `MockGitMerger` that returns configurable results.

### 2.4 Conductor Changes

#### Modified `advance_through_gate5()`

**Before:** After Gate 5 passes, directly transitions `Approved → Merged` and fires post-merge events.

**After:**
1. Gate 5 passes → transition to `Approved`
2. If @merger is registered: send `MergeRequest` to @merger, return (wait for response)
3. If @merger is NOT registered: fall through to direct `Merged` transition (backward compat)

The task's branch name is available from `task.branch` (Option<String>). The target branch defaults to `"develop"`.

#### New status handlers in `handle_status()`

Add arms to the match in `handle_status()`:

```rust
(AgentId::Merger, "merge_complete") => {
    self.handle_merge_complete(msg).await;
}
(AgentId::Merger, "merge_conflict") | (AgentId::Merger, "merge_error") => {
    self.handle_merge_failed(msg).await;
}
```

These must go BEFORE the assurance guard arms (similar pattern to Resolver arms).

**`handle_merge_complete()`:**
1. Load task from store
2. Transition to `Merged`
3. Update task in store
4. Fire `ReflectionRequest` on event bus
5. Clean up handoff_summaries, assurance_state

**`handle_merge_failed()`:**
1. Escalate to ArbiterHold with the merge failure reason
2. Log the error

### 2.5 Daemon Registration

Add MergerAgent to `swxd/main.rs` registration:
```rust
let merger = MergerAgent::new();
conductor.register_agent(mailbox::spawn(Box::new(merger), outbox_tx.clone()));
```

Update `active_agents` from 20 to 21.

## 3. Testing Strategy

- **MergerAgent unit tests (3 tests):**
  - `merger_handles_successful_merge`: MockGitMerger returns success, verify merge_complete Status returned
  - `merger_handles_conflict`: MockGitMerger returns Conflict, verify merge_conflict Status returned
  - `merger_ignores_non_merge_request`: Non-MergeRequest message, verify empty response

- **Conductor tests (2 tests):**
  - `gate5_routes_to_merger`: Register @merger, verify MergeRequest is sent after Gate 5 passes
  - `gate5_without_merger_falls_back`: No @merger registered, verify direct Merged transition (backward compat)

- **Message type tests:**
  - Verify MergeRequest serialization roundtrip

## 4. Scope Exclusions

- **GitHub PR creation**: Requires GitHub API token and integration layer. Deferred.
- **CI waiting**: Requires polling external CI service. Deferred.
- **Veto/revert**: Separate workflow triggered by `swx veto`. Deferred.
- **Conflict resolution**: On conflict, escalate to ArbiterHold. No auto-resolve.
- **Branch cleanup**: Worktree/branch removal after merge. Deferred.
- **Actual git execution in tests**: All tests use MockGitMerger. Integration tests with real git deferred.
