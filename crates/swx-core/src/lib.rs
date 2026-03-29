//! SwarmX Core - Shared types and interfaces for the SwarmX multi-agent system
//!
//! This crate provides the foundational types and interfaces used across
//! all SwarmX components.

pub mod agent;
pub mod artifact;
pub mod config;
pub mod error;
pub mod evolution;
pub mod evolution_applicator;
pub mod gate;
pub mod id;
pub mod library;
pub mod message;
pub mod ownership;
pub mod skill;
pub mod task;
pub mod types;
pub mod utils;

// Re-export error types
pub use error::{Error, Result};

// Re-export shared types for convenience
pub use types::{
    now, ErrorResponse, JsonSerializable, Metadata, PaginatedResponse, PaginationParams, Status,
    SuccessResponse, Timestamp, TomlSerializable,
};

// Re-export ID types
pub use id::{EpicId, MessageId, ProjectId, SkillId, TaskId, WorktreeId};

// Re-export agent types
pub use agent::{AgentId, AgentPool, AgentState};

// Re-export task types
pub use task::{Priority, Task, TaskState};

// Re-export message types
pub use message::{
    ArbiterCommand, Feedback, Handoff, Message, MessageKind, MessagePayload, Severity,
};

// Re-export artifact types
pub use artifact::{Artifact, ArtifactAction, CodeLocation, Sha256};

// Re-export skill types
pub use skill::{ScriptResult, SkillInvocationResult, SkillTrigger};

// Re-export evolution types
pub use evolution::{Evolution, EvolutionKind, EvolutionStatus, SafetyTier};

// Re-export config types
pub use config::{
    ClaudeConfig, ConductorConfig, Config, DaemonConfig, EvolutionConfig, GitHubConfig,
    IndexerConfig, LibraryConfig, LlmConfig, ProjectFile, ProjectMeta, RepoEntry, SandboxConfig,
    TreeSearchConfig,
};

// Re-export gate types
pub use gate::{GateId, GateResult, GateStatus};

// Re-export library types
pub use library::{ContextTags, LibraryEntryKind, LibraryEntryStatus};

// Re-export ownership types
pub use ownership::OwnershipMap;

// Re-export utility functions
pub use utils::{format_bytes, format_duration, parse_bytes, ParseBytesError};
