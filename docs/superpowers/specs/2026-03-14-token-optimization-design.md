# Token Optimization Design

> **For agentic workers:** This spec covers three optimizations that reduce token consumption in SwarmX's multi-agent LLM pipeline without losing output fidelity. **Implementation order matters:** Section 3 (tool result compression) should be implemented before Section 2 (context summarization) so that summarization operates on already-compressed tool results. Section 1 (prompt caching) is independent and can be implemented in any order.

**Goal:** Reduce per-task token consumption by 40-60% through prompt caching, conversation summarization, and intelligent tool result compression.

**Scope:** Changes to `swx-llm` (provider layer), `swx-core` (new AgentId variant), and `swx-actors` (AgentRunner + tool output layer). No changes to agent logic, conductor routing, or the LlmProvider trait signature.

---

## Section 1: Prompt Caching

### Problem

Every LLM call in a multi-turn agent run resends the full system prompt (~700 tokens) and all tool definitions (~2K tokens). In a typical 15-turn agent run, that's ~40K tokens of identical prefix content charged at full input price.

### Design

Add `cache_control: {"type": "ephemeral"}` markers to system messages and tool definitions at the provider level. This is transparent to AgentRunner and all agents — providers handle it internally.

**Anthropic (Claude direct):**
- Change `ClaudeRequest.system` from `Option<String>` to `Option<Vec<SystemBlock>>` where `SystemBlock` is `{ type: "text", text: String, cache_control: Option<CacheControl> }`
- Mark the system block with `cache_control: {"type": "ephemeral"}`
- Add `cache_control: Option<CacheControl>` to `ClaudeTool` struct, set on the **last** tool definition only (Anthropic requires cache breakpoint placement, not per-tool). When the tools array is empty, skip cache_control on tools entirely.
- Prompt caching is now GA on the Anthropic API — no beta header required

**OpenRouter (pass-through):**
- For the system message, convert `content` from a plain string `serde_json::Value::String(...)` to an array-of-content-blocks format: `[{"type": "text", "text": "...", "cache_control": {"type": "ephemeral"}}]`. This is required because OpenRouter passes Anthropic's `cache_control` through inside content blocks, not as a peer field on the message.
- Add `cache_control` to the last `OaiTool` in the `tools` array (same content-block nesting)
- For non-Anthropic models behind OpenRouter, the extra `cache_control` fields are ignored harmlessly

**Response tracking:**
- Add optional `cache_creation_input_tokens` and `cache_read_input_tokens` fields to usage parsing in both providers
- Log cache hit/miss rates via `tracing::debug!`
- Note on Anthropic's usage response: `input_tokens` reflects **non-cached** tokens only. `cache_creation_input_tokens` and `cache_read_input_tokens` are separate fields. For `LlmGateway` token tracking, we continue reporting `input_tokens` as-is (the gateway tracks volume, not cost). Cache savings are a billing benefit, not a token-count reduction.

### Files Changed

| File | Change |
|------|--------|
| `crates/swx-llm/src/claude.rs` | `SystemBlock` struct, `CacheControl` struct, modify `ClaudeRequest.system` type, add `cache_control` to `ClaudeTool`, parse cache usage fields, log cache stats |
| `crates/swx-llm/src/openrouter.rs` | Convert system message content to array-of-blocks with `cache_control`, add `cache_control` to last `OaiTool`, parse cache usage fields, log cache stats |

### Expected Savings

- Cache hit rate ~80% after first turn (system + tools identical across turns)
- ~2.7K tokens cached per turn × 0.9x discount = ~2.4K tokens saved per turn
- Over 15 turns: ~36K tokens saved (input cost reduced ~30%)

---

## Section 2: Context Summarization

### Problem

In long multi-turn runs (10+ turns), the AgentRunner accumulates the entire conversation history. The existing `trim_context()` uses a simple sliding window that drops old messages wholesale, losing important context like which files were modified and what approach was being taken.

### Design

Add a `summarize_middle_context()` method that replaces old middle turns with a structured LLM-generated summary, preserving more semantic information than raw deletion.

**Trigger:** When `messages.len() > summarization_threshold` (default: 24 messages, configurable via `AgentRunner::with_summarization_threshold()`). Note: each tool-use turn produces 2 messages (assistant with tool_calls + user with tool_results), so 24 messages corresponds to roughly 10-11 actual LLM turns after the initial 2 messages.

**What gets summarized:** Messages between index 2 (after system prompt + initial user message) and `messages.len() - 6` (preserving the last 3 exchange pairs / 6 messages verbatim).

**Summary injection — maintaining message alternation:** The Anthropic API requires strict user/assistant alternation. After removing middle messages, we must ensure the alternation constraint is preserved:
1. Remove messages from index 2 through `messages.len() - 6`
2. Insert an `Role::Assistant` message at index 2: `"Understood. Continuing work on this task."`
3. Insert a `Role::User` message at index 3 containing the structured summary

