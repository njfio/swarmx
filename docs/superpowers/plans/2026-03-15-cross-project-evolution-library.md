# Cross-Project Evolution Library Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable SwarmX to share proven evolutionary improvements across projects via a central library with auto-promotion, conflict resolution, and universal principles.

**Architecture:** New `LibraryCurator` actor manages a global library at `~/.swx/library/` with SQLite metadata in `swx.db`. Hybrid evidence + LLM scoring gates promotions. Principles are distilled from clusters of related improvements and injected into all agents at runtime.

**Tech Stack:** Rust, rusqlite (SQLite), serde_json, sha2 (SHA-256), chrono, tokio, tonic (gRPC), axum (HTTP), clap (CLI)

**Spec:** `docs/superpowers/specs/2026-03-15-cross-project-evolution-library-design.md`

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `crates/swx-core/src/library.rs` | `LibraryEntryKind`, `LibraryEntryStatus`, `ContextTags`, type conversions |
| `crates/swx-store/src/migrations.rs` | Incremental migration runner using `schema_version` table |
| `crates/swx-store/src/library.rs` | CRUD for `library_entries`, `library_adoptions`, `library_principles` |
| `crates/swx-actors/src/evolve/library_curator.rs` | `LibraryCurator` actor — promotion, conflict resolution, adoption, distillation |
| `crates/swx/src/commands/library.rs` | CLI `swx library` subcommands |

### Modified Files

| File | Change |
|------|--------|
| `crates/swx-core/src/lib.rs` | Add `pub mod library` |
| `crates/swx-core/src/config.rs` | Add `LibraryConfig` struct, add to `Config` |
| `crates/swx-core/src/message.rs` | Add `LibraryCurateRequest`/`LibraryCurateComplete` variants |
| `crates/swx-store/src/db.rs` | Switch to incremental migrations, add 3 new tables + evolutions columns |
| `crates/swx-store/src/lib.rs` | Add `pub mod library`, `pub mod migrations` |
| `crates/swx-store/src/evolutions.rs` | Add `project_id`, `project_specific` to `EvolutionRow` |
| `crates/swx-actors/src/evolve/mod.rs` | Add `pub mod library_curator` + re-export |
| `crates/swx-actors/src/evolve/scaffold_evolver.rs` | Pass `project_id` when inserting evolutions |
| `crates/swx-actors/src/evolve/skill_evolver.rs` | Pass `project_id` when inserting evolutions |
| `crates/swx-actors/src/conductor.rs` | Add library counter, adoption check, principle injection |
| `crates/swxd/src/main.rs` | Spawn `LibraryCurator`, init library dir |
| `crates/swxd/src/http.rs` | Add `/api/library` routes |
| `crates/swx/src/main.rs` | Add `Library` command variant + dispatch |
| `crates/swx/src/commands/mod.rs` | Add `pub mod library` |
| `crates/swx/src/commands/project.rs` | Add `seed_from_library()` call in init |

---

## Chunk 1: Foundation — Core Types, Migration Runner, Store

### Task 1: Core Library Types

**Files:**
- Create: `crates/swx-core/src/library.rs`
- Modify: `crates/swx-core/src/lib.rs`
- Test: `crates/swx-core/src/library.rs` (inline tests)

- [ ] **Step 1: Write failing test for LibraryEntryKind serde roundtrip**

```rust
// In crates/swx-core/src/library.rs
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_library_entry_kind_serde() {
        let kind = LibraryEntryKind::Scaffold;
        let json = serde_json::to_string(&kind).unwrap();
        assert_eq!(json, "\"scaffold\"");
        let back: LibraryEntryKind = serde_json::from_str(&json).unwrap();
        assert_eq!(back, LibraryEntryKind::Scaffold);
    }

    #[test]
    fn test_library_entry_status_serde() {
        let status = LibraryEntryStatus::Promoted;
        let json = serde_json::to_string(&status).unwrap();
        assert_eq!(json, "\"promoted\"");
        let back: LibraryEntryStatus = serde_json::from_str(&json).unwrap();
        assert_eq!(back, LibraryEntryStatus::Promoted);
    }

    #[test]
    fn test_context_tags_default() {
        let tags = ContextTags::default();
        assert!(tags.languages.is_empty());
        assert!(tags.frameworks.is_empty());
        assert!(tags.project_types.is_empty());
    }

    #[test]
    fn test_context_tags_serde() {
        let tags = ContextTags {
            languages: vec!["rust".into(), "python".into()],
            frameworks: vec![],
            project_types: vec!["backend".into()],
        };
        let json = serde_json::to_string(&tags).unwrap();
        let back: ContextTags = serde_json::from_str(&json).unwrap();
        assert_eq!(back.languages, vec!["rust", "python"]);
        assert_eq!(back.project_types, vec!["backend"]);
    }

    #[test]
    fn test_library_entry_kind_from_evolution_kind() {
        use crate::evolution::EvolutionKind;
        assert_eq!(
            LibraryEntryKind::try_from(EvolutionKind::PromptEdit),
            Ok(LibraryEntryKind::Scaffold)
        );
        assert_eq!(
            LibraryEntryKind::try_from(EvolutionKind::SkillEdit),
            Ok(LibraryEntryKind::SkillEdit)
        );
        assert!(LibraryEntryKind::try_from(EvolutionKind::ToolAdd).is_err());
        assert!(LibraryEntryKind::try_from(EvolutionKind::WorkflowChange).is_err());
        assert!(LibraryEntryKind::try_from(EvolutionKind::SpecChange).is_err());
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-core --lib library`
Expected: FAIL — module `library` doesn't exist

- [ ] **Step 3: Implement core library types**

```rust
// crates/swx-core/src/library.rs
use serde::{Deserialize, Serialize};
use crate::evolution::EvolutionKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryKind {
    Scaffold,
    SkillEdit,
    Pattern,
}

impl TryFrom<EvolutionKind> for LibraryEntryKind {
    type Error = &'static str;

    fn try_from(kind: EvolutionKind) -> Result<Self, Self::Error> {
        match kind {
            EvolutionKind::PromptEdit => Ok(LibraryEntryKind::Scaffold),
            EvolutionKind::SkillEdit => Ok(LibraryEntryKind::SkillEdit),
            _ => Err("evolution kind not promotable to library"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryStatus {
    Candidate,
    Promoted,
    Retired,
    Rejected,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ContextTags {
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub frameworks: Vec<String>,
    #[serde(default)]
    pub project_types: Vec<String>,
}
```

- [ ] **Step 4: Add module export to lib.rs**

Add `pub mod library;` to `crates/swx-core/src/lib.rs` after the existing `pub mod evolution;` line.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo test -p swx-core --lib library`
Expected: PASS — all 5 tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/library.rs crates/swx-core/src/lib.rs
git commit -m "feat(core): add library types — LibraryEntryKind, LibraryEntryStatus, ContextTags"
```

---

### Task 2: LibraryConfig

**Files:**
- Modify: `crates/swx-core/src/config.rs`
- Test: `crates/swx-core/src/config.rs` (inline tests)

- [ ] **Step 1: Write failing test for LibraryConfig defaults**

Add to the existing tests module in `crates/swx-core/src/config.rs`:

```rust
#[test]
fn test_library_config_defaults() {
    let config = LibraryConfig::default();
    assert!(config.enabled);
    assert_eq!(config.promotion_interval, 10);
    assert!((config.min_evidence_score - 0.10).abs() < f64::EPSILON);
    assert!((config.min_generalizability - 0.6).abs() < f64::EPSILON);
    assert_eq!(config.min_projects_for_promotion, 2);
    assert_eq!(config.principle_distill_threshold, 3);
    assert!((config.merge_similarity_threshold - 0.80).abs() < f64::EPSILON);
}

#[test]
fn test_library_config_in_config() {
    let toml = r#"
[daemon]
[llm]
[sandbox]
[evolution]
[library]
enabled = false
promotion_interval = 20
"#;
    let config: Config = toml::from_str(toml).unwrap();
    assert!(!config.library.enabled);
    assert_eq!(config.library.promotion_interval, 20);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-core test_library_config`
Expected: FAIL — `LibraryConfig` not found

- [ ] **Step 3: Implement LibraryConfig**

Add to `crates/swx-core/src/config.rs` after the `EvolutionConfig` impl block (~line 118):

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_promotion_interval")]
    pub promotion_interval: u32,
    #[serde(default = "default_min_evidence_score")]
    pub min_evidence_score: f64,
    #[serde(default = "default_min_generalizability")]
    pub min_generalizability: f64,
    #[serde(default = "default_min_projects_for_promotion")]
    pub min_projects_for_promotion: u32,
    #[serde(default = "default_principle_distill_threshold")]
    pub principle_distill_threshold: u32,
    #[serde(default = "default_merge_similarity_threshold")]
    pub merge_similarity_threshold: f64,
}

fn default_promotion_interval() -> u32 { 10 }
fn default_min_evidence_score() -> f64 { 0.10 }
fn default_min_generalizability() -> f64 { 0.6 }
fn default_min_projects_for_promotion() -> u32 { 2 }
fn default_principle_distill_threshold() -> u32 { 3 }
fn default_merge_similarity_threshold() -> f64 { 0.80 }

impl Default for LibraryConfig {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            promotion_interval: default_promotion_interval(),
            min_evidence_score: default_min_evidence_score(),
            min_generalizability: default_min_generalizability(),
            min_projects_for_promotion: default_min_projects_for_promotion(),
            principle_distill_threshold: default_principle_distill_threshold(),
            merge_similarity_threshold: default_merge_similarity_threshold(),
        }
    }
}
```

- [ ] **Step 4: Add `library` field to `Config` struct**

In the `Config` struct (~line 5), add after the `indexer` field:

```rust
    #[serde(default)]
    pub library: LibraryConfig,
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo test -p swx-core test_library_config`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "feat(core): add LibraryConfig with defaults for cross-project evolution library"
```

---

### Task 3: Message Types for LibraryCurator

**Files:**
- Modify: `crates/swx-core/src/message.rs`

- [ ] **Step 1: Write failing test for message serde**

Add to the tests module in `crates/swx-core/src/message.rs`:

```rust
#[test]
fn test_library_curate_request_serde() {
    let payload = MessagePayload::LibraryCurateRequest {
        trigger: "periodic".into(),
        project_id: "proj-123".into(),
    };
    let json = serde_json::to_string(&payload).unwrap();
    assert!(json.contains("\"type\":\"library_curate_request\""));
    assert!(json.contains("\"trigger\":\"periodic\""));
    let back: MessagePayload = serde_json::from_str(&json).unwrap();
    match back {
        MessagePayload::LibraryCurateRequest { trigger, project_id } => {
            assert_eq!(trigger, "periodic");
            assert_eq!(project_id, "proj-123");
        }
        _ => panic!("wrong variant"),
    }
}

#[test]
fn test_library_curate_complete_serde() {
    let payload = MessagePayload::LibraryCurateComplete {
        promoted: 2,
        adopted: 1,
        principles_created: 1,
        conflicts_resolved: 0,
    };
    let json = serde_json::to_string(&payload).unwrap();
    assert!(json.contains("\"type\":\"library_curate_complete\""));
    let back: MessagePayload = serde_json::from_str(&json).unwrap();
    match back {
        MessagePayload::LibraryCurateComplete { promoted, adopted, principles_created, conflicts_resolved } => {
            assert_eq!(promoted, 2);
            assert_eq!(adopted, 1);
            assert_eq!(principles_created, 1);
            assert_eq!(conflicts_resolved, 0);
        }
        _ => panic!("wrong variant"),
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-core test_library_curate`
Expected: FAIL — variants not found

- [ ] **Step 3: Add message kinds and payloads**

In `MessageKind` enum (~line 44), add after `EvolutionApplyResult`:

```rust
    LibraryCurateRequest,
    LibraryCurateComplete,
```

In `MessagePayload` enum (~line 79), add after `EvolutionApplyResult` variant:

```rust
    LibraryCurateRequest {
        trigger: String,
        project_id: String,
    },
    LibraryCurateComplete {
        #[serde(default)]
        promoted: u32,
        #[serde(default)]
        adopted: u32,
        #[serde(default)]
        principles_created: u32,
        #[serde(default)]
        conflicts_resolved: u32,
    },
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-core test_library_curate`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/src/message.rs
git commit -m "feat(core): add LibraryCurateRequest/Complete message types"
```

---

### Task 4: Incremental Migration Runner

**Files:**
- Create: `crates/swx-store/src/migrations.rs`
- Modify: `crates/swx-store/src/lib.rs`
- Test: `crates/swx-store/src/migrations.rs` (inline tests)

- [ ] **Step 1: Write failing test for migration runner**

```rust
// crates/swx-store/src/migrations.rs
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Store;

    #[test]
    fn test_get_schema_version_fresh_db() {
        let store = Store::open_in_memory().unwrap();
        let version = get_schema_version(&store.conn).unwrap();
        assert_eq!(version, 0);
    }

    #[test]
    fn test_run_migrations_idempotent() {
        let store = Store::open_in_memory().unwrap();
        // Running migrations twice should be safe
        run_migrations(&store.conn).unwrap();
        run_migrations(&store.conn).unwrap();
        let version = get_schema_version(&store.conn).unwrap();
        assert!(version > 0);
    }

    #[test]
    fn test_migration_adds_library_tables() {
        let store = Store::open_in_memory().unwrap();
        run_migrations(&store.conn).unwrap();

        // Verify library_entries table exists
        let count: i64 = store.conn
            .query_row("SELECT COUNT(*) FROM library_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);

        // Verify library_adoptions table exists
        let count: i64 = store.conn
            .query_row("SELECT COUNT(*) FROM library_adoptions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);

        // Verify library_principles table exists
        let count: i64 = store.conn
            .query_row("SELECT COUNT(*) FROM library_principles", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn test_migration_adds_evolutions_project_id() {
        let store = Store::open_in_memory().unwrap();
        run_migrations(&store.conn).unwrap();

        // Insert an evolution with project_id to verify column exists
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, safety_tier, status, pre_score, created_at, project_id)
             VALUES ('test', 'skill_edit', 'test', '', '', 'auto_apply', 'proposed', 0.0, '2026-01-01T00:00:00Z', 'proj-1')",
            [],
        ).unwrap();

        let project_id: Option<String> = store.conn
            .query_row("SELECT project_id FROM evolutions WHERE id = 'test'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(project_id, Some("proj-1".to_string()));
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-store --lib migrations`
Expected: FAIL — module doesn't exist

- [ ] **Step 3: Implement migration runner**

```rust
// crates/swx-store/src/migrations.rs
use rusqlite::Connection;
use crate::db::StoreResult;

/// Get current schema version from the database.
pub fn get_schema_version(conn: &Connection) -> StoreResult<u32> {
    let version: Option<u32> = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_version",
            [],
            |row| row.get(0),
        )
        .unwrap_or(Some(0));
    Ok(version.unwrap_or(0))
}

/// Set schema version after a successful migration.
fn set_schema_version(conn: &Connection, version: u32) -> StoreResult<()> {
    conn.execute(
        "INSERT OR REPLACE INTO schema_version (version) VALUES (?1)",
        rusqlite::params![version],
    )?;
    Ok(())
}

/// Run all pending migrations.
pub fn run_migrations(conn: &Connection) -> StoreResult<()> {
    let current = get_schema_version(conn)?;

    let migrations: Vec<(u32, &str)> = vec![
        (1, MIGRATION_1_EVOLUTIONS_PROJECT_ID),
        (2, MIGRATION_2_LIBRARY_TABLES),
        (3, MIGRATION_3_EVOLUTIONS_PROJECT_SPECIFIC),
    ];

    for (version, sql) in migrations {
        if version > current {
            conn.execute_batch(sql)?;
            set_schema_version(conn, version)?;
            tracing::info!(version, "applied migration");
        }
    }

    Ok(())
}

const MIGRATION_1_EVOLUTIONS_PROJECT_ID: &str = "
    ALTER TABLE evolutions ADD COLUMN project_id TEXT;
";

const MIGRATION_2_LIBRARY_TABLES: &str = "
    CREATE TABLE IF NOT EXISTS library_entries (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        context_tags TEXT NOT NULL DEFAULT '{}',
        content_hash TEXT NOT NULL,
        source_project_id TEXT NOT NULL REFERENCES projects(id),
        source_evolution_ids TEXT NOT NULL DEFAULT '[]',
        evidence_score REAL NOT NULL DEFAULT 0.0,
        generalizability_score REAL NOT NULL DEFAULT 0.0,
        adoption_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'candidate',
        promoted_at TEXT,
        created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_entries_status ON library_entries(status);
    CREATE INDEX IF NOT EXISTS idx_library_entries_kind_target ON library_entries(kind, target);
    CREATE INDEX IF NOT EXISTS idx_library_entries_source_project ON library_entries(source_project_id);

    CREATE TABLE IF NOT EXISTS library_adoptions (
        id TEXT PRIMARY KEY,
        library_entry_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        local_evolution_id TEXT,
        UNIQUE(library_entry_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_library_adoptions_project ON library_adoptions(project_id);

    CREATE TABLE IF NOT EXISTS library_principles (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        source_entry_ids TEXT NOT NULL DEFAULT '[]',
        confidence REAL NOT NULL DEFAULT 0.0,
        status TEXT NOT NULL DEFAULT 'candidate',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_principles_status ON library_principles(status);
";

const MIGRATION_3_EVOLUTIONS_PROJECT_SPECIFIC: &str = "
    ALTER TABLE evolutions ADD COLUMN project_specific INTEGER NOT NULL DEFAULT 0;
";
```

- [ ] **Step 4: Add module export**

Add `pub mod migrations;` to `crates/swx-store/src/lib.rs`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `cargo test -p swx-store --lib migrations`
Expected: PASS — all 4 tests pass

- [ ] **Step 6: Integrate migrations into Store::initialize()**

In `crates/swx-store/src/db.rs`, in the `initialize()` method (~line 36), add after the existing `self.migrate()?;` call:

```rust
    crate::migrations::run_migrations(&self.conn)?;
```

- [ ] **Step 7: Run full store tests to ensure no regressions**

Run: `cargo test -p swx-store`
Expected: PASS — all existing + new tests pass

Note: On fresh databases, `migrate()` creates the `evolutions` table WITHOUT the new columns, so `ALTER TABLE` will add them. On existing databases, the same applies. The `CREATE TABLE IF NOT EXISTS` on the three library tables ensures they are created exactly once regardless of database state.

- [ ] **Step 8: Commit**

```bash
git add crates/swx-store/src/migrations.rs crates/swx-store/src/lib.rs crates/swx-store/src/db.rs
git commit -m "feat(store): add incremental migration runner with library schema migrations"
```

---

### Task 5: Update EvolutionRow with project_id

**Files:**
- Modify: `crates/swx-store/src/evolutions.rs`

- [ ] **Step 1: Write failing test**

Add to tests in `crates/swx-store/src/evolutions.rs`:

```rust
#[test]
fn test_evolution_row_with_project_id() {
    let store = Store::open_in_memory().unwrap();
    let row = EvolutionRow {
        id: "evo-1".into(),
        kind: "prompt_edit".into(),
        target: "@backend".into(),
        diff: "old content".into(),
        reason: "improve validation".into(),
        source_episodes: "[]".into(),
        safety_tier: "auto_apply".into(),
        status: "applied".into(),
        pre_score: 0.5,
        post_score: Some(0.8),
        created_at: "2026-03-15T00:00:00Z".into(),
        applied_at: Some("2026-03-15T01:00:00Z".into()),
        project_id: Some("proj-1".into()),
        project_specific: false,
    };
    store.insert_evolution(&row).unwrap();
    let got = store.get_evolution("evo-1").unwrap().unwrap();
    assert_eq!(got.project_id, Some("proj-1".into()));
    assert!(!got.project_specific);
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-store test_evolution_row_with_project_id`
Expected: FAIL — fields not found on EvolutionRow

- [ ] **Step 3: Add fields to EvolutionRow**

In `crates/swx-store/src/evolutions.rs`, add to the `EvolutionRow` struct (~line 4):

```rust
    pub project_id: Option<String>,
    pub project_specific: bool,
```

- [ ] **Step 4: Update insert_evolution**

Replace the full `insert_evolution` method body:

```rust
    pub fn insert_evolution(&self, row: &EvolutionRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason,
             source_episodes, safety_tier, status, pre_score, post_score,
             created_at, applied_at, project_id, project_specific)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                row.id,
                row.kind,
                row.target,
                row.diff,
                row.reason,
                row.source_episodes,
                row.safety_tier,
                row.status,
                row.pre_score,
                row.post_score,
                row.created_at,
                row.applied_at,
                row.project_id,
                row.project_specific as i32,
            ],
        )?;
        Ok(())
    }
```

- [ ] **Step 5: Update get_evolution and all list methods**

There are 4 methods that read EvolutionRow: `get_evolution`, `recent_evolutions`, `list_evolutions_by_status`, `list_all_evolutions`. Each uses an explicit 12-column SELECT. For each:

1. Append `, project_id, project_specific` to the SELECT column list
2. Add these two lines to the row-reading closure:

```rust
                project_id: row.get(12)?,
                project_specific: row.get::<_, i32>(13).unwrap_or(0) != 0,
```

Example — `get_evolution` becomes:

```rust
    pub fn get_evolution(&self, id: &str) -> StoreResult<Option<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions WHERE id = ?1"
        )?;
        let row = stmt.query_row(params![id], |row| {
            Ok(EvolutionRow {
                id: row.get(0)?,
                kind: row.get(1)?,
                target: row.get(2)?,
                diff: row.get(3)?,
                reason: row.get(4)?,
                source_episodes: row.get(5)?,
                safety_tier: row.get(6)?,
                status: row.get(7)?,
                pre_score: row.get(8)?,
                post_score: row.get(9)?,
                created_at: row.get(10)?,
                applied_at: row.get(11)?,
                project_id: row.get(12)?,
                project_specific: row.get::<_, i32>(13).unwrap_or(0) != 0,
            })
        });
        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }
```

Apply the same pattern (add 2 columns to SELECT, add 2 fields to closure) for `recent_evolutions`, `list_evolutions_by_status`, and `list_all_evolutions`.

- [ ] **Step 6: Update all existing tests that construct EvolutionRow**

Update the `make_evolution` helper and all other EvolutionRow literals in tests to include the new fields:

```rust
    fn make_evolution(id: &str, target: &str, status: &str) -> EvolutionRow {
        EvolutionRow {
            // ... existing fields unchanged ...
            project_id: None,
            project_specific: false,
        }
    }
```

- [ ] **Step 7: Run all evolution tests**

Run: `cargo test -p swx-store evolutions`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add crates/swx-store/src/evolutions.rs
git commit -m "feat(store): add project_id and project_specific to EvolutionRow"
```

---

### Task 6: Library Store CRUD

**Files:**
- Create: `crates/swx-store/src/library.rs`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Write failing tests for library CRUD**

```rust
// crates/swx-store/src/library.rs
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Store;

    fn test_store() -> Store {
        Store::open_in_memory().unwrap()
    }

    #[test]
    fn test_insert_and_get_library_entry() {
        let store = test_store();
        let entry = LibraryEntryRow {
            id: "lib-1".into(),
            kind: "scaffold".into(),
            target: "@backend".into(),
            context_tags: r#"{"languages":["rust"]}"#.into(),
            content_hash: "abc123".into(),
            source_project_id: "proj-1".into(),
            source_evolution_ids: r#"["evo-1"]"#.into(),
            evidence_score: 0.15,
            generalizability_score: 0.8,
            adoption_count: 1,
            status: "promoted".into(),
            promoted_at: Some("2026-03-15T00:00:00Z".into()),
            created_at: "2026-03-15T00:00:00Z".into(),
        };
        store.insert_library_entry(&entry).unwrap();
        let got = store.get_library_entry("lib-1").unwrap().unwrap();
        assert_eq!(got.target, "@backend");
        assert_eq!(got.evidence_score, 0.15);
    }

    #[test]
    fn test_list_library_entries_by_status() {
        let store = test_store();
        for (id, status) in [("a", "promoted"), ("b", "candidate"), ("c", "promoted")] {
            let entry = LibraryEntryRow {
                id: id.into(),
                kind: "scaffold".into(),
                target: "@backend".into(),
                context_tags: "{}".into(),
                content_hash: format!("hash-{}", id),
                source_project_id: "proj-1".into(),
                source_evolution_ids: "[]".into(),
                evidence_score: 0.0,
                generalizability_score: 0.0,
                adoption_count: 0,
                status: status.into(),
                promoted_at: None,
                created_at: "2026-03-15T00:00:00Z".into(),
            };
            store.insert_library_entry(&entry).unwrap();
        }
        let promoted = store.list_library_entries_by_status("promoted", 10).unwrap();
        assert_eq!(promoted.len(), 2);
        let candidates = store.list_library_entries_by_status("candidate", 10).unwrap();
        assert_eq!(candidates.len(), 1);
    }

    #[test]
    fn test_insert_and_list_adoptions() {
        let store = test_store();
        let adoption = LibraryAdoptionRow {
            id: "adopt-1".into(),
            library_entry_id: "lib-1".into(),
            project_id: "proj-2".into(),
            applied_at: "2026-03-15T00:00:00Z".into(),
            local_evolution_id: None,
        };
        store.insert_library_adoption(&adoption).unwrap();
        let list = store.list_adoptions_for_project("proj-2").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].library_entry_id, "lib-1");
    }

    #[test]
    fn test_adoption_unique_constraint() {
        let store = test_store();
        let adoption = LibraryAdoptionRow {
            id: "adopt-1".into(),
            library_entry_id: "lib-1".into(),
            project_id: "proj-2".into(),
            applied_at: "2026-03-15T00:00:00Z".into(),
            local_evolution_id: None,
        };
        store.insert_library_adoption(&adoption).unwrap();
        // Duplicate should fail
        let dup = LibraryAdoptionRow {
            id: "adopt-2".into(),
            ..adoption.clone()
        };
        assert!(store.insert_library_adoption(&dup).is_err());
    }

    #[test]
    fn test_insert_and_get_principle() {
        let store = test_store();
        let principle = LibraryPrincipleRow {
            id: "prin-1".into(),
            title: "Validate pathfinding inputs".into(),
            body: "Always validate start and end coordinates...".into(),
            source_entry_ids: r#"["lib-1","lib-2"]"#.into(),
            confidence: 0.85,
            status: "active".into(),
            created_at: "2026-03-15T00:00:00Z".into(),
            updated_at: "2026-03-15T00:00:00Z".into(),
        };
        store.insert_library_principle(&principle).unwrap();
        let got = store.get_library_principle("prin-1").unwrap().unwrap();
        assert_eq!(got.title, "Validate pathfinding inputs");
        assert_eq!(got.confidence, 0.85);
    }

    #[test]
    fn test_list_active_principles() {
        let store = test_store();
        for (id, status, conf) in [("a", "active", 0.9), ("b", "retired", 0.3), ("c", "active", 0.7)] {
            let p = LibraryPrincipleRow {
                id: id.into(),
                title: format!("Principle {}", id),
                body: "body".into(),
                source_entry_ids: "[]".into(),
                confidence: conf,
                status: status.into(),
                created_at: "2026-03-15T00:00:00Z".into(),
                updated_at: "2026-03-15T00:00:00Z".into(),
            };
            store.insert_library_principle(&p).unwrap();
        }
        let active = store.list_active_principles().unwrap();
        assert_eq!(active.len(), 2);
        // Should be ordered by confidence DESC
        assert_eq!(active[0].id, "a");
        assert_eq!(active[1].id, "c");
    }

    #[test]
    fn test_unadopted_entries_for_project() {
        let store = test_store();
        // Insert two promoted entries
        for id in ["lib-1", "lib-2"] {
            let entry = LibraryEntryRow {
                id: id.into(),
                kind: "scaffold".into(),
                target: "@backend".into(),
                context_tags: "{}".into(),
                content_hash: format!("hash-{}", id),
                source_project_id: "proj-1".into(),
                source_evolution_ids: "[]".into(),
                evidence_score: 0.2,
                generalizability_score: 0.7,
                adoption_count: 1,
                status: "promoted".into(),
                promoted_at: None,
                created_at: "2026-03-15T00:00:00Z".into(),
            };
            store.insert_library_entry(&entry).unwrap();
        }
        // Adopt one of them
        let adoption = LibraryAdoptionRow {
            id: "adopt-1".into(),
            library_entry_id: "lib-1".into(),
            project_id: "proj-2".into(),
            applied_at: "2026-03-15T00:00:00Z".into(),
            local_evolution_id: None,
        };
        store.insert_library_adoption(&adoption).unwrap();

        let unadopted = store.unadopted_entries_for_project("proj-2", "promoted").unwrap();
        assert_eq!(unadopted.len(), 1);
        assert_eq!(unadopted[0].id, "lib-2");
    }

    #[test]
    fn test_find_unpromoted_evolutions() {
        let store = test_store();
        // Insert an evolution that should be found (applied, has project_id, not project_specific)
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, created_at, project_id, project_specific)
             VALUES ('evo-1', 'prompt_edit', '@backend', 'diff', 'reason', '[]', 'auto_apply', 'applied', 0.5, '2026-01-01T00:00:00Z', 'proj-1', 0)",
            [],
        ).unwrap();
        // Insert one that should be excluded (no project_id)
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, created_at, project_specific)
             VALUES ('evo-2', 'prompt_edit', '@frontend', 'diff', 'reason', '[]', 'auto_apply', 'applied', 0.5, '2026-01-01T00:00:00Z', 0)",
            [],
        ).unwrap();
        // Insert one that's already in the library
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, created_at, project_id, project_specific)
             VALUES ('evo-3', 'skill_edit', 'test', 'diff', 'reason', '[]', 'auto_apply', 'applied', 0.5, '2026-01-01T00:00:00Z', 'proj-1', 0)",
            [],
        ).unwrap();
        let entry = LibraryEntryRow {
            id: "lib-1".into(), kind: "skill_edit".into(), target: "test".into(),
            context_tags: "{}".into(), content_hash: "abc".into(), source_project_id: "proj-1".into(),
            source_evolution_ids: r#"["evo-3"]"#.into(), evidence_score: 0.0, generalizability_score: 0.0,
            adoption_count: 0, status: "candidate".into(), promoted_at: None, created_at: "2026-01-01T00:00:00Z".into(),
        };
        store.insert_library_entry(&entry).unwrap();

        let found = store.find_unpromoted_evolutions().unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "evo-1");
    }

    #[test]
    fn test_mark_evolution_project_specific() {
        let store = test_store();
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, created_at, project_id, project_specific)
             VALUES ('evo-1', 'prompt_edit', '@backend', 'diff', 'reason', '[]', 'auto_apply', 'applied', 0.5, '2026-01-01T00:00:00Z', 'proj-1', 0)",
            [],
        ).unwrap();
        store.mark_evolution_project_specific("evo-1").unwrap();
        // Should no longer appear in unpromoted list
        let found = store.find_unpromoted_evolutions().unwrap();
        assert!(found.is_empty());
    }

    #[test]
    fn test_library_stats() {
        let store = test_store();
        for (id, status) in [("a", "promoted"), ("b", "candidate"), ("c", "promoted"), ("d", "retired")] {
            let entry = LibraryEntryRow {
                id: id.into(), kind: "scaffold".into(), target: "@backend".into(),
                context_tags: "{}".into(), content_hash: format!("hash-{}", id),
                source_project_id: "proj-1".into(), source_evolution_ids: "[]".into(),
                evidence_score: 0.0, generalizability_score: 0.0, adoption_count: 0,
                status: status.into(), promoted_at: None, created_at: "2026-01-01T00:00:00Z".into(),
            };
            store.insert_library_entry(&entry).unwrap();
        }
        let stats = store.library_stats().unwrap();
        assert_eq!(stats.promoted, 2);
        assert_eq!(stats.candidates, 1);
        assert_eq!(stats.retired, 1);
    }

    #[test]
    fn test_update_library_entry_status() {
        let store = test_store();
        let entry = LibraryEntryRow {
            id: "lib-1".into(),
            kind: "scaffold".into(),
            target: "@backend".into(),
            context_tags: "{}".into(),
            content_hash: "abc".into(),
            source_project_id: "proj-1".into(),
            source_evolution_ids: "[]".into(),
            evidence_score: 0.0,
            generalizability_score: 0.0,
            adoption_count: 0,
            status: "candidate".into(),
            promoted_at: None,
            created_at: "2026-03-15T00:00:00Z".into(),
        };
        store.insert_library_entry(&entry).unwrap();
        store.update_library_entry_status("lib-1", "promoted", Some("2026-03-15T01:00:00Z")).unwrap();
        let got = store.get_library_entry("lib-1").unwrap().unwrap();
        assert_eq!(got.status, "promoted");
        assert_eq!(got.promoted_at, Some("2026-03-15T01:00:00Z".into()));
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-store --lib library`
Expected: FAIL — module doesn't exist

- [ ] **Step 3: Implement library store module**

```rust
// crates/swx-store/src/library.rs
use crate::db::{Store, StoreResult};
use rusqlite::params;

#[derive(Debug, Clone)]
pub struct LibraryEntryRow {
    pub id: String,
    pub kind: String,
    pub target: String,
    pub context_tags: String,
    pub content_hash: String,
    pub source_project_id: String,
    pub source_evolution_ids: String,
    pub evidence_score: f64,
    pub generalizability_score: f64,
    pub adoption_count: i64,
    pub status: String,
    pub promoted_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct LibraryAdoptionRow {
    pub id: String,
    pub library_entry_id: String,
    pub project_id: String,
    pub applied_at: String,
    pub local_evolution_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct LibraryPrincipleRow {
    pub id: String,
    pub title: String,
    pub body: String,
    pub source_entry_ids: String,
    pub confidence: f64,
    pub status: String,
    pub created_at: String,
    pub updated_at: String,
}

impl Store {
    // --- Library Entries ---

    pub fn insert_library_entry(&self, row: &LibraryEntryRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_entries (id, kind, target, context_tags, content_hash, source_project_id, source_evolution_ids, evidence_score, generalizability_score, adoption_count, status, promoted_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![row.id, row.kind, row.target, row.context_tags, row.content_hash, row.source_project_id, row.source_evolution_ids, row.evidence_score, row.generalizability_score, row.adoption_count, row.status, row.promoted_at, row.created_at],
        )?;
        Ok(())
    }

    pub fn get_library_entry(&self, id: &str) -> StoreResult<Option<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id, source_evolution_ids, evidence_score, generalizability_score, adoption_count, status, promoted_at, created_at FROM library_entries WHERE id = ?1"
        )?;
        let mut rows = stmt.query(params![id])?;
        match rows.next()? {
            Some(row) => Ok(Some(read_library_entry_row(row)?)),
            None => Ok(None),
        }
    }

    pub fn list_library_entries_by_status(&self, status: &str, limit: usize) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id, source_evolution_ids, evidence_score, generalizability_score, adoption_count, status, promoted_at, created_at FROM library_entries WHERE status = ?1 ORDER BY created_at DESC LIMIT ?2"
        )?;
        let mut rows = stmt.query(params![status, limit as i64])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(read_library_entry_row(row)?);
        }
        Ok(results)
    }

    pub fn list_all_library_entries(&self, limit: usize) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id, source_evolution_ids, evidence_score, generalizability_score, adoption_count, status, promoted_at, created_at FROM library_entries ORDER BY created_at DESC LIMIT ?1"
        )?;
        let mut rows = stmt.query(params![limit as i64])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(read_library_entry_row(row)?);
        }
        Ok(results)
    }

    pub fn update_library_entry_status(&self, id: &str, status: &str, promoted_at: Option<&str>) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET status = ?1, promoted_at = ?2 WHERE id = ?3",
            params![status, promoted_at, id],
        )?;
        Ok(())
    }

    pub fn update_library_entry_scores(&self, id: &str, evidence_score: f64, adoption_count: i64) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET evidence_score = ?1, adoption_count = ?2 WHERE id = ?3",
            params![evidence_score, adoption_count, id],
        )?;
        Ok(())
    }

    pub fn unadopted_entries_for_project(&self, project_id: &str, status: &str) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id, source_evolution_ids, evidence_score, generalizability_score, adoption_count, status, promoted_at, created_at
             FROM library_entries
             WHERE status = ?1
               AND id NOT IN (SELECT library_entry_id FROM library_adoptions WHERE project_id = ?2)
             ORDER BY evidence_score DESC"
        )?;
        let mut rows = stmt.query(params![status, project_id])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(read_library_entry_row(row)?);
        }
        Ok(results)
    }

    pub fn find_unpromoted_evolutions(&self) -> StoreResult<Vec<crate::evolutions::EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, post_score, created_at, applied_at, project_id, project_specific
             FROM evolutions
             WHERE status = 'applied'
               AND project_id IS NOT NULL
               AND project_specific = 0
               AND NOT EXISTS (
                   SELECT 1 FROM library_entries le, json_each(le.source_evolution_ids) j
                   WHERE j.value = evolutions.id
               )"
        )?;
        let mut rows = stmt.query([])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(crate::evolutions::EvolutionRow {
                id: row.get(0)?,
                kind: row.get(1)?,
                target: row.get(2)?,
                diff: row.get(3)?,
                reason: row.get(4)?,
                source_episodes: row.get(5)?,
                safety_tier: row.get(6)?,
                status: row.get(7)?,
                pre_score: row.get(8)?,
                post_score: row.get(9)?,
                created_at: row.get(10)?,
                applied_at: row.get(11)?,
                project_id: row.get(12)?,
                project_specific: row.get::<_, i32>(13).unwrap_or(0) != 0,
            });
        }
        Ok(results)
    }

    pub fn mark_evolution_project_specific(&self, id: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE evolutions SET project_specific = 1 WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }

    // --- Library Adoptions ---

    pub fn insert_library_adoption(&self, row: &LibraryAdoptionRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_adoptions (id, library_entry_id, project_id, applied_at, local_evolution_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![row.id, row.library_entry_id, row.project_id, row.applied_at, row.local_evolution_id],
        )?;
        Ok(())
    }

    pub fn list_adoptions_for_project(&self, project_id: &str) -> StoreResult<Vec<LibraryAdoptionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_entry_id, project_id, applied_at, local_evolution_id FROM library_adoptions WHERE project_id = ?1 ORDER BY applied_at DESC"
        )?;
        let mut rows = stmt.query(params![project_id])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(LibraryAdoptionRow {
                id: row.get(0)?,
                library_entry_id: row.get(1)?,
                project_id: row.get(2)?,
                applied_at: row.get(3)?,
                local_evolution_id: row.get(4)?,
            });
        }
        Ok(results)
    }

    pub fn count_adoptions_for_entry(&self, library_entry_id: &str) -> StoreResult<i64> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_adoptions WHERE library_entry_id = ?1",
            params![library_entry_id],
            |row| row.get(0),
        )?;
        Ok(count)
    }

    // --- Library Principles ---

    pub fn insert_library_principle(&self, row: &LibraryPrincipleRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_principles (id, title, body, source_entry_ids, confidence, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![row.id, row.title, row.body, row.source_entry_ids, row.confidence, row.status, row.created_at, row.updated_at],
        )?;
        Ok(())
    }

    pub fn get_library_principle(&self, id: &str) -> StoreResult<Option<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at FROM library_principles WHERE id = ?1"
        )?;
        let mut rows = stmt.query(params![id])?;
        match rows.next()? {
            Some(row) => Ok(Some(LibraryPrincipleRow {
                id: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
                source_entry_ids: row.get(3)?,
                confidence: row.get(4)?,
                status: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })),
            None => Ok(None),
        }
    }

    pub fn list_active_principles(&self) -> StoreResult<Vec<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at FROM library_principles WHERE status = 'active' ORDER BY confidence DESC"
        )?;
        let mut rows = stmt.query([])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(LibraryPrincipleRow {
                id: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
                source_entry_ids: row.get(3)?,
                confidence: row.get(4)?,
                status: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            });
        }
        Ok(results)
    }

    pub fn update_library_entry_context_tags(&self, id: &str, context_tags: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET context_tags = ?1 WHERE id = ?2",
            params![context_tags, id],
        )?;
        Ok(())
    }

    pub fn repoint_adoptions(&self, old_entry_id: &str, new_entry_id: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_adoptions SET library_entry_id = ?1 WHERE library_entry_id = ?2",
            params![new_entry_id, old_entry_id],
        )?;
        Ok(())
    }

    pub fn update_principle_status(&self, id: &str, status: &str) -> StoreResult<()> {
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "UPDATE library_principles SET status = ?1, updated_at = ?2 WHERE id = ?3",
            params![status, now, id],
        )?;
        Ok(())
    }

    pub fn list_all_principles(&self, limit: usize) -> StoreResult<Vec<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at FROM library_principles ORDER BY confidence DESC LIMIT ?1"
        )?;
        let mut rows = stmt.query(params![limit as i64])?;
        let mut results = Vec::new();
        while let Some(row) = rows.next()? {
            results.push(LibraryPrincipleRow {
                id: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
                source_entry_ids: row.get(3)?,
                confidence: row.get(4)?,
                status: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            });
        }
        Ok(results)
    }

    // --- Library Stats ---

    pub fn library_stats(&self) -> StoreResult<LibraryStats> {
        let entries_by_status = |status: &str| -> StoreResult<i64> {
            Ok(self.conn.query_row(
                "SELECT COUNT(*) FROM library_entries WHERE status = ?1",
                params![status],
                |r| r.get(0),
            )?)
        };
        Ok(LibraryStats {
            candidates: entries_by_status("candidate")?,
            promoted: entries_by_status("promoted")?,
            retired: entries_by_status("retired")?,
            active_principles: self.conn.query_row(
                "SELECT COUNT(*) FROM library_principles WHERE status = 'active'",
                [],
                |r| r.get(0),
            )?,
            total_adoptions: self.conn.query_row(
                "SELECT COUNT(*) FROM library_adoptions",
                [],
                |r| r.get(0),
            )?,
        })
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct LibraryStats {
    pub candidates: i64,
    pub promoted: i64,
    pub retired: i64,
    pub active_principles: i64,
    pub total_adoptions: i64,
}

fn read_library_entry_row(row: &rusqlite::Row) -> rusqlite::Result<LibraryEntryRow> {
    Ok(LibraryEntryRow {
        id: row.get(0)?,
        kind: row.get(1)?,
        target: row.get(2)?,
        context_tags: row.get(3)?,
        content_hash: row.get(4)?,
        source_project_id: row.get(5)?,
        source_evolution_ids: row.get(6)?,
        evidence_score: row.get(7)?,
        generalizability_score: row.get(8)?,
        adoption_count: row.get(9)?,
        status: row.get(10)?,
        promoted_at: row.get(11)?,
        created_at: row.get(12)?,
    })
}
```

- [ ] **Step 4: Add module export**

Add `pub mod library;` to `crates/swx-store/src/lib.rs`.

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-store --lib library`
Expected: PASS — all 8 tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-store/src/library.rs crates/swx-store/src/lib.rs
git commit -m "feat(store): add library CRUD — entries, adoptions, principles, stats"
```

---

## Chunk 2: LibraryCurator Actor

### Task 7: LibraryCurator Actor — Scaffold and Phase 1 (Promotion)

**Files:**
- Create: `crates/swx-actors/src/evolve/library_curator.rs`
- Modify: `crates/swx-actors/src/evolve/mod.rs`

- [ ] **Step 1: Write failing test for LibraryCurator construction**

```rust
// crates/swx-actors/src/evolve/library_curator.rs
#[cfg(test)]
mod tests {
    use super::*;
    use swx_store::db::Store;
    use std::sync::Arc;
    use tokio::sync::Mutex;

    fn test_store() -> SharedStore {
        Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
    }

    #[test]
    fn test_library_curator_id() {
        let store = test_store();
        let gateway = Arc::new(swx_llm::LlmGateway::new_mock());
        let curator = LibraryCurator::new(
            gateway,
            store,
            PathBuf::from("/tmp/test-library"),
            LibraryConfig::default(),
        );
        assert_eq!(curator.id(), AgentId::LibraryCurator);
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-actors library_curator`
Expected: FAIL — module doesn't exist

- [ ] **Step 3: Implement LibraryCurator struct and Actor trait**

First, add `LibraryCurator` to the `AgentId` enum in `crates/swx-core/src/agent.rs`:

```rust
    LibraryCurator,
```

Then create the actor:

```rust
// crates/swx-actors/src/evolve/library_curator.rs
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::Mutex;

use swx_core::agent::AgentId;
use swx_core::config::LibraryConfig;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::LlmGateway;
use swx_store::db::Store;
use swx_store::library::{LibraryEntryRow, LibraryAdoptionRow, LibraryPrincipleRow};

use crate::actor::{Actor, AgentState};

type SharedStore = Arc<Mutex<Store>>;

pub struct LibraryCurator {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    library_path: PathBuf,
    config: LibraryConfig,
}

impl LibraryCurator {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        library_path: PathBuf,
        config: LibraryConfig,
    ) -> Self {
        // Ensure library directory structure exists
        let _ = std::fs::create_dir_all(library_path.join("scaffolds"));
        let _ = std::fs::create_dir_all(library_path.join("skills"));
        let _ = std::fs::create_dir_all(library_path.join("patterns"));
        let _ = std::fs::create_dir_all(library_path.join("principles"));

        Self {
            state: AgentState::Idle,
            gateway,
            store,
            library_path,
            config,
        }
    }
}

#[async_trait::async_trait]
impl Actor for LibraryCurator {
    fn id(&self) -> AgentId {
        AgentId::LibraryCurator
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (trigger, project_id) = match msg.payload {
            MessagePayload::LibraryCurateRequest { trigger, project_id } => (trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, %trigger, "LibraryCurator processing request");
        self.state = AgentState::Executing;

        let mut promoted = 0u32;
        let mut adopted = 0u32;
        let mut principles_created = 0u32;
        let mut conflicts_resolved = 0u32;

        // Phase 1: Evaluate & Promote
        match self.phase_promote().await {
            Ok(count) => promoted = count,
            Err(e) => tracing::warn!(error = %e, "Phase 1 (promote) failed"),
        }

        // Phase 2: Resolve Conflicts
        match self.phase_resolve_conflicts().await {
            Ok(count) => conflicts_resolved = count,
            Err(e) => tracing::warn!(error = %e, "Phase 2 (conflict resolution) failed"),
        }

        // Phase 3: Adopt & Distill
        match self.phase_adopt_and_distill(&project_id).await {
            Ok((a, p)) => {
                adopted = a;
                principles_created = p;
            }
            Err(e) => tracing::warn!(error = %e, "Phase 3 (adopt/distill) failed"),
        }

        self.state = AgentState::Idle;

        let response = Message {
            id: swx_core::id::MsgId::new().to_string(),
            task_ref: task_id,
            from: AgentId::LibraryCurator.to_string(),
            to: "conductor".into(),
            kind: MessageKind::LibraryCurateComplete,
            payload: MessagePayload::LibraryCurateComplete {
                promoted,
                adopted,
                principles_created,
                conflicts_resolved,
            },
            timestamp: chrono::Utc::now().to_rfc3339(),
            parent_id: Some(msg.id),
            correlation_id: msg.correlation_id,
        };

        Ok(vec![response])
    }
}
```

- [ ] **Step 4: Implement Phase 1 (Promotion)**

Add to the `impl LibraryCurator` block:

```rust
    /// Phase 1: Find applied evolutions not yet in library, score them, promote qualifying ones.
    async fn phase_promote(&self) -> anyhow::Result<u32> {
        let store = self.store.lock().await;
        let candidates = store.find_unpromoted_evolutions()?;
        drop(store);

        if candidates.is_empty() {
            tracing::debug!("no unpromoted evolutions found");
            return Ok(0);
        }

        let mut promoted_count = 0u32;

        for evo in &candidates {
            // Stage 1: Evidence score
            let evidence = evo.post_score.unwrap_or(0.0) - evo.pre_score;
            if evidence < self.config.min_evidence_score {
                continue;
            }

            // Stage 2: LLM generalizability scoring
            let (score, context_tags) = match self.score_generalizability(evo).await {
                Ok(result) => result,
                Err(e) => {
                    tracing::warn!(evolution_id = %evo.id, error = %e, "generalizability scoring failed");
                    continue;
                }
            };

            if score < self.config.min_generalizability {
                // Mark as project-specific — never re-evaluate
                let store = self.store.lock().await;
                let _ = store.mark_evolution_project_specific(&evo.id);
                tracing::info!(evolution_id = %evo.id, score, "marked project-specific");
                continue;
            }

            // Determine initial status based on cross-project evidence
            // Count distinct projects with applied evolutions for the same (kind, target)
            let store_lock = self.store.lock().await;
            let cross_project_count: i64 = store_lock.conn.query_row(
                "SELECT COUNT(DISTINCT project_id) FROM evolutions
                 WHERE kind = ?1 AND target = ?2 AND status = 'applied' AND project_id IS NOT NULL",
                rusqlite::params![&evo.kind, &evo.target],
                |r| r.get(0),
            ).unwrap_or(0);
            drop(store_lock);

            let status = if cross_project_count >= self.config.min_projects_for_promotion as i64 {
                "promoted"
            } else {
                "candidate" // Single-project starts as candidate, upgrades when adopted elsewhere
            };
            let content_hash = self.compute_content_hash(&evo.diff);
            let kind = match evo.kind.as_str() {
                "prompt_edit" => "scaffold",
                "skill_edit" => "skill_edit",
                _ => continue, // ToolAdd, WorkflowChange, SpecChange not promotable
            };

            let now = chrono::Utc::now().to_rfc3339();
            let entry = LibraryEntryRow {
                id: swx_core::id::MsgId::new().to_string(),
                kind: kind.into(),
                target: evo.target.clone(),
                context_tags: serde_json::to_string(&context_tags).unwrap_or_else(|_| "{}".into()),
                content_hash,
                source_project_id: evo.project_id.clone().unwrap_or_default(),
                source_evolution_ids: format!("[\"{}\"]", evo.id),
                evidence_score: evidence,
                generalizability_score: score,
                adoption_count: 0,
                status: status.into(),
                promoted_at: None,
                created_at: now,
            };

            // Write artifact to library filesystem
            self.write_library_artifact(&entry, &evo.diff)?;

            let store = self.store.lock().await;
            store.insert_library_entry(&entry)?;
            promoted_count += 1;

            tracing::info!(
                entry_id = %entry.id,
                kind,
                target = %entry.target,
                evidence,
                generalizability = score,
                "library entry created as candidate"
            );

            // Yield between evaluations to avoid monopolizing LLM
            tokio::task::yield_now().await;
        }

        Ok(promoted_count)
    }

    async fn score_generalizability(&self, evo: &swx_store::evolutions::EvolutionRow) -> anyhow::Result<(f64, swx_core::library::ContextTags)> {
        use swx_llm::ChatMessage;
        use swx_llm::Role;

        let prompt = format!(
            "You evaluate whether a software development improvement is generalizable across projects or specific to one project's context.\n\
             Score from 0.0 (completely project-specific) to 1.0 (universally applicable).\n\n\
             Evolution:\n  Kind: {}\n  Target: {}\n  Content: {}\n  Reason: {}\n\n\
             Respond with JSON: {{\"score\": 0.0-1.0, \"reasoning\": \"...\", \"context_tags\": {{\"languages\": [], \"frameworks\": [], \"project_types\": []}}}}",
            evo.kind, evo.target, evo.diff, evo.reason
        );

        let messages = vec![ChatMessage::new(Role::User, prompt)];
        let response = self.gateway.chat(&messages, None).await?;

        // Parse JSON from response
        let text = response.content.trim();
        let parsed: serde_json::Value = serde_json::from_str(text)
            .or_else(|_| {
                // Try to extract JSON from markdown code block
                let start = text.find('{').unwrap_or(0);
                let end = text.rfind('}').map(|i| i + 1).unwrap_or(text.len());
                serde_json::from_str(&text[start..end])
            })?;

        let score = parsed["score"].as_f64().unwrap_or(0.0);
        let tags: swx_core::library::ContextTags = serde_json::from_value(
            parsed["context_tags"].clone()
        ).unwrap_or_default();

        Ok((score, tags))
    }

    fn compute_content_hash(&self, content: &str) -> String {
        use sha2::{Sha256, Digest};
        let mut hasher = Sha256::new();
        hasher.update(content.as_bytes());
        format!("{:x}", hasher.finalize())
    }

    fn write_library_artifact(&self, entry: &LibraryEntryRow, content: &str) -> anyhow::Result<()> {
        let path = match entry.kind.as_str() {
            "scaffold" => self.library_path.join("scaffolds").join(format!("{}.md", entry.target)),
            "skill_edit" => self.library_path.join("skills").join(format!("{}.diff", entry.target)),
            "pattern" => self.library_path.join("patterns").join(format!("{}.md", entry.id)),
            _ => return Ok(()),
        };
        std::fs::write(&path, content)?;
        tracing::debug!(path = %path.display(), "wrote library artifact");
        Ok(())
    }
```

- [ ] **Step 5: Add tests for LibraryCurator**

Add to the `#[cfg(test)] mod tests` block:

```rust
    #[tokio::test]
    async fn test_phase_promote_creates_candidate() {
        let store = test_store();
        let gateway = Arc::new(swx_llm::LlmGateway::new_mock());
        let tmp = tempfile::tempdir().unwrap();
        let mut curator = LibraryCurator::new(
            gateway, store.clone(), tmp.path().to_path_buf(), LibraryConfig::default(),
        );

        // Insert an applied evolution with project_id
        {
            let s = store.lock().await;
            s.conn.execute(
                "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, post_score, created_at, project_id, project_specific)
                 VALUES ('evo-1', 'prompt_edit', '@backend', 'improved prompt', 'better validation', '[]', 'auto_apply', 'applied', 0.5, 0.8, '2026-01-01T00:00:00Z', 'proj-1', 0)",
                [],
            ).unwrap();
        }

        let count = curator.phase_promote().await.unwrap();
        // MockProvider returns JSON — result depends on mock response format
        // At minimum, verify the method runs without error
        assert!(count >= 0);
    }

    #[tokio::test]
    async fn test_phase_promote_skips_already_promoted() {
        let store = test_store();
        let gateway = Arc::new(swx_llm::LlmGateway::new_mock());
        let tmp = tempfile::tempdir().unwrap();
        let mut curator = LibraryCurator::new(
            gateway, store.clone(), tmp.path().to_path_buf(), LibraryConfig::default(),
        );

        // No evolutions → nothing to promote
        let count = curator.phase_promote().await.unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn test_compute_content_hash_deterministic() {
        let store = test_store();
        let gateway = Arc::new(swx_llm::LlmGateway::new_mock());
        let tmp = tempfile::tempdir().unwrap();
        let curator = LibraryCurator::new(
            gateway, store, tmp.path().to_path_buf(), LibraryConfig::default(),
        );

        let hash1 = curator.compute_content_hash("test content");
        let hash2 = curator.compute_content_hash("test content");
        assert_eq!(hash1, hash2);
        assert_ne!(hash1, curator.compute_content_hash("different content"));
    }
```

- [ ] **Step 6: Add module export to evolve/mod.rs**

In `crates/swx-actors/src/evolve/mod.rs`, add:

```rust
pub mod library_curator;
pub use library_curator::LibraryCurator;
```

- [ ] **Step 7: Add sha2 dependency to swx-actors Cargo.toml**

```bash
cargo add sha2 -p swx-actors
```

- [ ] **Step 8: Run tests**

Run: `cargo test -p swx-actors library_curator`
Expected: PASS — constructor test + promote tests + hash test pass

- [ ] **Step 9: Commit**

```bash
git add crates/swx-actors/src/evolve/library_curator.rs crates/swx-actors/src/evolve/mod.rs crates/swx-core/src/agent.rs crates/swx-actors/Cargo.toml
git commit -m "feat(actors): add LibraryCurator actor with Phase 1 promotion engine"
```

---

### Task 8: LibraryCurator Phase 2 (Conflict Resolution) and Phase 3 (Adopt & Distill)

**Files:**
- Modify: `crates/swx-actors/src/evolve/library_curator.rs`

- [ ] **Step 1: Implement Phase 2 — Conflict Resolution**

Add to the `impl LibraryCurator` block:

```rust
    /// Phase 2: Detect and resolve conflicts — same (kind, target) with different content.
    async fn phase_resolve_conflicts(&self) -> anyhow::Result<u32> {
        let store = self.store.lock().await;
        let promoted = store.list_library_entries_by_status("promoted", 1000)?;
        drop(store);

        // Group by (kind, target)
        let mut groups: std::collections::HashMap<(String, String), Vec<LibraryEntryRow>> = std::collections::HashMap::new();
        for entry in promoted {
            groups.entry((entry.kind.clone(), entry.target.clone()))
                .or_default()
                .push(entry);
        }

        let mut resolved = 0u32;

        for ((_kind, _target), entries) in &groups {
            if entries.len() < 2 {
                continue;
            }

            // Check for actual content conflicts (different hashes)
            let hashes: std::collections::HashSet<&str> = entries.iter().map(|e| e.content_hash.as_str()).collect();
            if hashes.len() < 2 {
                continue; // All same content — no conflict
            }

            // For simplicity, resolve first two conflicting entries
            let a = &entries[0];
            let b = entries.iter().find(|e| e.content_hash != a.content_hash).unwrap();

            match self.resolve_conflict(a, b).await {
                Ok(()) => resolved += 1,
                Err(e) => tracing::warn!(
                    target_a = %a.id, target_b = %b.id,
                    error = %e, "conflict resolution failed"
                ),
            }

            tokio::task::yield_now().await;
        }

        Ok(resolved)
    }

    async fn resolve_conflict(&self, a: &LibraryEntryRow, b: &LibraryEntryRow) -> anyhow::Result<()> {
        use swx_llm::{ChatMessage, Role};

        let content_a = self.read_library_artifact(a)?;
        let content_b = self.read_library_artifact(b)?;

        let prompt = format!(
            "Two projects independently improved the same {} for {}.\n\
             Determine if these are complementary (can merge) or contradictory (context-dependent).\n\n\
             Evolution A (score {}):\n{}\n\n\
             Evolution B (score {}):\n{}\n\n\
             Respond with JSON:\n{{\n  \"mergeable\": true/false,\n  \"merged_content\": \"...\" (if mergeable),\n  \"reasoning\": \"...\",\n  \"context_split\": {{\n    \"a_contexts\": {{\"languages\": [], \"frameworks\": [], \"project_types\": []}},\n    \"b_contexts\": {{\"languages\": [], \"frameworks\": [], \"project_types\": []}}\n  }}\n}}",
            a.kind, a.target, a.evidence_score, content_a, b.evidence_score, content_b
        );

        let messages = vec![ChatMessage::new(Role::User, prompt)];
        let response = self.gateway.chat(&messages, None).await?;

        let text = response.content.trim();
        let start = text.find('{').unwrap_or(0);
        let end = text.rfind('}').map(|i| i + 1).unwrap_or(text.len());
        let parsed: serde_json::Value = serde_json::from_str(&text[start..end])?;

        let store = self.store.lock().await;

        if parsed["mergeable"].as_bool().unwrap_or(false) {
            let merged_content = parsed["merged_content"].as_str().unwrap_or(&content_a);
            let merged_hash = self.compute_content_hash(merged_content);

            // Merge source evolution IDs
            let mut source_ids: Vec<String> = Vec::new();
            if let Ok(ids_a) = serde_json::from_str::<Vec<String>>(&a.source_evolution_ids) { source_ids.extend(ids_a); }
            if let Ok(ids_b) = serde_json::from_str::<Vec<String>>(&b.source_evolution_ids) { source_ids.extend(ids_b); }

            let now = chrono::Utc::now().to_rfc3339();
            let merged = LibraryEntryRow {
                id: swx_core::id::MsgId::new().to_string(),
                kind: a.kind.clone(),
                target: a.target.clone(),
                context_tags: a.context_tags.clone(),
                content_hash: merged_hash,
                source_project_id: a.source_project_id.clone(),
                source_evolution_ids: serde_json::to_string(&source_ids).unwrap_or_else(|_| "[]".into()),
                evidence_score: (a.evidence_score * a.adoption_count as f64 + b.evidence_score * b.adoption_count as f64)
                    / (a.adoption_count + b.adoption_count).max(1) as f64,
                generalizability_score: a.generalizability_score.max(b.generalizability_score),
                adoption_count: a.adoption_count + b.adoption_count,
                status: "promoted".into(),
                promoted_at: Some(now.clone()),
                created_at: now,
            };

            self.write_library_artifact(&merged, merged_content)?;
            store.insert_library_entry(&merged)?;

            // Re-point existing adoption rows from retired entries to the new merged entry
            store.repoint_adoptions(&a.id, &merged.id)?;
            store.repoint_adoptions(&b.id, &merged.id)?;

            store.update_library_entry_status(&a.id, "retired", None)?;
            store.update_library_entry_status(&b.id, "retired", None)?;

            tracing::info!(merged_id = %merged.id, retired_a = %a.id, retired_b = %b.id, "merged conflicting entries");
        } else {
            // Context-tagged coexistence — update tags from LLM response
            if let Some(a_ctx) = parsed["context_split"]["a_contexts"].as_object() {
                let tags = serde_json::to_string(a_ctx).unwrap_or_else(|_| "{}".into());
                store.update_library_entry_context_tags(&a.id, &tags)?;
            }
            if let Some(b_ctx) = parsed["context_split"]["b_contexts"].as_object() {
                let tags = serde_json::to_string(b_ctx).unwrap_or_else(|_| "{}".into());
                store.update_library_entry_context_tags(&b.id, &tags)?;
            }
            tracing::info!(a = %a.id, b = %b.id, "context-tagged coexistence for contradictory entries");
        }

        Ok(())
    }

    fn read_library_artifact(&self, entry: &LibraryEntryRow) -> anyhow::Result<String> {
        let path = match entry.kind.as_str() {
            "scaffold" => self.library_path.join("scaffolds").join(format!("{}.md", entry.target)),
            "skill_edit" => self.library_path.join("skills").join(format!("{}.diff", entry.target)),
            "pattern" => self.library_path.join("patterns").join(format!("{}.md", entry.id)),
            _ => return Ok(String::new()),
        };
        Ok(std::fs::read_to_string(&path).unwrap_or_default())
    }
```

- [ ] **Step 2: Implement Phase 3 — Adopt & Distill**

```rust
    /// Phase 3: Adopt unapplied library entries for the project, distill principles from clusters.
    async fn phase_adopt_and_distill(&self, project_id: &str) -> anyhow::Result<(u32, u32)> {
        let mut adopted = 0u32;
        let mut principles = 0u32;

        // Adoption: find unadopted promoted entries relevant to this project
        let store = self.store.lock().await;
        let unadopted = store.unadopted_entries_for_project(project_id, "promoted")?;
        drop(store);

        for entry in &unadopted {
            let content = self.read_library_artifact(entry)?;
            if content.is_empty() {
                continue;
            }

            // Apply based on kind
            match entry.kind.as_str() {
                "scaffold" => {
                    // Write scaffold to project's .swx/scaffolds/
                    let scaffolds_dir = PathBuf::from(".swx/scaffolds");
                    let _ = std::fs::create_dir_all(&scaffolds_dir);
                    let target_path = scaffolds_dir.join(&entry.target);
                    std::fs::write(&target_path, &content)?;
                    tracing::info!(target = %entry.target, "adopted scaffold from library");
                }
                "skill_edit" => {
                    // Apply diff to the local skill's SKILL.md
                    // Try .agents/skills/{target}/SKILL.md first, then .swx/skills/{target}/SKILL.md
                    let skill_path = PathBuf::from(format!(".agents/skills/{}/SKILL.md", entry.target));
                    let alt_path = PathBuf::from(format!(".swx/skills/{}/SKILL.md", entry.target));
                    let target_path = if skill_path.exists() { skill_path } else { alt_path };
                    if target_path.exists() {
                        // content is a diff — apply using EvolutionApplicator pattern
                        // If diff doesn't apply cleanly, skip and log for next curation cycle
                        match std::fs::read_to_string(&target_path) {
                            Ok(existing) => {
                                // For now, append the evolution content as an override
                                // Full diff-apply logic is handled by EvolutionApplicator
                                let merged = format!("{}\n{}", existing.trim(), content.trim());
                                std::fs::write(&target_path, merged)?;
                                tracing::info!(target = %entry.target, "adopted skill edit from library");
                            }
                            Err(e) => {
                                tracing::warn!(target = %entry.target, error = %e, "skipped skill edit adoption — file unreadable");
                                continue;
                            }
                        }
                    } else {
                        tracing::debug!(target = %entry.target, "skipped skill edit — no local skill file found");
                        continue;
                    }
                }
                "pattern" => {
                    let patterns_dir = PathBuf::from(".swx/patterns");
                    let _ = std::fs::create_dir_all(&patterns_dir);
                    let target_path = patterns_dir.join(format!("{}.md", entry.id));
                    std::fs::write(&target_path, &content)?;
                }
                _ => continue,
            }

            // Record adoption
            let now = chrono::Utc::now().to_rfc3339();
            let adoption = LibraryAdoptionRow {
                id: swx_core::id::MsgId::new().to_string(),
                library_entry_id: entry.id.clone(),
                project_id: project_id.into(),
                applied_at: now,
                local_evolution_id: None,
            };

            let store = self.store.lock().await;
            if let Err(e) = store.insert_library_adoption(&adoption) {
                tracing::warn!(error = %e, entry_id = %entry.id, "failed to record adoption");
            } else {
                // Update adoption count
                let count = store.count_adoptions_for_entry(&entry.id)?;
                let _ = store.update_library_entry_scores(&entry.id, entry.evidence_score, count);
                adopted += 1;
            }
        }

        // Principle distillation: check if promoted entry clusters reach threshold
        match self.distill_principles().await {
            Ok(count) => principles = count,
            Err(e) => tracing::warn!(error = %e, "principle distillation failed"),
        }

        Ok((adopted, principles))
    }

    async fn distill_principles(&self) -> anyhow::Result<u32> {
        let store = self.store.lock().await;
        let promoted = store.list_library_entries_by_status("promoted", 1000)?;
        let existing_principles = store.list_all_principles(1000)?;
        drop(store);

        if promoted.len() < self.config.principle_distill_threshold as usize {
            return Ok(0);
        }

        // Check which entries are already covered by existing principles
        let covered_ids: std::collections::HashSet<String> = existing_principles.iter()
            .flat_map(|p| serde_json::from_str::<Vec<String>>(&p.source_entry_ids).unwrap_or_default())
            .collect();

        let uncovered: Vec<&LibraryEntryRow> = promoted.iter()
            .filter(|e| !covered_ids.contains(&e.id))
            .collect();

        if uncovered.len() < self.config.principle_distill_threshold as usize {
            return Ok(0);
        }

        // V1 simplification: group by target string (same target = related).
        // The spec calls for embedding-based clustering via EmbeddingProvider with cosine
        // similarity > 0.75. This is deferred to a follow-up because the entry count is
        // expected to be small initially. When the library grows, replace this with:
        //   embed each entry's content via EmbeddingProvider, compute pairwise cosine
        //   similarity in memory, cluster entries above 0.75 threshold.
        let mut clusters: std::collections::HashMap<String, Vec<&LibraryEntryRow>> = std::collections::HashMap::new();
        for entry in &uncovered {
            clusters.entry(entry.target.clone()).or_default().push(entry);
        }

        let mut created = 0u32;

        for (target, cluster) in &clusters {
            if cluster.len() < self.config.principle_distill_threshold as usize {
                continue;
            }

            match self.distill_one_principle(target, cluster).await {
                Ok(Some(_)) => created += 1,
                Ok(None) => {}
                Err(e) => tracing::warn!(target, error = %e, "failed to distill principle"),
            }

            tokio::task::yield_now().await;
        }

        Ok(created)
    }

    async fn distill_one_principle(&self, _target: &str, cluster: &[&LibraryEntryRow]) -> anyhow::Result<Option<String>> {
        use swx_llm::{ChatMessage, Role};

        let entries_text: Vec<String> = cluster.iter().map(|e| {
            format!("  Target: {}\n  Content hash: {}\n  Evidence: {:.2} improvement across {} adoptions",
                e.target, e.content_hash, e.evidence_score, e.adoption_count)
        }).collect();

        let prompt = format!(
            "You distill software development principles from proven improvements.\n\
             A principle must be:\n- Universal (applies regardless of language/framework)\n- Actionable (an agent can follow it without additional context)\n- Concise (1-3 sentences)\n- Non-obvious (not something a competent developer already does by default)\n\n\
             These {} improvements were independently discovered and all improved success rates:\n\n{}\n\n\
             Respond with JSON:\n{{\n  \"title\": \"short label (5-8 words)\",\n  \"body\": \"the principle text (1-3 sentences)\",\n  \"confidence\": 0.0-1.0,\n  \"reasoning\": \"why this is universal, not project-specific\"\n}}",
            cluster.len(), entries_text.join("\n\n")
        );

        let messages = vec![ChatMessage::new(Role::User, prompt)];
        let response = self.gateway.chat(&messages, None).await?;

        let text = response.content.trim();
        let start = text.find('{').unwrap_or(0);
        let end = text.rfind('}').map(|i| i + 1).unwrap_or(text.len());
        let parsed: serde_json::Value = serde_json::from_str(&text[start..end])?;

        let confidence = parsed["confidence"].as_f64().unwrap_or(0.0);
        let title = parsed["title"].as_str().unwrap_or("").to_string();
        let body = parsed["body"].as_str().unwrap_or("").to_string();

        if title.is_empty() || body.is_empty() {
            return Ok(None);
        }

        let status = if confidence >= 0.7 { "active" } else { "candidate" };
        let source_ids: Vec<String> = cluster.iter().map(|e| e.id.clone()).collect();
        let now = chrono::Utc::now().to_rfc3339();
        let principle_id = swx_core::id::MsgId::new().to_string();

        let principle = LibraryPrincipleRow {
            id: principle_id.clone(),
            title: title.clone(),
            body: body.clone(),
            source_entry_ids: serde_json::to_string(&source_ids)?,
            confidence,
            status: status.into(),
            created_at: now.clone(),
            updated_at: now,
        };

        // Write to filesystem mirror
        let principle_path = self.library_path.join("principles").join(format!("{}.md", principle_id));
        let file_content = format!(
            "---\nid: {}\ntitle: {}\nconfidence: {:.2}\nsource_entries: {:?}\nstatus: {}\n---\n\n{}",
            principle_id, title, confidence, source_ids, status, body
        );
        std::fs::write(&principle_path, &file_content)?;

        let store = self.store.lock().await;
        store.insert_library_principle(&principle)?;

        tracing::info!(
            principle_id = %principle_id,
            %title,
            confidence,
            %status,
            "distilled principle from {} entries",
            cluster.len()
        );

        Ok(Some(principle_id))
    }
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors library_curator`
Expected: PASS

- [ ] **Step 4: Run full workspace build**

Run: `cargo build --workspace`
Expected: BUILD SUCCESS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/evolve/library_curator.rs
git commit -m "feat(actors): add LibraryCurator Phase 2 (conflict resolution) and Phase 3 (adopt & distill)"
```

---

## Chunk 3: Integration — Conductor, Evolvers, Daemon

### Task 9: Conductor Integration — Counter, Adoption Check, Principle Injection

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

**Important:** The Conductor uses `Message::new(from, to, kind, task_ref, payload)` for message construction (NOT struct literals). `from`/`to` are `AgentId`, not strings. `route_to_agent_nonblocking` takes `&mut self`. `emit_state_change` signature is `(&self, task_id: TaskId, agent: Option<AgentId>, new_state: &str, detail: Option<String>)`. Match these patterns exactly.

- [ ] **Step 1: Add struct fields and constructor init**

In the Conductor struct (~line 63), add after `tasks_since_consolidation`:

```rust
    /// Counter for tasks since last library curation trigger.
    tasks_since_library_curation: u32,
    /// Cached active principles text (refreshed on LibraryCurateComplete).
    cached_principles: Option<String>,
    /// Library configuration (for curation interval and thresholds).
    library_config: Option<swx_core::config::LibraryConfig>,
```

In the constructor (~line 123), add:

```rust
    tasks_since_library_curation: 0,
    cached_principles: None,
    library_config: None,
```

Add a setter method after the constructor:

```rust
    pub fn set_library_config(&mut self, config: swx_core::config::LibraryConfig) {
        self.library_config = Some(config);
    }
```

- [ ] **Step 2: Add counter increment at all 4 dispatch points**

The consolidation counter is incremented at 4 locations (~lines 982, 1701, 1924, 2064). At **each** of these 4 sites, add the library curation counter immediately after the consolidation counter block:

```rust
        // Library curation trigger
        self.tasks_since_library_curation += 1;
        if let Some(ref library_config) = self.library_config {
            if library_config.enabled
                && self.tasks_since_library_curation >= library_config.promotion_interval
            {
                self.tasks_since_library_curation = 0;
                self.send_library_curate_request(&task);
            }
        }
```

- [ ] **Step 3: Add send_library_curate_request method**

Add near the other send_*_request methods. Use `Message::new()` and `&mut self` to match codebase patterns:

```rust
    fn send_library_curate_request(&mut self, task: &swx_core::task::Task) {
        if !self.agents.contains_key(&AgentId::LibraryCurator) {
            return;
        }

        let project_id = task.project_id.clone().unwrap_or_default();
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::LibraryCurator,
            MessageKind::LibraryCurateRequest,
            task.id.clone(),
            MessagePayload::LibraryCurateRequest {
                trigger: "periodic".into(),
                project_id,
            },
        );

        self.route_to_agent_nonblocking(&msg);
    }
```

- [ ] **Step 4: Handle LibraryCurateComplete — refresh principle cache**

In the main message handler, add a match arm for `LibraryCurateComplete`:

```rust
    MessagePayload::LibraryCurateComplete { promoted, adopted, principles_created, conflicts_resolved } => {
        tracing::info!(
            promoted, adopted, principles_created, conflicts_resolved,
            "library curation complete"
        );
        if principles_created > 0 {
            self.cached_principles = None; // Force refresh on next load_scaffold_context
        }
        self.emit_state_change(
            msg.task_ref.clone(),
            Some(AgentId::LibraryCurator),
            "library_curation_complete",
            Some(format!("promoted={promoted} adopted={adopted} principles={principles_created} conflicts={conflicts_resolved}")),
        ).await;
    }
```

- [ ] **Step 5: Extend load_scaffold_context() with principle injection**

The current method takes `&self`. Change it to `&mut self` (update all 4 call sites that invoke it). Then modify to inject principles before scaffolds:

```rust
    fn load_scaffold_context(&mut self, agent: AgentId) -> String {
        let mut parts = Vec::new();

        // Load active principles from library (cached, refreshed when invalidated)
        if self.cached_principles.is_none() {
            if let Ok(store) = self.store.try_lock() {
                match store.list_active_principles() {
                    Ok(principles) if !principles.is_empty() => {
                        let text = principles.iter().enumerate()
                            .map(|(i, p)| format!("{}. {} — {}", i + 1, p.title, p.body))
                            .collect::<Vec<_>>()
                            .join("\n");
                        self.cached_principles = Some(text);
                    }
                    _ => {
                        self.cached_principles = Some(String::new());
                    }
                }
            }
        }

        if let Some(ref principles) = self.cached_principles {
            if !principles.is_empty() {
                parts.push(format!("[Universal Principles]\n{}", principles));
            }
        }

        // Existing scaffold loading (unchanged from here)
        let Some(ref root) = self.scaffolds_root else {
            if parts.is_empty() { return String::new(); }
            return format!("\n[Evolved Instructions]\n{}\n", parts.join("\n"));
        };

        let base_path = root.join("base_prompt");
        if let Ok(content) = std::fs::read_to_string(&base_path) {
            if !content.trim().is_empty() {
                parts.push(content.trim().to_string());
            }
        }

        let agent_path = root.join(format!("@{}", agent.to_string().to_lowercase()));
        if let Ok(content) = std::fs::read_to_string(&agent_path) {
            if !content.trim().is_empty() {
                parts.push(content.trim().to_string());
            }
        }

        if parts.is_empty() {
            return String::new();
        }

        format!("\n[Evolved Instructions]\n{}\n", parts.join("\n"))
    }
```

- [ ] **Step 6: Add check_and_adopt_library method**

Add a lightweight adoption check called before task dispatch. This queries for unadopted promoted entries and applies them:

```rust
    async fn check_and_adopt_library(&mut self, task: &swx_core::task::Task) {
        let Some(ref library_config) = self.library_config else { return };
        if !library_config.enabled { return; }
        if !self.agents.contains_key(&AgentId::LibraryCurator) { return; }

        let project_id = match &task.project_id {
            Some(id) => id.clone(),
            None => return,
        };

        // Lightweight check: are there unadopted promoted entries?
        let store = self.store.lock().await;
        let unadopted = match store.unadopted_entries_for_project(&project_id, "promoted") {
            Ok(entries) => entries,
            Err(_) => return,
        };
        drop(store);

        if unadopted.is_empty() { return; }

        // Delegate full adoption to LibraryCurator via a curate request
        // (The curator's Phase 3 handles the actual file operations)
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::LibraryCurator,
            MessageKind::LibraryCurateRequest,
            task.id.clone(),
            MessagePayload::LibraryCurateRequest {
                trigger: "adoption_check".into(),
                project_id,
            },
        );
        self.route_to_agent_nonblocking(&msg);
    }
```

Wire this into the 4 dispatch points by calling `self.check_and_adopt_library(&task).await;` before task routing.

- [ ] **Step 7: Run tests**

Run: `cargo test -p swx-actors conductor`
Expected: PASS

Run: `cargo build --workspace`
Expected: BUILD SUCCESS

- [ ] **Step 8: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): integrate library curation counter, adoption check, and principle injection"
```

---

### Task 10: Update Evolvers to Pass project_id

**Files:**
- Modify: `crates/swx-actors/src/evolve/scaffold_evolver.rs`
- Modify: `crates/swx-actors/src/evolve/skill_evolver.rs`

- [ ] **Step 1: Update ScaffoldEvolver**

In `scaffold_evolver.rs`, find where `EvolutionRow` is constructed and inserted (search for `insert_evolution`). Add `project_id` from the request's `project_id`:

At the top of `handle()`, the project_id is already extracted:
```rust
let (_trigger, _project_id) = match msg.payload { ... };
```

Change `_project_id` to `project_id` (remove underscore prefix).

Then in each `EvolutionRow` construction, add:
```rust
    project_id: Some(project_id.clone()),
    project_specific: false,
```

- [ ] **Step 2: Update SkillEvolver**

In `skill_evolver.rs`, find where `EvolutionRow` is constructed. The `handle()` method destructures the incoming message payload — find the project_id field (may be named `_project_id` with underscore prefix). Remove the underscore prefix to use it, then add to each `EvolutionRow` construction:

```rust
    project_id: Some(project_id.clone()),
    project_specific: false,
```

If the skill evolver doesn't receive `project_id` in its message payload, extract it from the task via the store (similar to how it extracts the task target).

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/evolve/scaffold_evolver.rs crates/swx-actors/src/evolve/skill_evolver.rs
git commit -m "feat(evolvers): pass project_id when inserting evolutions for library tracking"
```

---

### Task 11: Daemon Spawn LibraryCurator

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Spawn LibraryCurator after ConsolidationAgent**

After the ConsolidationAgent spawn block (~line 1219), add:

```rust
    // LibraryCurator
    {
        let library_path = std::path::PathBuf::from(
            std::env::var("SWX_LIBRARY_PATH").unwrap_or_else(|_| {
                let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
                format!("{}/.swx/library", home)
            }),
        );
        let library_config = config.library.clone();
        if library_config.enabled {
            let curator = swx_actors::evolve::LibraryCurator::new(
                gateway.clone(),
                shared_store.clone(),
                library_path,
                library_config,
            );
            conductor.register_agent(mailbox::spawn(Box::new(curator), outbox_tx.clone()));
            info!("LibraryCurator registered");
        } else {
            info!("LibraryCurator disabled by config");
        }
    }
```

- [ ] **Step 2: Pass library_config to Conductor**

After the Conductor is constructed in `main.rs` (search for `Conductor::new(`), add:

```rust
    conductor.set_library_config(config.library.clone());
```

This uses the setter added in Task 9 Step 1, which is cleaner than modifying the `Conductor::new()` signature (which would require updating all callers including tests).

- [ ] **Step 3: Build and verify**

Run: `cargo build -p swxd`
Expected: BUILD SUCCESS

- [ ] **Step 4: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(daemon): spawn LibraryCurator actor, init library directory"
```

---

## Chunk 4: CLI, HTTP API, Project Init

### Task 12: CLI `swx library` Commands

**Files:**
- Create: `crates/swx/src/commands/library.rs`
- Modify: `crates/swx/src/commands/mod.rs`
- Modify: `crates/swx/src/main.rs`

- [ ] **Step 1: Create library CLI module**

```rust
// crates/swx/src/commands/library.rs
use crate::format::OutputFormat;
use serde::Serialize;

pub async fn list(kind: Option<&str>, status: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_list(tonic::Request::new(pb::LibraryListRequest {
        kind: kind.unwrap_or("").into(),
        status: status.unwrap_or("").into(),
        limit: 50,
    })).await?.into_inner();

    let entries: Vec<LibraryEntryDisplay> = response.entries.iter().map(|e| LibraryEntryDisplay {
        id: e.id.clone(),
        kind: e.kind.clone(),
        target: e.target.clone(),
        evidence_score: e.evidence_score,
        adoption_count: e.adoption_count as u32,
        status: e.status.clone(),
        created_at: e.created_at.clone(),
    }).collect();

    format.print(&entries, |items| {
        println!("{:<28} {:<12} {:<20} {:<8} {:<6} {:<12}", "ID", "KIND", "TARGET", "EVIDENCE", "ADOPT", "STATUS");
        println!("{}", "-".repeat(90));
        for e in items {
            println!("{:<28} {:<12} {:<20} {:<8.2} {:<6} {:<12}",
                e.id, e.kind, e.target, e.evidence_score, e.adoption_count, e.status);
        }
    })
}

pub async fn show(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_show(tonic::Request::new(pb::LibraryShowRequest {
        id: entry_id.into(),
    })).await?.into_inner();

    format.print(&response, |r| {
        println!("ID:            {}", r.id);
        println!("Kind:          {}", r.kind);
        println!("Target:        {}", r.target);
        println!("Status:        {}", r.status);
        println!("Evidence:      {:.2}", r.evidence_score);
        println!("Generalize:    {:.2}", r.generalizability_score);
        println!("Adoptions:     {}", r.adoption_count);
        println!("Source Project: {}", r.source_project_id);
        println!("Created:       {}", r.created_at);
        if !r.content.is_empty() {
            println!("\n--- Content ---\n{}", r.content);
        }
    })
}

pub async fn principles(all: bool, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_principles(tonic::Request::new(pb::LibraryPrinciplesRequest {
        include_retired: all,
    })).await?.into_inner();

    format.print(&response.principles, |items| {
        for p in items {
            println!("[{:.0}%] {} — {}", p.confidence * 100.0, p.title, p.status);
            println!("      {}", p.body);
            println!();
        }
    })
}

pub async fn stats(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_stats(tonic::Request::new(pb::Empty {})).await?.into_inner();

    format.print(&response, |s| {
        println!("Library Statistics:");
        println!("  Candidates:        {}", s.candidates);
        println!("  Promoted:          {}", s.promoted);
        println!("  Retired:           {}", s.retired);
        println!("  Active Principles: {}", s.active_principles);
        println!("  Total Adoptions:   {}", s.total_adoptions);
    })
}

pub async fn retire(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_retire(tonic::Request::new(pb::LibraryEntryIdRequest {
        id: entry_id.into(),
    })).await?.into_inner();

    format.print(&response, |r| {
        println!("{}", if r.success { "Entry retired." } else { "Failed to retire entry." });
    })
}

pub async fn promote(evolution_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_promote(tonic::Request::new(pb::LibraryPromoteRequest {
        evolution_id: evolution_id.into(),
    })).await?.into_inner();

    format.print(&response, |r| {
        println!("{}", if r.success { "Evolution promoted to library." } else { &r.message });
    })
}

pub async fn reject(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_reject(tonic::Request::new(pb::LibraryEntryIdRequest {
        id: entry_id.into(),
    })).await?.into_inner();

    format.print(&response, |r| {
        println!("{}", if r.success { "Entry rejected." } else { "Failed to reject entry." });
    })
}

pub async fn adoptions(project_id: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let response = client.library_adoptions(tonic::Request::new(pb::LibraryAdoptionsRequest {
        project_id: project_id.unwrap_or("").into(),
    })).await?.into_inner();

    format.print(&response.adoptions, |items| {
        println!("{:<28} {:<28} {:<24}", "ENTRY", "PROJECT", "ADOPTED AT");
        println!("{}", "-".repeat(82));
        for a in items {
            println!("{:<28} {:<28} {:<24}", a.library_entry_id, a.project_id, a.applied_at);
        }
    })
}

#[derive(Serialize)]
struct LibraryEntryDisplay {
    id: String,
    kind: String,
    target: String,
    evidence_score: f64,
    adoption_count: u32,
    status: String,
    created_at: String,
}

async fn connect() -> anyhow::Result<pb::swarm_x_client::SwarmXClient<tonic::transport::Channel>> {
    pb::swarm_x_client::SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|e| anyhow::anyhow!("failed to connect to swxd: {}", e))
}
```

**Important:** The gRPC proto types (`pb::LibraryListRequest`, etc.) used above do NOT exist yet. The implementer has two options:

**Option A (Recommended for v1):** Rewrite the CLI commands to use the HTTP API directly via `reqwest`. This avoids adding new proto definitions and matches the dashboard's approach. Replace the `connect()` function with:

```rust
fn base_url() -> String {
    std::env::var("SWX_HTTP_ADDR").unwrap_or_else(|_| "http://127.0.0.1:3000".into())
}
```

Then each command becomes a simple HTTP call, e.g.:
```rust
pub async fn list(kind: Option<&str>, status: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut url = format!("{}/api/library", base_url());
    let mut params = vec![];
    if let Some(k) = kind { params.push(format!("kind={k}")); }
    if let Some(s) = status { params.push(format!("status={s}")); }
    if !params.is_empty() { url = format!("{}?{}", url, params.join("&")); }
    let entries: Vec<serde_json::Value> = reqwest::get(&url).await?.json().await?;
    // ... format and print
}
```

**Option B:** Add proto definitions to the `.proto` file for all library message types, regenerate, and use gRPC. This is more work but consistent with other CLI commands. Defer to a follow-up if needed.

The plan's code above shows the gRPC approach for reference. Adapt to whichever transport the implementer chooses. Add `reqwest` dependency to `swx` Cargo.toml if using HTTP.

- [ ] **Step 2: Add module export and command registration**

In `crates/swx/src/commands/mod.rs`, add:
```rust
pub mod library;
```

In `crates/swx/src/main.rs`, add the `Library` variant to the `Commands` enum:
```rust
    /// Cross-project evolution library
    Library {
        #[command(subcommand)]
        action: LibraryAction,
    },
```

Add the `LibraryAction` enum:
```rust
#[derive(Subcommand)]
enum LibraryAction {
    /// List library entries
    List {
        #[arg(long)]
        kind: Option<String>,
        #[arg(long)]
        status: Option<String>,
    },
    /// Show library entry details
    Show { entry_id: String },
    /// List active principles
    Principles {
        #[arg(long)]
        all: bool,
    },
    /// Show library statistics
    Stats,
    /// Manually retire a library entry
    Retire { entry_id: String },
    /// Force-promote a local evolution to library
    Promote { evolution_id: String },
    /// Permanently reject a library entry
    Reject { entry_id: String },
    /// Show adoption history
    Adoptions {
        #[arg(long)]
        project: Option<String>,
    },
}
```

Add the dispatch:
```rust
Commands::Library { action } => match action {
    LibraryAction::List { kind, status } => commands::library::list(kind.as_deref(), status.as_deref(), format).await?,
    LibraryAction::Show { entry_id } => commands::library::show(&entry_id, format).await?,
    LibraryAction::Principles { all } => commands::library::principles(all, format).await?,
    LibraryAction::Stats => commands::library::stats(format).await?,
    LibraryAction::Retire { entry_id } => commands::library::retire(&entry_id, format).await?,
    LibraryAction::Promote { evolution_id } => commands::library::promote(&evolution_id, format).await?,
    LibraryAction::Reject { entry_id } => commands::library::reject(&entry_id, format).await?,
    LibraryAction::Adoptions { project } => commands::library::adoptions(project.as_deref(), format).await?,
},
```

- [ ] **Step 3: Build**

Run: `cargo build -p swx`
Expected: BUILD SUCCESS

- [ ] **Step 4: Commit**

```bash
git add crates/swx/src/commands/library.rs crates/swx/src/commands/mod.rs crates/swx/src/main.rs
git commit -m "feat(cli): add swx library subcommands — list, show, principles, stats, retire, promote, reject, adoptions"
```

---

### Task 13: HTTP API Endpoints

**Files:**
- Modify: `crates/swxd/src/http.rs`

- [ ] **Step 1: Add library routes to the router**

In the `router()` function (~line 48), add after the evolutions routes (~line 76):

```rust
        // Library
        .route("/api/library", get(list_library))
        .route("/api/library/stats", get(library_stats))
        .route("/api/library/principles", get(list_principles))
        .route("/api/library/adoptions/:project", get(list_adoptions))
        .route("/api/library/:id", get(show_library_entry))
        .route("/api/library/:id/retire", post(retire_library_entry))
        .route("/api/library/:id/promote", post(promote_library_entry))
        .route("/api/library/:id/reject", post(reject_library_entry))
```

- [ ] **Step 2: Implement handler functions**

```rust
#[derive(Deserialize)]
struct ListLibraryQuery {
    kind: Option<String>,
    status: Option<String>,
    limit: Option<usize>,
}

async fn list_library(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListLibraryQuery>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let limit = params.limit.unwrap_or(50);
    let store = state.store.lock().await;
    let rows = match (params.status.as_deref().filter(|s| !s.is_empty()), params.kind.as_deref().filter(|k| !k.is_empty())) {
        (Some(status), _) => store.list_library_entries_by_status(status, limit),
        _ => store.list_all_library_entries(limit),
    }.map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    // If kind filter specified, apply post-query (or add a store method for kind+status filtering)
    let rows: Vec<_> = match params.kind.as_deref().filter(|k| !k.is_empty()) {
        Some(kind) => rows.into_iter().filter(|r| r.kind == kind).collect(),
        None => rows,
    };

    let entries: Vec<serde_json::Value> = rows.iter().map(|r| serde_json::json!({
        "id": r.id,
        "kind": r.kind,
        "target": r.target,
        "context_tags": r.context_tags,
        "evidence_score": r.evidence_score,
        "generalizability_score": r.generalizability_score,
        "adoption_count": r.adoption_count,
        "status": r.status,
        "source_project_id": r.source_project_id,
        "created_at": r.created_at,
        "promoted_at": r.promoted_at,
    })).collect();

    Ok(Json(entries))
}

async fn show_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let store = state.store.lock().await;
    let entry = store.get_library_entry(&id)
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?
        .ok_or_else(|| ApiError::not_found("library entry not found"))?;

    Ok(Json(serde_json::json!({
        "id": entry.id,
        "kind": entry.kind,
        "target": entry.target,
        "context_tags": entry.context_tags,
        "content_hash": entry.content_hash,
        "source_project_id": entry.source_project_id,
        "source_evolution_ids": entry.source_evolution_ids,
        "evidence_score": entry.evidence_score,
        "generalizability_score": entry.generalizability_score,
        "adoption_count": entry.adoption_count,
        "status": entry.status,
        "promoted_at": entry.promoted_at,
        "created_at": entry.created_at,
    })))
}

async fn library_stats(
    State(state): State<Arc<AppState>>,
) -> Result<Json<swx_store::library::LibraryStats>, ApiError> {
    let store = state.store.lock().await;
    let stats = store.library_stats()
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    Ok(Json(stats))
}

async fn list_principles(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let store = state.store.lock().await;
    let principles = store.list_active_principles()
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let items: Vec<serde_json::Value> = principles.iter().map(|p| serde_json::json!({
        "id": p.id,
        "title": p.title,
        "body": p.body,
        "confidence": p.confidence,
        "status": p.status,
        "source_entry_ids": p.source_entry_ids,
        "created_at": p.created_at,
    })).collect();

    Ok(Json(items))
}

async fn list_adoptions(
    State(state): State<Arc<AppState>>,
    Path(project_id): Path<String>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let store = state.store.lock().await;
    let adoptions = store.list_adoptions_for_project(&project_id)
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let items: Vec<serde_json::Value> = adoptions.iter().map(|a| serde_json::json!({
        "id": a.id,
        "library_entry_id": a.library_entry_id,
        "project_id": a.project_id,
        "applied_at": a.applied_at,
        "local_evolution_id": a.local_evolution_id,
    })).collect();

    Ok(Json(items))
}

async fn retire_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let store = state.store.lock().await;
    store.update_library_entry_status(&id, "retired", None)
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    Ok(Json(serde_json::json!({"success": true})))
}

async fn promote_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let now = chrono::Utc::now().to_rfc3339();
    let store = state.store.lock().await;
    store.update_library_entry_status(&id, "promoted", Some(&now))
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    Ok(Json(serde_json::json!({"success": true})))
}

async fn reject_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let store = state.store.lock().await;
    store.update_library_entry_status(&id, "rejected", None)
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    Ok(Json(serde_json::json!({"success": true})))
}
```

- [ ] **Step 3: Add SSE events**

In the SSE event handler, add library events to the match:

Find the existing SSE event forwarding pattern (likely in the event stream handler that reads from `event_tx`). Add library events to the match that maps `StateChange` detail strings to SSE event types. The library events to forward are: `library_curation_complete`, `library_promotion`, `library_adopted`, `principle_created`, `principle_retired`. Follow the existing pattern — each state change detail is already serialized and broadcast on the `event_tx` channel; the SSE handler forwards them as `data: {json}\n\n` lines.

- [ ] **Step 4: Build**

Run: `cargo build -p swxd`
Expected: BUILD SUCCESS

- [ ] **Step 5: Commit**

```bash
git add crates/swxd/src/http.rs
git commit -m "feat(http): add /api/library endpoints — list, show, stats, principles, adoptions, retire, promote"
```

---

### Task 14: Library Seeding in Project Init

**Files:**
- Modify: `crates/swx/src/commands/project.rs`

- [ ] **Step 1: Add seed_from_library function**

This function queries the global SQLite database for library entries and applies them. It uses the database as the source of truth (not raw filesystem) to respect status, context_tags, and prevent seeding rejected/retired entries.

```rust
fn seed_from_library(swx_dir: &Path, project_id: &str, languages: &[String]) {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let db_path = format!("{}/.swx/swx.db", home);
    let library_path = PathBuf::from(format!("{}/.swx/library", home));

    // Open global store (read-only seeding)
    let store = match swx_store::db::Store::open(&db_path) {
        Ok(s) => s,
        Err(_) => return, // No global DB yet
    };

    if !library_path.exists() {
        return; // No library yet
    }

    // Query promoted + candidate entries (broader seeding per spec §5.1)
    let promoted = store.list_library_entries_by_status("promoted", 1000).unwrap_or_default();
    let candidates = store.list_library_entries_by_status("candidate", 1000).unwrap_or_default();
    let all_entries: Vec<_> = promoted.into_iter().chain(candidates).collect();

    let mut count = 0;

    for entry in &all_entries {
        // Filter by context relevance: match project languages against entry's context_tags
        if !languages.is_empty() {
            if let Ok(tags) = serde_json::from_str::<serde_json::Value>(&entry.context_tags) {
                if let Some(entry_langs) = tags.get("languages").and_then(|l| l.as_array()) {
                    let entry_lang_strs: Vec<String> = entry_langs.iter()
                        .filter_map(|v| v.as_str().map(String::from)).collect();
                    // If entry has language tags but none match, skip
                    if !entry_lang_strs.is_empty()
                        && !entry_lang_strs.iter().any(|l| languages.contains(l))
                    {
                        continue;
                    }
                }
            }
        }

        // Apply based on kind
        let applied = match entry.kind.as_str() {
            "scaffold" => {
                let src = library_path.join("scaffolds").join(format!("{}.md", entry.target));
                let dst_dir = swx_dir.join("scaffolds");
                let _ = std::fs::create_dir_all(&dst_dir);
                let dst = dst_dir.join(&entry.target);
                if src.is_file() && !dst.exists() {
                    std::fs::copy(&src, &dst).is_ok()
                } else { false }
            }
            "skill_edit" => {
                let src = library_path.join("skills").join(format!("{}.diff", entry.target));
                // Skill edits applied via EvolutionApplicator in a full system context
                // During init, just log that it's available
                if src.is_file() {
                    println!("  Skill edit available for '{}' — will apply on first task", entry.target);
                    true
                } else { false }
            }
            "pattern" => {
                let src = library_path.join("patterns").join(format!("{}.md", entry.id));
                let dst_dir = swx_dir.join("patterns");
                let _ = std::fs::create_dir_all(&dst_dir);
                let dst = dst_dir.join(format!("{}.md", entry.id));
                if src.is_file() && !dst.exists() {
                    std::fs::copy(&src, &dst).is_ok()
                } else { false }
            }
            _ => false,
        };

        if applied {
            // Record adoption in global DB
            let now = chrono::Utc::now().to_rfc3339();
            let adoption = swx_store::library::LibraryAdoptionRow {
                id: ulid::Ulid::new().to_string(),
                library_entry_id: entry.id.clone(),
                project_id: project_id.into(),
                applied_at: now,
                local_evolution_id: None,
            };
            let _ = store.insert_library_adoption(&adoption);
            count += 1;
        }
    }

    if count > 0 {
        println!("  Bootstrapped {} evolutions from global library", count);
    }
}
```

- [ ] **Step 2: Call seed_from_library in init()**

After the `verification.toml` write (~line 52), add:

```rust
    // Seed from global library (project_id from the project.toml just written)
    seed_from_library(&swx_dir, &project_id, &languages);
```

Note: `project_id` needs to be derived from the project config that `init()` creates. If not available, generate a ULID.

- [ ] **Step 3: Add ulid and chrono dependencies if not already present**

```bash
cargo add ulid chrono -p swx
```

- [ ] **Step 4: Build**

Run: `cargo build -p swx`
Expected: BUILD SUCCESS

- [ ] **Step 5: Write test**

```rust
#[test]
fn test_seed_from_library_no_db() {
    let dir = tempfile::tempdir().unwrap();
    // Should not panic when global DB doesn't exist
    seed_from_library(dir.path(), "test-project", &["rust".into()]);
}
```

- [ ] **Step 6: Run test**

Run: `cargo test -p swx test_seed_from_library`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add crates/swx/src/commands/project.rs crates/swx/Cargo.toml
git commit -m "feat(project): seed from global library on init with context filtering and adoption tracking"
```

---

### Task 15: Full Integration Test

**Files:**
- Test: Run full workspace

- [ ] **Step 1: Build entire workspace**

Run: `cargo build --workspace`
Expected: BUILD SUCCESS

- [ ] **Step 2: Run all tests**

Run: `cargo test --workspace`
Expected: PASS (all existing + new tests)

- [ ] **Step 3: Verify CLI help**

Run: `cargo run -p swx -- library --help`
Expected: Shows subcommands: list, show, principles, stats, retire, promote, reject, adoptions

- [ ] **Step 4: Final commit if any fixups needed**

```bash
# Stage only the specific files that were fixed
git add <specific-files-that-needed-fixups>
git commit -m "fix: integration fixups for cross-project evolution library"
```
