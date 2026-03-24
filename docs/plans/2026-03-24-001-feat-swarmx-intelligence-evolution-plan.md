---
title: "feat: SwarmX Intelligence & Evolution Overhaul"
type: feat
status: completed
date: 2026-03-24
deepened: 2026-03-24
origin: docs/ideation/2026-03-24-swarmx-intelligence-ideation.md
---

# SwarmX Intelligence & Evolution Overhaul

## Enhancement Summary

**Deepened on:** 2026-03-24
**Review agents used:** agent-native-reviewer, architecture-strategist, security-sentinel, performance-oracle, pattern-recognition-specialist, code-simplicity-reviewer, best-practices-researcher

### Key Improvements from Review
1. **Phase 1a/1b may already be partially implemented** — Pattern reviewer found existing `context_for_task()` calls and `auto_inject_skills()` in conductor. Scope as "verify and fix" not "build from scratch."
2. **Drop Phase 1c (evolution post-scores)** — YAGNI: building measurement for a loop that has never run. Defer until skills have invocations.
3. **Drop Phase 6c (outcome-based tier adjustment)** — Premature ML feedback loop with zero training data. Start with static 2-tier routing.
4. **Simplify Phase 4 debouncing** — Replace 3-trigger state machine with single end-of-turn check.
5. **Simplify Phase 5b memory pressure** — Drop force-summarize and heap breakdown; just reduce concurrency and stop new tasks.
6. **Replace Phase 7a keyword matching** — Use TaskRouter LLM classification (`needs_planning: bool`) instead of brittle keyword list.
7. **Add explicit `complete_task` tool** — Cross-cutting: agents need an explicit completion signal, not heuristic EndTurn detection.

### Critical Prerequisites (from Architecture Review)
1. **Add `cleanup_task()` to Conductor** — Remove dead entries from in-memory HashMaps on terminal state transitions (prevents unbounded memory growth).
2. **Replace `Arc<Mutex<Store>>` with `Arc<RwLock<Store>>`** — P0 performance fix: read operations currently serialize behind write lock. RwLock allows concurrent reads.
3. **Persist `gate3_failure_count` on Task struct** — Not in Conductor HashMap (survives restart).

### Security Requirements (from Security Review)
1. **CRITICAL: Add auth to HTTP API** before adding hot-reload endpoint (Phase 5c).
2. **CRITICAL: Sanitize memory content** before prompt injection (Phase 1a) — prevent persistent cross-agent prompt injection.
3. **HIGH: Run verification commands through bwrap** (Phase 4) — currently runs bare `sh -c`.
4. **HIGH: Remove `$HOME` read-only mount from bwrap** — exposes SSH keys, API keys, env files.
5. **MEDIUM: Validate model IDs** in hot-reload endpoint against allowlist.

### New Considerations Discovered
- Memory injection should be **async/non-blocking** — embedding API call adds 200-800ms to dispatch (Performance Oracle)
- Add **embedding vector cache** — deduplicate API calls across similar sub-task descriptions (40-60% reduction)
- Consider adding a `request_model_upgrade` tool — let agents signal current model is insufficient (Agent-Native Reviewer)
- Store **tool-call trajectories** in episodic memory for richer future context (SiriuS pattern from research)
- Use **confidence decay** on semantic patterns — reduce confidence each cycle where pattern is not re-confirmed

## Overview

Implement 7 interconnected improvements that transform SwarmX from a system with disconnected evolution components into one that genuinely learns, self-heals, and optimizes over time. The improvements are ordered by dependency: foundational wiring first, then features that build on top.

## Problem Statement

SwarmX has sophisticated architecture for self-improvement (memory, evolution, skills, reflection) but the data flow is broken:
- Memory exists but is never injected into agent prompts
- Skills show 0 invocations — evolution has nothing to optimize
- Evolution `post_score` is always `None` — no measurement of improvement
- Gate 3 retry loops waste hours on typecheck failures agents can't fix
- OOM crashes require manual restart; dashboard dies independently
- Static model routing wastes money or sacrifices quality
- Plans are fixed; no adaptation when execution reveals problems

## Proposed Solution

Seven phases, each building on the previous, transforming SwarmX into a self-improving system:

1. **The Learning Flywheel** — Wire memory→context, skill telemetry, advisory triggers, evolution scoring
2. **Semantic Code Search Tool** — Give agents conceptual code navigation
3. **Gate 3 Circuit Breaker** — Route failures through @debug before retrying
4. **Continuous Verification Stream** — Inline build feedback during execution
5. **Self-Healing Daemon** — Memory pressure management, embedded dashboard, hot-reload config
6. **Adaptive Model Routing** — Dynamic cost-quality optimization based on outcomes
7. **Adaptive Planning** — Mid-execution replanning and complexity-based pipeline skipping

---

## Technical Approach

### Phase 1: The Learning Flywheel

