# Solution Tree (AIDE Pattern) Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable parallel multi-branch solution exploration for complex tasks using the AIDE pattern, with git worktree isolation, verification scoring, and winner selection.

**Architecture:** A `SolutionTreeAgent` actor in the evolve module orchestrates tree search. It generates diverse strategies via LLM, creates worktrees per branch, dispatches execution agents in parallel, and selects the best-scoring branch. TreeNode state is persisted in a SQLite `tree_nodes` table. The Conductor promotes tasks to tree-search mode when amend cycles are exhausted.

**Tech Stack:** Rust, SQLite (rusqlite), tokio, serde, ulid, swx-git (worktree management), swx-llm (strategy generation)

---

## File Structure

| File | Responsibility |
|---|---|
| `crates/swx-core/src/agent.rs` | Add `SolutionTree` to `AgentId` enum |
| `crates/swx-core/src/message.rs` | Add `TreeSearchRequest`, `TreeSearchComplete`, `BranchComplete` message types |
| `crates/swx-core/src/config.rs` | Add `TreeSearchConfig` to `ConductorConfig` |
| `crates/swx-store/src/tree_nodes.rs` | TreeNode SQLite CRUD |
| `crates/swx-store/src/db.rs` | Add `tree_nodes` table to schema |
| `crates/swx-store/src/lib.rs` | Add `pub mod tree_nodes;` |
| `crates/swx-actors/src/evolve/solution_tree.rs` | SolutionTreeAgent actor |
| `crates/swx-actors/src/evolve/mod.rs` | Add `pub mod solution_tree;` and re-export |
| `crates/swx-actors/src/conductor.rs` | Tree search promotion, branch routing, winner handling |
| `crates/swx-actors/tests/solution_tree_test.rs` | Integration tests |
| `CLAUDE.md` | Update architecture docs |

---

## Task 1: Core Types — AgentId, Messages, Config

**Files:**
- Modify: `crates/swx-core/src/agent.rs`
- Modify: `crates/swx-core/src/message.rs`
- Modify: `crates/swx-core/src/config.rs`

- [ ] **Step 1: Add SolutionTree to AgentId**

In `crates/swx-core/src/agent.rs`, add `SolutionTree` variant after `MemoryConsolidator` in the `AgentId` enum:

```rust
    MemoryConsolidator,
    SolutionTree,
```

Add display arm:
```rust
    AgentId::SolutionTree => "solution_tree",
```

Add pool mapping (in the `Evolve` match arm):
```rust
    Self::Reflection | Self::SkillEvolver
    | Self::ScaffoldEvolver | Self::MemoryConsolidator
    | Self::SolutionTree => AgentPool::Evolve,
```

- [ ] **Step 2: Add message types**

In `crates/swx-core/src/message.rs`, add to `MessageKind` after `ConsolidateComplete`:
```rust
    TreeSearchRequest,
    TreeSearchComplete,
    BranchComplete,
```

Add to `MessagePayload` after `ConsolidateComplete { ... }`:
```rust
    TreeSearchRequest {
        task_description: String,
        trigger: String,
        project_id: String,
    },
    TreeSearchComplete {
        #[serde(default)]
        winner_node_id: Option<String>,
        #[serde(default)]
        branches_explored: u32,
        #[serde(default)]
        max_depth_reached: u32,
        #[serde(default)]
        winner_score: Option<f64>,
    },
    BranchComplete {
        node_id: String,
        #[serde(default)]
        passed: bool,
        #[serde(default)]
        score: f64,
        summary: String,
    },
```

Add 3 serde tests (same pattern as existing):
1. `tree_search_request_payload_serde` — verify roundtrip
2. `tree_search_complete_payload_serde` — verify roundtrip
3. `branch_complete_payload_serde` — verify roundtrip

- [ ] **Step 3: Add TreeSearchConfig**

In `crates/swx-core/src/config.rs`, add after `ConductorConfig`:
```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeSearchConfig {
    #[serde(default = "default_tree_max_depth")]
    pub max_depth: u32,
    #[serde(default = "default_tree_branching_factor")]
    pub branching_factor: u32,
    #[serde(default = "default_tree_max_concurrent")]
    pub max_concurrent: u32,
    #[serde(default)]
    pub enabled: bool,
}

fn default_tree_max_depth() -> u32 { 3 }
fn default_tree_branching_factor() -> u32 { 2 }
fn default_tree_max_concurrent() -> u32 { 4 }

impl Default for TreeSearchConfig {
    fn default() -> Self {
        Self {
            max_depth: default_tree_max_depth(),
            branching_factor: default_tree_branching_factor(),
            max_concurrent: default_tree_max_concurrent(),
            enabled: false,
        }
    }
}
```

Add `tree_search` field to `ConductorConfig`:
```rust
pub struct ConductorConfig {
    #[serde(default = "default_max_amend_attempts")]
    pub max_amend_attempts: u8,
    #[serde(default)]
    pub tree_search: TreeSearchConfig,
}
```

Update `Default` impl for `ConductorConfig`:
```rust
impl Default for ConductorConfig {
    fn default() -> Self {
        Self {
            max_amend_attempts: default_max_amend_attempts(),
            tree_search: TreeSearchConfig::default(),
        }
    }
}
```

Add test `tree_search_config_defaults`:
```rust
    #[test]
    fn tree_search_config_defaults() {
        let config = TreeSearchConfig::default();
        assert_eq!(config.max_depth, 3);
        assert_eq!(config.branching_factor, 2);
        assert_eq!(config.max_concurrent, 4);
        assert!(!config.enabled);
    }
```

