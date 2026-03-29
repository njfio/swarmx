use crate::db::{Store, StoreResult};
use rusqlite::params;

/// Raw episode row from SQLite.
#[derive(Debug, Clone)]
pub struct EpisodeRow {
    pub id: String,
    pub task_id: String,
    pub agent_id: String,
    pub project_id: String,
    pub outcome: String,     // JSON
    pub what_worked: String, // JSON array
    pub what_failed: String, // JSON array
    pub root_cause: Option<String>,
    pub strategy_for_next: Option<String>,
    pub generalizable_lesson: Option<String>,
    pub tools_used: String,     // JSON array
    pub skills_invoked: String, // JSON array
    pub tokens_used: u64,
    pub duration_ms: u64,
    pub consolidated: bool,
    pub created_at: String, // RFC 3339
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
             FROM episodes WHERE id = ?1",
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
        // Build query with optional filters ("*" means all)
        let cols = "id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
                    consolidated, created_at";
        let mut conditions = Vec::new();
        let mut param_values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

        if agent_id != "*" {
            param_values.push(Box::new(agent_id.to_string()));
            conditions.push(format!("agent_id = ?{}", param_values.len()));
        }
        if project_id != "*" {
            param_values.push(Box::new(project_id.to_string()));
            conditions.push(format!("project_id = ?{}", param_values.len()));
        }
        param_values.push(Box::new(limit as i64));
        let limit_param = format!("?{}", param_values.len());

