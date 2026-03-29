use crate::db::{Store, StoreResult};

pub type SkillStatRow = (String, u64, u64, Option<String>);

impl Store {
    /// Record a skill invocation, upserting the row. Increments `invocation_count`
    /// and conditionally increments `success_count`. Updates `last_invoked_at` to now.
    pub fn record_skill_invocation(&self, skill_id: &str, success: bool) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO skill_invocations (skill_id, invocation_count, success_count, last_invoked_at)
             VALUES (?1, 1, ?2, datetime('now'))
             ON CONFLICT(skill_id) DO UPDATE SET
               invocation_count = invocation_count + 1,
               success_count = success_count + ?2,
               last_invoked_at = datetime('now')",
            rusqlite::params![skill_id, if success { 1 } else { 0 }],
        )?;
        Ok(())
    }

    /// Retrieve all persisted skill invocation stats.
    /// Returns `(skill_id, invocation_count, success_count, last_invoked_at)` tuples.
    pub fn get_skill_stats(&self) -> StoreResult<Vec<SkillStatRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT skill_id, invocation_count, success_count, last_invoked_at FROM skill_invocations",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, u64>(1)?,
                row.get::<_, u64>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.into())
    }
}

#[cfg(test)]
mod tests {
    use crate::db::Store;

    #[test]
    fn record_and_retrieve_skill_invocations() {
        let store = Store::open_in_memory().unwrap();

        // First invocation (success).
        store.record_skill_invocation("code-verify", true).unwrap();
        let stats = store.get_skill_stats().unwrap();
        assert_eq!(stats.len(), 1);
        let (id, count, success, last) = &stats[0];
        assert_eq!(id, "code-verify");
        assert_eq!(*count, 1);
        assert_eq!(*success, 1);
        assert!(last.is_some());

        // Second invocation (failure).
        store.record_skill_invocation("code-verify", false).unwrap();
        let stats = store.get_skill_stats().unwrap();
        assert_eq!(stats.len(), 1);
        let (_, count, success, _) = &stats[0];
        assert_eq!(*count, 2);
        assert_eq!(*success, 1); // still 1 success

        // Different skill.
        store.record_skill_invocation("docs-sync", true).unwrap();
        let stats = store.get_skill_stats().unwrap();
        assert_eq!(stats.len(), 2);
    }

    #[test]
    fn skill_invocations_table_exists() {
        let store = Store::open_in_memory().unwrap();
        let count: i64 = store.conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='skill_invocations'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }
}
