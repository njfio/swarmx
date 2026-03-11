# SkillEvolver Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the SkillEvolver actor that analyzes episodic memories for recurring skill-related failure patterns and proposes delta edits to SKILL.md files.

**Architecture:** SkillEvolver is an actor in the `evolve/` module, triggered periodically by the Conductor. It queries the EpisodicStore for failure episodes mentioning skills, uses the LLM to analyze patterns and propose edits, and applies safe edits automatically while queuing risky ones for approval. Evolution records are stored in a new `evolutions` SQLite table.

**Tech Stack:** Rust, SQLite (rusqlite), tokio, serde, swx-llm streaming API

---

## File Structure

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `crates/swx-core/src/evolution.rs` | Evolution types (enums + struct), serde roundtrip |
| Modify | `crates/swx-core/src/lib.rs:7` | Add `pub mod evolution` |
| Modify | `crates/swx-core/src/config.rs:82-99` | Add `evolution_interval` to `EvolutionConfig` |
| Modify | `crates/swx-core/src/message.rs:46-57,60-105` | Add `SkillEvolveRequest`/`SkillEvolveComplete` variants |
| Create | `crates/swx-store/src/evolutions.rs` | Evolutions table CRUD on `Store` |
| Modify | `crates/swx-store/src/db.rs:43-128` | Add `evolutions` table + indexes in `migrate()` |
| Modify | `crates/swx-store/src/lib.rs:6` | Add `pub mod evolutions` |
| Create | `crates/swx-actors/src/evolve/skill_evolver.rs` | SkillEvolver actor implementation |
| Modify | `crates/swx-actors/src/evolve/mod.rs` | Add `pub mod skill_evolver` + re-export |
| Modify | `crates/swx-actors/src/conductor.rs:19-33,348-375` | Add `tasks_since_evolution` counter + trigger |
| Create | `crates/swx-actors/tests/skill_evolver_test.rs` | Integration tests |

---

## Chunk 1: Data Model and Storage

### Task 1: Evolution Types (swx-core)

**Files:**
- Create: `crates/swx-core/src/evolution.rs`
- Modify: `crates/swx-core/src/lib.rs`

- [ ] **Step 1: Write tests for evolution serde roundtrips**

Create `crates/swx-core/src/evolution.rs` with the types AND tests at the bottom:

```rust
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionKind {
    SkillEdit,
    PromptEdit,
    ToolAdd,
    WorkflowChange,
    SpecChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SafetyTier {
    AutoApply,
    ProposeTest,
    ArbiterApproval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionStatus {
    Proposed,
    Testing,
    Applied,
    RolledBack,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evolution {
    pub id: String,
    pub kind: EvolutionKind,
    pub target: String,
    pub diff: String,
    pub reason: String,
    pub source_episodes: Vec<String>,
    pub safety_tier: SafetyTier,
    pub status: EvolutionStatus,
    pub pre_score: f32,
    pub post_score: Option<f32>,
    pub created_at: DateTime<Utc>,
    pub applied_at: Option<DateTime<Utc>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evolution_kind_serde_roundtrip() {
        for kind in [
            EvolutionKind::SkillEdit,
            EvolutionKind::PromptEdit,
            EvolutionKind::ToolAdd,
            EvolutionKind::WorkflowChange,
            EvolutionKind::SpecChange,
        ] {
            let json = serde_json::to_string(&kind).unwrap();
            let parsed: EvolutionKind = serde_json::from_str(&json).unwrap();
            assert_eq!(kind, parsed);
        }
    }

    #[test]
    fn safety_tier_serde_roundtrip() {
        for tier in [
            SafetyTier::AutoApply,
            SafetyTier::ProposeTest,
            SafetyTier::ArbiterApproval,
        ] {
            let json = serde_json::to_string(&tier).unwrap();
            let parsed: SafetyTier = serde_json::from_str(&json).unwrap();
            assert_eq!(tier, parsed);
        }
    }

    #[test]
    fn evolution_status_serde_roundtrip() {
        for status in [
            EvolutionStatus::Proposed,
            EvolutionStatus::Testing,
            EvolutionStatus::Applied,
            EvolutionStatus::RolledBack,
            EvolutionStatus::Rejected,
        ] {
            let json = serde_json::to_string(&status).unwrap();
            let parsed: EvolutionStatus = serde_json::from_str(&json).unwrap();
            assert_eq!(status, parsed);
        }
    }

    #[test]
    fn evolution_full_serde_roundtrip() {
        let evo = Evolution {
            id: "evo-1".into(),
            kind: EvolutionKind::SkillEdit,
            target: "code-verify".into(),
            diff: "- old\n+ new".into(),
            reason: "fix flaky step".into(),
            source_episodes: vec!["ep-1".into(), "ep-2".into()],
            safety_tier: SafetyTier::AutoApply,
            status: EvolutionStatus::Applied,
            pre_score: 0.6,
            post_score: Some(0.9),
            created_at: Utc::now(),
            applied_at: Some(Utc::now()),
        };
        let json = serde_json::to_string(&evo).unwrap();
        let parsed: Evolution = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.id, "evo-1");
        assert_eq!(parsed.kind, EvolutionKind::SkillEdit);
        assert_eq!(parsed.safety_tier, SafetyTier::AutoApply);
        assert_eq!(parsed.status, EvolutionStatus::Applied);
        assert_eq!(parsed.source_episodes, vec!["ep-1", "ep-2"]);
        assert!((parsed.pre_score - 0.6).abs() < f32::EPSILON);
        assert!(parsed.post_score.is_some());
        assert!(parsed.applied_at.is_some());
    }

    #[test]
    fn evolution_without_optional_fields() {
        let evo = Evolution {
            id: "evo-2".into(),
            kind: EvolutionKind::PromptEdit,
            target: "docs-sync".into(),
            diff: "".into(),
            reason: "improve accuracy".into(),
            source_episodes: vec![],
            safety_tier: SafetyTier::ArbiterApproval,
            status: EvolutionStatus::Proposed,
            pre_score: 0.5,
            post_score: None,
            created_at: Utc::now(),
            applied_at: None,
        };
        let json = serde_json::to_string(&evo).unwrap();
        let parsed: Evolution = serde_json::from_str(&json).unwrap();
        assert!(parsed.post_score.is_none());
        assert!(parsed.applied_at.is_none());
    }
}
```

