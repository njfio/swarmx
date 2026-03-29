//! Shared type definitions for SwarmX
//!
//! This module re-exports all public types from the swx-core crate
//! for convenient importing by other crates.

// Re-export ID types
pub use crate::id::{EpicId, MessageId, ProjectId, SkillId, TaskId, WorktreeId};

// Re-export agent types
pub use crate::agent::{AgentId, AgentPool, AgentState};

// Re-export task types
pub use crate::task::{Priority, Task, TaskState};

// Re-export message types
pub use crate::message::{
    ArbiterCommand, Feedback, Handoff, Message, MessageKind, MessagePayload, Severity,
};

// Re-export artifact types
pub use crate::artifact::{Artifact, ArtifactAction, CodeLocation, Sha256};

// Re-export skill types
pub use crate::skill::{ScriptResult, SkillInvocationResult, SkillTrigger};

// Re-export evolution types
pub use crate::evolution::{Evolution, EvolutionKind, EvolutionStatus, SafetyTier};

// Re-export config types
pub use crate::config::{
    ClaudeConfig, ConductorConfig, Config, DaemonConfig, EvolutionConfig, GitHubConfig,
    IndexerConfig, LibraryConfig, LlmConfig, ProjectFile, ProjectMeta, RepoEntry, SandboxConfig,
    TreeSearchConfig,
};

// Re-export gate types
pub use crate::gate::{GateId, GateResult, GateStatus};

// Re-export library types
pub use crate::library::{ContextTags, LibraryEntryKind, LibraryEntryStatus};

// Re-export ownership types
pub use crate::ownership::OwnershipMap;

// Common result type for the crate
pub type Result<T> = std::result::Result<T, crate::error::Error>;

/// Trait for types that can be serialized to/from TOML
pub trait TomlSerializable: serde::Serialize + serde::de::DeserializeOwned {
    /// Serialize to TOML string
    fn to_toml(&self) -> Result<String> {
        toml::to_string(self).map_err(|e| crate::error::Error::Serialization(e.to_string()))
    }

    /// Deserialize from TOML string
    fn from_toml(toml: &str) -> Result<Self> {
        toml::from_str(toml).map_err(|e| crate::error::Error::Serialization(e.to_string()))
    }
}

/// Trait for types that can be serialized to/from JSON
pub trait JsonSerializable: serde::Serialize + serde::de::DeserializeOwned {
    /// Serialize to JSON string
    fn to_json(&self) -> Result<String> {
        serde_json::to_string(self).map_err(|e| crate::error::Error::Serialization(e.to_string()))
    }

    /// Deserialize from JSON string
    fn from_json(json: &str) -> Result<Self> {
        serde_json::from_str(json).map_err(|e| crate::error::Error::Serialization(e.to_string()))
    }
}

/// Blanket implementations for types that derive Serialize/Deserialize
impl<T: serde::Serialize + serde::de::DeserializeOwned> TomlSerializable for T {}
impl<T: serde::Serialize + serde::de::DeserializeOwned> JsonSerializable for T {}

/// Common timestamp type used across the codebase
pub type Timestamp = chrono::DateTime<chrono::Utc>;

/// Helper function to get current timestamp in UTC
pub fn now() -> Timestamp {
    chrono::Utc::now()
}

/// Metadata attached to various entities
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Metadata {
    /// When the entity was created
    pub created_at: Timestamp,

    /// When the entity was last updated
    pub updated_at: Timestamp,

    /// Version number for optimistic concurrency
    #[serde(default)]
    pub version: u64,

    /// Arbitrary key-value metadata
    #[serde(default)]
    pub extra: std::collections::HashMap<String, serde_json::Value>,
}

impl Metadata {
    /// Create new metadata with current timestamp
    pub fn new() -> Self {
        let now = now();
        Self {
            created_at: now,
            updated_at: now,
            version: 0,
            extra: Default::default(),
        }
    }

    /// Update the metadata to reflect a modification
    pub fn touch(&mut self) {
        self.updated_at = now();
        self.version += 1;
    }
}

impl Default for Metadata {
    fn default() -> Self {
        Self::new()
    }
}

/// Status that can be shared across different entity types
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Active,
    Inactive,
    Pending,
    Completed,
    Failed,
    Cancelled,
}

/// Pagination request parameters
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PaginationParams {
    /// Page number (1-indexed)
    #[serde(default = "default_page")]
    pub page: u32,

    /// Items per page
    #[serde(default = "default_per_page")]
    pub per_page: u32,
}