        let where_clause = if conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", conditions.join(" AND "))
        };

        let sql = format!(
            "SELECT {} FROM episodes {} ORDER BY created_at DESC LIMIT {}",
            cols, where_clause, limit_param
        );

        let mut stmt = self.conn.prepare(&sql)?;
        let params_ref: Vec<&dyn rusqlite::types::ToSql> =
            param_values.iter().map(|p| p.as_ref()).collect();
        let rows = stmt
            .query_map(params_ref.as_slice(), |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn unconsolidated_episodes(&self) -> StoreResult<Vec<EpisodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
                    consolidated, created_at
             FROM episodes
             WHERE consolidated = 0
             ORDER BY created_at ASC",
        )?;

        let rows = stmt
            .query_map([], |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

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
        let count: i64 = self
            .conn
            .query_row("SELECT count(*) FROM episodes", [], |row| row.get(0))?;
        Ok(count as usize)
    }

    /// Browse episodes with optional filters for agent, project, outcome, and time range.
    /// All filter parameters are optional — `None` means "all".
    #[allow(clippy::too_many_arguments)]
    pub fn browse_episodes(
        &self,
        agent_id: Option<&str>,
        project_id: Option<&str>,
        outcome_filter: Option<&str>, // "pass" or "fail"
        after: Option<&str>,          // RFC 3339 lower bound
        before: Option<&str>,         // RFC 3339 upper bound
        limit: usize,
        offset: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let mut sql = String::from(
            "SELECT id, task_id, agent_id, project_id, outcome,
                    what_worked, what_failed, root_cause, strategy_for_next,
                    generalizable_lesson, tools_used, skills_invoked, tokens_used, duration_ms,
                    consolidated, created_at
             FROM episodes WHERE 1=1",
        );
        let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

        if let Some(agent) = agent_id {
            params.push(Box::new(agent.to_string()));
            sql.push_str(&format!(" AND agent_id = ?{}", params.len()));
        }
        if let Some(project) = project_id {
            params.push(Box::new(project.to_string()));
            sql.push_str(&format!(" AND project_id = ?{}", params.len()));
        }
        if let Some(outcome) = outcome_filter {
            if outcome == "pass" {
                sql.push_str(" AND outcome LIKE '%Pass%'");
            } else if outcome == "fail" {
                sql.push_str(" AND outcome LIKE '%Fail%'");
            }
        }
        if let Some(after_date) = after {
            params.push(Box::new(after_date.to_string()));
            sql.push_str(&format!(" AND created_at >= ?{}", params.len()));
        }
        if let Some(before_date) = before {
            params.push(Box::new(before_date.to_string()));
            sql.push_str(&format!(" AND created_at <= ?{}", params.len()));
        }

        params.push(Box::new(limit as i64));
        let limit_idx = params.len();
        params.push(Box::new(offset as i64));
        let offset_idx = params.len();
        sql.push_str(&format!(
            " ORDER BY created_at DESC LIMIT ?{} OFFSET ?{}",
            limit_idx, offset_idx
        ));

        let param_refs: Vec<&dyn rusqlite::types::ToSql> =
            params.iter().map(|p| p.as_ref()).collect();
        let mut stmt = self.conn.prepare(&sql)?;
        let rows = stmt
            .query_map(param_refs.as_slice(), |row| {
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
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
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
        assert_eq!(
            found.generalizable_lesson.as_deref(),
            Some("always check types")
        );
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
        assert_eq!(uncons.len(), 2); // ep-1 and ep-2 (not consolidated), ep-3 excluded (consolidated)
        assert_eq!(uncons[0].id, "ep-1");
        assert_eq!(uncons[1].id, "ep-2");
    }

    #[test]
    fn test_mark_consolidated() {
        let store = Store::open_in_memory().unwrap();
        let ep = make_episode("ep-1", "backend", "proj-1", Some("lesson"));
        store.insert_episode(&ep).unwrap();

        let before = store.unconsolidated_episodes().unwrap();
        assert_eq!(before.len(), 1);

        store
            .mark_episodes_consolidated(&["ep-1".to_string()])
            .unwrap();

        let after = store.unconsolidated_episodes().unwrap();
        assert_eq!(after.len(), 0);
    }

    #[test]
    fn test_count_episodes() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.count_episodes().unwrap(), 0);

        store
            .insert_episode(&make_episode("ep-1", "backend", "proj-1", None))
            .unwrap();
        store
            .insert_episode(&make_episode("ep-2", "backend", "proj-1", None))
            .unwrap();

        assert_eq!(store.count_episodes().unwrap(), 2);
    }

    #[test]
    fn test_browse_episodes_no_filters() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_episode(&make_episode("ep-1", "backend", "proj-1", None))
            .unwrap();
        store
            .insert_episode(&make_episode("ep-2", "frontend", "proj-2", None))
            .unwrap();

        let results = store
            .browse_episodes(None, None, None, None, None, 50, 0)
            .unwrap();
        assert_eq!(results.len(), 2);
    }

    #[test]
    fn test_browse_episodes_filter_by_agent() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_episode(&make_episode("ep-1", "backend", "proj-1", None))
            .unwrap();
        store
            .insert_episode(&make_episode("ep-2", "frontend", "proj-1", None))
            .unwrap();

        let results = store
            .browse_episodes(Some("backend"), None, None, None, None, 50, 0)
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].agent_id, "backend");
    }

    #[test]
    fn test_browse_episodes_filter_by_project() {
        let store = Store::open_in_memory().unwrap();
        store
            .insert_episode(&make_episode("ep-1", "backend", "proj-1", None))
            .unwrap();
        store
            .insert_episode(&make_episode("ep-2", "backend", "proj-2", None))
            .unwrap();

        let results = store
            .browse_episodes(None, Some("proj-2"), None, None, None, 50, 0)
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].project_id, "proj-2");
    }

    #[test]
    fn test_browse_episodes_filter_by_outcome() {
        let store = Store::open_in_memory().unwrap();
        let pass_ep = make_episode("ep-1", "backend", "proj-1", None);
        let mut fail_ep = make_episode("ep-2", "backend", "proj-1", None);
        fail_ep.outcome = r#"{"Fail":{"reason":"error","stage":"build"}}"#.to_string();

        store.insert_episode(&pass_ep).unwrap();
        store.insert_episode(&fail_ep).unwrap();

        let pass_results = store
            .browse_episodes(None, None, Some("pass"), None, None, 50, 0)
            .unwrap();
        assert_eq!(pass_results.len(), 1);
        assert_eq!(pass_results[0].id, "ep-1");

        let fail_results = store
            .browse_episodes(None, None, Some("fail"), None, None, 50, 0)
            .unwrap();
        assert_eq!(fail_results.len(), 1);
        assert_eq!(fail_results[0].id, "ep-2");
    }

    #[test]
    fn test_browse_episodes_time_range() {
        let store = Store::open_in_memory().unwrap();
        let mut ep1 = make_episode("ep-1", "backend", "proj-1", None);
        ep1.created_at = "2026-01-01T00:00:00Z".to_string();
        let mut ep2 = make_episode("ep-2", "backend", "proj-1", None);
        ep2.created_at = "2026-06-01T00:00:00Z".to_string();
        let mut ep3 = make_episode("ep-3", "backend", "proj-1", None);
        ep3.created_at = "2026-12-01T00:00:00Z".to_string();

        store.insert_episode(&ep1).unwrap();
        store.insert_episode(&ep2).unwrap();
        store.insert_episode(&ep3).unwrap();

        let results = store
            .browse_episodes(
                None,
                None,
                None,
                Some("2026-03-01T00:00:00Z"),
                Some("2026-09-01T00:00:00Z"),
                50,
                0,
            )
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, "ep-2");
    }

    #[test]
    fn test_browse_episodes_pagination() {
        let store = Store::open_in_memory().unwrap();
        for i in 0..5 {
            let mut ep = make_episode(&format!("ep-{i}"), "backend", "proj-1", None);
            ep.created_at = format!("2026-03-1{i}T00:00:00Z");
            store.insert_episode(&ep).unwrap();
        }

        let page1 = store
            .browse_episodes(None, None, None, None, None, 2, 0)
            .unwrap();
        assert_eq!(page1.len(), 2);

        let page2 = store
            .browse_episodes(None, None, None, None, None, 2, 2)
            .unwrap();
        assert_eq!(page2.len(), 2);

        let page3 = store
            .browse_episodes(None, None, None, None, None, 2, 4)
            .unwrap();
        assert_eq!(page3.len(), 1);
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
        assert!(
            found_ep1.consolidated,
            "ep-1 (old with lesson) should be consolidated"
        );

        // recent-with-lesson should still be not consolidated
        let found_ep3 = store.get_episode("ep-3").unwrap().unwrap();
        assert!(
            !found_ep3.consolidated,
            "ep-3 (recent with lesson) should not be consolidated"
        );

        // old-without-lesson should still be not consolidated
        let found_ep2 = store.get_episode("ep-2").unwrap().unwrap();
        assert!(
            !found_ep2.consolidated,
            "ep-2 (old without lesson) should not be consolidated"
        );
    }
}