**Goal:** Close the loop so the system actually learns from past tasks.

**Files to modify:**
- `crates/swx-actors/src/conductor.rs` — inject memory context at task dispatch
- `crates/swx-memory/src/lib.rs:107-129` — `context_for_task()` already exists, needs calling
- `crates/swx-actors/src/evolve/skill_evolver.rs:76-91` — wire post-score tracking
- `crates/swx-actors/src/evolve/scaffold_evolver.rs` — same post-score wiring
- `crates/swx-memory/src/skills.rs:200-273` — advisory trigger injection via `for_agent()`
- `crates/swx-actors/src/context_builder.rs` — populate episodic/semantic memory slots
- `crates/swx-actors/src/gatekeeper.rs` — record skill invocation success/failure

**Sub-tasks:**

#### 1a. Memory Context Injection into Agent Prompts
- In `Conductor::handle_task_assign()` (conductor.rs ~line 860), after resolving the worktree path, call `self.memory.context_for_task(task_description, agent_id)`
- Format the result using `format_memory_context()` (already exported from `evolve/mod.rs`)
- Prepend the formatted memory section to the task description before dispatching to the agent
- Also inject at amend dispatch (in `handle_amend()`) so agents get updated context on retry
- **Key constraint:** Memory section should be capped at ~2000 tokens to avoid evicting higher-priority context items

#### 1b. Skill Advisory Triggers at Task Dispatch
- In `Conductor::handle_task_assign()`, after memory injection, call `self.skill_registry.for_agent(agent_id)`
- For each relevant skill, include a one-line summary in the task context: `"Available skill: {name} — {description}. Activate with activate_skill tool."`
- This makes skills visible to agents before Gate 3 mandatory enforcement
- Limit to top 5 most relevant skills (by trigger match against task description keywords)

#### 1c. Evolution Post-Score Tracking
- In `SkillEvolver`, after proposing an evolution, store the current `success_rate` as `pre_score`
- Add a new field `evolution_applied_at_task_count: u32` to track when the evolution was applied
- After N subsequent tasks (e.g., 5), compute new `success_rate` and write it as `post_score`
- In `ScaffoldEvolver`, apply the same pattern
- The auto-rollback mechanism (already in CLAUDE.md architecture) can use `post_score < pre_score - threshold` to trigger rollback

#### 1d. Skill Invocation Telemetry Persistence
- `SkillRegistry::record_invocation()` (skills.rs:224) already updates in-memory counts
- Add persistence: when recording invocation, also write to SQLite via `Store::record_skill_invocation(skill_id, success, agent_id, task_id)`
- Expose via HTTP API: `GET /api/skills` should include `invocation_count`, `success_rate`, `last_invoked_at`
- Dashboard Skills view already fetches this endpoint — data will appear automatically

**Tests:**
- Unit test: `memory_context_injected_into_task_description` — verify format_memory_context output appears in dispatched TaskAssign description
- Unit test: `advisory_skills_included_in_dispatch` — verify skill summaries appear for matching agents
- Unit test: `evolution_post_score_computed_after_n_tasks` — verify pre/post score lifecycle
- Integration test: `skill_invocation_persisted_to_store` — verify counts survive daemon restart

**Success criteria:**
- [ ] `format_memory_context()` called in task dispatch path (or verified already called and working)
- [ ] Agents see relevant past lessons in their first prompt turn
- [ ] Skills show non-zero invocation counts in dashboard
- [ ] Advisory skill summaries visible in agent context

### Phase 1 Research Insights

**Important: Verify before building.** Pattern reviewer found `context_for_task()` and `auto_inject_skills()` may already be called in conductor.rs. Start by tracing execution with logging to confirm whether the wiring exists but fails silently (e.g., `self.memory` is `None`) vs. truly missing.

**Best Practices (from Mem0, LangChain, CrewAI research):**
- Cap memory injection at 2000 tokens. Use a composite relevance score: `0.4 * semantic_similarity + 0.2 * recency + 0.15 * keyword_match + 0.15 * source_priority + 0.1 * confidence`
- Add **confidence decay** to SemanticPattern: multiply confidence by 0.95 each consolidation cycle where the pattern is NOT re-confirmed by new episodes. Prevents zombie patterns.
- Make memory injection **async**: fire embedding + search as a concurrent task, start the agent immediately, inject results before first LLM call. Avoids 200-800ms blocking on dispatch path.
- Add an **embedding vector cache** keyed on text hash (follow ResponseCache pattern in `cache.rs`). Sub-tasks from the same planning pass have similar descriptions — 40-60% cache hit rate expected.

**Agent-Native Pattern (from review):**
- Add a `refresh_context` tool so agents can pull fresh memory mid-execution (not just at dispatch).
- Add a `record_insight` tool so execution agents can write observations mid-task (not just ReflectionAgent post-task).
- Advisory triggers should be informational ("this trigger fired because X changed"), letting the agent decide whether to act.

