//! Curriculum Learning types and data structures.
//!
//! Provides the foundational types for progressive skill building,
//! difficulty progression, and learning path management.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::id::SkillId;

/// Difficulty level for curriculum items.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Difficulty {
    /// Basic tasks — simple file edits, basic syntax
    Beginner,
    /// Intermediate tasks — multi-file changes, basic patterns
    Intermediate,
    /// Advanced tasks — complex refactoring, architectural changes
    Advanced,
    /// Expert tasks — full system design, production-ready solutions
    Expert,
}

impl Difficulty {
    /// Returns the numeric level (0-3) for ordering and comparison.
    pub fn level(&self) -> u8 {
        match self {
            Self::Beginner => 0,
            Self::Intermediate => 1,
            Self::Advanced => 2,
            Self::Expert => 3,
        }
    }

    /// Returns the next higher difficulty, if any.
    pub fn next(&self) -> Option<Difficulty> {
        match self {
            Self::Beginner => Some(Self::Intermediate),
            Self::Intermediate => Some(Self::Advanced),
            Self::Advanced => Some(Self::Expert),
            Self::Expert => None,
        }
    }

    /// Returns the previous lower difficulty, if any.
    pub fn previous(&self) -> Option<Difficulty> {
        match self {
            Self::Beginner => None,
            Self::Intermediate => Some(Self::Beginner),
            Self::Advanced => Some(Self::Intermediate),
            Self::Expert => Some(Self::Advanced),
        }
    }
}

/// The primary domain/category of a curriculum item.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CurriculumDomain {
    /// Core programming fundamentals
    Programming,
    /// API design and implementation
    ApiDesign,
    /// Database schema and queries
    Database,
    /// Testing strategies and implementation
    Testing,
    /// Security best practices
    Security,
    /// DevOps and deployment
    DevOps,
    /// Code review and quality
    CodeReview,
    /// System architecture
    Architecture,
    /// Performance optimization
    Performance,
    /// Documentation
    Documentation,
    /// Custom domain
    Custom(String),
}

impl CurriculumDomain {
    /// Returns a human-readable label for the domain.
    pub fn label(&self) -> &str {
        match self {
            Self::Programming => "Programming",
            Self::ApiDesign => "API Design",
            Self::Database => "Database",
            Self::Testing => "Testing",
            Self::Security => "Security",
            Self::DevOps => "DevOps",
            Self::CodeReview => "Code Review",
            Self::Architecture => "Architecture",
            Self::Performance => "Performance",
            Self::Documentation => "Documentation",
            Self::Custom(s) => s.as_str(),
        }
    }
}

/// Prerequisite for completing a curriculum item.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Prerequisite {
    /// ID of the curriculum item that must be completed first.
    pub item_id: String,
    /// Minimum mastery score required (0.0 - 1.0).
    pub min_mastery: f32,
}

/// A single item in the curriculum (a lesson, exercise, or task).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurriculumItem {
    /// Unique identifier for this curriculum item.
    pub id: String,
    /// Human-readable title.
    pub title: String,
    /// Detailed description of what the learner will accomplish.
    pub description: String,
    /// The domain/category this item belongs to.
    pub domain: CurriculumDomain,
    /// Difficulty level.
    pub difficulty: Difficulty,
    /// Skills that this item teaches or reinforces.
    pub skills: Vec<SkillId>,
    /// Prerequisites that must be met before attempting this item.
    pub prerequisites: Vec<Prerequisite>,
    /// Estimated time to complete in minutes.
    pub estimated_minutes: u32,
    /// Tags for flexible categorization.
    pub tags: Vec<String>,
    /// The task template or problem statement.
    pub task_template: TaskTemplate,
    /// Success criteria for this item.
    pub success_criteria: Vec<SuccessCriterion>,
    /// When this item was created.
    pub created_at: DateTime<Utc>,
    /// When this item was last updated.
    pub updated_at: DateTime<Utc>,
}

/// Template for generating tasks from a curriculum item.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskTemplate {
    /// Title template (may contain placeholders like {{skill_name}}).
    pub title_template: String,
    /// Description template.
    pub description_template: String,
    /// Acceptance criteria templates.
    pub acceptance_criteria: Vec<String>,
    /// Constraint templates.
    pub constraints: Vec<String>,
    /// Context files to include (glob patterns).
    pub context_files: Vec<String>,
    /// Token budget for this task.
    pub token_budget: Option<u64>,
}

/// Criterion for evaluating success on a curriculum item.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuccessCriterion {
    /// Description of the criterion.
    pub description: String,
    /// Weight for scoring (0.0 - 1.0).
    pub weight: f32,
    /// Type of criterion.
    pub criterion_type: CriterionType,
}

