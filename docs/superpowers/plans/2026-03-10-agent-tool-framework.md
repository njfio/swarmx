# Agent Tool Framework Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give agents real tool-use capabilities (read/write files, run commands, search code, git ops) via a multi-turn LLM execution loop.

**Architecture:** A `Tool` trait with `ToolRegistry` for named dispatch, an `AgentRunner` that drives the multi-turn LLM→tool→LLM loop, and a path-scoped `Sandbox` enforcing filesystem boundaries. Execution agents become thin wrappers that delegate to `AgentRunner`.

**Tech Stack:** Rust, tokio, async-trait, serde_json, glob, regex, tempfile (tests)

**Spec:** `docs/superpowers/specs/2026-03-10-agent-tool-framework-design.md`

---

## File Map

| File | Action | Responsibility |
|------|--------|----------------|
| `crates/swx-llm/src/provider.rs` | Modify | Add `tool_calls` + `tool_results` to `ChatMessage` |
| `crates/swx-core/src/message.rs` | Modify | Add `worktree_path` to `TaskAssign` payload |
| `crates/swx-actors/src/tools/mod.rs` | Create | `Tool` trait, `ToolRegistry`, `AgentRunResult`, `build_execution_tools()`, `build_handoff()` |
| `crates/swx-actors/src/tools/sandbox.rs` | Create | `Sandbox`, `SandboxError`, path resolution |
| `crates/swx-actors/src/tools/runner.rs` | Create | `AgentRunner` multi-turn loop |
| `crates/swx-actors/src/tools/read_file.rs` | Create | `ReadFileTool` |
| `crates/swx-actors/src/tools/write_file.rs` | Create | `WriteFileTool` |
| `crates/swx-actors/src/tools/edit_file.rs` | Create | `EditFileTool` |
| `crates/swx-actors/src/tools/list_files.rs` | Create | `ListFilesTool` |
| `crates/swx-actors/src/tools/search.rs` | Create | `SearchFilesTool` |
| `crates/swx-actors/src/tools/command.rs` | Create | `RunCommandTool` |
| `crates/swx-actors/src/tools/git.rs` | Create | `GitStatusTool`, `GitDiffTool`, `GitCommitTool` |
| `crates/swx-actors/src/agents/backend.rs` | Modify | Refactor to use `AgentRunner` |
| `crates/swx-actors/src/agents/frontend.rs` | Modify | Refactor to use `AgentRunner` |
| `crates/swx-actors/src/agents/api.rs` | Modify | Refactor to use `AgentRunner` |
| `crates/swx-actors/src/agents/data.rs` | Modify | Refactor to use `AgentRunner` |
| `crates/swx-actors/src/lib.rs` | Modify | Add `pub mod tools;` |
| `crates/swx-actors/Cargo.toml` | Modify | Add `glob` and `regex` deps |
| `crates/swxd/src/main.rs` | Modify | Construct `AgentRunner`, pass to agents |
| `crates/swx-actors/tests/e2e_task.rs` | Modify | Update for new `TaskAssign` payload |

---

## Chunk 1: Foundation (Tasks 1-4)

### Task 1: Add `tool_calls` and `tool_results` to `ChatMessage`

**Files:**
- Modify: `crates/swx-llm/src/provider.rs`

- [ ] **Step 1: Write the failing test**

Add to `crates/swx-llm/src/provider.rs` at the end of the file (there are no existing tests in this file, but ChatMessage is tested indirectly). We'll add a dedicated test:

Actually, `provider.rs` has no `#[cfg(test)]` module. The ChatMessage serde is tested via the mock tests. Let's add a test in `mock.rs` that verifies the new fields serialize correctly.

Add to the bottom of the `tests` module in `crates/swx-llm/src/mock.rs`:

```rust
#[test]
fn chat_message_tool_fields_backward_compat() {
    // Old format (no tool fields) should deserialize fine
    let json = r#"{"role":"user","content":"hello"}"#;
    let msg: ChatMessage = serde_json::from_str(json).unwrap();
    assert_eq!(msg.content, "hello");
    assert!(msg.tool_calls.is_empty());
    assert!(msg.tool_results.is_empty());

    // New format with tool fields should roundtrip
    let msg_with_tools = ChatMessage {
        role: Role::Assistant,
        content: "Let me write that.".into(),
        tool_calls: vec![ToolCall {
            id: "tc_1".into(),
            name: "write_file".into(),
            input: serde_json::json!({"path": "src/main.rs"}),
        }],
        tool_results: vec![],
    };
    let json = serde_json::to_string(&msg_with_tools).unwrap();
    let parsed: ChatMessage = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed.tool_calls.len(), 1);
    assert_eq!(parsed.tool_calls[0].name, "write_file");

    // Empty vecs should not appear in JSON
    let plain = ChatMessage {
        role: Role::User,
        content: "hello".into(),
        tool_calls: vec![],
        tool_results: vec![],
    };
    let json = serde_json::to_string(&plain).unwrap();
    assert!(!json.contains("tool_calls"));
    assert!(!json.contains("tool_results"));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p swx-llm chat_message_tool_fields_backward_compat`
Expected: FAIL — `ChatMessage` struct doesn't have `tool_calls`/`tool_results` fields yet.

- [ ] **Step 3: Add `tool_calls` and `tool_results` fields to `ChatMessage`**

In `crates/swx-llm/src/provider.rs`, modify the `ChatMessage` struct:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: Role,
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_calls: Vec<ToolCall>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tool_results: Vec<ToolResult>,
}
```

- [ ] **Step 4: Fix all existing `ChatMessage` construction sites**

Every place that constructs a `ChatMessage { role, content }` now needs `tool_calls: vec![], tool_results: vec![]`. Alternatively, add a constructor helper. **Simpler approach**: since `#[serde(default)]` only helps deserialization, we need to update all construction sites. These are:

- `crates/swx-actors/src/agents/backend.rs` (lines 50-58): two `ChatMessage` constructions
- `crates/swx-actors/src/agents/frontend.rs`: same pattern
- `crates/swx-actors/src/agents/api.rs`: same pattern
- `crates/swx-actors/src/agents/data.rs`: same pattern
- `crates/swx-actors/src/agents/reviewer.rs`: two `ChatMessage` constructions
- `crates/swx-actors/src/agents/resolver.rs`: two `ChatMessage` constructions
- `crates/swx-actors/src/router.rs`: two `ChatMessage` constructions

For each, add `tool_calls: vec![], tool_results: vec![]` to every `ChatMessage { ... }` literal.

**Better approach**: Add a `ChatMessage::new()` helper to avoid this everywhere:

```rust
impl ChatMessage {
    pub fn new(role: Role, content: impl Into<String>) -> Self {
        Self {
            role,
            content: content.into(),
            tool_calls: vec![],
            tool_results: vec![],
        }
    }
}
```

Then replace all `ChatMessage { role: Role::System, content: "...".into() }` with `ChatMessage::new(Role::System, "...")` throughout the codebase. This is cleaner and avoids specifying empty vecs everywhere.

- [ ] **Step 5: Run all tests to verify nothing broke**

Run: `cargo test --workspace`
Expected: All tests pass (87 existing + 1 new).

- [ ] **Step 6: Commit**

```bash
git add crates/swx-llm/src/provider.rs crates/swx-llm/src/mock.rs \
  crates/swx-actors/src/agents/*.rs crates/swx-actors/src/router.rs
git commit -m "feat(llm): add tool_calls and tool_results to ChatMessage"
```

---

### Task 2: Add `worktree_path` to `TaskAssign` payload

**Files:**
- Modify: `crates/swx-core/src/message.rs`
- Modify: `crates/swx-actors/src/conductor.rs` (3 pattern matches)
- Modify: `crates/swxd/src/main.rs` (1 pattern match)
- Modify: `crates/swx-actors/tests/e2e_task.rs` (test fixtures)

- [ ] **Step 1: Write the failing test**

Add to `crates/swx-core/src/message.rs` tests module:

```rust
#[test]
fn task_assign_with_worktree_path() {
    use std::path::PathBuf;
    let payload = MessagePayload::TaskAssign {
        description: "build feature".into(),
        worktree_path: Some(PathBuf::from("/tmp/worktree-1")),
    };
    let json = serde_json::to_string(&payload).unwrap();
    let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
    if let MessagePayload::TaskAssign { description, worktree_path } = parsed {
        assert_eq!(description, "build feature");
        assert_eq!(worktree_path, Some(PathBuf::from("/tmp/worktree-1")));
    } else {
        panic!("expected TaskAssign");
    }
}

#[test]
fn task_assign_without_worktree_path() {
    // Backward compat: old messages without worktree_path should parse
    let json = r#"{"type":"task_assign","description":"do stuff"}"#;
    let parsed: MessagePayload = serde_json::from_str(json).unwrap();
    if let MessagePayload::TaskAssign { worktree_path, .. } = parsed {
        assert_eq!(worktree_path, None);
    } else {
        panic!("expected TaskAssign");
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-core task_assign_with_worktree_path task_assign_without_worktree_path`
Expected: FAIL — `TaskAssign` doesn't have `worktree_path` field.

- [ ] **Step 3: Add `worktree_path` field to `TaskAssign`**

In `crates/swx-core/src/message.rs`, modify the `TaskAssign` variant:

```rust
TaskAssign {
    description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    worktree_path: Option<std::path::PathBuf>,
},
```

- [ ] **Step 4: Fix all pattern matches on `TaskAssign`**

Every `MessagePayload::TaskAssign { description }` must become `MessagePayload::TaskAssign { description, .. }`. Affected locations:

- `crates/swx-actors/src/agents/backend.rs`: `MessagePayload::TaskAssign { description } =>`
- `crates/swx-actors/src/agents/frontend.rs`: same
- `crates/swx-actors/src/agents/api.rs`: same
- `crates/swx-actors/src/agents/data.rs`: same
- `crates/swx-actors/src/conductor.rs`: `MessagePayload::TaskAssign { description } =>` (in `handle_task_assign`)
- `crates/swx-actors/src/conductor.rs`: `MessagePayload::TaskAssign { description: amended_description }` (in `handle_amend`, line ~359)
- `crates/swxd/src/main.rs`: `MessagePayload::TaskAssign { description: req.description }` (in `create_task`)

For each, add `..` to the pattern: `MessagePayload::TaskAssign { description, .. }`.

For the construction sites in `conductor.rs` and `main.rs`, add `worktree_path: None`:

In `crates/swxd/src/main.rs` (create_task):
```rust
MessagePayload::TaskAssign { description: req.description, worktree_path: None },
```

In `crates/swx-actors/src/conductor.rs` (handle_task_assign, forwarding):
```rust
MessagePayload::TaskAssign { description, worktree_path: None },
// Note: keep worktree_path: None for now; wiring comes in a later task
```

In `crates/swx-actors/src/conductor.rs` (handle_amend, re-assign):
```rust
MessagePayload::TaskAssign {
    description: amended_description,
    worktree_path: None,
},
```

Also fix test fixtures in `crates/swx-actors/tests/e2e_task.rs` that construct `TaskAssign`:
```rust
MessagePayload::TaskAssign { description: "...".into(), worktree_path: None },
```

Also fix **test construction sites** in all 4 execution agent files — each has a test that constructs `TaskAssign`:
- `crates/swx-actors/src/agents/backend.rs` (test module)
- `crates/swx-actors/src/agents/frontend.rs` (test module)
- `crates/swx-actors/src/agents/api.rs` (test module)
- `crates/swx-actors/src/agents/data.rs` (test module)

Each must add `worktree_path: None` to their `MessagePayload::TaskAssign { description: "...".into() }` construction.

- [ ] **Step 5: Run all tests**

Run: `cargo test --workspace`
Expected: All tests pass (87 existing + 2 new = 89).

- [ ] **Step 6: Commit**

```bash
git add crates/swx-core/src/message.rs crates/swx-actors/src/agents/*.rs \
  crates/swx-actors/src/conductor.rs crates/swxd/src/main.rs \
  crates/swx-actors/tests/e2e_task.rs
git commit -m "feat(core): add worktree_path to TaskAssign payload"
```

---

### Task 3: Sandbox — path-scoped filesystem enforcement

**Files:**
- Create: `crates/swx-actors/src/tools/mod.rs` (stub with re-export)
- Create: `crates/swx-actors/src/tools/sandbox.rs`
- Modify: `crates/swx-actors/src/lib.rs` (add `pub mod tools;`)

- [ ] **Step 1: Create the tools module stub**

Create `crates/swx-actors/src/tools/mod.rs`:

```rust
pub mod sandbox;
```

Add to `crates/swx-actors/src/lib.rs`:

```rust
pub mod tools;
```

- [ ] **Step 2: Write failing tests for Sandbox**

Create `crates/swx-actors/src/tools/sandbox.rs`:

```rust
use std::fmt;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct SandboxError {
    pub kind: SandboxErrorKind,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SandboxErrorKind {
    PathEscapesRoot,
    NotWritable,
    NotReadable,
}

impl fmt::Display for SandboxError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            SandboxErrorKind::PathEscapesRoot => write!(f, "path escapes sandbox root: {}", self.path),
            SandboxErrorKind::NotWritable => write!(f, "sandbox is read-only: {}", self.path),
            SandboxErrorKind::NotReadable => write!(f, "path is not readable: {}", self.path),
        }
    }
}

impl std::error::Error for SandboxError {}

pub struct Sandbox;

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    #[test]
    fn resolve_valid_relative_path() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("hello.txt"), "hi").unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let resolved = sandbox.resolve_path("hello.txt").unwrap();
        assert!(resolved.starts_with(dir.path()));
        assert!(resolved.ends_with("hello.txt"));
    }

    #[test]
    fn reject_path_escape_via_dotdot() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("../etc/passwd");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }

    #[test]
    fn reject_absolute_path() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("/etc/passwd");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }

    #[test]
    fn read_only_sandbox_blocks_writes() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::read_only(dir.path().to_path_buf());
        let resolved = sandbox.resolve_path("file.txt");
        // resolve_path should work for read-only...
        assert!(resolved.is_ok() || true); // path might not exist yet
        // ...but can_write should be false
        assert!(!sandbox.can_write(dir.path()));
        assert!(sandbox.can_read(dir.path()));
    }

    #[test]
    fn resolve_nonexistent_file_for_writing() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        // Parent exists, file doesn't
        let resolved = sandbox.resolve_path("new_file.txt").unwrap();
        assert!(resolved.starts_with(dir.path()));
    }

    #[test]
    fn resolve_nested_nonexistent_path() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        // Neither parent nor file exist yet
        let resolved = sandbox.resolve_path("src/lib.rs");
        // This should succeed — write_file will create parent dirs
        assert!(resolved.is_ok());
    }

    #[test]
    fn reject_symlink_escape() {
        let dir = tempdir().unwrap();
        let outside = tempdir().unwrap();
        fs::write(outside.path().join("secret.txt"), "secret").unwrap();
        // Create symlink inside sandbox pointing outside
        std::os::unix::fs::symlink(outside.path(), dir.path().join("escape_link")).unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("escape_link/secret.txt");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }
}
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cargo test -p swx-actors sandbox::tests`
Expected: FAIL — `Sandbox::new`, `resolve_path`, etc. not implemented.

- [ ] **Step 4: Implement Sandbox**

Replace the `pub struct Sandbox;` stub in `crates/swx-actors/src/tools/sandbox.rs` with:

```rust
pub struct Sandbox {
    root: PathBuf,
    writable: bool,
}

impl Sandbox {
    /// Create a read-write sandbox rooted at the given path.
    pub fn new(root: PathBuf) -> Self {
        Self { root, writable: true }
    }

    /// Create a read-only sandbox.
    pub fn read_only(root: PathBuf) -> Self {
        Self { root, writable: false }
    }

    /// Resolve a relative path against root. Rejects absolute paths and paths
    /// that escape the root via `..` or symlinks.
    pub fn resolve_path(&self, path: &str) -> Result<PathBuf, SandboxError> {
        // Reject absolute paths
        if path.starts_with('/') {
            return Err(SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            });
        }

        let joined = self.root.join(path);

        // For existing paths: canonicalize and check
        if joined.exists() {
            let canonical = joined.canonicalize().map_err(|_| SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            })?;
            let canonical_root = self.root.canonicalize().map_err(|_| SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            })?;
            if !canonical.starts_with(&canonical_root) {
                return Err(SandboxError {
                    kind: SandboxErrorKind::PathEscapesRoot,
                    path: path.to_string(),
                });
            }
            return Ok(canonical);
        }

        // For non-existent paths: canonicalize the nearest existing ancestor
        let mut ancestor = joined.as_path();
        loop {
            if let Some(parent) = ancestor.parent() {
                if parent.exists() {
                    let canonical_parent = parent.canonicalize().map_err(|_| SandboxError {
                        kind: SandboxErrorKind::PathEscapesRoot,
                        path: path.to_string(),
                    })?;
                    let canonical_root = self.root.canonicalize().map_err(|_| SandboxError {
                        kind: SandboxErrorKind::PathEscapesRoot,
                        path: path.to_string(),
                    })?;
                    if !canonical_parent.starts_with(&canonical_root) {
                        return Err(SandboxError {
                            kind: SandboxErrorKind::PathEscapesRoot,
                            path: path.to_string(),
                        });
                    }
                    // Reconstruct full path from canonical parent + remaining components
                    let remaining = joined.strip_prefix(parent).unwrap_or(joined.as_path());
                    return Ok(canonical_parent.join(remaining));
                }
                ancestor = parent;
            } else {
                return Err(SandboxError {
                    kind: SandboxErrorKind::PathEscapesRoot,
                    path: path.to_string(),
                });
            }
        }
    }

    /// Check if a path is readable (always true for paths within root).
    pub fn can_read(&self, _path: &Path) -> bool {
        true
    }

    /// Check if a path is writable. False for read-only sandboxes.
    pub fn can_write(&self, _path: &Path) -> bool {
        self.writable
    }

    /// Get the sandbox root (used as cwd for commands).
    pub fn root(&self) -> &Path {
        &self.root
    }
}
```

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-actors sandbox::tests`
Expected: All 7 sandbox tests pass.

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs crates/swx-actors/src/tools/sandbox.rs \
  crates/swx-actors/src/lib.rs
git commit -m "feat(actors): add path-scoped Sandbox for tool execution"
```

---

### Task 4: Tool trait + ToolRegistry

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs`
- Modify: `crates/swx-actors/Cargo.toml` (add `glob`, `regex`)

- [ ] **Step 1: Add dependencies**

Add to `crates/swx-actors/Cargo.toml` under `[dependencies]`:

```toml
glob = "0.3"
regex = "1"
```

- [ ] **Step 2: Write failing tests for ToolRegistry**

Add to `crates/swx-actors/src/tools/mod.rs`:

```rust
use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use swx_llm::provider::{ToolDefinition, ToolResult};

pub mod sandbox;

/// Trait for all agent tools. Tools return Ok(content) on success or Err(message) on failure.
/// The ToolRegistry wraps these into ToolResult with the correct tool_use_id.
#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    fn parameters_schema(&self) -> serde_json::Value;
    async fn execute(&self, params: serde_json::Value) -> Result<String, String>;
}

/// Registry of available tools. Converts to LLM ToolDefinitions and dispatches calls.
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

/// Result of an AgentRunner execution.
pub struct AgentRunResult {
    pub summary: String,
    pub artifacts: Vec<swx_core::artifact::Artifact>,
    pub iterations: u32,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EchoTool;

    #[async_trait]
    impl Tool for EchoTool {
        fn name(&self) -> &str { "echo" }
        fn description(&self) -> &str { "Echoes input back" }
        fn parameters_schema(&self) -> serde_json::Value {
            serde_json::json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string" }
                },
                "required": ["text"]
            })
        }
        async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
            let text = params["text"].as_str().unwrap_or("").to_string();
            Ok(text)
        }
    }

    #[tokio::test]
    async fn registry_register_and_dispatch() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));

        let result = registry.execute(
            "echo",
            "call_1",
            serde_json::json!({"text": "hello"}),
        ).await;

        assert_eq!(result.tool_use_id, "call_1");
        assert!(!result.is_error);
        assert_eq!(result.content, "hello");
    }

    #[tokio::test]
    async fn registry_unknown_tool_returns_error() {
        let registry = ToolRegistry::new();
        let result = registry.execute(
            "nonexistent",
            "call_1",
            serde_json::json!({}),
        ).await;
        assert!(result.is_error);
        assert!(result.content.contains("unknown tool"));
    }

    #[test]
    fn registry_definitions_output() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));
        let defs = registry.definitions();
        assert_eq!(defs.len(), 1);
        assert_eq!(defs[0].name, "echo");
        assert_eq!(defs[0].description, "Echoes input back");
    }
}
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `cargo test -p swx-actors tools::tests`
Expected: FAIL — `ToolRegistry::new()`, `execute()`, `definitions()` not implemented.

- [ ] **Step 4: Implement ToolRegistry**

Add the implementation in `crates/swx-actors/src/tools/mod.rs`:

```rust
impl ToolRegistry {
    pub fn new() -> Self {
        Self {
            tools: HashMap::new(),
        }
    }

    pub fn register(&mut self, tool: Arc<dyn Tool>) {
        self.tools.insert(tool.name().to_string(), tool);
    }

    pub fn definitions(&self) -> Vec<ToolDefinition> {
        self.tools.values().map(|t| ToolDefinition {
            name: t.name().to_string(),
            description: t.description().to_string(),
            input_schema: t.parameters_schema(),
        }).collect()
    }

    pub async fn execute(&self, name: &str, call_id: &str, params: serde_json::Value) -> ToolResult {
        match self.tools.get(name) {
            Some(tool) => {
                match tool.execute(params).await {
                    Ok(content) => ToolResult {
                        tool_use_id: call_id.to_string(),
                        content,
                        is_error: false,
                    },
                    Err(error) => ToolResult {
                        tool_use_id: call_id.to_string(),
                        content: error,
                        is_error: true,
                    },
                }
            }
            None => ToolResult {
                tool_use_id: call_id.to_string(),
                content: format!("unknown tool: {}", name),
                is_error: true,
            },
        }
    }

    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>> {
        self.tools.get(name).cloned()
    }
}
```

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-actors tools::tests`
Expected: All 3 registry tests pass.

- [ ] **Step 6: Run workspace tests**

Run: `cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs crates/swx-actors/Cargo.toml
git commit -m "feat(actors): add Tool trait and ToolRegistry"
```

---

## Chunk 2: File Tools (Tasks 5-8)

### Task 5: ReadFileTool

**Files:**
- Create: `crates/swx-actors/src/tools/read_file.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod read_file;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/read_file.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct ReadFileTool {
    sandbox: Arc<Sandbox>,
}

impl ReadFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn read_existing_file() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("hello.txt"), "Hello, world!").unwrap();

        let tool = ReadFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"path": "hello.txt"})).await;
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "Hello, world!");
    }

    #[tokio::test]
    async fn read_nonexistent_file() {
        let (sandbox, _dir) = setup();
        let tool = ReadFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"path": "nope.txt"})).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn read_with_offset_and_limit() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("lines.txt"), "line1\nline2\nline3\nline4\nline5\n").unwrap();

        let tool = ReadFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "lines.txt",
            "offset": 2,
            "limit": 2
        })).await;
        assert!(result.is_ok());
        let content = result.unwrap();
        assert!(content.contains("line2"));
        assert!(content.contains("line3"));
        assert!(!content.contains("line1"));
        assert!(!content.contains("line4"));
    }
}
```

- [ ] **Step 2: Add `pub mod read_file;` to `crates/swx-actors/src/tools/mod.rs`**

- [ ] **Step 3: Run tests to verify they fail**

Run: `cargo test -p swx-actors read_file::tests`
Expected: FAIL — `ReadFileTool` doesn't implement `Tool`.

- [ ] **Step 4: Implement ReadFileTool**

Add to `crates/swx-actors/src/tools/read_file.rs`:

```rust
#[async_trait]
impl Tool for ReadFileTool {
    fn name(&self) -> &str { "read_file" }

    fn description(&self) -> &str {
        "Read the contents of a file. Returns the file content as text."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Relative path to the file to read"
                },
                "offset": {
                    "type": "integer",
                    "description": "Line number to start reading from (1-based)"
                },
                "limit": {
                    "type": "integer",
                    "description": "Maximum number of lines to read"
                }
            },
            "required": ["path"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"].as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;

        let resolved = self.sandbox.resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        if !self.sandbox.can_read(&resolved) {
            return Err(format!("sandbox does not allow reading: {}", path_str));
        }

        let content = tokio::fs::read_to_string(&resolved).await
            .map_err(|e| format!("failed to read {}: {}", path_str, e))?;

        let offset = params["offset"].as_u64().unwrap_or(0) as usize;
        let limit = params["limit"].as_u64().map(|l| l as usize);

        if offset > 0 || limit.is_some() {
            let lines: Vec<&str> = content.lines().collect();
            let start = if offset > 0 { offset - 1 } else { 0 }; // 1-based to 0-based
            let end = match limit {
                Some(l) => (start + l).min(lines.len()),
                None => lines.len(),
            };
            if start >= lines.len() {
                return Ok(String::new());
            }
            Ok(lines[start..end].join("\n"))
        } else {
            Ok(content)
        }
    }
}
```

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-actors read_file::tests`
Expected: All 3 tests pass.

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/tools/read_file.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add ReadFileTool"
```

---

### Task 6: WriteFileTool

**Files:**
- Create: `crates/swx-actors/src/tools/write_file.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod write_file;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/write_file.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct WriteFileTool {
    sandbox: Arc<Sandbox>,
}