fn default_page() -> u32 {
    1
}

fn default_per_page() -> u32 {
    20
}

impl Default for PaginationParams {
    fn default() -> Self {
        Self {
            page: default_page(),
            per_page: default_per_page(),
        }
    }
}

impl PaginationParams {
    /// Calculate the offset for database queries
    pub fn offset(&self) -> u32 {
        (self.page.saturating_sub(1)) * self.per_page
    }
}

/// Pagination response wrapper
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PaginatedResponse<T> {
    /// The items on this page
    pub items: Vec<T>,

    /// Total number of items across all pages
    pub total: u64,

    /// Current page number
    pub page: u32,

    /// Items per page
    pub per_page: u32,

    /// Total number of pages
    pub total_pages: u32,
}

impl<T> PaginatedResponse<T> {
    /// Create a new paginated response
    pub fn new(items: Vec<T>, total: u64, params: &PaginationParams) -> Self {
        let total_pages = ((total as f64) / (params.per_page as f64)).ceil() as u32;
        Self {
            items,
            total,
            page: params.page,
            per_page: params.per_page,
            total_pages,
        }
    }
}

/// Error response for API endpoints
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ErrorResponse {
    /// Human-readable error message
    pub message: String,

    /// Error code for programmatic handling
    pub code: String,

    /// Additional error details
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

impl ErrorResponse {
    /// Create a new error response
    pub fn new(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            code: code.into(),
            details: None,
        }
    }

    /// Create an error response with details
    pub fn with_details(
        message: impl Into<String>,
        code: impl Into<String>,
        details: serde_json::Value,
    ) -> Self {
        Self {
            message: message.into(),
            code: code.into(),
            details: Some(details),
        }
    }
}

/// Success response for API endpoints
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SuccessResponse<T> {
    /// The response data
    pub data: T,

    /// Optional success message
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl<T> SuccessResponse<T> {
    /// Create a new success response
    pub fn new(data: T) -> Self {
        Self {
            data,
            message: None,
        }
    }

    /// Create a success response with a message
    pub fn with_message(data: T, message: impl Into<String>) -> Self {
        Self {
            data,
            message: Some(message.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_metadata_creation() {
        let meta = Metadata::new();
        assert!(meta.created_at <= now());
        assert_eq!(meta.version, 0);
    }

    #[test]
    fn test_metadata_touch() {
        let mut meta = Metadata::new();
        let created = meta.created_at;
        std::thread::sleep(std::time::Duration::from_millis(10));
        meta.touch();
        assert!(meta.updated_at > created);
        assert_eq!(meta.version, 1);
    }

    #[test]
    fn test_pagination_offset() {
        let params = PaginationParams {
            page: 1,
            per_page: 20,
        };
        assert_eq!(params.offset(), 0);

        let params = PaginationParams {
            page: 2,
            per_page: 20,
        };
        assert_eq!(params.offset(), 20);

        let params = PaginationParams {
            page: 3,
            per_page: 50,
        };
        assert_eq!(params.offset(), 100);
    }

    #[test]
    fn test_paginated_response() {
        let items = vec![1, 2, 3];
        let params = PaginationParams {
            page: 1,
            per_page: 10,
        };
        let response = PaginatedResponse::new(items, 25, &params);

        assert_eq!(response.total, 25);
        assert_eq!(response.page, 1);
        assert_eq!(response.per_page, 10);
        assert_eq!(response.total_pages, 3);
    }

    #[test]
    fn test_error_response() {
        let err = ErrorResponse::new("Not found", "NOT_FOUND");
        assert_eq!(err.message, "Not found");
        assert_eq!(err.code, "NOT_FOUND");
        assert!(err.details.is_none());
    }

    #[test]
    fn test_success_response() {
        let data = vec![1, 2, 3];
        let resp = SuccessResponse::with_message(data, "Created");
        assert_eq!(resp.message, Some("Created".to_string()));
    }

    #[test]
    fn test_json_serializable() {
        #[derive(Debug, serde::Serialize, serde::Deserialize, PartialEq)]
        struct TestStruct {
            name: String,
            value: u32,
        }

        let test = TestStruct {
            name: "test".to_string(),
            value: 42,
        };

        let json = test.to_json().unwrap();
        let parsed = TestStruct::from_json(&json).unwrap();
        assert_eq!(test, parsed);
    }
}
