# MemoryConsolidator Enhancement Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enhance the MemoryConsolidator to run periodically via Conductor trigger, merge duplicate patterns, archive old episodes, and export patterns as markdown.

**Architecture:** A new `ConsolidationAgent` actor in the `evolve/` module, triggered by the Conductor at a separate interval. It wraps existing `MemoryStore::run_consolidation()` and adds three new operations: pattern merging, episode archival, and markdown export. New SQL and MemoryStore methods support these operations.

**Tech Stack:** Rust, SQLite (rusqlite), LanceDB, tokio, serde, chrono

---

## Task 1: Message Types and Config

**Files:**
- Modify: `crates/swx-core/src/message.rs`
- Modify: `crates/swx-core/src/config.rs`

- [ ] **Step 1: Add Consolidate message types**

In `crates/swx-core/src/message.rs`, add to `MessageKind` after `ScaffoldEvolveComplete`:
```rust
    ConsolidateRequest,
    ConsolidateComplete,
```

Add to `MessagePayload` after `ScaffoldEvolveComplete { ... }`:
```rust
    ConsolidateRequest {
        trigger: String,
        project_id: String,
    },
    ConsolidateComplete {
        #[serde(default)]
        patterns_created: u32,
        #[serde(default)]
        patterns_merged: u32,
        #[serde(default)]
        episodes_archived: u32,
    },
```

Add 3 serde tests (same pattern as scaffold_evolve tests):
1. `consolidate_request_payload_serde`
2. `consolidate_complete_payload_serde`
3. `consolidate_request_message_roundtrip` (use `AgentId::MemoryConsolidator`)

- [ ] **Step 2: Add consolidation config fields to EvolutionConfig**

In `crates/swx-core/src/config.rs`, add fields to `EvolutionConfig`:
```rust
    #[serde(default = "default_consolidation_interval")]
    pub consolidation_interval: u32,
    #[serde(default = "default_archive_after_days")]
    pub archive_after_days: u32,
```

Add defaults:
```rust
fn default_consolidation_interval() -> u32 { 5 }
fn default_archive_after_days() -> u32 { 30 }
```

Update `Default` impl for `EvolutionConfig` to include both new fields.

Add test `evolution_config_consolidation_defaults` verifying interval=5 and archive_after_days=30.

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-core`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(swx-core): add Consolidate message types and config"
```

## Task 2: Episode Archival (swx-store + swx-memory)

**Files:**
- Modify: `crates/swx-store/src/episodes.rs`
- Modify: `crates/swx-memory/src/episodic.rs`

- [ ] **Step 1: Add `archive_old_episodes` to Store**

In `crates/swx-store/src/episodes.rs`, add method to `impl Store`:
```rust
    /// Mark old episodes with lessons as consolidated (archival).
    /// Returns the number of episodes archived.
    pub fn archive_old_episodes(&self, cutoff_date: &str) -> StoreResult<usize> {
        let count = self.conn.execute(
            "UPDATE episodes SET consolidated = 1
             WHERE consolidated = 0
             AND generalizable_lesson IS NOT NULL
             AND created_at < ?1",
            params![cutoff_date],
        )?;
        Ok(count)
    }
```

Add test `test_archive_old_episodes`:
- Insert 3 episodes: one old with lesson, one old without lesson, one recent with lesson
- Call `archive_old_episodes` with a cutoff between old and recent
- Assert only the old-with-lesson episode was archived
- Assert the recent episode and the no-lesson episode are untouched

- [ ] **Step 2: Add `archive_old_episodes` to EpisodicStore**

In `crates/swx-memory/src/episodic.rs`, add method:
```rust
    /// Archive episodes older than `days` that have generalizable lessons.
    pub async fn archive_old_episodes(&self, days: u32) -> Result<u32, MemoryError> {
        let cutoff = (chrono::Utc::now() - chrono::Duration::days(days as i64)).to_rfc3339();
        let store = self.store.lock().await;
        let count = store.archive_old_episodes(&cutoff)?;
        Ok(count as u32)
    }
```

Add test `test_archive_old_episodes` in episodic.rs tests.

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-store -- archive && cargo test -p swx-memory -- archive`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(swx-store, swx-memory): add episode archival"
```

## Task 3: Pattern Merging and Markdown Export (swx-memory)

