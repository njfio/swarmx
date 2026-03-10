# Plan 2A: Quality Gates + Conductor Pipeline Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the Conductor to enforce phase-based task pipeline with Gate 3 and Gate 5, backed by a configurable verification stack, with Store as single source of truth.

**Architecture:** GateKeeper service (not actor) owned by Conductor evaluates gate conditions. Verification runner executes project-defined shell commands in worktrees. Store wrapped in `Arc<tokio::sync::Mutex<Store>>` replaces the dual-state SharedTasks pattern. Hardcoded phase progression: Assigned → InProgress → gate3 → InReview → gate5 → Approved → Merged.

**Tech Stack:** Rust 2021, tokio, rusqlite (WAL), tokio::process::Command, TOML (serde), tonic (gRPC)

**Spec:** `docs/superpowers/specs/2026-03-10-quality-gates-design.md`

---

## File Structure

### New files
| File | Responsibility |
|------|---------------|
| `crates/swx-core/src/gate.rs` | GateId, GateStatus, GateResult types |
| `crates/swx-sandbox/src/verification.rs` | VerificationConfig, run_verification() |
| `crates/swx-actors/src/gatekeeper.rs` | GateKeeper service (gate3/gate5 checks) |
| `crates/swx/src/commands/gate.rs` | `swx gate status <task-id>` CLI command |

### Modified files
| File | What changes |
|------|-------------|
| `crates/swx-core/src/lib.rs` | Add `pub mod gate;` |
| `crates/swx-core/src/agent.rs` | Fix Display impl (match instead of JSON) |
| `crates/swx-core/src/config.rs` | Fix EvolutionConfig/IndexerConfig defaults |
| `crates/swx-core/src/task.rs` | Fix clippy warning on Priority::default() |
| `crates/swx-store/src/db.rs` | Add gate_results table migration |
| `crates/swx-store/src/lib.rs` | Add `pub mod gate_results;` |
| `crates/swx-store/src/gate_results.rs` (new) | Gate result CRUD |
| `crates/swx-llm/src/mock.rs` | Add with_cycling() |
| `crates/swx-sandbox/src/lib.rs` | Add `pub mod verification;` |
| `crates/swx-sandbox/Cargo.toml` | Add toml dependency |
| `crates/swx-actors/src/lib.rs` | Add `pub mod gatekeeper;` |
| `crates/swx-actors/src/conductor.rs` | Major refactor: Store-backed, gate-aware |
| `crates/swxd/src/main.rs` | Wire Store, remove SharedTasks |
| `crates/swx/src/main.rs` | Add Gate subcommand |
| `crates/swx/src/commands/mod.rs` | Add `pub mod gate;` |
| `proto/swx.proto` | Add GetGateStatus RPC |

---

## Chunk 1: Plan 1 Fixes + Gate Types

### Task 1: Fix Plan 1 Clippy Warnings and Defaults

**Files:**
- Modify: `crates/swx-core/src/agent.rs:42-50`
- Modify: `crates/swx-core/src/config.rs:81-105`
- Modify: `crates/swx-core/src/task.rs` (Priority Default)

- [ ] **Step 1: Fix AgentId::Display to use match instead of JSON serialization**

Replace in `crates/swx-core/src/agent.rs` the Display impl (lines 42-50) with:

```rust
impl fmt::Display for AgentId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            AgentId::Conductor => "conductor",
            AgentId::Spec => "spec",
            AgentId::Architect => "architect",
            AgentId::Planner => "planner",
            AgentId::Frontend => "frontend",
            AgentId::Backend => "backend",
            AgentId::Api => "api",
            AgentId::Data => "data",
            AgentId::Infra => "infra",
            AgentId::Integrator => "integrator",
            AgentId::Refactor => "refactor",
            AgentId::Debug => "debug",
            AgentId::Migrate => "migrate",
            AgentId::A11y => "a11y",
            AgentId::I18n => "i18n",
            AgentId::Tester => "tester",
            AgentId::Reviewer => "reviewer",
            AgentId::Security => "security",
            AgentId::Perf => "perf",
            AgentId::Docs => "docs",
            AgentId::Merger => "merger",
            AgentId::Resolver => "resolver",
            AgentId::Reflection => "reflection",
            AgentId::SkillEvolver => "skill_evolver",
            AgentId::ScaffoldEvolver => "scaffold_evolver",
            AgentId::MemoryConsolidator => "memory_consolidator",
        };
        write!(f, "@{}", name)
    }
}
```

- [ ] **Step 2: Fix EvolutionConfig and IndexerConfig defaults**

In `crates/swx-core/src/config.rs`, replace the `#[derive(Debug, Clone, Default, Serialize, Deserialize)]` on `EvolutionConfig` (line 81) by removing `Default` and adding a manual impl:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvolutionConfig {
    #[serde(default = "default_true")]
    pub auto_apply_enabled: bool,
    #[serde(default)]
    pub arbiter_approval_required: Vec<String>,
    #[serde(default = "default_rollback_threshold")]
    pub rollback_threshold: f64,
}

impl Default for EvolutionConfig {
    fn default() -> Self {
        Self {
            auto_apply_enabled: default_true(),
            arbiter_approval_required: vec![],
            rollback_threshold: default_rollback_threshold(),
        }
    }
}
```

Do the same for `IndexerConfig` (line 94):

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexerConfig {
    #[serde(default = "default_embedding_model")]
    pub embedding_model: String,
    #[serde(default = "default_chunk_max")]
    pub chunk_max_tokens: usize,
    #[serde(default = "default_true")]
    pub reindex_on_change: bool,
}

impl Default for IndexerConfig {
    fn default() -> Self {
        Self {
            embedding_model: default_embedding_model(),
            chunk_max_tokens: default_chunk_max(),
            reindex_on_change: default_true(),
        }
    }
}
```

