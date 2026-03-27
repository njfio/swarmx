# SwarmX API Contracts

## Overview

This document defines the interface contracts between SwarmX components. These contracts ensure type safety and compatibility across the distributed agent system.

## Shared Types

All shared types are defined in `crates/swx-core/src/` and must be imported from there. See [shared-types.md](./shared-types.md) for the complete type reference.

## Internal API Contracts

### Conductor → Execution Agent

```rust
// MessageKind::TaskAssign
MessagePayload::TaskAssign {
    task: Task,
    instruction: String,
}
```

| Field | Type | Description |
|-------|------|-------------|
| `task` | `Task` | Full task definition with ID, priority, state |
| `instruction` | `String` | Specific instructions for execution |

### Execution Agent → Conductor

```rust
// MessageKind::Handoff
MessagePayload::Handoff {
    task_id: TaskId,
    artifact: Option<Artifact>,
}
```

| Field | Type | Description |
|-------|------|-------------|
| `task_id` | `TaskId` | ID of completed task |
| `artifact` | `Option<Artifact>` | Result artifact if applicable |

### Assurance Agent → Orchestration

```rust
// MessageKind::Feedback
MessagePayload::Feedback {
    task_id: TaskId,
    severity: Severity,
    message: String,
}
```

| Field | Type | Description |
|-------|------|-------------|
| `task_id` | `TaskId` | ID of task with issue |
| `severity` | `Severity` | Info, Warning, Error, Critical |
| `message` | `String` | Human-readable feedback |

### Skill Evolution Flow

```
SkillEvolver → Arbiter: SkillEvolveRequest
Arbiter → SkillEvolver: SkillEvolveComplete { evolution: Evolution }
```

| Field | Type | Description |
|-------|------|-------------|
| `evolution.skill_id` | `SkillId` | Target skill to evolve |
| `evolution.kind` | `EvolutionKind` | Type of change |
| `evolution.before` | `String` | Original content |
| `evolution.after` | `String` | Proposed change |
| `evolution.safety_tier` | `SafetyTier` | AutoApply, ProposeTest, ArbiterApproval |

## HTTP API Contracts (swxd)

### REST Endpoints

Base URL: `/api/v1`

#### Tasks

| Method | Endpoint | Request | Response |
|--------|----------|---------|----------|
| `POST` | `/tasks` | `CreateTaskRequest` | `Task` |
| `GET` | `/tasks/{id}` | - | `Task` |
| `GET` | `/tasks` | Query params | `Vec<Task>` |
| `PATCH` | `/tasks/{id}` | `UpdateTaskRequest` | `Task` |
| `DELETE` | `/tasks/{id}` | - | `204 No Content` |

```rust
// CreateTaskRequest
struct CreateTaskRequest {
    title: String,
    description: String,
    instructions: String,
    priority: Priority,
    parent_id: Option<TaskId>,
    epic_id: Option<EpicId>,
    context_tags: Vec<String>,
}

// UpdateTaskRequest
struct UpdateTaskRequest {
    state: Option<TaskState>,
    priority: Option<Priority>,
    assignee: Option<AgentId>,
}
```

#### Messages

| Method | Endpoint | Request | Response |
|--------|----------|---------|----------|
| `POST` | `/messages` | `SendMessageRequest` | `Message` |
| `GET` | `/messages/{id}` | - | `Message` |
| `GET` | `/messages` | Query params | `Vec<Message>` |

```rust
// SendMessageRequest
struct SendMessageRequest {
    sender: AgentId,
    recipients: Vec<AgentId>,
    kind: MessageKind,
    payload: MessagePayload,
    correlation_id: Option<TaskId>,
}
```

#### Agents

| Method | Endpoint | Request | Response |
|--------|----------|---------|----------|
| `GET` | `/agents` | - | `Vec<AgentInfo>` |
| `GET` | `/agents/{id}` | - | `AgentInfo` |
| `GET` | `/agents/{id}/tasks` | - | `Vec<Task>` |

```rust
// AgentInfo
struct AgentInfo {
    id: AgentId,
    pool: AgentPool,
    current_task: Option<TaskId>,
    status: AgentStatus,
}

enum AgentStatus {
    Idle,
    Busy,
    Offline,
}
```

#### Skills

| Method | Endpoint | Request | Response |
|--------|----------|---------|----------|
| `GET` | `/skills` | - | `Vec<SkillInfo>` |
| `POST` | `/skills/invoke` | `InvokeSkillRequest` | `SkillInvocationResult` |

```rust
// InvokeSkillRequest
struct InvokeSkillRequest {
    skill_id: SkillId,
    trigger: SkillTrigger,
    context: SkillContext,
}

// SkillInfo
struct SkillInfo {
    id: SkillId,
    triggers: Vec<SkillTrigger>,
    scripts: Vec<String>,
    prompt_template: String,
    invocation_count: u64,
}
```

### WebSocket Events

For real-time updates:

```
ws://host/api/v1/events
```

| Event | Payload | Direction |
|-------|---------|-----------|
| `task.created` | `Task` | Server → Client |
| `task.updated` | `Task` | Server → Client |
| `message.received` | `Message` | Server → Client |
| `skill.invoked` | `SkillInvocation` | Server → Client |
| `evolution.proposed` | `Evolution` | Server → Client |

## Error Responses

All HTTP endpoints return error responses in this format:

```json
{
  "error": {
    "code": "TASK_NOT_FOUND",
    "message": "Task 01ARZ3NDEKTSV4RRFFQ69G5FAV not found",
    "details": {}
  }
}
```

| HTTP Code | Error Code | Description |
|-----------|------------|-------------|
| 400 | `INVALID_REQUEST` | Malformed request body |
| 400 | `VALIDATION_ERROR` | Field validation failed |
| 404 | `TASK_NOT_FOUND` | Task doesn't exist |
| 404 | `AGENT_NOT_FOUND` | Agent doesn't exist |
| 409 | `TASK_STATE_CONFLICT` | Invalid state transition |
| 500 | `INTERNAL_ERROR` | Server error |

## Serialization

All API contracts use JSON with the following conventions:

- Field names: `snake_case`
- Enum variants: `snake_case`
- Timestamps: ISO 8601 (`2026-03-24T10:00:00Z`)
- IDs: ULID string representation

### Example Request

```http
POST /api/v1/tasks
Content-Type: application/json

{
  "title": "Implement login feature",
  "description": "Add JWT-based authentication",
  "instructions": "Follow the security guidelines in docs/standards",
  "priority": "high",
  "context_tags": ["backend", "security"]
}
```

### Example Response

```http
HTTP/1.1 201 Created
Content-Type: application/json

{
  "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "epic_id": null,
  "parent_id": null,
  "title": "Implement login feature",
  "description": "Add JWT-based authentication",
  "instructions": "Follow the security guidelines in docs/standards",
  "state": "pending",
  "priority": "high",
  "assignee": null,
  "created_at": "2026-03-24T10:00:00Z",
  "updated_at": "2026-03-24T10:00:00Z",
  "completed_at": null,
  "context_tags": ["backend", "security"]
}
```

## Versioning

API versioning uses URL path prefix (`/api/v1`). Breaking changes increment the version.

Current version: **v1**

Planned changes for v2:
- GraphQL support
- Batch operations
- Webhook subscriptions
