# Planning Pool Agents Design Spec

**Sub-project:** Agent Roster Expansion — Sub-project 1 of 3
**Dependencies:** Actor framework, AgentRunner, tool system, GateKeeper (all complete)
**PRD Reference:** §4.1.1, §14, §18 (Gates 1-2), §19.1

## 1. Goal

Implement the three Planning Pool agents (SpecAgent, ArchitectAgent, PlannerAgent) that form the requirements-to-implementation pipeline. When planning is enabled, new tasks flow through Spec → Gate 1 → Architect → Gate 2 → Planner before being dispatched to execution agents. Each agent uses AgentRunner with read-only tools to analyze the codebase and produce structured outputs.

## 2. Architecture

### 2.1 Agent Pattern

All three agents follow the existing execution agent pattern (Backend/Frontend/Api/Data) with one key difference: they use a **read-only tool set** instead of the full execution tools. Each agent:

- Holds `AgentState` + `AgentRunner` (same struct shape as BackendAgent)
- Implements the `Actor` trait
- Receives `TaskAssign` with description (+ accumulated context from prior planning stages) and project root as `worktree_path`
- Uses `AgentRunner::run()` with read-only tools and a role-specific system prompt
- Returns a `Handoff` message with structured output

### 2.2 Read-Only Tool Set

A new `build_planning_tools(sandbox)` helper in `crates/swx-actors/src/tools/mod.rs` alongside `build_execution_tools(sandbox)`:

```
read_file    — Read file contents
list_files   — List directory contents
search_files — Grep/search file contents
```

No write_file, edit_file, run_command, git_status, git_diff, git_commit. Planning agents are read-only analysts.

**Note:** The `Sandbox` itself enforces path scoping but does not distinguish read vs write. The read-only constraint is enforced by registering only read tools — no new Sandbox profile is needed.

### 2.3 Conductor Planning Pipeline

The Conductor gains a planning phase that chains the three agents sequentially:

```
TaskAssign (new task)
    │
    ▼ (if planning_enabled)
SpecAgent → Handoff(spec)
    │
    ▼ Gate 1 check
ArchitectAgent → Handoff(architecture)
    │
    ▼ Gate 2 check
PlannerAgent → Handoff(sub-tasks)
    │
    ▼ For each sub-task:
    TaskRouter → Execution Agent (normal flow)
```

When `planning_enabled` is false (default), tasks route directly to execution agents as today.

### 2.4 Context Accumulation

Each planning agent receives the full context from prior stages:

- **SpecAgent**: receives original task description
- **ArchitectAgent**: receives original description + spec output
- **PlannerAgent**: receives original description + spec output + architecture output

Context is passed by augmenting the `TaskAssign.description` field with the prior stage outputs, separated by section headers. This reuses the existing memory context injection pattern in the Conductor.

## 3. Agent Specifications

### 3.1 SpecAgent (@spec)

**Role:** Generate acceptance criteria, edge cases, and non-functional requirements.

**System Prompt:**
```
You are a requirements specification agent. Given a task description and access to
the codebase, produce a structured specification with:

1. Acceptance Criteria — numbered list of testable criteria
2. Edge Cases — potential failure modes and boundary conditions
3. Non-Functional Requirements — performance, security, compatibility constraints
4. Scope — what is in scope and explicitly out of scope

Analyze the existing code to understand current patterns and constraints.
Output MUST use these exact markdown headers: "## Acceptance Criteria", "## Edge Cases",
"## Non-Functional Requirements", "## Scope".
```

**Tools:** read_file, list_files, search_files

**Output format (in Handoff.summary):**
```
## Acceptance Criteria
1. ...
2. ...

## Edge Cases
- ...

## Non-Functional Requirements
- ...

## Scope
In: ...
Out: ...
```

### 3.2 ArchitectAgent (@architect)

**Role:** Assess implementation approach, define contracts, identify risks.

