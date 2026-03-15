# SwarmX — Full Implementation Plan for All Review Issues

**Date**: 2026-03-15
**Branch**: `claude/review-agent-codebase-mguS5`
**Reference**: `docs/review/2026-03-15-codebase-review.md`

---

## Overview

This plan addresses all 22 issues from the codebase review, organized into 10 implementation phases. Each phase is designed to be independently committable and testable. Issues are grouped by dependency (later phases build on earlier ones).

**Estimated scope**: ~2,500 lines of new/modified Rust code, ~200 lines of TypeScript/React changes.

---

## Phase 1: Fix ClaudeProvider Tool Serialization (Issues #1, #3)

**Priority**: P0 — Without this, tool-use doesn't work with real Claude API
**Files**: `crates/swx-llm/src/claude.rs`

### Issue #1: Tool call/result messages serialized as plain strings

**Root cause**: Lines 128-138 serialize ALL messages as `Value::String(m.content)`, discarding `tool_calls` and `tool_results` entirely.

**Fix**:
1. Rewrite the message serialization in `ClaudeProvider::chat()` to handle three cases:
   - **Assistant messages with `tool_calls`** → serialize content as array of content blocks:
     - Text block: `{"type": "text", "text": "..."}`  (if content non-empty)
     - Tool use blocks: `{"type": "tool_use", "id": "...", "name": "...", "input": {...}}`
   - **User messages with `tool_results`** → serialize content as array of content blocks:
     - Tool result blocks: `{"type": "tool_result", "tool_use_id": "...", "content": "..."}`
   - **Plain text messages** → keep as `Value::String(m.content)` (Anthropic API accepts both string and array format for text-only messages)

2. Pattern to follow: The `OpenRouterProvider` (lines 141-216 of `openrouter.rs`) demonstrates the correct `flat_map` approach — adapt it for Anthropic's content-block format instead of OAI's role-based format.

**Specific code change**:
```rust
let claude_messages: Vec<ClaudeMessage> = messages.iter()
    .filter(|m| !matches!(m.role, Role::System))
    .flat_map(|m| {
        let role = match m.role {
            Role::User | Role::System => "user",
            Role::Assistant => "assistant",
        };

        // Tool results → user message with tool_result content blocks
        if !m.tool_results.is_empty() {
            let blocks: Vec<serde_json::Value> = m.tool_results.iter().map(|tr| {
                serde_json::json!({
                    "type": "tool_result",
                    "tool_use_id": tr.tool_use_id,
                    "content": tr.content,
                    "is_error": tr.is_error,
                })
            }).collect();
            return vec![ClaudeMessage {
                role: role.into(),
                content: serde_json::Value::Array(blocks),
            }];
        }

        // Assistant message with tool_calls → content blocks array
        if !m.tool_calls.is_empty() {
            let mut blocks: Vec<serde_json::Value> = Vec::new();
            if !m.content.is_empty() {
                blocks.push(serde_json::json!({"type": "text", "text": m.content}));
            }
            for tc in &m.tool_calls {
                blocks.push(serde_json::json!({
                    "type": "tool_use",
                    "id": tc.id,
                    "name": tc.name,
                    "input": tc.input,
                }));
            }
            return vec![ClaudeMessage {
                role: role.into(),
                content: serde_json::Value::Array(blocks),
            }];
        }

        // Plain text message
        vec![ClaudeMessage {
            role: role.into(),
            content: serde_json::Value::String(m.content.clone()),
        }]
    }).collect();
```

### Issue #3: Outdated API version header

**Fix**: Update line 167:
```rust
.header("anthropic-version", "2023-06-01")
// change to:
.header("anthropic-version", "2024-10-22")
```

### Tests to add:
- `test_tool_use_message_serialization()` — verify assistant message with tool_calls produces correct content blocks
- `test_tool_result_message_serialization()` — verify user message with tool_results produces correct content blocks
- `test_mixed_message_conversation()` — verify a multi-turn conversation with text + tool use + tool result serializes correctly

