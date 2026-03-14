# Token Optimization Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce per-task token consumption by 40-60% through tool result compression, prompt caching, and context summarization.

**Architecture:** Three independent optimizations. Tool result compression lives in `swx-actors` (tool output layer). Prompt caching lives in `swx-llm` (provider layer, transparent to callers). Context summarization lives in `swx-actors` (AgentRunner), using the LlmGateway for a cheap summarization call. Implementation order: Section 3 → Section 1 → Section 2 (compression first so summarization operates on smaller messages).

**Tech Stack:** Rust, serde_json, async_trait, reqwest, tokio, tracing

---

## File Structure

| File | Responsibility | Action |
|------|---------------|--------|
| `crates/swx-actors/src/tools/mod.rs` | Tool registry, `compress_tool_result()` function | Modify |
| `crates/swx-actors/src/tools/runner.rs` | AgentRunner multi-turn loop, call compression + summarization | Modify |
| `crates/swx-actors/src/tools/list_files.rs` | List files tool — remove internal truncation | Modify |
| `crates/swx-actors/src/tools/search.rs` | Search files tool — remove internal truncation | Modify |
| `crates/swx-llm/src/claude.rs` | Claude provider — add cache_control to system + tools | Modify |
| `crates/swx-llm/src/openrouter.rs` | OpenRouter provider — add cache_control passthrough | Modify |
| `crates/swx-core/src/agent.rs` | AgentId enum — add Summarizer variant | Modify |

---

## Chunk 1: Tool Result Compression

### Task 1: Add `compress_tool_result()` function to tools/mod.rs

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs:40-68`
- Test: inline `#[cfg(test)]` module in same file

- [ ] **Step 1: Write failing tests for compress_tool_result**

Add to the existing `#[cfg(test)] mod tests` block at the bottom of `crates/swx-actors/src/tools/mod.rs`:

```rust
#[test]
fn compress_list_files_under_threshold() {
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: (0..50).map(|i| format!("file_{}.rs", i)).collect::<Vec<_>>().join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("list_files", result);
    assert!(!compressed.content.contains("more files"));
}

#[test]
fn compress_list_files_over_threshold() {
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: (0..150).map(|i| format!("file_{}.rs", i)).collect::<Vec<_>>().join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("list_files", result);
    assert!(compressed.content.contains("more files"));
    // Should keep first 50
    assert!(compressed.content.contains("file_0.rs"));
    assert!(compressed.content.contains("file_49.rs"));
    assert!(!compressed.content.contains("file_50.rs"));
}

#[test]
fn compress_search_files_over_threshold() {
    let lines: Vec<String> = (0..40).map(|i| format!("src/file_{}.rs:10: match line {}", i, i)).collect();
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: lines.join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("search_files", result);
    assert!(compressed.content.contains("more matches"));
}

#[test]
fn compress_run_command_large_output() {
    let lines: Vec<String> = (0..5000).map(|i| format!("line {}", i)).collect();
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: lines.join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("run_command", result);
    assert!(compressed.content.contains("trimmed"));
    assert!(compressed.content.contains("line 0"));
    assert!(compressed.content.contains("line 4999"));
    assert!(compressed.content.len() < 10000);
}

#[test]
fn compress_run_command_error_preserved() {
    let content = "x".repeat(6000);
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: content.clone(),
        is_error: true,
    };
    let compressed = compress_tool_result("run_command", result);
    // Errors under 8KB should be preserved fully
    assert_eq!(compressed.content, content);
}

#[test]
fn compress_git_diff_large() {
    let lines: Vec<String> = (0..3000).map(|i| format!("+added line {}", i)).collect();
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: lines.join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("git_diff", result);
    assert!(compressed.content.contains("trimmed"));
    assert!(compressed.content.len() < 10000);
}

#[test]
fn compress_generic_fallback() {
    let content = "x".repeat(60_000);
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content,
        is_error: false,
    };
    let compressed = compress_tool_result("unknown_tool", result);
    assert!(compressed.content.len() <= MAX_TOOL_OUTPUT_BYTES + 200); // +200 for truncation notice
}

#[test]
fn compress_small_output_unchanged() {
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: "small output".into(),
        is_error: false,
    };
    let compressed = compress_tool_result("run_command", result);
    assert_eq!(compressed.content, "small output");
}

#[test]
fn compress_list_files_tree_summary() {
    // >500 entries should produce directory tree summary
    let lines: Vec<String> = (0..600).map(|i| format!("src/dir{}/{}.rs", i % 10, i)).collect();
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content: lines.join("\n"),
        is_error: false,
    };
    let compressed = compress_tool_result("list_files", result);
    assert!(compressed.content.contains("600 files total"));
    assert!(compressed.content.contains("Directory tree"));
}

#[test]
fn compress_utf8_safe_truncation() {
    // Create output with multi-byte UTF-8 characters (emoji)
    let emoji_line = "result: \u{1F600}".to_string(); // 😀 is 4 bytes
    let content = std::iter::repeat(emoji_line.as_str())
        .take(10000)
        .collect::<Vec<_>>()
        .join("\n");
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content,
        is_error: false,
    };
    // Should not panic on multi-byte boundary
    let compressed = compress_tool_result("unknown_tool", result);
    // Verify it's valid UTF-8 (would have panicked already if not)
    assert!(compressed.content.len() > 0);
}

#[test]
fn compress_head_tail_utf8_safe() {
    let emoji_line = "diff: \u{1F4A5}".to_string(); // 💥 is 4 bytes
    let content = std::iter::repeat(emoji_line.as_str())
        .take(5000)
        .collect::<Vec<_>>()
        .join("\n");
    let result = ToolResult {
        tool_use_id: "t1".into(),
        content,
        is_error: false,
    };
    // Should not panic
    let compressed = compress_tool_result("git_diff", result);
    assert!(compressed.content.contains("trimmed"));
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-actors -- compress_ --no-run 2>&1 | head -20`
Expected: compilation error — `compress_tool_result` not defined yet

