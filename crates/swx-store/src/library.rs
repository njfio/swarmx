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

impl Store {
    // -------------------------------------------------------------------------
    // Library Entries
    // -------------------------------------------------------------------------

    pub fn insert_library_entry(&self, row: &LibraryEntryRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_entries (id, kind, target, context_tags, content_hash,
             source_project_id, source_evolution_ids, evidence_score, generalizability_score,
             adoption_count, status, promoted_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![
                row.id,
                row.kind,
                row.target,
                row.context_tags,
                row.content_hash,
                row.source_project_id,
                row.source_evolution_ids,
                row.evidence_score,
                row.generalizability_score,
                row.adoption_count,
                row.status,
                row.promoted_at,
                row.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_library_entry(&self, id: &str) -> StoreResult<Option<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id,
                    source_evolution_ids, evidence_score, generalizability_score, adoption_count,
                    status, promoted_at, created_at
             FROM library_entries WHERE id = ?1",
        )?;

        let result = stmt.query_row(params![id], read_library_entry_row);
        match result {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn list_library_entries_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id,
                    source_evolution_ids, evidence_score, generalizability_score, adoption_count,
                    status, promoted_at, created_at
             FROM library_entries
             WHERE status = ?1
             ORDER BY created_at DESC
             LIMIT ?2",
        )?;

        let rows = stmt
            .query_map(params![status, limit as i64], read_library_entry_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn list_all_library_entries(&self, limit: usize) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id,
                    source_evolution_ids, evidence_score, generalizability_score, adoption_count,
                    status, promoted_at, created_at
             FROM library_entries
             ORDER BY created_at DESC
             LIMIT ?1",
        )?;

        let rows = stmt
            .query_map(params![limit as i64], read_library_entry_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn update_library_entry_status(
        &self,
        id: &str,
        status: &str,
        promoted_at: Option<&str>,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET status = ?1, promoted_at = ?2 WHERE id = ?3",
            params![status, promoted_at, id],
        )?;
        Ok(())
    }

    pub fn update_library_entry_scores(
        &self,
        id: &str,
        evidence_score: f64,
        adoption_count: i64,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET evidence_score = ?1, adoption_count = ?2 WHERE id = ?3",
            params![evidence_score, adoption_count, id],
        )?;
        Ok(())
    }

    pub fn update_library_entry_context_tags(
        &self,
        id: &str,
        context_tags: &str,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_entries SET context_tags = ?1 WHERE id = ?2",
            params![context_tags, id],
        )?;
        Ok(())
    }

    pub fn unadopted_entries_for_project(
        &self,
        project_id: &str,
        status: &str,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, context_tags, content_hash, source_project_id,
                    source_evolution_ids, evidence_score, generalizability_score, adoption_count,
                    status, promoted_at, created_at
             FROM library_entries le
             WHERE le.status = ?1
               AND le.source_project_id != ?2
               AND NOT EXISTS (
                   SELECT 1 FROM library_adoptions la
                   WHERE la.library_entry_id = le.id AND la.project_id = ?2
               )
             ORDER BY le.evidence_score DESC",
        )?;

        let rows = stmt
            .query_map(params![status, project_id], read_library_entry_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn find_unpromoted_evolutions(&self) -> StoreResult<Vec<crate::evolutions::EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions
             WHERE project_id IS NOT NULL
               AND project_specific = 0
               AND NOT EXISTS (
                   SELECT 1 FROM library_entries le, json_each(le.source_evolution_ids) j
                   WHERE j.value = evolutions.id
               )
             ORDER BY created_at DESC",
        )?;

