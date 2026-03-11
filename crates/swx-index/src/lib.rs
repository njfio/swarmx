pub mod chunk;
pub mod embed;
pub mod store;
pub mod indexer;
pub mod search;

pub use swx_intel::Language;
pub use chunk::CodeChunk;
pub use embed::{EmbeddingProvider, EmbedError};
pub use store::{VectorStore, StoredChunk, SearchHit}; // StoredChunk/SearchHit for advanced use
pub use indexer::{IndexPipeline, IndexConfig, IndexStats};
pub use search::{SearchEngine, SearchResult, SearchType};

/// Result type for swx-index operations.
pub type IndexResult<T> = Result<T, IndexError>;

/// Errors that can occur during indexing operations.
#[derive(Debug, thiserror::Error)]
pub enum IndexError {
    #[error("embedding error: {0}")]
    Embed(#[from] EmbedError),

    #[error("vector store error: {0}")]
    StoreError(String),

    #[error("intel error: {0}")]
    Intel(#[from] swx_intel::IntelError),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
