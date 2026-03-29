use crate::db::{Store, StoreResult};
use rusqlite::params;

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
    pub created_at: String, // RFC 3339
    pub applied_at: Option<String>,
    pub project_id: Option<String>,
    pub project_specific: bool,
}

impl Store {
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

    pub fn get_evolution(&self, id: &str) -> StoreResult<Option<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions WHERE id = ?1",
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

    pub fn recent_evolutions(&self, target: &str, limit: usize) -> StoreResult<Vec<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions
             WHERE target = ?1
             ORDER BY created_at DESC
             LIMIT ?2",
        )?;

        let rows = stmt
            .query_map(params![target, limit as i64], |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn list_evolutions_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions
             WHERE status = ?1
             ORDER BY created_at DESC
             LIMIT ?2",
        )?;

        let rows = stmt
            .query_map(params![status, limit as i64], |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn list_all_evolutions(&self, limit: usize) -> StoreResult<Vec<EvolutionRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, target, diff, reason, source_episodes,
                    safety_tier, status, pre_score, post_score,
                    created_at, applied_at, project_id, project_specific
             FROM evolutions
             ORDER BY created_at DESC
             LIMIT ?1",
        )?;

        let rows = stmt
            .query_map(params![limit as i64], |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn count_evolutions(&self) -> StoreResult<usize> {
        let count: i64 = self
            .conn
            .query_row("SELECT count(*) FROM evolutions", [], |row| row.get(0))?;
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
            project_id: None,
            project_specific: false,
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

        store
            .update_evolution_status("evo-1", "applied", Some(0.9), Some("2026-03-11T01:00:00Z"))
            .unwrap();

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
    fn test_list_evolutions_by_status() {
        let store = Store::open_in_memory().unwrap();

        let mut e1 = make_evolution("evo-1", "code-verify", "proposed");
        e1.created_at = "2026-03-11T01:00:00Z".to_string();
        let mut e2 = make_evolution("evo-2", "docs-sync", "applied");
        e2.created_at = "2026-03-11T02:00:00Z".to_string();
        let mut e3 = make_evolution("evo-3", "code-verify", "proposed");
        e3.created_at = "2026-03-11T03:00:00Z".to_string();

        store.insert_evolution(&e1).unwrap();
        store.insert_evolution(&e2).unwrap();
        store.insert_evolution(&e3).unwrap();

        let proposed = store.list_evolutions_by_status("proposed", 10).unwrap();
        assert_eq!(proposed.len(), 2);
        assert_eq!(proposed[0].id, "evo-3"); // most recent first
        assert_eq!(proposed[1].id, "evo-1");

        let applied = store.list_evolutions_by_status("applied", 10).unwrap();
        assert_eq!(applied.len(), 1);
        assert_eq!(applied[0].id, "evo-2");

        let rejected = store.list_evolutions_by_status("rejected", 10).unwrap();
        assert_eq!(rejected.len(), 0);
    }

    #[test]
    fn test_list_all_evolutions() {
        let store = Store::open_in_memory().unwrap();

        let mut e1 = make_evolution("evo-1", "s1", "proposed");
        e1.created_at = "2026-03-11T01:00:00Z".to_string();
        let mut e2 = make_evolution("evo-2", "s2", "applied");
        e2.created_at = "2026-03-11T02:00:00Z".to_string();
        let mut e3 = make_evolution("evo-3", "s3", "rejected");
        e3.created_at = "2026-03-11T03:00:00Z".to_string();

        store.insert_evolution(&e1).unwrap();
        store.insert_evolution(&e2).unwrap();
        store.insert_evolution(&e3).unwrap();

        let all = store.list_all_evolutions(10).unwrap();
        assert_eq!(all.len(), 3);
        assert_eq!(all[0].id, "evo-3"); // most recent first

        let limited = store.list_all_evolutions(2).unwrap();
        assert_eq!(limited.len(), 2);
    }

    #[test]
    fn test_count_evolutions() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.count_evolutions().unwrap(), 0);

        store
            .insert_evolution(&make_evolution("evo-1", "s1", "proposed"))
            .unwrap();
        store
            .insert_evolution(&make_evolution("evo-2", "s2", "applied"))
            .unwrap();
        assert_eq!(store.count_evolutions().unwrap(), 2);
    }

    #[test]
    fn test_evolution_row_with_project_id() {
        let store = Store::open_in_memory().unwrap();
        let mut row = make_evolution("evo-proj", "code-verify", "applied");
        row.project_id = Some("proj-1".into());
        row.project_specific = false;
        store.insert_evolution(&row).unwrap();
        let got = store.get_evolution("evo-proj").unwrap().unwrap();
        assert_eq!(got.project_id, Some("proj-1".into()));
        assert!(!got.project_specific);
    }
}