---

## Phase 2: Add Rate Limit Retry to ClaudeProvider (Issues #6, #20)

**Priority**: P0/P1 — Production resilience
**Files**: `crates/swx-llm/src/claude.rs`, `crates/swx-llm/src/resilience.rs`

### Issue #20: No retry on 429/529 responses

**Fix**: Wrap the HTTP call in `claude.rs` with the existing `with_retry()` from `resilience.rs`:

1. In `ClaudeProvider::chat()`, parse the HTTP response status before bailing:
   - 429 (Rate Limited) → extract `retry-after` header, format as `retry_after:{secs}` in error message (which `with_retry` already understands)
   - 529 (Overloaded) → treat as retryable transient error
   - Other 4xx/5xx → bail immediately (not retryable)

2. Wrap the HTTP POST + response parse in `with_retry()`:
```rust
use crate::resilience::{with_retry, RetryConfig};

let retry_config = RetryConfig {
    max_retries: 3,
    initial_backoff: Duration::from_secs(1),
    max_backoff: Duration::from_secs(60),
    backoff_multiplier: 2.0,
};

let response = with_retry(&retry_config, || async {
    let resp = self.client.post(url)...send().await?;
    if resp.status() == 429 || resp.status() == 529 {
        let retry_after = resp.headers().get("retry-after")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(1.0);
        anyhow::bail!("retry_after:{}", retry_after);
    }
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("Claude API error {}: {}", status, body);
    }
    resp.json::<ClaudeResponse>().await.map_err(Into::into)
}).await?;
```

### Issue #6: No retry in agent runner for LLM failures

**Fix**: In `crates/swx-actors/src/tools/runner.rs` lines 444-484, add retry around the gateway call:
```rust
// Before (line ~382):
match self.gateway.chat(&agent_id, &task_id_str, &messages, tool_defs).await {

// After: wrap in a retry loop (max 2 retries for transient failures)
let mut llm_retries = 0;
let max_llm_retries = 2;
let stream = loop {
    match self.gateway.chat(&agent_id, &task_id_str, &messages, tool_defs).await {
        Ok(s) => break s,
        Err(e) if llm_retries < max_llm_retries && is_transient_error(&e) => {
            llm_retries += 1;
            warn!(attempt = llm_retries, error = %e, "retrying transient LLM error");
            tokio::time::sleep(Duration::from_secs(2u64.pow(llm_retries as u32))).await;
            continue;
        }
        Err(e) => { /* existing error handling */ }
    }
};
```

Add a helper function:
```rust
fn is_transient_error(e: &anyhow::Error) -> bool {
    let s = e.to_string();
    s.contains("429") || s.contains("529") || s.contains("timeout")
        || s.contains("connection") || s.contains("retry_after")
}
```

### Tests to add:
- `test_claude_retries_on_429()` — mock HTTP server returns 429 then 200
- `test_claude_retries_on_529()` — mock HTTP server returns 529 then 200
- `test_claude_no_retry_on_400()` — verify 400 errors are not retried

---

## Phase 3: Give Assurance Agents Read-Only Tools (Issue #4)

**Priority**: P1 — Reviewers that can't read code are fundamentally limited
**Files**: `crates/swx-actors/src/agents/reviewer.rs`, `tester.rs`, `security.rs`, `perf.rs`, `docs_agent.rs`, `resolver.rs`

### Current state
All 6 agents make a single LLM call with NO tools (`&[]`), then parse the text response. Tool calls from the LLM are logged and discarded.

### Fix approach
Refactor assurance agents to use `AgentRunner` with read-only tools, just like planning agents already do. This gives them `read_file`, `list_files`, `search_files` — enough to inspect the actual code.

For each assurance agent:

1. **Add dependencies**: Each agent needs `Arc<LlmGateway>`, sandbox root (worktree path), and optionally `SkillRegistry`.