**Security (CRITICAL):**
- Sanitize all memory fields before prompt injection — strip control characters, limit length.
- Use structural delimiters (XML tags with sentinel) so the model treats memory as data, not instructions.
- Consider a `trusted` flag on episodic memories.

**Performance:**
- Replace `CHARS_PER_TOKEN = 4` heuristic with the `tokenizers` crate for accurate counting.
- Separate episodic query from Mutex-guarded Store (use a read-only SQLite connection).

---

### Phase 2: Semantic Code Search Tool

**Goal:** Give agents natural-language code navigation.

**Files to modify:**
- Create: `crates/swx-actors/src/tools/semantic_search.rs` — new Tool impl
- Modify: `crates/swx-actors/src/tools/mod.rs` — register in `build_execution_tools()`
- Modify: `crates/swxd/src/main.rs` — initialize `RepoIndex` at startup

**Sub-tasks:**

#### 2a. Implement SemanticSearchTool
- Create `SemanticSearchTool` implementing the `Tool` trait
- Input schema: `{ "query": String, "top_k": Option<u32>, "language": Option<String> }`
- Wraps `RepoIndex::search(query, top_k.unwrap_or(5), language)`
- Output: formatted list of matching code snippets with file paths, line ranges, and relevance scores
- Handle the case where `VOYAGE_API_KEY` is not set: fall back to keyword search with a warning

#### 2b. Initialize RepoIndex at Daemon Startup
- In `swxd/src/main.rs`, after resolving project root, create `RepoIndex::new(project_root)`
- Run initial indexing in background: `tokio::spawn(async { repo_index.index_full().await })`
- Pass `Arc<RepoIndex>` to tool builders so `SemanticSearchTool` can access it
- Re-index incrementally when worktree files change (optional, can defer)

#### 2c. Register in Tool Registry
- Add `semantic_search` to `build_execution_tools()` and `build_planning_tools()` (read-only)
- Planning agents benefit from code search during architecture and decomposition

**Tests:**
- Unit test: `semantic_search_tool_returns_results` — mock RepoIndex, verify tool output format
- Unit test: `semantic_search_fallback_to_keyword` — verify graceful degradation without embedding API

**Success criteria:**
- [ ] Agents can call `semantic_search` tool during execution
- [ ] Results include file paths, line numbers, and code snippets
- [ ] Works without VOYAGE_API_KEY (keyword fallback)

### Phase 2 Research Insights

**Agent-Native Pattern:** Expose as a primitive (`search_code_semantic`), not a workflow. Keep existing `search_files` (grep) available — let agents choose. Add a `list_indexed_languages` discovery tool so agents know what is searchable.

**Rich Output Pattern:** Return file path, matched chunk, similarity score, AND surrounding symbol context (function/struct name from tree-sitter). This gives agents enough info to decide whether to `read_file` for more.

**Pattern Concern:** `RepoIndex` indexes the full project, but tools operate within a `Sandbox` path scope. The semantic search tool needs to respect sandbox boundaries — filter results to files within the worktree.

---

### Phase 3: Gate 3 Circuit Breaker with @debug Escalation

**Goal:** Stop wasting tokens on repeated Gate 3 failures.

**Files to modify:**
- `crates/swx-actors/src/conductor.rs` — Gate 3 failure handling path (~line 1383-1503)
- `crates/swx-core/src/config.rs` — add `gate3_debug_threshold: u8` config
- `crates/swx-core/src/task.rs` — add `gate3_failure_count: u8` to Task (or track in Conductor HashMap)

**Sub-tasks:**

#### 3a. Track Gate 3 Failure Count Per Task
- Add `gate3_failures: HashMap<TaskId, u8>` to Conductor struct
- Increment on each Gate 3 failure for the same task
- Reset on successful Gate 3 pass

#### 3b. Route to @debug on Threshold
- In the Gate 3 failure handling path (conductor.rs), after incrementing failure count:
  - If `count < config.gate3_debug_threshold` (default 2): re-dispatch to original agent (current behavior)
  - If `count == config.gate3_debug_threshold`: dispatch to `@debug` agent with:
    - The accumulated Gate 3 failure output (all attempts)
    - The task description and worktree path
    - The git diff of changes made
  - `@debug` agent returns a diagnosis
  - If diagnosis contains "structural" or "unsolvable" markers: escalate to ArbiterHold with the diagnosis
  - Otherwise: append diagnosis to context and re-dispatch to original agent for one final attempt

#### 3c. DebugAgent Enhancement
- Update `DebugAgent` prompt to specifically handle Gate 3 failure diagnosis
- Add instruction: "Analyze the build/typecheck errors. Determine if the issue is: (a) a fixable code error, (b) a missing dependency, (c) a structural problem requiring human intervention. Return a structured diagnosis."

