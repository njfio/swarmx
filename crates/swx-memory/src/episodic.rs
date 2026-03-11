use chrono::{DateTime, Utc};
use swx_store::episodes::EpisodeRow;
use tracing::debug;

use crate::{EpisodicMemory, MemoryError, SharedStore};

pub struct EpisodicStore {
    store: SharedStore,
}

impl EpisodicStore {
    pub fn new(store: SharedStore) -> Result<Self, MemoryError> {
        Ok(Self { store })
    }

    /// Record a new episodic memory (reflection).
    pub async fn record(&self, memory: &EpisodicMemory) -> Result<(), MemoryError> {
        let row = to_row(memory)?;
        let store = self.store.lock().await;
        store.insert_episode(&row)?;
        debug!("recorded episode {}", memory.id);
        Ok(())
    }

    /// Get a specific episode by ID.
    pub async fn get(&self, id: &str) -> Result<Option<EpisodicMemory>, MemoryError> {
        let store = self.store.lock().await;
        let row = store.get_episode(id)?;
        row.map(|r| from_row(&r)).transpose()
    }

    /// Find recent episodes for a given agent and project.
    pub async fn recent(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> Result<Vec<EpisodicMemory>, MemoryError> {
        let store = self.store.lock().await;
        let rows = store.recent_episodes(agent_id, project_id, limit)?;
        rows.iter().map(|r| from_row(r)).collect()
    }

    /// Find episodes with a generalizable lesson that haven't been consolidated.
    pub async fn unconsolidated(&self) -> Result<Vec<EpisodicMemory>, MemoryError> {
        let store = self.store.lock().await;
        let rows = store.unconsolidated_episodes()?;
        rows.iter().map(|r| from_row(r)).collect()
    }

    /// Mark episodes as consolidated.
    pub async fn mark_consolidated(&self, ids: &[String]) -> Result<(), MemoryError> {
        let store = self.store.lock().await;
        store.mark_episodes_consolidated(ids)?;
        Ok(())
    }

    /// Count total episodes.
    pub async fn count(&self) -> Result<usize, MemoryError> {
        let store = self.store.lock().await;
        Ok(store.count_episodes()?)
    }

    /// Archive episodes older than `days` that have generalizable lessons.
    pub async fn archive_old_episodes(&self, days: u32) -> Result<u32, MemoryError> {
        let cutoff = (chrono::Utc::now() - chrono::Duration::days(days as i64)).to_rfc3339();
        let store = self.store.lock().await;
        let count = store.archive_old_episodes(&cutoff)?;
        Ok(count as u32)
    }
}

fn to_row(memory: &EpisodicMemory) -> Result<EpisodeRow, MemoryError> {
    Ok(EpisodeRow {
        id: memory.id.clone(),
        task_id: memory.task_id.clone(),
        agent_id: memory.agent_id.clone(),
        project_id: memory.project_id.clone(),
        outcome: serde_json::to_string(&memory.outcome)?,
        what_worked: serde_json::to_string(&memory.what_worked)?,
        what_failed: serde_json::to_string(&memory.what_failed)?,
        root_cause: memory.root_cause.clone(),
        strategy_for_next: memory.strategy_for_next.clone(),
        generalizable_lesson: memory.generalizable_lesson.clone(),
        tools_used: serde_json::to_string(&memory.tools_used)?,
        skills_invoked: serde_json::to_string(&memory.skills_invoked)?,
        tokens_used: memory.tokens_used,
        duration_ms: memory.duration_ms,
        consolidated: memory.consolidated,
        created_at: memory.created_at.to_rfc3339(),
    })
}

fn from_row(row: &EpisodeRow) -> Result<EpisodicMemory, MemoryError> {
    Ok(EpisodicMemory {
        id: row.id.clone(),
        task_id: row.task_id.clone(),
        agent_id: row.agent_id.clone(),
        project_id: row.project_id.clone(),
        outcome: serde_json::from_str(&row.outcome)?,
        what_worked: serde_json::from_str(&row.what_worked)?,
        what_failed: serde_json::from_str(&row.what_failed)?,
        root_cause: row.root_cause.clone(),
        strategy_for_next: row.strategy_for_next.clone(),
        generalizable_lesson: row.generalizable_lesson.clone(),
        tools_used: serde_json::from_str(&row.tools_used)?,
        skills_invoked: serde_json::from_str(&row.skills_invoked)?,
        tokens_used: row.tokens_used,
        duration_ms: row.duration_ms,
        consolidated: row.consolidated,
        created_at: DateTime::parse_from_rfc3339(&row.created_at)
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|e| {
                tracing::warn!("invalid created_at '{}' for episode '{}': {e}", row.created_at, row.id);
                Utc::now()
            }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use crate::Outcome;
    use swx_store::db::Store;
    use tokio::sync::Mutex;

    fn test_store() -> SharedStore {
        Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
    }

    fn make_memory(id: &str, lesson: Option<&str>) -> EpisodicMemory {
        EpisodicMemory {
            id: id.to_string(),
            task_id: "task-1".to_string(),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: Outcome::Pass,
            what_worked: vec!["good tests".to_string()],
            what_failed: vec![],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: lesson.map(|l| l.to_string()),
            tools_used: vec!["read_file".to_string()],
            skills_invoked: vec![],
            tokens_used: 1000,
            duration_ms: 5000,
            consolidated: false,
            created_at: Utc::now(),
        }
    }

    #[tokio::test]
    async fn test_record_and_get() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store).unwrap();

        let memory = make_memory("ep-1", Some("always validate"));
        ep_store.record(&memory).await.unwrap();

        let found = ep_store.get("ep-1").await.unwrap().unwrap();
        assert_eq!(found.id, "ep-1");
        assert_eq!(found.generalizable_lesson.as_deref(), Some("always validate"));
        assert!(matches!(found.outcome, Outcome::Pass));
    }

    #[tokio::test]
    async fn test_record_with_fail_outcome() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store).unwrap();