**Files:**
- Modify: `crates/swx-memory/src/lib.rs`
- Modify: `crates/swx-memory/src/semantic.rs`

- [ ] **Step 1: Add `all_patterns` to SemanticStore**

In `crates/swx-memory/src/semantic.rs`, add method that retrieves all patterns (needed for merge logic):
```rust
    /// Retrieve all patterns including their vectors.
    pub async fn all_patterns(&self) -> Result<Vec<SemanticPattern>, MemoryError> {
        // Query all rows from the table, extract SemanticPattern for each
        // Similar to get() but for all rows, and DO include vectors
    }
```

Implementation: use `table.query().execute()` (no filter, no vector search), iterate all batches, extract vectors from the FixedSizeListArray column. Return full SemanticPattern with populated vector field.

Add test `test_all_patterns_returns_with_vectors`.

- [ ] **Step 2: Add `merge_similar_patterns` to MemoryStore**

In `crates/swx-memory/src/lib.rs`, add method:
```rust
    /// Merge similar patterns to prevent duplicates.
    /// Returns the number of patterns merged (removed).
    pub async fn merge_similar_patterns(&self) -> Result<u32, MemoryError> {
        let patterns = self.semantic.all_patterns().await?;
        if patterns.len() < 2 {
            return Ok(0);
        }

        let mut merged_count = 0u32;
        let mut to_delete: Vec<String> = Vec::new();

        for i in 0..patterns.len() {
            if to_delete.contains(&patterns[i].id) {
                continue;
            }
            for j in (i + 1)..patterns.len() {
                if to_delete.contains(&patterns[j].id) {
                    continue;
                }
                let sim = cosine_similarity(&patterns[i].vector, &patterns[j].vector);
                if sim >= 0.85 {
                    // Merge j into i: update i with combined data
                    let mut merged = patterns[i].clone();
                    merged.observation_count += patterns[j].observation_count;
                    merged.confidence = (merged.observation_count as f32 / 5.0).min(1.0);
                    // Union source episodes
                    for ep in &patterns[j].source_episodes {
                        if !merged.source_episodes.contains(ep) {
                            merged.source_episodes.push(ep.clone());
                        }
                    }
                    // Union projects
                    for p in &patterns[j].projects {
                        if !merged.projects.contains(p) {
                            merged.projects.push(p.clone());
                        }
                    }
                    // Average vectors
                    merged.vector = mean_vector_owned(&patterns[i].vector, &patterns[j].vector);
                    merged.last_confirmed = chrono::Utc::now().to_rfc3339();

                    self.semantic.update(&merged).await?;
                    to_delete.push(patterns[j].id.clone());
                    merged_count += 1;
                }
            }
        }

        // Delete merged patterns
        for id in &to_delete {
            self.semantic.delete(id).await?;
        }

        Ok(merged_count)
    }
```

Add helper functions (private in lib.rs):
```rust
fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    // Same as consolidate.rs
}

fn mean_vector_owned(a: &[f32], b: &[f32]) -> Vec<f32> {
    let mut result: Vec<f32> = a.iter().zip(b.iter()).map(|(x, y)| (x + y) / 2.0).collect();
    let norm: f32 = result.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut result {
            *x /= norm;
        }
    }
    result
}
```

Also add `delete` method to SemanticStore:
```rust
    pub async fn delete(&self, id: &str) -> Result<(), MemoryError> {
        let table = self.db.open_table(TABLE_NAME).execute().await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;
        let escaped_id = id.replace('\'', "''");
        table.delete(&format!("id = '{escaped_id}'")).await
            .map_err(|e| MemoryError::StoreError(format!("failed to delete pattern: {e}")))?;
        Ok(())
    }
```

Add tests:
- `test_merge_similar_patterns` — two similar patterns → merged, count decremented
- `test_merge_dissimilar_patterns` — two different patterns → no merge

- [ ] **Step 3: Add `export_patterns_markdown` to MemoryStore**

In `crates/swx-memory/src/lib.rs`, add method:
```rust
    /// Export all semantic patterns as human-readable markdown files.
    /// Returns the number of files written.
    pub async fn export_patterns_markdown(&self, path: &std::path::Path) -> Result<usize, MemoryError> {
        let patterns = self.semantic.all_patterns().await?;
        if patterns.is_empty() {
            return Ok(0);
        }

        std::fs::create_dir_all(path)?;

        for pattern in &patterns {
            let content = format_pattern_markdown(pattern);
            let file_path = path.join(format!("{}.md", pattern.id));
            std::fs::write(&file_path, content)?;
        }

        Ok(patterns.len())
    }
```

