use crate::db::{Store, StoreResult};
use rusqlite::params;

#[derive(Debug, Clone)]
pub struct ArtifactRow {
    pub id: String,
    pub task_id: String,
    pub artifact_type: String,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
}

impl Store {
    pub fn insert_artifact(&self, row: &ArtifactRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO planning_artifacts (id, task_id, artifact_type, content, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![row.id, row.task_id, row.artifact_type, row.content, row.created_at, row.updated_at],
        )?;
        Ok(())
    }

    pub fn get_artifact(
        &self,
        task_id: &str,
        artifact_type: &str,
    ) -> StoreResult<Option<ArtifactRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, artifact_type, content, created_at, updated_at
             FROM planning_artifacts WHERE task_id = ?1 AND artifact_type = ?2",
        )?;
        let mut rows = stmt.query_map(params![task_id, artifact_type], |row| {
            Ok(ArtifactRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                artifact_type: row.get(2)?,
                content: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        match rows.next() {
            Some(Ok(row)) => Ok(Some(row)),
            Some(Err(e)) => Err(e.into()),
            None => Ok(None),
        }
    }

    pub fn get_artifacts_for_task(&self, task_id: &str) -> StoreResult<Vec<ArtifactRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, artifact_type, content, created_at, updated_at
             FROM planning_artifacts WHERE task_id = ?1 ORDER BY created_at",
        )?;
        let rows = stmt.query_map(params![task_id], |row| {
            Ok(ArtifactRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                artifact_type: row.get(2)?,
                content: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        let mut result = Vec::new();
        for row in rows {
            result.push(row?);
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_and_get_artifact() {
        let store = Store::open_in_memory().unwrap();
        let row = ArtifactRow {
            id: "art_1".into(),
            task_id: "task_1".into(),
            artifact_type: "spec".into(),
            content: "## Acceptance Criteria\n1. Must do X".into(),
            created_at: "2026-03-14T00:00:00Z".into(),
            updated_at: "2026-03-14T00:00:00Z".into(),
        };
        store.insert_artifact(&row).unwrap();
        let got = store.get_artifact("task_1", "spec").unwrap().unwrap();
        assert_eq!(got.content, "## Acceptance Criteria\n1. Must do X");
    }

    #[test]
    fn get_artifact_returns_none() {
        let store = Store::open_in_memory().unwrap();
        let got = store.get_artifact("nonexistent", "spec").unwrap();
        assert!(got.is_none());
    }

    #[test]
    fn get_all_artifacts_for_task() {
        let store = Store::open_in_memory().unwrap();
        let now = "2026-03-14T00:00:00Z";
        store
            .insert_artifact(&ArtifactRow {
                id: "a1".into(),
                task_id: "t1".into(),
                artifact_type: "spec".into(),
                content: "spec content".into(),
                created_at: now.into(),
                updated_at: now.into(),
            })
            .unwrap();
        store
            .insert_artifact(&ArtifactRow {
                id: "a2".into(),
                task_id: "t1".into(),
                artifact_type: "architecture".into(),
                content: "arch content".into(),
                created_at: now.into(),
                updated_at: now.into(),
            })
            .unwrap();
        store
            .insert_artifact(&ArtifactRow {
                id: "a3".into(),
                task_id: "t2".into(),
                artifact_type: "spec".into(),
                content: "other task".into(),
                created_at: now.into(),
                updated_at: now.into(),
            })
            .unwrap();
        let artifacts = store.get_artifacts_for_task("t1").unwrap();
        assert_eq!(artifacts.len(), 2);
    }

    #[test]
    fn upsert_replaces_existing() {
        let store = Store::open_in_memory().unwrap();
        let now = "2026-03-14T00:00:00Z";
        store
            .insert_artifact(&ArtifactRow {
                id: "a1".into(),
                task_id: "t1".into(),
                artifact_type: "spec".into(),
                content: "v1".into(),
                created_at: now.into(),
                updated_at: now.into(),
            })
            .unwrap();
        store
            .insert_artifact(&ArtifactRow {
                id: "a1".into(),
                task_id: "t1".into(),
                artifact_type: "spec".into(),
                content: "v2".into(),
                created_at: now.into(),
                updated_at: now.into(),
            })
            .unwrap();
        let got = store.get_artifact("t1", "spec").unwrap().unwrap();
        assert_eq!(got.content, "v2");
    }
}
