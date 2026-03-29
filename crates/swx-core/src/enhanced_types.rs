//! Enhanced shared types and configuration utilities for SwarmX
//!
//! This module provides additional utility types, validation helpers,
//! and configuration extensions that complement the core types.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

use crate::agent::AgentId;
use crate::error::{Error, Result};
use crate::id::TaskId;

// ============================================================================
// Timestamp and Duration Wrappers
// ============================================================================

/// A UTC timestamp with serialization convenience methods.
///
/// Wraps `chrono::DateTime<Utc>` with additional utilities for
/// common timestamp operations in the SwarmX system.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Timestamp(pub DateTime<Utc>);

impl Timestamp {
    /// Create a new timestamp representing the current moment.
    pub fn now() -> Self {
        Self(Utc::now())
    }

    /// Create a timestamp from a DateTime.
    pub fn from_datetime(dt: DateTime<Utc>) -> Self {
        Self(dt)
    }

    /// Get the inner DateTime.
    pub fn into_datetime(self) -> DateTime<Utc> {
        self.0
    }

    /// Calculate the duration since another timestamp.
    pub fn duration_since(&self, other: &Timestamp) -> Option<DurationMs> {
        self.0
            .signed_duration_since(other.0)
            .num_milliseconds()
            .try_into()
            .ok()
            .map(DurationMs)
    }

    /// Check if this timestamp is within the given duration of now.
    pub fn is_recent(&self, max_age_ms: i64) -> bool {
        let now = Utc::now();
        let age = now.signed_duration_since(self.0).num_milliseconds();
        age >= 0 && age <= max_age_ms
    }

    /// Format as ISO 8601 string.
    pub fn to_iso8601(&self) -> String {
        self.0.to_rfc3339()
    }
}

impl From<DateTime<Utc>> for Timestamp {
    fn from(dt: DateTime<Utc>) -> Self {
        Self(dt)
    }
}

impl From<Timestamp> for DateTime<Utc> {
    fn from(ts: Timestamp) -> Self {
        ts.0
    }
}

impl std::fmt::Display for Timestamp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0.to_rfc3339())
    }
}

/// Duration in milliseconds with overflow-safe operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct DurationMs(pub i64);

impl DurationMs {
    /// Create from seconds.
    pub fn from_secs(secs: i64) -> Self {
        Self(secs * 1000)
    }

    /// Create from minutes.
    pub fn from_mins(mins: i64) -> Self {
        Self(mins * 60 * 1000)
    }

    /// Create from hours.
    pub fn from_hours(hours: i64) -> Self {
        Self(hours * 60 * 60 * 1000)
    }

    /// Get the total milliseconds.
    pub fn as_millis(&self) -> i64 {
        self.0
    }

    /// Get the total seconds (truncated).
    pub fn as_secs(&self) -> i64 {
        self.0 / 1000
    }

    /// Check if duration is zero.
    pub fn is_zero(&self) -> bool {
        self.0 == 0
    }

    /// Add two durations, returning None on overflow.
    pub fn checked_add(&self, other: &DurationMs) -> Option<DurationMs> {
        self.0.checked_add(other.0).map(DurationMs)
    }

    /// Subtract two durations, returning None on underflow.
    pub fn checked_sub(&self, other: &DurationMs) -> Option<DurationMs> {
        self.0.checked_sub(other.0).map(DurationMs)
    }
}

impl std::fmt::Display for DurationMs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let secs = self.0 / 1000;
        let millis = self.0 % 1000;
        if secs > 0 && millis > 0 {
            write!(f, "{}.{:03}s", secs, millis)
        } else if secs > 0 {
            write!(f, "{}s", secs)
        } else {
            write!(f, "{}ms", self.0)
        }
    }
}

impl From<i64> for DurationMs {
    fn from(ms: i64) -> Self {
        Self(ms)
    }
}

impl From<DurationMs> for i64 {
    fn from(d: DurationMs) -> Self {
        d.0
    }
}

// ============================================================================
// Result and Status Types
// ============================================================================