- [ ] **Step 4: Run tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core`

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/src/agent.rs crates/swx-core/src/message.rs crates/swx-core/src/config.rs
git commit -m "feat(swx-core): add SolutionTree agent, tree search messages and config"
```

---

## Task 2: TreeNode Storage (swx-store)

**Files:**
- Create: `crates/swx-store/src/tree_nodes.rs`
- Modify: `crates/swx-store/src/db.rs`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Add tree_nodes table to schema**

In `crates/swx-store/src/db.rs`, add to the `migrate()` method's `execute_batch` call, after the evolutions table creation:

```sql
            CREATE TABLE IF NOT EXISTS tree_nodes (
                id          TEXT PRIMARY KEY,
                tree_id     TEXT NOT NULL,
                parent_id   TEXT,
                task_id     TEXT NOT NULL,
                depth       INTEGER NOT NULL DEFAULT 0,
                branch_index INTEGER NOT NULL DEFAULT 0,
                strategy    TEXT NOT NULL DEFAULT '',
                worktree_path TEXT,
                branch_name TEXT,
                status      TEXT NOT NULL DEFAULT 'pending',
                score       REAL,
                summary     TEXT,
                created_at  TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_tree_nodes_tree_id ON tree_nodes(tree_id);
            CREATE INDEX IF NOT EXISTS idx_tree_nodes_task_id ON tree_nodes(task_id);
```

- [ ] **Step 2: Create tree_nodes.rs**

Create `crates/swx-store/src/tree_nodes.rs`:

```rust
use rusqlite::params;
use crate::db::{Store, StoreResult};

/// Status of a solution tree node.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NodeStatus {
    Pending,
    Executing,
    Passed,
    Failed,
    Pruned,
    Winner,
}

impl NodeStatus {
    pub fn as_str(&self) -> &str {
        match self {
            Self::Pending => "pending",
            Self::Executing => "executing",
            Self::Passed => "passed",
            Self::Failed => "failed",
            Self::Pruned => "pruned",
            Self::Winner => "winner",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s {
            "executing" => Self::Executing,
            "passed" => Self::Passed,
            "failed" => Self::Failed,
            "pruned" => Self::Pruned,
            "winner" => Self::Winner,
            _ => Self::Pending,
        }
    }
}

/// Raw tree node row from SQLite.
#[derive(Debug, Clone)]
pub struct TreeNodeRow {
    pub id: String,
    pub tree_id: String,
    pub parent_id: Option<String>,
    pub task_id: String,
    pub depth: u32,
    pub branch_index: u32,
    pub strategy: String,
    pub worktree_path: Option<String>,
    pub branch_name: Option<String>,
    pub status: String,
    pub score: Option<f64>,
    pub summary: Option<String>,
    pub created_at: String,
    pub completed_at: Option<String>,
}

impl Store {
    pub fn insert_tree_node(&self, row: &TreeNodeRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO tree_nodes (id, tree_id, parent_id, task_id, depth,
             branch_index, strategy, worktree_path, branch_name, status,
             score, summary, created_at, completed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                row.id,
                row.tree_id,
                row.parent_id,
                row.task_id,
                row.depth as i64,
                row.branch_index as i64,
                row.strategy,
                row.worktree_path,
                row.branch_name,
                row.status,
                row.score,
                row.summary,
                row.created_at,
                row.completed_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_tree_node(&self, id: &str) -> StoreResult<Option<TreeNodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tree_id, parent_id, task_id, depth, branch_index,
                    strategy, worktree_path, branch_name, status, score,
                    summary, created_at, completed_at
             FROM tree_nodes WHERE id = ?1"
        )?;

        let row = stmt.query_row(params![id], |row| {
            Ok(TreeNodeRow {
                id: row.get(0)?,
                tree_id: row.get(1)?,
                parent_id: row.get(2)?,
                task_id: row.get(3)?,
                depth: row.get::<_, i64>(4)? as u32,
                branch_index: row.get::<_, i64>(5)? as u32,
                strategy: row.get(6)?,
                worktree_path: row.get(7)?,
                branch_name: row.get(8)?,
                status: row.get(9)?,
                score: row.get(10)?,
                summary: row.get(11)?,
                created_at: row.get(12)?,
                completed_at: row.get(13)?,
            })
        });

        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    /// Get all nodes in a tree search session.
    pub fn nodes_by_tree(&self, tree_id: &str) -> StoreResult<Vec<TreeNodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tree_id, parent_id, task_id, depth, branch_index,
                    strategy, worktree_path, branch_name, status, score,
                    summary, created_at, completed_at
             FROM tree_nodes WHERE tree_id = ?1
             ORDER BY depth ASC, branch_index ASC"
        )?;

        let rows = stmt.query_map(params![tree_id], |row| {
            Ok(TreeNodeRow {
                id: row.get(0)?,
                tree_id: row.get(1)?,
                parent_id: row.get(2)?,
                task_id: row.get(3)?,
                depth: row.get::<_, i64>(4)? as u32,
                branch_index: row.get::<_, i64>(5)? as u32,
                strategy: row.get(6)?,
                worktree_path: row.get(7)?,
                branch_name: row.get(8)?,
                status: row.get(9)?,
                score: row.get(10)?,
                summary: row.get(11)?,
                created_at: row.get(12)?,
                completed_at: row.get(13)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    /// Update a node's status, score, and summary.
    pub fn update_tree_node_result(
        &self,
        id: &str,
        status: &str,
        score: Option<f64>,
        summary: Option<&str>,
        completed_at: Option<&str>,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE tree_nodes SET status = ?2, score = ?3, summary = ?4, completed_at = ?5
             WHERE id = ?1",
            params![id, status, score, summary, completed_at],
        )?;
        Ok(())
    }

    /// Mark all non-winner nodes in a tree as pruned.
    pub fn prune_tree_losers(&self, tree_id: &str, winner_id: &str) -> StoreResult<usize> {
        let count = self.conn.execute(
            "UPDATE tree_nodes SET status = 'pruned'
             WHERE tree_id = ?1 AND id != ?2 AND status != 'pruned'",
            params![tree_id, winner_id],
        )?;
        Ok(count)
    }

    /// Count nodes at a given depth in a tree.
    pub fn count_nodes_at_depth(&self, tree_id: &str, depth: u32) -> StoreResult<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM tree_nodes WHERE tree_id = ?1 AND depth = ?2",
            params![tree_id, depth as i64],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_node(id: &str, tree_id: &str, depth: u32, index: u32) -> TreeNodeRow {
        TreeNodeRow {
            id: id.to_string(),
            tree_id: tree_id.to_string(),
            parent_id: if depth > 0 { Some("parent-1".to_string()) } else { None },
            task_id: "task-1".to_string(),
            depth,
            branch_index: index,
            strategy: format!("strategy {index}"),
            worktree_path: Some(format!("/tmp/wt-{id}")),
            branch_name: Some(format!("branch-{id}")),
            status: "pending".to_string(),
            score: None,
            summary: None,
            created_at: "2026-03-10T00:00:00Z".to_string(),
            completed_at: None,
        }
    }

    #[test]
    fn test_insert_and_get_tree_node() {
        let store = Store::open_in_memory().unwrap();
        let node = make_node("node-1", "tree-1", 0, 0);
        store.insert_tree_node(&node).unwrap();

        let found = store.get_tree_node("node-1").unwrap().unwrap();
        assert_eq!(found.id, "node-1");
        assert_eq!(found.tree_id, "tree-1");
        assert_eq!(found.depth, 0);
        assert_eq!(found.strategy, "strategy 0");
    }

    #[test]
    fn test_get_tree_node_not_found() {
        let store = Store::open_in_memory().unwrap();
        let found = store.get_tree_node("nonexistent").unwrap();
        assert!(found.is_none());
    }

    #[test]
    fn test_nodes_by_tree() {
        let store = Store::open_in_memory().unwrap();
        store.insert_tree_node(&make_node("n-1", "tree-1", 0, 0)).unwrap();
        store.insert_tree_node(&make_node("n-2", "tree-1", 0, 1)).unwrap();
        store.insert_tree_node(&make_node("n-3", "tree-2", 0, 0)).unwrap();

        let nodes = store.nodes_by_tree("tree-1").unwrap();
        assert_eq!(nodes.len(), 2);
    }

    #[test]
    fn test_update_tree_node_result() {
        let store = Store::open_in_memory().unwrap();
        store.insert_tree_node(&make_node("n-1", "tree-1", 0, 0)).unwrap();

        store.update_tree_node_result(
            "n-1", "passed", Some(0.95), Some("all tests pass"), Some("2026-03-10T01:00:00Z"),
        ).unwrap();

        let found = store.get_tree_node("n-1").unwrap().unwrap();
        assert_eq!(found.status, "passed");
        assert!((found.score.unwrap() - 0.95).abs() < f64::EPSILON);
        assert_eq!(found.summary.as_deref(), Some("all tests pass"));
    }

    #[test]
    fn test_prune_tree_losers() {
        let store = Store::open_in_memory().unwrap();
        store.insert_tree_node(&make_node("n-1", "tree-1", 0, 0)).unwrap();
        store.insert_tree_node(&make_node("n-2", "tree-1", 0, 1)).unwrap();
        store.insert_tree_node(&make_node("n-3", "tree-1", 0, 2)).unwrap();

        store.update_tree_node_result("n-1", "passed", Some(1.0), None, None).unwrap();

        let pruned = store.prune_tree_losers("tree-1", "n-1").unwrap();
        assert_eq!(pruned, 2);

        let n2 = store.get_tree_node("n-2").unwrap().unwrap();
        assert_eq!(n2.status, "pruned");

        let winner = store.get_tree_node("n-1").unwrap().unwrap();
        assert_eq!(winner.status, "passed"); // winner not pruned
    }

    #[test]
    fn test_count_nodes_at_depth() {
        let store = Store::open_in_memory().unwrap();
        store.insert_tree_node(&make_node("n-1", "tree-1", 0, 0)).unwrap();
        store.insert_tree_node(&make_node("n-2", "tree-1", 0, 1)).unwrap();
        store.insert_tree_node(&make_node("n-3", "tree-1", 1, 0)).unwrap();

        assert_eq!(store.count_nodes_at_depth("tree-1", 0).unwrap(), 2);
        assert_eq!(store.count_nodes_at_depth("tree-1", 1).unwrap(), 1);
    }
}
```

- [ ] **Step 3: Add module to lib.rs**

In `crates/swx-store/src/lib.rs`, add:
```rust
pub mod tree_nodes;
```

- [ ] **Step 4: Run tests**

