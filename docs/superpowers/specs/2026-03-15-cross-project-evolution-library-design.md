# Cross-Project Evolution Library — Design Spec

> **For agentic workers:** This spec defines the cross-project evolution sharing system for SwarmX. Implementation plan will follow separately.

**Goal:** Enable SwarmX to accumulate, curate, and share proven evolutionary improvements across projects — creating a self-improving global intelligence layer.

**Architecture:** Hub model with auto-promotion. A central library (`~/.swx/library/`) stores promoted evolutions as files, with SQLite metadata for scoring, provenance, and adoption tracking. A new `LibraryCurator` actor manages the lifecycle. A "principles" artifact type distills the highest-confidence cross-project insights into universal wisdom injected into all agents.

**Key Decisions:**
- Sharing model: Hub + auto-promotion (no human bottleneck)
- Evolution types: Scaffolds + skill edits + patterns + principles (new type)
- Promotion criteria: Hybrid evidence scoring + LLM-judged generalizability
- Conflict resolution: LLM merge attempt, fallback to context-tagged coexistence
- Human role: Fully autonomous — Arbiter can review/override via CLI but is not in the critical path
- Adoption: Seed on `swx project init` + continuous pull on task start
- Storage: Hybrid — SQLite metadata + filesystem artifacts

---

## 1. Data Model

### 1.1 New SQLite Tables (in `~/.swx/swx.db`)

#### `library_entries` — The global evolution library index

| Column | Type | Purpose |
|--------|------|---------|
| `id` | TEXT PK | ULID |
| `kind` | TEXT NOT NULL | `scaffold`, `skill_edit`, `pattern` |
| `target` | TEXT NOT NULL | What it evolves (e.g., `@backend`, `code-change-verification`) |
| `context_tags` | TEXT NOT NULL DEFAULT '{}' | JSON: `{"languages": ["rust"], "frameworks": [], "project_types": ["backend"]}` |
| `content_hash` | TEXT NOT NULL | SHA-256 of the artifact file — detects drift |
| `source_project_id` | TEXT NOT NULL | Which project first discovered this |
| `source_evolution_ids` | TEXT NOT NULL DEFAULT '[]' | JSON array of original evolution IDs that were promoted/merged |
| `evidence_score` | REAL NOT NULL DEFAULT 0.0 | Quantitative improvement metric (avg post_score - pre_score across projects) |
| `generalizability_score` | REAL NOT NULL DEFAULT 0.0 | LLM-judged transferability (0.0–1.0) |
| `adoption_count` | INTEGER NOT NULL DEFAULT 0 | How many projects have adopted this |
| `status` | TEXT NOT NULL DEFAULT 'candidate' | `candidate`, `promoted`, `retired`, `rejected` |
| `promoted_at` | TEXT | RFC 3339 |
| `created_at` | TEXT NOT NULL | RFC 3339 |

Indexes: `idx_library_entries_status`, `idx_library_entries_kind_target`, `idx_library_entries_source_project`.

Foreign keys: `source_project_id REFERENCES projects(id)` — declared for documentation and enforcement when `PRAGMA foreign_keys = ON` (consistent with existing FK usage in `gate_results`).

#### `library_adoptions` — Tracks what each project has adopted

| Column | Type | Purpose |
|--------|------|---------|
| `id` | TEXT PK | ULID |
| `library_entry_id` | TEXT NOT NULL | Points to `library_entries.id` |
| `project_id` | TEXT NOT NULL | Which project adopted it |
| `applied_at` | TEXT NOT NULL | RFC 3339 |
| `local_evolution_id` | TEXT | The project-local evolution created from adoption (nullable) |

Indexes: `idx_library_adoptions_project` (on `project_id`). Note: the `UNIQUE(library_entry_id, project_id)` constraint creates an implicit index covering `library_entry_id` queries, so a separate `idx_library_adoptions_entry` is not needed.

Constraints: `UNIQUE(library_entry_id, project_id)` — prevents duplicate adoption of the same entry by a project.

#### `library_principles` — The swarm's distilled universal wisdom

