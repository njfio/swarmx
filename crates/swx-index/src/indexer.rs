use std::path::PathBuf;
use std::time::Duration;

/// Configuration for the index pipeline.
#[derive(Debug, Clone)]
pub struct IndexConfig {
    pub max_tokens: usize,
    pub batch_size: usize,
    pub db_path: PathBuf,
}

impl Default for IndexConfig {
    fn default() -> Self {
        Self {
            max_tokens: 512,
            batch_size: 64,
            db_path: PathBuf::from(".swx/vectors"),
        }
    }
}

/// Statistics from an indexing run.
#[derive(Debug, Clone)]
pub struct IndexStats {
    pub files_indexed: usize,
    pub chunks_created: usize,
    pub total_tokens: usize,
    pub errors: Vec<String>,
    pub duration: Duration,
}

/// Orchestrates chunking, embedding, and storage.
pub struct IndexPipeline;
