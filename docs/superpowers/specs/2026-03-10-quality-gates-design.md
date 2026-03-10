# Plan 2A: Quality Gates + Conductor Pipeline — Design Spec

**Goal:** Upgrade the Conductor to enforce a phase-based task pipeline with Gate 3 (Implementation Complete) and Gate 5 (Merge Ready), backed by a project-configurable verification stack. Wire swx-store into the daemon for persistence. Fix Plan 1 review findings.

**Architecture:** Hardcoded phase progression in the Conductor, GateKeeper as a synchronous service (not an actor), verification runner executing project-defined commands in task worktrees, Store as single source of truth for task state.

**Tech Stack:** Rust, tokio, rusqlite (existing), tokio::process::Command for verification subprocess execution, TOML for verification config.

---

## 1. Gate Data Model

### New types in `swx-core`

```
GateId — enum { Gate3Implementation, Gate5MergeReady }

GateResult {
    gate: GateId,
    task_id: TaskId,
    status: GateStatus,
    output: String,
    checked_at: DateTime<Utc>,
}

GateStatus — enum { Passed, Failed, Skipped }
```

Only Gate 3 and Gate 5 are implemented. Gates 1, 2, 4, 6 are deferred until their owning agents exist. The infrastructure supports N gates — adding new ones means adding an enum variant and a check method.

### TaskState mapping

The existing `TaskState` enum uses `InProgress` (not "Executing") and `Approved` (not "MergeReady"). The pipeline uses existing states:

| Pipeline phase | TaskState used |
|---------------|---------------|
| Assigned | `Assigned` |
| Executing | `InProgress` |
| Gate 3 checkpoint | transient — not a persisted state |
| In Review | `InReview` |
| Gate 5 checkpoint | transient — not a persisted state |
| Merge Ready | `Approved` |
| Merged | `Merged` |

Gate checkpoints are transient evaluations within `advance_task()`, not persisted TaskState values. No new TaskState variants are added.

### Gate result IDs

Gate result IDs use ULIDs (same as all other IDs in the system), generated via `ulid::Ulid::new().to_string()`.

### Gate 3: Implementation Complete

Conditions:
- Verification stack commands all exit 0 (read from `.swx/verification.toml`)
- Task has at least one artifact (Conductor copies handoff artifacts into `task.outputs` before calling `check_gate3`)

### Gate 5: Merge Ready

Conditions:
- Gate 3 has a `Passed` result for this task (queried from Store)
- Task is in `InReview` state
- Task is not in `ArbiterHold` state

### Persistence

Gate results stored in a `gate_results` table:

```sql
CREATE TABLE gate_results (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    gate TEXT NOT NULL,
    status TEXT NOT NULL,
    output TEXT NOT NULL DEFAULT '',
    checked_at TEXT NOT NULL,
    UNIQUE(task_id, gate, checked_at)
);
CREATE INDEX idx_gate_results_task ON gate_results(task_id);
```

---

## 2. Verification Runner

### Location

New module `verification.rs` in `swx-sandbox` crate.

### Config format

`.swx/verification.toml` in the target project:

```toml
[verification]
commands = [
    "cargo build --workspace",
    "cargo test --workspace",
    "cargo clippy --workspace -- -D warnings",
]
order = "strict"
timeout_seconds = 300
```

### Interface

```rust
pub struct VerificationConfig {
    pub commands: Vec<String>,
    pub order: String,
    pub timeout_seconds: u64,
}

pub struct VerificationResult {
    pub status: GateStatus,
    pub output: String,
    pub duration_ms: u64,
}

pub async fn run_verification(
    worktree: &Path,
    config: &VerificationConfig,
) -> VerificationResult
```

### Behavior

1. Read `.swx/verification.toml` from the worktree (or project root)
2. Execute each command sequentially via `sh -c "<command>"` (using `tokio::process::Command::new("sh").arg("-c").arg(&cmd)`) in the worktree directory. Shell execution is required because commands may contain pipes, redirects, and flag separators like `--`.
3. If any command fails (non-zero exit), stop and return `Failed` with stdout+stderr. A timeout counts as a failure.
4. If all pass, return `Passed`
5. If no config file exists, return `Skipped` with a warning message
6. `timeout_seconds` is **per-command** — each individual command is killed via `tokio::time::timeout` if it exceeds this limit. The total verification time is bounded by `timeout_seconds * commands.len()`.
7. The `order` field only supports `"strict"` in this plan. Any other value is treated as `"strict"` with a logged warning. Parallel execution is deferred.