**Tests:**
- Unit test: `gate3_routes_to_debug_after_threshold` — verify debug dispatch on Nth failure
- Unit test: `gate3_resets_count_on_success` — verify count resets
- Unit test: `debug_diagnosis_escalates_structural_problems` — verify ArbiterHold for unsolvable issues

**Success criteria:**
- [ ] Gate 3 failures routed to @debug after N attempts
- [ ] @debug provides structured diagnosis (typed enum, not string matching)
- [ ] Structural problems escalate to ArbiterHold with actionable message
- [ ] Fixable problems get one more attempt with diagnosis context

### Phase 3 Research Insights

**Anti-pattern fix:** Replace string matching (`"structural"`, `"unsolvable"`) with structured JSON output: `{ "fixable": bool, "category": "code_error|missing_dep|structural", "diagnosis": "..." }`. Enforce via response schema. The codebase uses typed enums throughout — string grep is inconsistent.

**State persistence:** Store `gate3_failure_count` on the `Task` struct (like existing `amend_count`), not in a Conductor HashMap. Survives daemon restart. The Task struct already has this pattern.

**Agent-Native Pattern:** Give `@debug` agent write tools (not just read). It should be able to fix simple issues directly. Add a `mark_root_cause` tool so debug insights feed into the Learning Flywheel.

**Performance:** Route `@debug` to a cheaper/faster model (Sonnet, not Opus). The triage call is analytical, not creative. Use `ModelConfig` to override per-call.

**Bound separately:** Give `@debug` its own attempt counter (`max_debug_attempts: 2`) separate from the original agent's `max_amend_attempts`. Prevents debug consuming the amend budget.

---

### Phase 4: Continuous Verification Stream

**Goal:** Agents get instant build feedback during execution, not just at Gate 3.

**Files to modify:**
- `crates/swx-actors/src/tools/runner.rs` — inject verification after write_file/edit_file calls
- `crates/swx-sandbox/src/verification.rs` — add `run_quick_check()` for fast inline verification
- `crates/swx-actors/src/tools/write_file.rs` — emit verification trigger event
- `crates/swx-actors/src/tools/edit_file.rs` — same

**Sub-tasks:**

#### 4a. Add Quick Verification Function
- In `verification.rs`, add `run_quick_check(worktree: &Path) -> Option<String>`
- Detects project type and runs the fastest available check:
  - TypeScript: `npx tsc --noEmit --pretty false` (fastest type-only check)
  - Rust: `cargo check --message-format=short` (no codegen)
  - Python: `python -m py_compile` on changed file
  - Go: `go vet ./...`
- Timeout: 30 seconds max. Returns `None` if no check available or if check passes.
- Returns error output string if check fails.

#### 4b. Inject Verification After File Mutations
- In `AgentRunner`, after processing a `write_file` or `edit_file` tool result:
  - If worktree path is available, call `run_quick_check(worktree)`
  - If check fails, append the error output as an additional system message:
    `"BUILD CHECK FAILED after your last edit:\n{error_output}\nFix these errors before continuing."`
  - This is injected into the LLM conversation BEFORE the next LLM turn
- Configure via `ConductorConfig::inline_verification: bool` (default: true)
- Track verification runs to avoid redundant checks (skip if no files changed since last check)

#### 4c. End-of-Turn Verification (Simplified)
~~Don't run verification after every single file write — use a 3-trigger state machine.~~

**Simplified approach (per code-simplicity review):** Run verification once at the end of each agent tool-use turn, before sending back to LLM, if any write/edit tools were called that turn. This is one `if` statement, not a state machine:

```rust
// In AgentRunner, after processing all tool results for a turn:
if any_writes_this_turn && self.sandbox_root.is_some() {
    if let Some(error) = run_quick_check(self.sandbox_root.as_ref().unwrap()).await {
        messages.push(ChatMessage::system(format!(
            "BUILD CHECK FAILED after your edits:\n{error}\nFix these errors before continuing."
        )));
    }
}
```

Agents typically write 1-5 files per turn then stop to think. Feedback arrives before the next LLM call regardless.

**Tests:**
- Unit test: `quick_check_detects_typescript_errors` — verify tsc error detection
- Unit test: `quick_check_passes_on_valid_code` — verify no false positives
- Unit test: `verification_injected_after_write_turn` — verify error message appears in context

**Success criteria:**
- [ ] Agents see typecheck errors before their next LLM turn
- [ ] Error messages are injected into agent context automatically
- [ ] Configurable per-project (can disable for slow-build projects)

### Phase 4 Research Insights

**Security (HIGH):** Run verification commands through bwrap sandbox, not bare `sh -c`. Currently `verification.rs` uses `Command::new("sh")` with no sandboxing. Agents can write crafted `.swx/verification.toml` files.