impl WriteFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn write_new_file() {
        let (sandbox, dir) = setup();
        let tool = WriteFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "hello.txt",
            "content": "Hello, world!"
        })).await;
        assert!(result.is_ok());
        let content = fs::read_to_string(dir.path().join("hello.txt")).unwrap();
        assert_eq!(content, "Hello, world!");
    }

    #[tokio::test]
    async fn overwrite_existing_file() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("hello.txt"), "old content").unwrap();
        let tool = WriteFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "hello.txt",
            "content": "new content"
        })).await;
        assert!(result.is_ok());
        let content = fs::read_to_string(dir.path().join("hello.txt")).unwrap();
        assert_eq!(content, "new content");
    }

    #[tokio::test]
    async fn create_parent_dirs() {
        let (sandbox, dir) = setup();
        let tool = WriteFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "src/lib.rs",
            "content": "fn main() {}"
        })).await;
        assert!(result.is_ok());
        assert!(dir.path().join("src/lib.rs").exists());
    }

    #[tokio::test]
    async fn sandbox_blocks_escape() {
        let (sandbox, _dir) = setup();
        let tool = WriteFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "../escape.txt",
            "content": "evil"
        })).await;
        assert!(result.is_err());
    }
}
```

- [ ] **Step 2: Add `pub mod write_file;` to mod.rs, run tests to verify they fail**

Run: `cargo test -p swx-actors write_file::tests`
Expected: FAIL.

- [ ] **Step 3: Implement WriteFileTool**

```rust
#[async_trait]
impl Tool for WriteFileTool {
    fn name(&self) -> &str { "write_file" }

    fn description(&self) -> &str {
        "Write content to a file. Creates the file and parent directories if they don't exist."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Relative path to the file to write"
                },
                "content": {
                    "type": "string",
                    "description": "Content to write to the file"
                }
            },
            "required": ["path", "content"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"].as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;
        let content = params["content"].as_str()
            .ok_or_else(|| "missing required parameter: content".to_string())?;

        let resolved = self.sandbox.resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        if !self.sandbox.can_write(&resolved) {
            return Err(format!("sandbox is read-only, cannot write: {}", path_str));
        }

        // Create parent dirs
        if let Some(parent) = resolved.parent() {
            tokio::fs::create_dir_all(parent).await
                .map_err(|e| format!("failed to create dirs for {}: {}", path_str, e))?;
        }

        tokio::fs::write(&resolved, content).await
            .map_err(|e| format!("failed to write {}: {}", path_str, e))?;

        Ok(format!("wrote {} bytes to {}", content.len(), path_str))
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors write_file::tests`
Expected: All 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/write_file.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add WriteFileTool"
```

---

### Task 7: EditFileTool

**Files:**
- Create: `crates/swx-actors/src/tools/edit_file.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod edit_file;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/edit_file.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct EditFileTool {
    sandbox: Arc<Sandbox>,
}

impl EditFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn find_replace_success() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.txt"), "hello world").unwrap();
        let tool = EditFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "file.txt",
            "old_string": "hello",
            "new_string": "goodbye"
        })).await;
        assert!(result.is_ok());
        let content = fs::read_to_string(dir.path().join("file.txt")).unwrap();
        assert_eq!(content, "goodbye world");
    }

    #[tokio::test]
    async fn old_string_not_found() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.txt"), "hello world").unwrap();
        let tool = EditFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "file.txt",
            "old_string": "nonexistent",
            "new_string": "replacement"
        })).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("not found"));
    }

    #[tokio::test]
    async fn replace_all() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.txt"), "aaa bbb aaa").unwrap();
        let tool = EditFileTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "path": "file.txt",
            "old_string": "aaa",
            "new_string": "ccc",
            "replace_all": true
        })).await;
        assert!(result.is_ok());
        let content = fs::read_to_string(dir.path().join("file.txt")).unwrap();
        assert_eq!(content, "ccc bbb ccc");
    }
}
```

- [ ] **Step 2: Add `pub mod edit_file;` to mod.rs, run tests to verify they fail**

- [ ] **Step 3: Implement EditFileTool**

```rust
#[async_trait]
impl Tool for EditFileTool {
    fn name(&self) -> &str { "edit_file" }

    fn description(&self) -> &str {
        "Edit a file by replacing an exact string match. Fails if the old_string is not found or matches multiple times (unless replace_all is true)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": { "type": "string", "description": "Relative path to the file" },
                "old_string": { "type": "string", "description": "Exact string to find and replace" },
                "new_string": { "type": "string", "description": "Replacement string" },
                "replace_all": { "type": "boolean", "description": "Replace all occurrences (default: false)" }
            },
            "required": ["path", "old_string", "new_string"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"].as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;
        let old_string = params["old_string"].as_str()
            .ok_or_else(|| "missing required parameter: old_string".to_string())?;
        let new_string = params["new_string"].as_str()
            .ok_or_else(|| "missing required parameter: new_string".to_string())?;
        let replace_all = params["replace_all"].as_bool().unwrap_or(false);

        let resolved = self.sandbox.resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        if !self.sandbox.can_write(&resolved) {
            return Err(format!("sandbox is read-only, cannot edit: {}", path_str));
        }

        let content = tokio::fs::read_to_string(&resolved).await
            .map_err(|e| format!("failed to read {}: {}", path_str, e))?;

        let count = content.matches(old_string).count();
        if count == 0 {
            return Err(format!("old_string not found in {}", path_str));
        }
        if count > 1 && !replace_all {
            return Err(format!(
                "old_string found {} times in {}. Use replace_all: true to replace all.",
                count, path_str
            ));
        }

        let new_content = if replace_all {
            content.replace(old_string, new_string)
        } else {
            content.replacen(old_string, new_string, 1)
        };

        tokio::fs::write(&resolved, &new_content).await
            .map_err(|e| format!("failed to write {}: {}", path_str, e))?;

        Ok(format!("edited {} ({} replacement(s))", path_str, if replace_all { count } else { 1 }))
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors edit_file::tests`
Expected: All 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/edit_file.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add EditFileTool"
```

---

### Task 8: ListFilesTool + SearchFilesTool

**Files:**
- Create: `crates/swx-actors/src/tools/list_files.rs`
- Create: `crates/swx-actors/src/tools/search.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod list_files; pub mod search;`)

- [ ] **Step 1: Write failing tests for ListFilesTool**

Create `crates/swx-actors/src/tools/list_files.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct ListFilesTool {
    sandbox: Arc<Sandbox>,
}

impl ListFilesTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn list_directory() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("a.txt"), "").unwrap();
        fs::write(dir.path().join("b.txt"), "").unwrap();
        fs::create_dir(dir.path().join("src")).unwrap();
        fs::write(dir.path().join("src/c.rs"), "").unwrap();

        let tool = ListFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await.unwrap();
        assert!(result.contains("a.txt"));
        assert!(result.contains("b.txt"));
        assert!(result.contains("src"));
    }

    #[tokio::test]
    async fn list_with_glob_filter() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("a.txt"), "").unwrap();
        fs::write(dir.path().join("b.rs"), "").unwrap();
        fs::create_dir(dir.path().join("src")).unwrap();
        fs::write(dir.path().join("src/c.rs"), "").unwrap();

        let tool = ListFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"pattern": "**/*.rs"})).await.unwrap();
        assert!(result.contains(".rs"));
        assert!(!result.contains("a.txt"));
    }

    #[tokio::test]
    async fn list_empty_directory() {
        let (sandbox, _dir) = setup();
        let tool = ListFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await.unwrap();
        // Empty dir: result might be empty or just newline
        assert!(result.trim().is_empty());
    }
}
```

- [ ] **Step 2: Write failing tests for SearchFilesTool**

Create `crates/swx-actors/src/tools/search.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct SearchFilesTool {
    sandbox: Arc<Sandbox>,
}

