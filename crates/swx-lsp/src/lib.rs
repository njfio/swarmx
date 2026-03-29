pub(crate) mod config;
pub(crate) mod server;
pub(crate) mod transport;
pub mod types;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tokio::sync::Mutex;

pub use swx_intel::Language;
pub use types::{DiagnosticSeverity, LspDiagnostic, LspLocation, LspTextEdit};

/// Result type for swx-lsp operations.
pub type LspResult<T> = Result<T, LspError>;

/// Errors that can occur during LSP operations.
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

/// Public facade for the LSP crate.
///
/// Manages a pool of language servers (one per language), started lazily on
/// the first request for that language. The outer mutex on `servers` is
/// released before any LSP request is made, so concurrent requests to
/// different languages do not block each other.
pub struct LspBridge {
    servers: Mutex<HashMap<Language, Arc<Mutex<server::LspServer>>>>,
    root: PathBuf,
}

impl LspBridge {
    /// Create a new bridge rooted at `root`. No servers are started yet.
    pub fn new(root: PathBuf) -> Self {
        Self {
            servers: Mutex::new(HashMap::new()),
            root,
        }
    }

    /// Return (or lazily start) the server for `lang`.
    ///
    /// Uses check-then-act with re-validation after re-acquiring the lock to
    /// prevent TOCTOU races where concurrent callers could spawn duplicate servers.
    async fn ensure_server(&self, lang: Language) -> LspResult<Arc<Mutex<server::LspServer>>> {
        let canonical = config::canonical_language(lang);
        let config = config::config_for(canonical)
            .ok_or_else(|| LspError::UnsupportedLanguage(self.root.clone()))?;

        // Check if we already have a live server.
        {
            let mut map = self.servers.lock().await;
            if let Some(arc) = map.get(&canonical) {
                let alive = {
                    let mut srv = arc.lock().await;
                    srv.is_alive()
                };
                if alive {
                    return Ok(Arc::clone(arc));
                }
                map.remove(&canonical);
            }
        }

        // Start a new server outside of the map lock.
        let new_server = server::LspServer::start(&config, &self.root).await?;
        let arc = Arc::new(Mutex::new(new_server));

        // Re-acquire lock and check again — another caller may have inserted
        // a server while we were starting ours (TOCTOU prevention).
        {
            let mut map = self.servers.lock().await;
            if let Some(existing) = map.get(&canonical) {
                let alive = {
                    let mut srv = existing.lock().await;
                    srv.is_alive()
                };
                if alive {
                    // Another caller won the race — use their server, drop ours.
                    // Shut down the server we just started in the background.
                    // We just created `arc` and hold the only reference.
                    let orphan = Arc::try_unwrap(arc)
                        .unwrap_or_else(|_| unreachable!("no other refs to newly created server"))
                        .into_inner();
                    tokio::spawn(async move {
                        let _ = orphan.shutdown().await;
                    });
                    return Ok(Arc::clone(existing));
                }
                // The existing one is dead too — we'll replace it below.
            }
            map.insert(canonical, Arc::clone(&arc));
        }

        Ok(arc)
    }

    /// Map a file path to a `Language` via its extension.
    pub fn detect_language(path: &Path) -> LspResult<Language> {
        Language::from_extension(path)
            .ok_or_else(|| LspError::UnsupportedLanguage(path.to_path_buf()))
    }

    /// Go-to-definition for the symbol at `(line, col)` in `path` (0-indexed).
    pub async fn go_to_definition(
        &self,
        path: &Path,
        line: usize,
        col: usize,
    ) -> LspResult<Vec<LspLocation>> {
        let abs_path = Self::canonicalize(path)?;
        let lang = Self::detect_language(&abs_path)?;
        let arc = self.ensure_server(lang).await?;

        let uri_str = path_to_uri_string(&abs_path)?;

        let result = {
            let mut srv = arc.lock().await;
            srv.ensure_open(&abs_path).await?;
            srv.request(
                "textDocument/definition",
                serde_json::json!({
                    "textDocument": { "uri": uri_str },
                    "position": { "line": line, "character": col }
                }),
            )
            .await?
        };

        Ok(parse_locations(result))
    }

