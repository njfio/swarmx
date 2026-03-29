# Shared Types Reference

This document provides an overview of the shared types available in the `swx-core` crate.

## Usage

```rust
use swx_core::{
    // IDs
    TaskId, EpicId, ProjectId, WorktreeId, MessageId, SkillId,
    
    // Agent types
    AgentId, AgentPool, AgentState,
    
    // Task types
    Task, TaskState, Priority,
    
    // Message types
    Message, MessageKind, MessagePayload,
    
    // Artifact types
    Artifact, ArtifactAction, Sha256, CodeLocation,
    
    // Skill types
    SkillTrigger, SkillInvocationResult, ScriptResult,
    
    // Evolution types
    Evolution, EvolutionKind, EvolutionStatus, SafetyTier,
    
    // Config types
    Config, DaemonConfig, LlmConfig, SandboxConfig,
    
    // Gate types
    GateId, GateStatus, GateResult,
    
    // Library types
    LibraryEntryKind, LibraryEntryStatus, ContextTags,
    
    // Common types
    Metadata, Status, PaginationParams, PaginatedResponse,
    ErrorResponse, SuccessResponse, Timestamp, now,
    
    // Serialization traits
    TomlSerializable, JsonSerializable,
    
    // Utilities
    format_duration, format_bytes, parse_bytes, ParseBytesError,
    
    // Error types
    Error, Result,
};
```

## Common Types

### Metadata

Attached to entities for tracking creation, modification, and versioning:

```rust
let meta = Metadata::new();
// After modifications:
meta.touch(); // Updates updated_at and increments version
```

### Pagination

For paginated API responses:

```rust
let params = PaginationParams { page: 2, per_page: 50 };
let response = PaginatedResponse::new(items, total_count, &params);
```

### API Responses

Standardized response types for HTTP APIs:

```rust
// Success response
let resp = SuccessResponse::new(data);
let resp = SuccessResponse::with_message(data, "Created successfully");

// Error response
let err = ErrorResponse::new("Not found", "NOT_FOUND");
let err = ErrorResponse::with_details("Validation failed", "VALIDATION_ERROR", details);
```

## Serialization

All types implement `serde::Serialize` and `serde::Deserialize`. Additionally, the `TomlSerializable` and `JsonSerializable` traits provide convenient methods:

```rust
let json = config.to_json()?;
let config = Config::from_json(&json)?;

let toml = config.to_toml()?;
let config = Config::from_toml(&toml)?;
```

## Error Handling

The `Error` enum provides comprehensive error variants:

```rust
use swx_core::Error;

// Not found error
let err = Error::not_found("Task", "abc123");

// Invalid state transition
let err = Error::invalid_state_transition("Todo", "Done");

// Other variants
Error::Serialization(String)
Error::InvalidId(String)
Error::PermissionDenied(String)
Error::Validation(String)
Error::Config(String)
Error::Io(String)
Error::Internal(String)
```

## Timestamps

The `Timestamp` type alias provides consistent datetime handling:

```rust
use swx_core::{Timestamp, now};

let current_time: Timestamp = now();
```
