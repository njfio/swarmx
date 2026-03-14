# Skill Wiring and Evolution Reachability Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the existing skill infrastructure end-to-end so agents see skills, can activate them, and evolution has data to work with.

**Architecture:** Four layers of changes: (1) render skills in agent context via `format_memory_context()`, (2) new `activate_skill` tool for manual activation, (3) auto-inject triggered skill bodies at amend dispatch, (4) plumb `skills_invoked` through Handoff→Conductor→Reflection and add evolution logging.

**Tech Stack:** Rust, async-trait, serde, tokio

**Spec:** `docs/superpowers/specs/2026-03-14-skill-wiring-and-evolution-design.md`

---

## Chunk 1: Skill Visibility and Activation Tool

### Task 1: Render skills in `format_memory_context()`

**Files:**
- Modify: `crates/swx-actors/src/evolve/reflection.rs:424-463`

- [ ] **Step 1: Write the failing test**

In `crates/swx-actors/src/evolve/reflection.rs`, add to the existing `tests` module at the bottom of the file:

```rust
#[test]
fn format_memory_context_includes_skills() {
    use swx_memory::skills::SkillMeta;
    use std::path::PathBuf;

    let ctx = swx_memory::MemoryContext {
        episodes: vec![],
        patterns: vec![],
        skills: vec![
            SkillMeta {
                id: "code-change-verification".into(),
                name: "code-change-verification".into(),
                description: "Run format/lint/typecheck/test after code changes".into(),
                owner: "tester".into(),
                trigger: Some("code_changed".into()),
                version: 1,
                path: PathBuf::from("/fake/SKILL.md"),
                references: vec![],
                scripts: vec![],
                success_rate: None,
                invocation_count: 0,
            },
            SkillMeta {
                id: "implementation-strategy".into(),
                name: "implementation-strategy".into(),
                description: "Assess compatibility before editing runtime code".into(),
                owner: "architect".into(),
                trigger: Some("api_changed".into()),
                version: 1,
                path: PathBuf::from("/fake/SKILL.md"),
                references: vec![],
                scripts: vec![],
                success_rate: None,
                invocation_count: 0,
            },
        ],
    };

    let result = format_memory_context(&ctx);
    assert!(result.contains("## Available Skills"), "should have skills header");
    assert!(result.contains("code-change-verification"), "should list skill name");
    assert!(result.contains("[trigger: code_changed]"), "should show trigger");
    assert!(result.contains("activate_skill"), "should mention activation tool");
}

#[test]
fn format_memory_context_skips_empty_skills() {
    let ctx = swx_memory::MemoryContext {
        episodes: vec![],
        patterns: vec![],
        skills: vec![],
    };
    let result = format_memory_context(&ctx);
    assert!(!result.contains("Available Skills"));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-actors format_memory_context_includes_skills`
Expected: FAIL — the test asserts skills header exists but `format_memory_context()` doesn't render skills yet.

- [ ] **Step 3: Implement the skills rendering**

In `crates/swx-actors/src/evolve/reflection.rs`, in the `format_memory_context()` function (line 424), add after the patterns block (after line 460, before the final `parts.join("\n")`):

```rust
    if !context.skills.is_empty() {
        let mut section = String::from("## Available Skills\nUse activate_skill(\"name\") to load full instructions.\n\n");
        for skill in &context.skills {
            let trigger_info = skill.trigger.as_deref()
                .map(|t| format!(" [trigger: {}]", t))
                .unwrap_or_default();
            section.push_str(&format!(
                "- **{}** — {}{}\n",
                skill.name, skill.description, trigger_info
            ));
        }
        parts.push(section);
    }
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-actors format_memory_context`
Expected: PASS — both new tests and any existing tests.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/evolve/reflection.rs
git commit -m "feat(actors): render available skills in agent memory context"
```

---

### Task 2: Add `skills_invoked` to `AgentRunResult` and `Handoff`

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs:135-143` (AgentRunResult)
- Modify: `crates/swx-actors/src/tools/mod.rs:188-205` (build_handoff)
- Modify: `crates/swx-core/src/message.rs:238-253` (Handoff struct)

- [ ] **Step 1: Add `skills_invoked` to `Handoff` struct**