| Column | Type | Purpose |
|--------|------|---------|
| `id` | TEXT PK | ULID |
| `title` | TEXT NOT NULL | Short label (e.g., "Validate pathfinding bounds") |
| `body` | TEXT NOT NULL | The principle text injected into agent context |
| `source_entry_ids` | TEXT NOT NULL DEFAULT '[]' | JSON array of library_entries that were distilled into this |
| `confidence` | REAL NOT NULL DEFAULT 0.0 | Strength of evidence (0.0–1.0) |
| `status` | TEXT NOT NULL DEFAULT 'candidate' | `candidate`, `active`, `retired` |
| `created_at` | TEXT NOT NULL | RFC 3339 |
| `updated_at` | TEXT NOT NULL | RFC 3339 |

Indexes: `idx_library_principles_status`.

### 1.2 Filesystem Layout

```
~/.swx/library/
├── scaffolds/
│   ├── @backend.md
│   ├── @frontend.md
│   └── base_prompt.md
├── skills/
│   └── code-change-verification.diff
├── patterns/
│   └── {ulid}.md
└── principles/
    └── {ulid}.md
```

### 1.3 New Core Types (in `swx-core`)

```rust
pub enum LibraryEntryKind { Scaffold, SkillEdit, Pattern }
pub enum LibraryEntryStatus { Candidate, Promoted, Retired, Rejected }

/// Context tags for matching library entries to projects.
#[derive(Default, Serialize, Deserialize)]
pub struct ContextTags {
    pub languages: Vec<String>,
    pub frameworks: Vec<String>,
    pub project_types: Vec<String>,
}
```

Principles are managed exclusively via the `library_principles` table — they are NOT stored as `library_entries` rows. The `LibraryEntryKind` enum covers only promotable evolution types. `Rejected` status is used by `swx library reject` to permanently exclude an entry from re-evaluation.

**EvolutionKind → LibraryEntryKind mapping:**

| `EvolutionKind` | `LibraryEntryKind` | Notes |
|---|---|---|
| `PromptEdit` | `Scaffold` | Agent prompt/scaffold improvements |
| `SkillEdit` | `SkillEdit` | Skill SKILL.md improvements |
| `ToolAdd` | — | Not promoted (too project-specific) |
| `WorkflowChange` | — | Not promoted (too project-specific) |
| `SpecChange` | — | Not promoted (too project-specific) |

Semantic patterns from consolidation enter the library as `Pattern` kind — these do not originate from the `evolutions` table but from `SemanticStore` patterns.

### 1.4 Schema Migration

The current `swx-store` `db.rs` uses a monolithic `CREATE TABLE IF NOT EXISTS` approach. This feature requires building an incremental migration runner that:

1. Reads `schema_version` table for current version
2. Applies numbered migrations sequentially
3. Updates `schema_version` after each successful migration

**Migration 1:** `ALTER TABLE evolutions ADD COLUMN project_id TEXT`

This links each evolution to the project where it was created. Required for the promotion engine to track per-project evidence. Pre-existing evolutions will have `NULL` project_id — this is intentional. The promotion engine filters on `project_id IS NOT NULL`, meaning historical evolutions are excluded from library promotion. Only evolutions created after this migration can be promoted.

**Migration 2:** Create `library_entries`, `library_adoptions`, `library_principles` tables as defined above.

**Migration 3:** Add `project_specific INTEGER NOT NULL DEFAULT 0` column to `evolutions` table. Set to 1 by LibraryCurator when an evolution scores below the generalizability threshold, preventing re-evaluation on future curation cycles.

---

## 2. LibraryCurator Actor

New actor in `swx-actors/src/evolve/library_curator.rs`.

### 2.1 Struct

```rust
pub struct LibraryCurator {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    library_path: PathBuf,        // ~/.swx/library/
    config: LibraryConfig,
}
```

### 2.2 LibraryConfig (in `swx-core/src/config.rs`)

```rust
pub struct LibraryConfig {
    pub enabled: bool,                          // default: true
    pub promotion_interval: u32,                // check every N tasks (default: 10)
    pub min_evidence_score: f64,                // minimum avg improvement (default: 0.10)
    pub min_generalizability: f64,              // minimum LLM score (default: 0.6)
    pub min_projects_for_promotion: u32,        // need evidence from N projects (default: 2)
    pub principle_distill_threshold: u32,       // N related promoted entries trigger distillation (default: 3)
    pub merge_similarity_threshold: f64,        // above this, attempt LLM merge (default: 0.80)
}
```

### 2.3 Message Types (in `swx-core/src/message.rs`)

