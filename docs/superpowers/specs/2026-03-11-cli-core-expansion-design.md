# CLI Core Expansion Design Spec

**Sub-project:** CLI & gRPC Expansion — Sub-project 1 of 6
**Dependencies:** All agent infrastructure (complete), Store list_tasks (complete)
**PRD Reference:** §7.1 (CLI Commands), §15.1 (gRPC Service)

## 1. Goal

Implement the first batch of CLI commands and gRPC RPCs beyond the initial bootstrap: task listing with filters, task cancellation, agent listing, and agent detail view. Add `--json` flag support to all commands (new and existing).

## 2. Architecture

### 2.1 Proto Changes

**`ListTasksRequest`** already has both `project_id` and `state_filter` fields (both `optional`). No proto changes needed for task listing.

**`CancelTask`** RPC already exists in proto. Just needs server implementation.

**New RPC:**
```protobuf
rpc AgentList(Empty) returns (AgentListResponse);
```

**PRD deviation:** The PRD §15.1 defines `AgentList` as `returns (stream AgentStatus)`. We use a unary response with repeated field instead — streaming 21 entries adds unnecessary complexity. This is a deliberate simplification.

**New messages:**
```protobuf
message AgentStatusEntry {
  string agent_id = 1;
  string pool = 2;       // "execution", "specialist", etc.
}

message AgentListResponse {
  repeated AgentStatusEntry agents = 1;
}
```

### 2.2 Server Changes (swxd)

**`list_tasks()`** — Query store with `list_tasks(project, state_filter)`, stream each as `TaskResponse`. The store's `state_filter` uses `LIKE '%state%'` on the serialized JSON `state` field. States are stored in snake_case (e.g., `in_progress`, `in_review`).

**`cancel_task()`** — Load task from store, call `task.transition(TaskState::Cancelled)`, update in store, return updated task. If transition fails (invalid current state), return gRPC `FAILED_PRECONDITION` error with message indicating current state.

**Cancellable states:** `Created`, `Assigned`, `InProgress`, `Blocked`, `Escalated`, `ArbiterHold`, `Reverting`. Non-cancellable states: `InReview`, `Approved`, `Merged`, `Verified`, `Amending`, `Closed`, `Cancelled`. The error message should suggest appropriate actions (e.g., "task in InReview cannot be cancelled; use `swx veto` instead").

**`agent_list()`** — Requires access to registered agent IDs from `SwxService`. Construction approach: in `main.rs`, after all `register_agent()` calls but before `conductor.run()`, collect agent IDs into a `Vec<AgentId>`. Pass this to `SwxService` as `registered_agents: Arc<Vec<AgentId>>`. The RPC handler maps each `AgentId` to its pool via `id.pool()`.

### 2.3 CLI Changes

**Global `--json` flag:** Defined on the root `Cli` struct (clap), propagated to all subcommands. Usage: `swx --json task list` or `swx task list --json` (clap supports both). This matches the PRD §7.2 "any command" language.

**New commands:**

```
swx task list [--state <state>]     # list tasks, optional state filter
swx task cancel <task-id>           # cancel a running task
swx agent list                      # list all agents with pool
swx agent show <agent-id>           # show agent detail (pool + domain)
```

**State filter input:** The `--state` flag accepts case-insensitive values matching TaskState variant names (e.g., `InProgress`, `inprogress`, `in_progress`). The CLI lowercases and converts to snake_case before sending to the server.

**`agent show`:** Uses the same `AgentList` RPC, filters client-side by agent_id. Displays agent_id, pool, and domain description (hardcoded from the TaskRouter domain mapping). This is minimal but useful for confirming agent classification. Richer metrics deferred to a later sub-project.

**Error handling:** All errors display to stderr. In `--json` mode, errors emit `{"error": "message"}` to stdout with non-zero exit code. In human mode, errors display as plain text (e.g., `Error: task in state InReview cannot be cancelled`).

### 2.4 Shared Output Module

Add `crates/swx/src/output.rs`:

```rust
pub enum OutputFormat {
    Human,
    Json,
}
```

Each command handler receives `OutputFormat`. JSON output uses `serde_json::to_string_pretty` on response structs that derive `Serialize`. Since proto-generated structs don't implement `Serialize`, each command builds a local `#[derive(Serialize)]` struct from the proto response for JSON output.

**Retrofit `--json` to existing commands:** `daemon status`, `task create`, `task show`, `gate status`. The `watch` command is excluded (streaming output doesn't map cleanly to JSON objects — deferred).

## 3. Testing Strategy

- **Proto compilation:** Building the workspace validates proto changes compile.
- **Server unit tests (3):**
  - `cancel_task_transitions_to_cancelled`: Insert InProgress task, call cancel, verify Cancelled state
  - `cancel_task_rejects_terminal_state`: Insert Closed task, call cancel, verify FAILED_PRECONDITION error
  - `cancel_task_rejects_in_review`: Insert InReview task, call cancel, verify FAILED_PRECONDITION error
- **CLI integration:** Manual testing via `cargo run -p swx`. No automated CLI tests (follows existing convention).

## 4. Scope Exclusions

- **Agent metrics/performance data**: Requires token tracking per agent. Deferred.
- **`task list --project` filter**: Store supports it, but project management CLI is a later sub-project. Omit from CLI.
- **Rich terminal output (ratatui)**: PRD §7.2. Deferred — plain text + JSON sufficient.
- **`daemon start/stop/logs`**: Requires process management. Deferred.
- **`swx "natural language"` shorthand**: Requires CLI restructuring. Deferred.
- **Streaming after task create**: PRD says "CLI stays attached after creating". Deferred.
- **`watch --json`**: Streaming output doesn't map to simple JSON. Deferred.