- [ ] **Step 2: Add module to swx-core lib.rs**

In `crates/swx-core/src/lib.rs`, add after line 7 (`pub mod gate;`):

```rust
pub mod evolution;
```

- [ ] **Step 3: Run tests to verify**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- evolution`
Expected: 5 tests PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-core/src/evolution.rs crates/swx-core/src/lib.rs
git commit -m "feat(swx-core): add Evolution data model types"
```

### Task 2: Evolution Config Extension

**Files:**
- Modify: `crates/swx-core/src/config.rs:82-99`

- [ ] **Step 1: Write test for evolution_interval config**

Add to the bottom of `crates/swx-core/src/config.rs` tests module (before the closing `}`), after line 252:

```rust
    #[test]
    fn evolution_config_defaults() {
        let config = EvolutionConfig::default();
        assert!(config.auto_apply_enabled);
        assert_eq!(config.evolution_interval, 10);
        assert!((config.rollback_threshold - 0.1).abs() < f64::EPSILON);
    }

    #[test]
    fn evolution_config_from_toml() {
        let toml_str = r#"
[evolution]
auto_apply_enabled = false
evolution_interval = 5
rollback_threshold = 0.2
"#;
        let config: Config = toml::from_str(&format!("{}\n{}", "[daemon]\n[llm]\ndefault_provider = \"claude\"\ndefault_model = \"claude-opus-4-6\"\n[sandbox]", toml_str)).unwrap();
        assert!(!config.evolution.auto_apply_enabled);
        assert_eq!(config.evolution.evolution_interval, 5);
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- evolution_config`
Expected: FAIL — `evolution_interval` field doesn't exist yet

- [ ] **Step 3: Add evolution_interval field to EvolutionConfig**

