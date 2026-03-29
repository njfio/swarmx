use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use swx_intel::{CodeIntel, Language};
use tracing::{debug, warn};

use crate::chunk::Chunker;
use crate::embed::EmbeddingProvider;
use crate::store::{StoredChunk, VectorStore};
use crate::IndexError;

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

const EXCLUDED_DIRS: &[&str] = &[
    ".git",
    ".svn",
    ".hg",
    "target",
    "node_modules",
    "__pycache__",
    ".tox",
    "dist",
    "build",
    ".worktrees",
];
const MAX_FILE_SIZE: u64 = 100 * 1024;

/// Orchestrates chunking, embedding, and storage.
pub struct IndexPipeline {
    intel: CodeIntel,
    chunker: Chunker,
    embedder: Arc<dyn EmbeddingProvider>,
    store: VectorStore,
    batch_size: usize,
    root: PathBuf,
}

impl IndexPipeline {
    pub async fn new(
        root: &Path,
        embedder: Arc<dyn EmbeddingProvider>,
        config: IndexConfig,
    ) -> Result<Self, IndexError> {
        let intel = CodeIntel::without_watcher(root.to_path_buf())?;
        let chunker = Chunker::new(config.max_tokens);
        let store = VectorStore::open(&config.db_path, embedder.dimensions()).await?;

        Ok(Self {
            intel,
            chunker,
            embedder,
            store,
            batch_size: config.batch_size,
            root: root.to_path_buf(),
        })
    }

    /// Full index: reset store, walk files, chunk, embed, store.
    pub async fn index_full(&self) -> Result<IndexStats, IndexError> {
        let start = Instant::now();
        self.store.reset().await?;

        let files = self.walk_files();
        debug!("found {} files to index", files.len());

        let mut stats = IndexStats {
            files_indexed: 0,
            chunks_created: 0,
            total_tokens: 0,
            errors: Vec::new(),
            duration: Duration::default(),
        };

        let mut pending_chunks: Vec<StoredChunk> = Vec::new();

        for file in &files {
            match self.chunk_and_prepare(file).await {
                Ok((stored, tokens)) => {
                    stats.files_indexed += 1;
                    stats.total_tokens += tokens;
                    pending_chunks.extend(stored);
                }
                Err(e) => {
                    stats.errors.push(format!("{}: {e}", file.display()));
                    warn!("failed to process {}: {e}", file.display());
                }
            }

            // Flush batch when full.
            if pending_chunks.len() >= self.batch_size {
                match self.embed_and_store(&mut pending_chunks).await {
                    Ok(count) => stats.chunks_created += count,
                    Err(e) => stats.errors.push(format!("embed batch: {e}")),
                }
            }
        }

        // Flush remaining.
        if !pending_chunks.is_empty() {
            match self.embed_and_store(&mut pending_chunks).await {
                Ok(count) => stats.chunks_created += count,
                Err(e) => stats.errors.push(format!("embed final batch: {e}")),
            }
        }

        stats.duration = start.elapsed();
        debug!(
            "full index complete: {} files, {} chunks in {:?}",
            stats.files_indexed, stats.chunks_created, stats.duration
        );

        Ok(stats)
    }

    /// Incremental: re-index a single file.
    pub async fn index_file(&self, path: &Path) -> Result<(), IndexError> {
        // Delete old chunks for this file.
        self.store.delete_by_file(path).await?;

        // Re-parse the file in CodeIntel.
        self.intel.parse_file(path)?;

        // Chunk, embed, store.
        let (mut stored, _tokens) = self.chunk_and_prepare(path).await?;
        if !stored.is_empty() {
            self.embed_and_store(&mut stored).await?;
        }

        Ok(())
    }

    /// Remove all chunks for a deleted file.
    pub async fn remove_file(&self, path: &Path) -> Result<(), IndexError> {
        self.store.delete_by_file(path).await
    }

    /// Access the underlying VectorStore.
    pub fn store(&self) -> &VectorStore {
        &self.store
    }

    /// Access the underlying CodeIntel.
    pub fn intel(&self) -> &CodeIntel {
        &self.intel
    }

    /// Access the underlying EmbeddingProvider.
    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider> {
        &self.embedder
    }

    /// Walk the project root and collect supported files.
    fn walk_files(&self) -> Vec<PathBuf> {
        let mut files = Vec::new();
        let mut stack = vec![self.root.clone()];

        while let Some(dir) = stack.pop() {
            let entries = match std::fs::read_dir(&dir) {
                Ok(e) => e,
                Err(_) => continue,
            };

            for entry in entries.flatten() {
                let path = entry.path();

                if path.is_dir() {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        if !EXCLUDED_DIRS.contains(&name) {
                            stack.push(path);
                        }
                    }
                    continue;
                }

                if Language::from_extension(&path).is_none() {
                    continue;
                }

                if let Ok(meta) = std::fs::metadata(&path) {
                    if meta.len() > MAX_FILE_SIZE {
                        continue;
                    }
                }

                files.push(path);
            }
        }

