---
title: "feat: Comprehensive SwarmX Improvements — 10 Survivor Candidates"
type: feat
status: completed
date: 2026-03-24
deepened: 2026-03-25
origin: docs/ideation/2026-03-25-comprehensive-improvements-ideation.md
---

# Comprehensive SwarmX Improvements

## Enhancement Summary

**Deepened on:** 2026-03-25
**Review agents used:** architecture-strategist, performance-oracle, security-sentinel, code-simplicity-reviewer, agent-native-architecture

### Critical Changes from Review

**Items REVISED:**
1. **Item 1 (JSON repair):** Simplify — use structured output mode + one retry, drop regex fallback
2. **Item 2 (Post-scores):** DEFER ENTIRELY — premature measurement system with no data. Manual spot-checking for v1
3. **Item 3 (Message repair):** Move to insertion-time repair, NOT pre-call scan. Also: repair-on-error-only for LLM calls
4. **Item 4 (Assurance):** SPLIT into 4a (give tools) + remove triage phase (over-engineered). Keep simple fan-out. Add `complete_review` tool
5. **Item 5 (Checkpoint):** SIMPLIFY to JSON file dump, not DB table + REST endpoint
6. **Item 6 (File cache):** Use mtime+size instead of sha256 (1000x faster, same correctness)
7. **Item 7 (Skill output triggers):** DEFER — violates agent autonomy. Instead, improve skill discovery tools (`list_skills`, `activate_skill`) so agents choose
8. **Item 8 (Custom agents):** Cut hot-reload, startup-only loading for v1
9. **Item 9 (Streaming):** Plain text streaming, cut typewriter/cards for v1
10. **Item 10 (Cost tracking):** Text summary + log, cut sparklines/charts for v1

**Security prerequisites (MUST do first):**
- Add bearer token auth to HTTP API before any streaming/hot-reload endpoints go live
- Remove `$HOME` read-only mount from bwrap — leaks SSH keys, API keys
- Route `run_command` through bwrap sandbox

