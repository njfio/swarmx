# LSP Bridge Design (Plan 4B)

> Part of Plan 4: Code Intelligence. This spec covers the LSP Bridge only. Tree-sitter Layer (4A) is complete. Repo Indexer (4C) and Multi-Repo Context (4D) are separate specs.

## 1. Goal

Provide cross-file, project-wide code intelligence by spawning and managing language servers (rust-analyzer, typescript-language-server, pyright). Expose go-to-definition, find-references, rename computation, and diagnostics through a clean async Rust API. Language servers start lazily on first query and shut down gracefully.

## 2. Architecture

Separate crate (`swx-lsp`) that depends on `swx-intel` for the `Language` enum only. Async (tokio-based) since LSP communication is inherently async (JSON-RPC over stdin/stdout). Does not depend on any other swx crates. Integration with agents (exposing as tools) happens in `swx-actors` in a later plan.

**PRD deviation:** The PRD (§15) places the LSP bridge as `swx-intel/src/lsp.rs` — a module within swx-intel. We use a separate crate instead because `swx-intel` is sync (std::sync::RwLock, std::thread) while LSP requires an async runtime (tokio for process I/O, channels, timeouts). Mixing sync parsing and async server management in one crate would force all consumers to pull in tokio. The `CodeIntel` infrastructure actor in `swx-actors` will compose both `swx-intel` and `swx-lsp`.

The bridge manages a map of language servers, starting each lazily on first query for that language. A custom JSON-RPC transport handles the LSP wire protocol. `lsp-types` provides protocol type definitions.

## 3. Crate Structure

```
crates/swx-lsp/
├── Cargo.toml
└── src/
    ├── lib.rs          # LspBridge facade, LspError, LspResult, re-exports
    ├── transport.rs    # JSON-RPC client over stdin/stdout
    ├── server.rs       # LspServer — child process lifecycle, initialize/shutdown
    ├── config.rs       # ServerConfig per language (binary, args, init options)
    └── types.rs        # Thin wrappers over lsp-types for public API
```

### Dependencies

| Crate | Purpose |
|-------|---------|
| `lsp-types` | LSP protocol types (Position, Location, TextEdit, etc.) |
| `serde` / `serde_json` | JSON-RPC serialization |
| `tokio` | Async runtime (process spawn, stdin/stdout IO, channels) |
| `swx-intel` | `Language` enum for language detection from file extension |
| `thiserror` | Error types |
| `tracing` | Logging |

## 4. Core Types

### 4.1 Public API Types

```rust
// types.rs

/// A location in a source file.
pub struct LspLocation {
    pub file: PathBuf,
    pub line: usize,      // 0-indexed
    pub col: usize,       // 0-indexed
}

/// A text edit proposed by rename.
pub struct LspTextEdit {
    pub file: PathBuf,
    pub start_line: usize,
    pub start_col: usize,
    pub end_line: usize,
    pub end_col: usize,
    pub new_text: String,
}

/// A diagnostic (error/warning) from the language server.
pub struct LspDiagnostic {
    pub file: PathBuf,
    pub line: usize,
    pub col: usize,
    pub severity: DiagnosticSeverity,
    pub message: String,
    pub code: Option<String>,
}

pub enum DiagnosticSeverity {
    Error,
    Warning,
    Information,
    Hint,
}
```

These wrap `lsp-types` internally but decouple consumers from `lsp-types` version churn. Consistent with `swx-intel`'s style (PathBuf + usize line/col, 0-indexed).

### 4.2 Error Type

```rust
#[derive(Debug, thiserror::Error)]
pub enum LspError {
    #[error("no language server for: {0}")]
    UnsupportedLanguage(PathBuf),
    #[error("server not running for {0:?}")]
    ServerNotRunning(Language),
    #[error("server failed to start: {0}")]
    StartFailed(String),
    #[error("request failed: {0}")]
    RequestFailed(String),
    #[error("request timed out after {0:?}")]
    Timeout(std::time::Duration),
    #[error("server crashed: {0}")]
    ServerCrashed(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

pub type LspResult<T> = Result<T, LspError>;
```

## 5. JSON-RPC Transport

```rust
// transport.rs

pub(crate) struct Transport {
    stdin: tokio::process::ChildStdin,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<serde_json::Value>>>>,
    diagnostics: Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>>,
    reader_handle: tokio::task::JoinHandle<()>,
    next_id: AtomicI64,
}
```

**Wire protocol:** LSP uses `Content-Length: N\r\n\r\n{json}` framing.

