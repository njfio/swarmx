---
date: 2026-04-02
topic: ssa-verified-deep-review
focus: Verified-from-source comprehensive review for state-of-the-art autonomous agentic system
---

# Ideation: SSA / SwarmX Verified Deep Review (Round 2)

## Corrections from Round 1

This round corrected 6 false claims from the initial ideation (2026-04-02-ssa-comprehensive-review):

| Round 1 Claim | Correction |
|---|---|
| "Memory/evolution disconnected from prompts" | WRONG. `context_for_task()` IS called at conductor L1574-1590 and L2300-2321 |
| "Assurance agents can't execute tools" | PARTIALLY WRONG. With worktree: they DO have tools. Only the no-worktree fallback is toolless |
| "Dependency ordering not enforced" | WRONG. Dependencies ARE enforced via event-driven blocking/unblocking at dispatch |
| "Evolution system dead code" | WRONG. ReflectionAgent, SkillEvolver, ScaffoldEvolver, ConsolidationAgent all spawn and run |
| "6 skills have scripts" | WRONG. ZERO skills have scripts. All 18 are prose-only |
| "ClaudeProvider P0" | IRRELEVANT. User uses GPT-5.x via OpenAI OAuth, not Claude |
| "SolutionTreeAgent dead code" | WRONG. Actively wired into conductor L888, L5489-5507 |
| "O(n) task scans in hot paths" | WRONG. SQLite uses WHERE clauses, not full scans |

## Codebase Context (Verified from Source)

**Project shape**: Rust workspace (14 crates) + React 19 dashboard. Core daemon (`swxd`) with HTTP API (~29 endpoint groups), `conductor.rs` (9,812 lines), SQLite store, LLM gateway (OpenAI OAuth primary, OpenRouter fallback). 18 skills (all prose-only). 29+ registered agents.

**Models in use**: gpt-5.4 (planning/assurance), gpt-5.3-codex (coding), gpt-5.4-mini (everything else) — all via OpenAI OAuth (`~/.codex/auth.json`).

**What's ACTUALLY working** (verified from source):
- Full tool loop: streaming, file caching (LRU/50), loop detection (3 repeats → correction, 3 corrections → stop), context compression (summarizer + trim + dedup)
- Budget monitoring: 80% warning injection, 95% checkpoint save, per-task budgets
- Build verification: quick-check after every write, full verification post-loop
- Planning pipeline: Gate 1/2 validation with retry/escalation
- Dependency enforcement: event-driven blocking/unblocking at dispatch
- Memory connected: `context_for_task()` at dispatch + amend returns episodes + patterns + skills
- Evolution live: ReflectionAgent, SkillEvolver, ScaffoldEvolver, ConsolidationAgent all spawned
- OpenAI OAuth: solid (orphan pruning, proper SSE streaming, JWT refresh with 5-min buffer)
- Dashboard: 7 views, SSE events, WebSocket streaming, typed API client
- Recovery: two-layer (recover_tasks + replay_startup_dispatch_plan)
- Agent pooling with sticky routing, idempotent state transitions, pending-sends queue

**What's VERIFIED broken/missing:**

Bugs:
1. `price_per_token()` — no gpt-5.* entries, all models default to Sonnet pricing ($3/$15)
2. `set_session_budget()` — documented no-op (runtime budget updates silently ignored)
3. Circuit breaker + rate limiter shared across ALL providers
4. Retry doesn't classify errors (401 auth retried like 503 transient)
5. OpenRouter non-streaming (fakes stream over completed response)
6. `semantic_search` tool always gets `repo_index=None` — dead tool
7. QA agent has no read_file/list_files/search_files (deliberate but limiting)
8. Non-matching message payloads silently return empty vec
9. Gate 3 passes without verification.toml (permissive default)
10. Gate 6 skips entirely without worktree path
11. Budget exhaustion detected by string matching on summary text
12. ArbiterHold auto-overrideable by slow-completing agent
13. `blocks` field on Task defined but never populated
14. `ASSURANCE_EMPTY_CHECK` prompt constant exists but never used
15. `reviewer::run_single_llm_call` hardcodes "reviewer" as agent name for all assurance agents in toolless path

Design gaps:
1. ALL 18 skills are prose-only — ZERO scripts/ directories
2. ContextBuilder priorities 4-8 (FilesToModify, Interfaces, ReferencedFiles, AdjacentCode, CodeIntelligence) NEVER populated
3. Toolless assurance fallback silently swallows ToolUse and Error events
4. LLM router burns a full LLM call per dispatch for agent classification
5. Sandbox bwrap available but unused in agent execution paths