/// Types of success criteria.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CriterionType {
    /// Binary pass/fail criterion.
    Binary,
    /// Criterion scored on a continuous scale.
    Continuous,
    /// Criterion evaluated by code analysis (tests pass, etc.).
    Automated,
    /// Criterion requiring human/arbiter review.
    Manual,
}

/// Learner's progress on a specific curriculum item.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemProgress {
    /// ID of the curriculum item.
    pub item_id: String,
    /// ID of the learner (agent).
    pub learner_id: String,
    /// Current status.
    pub status: LearningStatus,
    /// Mastery score (0.0 - 1.0).
    pub mastery: f32,
    /// Number of attempts made.
    pub attempts: u32,
    /// Best score achieved across all attempts.
    pub best_score: f32,
    /// Total time spent in minutes.
    pub time_spent_minutes: u32,
    /// IDs of episodes (task executions) related to this item.
    pub episode_ids: Vec<String>,
    /// When the learner first started this item.
    pub started_at: Option<DateTime<Utc>>,
    /// When the learner completed this item.
    pub completed_at: Option<DateTime<Utc>>,
    /// When mastery was achieved (score >= 0.9).
    pub mastered_at: Option<DateTime<Utc>>,
}

/// Status of a learner's engagement with a curriculum item.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LearningStatus {
    /// Not yet started.
    NotStarted,
    /// Currently in progress.
    InProgress,
    /// Completed (reached minimum mastery threshold).
    Completed,
    /// Mastered (reached high mastery threshold).
    Mastered,
    /// Skipped (intentionally bypassed).
    Skipped,
}

/// A learning path that sequences curriculum items.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LearningPath {
    /// Unique identifier for this path.
    pub id: String,
    /// Human-readable name.
    pub name: String,
    /// Description of what this path teaches.
    pub description: String,
    /// Ordered list of curriculum item IDs.
    pub item_ids: Vec<String>,
    /// Domains covered by this path.
    pub domains: Vec<CurriculumDomain>,
    /// Target difficulty range.
    pub difficulty_range: (Difficulty, Difficulty),
    /// Estimated total time to complete the path.
    pub estimated_total_minutes: u32,
    /// When this path was created.
    pub created_at: DateTime<Utc>,
}

/// A learner's overall progress on a learning path.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathProgress {
    /// ID of the learning path.
    pub path_id: String,
    /// ID of the learner (agent).
    pub learner_id: String,
    /// Progress on each item in the path.
    pub item_progress: Vec<ItemProgress>,
    /// Current position in the path (index into item_ids).
    pub current_position: usize,
    /// Overall completion percentage (0.0 - 1.0).
    pub completion_pct: f32,
    /// Average mastery across completed items.
    pub avg_mastery: f32,
    /// When the learner started this path.
    pub started_at: DateTime<Utc>,
    /// When the learner completed this path.
    pub completed_at: Option<DateTime<Utc>>,
}

/// Performance metrics for a learner on a curriculum domain.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainMetrics {
    /// The domain.
    pub domain: CurriculumDomain,
    /// Number of items attempted.
    pub items_attempted: u32,
    /// Number of items completed.
    pub items_completed: u32,
    /// Number of items mastered.
    pub items_mastered: u32,
    /// Average mastery score across completed items.
    pub avg_mastery: f32,
    /// Average attempts per item.
    pub avg_attempts: f32,
    /// Total time spent in minutes.
    pub total_time_minutes: u32,
    /// Current recommended difficulty based on performance.
    pub recommended_difficulty: Difficulty,
    /// Confidence score (0.0 - 1.0) in the recommendations.
    pub confidence: f32,
}

/// Overall learner profile with aggregated metrics.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LearnerProfile {
    /// ID of the learner (agent).
    pub learner_id: String,
    /// Metrics per domain.
    pub domain_metrics: Vec<DomainMetrics>,
    /// Active learning paths.
    pub active_paths: Vec<PathProgress>,
    /// Completed learning paths.
    pub completed_paths: Vec<String>,
    /// Overall skill scores (skill_id -> score).
    pub skill_scores: Vec<(String, f32)>,
    /// When the profile was created.
    pub created_at: DateTime<Utc>,
    /// When the profile was last updated.
    pub updated_at: DateTime<Utc>,
}

/// Configuration for the curriculum learning system.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurriculumConfig {
    /// Whether curriculum learning is enabled.
    pub enabled: bool,
    /// Minimum mastery threshold to consider an item "completed" (0.0 - 1.0).
    pub completion_threshold: f32,
    /// Minimum mastery threshold to consider an item "mastered" (0.0 - 1.0).
    pub mastery_threshold: f32,
    /// Maximum number of items to include in a learning path.
    pub max_path_length: usize,
    /// Whether to auto-advance to the next item on completion.
    pub auto_advance: bool,
    /// Spacing interval in hours for spaced repetition review.
    pub spacing_interval_hours: u32,
    /// Maximum difficulty jump allowed when selecting next item.
    pub max_difficulty_jump: u8,
    /// Weight for recent performance vs. historical performance (0.0 - 1.0).
    pub recency_weight: f32,
}