The transport handles:

1. **Sending requests** — Serialize JSON-RPC request, assign an auto-incrementing ID, write with content-length header, store a `oneshot::Sender` keyed by ID.
2. **Receiving responses** — A background tokio task reads stdout, parses content-length headers, deserializes JSON. Matches response IDs to pending senders. Forwards notifications (no ID) to a notification channel.
3. **Notifications** — Server-sent diagnostics (`textDocument/publishDiagnostics`) arrive as notifications. Buffered in a `HashMap<PathBuf, Vec<LspDiagnostic>>` so `diagnostics()` can return them without an explicit request.

**Timeout:** All requests have a configurable timeout (default 30s). If a response doesn't arrive, the pending sender is dropped and `LspError::Timeout` is returned.

**Lifecycle:** `Transport::new(child_stdin, child_stdout)` spawns the reader task. When the transport is dropped, the reader task stops (stdout closes).

## 6. Server Lifecycle & Config

### 6.1 Server Config

```rust
// config.rs

pub(crate) struct ServerConfig {
    pub binary: &'static str,
    pub args: &'static [&'static str],
    pub language: Language,
}

/// Returns None for languages without a configured server.
/// Adding a new Language variant to swx-intel requires a corresponding
/// entry here if LSP support is desired.
pub(crate) fn config_for(lang: Language) -> Option<ServerConfig> {
    match lang {
        Language::Rust => Some(ServerConfig {
            binary: "rust-analyzer",
            args: &[],
            language: Language::Rust,
        }),
        Language::TypeScript | Language::Tsx => Some(ServerConfig {
            binary: "typescript-language-server",
            args: &["--stdio"],
            language: Language::TypeScript,
        }),
        Language::Python => Some(ServerConfig {
            binary: "pyright-langserver",
            args: &["--stdio"],
            language: Language::Python,
        }),
    }
}
```

TypeScript and Tsx share one server instance (typescript-language-server handles both).

### 6.2 LspServer

```rust
// server.rs

pub(crate) struct LspServer {
    transport: Transport,
    child: tokio::process::Child,
    root_uri: Url,
    capabilities: ServerCapabilities,
    open_files: HashSet<PathBuf>,
}
```

**Lifecycle:**

1. **Start** — `LspServer::start(config, root_path)`: spawn child process with stdin/stdout piped, create transport, send `initialize` request with `rootUri` and client capabilities, send `initialized` notification.
2. **Open file** — Before querying a file, send `textDocument/didOpen` with file contents. Track in `open_files` to avoid re-sending.
3. **Close file** — Send `textDocument/didClose` when files are evicted. The server tracks the N most recently queried files (default 50); when a new file is opened and the limit is reached, the least recently used file is closed. This prevents memory pressure on the language server for long-running sessions.
4. **Shutdown** — `LspServer::shutdown()`: send `shutdown` request, wait for response, send `exit` notification, wait for child process to exit. Kill after 5s timeout.

**Client capabilities declared in `initialize`:**

The `initialize` request must declare these client capabilities to enable the features we need:
- `textDocument.definition` — enables `textDocument/definition` requests
- `textDocument.references` — enables `textDocument/references` requests
- `textDocument.rename` — enables `textDocument/rename` requests
- `textDocument.publishDiagnostics` — enables server-pushed diagnostics
- `workspace.workspaceFolders` — for multi-folder awareness

Other capabilities (hover, completion, formatting, etc.) are omitted to minimize server overhead.

**Error recovery:** If a server crashes (child process exits unexpectedly), the bridge removes it from the active servers map. The next query for that language triggers a fresh lazy start. The caller gets `LspError::ServerCrashed` for the failed request.

## 7. Public API

```rust
// lib.rs

pub struct LspBridge {
    servers: tokio::sync::Mutex<HashMap<Language, Arc<LspServer>>>,
    root: PathBuf,
}

impl LspBridge {
    /// Create a new LspBridge for the given project root.
    /// Does NOT start any servers — they start lazily on first query.
    pub fn new(root: PathBuf) -> Self;

    /// Go to definition of the symbol at the given position.
    pub async fn go_to_definition(
        &self,
        path: &Path,
        line: usize,
        col: usize,
    ) -> LspResult<Vec<LspLocation>>;

    /// Find all references to the symbol at the given position.
    pub async fn find_references(
        &self,
        path: &Path,
        line: usize,
        col: usize,
        include_declaration: bool,
    ) -> LspResult<Vec<LspLocation>>;

    /// Compute rename edits (does NOT apply them).
    /// Sends `textDocument/rename` to the server and returns the workspace edits.
    pub async fn rename(
        &self,
        path: &Path,
        line: usize,
        col: usize,
        new_name: &str,
    ) -> LspResult<Vec<LspTextEdit>>;

    /// Get diagnostics for a file.
    pub async fn diagnostics(&self, path: &Path) -> LspResult<Vec<LspDiagnostic>>;

    /// Shut down all running language servers.
    pub async fn shutdown(&self);
}
```

