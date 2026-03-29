use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{oneshot, Mutex};
use tracing::{debug, warn};

use crate::types::LspDiagnostic;
use crate::LspError;

/// JSON-RPC transport over a child process's stdin/stdout.
///
/// Note: `stdin` is wrapped in `Mutex` because `send_raw` takes `&self`
/// (needed for concurrent use), while `ChildStdin::write_all` requires `&mut`.
pub(crate) struct Transport {
    stdin: Mutex<tokio::process::ChildStdin>,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<serde_json::Value>>>>,
    diagnostics: Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>>,
    reader_handle: tokio::task::JoinHandle<()>,
    next_id: AtomicI64,
    timeout: std::time::Duration,
}

impl Transport {
    const DEFAULT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

    pub fn new(stdin: tokio::process::ChildStdin, stdout: tokio::process::ChildStdout) -> Self {
        let pending: Arc<Mutex<HashMap<i64, oneshot::Sender<serde_json::Value>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let diagnostics: Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>> =
            Arc::new(Mutex::new(HashMap::new()));

        let pending_clone = Arc::clone(&pending);
        let diagnostics_clone = Arc::clone(&diagnostics);

        let reader_handle = tokio::spawn(async move {
            Self::reader_loop(stdout, pending_clone, diagnostics_clone).await;
        });

        Self {
            stdin: Mutex::new(stdin),
            pending,
            diagnostics,
            reader_handle,
            next_id: AtomicI64::new(1),
            timeout: Self::DEFAULT_TIMEOUT,
        }
    }

    pub async fn request(
        &self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, LspError> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);

        let request = serde_json::json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });

        let (tx, rx) = oneshot::channel();
        {
            let mut pending = self.pending.lock().await;
            pending.insert(id, tx);
        }

        self.send_raw(&request).await?;

        let response = tokio::time::timeout(self.timeout, rx)
            .await
            .map_err(|_| LspError::Timeout(self.timeout))?
            .map_err(|_| LspError::ServerCrashed("response channel closed".to_string()))?;

        if let Some(error) = response.get("error") {
            let msg = error
                .get("message")
                .and_then(|m| m.as_str())
                .unwrap_or("unknown error");
            return Err(LspError::RequestFailed(msg.to_string()));
        }

        Ok(response
            .get("result")
            .cloned()
            .unwrap_or(serde_json::Value::Null))
    }

    pub async fn notify(&self, method: &str, params: serde_json::Value) -> Result<(), LspError> {
        let notification = serde_json::json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        });
        self.send_raw(&notification).await
    }

    pub async fn get_diagnostics(&self, path: &std::path::Path) -> Vec<LspDiagnostic> {
        let diags = self.diagnostics.lock().await;
        diags.get(path).cloned().unwrap_or_default()
    }

    async fn send_raw(&self, value: &serde_json::Value) -> Result<(), LspError> {
        let body = serde_json::to_string(value)
            .map_err(|e| LspError::RequestFailed(format!("serialize failed: {e}")))?;
        let header = format!("Content-Length: {}\r\n\r\n", body.len());

        let mut stdin = self.stdin.lock().await;
        stdin.write_all(header.as_bytes()).await?;
        stdin.write_all(body.as_bytes()).await?;
        stdin.flush().await?;

        debug!("sent: {}", body.chars().take(200).collect::<String>());
        Ok(())
    }

    async fn reader_loop(
        stdout: tokio::process::ChildStdout,
        pending: Arc<Mutex<HashMap<i64, oneshot::Sender<serde_json::Value>>>>,
        diagnostics: Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>>,
    ) {
        let mut reader = BufReader::new(stdout);

        loop {
            let content_length = match Self::read_content_length(&mut reader).await {
                Ok(Some(len)) => len,
                Ok(None) => {
                    debug!("stdout closed, reader loop exiting");
                    break;
                }
                Err(e) => {
                    warn!("error reading header: {e}");
                    break;
                }
            };

            let mut body = vec![0u8; content_length];
            if reader.read_exact(&mut body).await.is_err() {
                warn!("error reading body");
                break;
            }

            let msg: serde_json::Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(e) => {
                    warn!("invalid JSON from server: {e}");
                    continue;
                }
            };

            debug!(
                "recv: {}",
                String::from_utf8_lossy(&body)
                    .chars()
                    .take(200)
                    .collect::<String>()
            );

            if let Some(id) = msg.get("id").and_then(|v| v.as_i64()) {
                let mut pending = pending.lock().await;
                if let Some(tx) = pending.remove(&id) {
                    let _ = tx.send(msg);
                }
            } else if let Some(method) = msg.get("method").and_then(|m| m.as_str()) {
                if method == "textDocument/publishDiagnostics" {
                    if let Some(params) = msg.get("params") {
                        Self::handle_diagnostics(params, &diagnostics).await;
                    }
                }
            }
        }

        let mut pending = pending.lock().await;
        pending.clear();
    }

    /// Read headers until the blank line, extracting Content-Length.
    ///
    /// Returns:
    /// - `Ok(Some(len))` — valid Content-Length header found
    /// - `Ok(None)` — EOF (stream closed, server exited)
    /// - `Err(MissingContentLength)` — headers present but no Content-Length
    async fn read_content_length<R: tokio::io::AsyncBufRead + Unpin>(
        reader: &mut R,
    ) -> Result<Option<usize>, std::io::Error> {
        let mut content_length: Option<usize> = None;
        let mut saw_any_header = false;

        loop {
            let mut line = String::new();
            let bytes_read = reader.read_line(&mut line).await?;
            if bytes_read == 0 {
                // True EOF — stream closed.
                return Ok(None);
            }

            let trimmed = line.trim();
            if trimmed.is_empty() {
                // End of headers.
                break;
            }

            saw_any_header = true;

            if let Some(value) = trimmed.strip_prefix("Content-Length: ") {
                if let Ok(len) = value.parse::<usize>() {
                    content_length = Some(len);
                }
            }
        }

        match content_length {
            Some(len) => Ok(Some(len)),
            None if !saw_any_header => {
                // Blank line with no preceding headers — treat as EOF.
                Ok(None)
            }
            None => {
                // Headers present but missing Content-Length — protocol error.
                Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    "missing Content-Length header in LSP message",
                ))
            }
        }
    }

    /// Handle publishDiagnostics notification.
    ///
    /// Uses `url::Url::parse` to resolve the file path and `lsp_types::Uri`
    /// (via `std::str::FromStr`) for the `LspDiagnostic::from_lsp` call,
    /// which expects `&lsp_types::Uri`.
    async fn handle_diagnostics(
        params: &serde_json::Value,
        diagnostics: &Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>>,
    ) {
        let uri_str = params.get("uri").and_then(|u| u.as_str());
        let diag_array = params.get("diagnostics").and_then(|d| d.as_array());

        if let (Some(uri_str), Some(diag_array)) = (uri_str, diag_array) {
            // Parse as url::Url to get the file path.
            if let Ok(parsed_url) = url::Url::parse(uri_str) {
                if let Ok(path) = parsed_url.to_file_path() {
                    // Also parse as lsp_types::Uri for the from_lsp call.
                    if let Ok(lsp_uri) = uri_str.parse::<lsp_types::Uri>() {
                        let lsp_diags: Vec<LspDiagnostic> = diag_array
                            .iter()
                            .filter_map(|d| {
                                let diag: lsp_types::Diagnostic =
                                    serde_json::from_value(d.clone()).ok()?;
                                LspDiagnostic::from_lsp(&lsp_uri, &diag)
                            })
                            .collect();

                        let mut store = diagnostics.lock().await;
                        store.insert(path, lsp_diags);
                    }
                }
            }
        }
    }
}