**Performance (CRITICAL):** Running `tsc` or `cargo check` after every turn is expensive (seconds to minutes). Mitigations:
- For TypeScript: keep a `tsc --watch` process alive per worktree rather than spawning fresh each time
- For Rust: leverage incremental compilation cache with `--message-format=json`
- Set 30s hard timeout. If verification doesn't complete, skip and continue.

**Pattern concern (from pattern reviewer):** Do NOT emit side-channel events from write_file/edit_file tools. Tools communicate only through return values. The verification check should be triggered by the runner after observing write/edit tool results, not by the tools themselves.

**Best Practice (from Cursor/LSPAI research):** Prioritize error feedback: (1) compilation/type errors, (2) test failures with stack traces (truncated), (3) linter warnings. Always include specific file and line number. Show first error (often root cause) + summary count, not all 200 errors.

---

### Phase 5: Self-Healing Daemon

**Goal:** Eliminate manual operational babysitting.

**Files to modify:**
- `crates/swxd/src/main.rs` — embed dashboard serving, add memory monitoring
- `crates/swxd/src/http.rs` — serve static files from dashboard/dist/
- `crates/swx-llm/src/gateway.rs` — hot-reloadable model routing
- `crates/swx-actors/src/conductor.rs` — adaptive concurrency based on memory pressure
- `crates/swx-git/src/worktree.rs` — add cleanup_stale_worktrees()

**Sub-tasks:**

#### 5a. Embed Dashboard in swxd HTTP Server
- In `http.rs`, add a static file handler that serves files from `dashboard/dist/`
- Use `tower-http::services::ServeDir` (already an axum dependency)
- Serve on the same port (3000) — static files as fallback after `/api/*` routes
- SPA fallback: return `index.html` for any non-API, non-file path
- This eliminates the separate `serve.mjs` process entirely
- Keep `serve.mjs` as an alternative for development

#### 5b. Memory Pressure Monitoring (Simplified)
- Add a background task in `swxd/src/main.rs` that polls `/proc/self/status` (Linux) every 10 seconds
- Extract `VmRSS` (resident set size) and compare against configurable threshold
- When RSS > `memory_pressure_threshold_mb` (default: 4096 MB):
  - Log warning with current RSS and active task count
  - Reduce `agent_semaphore` permits by 1 (min 1)
- When RSS drops below threshold * 0.8:
  - Restore semaphore permits to configured max
- When RSS > `memory_pressure_critical_mb` (default: 6144 MB):
  - **Stop accepting new tasks** (do not try to force-summarize — that requires LLM calls which caused the pressure)
  - Let running agents complete naturally (memory frees as they finish)
  - Log error with RSS and task list

#### 5c. Hot-Reloadable Model Configuration
- Change `LlmGateway.model_routing` from `HashMap<String, String>` to `Arc<RwLock<HashMap<String, String>>>`
- Add `POST /api/config/models` endpoint accepting `{ "agent": "backend", "model": "claude-sonnet-4-6" }`
- Add `GET /api/config/models` returning current routing table
- Gateway's `model_for_agent()` reads through the RwLock
- No daemon restart required

#### 5d. Automatic Worktree Cleanup
- Add `cleanup_stale_worktrees()` to `swx-git/src/worktree.rs`
- Called on daemon startup and periodically (every 30 minutes)
- Criteria for cleanup:
  - Task is in terminal state (Closed, Cancelled) AND worktree age > 1 hour
  - No other non-terminal tasks reference the same worktree
- Log each cleanup with task ID and path
- Never clean worktrees for tasks in InProgress, InReview, Blocked, or ArbiterHold

**Tests:**
- Unit test: `static_file_serving_returns_dashboard` — verify index.html served
- Unit test: `spa_fallback_returns_index` — verify non-API paths get index.html
- Unit test: `model_routing_hot_reload` — verify POST updates routing and GET reflects it
- Unit test: `stale_worktree_cleanup_respects_active_tasks` — verify no cleanup of in-progress tasks
- Integration test: `memory_pressure_reduces_concurrency` — verify semaphore reduction

**Success criteria:**
- [ ] Dashboard accessible on port 3000 (same as API)
- [ ] No separate dashboard process needed
- [ ] Memory pressure reduces concurrency before OOM
- [ ] Model config changeable via API without restart
- [ ] Stale worktrees cleaned up automatically

### Phase 5 Research Insights

**Security (CRITICAL):** Add bearer token auth middleware to HTTP API BEFORE adding hot-reload endpoint. A shared secret from `~/.swx/config.toml` is sufficient. The hot-reload endpoint is effectively a supply-chain attack vector if unauthenticated. Replace `CorsLayer::permissive()` with origin-restricted CORS. Validate model IDs against an allowlist.

**Architecture:** The existing `task_budgets` in `LlmGateway` already uses `RwLock<HashMap>` — model_routing should follow the same pattern. This is established convention in the same struct.

**Performance:** Memory monitoring via `/proc/self/status` is negligible overhead (~0.1ms per poll). The response strategy matters more than monitoring: without clear eviction, monitoring is just alerting.

