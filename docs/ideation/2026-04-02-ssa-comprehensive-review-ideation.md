---
date: 2026-04-02
topic: ssa-comprehensive-review
focus: Complete review of code, functionality, wiring, gaps, and agentic best practices
---

# Ideation: SSA / SwarmX Comprehensive Review

## Codebase Context

**Project shape**: Rust workspace (14 crates) + React 19 dashboard. Core is `swxd` daemon with HTTP API (~65 endpoints), `conductor.rs` (9,812 lines / 380K — god object), SQLite store (12+ tables), LLM gateway (OpenRouter/Claude/OpenAI + mock + caching + resilience). Skills system (10 skills in `.agents/skills/`, 6 with scripts, 4 prose-only). `agents.md` is 89K master contract defining 16+ agent personas across 4 tiers.

**What's wired and functional**:
- Daemon with full HTTP API, SSE streaming, WebSocket terminal, Prometheus metrics
- Conductor orchestration: task state machine (15+ states), gate enforcement (3/5/6), review/amend cycles, budget tracking, worktree provisioning, startup resume
- LLM integration: 3 providers (OpenRouter, Claude direct, OpenAI OAuth) + mock + caching + resilience (circuit breaker, rate limiter)
- SQLite schema: 12+ tables with views, indexes, triggers
- Evolution system: episodes, patterns (10 with confidence scores), scaffolds (4 evolved workflows)
- Dashboard: React 19 + Zustand + TanStack Query + Tailwind 4

**What's broken or missing** (verified):
- **P0**: ClaudeProvider tool serialization discards `tool_calls`/`tool_results` — entire multi-turn tool-use loop fails with Claude API directly
- Assurance agents (`@tester`, `@reviewer`, `@security`, `@perf`) are text-in/text-out — no tool access, quality gates are theater
- 4 skills remain prose-only (no scripts): `docs-sync`, `external-api-knowledge`, `implementation-strategy`, `pr-draft-summary`
- `conductor.rs` is 9,812 lines — unmaintainable god object (30+ fields, 132 functions, 5,544-line impl block)
- Dependency ordering: `dependency_policy.rs` exists but only used in recovery, not main dispatch
- Memory/evolution: 7,000+ lines of code that compute results no agent ever sees
- No LLM error recovery at agent level — single provider hiccup kills entire agent run
- Worktree cleanup missing — `release()` exists but never called
- Mock provider creates stuck tasks (known issue, documented in memory)
- No CI/CD despite `agents.md` describing it
- Broken directory: `.agents/skills/{code-change-verification` (shell expansion artifact)
- Duplicate repos: `swarmx/` and `swarmx-clean/`
- Duplicate skill dirs: `.agents/skills/` and `agent-skills/`
- Debug agent consumed 7M tokens vs implementation agent 6.8M
- Daemon OOM at 30+ concurrent LLM connections
- Parent task state machine bug (Closed→InProgress illegal transition)
- Planning agents don't receive worktree/codebase context

**Key learnings** (from `.swx/patterns/` and operational runs):
- "Tests ARE the specification" — 100% confidence, 12 observations (strongest signal in entire system)
- Shared types first, integration tests early
- Event-driven architecture for loose coupling
- Never start daemon without real API key
- Process supervisor needed — "daemon seems dead" is #1 complaint
- 90% task completion (18/20) in best 4.5-hour run at pool_size=3

**Causal diagram** (root causes → cascading effects):
```
ClaudeProvider P0 broken
├── Forced single-provider dependency (OpenRouter)
│   └── Single circuit breaker = single point of failure → one hiccup kills ALL agents
├── Tool calls silently dropped → agents can't complete multi-turn loops
│   ├── Assurance agents resort to text-only review (THEATER)
│   │   └── Gate 3/4 verdicts are unfalsifiable opinions → bugs ship
│   └── Debug agent spins endlessly (7M tokens) → budget exhaustion
└── No crash recovery → daemon dies → manual restart → lost context

conductor.rs god object (9812 lines)
├── Dependency ordering can't be safely wired in
├── Every feature change risks breaking everything
├── State machine bugs (Closed→InProgress)
└── No module-level resource isolation → OOM

Memory/evolution disconnected
└── 7000+ lines compute results NO agent sees → same failures repeat → token waste compounds
```

## Ranked Ideas