/// Generic operation result with success/failure and optional data.
///
/// Useful for operations that need to communicate both success state
/// and additional metadata about the operation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OperationResult<T>
where
    T: Clone + Serialize + serde::de::DeserializeOwned,
{
    /// Whether the operation succeeded.
    pub success: bool,
    /// The result data, present only on success.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<T>,
    /// Human-readable message describing the result.
    pub message: String,
    /// Error code if the operation failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    /// When the operation completed.
    pub completed_at: Timestamp,
    /// Duration of the operation.
    pub duration: DurationMs,
}

impl<T> OperationResult<T>
where
    T: Clone + Serialize + serde::de::DeserializeOwned,
{
    /// Create a successful result.
    pub fn success(data: T, message: impl Into<String>) -> Self {
        Self {
            success: true,
            data: Some(data),
            message: message.into(),
            error_code: None,
            completed_at: Timestamp::now(),
            duration: DurationMs(0),
        }
    }

    /// Create a successful result with timing.
    pub fn success_with_duration(data: T, message: impl Into<String>, duration: DurationMs) -> Self {
        Self {
            success: true,
            data: Some(data),
            message: message.into(),
            error_code: None,
            completed_at: Timestamp::now(),
            duration,
        }
    }

    /// Create a failure result.
    pub fn failure(message: impl Into<String>, error_code: impl Into<String>) -> Self {
        Self {
            success: false,
            data: None,
            message: message.into(),
            error_code: Some(error_code.into()),
            completed_at: Timestamp::now(),
            duration: DurationMs(0),
        }
    }

    /// Create a failure result with timing.
    pub fn failure_with_duration(
        message: impl Into<String>,
        error_code: impl Into<String>,
        duration: DurationMs,
    ) -> Self {
        Self {
            success: false,
            data: None,
            message: message.into(),
            error_code: Some(error_code.into()),
            completed_at: Timestamp::now(),
            duration,
        }
    }

    /// Map the success data to a different type.
    pub fn map<U>(self, f: impl FnOnce(T) -> U) -> OperationResult<U>
    where
        U: Clone + Serialize + serde::de::DeserializeOwned,
    {
        OperationResult {
            success: self.success,
            data: self.data.map(f),
            message: self.message,
            error_code: self.error_code,
            completed_at: self.completed_at,
            duration: self.duration,
        }
    }
}

/// Status of an entity or operation with timestamp tracking.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntityStatus {
    /// Entity is being initialized.
    Initializing,
    /// Entity is active and operational.
    Active,
    /// Entity is temporarily paused.
    Paused,
    /// Entity is in a degraded state but functional.
    Degraded,
    /// Entity has been stopped.
    Stopped,
    /// Entity encountered an error.
    Error,
    /// Entity has been archived.
    Archived,
}

impl std::fmt::Display for EntityStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EntityStatus::Initializing => write!(f, "initializing"),
            EntityStatus::Active => write!(f, "active"),
            EntityStatus::Paused => write!(f, "paused"),
            EntityStatus::Degraded => write!(f, "degraded"),
            EntityStatus::Stopped => write!(f, "stopped"),
            EntityStatus::Error => write!(f, "error"),
            EntityStatus::Archived => write!(f, "archived"),
        }
    }
}

// ============================================================================
// Pagination Types
// ============================================================================

/// Pagination request parameters.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaginationRequest {
    /// Page number (1-based).
    #[serde(default = "default_page")]
    pub page: u32,
    /// Number of items per page.
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    /// Optional sort field.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_by: Option<String>,
    /// Sort direction.
    #[serde(default)]
    pub sort_direction: SortDirection,
}

fn default_page() -> u32 {
    1
}

fn default_page_size() -> u32 {
    20
}

impl Default for PaginationRequest {
    fn default() -> Self {
        Self {
            page: 1,
            page_size: 20,
            sort_by: None,
            sort_direction: SortDirection::default(),
        }
    }
}

impl PaginationRequest {
    /// Calculate the offset for database queries.
    pub fn offset(&self) -> u32 {
        (self.page.saturating_sub(1)) * self.page_size
    }

    /// Get the limit for database queries.
    pub fn limit(&self) -> u32 {
        self.page_size
    }