**Verified causal diagram:**
```
ContextBuilder priorities 4-8 never populated
├── Agents start BLIND (only task desc + memory + skills + scaffolds)
├── Must spend tool-loop iterations discovering code
│   ├── More tokens, higher cost, slower completion
│   └── More chances for wrong path → gate failures
└── swx-intel + swx-index exist but aren't wired into dispatch

LLM router on every dispatch
├── Full LLM round-trip to parse one agent name
├── 4-fallback parser compensates for LLM output variance
└── Hint-based routing already works (planning assigns agents)

Zero skills have scripts
├── All verification LLM-interpreted (non-deterministic)
├── verification.rs compensates but skill activation is advisory
└── Gate 3 passes without verification.toml (permissive)

Shared circuit breaker
├── One provider hiccup → ALL providers blocked
├── 401 retried same as 503
└── Rate limiter also shared (10 concurrent across ALL)

Cost tracking wrong
├── Budget warnings at wrong thresholds
└── set_session_budget() is a no-op
```

## Ranked Ideas

### 1. Wire ContextBuilder Priorities 4-8 into Agent Dispatch
**Description:** Connect swx-intel (tree-sitter code intelligence) and swx-index into the ContextBuilder dispatch path. The builder has fully implemented methods for `file_to_modify()`, `interface_definition()`, `referenced_file()`, `adjacent_code()`, `code_intelligence()` (context_builder.rs L149-187). The conductor at L1556-1624 never calls them. Wire them so agents receive relevant code context at dispatch.
**Rationale:** Single highest-leverage change. Agents currently start blind — must spend multiple tool-loop iterations discovering code the system already knows about. This wastes tokens, adds latency, and increases wrong-path risk. Infrastructure exists on both ends (swx-intel, swx-index, ContextBuilder methods) — it's a wiring gap.
**Downsides:** Token budget pressure, needs relevance heuristics, could bloat prompts for smaller context models.
**Confidence:** 92%
**Complexity:** Medium
**Status:** Unexplored

### 2. Replace LLM Router with Deterministic Dispatch
**Description:** Delete TaskRouter::classify (router.rs L19-108) which makes a full LLM streaming call to guess agent assignment. Replace with deterministic routing: planning pipeline already assigns agents, hint-based routing already works. For unhinted tasks, use keyword/regex matching against agent_domain descriptions. Fall back to Backend as last resort.
**Rationale:** Eliminates an LLM round-trip from every task dispatch. The 4-fallback parser (`parse_agent_from_response` L113-151) compensating for LLM output variance is a code smell — deterministic routing removes an entire class of failures.
**Downsides:** Edge cases for novel task descriptions. Needs good heuristic for unclassifiable tasks.
**Confidence:** 85%
**Complexity:** Low-Medium
**Status:** Unexplored

### 3. Implement Executable Skill Scripts
**Description:** Add scripts/ directories to skills, starting with code-change-verification. Extract the bash commands already embedded in its SKILL.md markdown into real scripts/run.sh. GateKeeper has invoke_skill_with_scripts infrastructure (gatekeeper.rs L780-845), SkillRegistry loads scripts from disk — only the scripts themselves are missing.
**Rationale:** "Scripts handle mechanics, the model handles judgment" is 100% aspirational — zero of 18 skills have scripts. A shell script running `cargo fmt --check && cargo clippy && cargo test` is deterministic, fast, and free of LLM cost. The invocation infrastructure is built and tested.
**Downsides:** Scripts are project-specific. Need parameterization or auto-detection (verification.rs already does this).
**Confidence:** 88%
**Complexity:** Low-Medium
**Status:** Unexplored

### 4. Fix QA and Assurance Tool Gaps
**Description:** Add read_file, list_files, search_files to QA agent's tool set. Prevent assurance agents from producing "approved" verdicts on the toolless fallback path — either queue for worktree or fail with explicit "review not performed" status.
**Rationale:** QA is the last gate before merge but can't read code directly (uses run_command + cat as workaround). The toolless reviewer/tester fallback silently swallows ToolUse/Error events, producing hallucinated reviews. An "approved" from this path is false confidence.
**Downsides:** QA no-read was deliberate design. Adding tools may blur role boundaries. Blocking on worktree could slow pipeline.
**Confidence:** 82%
**Complexity:** Low
**Status:** Unexplored