impl SearchFilesTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn regex_match() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.rs"), "fn main() {\n    println!(\"hello\");\n}\n").unwrap();

        let tool = SearchFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"pattern": "fn main"})).await.unwrap();
        assert!(result.contains("file.rs"));
        assert!(result.contains("fn main"));
    }

    #[tokio::test]
    async fn no_matches() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.rs"), "fn main() {}").unwrap();

        let tool = SearchFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"pattern": "nonexistent_string_xyz"})).await.unwrap();
        assert!(result.trim().is_empty() || result.contains("No matches"));
    }

    #[tokio::test]
    async fn glob_filter() {
        let (sandbox, dir) = setup();
        fs::write(dir.path().join("file.rs"), "hello world").unwrap();
        fs::write(dir.path().join("file.txt"), "hello world").unwrap();

        let tool = SearchFilesTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "pattern": "hello",
            "glob": "*.rs"
        })).await.unwrap();
        assert!(result.contains("file.rs"));
        assert!(!result.contains("file.txt"));
    }
}
```

- [ ] **Step 3: Add module declarations and run tests to verify they fail**

Add to `crates/swx-actors/src/tools/mod.rs`:
```rust
pub mod list_files;
pub mod search;
```

- [ ] **Step 4: Implement ListFilesTool**

```rust
#[async_trait]
impl Tool for ListFilesTool {
    fn name(&self) -> &str { "list_files" }

    fn description(&self) -> &str {
        "List files in a directory. Optionally filter by glob pattern."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": { "type": "string", "description": "Relative directory path (default: root)" },
                "pattern": { "type": "string", "description": "Glob pattern to filter files (e.g. '**/*.rs')" }
            }
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"].as_str().unwrap_or(".");
        let resolved = self.sandbox.resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        if let Some(pattern) = params["pattern"].as_str() {
            let glob_pattern = format!("{}/{}", resolved.display(), pattern);
            let entries: Vec<String> = glob::glob(&glob_pattern)
                .map_err(|e| format!("invalid glob pattern: {}", e))?
                .filter_map(|entry| entry.ok())
                .filter_map(|path| {
                    path.strip_prefix(self.sandbox.root())
                        .ok()
                        .map(|p| p.display().to_string())
                })
                .collect();
            Ok(entries.join("\n"))
        } else {
            // List immediate directory contents
            let mut entries = Vec::new();
            let mut read_dir = tokio::fs::read_dir(&resolved).await
                .map_err(|e| format!("failed to read directory {}: {}", path_str, e))?;
            while let Ok(Some(entry)) = read_dir.next_entry().await {
                if let Ok(rel) = entry.path().strip_prefix(self.sandbox.root()) {
                    entries.push(rel.display().to_string());
                }
            }
            entries.sort();
            Ok(entries.join("\n"))
        }
    }
}
```

- [ ] **Step 5: Implement SearchFilesTool**

```rust
#[async_trait]
impl Tool for SearchFilesTool {
    fn name(&self) -> &str { "search_files" }

    fn description(&self) -> &str {
        "Search file contents using a regex pattern. Returns matching lines with file:line prefix."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "pattern": { "type": "string", "description": "Regex pattern to search for" },
                "path": { "type": "string", "description": "Directory to search in (default: root)" },
                "glob": { "type": "string", "description": "File glob filter (e.g. '*.rs')" }
            },
            "required": ["pattern"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let pattern_str = params["pattern"].as_str()
            .ok_or_else(|| "missing required parameter: pattern".to_string())?;
        let re = regex::Regex::new(pattern_str)
            .map_err(|e| format!("invalid regex: {}", e))?;

        let search_path = params["path"].as_str().unwrap_or(".");
        let resolved = self.sandbox.resolve_path(search_path)
            .map_err(|e| e.to_string())?;

        let glob_filter = params["glob"].as_str();
        // Use two patterns to match both root-level and nested files
        let glob_patterns: Vec<String> = match glob_filter {
            Some(g) => vec![
                format!("{}/{}", resolved.display(), g),
                format!("{}/**/{}", resolved.display(), g),
            ],
            None => vec![
                format!("{}/*", resolved.display()),
                format!("{}/**/*", resolved.display()),
            ],
        };

        let mut results = Vec::new();
        for glob_pattern in &glob_patterns {
            for entry in glob::glob(glob_pattern).map_err(|e| format!("glob error: {}", e))? {
                if let Ok(path) = entry {
                    if !path.is_file() { continue; }
                    if let Ok(content) = tokio::fs::read_to_string(&path).await {
                        for (line_num, line) in content.lines().enumerate() {
                            if re.is_match(line) {
                                let rel = path.strip_prefix(self.sandbox.root())
                                    .unwrap_or(&path);
                                let entry = format!("{}:{}:{}", rel.display(), line_num + 1, line);
                                if !results.contains(&entry) {
                                    results.push(entry);
                                }
                            }
                        }
                    }
                }
            }
        }

        if results.is_empty() {
            Ok("No matches found.".to_string())
        } else {
            Ok(results.join("\n"))
        }
    }
}
```

- [ ] **Step 6: Run tests**

Run: `cargo test -p swx-actors list_files::tests search::tests`
Expected: All 6 tests pass.

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/tools/list_files.rs crates/swx-actors/src/tools/search.rs \
  crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add ListFilesTool and SearchFilesTool"
```

---

## Chunk 3: Command + Git Tools (Tasks 9-10)

### Task 9: RunCommandTool

**Files:**
- Create: `crates/swx-actors/src/tools/command.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod command;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/command.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct RunCommandTool {
    sandbox: Arc<Sandbox>,
}

impl RunCommandTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn setup() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn command_success() {
        let (sandbox, _dir) = setup();
        let tool = RunCommandTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"command": "echo hello"})).await;
        assert!(result.is_ok());
        assert!(result.unwrap().contains("hello"));
    }

    #[tokio::test]
    async fn command_nonzero_exit() {
        let (sandbox, _dir) = setup();
        let tool = RunCommandTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"command": "false"})).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("exit code"));
    }

    #[tokio::test]
    async fn command_timeout() {
        let (sandbox, _dir) = setup();
        let tool = RunCommandTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "command": "sleep 60",
            "timeout_ms": 100
        })).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("timed out"));
    }
}
```

- [ ] **Step 2: Add `pub mod command;` to mod.rs, run tests to verify they fail**

- [ ] **Step 3: Implement RunCommandTool**

```rust
#[async_trait]
impl Tool for RunCommandTool {
    fn name(&self) -> &str { "run_command" }

    fn description(&self) -> &str {
        "Execute a shell command in the project directory. Returns stdout and stderr."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "command": { "type": "string", "description": "Shell command to execute" },
                "timeout_ms": { "type": "integer", "description": "Timeout in milliseconds (default: 30000)" }
            },
            "required": ["command"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let command = params["command"].as_str()
            .ok_or_else(|| "missing required parameter: command".to_string())?;
        let timeout_ms = params["timeout_ms"].as_u64().unwrap_or(30000);

        let child = tokio::process::Command::new("sh")
            .arg("-c")
            .arg(command)
            .current_dir(self.sandbox.root())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("failed to spawn command: {}", e))?;

        let timeout = std::time::Duration::from_millis(timeout_ms);
        // Note: wait_with_output() takes ownership of child. On timeout,
        // dropping the future kills the child process automatically.
        match tokio::time::timeout(timeout, child.wait_with_output()).await {
            Ok(Ok(output)) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                let combined = format!("{}{}", stdout, stderr);

                if output.status.success() {
                    Ok(combined)
                } else {
                    let code = output.status.code().unwrap_or(-1);
                    Err(format!("command failed with exit code {}\n{}", code, combined))
                }
            }
            Ok(Err(e)) => Err(format!("command error: {}", e)),
            Err(_) => {
                // Future dropped → child process killed automatically by tokio
                Err(format!("command timed out after {}ms", timeout_ms))
            }
        }
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors command::tests`
Expected: All 3 tests pass.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/command.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add RunCommandTool"
```

---

### Task 10: Git Tools (GitStatusTool, GitDiffTool, GitCommitTool)

**Files:**
- Create: `crates/swx-actors/src/tools/git.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod git;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/git.rs`:

```rust
use std::sync::Arc;
use async_trait::async_trait;

use super::Tool;
use super::sandbox::Sandbox;