        files
    }

    /// Chunk a file into StoredChunks (without vectors yet).
    /// Returns (stored_chunks, total_token_count).
    async fn chunk_and_prepare(
        &self,
        path: &Path,
    ) -> Result<(Vec<StoredChunk>, usize), IndexError> {
        let symbols = self.intel.symbols(path).unwrap_or_default();
        let source = tokio::fs::read_to_string(path).await?;
        let chunks = self.chunker.chunk_file(path, &symbols, &source);

        let total_tokens: usize = chunks.iter().map(|c| c.token_count).sum();
        let now = chrono::Utc::now().to_rfc3339();
        let stored: Vec<StoredChunk> = chunks
            .into_iter()
            .map(|c| {
                StoredChunk {
                    id: ulid::Ulid::new().to_string(),
                    file: path.display().to_string(),
                    start_line: c.start_line as u32,
                    end_line: c.end_line as u32,
                    symbol: c.symbol_name.unwrap_or_default(),
                    symbol_kind: c.symbol_kind.map(|k| format!("{k:?}")).unwrap_or_default(),
                    language: format!("{:?}", c.language),
                    content: c.content,
                    vector: Vec::new(), // filled in embed_and_store
                    updated_at: now.clone(),
                }
            })
            .collect();

        Ok((stored, total_tokens))
    }

    /// Embed a batch of StoredChunks and store them.
    async fn embed_and_store(&self, chunks: &mut Vec<StoredChunk>) -> Result<usize, IndexError> {
        let texts: Vec<String> = chunks.iter().map(|c| c.content.clone()).collect();
        let vectors = self.embedder.embed(&texts).await?;

        for (chunk, vector) in chunks.iter_mut().zip(vectors) {
            chunk.vector = vector;
        }

        self.store.insert(chunks).await?;
        let count = chunks.len();
        chunks.clear();
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::embed::MockProvider;
    use std::sync::Arc;

    #[tokio::test]
    async fn test_index_config_default() {
        let config = IndexConfig::default();
        assert_eq!(config.max_tokens, 512);
        assert_eq!(config.batch_size, 64);
    }

    #[tokio::test]
    async fn test_full_index_sample_project() {
        let dir = tempfile::tempdir().unwrap();
        let db_dir = tempfile::tempdir().unwrap();

        // Create sample source files.
        std::fs::write(
            dir.path().join("main.rs"),
            "fn main() {\n    println!(\"hello\");\n}\n\nfn helper() {\n    let x = 1;\n}\n",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("lib.py"),
            "def foo():\n    return 42\n\ndef bar():\n    return 99\n",
        )
        .unwrap();

        let embedder = Arc::new(MockProvider::new(128));
        let config = IndexConfig {
            max_tokens: 512,
            batch_size: 64,
            db_path: db_dir.path().to_path_buf(),
        };

        let pipeline = IndexPipeline::new(dir.path(), embedder, config)
            .await
            .unwrap();
        let stats = pipeline.index_full().await.unwrap();

        assert!(
            stats.files_indexed >= 2,
            "expected at least 2 files indexed, got {}",
            stats.files_indexed
        );
        assert!(
            stats.chunks_created >= 2,
            "expected at least 2 chunks, got {}",
            stats.chunks_created
        );
        assert!(
            stats.errors.is_empty(),
            "expected no errors: {:?}",
            stats.errors
        );
    }

    #[tokio::test]
    async fn test_index_file_incremental() {
        let dir = tempfile::tempdir().unwrap();
        let db_dir = tempfile::tempdir().unwrap();

        std::fs::write(dir.path().join("a.rs"), "fn old() {}\n").unwrap();

        let embedder = Arc::new(MockProvider::new(128));
        let config = IndexConfig {
            max_tokens: 512,
            batch_size: 64,
            db_path: db_dir.path().to_path_buf(),
        };

        let pipeline = IndexPipeline::new(dir.path(), embedder, config)
            .await
            .unwrap();
        pipeline.index_full().await.unwrap();

        let count_before = pipeline.store().count().await.unwrap();
        assert!(count_before >= 1);

        // Modify the file.
        std::fs::write(dir.path().join("a.rs"), "fn new_a() {}\nfn new_b() {}\n").unwrap();

        pipeline.index_file(&dir.path().join("a.rs")).await.unwrap();

        let count_after = pipeline.store().count().await.unwrap();
        // Old chunk(s) removed, new chunk(s) added — count may differ.
        assert!(count_after >= 1);
    }

    #[tokio::test]
    async fn test_remove_file() {
        let dir = tempfile::tempdir().unwrap();
        let db_dir = tempfile::tempdir().unwrap();

        std::fs::write(dir.path().join("a.rs"), "fn a() {}\n").unwrap();
        std::fs::write(dir.path().join("b.rs"), "fn b() {}\n").unwrap();

        let embedder = Arc::new(MockProvider::new(128));
        let config = IndexConfig {
            max_tokens: 512,
            batch_size: 64,
            db_path: db_dir.path().to_path_buf(),
        };

        let pipeline = IndexPipeline::new(dir.path(), embedder, config)
            .await
            .unwrap();
        pipeline.index_full().await.unwrap();

        let count_before = pipeline.store().count().await.unwrap();
        assert!(count_before >= 2);

        pipeline
            .remove_file(&dir.path().join("a.rs"))
            .await
            .unwrap();

        let count_after = pipeline.store().count().await.unwrap();
        assert!(count_after < count_before);
    }
}
