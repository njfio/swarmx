# ReflectionAgent Design Spec

> **Sub-project 1 of 5** for the Self-Improvement Engine (PRD §5).
> Dependency order: ReflectionAgent → SkillEvolver → ScaffoldEvolver → MemoryConsolidator enhancement → Solution Tree

## Goal

Implement the ReflectionAgent actor that generates structured self-critiques after every task completion **and after every failed attempt within a task** (the Reflexion pattern), storing them as episodic memories. This closes the feedback loop: task execution → reflection → memory → improved future execution. On retry, reflections from failed attempts are injected into the agent's context.

## Architecture

The ReflectionAgent is a standard actor in the `swx-actors` crate, living under a new `evolve/` module. It receives `ReflectionRequest` messages from the Conductor at two points:

1. **Terminal state** — after a task reaches Completed or Failed (Merged state in current pipeline)
2. **Failed attempt** — when Gate 3 fails or when the Conductor initiates an amend cycle (before re-dispatching to the execution agent)

The agent uses the LLM to analyze the task's message history and produces an `EpisodicMemory` record stored via `swx-memory::EpisodicStore`.

The Conductor integration is fire-and-forget — reflection never blocks the main pipeline. Memory context injection (including reflections from failed attempts) into execution agents happens at task dispatch time.

**Note on actor pattern:** The ReflectionAgent is the first actor to hold `SharedStore` and `EpisodicStore` directly. This is a justified deviation from existing patterns (where the Conductor mediates all store access) because: (a) fire-and-forget means the Conductor shouldn't wait for reflection storage, and (b) the ReflectionAgent needs to both read task history and write reflections independently.

## Components

### 1. Message Types (swx-core)

New variants added to `MessageKind` and `MessagePayload` in `crates/swx-core/src/message.rs`, following the `ReviewRequest` pattern:

```rust
// MessageKind additions
pub enum MessageKind {
    // ... existing variants ...
    ReflectionRequest,
    ReflectionComplete,
}

// MessagePayload additions
pub enum MessagePayload {
    // ... existing variants ...
    ReflectionRequest {
        task_description: String,
        agent_id: String,
        outcome: String,        // "pass" or "fail:<reason>:<stage>"
        project_id: String,
        tools_used: Vec<String>,
        skills_invoked: Vec<String>,
        duration_ms: u64,
        tokens_used: u64,
        is_retry: bool,         // true when this is a failed-attempt reflection (not terminal)
    },
    ReflectionComplete {
        episode_id: String,     // ULID of the stored EpisodicMemory
    },
}
```

The `outcome` field uses a string encoding that maps to `swx_memory::Outcome`:
- `"pass"` → `Outcome::Pass`
- `"fail:<reason>:<stage>"` → `Outcome::Fail { reason, stage }`

No new `Partial` variant is introduced — the PRD only specifies Pass and Fail.

### 2. ReflectionAgent Actor

**Location:** `crates/swx-actors/src/evolve/reflection.rs`

```rust
pub struct ReflectionAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
}
```

**Behavior:**
- Implements `Actor` trait with `handle()` method
- Receives `ReflectionRequest` messages
- Fetches full task message history from SharedStore via `store.get_messages_for_task(task_id)`
- Constructs a reflection prompt with all metadata from the `ReflectionRequest` payload plus the message history
- Calls LLM via `LlmGateway` (single-turn, no tools — just analysis)
- Parses LLM JSON response into reflection fields
- Maps fields to `EpisodicMemory`:
  - `strategy_for_next_attempt` (LLM response) → `strategy_for_next` (EpisodicMemory field)
  - `difficulty_rating` from LLM is **discarded** (not stored — `EpisodicMemory` has no such field)
  - `tools_used`, `skills_invoked`, `duration_ms`, `tokens_used` are taken directly from the `ReflectionRequest` payload (not from LLM output)
- Writes `EpisodicMemory` to `EpisodicStore`
- Returns a `ReflectionComplete` message to the Conductor (informational)

