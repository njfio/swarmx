# SwarmX Architecture Document

## Overview

SwarmX is a multi-agent orchestration system for software development. It coordinates specialized agents (Backend, Frontend, DevOps, etc.) to work together on coding tasks with built-in quality assurance, skill evolution, and memory consolidation.

## System Components

### Core Crates

| Crate | Purpose |
|-------|---------|
| `swx-core` | Shared types, ID generation, task management, message passing |
| `swx-actors` | Actor-based message handling, streaming |
| `swx-store` | Persistent storage with RwLock-based state |
| `swx-sandbox` | Isolated execution environment |
| `swx-llm` | LLM gateway for AI interactions |
| `swx-git` | Git operations integration |
| `swx-github` | GitHub API integration |
| `swx-memory` | Long-term memory and episode storage |
| `swx-intel` | Intelligence and evolution system |
| `swx-lsp` | Language Server Protocol integration |
| `swx-mcp` | Model Context Protocol integration |
| `swxd` | HTTP API server |

### Orchestration Flow

```
User Request
     │
     ▼
┌─────────────┐
│  Conductor  │ ◄─── Orchestration Pool
└──────┬──────┘
       │ assigns tasks
       ▼
┌─────────────────────────────────────────────┐
│           Execution Pool                      │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐     │
│  │ Backend  │ │ Frontend │ │  DevOps  │     │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘     │
└───────┼────────────┼────────────┼───────────┘
        │            │            │
        └────────────┼────────────┘
                     │ results
                     ▼
┌─────────────────────────────────────────────┐
│           Assurance Pool                     │
│  ┌──────────────┐  ┌──────────────────┐     │
│  │ Arbiter      │  │ Skill Evolver    │     │
│  └──────────────┘  └──────────────────┘     │
└─────────────────────────────────────────────┘
```

## Agent Pools

### Orchestration Pool
- **Conductor**: Central task coordinator
- **Spec**: Requirements and specification agent
- **Architect**: System design agent
- **Reflection**: Learning and episode logging
- **SkillEvolver**: Skill improvement
- **ScaffoldEvolver**: Project scaffolding evolution
- **MemoryConsolidator**: Memory consolidation
- **LibraryCurator**: Pattern library curation
- **Arbiter**: Quality gate and approval

### Execution Pool
- **Backend**: Server-side code generation
- **Frontend**: UI/client code generation
- **DevOps**: Infrastructure and deployment
- **Data**: Data pipeline code
- **Security**: Security analysis

### Assurance Pool
- Quality verification
- Skill evolution
- Pattern library management

## ID System

All IDs use ULID (Universally Unique Lexicographically Sortable Identifier) for:
- Time-orderable (lexicographically sortable)
- Unique across distributed systems
- 128-bit collision resistance

```rust
// Example ID types
TaskId(Ulid)
EpicId(Ulid)
MessageId(Ulid)
ProjectId(Ulid)
WorktreeId(Ulid)
```

## Message Protocol

Inter-agent communication uses typed messages:

```rust
pub enum MessageKind {
    TaskAssign,
    Handoff,
    Feedback,
    ReviewRequest,
    ReflectionRequest,
    SkillEvolveRequest,
    SkillEvolveComplete,
    MergeRequest,
}
```

## Skill System

Skills are reusable workflow components triggered by events:

### Built-in Skills

| Skill | Trigger | Purpose |
|-------|---------|---------|
| `code-change-verification` | CodeChanged | Verify code changes |
| `test-failure-analysis` | TestFailure | Analyze test failures |
| `dependency-review` | DependencyAdded | Review new dependencies |
| `api-change-protocol` | ApiContractChanged | API contract management |
| `schema-migration-review` | SchemaMigration | Schema migration review |
| `external-api-knowledge` | FrameworkUpdate | Framework API updates |
| `playwright-browser-automation` | BrowserAutomation | Browser testing |
| `chrome-devtools-debugging` | ChromeDevtoolsDebug | Debugging support |

## Evolution System

The Intel system evolves skills based on usage:

1. **Episode Collection**: Log successful task completions
2. **Evolution Proposal**: Suggest skill improvements
3. **Safety Tiers**: AutoApply, ProposeTest, ArbiterApproval
4. **Score Tracking**: Monitor pre/post effectiveness

## Data Persistence

- **RwLock Store**: Thread-safe state management
- **Episode Storage**: Long-term memory for learning
- **Pattern Library**: Reusable code patterns

## File Ownership

Agents are restricted to files they own (PRD §12):

```toml
# .swx/ownership.toml
[[rules]]
patterns = ["src/backend/**/*"]
owner = "backend"

[[rules]]
patterns = ["src/frontend/**/*"]
owner = "frontend"
```

## Error Handling

- `thiserror` for structured errors
- `anyhow` for context-rich errors
- Typed error variants per module

## Testing Strategy

- Unit tests in each module (`#[cfg(test)]`)
- Integration tests in `tests/` directory
- Property-based tests for serialization

## Dependencies

Key workspace dependencies:

```toml
[workspace.dependencies]
serde = { version = "1", features = ["derive"] }
serde_json = "1"
ulid = "1"
chrono = { version = "0.4", features = ["serde"] }
thiserror = "1"
anyhow = "1"
tokio = { version = "1", features = ["full"] }
axum = "0.7"
```