- [ ] **Step 3: Fix Priority::default() clippy warning**

In `crates/swx-core/src/task.rs`, replace the manual `impl Default for Priority` with a derive attribute. Change the Priority enum to:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Critical,
    High,
    #[default]
    Normal,
    Low,
}
```

And remove the manual `impl Default for Priority { ... }` block.

- [ ] **Step 4: Run tests to verify fixes**

Run: `cargo test -p swx-core`
Expected: All 19 tests pass, no clippy warnings on fixed items

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/
git commit -m "fix(core): fix AgentId::Display, config defaults, and clippy warnings"
```

---

### Task 2: Add Gate Types to swx-core

**Files:**
- Create: `crates/swx-core/src/gate.rs`
- Modify: `crates/swx-core/src/lib.rs`

- [ ] **Step 1: Create gate.rs with GateId, GateStatus, GateResult**

`crates/swx-core/src/gate.rs`:
```rust
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::id::TaskId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateId {
    Gate3Implementation,
    Gate5MergeReady,
}

impl GateId {
    pub fn as_str(&self) -> &'static str {
        match self {
            GateId::Gate3Implementation => "gate3_implementation",
            GateId::Gate5MergeReady => "gate5_merge_ready",
        }
    }
}

impl std::fmt::Display for GateId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateStatus {
    Passed,
    Failed,
    Skipped,
}

impl std::fmt::Display for GateStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            GateStatus::Passed => write!(f, "passed"),
            GateStatus::Failed => write!(f, "failed"),
            GateStatus::Skipped => write!(f, "skipped"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GateResult {
    pub id: String,
    pub gate: GateId,
    pub task_id: TaskId,
    pub status: GateStatus,
    pub output: String,
    pub checked_at: DateTime<Utc>,
}

impl GateResult {
    pub fn new(gate: GateId, task_id: TaskId, status: GateStatus, output: String) -> Self {
        Self {
            id: ulid::Ulid::new().to_string(),
            gate,
            task_id,
            status,
            output,
            checked_at: Utc::now(),
        }
    }

    pub fn passed(&self) -> bool {
        matches!(self.status, GateStatus::Passed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_result_new_and_passed() {
        let result = GateResult::new(
            GateId::Gate3Implementation,
            TaskId::new(),
            GateStatus::Passed,
            "all checks green".into(),
        );
        assert!(result.passed());
        assert_eq!(result.gate, GateId::Gate3Implementation);
    }

    #[test]
    fn gate_result_failed() {
        let result = GateResult::new(
            GateId::Gate3Implementation,
            TaskId::new(),
            GateStatus::Failed,
            "cargo test failed".into(),
        );
        assert!(!result.passed());
    }

    #[test]
    fn gate_id_display() {
        assert_eq!(GateId::Gate3Implementation.to_string(), "gate3_implementation");
        assert_eq!(GateId::Gate5MergeReady.to_string(), "gate5_merge_ready");
    }
}
```

- [ ] **Step 2: Add gate module to lib.rs**

Add to `crates/swx-core/src/lib.rs`:
```rust
pub mod gate;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-core`
Expected: 22 tests pass (19 existing + 3 new gate tests)

- [ ] **Step 4: Commit**

```bash
git add crates/swx-core/
git commit -m "feat(core): add GateId, GateStatus, and GateResult types"
```

---

### Task 3: Add MockProvider::with_cycling()

**Files:**
- Modify: `crates/swx-llm/src/mock.rs`

- [ ] **Step 1: Add cycling field and with_cycling method**

In `crates/swx-llm/src/mock.rs`, change the MockProvider struct to:

```rust
pub struct MockProvider {
    responses: Mutex<VecDeque<MockResponse>>,
    latency: Duration,
    cycling: bool,
}
```

Update `MockProvider::new()`:
```rust
pub fn new(responses: Vec<MockResponse>) -> Self {
    Self {
        responses: Mutex::new(VecDeque::from(responses)),
        latency: Duration::from_millis(0),
        cycling: false,
    }
}

pub fn with_latency(mut self, latency: Duration) -> Self {
    self.latency = latency;
    self
}

pub fn with_cycling(mut self, cycling: bool) -> Self {
    self.cycling = cycling;
    self
}
```

Note: `MockResponse` must derive `Clone` for cycling to work. Add `#[derive(Clone)]` to `MockResponse`:

```rust
#[derive(Clone)]
pub struct MockResponse {
    pub text: Option<String>,
    pub tool_calls: Vec<ToolCall>,
    pub stop_reason: StopReason,
    pub input_tokens: u64,
    pub output_tokens: u64,
}
```