**Architecture prerequisites:**
- Add `complete_task` / `complete_review` explicit completion tools (cross-cutting)
- Add `list_skills` + `activate_skill` discovery tools (replaces Item 7's forced injection)

**Revised execution order (per performance review):**
1 → 3 → 6 → 8 → 9+10 → 4a → 5 (items 2 and 7 deferred)

### Research Insights (from deep-dive round 2)

**Item 1 — Use `llm_json` crate + OpenRouter Response Healing:**
- `llm_json` (crates.io, 17K downloads): purpose-built for LLM output repair. Handles unquoted keys, single quotes, trailing commas, missing brackets, markdown fences. Use as Tier 2 after strict parse fails.
- OpenRouter Response Healing plugin: add `"plugins": [{"id": "response-healing"}]` to non-streaming requests for automatic JSON fix (80-99% defect reduction). Non-streaming only.
- Tiered approach: structured output mode → `llm_json::repair_json()` → retry with error feedback → graceful degradation.

**Item 3 — Atomic tool-call trimming (Pipecat pattern):**
- No framework handles orphaned tool results correctly. Pipecat (PR #3937) implemented `_find_safe_summary_boundary()` — walks backward past tool-related messages, treating tool-call + results as atomic units.
- Fix at trim time, not pre-call: when `trim_context()` removes messages, walk boundary backward past any tool-call/result pairs. Never split an atomic pair.

**Item 4a — Assurance tools (CrewAI pattern):**
- Review agents get: `read_file`, `list_files`, `search_files`, `semantic_search` + `complete_review` tool
- Explicit `complete_review` tool forces structured output (approve/request-changes + findings). AutoGen calls this `FunctionCallTermination`.
- Do NOT add `run_command` or `write_file` to review agents. Defense in depth.

**Item 5 — Checkpoint as JSON file (LangGraph-informed simplification):**
- LangGraph uses 3-table schema with MessagePack serialization — overkill for our needs.
- AutoGen uses `save_state() -> dict` manually. Our equivalent: `serde_json::to_writer(File::create("~/.swx/checkpoints/{task_id}.json"), &checkpoint)`.
- Checkpoint content: conversation summary (not full history), files written, git diff, remaining plan, iteration count.

**Item 8 — Agent definitions as Markdown + YAML frontmatter:**
- Claude Code uses exactly this pattern (`.claude/agents/*.md`). Fields: name, description, tools, model, maxTurns, memory, etc. Body = system prompt.
- Better than TOML for agents because system prompts are primarily natural language.
- Use `.swx/agents/{name}.md` format, matching Claude Code's proven convention.

**Item 9 — SSE: Follow Vercel AI SDK event protocol:**
- Event types: `text-delta`, `tool-input-start/delta/available`, `tool-output-available`, `start-step/finish-step`, `error`, `finish`.
- React consumer: Zustand store + EventSource. Throttle updates to 50-100ms via `requestAnimationFrame`.
- Pre-serialize events once, broadcast `Arc<String>` not `StreamEvent` (avoids N redundant serializations).

**Item 10 — Cost: Capture from OpenRouter response:**
- OpenRouter `/api/v1/generation?id={id}` returns `total_cost` per request.
- Simpler: compute from `tokens_prompt * price_per_input + tokens_completion * price_per_output`.
- Use integer microcents (u64) for accumulation, not f64. Convert to dollars only for display.

**Security — Concrete Rust patterns:**
- `middleware::from_fn_with_state` for bearer auth on axum 0.8. Split router into public (health) + protected (everything else).
- `secrecy` crate v0.10: `SecretString` with zeroize-on-drop. Add `subtle::ConstantTimeEq` for timing-safe comparison.
- bwrap: `--tmpfs $HOME` first, then `--ro-bind` only `.cargo/bin`, `.rustup`, `.nvm`, `.local/bin`. Never mount `.ssh`, `.gnupg`, `.aws`.
- Route `RunCommandTool` through existing `run_sandboxed()` with agent's `SandboxProfile`.

### Estimated Scope Reduction: ~50% of original plan

## Overview

Implement 8 surviving items (2 deferred) from the comprehensive ideation, aggressively simplified per review feedback. Focus on "stupidest thing that works" for each item.

## Problem Statement

SwarmX has a sophisticated self-improvement architecture but critical data-flow gaps prevent it from working:
- 30% of reflection lessons are silently discarded (JSON parse failures)
- Evolution proposes changes but never measures results (post_score always None)
- Context trimming creates orphaned tool results that confuse agents
- Assurance agents can't read code (rubber-stamp reviews wasting 5x token duplication)
- Token exhaustion means total loss of partial work
- 6 of 11 skills have 0 invocations (wrong trigger model)
- No cost visibility, no real-time agent streaming, no custom agents

## Proposed Solution

10 improvements in 4 phases, ordered by dependency:

**Phase A — Foundation Fixes (unblock the learning pipeline):**
1. Structured Reflection with JSON Repair
2. Evolution Post-Score Computation
3. Tool-Call Message Repair Layer

**Phase B — Quality & Efficiency:**
4. Assurance Agents with Tools + Consolidated Triage
5. Checkpoint/Resume for Token Exhaustion
6. File Content Cache with Hash Deduplication

**Phase C — Extensibility:**
7. Skill Auto-Activation from Output Patterns
8. Custom Agents from Disk (TOML Definitions)

**Phase D — Observability:**
9. Live Agent Mind Stream in Dashboard
10. Cost Tracking Dashboard with Budget Alerts

---

## Technical Approach

### Item 1: Structured Reflection with JSON Repair

**Goal:** Stop losing 30% of reflection lessons.

**Files:**
- `crates/swx-actors/src/evolve/reflection.rs` — `parse_reflection()` function + system prompt
- `crates/swx-llm/src/provider.rs` — check if structured output mode available

**Approach:**
1. Add a `repair_json(raw: &str) -> Option<String>` function that handles:
   - Markdown code fence wrapping (```` ```json ... ``` ````)
   - Trailing commas (`{..., }`)
   - Single-quoted strings
   - Missing closing braces (count openers vs closers, append missing)
   - Leading prose before the JSON object (find first `{`)
2. In `parse_reflection()`, call `repair_json()` before `serde_json::from_str()`
3. If repair still fails, retry with a constrained prompt: "Fix this JSON, output ONLY valid JSON: {raw_output}"
4. If retry also fails, extract `generalizable_lesson` via regex: look for `"generalizable_lesson"\s*:\s*"([^"]+)"`
5. **Never** set `generalizable_lesson: None` — always extract something, even if it's the first sentence of the raw output

**Tests:**
- `repair_json_strips_fences` — input wrapped in ```json fences
- `repair_json_fixes_trailing_comma` — `{"a": 1,}` → `{"a": 1}`
- `repair_json_finds_object_in_prose` — "Here's the JSON: {..." → extracts object
- `parse_reflection_never_returns_none_lesson` — verify generalizable_lesson is always Some

**Verification:** Run 10 sample reflection prompts through the pipeline, confirm 0% None lessons.

---

### Item 2: Evolution Post-Score Computation

**Goal:** Close the learning feedback loop.

**Files:**
- `crates/swx-actors/src/conductor.rs` — evolution monitoring section
- `crates/swx-actors/src/evolve/skill_evolver.rs` — pre_score reading
- `crates/swx-store/src/evolutions.rs` — `update_evolution_status()` with post_score

**Approach:**
1. In Conductor, when an evolution is applied (status=`applied`), record `applied_at_task_count = self.total_tasks_completed`
2. In the existing `EvolutionMonitor` struct, track per-evolution: `{ evolution_id, skill_id, applied_at_task_count, successes, failures }`
3. After each task completes that invokes the evolved skill:
   - Increment `successes` or `failures` based on Gate 3 pass/fail
4. When `successes + failures >= 5` (minimum sample size):
   - Compute `post_score = successes as f32 / (successes + failures) as f32`
   - Call `store.update_evolution_status(evolution_id, "measured", Some(post_score))`
   - If `post_score < pre_score - 0.2`: trigger auto-rollback via existing `rollback_skill_evolution()`
   - Log: `"evolution {id} measured: pre={pre_score}, post={post_score}, verdict={keep|rollback}"`
5. Remove evolution from active monitoring after measurement

**Tests:**
- `post_score_computed_after_5_tasks` — verify score computation
- `auto_rollback_on_regression` — verify rollback when post < pre - 0.2
- `evolution_removed_from_monitor_after_measurement` — verify cleanup

**Verification:** Apply a test evolution, run 5 tasks, confirm post_score appears in `swx evolve show`.

---

### Item 3: Tool-Call Message Repair Layer

**Goal:** Eliminate orphaned tool results that confuse LLMs.

**Files:**
- `crates/swx-actors/src/tools/runner.rs` — before each LLM call
- `crates/swx-llm/src/provider.rs` — `ChatMessage` types

**Approach:**
1. Add `fn repair_tool_call_integrity(messages: &mut Vec<ChatMessage>)` in runner.rs
2. Before every `gateway.chat()` call, run the repair function
3. The repair function:
   - Scans for `ToolResult` messages and validates each has a preceding `ToolCall` with matching `tool_call_id`
   - Scans for `ToolCall` messages and validates each has a following `ToolResult`
   - Orphaned `ToolResult` (no matching call): remove from messages
   - Orphaned `ToolCall` (no matching result): insert synthetic result: `"[tool result unavailable — context was trimmed]"`
   - Log each repair: `"repaired orphaned tool_result for {tool_call_id}"`
4. Also fix `trim_context()` to trim at message-pair boundaries: when removing an assistant message with tool_calls, also remove the subsequent tool_result messages

**Tests:**
- `repair_removes_orphaned_tool_results` — orphan removed
- `repair_adds_synthetic_for_missing_results` — synthetic inserted
- `trim_context_preserves_tool_pairs` — verify pair-boundary trimming
- `no_repair_needed_on_clean_history` — verify no-op on valid messages

**Verification:** Run a task to 40+ iterations, confirm zero "tool call result does not follow tool call" errors from OpenRouter.

---

### Item 4: Assurance Agents with Tools + Consolidated Triage

**Goal:** Make reviews real AND cut assurance token cost by 60-80%.

**Files:**
- `crates/swx-actors/src/agents/reviewer.rs` — convert to AgentRunner with tools
- `crates/swx-actors/src/agents/tester.rs` — same
- `crates/swx-actors/src/agents/security.rs` — same
- `crates/swx-actors/src/agents/perf.rs` — same
- `crates/swx-actors/src/agents/docs_agent.rs` — same
- `crates/swx-actors/src/conductor.rs` — replace 6-way fan-out with 2-phase triage

**Approach:**

**Phase 1: Give assurance agents tools**
1. In each assurance agent, replace single `run_single_llm_call()` with `AgentRunner` using `build_assurance_tools()` (already includes read_file, list_files, search_files, semantic_search)
2. Set `max_iterations: 10` for assurance agents (they should be fast, not thorough explorers)
3. Update prompts to instruct: "Read the actual changed files before making your assessment. Cite specific file:line references."

**Phase 2: Consolidated triage**
1. In Conductor's assurance dispatch, instead of fanning out to all 6 agents:
   - First: make ONE triage LLM call with a structured output schema covering all 6 dimensions
   - The triage prompt includes the diff summary, task description, and acceptance criteria
   - Output schema: `{ review: { needs_deep_dive: bool, concerns: [...] }, security: { ... }, perf: { ... }, test: { ... }, docs: { ... }, qa: { ... } }`
2. Only dispatch to specialized assurance agents for dimensions where `needs_deep_dive: true`
3. If all dimensions pass triage: skip the fan-out entirely, advance to Gate 5
4. Keep the existing `AssuranceState` tracking for any deep-dives that do fire

**Tests:**
- `reviewer_reads_files_before_verdict` — verify tool_call events include read_file
- `triage_skips_fanout_when_all_pass` — verify direct Gate 5 advance
- `triage_dispatches_only_flagged_agents` — verify partial fan-out
- `assurance_requires_evidence_citations` — verify file:line in output

**Verification:** Run a task through full pipeline, confirm assurance agents read actual files and produce citations.

---

### Item 5: Checkpoint/Resume for Token Exhaustion

**Goal:** Convert total-loss failures into resumable checkpoints.

**Files:**
- `crates/swx-actors/src/tools/runner.rs` — checkpoint serialization
- `crates/swx-core/src/task.rs` — add `BudgetExhausted` state + checkpoint fields
- `crates/swx-actors/src/conductor.rs` — resume logic
- `crates/swx-store/src/db.rs` — checkpoint table

**Approach:**
1. Add `TaskState::BudgetExhausted` variant to state machine
2. Add `checkpoints` table in SQLite: `(task_id, checkpoint_data, created_at)`
3. In AgentRunner, at 80% budget consumed:
   - Inject system message: "You have {remaining} tokens remaining. Prioritize completing the most critical work."
4. At 95% budget:
   - Serialize checkpoint: `{ files_written: [...], commands_run: [...], conversation_summary: "...", git_diff: "..." }`
   - Store to checkpoints table
   - Return `AgentRunResult` with `stop_reason: BudgetExhausted`
5. In Conductor, on `BudgetExhausted`:
   - Transition to `TaskState::BudgetExhausted`
   - Emit state change event: "budget exhausted, checkpoint saved"
   - Do NOT escalate to ArbiterHold — allow resume
6. Add `POST /api/tasks/{id}/resume` endpoint:
   - Load checkpoint from DB
   - Create a fresh context with checkpoint summary as opening context
   - Re-dispatch to the same agent with reset budget
7. In CLI: `swx task resume <task-id>`

**Tests:**
- `checkpoint_saved_at_95_percent` — verify checkpoint on budget approach
- `budget_exhausted_state_allows_resume` — verify state transition
- `resume_loads_checkpoint_context` — verify fresh context includes checkpoint
- `warning_injected_at_80_percent` — verify budget warning message

**Verification:** Create a task with a deliberately small budget (50K), confirm checkpoint saves and resume works.

---

### Item 6: File Content Cache with Hash Deduplication

**Goal:** Eliminate redundant file reads (30-50% input token savings).

**Files:**
- `crates/swx-actors/src/tools/runner.rs` — add cache to AgentRunner
- `crates/swx-actors/src/tools/read_file.rs` — check cache before reading

**Approach:**
1. Add `file_cache: HashMap<PathBuf, (String, String)>` to AgentRunner (path → (sha256, content))
2. In `read_file` tool execution:
   - Compute sha256 of file content
   - If path exists in cache with same hash: return `"[cached: {path} unchanged since iteration {n}, {lines} lines — use edit_file to modify]"`
   - If hash differs: compute line-level diff, return diff instead of full content, update cache
   - If new file: store in cache, return full content
3. Cache is per-task (cleared on new task assignment)
4. Cap cache at 50 entries (LRU eviction)

**Tests:**
- `cache_hit_returns_synthetic_reference` — verify cached response
- `cache_miss_on_changed_file_returns_diff` — verify diff-based response
- `cache_evicts_lru_at_50_entries` — verify LRU eviction
- `cache_cleared_on_new_task` — verify per-task isolation

**Verification:** Run a task, count read_file token usage before/after, confirm 30%+ reduction.

---

### Item 7: Skill Auto-Activation from Output Patterns

**Goal:** Activate the 6 dead diagnostic skills.

**Files:**
- `crates/swx-core/src/skill.rs` — add `OutputTrigger` type
- `crates/swx-actors/src/tools/runner.rs` — scan tool output for patterns
- `crates/swx-actors/src/gatekeeper.rs` — fire output-based triggers

**Approach:**
1. Add `OutputTrigger` enum alongside existing `SkillTrigger`:
   ```rust
   pub enum OutputTrigger {
       TestFailure,      // matches: "FAIL", "test.*failed", exit code != 0 from test commands
       TypeError,        // matches: "error TS\d+", "error\[E\d+\]"
       SecurityWarning,  // matches: "vulnerability", "CVE-", "SECURITY"
       LintError,        // matches: "warning:", "eslint", "clippy"
   }
   ```
2. Map triggers to skills: `TestFailure → test-failure-analysis`, `SecurityWarning → security-remediation`
3. In AgentRunner, after each `run_command` tool result:
   - Scan stdout/stderr against output trigger patterns
   - If matched, inject the skill's body into the agent's context: "The following skill was auto-activated based on your output: {skill_body}"
4. Also fire at Gate 3: scan verification output for patterns and invoke corresponding skills

**Tests:**
- `test_failure_pattern_activates_skill` — "FAIL" in test output triggers test-failure-analysis
- `type_error_pattern_activates_skill` — "error TS2345" triggers code-change-verification
- `no_activation_on_clean_output` — verify no false positives
- `output_trigger_injects_skill_body` — verify skill content in agent context

**Verification:** Run a task that fails tests, confirm `test-failure-analysis` invocation count increments.

---

### Item 8: Custom Agents from Disk (TOML Definitions)

**Goal:** Let users define agents without recompiling.

**Files:**
- Create: `crates/swx-actors/src/agents/custom.rs` — generic CustomAgent
- `crates/swxd/src/main.rs` — load custom agent definitions at startup
- `crates/swx-core/src/agent.rs` — extend AgentId to support custom names
- `crates/swx-core/src/config.rs` — custom agent config types

**Approach:**
1. Define `CustomAgentConfig`:
   ```toml
   # .swx/agents/shader-author.toml
   id = "shader-author"
   pool = "execution"
   system_prompt = """
   You are a shader specialist. You write GLSL/WGSL shaders...
   """
   tools = ["read_file", "write_file", "edit_file", "run_command", "search_files"]
   ownership = ["src/shaders/**", "assets/materials/**"]
   model = "anthropic/claude-sonnet-4-6"
   ```
2. Add `AgentId::Custom(String)` variant to the enum
3. Create `CustomAgent` struct implementing `Actor` trait:
   - Uses `AgentRunner` with configured tools
   - System prompt from TOML config
   - Model override from TOML config
4. At daemon startup, scan `.swx/agents/*.toml`:
   - Parse each file
   - Create `CustomAgent` instance
   - Register in Conductor's agent registry
   - Add to TaskRouter's routable agents
5. Hot-reload: watch `.swx/agents/` for changes, reload on file change

**Tests:**
- `custom_agent_loads_from_toml` — parse and validate config
- `custom_agent_registered_in_conductor` — verify registration
- `custom_agent_receives_tasks` — verify TaskRouter can route to it
- `custom_agent_respects_ownership` — verify file boundary enforcement

**Verification:** Create a `.swx/agents/test-agent.toml`, start daemon, submit a task, confirm custom agent processes it.

---

### Item 9: Live Agent Mind Stream in Dashboard

**Goal:** Real-time visibility into agent thinking.

**Files:**
- `crates/swxd/src/http.rs` — wire StreamFanOut to SSE endpoint
- `crates/swxd/src/main.rs` — pass StreamFanOut to HTTP state
- `dashboard/src/stores/stream.ts` — new Zustand store for stream events
- `dashboard/src/components/AgentStream.tsx` — live terminal component
- `dashboard/src/views/TaskDetail.tsx` — embed stream in task view

**Approach:**
1. The SSE endpoint `/api/stream/{agent_id}` already exists in http.rs
2. Verify `StreamFanOut` is passed to `AppState` (it's in the struct but may be None)
3. In dashboard, create `useAgentStream(agentId)` hook:
   - Connect to `/api/stream/{agentId}` SSE endpoint
   - Parse `StreamEvent` types: `text_delta`, `tool_call`, `tool_result`, `turn_complete`
   - Store in Zustand with auto-scroll and max 1000 entries
4. Create `<AgentStream>` component:
   - Renders text deltas as streaming text (typewriter effect)
   - Renders tool calls as collapsible cards: `[read_file] src/main.rs → 847 lines`
   - Renders tool results with syntax highlighting
   - Color-codes by event type
5. Embed in TaskDetail view as a collapsible panel

**Tests:**
- Dashboard build succeeds (`npm run build`)
- SSE endpoint returns events when agents are active
- Stream component renders without errors
- Max 1000 entries enforced (memory safety)

**Verification:** Start a task, open TaskDetail in dashboard, confirm live streaming of agent tool calls and text.

---

### Item 10: Cost Tracking Dashboard with Budget Alerts

**Goal:** Make LLM costs visible and actionable.

**Files:**
- `crates/swx-llm/src/gateway.rs` — add cost tracking per model
- `crates/swxd/src/http.rs` — add `/api/cost` endpoints
- `dashboard/src/views/CostView.tsx` — new cost dashboard view
- `dashboard/src/stores/cost.ts` — cost data store

**Approach:**
1. Add model pricing table (hardcoded initially, configurable later):
   ```rust
   fn cost_per_1k_tokens(model: &str) -> (f64, f64) { // (input, output)
       match model {
           m if m.contains("opus") => (0.015, 0.075),
           m if m.contains("sonnet") => (0.003, 0.015),
           m if m.contains("haiku") => (0.00025, 0.00125),
           m if m.contains("minimax") => (0.001, 0.005),
           _ => (0.003, 0.015), // default to sonnet pricing
       }
   }
   ```
2. In `gateway.record_usage()`, also compute and accumulate cost:
   ```rust
   let input_cost = input_tokens as f64 / 1000.0 * pricing.0;
   let output_cost = output_tokens as f64 / 1000.0 * pricing.1;
   self.session_cost.fetch_add(/* atomic f64 or use Mutex */);
   ```
3. Add HTTP endpoints:
   - `GET /api/cost` — session total, per-agent breakdown, per-model breakdown
   - `GET /api/cost/history` — cost over time (per-minute buckets)
4. Add budget alert config:
   - `SWX_COST_WARN_CENTS` env var (default: 500 = $5.00)
   - `SWX_COST_LIMIT_CENTS` env var (default: 2000 = $20.00)
   - Warn in logs at threshold, pause dispatch at limit
5. Dashboard CostView:
   - Session total with dollar amount
   - Per-agent cost bars
   - Per-model pie chart
   - Burn-rate sparkline (cost/minute over last 30 min)

**Tests:**
- `cost_computed_from_token_usage` — verify cost calculation
- `budget_alert_logs_at_threshold` — verify warning
- `budget_limit_pauses_dispatch` — verify hard stop
- Dashboard builds with new CostView

**Verification:** Run several tasks, confirm `/api/cost` returns non-zero values matching expected model pricing.

---

## Acceptance Criteria

### Functional Requirements
- [ ] Reflection JSON repair handles 90%+ of parse failures (target: <5% None lessons)
- [ ] Evolution post_score populated after 5 tasks, auto-rollback on regression
- [ ] Zero orphaned tool_result errors from OpenRouter after message repair
- [ ] Assurance agents produce file:line citations in reviews
- [ ] Triage skips fan-out when all dimensions pass (60-80% of reviews)
- [ ] Token budget exhaustion saves checkpoint, allows resume
- [ ] File cache reduces read_file token usage by 30%+
- [ ] test-failure-analysis skill invoked when tests fail (>0 invocations)
- [ ] Custom agents loadable from .swx/agents/*.toml without recompilation
- [ ] Live agent stream visible in dashboard during task execution
- [ ] Cost dashboard shows per-agent, per-model dollar amounts

### Non-Functional Requirements
- [ ] JSON repair adds <1ms latency per reflection
- [ ] Message repair adds <5ms per LLM call
- [ ] Triage call completes in <10s
- [ ] File cache adds <10MB memory per task
- [ ] Custom agent loading adds <100ms to startup per agent
- [ ] Stream rendering stays smooth at 60fps with 10 concurrent agents

### Quality Gates
- [ ] All existing tests pass (`cargo test --workspace`)
- [ ] New tests for each item
- [ ] Dashboard builds without errors
- [ ] No regressions in Gate 3/5/6 pipeline

---

## Dependencies & Execution Order

```
Phase A (foundation):  1 → 2 → 3  (sequential, each builds on previous)
Phase B (quality):     4 + 5 + 6  (parallel, independent)
Phase C (extend):      7 + 8      (parallel, independent, after Phase A)
Phase D (observe):     9 + 10     (parallel, independent, anytime)
```

Items 1-3 should be done first — they make everything else more effective.
Items 4-6 can be done in parallel after Phase A.
Items 7-8 depend on Phase A (skills need working learning pipeline, custom agents need working reflection).
Items 9-10 are independent and can be done anytime.

---

## Risk Analysis

| Risk | Impact | Mitigation |
|------|--------|------------|
| JSON repair heuristics miss edge cases | Medium | Regex fallback for generalizable_lesson ensures no total loss |
| Post-score sample too small (N=5) | Low | Conservative rollback threshold (-0.2) prevents aggressive rollback |
| Message repair masks real errors | Medium | Log all repairs so they're visible in debugging |
| Triage call misses subtle issues | Medium | Keep deep-dive path for flagged dimensions |
| Checkpoint resume diverges from original | Medium | Include git diff in checkpoint for context |
| File cache diffs confuse agents | Low | Fall back to full content if diff is larger than original |
| Output triggers false-positive | Medium | Require 2+ pattern matches before activation |
| Custom agent TOML parsing errors | Low | Validate on load, log errors, skip invalid files |

---

## Sources & References

### Origin
- **Origin document:** [docs/ideation/2026-03-25-comprehensive-improvements-ideation.md](docs/ideation/2026-03-25-comprehensive-improvements-ideation.md) — 10 survivors from 48 candidates across 6 ideation frames

### Internal References
- Reflection parser: `crates/swx-actors/src/evolve/reflection.rs:268-283`
- Evolution monitor: `crates/swx-actors/src/conductor.rs:39-47`
- Tool-call message assembly: `crates/swx-actors/src/tools/runner.rs`
- Assurance agents: `crates/swx-actors/src/agents/{reviewer,tester,security,perf,docs_agent}.rs`
- AgentRunner: `crates/swx-actors/src/tools/runner.rs`
- Skill triggers: `crates/swx-core/src/skill.rs:60-139`
- Agent registry: `crates/swx-core/src/agent.rs`
- StreamFanOut: `crates/swx-actors/src/streaming.rs`
- LLM Gateway: `crates/swx-llm/src/gateway.rs`
- HTTP API: `crates/swxd/src/http.rs`