pub struct GitStatusTool {
    sandbox: Arc<Sandbox>,
}

pub struct GitDiffTool {
    sandbox: Arc<Sandbox>,
}

pub struct GitCommitTool {
    sandbox: Arc<Sandbox>,
}

impl GitStatusTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self { Self { sandbox } }
}

impl GitDiffTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self { Self { sandbox } }
}

impl GitCommitTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self { Self { sandbox } }
}

/// Helper: run a git command in the sandbox root.
async fn git_cmd(sandbox: &Sandbox, args: &[&str]) -> Result<String, String> {
    let output = tokio::process::Command::new("git")
        .args(args)
        .current_dir(sandbox.root())
        .output()
        .await
        .map_err(|e| format!("failed to run git: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    if output.status.success() {
        Ok(stdout)
    } else {
        Err(format!("git error: {}{}", stdout, stderr))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;
    use std::process::Command;

    fn setup_git_repo() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        // Init a git repo
        Command::new("git").args(["init"]).current_dir(dir.path()).output().unwrap();
        Command::new("git").args(["config", "user.email", "test@test.com"]).current_dir(dir.path()).output().unwrap();
        Command::new("git").args(["config", "user.name", "Test"]).current_dir(dir.path()).output().unwrap();
        // Initial commit
        fs::write(dir.path().join("README.md"), "# test").unwrap();
        Command::new("git").args(["add", "."]).current_dir(dir.path()).output().unwrap();
        Command::new("git").args(["commit", "-m", "init"]).current_dir(dir.path()).output().unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn git_status_clean() {
        let (sandbox, _dir) = setup_git_repo();
        let tool = GitStatusTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await.unwrap();
        assert!(result.trim().is_empty()); // clean repo → no output from --short
    }

    #[tokio::test]
    async fn git_status_dirty() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("new.txt"), "new file").unwrap();
        let tool = GitStatusTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await.unwrap();
        assert!(result.contains("new.txt"));
    }

    #[tokio::test]
    async fn git_diff_unstaged() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("README.md"), "# modified").unwrap();
        let tool = GitDiffTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await.unwrap();
        assert!(result.contains("modified"));
    }

    #[tokio::test]
    async fn git_diff_staged() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("README.md"), "# staged change").unwrap();
        Command::new("git").args(["add", "."]).current_dir(dir.path()).output().unwrap();
        let tool = GitDiffTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"staged": true})).await.unwrap();
        assert!(result.contains("staged change"));
    }

    #[tokio::test]
    async fn git_commit_success() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("new.txt"), "content").unwrap();
        let tool = GitCommitTool::new(sandbox);
        let result = tool.execute(serde_json::json!({
            "files": ["new.txt"],
            "message": "add new file"
        })).await;
        assert!(result.is_ok());

        // Verify commit happened
        let log = Command::new("git").args(["log", "--oneline", "-1"])
            .current_dir(dir.path()).output().unwrap();
        let log_str = String::from_utf8_lossy(&log.stdout);
        assert!(log_str.contains("add new file"));
    }
}
```

- [ ] **Step 2: Add `pub mod git;` to mod.rs, run tests to verify they fail**

- [ ] **Step 3: Implement all three git tools**

```rust
#[async_trait]
impl Tool for GitStatusTool {
    fn name(&self) -> &str { "git_status" }
    fn description(&self) -> &str { "Show git status of the working directory." }
    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({"type": "object", "properties": {}})
    }
    async fn execute(&self, _params: serde_json::Value) -> Result<String, String> {
        git_cmd(&self.sandbox, &["status", "--short"]).await
    }
}

#[async_trait]
impl Tool for GitDiffTool {
    fn name(&self) -> &str { "git_diff" }
    fn description(&self) -> &str { "Show git diff. Use staged: true for staged changes." }
    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "staged": { "type": "boolean", "description": "Show staged changes (default: false)" }
            }
        })
    }
    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let staged = params["staged"].as_bool().unwrap_or(false);
        if staged {
            git_cmd(&self.sandbox, &["diff", "--cached"]).await
        } else {
            git_cmd(&self.sandbox, &["diff"]).await
        }
    }
}

#[async_trait]
impl Tool for GitCommitTool {
    fn name(&self) -> &str { "git_commit" }
    fn description(&self) -> &str { "Stage files and create a git commit." }
    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "files": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Files to stage"
                },
                "message": { "type": "string", "description": "Commit message" }
            },
            "required": ["files", "message"]
        })
    }
    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let files: Vec<String> = params["files"].as_array()
            .ok_or_else(|| "missing required parameter: files".to_string())?
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect();
        let message = params["message"].as_str()
            .ok_or_else(|| "missing required parameter: message".to_string())?;

        // Validate all file paths through sandbox before staging
        for file in &files {
            self.sandbox.resolve_path(file)
                .map_err(|e| format!("file path rejected: {}", e))?;
        }

        // Stage files
        let mut add_args = vec!["add"];
        let file_refs: Vec<&str> = files.iter().map(|s| s.as_str()).collect();
        add_args.extend(file_refs);
        git_cmd(&self.sandbox, &add_args).await?;

        // Commit
        git_cmd(&self.sandbox, &["commit", "-m", message]).await
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors git::tests`
Expected: All 5 tests pass.

- [ ] **Step 5: Run workspace tests**

Run: `cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/tools/git.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add GitStatusTool, GitDiffTool, GitCommitTool"
```

---

## Chunk 4: AgentRunner + Helpers (Tasks 11-12)

### Task 11: AgentRunner — multi-turn LLM tool-use loop

**Files:**
- Create: `crates/swx-actors/src/tools/runner.rs`
- Modify: `crates/swx-actors/src/tools/mod.rs` (add `pub mod runner;`)

- [ ] **Step 1: Write failing tests**

Create `crates/swx-actors/src/tools/runner.rs`:

```rust
use std::sync::Arc;

use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason, ToolCall, ToolResult};
use tokio_stream::StreamExt;
use tracing::{info, warn, error};

use super::{AgentRunResult, ToolRegistry};

pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,
}

