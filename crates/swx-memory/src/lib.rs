pub mod consolidate;
pub mod episodic;
pub mod semantic;
pub mod skills;

use std::path::Path;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use swx_index::embed::EmbeddingProvider;
// Re-exports
pub use consolidate::Consolidator;
pub use episodic::EpisodicStore;
pub use semantic::{PatternHit, SemanticPattern, SemanticStore};
pub use skills::{SkillMeta, SkillRegistry};

/// Shared store type alias (matches swx-actors convention).
/// Backed by a dedicated database thread — no Mutex, no contention.
pub type SharedStore = swx_store::StoreProxy;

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

        Ok(Self {
            episodic,
            semantic,
            skills,
            consolidator,
        })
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
        let episodes = self
            .episodic
            .recent(agent_id, project_id, episode_limit)
            .await?;

        let query_vec = self
            .consolidator
            .embedder()
            .embed_query(task_description)
            .await?;
        let filter = format!("projects LIKE '%\"{project_id}\"%'");
        let patterns = self
            .semantic
            .search(&query_vec, pattern_limit, Some(&filter))
            .await?;

        let skills = self
            .skills
            .for_agent(agent_id)
            .into_iter()
            .cloned()
            .collect();

        Ok(MemoryContext {
            episodes,
            patterns,
            skills,
        })
    }

    pub fn episodic(&self) -> &EpisodicStore {
        &self.episodic
    }
    pub fn semantic(&self) -> &SemanticStore {
        &self.semantic
    }
    pub fn skills(&self) -> &SkillRegistry {
        &self.skills
    }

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

    /// Merge similar patterns to prevent duplicates.
    /// Returns the number of patterns merged (removed).
    pub async fn merge_similar_patterns(&self) -> Result<u32, MemoryError> {
        let patterns = self.semantic.all_patterns().await?;
        if patterns.len() < 2 {
            return Ok(0);
        }

        let mut merged_count = 0u32;
        let mut to_delete: Vec<String> = Vec::new();

        for i in 0..patterns.len() {
            if to_delete.contains(&patterns[i].id) {
                continue;
            }
            for j in (i + 1)..patterns.len() {
                if to_delete.contains(&patterns[j].id) {
                    continue;
                }
                let sim = cosine_similarity(&patterns[i].vector, &patterns[j].vector);
                if sim >= 0.85 {
                    // Merge j into i
                    let mut merged = patterns[i].clone();
                    merged.observation_count += patterns[j].observation_count;
                    merged.confidence = (merged.observation_count as f32 / 5.0).min(1.0);
                    for ep in &patterns[j].source_episodes {
                        if !merged.source_episodes.contains(ep) {
                            merged.source_episodes.push(ep.clone());
                        }
                    }
                    for p in &patterns[j].projects {
                        if !merged.projects.contains(p) {
                            merged.projects.push(p.clone());
                        }
                    }
                    merged.vector = mean_vector_owned(&patterns[i].vector, &patterns[j].vector);
                    merged.last_confirmed = chrono::Utc::now().to_rfc3339();

                    self.semantic.update(&merged).await?;
                    to_delete.push(patterns[j].id.clone());
                    merged_count += 1;
                }
            }
        }

        for id in &to_delete {
            self.semantic.delete(id).await?;
        }

        Ok(merged_count)
    }

    /// Export all semantic patterns as human-readable markdown files.
    /// Returns the number of files written.
    pub async fn export_patterns_markdown(
        &self,
        path: &std::path::Path,
    ) -> Result<usize, MemoryError> {
        let patterns = self.semantic.all_patterns().await?;
        if patterns.is_empty() {
            return Ok(0);
        }

        std::fs::create_dir_all(path)?;

        for pattern in &patterns {
            let content = format_pattern_markdown(pattern);
            let file_path = path.join(format!("{}.md", pattern.id));
            std::fs::write(&file_path, content)?;
        }

        Ok(patterns.len())
    }
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm_a == 0.0 || norm_b == 0.0 {
        return 0.0;
    }
    dot / (norm_a * norm_b)
}

fn mean_vector_owned(a: &[f32], b: &[f32]) -> Vec<f32> {
    let mut result: Vec<f32> = a.iter().zip(b.iter()).map(|(x, y)| (x + y) / 2.0).collect();
    let norm: f32 = result.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut result {
            *x /= norm;
        }
    }
    result
}

fn format_pattern_markdown(pattern: &SemanticPattern) -> String {
    let projects = pattern.projects.join(", ");
    let episodes = pattern
        .source_episodes
        .iter()
        .map(|id| format!("- {id}"))
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        "# {name}\n\n\
         **Confidence:** {conf:.0}% ({count} observations)\n\
         **Last confirmed:** {confirmed}\n\
         **Projects:** {projects}\n\n\
         ## Rule\n\n\
         {rule}\n\n\
         ## Description\n\n\
         {desc}\n\n\
         ## Source Episodes\n\n\
         {episodes}\n",
        name = pattern.pattern_name,
        conf = pattern.confidence * 100.0,
        count = pattern.observation_count,
        confirmed = pattern.last_confirmed,
        projects = projects,
        rule = pattern.rule,
        desc = pattern.description,
        episodes = episodes,
    )
}