### Why in swx-sandbox

Verification commands run in the task's worktree, managed by the sandbox/pool system. The runner respects the sandbox's working directory.

---

## 3. GateKeeper

### Location

New module `gatekeeper.rs` in `swx-actors` crate.

### Design decision: not an actor

The GateKeeper is a service owned by the Conductor. The Conductor calls it when a task reaches a gate checkpoint. This avoids message-passing overhead for what is essentially a function call with a database write.

Gate check methods are `async` because they call the verification runner (which spawns subprocesses) and write to the Store. Store operations (synchronous rusqlite calls) are wrapped in `tokio::task::spawn_blocking` to avoid blocking the async runtime.

If `record()` fails (Store write error), the gate result is logged but the gate check result itself is still returned to the Conductor. The task advances based on the check result, not on whether persistence succeeded. A failed record is logged as an error for operational visibility.

### Interface

```rust
pub struct GateKeeper {
    store: Arc<Store>,
}

impl GateKeeper {
    pub async fn check_gate3(
        &self,
        task: &Task,
        worktree_path: &Path,
    ) -> GateResult

    pub async fn check_gate5(
        &self,
        task: &Task,
    ) -> GateResult

    pub async fn record(&self, result: &GateResult) -> anyhow::Result<()>

    pub async fn get_results(&self, task_id: &TaskId) -> anyhow::Result<Vec<GateResult>>
}
```

### Gate 3 logic

1. Read `.swx/verification.toml` from worktree
2. Call `run_verification()` from the verification runner
3. Check task has at least one artifact in its handoff
4. Return `Passed` if both conditions met, `Failed` otherwise
5. Persist result via `record()`

### Gate 5 logic

1. Query store for Gate 3 result on this task — must be `Passed`
2. Check task state is `InReview`
3. Check task is not in `ArbiterHold`
4. Return `Passed` if all conditions met
5. Persist result via `record()`

---

## 4. Conductor Pipeline Upgrade

### Phase progression (using existing TaskState names)

```
Assigned → InProgress → [Handoff received] → gate3 check
    Gate3 Pass  → InReview → gate5 check
    Gate3 Fail  → stays InProgress (agent gets status message with failure output)
    Gate5 Pass  → Approved → Merged
    Gate5 Fail  → stays InReview (logged, awaits fix)
```

### Key changes to Conductor

1. **Owns a GateKeeper** — constructed with `Arc<Store>`
2. **Uses Store for task state** — replaces internal `HashMap<TaskId, Task>`. Fixes the dual-state bug from Plan 1 review (I-2).
3. **`handle_handoff()` becomes gate-aware** — triggers Gate 3 evaluation instead of just logging
4. **New `advance_task()` method** — central place for phase transition logic
5. **Gate failure handling** — on Gate 3 failure, sends a `Status` message back to the originating agent containing the verification output in the `detail` field. The existing `MessagePayload::Status { state, detail }` is sufficient for this — no new payload variant needed. The `state` field is set to `"gate3_failed"` and `detail` contains the truncated verification output.

### Message flow after upgrade

```
BackendAgent completes work
  → sends Handoff to Conductor
  → Conductor copies handoff artifacts into task.outputs
  → Conductor calls gatekeeper.check_gate3(task, worktree)
  → Gate 3 passes: task → InReview, Conductor calls check_gate5(task)
  → Gate 5 passes: task → Approved → Merged (logged; real git merge deferred)
  → Gate 3 fails: task stays InProgress, Status message sent to agent with failure output
```

### Daemon wiring

Store replaces SharedTasks. The `SharedTasks` RwLock is removed.

### Store thread safety

`rusqlite::Connection` is not `Sync`, so `Store` cannot be shared via `Arc<Store>` directly. The Store is wrapped in `Arc<tokio::sync::Mutex<Store>>`. All Store access goes through `.lock().await`. This is acceptable because:
- Store operations are fast (local SQLite, WAL mode)
- Gate checks and task updates are infrequent relative to LLM calls
- The Mutex contention is low (Conductor and gRPC handlers rarely conflict)