### 5. Per-Provider Circuit Breakers with Error Classification
**Description:** Replace single shared Arc<CircuitBreaker> with per-provider instances. Add error classification to with_retry: auth errors (401/403) fail immediately, context-length errors (400) fail immediately, only 5xx and network errors retry. Make rate limiter per-provider.
**Rationale:** OpenAI OAuth hiccup trips shared breaker and blocks OpenRouter too — correlated failure from independent providers. Retrying 401s wastes time and risks lockout. Less critical when running one provider, but essential for batch runs and provider outages.
**Downsides:** More state to monitor. Error classification requires mapping provider-specific formats.
**Confidence:** 80%
**Complexity:** Medium
**Status:** Unexplored

### 6. Fast Path for Trivial Tasks
**Description:** Bundle two optimizations: (a) skip planning pipeline (Gates 1-2) for single-file changes, bug fixes, docs updates; (b) for subtasks, make Gate 3 verification the only assurance checkpoint — skip multi-agent review. The conductor's needs_planning (L226-244) and relevance-skip tests (L9779-9819) partially implement this.
**Rationale:** Planning pipeline burns 3 LLM calls before any code. Multi-agent review burns 4+ LLM calls per subtask. For "fix typo in README" this is 7+ wasted LLM calls. Gate 3's build verification (deterministic) catches most real issues.
**Downsides:** Needs reliable simplicity classifier. Risk of skipping review on a deceptively complex task.
**Confidence:** 72%
**Complexity:** Medium
**Status:** Unexplored

### 7. Fix Cost Tracking for GPT-5.x Models
**Description:** Add gpt-5 entries to price_per_token() (gateway.rs L19-36). Differentiate gpt-5.4, gpt-5.3-codex, gpt-5.4-mini. Fix set_session_budget() no-op (L376-386) — implement with atomic interior mutability or remove the method.
**Rationale:** ALL cost tracking wrong. Budget warnings fire at incorrect thresholds. $5 warn / $20 limit may trigger early or late. Overnight batch runs may halt prematurely or overspend.
**Downsides:** None significant. Verified bug fix.
**Confidence:** 95%
**Complexity:** Low
**Status:** Unexplored

## Also-Do Items (Quick Fixes)

- Fix `ASSURANCE_EMPTY_CHECK` — either wire it into agents or delete the dead constant
- Fix reviewer toolless path agent name attribution (hardcoded "reviewer" for all assurance agents)
- Fix `blocks` field on Task — either populate it or remove the field
- Remove `{code-change-verification` broken directory
- Delete `agent-skills/` mirror directory

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | Task index for O(n) scans | FALSE PREMISE — SQLite uses WHERE clauses |
| 2 | Delete SolutionTreeAgent | FALSE PREMISE — it's live and wired |
| 3 | Surface streaming in dashboard | Observability polish, doesn't increase autonomy |
| 4 | Typed dispatch errors | Incremental type safety, not capability improvement |
| 5 | Predictive context pre-warming | Fix #1 first, then measure if needed |
| 6 | Skill composition/chaining | No skills have scripts yet — premature |
| 7 | Adaptive provider routing | User runs one provider — not a real problem |
| 8 | Worktree pool | No evidence worktree creation is a bottleneck |
| 9 | Dead-letter queue | Recovery system already handles this |
| 10 | Push context, remove read tools | Would break agent autonomy for investigation |
| 11 | Persist assurance state | Valid but lower leverage than top 7 |
| 12 | Conductor decomposition | Valid but zero user-facing capability — do after #1-#6 |
| 13 | Collapse agent taxonomy | Maintenance hygiene, doesn't change runtime behavior |
| 14 | Activate bwrap sandbox | Safety concern, not autonomy improvement |

## Implementation Order

```
Tier 1: Quick wins (days)           Tier 2: Core capability (weeks)     Tier 3: Optimization
├─ #7 Fix cost tracking             ├─ #1 Wire ContextBuilder 4-8       ├─ #6 Fast path for
├─ #4 Fix QA tool gaps              ├─ #2 Deterministic router              trivial tasks
└─ #3 First skill script            └─ #5 Per-provider resilience
    (code-change-verification)
```

## Session Log
- 2026-04-02: Round 1 ideation — 48 raw ideas, 7 survivors, later found 6 false claims
- 2026-04-02: Round 2 ideation — 36 raw ideas across 3 frames (verified grounding), 22 after dedup, 7 survived adversarial filtering. Corrected 8 false findings from Round 1 and prior reviews. LeCun-style world model analysis applied.
