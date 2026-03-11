# MemoryConsolidator Enhancement Design Spec

> **Sub-project 4 of 5** for the Self-Improvement Engine (PRD §5).
> Dependency order: ~~ReflectionAgent~~ → ~~SkillEvolver~~ → ~~ScaffoldEvolver~~ → **MemoryConsolidator enhancement** → Solution Tree

## Goal

Enhance the existing MemoryConsolidator to run periodically via Conductor trigger, merge new episodes into existing semantic patterns, archive old consolidated episodes, and export patterns as human-readable markdown files.

## Architecture

The enhancement adds a `ConsolidationAgent` actor to the `evolve/` module, following the same fire-and-forget pattern as SkillEvolver and ScaffoldEvolver. It wraps the existing `MemoryStore` consolidation logic and extends it with three new capabilities: pattern merging, episode archival, and markdown export.

The existing `Consolidator` and `MemoryStore::run_consolidation()` remain unchanged — the new agent calls them and then performs the additional steps.

## Components

### 1. ConsolidationAgent Actor

**Location:** `crates/swx-actors/src/evolve/consolidation_agent.rs`

```rust
pub struct ConsolidationAgent {
    state: AgentState,
    memory: MemoryStore,
    config: EvolutionConfig,
    export_path: PathBuf,
}
```

**Actor::handle() flow:**

1. Extract `ConsolidateRequest` payload (return empty vec for non-matching)
2. Call `self.memory.run_consolidation()` — existing logic (cluster episodes → create patterns → mark consolidated)
3. Call `self.memory.merge_similar_patterns()` — NEW: find patterns with cosine similarity >= 0.85 and merge them
4. Call `self.memory.archive_old_episodes(self.config.archive_after_days)` — NEW: mark old episodes
5. Call `export_patterns_markdown(&self.memory, &self.export_path)` — NEW: write markdown files
6. Return `ConsolidateComplete` with counts

### 2. Message Types (swx-core)

Add to `MessageKind` and `MessagePayload`:

```rust
// MessageKind
ConsolidateRequest,
ConsolidateComplete,

// MessagePayload
ConsolidateRequest {
    trigger: String,
    project_id: String,
},
ConsolidateComplete {
    #[serde(default)]
    patterns_created: u32,
    #[serde(default)]
    patterns_merged: u32,
    #[serde(default)]
    episodes_archived: u32,
},
```

### 3. Config Extensions (swx-core)

Add to `EvolutionConfig`:

```rust
#[serde(default = "default_consolidation_interval")]
pub consolidation_interval: u32,  // default: 5
#[serde(default = "default_archive_after_days")]
pub archive_after_days: u32,      // default: 30
```

### 4. Pattern Merging (swx-memory)

Add `merge_similar_patterns()` to `MemoryStore`:

```rust
pub async fn merge_similar_patterns(&self) -> Result<u32, MemoryError>
```

Algorithm:
1. Get all patterns from SemanticStore
2. For each pair of patterns, compute cosine similarity of their vectors
3. If similarity >= 0.85 and they share at least one project:
   - Keep the older pattern (higher observation_count or earlier created_at)
   - Merge: add observation counts, union source_episodes, union projects, recompute confidence, average vectors
   - Delete the newer pattern, update the older one
4. Return count of merged patterns

This ensures that repeated consolidation cycles don't create duplicate near-identical patterns.

### 5. Episode Archival (swx-memory)

Add `archive_old_episodes(days: u32)` to `EpisodicStore`:

```rust
pub async fn archive_old_episodes(&self, days: u32) -> Result<u32, MemoryError>
```

SQL: `UPDATE episodic_memories SET consolidated = 1 WHERE consolidated = 0 AND created_at < datetime('now', '-N days') AND generalizable_lesson IS NOT NULL`

This marks old episodes as consolidated so they don't keep appearing in `unconsolidated()` queries, but does NOT delete them. Episodes without `generalizable_lesson` are left alone since they can't contribute to consolidation anyway.

### 6. Markdown Export (swx-memory)

Add `export_patterns_markdown(path: &Path)` to `MemoryStore`:

```rust
pub async fn export_patterns_markdown(&self, path: &Path) -> Result<usize, MemoryError>
```

For each semantic pattern, write a markdown file:

```markdown
# {pattern_name}

**Confidence:** {confidence:.0%} ({observation_count} observations)
**Last confirmed:** {last_confirmed}
**Projects:** {projects}

## Rule

{rule}

## Description

{description}

## Source Episodes

{source_episodes as bullet list}
```

Files are written to `{path}/{pattern_id}.md`. Existing files are overwritten (idempotent).

### 7. Conductor Integration

Add to Conductor:
- `tasks_since_consolidation: u32` counter field
- `send_consolidate_request()` helper (fire-and-forget pattern)
- Trigger check in `advance_through_gate5()` after evolve checks
- Also increment in `escalate_to_arbiter_hold()` for terminal failures
- Handle `ConsolidateRequest`/`ConsolidateComplete` in message loop

## Data Flow

```
N tasks complete (interval: consolidation_interval)
       │
       ▼
  Conductor ──→ ConsolidateRequest ──→ ConsolidationAgent
                                            │
                                     1. run_consolidation()
                                        (cluster → new patterns → mark episodes)
                                            │
                                     2. merge_similar_patterns()
                                        (deduplicate near-identical patterns)
                                            │
                                     3. archive_old_episodes(30 days)
                                        (mark old episodes consolidated)
                                            │
                                     4. export_patterns_markdown()
                                        (write ~/.swx/memory/patterns/*.md)
                                            │
                                     ConsolidateComplete
```

## Dependencies

- **swx-core**: Message types, EvolutionConfig (extended)
- **swx-memory**: MemoryStore, EpisodicStore, SemanticStore, Consolidator (all existing)
- **swx-actors**: Actor trait, evolve module, Conductor

No new crate dependencies. The ConsolidationAgent holds a `MemoryStore` (which already exists and is constructed in `swxd`).

## Testing Strategy

### Unit Tests
1. Pattern merging: two similar patterns → merged with combined counts
2. Pattern merging: two dissimilar patterns → no merge
3. Episode archival: old episodes marked, recent episodes untouched
4. Markdown export: correct format, idempotent overwrite

### Integration Tests
5. No episodes → 0/0/0 (no-op)
6. Ignores non-consolidate messages
7. Full consolidation cycle with pattern creation
8. Merge with existing similar pattern

## Non-Goals (deferred)

- Confidence decay over time (can be added to merge_similar_patterns later)
- Consolidation triggered by ReflectionAgent directly (PRD mentions this as future)
- A/B testing of consolidation strategies
- `swx memory` CLI for querying patterns
- Pattern deletion or expiration

## File Changes Summary

| Action | File |
|--------|------|
| Modify | `crates/swx-core/src/message.rs` (add Consolidate messages) |
| Modify | `crates/swx-core/src/config.rs` (add consolidation_interval, archive_after_days) |
| (none) | `crates/swx-core/src/agent.rs` — `AgentId::MemoryConsolidator` already exists |
| Create | `crates/swx-actors/src/evolve/consolidation_agent.rs` |
| Modify | `crates/swx-actors/src/evolve/mod.rs` (add consolidation_agent) |
| Modify | `crates/swx-memory/src/lib.rs` (add merge_similar_patterns, export_patterns_markdown) |
| Modify | `crates/swx-memory/src/episodic.rs` (add archive_old_episodes) |
| Modify | `crates/swx-actors/src/conductor.rs` (consolidation trigger) |
| Create | `crates/swx-actors/tests/consolidation_agent_test.rs` |
| Modify | `CLAUDE.md` (update architecture) |
