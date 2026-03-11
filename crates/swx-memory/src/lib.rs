pub mod episodic;
pub mod semantic;
pub mod skills;
pub mod consolidate;

use std::sync::Arc;
use tokio::sync::Mutex;
use chrono::{DateTime, Utc};

pub use episodic::EpisodicStore;
pub use semantic::{SemanticStore, SemanticPattern, PatternHit};
pub use skills::{SkillRegistry, SkillMeta};
pub use consolidate::Consolidator;

// ── Shared store type alias ──────────────────────────────────────────────────

/// Shared, async-safe handle to the SQLite store — mirrors the pattern used in
/// swx-actors.
pub type SharedStore = Arc<Mutex<swx_store::db::Store>>;

// ── Error type ───────────────────────────────────────────────────────────────

#[derive(Debug, thiserror::Error)]
pub enum MemoryError {
    #[error("sqlite store error: {0}")]
    SqliteError(#[from] swx_store::db::StoreError),

    #[error("store error: {0}")]
    StoreError(String),

    #[error("embedding error: {0}")]
    EmbedError(#[from] swx_index::embed::EmbedError),

    #[error("skill error: {0}")]
    SkillError(String),

    #[error("io error: {0}")]
    IoError(#[from] std::io::Error),

    #[error("serde error: {0}")]
    SerdeError(#[from] serde_json::Error),
}

// ── Domain types ─────────────────────────────────────────────────────────────

/// The outcome of a task execution.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind")]
pub enum Outcome {
    Pass,
    Fail { reason: String, stage: String },
}

/// A single episodic memory — a structured record of what happened during a task.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct EpisodicMemory {
    /// Unique ULID for this memory record.
    pub id: String,
    /// The task this episode is associated with.
    pub task_id: String,
    /// The agent that executed the task.
    pub agent_id: String,
    /// The project this task belongs to.
    pub project_id: String,
    /// Whether the task ultimately passed or failed.
    pub outcome: Outcome,
    /// Free-form description of what worked well.
    pub what_worked: String,
    /// Free-form description of what failed or caused friction.
    pub what_failed: String,
    /// Root cause analysis (if the task failed).
    pub root_cause: String,
    /// Recommended strategy adjustment for the next attempt.
    pub strategy_for_next: String,
    /// A generalisable lesson that may apply beyond this specific task.
    pub generalizable_lesson: String,
    /// Names of tools invoked during execution.
    pub tools_used: Vec<String>,
    /// Names of skills invoked during execution.
    pub skills_invoked: Vec<String>,
    /// Total LLM tokens consumed.
    pub tokens_used: u64,
    /// Wall-clock duration of the task in milliseconds.
    pub duration_ms: u64,
    /// Whether this episode has been rolled up into a semantic pattern.
    pub consolidated: bool,
    /// When this record was created.
    pub created_at: DateTime<Utc>,
}

/// Context bundle returned to an agent before it begins work on a task.
#[derive(Debug, Default)]
pub struct MemoryContext {
    /// Recent episodic memories for the same project.
    pub episodes: Vec<EpisodicMemory>,
    /// Semantic patterns relevant to the task description.
    pub patterns: Vec<PatternHit>,
    /// Skill records for the requesting agent.
    pub skills: Vec<SkillMeta>,
}

// ── MemoryStore facade ────────────────────────────────────────────────────────

/// Top-level facade that wires together all memory sub-systems.
///
/// Agents interact exclusively with `MemoryStore`; the individual sub-stores
/// (`EpisodicStore`, `SemanticStore`, `SkillRegistry`, `Consolidator`) are
/// internal implementation details.
pub struct MemoryStore {
    episodic: EpisodicStore,
    semantic: SemanticStore,
    skill_registry: SkillRegistry,
    consolidator: Consolidator,
}

impl MemoryStore {
    /// Boot all sub-systems and return a ready `MemoryStore`.
    pub async fn new() -> Result<Self, MemoryError> {
        let episodic = EpisodicStore::new().await?;
        let semantic = SemanticStore::new().await?;
        let skill_registry = SkillRegistry::new().await?;
        let consolidator = Consolidator::new();

        Ok(Self {
            episodic,
            semantic,
            skill_registry,
            consolidator,
        })
    }

    // ── Accessors ────────────────────────────────────────────────────────────

    /// Access the underlying episodic store directly.
    pub fn episodic(&self) -> &EpisodicStore {
        &self.episodic
    }

    /// Access the underlying semantic store directly.
    pub fn semantic(&self) -> &SemanticStore {
        &self.semantic
    }

    /// Access the underlying skill registry directly.
    pub fn skills(&self) -> &SkillRegistry {
        &self.skill_registry
    }

    // ── High-level operations ─────────────────────────────────────────────────

    /// Build a `MemoryContext` that an agent can use before starting a task.
    ///
    /// Fetches:
    /// - The 10 most recent episodic memories for `project_id`
    /// - Semantic patterns relevant to `task_description` (top 5)
    /// - Skill usage records for `agent_id`
    pub async fn context_for_task(
        &self,
        project_id: &str,
        agent_id: &str,
        task_description: &str,
    ) -> Result<MemoryContext, MemoryError> {
        let episodes = self.episodic.recent(project_id, 10).await?;
        let patterns = self.semantic.search(task_description, 5).await?;
        let skills = self.skill_registry.for_agent(agent_id).await?;

        Ok(MemoryContext {
            episodes,
            patterns,
            skills,
        })
    }

    /// Consolidate all unprocessed episodic memories into semantic patterns.
    ///
    /// 1. Gathers all unconsolidated episodes from the episodic store.
    /// 2. Runs the consolidator to extract generalised patterns.
    /// 3. Persists each pattern to the semantic store.
    /// 4. Marks the source episodes as consolidated.
    ///
    /// Returns the number of episodes processed and patterns created.
    pub async fn run_consolidation(&self) -> Result<consolidate::ConsolidationResult, MemoryError> {
        let unconsolidated = self.episodic.unconsolidated().await?;

        if unconsolidated.is_empty() {
            return Ok(consolidate::ConsolidationResult::default());
        }

        let (patterns, result) = self.consolidator.consolidate(&unconsolidated).await?;

        for pattern in &patterns {
            self.semantic.save(pattern).await?;
        }

        let ids: Vec<String> = unconsolidated.iter().map(|e| e.id.clone()).collect();
        self.episodic.mark_consolidated(&ids).await?;

        Ok(result)
    }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn memory_store_new_succeeds() {
        let store = MemoryStore::new().await.unwrap();
        // Accessors should not panic.
        let _ = store.episodic();
        let _ = store.semantic();
        let _ = store.skills();
    }

    #[tokio::test]
    async fn context_for_task_returns_empty_when_no_data() {
        let store = MemoryStore::new().await.unwrap();
        let ctx = store
            .context_for_task("proj-1", "agent-backend", "implement HTTP handler")
            .await
            .unwrap();
        assert!(ctx.episodes.is_empty());
        assert!(ctx.patterns.is_empty());
        assert!(ctx.skills.is_empty());
    }

    #[test]
    fn outcome_serializes_correctly() {
        let pass = Outcome::Pass;
        let json = serde_json::to_string(&pass).unwrap();
        assert!(json.contains("Pass"));

        let fail = Outcome::Fail {
            reason: "compilation error".into(),
            stage: "build".into(),
        };
        let json = serde_json::to_string(&fail).unwrap();
        assert!(json.contains("Fail"));
        assert!(json.contains("compilation error"));
    }
}