In `crates/swx-core/src/message.rs`, add to the `Handoff` struct after the `tools_used` field (line 252):

```rust
    /// Skill names activated during the agent run.
    #[serde(default)]
    pub skills_invoked: Vec<String>,
```

- [ ] **Step 2: Add `skills_invoked` to `AgentRunResult`**

In `crates/swx-actors/src/tools/mod.rs`, add to `AgentRunResult` struct after line 142 (`tools_used`):

```rust
    /// Skill names activated via activate_skill tool during execution.
    pub skills_invoked: Vec<String>,
```

- [ ] **Step 3: Update `build_handoff` to propagate `skills_invoked`**

In `crates/swx-actors/src/tools/mod.rs`, in `build_handoff()` (line 194-203), add `skills_invoked` to the `Handoff` construction after `tools_used: result.tools_used,`:

```rust
            skills_invoked: result.skills_invoked,
```

- [ ] **Step 4: Update `AgentRunResult` construction in runner**

In `crates/swx-actors/src/tools/runner.rs`, at line 540-547 where `AgentRunResult` is constructed, add `skills_invoked: vec![]` (we'll wire the tracker in Task 3):

```rust
        AgentRunResult {
            summary: last_text,
            artifacts,
            iterations,
            total_input_tokens: total_input,
            total_output_tokens: total_output,
            tools_used: tools_used_set.into_iter().collect(),
            skills_invoked: vec![],
        }
```

Also update the early-return `AgentRunResult` at line ~365 (search for the other `AgentRunResult` construction in the same file) with `skills_invoked: vec![]`.

- [ ] **Step 5: Fix any test compilation**

The `build_handoff` test in `crates/swx-actors/src/tools/mod.rs:280` constructs an `AgentRunResult` — add `skills_invoked: vec![]` to it. Same for any other test that constructs `AgentRunResult` or `Handoff` directly.

Run: `cargo test -p swx-actors -p swx-core`
Expected: PASS — all existing tests compile and pass.

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/message.rs crates/swx-actors/src/tools/mod.rs crates/swx-actors/src/tools/runner.rs
git commit -m "feat(core): add skills_invoked to Handoff and AgentRunResult"
```

---

### Task 3: Create `activate_skill` tool

**Files:**
- Create: `crates/swx-actors/src/tools/activate_skill.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (register module and tool)

- [ ] **Step 1: Write the test**

Create `crates/swx-actors/src/tools/activate_skill.rs` with the full implementation and inline test:

```rust
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use swx_memory::skills::SkillRegistry;

use super::Tool;

/// Tool that lets agents load a skill's full SKILL.md body and references.
/// Stage 2 + Stage 3 activation per PRD §14.1.
pub struct ActivateSkillTool {
    registry: Arc<SkillRegistry>,
    /// Shared tracker for skill activations — drained by AgentRunner after execution.
    pub skills_tracker: Arc<Mutex<Vec<String>>>,
}

impl ActivateSkillTool {
    pub fn new(registry: Arc<SkillRegistry>, skills_tracker: Arc<Mutex<Vec<String>>>) -> Self {
        Self { registry, skills_tracker }
    }
}

#[async_trait]
impl Tool for ActivateSkillTool {
    fn name(&self) -> &str {
        "activate_skill"
    }

    fn description(&self) -> &str {
        "Load a skill's full instructions and references by name. Returns the SKILL.md body and any reference documents. Use this when you see a relevant skill in your Available Skills list."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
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
            .ok_or_else(|| "missing required parameter: skill_name".to_string())?;

        // Stage 2: load full SKILL.md body
        let body = self.registry.load_body(skill_name).map_err(|_| {
            let available: Vec<&str> = self.registry.all()
                .iter()
                .map(|s| s.name.as_str())
                .collect();
            format!(
                "skill '{}' not found. Available skills: {}",
                skill_name,
                if available.is_empty() { "(none loaded)".to_string() } else { available.join(", ") }
            )
        })?;

        // Stage 3: load references
        let refs = self.registry.load_references(skill_name).unwrap_or_default();

        // Track this activation
        if let Ok(mut tracker) = self.skills_tracker.lock() {
            tracker.push(skill_name.to_string());
        }

        let mut result = format!("# Skill: {}\n\n{}", skill_name, body);
        for (name, content) in &refs {
            result.push_str(&format!("\n\n--- Reference: {} ---\n{}", name, content));
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use tempfile::TempDir;
    use std::fs;

    fn setup_skill_dir() -> (TempDir, SkillRegistry) {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("test-skill");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(skill_dir.join("SKILL.md"), "---\nname: test-skill\ndescription: A test skill\nowner: any\ntrigger: code_changed\n---\n\n## Instructions\n\nDo the thing.\n").unwrap();

        let refs_dir = skill_dir.join("references");
        fs::create_dir_all(&refs_dir).unwrap();
        fs::write(refs_dir.join("guide.md"), "Reference content here").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        (dir, registry)
    }

    #[tokio::test]
    async fn activate_existing_skill() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker.clone());

        let result = tool.execute(serde_json::json!({"skill_name": "test-skill"})).await;
        assert!(result.is_ok());
        let text = result.unwrap();
        assert!(text.contains("# Skill: test-skill"));
        assert!(text.contains("Do the thing."));
        assert!(text.contains("Reference: guide.md"));

        // Verify tracking
        let tracked = tracker.lock().unwrap();
        assert_eq!(tracked.len(), 1);
        assert_eq!(tracked[0], "test-skill");
    }

    #[tokio::test]
    async fn activate_nonexistent_skill() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker.clone());

        let result = tool.execute(serde_json::json!({"skill_name": "nope"})).await;
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(err.contains("not found"));
        assert!(err.contains("test-skill")); // lists available skills
    }

    #[tokio::test]
    async fn activate_missing_param() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker);

        let result = tool.execute(serde_json::json!({})).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("missing required parameter"));
    }
}
```

- [ ] **Step 2: Register the module**

In `crates/swx-actors/src/tools/mod.rs`, add after line 18 (`pub mod query_peer;`):

```rust
pub mod activate_skill;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-actors activate_skill`
Expected: PASS — all 3 tests pass (existing skill, nonexistent skill, missing param).

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/tools/activate_skill.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add activate_skill tool for agent skill activation"
```

---

### Task 4: Register `activate_skill` in tool factories and wire runner tracking

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs:146-185` (build_execution_tools, build_execution_tools_with_queries, build_planning_tools)
- Modify: `crates/swx-actors/src/tools/runner.rs:259,540-547`

- [ ] **Step 1: Update `build_execution_tools` signature and registration**

In `crates/swx-actors/src/tools/mod.rs`, change `build_execution_tools` (line 146) to accept the new parameters and return the skills tracker:

```rust
/// Create a ToolRegistry with all execution tools bound to the given sandbox.
/// Returns (registry, skills_tracker) — caller passes tracker to AgentRunner.
pub fn build_execution_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(write_file::WriteFileTool::new(sandbox.clone())));
    registry.register(Arc::new(edit_file::EditFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(command::RunCommandTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitStatusTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitDiffTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitCommitTool::new(sandbox)));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(sr, skills_tracker.clone())));
    }
    (registry, skills_tracker)
}
```

- [ ] **Step 2: Update `build_execution_tools_with_queries`**

Change signature similarly (line 161):

```rust
pub fn build_execution_tools_with_queries(
    sandbox: Arc<sandbox::Sandbox>,
    agent_id: AgentId,
    task_id: TaskId,
    conductor_tx: tokio::sync::mpsc::Sender<Message>,
    pending_queries: query_peer::PendingQueries,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let (mut registry, skills_tracker) = build_execution_tools(sandbox, skill_registry);
    registry.register(Arc::new(query_peer::QueryPeerTool::new(
        agent_id,
        task_id,
        conductor_tx,
        pending_queries,
    )));
    (registry, skills_tracker)
}
```

- [ ] **Step 3: Update `build_planning_tools`**

Planning tools are read-only. `activate_skill` is read-only, so include it:

```rust
pub fn build_planning_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox)));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(sr, skills_tracker.clone())));
    }
    (registry, skills_tracker)
}
```

- [ ] **Step 4: Wire skills tracker into AgentRunner result**

In `crates/swx-actors/src/tools/runner.rs`, the `run()` method needs to accept and drain the tracker. Add a parameter to `AgentRunner::run()`:

Find the `pub async fn run(` signature (around line 238) and add `skills_tracker: Arc<std::sync::Mutex<Vec<String>>>` as the last parameter.

Then at line 540-547, change the `AgentRunResult` construction:

```rust
        let skills_invoked: Vec<String> = skills_tracker.lock()
            .map(|mut t| std::mem::take(&mut *t))
            .unwrap_or_default();

        AgentRunResult {
            summary: last_text,
            artifacts,
            iterations,
            total_input_tokens: total_input,
            total_output_tokens: total_output,
            tools_used: tools_used_set.into_iter().collect(),
            skills_invoked,
        }
```

Also update the early-return `AgentRunResult` (line ~365) the same way.

- [ ] **Step 5: Fix all 14 agent callers of build_execution_tools / build_planning_tools / runner.run()**

Every agent file follows the same pattern. Apply this mechanical transformation to each file listed below.

**11 execution agents** (all at line 71-77, same pattern):

Files: `crates/swx-actors/src/agents/{backend,frontend,api,data,infra,integrator,refactor,debug_agent,migrate,a11y,i18n}.rs`

Change from:
```rust
        let tools = if let Some(ref ctx) = self.query_ctx {
            build_execution_tools_with_queries(sandbox, self.id(), task_id, ctx.conductor_tx.clone(), ctx.pending_queries.clone())
        } else {
            build_execution_tools(sandbox)
        };
        let task_id_str = task_id.to_string();
        let result = self.runner.run(&self.id(), &task_id_str, &system_prompt(), &description, &tools).await;
```

To:
```rust
        let (tools, skills_tracker) = if let Some(ref ctx) = self.query_ctx {
            build_execution_tools_with_queries(sandbox, self.id(), task_id, ctx.conductor_tx.clone(), ctx.pending_queries.clone(), None)
        } else {
            build_execution_tools(sandbox, None)
        };
        let task_id_str = task_id.to_string();
        let result = self.runner.run(&self.id(), &task_id_str, &system_prompt(), &description, &tools, skills_tracker).await;
```

**3 planning agents** (each slightly different):

File: `crates/swx-actors/src/agents/spec.rs:88,90`
```rust
// FROM:
        let tools = build_planning_tools(sandbox);
        ...
        let result = self.runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools).await;
// TO:
        let (tools, skills_tracker) = build_planning_tools(sandbox, None);
        ...
        let result = self.runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools, skills_tracker).await;
```

File: `crates/swx-actors/src/agents/architect.rs:84,86` — same pattern as spec.rs.

File: `crates/swx-actors/src/agents/planner.rs:82,84` — same pattern as spec.rs.

For now pass `None` for `skill_registry` — the conductor will provide it in Task 6.

Run: `cargo build --workspace`
Expected: Compiles cleanly.

- [ ] **Step 6: Run tests**

Run: `cargo test --workspace`
Expected: PASS — all existing tests pass.

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs crates/swx-actors/src/tools/runner.rs crates/swx-actors/src/agents/
git commit -m "feat(actors): register activate_skill in tool factories and wire skills tracker"
```

---

## Chunk 2: Conductor Integration

### Task 5: Add `task_skills_invoked` tracking to Conductor and wire Handoff processing

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add the tracking field**

Find the `task_tools_used: HashMap<TaskId, Vec<String>>` field on the Conductor struct (line 95). Add immediately after it:

```rust
    task_skills_invoked: HashMap<TaskId, Vec<String>>,
```

Find where `task_tools_used` is initialized (in `Conductor::new()`) and add:

```rust
    task_skills_invoked: HashMap::new(),
```

- [ ] **Step 2: Extract `skills_invoked` from Handoff**

In `handle_handoff()` (line ~842-845), after the `tools_used` extraction block, add:

```rust
        if !handoff.skills_invoked.is_empty() {
            self.task_skills_invoked
                .entry(task_id)
                .or_default()
                .extend(handoff.skills_invoked.iter().cloned());
        }
```

- [ ] **Step 3: Clean up tracking on task completion**

In `post_merge_actions()` (line ~1484), where `self.task_tools_used.remove(&task.id)` is called, add:

```rust
        self.task_skills_invoked.remove(&task.id);
```

- [ ] **Step 4: Build and test**

Run: `cargo build -p swx-actors && cargo test -p swx-actors`
Expected: Compiles and passes.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): track skills_invoked per task from Handoff"
```

---

### Task 6: Pass `SkillRegistry` to agent tool factories

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (where agents are dispatched with tools)

- [ ] **Step 1: Derive Clone on SkillRegistry and add helper**

`SkillRegistry` wraps `HashMap<String, SkillMeta>` and `SkillMeta` already derives `Clone`. Add `#[derive(Clone)]` to `SkillRegistry` in `crates/swx-memory/src/skills.rs:40`:

```rust
#[derive(Clone)]
pub struct SkillRegistry {
    skills: HashMap<String, SkillMeta>,
}
```

Then add a helper method on Conductor:

```rust
    fn skill_registry(&self) -> Option<Arc<swx_memory::skills::SkillRegistry>> {
        self.memory.as_ref().map(|m| Arc::new(m.skills().clone()))
    }
```

- [ ] **Step 2: Thread skill_registry through agent dispatch**

At each call site where `build_execution_tools(sandbox)` or `build_execution_tools_with_queries(sandbox, ...)` is called, change to:

```rust
let (tools, skills_tracker) = build_execution_tools(sandbox, self.skill_registry());
```

And pass `skills_tracker` to the runner.

- [ ] **Step 3: Build and test**

Run: `cargo build --workspace && cargo test --workspace`
Expected: Compiles and passes.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): pass SkillRegistry to agent tool factories"
```

---

### Task 7: Feed `skills_invoked` into reflection

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs:1991-2018` (send_reflection_request)