This also requires `ToolCall` and `StopReason` in `provider.rs` to derive `Clone`. Check if they already do — `ToolCall` derives `Debug, Serialize, Deserialize` and `StopReason` derives `Debug, Clone, Serialize, Deserialize`. So `ToolCall` needs `Clone` added. In `crates/swx-llm/src/provider.rs`, change:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
```

- [ ] **Step 2: Update the chat() method to support cycling**

In the `LlmProvider` impl for `MockProvider`, update the chat method:

```rust
async fn chat(
    &self,
    _messages: &[ChatMessage],
    _tools: &[ToolDefinition],
    _config: &ModelConfig,
) -> anyhow::Result<ChatStream> {
    let mut responses = self.responses.lock().unwrap();
    let response = responses
        .pop_front()
        .ok_or_else(|| anyhow::anyhow!("MockProvider: no more responses queued"))?;

    if self.cycling {
        responses.push_back(response.clone());
    }
    drop(responses);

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
```

- [ ] **Step 3: Add cycling test**

Add to the tests module in `mock.rs`:

```rust
#[tokio::test]
async fn mock_provider_cycling() {
    let provider = MockProvider::new(vec![
        MockResponse::text("response one"),
    ]).with_cycling(true);

    // First call
    let stream = provider.chat(&[], &[], &ModelConfig::default()).await.unwrap();
    let events: Vec<ChatEvent> = stream.collect().await;
    assert_eq!(events.len(), 2);

    // Second call should succeed (recycled)
    let stream = provider.chat(&[], &[], &ModelConfig::default()).await.unwrap();
    let events: Vec<ChatEvent> = stream.collect().await;
    assert_eq!(events.len(), 2);

    // Third call should also succeed
    let result = provider.chat(&[], &[], &ModelConfig::default()).await;
    assert!(result.is_ok());
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-llm`
Expected: 8 tests pass (7 existing + 1 cycling)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-llm/
git commit -m "feat(llm): add MockProvider::with_cycling() for reusable responses"
```

---

## Chunk 2: Store Upgrades

### Task 4: Add gate_results Table and CRUD

**Files:**
- Modify: `crates/swx-store/src/db.rs`
- Create: `crates/swx-store/src/gate_results.rs`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Add gate_results table to migration**

In `crates/swx-store/src/db.rs`, add to the `migrate()` method after the events table creation (before the CREATE INDEX statements):

```sql
CREATE TABLE IF NOT EXISTS gate_results (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    gate TEXT NOT NULL,
    status TEXT NOT NULL,
    output TEXT NOT NULL DEFAULT '',
    checked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gate_results_task ON gate_results(task_id);
```

- [ ] **Step 2: Create gate_results.rs with CRUD operations**

`crates/swx-store/src/gate_results.rs`:
```rust
use rusqlite::params;
use swx_core::gate::{GateId, GateResult, GateStatus};
use swx_core::id::TaskId;

use crate::db::{Store, StoreResult};

impl Store {
    pub fn insert_gate_result(&self, result: &GateResult) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO gate_results (id, task_id, gate, status, output, checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                result.id,
                result.task_id.to_string(),
                result.gate.as_str(),
                result.status.to_string(),
                result.output,
                result.checked_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_gate_results_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<GateResult>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, gate, status, output, checked_at
             FROM gate_results WHERE task_id = ?1
             ORDER BY checked_at ASC"
        )?;

        let results = stmt.query_map(params![task_id.to_string()], |row| {
            let gate_str: String = row.get(2)?;
            let status_str: String = row.get(3)?;
            let checked_at_str: String = row.get(5)?;

            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                gate_str,
                status_str,
                row.get::<_, String>(4)?,
                checked_at_str,
            ))
        })?
        .filter_map(|r| r.ok())
        .filter_map(|(id, task_id_str, gate_str, status_str, output, checked_at_str)| {
            let gate = match gate_str.as_str() {
                "gate3_implementation" => GateId::Gate3Implementation,
                "gate5_merge_ready" => GateId::Gate5MergeReady,
                _ => return None,
            };
            let status = match status_str.as_str() {
                "passed" => GateStatus::Passed,
                "failed" => GateStatus::Failed,
                "skipped" => GateStatus::Skipped,
                _ => return None,
            };
            let task_id = TaskId::from_string(&task_id_str).ok()?;
            let checked_at = chrono::DateTime::parse_from_rfc3339(&checked_at_str)
                .ok()?
                .with_timezone(&chrono::Utc);

            Some(GateResult {
                id,
                gate,
                task_id,
                status,
                output,
                checked_at,
            })
        })
        .collect();

        Ok(results)
    }

    /// Get the latest result for a specific gate on a task.
    pub fn get_latest_gate_result(
        &self,
        task_id: &TaskId,
        gate: GateId,
    ) -> StoreResult<Option<GateResult>> {
        let results = self.get_gate_results_for_task(task_id)?;
        Ok(results.into_iter().rev().find(|r| r.gate == gate))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::gate::GateResult as GR;
    use swx_core::id::{ProjectId, TaskId};
    use swx_core::task::Task;

    fn test_store() -> Store {
        let store = Store::open_in_memory().unwrap();
        store
    }

    fn insert_test_task(store: &Store) -> TaskId {
        let task = Task::new("test".into(), "desc".into(), ProjectId::new());
        let id = task.id;
        store.insert_task(&task).unwrap();
        id
    }

    #[test]
    fn insert_and_get_gate_result() {
        let store = test_store();
        let task_id = insert_test_task(&store);

        let result = GR::new(
            GateId::Gate3Implementation,
            task_id,
            GateStatus::Passed,
            "all green".into(),
        );
        store.insert_gate_result(&result).unwrap();

        let results = store.get_gate_results_for_task(&task_id).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].gate, GateId::Gate3Implementation);
        assert_eq!(results[0].status, GateStatus::Passed);
    }

    #[test]
    fn get_latest_gate_result() {
        let store = test_store();
        let task_id = insert_test_task(&store);

        let r1 = GR::new(GateId::Gate3Implementation, task_id, GateStatus::Failed, "fail".into());
        store.insert_gate_result(&r1).unwrap();

        let r2 = GR::new(GateId::Gate3Implementation, task_id, GateStatus::Passed, "pass".into());
        store.insert_gate_result(&r2).unwrap();

        let latest = store.get_latest_gate_result(&task_id, GateId::Gate3Implementation).unwrap();
        assert!(latest.is_some());
        assert_eq!(latest.unwrap().status, GateStatus::Passed);
    }

    #[test]
    fn get_gate_results_empty() {
        let store = test_store();
        let task_id = insert_test_task(&store);
        let results = store.get_gate_results_for_task(&task_id).unwrap();
        assert!(results.is_empty());
    }
}
```

- [ ] **Step 3: Add gate_results module to lib.rs**

Add to `crates/swx-store/src/lib.rs`:
```rust
pub mod gate_results;
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-store`
Expected: 11 tests pass (8 existing + 3 new gate_results)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-store/
git commit -m "feat(store): add gate_results table and CRUD operations"
```

---

## Chunk 3: Verification Runner

### Task 5: Verification Config and Runner

**Files:**
- Create: `crates/swx-sandbox/src/verification.rs`
- Modify: `crates/swx-sandbox/src/lib.rs`
- Modify: `crates/swx-sandbox/Cargo.toml`

- [ ] **Step 1: Add toml dependency to swx-sandbox**

Add to `crates/swx-sandbox/Cargo.toml` under `[dependencies]`:
```toml
toml = "0.8"
```

Also add swx-core's gate module is already available via `swx-core` dep.

- [ ] **Step 2: Create verification.rs**

`crates/swx-sandbox/src/verification.rs`:
```rust
use std::path::Path;
use std::time::{Duration, Instant};

use serde::Deserialize;
use swx_core::gate::GateStatus;
use tokio::process::Command;
use tracing::{info, warn};

#[derive(Debug, Clone, Deserialize)]
pub struct VerificationConfig {
    pub commands: Vec<String>,
    #[serde(default = "default_order")]
    pub order: String,
    #[serde(default = "default_timeout")]
    pub timeout_seconds: u64,
}

fn default_order() -> String {
    "strict".into()
}

fn default_timeout() -> u64 {
    300
}

#[derive(Debug, Clone)]
pub struct VerificationResult {
    pub status: GateStatus,
    pub output: String,
    pub duration_ms: u64,
}

/// Wrapper for the TOML file structure.
#[derive(Debug, Deserialize)]
struct VerificationFile {
    verification: VerificationConfig,
}

/// Load verification config from a worktree's `.swx/verification.toml`.
pub fn load_config(worktree: &Path) -> Option<VerificationConfig> {
    let config_path = worktree.join(".swx/verification.toml");
    if !config_path.exists() {
        return None;
    }
    let content = std::fs::read_to_string(&config_path).ok()?;
    let file: VerificationFile = toml::from_str(&content).ok()?;
    Some(file.verification)
}

/// Run verification commands in the given worktree directory.
///
/// Commands are executed via `sh -c` for shell parsing support.
/// Each command is subject to the per-command timeout.
/// On first failure, stops and returns Failed.
pub async fn run_verification(
    worktree: &Path,
    config: &VerificationConfig,
) -> VerificationResult {
    if config.order != "strict" {
        warn!(order = %config.order, "unsupported verification order, treating as strict");
    }

    let start = Instant::now();
    let timeout = Duration::from_secs(config.timeout_seconds);
    let mut combined_output = String::new();

    for (i, cmd) in config.commands.iter().enumerate() {
        info!(command = %cmd, step = i + 1, total = config.commands.len(), "running verification");

        let result = tokio::time::timeout(timeout, async {
            Command::new("sh")
                .arg("-c")
                .arg(cmd)
                .current_dir(worktree)
                .output()
                .await
        })
        .await;

        match result {
            Ok(Ok(output)) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                combined_output.push_str(&format!("=== {} ===\n", cmd));
                if !stdout.is_empty() {
                    combined_output.push_str(&stdout);
                    combined_output.push('\n');
                }
                if !stderr.is_empty() {
                    combined_output.push_str(&stderr);
                    combined_output.push('\n');
                }

                if !output.status.success() {
                    combined_output.push_str(&format!(
                        "FAILED: exit code {}\n",
                        output.status.code().unwrap_or(-1)
                    ));
                    return VerificationResult {
                        status: GateStatus::Failed,
                        output: combined_output,
                        duration_ms: start.elapsed().as_millis() as u64,
                    };
                }
            }
            Ok(Err(e)) => {
                combined_output.push_str(&format!("=== {} ===\nERROR: {}\n", cmd, e));
                return VerificationResult {
                    status: GateStatus::Failed,
                    output: combined_output,
                    duration_ms: start.elapsed().as_millis() as u64,
                };
            }
            Err(_) => {
                combined_output.push_str(&format!(
                    "=== {} ===\nTIMEOUT: exceeded {}s\n",
                    cmd, config.timeout_seconds
                ));
                return VerificationResult {
                    status: GateStatus::Failed,
                    output: combined_output,
                    duration_ms: start.elapsed().as_millis() as u64,
                };
            }
        }
    }

    VerificationResult {
        status: GateStatus::Passed,
        output: combined_output,
        duration_ms: start.elapsed().as_millis() as u64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_worktree_with_config(commands: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        let config = format!(
            "[verification]\ncommands = [{}]\ntimeout_seconds = 10\n",
            commands
                .iter()
                .map(|c| format!("\"{}\"", c))
                .collect::<Vec<_>>()
                .join(", ")
        );
        fs::write(swx_dir.join("verification.toml"), config).unwrap();
        dir
    }

    #[tokio::test]
    async fn verification_all_pass() {
        let dir = temp_worktree_with_config(&["echo ok", "echo done"]);
        let config = load_config(dir.path()).unwrap();
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Passed);
        assert!(result.output.contains("ok"));
    }

    #[tokio::test]
    async fn verification_partial_failure() {
        let dir = temp_worktree_with_config(&["echo first", "false", "echo should_not_run"]);
        let config = load_config(dir.path()).unwrap();
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Failed);
        assert!(result.output.contains("first"));
        assert!(result.output.contains("FAILED"));
        assert!(!result.output.contains("should_not_run"));
    }

    #[tokio::test]
    async fn verification_timeout() {
        let dir = temp_worktree_with_config(&["sleep 30"]);
        let mut config = load_config(dir.path()).unwrap();
        config.timeout_seconds = 1;
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Failed);
        assert!(result.output.contains("TIMEOUT"));
    }

    #[test]
    fn load_config_missing() {
        let dir = tempfile::tempdir().unwrap();
        assert!(load_config(dir.path()).is_none());
    }
}
```

- [ ] **Step 3: Add verification module to lib.rs**

Add to `crates/swx-sandbox/src/lib.rs`:
```rust
pub mod verification;
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-sandbox`
Expected: 9 tests pass (5 existing + 4 new verification)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-sandbox/
git commit -m "feat(sandbox): add verification runner with config and timeout support"
```