2. **Replace single LLM call with AgentRunner execution**:
```rust
// Before:
match self.gateway.chat(&self.id(), &task_id_str, &messages, &[]).await { ... }

// After:
use crate::tools::{build_assurance_tools, AgentRunner};

let sandbox = Sandbox::new(worktree_path);
let (tools, skills_tracker) = build_assurance_tools(Arc::new(sandbox));
let runner = AgentRunner::new(self.gateway.clone())
    .with_max_iterations(10);  // Assurance agents shouldn't need many turns

let result = runner.run(
    self.id(),
    &task_id_str,
    &messages,
    &tools,
    skills_tracker,
).await;
```

3. **Add `build_assurance_tools()` to `tools/mod.rs`**: This is the same as `build_planning_tools()` (read_file, list_files, search_files) — we can either reuse it directly or create a named alias for clarity.

4. **Pass worktree path in ReviewRequest**: The `ReviewRequest` payload currently has `description`, `handoff_summary`, `acceptance_criteria`. Add `worktree_path: Option<String>` so assurance agents know where the code lives.

   In `swx-core/src/message.rs`, update `MessagePayload::ReviewRequest`:
   ```rust
   ReviewRequest {
       description: String,
       handoff_summary: String,
       acceptance_criteria: Option<String>,
       worktree_path: Option<String>,  // NEW: path to task worktree for code inspection
   }
   ```

   In `conductor.rs` assurance fan-out (~line 1200), populate `worktree_path` from `self.task_worktrees.get(&task.id)`.

5. **TesterAgent special case**: The tester should also have `run_command` tool access so it can actually execute tests. Create `build_tester_tools()` that adds `run_command` to the read-only set.

### Changes per file:
- `swx-core/src/message.rs` — add `worktree_path` to `ReviewRequest` variant
- `swx-actors/src/tools/mod.rs` — add `build_assurance_tools()` (alias for `build_planning_tools()`) and `build_tester_tools()` (planning tools + run_command)
- `swx-actors/src/agents/reviewer.rs` — refactor to use AgentRunner
- `swx-actors/src/agents/tester.rs` — refactor to use AgentRunner with run_command
- `swx-actors/src/agents/security.rs` — refactor to use AgentRunner
- `swx-actors/src/agents/perf.rs` — refactor to use AgentRunner
- `swx-actors/src/agents/docs_agent.rs` — refactor to use AgentRunner
- `swx-actors/src/agents/resolver.rs` — refactor to use AgentRunner
- `swx-actors/src/conductor.rs` — populate `worktree_path` in ReviewRequest fan-out

### Tests to update:
- Existing assurance agent tests need mock tools or updated `ReviewRequest` payloads
- Add test: reviewer with mock tools can read a file and make approval decision

---

## Phase 4: Implement Real Artifact Checksums (Issue #5)

**Priority**: P1 — Integrity verification
**Files**: `crates/swx-actors/src/tools/runner.rs`, `crates/swx-actors/src/tools/mod.rs`

### Current state
Line 577: `checksum: Sha256("placeholder".into())`

### Fix
Compute actual SHA-256 checksums when tracking artifacts:

```rust
use sha2::{Sha256 as Sha256Hasher, Digest};

// In runner.rs artifact tracking (line ~564-581):
if !result.is_error && (tc.name == "write_file" || tc.name == "edit_file") {
    if let Some(path_str) = tc.input["path"].as_str() {
        let resolved = sandbox_root.join(path_str);
        let checksum = if let Ok(bytes) = tokio::fs::read(&resolved).await {
            let hash = Sha256Hasher::digest(&bytes);
            Sha256(format!("{:x}", hash))
        } else {
            Sha256("unreadable".into())
        };
        artifacts.push(Artifact {
            path: path_str.into(),
            action,
            checksum,
            description: format!("{} by agent", tc.name),
        });
    }
}
```

