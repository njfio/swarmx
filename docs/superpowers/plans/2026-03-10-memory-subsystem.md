# Memory Subsystem Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `swx-memory` crate providing episodic memory, semantic memory, skill registry, and consolidation for the SwarmX agent system.

**Architecture:** Add `episodes` table and CRUD to `swx-store`, then build `swx-memory` with: `EpisodicStore` (wraps swx-store), `SemanticStore` (LanceDB vectors), `SkillRegistry` (filesystem loading), `Consolidator` (embedding-based grouping), and `MemoryStore` facade for unified retrieval.

**Tech Stack:** Rust, rusqlite (via swx-store), LanceDB 0.26, arrow-array/arrow-schema 57, swx-index EmbeddingProvider trait, serde, tokio

---

## Important Context

### swx-store Pattern
- `Store` struct wraps `rusqlite::Connection` with `pub(crate) conn`
- Each domain module (tasks.rs, messages.rs, events.rs) adds `impl Store` methods
- Schema lives in `db.rs::migrate()` — all tables created there
- `SharedStore = Arc<Mutex<Store>>` defined in `swx-actors/src/gatekeeper.rs`
- Tests use `Store::open_in_memory()`

### swx-index LanceDB Pattern
- `VectorStore` struct wraps `lancedb::Connection` + dimensions
- `open()` → `connect().execute().await` → check table_names → create_empty_table if missing
- Arrow schema with `FixedSizeList[Float32]` for vectors
- `RecordBatch` + `RecordBatchIterator` for inserts
- `vector_search()` with `limit()` and `only_if()` for filtered search
- `drop_table(name, &[])` for reset
- All LanceDB operations return `Result<T, IndexError>` with `.map_err(|e| ...StoreError(format!(...)))`

### EmbeddingProvider Trait (swx-index)
- `async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError>`
- `async fn embed_query(&self, text: &str) -> Result<Vec<f32>, EmbedError>`
- `fn dimensions(&self) -> usize`
- `MockProvider::new(dimensions)` — deterministic xorshift PRNG, unit-normalized

### PROTOC Environment
LanceDB depends on prost-build which needs protoc. Set:
```bash
PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc
```

---

## Chunk 1: Foundation

### Task 1: Scaffold swx-memory crate with types and errors

**Files:**
- Create: `crates/swx-memory/Cargo.toml`
- Create: `crates/swx-memory/src/lib.rs`
- Modify: `Cargo.toml` (workspace root — add member)

- [ ] **Step 1: Create Cargo.toml**

```toml
[package]
name = "swx-memory"
version = "0.1.0"
edition = "2021"

[dependencies]
swx-core = { path = "../swx-core" }
swx-store = { path = "../swx-store" }
swx-index = { path = "../swx-index" }
lancedb = "0.26"
arrow-array = "57"
arrow-schema = "57"
async-trait = "0.1"
futures = "0.3"
tokio = { version = "1", features = ["sync", "time", "macros", "rt", "fs"] }
serde = { workspace = true }
serde_json = { workspace = true }
thiserror = { workspace = true }
tracing = { workspace = true }
ulid = { workspace = true }
chrono = { workspace = true }

[dev-dependencies]
tokio = { version = "1", features = ["full"] }
tempfile = "3"
```

- [ ] **Step 2: Create src/lib.rs with types and errors**

```rust
pub mod episodic;
pub mod semantic;
pub mod skills;
pub mod consolidate;

use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use swx_index::embed::EmbeddingProvider;
use swx_store::db::Store;
use tokio::sync::Mutex;

// Re-exports
pub use episodic::EpisodicStore;
pub use semantic::{PatternHit, SemanticPattern, SemanticStore};
pub use skills::{SkillMeta, SkillRegistry};
pub use consolidate::Consolidator;

/// Shared store type alias (matches swx-actors convention).
pub type SharedStore = Arc<Mutex<Store>>;

/// Errors from the memory subsystem.
#[derive(Debug, thiserror::Error)]
pub enum MemoryError {
    #[error("SQLite error: {0}")]
    SqliteError(String),

    #[error("store error: {0}")]
    StoreError(String),

    #[error("embedding error: {0}")]
    EmbedError(#[from] swx_index::embed::EmbedError),

    #[error("skill loading error: {0}")]
    SkillError(String),

    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),

    #[error("serialization error: {0}")]
    SerdeError(#[from] serde_json::Error),
}

impl From<swx_store::db::StoreError> for MemoryError {
    fn from(e: swx_store::db::StoreError) -> Self {
        MemoryError::SqliteError(e.to_string())
    }
}

/// Outcome of a task execution.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Outcome {
    Pass,
    Fail { reason: String, stage: String },
}

/// A reflection recorded after task completion.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicMemory {
    pub id: String,
    pub task_id: String,
    pub agent_id: String,
    pub project_id: String,
    pub outcome: Outcome,
    pub what_worked: Vec<String>,
    pub what_failed: Vec<String>,
    pub root_cause: Option<String>,
    pub strategy_for_next: Option<String>,
    pub generalizable_lesson: Option<String>,
    pub tools_used: Vec<String>,
    pub tokens_used: u64,
    pub duration_ms: u64,
    pub consolidated: bool,
    pub created_at: DateTime<Utc>,
}

/// Memory context assembled for an agent working on a task.
pub struct MemoryContext {
    pub episodes: Vec<EpisodicMemory>,
    pub patterns: Vec<PatternHit>,
    pub skills: Vec<SkillMeta>,
}

/// Unified memory store facade.
pub struct MemoryStore {
    episodic: EpisodicStore,
    semantic: SemanticStore,
    skills: SkillRegistry,
    consolidator: Consolidator,
}

impl MemoryStore {
    /// Create the unified memory store.
    pub async fn new(
        store: SharedStore,
        embedder: Arc<dyn EmbeddingProvider>,
        db_path: &Path,
        global_skills_path: &Path,
        project_skills_path: Option<&Path>,
    ) -> Result<Self, MemoryError> {
        let episodic = EpisodicStore::new(store);
        let semantic = SemanticStore::open(db_path, embedder.dimensions()).await?;
        let skills = SkillRegistry::load(global_skills_path, project_skills_path)?;
        let consolidator = Consolidator::new(embedder);

        Ok(Self { episodic, semantic, skills, consolidator })
    }

    /// Assemble memory context for a task.
    pub async fn context_for_task(
        &self,
        task_description: &str,
        agent_id: &str,
        project_id: &str,
        episode_limit: usize,
        pattern_limit: usize,
    ) -> Result<MemoryContext, MemoryError> {
        let episodes = self.episodic.recent(agent_id, project_id, episode_limit)?;

        let query_vec = self.consolidator.embedder()
            .embed_query(task_description)
            .await?;
        let patterns = self.semantic.search(&query_vec, pattern_limit, None).await?;

        let skills = self.skills.for_agent(agent_id)
            .into_iter()
            .cloned()
            .collect();

        Ok(MemoryContext { episodes, patterns, skills })
    }

    pub fn episodic(&self) -> &EpisodicStore { &self.episodic }
    pub fn semantic(&self) -> &SemanticStore { &self.semantic }
    pub fn skills(&self) -> &SkillRegistry { &self.skills }

    /// Run consolidation: gather unconsolidated episodes, consolidate, store patterns.
    pub async fn run_consolidation(&self) -> Result<usize, MemoryError> {
        let episodes = self.episodic.unconsolidated()?;
        if episodes.is_empty() {
            return Ok(0);
        }

        let patterns = self.consolidator.consolidate(&episodes).await?;
        let count = patterns.len();

        for pattern in &patterns {
            self.semantic.store(pattern).await?;
        }

        let ids: Vec<String> = episodes.iter().map(|e| e.id.clone()).collect();
        self.episodic.mark_consolidated(&ids)?;

        Ok(count)
    }
}
```

- [ ] **Step 3: Add swx-memory to workspace members**

In `Cargo.toml` (workspace root), add `"crates/swx-memory"` to the members array.

- [ ] **Step 4: Create stub modules so it compiles**

