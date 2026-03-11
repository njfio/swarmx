# Memory Subsystem (swx-memory) Design Spec

**Date:** 2026-03-10
**Status:** Approved
**Crate:** `swx-memory`
**PRD Sections:** §5.2, §5.5, §6.1, §6.2, §14, §21

---

## 1. Purpose

The `swx-memory` crate provides a unified memory interface for the SwarmX agent system. It manages episodic memory (per-task reflections), semantic memory (generalized patterns), and a skill registry (discoverable workflow packages). Together these enable agents to learn from past tasks, apply accumulated knowledge, and activate relevant skills.

## 2. Architecture Overview

```
┌─────────────────────────────────────────────┐
│                MemoryStore                   │
│           (unified retrieval facade)         │
├──────────┬──────────────┬───────────────────┤
│ Episodic │   Semantic   │  SkillRegistry    │
│  Store   │    Store     │                   │
├──────────┼──────────────┼───────────────────┤
│ SQLite   │   LanceDB    │  Filesystem       │
│(swx-store│  (embedded)  │  (~/.swx/skills/, │
│ episodes │              │  .swx/skills/)    │
│  table)  │              │                   │
└──────────┴──────────────┴───────────────────┘
```

Three storage backends unified behind a single facade:
- **EpisodicStore** — SQLite via swx-store for structured task reflections
- **SemanticStore** — LanceDB with embeddings for pattern similarity search
- **SkillRegistry** — Filesystem-based skill loading with in-memory index

## 3. Module Structure

```
crates/swx-memory/
├── Cargo.toml
├── src/
│   ├── lib.rs           — MemoryStore facade, MemoryError, re-exports
│   ├── episodic.rs      — EpisodicStore: CRUD for reflections in SQLite
│   ├── semantic.rs      — SemanticStore: LanceDB-backed pattern storage + search
│   ├── skills.rs        — SkillRegistry: filesystem loading, search, versioning
│   └── consolidate.rs   — Consolidator: episodic → semantic transformation
└── tests/
    └── integration.rs   — End-to-end memory cycle tests
```

## 4. Dependencies

| Dependency | Purpose |
|-----------|---------|
| swx-core | TaskId, AgentId types |
| swx-store | SharedStore for SQLite (episodes table) |
| swx-index | EmbeddingProvider trait for vectorizing patterns |
| lancedb = "0.26" | Vector storage for semantic memory |
| arrow-array = "57", arrow-schema = "57" | Arrow record batches |
| rusqlite | Direct access for episode queries (via swx-store) |
| serde, serde_json | Serialization |
| chrono, ulid | Timestamps and IDs |
| tokio | Async runtime |
| tracing | Logging |
| futures | Stream processing for LanceDB queries |

## 5. Types

### 5.1 Episodic Memory

```rust
/// Outcome of a task execution.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Outcome {
    Pass,
    Fail { reason: String, stage: String },
}

/// A reflection recorded after task completion.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicMemory {
    pub id: String,                           // ULID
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
    pub skills_invoked: Vec<String>,      // skill IDs used during the task
    pub tokens_used: u64,
    pub duration_ms: u64,
    pub consolidated: bool,
    pub created_at: DateTime<Utc>,
}
```

Storage: SQLite `episodes` table (new table added to swx-store schema).

