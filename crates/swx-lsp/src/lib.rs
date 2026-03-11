pub mod types;
pub(crate) mod config;
pub(crate) mod transport;
pub(crate) mod server;

use std::path::PathBuf;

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