    /// Create a new pagination request with validation.
    pub fn new(page: u32, page_size: u32) -> Result<Self> {
        if page == 0 {
            return Err(Error::Validation("page must be >= 1".into()));
        }
        if page_size == 0 || page_size > 1000 {
            return Err(Error::Validation("page_size must be between 1 and 1000".into()));
        }
        Ok(Self {
            page,
            page_size,
            sort_by: None,
            sort_direction: SortDirection::default(),
        })
    }
}

/// Sort direction for pagination.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortDirection {
    #[default]
    Asc,
    Desc,
}

impl std::fmt::Display for SortDirection {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SortDirection::Asc => write!(f, "asc"),
            SortDirection::Desc => write!(f, "desc"),
        }
    }
}

/// Paginated response wrapper.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaginatedResponse<T>
where
    T: Clone + Serialize + serde::de::DeserializeOwned,
{
    /// The items on this page.
    pub items: Vec<T>,
    /// Current page number.
    pub page: u32,
    /// Items per page.
    pub page_size: u32,
    /// Total number of items.
    pub total_items: u64,
    /// Total number of pages.
    pub total_pages: u32,
    /// Whether there are more pages.
    pub has_next: bool,
    /// Whether there are previous pages.
    pub has_previous: bool,
}

impl<T> PaginatedResponse<T>
where
    T: Clone + Serialize + serde::de::DeserializeOwned,
{
    /// Create a new paginated response.
    pub fn new(items: Vec<T>, request: &PaginationRequest, total_items: u64) -> Self {
        let total_pages = ((total_items as f64) / (request.page_size as f64)).ceil() as u32;
        let total_pages = total_pages.max(1);

        Self {
            items,
            page: request.page,
            page_size: request.page_size,
            total_items,
            total_pages,
            has_next: request.page < total_pages,
            has_previous: request.page > 1,
        }
    }

    /// Create an empty response.
    pub fn empty(request: &PaginationRequest) -> Self {
        Self {
            items: Vec::new(),
            page: request.page,
            page_size: request.page_size,
            total_items: 0,
            total_pages: 0,
            has_next: false,
            has_previous: false,
        }
    }
}

// ============================================================================
// Configuration Extensions
// ============================================================================

/// Environment type for the project.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Environment {
    /// Local development environment.
    Development,
    /// Testing/CI environment.
    Testing,
    /// Staging environment.
    Staging,
    /// Production environment.
    Production,
}

impl std::fmt::Display for Environment {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Environment::Development => write!(f, "development"),
            Environment::Testing => write!(f, "testing"),
            Environment::Staging => write!(f, "staging"),
            Environment::Production => write!(f, "production"),
        }
    }
}

impl Environment {
    /// Parse from string, defaulting to development.
    pub fn from_str_or_default(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "dev" | "development" => Environment::Development,
            "test" | "testing" | "ci" => Environment::Testing,
            "staging" | "stage" => Environment::Staging,
            "prod" | "production" => Environment::Production,
            _ => Environment::Development,
        }
    }

    /// Whether this environment requires strict validation.
    pub fn is_strict(&self) -> bool {
        matches!(self, Environment::Staging | Environment::Production)
    }
}

/// LLM provider configuration extensions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmProviderConfig {
    /// Provider name (e.g., "openai", "anthropic", "local").
    pub name: String,
    /// API endpoint URL.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub endpoint: Option<String>,
    /// API key (should be in environment variable in production).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    /// Default model to use.
    pub default_model: String,
    /// Maximum tokens per request.
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    /// Temperature for generation (0.0 to 2.0).
    #[serde(default = "default_temperature")]
    pub temperature: f32,
    /// Request timeout in milliseconds.
    #[serde(default = "default_llm_timeout")]
    pub timeout_ms: u32,
}

fn default_max_tokens() -> u32 {
    4096
}

fn default_temperature() -> f32 {
    0.7
}

fn default_llm_timeout() -> u32 {
    60000
}

impl Default for LlmProviderConfig {
    fn default() -> Self {
        Self {
            name: "openai".into(),
            endpoint: None,
            api_key: None,
            default_model: "gpt-4".into(),
            max_tokens: 4096,
            temperature: 0.7,
            timeout_ms: 60000,
        }
    }
}

