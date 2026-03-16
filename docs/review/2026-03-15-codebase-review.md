# SwarmX Codebase Review — 2026-03-15

## Executive Summary

SwarmX is an impressively ambitious multi-agent orchestration system with **173 Rust source files** across 15 crates, a React dashboard, gRPC + HTTP APIs, and an MCP server. The codebase compiles clean, passes 271/279 tests (8 failures are environment-specific git signing issues), and has real integration tests that exercise the full pipeline.

**The architecture is sound. The orchestration is real. But there are critical gaps between "demo-ready" and "production-exceptional."**

---

## Severity Classification

- **P0 — Showstopper**: System cannot work correctly with real LLMs
- **P1 — Critical**: Major functionality broken or missing
- **P2 — Important**: Significantly limits effectiveness
- **P3 — Enhancement**: Would meaningfully improve quality

---

## P0 — SHOWSTOPPERS

### 1. ClaudeProvider Does Not Serialize Tool Results Correctly

**File**: `crates/swx-llm/src/claude.rs:128-138`

This is the single most critical bug in the codebase. The `ClaudeProvider` serializes ALL messages as plain text strings:

```rust
let claude_messages: Vec<ClaudeMessage> = messages.iter()
    .filter(|m| !matches!(m.role, Role::System))
    .map(|m| {
        ClaudeMessage {
            role: match m.role { ... },
            content: serde_json::Value::String(m.content.clone()),
        }
    }).collect();
```

**The problem**: When `AgentRunner` sends tool results back (assistant message with `tool_calls` + user message with `tool_results`), the Claude API requires these to be serialized as **content block arrays** — `tool_use` blocks for assistant messages and `tool_result` blocks for user messages. Instead, this code ignores `tool_calls` and `tool_results` entirely and sends empty string content.

**Impact**: The entire multi-turn tool-use loop — the core of how agents actually do work — **will fail with the real Claude API**. The API will return errors because:
- Assistant messages with tool_use stop_reason must contain tool_use content blocks
- Tool result messages must contain tool_result content blocks
- The current serialization discards both

**Note**: The `OpenRouterProvider` handles this correctly (lines 141-216), properly converting `tool_calls` into OAI format and `tool_results` into separate tool-role messages. The Claude provider needs equivalent handling using the Anthropic content block format.

**Fix required**: Rewrite `ClaudeProvider.chat()` message serialization to:
- Detect messages with `tool_calls` → serialize as `[{"type": "tool_use", "id": ..., "name": ..., "input": ...}]` content blocks
- Detect messages with `tool_results` → serialize as `[{"type": "tool_result", "tool_use_id": ..., "content": ...}]` content blocks
- Keep plain text messages as `[{"type": "text", "text": ...}]`

### 2. ClaudeProvider Uses Non-Streaming API But Wraps Response as Fake Stream

**File**: `crates/swx-llm/src/claude.rs:164-217`

The provider calls the non-streaming endpoint (`/v1/messages`) but wraps the full response in an `async_stream` that emits events one-by-one from the already-complete response. This means:
- No actual streaming — the entire response is buffered in memory before any events are yielded
- For long agent responses (common in code generation), the user sees nothing until the full response arrives
- The `StreamFanOut` in `AgentRunner` (which broadcasts live text deltas to SSE/dashboard) provides a false sense of real-time progress

**Fix required**: Use the streaming endpoint (`/v1/messages` with `"stream": true`) and parse SSE events incrementally, or at minimum document that this is intentionally non-streaming.

### 3. Anthropic API Version is Outdated

**File**: `crates/swx-llm/src/claude.rs:167`

```rust
.header("anthropic-version", "2023-06-01")
```

This is nearly 3 years old. The current version supports extended thinking, tool use improvements, and prompt caching features that the code attempts to use (like `cache_control` on system blocks). Using the outdated version may cause silent behavior differences or missing features.

---

## P1 — CRITICAL GAPS

### 4. Assurance Agents Cannot Execute Tools

**Files**: `crates/swx-actors/src/agents/reviewer.rs`, `tester.rs`, `security.rs`, `perf.rs`, `docs_agent.rs`

All five assurance agents share the same pattern — they make a single LLM call with NO tools, then parse the text response:

```rust
// From reviewer.rs:87-89
ChatEvent::ToolUse(tc) => {
    info!(tool = %tc.name, "tool call (not yet implemented)");
}
```

**Impact**: These agents cannot:
- Read the actual code files they're reviewing (they only see the `handoff_summary` text)
- Run tests (tester)
- Run security scanners (security)
- Check performance benchmarks (perf)
- Verify documentation exists (docs)

They are essentially "text-in, text-out" LLM calls that review a summary string, not the actual implementation. A reviewer that can't read code is fundamentally limited.

