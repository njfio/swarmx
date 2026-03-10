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
    async fn execute(&self, params: serde_json::Value) -> ToolResult;
}
```

Lives in `swx-actors/src/tools/mod.rs`. Each tool is a struct implementing this trait. Tools hold an `Arc<Sandbox>` for path enforcement.

`ToolResult` reuses `swx_llm::provider::ToolResult` (fields: `tool_use_id`, `content`, `is_error`).

### 3.2 ToolRegistry

```rust
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

impl ToolRegistry {
    pub fn new() -> Self;
    pub fn register(&mut self, tool: Arc<dyn Tool>);
    pub fn definitions(&self) -> Vec<ToolDefinition>;
    pub fn execute(&self, name: &str, call_id: &str, params: Value) -> Result<ToolResult>;
    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>>;
}
```

`definitions()` converts all registered tools into `Vec<ToolDefinition>` for passing to the LLM gateway. `execute()` looks up the tool by name and delegates. Returns an error `ToolResult` if the tool name is unknown.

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
   - Done → record tokens, check stop_reason
   - Error → log, continue
4. If StopReason::ToolUse:
   a. Execute each tool call via tools.execute()
   b. Append assistant message (text + tool calls) to messages
   c. Append user message with tool results to messages
   d. Increment iteration counter
   e. If iterations >= max_iterations → break with current result
   f. Go to step 2
5. If StopReason::EndTurn or MaxTokens:
   → Return AgentRunResult with accumulated summary and artifacts
```

### 4.5 ChatMessage Enhancement

The existing `ChatMessage` needs to carry tool results for multi-turn conversations:

```rust
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
    pub tool_calls: Vec<ToolCall>,      // new: assistant's tool calls
    pub tool_results: Vec<ToolResult>,  // new: tool execution results
}
```

Empty vecs for normal text messages. The `LlmProvider` implementation serializes these into the Claude API's content blocks format. The `MockProvider` ignores them (it returns pre-configured responses regardless of input).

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
1. Join `self.root` with the input path
2. Canonicalize (resolve `..`, symlinks)
3. Check the canonical path starts with the canonical root
4. If not → `SandboxError::PathEscapesRoot`

For non-existent paths (write_file creating new files): canonicalize the parent directory and check that, then append the filename.

### 5.4 Integration Point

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

`build_handoff(agent_id, task_id, result)` is a shared helper that constructs the `Handoff` message from an `AgentRunResult`.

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

## 9. What This Does NOT Include

- **File ownership enforcement** — deferred to a later plan
- **OS-level sandboxing (bwrap)** — complements path-scoped, layered later
- **MCP tool passthrough** — deferred until MCP server is built
- **Git worktree per task** — sandbox root defaults to `.` for now
- **Agent context assembly** (relevant files, memory, skills) — separate concern
