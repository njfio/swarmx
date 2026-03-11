pub mod episodic;
pub mod semantic;
pub mod skills;
pub mod consolidate;

use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use swx_index::embed::EmbeddingProvider;
use swx_store::db::Store;
use tokio::sync::Mutex;

// Re-exports
pub use episodic::EpisodicStore;
pub use semantic::{PatternHit, SemanticPattern, SemanticStore};
pub use skills::{SkillMeta, SkillRegistry};
pub use consolidate::Consolidator;

/// Shared store type alias (matches swx-actors convention).
pub type SharedStore = Arc<Mutex<Store>>;

/// Errors from the memory subsystem.
#[derive(Debug, thiserror::Error)]
pub enum MemoryError {
    #[error("SQLite error: {0}")]
    SqliteError(#[from] swx_store::db::StoreError),

    #[error("store error: {0}")]
    StoreError(String),

    #[error("embedding error: {0}")]
    EmbedError(#[from] swx_index::embed::EmbedError),

    #[error("skill loading error: {0}")]
    SkillError(String),

    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),

    #[error("serialization error: {0}")]
    SerdeError(#[from] serde_json::Error),
}

/// Outcome of a task execution.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Outcome {
    Pass,
    Fail { reason: String, stage: String },
}

/// A reflection recorded after task completion.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicMemory {
    pub id: String,
    pub task_id: String,
    pub agent_id: String,
    pub project_id: String,
    pub outcome: Outcome,
    pub what_worked: Vec<String>,
    pub what_failed: Vec<String>,
    pub root_cause: Option<String>,
    pub strategy_for_next: Option<String>,
    pub generalizable_lesson: Option<String>,
    pub tools_used: Vec<String>,
    pub skills_invoked: Vec<String>,
    pub tokens_used: u64,
    pub duration_ms: u64,
    pub consolidated: bool,
    pub created_at: DateTime<Utc>,
}

/// Memory context assembled for an agent working on a task.
pub struct MemoryContext {
    pub episodes: Vec<EpisodicMemory>,
    pub patterns: Vec<PatternHit>,
    pub skills: Vec<SkillMeta>,
}

/// Unified memory store facade.
pub struct MemoryStore {
    episodic: EpisodicStore,
    semantic: SemanticStore,
    skills: SkillRegistry,
    consolidator: Consolidator,
}

impl MemoryStore {
    /// Create the unified memory store.
    pub async fn new(
        store: SharedStore,
        embedder: Arc<dyn EmbeddingProvider>,
        db_path: &Path,
        global_skills_path: &Path,
        project_skills_path: Option<&Path>,
    ) -> Result<Self, MemoryError> {
        let episodic = EpisodicStore::new(store)?;
        let semantic = SemanticStore::open(db_path, embedder.dimensions()).await?;
        let skills = SkillRegistry::load(global_skills_path, project_skills_path)?;
        let consolidator = Consolidator::new(embedder);

        Ok(Self { episodic, semantic, skills, consolidator })
    }

    /// Assemble memory context for a task.
    pub async fn context_for_task(
        &self,
        task_description: &str,
        agent_id: &str,
        project_id: &str,
        episode_limit: usize,
        pattern_limit: usize,
    ) -> Result<MemoryContext, MemoryError> {
        let episodes = self.episodic.recent(agent_id, project_id, episode_limit).await?;

        let query_vec = self.consolidator.embedder()
            .embed_query(task_description)
            .await?;
        let filter = format!("projects LIKE '%\"{project_id}\"%'");
        let patterns = self.semantic.search(&query_vec, pattern_limit, Some(&filter)).await?;

        let skills = self.skills.for_agent(agent_id)
            .into_iter()
            .cloned()
            .collect();

        Ok(MemoryContext { episodes, patterns, skills })
    }

    pub fn episodic(&self) -> &EpisodicStore { &self.episodic }
    pub fn semantic(&self) -> &SemanticStore { &self.semantic }
    pub fn skills(&self) -> &SkillRegistry { &self.skills }

    /// Run consolidation: gather unconsolidated episodes, consolidate, store patterns.
    pub async fn run_consolidation(&self) -> Result<usize, MemoryError> {
        let episodes = self.episodic.unconsolidated().await?;
        if episodes.is_empty() {
            return Ok(0);
        }

        let patterns = self.consolidator.consolidate(&episodes).await?;
        let count = patterns.len();

        for pattern in &patterns {
            self.semantic.store(pattern).await?;
        }

        let ids: Vec<String> = episodes.iter().map(|e| e.id.clone()).collect();
        self.episodic.mark_consolidated(&ids).await?;

        Ok(count)
    }
}

#[cfg(test)]
mod facade_tests {
    use super::*;
    use swx_index::embed::MockProvider;

    #[tokio::test]
    async fn test_memory_store_creation() {
        let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store, embedder, db_dir.path(), skills_dir.path(), None,
        ).await.unwrap();

        assert_eq!(mem.episodic().count().await.unwrap(), 0);
        assert_eq!(mem.semantic().count().await.unwrap(), 0);
        assert_eq!(mem.skills().count(), 0);
    }

    #[tokio::test]
    async fn test_run_consolidation() {
        let store_arc = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store_arc.clone(), embedder, db_dir.path(), skills_dir.path(), None,
        ).await.unwrap();

        // Record 3 episodes with same lesson.
        for i in 0..3 {
            let ep = EpisodicMemory {
                id: format!("ep-{i}"),
                task_id: format!("task-{i}"),
                agent_id: "backend".to_string(),
                project_id: "proj-1".to_string(),
                outcome: Outcome::Pass,
                what_worked: vec!["tests passed".to_string()],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some("always validate input types".to_string()),
                tools_used: vec!["read_file".to_string()],
                skills_invoked: vec![],
                tokens_used: 500,
                duration_ms: 3000,
                consolidated: false,
                created_at: chrono::Utc::now(),
            };
            mem.episodic().record(&ep).await.unwrap();
        }

        // Run consolidation.
        let count = mem.run_consolidation().await.unwrap();
        assert_eq!(count, 1, "should produce 1 pattern from 3 similar episodes");

        // Episodes should be marked consolidated.
        let uncons = mem.episodic().unconsolidated().await.unwrap();
        assert!(uncons.is_empty(), "all episodes should be consolidated");

        // Pattern should be searchable.
        assert_eq!(mem.semantic().count().await.unwrap(), 1);
    }
}