        let rows = stmt
            .query_map([], |row| {
                Ok(crate::evolutions::EvolutionRow {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Count distinct projects with applied evolutions for a given kind + target.
    pub fn count_cross_project_evolutions(&self, kind: &str, target: &str) -> StoreResult<i64> {
        let count = self.conn.query_row(
            "SELECT COUNT(DISTINCT project_id) FROM evolutions
             WHERE kind = ?1 AND target = ?2 AND status = 'applied' AND project_id IS NOT NULL",
            params![kind, target],
            |r| r.get(0),
        )?;
        Ok(count)
    }

    pub fn mark_evolution_project_specific(&self, id: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE evolutions SET project_specific = 1 WHERE id = ?1",
            params![id],
        )?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Library Adoptions
    // -------------------------------------------------------------------------

    pub fn insert_library_adoption(&self, row: &LibraryAdoptionRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_adoptions (id, library_entry_id, project_id, applied_at, local_evolution_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                row.id,
                row.library_entry_id,
                row.project_id,
                row.applied_at,
                row.local_evolution_id,
            ],
        )?;
        Ok(())
    }

    pub fn list_adoptions_for_project(
        &self,
        project_id: &str,
    ) -> StoreResult<Vec<LibraryAdoptionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, library_entry_id, project_id, applied_at, local_evolution_id
             FROM library_adoptions
             WHERE project_id = ?1
             ORDER BY applied_at DESC",
        )?;

        let rows = stmt
            .query_map(params![project_id], |row| {
                Ok(LibraryAdoptionRow {
                    id: row.get(0)?,
                    library_entry_id: row.get(1)?,
                    project_id: row.get(2)?,
                    applied_at: row.get(3)?,
                    local_evolution_id: row.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn count_adoptions_for_entry(&self, library_entry_id: &str) -> StoreResult<i64> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_adoptions WHERE library_entry_id = ?1",
            params![library_entry_id],
            |row| row.get(0),
        )?;
        Ok(count)
    }

    pub fn repoint_adoptions(&self, old_entry_id: &str, new_entry_id: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_adoptions SET library_entry_id = ?1 WHERE library_entry_id = ?2",
            params![new_entry_id, old_entry_id],
        )?;
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Library Principles
    // -------------------------------------------------------------------------

    pub fn insert_library_principle(&self, row: &LibraryPrincipleRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO library_principles (id, title, body, source_entry_ids, confidence, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                row.id,
                row.title,
                row.body,
                row.source_entry_ids,
                row.confidence,
                row.status,
                row.created_at,
                row.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_library_principle(&self, id: &str) -> StoreResult<Option<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at
             FROM library_principles WHERE id = ?1",
        )?;

        let result = stmt.query_row(params![id], |row| {
            Ok(LibraryPrincipleRow {
                id: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
                source_entry_ids: row.get(3)?,
                confidence: row.get(4)?,
                status: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        });

        match result {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn list_active_principles(&self) -> StoreResult<Vec<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at
             FROM library_principles
             WHERE status = 'active'
             ORDER BY confidence DESC",
        )?;

        let rows = stmt
            .query_map([], |row| {
                Ok(LibraryPrincipleRow {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    body: row.get(2)?,
                    source_entry_ids: row.get(3)?,
                    confidence: row.get(4)?,
                    status: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn update_principle_status(&self, id: &str, status: &str) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE library_principles SET status = ?1, updated_at = datetime('now') WHERE id = ?2",
            params![status, id],
        )?;
        Ok(())
    }

    pub fn list_all_principles(&self, limit: usize) -> StoreResult<Vec<LibraryPrincipleRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, body, source_entry_ids, confidence, status, created_at, updated_at
             FROM library_principles
             ORDER BY created_at DESC
             LIMIT ?1",
        )?;

        let rows = stmt
            .query_map(params![limit as i64], |row| {
                Ok(LibraryPrincipleRow {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    body: row.get(2)?,
                    source_entry_ids: row.get(3)?,
                    confidence: row.get(4)?,
                    status: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    // -------------------------------------------------------------------------
    // Stats
    // -------------------------------------------------------------------------

    pub fn library_stats(&self) -> StoreResult<LibraryStats> {
        let candidates: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_entries WHERE status = 'candidate'",
            [],
            |row| row.get(0),
        )?;
        let promoted: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_entries WHERE status = 'promoted'",
            [],
            |row| row.get(0),
        )?;
        let retired: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_entries WHERE status = 'retired'",
            [],
            |row| row.get(0),
        )?;
        let active_principles: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM library_principles WHERE status = 'active'",
            [],
            |row| row.get(0),
        )?;
        let total_adoptions: i64 =
            self.conn
                .query_row("SELECT COUNT(*) FROM library_adoptions", [], |row| {
                    row.get(0)
                })?;
        Ok(LibraryStats {
            candidates,
            promoted,
            retired,
            active_principles,
            total_adoptions,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Store;
    use crate::evolutions::EvolutionRow;

    fn make_entry(id: &str, status: &str) -> LibraryEntryRow {
        LibraryEntryRow {
            id: id.to_string(),
            kind: "skill_edit".to_string(),
            target: "code-verify".to_string(),
            context_tags: "{}".to_string(),
            content_hash: "abc123".to_string(),
            source_project_id: "proj-1".to_string(),
            source_evolution_ids: "[]".to_string(),
            evidence_score: 0.8,
            generalizability_score: 0.7,
            adoption_count: 0,
            status: status.to_string(),
            promoted_at: None,
            created_at: "2026-03-15T00:00:00Z".to_string(),
        }
    }

    fn make_adoption(id: &str, entry_id: &str, project_id: &str) -> LibraryAdoptionRow {
        LibraryAdoptionRow {
            id: id.to_string(),
            library_entry_id: entry_id.to_string(),
            project_id: project_id.to_string(),
            applied_at: "2026-03-15T01:00:00Z".to_string(),
            local_evolution_id: None,
        }
    }

    fn make_principle(id: &str, confidence: f64, status: &str) -> LibraryPrincipleRow {
        LibraryPrincipleRow {
            id: id.to_string(),
            title: format!("Principle {id}"),
            body: "Use consistent patterns.".to_string(),
            source_entry_ids: "[]".to_string(),
            confidence,
            status: status.to_string(),
            created_at: "2026-03-15T00:00:00Z".to_string(),
            updated_at: "2026-03-15T00:00:00Z".to_string(),
        }
    }

    fn make_evolution(id: &str, project_id: Option<&str>, project_specific: bool) -> EvolutionRow {
        EvolutionRow {
            id: id.to_string(),
            kind: "skill_edit".to_string(),
            target: "code-verify".to_string(),
            diff: "- old\n+ new".to_string(),
            reason: "fix".to_string(),
            source_episodes: "[]".to_string(),
            safety_tier: "auto_apply".to_string(),
            status: "applied".to_string(),
            pre_score: 0.6,
            post_score: None,
            created_at: "2026-03-15T00:00:00Z".to_string(),
            applied_at: None,
            project_id: project_id.map(|s| s.to_string()),
            project_specific,
        }
    }

    #[test]
    fn test_insert_and_get_library_entry() {
        let store = Store::open_in_memory().unwrap();
        let entry = make_entry("entry-1", "candidate");
        store.insert_library_entry(&entry).unwrap();

        let found = store.get_library_entry("entry-1").unwrap().unwrap();
        assert_eq!(found.id, "entry-1");
        assert_eq!(found.status, "candidate");
        assert_eq!(found.source_project_id, "proj-1");
        assert!((found.evidence_score - 0.8).abs() < f64::EPSILON);
        assert!(found.promoted_at.is_none());
    }

    #[test]
    fn test_list_library_entries_by_status() {
        let store = Store::open_in_memory().unwrap();

        let mut e1 = make_entry("entry-1", "promoted");
        e1.created_at = "2026-03-15T01:00:00Z".to_string();
        let mut e2 = make_entry("entry-2", "promoted");
        e2.created_at = "2026-03-15T02:00:00Z".to_string();
        let e3 = make_entry("entry-3", "candidate");

        store.insert_library_entry(&e1).unwrap();
        store.insert_library_entry(&e2).unwrap();
        store.insert_library_entry(&e3).unwrap();

        let promoted = store
            .list_library_entries_by_status("promoted", 10)
            .unwrap();
        assert_eq!(promoted.len(), 2);

        let candidates = store
            .list_library_entries_by_status("candidate", 10)
            .unwrap();
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].id, "entry-3");
    }

    #[test]
    fn test_insert_and_list_adoptions() {
        let store = Store::open_in_memory().unwrap();
        let entry = make_entry("entry-1", "promoted");
        store.insert_library_entry(&entry).unwrap();

        let adoption = make_adoption("adopt-1", "entry-1", "proj-2");
        store.insert_library_adoption(&adoption).unwrap();

        let adoptions = store.list_adoptions_for_project("proj-2").unwrap();
        assert_eq!(adoptions.len(), 1);
        assert_eq!(adoptions[0].library_entry_id, "entry-1");
        assert_eq!(adoptions[0].project_id, "proj-2");

        // Different project returns empty
        let other = store.list_adoptions_for_project("proj-999").unwrap();
        assert!(other.is_empty());
    }

    #[test]
    fn test_adoption_unique_constraint() {
        let store = Store::open_in_memory().unwrap();
        let entry = make_entry("entry-1", "promoted");
        store.insert_library_entry(&entry).unwrap();

        let a1 = make_adoption("adopt-1", "entry-1", "proj-2");
        store.insert_library_adoption(&a1).unwrap();

        // Duplicate (entry_id, project_id) must fail
        let a2 = make_adoption("adopt-2", "entry-1", "proj-2");
        let result = store.insert_library_adoption(&a2);
        assert!(result.is_err(), "duplicate adoption should fail");
    }

    #[test]
    fn test_insert_and_get_principle() {
        let store = Store::open_in_memory().unwrap();
        let p = make_principle("prin-1", 0.92, "active");
        store.insert_library_principle(&p).unwrap();

        let found = store.get_library_principle("prin-1").unwrap().unwrap();
        assert_eq!(found.id, "prin-1");
        assert_eq!(found.status, "active");
        assert!((found.confidence - 0.92).abs() < f64::EPSILON);
    }

    #[test]
    fn test_list_active_principles() {
        let store = Store::open_in_memory().unwrap();

        store
            .insert_library_principle(&make_principle("prin-1", 0.5, "active"))
            .unwrap();
        store
            .insert_library_principle(&make_principle("prin-2", 0.9, "active"))
            .unwrap();
        store
            .insert_library_principle(&make_principle("prin-3", 0.7, "retired"))
            .unwrap();

        let active = store.list_active_principles().unwrap();
        assert_eq!(active.len(), 2);
        // ORDER BY confidence DESC
        assert_eq!(active[0].id, "prin-2");
        assert_eq!(active[1].id, "prin-1");
    }

    #[test]
    fn test_unadopted_entries_for_project() {
        let store = Store::open_in_memory().unwrap();

        // Two promoted entries from proj-1
        let e1 = make_entry("entry-1", "promoted");
        let e2 = make_entry("entry-2", "promoted");
        store.insert_library_entry(&e1).unwrap();
        store.insert_library_entry(&e2).unwrap();

        // proj-2 adopts entry-1
        store
            .insert_library_adoption(&make_adoption("adopt-1", "entry-1", "proj-2"))
            .unwrap();

        // proj-2 should only see entry-2 as unadopted
        let unadopted = store
            .unadopted_entries_for_project("proj-2", "promoted")
            .unwrap();
        assert_eq!(unadopted.len(), 1);
        assert_eq!(unadopted[0].id, "entry-2");
    }

    #[test]
    fn test_update_library_entry_status() {
        let store = Store::open_in_memory().unwrap();
        let entry = make_entry("entry-1", "candidate");
        store.insert_library_entry(&entry).unwrap();

        store
            .update_library_entry_status("entry-1", "promoted", Some("2026-03-15T02:00:00Z"))
            .unwrap();

        let found = store.get_library_entry("entry-1").unwrap().unwrap();
        assert_eq!(found.status, "promoted");
        assert_eq!(found.promoted_at.as_deref(), Some("2026-03-15T02:00:00Z"));
    }

    #[test]
    fn test_find_unpromoted_evolutions() {
        let store = Store::open_in_memory().unwrap();

        // evo-1: has project_id, not project_specific → should appear
        let evo1 = make_evolution("evo-1", Some("proj-1"), false);
        store.insert_evolution(&evo1).unwrap();

        // evo-2: no project_id → excluded
        let evo2 = make_evolution("evo-2", None, false);
        store.insert_evolution(&evo2).unwrap();

        // evo-3: has project_id but already referenced in a library_entry → excluded
        let evo3 = make_evolution("evo-3", Some("proj-1"), false);
        store.insert_evolution(&evo3).unwrap();

        let mut entry = make_entry("entry-lib", "promoted");
        entry.source_evolution_ids = r#"["evo-3"]"#.to_string();
        store.insert_library_entry(&entry).unwrap();

        let unpromoted = store.find_unpromoted_evolutions().unwrap();
        let ids: Vec<&str> = unpromoted.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, vec!["evo-1"], "expected only evo-1, got: {ids:?}");
    }

    #[test]
    fn test_mark_evolution_project_specific() {
        let store = Store::open_in_memory().unwrap();

        let evo1 = make_evolution("evo-1", Some("proj-1"), false);
        store.insert_evolution(&evo1).unwrap();

        // Before marking: appears in unpromoted
        let before = store.find_unpromoted_evolutions().unwrap();
        assert_eq!(before.len(), 1);

        store.mark_evolution_project_specific("evo-1").unwrap();

        // After marking: excluded from unpromoted
        let after = store.find_unpromoted_evolutions().unwrap();
        assert!(
            after.is_empty(),
            "should be empty after marking project_specific"
        );
    }

    #[test]
    fn test_library_stats() {
        let store = Store::open_in_memory().unwrap();

        let mut e1 = make_entry("e1", "candidate");
        e1.source_project_id = "proj-1".to_string();
        let mut e2 = make_entry("e2", "promoted");
        e2.source_project_id = "proj-1".to_string();
        let mut e3 = make_entry("e3", "promoted");
        e3.source_project_id = "proj-1".to_string();
        let mut e4 = make_entry("e4", "retired");
        e4.source_project_id = "proj-1".to_string();

        store.insert_library_entry(&e1).unwrap();
        store.insert_library_entry(&e2).unwrap();
        store.insert_library_entry(&e3).unwrap();
        store.insert_library_entry(&e4).unwrap();

        store
            .insert_library_principle(&make_principle("p1", 0.9, "active"))
            .unwrap();
        store
            .insert_library_principle(&make_principle("p2", 0.5, "retired"))
            .unwrap();

        store
            .insert_library_adoption(&make_adoption("a1", "e2", "proj-2"))
            .unwrap();
        store
            .insert_library_adoption(&make_adoption("a2", "e3", "proj-2"))
            .unwrap();
        store
            .insert_library_adoption(&make_adoption("a3", "e2", "proj-3"))
            .unwrap();

        let stats = store.library_stats().unwrap();
        assert_eq!(stats.candidates, 1);
        assert_eq!(stats.promoted, 2);
        assert_eq!(stats.retired, 1);
        assert_eq!(stats.active_principles, 1);
        assert_eq!(stats.total_adoptions, 3);
    }
}