**Fix required**: Give assurance agents read-only tool access (`build_planning_tools()` already exists for this pattern) so they can inspect the actual worktree. The tester should also be able to run commands.

### 5. Artifact Checksums Are Placeholders

**Files**: `crates/swx-actors/src/tools/runner.rs:577`, `crates/swx-actors/src/tools/mod.rs:474`

```rust
checksum: Sha256("placeholder".into()),
```

Artifacts are tracked with fake checksums. This means:
- No verification that files weren't tampered with between creation and gate check
- No deduplication of identical artifacts
- The gate system can't verify artifact integrity

### 6. No Error Recovery for LLM API Failures in Agent Loop

**File**: `crates/swx-actors/src/tools/runner.rs:444-484`

When an LLM call fails in the agent runner, the agent immediately returns whatever partial results it has. There's no retry logic for transient failures (rate limits, network timeouts, 500 errors). The `resilience.rs` module exists (380 lines) but is not wired into the agent runner loop — it appears to only be used at the gateway level.

**Impact**: A single API hiccup during a multi-turn agent run (which can span 200 iterations) kills the entire task with no retry.

### 7. Worktree Cleanup is Missing

**File**: `crates/swx-actors/src/conductor.rs`

Worktrees are created for every task (`handle_task_assign`, line 645) but there's no cleanup mechanism for:
- Completed tasks (worktree should be removed after merge)
- Failed/cancelled tasks
- Daemon restart (stale worktrees from previous runs accumulate)

The `WorktreeProvisioner` exists with a `release()` method, but the Conductor doesn't use it — it directly calls `swx_git::worktree::create()` and stores paths in a `HashMap` that is lost on restart.

### 8. The Planning Pipeline Doesn't Pass Worktree Context

**File**: `crates/swx-actors/src/conductor.rs:690-748`

When planning is enabled, the Conductor routes to SpecAgent/ArchitectAgent/PlannerAgent but these planning agents don't receive `worktree_path` in their `TaskAssign` messages (they get `None`). This means:
- Planning agents' read-only tools (`read_file`, `list_files`, `search_files`) operate on `.` (current directory) instead of the task's worktree
- Specs and architectures are designed without seeing the actual codebase

---

## P2 — IMPORTANT IMPROVEMENTS

### 9. No Streaming to Dashboard for Agent Work

**File**: `crates/swxd/src/main.rs`

The `StreamFanOut` system exists in `swx-actors/src/streaming.rs` but is not wired up in the daemon boot sequence. The `AgentRunner` has `.with_stream_fanout()` but it's never called during agent construction in `main.rs`. The dashboard's SSE stream only sees high-level message events (task state changes), not the granular tool calls and text deltas that would make the experience exceptional.

### 10. Token Budget Enforcement Has a Gap

**File**: `crates/swx-llm/src/gateway.rs:214`

```rust
// placeholder that logs the intent. The budget is enforced in chat().
```

The per-task budget is tracked but the enforcement mechanism only checks *before* a call. If a single LLM response exceeds the remaining budget, the task silently over-runs its allocation. There's no way to set per-agent budgets (e.g., reviewer gets less than executor).

### 11. Context Summarization Uses Separate LLM Call Without Rate Limiting

**File**: `crates/swx-actors/src/tools/runner.rs:345-376`

The summarizer call goes through the same gateway but counts against the task's budget. In a scenario with many concurrent agents, each hitting the summarization threshold, you get a burst of concurrent LLM calls that can trigger rate limiting. The summarizer model/config is hardcoded to use the same config as the main agent call.

### 12. Memory System is Disconnected from Agent Prompts

**File**: `crates/swx-actors/src/conductor.rs:62` — `memory: Option<swx_memory::MemoryStore>`

The `MemoryStore` field exists on Conductor but `context_for_task()` is only called once during initial task routing (if wired up). Retrieved memory isn't injected into agent system prompts, meaning agents don't learn from past task patterns, failures, or successful approaches.

### 13. Ownership Enforcement Lacks Cross-Boundary Coordination

**File**: `crates/swx-actors/src/tools/sandbox.rs`

When an agent hits an ownership violation, the error message says "Request a handoff or sub-task for this file" but there's no automated mechanism to actually create that sub-task. The agent has to figure out the protocol from its prompt alone, which is unreliable.

### 14. Solution Tree Agent Creates Worktrees But May Leak Them

**File**: `crates/swx-actors/src/evolve/solution_tree.rs`

The SolutionTreeAgent creates multiple parallel worktrees for branch exploration but cleanup depends on the agent completing normally. If the agent is killed, times out, or the daemon crashes, worktrees are orphaned.

### 15. GitHub Integration is Not Wired Into Conductor

**File**: `crates/swx-github/`