- [ ] **Step 3: Implement compress_tool_result**

In `crates/swx-actors/src/tools/mod.rs`, change `MAX_TOOL_OUTPUT_BYTES` from 200KB to 50KB. Keep the existing `truncate_output` as a **deprecated public wrapper** (so `list_files.rs` and `search.rs` still compile — Task 2 removes those callers). Add the new compression function and helpers.

**Important:** `ToolResult` is already imported at line 8 via `use swx_llm::provider::{ToolDefinition, ToolResult};` — do NOT add a duplicate import.

```rust
/// Max bytes of tool output before generic truncation (50KB).
pub const MAX_TOOL_OUTPUT_BYTES: usize = 50_000;

/// Max entries before list_files compression kicks in.
const LIST_FILES_THRESHOLD: usize = 100;
/// Entries to keep when list_files compresses.
const LIST_FILES_KEEP: usize = 50;
/// Large list threshold for directory tree summary.
const LIST_FILES_TREE_THRESHOLD: usize = 500;
/// Max matches before search_files compression kicks in.
const SEARCH_THRESHOLD: usize = 30;
/// Matches to keep when search_files compresses.
const SEARCH_KEEP: usize = 20;
/// Max bytes for head+tail compression (run_command, git_diff).
const HEAD_TAIL_BYTES: usize = 4096;
/// Max bytes for error output preservation.
const ERROR_MAX_BYTES: usize = 8192;
```

Replace the existing `truncate_output` function body but keep it `pub` as a **deprecated wrapper** (Task 2 will remove the callers, then we can delete this):