Create `crates/swx-memory/src/episodic.rs`:
```rust
use crate::{EpisodicMemory, MemoryError, SharedStore};

pub struct EpisodicStore {
    store: SharedStore,
}

impl EpisodicStore {
    pub fn new(store: SharedStore) -> Self {
        Self { store }
    }

    pub fn record(&self, _memory: &EpisodicMemory) -> Result<(), MemoryError> {
        todo!()
    }

    pub fn get(&self, _id: &str) -> Result<Option<EpisodicMemory>, MemoryError> {
        todo!()
    }

    pub fn recent(&self, _agent_id: &str, _project_id: &str, _limit: usize) -> Result<Vec<EpisodicMemory>, MemoryError> {
        Ok(Vec::new())
    }

    pub fn unconsolidated(&self) -> Result<Vec<EpisodicMemory>, MemoryError> {
        Ok(Vec::new())
    }

    pub fn mark_consolidated(&self, _ids: &[String]) -> Result<(), MemoryError> {
        Ok(())
    }

    pub fn count(&self) -> Result<usize, MemoryError> {
        Ok(0)
    }
}
```

Create `crates/swx-memory/src/semantic.rs`:
```rust
use std::path::Path;

use crate::MemoryError;

#[derive(Debug, Clone)]
pub struct SemanticPattern {
    pub id: String,
    pub pattern_name: String,
    pub description: String,
    pub rule: String,
    pub confidence: f32,
    pub observation_count: u32,
    pub source_episodes: Vec<String>,
    pub projects: Vec<String>,
    pub vector: Vec<f32>,
    pub created_at: String,
    pub last_confirmed: String,
}

#[derive(Debug, Clone)]
pub struct PatternHit {
    pub pattern: SemanticPattern,
    pub score: f32,
}

pub struct SemanticStore {
    db: lancedb::Connection,
    dimensions: usize,
}

impl SemanticStore {
    pub async fn open(db_path: &Path, dimensions: usize) -> Result<Self, MemoryError> {
        let db = lancedb::connect(db_path.to_str().unwrap_or("memory_vectors"))
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open LanceDB: {e}")))?;
        Ok(Self { db, dimensions })
    }

    pub async fn store(&self, _pattern: &SemanticPattern) -> Result<(), MemoryError> {
        todo!()
    }

    pub async fn search(&self, _vector: &[f32], _top_k: usize, _project_filter: Option<&str>) -> Result<Vec<PatternHit>, MemoryError> {
        Ok(Vec::new())
    }

    pub async fn count(&self) -> Result<usize, MemoryError> {
        Ok(0)
    }

    pub async fn reset(&self) -> Result<(), MemoryError> {
        Ok(())
    }
}
```

Create `crates/swx-memory/src/skills.rs`:
```rust
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::MemoryError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub trigger: Option<String>,
    pub version: u32,
    pub path: PathBuf,
    pub success_rate: Option<f32>,
    pub invocation_count: u32,
}

pub struct SkillRegistry {
    skills: HashMap<String, SkillMeta>,
}

impl SkillRegistry {
    pub fn load(_global_path: &Path, _project_path: Option<&Path>) -> Result<Self, MemoryError> {
        Ok(Self { skills: HashMap::new() })
    }

    pub fn all(&self) -> Vec<&SkillMeta> {
        self.skills.values().collect()
    }

    pub fn get(&self, id: &str) -> Option<&SkillMeta> {
        self.skills.get(id)
    }

    pub fn for_agent(&self, agent_id: &str) -> Vec<&SkillMeta> {
        self.skills.values().filter(|s| s.owner == agent_id).collect()
    }

    pub fn load_body(&self, _id: &str) -> Result<String, MemoryError> {
        todo!()
    }

    pub fn record_invocation(&mut self, _id: &str, _success: bool) {
    }

    pub fn count(&self) -> usize {
        self.skills.len()
    }
}
```

Create `crates/swx-memory/src/consolidate.rs`:
```rust
use std::sync::Arc;

use swx_index::embed::EmbeddingProvider;

use crate::{EpisodicMemory, MemoryError};
use crate::semantic::SemanticPattern;

pub struct Consolidator {
    embedder: Arc<dyn EmbeddingProvider>,
}

impl Consolidator {
    pub fn new(embedder: Arc<dyn EmbeddingProvider>) -> Self {
        Self { embedder }
    }

    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider> {
        &self.embedder
    }

    pub async fn consolidate(&self, _episodes: &[EpisodicMemory]) -> Result<Vec<SemanticPattern>, MemoryError> {
        Ok(Vec::new())
    }
}
```

- [ ] **Step 5: Verify it compiles**

