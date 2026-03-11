# ScaffoldEvolver Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the ScaffoldEvolver actor that analyzes episodic memories for systemic failure patterns and proposes edits to agent prompts, tool definitions, and workflow configurations.

**Architecture:** ScaffoldEvolver is an actor in the `evolve/` module, triggered periodically by the Conductor at a separate interval from SkillEvolver. It queries failures not tied to specific skills (systemic issues), classifies them by target type (prompt/tool/workflow/spec), and proposes scaffold edits. Reuses existing Evolution storage from sub-project 2.

**Tech Stack:** Rust, SQLite (rusqlite), tokio, serde, swx-llm streaming API

---

## Task 1: Message Types and Config

**Files:**
- Modify: `crates/swx-core/src/message.rs`
- Modify: `crates/swx-core/src/config.rs`

- [ ] **Step 1: Add ScaffoldEvolve message types**

In `crates/swx-core/src/message.rs`, add to `MessageKind` after `SkillEvolveComplete`:
```rust
    ScaffoldEvolveRequest,
    ScaffoldEvolveComplete,
```

Add to `MessagePayload` after `SkillEvolveComplete { ... }`:
```rust
    ScaffoldEvolveRequest {
        trigger: String,
        project_id: String,
    },
    ScaffoldEvolveComplete {
        #[serde(default)]
        evolutions_proposed: u32,
        #[serde(default)]
        evolutions_applied: u32,
    },
```

Add 3 serde tests (same pattern as skill_evolve tests).

- [ ] **Step 2: Add scaffold_evolution_interval to EvolutionConfig**

In `crates/swx-core/src/config.rs`, add field to `EvolutionConfig`:
```rust
    #[serde(default = "default_scaffold_evolution_interval")]
    pub scaffold_evolution_interval: u32,
```

Add: `fn default_scaffold_evolution_interval() -> u32 { 20 }`

Update `Default` impl.

Add test for the new field.

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-core`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(swx-core): add ScaffoldEvolve message types and config"
```

## Task 2: ScaffoldEvolver Actor

**Files:**
- Create: `crates/swx-actors/src/evolve/scaffold_evolver.rs`
- Modify: `crates/swx-actors/src/evolve/mod.rs`

- [ ] **Step 1: Create scaffold_evolver.rs**

The actor follows the same pattern as SkillEvolver but with different filtering and classification logic:
- Filters for failures where `skills_invoked` is empty OR failures spanning multiple agents
- Classifies patterns into ScaffoldTarget (Prompt, Tool, Workflow, Spec)
- Writes scaffold files to a configurable path instead of SKILL.md files
- Uses EvolutionKind::PromptEdit/ToolAdd/WorkflowChange/SpecChange

Key differences from SkillEvolver:
- `classify_pattern()` heuristic determines target type
- Scaffold files are TOML/markdown configs in `scaffolds_path/`
- Different LLM system prompt focused on infrastructure changes

Unit tests: pattern classification, LLM response parsing, scaffold file writing, safety tier classification.

- [ ] **Step 2: Update evolve/mod.rs**

Add `pub mod scaffold_evolver;` and `pub use scaffold_evolver::ScaffoldEvolver;`

- [ ] **Step 3: Run tests**

Run: `PROTOC=... cargo test -p swx-actors -- scaffold_evolver`

- [ ] **Step 4: Commit**

```bash
git commit -m "feat(swx-actors): add ScaffoldEvolver actor"
```

## Task 3: Conductor Integration

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Add scaffold evolution counter and trigger**

Add `tasks_since_scaffold_evolution: u32` field to Conductor.
Add `send_scaffold_evolve_request()` helper (same pattern as send_skill_evolve_request).
Add trigger check in `advance_through_gate5` after the skill evolution check.
Handle `ScaffoldEvolveRequest`/`ScaffoldEvolveComplete` in the message loop.

- [ ] **Step 2: Run tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 3: Commit**

```bash
git commit -m "feat(swx-actors): integrate ScaffoldEvolver into Conductor"
```

## Task 4: Integration Tests and Docs

**Files:**
- Create: `crates/swx-actors/tests/scaffold_evolver_test.rs`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Create integration tests**

4 tests following the same pattern as skill_evolver_test.rs:
1. Returns zero when no systemic failures
2. Ignores non-scaffold messages
3. Proposes evolution for systemic failure pattern
4. Stores proposed when auto_apply disabled

- [ ] **Step 2: Update CLAUDE.md**

Add ScaffoldEvolver to evolve module description and message flow diagram.

- [ ] **Step 3: Run full workspace tests**

Run: `PROTOC=... cargo test --workspace`

- [ ] **Step 4: Commit**

```bash
git commit -m "test(swx-actors): add ScaffoldEvolver integration tests"
git commit -m "docs: update CLAUDE.md with ScaffoldEvolver"
```