```rust
/// Truncate tool output if it exceeds the max size.
/// DEPRECATED: Use compress_tool_result() at the runner level instead.
/// Kept temporarily until per-tool callers are removed.
pub fn truncate_output(output: String) -> String {
    truncate_generic(output)
}

/// Find the last valid UTF-8 char boundary at or before `index`.
fn utf8_safe_index(s: &str, index: usize) -> usize {
    if index >= s.len() {
        return s.len();
    }
    // Walk backward to find a char boundary
    let mut i = index;
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

/// Generic truncation at MAX_TOOL_OUTPUT_BYTES, cutting at last newline.
fn truncate_generic(output: String) -> String {
    if output.len() <= MAX_TOOL_OUTPUT_BYTES {
        return output;
    }
    let safe_end = utf8_safe_index(&output, MAX_TOOL_OUTPUT_BYTES);
    let cut = output[..safe_end].rfind('\n').unwrap_or(safe_end);
    format!(
        "{}\n\n... [OUTPUT TRUNCATED — {} bytes total, showing first {}]",
        &output[..cut],
        output.len(),
        cut
    )
}

/// Compress tool result based on tool-specific strategies.
/// Called by AgentRunner after tool execution, before appending to conversation.
#[must_use]
pub fn compress_tool_result(tool_name: &str, mut result: ToolResult) -> ToolResult {
    let original_len = result.content.len();

    let strategy = match tool_name {
        "list_files" => {
            result.content = compress_list_files(result.content);
            "list_files"
        }
        "search_files" => {
            result.content = compress_search_files(result.content);
            "search_files"
        }
        "run_command" | "git_diff" => {
            result.content = compress_head_tail(result.content, result.is_error);
            "head_tail"
        }
        // These tools produce bounded/small output — no compression
        "read_file" | "write_file" | "edit_file" | "git_status"
        | "git_commit" | "activate_skill" => "passthrough",
        // Generic fallback for query_peer, unknown tools
        _ => {
            result.content = truncate_generic(result.content);
            "generic"
        }
    };

    let compressed_len = result.content.len();
    if compressed_len < original_len {
        tracing::debug!(
            tool = tool_name,
            original = original_len,
            compressed = compressed_len,
            strategy = strategy,
            "tool result compressed"
        );
    }

    result
}

fn compress_list_files(output: String) -> String {
    let lines: Vec<&str> = output.lines().collect();
    if lines.len() <= LIST_FILES_THRESHOLD {
        return output;
    }
    // Very large listings: produce directory tree summary
    if lines.len() > LIST_FILES_TREE_THRESHOLD {
        use std::collections::HashMap;
        let mut dir_counts: HashMap<&str, usize> = HashMap::new();
        for line in &lines {
            let dir = line.rsplit_once('/').map(|(d, _)| d).unwrap_or(".");
            // Take only the first path component for top-level grouping
            let top = dir.split('/').next().unwrap_or(".");
            *dir_counts.entry(top).or_default() += 1;
        }
        let mut dirs: Vec<_> = dir_counts.into_iter().collect();
        dirs.sort_by(|a, b| b.1.cmp(&a.1));
        let tree: Vec<String> = dirs.iter().map(|(d, c)| format!("  {}/  ({} files)", d, c)).collect();
        return format!(
            "{} files total. Directory tree:\n{}\n\n[Use a more specific path to list individual files.]",
            lines.len(),
            tree.join("\n")
        );
    }
    let kept: Vec<&str> = lines[..LIST_FILES_KEEP].to_vec();
    format!(
        "{}\n\n... [{} total files, showing first {}. Use a more specific path to narrow results.]",
        kept.join("\n"),
        lines.len(),
        LIST_FILES_KEEP
    )
}

fn compress_search_files(output: String) -> String {
    let lines: Vec<&str> = output.lines().collect();
    if lines.len() <= SEARCH_THRESHOLD {
        return output;
    }
    let kept: Vec<&str> = lines[..SEARCH_KEEP].to_vec();
    format!(
        "{}\n\n... [{} total matches, showing first {}. Use a more specific pattern to narrow results.]",
        kept.join("\n"),
        lines.len(),
        SEARCH_KEEP
    )
}

fn compress_head_tail(output: String, is_error: bool) -> String {
    // Errors: preserve full content up to ERROR_MAX_BYTES
    if is_error {
        if output.len() <= ERROR_MAX_BYTES {
            return output;
        }
        return head_tail_split(&output, ERROR_MAX_BYTES / 2);
    }

    let total_budget = HEAD_TAIL_BYTES * 2; // 8KB total
    if output.len() <= total_budget {
        return output;
    }
    head_tail_split(&output, HEAD_TAIL_BYTES)
}

fn head_tail_split(output: &str, half_budget: usize) -> String {
    let safe_head = utf8_safe_index(output, half_budget);
    let head_end = output[..safe_head]
        .rfind('\n')
        .unwrap_or(safe_head);
    let tail_start_search = output.len().saturating_sub(half_budget);
    let safe_tail_search = utf8_safe_index(output, tail_start_search);
    let tail_start = output[safe_tail_search..]
        .find('\n')
        .map(|p| safe_tail_search + p + 1)
        .unwrap_or(safe_tail_search);

    let head_lines = output[..head_end].lines().count();
    let tail_lines = output[tail_start..].lines().count();
    let total_lines = output.lines().count();
    let trimmed_lines = total_lines.saturating_sub(head_lines + tail_lines);

    format!(
        "{}\n\n... [trimmed {} lines out of {} total]\n\n{}",
        &output[..head_end],
        trimmed_lines,
        total_lines,
        &output[tail_start..]
    )
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-actors -- compress_ -v`
Expected: all 8 compress_ tests PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs
git commit -m "feat(swx-actors): add tool-aware compress_tool_result function

Replaces blunt 200KB truncation with per-tool compression strategies:
- list_files: keep first 50 entries when >100
- search_files: keep first 20 matches when >30
- run_command/git_diff: head+tail 4KB each
- errors: preserve up to 8KB
- generic fallback: 50KB (down from 200KB)"
```

---

### Task 2: Wire compression into AgentRunner and remove old truncation calls

**Files:**
- Modify: `crates/swx-actors/src/tools/runner.rs:470`
- Modify: `crates/swx-actors/src/tools/list_files.rs` (remove `truncate_output` import and calls)
- Modify: `crates/swx-actors/src/tools/search.rs` (remove `truncate_output` import and calls)

- [ ] **Step 1: Wire compress_tool_result into runner.rs**

In `crates/swx-actors/src/tools/runner.rs`, add import at top:

```rust
use super::compress_tool_result;
```

At line 470 (the `tool_results.push(result);` line), change to:

```rust
                    let result = compress_tool_result(&tc.name, result);
                    tool_results.push(result);
```

- [ ] **Step 2: Remove truncate_output from list_files.rs**

In `crates/swx-actors/src/tools/list_files.rs`:

Line 7 — change:
```rust
use super::{Tool, path_is_ignored, truncate_output};
```
to:
```rust
use super::{Tool, path_is_ignored};
```

Line 84 — change:
```rust
            Ok(truncate_output(paths.join("\n")))
```
to:
```rust
            Ok(paths.join("\n"))
```

Line 110 — change:
```rust
            Ok(truncate_output(entries.join("\n")))
```
to:
```rust
            Ok(entries.join("\n"))
```

- [ ] **Step 3: Remove truncate_output from search.rs**

In `crates/swx-actors/src/tools/search.rs`:

Line 9 — change:
```rust
use super::{Tool, path_is_ignored, truncate_output};
```
to:
```rust
use super::{Tool, path_is_ignored};
```

Line 130 — change:
```rust
            Ok(truncate_output(matches.join("\n")))
