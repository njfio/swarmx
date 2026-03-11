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
    pub skills_invoked: String,    // JSON array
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
             generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
             consolidated, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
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
                row.skills_invoked,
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
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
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
                skills_invoked: row.get(11)?,
                tokens_used: row.get::<_, i64>(12)? as u64,
                duration_ms: row.get::<_, i64>(13)? as u64,
                consolidated: row.get(14)?,
                created_at: row.get(15)?,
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
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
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
                skills_invoked: row.get(11)?,
                tokens_used: row.get::<_, i64>(12)? as u64,
                duration_ms: row.get::<_, i64>(13)? as u64,
                consolidated: row.get(14)?,
                created_at: row.get(15)?,
            })
        })?.collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn unconsolidated_episodes(&self) -> StoreResult<Vec<EpisodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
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
                skills_invoked: row.get(11)?,
                tokens_used: row.get::<_, i64>(12)? as u64,
                duration_ms: row.get::<_, i64>(13)? as u64,
                consolidated: row.get(14)?,
                created_at: row.get(15)?,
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
            skills_invoked: "[]".to_string(),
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

    #[test]
    fn test_archive_old_episodes() {
        let store = Store::open_in_memory().unwrap();

        // 1. Old episode WITH lesson
        let mut ep1 = make_episode("ep-1", "backend", "proj-1", Some("always check types"));
        ep1.created_at = "2025-01-01T00:00:00Z".to_string();

        // 2. Old episode WITHOUT lesson
        let mut ep2 = make_episode("ep-2", "backend", "proj-1", None);
        ep2.created_at = "2025-01-01T00:00:00Z".to_string();

        // 3. Recent episode WITH lesson
        let mut ep3 = make_episode("ep-3", "backend", "proj-1", Some("test everything"));
        ep3.created_at = "2026-12-01T00:00:00Z".to_string();

        store.insert_episode(&ep1).unwrap();
        store.insert_episode(&ep2).unwrap();
        store.insert_episode(&ep3).unwrap();

        let archived = store.archive_old_episodes("2026-06-01T00:00:00Z").unwrap();
        assert_eq!(archived, 1, "only old-with-lesson should be archived");

        // old-with-lesson should now be consolidated
        let found_ep1 = store.get_episode("ep-1").unwrap().unwrap();
        assert!(found_ep1.consolidated, "ep-1 (old with lesson) should be consolidated");

        // recent-with-lesson should still be not consolidated
        let found_ep3 = store.get_episode("ep-3").unwrap().unwrap();
        assert!(!found_ep3.consolidated, "ep-3 (recent with lesson) should not be consolidated");

        // old-without-lesson should still be not consolidated
        let found_ep2 = store.get_episode("ep-2").unwrap().unwrap();
        assert!(!found_ep2.consolidated, "ep-2 (old without lesson) should not be consolidated");
    }
}