The `swx-github` crate has real implementations for PR creation, issue sync, and label management, but the Conductor has no code path that triggers GitHub operations. After merge, no PR is created. After task state changes, no issue labels are updated. The integration exists as a library but isn't called.

### 16. Index/Search Crate is Stub in Daemon

**File**: `crates/swxd/src/main.rs:884`

```rust
info!(path = %path.display(), "indexing complete (stub)");
```

The `swx-index` crate has real LanceDB integration and tree-sitter chunking, but the daemon's `index` gRPC endpoint is a stub that logs and returns success without actually indexing anything.

---

## P3 — ENHANCEMENTS FOR EXCEPTIONAL QUALITY

### 17. Agent Prompts Need Structured Output Enforcement

The execution agents (Backend, Frontend, Api, Data) have good prompts but rely on the LLM to voluntarily use tools. Adding structured output schemas or tool_choice="required" for the first turn would ensure agents always start by reading existing code before writing.

### 18. Edit Tool Lacks Diff Verification

**File**: `crates/swx-actors/src/tools/edit_file.rs`

The edit tool does string replacement but doesn't verify the `old_string` matched uniquely. If a file contains the same string twice, the replacement is applied to the first occurrence only, which may not be the intended one. No warning is emitted.

### 19. Gate 6 (Post-Merge Verification) Doesn't Actually Run Tests

The Conductor sends a `PostMergeVerifyRequest` to the Resolver, but the Resolver doesn't run verification commands on the merged branch — it relies on the same LLM-text-parsing pattern as other assurance agents.

### 20. No Rate Limit Backoff on Claude API

**File**: `crates/swx-llm/src/claude.rs:173-177`

```rust
if !resp.status().is_success() {
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    anyhow::bail!("Claude API error {}: {}", status, body);
}
```

429 (rate limit) and 529 (overloaded) responses should trigger exponential backoff with retry. Currently they're treated the same as any other error. The `resilience.rs` module has retry logic but it's at the gateway level, not the provider level.

### 21. No Concurrent Agent Execution Limit

The Conductor spawns agents into tokio tasks without any concurrency limit. If 50 tasks are created simultaneously, 50 concurrent LLM calls hit the API. There should be a semaphore or token bucket limiting concurrent LLM calls.

### 22. Dashboard SSE Reconnection

The dashboard uses SSE for real-time updates but there's no reconnection logic visible in the React code for handling dropped connections. Long-running swarm operations that last hours will likely lose their SSE connection.

---

## What's Actually Working Well

To be clear, there is substantial working infrastructure:

1. **Conductor orchestration** (3918 lines) — full message routing, state machine enforcement, planning pipeline, assurance fan-out, amend cycle, merge flow, evolution monitoring
2. **AgentRunner** (1145 lines) — multi-turn LLM tool loop with loop detection, context trimming, summarization, artifact tracking, budget enforcement
3. **9 built-in tools** — all fully implemented with sandbox scoping, ownership enforcement, and proper tests
4. **Task state machine** — properly enforced transitions with validation
5. **SQLite persistence** — WAL mode, migrations, full CRUD for tasks/messages/events/gates/artifacts/episodes
6. **GateKeeper** (759 lines) — gate 3 + gate 5 + gate 6 checks, skill trigger detection, skill invocation
7. **271 passing tests** including integration tests for e2e task flow, planning pipeline, assurance pipeline, reflection, skill evolution, scaffold evolution, consolidation, solution tree
8. **OpenRouterProvider** — correctly handles tool use serialization (unlike ClaudeProvider)
9. **HTTP API + SSE** (1806 lines) — 15 REST endpoints + 2 SSE streams
10. **gRPC service** — full protobuf-based API with proper error handling
11. **Tree-sitter code intelligence** — symbol extraction, structural queries, scope analysis for Rust/TS/Python
12. **Memory subsystem** — episodic + semantic stores, skill registry, consolidation
13. **MCP server** — real rmcp integration exposing tools and resources

---

## Priority Implementation Order

If I were to make this system truly exceptional, here's the sequence:

1. **Fix ClaudeProvider tool serialization** (P0) — Without this, nothing works with the real Claude API
2. **Add streaming to ClaudeProvider** (P0) — Real-time feedback is essential
3. **Update API version** (P0) — Quick fix, immediate benefit
4. **Give assurance agents read-only tools** (P1) — Reviewers that can't read code are theater
5. **Wire StreamFanOut to dashboard** (P2) — Users need to see what agents are doing
6. **Add LLM retry logic in agent runner** (P1) — Production resilience
7. **Implement worktree cleanup** (P1) — Disk space and correctness
8. **Wire GitHub integration into Conductor** (P2) — Complete the delivery pipeline
9. **Inject memory context into agent prompts** (P2) — Agents that learn
10. **Implement real artifact checksums** (P1) — Integrity verification