/// Feature flags for project configuration.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FeatureFlags {
    /// Enable automatic code review.
    #[serde(default)]
    pub auto_code_review: bool,
    /// Enable automatic testing.
    #[serde(default)]
    pub auto_testing: bool,
    /// Enable evolution tracking.
    #[serde(default)]
    pub evolution_tracking: bool,
    /// Enable skill library.
    #[serde(default)]
    pub skill_library: bool,
    /// Enable multi-agent coordination.
    #[serde(default)]
    pub multi_agent: bool,
    /// Custom feature flags.
    #[serde(default)]
    pub custom: HashMap<String, bool>,
}

impl FeatureFlags {
    /// Check if a feature is enabled.
    pub fn is_enabled(&self, feature: &str) -> bool {
        match feature {
            "auto_code_review" => self.auto_code_review,
            "auto_testing" => self.auto_testing,
            "evolution_tracking" => self.evolution_tracking,
            "skill_library" => self.skill_library,
            "multi_agent" => self.multi_agent,
            _ => self.custom.get(feature).copied().unwrap_or(false),
        }
    }

    /// Enable a feature.
    pub fn enable(&mut self, feature: &str) {
        match feature {
            "auto_code_review" => self.auto_code_review = true,
            "auto_testing" => self.auto_testing = true,
            "evolution_tracking" => self.evolution_tracking = true,
            "skill_library" => self.skill_library = true,
            "multi_agent" => self.multi_agent = true,
            _ => {
                self.custom.insert(feature.to_string(), true);
            }
        }
    }

    /// Disable a feature.
    pub fn disable(&mut self, feature: &str) {
        match feature {
            "auto_code_review" => self.auto_code_review = false,
            "auto_testing" => self.auto_testing = false,
            "evolution_tracking" => self.evolution_tracking = false,
            "skill_library" => self.skill_library = false,
            "multi_agent" => self.multi_agent = false,
            _ => {
                self.custom.insert(feature.to_string(), false);
            }
        }
    }
}

// ============================================================================
// Metadata and Tagging
// ============================================================================

/// Generic metadata container for extensible entity properties.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Metadata {
    /// Key-value pairs of metadata.
    #[serde(default)]
    pub entries: HashMap<String, String>,
    /// Tags for categorization.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Creation timestamp.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<Timestamp>,
    /// Last update timestamp.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<Timestamp>,
}

impl Metadata {
    /// Create new empty metadata.
    pub fn new() -> Self {
        Self {
            entries: HashMap::new(),
            tags: Vec::new(),
            created_at: Some(Timestamp::now()),
            updated_at: Some(Timestamp::now()),
        }
    }

    /// Get a metadata value by key.
    pub fn get(&self, key: &str) -> Option<&String> {
        self.entries.get(key)
    }

    /// Set a metadata value.
    pub fn set(&mut self, key: impl Into<String>, value: impl Into<String>) {
        self.entries.insert(key.into(), value.into());
        self.updated_at = Some(Timestamp::now());
    }

    /// Remove a metadata value.
    pub fn remove(&mut self, key: &str) -> Option<String> {
        let result = self.entries.remove(key);
        if result.is_some() {
            self.updated_at = Some(Timestamp::now());
        }
        result
    }

    /// Check if a tag exists.
    pub fn has_tag(&self, tag: &str) -> bool {
        self.tags.contains(&tag.to_string())
    }

    /// Add a tag.
    pub fn add_tag(&mut self, tag: impl Into<String>) {
        let tag = tag.into();
        if !self.has_tag(&tag) {
            self.tags.push(tag);
            self.updated_at = Some(Timestamp::now());
        }
    }

    /// Remove a tag.
    pub fn remove_tag(&mut self, tag: &str) -> bool {
        if let Some(pos) = self.tags.iter().position(|t| t == tag) {
            self.tags.remove(pos);
            self.updated_at = Some(Timestamp::now());
            true
        } else {
            false
        }
    }

    /// Get all tags.
    pub fn tags(&self) -> &[String] {
        &self.tags
    }
}

// ============================================================================
// File and Path Utilities
// ============================================================================

/// File change type for tracking modifications.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileChangeType {
    /// File was added.
    Added,
    /// File was modified.
    Modified,
    /// File was deleted.
    Deleted,
    /// File was renamed.
    Renamed,
    /// File permissions changed.
    Permissions,
}