**Error handling:** All failures are logged but non-fatal. If LLM fails, no reflection is stored. If JSON parsing fails, raw LLM output is stored as a single `what_worked` lesson. If store write fails, the error is logged and the agent continues.

**Message history truncation:** If the formatted message history exceeds 8000 tokens (estimated at 4 chars/token), truncate from the beginning, keeping the most recent messages. The truncation point is configurable.

### 3. Reflection Prompt

**System prompt** instructs the LLM to analyze a task execution trace:

```
You are a reflection analyst for an AI agent swarm. Analyze the following
task execution trace and produce a structured self-critique.

Task: {task_description}
Agent: {agent_id}
Outcome: {outcome}
Duration: {duration_ms}ms
Tools used: {tools_used}
Skills invoked: {skills_invoked}

Message history:
{messages}

Respond with JSON only:
{
  "what_worked": ["..."],
  "what_failed": ["..."],
  "root_cause": "..." or null,
  "strategy_for_next_attempt": "..." or null,
  "generalizable_lesson": "..." or null
}
```

### 4. Conductor Integration

**Location:** `crates/swx-actors/src/conductor.rs`

The Conductor sends `ReflectionRequest` at two trigger points:

**Trigger 1: Failed attempt (Gate 3 failure or amend cycle)**
- In `handle_handoff()` when Gate 3 fails, before sending feedback to the agent
- In `handle_amend()` before re-dispatching the task to the execution agent
- `is_retry: true` — this reflection will be injected into the retry context

**Trigger 2: Terminal state (task merged or failed)**
- In `advance_through_gate5()` after the task reaches Merged state
- When escalating to ArbiterHold (effectively a terminal failure)
- `is_retry: false` — this is the final reflection for the task

The `tools_used`, `skills_invoked`, `duration_ms`, and `tokens_used` fields are populated from the task's message history in the store. The Conductor extracts these by scanning messages for tool calls and timing data. If extraction fails, empty/zero defaults are used (reflection is best-effort).

The ReflectionAgent is spawned once during Conductor initialization, alongside the existing ReviewerAgent and ResolverAgent. The Conductor must hold an `Option<ActorHandle>` for the ReflectionAgent (optional because the system should work without it).

When `ReflectionComplete` arrives, the Conductor logs it but takes no action.

### 5. Memory Context Injection

**Location:** `crates/swx-actors/src/conductor.rs` (task dispatch path)

Before dispatching a task to an execution agent (in `handle_task_assign` and `handle_amend`):

1. If a `MemoryStore` is available, Conductor calls `context_for_task(description, agent_id, project_id, 5, 3)`
2. For amend cycles specifically, also fetch reflections for the current task_id (these are the failed-attempt reflections that power the Reflexion pattern)
3. Format context as a markdown addendum prepended to the task description:

```
## Relevant Past Experience

### Previous Attempts on This Task
- [Attempt 1] Gate 3 failed: missing error handling. Strategy: add error handling to all public API functions.

### Recent Episodes from Other Tasks
- [Task-042] Auth middleware ordering caused failure. Lesson: JWT decode must precede user access.

### Known Patterns
- "Express middleware ordering" (confidence: 0.85): JWT decode middleware must precede any middleware that accesses req.user.
```

The `MemoryStore` is held as `Option<MemoryStore>` on the Conductor. It is initialized lazily at first use (requires `SharedStore`, an `EmbeddingProvider`, and paths). If initialization fails, memory features are disabled with a warning log. The Conductor does not depend on `MemoryStore` to function — it is purely additive.

### 6. Evolve Module Structure

**Location:** `crates/swx-actors/src/evolve/mod.rs`

```rust
pub mod reflection;
// Future: pub mod skill_evolver;
// Future: pub mod scaffold_evolver;
// Future: pub mod memory_consolidator;

pub use reflection::ReflectionAgent;
```

This module is registered in `crates/swx-actors/src/lib.rs` alongside the existing `agents` module.

## Data Flow