```rust
LibraryCurateRequest { trigger: String, project_id: ProjectId }

LibraryCurateComplete {
    promoted: u32,
    adopted: u32,
    principles_created: u32,
    conflicts_resolved: u32,
}
```

### 2.4 Three-Phase Lifecycle

**Phase 1: Evaluate & Promote** — Scan `evolutions` table for applied evolutions not yet in library. Score with hybrid gate (evidence + LLM generalizability). Promote qualifying ones. Write artifacts to `~/.swx/library/`.

**Phase 2: Resolve Conflicts** — Detect library entries targeting the same `(kind, target)` with different `content_hash`. Attempt LLM merge. Fall back to context-tagged coexistence for contradictory entries.

**Phase 3: Adopt & Distill** — For the triggering project, diff local state against library. Pull in relevant unapplied entries. Check if promoted entry clusters have reached distillation threshold for new principles.

---

## 3. Promotion Engine

### 3.1 Candidate Discovery

```sql
SELECT e.* FROM evolutions e
WHERE e.status = 'applied'
  AND e.project_id IS NOT NULL
  AND e.project_specific = 0
  AND NOT EXISTS (
    SELECT 1 FROM library_entries le, json_each(le.source_evolution_ids) j
    WHERE j.value = e.id
  )
```

Uses SQLite `json_each()` for correct JSON array membership testing instead of `LIKE`, which would cause false matches on ULID prefix collisions. Also filters out evolutions previously marked `project_specific`.

Group candidates by `(kind, target)` for batch evaluation.

### 3.2 Hybrid Gate — Two-Stage Filter

**Stage 1: Evidence Score (quantitative)**

For each candidate:
- Gather all evolutions across all projects targeting the same `(kind, target)`
- Compute `evidence_score = avg(post_score - pre_score)` across projects
- Single-project evolutions: require `post_score - pre_score >= min_evidence_score` AND applied for 5+ tasks
- Pass threshold: `evidence_score >= config.min_evidence_score` (default 0.10)

Single-project evolutions with strong evidence become `candidate` in the library. Once a second project confirms improvement, they upgrade to `promoted`.

**Stage 2: Generalizability Score (qualitative)**

LLM prompt for candidates that pass Stage 1:

```
System: You evaluate whether a software development improvement is
generalizable across projects or specific to one project's context.

Score from 0.0 (completely project-specific) to 1.0 (universally applicable).

Evolution:
  Kind: {kind}
  Target: {target}
  Content: {content}
  Reason: {reason}
  Source project languages: {languages}

Respond with JSON: {"score": 0.0-1.0, "reasoning": "...", "context_tags": {...}}
```

- Pass threshold: `generalizability_score >= config.min_generalizability` (default 0.6)
- LLM also generates `context_tags` for adoption matching
- Below 0.6: tagged `project_specific`, never re-evaluated

### 3.3 Promotion Flow

```
Evolution (applied, local)
  │
  ├─ evidence >= 0.10 AND projects >= 2
  │    └─ generalizability >= 0.6 → status: promoted
  │    └─ generalizability < 0.6  → tagged project_specific, skip
  │
  ├─ evidence >= 0.10 AND projects == 1
  │    └─ generalizability >= 0.6 → status: candidate
  │    └─ generalizability < 0.6  → tagged project_specific, skip
  │
  └─ evidence < 0.10 → not ready, re-evaluate next cycle
```

### 3.4 Candidate → Promoted Upgrade

When a `candidate` is adopted by another project and subsequent task outcomes show positive evidence, the next curation cycle upgrades to `promoted` if `adoption_count >= min_projects_for_promotion`.

### 3.5 Telemetry

Emit `StateChange` events:
- `library_promotion { entry_id, kind, target, evidence_score, generalizability_score, status }`
- `library_evaluation_skipped { evolution_id, reason }`

---

## 4. Conflict Resolution

### 4.1 Detection

```sql
SELECT kind, target, COUNT(*) as cnt
FROM library_entries
WHERE status = 'promoted'
GROUP BY kind, target
HAVING cnt > 1
```