Run: `PROTOC=... cargo build -p swx-memory`
Expected: Compiles with no errors (may have unused warnings, that's fine)

- [ ] **Step 6: Commit**

```bash
git add crates/swx-memory/ Cargo.toml
git commit -m "feat(swx-memory): scaffold crate with types and error definitions"
```

---

### Task 2: Add episodes table to swx-store

**Files:**
- Modify: `crates/swx-store/src/db.rs`
- Create: `crates/swx-store/src/episodes.rs`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Write the failing test for episodes table**

Add to `crates/swx-store/src/db.rs` tests:

```rust
#[test]
fn episodes_table_exists() {
    let store = Store::open_in_memory().unwrap();
    let count: i64 = store.conn
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='episodes'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-store -- episodes_table_exists`
Expected: FAIL (episodes table doesn't exist)

- [ ] **Step 3: Add episodes table to schema**

In `crates/swx-store/src/db.rs`, add to `migrate()` method, after the `gate_results` table:

```sql
CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    what_worked TEXT NOT NULL,
    what_failed TEXT NOT NULL,
    root_cause TEXT,
    strategy_for_next TEXT,
    generalizable_lesson TEXT,
    tools_used TEXT NOT NULL,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    consolidated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_episodes_task ON episodes(task_id);
CREATE INDEX IF NOT EXISTS idx_episodes_agent_project ON episodes(agent_id, project_id);
CREATE INDEX IF NOT EXISTS idx_episodes_consolidated ON episodes(consolidated);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p swx-store -- episodes_table_exists`
Expected: PASS

- [ ] **Step 5: Write episodes.rs CRUD**

Create `crates/swx-store/src/episodes.rs`:

```rust
use rusqlite::params;
use crate::db::{Store, StoreResult};

/// Raw episode row from SQLite.
#[derive(Debug, Clone)]
pub struct EpisodeRow {
    pub id: String,
    pub task_id: String,
    pub agent_id: String,
    pub project_id: String,
    pub outcome: String,           // JSON
    pub what_worked: String,       // JSON array
    pub what_failed: String,       // JSON array
    pub root_cause: Option<String>,
    pub strategy_for_next: Option<String>,
    pub generalizable_lesson: Option<String>,
    pub tools_used: String,        // JSON array
    pub tokens_used: u64,
    pub duration_ms: u64,
    pub consolidated: bool,
    pub created_at: String,        // RFC 3339
}

impl Store {
    pub fn insert_episode(&self, row: &EpisodeRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO episodes (id, task_id, agent_id, project_id, outcome,
             what_worked, what_failed, root_cause, strategy_for_next,
             generalizable_lesson, tools_used, tokens_used, duration_ms,
             consolidated, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                row.id,
                row.task_id,
                row.agent_id,
                row.project_id,
                row.outcome,
                row.what_worked,
                row.what_failed,
                row.root_cause,
                row.strategy_for_next,
                row.generalizable_lesson,
                row.tools_used,
                row.tokens_used as i64,
                row.duration_ms as i64,
                row.consolidated,
                row.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_episode(&self, id: &str) -> StoreResult<Option<EpisodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, tokens_used, duration_ms,
                    consolidated, created_at
             FROM episodes WHERE id = ?1"
        )?;

        let row = stmt.query_row(params![id], |row| {
            Ok(EpisodeRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                agent_id: row.get(2)?,
                project_id: row.get(3)?,
                outcome: row.get(4)?,
                what_worked: row.get(5)?,
                what_failed: row.get(6)?,
                root_cause: row.get(7)?,
                strategy_for_next: row.get(8)?,
                generalizable_lesson: row.get(9)?,
                tools_used: row.get(10)?,
                tokens_used: row.get::<_, i64>(11)? as u64,
                duration_ms: row.get::<_, i64>(12)? as u64,
                consolidated: row.get(13)?,
                created_at: row.get(14)?,
            })
        });

        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn recent_episodes(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, tokens_used, duration_ms,
                    consolidated, created_at
             FROM episodes
             WHERE agent_id = ?1 AND project_id = ?2
             ORDER BY created_at DESC
             LIMIT ?3"
        )?;

        let rows = stmt.query_map(params![agent_id, project_id, limit as i64], |row| {
            Ok(EpisodeRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                agent_id: row.get(2)?,
                project_id: row.get(3)?,
                outcome: row.get(4)?,
                what_worked: row.get(5)?,
                what_failed: row.get(6)?,
                root_cause: row.get(7)?,
                strategy_for_next: row.get(8)?,
                generalizable_lesson: row.get(9)?,
                tools_used: row.get(10)?,
                tokens_used: row.get::<_, i64>(11)? as u64,
                duration_ms: row.get::<_, i64>(12)? as u64,
                consolidated: row.get(13)?,
                created_at: row.get(14)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn unconsolidated_episodes(&self) -> StoreResult<Vec<EpisodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, tokens_used, duration_ms,
                    consolidated, created_at
             FROM episodes
             WHERE consolidated = 0 AND generalizable_lesson IS NOT NULL
             ORDER BY created_at ASC"
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(EpisodeRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                agent_id: row.get(2)?,
                project_id: row.get(3)?,
                outcome: row.get(4)?,
                what_worked: row.get(5)?,
                what_failed: row.get(6)?,
                root_cause: row.get(7)?,
                strategy_for_next: row.get(8)?,
                generalizable_lesson: row.get(9)?,
                tools_used: row.get(10)?,
                tokens_used: row.get::<_, i64>(11)? as u64,
                duration_ms: row.get::<_, i64>(12)? as u64,
                consolidated: row.get(13)?,
                created_at: row.get(14)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn mark_episodes_consolidated(&self, ids: &[String]) -> StoreResult<()> {
        for id in ids {
            self.conn.execute(
                "UPDATE episodes SET consolidated = 1 WHERE id = ?1",
                params![id],
            )?;
        }
        Ok(())
    }

    pub fn count_episodes(&self) -> StoreResult<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM episodes",
            [],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_episode(id: &str, agent: &str, project: &str, lesson: Option<&str>) -> EpisodeRow {
        EpisodeRow {
            id: id.to_string(),
            task_id: "task-1".to_string(),
            agent_id: agent.to_string(),
            project_id: project.to_string(),
            outcome: r#"{"Pass":null}"#.to_string(),
            what_worked: r#"["good tests"]"#.to_string(),
            what_failed: "[]".to_string(),
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: lesson.map(|l| l.to_string()),
            tools_used: r#"["read_file","write_file"]"#.to_string(),
            tokens_used: 1000,
            duration_ms: 5000,
            consolidated: false,
            created_at: "2026-03-10T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn test_insert_and_get_episode() {
        let store = Store::open_in_memory().unwrap();
        let ep = make_episode("ep-1", "backend", "proj-1", Some("always check types"));
        store.insert_episode(&ep).unwrap();

        let found = store.get_episode("ep-1").unwrap().unwrap();
        assert_eq!(found.id, "ep-1");
        assert_eq!(found.agent_id, "backend");
        assert_eq!(found.generalizable_lesson.as_deref(), Some("always check types"));
    }

    #[test]
    fn test_get_episode_not_found() {
        let store = Store::open_in_memory().unwrap();
        let found = store.get_episode("nonexistent").unwrap();
        assert!(found.is_none());
    }

    #[test]
    fn test_recent_episodes_ordered_and_limited() {
        let store = Store::open_in_memory().unwrap();

        let mut ep1 = make_episode("ep-1", "backend", "proj-1", None);
        ep1.created_at = "2026-03-10T01:00:00Z".to_string();
        let mut ep2 = make_episode("ep-2", "backend", "proj-1", None);
        ep2.created_at = "2026-03-10T02:00:00Z".to_string();
        let mut ep3 = make_episode("ep-3", "backend", "proj-1", None);
        ep3.created_at = "2026-03-10T03:00:00Z".to_string();

        store.insert_episode(&ep1).unwrap();
        store.insert_episode(&ep2).unwrap();
        store.insert_episode(&ep3).unwrap();

        let recent = store.recent_episodes("backend", "proj-1", 2).unwrap();
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[0].id, "ep-3"); // most recent first
        assert_eq!(recent[1].id, "ep-2");
    }

    #[test]
    fn test_unconsolidated_episodes() {
        let store = Store::open_in_memory().unwrap();

        let ep1 = make_episode("ep-1", "backend", "proj-1", Some("lesson one"));
        let ep2 = make_episode("ep-2", "backend", "proj-1", None); // no lesson
        let mut ep3 = make_episode("ep-3", "backend", "proj-1", Some("lesson two"));
        ep3.consolidated = true; // already consolidated

        store.insert_episode(&ep1).unwrap();
        store.insert_episode(&ep2).unwrap();
        store.insert_episode(&ep3).unwrap();

        let uncons = store.unconsolidated_episodes().unwrap();
        assert_eq!(uncons.len(), 1); // only ep-1 (has lesson + not consolidated)
        assert_eq!(uncons[0].id, "ep-1");
    }

    #[test]
    fn test_mark_consolidated() {
        let store = Store::open_in_memory().unwrap();
        let ep = make_episode("ep-1", "backend", "proj-1", Some("lesson"));
        store.insert_episode(&ep).unwrap();

        let before = store.unconsolidated_episodes().unwrap();
        assert_eq!(before.len(), 1);

        store.mark_episodes_consolidated(&["ep-1".to_string()]).unwrap();

        let after = store.unconsolidated_episodes().unwrap();
        assert_eq!(after.len(), 0);
    }

    #[test]
    fn test_count_episodes() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.count_episodes().unwrap(), 0);

        store.insert_episode(&make_episode("ep-1", "backend", "proj-1", None)).unwrap();
        store.insert_episode(&make_episode("ep-2", "backend", "proj-1", None)).unwrap();

        assert_eq!(store.count_episodes().unwrap(), 2);
    }
}
```

- [ ] **Step 6: Add module to swx-store/src/lib.rs**

Add `pub mod episodes;` to `crates/swx-store/src/lib.rs`.

- [ ] **Step 7: Run all swx-store tests**

Run: `cargo test -p swx-store`
Expected: All tests pass (existing + 7 new episode tests)

- [ ] **Step 8: Commit**

```bash
git add crates/swx-store/
git commit -m "feat(swx-store): add episodes table and CRUD for episodic memory"
```

---

## Chunk 2: Episodic and Semantic Stores

### Task 3: Implement EpisodicStore in swx-memory

**Files:**
- Modify: `crates/swx-memory/src/episodic.rs`

- [ ] **Step 1: Write tests for EpisodicStore**

Replace the stub `crates/swx-memory/src/episodic.rs` with full implementation + tests:

```rust
use chrono::{DateTime, Utc};
use swx_store::db::Store;
use swx_store::episodes::EpisodeRow;
use tracing::debug;

use crate::{EpisodicMemory, MemoryError, Outcome, SharedStore};

pub struct EpisodicStore {
    store: SharedStore,
}

impl EpisodicStore {
    pub fn new(store: SharedStore) -> Self {
        Self { store }
    }

    /// Record a new episodic memory (reflection).
    pub fn record(&self, memory: &EpisodicMemory) -> Result<(), MemoryError> {
        let row = to_row(memory)?;
        let store = self.store.blocking_lock();
        store.insert_episode(&row)?;
        debug!("recorded episode {}", memory.id);
        Ok(())
    }

    /// Get a specific episode by ID.
    pub fn get(&self, id: &str) -> Result<Option<EpisodicMemory>, MemoryError> {
        let store = self.store.blocking_lock();
        let row = store.get_episode(id)?;
        row.map(|r| from_row(&r)).transpose()
    }

    /// Find recent episodes for a given agent and project.
    pub fn recent(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> Result<Vec<EpisodicMemory>, MemoryError> {
        let store = self.store.blocking_lock();
        let rows = store.recent_episodes(agent_id, project_id, limit)?;
        rows.iter().map(|r| from_row(r)).collect()
    }

    /// Find episodes with a generalizable lesson that haven't been consolidated.
    pub fn unconsolidated(&self) -> Result<Vec<EpisodicMemory>, MemoryError> {
        let store = self.store.blocking_lock();
        let rows = store.unconsolidated_episodes()?;
        rows.iter().map(|r| from_row(r)).collect()
    }

    /// Mark episodes as consolidated.
    pub fn mark_consolidated(&self, ids: &[String]) -> Result<(), MemoryError> {
        let store = self.store.blocking_lock();
        store.mark_episodes_consolidated(ids)?;
        Ok(())
    }

    /// Count total episodes.
    pub fn count(&self) -> Result<usize, MemoryError> {
        let store = self.store.blocking_lock();
        Ok(store.count_episodes()?)
    }
}

fn to_row(memory: &EpisodicMemory) -> Result<EpisodeRow, MemoryError> {
    Ok(EpisodeRow {
        id: memory.id.clone(),
        task_id: memory.task_id.clone(),
        agent_id: memory.agent_id.clone(),
        project_id: memory.project_id.clone(),
        outcome: serde_json::to_string(&memory.outcome)?,
        what_worked: serde_json::to_string(&memory.what_worked)?,
        what_failed: serde_json::to_string(&memory.what_failed)?,
        root_cause: memory.root_cause.clone(),
        strategy_for_next: memory.strategy_for_next.clone(),
        generalizable_lesson: memory.generalizable_lesson.clone(),
        tools_used: serde_json::to_string(&memory.tools_used)?,
        tokens_used: memory.tokens_used,
        duration_ms: memory.duration_ms,
        consolidated: memory.consolidated,
        created_at: memory.created_at.to_rfc3339(),
    })
}

fn from_row(row: &EpisodeRow) -> Result<EpisodicMemory, MemoryError> {
    Ok(EpisodicMemory {
        id: row.id.clone(),
        task_id: row.task_id.clone(),
        agent_id: row.agent_id.clone(),
        project_id: row.project_id.clone(),
        outcome: serde_json::from_str(&row.outcome)?,
        what_worked: serde_json::from_str(&row.what_worked)?,
        what_failed: serde_json::from_str(&row.what_failed)?,
        root_cause: row.root_cause.clone(),
        strategy_for_next: row.strategy_for_next.clone(),
        generalizable_lesson: row.generalizable_lesson.clone(),
        tools_used: serde_json::from_str(&row.tools_used)?,
        tokens_used: row.tokens_used,
        duration_ms: row.duration_ms,
        consolidated: row.consolidated,
        created_at: DateTime::parse_from_rfc3339(&row.created_at)
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::sync::Mutex;

    fn test_store() -> SharedStore {
        Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
    }

    fn make_memory(id: &str, lesson: Option<&str>) -> EpisodicMemory {
        EpisodicMemory {
            id: id.to_string(),
            task_id: "task-1".to_string(),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: Outcome::Pass,
            what_worked: vec!["good tests".to_string()],
            what_failed: vec![],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: lesson.map(|l| l.to_string()),
            tools_used: vec!["read_file".to_string()],
            tokens_used: 1000,
            duration_ms: 5000,
            consolidated: false,
            created_at: Utc::now(),
        }
    }

    #[test]
    fn test_record_and_get() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store);

        let memory = make_memory("ep-1", Some("always validate"));
        ep_store.record(&memory).unwrap();

        let found = ep_store.get("ep-1").unwrap().unwrap();
        assert_eq!(found.id, "ep-1");
        assert_eq!(found.generalizable_lesson.as_deref(), Some("always validate"));
        assert!(matches!(found.outcome, Outcome::Pass));
    }

    #[test]
    fn test_record_with_fail_outcome() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store);

        let mut memory = make_memory("ep-fail", None);
        memory.outcome = Outcome::Fail {
            reason: "type error".to_string(),
            stage: "compilation".to_string(),
        };
        ep_store.record(&memory).unwrap();

        let found = ep_store.get("ep-fail").unwrap().unwrap();
        match found.outcome {
            Outcome::Fail { reason, stage } => {
                assert_eq!(reason, "type error");
                assert_eq!(stage, "compilation");
            }
            _ => panic!("expected Fail outcome"),
        }
    }

    #[test]
    fn test_count() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store);

        assert_eq!(ep_store.count().unwrap(), 0);
        ep_store.record(&make_memory("ep-1", None)).unwrap();
        ep_store.record(&make_memory("ep-2", None)).unwrap();
        assert_eq!(ep_store.count().unwrap(), 2);
    }
}
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `cargo test -p swx-memory -- episodic`
Expected: 3 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/src/episodic.rs
git commit -m "feat(swx-memory): implement EpisodicStore wrapping swx-store"
```

---

### Task 4: Implement SemanticStore with LanceDB

**Files:**
- Modify: `crates/swx-memory/src/semantic.rs`

- [ ] **Step 1: Write full SemanticStore implementation with tests**

Replace `crates/swx-memory/src/semantic.rs`:

```rust
use std::path::Path;
use std::sync::Arc;

use arrow_array::types::Float32Type;
use arrow_array::{
    FixedSizeListArray, Float32Array, RecordBatch, RecordBatchIterator,
    StringArray, UInt32Array,
};
use arrow_schema::{DataType, Field, Schema};
use futures::TryStreamExt;
use tracing::debug;

use crate::MemoryError;

/// A generalized pattern extracted from multiple episodes.
#[derive(Debug, Clone)]
pub struct SemanticPattern {
    pub id: String,
    pub pattern_name: String,
    pub description: String,
    pub rule: String,
    pub confidence: f32,
    pub observation_count: u32,
    pub source_episodes: Vec<String>,
    pub projects: Vec<String>,
    pub vector: Vec<f32>,
    pub created_at: String,
    pub last_confirmed: String,
}

/// A search hit from semantic memory.
#[derive(Debug, Clone)]
pub struct PatternHit {
    pub pattern: SemanticPattern,
    pub score: f32,
}

const TABLE_NAME: &str = "semantic_patterns";

/// LanceDB-backed semantic memory store.
pub struct SemanticStore {
    db: lancedb::Connection,
    dimensions: usize,
}

impl SemanticStore {
    /// Open (or create) the LanceDB semantic_patterns table.
    pub async fn open(db_path: &Path, dimensions: usize) -> Result<Self, MemoryError> {
        let db = lancedb::connect(db_path.to_str().unwrap_or("memory_vectors"))
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open LanceDB: {e}")))?;

        let store = Self { db, dimensions };

        let tables = store.db.table_names()
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to list tables: {e}")))?;

        if !tables.contains(&TABLE_NAME.to_string()) {
            store.create_table().await?;
        }

        Ok(store)
    }

    fn schema(&self) -> Arc<Schema> {
        Arc::new(Schema::new(vec![
            Field::new("id", DataType::Utf8, false),
            Field::new("pattern_name", DataType::Utf8, false),
            Field::new("description", DataType::Utf8, false),
            Field::new("rule", DataType::Utf8, false),
            Field::new("confidence", DataType::Float32, false),
            Field::new("observation_count", DataType::UInt32, false),
            Field::new("source_episodes", DataType::Utf8, false), // JSON array
            Field::new("projects", DataType::Utf8, false),        // JSON array
            Field::new(
                "vector",
                DataType::FixedSizeList(
                    Arc::new(Field::new("item", DataType::Float32, true)),
                    self.dimensions as i32,
                ),
                false,
            ),
            Field::new("created_at", DataType::Utf8, false),
            Field::new("last_confirmed", DataType::Utf8, false),
        ]))
    }

    async fn create_table(&self) -> Result<(), MemoryError> {
        self.db
            .create_empty_table(TABLE_NAME, self.schema())
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to create table: {e}")))?;
        debug!("created LanceDB table '{TABLE_NAME}'");
        Ok(())
    }

    fn pattern_to_batch(&self, pattern: &SemanticPattern) -> Result<RecordBatch, MemoryError> {
        let dim = self.dimensions as i32;
        let episodes_json = serde_json::to_string(&pattern.source_episodes)
            .map_err(|e| MemoryError::StoreError(format!("serialize error: {e}")))?;
        let projects_json = serde_json::to_string(&pattern.projects)
            .map_err(|e| MemoryError::StoreError(format!("serialize error: {e}")))?;

        let vectors = FixedSizeListArray::from_iter_primitive::<Float32Type, _, _>(
            std::iter::once(Some(pattern.vector.iter().map(|v| Some(*v)))),
            dim,
        );

        RecordBatch::try_new(
            self.schema(),
            vec![
                Arc::new(StringArray::from(vec![pattern.id.as_str()])),
                Arc::new(StringArray::from(vec![pattern.pattern_name.as_str()])),
                Arc::new(StringArray::from(vec![pattern.description.as_str()])),
                Arc::new(StringArray::from(vec![pattern.rule.as_str()])),
                Arc::new(Float32Array::from(vec![pattern.confidence])),
                Arc::new(UInt32Array::from(vec![pattern.observation_count])),
                Arc::new(StringArray::from(vec![episodes_json.as_str()])),
                Arc::new(StringArray::from(vec![projects_json.as_str()])),
                Arc::new(vectors),
                Arc::new(StringArray::from(vec![pattern.created_at.as_str()])),
                Arc::new(StringArray::from(vec![pattern.last_confirmed.as_str()])),
            ],
        )
        .map_err(|e| MemoryError::StoreError(format!("failed to create RecordBatch: {e}")))
    }

    /// Insert a new semantic pattern.
    pub async fn store(&self, pattern: &SemanticPattern) -> Result<(), MemoryError> {
        let batch = self.pattern_to_batch(pattern)?;
        let table = self.db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        table
            .add(RecordBatchIterator::new(vec![Ok(batch)], self.schema()))
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to add pattern: {e}")))?;

        debug!("stored pattern {}", pattern.id);
        Ok(())
    }

    /// Update an existing pattern by deleting and re-inserting.
    pub async fn update(&self, pattern: &SemanticPattern) -> Result<(), MemoryError> {
        let table = self.db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        let escaped_id = pattern.id.replace('\'', "''");
        table
            .delete(&format!("id = '{escaped_id}'"))
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to delete old pattern: {e}")))?;

        self.store(pattern).await
    }

    /// Vector similarity search for patterns.
    pub async fn search(
        &self,
        vector: &[f32],
        top_k: usize,
        project_filter: Option<&str>,
    ) -> Result<Vec<PatternHit>, MemoryError> {
        let table = self.db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        use lancedb::query::{ExecutableQuery, QueryBase};

        let mut query = table.vector_search(vector)
            .map_err(|e| MemoryError::StoreError(format!("vector search failed: {e}")))?;
        query = query.limit(top_k);
        if let Some(f) = project_filter {
            query = query.only_if(f);
        }

        let batches: Vec<RecordBatch> = query
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("search execute failed: {e}")))?
            .try_collect()
            .await
            .map_err(|e| MemoryError::StoreError(format!("search collect failed: {e}")))?;

        let mut hits = Vec::new();
        for batch in &batches {
            let ids = batch.column_by_name("id").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let names = batch.column_by_name("pattern_name").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let descs = batch.column_by_name("description").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let rules = batch.column_by_name("rule").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confs = batch.column_by_name("confidence").and_then(|c| c.as_any().downcast_ref::<Float32Array>());
            let counts = batch.column_by_name("observation_count").and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let episodes_col = batch.column_by_name("source_episodes").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let projects_col = batch.column_by_name("projects").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let created = batch.column_by_name("created_at").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confirmed = batch.column_by_name("last_confirmed").and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let distances = batch.column_by_name("_distance").and_then(|c| c.as_any().downcast_ref::<Float32Array>());

            let (Some(ids), Some(names), Some(descs), Some(rules), Some(confs),
                 Some(counts), Some(episodes_col), Some(projects_col), Some(created), Some(confirmed)) =
                (ids, names, descs, rules, confs, counts, episodes_col, projects_col, created, confirmed)
            else {
                continue;
            };

            for i in 0..batch.num_rows() {
                let source_episodes: Vec<String> = serde_json::from_str(episodes_col.value(i)).unwrap_or_default();
                let projects: Vec<String> = serde_json::from_str(projects_col.value(i)).unwrap_or_default();
                let distance = distances.map(|d| d.value(i)).unwrap_or(0.0);

                hits.push(PatternHit {
                    pattern: SemanticPattern {
                        id: ids.value(i).to_string(),
                        pattern_name: names.value(i).to_string(),
                        description: descs.value(i).to_string(),
                        rule: rules.value(i).to_string(),
                        confidence: confs.value(i),
                        observation_count: counts.value(i),
                        source_episodes,
                        projects,
                        vector: Vec::new(), // Don't return full vector in search results
                        created_at: created.value(i).to_string(),
                        last_confirmed: confirmed.value(i).to_string(),
                    },
                    score: 1.0 / (1.0 + distance),
                });
            }
        }

        Ok(hits)
    }

    /// Count total patterns.
    pub async fn count(&self) -> Result<usize, MemoryError> {
        let table = self.db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;
        table.count_rows(None)
            .await
            .map_err(|e| MemoryError::StoreError(format!("count failed: {e}")))
    }

    /// Drop and recreate the table.
    pub async fn reset(&self) -> Result<(), MemoryError> {
        let _ = self.db.drop_table(TABLE_NAME, &[]).await;
        self.create_table().await?;
        debug!("reset table '{TABLE_NAME}'");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn random_vector(dim: usize, seed: u64) -> Vec<f32> {
        let mut state = seed;
        (0..dim).map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            (state as f32 / u64::MAX as f32) * 2.0 - 1.0
        }).collect()
    }

    fn make_pattern(id: &str, name: &str, vector: Vec<f32>) -> SemanticPattern {
        SemanticPattern {
            id: id.to_string(),
            pattern_name: name.to_string(),
            description: format!("Description for {name}"),
            rule: format!("Always {name}"),
            confidence: 0.8,
            observation_count: 3,
            source_episodes: vec!["ep-1".to_string(), "ep-2".to_string()],
            projects: vec!["proj-1".to_string()],
            vector,
            created_at: "2026-03-10T00:00:00Z".to_string(),
            last_confirmed: "2026-03-10T00:00:00Z".to_string(),
        }
    }

    #[tokio::test]
    async fn test_open_creates_table() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }

    #[tokio::test]
    async fn test_store_and_count() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let p = make_pattern("p1", "check types", random_vector(128, 1));
        store.store(&p).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 1);
    }

    #[tokio::test]
    async fn test_search_returns_results() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let vec1 = random_vector(128, 42);
        let p1 = make_pattern("p1", "target pattern", vec1.clone());
        let p2 = make_pattern("p2", "other pattern", random_vector(128, 99));
        store.store(&p1).await.unwrap();
        store.store(&p2).await.unwrap();

        let hits = store.search(&vec1, 1, None).await.unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].pattern.id, "p1");
        assert!(hits[0].score > 0.0);
    }

    #[tokio::test]
    async fn test_update_replaces_pattern() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let vec1 = random_vector(128, 1);
        let mut p = make_pattern("p1", "original", vec1.clone());
        store.store(&p).await.unwrap();

        p.pattern_name = "updated".to_string();
        p.observation_count = 5;
        store.update(&p).await.unwrap();

        assert_eq!(store.count().await.unwrap(), 1);
        let hits = store.search(&vec1, 1, None).await.unwrap();
        assert_eq!(hits[0].pattern.pattern_name, "updated");
        assert_eq!(hits[0].pattern.observation_count, 5);
    }

    #[tokio::test]
    async fn test_reset_clears_all() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        store.store(&make_pattern("p1", "test", random_vector(128, 1))).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 1);

        store.reset().await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }
}
```

- [ ] **Step 2: Run tests**

Run: `PROTOC=... cargo test -p swx-memory -- semantic`
Expected: 5 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/src/semantic.rs
git commit -m "feat(swx-memory): implement SemanticStore with LanceDB vector storage"
```

---

## Chunk 3: Skills and Consolidation

### Task 5: Implement SkillRegistry

**Files:**
- Modify: `crates/swx-memory/src/skills.rs`

- [ ] **Step 1: Write full SkillRegistry implementation with tests**

Replace `crates/swx-memory/src/skills.rs`:

```rust
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use crate::MemoryError;

/// Metadata for a discoverable skill (Stage 1: Discovery).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub trigger: Option<String>,
    pub version: u32,
    pub path: PathBuf,
    pub success_rate: Option<f32>,
    pub invocation_count: u32,
}

/// YAML frontmatter from SKILL.md.
#[derive(Debug, Deserialize)]
struct SkillFrontmatter {
    name: String,
    description: String,
    #[serde(default)]
    owner: Option<String>,
    #[serde(default)]
    trigger: Option<String>,
    #[serde(default = "default_version")]
    version: u32,
}

fn default_version() -> u32 { 1 }

pub struct SkillRegistry {
    skills: HashMap<String, SkillMeta>,
}

impl SkillRegistry {
    /// Load skills from global and project skill directories.
    /// Project skills override global skills with the same ID.
    pub fn load(
        global_path: &Path,
        project_path: Option<&Path>,
    ) -> Result<Self, MemoryError> {
        let mut skills = HashMap::new();

        // Load global skills first.
        if global_path.is_dir() {
            Self::load_from_dir(global_path, &mut skills)?;
        }

        // Project skills override global.
        if let Some(pp) = project_path {
            if pp.is_dir() {
                Self::load_from_dir(pp, &mut skills)?;
            }
        }

        debug!("loaded {} skills", skills.len());
        Ok(Self { skills })
    }

    fn load_from_dir(
        dir: &Path,
        skills: &mut HashMap<String, SkillMeta>,
    ) -> Result<(), MemoryError> {
        let entries = std::fs::read_dir(dir)
            .map_err(|e| MemoryError::SkillError(format!("failed to read {}: {e}", dir.display())))?;

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }

            let skill_md = path.join("SKILL.md");
            if !skill_md.exists() {
                continue;
            }

            match Self::parse_skill_md(&skill_md) {
                Ok(meta) => {
                    debug!("loaded skill: {}", meta.id);
                    skills.insert(meta.id.clone(), meta);
                }
                Err(e) => {
                    warn!("failed to parse {}: {e}", skill_md.display());
                }
            }
        }

        Ok(())
    }

    fn parse_skill_md(path: &Path) -> Result<SkillMeta, MemoryError> {
        let content = std::fs::read_to_string(path)
            .map_err(|e| MemoryError::SkillError(format!("failed to read {}: {e}", path.display())))?;

        // Extract YAML frontmatter between --- delimiters.
        let frontmatter = Self::extract_frontmatter(&content)
            .ok_or_else(|| MemoryError::SkillError(
                format!("no YAML frontmatter in {}", path.display())
            ))?;

        let fm: SkillFrontmatter = serde_json::from_value(
            serde_json::to_value(
                // Parse YAML-like frontmatter as key: value pairs.
                Self::parse_simple_yaml(&frontmatter)
            ).map_err(|e| MemoryError::SkillError(format!("frontmatter error: {e}")))?
        ).map_err(|e| MemoryError::SkillError(format!("frontmatter parse error: {e}")))?;

        // Skill ID is the directory name.
        let id = path.parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        Ok(SkillMeta {
            id,
            name: fm.name,
            description: fm.description,
            owner: fm.owner.unwrap_or_else(|| "any".to_string()),
            trigger: fm.trigger,
            version: fm.version,
            path: path.to_path_buf(),
            success_rate: None,
            invocation_count: 0,
        })
    }

    fn extract_frontmatter(content: &str) -> Option<String> {
        let content = content.trim();
        if !content.starts_with("---") {
            return None;
        }
        let rest = &content[3..];
        let end = rest.find("---")?;
        Some(rest[..end].trim().to_string())
    }

    fn parse_simple_yaml(yaml: &str) -> HashMap<String, serde_json::Value> {
        let mut map = HashMap::new();
        for line in yaml.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            if let Some((key, val)) = line.split_once(':') {
                let key = key.trim().to_string();
                let val = val.trim();
                // Try to parse as number first, then string.
                if let Ok(n) = val.parse::<u64>() {
                    map.insert(key, serde_json::Value::Number(n.into()));
                } else {
                    map.insert(key, serde_json::Value::String(val.to_string()));
                }
            }
        }
        map
    }

    pub fn all(&self) -> Vec<&SkillMeta> {
        self.skills.values().collect()
    }

    pub fn get(&self, id: &str) -> Option<&SkillMeta> {
        self.skills.get(id)
    }

    pub fn for_agent(&self, agent_id: &str) -> Vec<&SkillMeta> {
        self.skills.values()
            .filter(|s| s.owner == agent_id || s.owner == "any")
            .collect()
    }

    /// Load the full SKILL.md body (Stage 2: Activation).
    pub fn load_body(&self, id: &str) -> Result<String, MemoryError> {
        let meta = self.skills.get(id)
            .ok_or_else(|| MemoryError::SkillError(format!("skill not found: {id}")))?;

        let content = std::fs::read_to_string(&meta.path)
            .map_err(|e| MemoryError::SkillError(format!("failed to read {}: {e}", meta.path.display())))?;

        // Return everything after the closing --- of frontmatter.
        if let Some(pos) = content.find("---") {
            let rest = &content[pos + 3..];
            if let Some(pos2) = rest.find("---") {
                return Ok(rest[pos2 + 3..].trim().to_string());
            }
        }
        Ok(content)
    }

    pub fn record_invocation(&mut self, id: &str, success: bool) {
        if let Some(meta) = self.skills.get_mut(id) {
            meta.invocation_count += 1;
            let total = meta.invocation_count as f32;
            let current_rate = meta.success_rate.unwrap_or(1.0);
            let success_val = if success { 1.0 } else { 0.0 };
            meta.success_rate = Some(current_rate + (success_val - current_rate) / total);
        }
    }

    pub fn count(&self) -> usize {
        self.skills.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_skill_dir(parent: &Path, name: &str, frontmatter: &str, body: &str) {
        let dir = parent.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let content = format!("---\n{frontmatter}\n---\n\n{body}");
        std::fs::write(dir.join("SKILL.md"), content).unwrap();
    }

    #[test]
    fn test_load_skills_from_directory() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(), "code-verify",
            "name: code-change-verification\ndescription: Run lint and test\nowner: tester\ntrigger: code_changed\nversion: 1",
            "# Verification\nRun all checks.",
        );
        create_skill_dir(
            dir.path(), "docs-sync",
            "name: docs-sync\ndescription: Sync documentation\nowner: docs",
            "# Docs Sync\nAudit docs.",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.count(), 2);

        let skill = registry.get("code-verify").unwrap();
        assert_eq!(skill.name, "code-change-verification");
        assert_eq!(skill.owner, "tester");
        assert_eq!(skill.trigger.as_deref(), Some("code_changed"));
        assert_eq!(skill.version, 1);
    }

    #[test]
    fn test_project_skills_override_global() {
        let global = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();

        create_skill_dir(
            global.path(), "code-verify",
            "name: code-verify-global\ndescription: Global version\nowner: tester",
            "Global body",
        );
        create_skill_dir(
            project.path(), "code-verify",
            "name: code-verify-project\ndescription: Project version\nowner: tester",
            "Project body",
        );

        let registry = SkillRegistry::load(global.path(), Some(project.path())).unwrap();
        assert_eq!(registry.count(), 1);
        assert_eq!(registry.get("code-verify").unwrap().name, "code-verify-project");
    }

    #[test]
    fn test_for_agent() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(dir.path(), "s1", "name: s1\ndescription: d1\nowner: tester", "");
        create_skill_dir(dir.path(), "s2", "name: s2\ndescription: d2\nowner: backend", "");
        create_skill_dir(dir.path(), "s3", "name: s3\ndescription: d3\nowner: any", "");

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let tester_skills = registry.for_agent("tester");
        // s1 (owner=tester) + s3 (owner=any)
        assert_eq!(tester_skills.len(), 2);
    }

    #[test]
    fn test_load_body() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(dir.path(), "my-skill", "name: my-skill\ndescription: test", "This is the body content.");

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let body = registry.load_body("my-skill").unwrap();
        assert_eq!(body, "This is the body content.");
    }

    #[test]
    fn test_record_invocation() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(dir.path(), "s1", "name: s1\ndescription: d\nowner: any", "");

        let mut registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.get("s1").unwrap().invocation_count, 0);

        registry.record_invocation("s1", true);
        registry.record_invocation("s1", false);
        registry.record_invocation("s1", true);

        let meta = registry.get("s1").unwrap();
        assert_eq!(meta.invocation_count, 3);
        assert!(meta.success_rate.is_some());
    }

    #[test]
    fn test_skip_dirs_without_skill_md() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("no-skill")).unwrap();
        std::fs::write(dir.path().join("no-skill/README.md"), "not a skill").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.count(), 0);
    }

    #[test]
    fn test_load_nonexistent_directory() {
        let registry = SkillRegistry::load(Path::new("/nonexistent"), None).unwrap();
        assert_eq!(registry.count(), 0);
    }
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-memory -- skills`
Expected: 7 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/src/skills.rs
git commit -m "feat(swx-memory): implement SkillRegistry with filesystem loading"
```