- [ ] **Step 1: Write a test or verify current behavior**

Check the current `send_reflection_request()` at line 1991. It has `skills_invoked: vec![]` hardcoded at line ~2011. This is the fix target.

- [ ] **Step 2: Replace hardcoded empty vec with tracked data**

Change line ~2011 from:

```rust
            skills_invoked: vec![],
```

to:

```rust
            skills_invoked: self.task_skills_invoked
                .get(&task.id)
                .cloned()
                .unwrap_or_default(),
```

- [ ] **Step 3: Build and test**

Run: `cargo build -p swx-actors && cargo test -p swx-actors`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): feed skills_invoked into reflection requests"
```

---

## Chunk 3: Auto-Injection and Evolution Logging

### Task 8: Auto-inject triggered skill bodies at amend dispatch

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs` (Gate 3 failure amend path and reviewer amend path)

- [ ] **Step 1: Add a helper method for skill auto-injection**

Add to the Conductor impl block:

```rust
    /// Extract file paths from task artifacts, detect skill triggers, and return
    /// (skill_id, body) pairs to inject into agent context via `ContextBuilder::active_skill()`.
    fn auto_inject_skills(&mut self, task: &swx_core::task::Task) -> Vec<(String, String)> {
        let memory = match self.memory.as_ref() {
            Some(m) => m,
            None => return vec![],
        };

        if task.outputs.is_empty() {
            return vec![];
        }

        let file_paths: Vec<String> = task.outputs.iter()
            .map(|a| a.path.to_string_lossy().to_string())
            .collect();
        let triggers = swx_core::skill::detect_triggers(&file_paths);

        if triggers.is_empty() {
            return vec![];
        }

        let mut injected = Vec::new();
        let registry = memory.skills();

        for trigger in &triggers {
            let skill_id = trigger.default_skill_id();
            if let Some(_meta) = registry.get(skill_id) {
                if let Ok(body) = registry.load_body(skill_id) {
                    tracing::info!(skill = skill_id, "auto-injecting skill for trigger {:?}", trigger);
                    injected.push((skill_id.to_string(), body));
                    self.task_skills_invoked
                        .entry(task.id)
                        .or_default()
                        .push(skill_id.to_string());
                }
            }
        }

        injected
    }
```