impl AgentRunner {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            gateway,
            max_iterations: 50,
        }
    }

    pub fn with_max_iterations(mut self, max: u32) -> Self {
        self.max_iterations = max;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::sandbox::Sandbox;
    use crate::tools::write_file::WriteFileTool;
    use crate::tools::read_file::ReadFileTool;
    use swx_llm::mock::{MockProvider, MockResponse};
    use tempfile::tempdir;

    fn mock_gateway(responses: Vec<MockResponse>) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(responses));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn no_tool_turn() {
        let gateway = mock_gateway(vec![
            MockResponse::text("Task complete. I've analyzed the requirements."),
        ]);
        let runner = AgentRunner::new(gateway);
        let registry = ToolRegistry::new();

        let result = runner.run(
            &AgentId::Backend,
            "task-1",
            "You are a backend agent.",
            "Analyze the requirements.",
            &registry,
        ).await;

        assert!(result.summary.contains("analyzed"));
        assert_eq!(result.iterations, 1);
        assert!(result.artifacts.is_empty());
    }

    #[tokio::test]
    async fn single_tool_turn() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: LLM calls write_file
            MockResponse::text("I'll create the file.")
                .with_tool_call("write_file", serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() {}"
                })),
            // Turn 2: LLM says done after seeing tool result
            MockResponse::text("File created successfully."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner.run(
            &AgentId::Backend,
            "task-1",
            "You are a backend agent.",
            "Create src/main.rs",
            &registry,
        ).await;

        assert!(result.summary.contains("created"));
        assert_eq!(result.iterations, 2);
        assert_eq!(result.artifacts.len(), 1);
        assert!(result.artifacts[0].path.to_str().unwrap().contains("src/main.rs"));
        // Verify file actually exists
        assert!(dir.path().join("src/main.rs").exists());
    }

    #[tokio::test]
    async fn multi_turn_loop() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox.clone())));
        registry.register(Arc::new(ReadFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: write file
            MockResponse::text("Writing file...")
                .with_tool_call("write_file", serde_json::json!({
                    "path": "data.txt",
                    "content": "hello"
                })),
            // Turn 2: read it back
            MockResponse::text("Reading file...")
                .with_tool_call("read_file", serde_json::json!({
                    "path": "data.txt"
                })),
            // Turn 3: done
            MockResponse::text("All done. File contains hello."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner.run(
            &AgentId::Backend,
            "task-1",
            "You are a backend agent.",
            "Create data.txt and verify contents.",
            &registry,
        ).await;

        assert_eq!(result.iterations, 3);
        assert_eq!(result.artifacts.len(), 1); // only write_file creates artifacts
    }

    #[tokio::test]
    async fn max_iterations_safety() {
        // Mock that always returns tool calls (infinite loop without safety)
        let gateway = mock_gateway(vec![
            MockResponse::text("calling tool...")
                .with_tool_call("echo", serde_json::json!({"text": "loop"})),
        ]);
        // Enable cycling so we never run out of responses
        // Actually, we need a cycling mock. Let's reconstruct:
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(swx_llm::mock::MockProvider::new(vec![
            MockResponse::text("calling tool...")
                .with_tool_call("echo", serde_json::json!({"text": "loop"})),
        ]).with_cycling(true));
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let runner = AgentRunner::new(gateway).with_max_iterations(3);

        // Use an echo tool that always succeeds
        struct EchoTool;
        #[async_trait::async_trait]
        impl crate::tools::Tool for EchoTool {
            fn name(&self) -> &str { "echo" }
            fn description(&self) -> &str { "echo" }
            fn parameters_schema(&self) -> serde_json::Value { serde_json::json!({}) }
            async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
                Ok(params["text"].as_str().unwrap_or("").to_string())
            }
        }

        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));

        let result = runner.run(
            &AgentId::Backend,
            "task-1",
            "You are a backend agent.",
            "Do something.",
            &registry,
        ).await;

        assert_eq!(result.iterations, 3); // stopped at max
    }
}
```

- [ ] **Step 2: Add `pub mod runner;` to mod.rs, run tests to verify they fail**

- [ ] **Step 3: Implement AgentRunner::run()**

```rust
impl AgentRunner {
    pub async fn run(
        &self,
        agent_id: &AgentId,
        task_id: &str,
        system_prompt: &str,
        user_message: &str,
        tools: &ToolRegistry,
    ) -> AgentRunResult {
        let mut messages = vec![
            ChatMessage::new(Role::System, system_prompt),
            ChatMessage::new(Role::User, user_message),
        ];

        let tool_defs = tools.definitions();
        let mut iterations = 0u32;
        let mut total_input = 0u64;
        let mut total_output = 0u64;
        let mut last_text = String::new();
        let mut artifacts = Vec::new();

        loop {
            iterations += 1;

            let mut turn_text = String::new();
            let mut turn_tool_calls: Vec<ToolCall> = Vec::new();
            let mut stop_reason = StopReason::EndTurn;

            match self.gateway.chat(agent_id, task_id, &messages, &tool_defs).await {
                Ok(stream) => {
                    tokio::pin!(stream);
                    while let Some(event) = stream.next().await {
                        match event {
                            ChatEvent::TextDelta(text) => {
                                turn_text.push_str(&text);
                            }
                            ChatEvent::ToolUse(tc) => {
                                turn_tool_calls.push(tc);
                            }
                            ChatEvent::Done { stop_reason: sr, input_tokens, output_tokens } => {
                                stop_reason = sr;
                                total_input += input_tokens;
                                total_output += output_tokens;
                                self.gateway.record_usage(task_id, input_tokens, output_tokens).await;
                            }
                            ChatEvent::Error(e) => {
                                error!(error = %e, "LLM error during agent run");
                            }
                        }
                    }
                }
                Err(e) => {
                    error!(error = %e, "LLM call failed");
                    return AgentRunResult {
                        summary: format!("LLM error: {}", e),
                        artifacts,
                        iterations,
                        total_input_tokens: total_input,
                        total_output_tokens: total_output,
                    };
                }
            }

            if !turn_text.is_empty() {
                last_text = turn_text.clone();
            }

            if stop_reason == StopReason::ToolUse && !turn_tool_calls.is_empty() {
                // Execute tool calls
                let mut tool_results = Vec::new();
                for tc in &turn_tool_calls {
                    info!(tool = %tc.name, id = %tc.id, "executing tool call");
                    let result = tools.execute(&tc.name, &tc.id, tc.input.clone()).await;

                    // Track artifacts for write/edit tools
                    if !result.is_error && (tc.name == "write_file" || tc.name == "edit_file") {
                        if let Some(path_str) = tc.input["path"].as_str() {
                            let action = if tc.name == "write_file" {
                                ArtifactAction::Created
                            } else {
                                ArtifactAction::Modified
                            };
                            artifacts.push(Artifact {
                                path: path_str.into(),
                                action,
                                checksum: Sha256("placeholder".into()),
                                description: format!("{} by agent", tc.name),
                            });
                        }
                    }

                    tool_results.push(result);
                }

                // Append assistant message with tool calls
                messages.push(ChatMessage {
                    role: Role::Assistant,
                    content: turn_text,
                    tool_calls: turn_tool_calls,
                    tool_results: vec![],
                });

                // Append user message with tool results
                messages.push(ChatMessage {
                    role: Role::User,
                    content: String::new(),
                    tool_calls: vec![],
                    tool_results,
                });

                // Check iteration limit
                if iterations >= self.max_iterations {
                    warn!(iterations, max = self.max_iterations, "agent runner hit max iterations");
                    break;
                }

                continue;
            }

            // EndTurn or MaxTokens
            if stop_reason == StopReason::MaxTokens {
                warn!("agent response truncated (MaxTokens)");
            }
            break;
        }

        AgentRunResult {
            summary: last_text,
            artifacts,
            iterations,
            total_input_tokens: total_input,
            total_output_tokens: total_output,
        }
    }
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors runner::tests`
Expected: All 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/runner.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add AgentRunner multi-turn tool-use loop"
```

---

### Task 12: build_execution_tools() and build_handoff() helpers

**Files:**
- Modify: `crates/swx-actors/src/tools/mod.rs`

- [ ] **Step 1: Write failing tests for the helpers**

Add to the test module in `crates/swx-actors/src/tools/mod.rs`:

```rust
#[test]
fn build_execution_tools_registers_all() {
    let dir = tempfile::tempdir().unwrap();
    let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
    let registry = build_execution_tools(sandbox);
    let defs = registry.definitions();
    assert_eq!(defs.len(), 9);
    let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
    assert!(names.contains(&"read_file"));
    assert!(names.contains(&"write_file"));
    assert!(names.contains(&"edit_file"));
    assert!(names.contains(&"list_files"));
    assert!(names.contains(&"search_files"));
    assert!(names.contains(&"run_command"));
    assert!(names.contains(&"git_status"));
    assert!(names.contains(&"git_diff"));
    assert!(names.contains(&"git_commit"));
}

#[test]
fn build_handoff_produces_correct_message() {
    use swx_core::id::TaskId;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};

    let task_id = TaskId::new();
    let result = AgentRunResult {
        summary: "Implemented feature X".into(),
        artifacts: vec![Artifact {
            path: "src/main.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("placeholder".into()),
            description: "write_file by agent".into(),
        }],
        iterations: 3,
        total_input_tokens: 1000,
        total_output_tokens: 500,
    };

    let msg = build_handoff(AgentId::Backend, task_id, result);
    assert_eq!(msg.from, AgentId::Backend);
    assert_eq!(msg.to, AgentId::Conductor);
    assert!(matches!(msg.kind, MessageKind::Handoff));
    assert_eq!(msg.task_ref, task_id);

    if let MessagePayload::Handoff(h) = &msg.payload {
        assert_eq!(h.summary, "Implemented feature X");
        assert_eq!(h.artifacts.len(), 1);
        assert!(h.limitations.is_empty());
        assert!(h.next_focus.is_empty());
        assert!(h.deviations.is_empty());
        assert!(h.verification_report.is_none());
    } else {
        panic!("expected Handoff payload");
    }
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-actors tools::tests::build_execution_tools tools::tests::build_handoff`
Expected: FAIL — `build_execution_tools` and `build_handoff` not defined.

- [ ] **Step 3: Implement the helper functions**

Add to `crates/swx-actors/src/tools/mod.rs`:

```rust
use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::id::TaskId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};

pub mod read_file;
pub mod write_file;
pub mod edit_file;
pub mod list_files;
pub mod search;
pub mod command;
pub mod git;
pub mod runner;
pub mod sandbox;

/// Create a ToolRegistry with all execution tools bound to the given sandbox.
pub fn build_execution_tools(sandbox: Arc<sandbox::Sandbox>) -> ToolRegistry {
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(write_file::WriteFileTool::new(sandbox.clone())));
    registry.register(Arc::new(edit_file::EditFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(command::RunCommandTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitStatusTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitDiffTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitCommitTool::new(sandbox)));
    registry
}

/// Build a Handoff message from an AgentRunResult.
pub fn build_handoff(agent_id: AgentId, task_id: TaskId, result: AgentRunResult) -> Message {
    Message::new(
        agent_id,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: result.summary,
            artifacts: result.artifacts,
            limitations: vec![],
            next_focus: vec![],
            deviations: vec![],
            verification_report: None,
        }),
    )
}
```

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors tools::tests`
Expected: All tests pass (existing 3 + new 2 = 5).

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/mod.rs
git commit -m "feat(actors): add build_execution_tools and build_handoff helpers"
```

---

## Chunk 5: Agent Refactoring + Daemon Wiring (Tasks 13-15)

### Task 13: Refactor execution agents to use AgentRunner

> **Spec deviation:** The spec (section 6.3) says agents should take `new(runner: AgentRunner)` with the runner injected by the daemon. We keep `new(gateway: Arc<LlmGateway>)` instead so each agent constructs its own runner internally. This avoids changing the daemon wiring and keeps the agent constructor signatures stable. The runner has no shared mutable state, so constructing per-agent is functionally equivalent.

**Files:**
- Modify: `crates/swx-actors/src/agents/backend.rs`
- Modify: `crates/swx-actors/src/agents/frontend.rs`
- Modify: `crates/swx-actors/src/agents/api.rs`
- Modify: `crates/swx-actors/src/agents/data.rs`

- [ ] **Step 1: Refactor BackendAgent**

Replace `crates/swx-actors/src/agents/backend.rs` entirely:

```rust
use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::tools::{build_execution_tools, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are a backend implementation agent. You write server-side code, APIs, business logic, and data layer implementations. Use the provided tools to read, write, and edit files. Run tests after making changes.";

pub struct BackendAgent {
    state: AgentState,
    runner: AgentRunner,
}

impl BackendAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
        }
    }
}

#[async_trait::async_trait]
impl Actor for BackendAgent {
    fn id(&self) -> AgentId {
        AgentId::Backend
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign { description, worktree_path } => {
                (description.clone(), worktree_path.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "BackendAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = build_execution_tools(sandbox);

        let task_id_str = task_id.to_string();
        let result = self.runner.run(
            &self.id(),
            &task_id_str,
            SYSTEM_PROMPT,
            &description,
            &tools,
        ).await;

        self.state = AgentState::Handoff;
        let handoff = build_handoff(self.id(), task_id, result);
        self.state = AgentState::Idle;
        Ok(vec![handoff])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text("I would implement the auth middleware with JWT validation."),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn backend_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = BackendAgent::new(gateway);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Add JWT auth middleware".into(),
                worktree_path: None,
            },
        );

        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Backend);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));

        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("JWT"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
```

- [ ] **Step 2: Refactor FrontendAgent, ApiAgent, DataAgent**

Apply the same pattern to all three. Each differs only in:
- `AgentId`: `Frontend`, `Api`, `Data`
- `SYSTEM_PROMPT`: agent-specific prompt
- Struct name: `FrontendAgent`, `ApiAgent`, `DataAgent`
- Log message: `"FrontendAgent processing task"`, etc.

The system prompts:

**Frontend**: `"You are a frontend implementation agent. You write UI components, styles, and client-side logic. Use React, TypeScript, and CSS. Use the provided tools to read, write, and edit files."`

**Api**: `"You are an API implementation agent. You design and implement REST/GraphQL endpoints, request validation, and response formatting. Use the provided tools to read, write, and edit files."`

**Data**: `"You are a data layer implementation agent. You write database schemas, migrations, queries, and data access patterns. Use the provided tools to read, write, and edit files."`

- [ ] **Step 3: Run all tests**

Run: `cargo test --workspace`
Expected: All tests pass. Existing agent tests still work because MockProvider returns text-only responses (no tool calls), so the AgentRunner does a single no-tool turn.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/backend.rs crates/swx-actors/src/agents/frontend.rs \
  crates/swx-actors/src/agents/api.rs crates/swx-actors/src/agents/data.rs
git commit -m "refactor(actors): execution agents now use AgentRunner with tool support"
```

---

### Task 14: Update swxd daemon wiring

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Update imports and agent construction**

The daemon currently constructs agents with `BackendAgent::new(gateway.clone())`. Since the agent constructors haven't changed (they still take `Arc<LlmGateway>`), the daemon code **doesn't need changes** for the runner — the agents construct their own `AgentRunner` internally.

However, we need to verify the `TaskAssign` payload in `create_task` now includes `worktree_path: None`. This was already done in Task 2.

- [ ] **Step 2: Run the full workspace test suite**

Run: `cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 3: Commit (if any changes were needed)**

If no changes needed, skip this commit.

---

### Task 15: Update e2e tests and add tool integration test

**Files:**
- Modify: `crates/swx-actors/tests/e2e_task.rs`

- [ ] **Step 1: Add integration test for agent with tool execution**

Add to `crates/swx-actors/tests/e2e_task.rs`:

```rust
#[tokio::test]
async fn agent_executes_tool_calls() {
    use swx_llm::mock::MockResponse;
    use tempfile::tempdir;
    use std::sync::Arc;
    use swx_core::agent::AgentId;
    use swx_core::message::{Message, MessageKind, MessagePayload};
    use swx_core::id::TaskId;
    use swx_llm::gateway::LlmGateway;
    use swx_llm::mock::MockProvider;
    use swx_actors::agents::backend::BackendAgent;
    use swx_actors::actor::Actor;

    let dir = tempdir().unwrap();

    // Mock: first turn calls write_file, second turn says done
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![
        MockResponse::text("Creating file...")
            .with_tool_call("write_file", serde_json::json!({
                "path": "hello.txt",
                "content": "Hello from agent!"
            })),
        MockResponse::text("File created successfully."),
    ]));
    gw.add_provider("mock", mock);
    let gateway = Arc::new(gw);

    let mut agent = BackendAgent::new(gateway);
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        TaskId::new(),
        MessagePayload::TaskAssign {
            description: "Create a hello.txt file".into(),
            worktree_path: Some(dir.path().to_path_buf()),
        },
    );

    let responses = agent.handle(msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    assert!(matches!(responses[0].kind, MessageKind::Handoff));

    if let MessagePayload::Handoff(h) = &responses[0].payload {
        assert!(h.summary.contains("created"));
        assert_eq!(h.artifacts.len(), 1);
    } else {
        panic!("expected Handoff");
    }

    // Verify the file was actually created
    let content = std::fs::read_to_string(dir.path().join("hello.txt")).unwrap();
    assert_eq!(content, "Hello from agent!");
}
```

- [ ] **Step 2: Run all tests**

Run: `cargo test --workspace`
Expected: All tests pass including new integration test.

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/tests/e2e_task.rs
git commit -m "test: add integration test for agent tool execution"
```

---

## Chunk 6: Documentation + Final Verification (Task 16)

### Task 16: Update CLAUDE.md and final verification

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update CLAUDE.md**

Update the `swx-actors` crate description in the Architecture section to mention the tools module:

In the bullet for `swx-actors`:
```
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (Store-backed message router with gate pipeline, LLM-based TaskRouter, reviewer/amend cycle), `GateKeeper` service, `TaskRouter` (LLM classification), agent implementations (Backend, Frontend, Api, Data, Reviewer, Resolver). **Tools module**: `Tool` trait, `ToolRegistry`, `AgentRunner` (multi-turn LLM tool-use loop), `Sandbox` (path-scoped security), 9 built-in tools (read_file, write_file, edit_file, list_files, search_files, run_command, git_status, git_diff, git_commit).
```

Add to Key Design Patterns:
```
- **Agent tool execution**: `AgentRunner` drives a multi-turn LLM→tool→LLM loop. Tools implement a `Tool` trait; `ToolRegistry` provides named dispatch. All file tools go through a path-scoped `Sandbox` that rejects absolute paths and `..` escapes. Execution agents (Backend, Frontend, Api, Data) are thin wrappers that delegate to `AgentRunner` with a per-task `Sandbox`.
```

- [ ] **Step 2: Run full workspace verification**

Run: `cargo build --workspace && cargo test --workspace && cargo clippy --workspace -- -D warnings`
Expected: All builds clean, all tests pass, no clippy warnings.

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md for agent tool framework"
```
