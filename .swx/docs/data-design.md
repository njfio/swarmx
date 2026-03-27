# SwarmX Data Design

## Overview

This document details the data models used in SwarmX, including their structure, relationships, and serialization formats.

## Core Entities

### Agent

```rust
// crates/swx-core/src/agent.rs

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum AgentId {
    // Orchestration Pool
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
    
    // Execution Pool
    Backend,
    Frontend,
    DevOps,
    Data,
    Security,
    
    // Special
    LLMGateway,
    Sandbox,
    GitHub,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentPool {
    Orchestration,
    Execution,
    Assurance,
}
```

### Identifiers

```rust
// crates/swx-core/src/id.rs

// Macro-generated ID types
define_id!(TaskId);
define_id!(EpicId);
define_id!(MessageId);
define_id!(ProjectId);
define_id!(WorktreeId);

// String-based ID
pub struct SkillId(pub String);
```

### Task

```rust
// crates/swx-core/src/task.rs

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: TaskId,
    pub epic_id: Option<EpicId>,
    pub parent_id: Option<TaskId>,
    pub title: String,
    pub description: String,
    pub instructions: String,
    pub state: TaskState,
    pub priority: Priority,
    pub assignee: Option<AgentId>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub completed_at: Option<DateTime<Utc>>,
    pub context_tags: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Critical,
    High,
    Normal,
    Low,
}
```

### Message

```rust
// crates/swx-core/src/message.rs

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: MessageId,
    pub sender: AgentId,
    pub recipients: Vec<AgentId>,
    pub kind: MessageKind,
    pub payload: MessagePayload,
    pub created_at: DateTime<Utc>,
    pub correlation_id: Option<TaskId>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "type")]
pub enum MessagePayload {
    TaskAssign { task: Task, instruction: String },
    Handoff { task_id: TaskId, artifact: Option<Artifact> },
    Feedback { task_id: TaskId, severity: Severity, message: String },
    ReviewRequest { task_id: TaskId, artifact: Artifact },
    ReflectionRequest { episode: EpisodeLog },
    SkillEvolveRequest { skill_id: SkillId, episode: EpisodeLog },
    SkillEvolveComplete { evolution: Evolution },
    MergeRequest { epic_id: EpicId, artifacts: Vec<Artifact> },
    SkillScript { script: SkillScript },
    SkillResult { result: SkillInvocationResult },
    TaskUpdate { task: Task },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Info,
    Warning,
    Error,
    Critical,
}
```

### Artifact

```rust
// crates/swx-core/src/artifact.rs

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactAction {
    Created,
    Modified,
    Reviewed,
    Deleted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sha256(pub String);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Artifact {
    pub path: PathBuf,
    pub action: ArtifactAction,
    pub checksum: Sha256,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeLocation {
    pub file: PathBuf,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub function: Option<String>,
    pub symbol: Option<String>,
}
```

### Evolution

```rust
// crates/swx-core/src/evolution.rs

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evolution {
    pub id: Ulid,
    pub skill_id: SkillId,
    pub kind: EvolutionKind,
    pub before: String,
    pub after: String,
    pub rationale: String,
    pub safety_tier: SafetyTier,
    pub status: EvolutionStatus,
    pub pre_score: Option<f64>,
    pub post_score: Option<f64>,
    pub proposed_at: DateTime<Utc>,
    pub applied_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionKind {
    SkillEdit,
    PromptEdit,
    ToolAdd,
    WorkflowChange,
    ScaffoldChange,
    SpecChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SafetyTier {
    AutoApply,       // Low risk, auto-apply
    ProposeTest,     // Medium risk, require test
    ArbiterApproval, // High risk, require approval
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionStatus {
    Pending,
    Approved,
    Applied,
    Rejected,
    RolledBack,
}
```

### Skill

```rust
// crates/swx-core/src/skill.rs

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkillTrigger {
    CodeChanged,
    TestFailure,
    DependencyAdded,
    ApiContractChanged,
    SchemaMigration,
    FrameworkUpdate,
    BrowserAutomation,
    ChromeDevtoolsDebug,
    DocumentationChange,
    SecurityScan,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillInvocation {
    pub skill_id: SkillId,
    pub trigger: SkillTrigger,
    pub context: SkillContext,
    pub invoked_at: DateTime<Utc>,
    pub invoked_by: AgentId,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillInvocationResult {
    pub invocation: SkillInvocation,
    pub success: bool,
    pub output: String,
    pub error: Option<String>,
    pub scripts_run: Vec<SkillScript>,
    pub duration_ms: u64,
}
```

### Ownership

```rust
// crates/swx-core/src/ownership.rs

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OwnershipMap {
    pub rules: Vec<OwnershipRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OwnershipRule {
    pub patterns: Vec<String>,  // glob patterns
    pub owner: AgentId,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OwnershipViolation {
    pub agent_id: AgentId,
    pub file_path: PathBuf,
    pub required_owner: AgentId,
    pub attempted_at: DateTime<Utc>,
}
```

### Library

```rust
// crates/swx-core/src/library.rs

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryKind {
    Scaffold,
    SkillEdit,
    Pattern,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryStatus {
    Pending,
    Approved,
    Published,
    Deprecated,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContextTags(pub Vec<String>);
```

## JSON Schema Examples

### Task
```json
{
  "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "epic_id": null,
  "parent_id": null,
  "title": "Implement user authentication",
  "description": "Add JWT-based authentication to the API",
  "instructions": "Use the auth library pattern from the library",
  "state": "pending",
  "priority": "high",
  "assignee": null,
  "created_at": "2026-03-24T10:00:00Z",
  "updated_at": "2026-03-24T10:00:00Z",
  "completed_at": null,
  "context_tags": ["backend", "security", "auth"]
}
```

### Message
```json
{
  "id": "01ARZ3NDEKTSV4RRFFQ69G5FAW",
  "sender": "conductor",
  "recipients": ["backend"],
  "kind": "task_assign",
  "payload": {
    "type": "task_assign",
    "task": { ... },
    "instruction": "Implement the feature following the spec"
  },
  "created_at": "2026-03-24T10:01:00Z",
  "correlation_id": "01ARZ3NDEKTSV4RRFFQ69G5FAV"
}
```

## Database Schema (Future)

When adding persistent storage, consider:

```sql
-- Tasks table
CREATE TABLE tasks (
    id TEXT PRIMARY KEY,
    epic_id TEXT,
    parent_id TEXT,
    title TEXT NOT NULL,
    description TEXT,
    instructions TEXT,
    state TEXT NOT NULL,
    priority TEXT NOT NULL,
    assignee TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ
);

-- Messages table
CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    sender TEXT NOT NULL,
    kind TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    correlation_id TEXT
);

-- Episodes table
CREATE TABLE episodes (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    context_tags TEXT[],
    content JSONB NOT NULL,
    logged_at TIMESTAMPTZ NOT NULL
);
```

## Indexes

For performance:
- `tasks.epic_id` - for epic queries
- `tasks.assignee` - for agent queries
- `tasks.state` - for state filtering
- `messages.correlation_id` - for conversation tracing
- `episodes.task_id` - for episode retrieval