In `crates/swx-core/src/config.rs`, modify `EvolutionConfig` struct (line 82) to add the field:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvolutionConfig {
    #[serde(default = "default_true")]
    pub auto_apply_enabled: bool,
    #[serde(default)]
    pub arbiter_approval_required: Vec<String>,
    #[serde(default = "default_rollback_threshold")]
    pub rollback_threshold: f64,
    #[serde(default = "default_evolution_interval")]
    pub evolution_interval: u32,
}
```

Add the default function after line 102:

```rust
fn default_evolution_interval() -> u32 { 10 }
```

Update `Default` impl (line 91) to include:

```rust
impl Default for EvolutionConfig {
    fn default() -> Self {
        Self {
            auto_apply_enabled: default_true(),
            arbiter_approval_required: vec![],
            rollback_threshold: default_rollback_threshold(),
            evolution_interval: default_evolution_interval(),
        }
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- evolution_config`
Expected: 2 tests PASS

- [ ] **Step 5: Run all swx-core tests to check nothing broke**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core`
Expected: All tests PASS (including existing config tests)

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "feat(swx-core): add evolution_interval to EvolutionConfig"
```

### Task 3: SkillEvolve Message Types

**Files:**
- Modify: `crates/swx-core/src/message.rs:46-57,60-105`

- [ ] **Step 1: Write serde roundtrip tests for new message types**

Add to the tests module in `crates/swx-core/src/message.rs`, before the closing `}`:

```rust
    #[test]
    fn skill_evolve_request_payload_serde() {
        let payload = MessagePayload::SkillEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"skill_evolve_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::SkillEvolveRequest { trigger, project_id } = parsed {
            assert_eq!(trigger, "periodic");
            assert_eq!(project_id, "proj-1");
        } else {
            panic!("expected SkillEvolveRequest payload");
        }
    }

    #[test]
    fn skill_evolve_complete_payload_serde() {
        let payload = MessagePayload::SkillEvolveComplete {
            evolutions_proposed: 3,
            evolutions_applied: 1,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"skill_evolve_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::SkillEvolveComplete { evolutions_proposed, evolutions_applied } = parsed {
            assert_eq!(evolutions_proposed, 3);
            assert_eq!(evolutions_applied, 1);
        } else {
            panic!("expected SkillEvolveComplete payload");
        }
    }

    #[test]
    fn skill_evolve_request_message_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SkillEvolver,
            MessageKind::SkillEvolveRequest,
            TaskId::new(),
            MessagePayload::SkillEvolveRequest {
                trigger: "pattern_detected".into(),
                project_id: "proj-2".into(),
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert!(matches!(parsed.kind, MessageKind::SkillEvolveRequest));
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- skill_evolve`
Expected: Compilation FAIL — variants don't exist

- [ ] **Step 3: Add SkillEvolveRequest/Complete to MessageKind**

In `crates/swx-core/src/message.rs`, add after `ReflectionComplete,` (line 57):

```rust
    SkillEvolveRequest,
    SkillEvolveComplete,
```

- [ ] **Step 4: Add SkillEvolveRequest/Complete to MessagePayload**

In `crates/swx-core/src/message.rs`, add after `ReflectionComplete { episode_id: String },` (line 104):

```rust
    SkillEvolveRequest {
        trigger: String,
        project_id: String,
    },
    SkillEvolveComplete {
        #[serde(default)]
        evolutions_proposed: u32,
        #[serde(default)]
        evolutions_applied: u32,
    },
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- skill_evolve`
Expected: 3 tests PASS

- [ ] **Step 6: Run all swx-core tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core`
Expected: All tests PASS

- [ ] **Step 7: Commit**

```bash
git add crates/swx-core/src/message.rs
git commit -m "feat(swx-core): add SkillEvolveRequest/Complete message types"
```

### Task 4: Evolutions Storage (swx-store)

**Files:**
- Create: `crates/swx-store/src/evolutions.rs`
- Modify: `crates/swx-store/src/db.rs:43-128`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Add evolutions table to migrate()**

In `crates/swx-store/src/db.rs`, inside the `migrate()` method, add before the closing `"` of the SQL batch (before line 125 `CREATE INDEX IF NOT EXISTS idx_episodes_consolidated`):

```sql
            CREATE TABLE IF NOT EXISTS evolutions (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                target TEXT NOT NULL,
                diff TEXT NOT NULL,
                reason TEXT NOT NULL,
                source_episodes TEXT NOT NULL DEFAULT '[]',
                safety_tier TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'proposed',
                pre_score REAL NOT NULL DEFAULT 0.0,
                post_score REAL,
                created_at TEXT NOT NULL,
                applied_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_evolutions_status ON evolutions(status);
            CREATE INDEX IF NOT EXISTS idx_evolutions_target ON evolutions(target);
```

- [ ] **Step 2: Add evolutions table existence test**

Add to `crates/swx-store/src/db.rs` tests module, before the closing `}`:

```rust
    #[test]
    fn evolutions_table_exists() {
        let store = Store::open_in_memory().unwrap();
        let count: i64 = store.conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='evolutions'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }
```

- [ ] **Step 3: Run test to verify table is created**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-store -- evolutions_table_exists`
Expected: PASS

- [ ] **Step 4: Create evolutions CRUD module**

Create `crates/swx-store/src/evolutions.rs`:

```rust
use rusqlite::params;
use crate::db::{Store, StoreResult};

/// Raw evolution row from SQLite.
#[derive(Debug, Clone)]
pub struct EvolutionRow {
    pub id: String,
    pub kind: String,
    pub target: String,
    pub diff: String,
    pub reason: String,
    pub source_episodes: String, // JSON array
    pub safety_tier: String,
    pub status: String,
    pub pre_score: f64,
    pub post_score: Option<f64>,
    pub created_at: String,      // RFC 3339
    pub applied_at: Option<String>,
}

impl Store {
    pub fn insert_evolution(&self, row: &EvolutionRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason,
             source_episodes, safety_tier, status, pre_score, post_score,
             created_at, applied_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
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
            ],
        )?;
        Ok(())
    }

    pub fn get_evolution(&self, id: &str) -> StoreResult<Option<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at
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
            })
        });

        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn update_evolution_status(
        &self,
        id: &str,
        status: &str,
        post_score: Option<f64>,
        applied_at: Option<&str>,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE evolutions SET status = ?1, post_score = ?2, applied_at = ?3 WHERE id = ?4",
            params![status, post_score, applied_at, id],
        )?;
        Ok(())
    }

    pub fn recent_evolutions(
        &self,
        target: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at
             FROM evolutions
             WHERE target = ?1
             ORDER BY created_at DESC
             LIMIT ?2"
        )?;

        let rows = stmt.query_map(params![target, limit as i64], |row| {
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
            })
        })?.collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn count_evolutions(&self) -> StoreResult<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM evolutions",
            [],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_evolution(id: &str, target: &str, status: &str) -> EvolutionRow {
        EvolutionRow {
            id: id.to_string(),
            kind: "skill_edit".to_string(),
            target: target.to_string(),
            diff: "- old line\n+ new line".to_string(),
            reason: "fix recurring failure".to_string(),
            source_episodes: r#"["ep-1","ep-2"]"#.to_string(),
            safety_tier: "auto_apply".to_string(),
            status: status.to_string(),
            pre_score: 0.6,
            post_score: None,
            created_at: "2026-03-11T00:00:00Z".to_string(),
            applied_at: None,
        }
    }

    #[test]
    fn test_insert_and_get_evolution() {
        let store = Store::open_in_memory().unwrap();
        let evo = make_evolution("evo-1", "code-verify", "proposed");
        store.insert_evolution(&evo).unwrap();

        let found = store.get_evolution("evo-1").unwrap().unwrap();
        assert_eq!(found.id, "evo-1");
        assert_eq!(found.target, "code-verify");
        assert_eq!(found.status, "proposed");
        assert!((found.pre_score - 0.6).abs() < f64::EPSILON);
        assert!(found.post_score.is_none());
        assert!(found.applied_at.is_none());
    }

    #[test]
    fn test_get_evolution_not_found() {
        let store = Store::open_in_memory().unwrap();
        let found = store.get_evolution("nonexistent").unwrap();
        assert!(found.is_none());
    }

    #[test]
    fn test_update_evolution_status() {
        let store = Store::open_in_memory().unwrap();
        let evo = make_evolution("evo-1", "code-verify", "proposed");
        store.insert_evolution(&evo).unwrap();

        store.update_evolution_status(
            "evo-1",
            "applied",
            Some(0.9),
            Some("2026-03-11T01:00:00Z"),
        ).unwrap();

        let found = store.get_evolution("evo-1").unwrap().unwrap();
        assert_eq!(found.status, "applied");
        assert!((found.post_score.unwrap() - 0.9).abs() < f64::EPSILON);
        assert_eq!(found.applied_at.as_deref(), Some("2026-03-11T01:00:00Z"));
    }

    #[test]
    fn test_recent_evolutions() {
        let store = Store::open_in_memory().unwrap();

        let mut e1 = make_evolution("evo-1", "code-verify", "proposed");
        e1.created_at = "2026-03-11T01:00:00Z".to_string();
        let mut e2 = make_evolution("evo-2", "code-verify", "applied");
        e2.created_at = "2026-03-11T02:00:00Z".to_string();
        let mut e3 = make_evolution("evo-3", "docs-sync", "proposed");
        e3.created_at = "2026-03-11T03:00:00Z".to_string();

        store.insert_evolution(&e1).unwrap();
        store.insert_evolution(&e2).unwrap();
        store.insert_evolution(&e3).unwrap();

        let recent = store.recent_evolutions("code-verify", 10).unwrap();
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[0].id, "evo-2"); // most recent first

        let recent_docs = store.recent_evolutions("docs-sync", 10).unwrap();
        assert_eq!(recent_docs.len(), 1);
    }

    #[test]
    fn test_count_evolutions() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.count_evolutions().unwrap(), 0);

        store.insert_evolution(&make_evolution("evo-1", "s1", "proposed")).unwrap();
        store.insert_evolution(&make_evolution("evo-2", "s2", "applied")).unwrap();
        assert_eq!(store.count_evolutions().unwrap(), 2);
    }
}
```

- [ ] **Step 5: Add module to swx-store lib.rs**

In `crates/swx-store/src/lib.rs`, add after line 6 (`pub mod episodes;`):

```rust
pub mod evolutions;
```

- [ ] **Step 6: Run tests to verify**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-store -- evolution`
Expected: All evolution tests PASS