impl Drop for Transport {
    fn drop(&mut self) {
        self.reader_handle.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_content_length_parsing() {
        let input = b"Content-Length: 42\r\n\r\n";
        let mut reader = BufReader::new(&input[..]);
        let len = Transport::read_content_length(&mut reader).await.unwrap();
        assert_eq!(len, Some(42));
    }

    #[tokio::test]
    async fn test_content_length_with_extra_headers() {
        let input = b"Content-Length: 100\r\nContent-Type: application/json\r\n\r\n";
        let mut reader = BufReader::new(&input[..]);
        let len = Transport::read_content_length(&mut reader).await.unwrap();
        assert_eq!(len, Some(100));
    }

    #[tokio::test]
    async fn test_content_length_eof() {
        let input = b"";
        let mut reader = BufReader::new(&input[..]);
        let len = Transport::read_content_length(&mut reader).await.unwrap();
        assert_eq!(len, None);
    }

    #[tokio::test]
    async fn test_content_length_missing_header() {
        // Headers present but no Content-Length — should be an error, not None.
        let input = b"Content-Type: application/json\r\n\r\n";
        let mut reader = BufReader::new(&input[..]);
        let result = Transport::read_content_length(&mut reader).await;
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::InvalidData);
    }

    #[tokio::test]
    async fn test_content_length_blank_line_only() {
        // Just a blank line with no headers — treat as EOF-like.
        let input = b"\r\n";
        let mut reader = BufReader::new(&input[..]);
        let len = Transport::read_content_length(&mut reader).await.unwrap();
        assert_eq!(len, None);
    }

    #[tokio::test]
    async fn test_diagnostics_handling() {
        let diagnostics: Arc<Mutex<HashMap<PathBuf, Vec<LspDiagnostic>>>> =
            Arc::new(Mutex::new(HashMap::new()));

        let params = serde_json::json!({
            "uri": "file:///tmp/test.rs",
            "diagnostics": [{
                "range": {
                    "start": {"line": 0, "character": 0},
                    "end": {"line": 0, "character": 10}
                },
                "severity": 1,
                "message": "error here"
            }]
        });

        Transport::handle_diagnostics(&params, &diagnostics).await;

        let store = diagnostics.lock().await;
        let diags = store.get(&PathBuf::from("/tmp/test.rs")).unwrap();
        assert_eq!(diags.len(), 1);
        assert_eq!(diags[0].message, "error here");
        assert_eq!(diags[0].severity, crate::types::DiagnosticSeverity::Error);
    }

    #[tokio::test]
    async fn test_next_id_increments() {
        let id_counter = AtomicI64::new(1);
        assert_eq!(id_counter.fetch_add(1, Ordering::SeqCst), 1);
        assert_eq!(id_counter.fetch_add(1, Ordering::SeqCst), 2);
        assert_eq!(id_counter.fetch_add(1, Ordering::SeqCst), 3);
    }
}