---

## Chunk 4: GateKeeper + Conductor Refactor

### Task 6: GateKeeper Service

**Files:**
- Create: `crates/swx-actors/src/gatekeeper.rs`
- Modify: `crates/swx-actors/src/lib.rs`

- [ ] **Step 1: Create gatekeeper.rs**

`crates/swx-actors/src/gatekeeper.rs`:
```rust
use std::path::Path;
use std::sync::Arc;

use swx_core::gate::{GateId, GateResult, GateStatus};
use swx_core::task::{Task, TaskState};
use swx_sandbox::verification;
use swx_store::db::Store;
use tokio::sync::Mutex;
use tracing::{info, warn, error};

/// Shared store type used throughout the daemon.
pub type SharedStore = Arc<Mutex<Store>>;

/// GateKeeper evaluates gate conditions and persists results.
/// Not an actor — owned by the Conductor, called synchronously.
pub struct GateKeeper {
    store: SharedStore,
}

impl GateKeeper {
    pub fn new(store: SharedStore) -> Self {
        Self { store }
    }

    /// Check Gate 3: Implementation Complete.
    ///
    /// Conditions:
    /// - Verification stack passes (or skipped if no config)
    /// - Task has at least one artifact in outputs
    pub async fn check_gate3(
        &self,
        task: &Task,
        worktree_path: &Path,
    ) -> GateResult {
        info!(task = %task.id, "checking gate 3: implementation complete");

        // Check artifacts
        if task.outputs.is_empty() {
            let result = GateResult::new(
                GateId::Gate3Implementation,
                task.id,
                GateStatus::Failed,
                "no artifacts in task outputs".into(),
            );
            self.record(&result).await;
            return result;
        }

        // Run verification
        let config = verification::load_config(worktree_path);
        let (status, output) = match config {
            Some(cfg) => {
                let vr = verification::run_verification(worktree_path, &cfg).await;
                (vr.status, vr.output)
            }
            None => {
                warn!(task = %task.id, "no verification config found, skipping");
                (GateStatus::Skipped, "no .swx/verification.toml found".into())
            }
        };

        // Skipped verification still passes the gate (with warning)
        let gate_status = match status {
            GateStatus::Passed | GateStatus::Skipped => GateStatus::Passed,
            GateStatus::Failed => GateStatus::Failed,
        };

        let result = GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            gate_status,
            output,
        );
        self.record(&result).await;
        result
    }

    /// Check Gate 5: Merge Ready.
    ///
    /// Conditions:
    /// - Gate 3 passed for this task
    /// - Task is in InReview state
    /// - Task is not in ArbiterHold
    pub async fn check_gate5(&self, task: &Task) -> GateResult {
        info!(task = %task.id, "checking gate 5: merge ready");

        // Check Gate 3 passed
        let gate3_passed = {
            let store = self.store.lock().await;
            store
                .get_latest_gate_result(&task.id, GateId::Gate3Implementation)
                .ok()
                .flatten()
                .map(|r| r.passed())
                .unwrap_or(false)
        };

        if !gate3_passed {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                "gate 3 has not passed".into(),
            );
            self.record(&result).await;
            return result;
        }

        // Check task state
        if !matches!(task.state, TaskState::InReview) {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                format!("task state is {:?}, expected InReview", task.state),
            );
            self.record(&result).await;
            return result;
        }

        // Check not ArbiterHold
        if matches!(task.state, TaskState::ArbiterHold { .. }) {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                "task is in arbiter hold".into(),
            );
            self.record(&result).await;
            return result;
        }

        let result = GateResult::new(
            GateId::Gate5MergeReady,
            task.id,
            GateStatus::Passed,
            "all conditions met".into(),
        );
        self.record(&result).await;
        result
    }

    /// Persist a gate result. Logs errors but does not fail.
    async fn record(&self, result: &GateResult) {
        let store = self.store.lock().await;
        if let Err(e) = store.insert_gate_result(result) {
            error!(
                gate = %result.gate,
                task = %result.task_id,
                error = %e,
                "failed to persist gate result"
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::id::ProjectId;
    use swx_core::task::Task;
    use std::fs;

    fn test_store() -> SharedStore {
        Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
    }

    async fn insert_test_task(store: &SharedStore) -> Task {
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/main.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("abc123".into()),
            description: "main file".into(),
        });
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
        drop(s);
        task
    }

    #[tokio::test]
    async fn gate3_passes_with_artifacts_and_verification() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Create a temp worktree with verification config
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate3_fails_no_artifacts() {
        let store = test_store();
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        // No artifacts
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
        drop(s);

        let gk = GateKeeper::new(store);
        let dir = tempfile::tempdir().unwrap();
        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("no artifacts"));
    }

    #[tokio::test]
    async fn gate3_fails_verification() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"false\"]\n",
        )
        .unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
    }

    #[tokio::test]
    async fn gate5_passes_when_gate3_passed_and_in_review() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Insert a passing gate3 result
        let g3 = GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            GateStatus::Passed,
            "ok".into(),
        );
        {
            let s = store.lock().await;
            s.insert_gate_result(&g3).unwrap();
        }

        // Transition task to InReview
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        let result = gk.check_gate5(&task).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate5_fails_without_gate3() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        let result = gk.check_gate5(&task).await;
        assert!(!result.passed());
        assert!(result.output.contains("gate 3 has not passed"));
    }
}
```