    /// Find all references of the symbol at `(line, col)` in `path` (0-indexed).
    pub async fn find_references(
        &self,
        path: &Path,
        line: usize,
        col: usize,
        include_declaration: bool,
    ) -> LspResult<Vec<LspLocation>> {
        let abs_path = Self::canonicalize(path)?;
        let lang = Self::detect_language(&abs_path)?;
        let arc = self.ensure_server(lang).await?;

        let uri_str = path_to_uri_string(&abs_path)?;

        let result = {
            let mut srv = arc.lock().await;
            srv.ensure_open(&abs_path).await?;
            srv.request(
                "textDocument/references",
                serde_json::json!({
                    "textDocument": { "uri": uri_str },
                    "position": { "line": line, "character": col },
                    "context": { "includeDeclaration": include_declaration }
                }),
            )
            .await?
        };

        Ok(parse_locations(result))
    }

    /// Rename the symbol at `(line, col)` in `path` to `new_name`.
    ///
    /// Returns the set of text edits that would effect the rename.
    pub async fn rename(
        &self,
        path: &Path,
        line: usize,
        col: usize,
        new_name: &str,
    ) -> LspResult<Vec<LspTextEdit>> {
        let abs_path = Self::canonicalize(path)?;
        let lang = Self::detect_language(&abs_path)?;
        let arc = self.ensure_server(lang).await?;

        let uri_str = path_to_uri_string(&abs_path)?;

        let result = {
            let mut srv = arc.lock().await;
            srv.ensure_open(&abs_path).await?;
            srv.request(
                "textDocument/rename",
                serde_json::json!({
                    "textDocument": { "uri": uri_str },
                    "position": { "line": line, "character": col },
                    "newName": new_name
                }),
            )
            .await?
        };

        Ok(parse_workspace_edit(result))
    }

    /// Return buffered diagnostics for `path`.
    ///
    /// Ensures the file is open, waits 500 ms for the server to publish
    /// diagnostics, then returns whatever has been buffered.
    pub async fn diagnostics(&self, path: &Path) -> LspResult<Vec<LspDiagnostic>> {
        let abs_path = Self::canonicalize(path)?;
        let lang = Self::detect_language(&abs_path)?;
        let arc = self.ensure_server(lang).await?;

        {
            let mut srv = arc.lock().await;
            srv.ensure_open(&abs_path).await?;
        }

        // Give the server time to publish diagnostics.
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;

        let diags = {
            let srv = arc.lock().await;
            srv.get_diagnostics(&abs_path).await
        };

        Ok(diags)
    }

    /// Canonicalize a path to an absolute path, resolving symlinks and relative components.
    fn canonicalize(path: &Path) -> LspResult<PathBuf> {
        std::fs::canonicalize(path).map_err(LspError::Io)
    }

