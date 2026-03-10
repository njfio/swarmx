# Agent Tool Framework Design Spec

**Date:** 2026-03-10
**Plan:** 2C
**Status:** Approved
**Depends on:** Plan 2B (Multi-Agent Foundation)

---

## 1. Goal

Give agents real capabilities by implementing a tool-use execution loop. Agents will be able to read/write files, run commands, search code, and perform git operations — making them functional coding agents rather than text-only responders.

## 2. Architecture Overview

Three new components in `swx-actors`:

1. **Tool trait + ToolRegistry** — Trait-based tool abstraction with named dispatch
2. **AgentRunner** — Shared multi-turn LLM tool-use loop replacing duplicated per-agent code
3. **Sandbox** — Path-scoped security enforcing filesystem boundaries per task

Supporting changes:
- `ChatMessage` in `swx-llm` gains a `tool_results` field for multi-turn tool use
- `MessagePayload::TaskAssign` gains an optional `worktree_path` field
- Execution agents refactored to thin wrappers around `AgentRunner`

## 3. Tool Trait & Registry

### 3.1 Tool Trait

```rust
#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    fn parameters_schema(&self) -> serde_json::Value;
    async fn execute(&self, params: serde_json::Value) -> Result<String, String>;
}
```

Lives in `swx-actors/src/tools/mod.rs`. Each tool is a struct implementing this trait. Tools hold an `Arc<Sandbox>` for path enforcement.