- [ ] **Step 7: Run full swx-store tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-store`
Expected: All tests PASS

- [ ] **Step 8: Commit**

```bash
git add crates/swx-store/src/evolutions.rs crates/swx-store/src/db.rs crates/swx-store/src/lib.rs
git commit -m "feat(swx-store): add evolutions table and CRUD operations"
```

---

## Chunk 2: SkillEvolver Actor

### Task 5: SkillEvolver Actor Implementation

**Files:**
- Create: `crates/swx-actors/src/evolve/skill_evolver.rs`
- Modify: `crates/swx-actors/src/evolve/mod.rs`

- [ ] **Step 1: Create the SkillEvolver actor**

Create `crates/swx-actors/src/evolve/skill_evolver.rs`:

```rust
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::evolution::{Evolution, EvolutionKind, EvolutionStatus, SafetyTier};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_memory::{EpisodicMemory, EpisodicStore, Outcome, SkillRegistry};
use swx_store::evolutions::EvolutionRow;
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

pub struct SkillEvolver {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    skills: SkillRegistry,
    config: EvolutionConfig,
}

impl SkillEvolver {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        global_skills_path: &std::path::Path,
        project_skills_path: Option<&std::path::Path>,
        config: EvolutionConfig,
    ) -> Result<Self, swx_memory::MemoryError> {
        let episodic = EpisodicStore::new(store.clone())?;
        let skills = SkillRegistry::load(global_skills_path, project_skills_path)?;
        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            episodic,
            skills,
            config,
        })
    }
}