    /// Shut down all running servers gracefully.
    ///
    /// If sole ownership can be obtained (`Arc::try_unwrap`), calls the
    /// consuming `shutdown()`. Otherwise, sends shutdown/exit via the
    /// transport directly through the shared lock.
    pub async fn shutdown(&self) {
        let servers: Vec<Arc<Mutex<server::LspServer>>> = {
            let mut map = self.servers.lock().await;
            map.drain().map(|(_, v)| v).collect()
        };

        for arc in servers {
            match Arc::try_unwrap(arc) {
                Ok(mutex) => {
                    let srv = mutex.into_inner();
                    if let Err(e) = srv.shutdown().await {
                        tracing::warn!("error shutting down LSP server: {e}");
                    }
                }
                Err(shared) => {
                    // Another reference exists (likely an in-flight request).
                    // Send shutdown + exit through the lock rather than skipping.
                    let srv = shared.lock().await;
                    if let Err(e) = srv.request("shutdown", serde_json::Value::Null).await {
                        tracing::warn!("shutdown request via shared ref: {e}");
                    }
                    if let Err(e) = srv.transport.notify("exit", serde_json::json!({})).await {
                        tracing::warn!("exit notification via shared ref: {e}");
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Convert a file-system path to a `file://` URI string suitable for JSON payloads.
fn path_to_uri_string(path: &Path) -> LspResult<String> {
    url::Url::from_file_path(path)
        .map(|u| u.to_string())
        .map_err(|_| LspError::StartFailed(format!("invalid path: {}", path.display())))
}

/// Parse an LSP location response into `Vec<LspLocation>`.
///
/// Handles:
/// - `null` / missing → empty vec
/// - Array of `Location` objects (`{ uri, range }`)
/// - Array of `LocationLink` objects (`{ targetUri, targetRange, … }`)
/// - Single `Location` object
pub fn parse_locations(value: serde_json::Value) -> Vec<LspLocation> {
    use std::str::FromStr;

    match value {
        serde_json::Value::Null => vec![],
        serde_json::Value::Array(arr) => arr
            .into_iter()
            .filter_map(|item| {
                // LocationLink has `targetUri`; Location has `uri`.
                if let Some(target_uri) = item.get("targetUri").and_then(|v| v.as_str()) {
                    // LocationLink
                    let uri = lsp_types::Uri::from_str(target_uri).ok()?;
                    let range = item
                        .get("targetSelectionRange")
                        .or_else(|| item.get("targetRange"))?;
                    let start = range.get("start")?;
                    let line = start.get("line")?.as_u64()? as usize;
                    let col = start.get("character")?.as_u64()? as usize;
                    let file = url::Url::parse(uri.as_str()).ok()?.to_file_path().ok()?;
                    Some(LspLocation { file, line, col })
                } else if item.get("uri").and_then(|v| v.as_str()).is_some() {
                    // Location — no active borrows at this point, safe to move
                    let lsp_loc: lsp_types::Location = serde_json::from_value(item).ok()?;
                    LspLocation::from_lsp(&lsp_loc)
                } else {
                    None
                }
            })
            .collect(),
        single @ serde_json::Value::Object(_) => {
            let lsp_loc: Option<lsp_types::Location> = serde_json::from_value(single).ok();
            lsp_loc
                .and_then(|l| LspLocation::from_lsp(&l))
                .into_iter()
                .collect()
        }
        _ => vec![],
    }
}

/// Parse a `WorkspaceEdit` JSON value into a flat `Vec<LspTextEdit>`.
///
/// Handles both:
/// - `changes`: `{ [uri: string]: TextEdit[] }`
/// - `documentChanges`: array of `TextDocumentEdit` (with `OneOf<TextEdit, AnnotatedTextEdit>`)
pub fn parse_workspace_edit(value: serde_json::Value) -> Vec<LspTextEdit> {
    use std::str::FromStr;

    if value.is_null() {
        return vec![];
    }

    let mut edits: Vec<LspTextEdit> = Vec::new();

    // --- Handle `changes` map ---
    if let Some(changes) = value.get("changes").and_then(|c| c.as_object()) {
        for (uri_str, edits_val) in changes {
            let uri = match lsp_types::Uri::from_str(uri_str) {
                Ok(u) => u,
                Err(_) => continue,
            };
            if let Some(arr) = edits_val.as_array() {
                for edit_val in arr {
                    if let Ok(te) = serde_json::from_value::<lsp_types::TextEdit>(edit_val.clone())
                    {
                        if let Some(lsp_edit) = LspTextEdit::from_lsp(&uri, &te) {
                            edits.push(lsp_edit);
                        }
                    }
                }
            }
        }
    }

    // --- Handle `documentChanges` array ---
    if let Some(doc_changes) = value.get("documentChanges").and_then(|d| d.as_array()) {
        for doc_change in doc_changes {
            // Each entry should be a TextDocumentEdit: { textDocument: { uri }, edits: [...] }
            let uri_str = doc_change
                .get("textDocument")
                .and_then(|td| td.get("uri"))
                .and_then(|u| u.as_str());

            let uri = match uri_str.and_then(|s| lsp_types::Uri::from_str(s).ok()) {
                Some(u) => u,
                None => continue,
            };

            if let Some(edit_arr) = doc_change.get("edits").and_then(|e| e.as_array()) {
                for edit_val in edit_arr {
                    // May be TextEdit or AnnotatedTextEdit; both have `range` and `newText`.
                    if let Ok(te) = serde_json::from_value::<lsp_types::TextEdit>(edit_val.clone())
                    {
                        if let Some(lsp_edit) = LspTextEdit::from_lsp(&uri, &te) {
                            edits.push(lsp_edit);
                        }
                    }
                }
            }
        }
    }

    edits
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod facade_tests {
    use super::*;
    use std::path::Path;

    // --- detect_language ---

    #[test]
    fn test_detect_language() {
        assert_eq!(
            LspBridge::detect_language(Path::new("main.rs")).unwrap(),
            Language::Rust
        );
        assert_eq!(
            LspBridge::detect_language(Path::new("app.ts")).unwrap(),
            Language::TypeScript
        );
        assert!(LspBridge::detect_language(Path::new("image.png")).is_err());
        assert!(LspBridge::detect_language(Path::new("no_extension")).is_err());
    }

    // --- parse_locations ---

    #[test]
    fn test_parse_locations_array() {
        let value = serde_json::json!([
            {
                "uri": "file:///tmp/foo.rs",
                "range": {
                    "start": { "line": 5, "character": 3 },
                    "end":   { "line": 5, "character": 10 }
                }
            },
            {
                "uri": "file:///tmp/bar.rs",
                "range": {
                    "start": { "line": 0, "character": 0 },
                    "end":   { "line": 0, "character": 5 }
                }
            }
        ]);

        let locs = parse_locations(value);
        assert_eq!(locs.len(), 2);
        assert_eq!(locs[0].file, PathBuf::from("/tmp/foo.rs"));
        assert_eq!(locs[0].line, 5);
        assert_eq!(locs[0].col, 3);
        assert_eq!(locs[1].file, PathBuf::from("/tmp/bar.rs"));
        assert_eq!(locs[1].line, 0);
        assert_eq!(locs[1].col, 0);
    }

    #[test]
    fn test_parse_locations_empty() {
        let locs = parse_locations(serde_json::json!([]));
        assert!(locs.is_empty());
    }

    #[test]
    fn test_parse_locations_null() {
        let locs = parse_locations(serde_json::Value::Null);
        assert!(locs.is_empty());
    }

    // --- parse_workspace_edit ---

    #[test]
    fn test_parse_workspace_edit_changes() {
        let value = serde_json::json!({
            "changes": {
                "file:///tmp/foo.rs": [
                    {
                        "range": {
                            "start": { "line": 1, "character": 4 },
                            "end":   { "line": 1, "character": 11 }
                        },
                        "newText": "new_name"
                    }
                ]
            }
        });

        let edits = parse_workspace_edit(value);
        assert_eq!(edits.len(), 1);
        assert_eq!(edits[0].file, PathBuf::from("/tmp/foo.rs"));
        assert_eq!(edits[0].start_line, 1);
        assert_eq!(edits[0].start_col, 4);
        assert_eq!(edits[0].end_col, 11);
        assert_eq!(edits[0].new_text, "new_name");
    }

    #[test]
    fn test_parse_workspace_edit_empty() {
        let edits = parse_workspace_edit(serde_json::json!({ "changes": {} }));
        assert!(edits.is_empty());
    }

    // --- LspBridge construction ---

    #[tokio::test]
    async fn test_new_creates_empty_bridge() {
        let bridge = LspBridge::new(PathBuf::from("/tmp"));
        let map = bridge.servers.lock().await;
        assert!(map.is_empty(), "expected no servers after construction");
    }
}