- [ ] **Step 2: Add tempfile to swx-actors dev-deps**

Add to `crates/swx-actors/Cargo.toml`:
```toml
[dev-dependencies]
tempfile = "3"
```

- [ ] **Step 3: Add gatekeeper module to lib.rs**

Add to `crates/swx-actors/src/lib.rs`:
```rust
pub mod gatekeeper;
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors -- gatekeeper`
Expected: 5 tests pass

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/
git commit -m "feat(actors): add GateKeeper service with gate3 and gate5 checks"
```

---

### Task 7: Conductor Pipeline Refactor

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Rewrite conductor.rs with Store-backed state and gate-aware pipeline**

Replace the entire contents of `crates/swx-actors/src/conductor.rs` with:

```rust
use std::collections::HashMap;
use std::path::PathBuf;

use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn, error};

use crate::actor::ActorHandle;
use crate::gatekeeper::{GateKeeper, SharedStore};

/// The Conductor orchestrates task routing, gate enforcement, and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, ActorHandle>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    store: SharedStore,
    gatekeeper: GateKeeper,
    /// Map of task_id → worktree path for gate checks.
    worktree_paths: HashMap<TaskId, PathBuf>,
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
        store: SharedStore,
    ) -> Self {
        let gatekeeper = GateKeeper::new(store.clone());
        Self {
            agents: HashMap::new(),
            inbox,
            event_tx,
            store,
            gatekeeper,
            worktree_paths: HashMap::new(),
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

    /// Run the conductor's message routing loop.
    pub async fn run(&mut self) {
        info!("conductor started");

        while let Some(msg) = self.inbox.recv().await {
            // Broadcast all messages to event bus
            let _ = self.event_tx.send(msg.clone());

            match msg.kind {
                MessageKind::ArbiterCommand => {
                    self.handle_arbiter_command(&msg).await;
                }
                MessageKind::Handoff => {
                    self.handle_handoff(&msg).await;
                }
                MessageKind::Feedback => {
                    info!(from = %msg.from, task = %msg.task_ref, "feedback received");
                }
                MessageKind::TaskAssign => {
                    self.route_to_agent(&msg).await;
                }
                MessageKind::Status => {
                    // Status messages are broadcast-only
                }
                MessageKind::Escalation => {
                    warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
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

    /// Handle a handoff: copy artifacts, run gate 3, advance task.
    async fn handle_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(from = %msg.from, task = %task_id, "handoff received");

        // Load task from store
        let mut task = {
            let store = self.store.lock().await;
            match store.get_task(&task_id) {
                Ok(t) => t,
                Err(e) => {
                    error!(task = %task_id, error = %e, "failed to load task for handoff");
                    return;
                }
            }
        };

        // Copy artifacts from handoff into task.outputs
        if let MessagePayload::Handoff(ref handoff) = msg.payload {
            task.outputs = handoff.artifacts.clone();
        }

        // Advance through pipeline
        self.advance_task(&mut task, msg).await;
    }

    /// Central pipeline advancement logic.
    async fn advance_task(&mut self, task: &mut Task, handoff_msg: &Message) {
        // Gate 3: Implementation Complete
        let worktree = self.worktree_paths.get(&task.id).cloned();
        let worktree_path = worktree.unwrap_or_else(|| PathBuf::from("."));

        let gate3_result = self.gatekeeper.check_gate3(task, &worktree_path).await;

        if !gate3_result.passed() {
            info!(task = %task.id, "gate 3 failed, sending feedback to agent");

            // Send status message to originating agent with failure details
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

            // Update task in store (keep InProgress)
            self.update_task_in_store(task).await;
            return;
        }

        // Gate 3 passed → advance to InReview
        info!(task = %task.id, "gate 3 passed, advancing to InReview");
        let _ = task.transition(TaskState::InReview);
        self.update_task_in_store(task).await;

        // Gate 5: Merge Ready
        let gate5_result = self.gatekeeper.check_gate5(task).await;

        if !gate5_result.passed() {
            info!(task = %task.id, output = %gate5_result.output, "gate 5 failed");
            return;
        }

        // Gate 5 passed → advance to Approved → Merged
        info!(task = %task.id, "gate 5 passed, advancing to Approved");
        let _ = task.transition(TaskState::Approved);
        self.update_task_in_store(task).await;

        info!(task = %task.id, "advancing to Merged (git merge deferred)");
        let _ = task.transition(TaskState::Merged);
        self.update_task_in_store(task).await;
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
        let store = self.store.lock().await;
        store.get_task(id).ok()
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
    use swx_core::id::ProjectId;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;

    fn test_store() -> SharedStore {
        Arc::new(tokio::sync::Mutex::new(
            swx_store::db::Store::open_in_memory().unwrap(),
        ))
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
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(inbox_rx, event_tx, store.clone());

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
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-actors`
Expected: All tests pass (mailbox: 1, conductor: 1, backend: 1, gatekeeper: 5 = 8 total)

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(actors): refactor Conductor with Store-backed state and gate pipeline"
```

---

## Chunk 5: Daemon Rewire + CLI

### Task 8: Rewire Daemon with SharedStore

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Rewrite main.rs to use SharedStore**

Replace the entire contents of `crates/swxd/src/main.rs` with:

```rust
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::db::Store;
use tokio::sync::{broadcast, mpsc, Mutex};
use tonic::{transport::Server, Request, Response, Status};
use tracing::info;

pub mod pb {
    tonic::include_proto!("swx");
}

use pb::swarm_x_server::{SwarmX, SwarmXServer};

struct SwxService {
    conductor_tx: mpsc::Sender<Message>,
    event_rx: broadcast::Sender<Message>,
    store: SharedStore,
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

        // Write task to store
        {
            let store = self.store.lock().await;
            store.insert_task(&task)
                .map_err(|e| Status::internal(format!("store error: {}", e)))?;
        }

        // Send TaskAssign to conductor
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

        let store = self.store.lock().await;
        let task = store.get_task(&task_id)
            .map_err(|_| Status::not_found("task not found"))?;

        Ok(Response::new(task_to_proto(&task)))
    }

    type ListTasksStream = tokio_stream::wrappers::ReceiverStream<Result<pb::TaskResponse, Status>>;

    async fn list_tasks(
        &self,
        _request: Request<pb::ListTasksRequest>,
    ) -> Result<Response<Self::ListTasksStream>, Status> {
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
            active_agents: 1,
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

    // Open store
    let store_path = swx_core::config::dirs().join("swx.db");
    std::fs::create_dir_all(store_path.parent().unwrap())?;
    let store = Store::open(&store_path)?;
    let shared_store: SharedStore = Arc::new(Mutex::new(store));
    info!(path = %store_path.display(), "store opened");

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

    // Create conductor with store
    let mut conductor = Conductor::new(conductor_rx, event_tx.clone(), shared_store.clone());

    // Spawn BackendAgent
    let backend = BackendAgent::new(gateway.clone());
    let backend_handle = mailbox::spawn(Box::new(backend), outbox_tx.clone());
    conductor.register_agent(backend_handle);

    tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor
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

- [ ] **Step 2: Build the daemon**

Run: `cargo build -p swxd`
Expected: Compiles successfully

- [ ] **Step 3: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(daemon): rewire swxd with SharedStore, remove SharedTasks"
```

---

### Task 9: Add Gate Status CLI Command

**Files:**
- Create: `crates/swx/src/commands/gate.rs`
- Modify: `crates/swx/src/commands/mod.rs`
- Modify: `crates/swx/src/main.rs`
- Modify: `proto/swx.proto`
- Modify: `crates/swx/build.rs` (if needed)
- Modify: `crates/swxd/src/main.rs` (add GetGateStatus RPC impl)

- [ ] **Step 1: Add GetGateStatus RPC to proto**

Add to `proto/swx.proto` inside the `service SwarmX` block:
```protobuf
  rpc GetGateStatus(GetGateStatusRequest) returns (GateStatusResponse);
```

Add the message types:
```protobuf
message GetGateStatusRequest {
  string task_id = 1;
}

message GateStatusEntry {
  string gate = 1;
  string status = 2;
  string output = 3;
  string checked_at = 4;
}

message GateStatusResponse {
  string task_id = 1;
  repeated GateStatusEntry gates = 2;
}
```

- [ ] **Step 2: Implement GetGateStatus in swxd**

Add to the `SwarmX` impl in `crates/swxd/src/main.rs`:

```rust
    async fn get_gate_status(
        &self,
        request: Request<pb::GetGateStatusRequest>,
    ) -> Result<Response<pb::GateStatusResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let store = self.store.lock().await;
        let results = store.get_gate_results_for_task(&task_id)
            .map_err(|e| Status::internal(format!("store error: {}", e)))?;

        let gates = results.into_iter().map(|r| pb::GateStatusEntry {
            gate: r.gate.to_string(),
            status: r.status.to_string(),
            output: r.output,
            checked_at: r.checked_at.to_rfc3339(),
        }).collect();

        Ok(Response::new(pb::GateStatusResponse {
            task_id: req.task_id,
            gates,
        }))
    }
```

- [ ] **Step 3: Create gate.rs CLI command**

`crates/swx/src/commands/gate.rs`:
```rust
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::GetGateStatusRequest;

pub async fn status(task_id: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.get_gate_status(GetGateStatusRequest {
        task_id: task_id.to_string(),
    }).await?.into_inner();

    println!("Gate Status for Task: {}", resp.task_id);
    if resp.gates.is_empty() {
        println!("  No gate checks recorded yet.");
    } else {
        for entry in &resp.gates {
            let icon = match entry.status.as_str() {
                "passed" => "PASS",
                "failed" => "FAIL",
                "skipped" => "SKIP",
                _ => "????",
            };
            println!("  [{}] {} ({})", icon, entry.gate, entry.checked_at);
            if entry.status == "failed" && !entry.output.is_empty() {
                // Show first 3 lines of failure output
                for line in entry.output.lines().take(3) {
                    println!("        {}", line);
                }
            }
        }
    }

    Ok(())
}
```

- [ ] **Step 4: Add gate module and Gate subcommand**

Add to `crates/swx/src/commands/mod.rs`:
```rust
pub mod gate;
```

Add to the `Commands` enum in `crates/swx/src/main.rs`:
```rust
    /// Check gate status for a task
    Gate {
        #[command(subcommand)]
        action: GateAction,
    },
```

Add `GateAction` enum:
```rust
#[derive(Subcommand)]
enum GateAction {
    /// Show gate check results for a task
    Status {
        /// Task ID
        task_id: String,
    },
}
```

Add to the `match cli.command` block:
```rust
        Commands::Gate { action } => match action {
            GateAction::Status { task_id } => {
                commands::gate::status(&task_id).await?;
            }
        },
```

- [ ] **Step 5: Build both binaries**

Run: `cargo build -p swxd -p swx`
Expected: Both compile

- [ ] **Step 6: Commit**

```bash
git add proto/ crates/swxd/ crates/swx/
git commit -m "feat(cli): add gate status command with gRPC endpoint"
```

---

## Chunk 6: Integration Test + Final Verification

### Task 10: Pipeline Integration Test

**Files:**
- Modify: `crates/swx-actors/tests/e2e_task.rs`

- [ ] **Step 1: Add pipeline gate test to e2e_task.rs**

Add a second test to `crates/swx-actors/tests/e2e_task.rs`:

```rust
#[tokio::test]
async fn task_pipeline_with_gates() {
    use std::fs;

    // Setup mock LLM with cycling
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider("mock", Arc::new(MockProvider::new(vec![
        MockResponse::text("Implemented the feature."),
    ]).with_cycling(true)));
    let gateway = Arc::new(gateway);

    // Setup store
    let store: swx_actors::gatekeeper::SharedStore =
        Arc::new(tokio::sync::Mutex::new(swx_store::db::Store::open_in_memory().unwrap()));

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

    // Create conductor with store
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone());

    // Register worktree path for the task we'll create
    let task = Task::new(
        "Test gates".into(),
        "Test gate pipeline".into(),
        ProjectId::new(),
    );
    let task_id = task.id;
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    // Insert task into store
    {
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
    }

    // Spawn BackendAgent
    let backend = BackendAgent::new(gateway);
    let agent_handle = mailbox::spawn(Box::new(backend), outbox_tx);
    conductor.register_agent(agent_handle);

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Implement rate limiting".into(),
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for task to reach Merged state
    let mut reached_merged = false;
    let timeout = tokio::time::sleep(Duration::from_secs(10));
    tokio::pin!(timeout);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if msg.task_ref == task_id {
                        // Check store for task state
                        let s = store.lock().await;
                        if let Ok(t) = s.get_task(&task_id) {
                            if matches!(t.state, swx_core::task::TaskState::Merged) {
                                reached_merged = true;
                                break;
                            }
                        }
                    }
                }
            }
            _ = &mut timeout => {
                break;
            }
        }
    }

    assert!(reached_merged, "expected task to reach Merged state via gate pipeline");

    // Verify gate results in store
    let s = store.lock().await;
    let gate_results = s.get_gate_results_for_task(&task_id).unwrap();
    assert!(gate_results.iter().any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && r.passed()));
    assert!(gate_results.iter().any(|r| r.gate == swx_core::gate::GateId::Gate5MergeReady && r.passed()));

    // Cleanup
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
```

Also add necessary imports at the top of the file:
```rust
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_store::db::Store;
use tokio::sync::Mutex;
```

And add `tempfile = "3"` to swx-actors dev-dependencies if not already present.

- [ ] **Step 2: Run integration test**

Run: `cargo test -p swx-actors --test e2e_task`
Expected: 2 tests pass (original + pipeline with gates)

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/
git commit -m "test: add pipeline integration test with gate enforcement"
```

---

### Task 11: Full Workspace Verification

- [ ] **Step 1: Run full workspace build**

Run: `cargo build --workspace`
Expected: All crates compile

- [ ] **Step 2: Run full test suite**

Run: `cargo test --workspace`
Expected: All tests pass (~60+ tests across all crates)

- [ ] **Step 3: Update CLAUDE.md**

Add to the "Run integration tests" section in `CLAUDE.md`:
```
cargo test -p swx-actors --test e2e_task    # includes gate pipeline test
```

Add to the CLI section:
```
cargo run -p swx -- gate status <task-id>
```

- [ ] **Step 4: Final commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md with gate status command and test info"
```

---

## Summary

Plan 2A produces:

| Component | Deliverable |
|-----------|------------|
| `swx-core/gate.rs` | GateId, GateStatus, GateResult types |
| `swx-store/gate_results.rs` | Gate result persistence (insert, query, latest) |
| `swx-sandbox/verification.rs` | Verification runner with TOML config, shell execution, timeouts |
| `swx-actors/gatekeeper.rs` | GateKeeper service (gate3 + gate5 checks) |
| `swx-actors/conductor.rs` | Refactored: Store-backed, gate-aware pipeline |
| `swxd/main.rs` | SharedStore wiring, GetGateStatus RPC |
| `swx/commands/gate.rs` | `swx gate status` CLI command |
| Plan 1 fixes | AgentId::Display, Config defaults, MockProvider cycling, clippy |

**Total: ~11 tasks, ~45 steps, ~25 new tests, 1 integration test**