---

### Task 6: Implement Consolidator

**Files:**
- Modify: `crates/swx-memory/src/consolidate.rs`

- [ ] **Step 1: Write full Consolidator implementation with tests**

Replace `crates/swx-memory/src/consolidate.rs`:

```rust
use std::sync::Arc;

use swx_index::embed::EmbeddingProvider;
use tracing::debug;

use crate::{EpisodicMemory, MemoryError};
use crate::semantic::SemanticPattern;

const SIMILARITY_THRESHOLD: f32 = 0.85;

pub struct Consolidator {
    embedder: Arc<dyn EmbeddingProvider>,
}

impl Consolidator {
    pub fn new(embedder: Arc<dyn EmbeddingProvider>) -> Self {
        Self { embedder }
    }

    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider> {
        &self.embedder
    }

    /// Consolidate episodic memories into semantic patterns.
    ///
    /// Algorithm:
    /// 1. Filter episodes with a generalizable_lesson
    /// 2. Embed each lesson text
    /// 3. Group by cosine similarity (threshold 0.85, greedy single-linkage)
    /// 4. For each group with 2+ episodes: create a SemanticPattern
    pub async fn consolidate(
        &self,
        episodes: &[EpisodicMemory],
    ) -> Result<Vec<SemanticPattern>, MemoryError> {
        // Step 1: Filter episodes with lessons.
        let with_lessons: Vec<&EpisodicMemory> = episodes.iter()
            .filter(|e| e.generalizable_lesson.is_some())
            .collect();

        if with_lessons.is_empty() {
            return Ok(Vec::new());
        }

        // Step 2: Embed lesson texts.
        let texts: Vec<String> = with_lessons.iter()
            .map(|e| e.generalizable_lesson.clone().unwrap())
            .collect();
        let embeddings = self.embedder.embed(&texts).await?;

        // Step 3: Greedy single-linkage clustering.
        let groups = cluster_by_similarity(&embeddings, SIMILARITY_THRESHOLD);

        // Step 4: Synthesize patterns from groups with 2+ members.
        let now = chrono::Utc::now().to_rfc3339();
        let mut patterns = Vec::new();

        for group in groups {
            if group.len() < 2 {
                continue;
            }

            let group_episodes: Vec<&EpisodicMemory> = group.iter()
                .map(|&i| with_lessons[i])
                .collect();

            let group_embeddings: Vec<&Vec<f32>> = group.iter()
                .map(|&i| &embeddings[i])
                .collect();

            // Pattern name: first lesson truncated to 80 chars.
            let first_lesson = group_episodes[0].generalizable_lesson.as_deref().unwrap();
            let pattern_name = if first_lesson.len() > 80 {
                format!("{}...", &first_lesson[..77])
            } else {
                first_lesson.to_string()
            };

            // Description: unique lessons joined.
            let mut unique_lessons: Vec<&str> = group_episodes.iter()
                .filter_map(|e| e.generalizable_lesson.as_deref())
                .collect();
            unique_lessons.dedup();
            let description = unique_lessons.join("; ");

            // Rule: most common lesson (first in sorted frequency).
            let rule = first_lesson.to_string();

            // Confidence: min(1.0, count / 5.0)
            let observation_count = group.len() as u32;
            let confidence = (observation_count as f32 / 5.0).min(1.0);

            // Source episodes.
            let source_episodes: Vec<String> = group_episodes.iter()
                .map(|e| e.id.clone())
                .collect();

            // Projects.
            let mut projects: Vec<String> = group_episodes.iter()
                .map(|e| e.project_id.clone())
                .collect();
            projects.sort();
            projects.dedup();

            // Mean vector (normalized).
            let vector = mean_vector(&group_embeddings);

            patterns.push(SemanticPattern {
                id: ulid::Ulid::new().to_string(),
                pattern_name,
                description,
                rule,
                confidence,
                observation_count,
                source_episodes,
                projects,
                vector,
                created_at: now.clone(),
                last_confirmed: now.clone(),
            });
        }

        debug!("consolidated {} episodes into {} patterns", with_lessons.len(), patterns.len());
        Ok(patterns)
    }
}

/// Greedy single-linkage clustering by cosine similarity.
/// Returns groups as vectors of indices into the input.
fn cluster_by_similarity(embeddings: &[Vec<f32>], threshold: f32) -> Vec<Vec<usize>> {
    let n = embeddings.len();
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut assigned = vec![false; n];

    for i in 0..n {
        if assigned[i] {
            continue;
        }

        let mut group = vec![i];
        assigned[i] = true;

        // Find all unassigned items similar to the group centroid.
        for j in (i + 1)..n {
            if assigned[j] {
                continue;
            }
            let sim = cosine_similarity(&embeddings[i], &embeddings[j]);
            if sim >= threshold {
                group.push(j);
                assigned[j] = true;
            }
        }

        groups.push(group);
    }

    groups
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm_a == 0.0 || norm_b == 0.0 {
        return 0.0;
    }
    dot / (norm_a * norm_b)
}

fn mean_vector(vectors: &[&Vec<f32>]) -> Vec<f32> {
    if vectors.is_empty() {
        return Vec::new();
    }
    let dim = vectors[0].len();
    let n = vectors.len() as f32;
    let mut mean = vec![0.0f32; dim];
    for v in vectors {
        for (i, val) in v.iter().enumerate() {
            mean[i] += val;
        }
    }
    // Normalize to unit length.
    let norm: f32 = mean.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut mean {
            *x /= norm;
        }
    }
    mean
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Outcome;

    fn make_episode(id: &str, lesson: &str) -> EpisodicMemory {
        EpisodicMemory {
            id: id.to_string(),
            task_id: "task-1".to_string(),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: Outcome::Pass,
            what_worked: vec![],
            what_failed: vec![],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some(lesson.to_string()),
            tools_used: vec![],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn test_cosine_similarity_identical() {
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![1.0, 0.0, 0.0];
        let sim = cosine_similarity(&a, &b);
        assert!((sim - 1.0).abs() < 0.001);
    }

    #[test]
    fn test_cosine_similarity_orthogonal() {
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![0.0, 1.0, 0.0];
        let sim = cosine_similarity(&a, &b);
        assert!(sim.abs() < 0.001);
    }

    #[test]
    fn test_cluster_identical_vectors() {
        let embeddings = vec![
            vec![1.0, 0.0, 0.0],
            vec![1.0, 0.0, 0.0],
            vec![1.0, 0.0, 0.0],
        ];
        let groups = cluster_by_similarity(&embeddings, 0.85);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].len(), 3);
    }

    #[test]
    fn test_cluster_distinct_vectors() {
        let embeddings = vec![
            vec![1.0, 0.0, 0.0],
            vec![0.0, 1.0, 0.0],
            vec![0.0, 0.0, 1.0],
        ];
        let groups = cluster_by_similarity(&embeddings, 0.85);
        assert_eq!(groups.len(), 3); // each in its own group
    }

    #[test]
    fn test_mean_vector_normalized() {
        let v1 = vec![1.0, 0.0];
        let v2 = vec![0.0, 1.0];
        let mean = mean_vector(&[&v1, &v2]);
        let norm: f32 = mean.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 0.01);
    }

    #[tokio::test]
    async fn test_consolidate_groups_similar_lessons() {
        // Use MockProvider which gives deterministic vectors from text.
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        // Same lesson text → same vector → should cluster.
        let episodes = vec![
            make_episode("ep-1", "always check return types"),
            make_episode("ep-2", "always check return types"),
            make_episode("ep-3", "always check return types"),
        ];

        let patterns = consolidator.consolidate(&episodes).await.unwrap();
        assert_eq!(patterns.len(), 1);
        assert_eq!(patterns[0].observation_count, 3);
        assert_eq!(patterns[0].source_episodes.len(), 3);
        assert!((patterns[0].confidence - 0.6).abs() < 0.01); // 3/5 = 0.6
    }

    #[tokio::test]
    async fn test_consolidate_skips_single_episodes() {
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        // Each has unique text → unique vector → no clusters ≥ 2.
        let episodes = vec![
            make_episode("ep-1", "lesson alpha"),
            make_episode("ep-2", "lesson beta"),
            make_episode("ep-3", "lesson gamma"),
        ];

        let patterns = consolidator.consolidate(&episodes).await.unwrap();
        assert!(patterns.is_empty(), "single-member groups should be skipped");
    }

    #[tokio::test]
    async fn test_consolidate_empty_input() {
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        let patterns = consolidator.consolidate(&[]).await.unwrap();
        assert!(patterns.is_empty());
    }
}
```