impl std::fmt::Display for FileChangeType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FileChangeType::Added => write!(f, "added"),
            FileChangeType::Modified => write!(f, "modified"),
            FileChangeType::Deleted => write!(f, "deleted"),
            FileChangeType::Renamed => write!(f, "renamed"),
            FileChangeType::Permissions => write!(f, "permissions"),
        }
    }
}

/// File change record for tracking modifications.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileChange {
    /// Path to the file (relative to project root).
    pub path: PathBuf,
    /// Type of change.
    pub change_type: FileChangeType,
    /// Agent that made the change.
    pub agent_id: AgentId,
    /// When the change was made.
    pub timestamp: Timestamp,
    /// Optional description of the change.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// For renames, the previous path.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub previous_path: Option<PathBuf>,
}

impl FileChange {
    /// Create a new file change record.
    pub fn new(path: PathBuf, change_type: FileChangeType, agent_id: AgentId) -> Self {
        Self {
            path,
            change_type,
            agent_id,
            timestamp: Timestamp::now(),
            description: None,
            previous_path: None,
        }
    }

    /// Set a description for this change.
    pub fn with_description(mut self, description: impl Into<String>) -> Self {
        self.description = Some(description.into());
        self
    }

    /// Set the previous path (for renames).
    pub fn with_previous_path(mut self, previous_path: PathBuf) -> Self {
        self.previous_path = Some(previous_path);
        self
    }
}

// ============================================================================
// Validation Helpers
// ============================================================================

/// Validation result with field-level errors.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationResult {
    /// Whether validation passed.
    pub valid: bool,
    /// Field-specific errors.
    pub errors: Vec<FieldError>,
    /// Warning messages (non-blocking).
    pub warnings: Vec<String>,
}

impl ValidationResult {
    /// Create a successful validation result.
    pub fn success() -> Self {
        Self {
            valid: true,
            errors: Vec::new(),
            warnings: Vec::new(),
        }
    }

    /// Create a failed validation result.
    pub fn failure(errors: Vec<FieldError>) -> Self {
        Self {
            valid: false,
            errors,
            warnings: Vec::new(),
        }
    }

    /// Add a field error.
    pub fn add_error(&mut self, field: impl Into<String>, message: impl Into<String>) {
        self.errors.push(FieldError {
            field: field.into(),
            message: message.into(),
        });
        self.valid = false;
    }

    /// Add a warning.
    pub fn add_warning(&mut self, message: impl Into<String>) {
        self.warnings.push(message.into());
    }

    /// Merge another validation result.
    pub fn merge(&mut self, other: ValidationResult) {
        self.errors.extend(other.errors);
        self.warnings.extend(other.warnings);
        if !other.valid {
            self.valid = false;
        }
    }

    /// Check if there are any errors.
    pub fn has_errors(&self) -> bool {
        !self.errors.is_empty()
    }

    /// Check if there are any warnings.
    pub fn has_warnings(&self) -> bool {
        !self.warnings.is_empty()
    }
}

/// Field-level validation error.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FieldError {
    /// The field name.
    pub field: String,
    /// Error message.
    pub message: String,
}

impl std::fmt::Display for FieldError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.field, self.message)
    }
}

/// Trait for validated types.
pub trait Validate {
    /// Validate this instance.
    fn validate(&self) -> ValidationResult;
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_timestamp_now() {
        let ts = Timestamp::now();
        assert!(ts.is_recent(1000)); // Should be recent within 1 second
    }