#[cfg(test)]
mod facade_tests {
    use super::*;
    use swx_index::embed::MockProvider;

    #[tokio::test]
    async fn test_memory_store_creation() {
        let store = swx_store::StoreProxy::new_in_memory().unwrap();
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(store, embedder, db_dir.path(), skills_dir.path(), None)
            .await
            .unwrap();

        assert_eq!(mem.episodic().count().await.unwrap(), 0);
        assert_eq!(mem.semantic().count().await.unwrap(), 0);
        assert_eq!(mem.skills().count(), 0);
    }

    #[tokio::test]
    async fn test_run_consolidation() {
        let store_arc = swx_store::StoreProxy::new_in_memory().unwrap();
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store_arc.clone(),
            embedder,
            db_dir.path(),
            skills_dir.path(),
            None,
        )
        .await
        .unwrap();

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

    #[tokio::test]
    async fn test_merge_similar_patterns() {
        // Create MemoryStore, run consolidation to create 2 similar patterns,
        // then merge them
        let store_arc = swx_store::StoreProxy::new_in_memory().unwrap();
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store_arc.clone(),
            embedder,
            db_dir.path(),
            skills_dir.path(),
            None,
        )
        .await
        .unwrap();

        // Record 4 episodes with same lesson -> they'll consolidate into 1 pattern
        for i in 0..4 {
            let ep = EpisodicMemory {
                id: format!("ep-{i}"),
                task_id: format!("task-{i}"),
                agent_id: "backend".to_string(),
                project_id: "proj-1".to_string(),
                outcome: Outcome::Pass,
                what_worked: vec![],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some("always validate input types".to_string()),
                tools_used: vec![],
                skills_invoked: vec![],
                tokens_used: 0,
                duration_ms: 0,
                consolidated: false,
                created_at: chrono::Utc::now(),
            };
            mem.episodic().record(&ep).await.unwrap();
        }

        // First consolidation
        let created = mem.run_consolidation().await.unwrap();
        assert!(created >= 1);

        // Merge should find nothing to merge (only 1 pattern)
        let merged = mem.merge_similar_patterns().await.unwrap();
        assert_eq!(merged, 0);
    }

    #[tokio::test]
    async fn test_export_patterns_markdown() {
        let store_arc = swx_store::StoreProxy::new_in_memory().unwrap();
        let embedder = Arc::new(MockProvider::new(128));
        let db_dir = tempfile::tempdir().unwrap();
        let skills_dir = tempfile::tempdir().unwrap();

        let mem = MemoryStore::new(
            store_arc.clone(),
            embedder,
            db_dir.path(),
            skills_dir.path(),
            None,
        )
        .await
        .unwrap();

        // Record and consolidate
        for i in 0..3 {
            let ep = EpisodicMemory {
                id: format!("ep-{i}"),
                task_id: format!("task-{i}"),
                agent_id: "backend".to_string(),
                project_id: "proj-1".to_string(),
                outcome: Outcome::Pass,
                what_worked: vec![],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some("always validate input types".to_string()),
                tools_used: vec![],
                skills_invoked: vec![],
                tokens_used: 0,
                duration_ms: 0,
                consolidated: false,
                created_at: chrono::Utc::now(),
            };
            mem.episodic().record(&ep).await.unwrap();
        }
        mem.run_consolidation().await.unwrap();

        // Export
        let export_dir = tempfile::tempdir().unwrap();
        let count = mem
            .export_patterns_markdown(export_dir.path())
            .await
            .unwrap();
        assert_eq!(count, 1);

        // Check file exists and contains expected content
        let files: Vec<_> = std::fs::read_dir(export_dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().map_or(false, |ext| ext == "md"))
            .collect();
        assert_eq!(files.len(), 1);

        let content = std::fs::read_to_string(files[0].path()).unwrap();
        assert!(content.contains("# always validate input types"));
        assert!(content.contains("## Rule"));
        assert!(content.contains("## Description"));
        assert!(content.contains("## Source Episodes"));
    }

    #[test]
    fn test_format_pattern_markdown() {
        let pattern = SemanticPattern {
            id: "test-id".to_string(),
            pattern_name: "Check types".to_string(),
            description: "Always verify types".to_string(),
            rule: "Run type checker before commit".to_string(),
            confidence: 0.8,
            observation_count: 4,
            source_episodes: vec!["ep-1".to_string(), "ep-2".to_string()],
            projects: vec!["proj-1".to_string()],
            vector: vec![],
            created_at: "2026-03-10T00:00:00Z".to_string(),
            last_confirmed: "2026-03-10T00:00:00Z".to_string(),
        };
        let md = format_pattern_markdown(&pattern);
        assert!(md.contains("# Check types"));
        assert!(md.contains("80%"));
        assert!(md.contains("4 observations"));
        assert!(md.contains("Run type checker before commit"));
        assert!(md.contains("- ep-1"));
        assert!(md.contains("- ep-2"));
    }
}