- [ ] **Step 2: Call auto-injection in Gate 3 failure amend path**

In `handle_handoff()`, in the Gate 3 failure branch where the amend is dispatched (~line 855-937), find where the context builder is assembled before re-dispatching to the agent. After the feedback is added to the context builder but before dispatch, add:

```rust
        let skill_injections = self.auto_inject_skills(&task);
        for (skill_id, body) in &skill_injections {
            builder = builder.active_skill(skill_id, body);
        }
```

This uses `ContextBuilder::active_skill(skill_name, content)` (at `context_builder.rs:190`) which renders skills into a dedicated `## Active Skills` section in the agent prompt.

- [ ] **Step 3: Call auto-injection in reviewer amend path**

In `handle_amend()` (~line 1645-1695), apply the same pattern before re-dispatching.

- [ ] **Step 4: Build and test**

Run: `cargo build -p swx-actors && cargo test -p swx-actors`
Expected: PASS — auto-injection is a no-op when no skills are loaded (which is the test environment).

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): auto-inject triggered skill bodies at amend dispatch"
```

---

### Task 9: Add evolution skip logging

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add counter logging in `post_merge_actions()`**

At line ~1487, after `self.tasks_since_evolution += 1;`, add:

```rust
        tracing::debug!(
            counter = self.tasks_since_evolution,
            threshold = self.evolution_config.evolution_interval,
            "skill evolution: {}/{} tasks since last run",
            self.tasks_since_evolution, self.evolution_config.evolution_interval
        );