### 1. LLM Provider Failover + Fix ClaudeProvider Serialization
**Description:** Fix the P0 ClaudeProvider bug where tool_calls/tool_results are silently discarded during message serialization. Add per-provider circuit breakers with automatic failover — when one provider fails, route to the next instead of killing all agents. Currently a single shared CircuitBreaker on LlmGateway poisons all providers when one fails (~30 lines for failover logic).
**Rationale:** Root of every causal chain. Nothing else works if LLM inference is unreliable. Both adversarial critique agents ranked this #1 unanimously. The serialization fix unblocks Claude API direct; the failover prevents any single provider from being a SPOF.
**Downsides:** Failover to a weaker model may produce lower-quality output. Provider APIs have different capability profiles and rate limits.
**Confidence:** 95%
**Complexity:** Low (failover) + Medium (serialization fix)
**Status:** Unexplored

### 2. Assurance Agents Get Real Tool/Sandbox Access
**Description:** Give @tester, @reviewer, @security, @perf actual tool invocation — at minimum read_file, search, list_files, and command with an allowlist. The Actor trait is the same interface for all agents; adding tools is a configuration change, not an architecture change. The swx-sandbox crate already exists with configurable access profiles. The code-change-verification skill has verify.sh (246 lines) — but no agent can currently run it.
**Rationale:** Transforms quality gates from theater to verification. The highest-confidence learning — "tests ARE the specification" (100%, 12 observations) — cannot be enforced if @tester cannot run tests. Every APPROVED verdict from the current system is an unfalsifiable opinion.
**Downsides:** Tool access increases token consumption. Agents with write access could cause damage — needs sandboxing (read-only filesystem except designated output dirs).
**Confidence:** 90%
**Complexity:** Medium
**Status:** Unexplored

### 3. Close the Memory-to-Prompt Loop
**Description:** Wire existing MemoryStore.context_for_task() into ContextBuilder so every agent run gets relevant episodic memories and semantic patterns. Code path partially exists (conductor L1564-1592) but ContextBuilder never calls it. Promote the 100%-confidence "tests ARE specification" pattern to a hardcoded system-prompt directive for all execution agents. Make format_memory_context produce actionable directives ("DO this / AVOID that") rather than passive episode listings.
**Rationale:** 7,000+ lines of memory/evolution code are completely inert. Patterns are written but never read back. Closing this loop means every failure teaches every future task to succeed. The compounding effect is the highest of any candidate.
**Downsides:** Risk of injecting noise if relevance filtering isn't good. Token budget pressure (memory competes with code context). The "what to inject" judgment is non-trivial.
**Confidence:** 75%
**Complexity:** Medium
**Status:** Unexplored

### 4. Agent Budget Caps with Per-Agent-Type Ceilings
**Description:** Add per-agent-type token ceilings. Debug agent gets 500K max, assurance agents 200K each, execution agents get the remainder. gateway.rs already tracks per-agent tokens (agent_tokens), per-task budgets exist, and BudgetExhausted state transition works. Missing piece: per-agent-type ceiling in the budget check.
**Rationale:** Debug agent consumed 7M tokens — more than all implementation combined. Infrastructure is 90% in place. Direct cost control that also creates evolutionary pressure for agents to be efficient and prevents any single malfunctioning agent from consuming the entire session budget.
**Downsides:** Caps set too low cause legitimate failures. Needs data-driven calibration from usage percentiles.
**Confidence:** 90%
**Complexity:** Low
**Status:** Unexplored

### 5. Process Supervisor with Auto-Restart
**Description:** Wrap swxd in a process supervisor (systemd unit or lightweight watchdog). On crash: capture exit code + last N log lines, restart with backoff. The startup_resume_pipeline already handles state recovery from SQLite — missing piece is an automated trigger for that recovery. Add crash counter: >3 restarts in 5 min = stop and alert.
**Rationale:** "Daemon seems dead" is #1 user complaint. Every crash cascades: lost agent context, abandoned worktrees, stuck tasks. Recovery pipeline exists but requires manual invocation. Supervisor transforms "everything stops until human notices" into "brief interruption, automatic recovery."
**Downsides:** Auto-restart can mask bugs by hiding crash-and-restart loops. Needs circuit breaker on restart frequency.
**Confidence:** 85%
**Complexity:** Low
**Status:** Unexplored