**Agent-Native Pattern:** Expose health metrics as a tool-queryable resource. If the dashboard shows system health, agents should be able to query it too (`health_check` tool).

---

### Phase 6: Adaptive Cost-Quality Model Routing

**Goal:** Automatically choose the cheapest model that can handle each task.

**Files to modify:**
- `crates/swx-llm/src/gateway.rs` — add complexity-based routing logic
- `crates/swx-actors/src/conductor.rs` — compute task complexity score at dispatch
- `crates/swx-memory/src/episodic.rs` — add query for outcome-by-model
- `crates/swx-core/src/config.rs` — add model tier configuration

**Sub-tasks:**

#### 6a. Static 2-Tier Agent-Role Routing (Simplified)

~~Complex 6-factor scoring with outcome-based adjustment.~~

**Simplified approach (per simplicity review):** Start with static routing by agent pool, not task complexity:

```toml
[llm.model_tiers]
cheap = "minimax/minimax-m2.5"    # planning + assurance agents
expensive = "minimax/minimax-m2.7" # execution agents
```

Resolution in Conductor (keep decision here, not in Gateway):
1. Check per-agent override (existing `model_routing` — highest priority)
2. If agent is in Planning or Assurance pool → use `cheap` tier
3. Otherwise → use `expensive` tier
4. Hot-reload via Phase 5c changes tiers without restart

#### ~~6c. Outcome-Based Tier Adjustment~~ (DEFERRED)

Dropped per simplicity review. Building an ML feedback loop with zero training data is premature. Run static 2-tier routing for a few weeks, then evaluate whether outcome-based adjustment is needed based on actual cost/quality data.

**Tests:**
- Unit test: `model_tier_by_agent_pool` — verify planning agents get cheap model
- Unit test: `per_agent_override_takes_precedence` — verify manual overrides win

**Success criteria:**
- [ ] Planning/assurance agents use cheaper models automatically
- [ ] Execution agents get more capable models
- [ ] Per-agent overrides still work
- [ ] Cost savings measurable via token tracking

---

### Phase 7: Adaptive Planning with Mid-Execution Replanning

**Goal:** Plans evolve as execution reveals reality.

**Files to modify:**
- `crates/swx-actors/src/conductor.rs` — replanning logic on sub-task failure
- `crates/swx-actors/src/agents/planner.rs` — add replan prompt variant
- `crates/swx-core/src/config.rs` — add `auto_replan: bool`, `max_replans: u8`, `skip_planning_threshold`
- `crates/swx-core/src/task.rs` — add `replan_count: u8` field

**Sub-tasks:**

#### 7a. LLM-Based Planning Skip (Simplified)

~~Character length threshold + keyword matching.~~

**Simplified approach (per simplicity review):** Extend the existing `TaskRouter` LLM classification to include a `needs_planning: bool` field in its output schema. The LLM is better at judging task complexity than character counting and keyword matching. You are already paying for the routing call — add one boolean to its output.

```rust
// In TaskRouter response parsing:
struct RoutingDecision {
    agent: AgentId,
    needs_planning: bool,  // NEW: false for simple tasks
}
```

When `needs_planning == false`, skip the spec→architect→planner pipeline and route directly to the execution agent.

#### 7b. Mid-Execution Replanning Trigger
- In Conductor, when a sub-task fails Gate 3 for the 2nd time (after @debug diagnosis from Phase 3):
  - If `@debug` diagnosis indicates "plan is wrong" (e.g., wrong file structure, missing prerequisite):
    - Load the current plan from `planning_state`
    - Create a `ReplanRequest` message to PlannerAgent with:
      - Original spec and architecture
      - Completed sub-tasks and their outcomes
      - Failed sub-task with error context
      - Remaining sub-tasks (to be revised or cancelled)
    - PlannerAgent produces revised sub-task list
    - Cancel remaining unstarted sub-tasks
    - Dispatch new sub-tasks from revised plan
  - Increment `replan_count` on parent task
  - If `replan_count >= max_replans` (default 2): escalate parent to ArbiterHold

#### 7c. PlannerAgent Replan Prompt
- Add a `REPLAN_PROMPT` variant to planner.rs:
  ```
  You are replanning a task after execution revealed problems.

  COMPLETED SUB-TASKS: {completed}
  FAILED SUB-TASK: {failed} with error: {error}
  REMAINING SUB-TASKS: {remaining}

  Produce a revised plan that:
  1. Keeps completed work
  2. Fixes the root cause of the failure
  3. Adjusts remaining sub-tasks based on what we've learned
  4. May add new prerequisite sub-tasks if needed
  ```

**Tests:**
- Unit test: `simple_task_skips_planning` — verify direct routing for short descriptions
- Unit test: `complex_task_triggers_planning` — verify keywords force pipeline
- Unit test: `replan_triggered_on_repeated_gate3_failure` — verify replan dispatch
- Unit test: `replan_cancels_remaining_subtasks` — verify cleanup
- Unit test: `max_replans_escalates_to_arbiter` — verify bail-out