Only promoted entries are eligible for conflict resolution. Candidates are single-project entries awaiting cross-project validation — merging them prematurely would inflate adoption counts and evidence scores. If a candidate targets the same `(kind, target)` as a promoted entry, it is subsumed on promotion (adopts the promoted entry's merged content rather than creating a conflict).

For groups with differing `content_hash`, load artifacts and resolve.

### 4.2 Resolution Pipeline

**LLM Merge Attempt:**

```
System: Two projects independently improved the same {kind} for {target}.
Determine if these are complementary (can merge) or contradictory (context-dependent).

Evolution A (from {project_a}, score {score_a}):
{content_a}

Evolution B (from {project_b}, score {score_b}):
{content_b}

Respond with JSON:
{
  "mergeable": true/false,
  "merged_content": "..." (if mergeable),
  "reasoning": "...",
  "context_split": {
    "a_contexts": {"languages": [...], ...},
    "b_contexts": {"languages": [...], ...}
  }
}
```

**If mergeable:**
- Create new `library_entry` with merged content
- `source_evolution_ids` = union of both entries' sources
- `adoption_count` = sum of both entries' adoption counts (inherited)
- `evidence_score` = weighted average by adoption count (using inherited counts as weights)
- Re-point existing `library_adoptions` rows from retired entry IDs to the new merged entry ID
- Retire both originals (`status: retired`)
- Write merged artifact to filesystem

**If not mergeable (contradictory):**
- Update each entry's `context_tags` with LLM's `context_split`
- Both remain `status: promoted`
- Adoption uses `context_tags` to pick the right variant per project

### 4.3 Context Matching

```rust
fn best_match(entries: &[LibraryEntry], project: &ProjectRecord) -> Option<&LibraryEntry> {
    entries.iter()
        .max_by_key(|e| {
            let tags: ContextTags = serde_json::from_str(&e.context_tags).unwrap_or_default();
            let mut score = 0i32;
            for lang in &project.languages {
                if tags.languages.contains(lang) { score += 3; }
            }
            score += (e.evidence_score * 10.0) as i32;
            score
        })
}
```

Returns `Option` to avoid panics when entries list is empty (possible if entries are retired between conflict detection and resolution).

### 4.4 Principle Conflicts

Principles are always merged, never context-split. If two principles contradict, LLM synthesizes a unified version. Context-dependent insights should be scaffolds, not principles.

---

## 5. Adoption Pipeline

### 5.1 Seed on Init (`swx project init`)

After existing init steps:

1. Load all `library_entries` where `status IN ('promoted', 'candidate')` — seeding is broader than task-start adoption (which only pulls `promoted`) because new projects benefit from early access to promising candidates, and the adoption feedback loop will validate them
2. Filter by context relevance (match `project.languages` against `context_tags.languages`; entries with empty tags match all)
3. For contradictory entries (same target), use `best_match()`
4. Apply each:
   - **Scaffold:** copy `~/.swx/library/scaffolds/{target}.md` → `.swx/scaffolds/{target}`
   - **Skill edit:** apply diff to `.agents/skills/{name}/SKILL.md` (or `.swx/skills/` override)
   - **Pattern:** copy to `.swx/patterns/{ulid}.md`
   - **Principle:** not copied — injected at runtime
5. Record each in `library_adoptions`
6. Log: `"Bootstrapped {N} evolutions from global library"`

### 5.2 Pull on Task Start (Conductor)

Before task routing, lightweight DB check:

```rust
fn check_and_adopt_library(&self, project_id: &ProjectId) {
    // Query library_entries WHERE status = 'promoted'
    //   AND id NOT IN (SELECT library_entry_id FROM library_adoptions WHERE project_id = ?)
    // Filter by context relevance
    // Apply scaffolds immediately (LLM merge if local content exists)
    // Apply skill diffs (queue for next curation if patch fails)
    // Copy patterns
    // Record in library_adoptions
}
```

### 5.3 Principle Injection (Runtime)

Principles are NOT copied to projects. Loaded from `library_principles` at runtime and injected into agent context.

Extend `Conductor::load_scaffold_context()`:

```rust
fn load_scaffold_context(&self, agent: AgentId) -> String {
    let mut parts = Vec::new();

    // NEW: load active principles from library
    if let Ok(principles) = self.load_library_principles() {
        if !principles.is_empty() {
            parts.push(format!("[Universal Principles]\n{}", principles));
        }
    }

    // Existing: load base_prompt and @agent scaffolds
    // ... (unchanged) ...

    if parts.is_empty() { return String::new(); }
    format!("\n[Evolved Instructions]\n{}\n", parts.join("\n"))
}

fn load_library_principles(&self) -> Result<String> {
    // Query library_principles WHERE status = 'active' ORDER BY confidence DESC
    // Format as numbered list
    // Cache in memory, refresh when LibraryCurateComplete has principles_created > 0
}
```

### 5.4 Adoption Application & Rollback

All library adoptions are applied through the existing `EvolutionApplicator` module, inheriting its backup and rollback capabilities:

- **Scaffolds:** Applied via `EvolutionApplicator` which creates `.bak` backups before writing. Rollback restores from backup.
- **Skill edits:** Applied as diffs via `EvolutionApplicator`. If a diff doesn't apply cleanly (local file has diverged), the adoption is skipped and logged — it will be retried on the next curation cycle after the LibraryCurator can attempt a three-way merge.
- **Patterns:** Copied as files (no rollback needed — patterns are informational, not behavioral).

Each adoption creates a local `evolution` row (linked via `library_adoptions.local_evolution_id`) so the existing auto-rollback monitoring applies: if post-adoption failure rate exceeds `rollback_threshold` over 5+ tasks, the adopted evolution is automatically rolled back and the library entry is flagged for review.

### 5.5 Adoption Feedback Loop

After adoption, normal task execution and reflection continue. On next curation cycle:
- LibraryCurator checks adopted entries' post-adoption success rates
- Updates `library_entries.evidence_score` with cross-project data
- Candidates with 2+ project confirmations → upgrade to `promoted`
- Entries degrading success rates → flag for review, potential retirement

### 5.6 Injection Priority

Principles are injected as part of the existing `[Evolved Instructions]` block assembled by `load_scaffold_context()`, placed before project scaffolds within that block. This keeps them within the existing `ContextBuilder` priority system (priority level 2, `AgentContract`) without requiring a new priority level.

Within the `[Evolved Instructions]` block, ordering is:

1. `[Universal Principles]` — cross-project proven wisdom
2. `[Base Scaffold]` — `base_prompt` (applies to all agents)
3. `[Agent Scaffold]` — `@{agent}` (agent-specific prompts)

This means principles rank above scaffolds within the evolved instructions block. A project scaffold can refine or contextualize a principle for local needs.

---

## 6. Principle Distillation

### 6.1 Trigger

During LibraryCurator Phase 3:

1. Query promoted `library_entries`, embed each entry's content on-the-fly using the `EmbeddingProvider`, and compute pairwise cosine similarity in memory (threshold > 0.75). This avoids adding library entries to LanceDB — the entry count will be small enough for in-memory clustering.
2. For clusters with `size >= principle_distill_threshold` (default 3):
   - Check if a principle already covers these entries
   - If not, trigger distillation

### 6.2 Distillation Prompt

```
System: You distill software development principles from proven improvements.
A principle must be:
- Universal (applies regardless of language/framework)
- Actionable (an agent can follow it without additional context)
- Concise (1-3 sentences)
- Non-obvious (not something a competent developer already does by default)

These {N} improvements were independently discovered across {M} projects
and all improved success rates:

{for each entry:}
  Project: {source_project}
  Target: {target}
  Content: {content}
  Evidence: {evidence_score} improvement across {adoption_count} projects

Respond with JSON:
{
  "title": "short label (5-8 words)",
  "body": "the principle text (1-3 sentences)",
  "confidence": 0.0-1.0,
  "reasoning": "why this is universal, not project-specific"
}
```

### 6.3 Lifecycle

- `confidence >= 0.7` → `status: active` (immediately injected into all agents)
- `confidence < 0.7` → `status: candidate` (not injected, re-evaluated when more evidence arrives)
- Ongoing: track cross-project success rates. Improving → increase confidence. Degrading → retire.
- Overlapping active principles → LLM merge into one, retire originals.

### 6.4 Principle File Format

The `library_principles` SQLite table is the authoritative source. Files in `~/.swx/library/principles/` are human-readable mirrors for inspection and git-tracking. The system always loads principles from the database, never from files.

```markdown
---
id: 01ABC...
title: Validate all pathfinding inputs
confidence: 0.85
source_entries: ["01DEF...", "01GHI...", "01JKL..."]
status: active
created_at: 2026-03-15T...
---

Before invoking any pathfinding algorithm, validate that start and end
coordinates are within bounds and on walkable tiles. Implement a maximum
node limit to prevent infinite loops, and return null with a logged
warning when no valid path exists.
```

### 6.5 Retirement

Principles auto-retire when:
- Cross-project success rate drops below `rollback_threshold` (default 10%) over 10+ tasks
- All source library entries have been retired
- A newer principle supersedes it (via merge)

Retired principles kept with `status: retired` for auditability.

---

## 7. CLI & Dashboard

### 7.1 CLI Commands (`swx library`)

```bash
# Browse
swx library list                          # all promoted + candidate entries
swx library list --kind scaffold          # filter by type
swx library list --status candidate       # candidates awaiting validation
swx library show <entry-id>              # full detail

# Principles
swx library principles                    # list active principles
swx library principles --all              # include retired
swx library principle show <id>          # full principle detail

# Adoption
swx library adoptions                     # current project's adoptions
swx library adoptions --project <id>     # specific project

# Manual overrides
swx library retire <entry-id>            # manually retire
swx library promote <evolution-id>       # force-promote local evolution
swx library reject <entry-id>            # reject permanently

# Diagnostics
swx library stats                         # summary statistics
```

### 7.2 Dashboard

**New "Library" tab** with three views:

- **Library Overview** — Grid of entries grouped by kind. Cards show target, evidence score, adoption count, source project. Color-coded by status.
- **Principles Panel** — Active principles ordered by confidence. Shows title, body, confidence bar, source count, adoption breadth.
- **Adoption Flow** — Per-project view: what's adopted, when, before/after success rates.

### 7.3 HTTP API

```
GET  /api/library                    # list entries (?kind=&status= filters)
GET  /api/library/:id                # entry detail
GET  /api/library/principles         # active principles
GET  /api/library/stats              # aggregate statistics
GET  /api/library/adoptions/:project # adoption log
POST /api/library/:id/retire         # manual retire
POST /api/library/:id/promote        # force promote
```

SSE events on `/api/events`:
- `library_promoted { entry_id, kind, target }`
- `library_adopted { entry_id, project_id }`
- `principle_created { principle_id, title }`
- `principle_retired { principle_id, reason }`

---

## 8. Integration Points

### 8.1 Conductor

- **New counter:** `tasks_since_library_curation: u32`, dispatches `LibraryCurateRequest` at `promotion_interval`
- **Adoption check:** `check_and_adopt_library()` before dispatch at all 4 dispatch points
- **Principle injection:** `load_scaffold_context()` extended to include principles (cached, refreshed on `LibraryCurateComplete`)

### 8.2 Evolvers

ScaffoldEvolver and SkillEvolver: populate new `project_id` column on `evolutions` table when writing. No other changes.

### 8.3 ConsolidationAgent

No changes. LibraryCurator uses `EmbeddingProvider` directly for on-the-fly clustering (not SemanticStore). Consolidation continues producing patterns that may enter the library as `Pattern` kind entries.

### 8.4 Store

New `library.rs` module in `swx-store` with CRUD for the three new tables. Requires building an incremental migration runner (currently missing — see Section 1.4) that reads `schema_version` and applies numbered migrations.

### 8.5 LLM Usage

LibraryCurator LLM calls (generalizability scoring, conflict resolution, principle distillation) are lower priority than task execution. The curator should yield between evaluations (e.g., `tokio::task::yield_now()`) to avoid monopolizing the `LlmGateway` during curation cycles with many candidates.

### 8.6 Project Init

After existing steps, call `seed_from_library()` to bootstrap new projects.

### 8.7 Daemon Startup

Spawn `LibraryCurator` alongside existing evolvers. Init `~/.swx/library/` directory tree. Load `LibraryConfig` from `~/.swx/config.toml`.

### 8.8 Dependency Graph

```
swx-core      ← new types (LibraryEntryKind, LibraryEntryStatus, LibraryConfig)
swx-store     ← new module (library.rs), migration, project_id on evolutions
swx-actors    ← new actor (LibraryCurator), Conductor integration
swx-memory    ← unchanged (LibraryCurator uses SemanticStore read-only)
swxd          ← spawn LibraryCurator, init library dir
swx           ← new CLI subcommand (library)
dashboard     ← new Library tab + API integration
```

No new crate needed. Feature addition across existing crates following established patterns.