- [ ] **Step 2: Run tests**

Run: `PROTOC=... cargo test -p swx-memory -- consolidate`
Expected: 7 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/src/consolidate.rs
git commit -m "feat(swx-memory): implement Consolidator with embedding-based clustering"
```

---

## Chunk 4: Facade and Integration

### Task 7: Wire up MemoryStore facade

**Files:**
- Modify: `crates/swx-memory/src/lib.rs`

- [ ] **Step 1: Add facade test**

Add to the bottom of `crates/swx-memory/src/lib.rs`:

```rust
#[cfg(test)]
mod facade_tests {
    use super::*;
    use swx_index::embed::MockProvider;

    #[tokio::test]
    async fn test_memory_store_creation() {
        let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store, embedder, db_dir.path(), skills_dir.path(), None,
        ).await.unwrap();

        assert_eq!(mem.episodic().count().unwrap(), 0);
        assert_eq!(mem.semantic().count().await.unwrap(), 0);
        assert_eq!(mem.skills().count(), 0);
    }

    #[tokio::test]
    async fn test_run_consolidation() {
        let store_arc = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store_arc.clone(), embedder, db_dir.path(), skills_dir.path(), None,
        ).await.unwrap();

        // Record 3 episodes with same lesson.
        for i in 0..3 {
            let ep = EpisodicMemory {
                id: format!("ep-{i}"),
                task_id: format!("task-{i}"),
                agent_id: "backend".to_string(),
                project_id: "proj-1".to_string(),
                outcome: Outcome::Pass,
                what_worked: vec!["tests passed".to_string()],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some("always validate input types".to_string()),
                tools_used: vec!["read_file".to_string()],
                tokens_used: 500,
                duration_ms: 3000,
                consolidated: false,
                created_at: chrono::Utc::now(),
            };
            mem.episodic().record(&ep).unwrap();
        }

        // Run consolidation.
        let count = mem.run_consolidation().await.unwrap();
        assert_eq!(count, 1, "should produce 1 pattern from 3 similar episodes");

        // Episodes should be marked consolidated.
        let uncons = mem.episodic().unconsolidated().unwrap();
        assert!(uncons.is_empty(), "all episodes should be consolidated");

        // Pattern should be searchable.
        assert_eq!(mem.semantic().count().await.unwrap(), 1);
    }
}
```

- [ ] **Step 2: Run tests**

Run: `PROTOC=... cargo test -p swx-memory -- facade_tests`
Expected: 2 tests pass

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/src/lib.rs
git commit -m "feat(swx-memory): wire up MemoryStore facade with consolidation"
```