**Success criteria:**
- [ ] Simple tasks complete in minutes, not hours
- [ ] Failed sub-tasks trigger intelligent replanning
- [ ] Replanning preserves completed work
- [ ] Max replan limit prevents infinite loops
- [ ] Parent task completion rate improves significantly

### Phase 7 Research Insights

**Pattern concern (from pattern reviewer):** Replanning needs a new `MessageKind::ReplanRequest` and `MessagePayload::ReplanRequest` — the plan's "Files to modify" section doesn't list `swx-core/src/message.rs`. Add it.

**State machine concern:** Cancelling sub-tasks in `Created` state requires going through `Assigned` first (per state machine). Handle this edge case explicitly.

**Agent-Native Pattern:** Decompose replanning into primitives: `request_replanning`, `update_subtask_estimate`, `cancel_subtask`, `create_subtask`. Let agents signal blockers with a `report_blocker` tool distinct from replanning.

**Replanning should produce a diff, not a replacement.** The PlannerAgent should output what changed and why, not a full new plan. Store plan diffs in episodic memory so the Learning Flywheel captures planning failure patterns.

**SolutionTreeAgent integration:** When replanning identifies multiple viable approaches, consider activating `SolutionTreeAgent` for parallel exploration instead of committing to a single revised plan.

---

## System-Wide Impact

### Interaction Graph
- Phase 1 (Memory) feeds into Phase 6 (Model Routing) — outcome data drives routing decisions
- Phase 3 (Circuit Breaker) feeds into Phase 7 (Replanning) — @debug diagnosis triggers replan
- Phase 4 (Continuous Verification) reduces Phase 3 (Circuit Breaker) invocations — fewer Gate 3 failures
- Phase 2 (Semantic Search) improves Phase 7 (Replanning) — agents find code faster during re-execution

### Error Propagation
- Memory injection failure: graceful degradation (empty context, agent works without memory)
- Semantic search API failure: keyword fallback (already in swx-index)
- Verification timeout: skip and continue (30s timeout, then proceed without feedback)
- Memory pressure monitor failure: log error, continue with static concurrency

### State Lifecycle Risks
- Evolution post-scores require task counting — daemon restart resets counter (acceptable, scores persist in DB)
- Replanning cancels sub-tasks — cancelled tasks must transition cleanly to Cancelled state
- Worktree cleanup must verify no active tasks reference the worktree

---

## Acceptance Criteria

### Functional Requirements
- [ ] Memory context appears in agent prompts on first turn (not just amends)
- [ ] Skill invocation counts persist across daemon restarts
- [ ] Evolution post-scores populated after sufficient tasks
- [ ] `semantic_search` tool available to all execution and planning agents
- [ ] Gate 3 failures route to @debug after configurable threshold
- [ ] Inline verification catches type errors within seconds of file write
- [ ] Dashboard served from swxd without separate process
- [ ] Model routing hot-reloadable via API
- [ ] Simple tasks skip planning pipeline
- [ ] Failed sub-tasks trigger intelligent replanning

### Non-Functional Requirements
- [ ] Memory injection adds <500ms latency to task dispatch
- [ ] Inline verification adds <5s average to file write operations
- [ ] Memory pressure monitoring uses <1% CPU overhead
- [ ] No OOM crashes at pool_size=2 for standard workloads

### Quality Gates
- [ ] All existing tests pass (`cargo test --workspace`)
- [ ] New tests for each phase
- [ ] No regressions in Gate 3/5/6 pipeline
- [ ] Dashboard renders correctly with embedded serving

---

## Dependencies & Prerequisites

- **Phase 1** has no dependencies — can start immediately
- **Phase 2** requires `VOYAGE_API_KEY` for embeddings (keyword fallback without it)
- **Phase 3** depends on Phase 1 (memory context improves @debug agent effectiveness)
- **Phase 4** depends on Phase 3 (circuit breaker catches what inline verification misses)
- **Phase 5** has no dependencies — can run in parallel with Phases 1-4
- **Phase 6** depends on Phase 1 (needs episodic memory for outcome tracking)
- **Phase 7** depends on Phases 3 and 4 (circuit breaker + verification reduce false replan triggers)

**Recommended execution order (revised per architecture review):**

0. **Pre-work:** `cleanup_task()` on terminal states + `Arc<Mutex<Store>>` → `Arc<RwLock<Store>>` + HTTP auth middleware
1. **Phase 2:** Semantic Code Search (lowest risk, immediate value, no Conductor changes)
2. **Phase 1:** Learning Flywheel (verify existing wiring first, then fix/extend)
3. **Phase 5:** Self-Healing Daemon (parallel with Phase 1)
4. **Phase 3:** Gate 3 Circuit Breaker
5. **Phase 6:** Adaptive Model Routing (static 2-tier, quick)
6. **Phase 4:** Continuous Verification (highest risk, do last)
7. **Phase 7:** Adaptive Planning (most complex, requires 3+4 working)

