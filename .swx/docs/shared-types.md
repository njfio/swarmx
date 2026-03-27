# SwarmX Shared Types Architecture

This document describes the shared type definitions used across all SwarmX crates.

## Overview

SwarmX uses a multi-agent architecture with a Rust-based core system. Types are defined in `crates/swx-core/src/` and re-exported for use by other crates in the workspace.

## Shared Types Location

All shared types are defined in `crates/swx-core/src/` across multiple modules:

| Module | Types | Purpose |
|--------|-------|---------|
| `agent.rs` | `AgentId`, `AgentPool` | Agent identity and pool assignment |
| `id.rs` | `TaskId`, `EpicId`, `MessageId`, `ProjectId`, `WorktreeId`, `SkillId` | Unique identifiers (ULID-based) |
| `task.rs` | `Task`, `TaskState`, `Priority` | Task definitions and state management |
| `message.rs` | `Message`, `MessageKind`, `MessagePayload` | Inter-agent communication |
| `artifact.rs` | `Artifact`, `ArtifactAction`, `Sha256`, `CodeLocation` | File change tracking |
| `ownership.rs` | `OwnershipMap`, `OwnershipRule`, `OwnershipViolation` | File ownership rules |
| `evolution.rs` | `Evolution`, `EvolutionKind`, `SafetyTier`, `EvolutionStatus` | Skill evolution |
| `library.rs` | `LibraryEntryKind`, `LibraryEntryStatus`, `ContextTags` | Pattern library |
| `skill.rs` | `SkillTrigger`, `SkillInvocation`, `SkillInvocationResult` | Skill invocation |

## Type Naming Conventions

- **Enums**: `PascalCase` with `snake_case` JSON serialization
- **Structs**: `PascalCase` with `snake_case` JSON fields
- **ID types**: `PascalCase` wrapper around `Ulid` (e.g., `TaskId`)
- **Macros**: `SCREAMING_SNAKE_CASE` (e.g., `define_id!`)

## ID Types (crates/swx-core/src/id.rs)

```rust
// All ID types use ULID for time-ordered unique identifiers
define_id!(TaskId);      // Task identifier
define_id!(EpicId);      // Epic/parent task identifier
define_id!(MessageId);   // Inter-agent message identifier
define_id!(ProjectId);   // Project identifier
define_id!(WorktreeId);  // Worktree/sandbox identifier

// Skill ID is a string wrapper
pub struct SkillId(pub String);
```

## Agent Types (crates/swx-core/src/agent.rs)

```rust
pub enum AgentId {
    // Built-in orchestration agents
    Conductor,
    Spec,
    Architect,
    Reflection,
    SkillEvolver,
    ScaffoldEvolver,
    MemoryConsolidator,
    LibraryCurator,
    Arbiter,
    StreamFanOut,
    // Execution pool agents
    Backend,
    Frontend,
    DevOps,
    Data,
    Security,
    // Special agents
    LLMGateway,
    Sandbox,
    GitHub,
}

pub enum AgentPool {
    Orchestration,
    Execution,
    Assurance,
}
```

## Message Types (crates/swx-core/src/message.rs)

Key message kinds for inter-agent communication:

- `TaskAssign` - Conductor assigns task to execution agent
- `Handoff` - Execution agent returns results to conductor
- `Feedback` - Assurance agent reports issues
- `ReviewRequest` - Request for code review
- `ReflectionRequest` - Log episode for learning
- `SkillEvolveRequest/Complete` - Skill evolution lifecycle
- `MergeRequest` - Git merge request

## Task Types (crates/swx-core/src/task.rs)

```rust
pub enum TaskState {
    Pending,
    Assigned,
    InProgress,
    AwaitingReview,
    ReviewPassed,
    ReviewFailed,
    Completed,
    Blocked,
    Cancelled,
}

pub enum Priority {
    Critical,
    High,
    Normal,
    Low,
}
```

## Skill Triggers (crates/swx-core/src/skill.rs)

Triggers that automatically invoke skills:

- `CodeChanged` - Any file write → `code-change-verification`
- `TestFailure` - Test failure → `test-failure-analysis`
- `DependencyAdded` - New dependency → `dependency-review`
- `ApiContractChanged` - API change → `api-change-protocol`
- `SchemaMigration` - Schema change → `schema-migration-review`
- `FrameworkUpdate` - Framework update → `external-api-knowledge`
- `BrowserAutomation` - Browser interaction → `playwright-browser-automation`
- `ChromeDevtoolsDebug` - DevTools needed → `chrome-devtools-debugging`

## Using Shared Types

Other crates in the workspace should import types from `swx_core`:

```toml
# Cargo.toml of dependent crate
[dependencies]
swx-core = { path = "../swx-core" }
```

```rust
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::task::{Task, Priority};
use swx_core::message::{Message, MessageKind};
```

## JSON Serialization

All types use `serde` with `snake_case` naming convention:

```rust
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExampleEnum {
    FirstVariant,
    SecondVariant,
}
```

Example JSON output:
```json
{
  "task_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "agent_id": "backend",
  "priority": "high"
}
```