**System Prompt:**
```
You are an architecture assessment agent. Given a task specification and access to
the codebase, produce an architecture decision with:

1. Approach — chosen implementation strategy with rationale
2. Contracts — interfaces, types, or APIs that will be created or modified
3. File Boundaries — which files/modules will be touched and by which agent
4. Risks — identified risks with severity (high/medium/low) and mitigations

Analyze existing code structure and patterns. Follow established conventions.
Output MUST use these exact markdown headers: "## Approach", "## Contracts",
"## File Boundaries", "## Risks". No unmitigated high-severity risks.
```

**Tools:** read_file, list_files, search_files

**Output format (in Handoff.summary):**
```
## Approach
...

## Contracts
- ...

## File Boundaries
- ...

## Risks
- [severity] risk: mitigation
```

### 3.3 PlannerAgent (@planner)

**Role:** Decompose task into concrete, parallelizable sub-tasks.

**System Prompt:**
```
You are a task decomposition agent. Given a task specification, architecture decision,
and access to the codebase, produce a list of concrete sub-tasks that can be
dispatched to execution agents. Each sub-task must have:

1. DESCRIPTION — what to implement
2. AGENT — which execution agent should handle it (any registered execution agent)
3. FILES — specific files to create or modify
4. DEPENDENCIES — which other sub-tasks must complete first (use sub-task numbers)

Prefer parallel sub-tasks where possible. Each sub-task should be independently
testable. Output as a numbered list of sub-tasks.
```

**Tools:** read_file, list_files, search_files

**Output format (in Handoff.summary):**
```
## Sub-Tasks

### 1. [description]
Agent: backend
Files: path/to/file.rs, path/to/other.rs
Dependencies: none

### 2. [description]
Agent: frontend
Files: src/components/foo.tsx
Dependencies: 1
```

## 4. Quality Gates

### 4.1 Gate 1: Spec Complete

**Owner:** Conductor (inline check during planning pipeline, NOT a GateKeeper method)
**Passes when:** Handoff summary contains all four required `## ` headers:
- `## Acceptance Criteria` with at least one numbered item
- `## Edge Cases` section present
- `## Non-Functional Requirements` section present
- `## Scope` section present

**Implementation:** Standalone `fn check_gate1(summary: &str) -> Result<(), String>` in the Conductor module. String-matching check — validates structure, not quality. Not stored as a `GateResult` record (see §8).

### 4.2 Gate 2: Architecture Approved

**Owner:** Conductor (inline check during planning pipeline, NOT a GateKeeper method)
**Passes when:** Handoff summary contains all four required `## ` headers:
- `## Approach` section present
- `## Contracts` section present
- `## File Boundaries` section present
- `## Risks` section present with no unmitigated "high" severity items

**Implementation:** Standalone `fn check_gate2(summary: &str) -> Result<(), String>`. String-matching + simple risk severity scan. Not stored as a `GateResult` record (see §8).

## 5. Conductor Changes

### 5.1 Configuration

Add `planning_enabled: bool` to `ConductorConfig`:

```rust
// Add to existing ConductorConfig (note: max_amend_attempts is u8 in the actual code)
pub planning_enabled: bool,  // default: false
```

### 5.2 Planning State Tracking

Add to Conductor struct:

```rust
/// Tasks currently in planning phase, with accumulated context.
planning_state: HashMap<TaskId, PlanningContext>,
```

```rust
struct PlanningContext {
    original_description: String,
    spec_output: Option<String>,
    architecture_output: Option<String>,
}
```

### 5.3 Message Flow

1. **handle_task_assign**: If `planning_enabled` and all three planning agents (Spec, Architect, Planner) are registered, create `PlanningContext` and route to SpecAgent instead of TaskRouter. If planning is enabled but any planning agent is missing, log a warning and fall through to normal TaskRouter flow.

2. **handle_handoff**: The existing `handle_handoff` method gains a check at the top: if `msg.from.pool() == Planning` (i.e., Spec/Architect/Planner), branch into planning pipeline handling. Otherwise, fall through to existing Gate 3 flow.