```

Same pattern for scaffold evolution counter (~line 1494) and consolidation counter (~line 1501).

- [ ] **Step 2: Add agent-missing warnings in send methods**

In `send_skill_evolve_request()` (line ~2068), change the early return:

```rust
    if !self.agents.contains_key(&AgentId::SkillEvolver) {
        tracing::warn!("SkillEvolver not registered — skipping skill evolution request");
        return;
    }
```

In `send_scaffold_evolve_request()` (line ~2191):

```rust
    if !self.agents.contains_key(&AgentId::ScaffoldEvolver) {
        tracing::warn!("ScaffoldEvolver not registered — skipping scaffold evolution request");
        return;
    }
```

In `send_consolidate_request()` (line ~2087):

```rust
    if !self.agents.contains_key(&AgentId::MemoryConsolidator) {
        tracing::warn!("MemoryConsolidator not registered — skipping consolidation request");
        return;
    }
```

- [ ] **Step 3: Build and test**

Run: `cargo build -p swx-actors && cargo test -p swx-actors`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): add evolution skip logging for debugging"
```

---

### Task 10: Add `[evolution]` section to `.swx/project.toml`

**Files:**
- Modify: `.swx/project.toml`

- [ ] **Step 1: Add the commented evolution section**

Append to `.swx/project.toml`:

```toml

[evolution]
# How many completed tasks between SkillEvolver runs (default: 10)
# evolution_interval = 10

# How many failed tasks between ScaffoldEvolver runs (default: 20)
# scaffold_evolution_interval = 20

# How many completed tasks between memory consolidation runs (default: 5)
# consolidation_interval = 5
```

- [ ] **Step 2: Verify config still parses**

Run: `cargo test -p swx-core config`
Expected: PASS — serde defaults apply for commented-out values.

- [ ] **Step 3: Commit**

```bash
git add .swx/project.toml
git commit -m "docs(config): add [evolution] section to project.toml with documented knobs"
```

---

### Task 11: Final integration test

**Files:**
- No new files — verify everything works together

- [ ] **Step 1: Run full workspace build**

Run: `cargo build --workspace`
Expected: Clean build, no warnings related to our changes.

- [ ] **Step 2: Run full test suite**

Run: `cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 3: Verify activate_skill tests specifically**

Run: `cargo test -p swx-actors activate_skill -- --nocapture`
Expected: 3 tests pass with visible output.

- [ ] **Step 4: Verify format_memory_context tests**

Run: `cargo test -p swx-actors format_memory_context -- --nocapture`
Expected: 2 new tests + any existing tests pass.

- [ ] **Step 5: Final commit (if any fixups needed)**

```bash
git add -A
git commit -m "fix: integration fixups for skill wiring"
```
