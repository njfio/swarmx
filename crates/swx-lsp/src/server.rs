use std::path::{Path, PathBuf};

use tokio::process::{Child, Command};
use tracing::{debug, warn};

use crate::config::ServerConfig;
use crate::transport::Transport;
use crate::types::LspDiagnostic;
use crate::LspError;

/// Maximum number of simultaneously open files per server.
pub(crate) const MAX_OPEN_FILES: usize = 50;

/// Manages the lifecycle of a single language server process.
pub(crate) struct LspServer {
    pub transport: Transport,
    pub child: Child,
    pub root_uri: url::Url,
    pub capabilities: lsp_types::ServerCapabilities,
    /// Open files in LRU order (index 0 = least recently used).
    pub open_files: Vec<PathBuf>,
}

impl LspServer {
    /// Spawn and initialize a language server for the given root directory.
    pub async fn start(config: &ServerConfig, root: &Path) -> Result<Self, LspError> {
        let root_uri = url::Url::from_file_path(root)
            .map_err(|_| LspError::StartFailed(format!("invalid root path: {}", root.display())))?;

        let mut child = Command::new(config.binary)
            .args(config.args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| {
                LspError::StartFailed(format!("failed to spawn {}: {e}", config.binary))
            })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| LspError::StartFailed("no stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| LspError::StartFailed("no stdout".to_string()))?;

        let transport = Transport::new(stdin, stdout);

        let mut server = Self {
            transport,
            child,
            root_uri,
            capabilities: lsp_types::ServerCapabilities::default(),
            open_files: Vec::new(),
        };

        server.initialize().await?;

        Ok(server)
    }

    /// Send the `initialize` request and then the `initialized` notification.
    async fn initialize(&mut self) -> Result<(), LspError> {
        let root_uri_str = self.root_uri.as_str();

        let params = serde_json::json!({
            "processId": std::process::id(),
            "rootUri": root_uri_str,
            "capabilities": {
                "textDocument": {
                    "definition": {
                        "dynamicRegistration": false
                    },
                    "references": {
                        "dynamicRegistration": false
                    },
                    "rename": {
                        "dynamicRegistration": false,
                        "prepareSupport": false
                    },
                    "publishDiagnostics": {
                        "relatedInformation": false
                    }
                },
                "workspace": {
                    "workspaceFolders": true
                }
            },
            "workspaceFolders": [{
                "uri": root_uri_str,
                "name": self.root_uri
                    .path_segments()
                    .and_then(|mut s| s.next_back())
                    .unwrap_or("workspace")
            }]
        });

        let result = self.transport.request("initialize", params).await?;

        if let Some(caps) = result.get("capabilities") {
            self.capabilities = serde_json::from_value(caps.clone()).unwrap_or_default();
        }

        debug!("initialize succeeded, sending initialized notification");

        self.transport
            .notify("initialized", serde_json::json!({}))
            .await?;

        Ok(())
    }

    /// Ensure a file is open on the server, using LRU eviction when at capacity.
    pub async fn ensure_open(&mut self, path: &Path) -> Result<(), LspError> {
        // If already open, move to end (most recently used) and return.
        if let Some(pos) = self.open_files.iter().position(|p| p == path) {
            let entry = self.open_files.remove(pos);
            self.open_files.push(entry);
            return Ok(());
        }

        // Evict LRU entry if at capacity.
        if self.open_files.len() >= MAX_OPEN_FILES {
            let lru = self.open_files.remove(0);
            self.close_file(&lru).await?;
        }

        // Read file content.
        let content = tokio::fs::read_to_string(path)
            .await
            .map_err(LspError::Io)?;
        let language_id = Self::language_id(path);

        let uri = url::Url::from_file_path(path)
            .map_err(|_| LspError::StartFailed(format!("invalid path: {}", path.display())))?;

        self.transport
            .notify(
                "textDocument/didOpen",
                serde_json::json!({
                    "textDocument": {
                        "uri": uri.as_str(),
                        "languageId": language_id,
                        "version": 1,
                        "text": content
                    }
                }),
            )
            .await?;

        self.open_files.push(path.to_path_buf());
        Ok(())
    }

    /// Send a `textDocument/didClose` notification for the given path.
    pub async fn close_file(&self, path: &Path) -> Result<(), LspError> {
        let uri = url::Url::from_file_path(path)
            .map_err(|_| LspError::StartFailed(format!("invalid path: {}", path.display())))?;

        self.transport
            .notify(
                "textDocument/didClose",
                serde_json::json!({
                    "textDocument": {
                        "uri": uri.as_str()
                    }
                }),
            )
            .await?;

        Ok(())
    }

    /// Forward a request to the transport layer.
    pub async fn request(
        &self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, LspError> {
        self.transport.request(method, params).await
    }

    /// Get diagnostics for a file from the transport layer.
    pub async fn get_diagnostics(&self, path: &Path) -> Vec<LspDiagnostic> {
        self.transport.get_diagnostics(path).await
    }

    /// Send shutdown + exit, wait up to 5 seconds, then kill if needed.
    pub async fn shutdown(mut self) -> Result<(), LspError> {
        // Send shutdown request (ignore errors — server may already be gone).
        if let Err(e) = self
            .transport
            .request("shutdown", serde_json::Value::Null)
            .await
        {
            warn!("shutdown request error (may be benign): {e}");
        }

        // Send exit notification.
        if let Err(e) = self.transport.notify("exit", serde_json::json!({})).await {
            warn!("exit notification error: {e}");
        }

        // Wait up to 5 seconds for the child to exit.
        let timeout =
            tokio::time::timeout(std::time::Duration::from_secs(5), self.child.wait()).await;

        match timeout {
            Ok(Ok(status)) => {
                debug!("language server exited with status: {status}");
            }
            Ok(Err(e)) => {
                warn!("error waiting for language server: {e}");
            }
            Err(_) => {
                warn!("language server did not exit within 5s — killing");
                if let Err(e) = self.child.kill().await {
                    warn!("failed to kill language server: {e}");
                }
            }
        }

        Ok(())
    }

    /// Check whether the child process is still running.
    pub fn is_alive(&mut self) -> bool {
        match self.child.try_wait() {
            Ok(None) => true,     // still running
            Ok(Some(_)) => false, // exited
            Err(_) => false,      // error checking — assume dead
        }
    }

    /// Map a file extension to an LSP language ID string.
    pub fn language_id(path: &Path) -> &'static str {
        match path.extension().and_then(|e| e.to_str()) {
            Some("rs") => "rust",
            Some("ts") => "typescript",
            Some("tsx") => "typescriptreact",
            Some("js") => "javascript",
            Some("jsx") => "javascriptreact",
            Some("py") => "python",
            Some("go") => "go",
            Some("c") => "c",
            Some("cpp") | Some("cxx") | Some("cc") => "cpp",
            Some("h") | Some("hpp") => "cpp",
            Some("java") => "java",
            Some("json") => "json",
            Some("toml") => "toml",
            Some("yaml") | Some("yml") => "yaml",
            Some("md") => "markdown",
            Some("html") | Some("htm") => "html",
            Some("css") => "css",
            Some("sh") | Some("bash") => "shellscript",
            _ => "plaintext",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_language_id() {
        assert_eq!(LspServer::language_id(Path::new("main.rs")), "rust");
        assert_eq!(LspServer::language_id(Path::new("app.ts")), "typescript");
        assert_eq!(
            LspServer::language_id(Path::new("comp.tsx")),
            "typescriptreact"
        );
        assert_eq!(LspServer::language_id(Path::new("index.js")), "javascript");
        assert_eq!(
            LspServer::language_id(Path::new("script.jsx")),
            "javascriptreact"
        );
        assert_eq!(LspServer::language_id(Path::new("main.py")), "python");
        assert_eq!(LspServer::language_id(Path::new("main.go")), "go");
        assert_eq!(LspServer::language_id(Path::new("main.c")), "c");
        assert_eq!(LspServer::language_id(Path::new("main.cpp")), "cpp");
        assert_eq!(LspServer::language_id(Path::new("main.h")), "cpp");
        assert_eq!(LspServer::language_id(Path::new("Main.java")), "java");
        assert_eq!(LspServer::language_id(Path::new("data.json")), "json");
        assert_eq!(LspServer::language_id(Path::new("config.toml")), "toml");
        assert_eq!(LspServer::language_id(Path::new("config.yaml")), "yaml");
        assert_eq!(LspServer::language_id(Path::new("config.yml")), "yaml");
        assert_eq!(LspServer::language_id(Path::new("README.md")), "markdown");
        assert_eq!(LspServer::language_id(Path::new("index.html")), "html");
        assert_eq!(LspServer::language_id(Path::new("style.css")), "css");
        assert_eq!(LspServer::language_id(Path::new("run.sh")), "shellscript");
        assert_eq!(
            LspServer::language_id(Path::new("unknown.xyz")),
            "plaintext"
        );
        assert_eq!(
            LspServer::language_id(Path::new("no_extension")),
            "plaintext"
        );
    }

    /// Integration test: start rust-analyzer, check it's alive, shut it down.
    /// Requires `rust-analyzer` on PATH.
    #[tokio::test]
    #[ignore]
    async fn test_start_and_shutdown_rust_analyzer() {
        let dir = tempfile::tempdir().unwrap();
        let config = crate::config::config_for(swx_intel::Language::Rust).unwrap();
        let mut server = LspServer::start(&config, dir.path()).await.unwrap();
        assert!(server.is_alive());
        server.shutdown().await.unwrap();
    }

    /// Integration test: open a file, check LRU eviction at MAX_OPEN_FILES capacity.
    /// Requires `rust-analyzer` on PATH.
    #[tokio::test]
    #[ignore]
    async fn test_lru_eviction() {
        let dir = tempfile::tempdir().unwrap();
        let config = crate::config::config_for(swx_intel::Language::Rust).unwrap();
        let mut server = LspServer::start(&config, dir.path()).await.unwrap();

        // Create MAX_OPEN_FILES + 1 files and open them all.
        let mut files: Vec<PathBuf> = Vec::new();
        for i in 0..=MAX_OPEN_FILES {
            let file = dir.path().join(format!("file_{i}.rs"));
            tokio::fs::write(&file, format!("// file {i}\n"))
                .await
                .unwrap();
            files.push(file);
        }

        for f in &files {
            server.ensure_open(f).await.unwrap();
        }

        // After MAX_OPEN_FILES + 1 opens, we should still have exactly MAX_OPEN_FILES files tracked.
        assert_eq!(server.open_files.len(), MAX_OPEN_FILES);
        // The first file should have been evicted (LRU).
        assert!(!server.open_files.contains(&files[0]));
        // The last file should still be present.
        assert!(server.open_files.contains(&files[MAX_OPEN_FILES]));

        server.shutdown().await.unwrap();
    }
}