#[async_trait::async_trait]
impl Actor for SkillEvolver {
    fn id(&self) -> AgentId {
        AgentId::SkillEvolver
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (_trigger, _project_id) = match msg.payload {
            MessagePayload::SkillEvolveRequest {
                trigger,
                project_id,
            } => (trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, "SkillEvolver processing request");
        self.state = AgentState::Executing;

        // 1. Query episodic memories for failures that invoked skills
        let episodes = match self.episodic.unconsolidated().await {
            Ok(eps) => eps,
            Err(e) => {
                tracing::warn!(error = %e, "failed to fetch episodes");
                self.state = AgentState::Idle;
                return Ok(vec![complete_message(task_id, 0, 0)]);
            }
        };

        // Filter to failure episodes that mention skills
        let failure_episodes: Vec<&EpisodicMemory> = episodes
            .iter()
            .filter(|ep| matches!(ep.outcome, Outcome::Fail { .. }) && !ep.skills_invoked.is_empty())
            .collect();

        if failure_episodes.is_empty() {
            tracing::info!("no skill-related failures found");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, 0, 0)]);
        }

        // 2. Group by skill ID, find skills with >= 3 failures
        let mut failures_by_skill: HashMap<String, Vec<&EpisodicMemory>> = HashMap::new();
        for ep in &failure_episodes {
            for skill_id in &ep.skills_invoked {
                failures_by_skill
                    .entry(skill_id.clone())
                    .or_default()
                    .push(ep);
            }
        }

        let failing_skills: Vec<(String, Vec<&EpisodicMemory>)> = failures_by_skill
            .into_iter()
            .filter(|(_, eps)| eps.len() >= 3)
            .collect();

        if failing_skills.is_empty() {
            tracing::info!("no skills with >= 3 failures");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, 0, 0)]);
        }

        // 3. For each failing skill: analyze + propose edit
        let mut proposed = 0u32;
        let mut applied = 0u32;

        for (skill_id, episodes) in &failing_skills {
            let skill_body = match self.skills.load_body(skill_id) {
                Ok(body) => body,
                Err(e) => {
                    tracing::warn!(skill = %skill_id, error = %e, "failed to load skill body");
                    continue;
                }
            };

            let pre_score = self
                .skills
                .get(skill_id)
                .and_then(|m| m.success_rate)
                .unwrap_or(0.0);

            // Format failure episodes for the prompt
            let episodes_text = format_failure_episodes(episodes);

            let skill_name = self
                .skills
                .get(skill_id)
                .map(|m| m.name.as_str())
                .unwrap_or(skill_id);

            // Call LLM
            let prompt = build_evolution_prompt(skill_name, &skill_body, &episodes_text);
            let messages = vec![
                ChatMessage::new(Role::System, EVOLUTION_SYSTEM_PROMPT),
                ChatMessage::new(Role::User, prompt),
            ];

            let task_id_str = task_id.to_string();
            let mut full_response = String::new();

            match self
                .gateway
                .chat(&self.id(), &task_id_str, &messages, &[])
                .await
            {
                Ok(stream) => {
                    tokio::pin!(stream);
                    while let Some(event) = stream.next().await {
                        match event {
                            ChatEvent::TextDelta(text) => full_response.push_str(&text),
                            ChatEvent::Done {
                                input_tokens,
                                output_tokens,
                                ..
                            } => {
                                self.gateway
                                    .record_usage(&task_id_str, input_tokens, output_tokens)
                                    .await;
                            }
                            ChatEvent::Error(e) => {
                                tracing::error!(error = %e, "LLM error during skill evolution");
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) => {
                    tracing::warn!(skill = %skill_id, error = %e, "LLM call failed");
                    continue;
                }
            }

            // Parse the LLM response
            let parsed = match parse_evolution_response(&full_response) {
                Some(p) => p,
                None => {
                    tracing::warn!(skill = %skill_id, "failed to parse evolution response");
                    continue;
                }
            };

            // Create Evolution record
            let evo_id = Ulid::new().to_string();
            let source_ids: Vec<String> = episodes.iter().map(|e| e.id.clone()).collect();
            let safety_tier = classify_safety_tier(&parsed.section);

            let mut status = EvolutionStatus::Proposed;

            // Apply if AutoApply and enabled
            if safety_tier == SafetyTier::AutoApply && self.config.auto_apply_enabled {
                // Try to apply the edit to the skill body
                let edit_result = apply_skill_edit(
                    &skill_body,
                    &parsed.action,
                    &parsed.target_text,
                    &parsed.new_text,
                );
                if let Some(new_body) = edit_result {
                    // Write the new skill body
                    if let Some(meta) = self.skills.get(skill_id) {
                        if write_skill_body(&meta.path, &new_body).is_ok() {
                            status = EvolutionStatus::Applied;
                            applied += 1;
                            tracing::info!(skill = %skill_id, "auto-applied evolution");
                        }
                    }
                }
            }

            // Build diff from the edit
            let diff = format!(
                "--- {skill_id}/SKILL.md\n+++ {skill_id}/SKILL.md\n@@ edit @@\n- {}\n+ {}",
                parsed.target_text.lines().collect::<Vec<_>>().join("\n- "),
                parsed.new_text.lines().collect::<Vec<_>>().join("\n+ "),
            );

            let now = Utc::now();
            let applied_at = if status == EvolutionStatus::Applied {
                Some(now.to_rfc3339())
            } else {
                None
            };

            let row = EvolutionRow {
                id: evo_id,
                kind: serde_json::to_string(&EvolutionKind::SkillEdit)
                    .unwrap_or_else(|_| "\"skill_edit\"".into())
                    .trim_matches('"')
                    .to_string(),
                target: skill_id.clone(),
                diff,
                reason: parsed.reason,
                source_episodes: serde_json::to_string(&source_ids).unwrap_or_default(),
                safety_tier: serde_json::to_string(&safety_tier)
                    .unwrap_or_else(|_| "\"auto_apply\"".into())
                    .trim_matches('"')
                    .to_string(),
                status: serde_json::to_string(&status)
                    .unwrap_or_else(|_| "\"proposed\"".into())
                    .trim_matches('"')
                    .to_string(),
                pre_score: pre_score as f64,
                post_score: None,
                created_at: now.to_rfc3339(),
                applied_at,
            };

            // Store evolution record
            let store = self.store.lock().await;
            if let Err(e) = store.insert_evolution(&row) {
                tracing::error!(error = %e, "failed to store evolution record");
            }
            drop(store);

            proposed += 1;
        }

        self.state = AgentState::Idle;
        Ok(vec![complete_message(task_id, proposed, applied)])
    }
}

fn complete_message(
    task_id: swx_core::id::TaskId,
    proposed: u32,
    applied: u32,
) -> Message {
    Message::new(
        AgentId::SkillEvolver,
        AgentId::Conductor,
        MessageKind::SkillEvolveComplete,
        task_id,
        MessagePayload::SkillEvolveComplete {
            evolutions_proposed: proposed,
            evolutions_applied: applied,
        },
    )
}

// ---------------------------------------------------------------------------
// LLM prompt
// ---------------------------------------------------------------------------

const EVOLUTION_SYSTEM_PROMPT: &str = "\
You are the Skill Evolver in a multi-agent software engineering swarm. \
A skill has been failing repeatedly. Analyze the failure episodes and \
propose a minimal edit to the skill's SKILL.md to prevent future failures.

Rules:
- Propose a MINIMAL delta edit, not a full rewrite
- Focus on the root cause identified in the reflections
- Output your response as JSON only, no additional text";

fn build_evolution_prompt(skill_name: &str, skill_body: &str, episodes: &str) -> String {
    format!(
        r#"Skill: {skill_name}
Current SKILL.md content:
{skill_body}

Recent failure episodes:
{episodes}

Output JSON:
{{
  "analysis": "brief analysis of the failure pattern",
  "proposed_edit": {{
    "section": "which section to edit (frontmatter/instructions/checklist)",
    "action": "replace|insert_after|insert_before|delete",
    "target_text": "the existing text to find",
    "new_text": "the replacement or new text"
  }},
  "safety_tier": "auto_apply|propose_test|arbiter_approval",
  "reason": "why this edit will prevent the failure pattern"
}}"#
    )
}

fn format_failure_episodes(episodes: &[&EpisodicMemory]) -> String {
    episodes
        .iter()
        .map(|ep| {
            let reason = match &ep.outcome {
                Outcome::Fail { reason, stage } => format!("{reason} at {stage}"),
                _ => "unknown".to_string(),
            };
            let failed = ep.what_failed.join("; ");
            let root = ep.root_cause.as_deref().unwrap_or("unknown");
            let strategy = ep.strategy_for_next.as_deref().unwrap_or("none");
            format!(
                "- Episode {}: failed ({}). What failed: {}. Root cause: {}. Strategy: {}",
                ep.id, reason, failed, root, strategy
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// LLM response parsing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, serde::Deserialize)]
struct ParsedEvolution {
    #[serde(default)]
    analysis: String,
    proposed_edit: ProposedEdit,
    #[serde(default)]
    safety_tier: String,
    reason: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
struct ProposedEdit {
    section: String,
    action: String,
    #[serde(default)]
    target_text: String,
    #[serde(default)]
    new_text: String,
}

/// Flatten for internal use
struct FlatEdit {
    section: String,
    action: String,
    target_text: String,
    new_text: String,
    reason: String,
}

fn parse_evolution_response(text: &str) -> Option<FlatEdit> {
    let json_str = extract_json(text);
    let parsed: ParsedEvolution = serde_json::from_str(json_str).ok()?;
    Some(FlatEdit {
        section: parsed.proposed_edit.section,
        action: parsed.proposed_edit.action,
        target_text: parsed.proposed_edit.target_text,
        new_text: parsed.proposed_edit.new_text,
        reason: parsed.reason,
    })
}

/// Reuse the same JSON extraction logic as ReflectionAgent.
fn extract_json(text: &str) -> &str {
    let trimmed = text.trim();
    if let Some(start) = trimmed.find("```json") {
        let body = &trimmed[start + 7..];
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }
    if let Some(start) = trimmed.find("```") {
        let body = &trimmed[start + 3..];
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }
    if let (Some(open), Some(close)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if open < close {
            return &trimmed[open..=close];
        }
    }
    trimmed
}

// ---------------------------------------------------------------------------
// Safety tier classification
// ---------------------------------------------------------------------------

fn classify_safety_tier(section: &str) -> SafetyTier {
    match section.to_lowercase().as_str() {
        "instructions" | "checklist" | "frontmatter" => SafetyTier::AutoApply,
        "scripts" | "verification" => SafetyTier::ProposeTest,
        _ => SafetyTier::ArbiterApproval,
    }
}

// ---------------------------------------------------------------------------
// Skill editing
// ---------------------------------------------------------------------------

fn apply_skill_edit(
    body: &str,
    action: &str,
    target_text: &str,
    new_text: &str,
) -> Option<String> {
    if target_text.is_empty() && action != "insert_after" && action != "insert_before" {
        return None;
    }

    match action {
        "replace" => {
            if body.contains(target_text) {
                Some(body.replacen(target_text, new_text, 1))
            } else {
                None
            }
        }
        "insert_after" => {
            if let Some(pos) = body.find(target_text) {
                let insert_pos = pos + target_text.len();
                let mut result = body[..insert_pos].to_string();
                result.push('\n');
                result.push_str(new_text);
                result.push_str(&body[insert_pos..]);
                Some(result)
            } else {
                None
            }
        }
        "insert_before" => {
            if let Some(pos) = body.find(target_text) {
                let mut result = body[..pos].to_string();
                result.push_str(new_text);
                result.push('\n');
                result.push_str(&body[pos..]);
                Some(result)
            } else {
                None
            }
        }
        "delete" => {
            if body.contains(target_text) {
                Some(body.replacen(target_text, "", 1))
            } else {
                None
            }
        }
        _ => None,
    }
}

fn write_skill_body(skill_md_path: &std::path::Path, new_body: &str) -> std::io::Result<()> {
    let content = std::fs::read_to_string(skill_md_path)?;

    // Reconstruct: keep frontmatter, replace body
    if let Some(first_delim) = content.find("---") {
        let rest = &content[first_delim + 3..];
        if let Some(second_delim) = rest.find("---") {
            let frontmatter = &content[..first_delim + 3 + second_delim + 3];
            let new_content = format!("{}\n\n{}", frontmatter, new_body);
            std::fs::write(skill_md_path, new_content)?;
            return Ok(());
        }
    }

    // Fallback: write the whole body as-is
    std::fs::write(skill_md_path, new_body)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // -- extract_json tests --

    #[test]
    fn extract_json_from_fence() {
        let input = "```json\n{\"key\": \"val\"}\n```";
        assert_eq!(extract_json(input), r#"{"key": "val"}"#);
    }

    #[test]
    fn extract_json_raw() {
        let input = "blah {\"a\": 1} blah";
        assert_eq!(extract_json(input), r#"{"a": 1}"#);
    }

    // -- classify_safety_tier tests --

    #[test]
    fn classify_instructions_as_auto_apply() {
        assert_eq!(classify_safety_tier("instructions"), SafetyTier::AutoApply);
        assert_eq!(classify_safety_tier("checklist"), SafetyTier::AutoApply);
        assert_eq!(classify_safety_tier("frontmatter"), SafetyTier::AutoApply);
    }

    #[test]
    fn classify_scripts_as_propose_test() {
        assert_eq!(classify_safety_tier("scripts"), SafetyTier::ProposeTest);
        assert_eq!(classify_safety_tier("verification"), SafetyTier::ProposeTest);
    }

    #[test]
    fn classify_unknown_as_arbiter() {
        assert_eq!(classify_safety_tier("trigger_rules"), SafetyTier::ArbiterApproval);
        assert_eq!(classify_safety_tier("unknown"), SafetyTier::ArbiterApproval);
    }

    // -- apply_skill_edit tests --

    #[test]
    fn edit_replace() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result = apply_skill_edit(body, "replace", "Do A", "Do X").unwrap();
        assert_eq!(result, "Step 1: Do X\nStep 2: Do B");
    }

    #[test]
    fn edit_insert_after() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result = apply_skill_edit(body, "insert_after", "Step 1: Do A", "Step 1.5: Do C").unwrap();
        assert!(result.contains("Step 1: Do A\nStep 1.5: Do C\nStep 2: Do B"));
    }

    #[test]
    fn edit_insert_before() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result = apply_skill_edit(body, "insert_before", "Step 2: Do B", "Step 1.5: Do C").unwrap();
        assert!(result.contains("Step 1.5: Do C\nStep 2: Do B"));
    }

    #[test]
    fn edit_delete() {
        let body = "Step 1: Do A\nStep 2: Do B\nStep 3: Do C";
        let result = apply_skill_edit(body, "delete", "Step 2: Do B\n", "").unwrap();
        assert_eq!(result, "Step 1: Do A\nStep 3: Do C");
    }

    #[test]
    fn edit_target_not_found_returns_none() {
        let body = "Step 1: Do A";
        let result = apply_skill_edit(body, "replace", "nonexistent", "new");
        assert!(result.is_none());
    }

    #[test]
    fn edit_unknown_action_returns_none() {
        let body = "Step 1: Do A";
        let result = apply_skill_edit(body, "append", "Do A", "new");
        assert!(result.is_none());
    }

    // -- parse_evolution_response tests --

    #[test]
    fn parse_valid_evolution_response() {
        let input = r#"{
            "analysis": "tests fail due to missing validation",
            "proposed_edit": {
                "section": "checklist",
                "action": "insert_after",
                "target_text": "- [ ] Run tests",
                "new_text": "- [ ] Validate input types"
            },
            "safety_tier": "auto_apply",
            "reason": "adds missing validation step"
        }"#;
        let parsed = parse_evolution_response(input).unwrap();
        assert_eq!(parsed.section, "checklist");
        assert_eq!(parsed.action, "insert_after");
        assert_eq!(parsed.target_text, "- [ ] Run tests");
        assert_eq!(parsed.new_text, "- [ ] Validate input types");
        assert_eq!(parsed.reason, "adds missing validation step");
    }

    #[test]
    fn parse_invalid_json_returns_none() {
        assert!(parse_evolution_response("not json at all").is_none());
    }

    #[test]
    fn parse_missing_required_field_returns_none() {
        let input = r#"{"analysis": "test"}"#;
        assert!(parse_evolution_response(input).is_none());
    }

    // -- format_failure_episodes tests --

    #[test]
    fn format_episodes_produces_readable_output() {
        let ep = EpisodicMemory {
            id: "ep-1".into(),
            task_id: "task-1".into(),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: Outcome::Fail {
                reason: "type error".into(),
                stage: "compilation".into(),
            },
            what_worked: vec![],
            what_failed: vec!["build failed".into()],
            root_cause: Some("missing import".into()),
            strategy_for_next: Some("add import".into()),
            generalizable_lesson: None,
            tools_used: vec![],
            skills_invoked: vec!["code-verify".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: Utc::now(),
        };
        let output = format_failure_episodes(&[&ep]);
        assert!(output.contains("ep-1"));
        assert!(output.contains("type error at compilation"));
        assert!(output.contains("build failed"));
        assert!(output.contains("missing import"));
    }
}
```

- [ ] **Step 2: Update evolve/mod.rs**

In `crates/swx-actors/src/evolve/mod.rs`, replace the entire file with:

```rust
pub mod reflection;
pub mod skill_evolver;

pub use reflection::ReflectionAgent;
pub use reflection::format_memory_context;
pub use skill_evolver::SkillEvolver;
```

- [ ] **Step 3: Run tests to verify compilation and unit tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- skill_evolver`
Expected: All unit tests PASS

- [ ] **Step 4: Run full workspace tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/evolve/skill_evolver.rs crates/swx-actors/src/evolve/mod.rs
git commit -m "feat(swx-actors): add SkillEvolver actor with LLM-driven skill editing"
```

---

## Chunk 3: Conductor Integration and Integration Tests

### Task 6: Conductor Integration

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add tasks_since_evolution counter to Conductor struct**

In `crates/swx-actors/src/conductor.rs`, add a field after `memory` (line 32):

```rust
    /// Counter for tasks since last skill evolution trigger.
    tasks_since_evolution: u32,
    /// Evolution config (for interval).
    evolution_config: EvolutionConfig,
```

Add import at the top:
```rust
use swx_core::config::EvolutionConfig;
```

- [ ] **Step 2: Initialize new fields in Conductor::new()**

In `Conductor::new()` (line 42-57), add the fields to the initializer:

```rust
            memory: None,
            tasks_since_evolution: 0,
            evolution_config: EvolutionConfig::default(),
```

- [ ] **Step 3: Add setter for evolution config**

After `set_memory_store()` (line 60-62), add:

```rust
    /// Set evolution config for periodic SkillEvolver triggering.
    pub fn set_evolution_config(&mut self, config: EvolutionConfig) {
        self.evolution_config = config;
    }
```

- [ ] **Step 4: Add send_skill_evolve_request helper**

After `send_reflection_request()` (line 529-555), add:

```rust
    /// Send a fire-and-forget SkillEvolveRequest to the SkillEvolver (if registered).
    async fn send_skill_evolve_request(&self, task: &Task) {
        if !self.agents.contains_key(&AgentId::SkillEvolver) {
            return;
        }

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SkillEvolver,
            MessageKind::SkillEvolveRequest,
            task.id,
            MessagePayload::SkillEvolveRequest {
                trigger: "periodic".into(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent(&msg).await;
    }
```

- [ ] **Step 5: Add evolution trigger in advance_through_gate5**

In `advance_through_gate5()` (line 348-375), add after the reflection request (after line 374):

```rust
        // Check if it's time to trigger skill evolution
        self.tasks_since_evolution += 1;
        if self.tasks_since_evolution >= self.evolution_config.evolution_interval {
            self.tasks_since_evolution = 0;
            self.send_skill_evolve_request(task).await;
        }
```

- [ ] **Step 6: Handle SkillEvolveRequest/Complete in message loop**

In the `run()` method's match (line 90-122), add cases after `ReflectionComplete` (after line 112):

```rust
                MessageKind::SkillEvolveRequest => {
                    warn!("unexpected SkillEvolveRequest received by conductor");
                }
                MessageKind::SkillEvolveComplete => {
                    if let MessagePayload::SkillEvolveComplete {
                        evolutions_proposed,
                        evolutions_applied,
                    } = &msg.payload
                    {
                        info!(
                            from = %msg.from,
                            proposed = evolutions_proposed,
                            applied = evolutions_applied,
                            "skill evolution complete"
                        );
                    }
                }
```

- [ ] **Step 7: Run full workspace tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests PASS

- [ ] **Step 8: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(swx-actors): integrate SkillEvolver into Conductor pipeline"
```

### Task 7: Integration Tests

**Files:**
- Create: `crates/swx-actors/tests/skill_evolver_test.rs`

- [ ] **Step 1: Create integration test file**

Create `crates/swx-actors/tests/skill_evolver_test.rs`:

```rust
use std::sync::Arc;

use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_memory::EpisodicStore;
use swx_store::db::Store;
use tokio::sync::Mutex;

use swx_actors::actor::Actor;
use swx_actors::evolve::SkillEvolver;

type SharedStore = Arc<Mutex<Store>>;

fn test_store() -> SharedStore {
    Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
}

fn mock_gateway_with_response(response: &str) -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(
        MockProvider::new(vec![MockResponse::text(response)]).with_cycling(true),
    );
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

fn make_evolve_request(task_id: TaskId) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SkillEvolver,
        MessageKind::SkillEvolveRequest,
        task_id,
        MessagePayload::SkillEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        },
    )
}

#[tokio::test]
async fn skill_evolver_returns_zero_when_no_failures() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let skills_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = SkillEvolver::new(
        gateway,
        store,
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 0);
        assert_eq!(*evolutions_applied, 0);
    } else {
        panic!("expected SkillEvolveComplete");
    }
}

#[tokio::test]
async fn skill_evolver_ignores_non_evolve_messages() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let skills_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = SkillEvolver::new(
        gateway,
        store,
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::SkillEvolver,
        MessageKind::TaskAssign,
        TaskId::new(),
        MessagePayload::TaskAssign {
            description: "unrelated".into(),
            worktree_path: None,
        },
    );

    let result = evolver.handle(msg).await.unwrap();
    assert!(result.is_empty());
}

#[tokio::test]
async fn skill_evolver_proposes_evolution_for_failing_skill() {
    let store = test_store();

    // Insert failure episodes that reference a skill
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "type error".into(),
                stage: "compilation".into(),
            },
            what_worked: vec![],
            what_failed: vec!["build failed".into()],
            root_cause: Some("missing import".into()),
            strategy_for_next: Some("add import".into()),
            generalizable_lesson: Some("always check imports".into()),
            tools_used: vec![],
            skills_invoked: vec!["code-verify".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    // Set up a skill directory with a SKILL.md
    let skills_dir = tempfile::tempdir().unwrap();
    let skill_dir = skills_dir.path().join("code-verify");
    std::fs::create_dir_all(&skill_dir).unwrap();
    std::fs::write(
        skill_dir.join("SKILL.md"),
        "---\nname: code-change-verification\ndescription: Run lint and test\nowner: tester\n---\n\n# Steps\n- [ ] Run lint\n- [ ] Run tests",
    ).unwrap();

    // Mock LLM returns a valid evolution response
    let llm_response = r#"```json
{
    "analysis": "missing import check step",
    "proposed_edit": {
        "section": "checklist",
        "action": "insert_after",
        "target_text": "- [ ] Run lint",
        "new_text": "- [ ] Check imports"
    },
    "safety_tier": "auto_apply",
    "reason": "adds import verification step to prevent recurring failures"
}
```"#;
    let gateway = mock_gateway_with_response(llm_response);

    let config = EvolutionConfig {
        auto_apply_enabled: true,
        ..EvolutionConfig::default()
    };

    let mut evolver = SkillEvolver::new(
        gateway,
        store.clone(),
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        assert_eq!(*evolutions_applied, 1);
    } else {
        panic!("expected SkillEvolveComplete");
    }

    // Verify evolution was stored
    let s = store.lock().await;
    assert_eq!(s.count_evolutions().unwrap(), 1);
    let evos = s.recent_evolutions("code-verify", 10).unwrap();
    assert_eq!(evos.len(), 1);
    assert_eq!(evos[0].status, "applied");
    assert_eq!(evos[0].target, "code-verify");

    // Verify SKILL.md was modified
    let updated = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
    assert!(updated.contains("Check imports"));
}

#[tokio::test]
async fn skill_evolver_stores_proposed_when_auto_apply_disabled() {
    let store = test_store();

    // Insert failure episodes
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "test".into(),
                stage: "test".into(),
            },
            what_worked: vec![],
            what_failed: vec!["failed".into()],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some("lesson".into()),
            tools_used: vec![],
            skills_invoked: vec!["my-skill".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    let skills_dir = tempfile::tempdir().unwrap();
    let skill_dir = skills_dir.path().join("my-skill");
    std::fs::create_dir_all(&skill_dir).unwrap();
    std::fs::write(
        skill_dir.join("SKILL.md"),
        "---\nname: my-skill\ndescription: test\nowner: any\n---\n\n# Body\nOld text",
    ).unwrap();

    let llm_response = r#"{
        "analysis": "test",
        "proposed_edit": {
            "section": "instructions",
            "action": "replace",
            "target_text": "Old text",
            "new_text": "New text"
        },
        "safety_tier": "auto_apply",
        "reason": "test fix"
    }"#;
    let gateway = mock_gateway_with_response(llm_response);

    let config = EvolutionConfig {
        auto_apply_enabled: false,
        ..EvolutionConfig::default()
    };

    let mut evolver = SkillEvolver::new(
        gateway,
        store.clone(),
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        assert_eq!(*evolutions_applied, 0); // NOT applied because auto_apply disabled
    } else {
        panic!("expected SkillEvolveComplete");
    }

    // Verify status is "proposed", not "applied"
    let s = store.lock().await;
    let evos = s.recent_evolutions("my-skill", 10).unwrap();
    assert_eq!(evos[0].status, "proposed");

    // Verify SKILL.md was NOT modified
    let content = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
    assert!(content.contains("Old text"));
    assert!(!content.contains("New text"));
}
```

- [ ] **Step 2: Run integration tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test skill_evolver_test`
Expected: All 4 tests PASS

- [ ] **Step 3: Run full workspace tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/tests/skill_evolver_test.rs
git commit -m "test(swx-actors): add SkillEvolver integration tests"
```

### Task 8: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update swx-actors description**

In `CLAUDE.md`, update the swx-actors bullet to mention SkillEvolver:

Find: `**Evolve module**: `ReflectionAgent` (post-task self-critique via Reflexion pattern, fires on Gate 3 failure, amend cycle, and terminal state).`

Replace with: `**Evolve module**: `ReflectionAgent` (post-task self-critique via Reflexion pattern, fires on Gate 3 failure, amend cycle, and terminal state), `SkillEvolver` (periodic skill improvement — analyzes episodic failure patterns, proposes delta edits to SKILL.md files, auto-applies safe changes).`

- [ ] **Step 2: Update Message Flow diagram**

In `CLAUDE.md`, add SkillEvolver to the message flow:

Find:
```
                               +→ ReflectionAgent (fire-and-forget on completion/failure)
```

Replace with:
```
                               +→ ReflectionAgent (fire-and-forget on completion/failure)
                               +→ SkillEvolver (periodic, every N tasks)
```

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md with SkillEvolver architecture"
```

- [ ] **Step 4: Final full workspace test**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: All tests PASS