This produces: `[System, User(initial), Assistant(ack), User(summary), ...preserved tail...]` — valid alternation.

**Summary format:**
```
[CONVERSATION SUMMARY - turns 2 through N]
Files modified: file1.rs, file2.rs
Approach taken: <1-2 sentences>
Key decisions: <bullet list>
Current status: <1 sentence>
[END SUMMARY]
```

**LLM call for summarization:**
- Uses the same `LlmGateway` with a new `AgentId::Summarizer` variant added to the `AgentId` enum in `swx-core`. This is a lightweight internal agent (no mailbox, no actor) — only used as an identifier for gateway budget tracking.
- System prompt: fixed 3-sentence instruction to produce a structured summary
- User message: the middle messages to summarize, with tool results pre-truncated to 200 chars each (prevents the summarizer from receiving unbounded tool output)
- `max_tokens: 512` (summaries are short)
- Fire-and-forget error handling: if summarization fails, fall back to existing `trim_context()` behavior (log a warning, do not crash)

**Integration with trim_context():**
- `summarize_middle_context()` runs **before** `trim_context()` as an earlier, smarter reduction
- `trim_context()` remains as the safety net for extreme cases
- If summarization already ran on this conversation (detected by the presence of `[CONVERSATION SUMMARY` in messages[3]), skip re-summarization to avoid summarizing summaries

### Files Changed

| File | Change |
|------|--------|
| `crates/swx-core/src/agent.rs` | Add `Summarizer` variant to `AgentId` enum |
| `crates/swx-actors/src/tools/runner.rs` | Add `summarization_threshold` field to `AgentRunner`, add `with_summarization_threshold()` builder, add `summarize_middle_context()` async method, call it before `trim_context()` in the main loop |

### Expected Savings

- A 15-turn run with ~5K tokens of middle context compresses to ~200 tokens
- Net savings: ~4.8K tokens per turn after summarization, compounding over subsequent turns
- Combined with caching: middle turns stop growing while prefix stays cached

---

## Section 3: Tool Result Compression

### Problem

Tool results are the largest token consumers in multi-turn runs. The current `truncate_output()` function applies a blunt 200KB byte cut regardless of content type. `run_command` doesn't use truncation at all — raw stdout/stderr goes directly into the conversation.

The issue is twofold:
1. 200KB is far more than an LLM needs to understand a result (~50KB is generous)
2. Different tools produce structurally different output — a smart compressor can preserve the useful parts

### Design

Replace the single `truncate_output()` with a tool-aware `compress_tool_result()` function that applies type-specific compression strategies.

**New function signature:**
```rust
pub fn compress_tool_result(tool_name: &str, result: ToolResult) -> ToolResult
```

Takes ownership of the `ToolResult`, compresses `result.content` based on `tool_name` and `result.is_error`, and returns a new `ToolResult` with compressed content (other fields like `tool_use_id` preserved).

**Per-tool strategies:**

