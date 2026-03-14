# Wire Skill Invocation and Evolution Reachability

## Problem

Skills are architecturally defined (SkillRegistry loads them, MemoryContext includes them, GateKeeper has invocation methods) but never reach agents or feed into evolution:

1. `format_memory_context()` formats episodes and patterns but **skips the `skills` field** — agents never see available skills
2. No activation mechanism exists — agents cannot load a skill's full body (Stage 2) during their LLM tool-use loop
3. `skills_invoked` on `EpisodicMemory` is always empty — SkillEvolver filters out all episodes and never proposes improvements
4. Evolution interval defaults (10/20/5) are already configurable via `EvolutionConfig` serde defaults and `ProjectFile.evolution`, but no `.swx/project.toml` documents these knobs, and skip decisions are silent

## Solution

Wire the existing skill infrastructure end-to-end through four changes:

1. **Skill visibility** — render Stage 1 skill metadata into agent context
2. **Auto-injection** — trigger-match changed files and pre-load skill bodies for amend cycles
3. **Manual activation tool** — let agents request any skill during execution
4. **Evolution reachability** — feed `skills_invoked` into reflection, add config documentation, add skip logging

## Acceptance Criteria

1. MUST: `format_memory_context()` renders an "Available Skills" section with name, description, and trigger for each skill in `MemoryContext.skills`
2. MUST: A new `activate_skill` tool exists in the tool registry that loads a skill's full SKILL.md body + references and returns them as text
3. MUST: `activate_skill` records the skill ID in the task's `skills_invoked` tracking
4. MUST: At amend dispatch (both Gate 3 failure and reviewer feedback paths), conductor runs `detect_triggers()` on changed files from handoff artifacts and auto-injects matching skill bodies into agent context
5. MUST: Auto-injected skill IDs are recorded in the task's skill tracking
6. MUST: `skills_invoked` (both auto and manual) is passed to `ReflectionAgent` via the reflection request payload
7. MUST: Evolution skip decisions are logged (`debug!` for counter progress, `warn!` for unregistered agent)
8. MUST: `.swx/project.toml` has a commented `[evolution]` section documenting the three interval knobs
9. SHOULD: `activate_skill` works in all sandbox profiles (read-only — it only loads text)
10. SHOULD: Existing tests continue to pass with no regressions

## Data Design

### Task-Level Skill Tracking

Add `task_skills_invoked: HashMap<TaskId, Vec<String>>` to the Conductor struct, parallel to the existing `task_tools_used: HashMap<TaskId, Vec<String>>`. Populated from two sources:

1. **Auto-injection**: conductor appends skill IDs when trigger-matching at amend dispatch
2. **Manual activation**: `activate_skill` tool appends to a shared `Arc<Mutex<Vec<String>>>` per task; the AgentRunner collects this into `AgentRunResult.skills_invoked` after execution, and the conductor merges it into `task_skills_invoked` when processing the Handoff

No new database tables. Skills invoked are persisted via the `EpisodicMemory.skills_invoked` field which already exists in the episodic store schema.

### AgentRunResult Extension

Add a `skills_invoked: Vec<String>` field to `AgentRunResult` (in `crates/swx-actors/src/tools/mod.rs:135-143`). The AgentRunner populates this by draining the shared `Arc<Mutex<Vec<String>>>` after the LLM loop completes.

## API Contracts

### New Tool: `activate_skill`

New file: `crates/swx-actors/src/tools/activate_skill.rs`

Registered in both `build_execution_tools()` and `build_execution_tools_with_queries()` (in `crates/swx-actors/src/tools/mod.rs:146-176`). These factory functions gain a new `skill_registry: Arc<SkillRegistry>` parameter plus a `skills_tracker: Arc<Mutex<Vec<String>>>` parameter.

```rust
pub struct ActivateSkillTool {
    registry: Arc<SkillRegistry>,
    skills_tracker: Arc<Mutex<Vec<String>>>,
}

#[async_trait]
impl Tool for ActivateSkillTool {
    fn name(&self) -> &str { "activate_skill" }

    fn description(&self) -> &str {
        "Load a skill's full instructions and references by name. \
         Returns the SKILL.md body and any reference documents."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        json!({
            "type": "object",
            "properties": {
                "skill_name": {
                    "type": "string",
                    "description": "Name of the skill to activate (from the Available Skills list)"
                }
            },
            "required": ["skill_name"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let skill_name = params.get("skill_name")
            .and_then(|v| v.as_str())
            .ok_or("missing skill_name parameter")?;

        // Stage 2: load full body
        let body = self.registry.load_body(skill_name)
            .map_err(|_| format!(
                "skill '{}' not found. Available: {}",
                skill_name,
                self.registry.all().iter().map(|s| s.name.as_str()).collect::<Vec<_>>().join(", ")
            ))?;

        // Stage 3: load references
        let refs = self.registry.load_references(skill_name).unwrap_or_default();

        // Track activation
        self.skills_tracker.lock().unwrap().push(skill_name.to_string());

        let mut result = body;
        for (name, content) in &refs {
            result.push_str(&format!("\n\n--- Reference: {} ---\n{}", name, content));
        }
        Ok(result)
    }
}
```

### Modified Function: `format_memory_context()`

Location: `crates/swx-actors/src/evolve/reflection.rs`

Currently formats episodes and patterns. Add a third section after patterns:

```rust
if !ctx.skills.is_empty() {
    result.push_str("\n## Available Skills\n");
    result.push_str("Use activate_skill(\"name\") to load full instructions.\n\n");
    for skill in &ctx.skills {
        result.push_str(&format!(
            "- **{}** — {}{}\n",
            skill.name,
            skill.description,
            skill.trigger.as_deref()
                .map(|t| format!(" [trigger: {}]", t))
                .unwrap_or_default()
        ));
    }
}
```

### Modified Flow: Conductor Amend Dispatch

Location: `crates/swx-actors/src/conductor.rs`, in both the Gate 3 failure amend path (~line 855-937) and the reviewer feedback amend path (`handle_amend` ~line 1645-1695).

Before re-dispatching to the agent:

1. Extract file paths from `task.outputs` artifacts: `task.outputs.iter().map(|a| a.path.clone()).collect::<Vec<_>>()`
2. Call `swx_core::skill::detect_triggers(&file_paths)` to get `Vec<SkillTrigger>`
3. For each trigger, get the default skill ID via `trigger.default_skill_id()` (e.g., `SkillTrigger::CodeChanged` → `"code-change-verification"`)
4. Look up skill metadata via `self.memory.as_ref().unwrap().skills().get(skill_id)`
5. For each found skill, load body via `self.memory.as_ref().unwrap().skills().load_body(skill_id)`
6. Append loaded bodies to the context builder as a `## Skill: {name}` section
7. Record skill IDs in `self.task_skills_invoked`

Note: Uses `default_skill_id()` → `get()` rather than `for_trigger()` to avoid needing enum-to-string conversion. This is a direct ID lookup. If multiple skills share a trigger, add an `as_str()` method to `SkillTrigger` in a future iteration and use `for_trigger()` instead.

Note: The Conductor accesses SkillRegistry through `self.memory: Option<MemoryStore>` via `memory.skills()`, not a direct field.

### Modified Flow: Reflection Request

Location: `crates/swx-actors/src/conductor.rs`, `send_reflection_request()`

Populate `skills_invoked` field from `self.task_skills_invoked.get(&task_id).cloned().unwrap_or_default()` instead of the current hardcoded `vec![]`.

### Modified Struct: `Handoff`

Location: `crates/swx-core/src/message.rs`, `Handoff` struct (~line 239-253)

Add `skills_invoked: Vec<String>` field with `#[serde(default)]` for backward compatibility. The `build_handoff()` function in `crates/swx-actors/src/tools/mod.rs:188-205` populates this from `AgentRunResult.skills_invoked`.

### Modified Flow: Handoff Processing

Location: `crates/swx-actors/src/conductor.rs`, `handle_handoff()`

After extracting `tools_used` from the Handoff payload, also merge `skills_invoked` from the Handoff into `self.task_skills_invoked`.

### Evolution Skip Logging

Location: `crates/swx-actors/src/conductor.rs`

In `post_merge_actions()` (~line 1487-1505), add logging at the counter increment:

```rust
self.tasks_since_evolution += 1;
debug!(
    counter = self.tasks_since_evolution,
    threshold = self.evolution_config.evolution_interval,
    "skill evolution: {}/{} tasks since last run",
    self.tasks_since_evolution, self.evolution_config.evolution_interval
);
```

In `send_skill_evolve_request()` (~line 2068), log when agent is missing:

```rust
if !self.agents.contains_key(&AgentId::SkillEvolver) {
    warn!("SkillEvolver not registered — skipping skill evolution request");
    return;
}
```

Same pattern for `send_scaffold_evolve_request()` and `send_consolidate_request()`.

## Edge Cases

- **No skills loaded** (empty `.agents/skills/`): `format_memory_context()` skips the section (empty check), `activate_skill` returns error listing no names, auto-injection finds no matches. All graceful.
- **Skill not found by name**: `activate_skill` returns a clear error listing available skill names.
- **SkillRegistry access**: Tool receives `Arc<SkillRegistry>` at construction. Conductor accesses via `self.memory.as_ref().unwrap().skills()`.
- **MemoryStore not configured**: If `self.memory` is `None`, skip auto-injection and skill tracking (same guard pattern used elsewhere in conductor).
- **Concurrent skill activation**: `Arc<Mutex<Vec<String>>>` for tracking is per-task execution, no contention across tasks.
- **Amend cycle with no artifacts**: Skip auto-injection (no changed files to match triggers against).
- **Both amend paths**: Gate 3 failure (~line 855) and reviewer feedback (~line 1695) both need auto-injection wiring.

## Non-Functional Requirements

- No performance impact on tasks with no skills (empty check + skip)
- `activate_skill` is read-only — no file writes, no command execution
- Stage 1 rendering adds minimal tokens (~10 words per skill, typical repo has 5-10 skills)

## Scope

**In scope:**
- Render skills in `format_memory_context()`
- New `activate_skill` tool + module
- Register in `build_execution_tools()` and `build_execution_tools_with_queries()`
- Add `skills_invoked` to `AgentRunResult` and `Handoff` struct
- Update `build_handoff()` to propagate skills
- Auto-injection at both amend dispatch paths
- `task_skills_invoked` tracking on Conductor
- `skills_invoked` fed to reflection
- Evolution skip logging in `post_merge_actions()` and all `send_*_evolve_request()` methods
- `.swx/project.toml` commented `[evolution]` section

**Out of scope:**
- GateKeeper script enforcement (existing code, works independently)
- New skill authoring/creation
- SkillEvolver logic changes (it already handles non-empty `skills_invoked` correctly)
- Dashboard/CLI skill visibility (already implemented)
- Changing evolution interval defaults (user tunes via project.toml)