**Dependencies**: Add `sha2 = "0.10"` to `swx-actors/Cargo.toml`.

Also fix the duplicate placeholder in `tools/mod.rs:474` (the `build_handoff` test helper).

### Tests:
- `test_artifact_checksum_is_real_sha256()` — write a file, verify artifact checksum matches `sha256sum` output

---

## Phase 5: Implement Worktree Cleanup (Issues #7, #14)

**Priority**: P1 — Disk space and correctness
**Files**: `crates/swx-actors/src/conductor.rs`, `crates/swx-actors/src/evolve/solution_tree.rs`

### Issue #7: No worktree cleanup for completed/failed/cancelled tasks

**Fix**:
1. Add a cleanup method to conductor:
```rust
async fn cleanup_worktree(&mut self, task_id: &TaskId) {
    if let Some(worktree_path) = self.task_worktrees.remove(task_id) {
        info!(task = %task_id, path = %worktree_path.display(), "cleaning up worktree");
        if let Err(e) = swx_git::worktree::remove(&worktree_path).await {
            warn!(task = %task_id, error = %e, "failed to remove worktree");
        }
    }
}
```

2. Call it in terminal state transitions:
   - After `Merged` state transition (line ~1290)
   - After `Closed` state transition
   - After `Cancelled` state transition
   - After `Failed` state transition

3. Add startup cleanup: On daemon boot, enumerate existing worktrees via `swx_git::worktree::list()`, cross-reference with active tasks in the DB, and remove stale worktrees.

### Issue #14: SolutionTreeAgent worktree leaks

**Fix**: Add a `Drop`-style cleanup or explicit `cleanup_worktrees()` method to `SolutionTreeAgent`. Wrap the multi-worktree exploration in a scope guard that cleans up on panic/timeout:

```rust
// In solution_tree.rs, after winner selection:
for (branch_worktree, _) in &branches {
    if branch_worktree != &winner_worktree {
        let _ = swx_git::worktree::remove(branch_worktree).await;
    }
}
```

### Tests:
- `test_worktree_cleaned_up_on_task_complete()`
- `test_stale_worktree_cleanup_on_startup()`

---

## Phase 6: Wire StreamFanOut to Dashboard (Issues #2, #9)

**Priority**: P2 — Real-time visibility
**Files**: `crates/swxd/src/main.rs`, `crates/swx-llm/src/claude.rs`, `crates/swx-actors/src/tools/runner.rs`

### Issue #2: ClaudeProvider uses non-streaming API

**Fix**: Switch to Anthropic's streaming API (`"stream": true`):

1. Add `stream: true` to `ClaudeRequest`:
```rust
#[derive(Debug, Serialize)]
struct ClaudeRequest {
    // ... existing fields ...
    stream: bool,
}
```

2. Parse SSE events from the response body. The Anthropic streaming API sends events like:
   - `event: content_block_delta` with `delta.type: "text_delta"` → emit `ChatEvent::TextDelta`
   - `event: content_block_start` with `content_block.type: "tool_use"` → start accumulating tool input
   - `event: content_block_delta` with `delta.type: "input_json_delta"` → accumulate tool input JSON
   - `event: content_block_stop` → emit `ChatEvent::ToolUse` with accumulated input
   - `event: message_delta` with `delta.stop_reason` → emit `ChatEvent::Done`
   - `event: message_start` with `usage` → extract input_tokens

3. Use `reqwest_eventsource` or manual SSE parsing on the response byte stream.

**Dependencies**: Add `eventsource-stream = "0.2"` or `reqwest-eventsource = "0.6"` to `swx-llm/Cargo.toml`.

### Issue #9: StreamFanOut not wired to dashboard

**Fix**: In `swxd/src/main.rs`:

1. Create a `broadcast::Sender<StreamEvent>` at daemon startup
2. Pass it to the `Conductor` → `AgentRunner` via `.with_stream_fanout()`
3. In the SSE endpoint handler, subscribe to the broadcast channel and forward `StreamEvent` items alongside existing high-level events
4. Add a new SSE stream endpoint `/api/events/stream` (or merge into existing `/api/events`)

### Dashboard changes:
- In `dashboard/src/store.ts`, add a handler for `StreamEvent` types in the SSE parser
- In the task detail view, render live text deltas and tool call progress

### Tests:
- `test_stream_fanout_receives_events()` — verify StreamFanOut broadcasts tool calls and text deltas

---

## Phase 7: Pass Worktree Context to Planning Pipeline (Issue #8)

**Priority**: P1 — Planning agents need to see the codebase
**Files**: `crates/swx-actors/src/conductor.rs`

### Current state
Lines 690-748: Planning agents receive `TaskAssign` with `worktree_path: None`.

### Fix
In the planning pipeline dispatch (SpecAgent → ArchitectAgent → PlannerAgent), pass the worktree_path from `self.task_worktrees`:

```rust
// In handle_task_assign, planning path:
let worktree = self.task_worktrees.get(&task.id).cloned();
let planning_msg = Message::new(
    AgentId::Conductor,
    AgentId::Spec,
    MessageKind::TaskAssign,
    task.id,
    MessagePayload::TaskAssign {
        description: task.description.clone(),
        worktree_path: worktree.map(|p| p.display().to_string()),
        // ...
    },
);
```