**Sync-in-async bridging:** `EpisodicStore` is synchronous (matching swx-store's rusqlite). It uses `tokio::sync::Mutex::blocking_lock()` to access the `SharedStore` without blocking the async runtime. This follows the existing pattern in swx-actors where `SharedStore = Arc<Mutex<Store>>`.

### 5.2 Semantic Memory

```rust
/// A generalized pattern extracted from multiple episodes.
#[derive(Debug, Clone)]
pub struct SemanticPattern {
    pub id: String,                           // ULID
    pub pattern_name: String,
    pub description: String,
    pub rule: String,
    pub confidence: f32,                      // 0.0–1.0
    pub observation_count: u32,
    pub source_episodes: Vec<String>,         // episode IDs
    pub projects: Vec<String>,                // project IDs
    pub vector: Vec<f32>,                     // embedding
    pub created_at: String,                   // RFC 3339
    pub last_confirmed: String,               // RFC 3339
}

/// A search hit from semantic memory.
#[derive(Debug, Clone)]
pub struct PatternHit {
    pub pattern: SemanticPattern,
    pub score: f32,                           // similarity score [0, 1]
}
```

Storage: LanceDB `semantic_patterns` table with vector index.

### 5.3 Skill Metadata

```rust
/// Metadata for a discoverable skill (Stage 1: Discovery).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillMeta {
    pub id: String,                           // skill name (kebab-case)
    pub name: String,
    pub description: String,
    pub owner: String,                        // owning agent ID
    pub trigger: Option<String>,              // trigger condition
    pub version: u32,
    pub path: PathBuf,                        // SKILL.md location
    pub scripts: Vec<PathBuf>,                // scripts/ directory entries
    pub references: Vec<PathBuf>,             // references/ directory entries
    pub success_rate: Option<f32>,
    pub invocation_count: u32,
}
```

Storage: In-memory HashMap loaded from filesystem at startup.

### 5.4 Unified Context

```rust
/// Memory context assembled for an agent working on a task.
pub struct MemoryContext {
    pub episodes: Vec<EpisodicMemory>,        // recent similar task reflections
    pub patterns: Vec<PatternHit>,            // relevant semantic patterns
    pub skills: Vec<SkillMeta>,               // triggered/relevant skills
}
```

### 5.5 Errors

```rust
#[derive(Debug, thiserror::Error)]
pub enum MemoryError {
    #[error("SQLite error: {0}")]
    SqliteError(#[from] swx_store::db::StoreError),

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
```

## 6. API

### 6.1 EpisodicStore

```rust
impl EpisodicStore {
    /// Create from a SharedStore (wraps SQLite).
    pub fn new(store: SharedStore) -> Result<Self, MemoryError>;

    /// Record a new episodic memory (reflection).
    pub fn record(&self, memory: &EpisodicMemory) -> Result<(), MemoryError>;

    /// Get a specific episode by ID.
    pub fn get(&self, id: &str) -> Result<Option<EpisodicMemory>, MemoryError>;

    /// Find recent episodes for a given agent and project.
    /// Returns up to `limit` episodes ordered by created_at DESC.
    pub fn recent(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> Result<Vec<EpisodicMemory>, MemoryError>;

    /// Find episodes with a generalizable lesson that haven't been consolidated.
    pub fn unconsolidated(&self) -> Result<Vec<EpisodicMemory>, MemoryError>;

    /// Mark episodes as consolidated.
    pub fn mark_consolidated(&self, ids: &[String]) -> Result<(), MemoryError>;

    /// Count total episodes.
    pub fn count(&self) -> Result<usize, MemoryError>;
}
```

### 6.2 SemanticStore

```rust
impl SemanticStore {
    /// Open (or create) the LanceDB semantic_patterns table.
    pub async fn open(
        db_path: &Path,
        dimensions: usize,
    ) -> Result<Self, MemoryError>;

    /// Insert a new semantic pattern with its embedding vector.
    pub async fn store(&self, pattern: &SemanticPattern) -> Result<(), MemoryError>;

    /// Update an existing pattern (delete-by-id + re-insert, matching swx-index pattern).
    pub async fn update(&self, pattern: &SemanticPattern) -> Result<(), MemoryError>;

    /// Semantic similarity search for patterns matching a query vector.
    pub async fn search(
        &self,
        vector: &[f32],
        top_k: usize,
        project_filter: Option<&str>,
    ) -> Result<Vec<PatternHit>, MemoryError>;

    /// Get a pattern by ID.
    pub async fn get(&self, id: &str) -> Result<Option<SemanticPattern>, MemoryError>;

    /// Count total patterns.
    pub async fn count(&self) -> Result<usize, MemoryError>;

    /// Reset (drop and recreate table).
    pub async fn reset(&self) -> Result<(), MemoryError>;
}
```

### 6.3 SkillRegistry

```rust
impl SkillRegistry {
    /// Load skills from global and project skill directories.
    /// Project skills override global skills with the same ID.
    pub fn load(
        global_path: &Path,    // ~/.swx/skills/
        project_path: Option<&Path>,  // {project}/.swx/skills/
    ) -> Result<Self, MemoryError>;

    /// Get all loaded skills.
    pub fn all(&self) -> Vec<&SkillMeta>;

    /// Get a skill by ID.
    pub fn get(&self, id: &str) -> Option<&SkillMeta>;

    /// Find skills owned by a specific agent.
    pub fn for_agent(&self, agent_id: &str) -> Vec<&SkillMeta>;

    /// Load the full SKILL.md body for a specific skill (Stage 2: Activation).
    pub fn load_body(&self, id: &str) -> Result<String, MemoryError>;

    /// Record a skill invocation (updates invocation_count).
    pub fn record_invocation(&mut self, id: &str, success: bool);

    /// Count loaded skills.
    pub fn count(&self) -> usize;
}
```

### 6.4 Consolidator

```rust
impl Consolidator {
    /// Create a consolidator with an embedding provider for similarity grouping.
    pub fn new(embedder: Arc<dyn EmbeddingProvider>) -> Self;

    /// Consolidate unconsolidated episodes into semantic patterns.
    ///
    /// Algorithm:
    /// 1. Filter episodes with a `generalizable_lesson`
    /// 2. Embed each lesson text
    /// 3. Group by cosine similarity (threshold 0.85)
    /// 4. For each group: create/update a SemanticPattern with
    ///    combined observations, averaged confidence, merged source episodes
    ///
    /// Returns new or updated patterns.
    pub async fn consolidate(
        &self,
        episodes: &[EpisodicMemory],
    ) -> Result<Vec<SemanticPattern>, MemoryError>;
}
```

### 6.5 MemoryStore (Facade)

```rust
impl MemoryStore {
    /// Create the unified memory store.
    pub async fn new(
        store: SharedStore,
        embedder: Arc<dyn EmbeddingProvider>,
        db_path: &Path,
        global_skills_path: &Path,
        project_skills_path: Option<&Path>,
    ) -> Result<Self, MemoryError>;

    /// Assemble memory context for a task.
    ///
    /// 1. Fetches recent episodic memories for the agent/project
    /// 2. Embeds the task description and searches semantic memory
    /// 3. Returns triggered/relevant skills
    pub async fn context_for_task(
        &self,
        task_description: &str,
        agent_id: &str,
        project_id: &str,
        episode_limit: usize,
        pattern_limit: usize,
    ) -> Result<MemoryContext, MemoryError>;

    /// Access episodic store directly.
    pub fn episodic(&self) -> &EpisodicStore;

    /// Access semantic store directly.
    pub fn semantic(&self) -> &SemanticStore;

    /// Access skill registry directly.
    pub fn skills(&self) -> &SkillRegistry;

    /// Run consolidation: gather unconsolidated episodes, consolidate, store patterns.
    pub async fn run_consolidation(&self) -> Result<usize, MemoryError>;
}
```

## 7. SQLite Schema Addition

New table added to `swx-store` schema initialization:

```sql
CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    outcome TEXT NOT NULL,          -- JSON: {"Pass":null} or {"Fail":{"reason":"...","stage":"..."}}
    what_worked TEXT NOT NULL,      -- JSON array
    what_failed TEXT NOT NULL,      -- JSON array
    root_cause TEXT,
    strategy_for_next TEXT,
    generalizable_lesson TEXT,
    tools_used TEXT NOT NULL,       -- JSON array
    skills_invoked TEXT NOT NULL DEFAULT '[]',  -- JSON array
    tokens_used INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    consolidated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL        -- RFC 3339
);

CREATE INDEX IF NOT EXISTS idx_episodes_task ON episodes(task_id);
CREATE INDEX IF NOT EXISTS idx_episodes_agent_project ON episodes(agent_id, project_id);
CREATE INDEX IF NOT EXISTS idx_episodes_consolidated ON episodes(consolidated);
```

## 8. LanceDB Schema

Table: `semantic_patterns`

| Column | Type | Description |
|--------|------|-------------|
| id | Utf8 | ULID primary key |
| pattern_name | Utf8 | Human-readable name |
| description | Utf8 | What this pattern is about |
| rule | Utf8 | Actionable rule text |
| confidence | Float32 | 0.0–1.0 |
| observation_count | UInt32 | How many episodes support this |
| source_episodes | Utf8 | JSON array of episode IDs |
| projects | Utf8 | JSON array of project IDs |
| vector | FixedSizeList[Float32] | Embedding vector |
| created_at | Utf8 | RFC 3339 |
| last_confirmed | Utf8 | RFC 3339 |

## 9. Skill File Format

Skills follow the existing `.agents/skills/` format from the SSA spec:

```
{skill-name}/
├── SKILL.md         # Manifest with YAML frontmatter + instructions
├── scripts/         # Shell scripts (optional)
├── references/      # Supporting docs (optional)
└── assets/          # Templates, fixtures (optional)
```

SKILL.md frontmatter (parsed by SkillRegistry):

```yaml
---
name: code-change-verification
description: Run format/lint/typecheck/test stack after code changes
owner: tester
trigger: code_changed
version: 1
---
```

The registry parses only the frontmatter at load time (Stage 1: Discovery). The full body is loaded on demand via `load_body()` (Stage 2: Activation).

## 10. Consolidation Algorithm

The `Consolidator` transforms episodic memories into semantic patterns without LLM calls:

1. **Filter**: Select episodes with a non-empty `generalizable_lesson`
2. **Embed**: Vectorize each lesson text using the `EmbeddingProvider`
3. **Cluster**: Group by cosine similarity (threshold 0.85) using greedy single-linkage:
   - For each episode, find the closest existing group centroid
   - If similarity >= 0.85, add to that group
   - Otherwise, start a new group
4. **Synthesize**: For each group with 2+ episodes:
   - `pattern_name`: First episode's lesson (truncated to 80 chars)
   - `description`: Concatenation of unique lessons
   - `rule`: Most common lesson in the group
   - `confidence`: `min(1.0, observation_count / 5.0)` — reaches 1.0 at 5 observations
   - `observation_count`: Group size
   - `source_episodes`: All episode IDs in the group
   - `vector`: Mean of all episode vectors (normalized)

Single-episode groups are skipped (not enough evidence for a pattern).

**Batch-local clustering:** Each `consolidate()` call clusters only the provided episodes (not the full semantic store). Confidence accumulates across runs via `MemoryStore::run_consolidation()`, which can later be enhanced to merge new patterns with existing stored patterns by searching the semantic store for similar patterns before inserting.

## 11. PRD Deviations

| PRD Feature | Implementation | Reason |
|-------------|---------------|--------|
| Strong ID types (TaskId, AgentId, ProjectId) | String IDs in EpisodicMemory | Simpler serialization; callers convert with `.to_string()` at API boundary. Strong types can be added later without schema changes since SQLite stores strings. |
| LLM-based consolidation | Embedding similarity + heuristics | YAGNI — LLM consolidation can layer on top via MemoryConsolidator actor |
| Evolution tracking | Deferred | Separate concern; will be its own crate |
| 30-day episodic archival | `consolidated` flag only, no deletion | Simpler; archival can be added later |
| Skill success_rate tracking | `record_invocation()` with success bool | Lightweight; full analytics deferred |
| `reflections` LanceDB table | Not separate; episodes in SQLite, patterns in LanceDB | Simpler; reflections are structured data better suited to SQLite |
| `solutions` LanceDB table | Deferred | Part of the AIDE/Solution Tree feature, not core memory |
| Human-readable markdown export (`~/.swx/memory/`) | Deferred | Low-priority UX feature; can be added as a `MemoryStore::export_markdown()` method later |
| Content-based episode retrieval | Deferred | `recent()` filters by agent/project. Content-based search can be added via semantic patterns' `source_episodes` linkage or a future episode embedding column |
| `skills` LanceDB table (vectorized skill descriptions) | Deferred | Small skill count makes in-memory HashMap sufficient for now |
| `.agents/skills/` tier in skill loading | Deferred | Only global + project tiers loaded; `.agents/skills/` can be added as a third `load()` parameter |

## 12. Testing Strategy

- **EpisodicStore**: CRUD tests with in-memory SQLite, unconsolidated query, mark consolidated
- **SemanticStore**: Insert, search, update, project filter with tempdir LanceDB + MockProvider
- **SkillRegistry**: Load from tempdir with mock SKILL.md files, override priority, body loading
- **Consolidator**: Synthetic episodes with known similarity, verify grouping and pattern creation
- **MemoryStore**: Integration test: record episodes → consolidate → search patterns → assemble context
- **Integration test**: Full cycle with realistic data