Add helper:
```rust
fn format_pattern_markdown(pattern: &SemanticPattern) -> String {
    let projects = pattern.projects.join(", ");
    let episodes = pattern.source_episodes.iter()
        .map(|id| format!("- {id}"))
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        "# {name}\n\n\
         **Confidence:** {conf:.0}% ({count} observations)\n\
         **Last confirmed:** {confirmed}\n\
         **Projects:** {projects}\n\n\
         ## Rule\n\n\
         {rule}\n\n\
         ## Description\n\n\
         {desc}\n\n\
         ## Source Episodes\n\n\
         {episodes}\n",
        name = pattern.pattern_name,
        conf = pattern.confidence * 100.0,
        count = pattern.observation_count,
        confirmed = pattern.last_confirmed,
        projects = projects,
        rule = pattern.rule,
        desc = pattern.description,
        episodes = episodes,
    )
}
```

Add tests:
- `test_export_patterns_markdown` — create pattern, export, verify file contents
- `test_format_pattern_markdown` — verify format output

- [ ] **Step 4: Run tests**

Run: `PROTOC=... cargo test -p swx-memory`

- [ ] **Step 5: Commit**

```bash
git commit -m "feat(swx-memory): add pattern merging, deletion, and markdown export"
```

## Task 4: ConsolidationAgent Actor

**Files:**
- Create: `crates/swx-actors/src/evolve/consolidation_agent.rs`
- Modify: `crates/swx-actors/src/evolve/mod.rs`

- [ ] **Step 1: Create consolidation_agent.rs**

The actor follows the same pattern as SkillEvolver/ScaffoldEvolver:

```rust
use std::path::PathBuf;
use std::sync::Arc;

use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_memory::MemoryStore;

use crate::actor::Actor;

pub struct ConsolidationAgent {
    state: AgentState,
    memory: Arc<MemoryStore>,
    config: EvolutionConfig,
    export_path: PathBuf,
}

impl ConsolidationAgent {
    pub fn new(
        memory: Arc<MemoryStore>,
        config: EvolutionConfig,
        export_path: PathBuf,
    ) -> Self {
        Self {
            state: AgentState::Idle,
            memory,
            config,
            export_path,
        }
    }
}

#[async_trait::async_trait]
impl Actor for ConsolidationAgent {
    fn id(&self) -> AgentId {
        AgentId::MemoryConsolidator
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (_trigger, _project_id) = match msg.payload {
            MessagePayload::ConsolidateRequest { trigger, project_id } => (trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, "ConsolidationAgent processing request");
        self.state = AgentState::Executing;

        // 1. Run existing consolidation (cluster → new patterns → mark episodes)
        let patterns_created = match self.memory.run_consolidation().await {
            Ok(count) => count as u32,
            Err(e) => {
                tracing::warn!(error = %e, "consolidation failed");
                0
            }
        };

        // 2. Merge similar patterns (deduplicate)
        let patterns_merged = match self.memory.merge_similar_patterns().await {
            Ok(count) => count,
            Err(e) => {
                tracing::warn!(error = %e, "pattern merge failed");
                0
            }
        };

        // 3. Archive old episodes
        let episodes_archived = match self.memory.episodic().archive_old_episodes(self.config.archive_after_days).await {
            Ok(count) => count,
            Err(e) => {
                tracing::warn!(error = %e, "episode archival failed");
                0
            }
        };

        // 4. Export patterns as markdown
        if let Err(e) = self.memory.export_patterns_markdown(&self.export_path).await {
            tracing::warn!(error = %e, "markdown export failed");
        }

        tracing::info!(
            created = patterns_created,
            merged = patterns_merged,
            archived = episodes_archived,
            "consolidation complete"
        );

        self.state = AgentState::Idle;
        Ok(vec![complete_message(task_id, patterns_created, patterns_merged, episodes_archived)])
    }
}

fn complete_message(task_id: TaskId, created: u32, merged: u32, archived: u32) -> Message {
    Message::new(
        AgentId::MemoryConsolidator,
        AgentId::Conductor,
        MessageKind::ConsolidateComplete,
        task_id,
        MessagePayload::ConsolidateComplete {
            patterns_created: created,
            patterns_merged: merged,
            episodes_archived: archived,
        },
    )
}
```