    #[test]
    fn test_timestamp_display() {
        let dt = DateTime::parse_from_rfc3339("2024-01-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let ts = Timestamp::from_datetime(dt);
        let display = ts.to_string();
        assert!(display.contains("2024-01-01"));
    }

    #[test]
    fn test_duration_ms_display() {
        assert_eq!(DurationMs(500).to_string(), "500ms");
        assert_eq!(DurationMs(1000).to_string(), "1s");
        assert_eq!(DurationMs(1500).to_string(), "1.500s");
        assert_eq!(DurationMs(60000).to_string(), "60s");
    }

    #[test]
    fn test_duration_ms_operations() {
        let d1 = DurationMs::from_secs(5);
        let d2 = DurationMs::from_mins(1);
        assert_eq!(d1.as_millis(), 5000);
        assert_eq!(d2.as_millis(), 60000);

        let sum = d1.checked_add(&d2).unwrap();
        assert_eq!(sum.as_millis(), 65000);
    }

    #[test]
    fn test_operation_result_success() {
        let result = OperationResult::success(42, "computed");
        assert!(result.success);
        assert_eq!(result.data, Some(42));
        assert_eq!(result.message, "computed");
        assert!(result.error_code.is_none());
    }

    #[test]
    fn test_operation_result_failure() {
        let result: OperationResult<i32> = OperationResult::failure("failed", "ERR_001");
        assert!(!result.success);
        assert_eq!(result.data, None);
        assert_eq!(result.error_code, Some("ERR_001".into()));
    }

    #[test]
    fn test_pagination_request_validation() {
        assert!(PaginationRequest::new(1, 20).is_ok());
        assert!(PaginationRequest::new(0, 20).is_err());
        assert!(PaginationRequest::new(1, 0).is_err());
        assert!(PaginationRequest::new(1, 1001).is_err());
    }

    #[test]
    fn test_pagination_offset() {
        let req = PaginationRequest::new(3, 20).unwrap();
        assert_eq!(req.offset(), 40);
        assert_eq!(req.limit(), 20);
    }

    #[test]
    fn test_paginated_response() {
        let req = PaginationRequest::new(1, 10).unwrap();
        let items = vec![1, 2, 3];
        let response = PaginatedResponse::new(items, &req, 100);
        
        assert_eq!(response.page, 1);
        assert_eq!(response.page_size, 10);
        assert_eq!(response.total_items, 100);
        assert_eq!(response.total_pages, 10);
        assert!(response.has_next);
        assert!(!response.has_previous);
    }

    #[test]
    fn test_environment_parsing() {
        assert_eq!(Environment::from_str_or_default("dev"), Environment::Development);
        assert_eq!(Environment::from_str_or_default("production"), Environment::Production);
        assert_eq!(Environment::from_str_or_default("unknown"), Environment::Development);
    }

    #[test]
    fn test_feature_flags() {
        let mut flags = FeatureFlags::default();
        assert!(!flags.is_enabled("auto_code_review"));
        
        flags.enable("auto_code_review");
        assert!(flags.is_enabled("auto_code_review"));
        
        flags.disable("auto_code_review");
        assert!(!flags.is_enabled("auto_code_review"));
        
        // Custom flags
        flags.enable("beta_feature");
        assert!(flags.is_enabled("beta_feature"));
    }

    #[test]
    fn test_metadata() {
        let mut meta = Metadata::new();
        meta.set("version", "1.0.0");
        meta.add_tag("important");
        
        assert_eq!(meta.get("version"), Some(&"1.0.0".to_string()));
        assert!(meta.has_tag("important"));
        assert!(!meta.has_tag("optional"));
        
        assert!(meta.created_at.is_some());
        assert!(meta.updated_at.is_some());
    }

    #[test]
    fn test_file_change() {
        let change = FileChange::new(
            PathBuf::from("src/main.rs"),
            FileChangeType::Modified,
            AgentId::Backend,
        )
        .with_description("Updated main function");
        
        assert_eq!(change.path, PathBuf::from("src/main.rs"));
        assert_eq!(change.change_type, FileChangeType::Modified);
        assert_eq!(change.description, Some("Updated main function".into()));
    }

    #[test]
    fn test_validation_result() {
        let mut result = ValidationResult::success();
        assert!(result.valid);
        assert!(!result.has_errors());
        
        result.add_error("name", "required");
        assert!(!result.valid);
        assert!(result.has_errors());
        assert_eq!(result.errors.len(), 1);
        assert_eq!(result.errors[0].field, "name");
        
        result.add_warning("deprecated field");
        assert!(result.has_warnings());
    }

    #[test]
    fn test_validation_result_merge() {
        let mut v1 = ValidationResult::success();
        v1.add_warning("warning1");
        
        let mut v2 = ValidationResult::success();
        v2.add_error("field", "error");
        
        v1.merge(v2);
        assert!(!v1.valid);
        assert_eq!(v1.errors.len(), 1);
        assert_eq!(v1.warnings.len(), 1);
    }
}