impl Default for CurriculumConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            completion_threshold: 0.7,
            mastery_threshold: 0.9,
            max_path_length: 20,
            auto_advance: true,
            spacing_interval_hours: 24,
            max_difficulty_jump: 1,
            recency_weight: 0.3,
        }
    }
}

/// A recommendation for the next curriculum item to attempt.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurriculumRecommendation {
    /// The recommended curriculum item.
    pub item: CurriculumItem,
    /// Reason for the recommendation.
    pub reason: String,
    /// Priority score (higher = more recommended).
    pub priority: f32,
    /// Expected difficulty relative to learner's current level.
    pub difficulty_relative: i8,
    /// Whether this is a spaced repetition review.
    pub is_review: bool,
}

/// Result of evaluating a curriculum item attempt.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvaluationResult {
    /// ID of the curriculum item.
    pub item_id: String,
    /// ID of the learner.
    pub learner_id: String,
    /// Overall score (0.0 - 1.0).
    pub score: f32,
    /// Scores for each success criterion.
    pub criterion_scores: Vec<(String, f32)>,
    /// Whether the item was completed.
    pub completed: bool,
    /// Whether mastery was achieved.
    pub mastered: bool,
    /// Feedback for the learner.
    pub feedback: String,
    /// Suggested next steps.
    pub next_steps: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn difficulty_next_previous() {
        assert_eq!(Difficulty::Beginner.next(), Some(Difficulty::Intermediate));
        assert_eq!(Difficulty::Expert.next(), None);
        assert_eq!(Difficulty::Intermediate.previous(), Some(Difficulty::Beginner));
        assert_eq!(Difficulty::Beginner.previous(), None);
    }

    #[test]
    fn difficulty_level_ordering() {
        assert!(Difficulty::Beginner.level() < Difficulty::Intermediate.level());
        assert!(Difficulty::Intermediate.level() < Difficulty::Advanced.level());
        assert!(Difficulty::Advanced.level() < Difficulty::Expert.level());
    }

    #[test]
    fn curriculum_domain_label() {
        assert_eq!(CurriculumDomain::Programming.label(), "Programming");
        assert_eq!(CurriculumDomain::Custom("ML".to_string()).label(), "ML");
    }

    #[test]
    fn curriculum_config_default() {
        let config = CurriculumConfig::default();
        assert!(config.enabled);
        assert!((config.completion_threshold - 0.7).abs() < f32::EPSILON);
        assert!((config.mastery_threshold - 0.9).abs() < f32::EPSILON);
    }

    #[test]
    fn curriculum_item_serde_roundtrip() {
        let item = CurriculumItem {
            id: "item-1".into(),
            title: "Basic API Endpoint".into(),
            description: "Create a simple REST endpoint".into(),
            domain: CurriculumDomain::ApiDesign,
            difficulty: Difficulty::Beginner,
            skills: vec![SkillId::new()],
            prerequisites: vec![],
            estimated_minutes: 30,
            tags: vec!["rest".into(), "beginner".into()],
            task_template: TaskTemplate {
                title_template: "Create {{method}} {{path}}".into(),
                description_template: "Implement the endpoint".into(),
                acceptance_criteria: vec!["Returns 200 OK".into()],
                constraints: vec!["Use async/await".into()],
                context_files: vec!["src/routes/**".into()],
                token_budget: Some(10000),
            },
            success_criteria: vec![SuccessCriterion {
                description: "Endpoint returns correct response".into(),
                weight: 1.0,
                criterion_type: CriterionType::Automated,
            }],
            created_at: Utc::now(),
            updated_at: Utc::now(),
        };

        let json = serde_json::to_string(&item).unwrap();
        let parsed: CurriculumItem = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.id, "item-1");
        assert_eq!(parsed.domain, CurriculumDomain::ApiDesign);
        assert_eq!(parsed.difficulty, Difficulty::Beginner);
    }

    #[test]
    fn learning_status_serde_roundtrip() {
        for status in [
            LearningStatus::NotStarted,
            LearningStatus::InProgress,
            LearningStatus::Completed,
            LearningStatus::Mastered,
            LearningStatus::Skipped,
        ] {
            let json = serde_json::to_string(&status).unwrap();
            let parsed: LearningStatus = serde_json::from_str(&json).unwrap();
            assert_eq!(status, parsed);
        }
    }
}