Note: `MemoryStore` must be wrapped in `Arc` since the ConsolidationAgent needs shared access. Add `Arc<MemoryStore>` usage. The MemoryStore methods take `&self` (immutable reference) which works through Arc.

- [ ] **Step 2: Update evolve/mod.rs**

Add `pub mod consolidation_agent;` and `pub use consolidation_agent::ConsolidationAgent;`

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors -- consolidation`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(swx-actors): add ConsolidationAgent actor"
```

## Task 5: Conductor Integration

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add consolidation counter and trigger**

Add field: `tasks_since_consolidation: u32`
Initialize to 0 in `new()`.

Add `send_consolidate_request()` helper:
```rust
    async fn send_consolidate_request(&self, task: &Task) {
        if !self.agents.contains_key(&AgentId::MemoryConsolidator) {
            return;
        }
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::MemoryConsolidator,
            MessageKind::ConsolidateRequest,
            task.id,
            MessagePayload::ConsolidateRequest {
                trigger: "periodic".into(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent(&msg).await;
    }
```

Add trigger in `advance_through_gate5()` after scaffold evolution check:
```rust
        self.tasks_since_consolidation += 1;
        if self.tasks_since_consolidation >= self.evolution_config.consolidation_interval {
            self.tasks_since_consolidation = 0;
            self.send_consolidate_request(task).await;
        }
```

Also increment in `escalate_to_arbiter_hold()`.

Handle `ConsolidateRequest`/`ConsolidateComplete` in message loop:
```rust
    MessageKind::ConsolidateRequest => {
        warn!("unexpected ConsolidateRequest received by conductor");
    }
    MessageKind::ConsolidateComplete => {
        if let MessagePayload::ConsolidateComplete {
            patterns_created, patterns_merged, episodes_archived,
        } = &msg.payload {
            info!(
                from = %msg.from,
                created = patterns_created,
                merged = patterns_merged,
                archived = episodes_archived,
                "consolidation complete"
            );
        }
    }
```

- [ ] **Step 2: Run tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(swx-actors): integrate ConsolidationAgent into Conductor"
```

## Task 6: Integration Tests and Docs

**Files:**
- Create: `crates/swx-actors/tests/consolidation_agent_test.rs`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Create integration tests**

4 tests following the pattern from scaffold_evolver_test.rs:

1. `consolidation_agent_returns_zero_when_no_episodes` — empty store → 0/0/0
2. `consolidation_agent_ignores_non_consolidate_messages` — TaskAssign → empty vec
3. `consolidation_agent_runs_full_cycle` — insert episodes, run consolidation, verify patterns_created > 0
4. `consolidation_agent_archives_old_episodes` — insert old episodes, verify episodes_archived > 0

The key difference from evolver tests: ConsolidationAgent requires `Arc<MemoryStore>`, not separate store/gateway. Test setup:
```rust
async fn setup_memory_store(store: SharedStore) -> Arc<MemoryStore> {
    let embedder = Arc::new(MockProvider::new(128));
    let db_dir = tempfile::tempdir().unwrap();
    let skills_dir = tempfile::tempdir().unwrap();
    Arc::new(MemoryStore::new(
        store, embedder, db_dir.path(), skills_dir.path(), None
    ).await.unwrap())
}
```

Note: The tempdir handles must be kept alive for the duration of the test (store them in the test or use a wrapper struct).

- [ ] **Step 2: Update CLAUDE.md**

In the swx-actors Evolve module description, add `ConsolidationAgent` after ScaffoldEvolver:
```
, `ConsolidationAgent` (periodic memory consolidation — clusters episodic memories into semantic patterns, merges duplicates, archives old episodes, exports markdown).
```

In Message Flow diagram, add:
```
                               +→ ConsolidationAgent (periodic, every K tasks)
```

- [ ] **Step 3: Run full workspace tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 4: Commit**

```bash
git commit -m "test(swx-actors): add ConsolidationAgent integration tests"
git commit -m "docs: update CLAUDE.md with ConsolidationAgent"
```