Tools return `Result<String, String>` — content on success, error message on failure. The `ToolRegistry` wraps these into `swx_llm::provider::ToolResult` (adding the `tool_use_id` from the LLM's `ToolCall`). This separation keeps tools unaware of LLM protocol details.

### 3.2 ToolRegistry

```rust
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

impl ToolRegistry {
    pub fn new() -> Self;
    pub fn register(&mut self, tool: Arc<dyn Tool>);
    pub fn definitions(&self) -> Vec<ToolDefinition>;
    pub async fn execute(&self, name: &str, call_id: &str, params: Value) -> ToolResult;
    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>>;
}
```

`definitions()` converts all registered tools into `Vec<ToolDefinition>` for passing to the LLM gateway. `execute()` looks up the tool by name, calls `tool.execute(params)`, and wraps the result into a `ToolResult` with the given `call_id` as `tool_use_id`. Unknown tool names produce a `ToolResult` with `is_error: true`.

### 3.3 Tool Inventory

| Tool | Struct | File | Description |
|------|--------|------|-------------|
| `read_file` | `ReadFileTool` | `read_file.rs` | Read file contents. Params: `path` (required), `offset` (optional line), `limit` (optional line count) |
| `write_file` | `WriteFileTool` | `write_file.rs` | Write/overwrite file. Params: `path`, `content`. Creates parent dirs. |
| `edit_file` | `EditFileTool` | `edit_file.rs` | Find/replace edit. Params: `path`, `old_string`, `new_string`, `replace_all` (bool). Fails if `old_string` not found or not unique (unless `replace_all`). |
| `list_files` | `ListFilesTool` | `list_files.rs` | List directory. Params: `path` (optional, defaults to root), `pattern` (optional glob). Returns file paths. |
| `search_files` | `SearchFilesTool` | `search.rs` | Content search. Params: `pattern` (regex), `path` (optional dir), `glob` (optional file filter). Returns matching lines with file:line prefix. |
| `run_command` | `RunCommandTool` | `command.rs` | Execute shell command. Params: `command`, `timeout_ms` (optional, default 30000). Runs in sandbox root as cwd. Returns stdout+stderr. |
| `git_status` | `GitStatusTool` | `git.rs` | Git status. No params. Returns `git status --short` output. |
| `git_diff` | `GitDiffTool` | `git.rs` | Git diff. Params: `staged` (bool, optional). Returns diff output. |
| `git_commit` | `GitCommitTool` | `git.rs` | Stage and commit. Params: `files` (Vec<String>), `message`. Runs `git add` + `git commit`. |

All filesystem tools resolve paths through `Sandbox::resolve_path()` before any I/O.

## 4. AgentRunner

### 4.1 Struct

```rust
pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,  // default 50, safety limit
}
```

The runner does NOT own tools or sandbox — those are passed per-run to support per-task sandboxing.

### 4.2 Run Method

```rust
impl AgentRunner {
    pub fn new(gateway: Arc<LlmGateway>) -> Self;

    pub async fn run(
        &self,
        agent_id: &AgentId,
        task_id: &str,
        system_prompt: &str,
        user_message: &str,
        tools: &ToolRegistry,
    ) -> AgentRunResult;
}
```

### 4.3 AgentRunResult

```rust
pub struct AgentRunResult {
    pub summary: String,            // final text from last LLM turn
    pub artifacts: Vec<Artifact>,   // files created/modified (tracked by write_file/edit_file tools)
    pub iterations: u32,            // number of LLM turns
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
}
```

### 4.4 Execution Loop

```
1. Build messages: [system_prompt, user_message]
2. Call gateway.chat(agent_id, task_id, &messages, &tools.definitions())
3. Collect stream events:
   - TextDelta → accumulate into response text
   - ToolUse → collect into pending_tool_calls vec
   - Done → call gateway.record_usage(task_id, input_tokens, output_tokens),
             accumulate totals, check stop_reason
   - Error → log, continue
4. If StopReason::ToolUse:
   a. Execute each tool call via tools.execute(name, call_id, params)
      - All failures (unknown tool, sandbox violation, I/O error, timeout)
        become ToolResult { is_error: true } and are fed back to the LLM.
        The loop never aborts on tool errors — the LLM decides how to proceed.
   b. Track artifacts: if tool name is "write_file"/"edit_file" and result
      is not an error, record the path and action (Created/Modified)
   c. Append assistant message (text + tool calls) to messages
   d. Append user message with tool results to messages
   e. Increment iteration counter
   f. If iterations >= max_iterations → log warning, break with current result
   g. Go to step 2
5. If StopReason::EndTurn:
   → Return AgentRunResult with accumulated summary and artifacts
6. If StopReason::MaxTokens:
   → Log warning (response truncated), return AgentRunResult with what we have
```

**Token tracking:** The runner calls `gateway.record_usage()` after each LLM turn (step 3). The `AgentRunResult` totals are accumulated across all turns for informational purposes only — the gateway is the source of truth for budget enforcement.

### 4.5 ChatMessage Enhancement

The existing `ChatMessage` needs to carry tool results for multi-turn conversations:

```rust
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_calls: Vec<ToolCall>,      // new: assistant's tool calls
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_results: Vec<ToolResult>,  // new: tool execution results
}
```

Empty vecs for normal text messages. The `#[serde(default, skip_serializing_if)]` annotations ensure backward compatibility with existing stored messages.

**Provider serialization:** The `ClaudeProvider` must convert these fields into the Claude API's content blocks format: assistant messages with `tool_calls` become `content: [{type: "text", text: ...}, {type: "tool_use", id: ..., name: ..., input: ...}]`; user messages with `tool_results` become `content: [{type: "tool_result", tool_use_id: ..., content: ...}]`. The `MockProvider` ignores these fields (it returns pre-configured responses regardless of input).

### 4.6 Artifact Tracking

The `AgentRunner` tracks artifacts by intercepting tool results. When `write_file` or `edit_file` succeeds, the runner records the path and action (Created/Modified) in an internal `Vec<Artifact>`. These become the `artifacts` field in `AgentRunResult`, which the agent puts into its Handoff.

## 5. Sandbox (Path-Scoped)

### 5.1 Struct

```rust
pub struct Sandbox {
    root: PathBuf,
    writable: bool,
}

pub struct SandboxError {
    pub kind: SandboxErrorKind,
    pub path: String,
}

pub enum SandboxErrorKind {
    PathEscapesRoot,
    NotWritable,
    NotReadable,
}
```

### 5.2 Methods

```rust
impl Sandbox {
    /// Create a read-write sandbox rooted at the given path.
    pub fn new(root: PathBuf) -> Self;

    /// Create a read-only sandbox.
    pub fn read_only(root: PathBuf) -> Self;

    /// Resolve a relative path against root. Error if path escapes root via `..` or symlinks.
    pub fn resolve_path(&self, path: &str) -> Result<PathBuf, SandboxError>;

    /// Check if a resolved path is readable (always true if within root).
    pub fn can_read(&self, path: &Path) -> bool;

    /// Check if a resolved path is writable. False for read-only sandboxes.
    pub fn can_write(&self, path: &Path) -> bool;

    /// Get the sandbox root (used as cwd for commands).
    pub fn root(&self) -> &Path;
}
```

### 5.3 Path Resolution

`resolve_path()`:
1. **Reject absolute paths** — if the input starts with `/`, return `SandboxError::PathEscapesRoot`. All tool paths must be relative to the sandbox root.
2. Join `self.root` with the input path
3. Canonicalize (resolve `..`, symlinks)
4. Check the canonical path starts with the canonical root
5. If not → `SandboxError::PathEscapesRoot`

For non-existent paths (write_file creating new files): canonicalize the parent directory and check that, then append the filename.

### 5.4 Relationship to swx-sandbox Crate

The existing `swx-sandbox` crate handles OS-level concerns: `SandboxProfile` (read-only, standard, network), `WorktreePool`, and verification. The new `Sandbox` struct handles application-level path enforcement. They are complementary layers:

- `Sandbox` (this plan) — Rust-level path validation, fast, testable, no OS dependencies
- `swx-sandbox` (future) — bwrap process isolation, wraps around `RunCommandTool` execution

The `Sandbox` struct lives in `swx-actors/src/tools/sandbox.rs` rather than `swx-sandbox` because it is tightly coupled to the tool execution layer. When bwrap integration is added later, `RunCommandTool` will call into `swx-sandbox` for process isolation while `Sandbox` continues to handle path validation for file tools.

### 5.5 Integration Point

The Conductor creates a `Sandbox` when dispatching tasks. For now, root defaults to the current working directory. When git worktree integration is added later, root becomes the task's worktree path.

To pass the root to agents, `MessagePayload::TaskAssign` gains a new field:

```rust
MessagePayload::TaskAssign {
    description: String,
    worktree_path: Option<PathBuf>,  // new: sandbox root for the task
}
```

The agent creates a `Sandbox` from `worktree_path.unwrap_or_else(|| PathBuf::from("."))`.

## 6. Agent Refactoring

### 6.1 Execution Agents (Backend, Frontend, Api, Data)

Each becomes a thin wrapper:

```rust
pub struct BackendAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl Actor for BackendAgent {
    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let (description, worktree_path) = extract_task_assign(&msg)?;
        let sandbox = Arc::new(Sandbox::new(worktree_path));
        let tools = build_execution_tools(sandbox);
        let result = self.runner.run(
            &self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools,
        ).await;
        Ok(vec![build_handoff(self.id(), task_id, result)])
    }
}
```

`build_execution_tools(sandbox)` is a shared helper that creates a `ToolRegistry` with all 9 tools, each holding the same `Arc<Sandbox>`.

`build_handoff(agent_id, task_id, result)` is a shared helper that constructs the `Handoff` message from an `AgentRunResult`. Sets `summary` from `result.summary`, `artifacts` from `result.artifacts`, and `limitations`/`next_focus`/`deviations` to empty vecs, `verification_report` to `None`. Artifact checksums use `Sha256("placeholder".into())` for now — real checksums are deferred until the verification pipeline needs them.

### 6.2 Assurance Agents (Reviewer, Resolver)

**No change.** These agents parse text responses and don't need tool use. They keep their current `Arc<LlmGateway>` directly.

### 6.3 Agent Constructors

Agents change from `new(gateway: Arc<LlmGateway>)` to `new(runner: AgentRunner)`. The `AgentRunner` is constructed in the daemon's `main()` and passed to each execution agent.

## 7. File Structure

```
crates/swx-actors/src/
├── tools/
│   ├── mod.rs          # Tool trait, ToolRegistry, AgentRunResult, build_execution_tools(), build_handoff()
│   ├── sandbox.rs      # Sandbox, SandboxError
│   ├── runner.rs       # AgentRunner
│   ├── read_file.rs    # ReadFileTool
│   ├── write_file.rs   # WriteFileTool
│   ├── edit_file.rs    # EditFileTool
│   ├── list_files.rs   # ListFilesTool
│   ├── search.rs       # SearchFilesTool
│   ├── command.rs      # RunCommandTool
│   └── git.rs          # GitStatusTool, GitDiffTool, GitCommitTool
├── agents/
│   ├── backend.rs      # refactored to use AgentRunner
│   ├── frontend.rs     # refactored to use AgentRunner
│   ├── api.rs          # refactored to use AgentRunner
│   ├── data.rs         # refactored to use AgentRunner
│   ├── reviewer.rs     # unchanged
│   └── resolver.rs     # unchanged
├── lib.rs              # add `pub mod tools;`

crates/swx-llm/src/
├── provider.rs         # ChatMessage gains tool_calls + tool_results fields

crates/swx-core/src/
├── message.rs          # TaskAssign gains worktree_path: Option<PathBuf>

crates/swxd/src/
├── main.rs             # construct AgentRunner, pass to execution agents
```

## 8. Testing Strategy

### 8.1 Unit Tests

| Component | Tests | Count |
|-----------|-------|-------|
| Sandbox | resolve valid path, escape via `..`, read-only blocks writes, symlink escape | 4 |
| ToolRegistry | register + dispatch, unknown tool returns error, definitions() output | 3 |
| ReadFileTool | read existing file, read non-existent, read with offset/limit | 3 |
| WriteFileTool | write new file, overwrite, create parent dirs, sandbox blocks escape | 4 |
| EditFileTool | find/replace success, old_string not found, replace_all | 3 |
| ListFilesTool | list directory, glob filter, empty dir | 3 |
| SearchFilesTool | regex match, no matches, glob filter | 3 |
| RunCommandTool | success, nonzero exit, timeout | 3 |
| GitStatusTool | clean repo, dirty repo | 2 |
| GitDiffTool | staged diff, unstaged diff | 2 |
| GitCommitTool | successful commit | 1 |
| AgentRunner | no-tool turn, single tool turn, multi-turn loop, max iterations safety | 4 |

**Estimated: ~35 new tests**

### 8.2 Integration Tests

- Full pipeline: task → agent with tools → write_file tool call → handoff with real artifacts
- Multi-turn: agent reads a file, edits it, runs tests, commits

### 8.3 Mock Strategy

Tests use `MockProvider` with sequenced responses:
1. First response: `StopReason::ToolUse` with tool calls
2. Second response: `StopReason::EndTurn` with summary text

Tools operate on real temp directories (`tempfile::tempdir()`). No mocking of filesystem operations — they execute for real against the temp sandbox.

## 9. Breaking Changes

- **`ChatMessage`** gains two new `Vec` fields. Backward compatibility maintained via `#[serde(default, skip_serializing_if = "Vec::is_empty")]`.
- **`MessagePayload::TaskAssign`** gains `worktree_path: Option<PathBuf>`. This is a workspace-wide breaking change: every pattern match on `TaskAssign { description }` must be updated to `TaskAssign { description, .. }` or destructure both fields. Affected files: all 4 execution agents, conductor.rs (3 locations), main.rs (1 location), and associated tests.

## 10. Known Limitations

- **`run_command` is not process-isolated** — it executes shell commands with the daemon's full permissions. While the sandbox constrains file tool paths, `run_command` can reach outside the sandbox via shell piping or network access. This is acceptable for Plan 2C; bwrap isolation (from `swx-sandbox`) will be layered onto `RunCommandTool` in a future plan.
- **Artifact checksums are placeholders** — `Sha256("placeholder".into())` until the verification pipeline requires real checksums.

## 11. What This Does NOT Include

- **File ownership enforcement** — deferred to a later plan
- **OS-level sandboxing (bwrap)** — complements path-scoped, layered later
- **MCP tool passthrough** — deferred until MCP server is built
- **Git worktree per task** — sandbox root defaults to `.` for now
- **Agent context assembly** (relevant files, memory, skills) — separate concern