```
Gate 3 failure / Amend cycle         Task terminal state (Merged/ArbiterHold)
       │                                        │
       ▼                                        ▼
  Conductor ──→ ReflectionRequest ──→ ReflectionAgent
  (is_retry=true)                    (is_retry=false)
                                           │
                                      LLM analysis
                                           │
                                      EpisodicMemory
                                           │
                                      EpisodicStore (SQLite)
                                           │
                               ┌───────────┼───────────┐
                               │           │           │
                          Retry context  Future tasks  Consolidator
                          (same task)    query this    (existing)
```

## Dependencies

- **swx-core**: Message types (already has `AgentId::Reflection`)
- **swx-store**: SharedStore for fetching task/message history
- **swx-memory**: EpisodicStore for writing reflections, MemoryStore for context injection
- **swx-llm**: LlmGateway for calling the LLM
- **swx-index**: EmbeddingProvider (for MemoryStore initialization in Conductor)
- **swx-actors**: Actor trait, AgentState, mailbox infrastructure

New crate dependency: `swx-actors` must add `swx-memory` and `swx-index` to its `Cargo.toml` dependencies.

## Testing Strategy

### Unit Tests
1. **Reflection prompt construction**: Verify prompt includes all task metadata and messages
2. **LLM response parsing**: Test valid JSON, malformed JSON, missing fields, extra fields
3. **EpisodicMemory construction**: Verify field mapping (especially `strategy_for_next_attempt` → `strategy_for_next`)
4. **Outcome string encoding/decoding**: Test `"pass"` and `"fail:reason:stage"` round-trips
5. **Message history truncation**: Verify truncation kicks in for large histories

### Integration Tests
6. **Full reflection flow**: MockProvider LLM → ReflectionAgent processes ReflectionRequest → EpisodicMemory stored in SQLite → verify stored record
7. **Conductor sends reflection on Gate 3 failure**: Task handoff with failing Gate 3 → ReflectionRequest sent with `is_retry: true`
8. **Conductor sends reflection on amend**: Amend cycle → ReflectionRequest sent with `is_retry: true`
9. **Conductor sends reflection on terminal state**: Task reaches Merged → ReflectionRequest sent with `is_retry: false`
10. **Memory context injection formatting**: Store episodic memories → format context → verify markdown output

### Error Tests
11. **LLM failure**: Gateway returns error → no crash, no memory stored, warning logged
12. **Parse failure**: LLM returns non-JSON → raw text stored as single lesson in `what_worked`
13. **Store failure**: EpisodicStore write fails → error logged, agent continues

## Non-Goals (deferred to later sub-projects)

- Skill evolution (Sub-project 2: SkillEvolver)
- Scaffold evolution (Sub-project 3: ScaffoldEvolver)
- Enhanced memory consolidation agent wrapper (Sub-project 4)
- Solution tree / parallel branch exploration (Sub-project 5)
- Evolution versioning and rollback infrastructure
- `swx evolve` CLI commands
- Reflection on cancelled/vetoed tasks (ArbiterHold from veto — only ArbiterHold from escalation is covered)
- Deduplication of reflections (duplicate `ReflectionRequest` messages produce duplicate episodes — acceptable at this stage)

## File Changes Summary

| Action | File |
|--------|------|
| Modify | `crates/swx-core/src/message.rs` (add ReflectionRequest/ReflectionComplete to MessageKind + MessagePayload) |
| Create | `crates/swx-actors/src/evolve/mod.rs` |
| Create | `crates/swx-actors/src/evolve/reflection.rs` |
| Modify | `crates/swx-actors/src/lib.rs` (add `pub mod evolve`) |
| Modify | `crates/swx-actors/Cargo.toml` (add swx-memory, swx-index deps) |
| Modify | `crates/swx-actors/src/conductor.rs` (spawn ReflectionAgent, send ReflectionRequest at both trigger points, inject memory context) |
| Create | `crates/swx-actors/tests/reflection_test.rs` |
| Modify | `CLAUDE.md` (add evolve module to architecture docs) |
