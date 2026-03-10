pub mod languages;
pub mod parser;
pub mod query;
pub mod scope;
pub mod symbols;
pub(crate) mod watcher;

use std::path::PathBuf;

pub use languages::Language;
pub use query::QueryMatch;
pub use scope::ScopeInfo;
pub use symbols::{Symbol, SymbolKind, Range};

pub type IntelResult<T> = Result<T, IntelError>;

#[derive(Debug, thiserror::Error)]
pub enum IntelError {
    #[error("unsupported language for file: {0}")]
    UnsupportedLanguage(PathBuf),

    #[error("file not found: {0}")]
    FileNotFound(PathBuf),

    #[error("file not parsed: {0}")]
    NotParsed(PathBuf),

    #[error("parse failed: {0}")]
    ParseFailed(String),

    #[error("invalid query pattern: {0}")]
    InvalidQuery(String),

    #[error("watcher error: {0}")]
    WatcherError(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