An alias `type SharedStore = Arc<tokio::sync::Mutex<Store>>` is used throughout.

### Data flow for create_task (post-refactor)

1. gRPC handler receives `CreateTaskRequest`
2. gRPC handler writes task to Store via `SharedStore`
3. gRPC handler sends `TaskAssign` message to Conductor via channel
4. Conductor receives message, reads task from Store (does NOT maintain its own HashMap)
5. Conductor updates task state in Store as pipeline progresses

Only the Store writes task state. Conductor and gRPC handlers both read/write through `SharedStore`.

---

## 5. Store Integration + Plan 1 Fixes

### Daemon changes

1. `Store::open(~/.swx/swx.db)` at daemon boot, wrapped as `SharedStore` (`Arc<tokio::sync::Mutex<Store>>`)
2. Remove `SharedTasks` — gRPC `get_task` reads from Store directly
3. New migration adding `gate_results` table
4. Conductor appends events on every state transition

### Plan 1 fixes

| Issue | Fix |
|-------|-----|
| I-2: Dual task state | Store becomes single source of truth |
| I-3: Single mock response | MockProvider gains `with_cycling(true)` — requeues responses after use |
| I-4: Config default inconsistency | Fix `EvolutionConfig::default()` and `IndexerConfig::default()` |
| S-1: Clippy warnings | Fix all 5 warnings |
| S-2: AgentId::Display | Replace JSON serialization with match returning `&'static str` |

### CLI addition

`swx gate status <task-id>` — queries `gate_results` for a task and displays pass/fail status for each gate checked.

---

## 6. Testing Strategy

### Unit tests

| Component | Tests |
|-----------|-------|
| `GateKeeper::check_gate3` | Pass with valid verification, fail with bad exit code, skip with no config |
| `GateKeeper::check_gate5` | Pass when gate3 passed + InReview, fail when gate3 missing, fail when ArbiterHold |
| `VerificationRunner` | Run real commands in temp dir, handle timeout, handle missing config, partial failure (first passes, second fails → stops) |
| `Conductor::advance_task` | Handoff triggers gate3, gate3 pass advances to InReview, gate3 fail sends feedback |
| `Store::gate_results` | Insert, query by task, migration works |
| `MockProvider::with_cycling` | Responses requeue after use |
| `AgentId::Display` | Returns correct `@name` strings |

### Integration test

`task_pipeline_with_gates`:
1. Create a task via Conductor
2. BackendAgent processes it (mock LLM)
3. Gate 3 runs verification (`echo ok` in temp worktree with `.swx/verification.toml`)
4. Gate 3 passes → task advances to InReview
5. Gate 5 passes → task advances to MergeReady
6. Verify gate results are persisted in Store

---

## 7. What's NOT in this plan

- No new agent implementations (still just BackendAgent)
- No file ownership enforcement (Plan 2B)
- No feedback/amendment routing beyond Gate 3 failure feedback (Plan 2C)
- Gates 1, 2, 4, 6 deferred until owning agents exist
- No real git merge execution (task reaches MergeReady state but merge is logged, not executed)
- No skill runtime (verification is a direct subprocess call, not the full skill progressive-disclosure system)

## 8. Crate impact summary

| Crate | Changes |
|-------|---------|
| `swx-core` | Add GateId, GateStatus, GateResult types. Fix AgentId::Display (match instead of JSON). Fix Config defaults (EvolutionConfig, IndexerConfig). Update `valid_transitions()` to ensure InProgress→InReview and InReview→Approved→Merged paths are allowed. |
| `swx-store` | Add gate_results migration. Add gate result CRUD methods (insert_gate_result, get_gate_results_for_task). Wrap Store in `Arc<tokio::sync::Mutex<Store>>` (`SharedStore` alias). |
| `swx-llm` | Add MockProvider::with_cycling(). |
| `swx-sandbox` | Add verification.rs (VerificationConfig, VerificationResult, run_verification). Add serde dep for TOML deserialization of config. |
| `swx-actors` | Add gatekeeper.rs. Major Conductor refactor: remove internal HashMap, use SharedStore, add advance_task(), gate-aware handle_handoff(). Fix clippy warnings. |
| `swxd` | Wire Store into daemon as SharedStore. Remove SharedTasks. Pass SharedStore to Conductor and gRPC service. |
| `swx` | Add `gate status` CLI command. |