        let mut memory = make_memory("ep-fail", None);
        memory.outcome = Outcome::Fail {
            reason: "type error".to_string(),
            stage: "compilation".to_string(),
        };
        ep_store.record(&memory).await.unwrap();

        let found = ep_store.get("ep-fail").await.unwrap().unwrap();
        match found.outcome {
            Outcome::Fail { reason, stage } => {
                assert_eq!(reason, "type error");
                assert_eq!(stage, "compilation");
            }
            _ => panic!("expected Fail outcome"),
        }
    }

    #[tokio::test]
    async fn test_count() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store).unwrap();

        assert_eq!(ep_store.count().await.unwrap(), 0);
        ep_store.record(&make_memory("ep-1", None)).await.unwrap();
        ep_store.record(&make_memory("ep-2", None)).await.unwrap();
        assert_eq!(ep_store.count().await.unwrap(), 2);
    }

    #[tokio::test]
    async fn test_archive_old_episodes() {
        let store = test_store();
        let ep_store = EpisodicStore::new(store).unwrap();

        // Old episode with lesson (60 days ago)
        let mut old_with_lesson = make_memory("ep-old-lesson", Some("always validate inputs"));
        old_with_lesson.created_at = Utc::now() - chrono::Duration::days(60);
        ep_store.record(&old_with_lesson).await.unwrap();

        // Old episode without lesson (60 days ago)
        let mut old_no_lesson = make_memory("ep-old-no-lesson", None);
        old_no_lesson.created_at = Utc::now() - chrono::Duration::days(60);
        ep_store.record(&old_no_lesson).await.unwrap();

        // Archive episodes older than 30 days
        let archived = ep_store.archive_old_episodes(30).await.unwrap();
        assert_eq!(archived, 1, "only old episode with lesson should be archived");

        // Verify the old-with-lesson episode is now consolidated
        let found = ep_store.get("ep-old-lesson").await.unwrap().unwrap();
        assert!(found.consolidated, "old episode with lesson should be consolidated");

        // Verify the old-without-lesson episode is still not consolidated
        let found_no_lesson = ep_store.get("ep-old-no-lesson").await.unwrap().unwrap();
        assert!(!found_no_lesson.consolidated, "old episode without lesson should not be consolidated");
    }
}
