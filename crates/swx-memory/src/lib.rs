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
        let episodic = EpisodicStore::new(store);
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
        let episodes = self.episodic.recent(agent_id, project_id, episode_limit)?;

        let query_vec = self.consolidator.embedder()
            .embed_query(task_description)
            .await?;
        let patterns = self.semantic.search(&query_vec, pattern_limit, None).await?;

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
        let episodes = self.episodic.unconsolidated()?;
        if episodes.is_empty() {
            return Ok(0);
        }

        let patterns = self.consolidator.consolidate(&episodes).await?;
        let count = patterns.len();

        for pattern in &patterns {
            self.semantic.store(pattern).await?;
        }

        let ids: Vec<String> = episodes.iter().map(|e| e.id.clone()).collect();
        self.episodic.mark_consolidated(&ids)?;

        Ok(count)
    }
}