---

### Task 8: Integration tests

**Files:**
- Create: `crates/swx-memory/tests/integration.rs`

- [ ] **Step 1: Write end-to-end integration test**

```rust
use std::sync::Arc;
use tokio::sync::Mutex;

use swx_index::embed::MockProvider;
use swx_memory::*;
use swx_store::db::Store;

#[tokio::test]
async fn test_end_to_end_memory_cycle() {
    let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
    let embedder = Arc::new(MockProvider::new(128));
    let db_dir = tempfile::tempdir().unwrap();
    let skills_dir = tempfile::tempdir().unwrap();

    // Create a skill directory.
    let skill_path = skills_dir.path().join("code-verify");
    std::fs::create_dir_all(&skill_path).unwrap();
    std::fs::write(
        skill_path.join("SKILL.md"),
        "---\nname: code-change-verification\ndescription: Run lint and test\nowner: tester\ntrigger: code_changed\n---\n\n# Verification\nRun all checks.",
    ).unwrap();

    let mem = MemoryStore::new(
        store.clone(),
        embedder.clone(),
        db_dir.path(),
        skills_dir.path(),
        None,
    ).await.unwrap();

    // 1. Verify skill loaded.
    assert_eq!(mem.skills().count(), 1);
    let skill = mem.skills().get("code-verify").unwrap();
    assert_eq!(skill.name, "code-change-verification");

    // 2. Record multiple episodes.
    for i in 0..4 {
        let ep = EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: if i < 3 { Outcome::Pass } else {
                Outcome::Fail { reason: "type error".into(), stage: "compile".into() }
            },
            what_worked: vec!["TDD".to_string()],
            what_failed: if i == 3 { vec!["forgot types".to_string()] } else { vec![] },
            root_cause: if i == 3 { Some("missing generics".into()) } else { None },
            strategy_for_next: None,
            generalizable_lesson: Some("always annotate generic types".to_string()),
            tools_used: vec!["write_file".to_string(), "run_command".to_string()],
            tokens_used: 1000 + i as u64 * 100,
            duration_ms: 5000,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        mem.episodic().record(&ep).unwrap();
    }

    assert_eq!(mem.episodic().count().unwrap(), 4);

    // 3. Check recent episodes.
    let recent = mem.episodic().recent("backend", "proj-1", 2).unwrap();
    assert_eq!(recent.len(), 2);

    // 4. Run consolidation.
    let pattern_count = mem.run_consolidation().await.unwrap();
    assert!(pattern_count >= 1, "should create at least 1 pattern");

    // 5. All episodes marked consolidated.
    let uncons = mem.episodic().unconsolidated().unwrap();
    assert!(uncons.is_empty());

    // 6. Search semantic memory.
    let query_vec = embedder.embed_query("generic type annotations").await.unwrap();
    let hits = mem.semantic().search(&query_vec, 5, None).await.unwrap();
    assert!(!hits.is_empty(), "should find the consolidated pattern");
    assert!(hits[0].score > 0.0);

    // 7. Context assembly.
    let ctx = mem.context_for_task(
        "implement a new feature with generics",
        "backend",
        "proj-1",
        3,
        5,
    ).await.unwrap();

    assert!(!ctx.episodes.is_empty(), "should have recent episodes");
    // Patterns may or may not match depending on mock embedding similarity.
    // Skills should include tester-owned and "any"-owned skills.
}
```

- [ ] **Step 2: Run integration tests**

Run: `PROTOC=... cargo test -p swx-memory --test integration`
Expected: 1 test passes

- [ ] **Step 3: Commit**

```bash
git add crates/swx-memory/tests/
git commit -m "test(swx-memory): add end-to-end integration test"
```

---

### Task 9: Update CLAUDE.md and workspace docs

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add swx-memory to CLAUDE.md**

In the "Build and Test" section, add:
```
cargo test -p swx-memory
```

In the Architecture section, after the swx-index bullet, add:
```
- **swx-memory** — Agent memory subsystem. `EpisodicStore` for task reflections (SQLite via swx-store), `SemanticStore` for generalized patterns (LanceDB vectors), `SkillRegistry` for filesystem-based skill loading. `Consolidator` groups similar episodes into semantic patterns via embedding similarity. `MemoryStore` facade provides unified `context_for_task()` retrieval. Depends on `swx-store` for SQLite and `swx-index` for `EmbeddingProvider`.
```

- [ ] **Step 2: Run all workspace tests**

Run: `PROTOC=... cargo test --workspace`
Expected: All tests pass

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add swx-memory crate to CLAUDE.md"
```
