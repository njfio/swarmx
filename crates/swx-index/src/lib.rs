pub mod chunk;
pub mod embed;
pub mod indexer;
pub mod search;
pub mod store;

use std::path::PathBuf;
use std::sync::Arc;

pub use chunk::CodeChunk;
pub use embed::{EmbedError, EmbeddingProvider};
pub use indexer::{IndexConfig, IndexPipeline, IndexStats};
pub use search::{SearchEngine, SearchResult, SearchType};
pub use store::{SearchHit, StoredChunk, VectorStore}; // StoredChunk/SearchHit for advanced use
pub use swx_intel::Language;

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

/// Public facade for the swx-index crate.
///
/// Wraps IndexPipeline and SearchEngine into a single entry point.
pub struct RepoIndex {
    pipeline: IndexPipeline,
}

impl RepoIndex {
    /// Create a new RepoIndex rooted at `root`.
    pub async fn new(
        root: PathBuf,
        embedder: Arc<dyn EmbeddingProvider>,
        config: IndexConfig,
    ) -> Result<Self, IndexError> {
        let pipeline = IndexPipeline::new(&root, embedder, config).await?;
        Ok(Self { pipeline })
    }

    /// Full index: walk, chunk, embed, store.
    pub async fn index_full(&self) -> Result<IndexStats, IndexError> {
        self.pipeline.index_full().await
    }

    /// Incremental: re-index a single file.
    pub async fn index_file(&self, path: &std::path::Path) -> Result<(), IndexError> {
        self.pipeline.index_file(path).await
    }

    /// Remove all chunks for a deleted file.
    pub async fn remove_file(&self, path: &std::path::Path) -> Result<(), IndexError> {
        self.pipeline.remove_file(path).await
    }

    /// Search for code matching `query`.
    pub async fn search(
        &self,
        query: &str,
        top_k: usize,
        language_filter: Option<Language>,
    ) -> Result<Vec<SearchResult>, IndexError> {
        let engine = SearchEngine::new(&self.pipeline);
        engine.search(query, top_k, language_filter).await
    }

    /// Count total indexed chunks.
    pub async fn chunk_count(&self) -> Result<usize, IndexError> {
        self.pipeline.store().count().await
    }
}

#[cfg(test)]
mod facade_tests {
    use super::*;
    use std::sync::Arc;

    #[tokio::test]
    async fn test_repo_index_new_and_search() {
        let src_dir = tempfile::tempdir().unwrap();
        let db_dir = tempfile::tempdir().unwrap();

        std::fs::write(
            src_dir.path().join("lib.rs"),
            "fn compute() {\n    let x = 42;\n}\n",
        )
        .unwrap();

        let embedder = Arc::new(embed::MockProvider::new(128));
        let config = indexer::IndexConfig {
            max_tokens: 512,
            batch_size: 64,
            db_path: db_dir.path().to_path_buf(),
        };

        let index = RepoIndex::new(src_dir.path().to_path_buf(), embedder, config)
            .await
            .unwrap();

        let stats = index.index_full().await.unwrap();
        assert!(stats.files_indexed >= 1);

        let results = index.search("compute", 5, None).await.unwrap();
        assert!(!results.is_empty());

        let count = index.chunk_count().await.unwrap();
        assert!(count >= 1);
    }
}