### Internal Flow

Each query method follows the same pattern:

1. Detect language from file extension via `Language::from_extension(path)`
2. Acquire lock on servers map, get or create `Arc<LspServer>`, release lock
3. Ensure the file is opened (`didOpen` if not already tracked)
4. Send the LSP request, await response with timeout
5. Convert `lsp-types` response to public types
6. Return

### Concurrency

`tokio::sync::Mutex` on the servers map. The lock is held only briefly — to look up or insert a server. Once the `LspServer` is obtained (via `Arc` wrapping), the lock is released before sending the LSP request. This allows queries to different languages to proceed in parallel. Individual LSP requests within the same server are serialized by the transport (one request at a time per server, since LSP servers are generally single-threaded).

### Diagnostics

Diagnostics are pushed by the server asynchronously via `textDocument/publishDiagnostics` notifications, not pulled via request. The transport buffers these in a `HashMap<PathBuf, Vec<LspDiagnostic>>`. Calling `diagnostics(path)` returns the latest buffered diagnostics. If the file hasn't been opened yet, it opens the file and waits briefly (500ms) for the server to publish initial diagnostics.

## 8. Error Handling

- Binary not found on PATH → `LspError::StartFailed` with a message naming the missing binary
- Server crashes mid-session → `LspError::ServerCrashed`, server removed from map, next query re-launches
- Request timeout (30s default) → `LspError::Timeout`
- File has unsupported extension → `LspError::UnsupportedLanguage`
- All errors are non-fatal to the bridge — one server crashing doesn't affect others

## 9. Testing Strategy

| Module | Tests | Approach |
|--------|-------|----------|
| transport.rs | Frame encoding/decoding, request ID correlation, timeout | Mock stdin/stdout using `tokio::io::duplex` |
| server.rs | Start/shutdown lifecycle, didOpen tracking | Integration test with real language server (`#[ignore]`) |
| config.rs | Config lookup per language, TS/Tsx share config | Unit tests |
| types.rs | Conversion from lsp-types to our types | Unit tests with fixture lsp-types values |
| lib.rs | Full LspBridge flow: lazy start, query, shutdown | Unit tests with mock server binary + integration tests (`#[ignore]`) |

**Mock server:** A tiny binary that speaks JSON-RPC over stdio and returns canned responses. Lets us test the full transport + server lifecycle without requiring real language servers installed. Integration tests with real servers are `#[ignore]` for CI.

Estimated ~20-25 tests.

## 10. Known Limitations

- **No incremental sync** — `didOpen` sends full file content. `didChange` (incremental edits) is not implemented. Files are re-opened with full content if stale.
- **No workspace indexing feedback** — rust-analyzer can take minutes to index a large workspace. Progress notifications are not exposed. First query may block.
- **Single root** — One `LspBridge` per project root. Multi-root workspaces require multiple bridges.
- **Server must be on PATH** — No auto-installation of language servers. Error message names the missing binary.
- **Rename is read-only** — `rename()` computes edits but does not apply them. The caller (agent) applies edits through existing file tools.
- **No Go support** — The PRD specifies gopls for Go, but the `Language` enum in swx-intel does not yet include Go. Go LSP support is deferred until tree-sitter Go support is added. `config_for` returns `None` for unsupported languages.

## 11. Future Integration Points

- **Agent tools:** A future plan adds `go_to_definition`, `find_references`, `rename` (read-only), `diagnostics` tools to `swx-actors`, wrapping this API.
- **Plan 4C (Repo Indexer):** LSP definition/reference data can inform which files to embed together for semantic search.
- **Context assembly:** PRD §11.4 priority #8 — "Files identified by code intelligence" — uses this layer to find callers, callees, and type definitions for agent context.
- **Plan 4A integration:** The symbol index from `swx-intel` can pre-filter queries (e.g., find the symbol name at a position before sending to LSP), reducing round-trips.