Ensure the worktree is created BEFORE entering the planning pipeline (currently it's created in `handle_task_assign` but the planning dispatch may happen before worktree creation).

### Tests:
- Verify planning agents receive non-None worktree_path in integration test

---

## Phase 8: Wire GitHub Integration (Issue #15)

**Priority**: P2 — Complete the delivery pipeline
**Files**: `crates/swx-actors/src/conductor.rs`, `crates/swxd/src/main.rs`

### Current state
`swx-github` crate has full `GitHubClient` implementation but conductor never calls it.

### Fix

1. Add `github: Option<Arc<swx_github::GitHubClient>>` field to `Conductor`
2. Initialize from config: if `[github] integration = true` in project.toml and `GITHUB_TOKEN` is set, create `GitHubClient`
3. Wire into conductor at key points:
   - **After merge (Merged state)**: Create PR via `github.create_pr()` using `PrBodyBuilder`
   - **On task state change**: Update issue labels via `github.update_issue_labels(state_to_labels(new_state))`
   - **On task creation**: Optionally create GitHub issue via `github.create_issue()`

### Tests:
- Mock `GitHubClient` in conductor tests to verify PR creation is triggered after merge

---

## Phase 9: Inject Memory Context Into Agent Prompts (Issue #12)

**Priority**: P2 — Agents that learn from history
**Files**: `crates/swx-actors/src/conductor.rs`, `crates/swx-actors/src/tools/runner.rs`

### Current state
`MemoryStore::context_for_task()` is called once during task routing but results aren't injected into agent prompts.

### Fix

1. In conductor's `handle_task_assign`, after task routing, call `memory.context_for_task()` to retrieve relevant episodic memories and semantic patterns
2. Append memory context to the `TaskAssign` message or inject into the agent's system prompt:
```rust
if let Some(ref memory) = self.memory {
    let context = memory.context_for_task(&task.description, &task.project.to_string()).await;
    if !context.is_empty() {
        // Inject as additional system context in the TaskAssign payload
        // or add a new field: memory_context: Option<String>
    }
}
```
3. In the execution agents (Backend, Frontend, etc.), prepend memory context to the system prompt when constructing the LLM messages

### Changes:
- Add `memory_context: Option<String>` to `MessagePayload::TaskAssign`
- In each execution agent, include memory context in system prompt if present
- In AgentRunner, optionally inject memory context before first user message

---

## Phase 10: Token Budget, Concurrency Limits, and Dashboard Fixes (Issues #10, #11, #21, #22)

**Priority**: P2/P3 — Robustness and UX
**Files**: Various

### Issue #10: Token budget enforcement gap

**Fix** in `crates/swx-llm/src/gateway.rs`:
- After each LLM call completes, check if cumulative usage exceeds budget. If so, mark the task as budget-exhausted and prevent further calls.
- Add per-agent budget configuration support in `ConductorConfig`:
```toml
[budgets]
default = 100000
reviewer = 50000
tester = 30000
```

### Issue #11: Context summarization burst

**Fix** in `crates/swx-actors/src/tools/runner.rs`:
- Add a `Semaphore` (shared across all agent runners) that limits concurrent summarization calls to 3.
- Pass the semaphore via `AgentRunner::with_summarization_semaphore()`.

### Issue #21: No concurrent agent execution limit

**Fix** in `crates/swx-actors/src/conductor.rs`:
- Add a `tokio::sync::Semaphore` with configurable permits (default: 10)
- Acquire a permit before dispatching to an agent; release when the agent returns
- Make configurable via `ConductorConfig.max_concurrent_agents`

### Issue #22: Dashboard SSE reconnection

**Fix** in `dashboard/src/store.ts`:
- Add reconnection logic with exponential backoff when the EventSource connection drops
- Use `EventSource.onerror` handler to trigger reconnect after 1s, 2s, 4s, 8s (max 30s)

---

## Issues Already Resolved or Not Actionable

### Issue #16: Index/search stub in daemon
The indexing endpoint requires `VOYAGE_API_KEY` for the embedding provider. The stub is intentional — it should only be wired when the key is available. **Fix**: Add conditional initialization:
```rust
if let Ok(voyage_key) = std::env::var("VOYAGE_API_KEY") {
    // Initialize RepoIndex with VoyageProvider and wire into endpoint
}
```

### Issue #17: Structured output enforcement
This is a prompt engineering improvement. Add `tool_choice: { "type": "any" }` to the first turn of execution agents to force tool use before generating text. Small change in `AgentRunner`.

### Issue #18: Edit tool duplicate match handling
**FALSE POSITIVE** — The edit tool already handles this correctly (lines 80-91 of `edit_file.rs`). It errors with a clear message when `count > 1 && !replace_all`. No fix needed.

### Issue #19: Gate 6 doesn't run tests
The Resolver should use `run_command` tool to execute verification commands on the merged branch. This is addressed by Phase 3 (giving resolver tool access).

---

## Dependency Graph

```
Phase 1 (Tool Serialization) ←── no deps, do first
Phase 2 (Retry Logic)        ←── no deps, can parallel with Phase 1
Phase 3 (Assurance Tools)    ←── benefits from Phase 1 (real API) but not blocked
Phase 4 (Checksums)          ←── no deps
Phase 5 (Worktree Cleanup)   ←── no deps
Phase 6 (Streaming)          ←── Phase 1 (ClaudeProvider changes)
Phase 7 (Planning Worktree)  ←── Phase 5 (worktree management)
Phase 8 (GitHub Wiring)      ←── no deps
Phase 9 (Memory Injection)   ←── no deps
Phase 10 (Budget/Concurrency)←── no deps
```

**Parallelizable**: Phases 1+2+4+5 can all be done in parallel.
**Sequential**: Phase 6 depends on Phase 1. Phase 7 depends on Phase 5.

---

## Verification Strategy

After each phase:
1. `cargo build --workspace` — must compile clean
2. `cargo test --workspace` — no new test failures (existing 20 git-signing failures are environment-only)
3. `cargo clippy --workspace` — no new warnings

After all phases:
1. Manual integration test with `ANTHROPIC_API_KEY` — create a task and verify full pipeline (tool use, review, merge)
2. Dashboard smoke test — verify SSE streaming shows live agent work
3. Memory test — verify second task benefits from first task's learned patterns
