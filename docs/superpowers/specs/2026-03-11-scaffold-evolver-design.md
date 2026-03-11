# ScaffoldEvolver Design Spec

> **Sub-project 3 of 5** for the Self-Improvement Engine (PRD §5).
> Dependency order: ~~ReflectionAgent~~ → ~~SkillEvolver~~ → **ScaffoldEvolver** → MemoryConsolidator enhancement → Solution Tree

## Goal

Implement the ScaffoldEvolver actor that analyzes episodic memories for systemic failure patterns and proposes edits to agent system prompts, tool definitions, context assembly rules, and workflow configurations. While SkillEvolver fixes individual skill files, ScaffoldEvolver makes broader architectural improvements to the swarm's operating procedures.

## Architecture

The ScaffoldEvolver is an actor in the `evolve/` module. It is triggered by the Conductor after a configurable number of tasks complete (reusing the same periodic trigger as SkillEvolver, but offset). It:

1. Queries episodic memories for systemic failure patterns (failures NOT associated with specific skills, or recurring across multiple skills/agents)
2. Classifies which scaffold component to modify (prompt, tool, workflow, spec)
3. Uses the LLM to analyze patterns and propose a delta edit
4. Applies the edit (with backup) if AutoApply tier, otherwise stores as Proposed
5. Logs an `Evolution` record using the existing evolutions storage

The ScaffoldEvolver uses the `evolve-scaffold` sandbox profile, which restricts writes to `~/.swx/` config files only.

## Scaffold Targets

The ScaffoldEvolver can modify these targets, stored as files in `~/.swx/scaffolds/` or `{project}/.swx/scaffolds/`:

| Target | File Pattern | EvolutionKind | Description |
|--------|-------------|---------------|-------------|
| Agent prompts | `prompts/{agent_id}.md` | PromptEdit | System prompt additions/modifications |
| Tool definitions | `tools/{tool_name}.toml` | ToolAdd | New tool configs or description changes |
| Context rules | `context_rules.toml` | WorkflowChange | Rules for what context gets injected |
| Workflow config | `workflow.toml` | WorkflowChange | Task routing rules, gate conditions |
| Spec amendments | `spec_amendments.md` | SpecChange | Proposed changes to agents.md |

Note: The ScaffoldEvolver does NOT directly modify `agents.md` or Rust source code. It produces configuration files that the swarm reads at runtime. Spec amendments are proposals only — they require arbiter approval and manual integration.

## Components

### 1. ScaffoldEvolver Actor

**Location:** `crates/swx-actors/src/evolve/scaffold_evolver.rs`

```rust
pub struct ScaffoldEvolver {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    scaffolds_path: PathBuf,
    config: EvolutionConfig,
}
```

**Actor::handle() flow:**

1. Extract `ScaffoldEvolveRequest` payload
2. Query episodic memories: `episodic.unconsolidated()` filtered for failures where `skills_invoked` is empty (non-skill failures) OR failures that span multiple agents (systemic)
3. Group failures by pattern type:
   - Same error across multiple agents → prompt/context issue
   - Tool-related failures (no matching tool) → tool definition gap
   - Routing failures → workflow config issue
   - Repeated gate failures with similar causes → spec/gate issue
4. For each pattern group with >= 3 failures:
   a. Determine the target scaffold type
   b. Load existing scaffold config (if any) from `scaffolds_path`
   c. Call LLM with failure context and current scaffold
   d. Parse response to get proposed edit
   e. Classify safety tier
   f. If AutoApply: write scaffold file with backup
   g. Store Evolution record
5. Return `ScaffoldEvolveComplete` with counts

### 2. ScaffoldEvolver Message Types (swx-core)

Add to `MessageKind` and `MessagePayload`:

```rust
// MessageKind
ScaffoldEvolveRequest,
ScaffoldEvolveComplete,

// MessagePayload
ScaffoldEvolveRequest {
    trigger: String,
    project_id: String,
},
ScaffoldEvolveComplete {
    evolutions_proposed: u32,
    evolutions_applied: u32,
},
```

### 3. Conductor Integration

The Conductor already has a `tasks_since_evolution` counter for SkillEvolver. ScaffoldEvolver piggybacks on the same counter but triggers at a higher interval (default: every 20 tasks, configurable via `scaffold_evolution_interval` in EvolutionConfig). This ensures ScaffoldEvolver runs less frequently than SkillEvolver since it addresses systemic rather than skill-specific issues.

Add to `EvolutionConfig`:
```rust
pub scaffold_evolution_interval: u32,  // default: 20
```

After the SkillEvolver trigger check in `advance_through_gate5`, add a separate counter/check for ScaffoldEvolver.

### 4. Pattern Classification

The ScaffoldEvolver uses a heuristic to classify failure patterns before sending to the LLM:

```rust
fn classify_pattern(episodes: &[&EpisodicMemory]) -> ScaffoldTarget {
    let unique_agents: HashSet<_> = episodes.iter().map(|e| &e.agent_id).collect();
    let has_skills = episodes.iter().any(|e| !e.skills_invoked.is_empty());

    if unique_agents.len() >= 2 && !has_skills {
        // Same failure across agents without skill involvement → prompt/context
        ScaffoldTarget::Prompt
    } else if episodes.iter().any(|e| e.what_failed.iter().any(|f| f.contains("tool"))) {
        ScaffoldTarget::Tool
    } else if episodes.iter().any(|e| matches!(&e.outcome, Outcome::Fail { stage, .. } if stage == "gate3" || stage == "gate5")) {
        ScaffoldTarget::Workflow
    } else {
        ScaffoldTarget::Prompt // default to prompt improvement
    }
}
```

### 5. LLM Prompt

```
You are the Scaffold Evolver in a multi-agent software engineering swarm.
You modify the swarm's operating infrastructure: agent prompts, tool
definitions, context rules, and workflow configurations.

Systemic failure pattern detected across the swarm. Analyze the episodes
and propose a minimal scaffold modification.

Target type: {target_type}
Current scaffold config (if any):
{current_config}

Failure episodes:
{episodes}

Rules:
- Propose a MINIMAL change
- For prompts: add a specific instruction, not generic advice
- For tools: define a concrete tool with name, description, and command
- For workflows: specify the routing rule or gate condition change
- Output JSON only:
{
  "analysis": "brief analysis of the systemic pattern",
  "target_type": "prompt|tool|workflow|spec",
  "target_id": "identifier for the target (agent_id, tool_name, etc.)",
  "proposed_edit": {
    "action": "create|replace|append",
    "content": "the new or modified content"
  },
  "safety_tier": "auto_apply|propose_test|arbiter_approval",
  "reason": "why this change will prevent the systemic failure"
}
```

**Safety tier classification for scaffold edits:**
- **AutoApply**: Prompt additions, context rule changes (non-breaking)
- **ProposeTest**: New tool definitions, workflow routing changes
- **ArbiterApproval**: Spec amendments, gate condition changes, new agent role proposals

## Data Flow

```
N tasks complete (interval: scaffold_evolution_interval)
       │
       ▼
  Conductor ──→ ScaffoldEvolveRequest ──→ ScaffoldEvolver
                                              │
                                       Query EpisodicStore
                                       (systemic failures: non-skill,
                                        multi-agent, recurring)
                                              │
                                       Classify pattern type
                                       (prompt/tool/workflow/spec)
                                              │
                                       For each: LLM analysis
                                              │
                                       Propose scaffold edit
                                              │
                                 ┌────────────┼────────────┐
                                 │            │            │
                             AutoApply   ProposeTest   ArbiterApproval
                                 │            │            │
                            Write file    Store as     Store as
                            + log evo     Proposed     Proposed
                                 │            │            │
                                 └────────────┼────────────┘
                                              │
                                       ScaffoldEvolveComplete
```

## Dependencies

- **swx-core**: EvolutionKind (PromptEdit, ToolAdd, WorkflowChange, SpecChange already exist), message types, EvolutionConfig
- **swx-store**: Evolution CRUD (already exists from SkillEvolver)
- **swx-memory**: EpisodicStore (failure queries)
- **swx-llm**: LlmGateway for analysis
- **swx-actors**: Actor trait, evolve module

No new crate dependencies needed — all infrastructure from SkillEvolver is reused.

## Testing Strategy

### Unit Tests
1. **Pattern classification**: Test heuristic with various episode combinations
2. **LLM response parsing**: Valid JSON, malformed, missing fields
3. **Scaffold file writing**: Create, replace, append actions
4. **Safety tier classification**: Prompt → AutoApply, tool → ProposeTest, spec → ArbiterApproval

### Integration Tests
5. **No systemic failures**: Returns 0 evolutions (no-op)
6. **Ignores non-scaffold messages**: Returns empty vec
7. **Full evolution flow**: MockProvider LLM → ScaffoldEvolver → Evolution stored, scaffold file created
8. **AutoApply vs Proposed**: Verify tier-based behavior

### Error Tests
9. **LLM failure**: Non-fatal, no evolution stored
10. **Scaffold path not writable**: Error logged, evolution not applied

## Non-Goals (deferred)

- Running proposed scaffold changes against the last 3 failing test cases (requires task replay)
- `swx evolve approve` CLI command (requires CLI extensions)
- Direct agents.md editing (too risky for automated modification)
- A/B testing of scaffold changes
- Scaffold version history with rollback UI

## File Changes Summary

| Action | File |
|--------|------|
| Modify | `crates/swx-core/src/message.rs` (add ScaffoldEvolveRequest/Complete) |
| Modify | `crates/swx-core/src/config.rs` (add scaffold_evolution_interval) |
| Create | `crates/swx-actors/src/evolve/scaffold_evolver.rs` |
| Modify | `crates/swx-actors/src/evolve/mod.rs` (add scaffold_evolver) |
| Modify | `crates/swx-actors/src/conductor.rs` (scaffold trigger) |
| Create | `crates/swx-actors/tests/scaffold_evolver_test.rs` |
| Modify | `CLAUDE.md` (update architecture) |