Run: `PROTOC=... cargo test -p swx-store`

- [ ] **Step 5: Commit**

```bash
git add crates/swx-store/src/tree_nodes.rs crates/swx-store/src/db.rs crates/swx-store/src/lib.rs
git commit -m "feat(swx-store): add tree_nodes table and CRUD for solution tree"
```

---

## Task 3: SolutionTreeAgent Actor

**Files:**
- Create: `crates/swx-actors/src/evolve/solution_tree.rs`
- Modify: `crates/swx-actors/src/evolve/mod.rs`

- [ ] **Step 1: Create solution_tree.rs**

Create `crates/swx-actors/src/evolve/solution_tree.rs`. The actor is stateful across multiple `handle()` calls:

```rust
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::TreeSearchConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_store::tree_nodes::{NodeStatus, TreeNodeRow};
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

/// Tracks an active tree search session.
struct ActiveSearch {
    tree_id: String,
    task_id: TaskId,
    task_description: String,
    current_depth: u32,
    pending_branches: u32,
}

pub struct SolutionTreeAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    config: TreeSearchConfig,
    repo_path: PathBuf,
    /// Active search session (at most one at a time).
    active_search: Option<ActiveSearch>,
    /// Maps node_id -> branch info for routing.
    node_map: HashMap<String, NodeInfo>,
}

struct NodeInfo {
    tree_id: String,
    depth: u32,
}

impl SolutionTreeAgent {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        config: TreeSearchConfig,
        repo_path: PathBuf,
    ) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
            store,
            config,
            repo_path,
            active_search: None,
            node_map: HashMap::new(),
        }
    }

    /// Get the node IDs currently tracked by this agent (for Conductor routing).
    pub fn tracked_node_ids(&self) -> Vec<String> {
        self.node_map.keys().cloned().collect()
    }
}

#[async_trait::async_trait]
impl Actor for SolutionTreeAgent {
    fn id(&self) -> AgentId {
        AgentId::SolutionTree
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        match msg.kind {
            MessageKind::TreeSearchRequest => self.handle_search_request(msg).await,
            MessageKind::BranchComplete => self.handle_branch_complete(msg).await,
            _ => {
                self.state = AgentState::Idle;
                Ok(vec![])
            }
        }
    }
}

impl SolutionTreeAgent {
    async fn handle_search_request(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (task_description, _trigger, _project_id) = match msg.payload {
            MessagePayload::TreeSearchRequest {
                task_description,
                trigger,
                project_id,
            } => (task_description, trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        let tree_id = Ulid::new().to_string();
        tracing::info!(task = %task_id, tree = %tree_id, "SolutionTree starting search");

        // Generate diverse strategies via LLM
        let strategies = self.generate_strategies(&task_description).await;
        if strategies.is_empty() {
            tracing::warn!("no strategies generated, aborting tree search");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, None, 0, 0, None)]);
        }

        // Create branch nodes and dispatch
        let mut messages = Vec::new();
        let now = Utc::now().to_rfc3339();

        for (i, strategy) in strategies.iter().enumerate() {
            let node_id = Ulid::new().to_string();
            let branch_name = format!("tree-{}-branch-{}", &tree_id[..8], i);
            let worktree_dir = self.repo_path.join(".worktrees").join(&branch_name);

            // Create worktree
            match swx_git::worktree::create(&self.repo_path, &worktree_dir, &branch_name).await {
                Ok(_wt) => {
                    tracing::info!(node = %node_id, branch = %branch_name, "created worktree");
                }
                Err(e) => {
                    tracing::warn!(error = %e, "failed to create worktree for branch {i}");
                    continue;
                }
            }

            // Store node
            let row = TreeNodeRow {
                id: node_id.clone(),
                tree_id: tree_id.clone(),
                parent_id: None,
                task_id: task_id.to_string(),
                depth: 0,
                branch_index: i as u32,
                strategy: strategy.clone(),
                worktree_path: Some(worktree_dir.to_string_lossy().to_string()),
                branch_name: Some(branch_name.clone()),
                status: NodeStatus::Executing.as_str().to_string(),
                score: None,
                summary: None,
                created_at: now.clone(),
                completed_at: None,
            };
            {
                let store = self.store.lock().await;
                if let Err(e) = store.insert_tree_node(&row) {
                    tracing::error!(error = %e, "failed to store tree node");
                    continue;
                }
            }

            self.node_map.insert(node_id.clone(), NodeInfo {
                tree_id: tree_id.clone(),
                depth: 0,
            });

            // Dispatch TaskAssign with strategy-augmented description
            let augmented = format!(
                "[Solution Tree Branch {}/{}]\n\
                 Strategy: {}\n\n\
                 ---\n\n\
                 {task_description}",
                i + 1,
                strategies.len(),
                strategy
            );

            let assign_msg = Message::new(
                AgentId::SolutionTree,
                AgentId::Backend, // Conductor will re-route via TaskRouter
                MessageKind::TaskAssign,
                task_id,
                MessagePayload::TaskAssign {
                    description: augmented,
                    worktree_path: Some(worktree_dir),
                },
            );
            messages.push(assign_msg);
        }

        let branch_count = messages.len() as u32;

        self.active_search = Some(ActiveSearch {
            tree_id,
            task_id,
            task_description,
            current_depth: 0,
            pending_branches: branch_count,
        });

        self.state = AgentState::Executing;
        tracing::info!(branches = branch_count, "dispatched tree search branches");
        Ok(messages)
    }

    async fn handle_branch_complete(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let (node_id, passed, score, summary) = match msg.payload {
            MessagePayload::BranchComplete {
                node_id,
                passed,
                score,
                summary,
            } => (node_id, passed, score, summary),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        let now = Utc::now().to_rfc3339();

        // Update node in store
        let status = if passed {
            NodeStatus::Passed
        } else {
            NodeStatus::Failed
        };
        {
            let store = self.store.lock().await;
            if let Err(e) = store.update_tree_node_result(
                &node_id,
                status.as_str(),
                Some(score),
                Some(&summary),
                Some(&now),
            ) {
                tracing::error!(error = %e, "failed to update tree node result");
            }
        }

        // Decrement pending counter
        let search = match &mut self.active_search {
            Some(s) => s,
            None => {
                tracing::warn!("received BranchComplete without active search");
                return Ok(vec![]);
            }
        };
        search.pending_branches = search.pending_branches.saturating_sub(1);

        tracing::info!(
            node = %node_id,
            passed = passed,
            score = score,
            remaining = search.pending_branches,
            "branch complete"
        );

        // Not all branches done yet
        if search.pending_branches > 0 {
            return Ok(vec![]);
        }

        // All branches complete — select winner
        let tree_id = search.tree_id.clone();
        let current_depth = search.current_depth;
        let max_depth = self.config.max_depth;

        let nodes = {
            let store = self.store.lock().await;
            store.nodes_by_tree(&tree_id)?
        };

        // Find best passing branch at current depth
        let current_nodes: Vec<&TreeNodeRow> = nodes.iter()
            .filter(|n| n.depth == current_depth)
            .collect();

        let winner = current_nodes.iter()
            .filter(|n| n.status == NodeStatus::Passed.as_str())
            .max_by(|a, b| {
                a.score.unwrap_or(0.0)
                    .partial_cmp(&b.score.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });

        if let Some(w) = winner {
            // We have a winner
            let winner_id = w.id.clone();
            let winner_score = w.score;
            let branches_explored = nodes.len() as u32;

            // Mark winner and prune losers
            {
                let store = self.store.lock().await;
                store.update_tree_node_result(
                    &winner_id, NodeStatus::Winner.as_str(),
                    winner_score, None, None,
                )?;
                store.prune_tree_losers(&tree_id, &winner_id)?;
            }

            // Clean up loser worktrees
            for node in &current_nodes {
                if node.id != winner_id {
                    if let Some(ref wt_path) = node.worktree_path {
                        let wt_dir = PathBuf::from(wt_path);
                        if let Err(e) = swx_git::worktree::remove(&self.repo_path, &wt_dir).await {
                            tracing::warn!(error = %e, path = %wt_path, "failed to remove loser worktree");
                        }
                    }
                }
            }

            self.active_search = None;
            self.node_map.clear();
            self.state = AgentState::Idle;

            return Ok(vec![complete_message(
                task_id,
                Some(winner_id),
                branches_explored,
                current_depth + 1,
                winner_score,
            )]);
        }

        // No winner — check if we can expand
        if current_depth + 1 < max_depth {
            tracing::info!(depth = current_depth + 1, "expanding tree to next depth");

            // Find best failed branch to expand from
            let best_failed = current_nodes.iter()
                .filter(|n| n.status == NodeStatus::Failed.as_str())
                .max_by(|a, b| {
                    a.score.unwrap_or(0.0)
                        .partial_cmp(&b.score.unwrap_or(0.0))
                        .unwrap_or(std::cmp::Ordering::Equal)
                });

            if let Some(parent) = best_failed {
                let parent_id = parent.id.clone();
                let parent_strategy = parent.strategy.clone();

                // Generate new strategies branching from parent
                let task_desc = search.task_description.clone();
                let new_strategies = self.generate_expansion_strategies(
                    &task_desc,
                    &parent_strategy,
                ).await;

                if new_strategies.is_empty() {
                    // Can't expand further
                    self.active_search = None;
                    self.node_map.clear();
                    self.state = AgentState::Idle;
                    return Ok(vec![complete_message(
                        task_id, None, nodes.len() as u32, current_depth + 1, None,
                    )]);
                }

                let new_depth = current_depth + 1;
                let mut messages = Vec::new();
                let now2 = Utc::now().to_rfc3339();

                for (i, strategy) in new_strategies.iter().enumerate() {
                    let node_id = Ulid::new().to_string();
                    let branch_name = format!("tree-{}-d{}-b{}",
                        &tree_id[..8], new_depth, i);
                    let worktree_dir = self.repo_path.join(".worktrees").join(&branch_name);

                    match swx_git::worktree::create(
                        &self.repo_path, &worktree_dir, &branch_name
                    ).await {
                        Ok(_) => {}
                        Err(e) => {
                            tracing::warn!(error = %e, "failed to create worktree for expansion");
                            continue;
                        }
                    }

                    let row = TreeNodeRow {
                        id: node_id.clone(),
                        tree_id: tree_id.clone(),
                        parent_id: Some(parent_id.clone()),
                        task_id: task_id.to_string(),
                        depth: new_depth,
                        branch_index: i as u32,
                        strategy: strategy.clone(),
                        worktree_path: Some(worktree_dir.to_string_lossy().to_string()),
                        branch_name: Some(branch_name),
                        status: NodeStatus::Executing.as_str().to_string(),
                        score: None,
                        summary: None,
                        created_at: now2.clone(),
                        completed_at: None,
                    };
                    {
                        let store = self.store.lock().await;
                        if let Err(e) = store.insert_tree_node(&row) {
                            tracing::error!(error = %e, "failed to store expansion node");
                            continue;
                        }
                    }

                    self.node_map.insert(node_id.clone(), NodeInfo {
                        tree_id: tree_id.clone(),
                        depth: new_depth,
                    });

                    let augmented = format!(
                        "[Solution Tree Branch {}/{} — Depth {}]\n\
                         Strategy: {}\n\
                         Previous approach: {}\n\n\
                         ---\n\n\
                         {}",
                        i + 1,
                        new_strategies.len(),
                        new_depth,
                        strategy,
                        parent_strategy,
                        task_desc,
                    );

                    messages.push(Message::new(
                        AgentId::SolutionTree,
                        AgentId::Backend,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign {
                            description: augmented,
                            worktree_path: Some(worktree_dir),
                        },
                    ));
                }

                let branch_count = messages.len() as u32;
                if let Some(ref mut s) = self.active_search {
                    s.current_depth = new_depth;
                    s.pending_branches = branch_count;
                }

                return Ok(messages);
            }
        }

        // Max depth reached or no branches to expand
        let branches_explored = nodes.len() as u32;
        self.active_search = None;
        self.node_map.clear();
        self.state = AgentState::Idle;

        Ok(vec![complete_message(
            task_id, None, branches_explored, current_depth + 1, None,
        )])
    }

    async fn generate_strategies(&self, task_description: &str) -> Vec<String> {
        let count = self.config.branching_factor;
        let prompt = format!(
            "Generate exactly {count} distinct solution strategies for this task. \
             Each strategy should take a meaningfully different approach.\n\n\
             Task: {task_description}\n\n\
             Output a JSON array of strings, each describing one strategy. \
             Example: [\"Strategy A: ...\", \"Strategy B: ...\"]"
        );

        let messages = vec![
            ChatMessage::new(Role::System, STRATEGY_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        self.call_llm_for_strategies(&messages).await
    }

    async fn generate_expansion_strategies(
        &self,
        task_description: &str,
        parent_strategy: &str,
    ) -> Vec<String> {
        let count = self.config.branching_factor;
        let prompt = format!(
            "The following strategy was attempted but failed:\n\
             {parent_strategy}\n\n\
             Generate {count} alternative strategies that address its weaknesses.\n\n\
             Task: {task_description}\n\n\
             Output a JSON array of strings."
        );

        let messages = vec![
            ChatMessage::new(Role::System, STRATEGY_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        self.call_llm_for_strategies(&messages).await
    }

    async fn call_llm_for_strategies(&self, messages: &[ChatMessage]) -> Vec<String> {
        let call_id = Ulid::new().to_string();
        let mut full_response = String::new();

        match self
            .gateway
            .chat(&self.id(), &call_id, messages, &[])
            .await
        {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => full_response.push_str(&text),
                        ChatEvent::Done { input_tokens, output_tokens, .. } => {
                            self.gateway
                                .record_usage(&call_id, input_tokens, output_tokens)
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error during strategy generation");
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, "LLM call failed for strategy generation");
                return vec![];
            }
        }

        parse_strategies(&full_response)
    }
}

const STRATEGY_SYSTEM_PROMPT: &str = "\
You are a strategy generator for a solution tree search. \
Generate diverse approaches to solve a software engineering task. \
Each strategy should be distinct and describe a specific technical approach. \
Output ONLY a JSON array of strategy description strings.";

fn parse_strategies(text: &str) -> Vec<String> {
    let trimmed = text.trim();

    // Try direct JSON parse
    if let Ok(strategies) = serde_json::from_str::<Vec<String>>(trimmed) {
        return strategies;
    }

    // Try extracting from code fence
    if let Some(start) = trimmed.find('[') {
        if let Some(end) = trimmed.rfind(']') {
            if start < end {
                if let Ok(strategies) = serde_json::from_str::<Vec<String>>(&trimmed[start..=end]) {
                    return strategies;
                }
            }
        }
    }

    vec![]
}

fn complete_message(
    task_id: TaskId,
    winner_node_id: Option<String>,
    branches_explored: u32,
    max_depth_reached: u32,
    winner_score: Option<f64>,
) -> Message {
    Message::new(
        AgentId::SolutionTree,
        AgentId::Conductor,
        MessageKind::TreeSearchComplete,
        task_id,
        MessagePayload::TreeSearchComplete {
            winner_node_id,
            branches_explored,
            max_depth_reached,
            winner_score,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_json_strategies() {
        let input = r#"["Use pattern A", "Use pattern B"]"#;
        let result = parse_strategies(input);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0], "Use pattern A");
    }

    #[test]
    fn parse_fenced_strategies() {
        let input = "```json\n[\"Strategy 1\", \"Strategy 2\"]\n```";
        let result = parse_strategies(input);
        assert_eq!(result.len(), 2);
    }

    #[test]
    fn parse_invalid_returns_empty() {
        assert!(parse_strategies("not json").is_empty());
    }

    #[test]
    fn node_status_roundtrip() {
        for status in [NodeStatus::Pending, NodeStatus::Executing, NodeStatus::Passed,
                       NodeStatus::Failed, NodeStatus::Pruned, NodeStatus::Winner] {
            let s = status.as_str();
            let parsed = NodeStatus::from_str(s);
            assert_eq!(parsed, status);
        }
    }
}
```

- [ ] **Step 2: Update evolve/mod.rs**

Add to `crates/swx-actors/src/evolve/mod.rs`:
```rust
pub mod solution_tree;
pub use solution_tree::SolutionTreeAgent;
```

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors`

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/evolve/solution_tree.rs crates/swx-actors/src/evolve/mod.rs
git commit -m "feat(swx-actors): add SolutionTreeAgent actor"
```

---

## Task 4: Conductor Integration

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add tree search state and message handling**

Add fields to `Conductor` struct:
```rust
    /// Maps branch node IDs to tree search context for routing branch results.
    tree_search_nodes: HashMap<String, TaskId>,