| Tool | Strategy | Threshold |
|------|----------|-----------|
| `list_files` | If >100 entries: keep first 50 + "...and N more files". If >500 entries: summarize as directory tree (top-level dirs with counts) | 100 entries |
| `search_files` | If >30 matches: keep first 20 with full context + "...and N more matches across M files" | 30 matches |
| `run_command` | Keep first 4KB + last 4KB with `...[trimmed N lines]...` in between. Error output (`is_error == true`): keep full content up to 8KB (errors are diagnostic, don't truncate the middle) | 8KB total |
| `git_diff` | Same first-4KB + last-4KB strategy as `run_command` — diffs can be 50KB+ after multi-file writes | 8KB total |
| `read_file` | No change — already bounded by the read_file tool itself | N/A |
| `write_file` / `edit_file` | No change — results are short confirmation messages | N/A |
| `git_status` / `git_commit` | No change — typically under 4KB | N/A |
| `activate_skill` | No change — skill content should be loaded in full (it's context the agent needs) | N/A |
| `query_peer` | Generic fallback (50KB) — peer responses are LLM-generated and typically concise | 50KB |
| Other / unknown | Apply generic truncation at 50KB (down from 200KB) | 50KB |

**Call site:** In `AgentRunner::run()`, **after** the artifact tracking block (which checks `result.is_error` and `tc.input["path"]` but doesn't read `result.content`) and **before** the result is pushed into `tool_results`. This is around line 470 in runner.rs.

```rust
// (after artifact tracking at lines 453-469)
let result = compress_tool_result(&tc.name, result);  // compress before pushing
tool_results.push(result);
```

The `compress_tool_result` function takes ownership of the `ToolResult` and returns a new one with compressed `content`. When `is_error` is true, error-specific strategies apply (see table above).

**What changes for existing `truncate_output()`:**
- `truncate_output()` in `mod.rs` is renamed to `truncate_generic()` and used as the internal helper for the generic fallback strategy within `compress_tool_result()`
- `list_files` and `search_files` no longer call `truncate_output()` internally; compression happens at the runner level
- `MAX_TOOL_OUTPUT_BYTES` drops from 200KB to 50KB for the generic fallback

**Observability:** Each compression that actually triggers logs via `tracing::debug!` with the tool name, original size, compressed size, and strategy used. Example: `debug!(tool = "run_command", original = 45000, compressed = 8192, strategy = "head_tail", "tool result compressed")`

### Files Changed

| File | Change |
|------|--------|
| `crates/swx-actors/src/tools/mod.rs` | Add `compress_tool_result()` function, reduce `MAX_TOOL_OUTPUT_BYTES` to 50KB, keep `truncate_output()` as internal helper |
| `crates/swx-actors/src/tools/runner.rs` | Call `compress_tool_result()` after each `tools.execute()` return |
| `crates/swx-actors/src/tools/list_files.rs` | Remove `truncate_output()` call (compression now at runner level) |
| `crates/swx-actors/src/tools/search.rs` | Remove `truncate_output()` call (compression now at runner level) |

### Expected Savings

- `run_command` (test output, build output): 60-80% reduction on large outputs
- `list_files` on large directories: 70-90% reduction
- `search_files` on broad matches: 50-70% reduction
- Overall tool result tokens per task: ~40-60% reduction

---

## Combined Impact

| Optimization | Tokens Saved Per Turn | Mechanism |
|---|---|---|
| Prompt Caching | ~2.4K | Cached prefix at 0.1x cost |
| Context Summarization | ~4.8K | Middle turns compressed |
| Tool Result Compression | ~3-10K | Smaller tool results |

**For a typical 15-turn task run (~60K tokens baseline):**
- Prompt caching: saves ~36K input tokens (cost, not count)
- Context summarization: saves ~20K tokens from compounding growth
- Tool result compression: saves ~15K tokens from smaller results

**Implementation order dependency:** These savings are not purely additive. Section 3 (tool result compression) should be implemented first because it reduces the size of tool results stored in messages. When Section 2 (context summarization) runs later, it operates on already-compressed messages, making the summarization LLM call cheaper and the summaries more focused. Section 1 (prompt caching) is independent of the other two.

**Estimated total reduction: 40-60% of token consumption.**

---

## Non-Goals

- **Streaming support**: Both providers currently use non-streaming (batch) API calls. Prompt caching works with both streaming and non-streaming, so no changes needed.
- **Model-specific caching behavior**: We mark content as cacheable; whether the provider actually caches it depends on model support and minimum token thresholds. No feature flags needed — cache markers are harmless when ignored.
- **Summarization model selection**: We use the same gateway for summarization calls. Model routing (cheap vs expensive) is a gateway configuration concern, not a concern for this design.
- **Token counting accuracy**: We continue using the `chars / 4` heuristic for estimation. Exact tokenization would require model-specific tokenizers and isn't worth the complexity.

## Testing Strategy

**Section 1 — Prompt Caching:**
- Unit test: serialize `ClaudeRequest` and verify `cache_control` markers appear in the system block and on the last tool
- Unit test: serialize `OpenRouterRequest` and verify system message content is array-of-blocks with `cache_control`
- Unit test: when tools array is empty, no cache_control on tools (edge case)
- Unit test: parse response with `cache_creation_input_tokens` and `cache_read_input_tokens` fields present
- Integration test (requires API key): verify `cache_read_input_tokens > 0` on second call with identical prefix

**Section 2 — Context Summarization:**
- Unit test with MockProvider: verify messages are compressed after threshold (24 messages)
- Unit test: verify message alternation is preserved after summarization (User/Assistant/User pattern)
- Unit test: verify fallback to `trim_context()` when summarization LLM call fails (mock returns error)
- Unit test: verify that tool results in middle messages are pre-truncated to 200 chars before being sent to the summarizer
- Unit test: verify re-summarization is skipped when summary marker already exists in messages
- Unit test: verify that `trim_context()` still works correctly on already-summarized messages (summary + tail still over budget)

**Section 3 — Tool Result Compression:**
- Unit test: `list_files` with 50 entries → no compression; 150 entries → first 50 + count; 600 entries → directory tree summary
- Unit test: `search_files` with 20 matches → no compression; 40 matches → first 20 + count
- Unit test: `run_command` with 4KB output → no compression; 20KB output → first 4KB + last 4KB + trimmed notice
- Unit test: `run_command` with `is_error == true` → preserve full content up to 8KB, no middle trimming
- Unit test: `git_diff` with 60KB output → same head/tail strategy as `run_command`
- Unit test: generic fallback at 50KB for unknown tool names
- Unit test: compression markers (e.g., `...[trimmed N lines]...`) produce valid UTF-8 and don't break mid-line
- Observability: verify `tracing::debug!` is emitted with original/compressed sizes when compression triggers