### 6. Collapse 16 Agent Personas to 3 Functional Roles
**Description:** Replace 16 named agents with 3 operational modes: Plan, Execute, Verify. Most agent files are identical 169-line boilerplate (a11y, api, backend, data, debug, infra, integrator, migrate, refactor — all exactly 169 lines). The actual differentiation is a system prompt string. Persona-specific knowledge becomes a prompt prefix injected at dispatch time. Removes ~4,000 lines of duplicated Rust, eliminates 16-way routing complexity.
**Rationale:** The 16-agent taxonomy is a fiction — they're enum variants feeding system prompts to one LLM. The taxonomy creates enormous routing complexity for zero actual specialization benefit. Each agent handoff loses context. Three modes would collapse conductor complexity by 60%+ and eliminate phantom coordination overhead.
**Downsides:** Radical restructuring. Invalidates the 89K agents.md taxonomy. High risk of regression. Needs empirical A/B testing to confirm quality doesn't degrade.
**Confidence:** 60%
**Complexity:** High
**Status:** Unexplored

### 7. Dependency-Ordered Task Dispatch
**Description:** Wire existing dependency_policy.rs into the conductor's main dispatch loop. Before dispatching, topological-sort pending tasks by dependency depth. dependency_policy.rs has evaluate_dependency_status() and 7 passing tests — it just isn't called during live dispatch, only during startup recovery.
**Rationale:** Without ordering, agents build against interfaces that don't exist yet, triggering expensive amend cycles. This is a direct contributor to the debug agent's 7M token burn. The mechanism exists and is tested; wiring is straightforward.
**Downsides:** Introduces scheduling latency. May starve independent tasks waiting behind a slow dependency chain.
**Confidence:** 85%
**Complexity:** Low-Medium
**Status:** Unexplored

## Also-Do Items (not strategic, just fix)

These are not ideation candidates but confirmed issues to fix immediately:
- **Worktree GC**: `release()` exists, never called. Add 3-line hook on terminal task states.
- **Remove duplicates**: Delete `agent-skills/` (mirror), `{code-change-verification` (broken dir), decide canonical between `swarmx/` and `swarmx-clean/`.
- **Stale files**: Remove `swarmx/src/game/` and `swarmx/src/types/` TypeScript remnants.

## Implementation Order

```
Phase 1: Fix the Engine          Phase 2: Make Quality Real       Phase 3: Simplify
├─ #1 Provider Failover (P0)     ├─ #2 Assurance Tool Access      ├─ #6 Collapse to 3 Roles
├─ #4 Budget Caps                ├─ #3 Memory→Prompt Loop         └─ (conductor decomp
├─ #5 Process Supervisor         └─ #7 Dependency Ordering            falls out naturally)
└─ Also-do items (GC, dupes)
```

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | Conductor decomposition (standalone) | Subsumed by collapse-to-3-roles; "comfort refactor while engine is on fire" |
| 2 | Checkpoint/WAL for crash recovery | Prerequisite is conductor decomp; "generalize" is scope creep |
| 3 | Replace agents.md format (prose→TOML) | Wrong problem — issue is disconnection from code, not file format |
| 4 | Observability / causal tracing | Premature — fix the core loop before instrumenting broken paths |
| 5 | Structured handoff contracts | Typed schemas irrelevant until agents produce reliable output (P0) |
| 6 | Self-healing CI dogfooding SwarmX | Three hard prerequisites unmet (working assurance, tool access, stable daemon) |
| 7 | Continuous assertions instead of gates | Can't replace gates with assertions when neither fully works yet |
| 8 | Planning agents get codebase context | Subsumed by collapse-to-3-roles (same context does planning + execution) |
| 9 | Remove duplicate directories | Free 5-minute win, not strategic — moved to Also-Do |
| 10 | Deterministic replay mode | No infrastructure; multi-month build for debugging luxury |
| 11 | Cascading failure containment | Underspecified — what are the actual blast radius policies? |
| 12 | Codebase-first not spec-first | Philosophical reorientation, not actionable |
| 13 | Single-agent hypothesis test | Diagnostic experiment, not an improvement — run informally |
| 14 | Script-backed skills (standalone) | 6/11 already have scripts; gap is agents can't run them (#2 fixes this) |
| 15 | Worktree GC | A bug fix, not an idea — moved to Also-Do |

## Session Log
- 2026-04-02: Initial ideation — 48 raw ideas generated across 6 frames (pain/friction, missing capability, inversion/removal, assumption-breaking, leverage/compounding, edge cases/power users), 22 unique after dedup, 7 survived adversarial filtering by 2 critique agents (pragmatist + systems thinker). LeCun-style world model analysis applied per user request.
