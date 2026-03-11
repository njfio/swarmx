# SkillEvolver Design Spec

> **Sub-project 2 of 5** for the Self-Improvement Engine (PRD §5).
> Dependency order: ~~ReflectionAgent~~ → **SkillEvolver** → ScaffoldEvolver → MemoryConsolidator enhancement → Solution Tree

## Goal

Implement the SkillEvolver actor that analyzes episodic memories for recurring skill-related failure patterns and proposes delta edits to SKILL.md files. This enables the swarm to improve its own operational procedures over time.

## Architecture

The SkillEvolver is an actor in the `evolve/` module. It is triggered by the Conductor after a configurable number of tasks complete (default: every 10 tasks). It:

1. Queries episodic memories for recurring failures mentioning specific skills
2. Uses the LLM to analyze failure patterns and propose delta edits to the failing skill's SKILL.md
3. Applies the edit (with backup) and logs an `Evolution` record
4. If the edit is in the `auto_apply` safety tier, it's applied immediately; otherwise it's stored as `Proposed` for arbiter approval

The SkillEvolver uses the `evolve-skill` sandbox profile, which restricts writes to `~/.swx/skills/` and `{project}/.swx/skills/` only.

## Components

### 1. Evolution Data Model (swx-core)

New types in `crates/swx-core/src/evolution.rs`:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionKind {
    SkillEdit,
    PromptEdit,      // future: ScaffoldEvolver
    ToolAdd,         // future: ScaffoldEvolver
    WorkflowChange,  // future: ScaffoldEvolver
    SpecChange,      // future: ScaffoldEvolver
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SafetyTier {
    AutoApply,
    ProposeTest,
    ArbiterApproval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionStatus {
    Proposed,
    Testing,
    Applied,
    RolledBack,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evolution {
    pub id: String,
    pub kind: EvolutionKind,
    pub target: String,           // skill ID or path being modified
    pub diff: String,             // unified diff of the change
    pub reason: String,           // LLM-generated explanation
    pub source_episodes: Vec<String>,  // episode IDs that motivated this
    pub safety_tier: SafetyTier,
    pub status: EvolutionStatus,
    pub pre_score: f32,           // skill success_rate before edit
    pub post_score: Option<f32>,  // skill success_rate after edit (if measured)
    pub created_at: DateTime<Utc>,
    pub applied_at: Option<DateTime<Utc>>,
}
```

Safety tier classification for skill edits:
- **AutoApply**: Instruction text changes, checklist additions, trigger condition tweaks
- **ProposeTest**: Script modifications, new verification commands
- **ArbiterApproval**: New skill creation, trigger rule changes in the operational spec

### 2. Evolution Storage (swx-store)

New `evolutions` table in SQLite and CRUD operations in `crates/swx-store/src/evolutions.rs`:

```sql
CREATE TABLE IF NOT EXISTS evolutions (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target TEXT NOT NULL,
    diff TEXT NOT NULL,
    reason TEXT NOT NULL,
    source_episodes TEXT NOT NULL DEFAULT '[]',  -- JSON array
    safety_tier TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed',
    pre_score REAL NOT NULL DEFAULT 0.0,
    post_score REAL,
    created_at TEXT NOT NULL,
    applied_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_evolutions_status ON evolutions(status);
CREATE INDEX IF NOT EXISTS idx_evolutions_target ON evolutions(target);
```

CRUD operations:
- `insert_evolution(evolution: &Evolution)`
- `get_evolution(id: &str) -> Option<Evolution>`
- `update_evolution_status(id: &str, status: EvolutionStatus, post_score: Option<f32>)`
- `recent_evolutions(target: &str, limit: usize) -> Vec<Evolution>`
- `count_evolutions() -> usize`

### 3. SkillEvolver Message Types (swx-core)

Add to `MessageKind` and `MessagePayload`:

```rust
// MessageKind
SkillEvolveRequest,
SkillEvolveComplete,

// MessagePayload
SkillEvolveRequest {
    trigger: String,          // "periodic" or "pattern_detected"
    project_id: String,
},
SkillEvolveComplete {
    evolutions_proposed: u32,
    evolutions_applied: u32,
},
```

### 4. SkillEvolver Actor

**Location:** `crates/swx-actors/src/evolve/skill_evolver.rs`

```rust
pub struct SkillEvolver {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    skills: SkillRegistry,
    global_skills_path: PathBuf,
    project_skills_path: Option<PathBuf>,
    config: EvolutionConfig,
}
```

**Actor::handle() flow:**

1. Extract `SkillEvolveRequest` payload
2. Query episodic memories for failed tasks that invoked skills: `episodic.unconsolidated()` filtered for failures with non-empty `skills_invoked`
3. Group failures by skill ID, identify skills with >= 3 failures
4. For each failing skill:
   a. Load the skill body via `skills.load_body(skill_id)`
   b. Gather the failure episodes as context
   c. Call LLM with a prompt asking it to analyze the failures and propose a delta edit
   d. Parse the LLM response to get the proposed edit (as a diff or replacement text)
   e. Classify the safety tier based on what's being changed
   f. Create an `Evolution` record with status `Proposed`
   g. If `AutoApply` and `config.auto_apply_enabled`:
      - Back up the original SKILL.md
      - Apply the edit
      - Update status to `Applied`
   h. Otherwise: leave as `Proposed` for arbiter review
5. Return `SkillEvolveComplete` with counts

**LLM Prompt:**

```
You are the Skill Evolver in a multi-agent software engineering swarm.
A skill has been failing repeatedly. Analyze the failure episodes and
propose a minimal edit to the skill's SKILL.md to prevent future failures.

Skill: {skill_name}
Current SKILL.md content:
{skill_body}

Recent failure episodes:
{episodes}

Rules:
- Propose a MINIMAL delta edit, not a full rewrite
- Focus on the root cause identified in the reflections
- Output your response as JSON:
{
  "analysis": "brief analysis of the failure pattern",
  "proposed_edit": {
    "section": "which section to edit (frontmatter/instructions/checklist)",
    "action": "replace|insert_after|insert_before|delete",
    "target_text": "the existing text to find (for replace/insert_after/insert_before/delete)",
    "new_text": "the replacement or new text (for replace/insert_after/insert_before)"
  },
  "safety_tier": "auto_apply|propose_test|arbiter_approval",
  "reason": "why this edit will prevent the failure pattern"
}
```

**File editing:** The SkillEvolver uses simple string replacement on SKILL.md content. The `target_text` is found in the file, and the edit is applied based on the `action` type. If `target_text` is not found, the evolution is logged as failed.

**Backup/rollback:** Before applying an edit, the original file content is stored in the `diff` field of the Evolution record (as the "before" side of the diff). If rollback is needed, the original content is restored from this field.

### 5. Conductor Integration

**Location:** `crates/swx-actors/src/conductor.rs`

The Conductor tracks a task completion counter. After every N tasks reach terminal state (configurable, default 10), it sends a `SkillEvolveRequest` to the SkillEvolver (if registered). This is fire-and-forget, same as the ReflectionAgent.

Add to `advance_through_gate5` after sending the reflection request:

```rust
// Check if it's time to trigger skill evolution
self.tasks_since_evolution += 1;
if self.tasks_since_evolution >= self.config.evolution_interval {
    self.tasks_since_evolution = 0;
    self.send_skill_evolve_request(&task).await;
}
```

### 6. Evolve Module Update

```rust
// crates/swx-actors/src/evolve/mod.rs
pub mod reflection;
pub mod skill_evolver;

pub use reflection::ReflectionAgent;
pub use skill_evolver::SkillEvolver;
```

## Data Flow

```
N tasks complete
       │
       ▼
  Conductor ──→ SkillEvolveRequest ──→ SkillEvolver
                                           │
                                    Query EpisodicStore
                                    (failures by skill)
                                           │
                                    Identify failing skills
                                    (>= 3 failures)
                                           │
                                    For each: LLM analysis
                                           │
                                    Propose delta edit
                                           │
                              ┌────────────┼────────────┐
                              │            │            │
                          AutoApply   ProposeTest   ArbiterApproval
                              │            │            │
                         Apply edit    Store as     Store as
                         + log evo     Proposed     Proposed
                              │            │            │
                              └────────────┼────────────┘
                                           │
                                    SkillEvolveComplete
```

## Dependencies

- **swx-core**: Evolution types, message types, EvolutionConfig
- **swx-store**: Evolution CRUD, SharedStore
- **swx-memory**: EpisodicStore (failure queries), SkillRegistry (skill loading)
- **swx-llm**: LlmGateway for analysis
- **swx-actors**: Actor trait, evolve module

New crate dependency: `swx-store` needs no new external deps. `swx-core` needs no new external deps (just new types).

## Testing Strategy

### Unit Tests
1. **Evolution serde roundtrip**: All enum variants serialize/deserialize correctly
2. **Safety tier classification**: Test the classification logic
3. **LLM response parsing**: Valid JSON, malformed, missing fields
4. **Skill edit application**: Replace, insert_after, insert_before, delete actions
5. **Skill edit target_text not found**: Graceful failure

### Integration Tests
6. **Evolution CRUD**: Insert, get, update status, recent query
7. **Full evolution flow**: MockProvider LLM → SkillEvolver → Evolution stored, skill file modified
8. **AutoApply vs Proposed**: Verify tier-based behavior

### Error Tests
9. **LLM failure**: Non-fatal, no evolution stored
10. **Skill file not writable**: Error logged, evolution marked failed
11. **No failing skills**: Returns 0 evolutions (no-op)

## Non-Goals (deferred)

- Regression testing against last 3 failing cases (requires task replay infrastructure)
- New skill creation (Voyager pattern) — complex, deferred to future enhancement
- Evolution versioning with snapshots and A/B experiments (PRD §5.7 full scope)
- `swx evolve approve` CLI command (requires CLI extensions)
- Git version tagging of skill changes

## File Changes Summary

| Action | File |
|--------|------|
| Create | `crates/swx-core/src/evolution.rs` |
| Modify | `crates/swx-core/src/lib.rs` (add `pub mod evolution`) |
| Create | `crates/swx-store/src/evolutions.rs` |
| Modify | `crates/swx-store/src/db.rs` (add evolutions table creation) |
| Modify | `crates/swx-store/src/lib.rs` (add `pub mod evolutions`) |
| Modify | `crates/swx-core/src/message.rs` (add SkillEvolveRequest/Complete) |
| Modify | `crates/swx-core/src/config.rs` (add evolution_interval to ConductorConfig) |
| Create | `crates/swx-actors/src/evolve/skill_evolver.rs` |
| Modify | `crates/swx-actors/src/evolve/mod.rs` (add skill_evolver) |
| Modify | `crates/swx-actors/src/conductor.rs` (task counter, trigger) |
| Create | `crates/swx-actors/tests/skill_evolver_test.rs` |
| Modify | `CLAUDE.md` (update architecture) |