```
to:
```rust
            Ok(matches.join("\n"))
```

- [ ] **Step 4: Verify compilation and run all tests**

Run: `cargo test -p swx-actors -v 2>&1 | tail -20`
Expected: all tests PASS, no compilation errors

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/runner.rs crates/swx-actors/src/tools/list_files.rs crates/swx-actors/src/tools/search.rs
git commit -m "feat(swx-actors): wire compress_tool_result into AgentRunner

Compression now happens at the runner level after tool execution,
before results enter the conversation. Removed per-tool truncation
from list_files and search_files."
```

---

## Chunk 2: Prompt Caching

### Task 3: Add prompt caching to ClaudeProvider

**Files:**
- Modify: `crates/swx-llm/src/claude.rs`
- Test: inline `#[cfg(test)]` at bottom of same file

- [ ] **Step 1: Write failing tests**

Add to `crates/swx-llm/src/claude.rs` (create a `#[cfg(test)] mod tests` block):

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_control_in_system_block() {
        let system = vec![SystemBlock {
            block_type: "text".into(),
            text: "You are a backend agent.".into(),
            cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
        }];
        let json = serde_json::to_value(&system).unwrap();
        let arr = json.as_array().unwrap();
        assert_eq!(arr.len(), 1);
        let block = &arr[0];
        assert_eq!(block["type"], "text");
        assert!(block["cache_control"].is_object());
        assert_eq!(block["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn cache_control_on_last_tool_only() {
        let tools = vec![
            ClaudeTool {
                name: "read_file".into(),
                description: "Read a file".into(),
                input_schema: serde_json::json!({}),
                cache_control: None,
            },
            ClaudeTool {
                name: "write_file".into(),
                description: "Write a file".into(),
                input_schema: serde_json::json!({}),
                cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
            },
        ];
        let json = serde_json::to_value(&tools).unwrap();
        let arr = json.as_array().unwrap();
        assert!(arr[0]["cache_control"].is_null());
        assert_eq!(arr[1]["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn empty_tools_no_cache_control() {
        let tools: Vec<ClaudeTool> = vec![];
        let json = serde_json::to_value(&tools).unwrap();
        assert!(json.as_array().unwrap().is_empty());
    }

    #[test]
    fn usage_with_cache_fields() {
        let json = r#"{"input_tokens": 100, "output_tokens": 50, "cache_creation_input_tokens": 200, "cache_read_input_tokens": 300}"#;
        let usage: Usage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.input_tokens, 100);
        assert_eq!(usage.cache_creation_input_tokens.unwrap(), 200);
        assert_eq!(usage.cache_read_input_tokens.unwrap(), 300);
    }

    #[test]
    fn usage_without_cache_fields() {
        let json = r#"{"input_tokens": 100, "output_tokens": 50}"#;
        let usage: Usage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.input_tokens, 100);
        assert!(usage.cache_creation_input_tokens.is_none());
        assert!(usage.cache_read_input_tokens.is_none());
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-llm -- cache_control --no-run 2>&1 | head -10`
Expected: compilation error — `SystemBlock`, `CacheControl` not defined, `Usage` missing cache fields

- [ ] **Step 3: Implement prompt caching structs and modify ClaudeProvider**

Rewrite `crates/swx-llm/src/claude.rs` — the changes:

**Add new structs** (after the existing `ClaudeTool` struct):

```rust
#[derive(Debug, Serialize, Deserialize, Clone)]
struct CacheControl {
    #[serde(rename = "type")]
    control_type: String,
}

#[derive(Debug, Serialize, Clone)]
struct SystemBlock {
    #[serde(rename = "type")]
    block_type: String,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<CacheControl>,
}
```

**Add `cache_control` to `ClaudeTool`:**

```rust
#[derive(Debug, Serialize)]
struct ClaudeTool {
    name: String,
    description: String,
    input_schema: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<CacheControl>,
}
```

**Change `ClaudeRequest.system`** from `Option<String>` to `Option<Vec<SystemBlock>>`:

```rust
#[derive(Debug, Serialize)]
struct ClaudeRequest {
    model: String,
    max_tokens: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<Vec<SystemBlock>>,
    messages: Vec<ClaudeMessage>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    tools: Vec<ClaudeTool>,
}
```

**Add cache fields to `Usage`:**

```rust
#[derive(Debug, Deserialize)]
struct Usage {
    input_tokens: u64,
    output_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_input_tokens: Option<u64>,
}
```

**Update the `chat()` method** — system text assembly:

```rust
let system_blocks: Option<Vec<SystemBlock>> = {
    let sys_parts: Vec<&str> = messages.iter()
        .filter(|m| matches!(m.role, Role::System))
        .map(|m| m.content.as_str())
        .collect();
    if sys_parts.is_empty() {
        None
    } else {
        Some(vec![SystemBlock {
            block_type: "text".into(),
            text: sys_parts.join("\n\n"),
            cache_control: Some(CacheControl { control_type: "ephemeral".into() }),
        }])
    }
};
```

**Update tool construction** — set `cache_control` on last tool only:

```rust
let claude_tools: Vec<ClaudeTool> = tools.iter().enumerate().map(|(i, t)| {
    ClaudeTool {
        name: t.name.clone(),
        description: t.description.clone(),
        input_schema: t.input_schema.clone(),
        cache_control: if i == tools.len() - 1 {
            Some(CacheControl { control_type: "ephemeral".into() })
        } else {
            None
        },
    }
}).collect();
```

**Update request construction** — use `system_blocks`:

```rust
let request = ClaudeRequest {
    model: config.model.clone(),
    max_tokens: config.max_tokens,
    temperature: config.temperature,
    system: system_blocks,
    messages: claude_messages,
    tools: claude_tools,
};
```

**Add cache logging** after parsing the response:

```rust
if let Some(created) = response.usage.cache_creation_input_tokens {
    debug!(cache_creation_tokens = created, "prompt cache: new cache entry created");
}
if let Some(read) = response.usage.cache_read_input_tokens {
    debug!(cache_read_tokens = read, "prompt cache: cache hit");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-llm -- claude::tests -v`
Expected: all 5 tests PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-llm/src/claude.rs
git commit -m "feat(swx-llm): add prompt caching to ClaudeProvider

Marks system message and last tool definition with cache_control ephemeral.
Parses cache_creation_input_tokens and cache_read_input_tokens from response.
No beta header needed — prompt caching is GA."
```

---

### Task 4: Add prompt caching to OpenRouterProvider

**Files:**
- Modify: `crates/swx-llm/src/openrouter.rs`
- Test: inline `#[cfg(test)]` at bottom of same file

- [ ] **Step 1: Write failing tests**

Add to `crates/swx-llm/src/openrouter.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_message_content_blocks_with_cache_control() {
        // Simulate what the chat() method produces for a system message
        let content = serde_json::json!([{
            "type": "text",
            "text": "You are a backend agent.",
            "cache_control": {"type": "ephemeral"}
        }]);
        let msg = OaiMessage {
            role: "system".into(),
            content: Some(content.clone()),
            tool_calls: None,
            tool_call_id: None,
        };
        let json = serde_json::to_value(&msg).unwrap();
        let arr = json["content"].as_array().unwrap();
        assert_eq!(arr[0]["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn cache_control_on_last_tool() {
        let tool = OaiTool {
            tool_type: "function".into(),
            function: OaiToolDef {
                name: "write_file".into(),
                description: "Write a file".into(),
                parameters: serde_json::json!({}),
            },
            cache_control: Some(OaiCacheControl { control_type: "ephemeral".into() }),
        };
        let json = serde_json::to_value(&tool).unwrap();
        assert_eq!(json["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn non_system_messages_plain_string() {
        let msg = OaiMessage {
            role: "user".into(),
            content: Some(serde_json::Value::String("hello".into())),
            tool_calls: None,
            tool_call_id: None,
        };
        let json = serde_json::to_value(&msg).unwrap();
        assert_eq!(json["content"], "hello");
    }

    #[test]
    fn usage_with_cache_fields() {
        let json = r#"{"prompt_tokens": 100, "completion_tokens": 50, "cache_creation_input_tokens": 200, "cache_read_input_tokens": 300}"#;
        let usage: OaiUsage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.prompt_tokens, 100);
        assert_eq!(usage.cache_creation_input_tokens.unwrap(), 200);
    }

    #[test]
    fn usage_without_cache_fields() {
        let json = r#"{"prompt_tokens": 100, "completion_tokens": 50}"#;
        let usage: OaiUsage = serde_json::from_str(json).unwrap();
        assert_eq!(usage.prompt_tokens, 100);
        assert!(usage.cache_creation_input_tokens.is_none());
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-llm -- openrouter::tests --no-run 2>&1 | head -10`
Expected: compilation error — `OaiCacheControl` not defined, `OaiUsage` missing cache fields

- [ ] **Step 3: Implement prompt caching for OpenRouter**

**Add `OaiCacheControl` struct:**

```rust
#[derive(Debug, Serialize, Deserialize, Clone)]
struct OaiCacheControl {
    #[serde(rename = "type")]
    control_type: String,
}
```

**Add `cache_control` to `OaiTool`:**

```rust
#[derive(Debug, Serialize)]
struct OaiTool {
    #[serde(rename = "type")]
    tool_type: String,
    function: OaiToolDef,
    #[serde(skip_serializing_if = "Option::is_none")]
    cache_control: Option<OaiCacheControl>,
}
```

**Add cache fields to `OaiUsage`:**

```rust
#[derive(Debug, Deserialize)]
struct OaiUsage {
    prompt_tokens: u64,
    completion_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: Option<u64>,
    #[serde(default)]
    cache_read_input_tokens: Option<u64>,
}
```

**Update message conversion in `chat()`** — for system messages, use array-of-content-blocks:

In the `flat_map` closure, change the system message handling:

```rust
let role = match m.role {
    Role::System => "system",
    Role::User => "user",
    Role::Assistant => "assistant",
};

// ... (tool_results and tool_calls handling unchanged) ...

// Plain text message
let content_value = if matches!(m.role, Role::System) {
    // System messages use content-blocks format for cache_control passthrough
    serde_json::json!([{
        "type": "text",
        "text": m.content.clone(),
        "cache_control": {"type": "ephemeral"}
    }])
} else {
    serde_json::Value::String(m.content.clone())
};

msgs.push(OaiMessage {
    role: role.into(),
    content: Some(content_value),
    tool_calls: None,
    tool_call_id: None,
});
```

**Update tool construction** — `cache_control` on last tool:

```rust
let oai_tools: Vec<OaiTool> = tools
    .iter()
    .enumerate()
    .map(|(i, t)| OaiTool {
        tool_type: "function".into(),
        function: OaiToolDef {
            name: t.name.clone(),
            description: t.description.clone(),
            parameters: t.input_schema.clone(),
        },
        cache_control: if i == tools.len() - 1 {
            Some(OaiCacheControl { control_type: "ephemeral".into() })
        } else {
            None
        },
    })
    .collect();
```

**Add cache logging** after parsing usage:

```rust
if let Some(created) = usage.cache_creation_input_tokens {
    debug!(cache_creation_tokens = created, "prompt cache: new cache entry created");
}
if let Some(read) = usage.cache_read_input_tokens {
    debug!(cache_read_tokens = read, "prompt cache: cache hit");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-llm -- openrouter::tests -v`
Expected: all 5 tests PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-llm/src/openrouter.rs
git commit -m "feat(swx-llm): add prompt caching to OpenRouterProvider

System messages use content-blocks format with cache_control for
Anthropic passthrough. Last tool gets cache_control. Parses cache
usage fields from response."
```

---

## Chunk 3: Context Summarization

### Task 5: Add Summarizer variant to AgentId

**Files:**
- Modify: `crates/swx-core/src/agent.rs`

- [ ] **Step 1: Add Summarizer to the AgentId enum**

In `crates/swx-core/src/agent.rs`, add after `SolutionTree,` (line 40):

```rust
    // Internal (no actor, used for budget tracking only)
    Summarizer,
```

- [ ] **Step 2: Add to Display impl**

After the `AgentId::SolutionTree => "solution_tree",` line (line 72), add:

```rust
            AgentId::Summarizer => "summarizer",
```

- [ ] **Step 3: Add to FromStr impl**

After the `"solution_tree" => Ok(AgentId::SolutionTree),` line (line 111), add:

```rust
            "summarizer" => Ok(AgentId::Summarizer),
```

- [ ] **Step 4: Add to pool() impl**

Update the Evolve match arm (line 151-153) to include Summarizer:

```rust
            Self::Reflection | Self::SkillEvolver
            | Self::ScaffoldEvolver | Self::MemoryConsolidator
            | Self::SolutionTree | Self::Summarizer => AgentPool::Evolve,
```

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-core -v`
Expected: all existing tests PASS, no compilation errors

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/agent.rs
git commit -m "feat(swx-core): add Summarizer variant to AgentId

Internal agent ID for context summarization LLM calls.
No actor or mailbox — only used for gateway budget tracking."
```

---

### Task 6: Implement context summarization in AgentRunner

**Files:**
- Modify: `crates/swx-actors/src/tools/runner.rs`
- Test: inline tests in same file

- [ ] **Step 1: Write failing tests**

Add to the existing `#[cfg(test)] mod tests` block in `crates/swx-actors/src/tools/runner.rs`:

```rust
#[test]
fn summarize_skipped_when_under_threshold() {
    let messages = vec![
        ChatMessage::new(Role::System, "system"),
        ChatMessage::new(Role::User, "task"),
        ChatMessage::new(Role::Assistant, "response"),
    ];
    // 3 messages < 24 threshold — should not trigger summarization
    assert!(messages.len() <= DEFAULT_SUMMARIZATION_THRESHOLD);
}

#[test]
fn prepare_summarization_input_truncates_tool_results() {
    let long_result = "x".repeat(500);
    let msg = ChatMessage {
        role: Role::User,
        content: String::new(),
        tool_calls: vec![],
        tool_results: vec![ToolResult {
            tool_use_id: "t1".into(),
            content: long_result,
            is_error: false,
        }],
    };
    let prepared = prepare_for_summarization(&[msg]);
    // Tool results should be truncated to 200 chars
    assert!(prepared.len() < 500);
    assert!(prepared.contains("..."));
}

#[test]
fn message_alternation_after_summary_injection() {
    let mut messages = vec![
        ChatMessage::new(Role::System, "system"),
        ChatMessage::new(Role::User, "initial task"),
    ];
    // Add enough messages to trigger summarization
    for i in 0..12 {
        messages.push(ChatMessage::new(Role::Assistant, format!("response {}", i)));
        messages.push(ChatMessage::new(Role::User, format!("followup {}", i)));
    }
    assert!(messages.len() > 24);

    let summary_text = "[CONVERSATION SUMMARY]\nFiles modified: foo.rs\n[END SUMMARY]";
    inject_summary(&mut messages, summary_text);

    // Check alternation: System, User, Assistant, User(summary), ...tail
    assert!(matches!(messages[0].role, Role::System));
    assert!(matches!(messages[1].role, Role::User));
    assert!(matches!(messages[2].role, Role::Assistant));
    assert!(matches!(messages[3].role, Role::User));
    assert!(messages[3].content.contains("CONVERSATION SUMMARY"));
    // Tail should still be present (last 6 messages)
    assert!(messages.len() >= 4 + PRESERVED_TAIL_MESSAGES);
}

#[test]
fn re_summarization_skipped_when_marker_present() {
    let mut messages = vec![
        ChatMessage::new(Role::System, "system"),
        ChatMessage::new(Role::User, "initial task"),
        ChatMessage::new(Role::Assistant, "Understood. Continuing work on this task."),
        ChatMessage::new(Role::User, "[CONVERSATION SUMMARY - 5 middle messages compressed]\nSummary here\n[END SUMMARY]"),
    ];
    // Add tail messages
    for i in 0..12 {
        messages.push(ChatMessage::new(Role::Assistant, format!("response {}", i)));
        messages.push(ChatMessage::new(Role::User, format!("followup {}", i)));
    }
    // Should detect existing summary marker and skip
    let already_summarized = messages.get(3)
        .map(|m| m.content.contains("[CONVERSATION SUMMARY"))
        .unwrap_or(false);
    assert!(already_summarized, "should detect existing summary marker");
}

#[test]
fn inject_summary_preserves_tail_count() {
    let mut messages = vec![
        ChatMessage::new(Role::System, "system"),
        ChatMessage::new(Role::User, "initial task"),
    ];
    for i in 0..20 {
        messages.push(ChatMessage::new(Role::Assistant, format!("r{}", i)));
        messages.push(ChatMessage::new(Role::User, format!("f{}", i)));
    }
    let original_tail: Vec<String> = messages[messages.len() - PRESERVED_TAIL_MESSAGES..]
        .iter().map(|m| m.content.clone()).collect();

    inject_summary(&mut messages, "summary");

    // Last PRESERVED_TAIL_MESSAGES messages should be the same
    let new_tail: Vec<String> = messages[messages.len() - PRESERVED_TAIL_MESSAGES..]
        .iter().map(|m| m.content.clone()).collect();
    assert_eq!(original_tail, new_tail);
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-actors -- summarize --no-run 2>&1 | head -10`
Expected: compilation error — `prepare_for_summarization`, `inject_summary` not defined

- [ ] **Step 3: Implement summarization helpers and integration**

Add constants after the existing constants at the top of `runner.rs`:

```rust
/// Default message count threshold before context summarization triggers.
const DEFAULT_SUMMARIZATION_THRESHOLD: usize = 24;
/// Number of recent messages (from the tail) to preserve verbatim.
const PRESERVED_TAIL_MESSAGES: usize = 6;
/// Max chars of tool result content in summarization input.
const SUMMARIZER_TOOL_RESULT_MAX: usize = 200;
```

Add `summarization_threshold` field to `AgentRunner`:

```rust
pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,
    max_context_tokens: usize,
    summarization_threshold: usize,
    stream_fanout: Option<StreamFanOut>,
}
```

Update `new()`:

```rust
pub fn new(gateway: Arc<LlmGateway>) -> Self {
    Self {
        gateway,
        max_iterations: 50,
        max_context_tokens: DEFAULT_MAX_CONTEXT_TOKENS,
        summarization_threshold: DEFAULT_SUMMARIZATION_THRESHOLD,
        stream_fanout: None,
    }
}
```

Add builder method:

```rust
pub fn with_summarization_threshold(mut self, threshold: usize) -> Self {
    self.summarization_threshold = threshold;
    self
}
```

Add helper functions (before the `impl AgentRunner` block):

```rust
/// Prepare middle messages for summarization, truncating tool results.
fn prepare_for_summarization(messages: &[ChatMessage]) -> String {
    messages.iter().map(|m| {
        let mut parts = Vec::new();
        if !m.content.is_empty() {
            parts.push(format!("[{}]: {}", match m.role {
                Role::System => "system",
                Role::User => "user",
                Role::Assistant => "assistant",
            }, m.content));
        }
        for tc in &m.tool_calls {
            let input_str = tc.input.to_string();
            let input_preview: String = input_str.chars().take(100).collect();
            let suffix = if input_str.len() > input_preview.len() { "..." } else { "" };
            parts.push(format!("[tool_call]: {}({}{})", tc.name, input_preview, suffix));
        }
        for tr in &m.tool_results {
            let truncated: String = if tr.content.len() > SUMMARIZER_TOOL_RESULT_MAX {
                let safe: String = tr.content.chars().take(SUMMARIZER_TOOL_RESULT_MAX).collect();
                format!("{}...", safe)
            } else {
                tr.content.clone()
            };
            parts.push(format!("[tool_result]: {}", truncated));
        }
        parts.join("\n")
    }).collect::<Vec<_>>().join("\n---\n")
}

/// Inject a summary into the message list, maintaining user/assistant alternation.
/// Removes middle messages (index 2 through len-PRESERVED_TAIL_MESSAGES) and
/// inserts [Assistant(ack), User(summary)] at index 2.
fn inject_summary(messages: &mut Vec<ChatMessage>, summary: &str) {
    let tail_start = messages.len().saturating_sub(PRESERVED_TAIL_MESSAGES);
    if tail_start <= 2 {
        return; // Nothing to summarize
    }
    let tail: Vec<ChatMessage> = messages.split_off(tail_start);
    messages.truncate(2); // Keep system + initial user

    // Insert assistant ack + user summary to maintain alternation
    messages.push(ChatMessage::new(
        Role::Assistant,
        "Understood. Continuing work on this task.",
    ));
    messages.push(ChatMessage::new(Role::User, summary));
    messages.extend(tail);
}
```

In the main `run()` loop, right before the `trim_context` call (line 266-268), add summarization:

```rust
            // Summarize middle context if conversation is long
            if iterations > 1 {
                if messages.len() > self.summarization_threshold {
                    // Skip if already summarized
                    let already_summarized = messages.get(3)
                        .map(|m| m.content.contains("[CONVERSATION SUMMARY"))
                        .unwrap_or(false);
                    if !already_summarized {
                        let tail_start = messages.len().saturating_sub(PRESERVED_TAIL_MESSAGES);
                        if tail_start > 2 {
                            let middle = &messages[2..tail_start];
                            let input_text = prepare_for_summarization(middle);
                            // Use gateway for cheap summarization call
                            // Note: The gateway uses default max_tokens (16384) for this call.
                            // The system prompt constrains output length to ~200 words.
                            // A future enhancement could add chat_with_config() to LlmGateway
                            // for per-call max_tokens override, but this is sufficient for now.
                            let summarizer_msgs = vec![
                                ChatMessage::new(Role::System,
                                    "You are a conversation summarizer. Given a sequence of agent messages, produce a structured summary in UNDER 200 WORDS. Include: files modified, approach taken, key decisions, current status. Do not exceed 200 words."),
                                ChatMessage::new(Role::User, input_text),
                            ];
                            match self.gateway.chat(
                                &swx_core::agent::AgentId::Summarizer,
                                task_id,
                                &summarizer_msgs,
                                &[], // no tools
                            ).await {
                                Ok(mut stream) => {
                                    let mut summary_text = String::new();
                                    // ChatStream is Pin<Box<...>> — already pinned, use directly
                                    while let Some(event) = stream.next().await {
                                        if let ChatEvent::TextDelta(t) = event {
                                            summary_text.push_str(&t);
                                        }
                                    }
                                    if !summary_text.is_empty() {
                                        let formatted = format!(
                                            "[CONVERSATION SUMMARY - {} middle messages compressed]\n{}\n[END SUMMARY]",
                                            tail_start - 2,
                                            summary_text
                                        );
                                        inject_summary(&mut messages, &formatted);
                                        info!(
                                            compressed_messages = tail_start - 2,
                                            remaining = messages.len(),
                                            "context summarized"
                                        );
                                    }
                                }
                                Err(e) => {
                                    warn!(error = %e, "context summarization failed, falling back to trim");
                                }
                            }
                        }
                    }
                }
                trim_context(&mut messages, self.max_context_tokens);
            }
```

This replaces the existing:
```rust
            if iterations > 1 {
                trim_context(&mut messages, self.max_context_tokens);
            }
```

- [ ] **Step 4: Run all tests**

Run: `cargo test -p swx-actors -v 2>&1 | tail -30`
Expected: all tests PASS including the 3 new summarization tests

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/runner.rs
git commit -m "feat(swx-actors): add context summarization to AgentRunner

When conversation exceeds 24 messages, compresses middle turns into
a structured summary via a cheap LLM call. Maintains message
alternation (Assistant ack + User summary). Falls back to
trim_context on failure. Skips re-summarization."
```

---

### Task 7: Build, test everything, verify

**Files:**
- All modified files from Tasks 1-6

- [ ] **Step 1: Full workspace build**

Run: `cargo build --workspace 2>&1 | tail -10`
Expected: no errors

- [ ] **Step 2: Full workspace test**

Run: `cargo test --workspace 2>&1 | tail -30`
Expected: all tests PASS

- [ ] **Step 3: Verify specific test suites**

Run these in sequence:
```bash
cargo test -p swx-actors -- compress_ -v
cargo test -p swx-llm -- claude::tests -v
cargo test -p swx-llm -- openrouter::tests -v
cargo test -p swx-actors -- summarize -v
cargo test -p swx-core -- agent -v
```
Expected: all PASS

- [ ] **Step 4: Commit (if any fixes were needed)**

```bash
git add -A
git commit -m "fix: resolve any build/test issues from token optimization"
```

- [ ] **Step 5: Final verification**

Run: `cargo build --workspace && cargo test --workspace`
Expected: clean build, all tests pass
