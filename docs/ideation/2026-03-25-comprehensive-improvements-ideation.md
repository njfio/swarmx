---
date: 2026-03-25
topic: comprehensive-improvements
focus: token efficiency, skills, UI, agent performance, custom agents, communications, everything
---

# Ideation: Comprehensive SwarmX Improvements

## Codebase Context

SwarmX is a 15-crate Rust multi-agent AI system (5242-line Conductor, 20+ agents, 11 skills). Recently shipped: semantic search tool, Gate 3 circuit breaker, continuous verification, self-healing daemon, 2-tier model routing, adaptive planning, learning flywheel, real Perplexity embeddings, automatic skill consolidation. Current run: 22 tasks, code-change-verification at 37 invocations, 6 skills at 0 invocations. Known broken: reflection parsing fails 30%, evolution post_score always None, assurance agents can't read code, no provider failover, token exhaustion = total loss.

## Ranked Ideas

### 1. Structured Reflection with Schema Enforcement
**Description:** Replace free-form JSON reflection with structured output mode. Add deterministic JSON repair for common malformations before LLM retry. Ensure generalizable_lesson is never None.
**Rationale:** 30% parse failure = 1/3 of lessons silently discarded. Cheapest fix that unblocks the entire learning pipeline.
**Downsides:** Structured output may not be available on all models.
**Confidence:** 95%
**Complexity:** Low
**Status:** Unexplored

### 2. Evolution Post-Score Computation
**Description:** After evolution is applied, track next N tasks, compare success rate, write post_score. Auto-rollback if post < pre - threshold.
**Rationale:** Evolution is random drift without measurement. Closes the learning loop everything depends on.
**Downsides:** Small N may produce noisy scores.
**Confidence:** 90%
**Complexity:** Medium
**Status:** Unexplored

### 3. Tool-Call Message Repair Layer
**Description:** Validate conversation history before LLM calls. Detect/repair orphaned tool results from context trimming. Trim at message-pair boundaries.
**Rationale:** Invisible tax on every long-running agent. One fix improves all agents.
**Downsides:** May mask real tool errors.
**Confidence:** 90%
**Complexity:** Medium
**Status:** Unexplored

### 4. Assurance Agents with Tools + Consolidated Triage
**Description:** Give assurance agents read tools. Replace 6-way fan-out with 2-phase: single triage call, then specialized deep-dives only when flagged. Require evidence citations.
**Rationale:** Reviews are rubber-stamps without code access. 6x input duplication is pure waste. Two fixes in one.
**Downsides:** Triage prompt must cover all dimensions carefully.
**Confidence:** 85%
**Complexity:** Medium-High
**Status:** Unexplored

### 5. Checkpoint/Resume for Token Exhaustion
**Description:** Checkpoint agent state at 80% budget. On exhaustion, save to store with BudgetExhausted state. Resume from checkpoint with fresh context.
**Rationale:** Token exhaustion is total loss. Converts catastrophic failure into minor interruption.
**Downsides:** Resume may diverge from original approach.
**Confidence:** 80%
**Complexity:** Medium-High
**Status:** Unexplored

### 6. Custom Agents from Disk (TOML Definitions)
**Description:** .swx/agents/{name}.toml files defining: ID, pool, prompt, tools, ownership, model. Loaded at startup with hot-reload.
**Rationale:** Every project needs domain agents. Currently requires recompiling Rust. Infrastructure already exists (scaffolds, model routing, tool gating).
**Downsides:** Prompt quality depends on user skill.
**Confidence:** 80%
**Complexity:** Medium
**Status:** Unexplored

### 7. Skill Auto-Activation from Output Patterns
**Description:** Output-based skill triggers (not just file-change triggers). Match agent output against patterns: error codes, test failures, security warnings.
**Rationale:** 6 skills have 0 invocations because they're diagnostic skills that should fire on problems, not file changes.
**Downsides:** Pattern matching on LLM output is fuzzy.
**Confidence:** 80%
**Complexity:** Medium
**Status:** Unexplored

### 8. Live Agent Mind Stream in Dashboard
**Description:** Wire StreamFanOut to dashboard SSE. Per-agent real-time terminal showing text deltas, tool calls, results.
**Rationale:** Both ends exist but aren't connected. Transforms dashboard from status board to observability platform.
**Downsides:** High-volume streaming may overwhelm browser with many agents.
**Confidence:** 85%
**Complexity:** Medium
**Status:** Unexplored

### 9. File Content Cache with Hash Deduplication
**Description:** Per-task file cache. Re-reads of unchanged files return synthetic reference. Changed files return diff.
**Rationale:** Agents re-read same files 3-5x. Most mechanically addressable token waste source.
**Downsides:** Cache adds memory. Diffs may confuse some agents.
**Confidence:** 85%
**Complexity:** Low
**Status:** Unexplored

### 10. Cost Tracking Dashboard with Budget Alerts
**Description:** Aggregate tokens per agent/task/model over time. Translate to dollars. Budget alerts at thresholds.
**Rationale:** Users discover costs only at provider billing page. Enables informed model routing and task scoping decisions.
**Downsides:** Model pricing changes frequently.
**Confidence:** 80%
**Complexity:** Medium
**Status:** Unexplored

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | WASM Agent Plugins | Massive scope; disk-defined agents achieve 90% at 10% cost |
| 2 | Conductor Decomposition | 5000-line refactor — dedicated project |
| 3 | Direct Agent Peer Channels | Sub-task decomposition handles coordination |
| 4 | Agent Specialization Learning | Premature — need post-scores first |
| 5 | Agent Templates Marketplace | Premature — need custom agents first |
| 6 | Dashboard Plugin Architecture | Over-engineered for current needs |
| 7 | Custom Quality Gates | 6-gate model works; fix existing gates first |
| 8 | Dispatch Middleware Chain | Abstract before concrete problems solved |
| 9 | Planning Complexity Classifier | Already implemented |
| 10 | Prompt Prefix Caching | Provider-dependent, low leverage |
| 11 | Per-Agent Token Budgets | Checkpoint/resume solves root cause |
| 12 | Skill Composability Pipelines | Need auto-activation first |
| 13 | Skill Script Primitives | Skills don't use scripts yet |
| 14 | Conditional Skill Variants | Over-complicates skill model |
| 15 | A/B Prompt Testing | Scaffolds already augment; full A/B premature |
| 16 | Typed Message Protocol | Messages already typed via MessageKind |
| 17 | Sub-Conductors | Subsumed by conductor decomposition |
| 18 | Context Pruning | Lower leverage than file cache + tool repair |
| 19 | Skill Registry/Marketplace | Premature |
| 20 | Task Creation UI | Standard CRUD, lower leverage |
| 21 | Evolution Approval UI | Most evolutions AutoApply |
| 22 | Agent Workflow Graph | Cosmetic vs intelligence |
| 23 | Model Routing Visualization | Hot-reload API gives control |
| 24 | Cross-Project Learning | Premature until single-project works |
| 25 | Skill Debugger | Lower priority than auto-activation |
| 26 | Project-Local Skills | Lower priority |
| 27 | Agent Skill Creation | Need skills used before agents create new ones |
| 28 | Event Bus/Webhooks | No current external integration need |
| 29 | Project Templates | Nice DX, doesn't improve intelligence |
| 30 | LRU Context Eviction | Subsumed by file cache + tool repair |
| 31 | Dashboard in Binary | Already embedded via ServeDir |
| 32 | Skill Editor UI | Evolution handles editing |

## Session Log
- 2026-03-25: Comprehensive ideation — 48 candidates from 6 agents, 10 survivors after adversarial filtering