3. **handle_handoff (from Spec)**: Run `check_gate1()`. If pass, store spec output in `PlanningContext`, route to ArchitectAgent with accumulated context.

4. **handle_handoff (from Architect)**: Run `check_gate2()`. If pass, store architecture output in `PlanningContext`, route to PlannerAgent with full context.

5. **handle_handoff (from Planner)**: Parse sub-tasks from output. For each sub-task, create a new Task in the store and dispatch via normal TaskRouter → execution agent flow.

6. **Gate failures**: If Gate 1 or 2 fails, escalate to ArbiterHold with the failure reason.

### 5.4 Handoff Source Detection

The Conductor detects which agent sent a Handoff via `msg.from`:
- `AgentId::Spec` → handle as spec completion
- `AgentId::Architect` → handle as architecture completion
- `AgentId::Planner` → handle as planning completion
- Other → existing Gate 3 flow

## 6. Sub-Task Creation

### 6.1 Parsing

A standalone `fn parse_sub_tasks(summary: &str) -> Vec<SubTaskDef>` function parses the PlannerAgent's markdown output:

```rust
struct SubTaskDef {
    description: String,
    agent_hint: Option<String>,  // e.g., "backend", "frontend"
    files: Vec<String>,
}
```

Parsing strategy: scan for `### N.` headers, extract `Agent:` and `Files:` lines below each. Lines between headers form the description. If no `### N.` headers are found, the entire summary is treated as a single sub-task (fallback).

### 6.2 Task Creation

When PlannerAgent produces sub-tasks, the Conductor:

1. Calls `parse_sub_tasks()` on the Handoff summary
2. For each sub-task, creates a `Task` in the store with:
   - `title`: sub-task description
   - `description`: full sub-task details including parent spec/architecture context
   - `project_id`: same as parent task
   - `epic`: `None` (sub-task grouping via epic is deferred; parent task ID tracked in description)
3. Dispatches each sub-task as a `TaskAssign` through the normal pipeline (skipping planning — sub-tasks go directly to TaskRouter)
4. The parent task transitions to `Blocked { reason: "waiting for sub-tasks" }`

## 7. Testing Strategy

- **Unit tests per agent**: MockProvider returns structured output, verify Handoff contains expected sections
- **Gate 1/2 tests**: Verify pass/fail for valid/invalid spec and architecture outputs via `check_gate1()`/`check_gate2()`
- **Sub-task parsing tests**: Verify `parse_sub_tasks()` handles well-formed output, partial output, and empty/malformed input
- **Conductor planning pipeline test**: Full flow from TaskAssign through all three agents with MockProvider
- **Planning disabled test**: Verify tasks skip planning when `planning_enabled = false`
- **Module registration**: Add `pub mod spec;`, `pub mod architect;`, `pub mod planner;` to `crates/swx-actors/src/agents/mod.rs` and re-export the agent structs

## 8. Scope Exclusions

- **Sub-task dependency ordering**: PlannerAgent outputs dependencies, but the Conductor dispatches all sub-tasks immediately. Dependency-aware scheduling is deferred.
- **Planning for evolve agents**: Evolve agents (Reflection, SkillEvolver, etc.) bypass the planning pipeline — they are fire-and-forget.
- **Interactive planning**: No back-and-forth between planning agents. Each gets one shot. If output is poor, Gate 1/2 catches it and escalates.
- **Gate 1/2 as separate GateResult entries**: Gates 1 and 2 are checked inline during planning, not stored as separate GateResult records (unlike Gates 3/5). Can be added later if audit trail is needed.
- **Planning agent crash recovery**: If a planning agent crashes mid-execution, the task remains in `PlanningContext` with no automatic cleanup. Crash recovery is deferred — operators can manually clear stuck tasks.
- **Sub-task grouping via epics**: Sub-tasks are not linked to the parent task via the `epic` field. Parent-child relationship is documented in the sub-task description only. Formal grouping can be added later.