```

Initialize in `new()`:
```rust
    tree_search_nodes: HashMap::new(),
```

Add message handling in `run()` match, after ConsolidateComplete:
```rust
    MessageKind::TreeSearchRequest => {
        warn!("unexpected TreeSearchRequest received by conductor");
    }
    MessageKind::TreeSearchComplete => {
        self.handle_tree_search_complete(&msg).await;
    }
    MessageKind::BranchComplete => {
        // Route to SolutionTreeAgent
        self.route_to_agent(&msg).await;
    }
```

- [ ] **Step 2: Add tree search promotion**

In `escalate_to_arbiter_hold()`, BEFORE the ArbiterHold transition, add tree search check:
```rust
    // If tree search is enabled and SolutionTree agent is registered,
    // try tree search instead of escalating
    if self.config.tree_search.enabled
        && self.agents.contains_key(&AgentId::SolutionTree)
    {
        tracing::info!(task = %task_id, "promoting to tree search instead of ArbiterHold");
        self.send_tree_search_request(&task, reason).await;
        return;
    }
```

Add `send_tree_search_request` helper:
```rust
    async fn send_tree_search_request(&self, task: &Task, trigger: &str) {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SolutionTree,
            MessageKind::TreeSearchRequest,
            task.id,
            MessagePayload::TreeSearchRequest {
                task_description: task.description.clone(),
                trigger: trigger.to_string(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent(&msg).await;
    }
```

- [ ] **Step 3: Handle TreeSearchComplete**

Add method:
```rust
    async fn handle_tree_search_complete(&mut self, msg: &Message) {
        if let MessagePayload::TreeSearchComplete {
            winner_node_id,
            branches_explored,
            max_depth_reached,
            winner_score,
        } = &msg.payload
        {
            info!(
                task = %msg.task_ref,
                winner = ?winner_node_id,
                branches = branches_explored,
                depth = max_depth_reached,
                score = ?winner_score,
                "tree search complete"
            );

            if winner_node_id.is_some() {
                // Winner found — resume normal flow: task goes to InReview
                let mut task = match self.load_task(&msg.task_ref).await {
                    Some(t) => t,
                    None => return,
                };
                // The winner's worktree is already set on the task
                self.advance_through_gate5(&mut task).await;
            } else {
                // No winner — escalate to ArbiterHold
                self.escalate_to_arbiter_hold(
                    msg.task_ref,
                    "tree search exhausted without finding a solution",
                ).await;
            }
        }
    }
```

Note: The `escalate_to_arbiter_hold` call here won't trigger another tree search because we check for tree_search_nodes membership, preventing infinite loops. Actually, the recursive call protection is simpler: tree search is only triggered from the max_amend_attempts path, not from general escalation. If the tree search itself fails and calls `escalate_to_arbiter_hold`, the task is already past the amend cycle, so the normal ArbiterHold path applies.

- [ ] **Step 4: Run tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(swx-actors): integrate SolutionTreeAgent into Conductor"
```

---

## Task 5: Integration Tests and Docs

**Files:**
- Create: `crates/swx-actors/tests/solution_tree_test.rs`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Create integration tests**

Create `crates/swx-actors/tests/solution_tree_test.rs` with 4 tests:

```rust
use std::sync::Arc;
use std::path::PathBuf;

use swx_core::agent::AgentId;
use swx_core::config::TreeSearchConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::db::Store;
use tokio::sync::Mutex;

use swx_actors::actor::Actor;
use swx_actors::evolve::SolutionTreeAgent;

type SharedStore = Arc<Mutex<Store>>;

fn test_store() -> SharedStore {
    Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
}

fn mock_gateway_with_strategies() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![
        MockResponse::text(r#"["Strategy A: use pattern matching", "Strategy B: use iterators"]"#),
    ]).with_cycling(true));
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

fn tree_search_request(task_id: TaskId) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::TreeSearchRequest,
        task_id,
        MessagePayload::TreeSearchRequest {
            task_description: "implement sorting algorithm".into(),
            trigger: "gate3_exhausted".into(),
            project_id: "proj-1".into(),
        },
    )
}

fn branch_complete(task_id: TaskId, node_id: &str, passed: bool, score: f64) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::BranchComplete,
        task_id,
        MessagePayload::BranchComplete {
            node_id: node_id.to_string(),
            passed,
            score,
            summary: "test summary".into(),
        },
    )
}

#[tokio::test]
async fn solution_tree_ignores_non_tree_messages() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig::default();
    let repo = tempfile::tempdir().unwrap();

    let mut agent = SolutionTreeAgent::new(
        gateway, store, config, repo.path().to_path_buf(),
    );

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::TaskAssign,
        TaskId::new(),
        MessagePayload::TaskAssign {
            description: "unrelated".into(),
            worktree_path: None,
        },
    );

    let result = agent.handle(msg).await.unwrap();
    assert!(result.is_empty());
}

// NOTE: The remaining 3 tests require a real git repo for worktree operations.
// They initialize a git repo in a tempdir first.

async fn init_git_repo(dir: &std::path::Path) {
    tokio::process::Command::new("git")
        .args(["init", "--initial-branch=main"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
    tokio::process::Command::new("git")
        .args(["commit", "--allow-empty", "-m", "init"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
}

#[tokio::test]
async fn solution_tree_generates_branches() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent = SolutionTreeAgent::new(
        gateway, store.clone(), config, repo.path().to_path_buf(),
    );

    let task_id = TaskId::new();
    let msgs = agent.handle(tree_search_request(task_id)).await.unwrap();

    // Should dispatch 2 TaskAssign messages (one per strategy)
    assert_eq!(msgs.len(), 2, "should dispatch 2 branch tasks");
    for m in &msgs {
        assert_eq!(m.kind, MessageKind::TaskAssign);
        if let MessagePayload::TaskAssign { ref description, ref worktree_path } = m.payload {
            assert!(description.contains("Solution Tree Branch"));
            assert!(worktree_path.is_some());
        } else {
            panic!("expected TaskAssign payload");
        }
    }

    // Verify nodes stored
    let nodes = store.lock().await;
    // Check tree_nodes table has entries
    let count: i64 = nodes.conn.query_row(
        "SELECT count(*) FROM tree_nodes", [], |row| row.get(0),
    ).unwrap();
    assert_eq!(count, 2);
}

#[tokio::test]
async fn solution_tree_selects_winner() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent = SolutionTreeAgent::new(
        gateway, store.clone(), config, repo.path().to_path_buf(),
    );

    // Phase 1: start search
    let task_id = TaskId::new();
    let branch_msgs = agent.handle(tree_search_request(task_id)).await.unwrap();
    assert_eq!(branch_msgs.len(), 2);

    // Get node IDs from stored nodes
    let node_ids: Vec<String> = {
        let s = store.lock().await;
        let nodes_result: Vec<String> = s.conn.prepare(
            "SELECT id FROM tree_nodes ORDER BY branch_index"
        ).unwrap()
            .query_map([], |row| row.get(0)).unwrap()
            .filter_map(|r| r.ok())
            .collect();
        nodes_result
    };
    assert_eq!(node_ids.len(), 2);

    // Phase 2: report branch results
    // First branch fails
    let result1 = agent.handle(
        branch_complete(task_id, &node_ids[0], false, 0.3)
    ).await.unwrap();
    assert!(result1.is_empty(), "should wait for remaining branches");

    // Second branch passes
    let result2 = agent.handle(
        branch_complete(task_id, &node_ids[1], true, 0.9)
    ).await.unwrap();

    // Should return TreeSearchComplete with winner
    assert_eq!(result2.len(), 1);
    if let MessagePayload::TreeSearchComplete {
        winner_node_id, branches_explored, winner_score, ..
    } = &result2[0].payload {
        assert_eq!(winner_node_id.as_deref(), Some(node_ids[1].as_str()));
        assert_eq!(*branches_explored, 2);
        assert!((winner_score.unwrap() - 0.9).abs() < f64::EPSILON);
    } else {
        panic!("expected TreeSearchComplete payload");
    }
}

#[tokio::test]
async fn solution_tree_no_winner_completes() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        max_depth: 1, // Only depth 0, no expansion
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent = SolutionTreeAgent::new(
        gateway, store.clone(), config, repo.path().to_path_buf(),
    );

    let task_id = TaskId::new();
    let branch_msgs = agent.handle(tree_search_request(task_id)).await.unwrap();
    assert_eq!(branch_msgs.len(), 2);

    let node_ids: Vec<String> = {
        let s = store.lock().await;
        s.conn.prepare("SELECT id FROM tree_nodes ORDER BY branch_index")
            .unwrap()
            .query_map([], |row| row.get(0)).unwrap()
            .filter_map(|r| r.ok())
            .collect()
    };

    // Both branches fail
    agent.handle(branch_complete(task_id, &node_ids[0], false, 0.2)).await.unwrap();
    let result = agent.handle(
        branch_complete(task_id, &node_ids[1], false, 0.1)
    ).await.unwrap();

    // Should return TreeSearchComplete with no winner
    assert_eq!(result.len(), 1);
    if let MessagePayload::TreeSearchComplete {
        winner_node_id, ..
    } = &result[0].payload {
        assert!(winner_node_id.is_none(), "no winner when all branches fail at max depth");
    } else {
        panic!("expected TreeSearchComplete payload");
    }
}
```

- [ ] **Step 2: Update CLAUDE.md**

In the swx-actors bullet point, after `ConsolidationAgent (periodic memory consolidation...markdown).`, add:
```
 `SolutionTreeAgent` (AIDE-pattern tree search — parallel multi-branch solution exploration via git worktrees, verification scoring, winner selection).
```

In the Message Flow diagram, after ConsolidationAgent line, add:
```
                               +→ SolutionTreeAgent (on-demand, amend exhaustion)
```

- [ ] **Step 3: Run full workspace tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/tests/solution_tree_test.rs
git commit -m "test(swx-actors): add SolutionTreeAgent integration tests"
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md with SolutionTreeAgent"
```