---

## Risk Analysis & Mitigation

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| **Prompt injection via memory** | **Critical** | Medium | Sanitize content, structural delimiters, confidence threshold >0.7 |
| **No auth on hot-reload API** | **Critical** | High | Add bearer token auth before Phase 5c |
| **Sandbox escape via verification** | **High** | Medium | Run verification through bwrap, not bare `sh -c` |
| **$HOME exposed in bwrap** | **High** | High | Mount only toolchain dirs, not all of $HOME |
| **Arc<Mutex<Store>> contention** | **High** | High | Replace with RwLock as pre-work (P0) |
| Memory injection increases prompt cost | Medium | High | Cap memory section at 2000 tokens |
| Inline verification too slow | Medium | Medium | 30s timeout + end-of-turn only + disable flag |
| Replanning loops indefinitely | High | Low | max_replans=2 hard limit |
| Conductor unbounded HashMap growth | Medium | High | Add cleanup_task() on terminal transitions |
| LanceDB filter injection via project_id | High | Low | Validate project_id as ULID format |

---

## Future Considerations

- **Cross-project knowledge transfer** — Once single-project learning works (Phase 1), extend to federated pattern packs (SiriuS experience library pattern)
- **Real-time agent thought streaming** — Once dashboard is embedded (Phase 5), wire StreamFanOut to dashboard via SSE per-task channels
- **Agent confidence scoring** — Extend model routing (Phase 6) with per-response confidence + `request_model_upgrade` tool
- **Execution replay analysis** — Store successful tool-call trajectories in episodic memory (SiriuS partial trajectory extraction)
- **Explicit `complete_task` tool** — Replace heuristic EndTurn detection with agent-invoked completion signal (agent-native pattern)
- **Agent-writable memory** — Add `record_insight` tool so agents can persist observations mid-task
- **Conductor decomposition** — Extract PlanningCoordinator, AssuranceCoordinator, EvolutionCoordinator, WorktreeManager, DispatchCoordinator from the 4900-line Conductor God Object (architecture strategist recommendation)
- **Evaluation harness for ProposeTest tier** — Replay last 3 failing cases against proposed skill edits before applying (DSPy/SiriuS pattern)
- **Outcome-based model routing** (Phase 6c, deferred) — Add when static 2-tier routing has accumulated enough data to justify dynamic adjustment

---

## Sources & References

### Origin
- **Origin document:** [docs/ideation/2026-03-24-swarmx-intelligence-ideation.md](docs/ideation/2026-03-24-swarmx-intelligence-ideation.md) — 7 surviving ideas from 47 candidates, adversarially filtered

### External References (from Research)
- [Mem0: Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413)
- [RouteLLM: Cost-Effective LLM Routing (ICLR 2025)](https://arxiv.org/abs/2406.18665)
- [SiriuS: Self-improving Multi-agent Systems via Bootstrapped Reasoning](https://arxiv.org/abs/2502.04780)
- [AIDE: AI-Driven Exploration in the Space of Code](https://arxiv.org/abs/2502.13138)
- [DSPy: Compiling Declarative Language Model Calls](https://arxiv.org/abs/2310.03714)
- [LSPAI: LSP-based LLM Test Generation (FSE Industry 2025)](http://www.wingtecher.com/themes/WingTecherResearch/assets/papers/paper_from_25/LSPAI_FSE-Industry25.pdf)
- [Reverse Engineering Cursor's LLM Client (TensorZero)](https://www.tensorzero.com/blog/reverse-engineering-cursors-llm-client/)
- [Context Engineering for AI Agents Guide (Mem0)](https://mem0.ai/blog/context-engineering-ai-agents-guide)

### Internal References
- Memory store: `crates/swx-memory/src/lib.rs:107-129` (context_for_task)
- Skill registry: `crates/swx-memory/src/skills.rs:200-273` (for_agent, record_invocation)
- Evolution: `crates/swx-actors/src/evolve/skill_evolver.rs:76-91`
- Conductor dispatch: `crates/swx-actors/src/conductor.rs:860` (handle_task_assign)
- Gate 3: `crates/swx-actors/src/gatekeeper.rs:41-108`
- Agent runner: `crates/swx-actors/src/tools/runner.rs`
- LLM gateway: `crates/swx-llm/src/gateway.rs:76-86` (model_for_agent)
- Repo index: `crates/swx-index/src/lib.rs:70-78` (search)
- Debug agent: `crates/swx-actors/src/agents/debug_agent.rs`
- Verification: `crates/swx-sandbox/src/verification.rs`
- Dashboard: `dashboard/serve.mjs`, `crates/swxd/src/http.rs`
