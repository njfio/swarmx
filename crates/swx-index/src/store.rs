use std::path::Path;
use std::sync::Arc;

use arrow_array::types::Float32Type;
use arrow_array::{
    FixedSizeListArray, Float32Array, RecordBatch, RecordBatchIterator, StringArray, UInt32Array,
};
use arrow_schema::{DataType, Field, Schema};
use futures::TryStreamExt;
use tracing::debug;

use crate::IndexError;

/// A chunk stored in the vector database.
#[derive(Debug, Clone)]
pub struct StoredChunk {
    pub id: String,
    pub file: String,
    pub start_line: u32,
    pub end_line: u32,
    pub symbol: String,
    pub symbol_kind: String,
    pub language: String,
    pub content: String,
    pub vector: Vec<f32>,
    pub updated_at: String,
}

/// A result from a vector similarity search.
#[derive(Debug, Clone)]
pub struct SearchHit {
    pub id: String,
    pub file: String,
    pub start_line: u32,
    pub end_line: u32,
    pub symbol: String,
    pub symbol_kind: String,
    pub language: String,
    pub content: String,
    pub distance: f32,
}

const TABLE_NAME: &str = "code_chunks";

/// LanceDB-backed vector store.
pub struct VectorStore {
    db: lancedb::Connection,
    dimensions: usize,
}

impl VectorStore {
    /// Open (or create) the LanceDB database and code_chunks table.
    pub async fn open(db_path: &Path, dimensions: usize) -> Result<Self, IndexError> {
        let db = lancedb::connect(db_path.to_str().unwrap_or("vectors"))
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to open LanceDB: {e}")))?;

        let store = Self { db, dimensions };

        // Create table if it doesn't exist.
        let tables = store
            .db
            .table_names()
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to list tables: {e}")))?;

        if !tables.contains(&TABLE_NAME.to_string()) {
            store.create_table().await?;
        }

        Ok(store)
    }

    fn schema(&self) -> Arc<Schema> {
        Arc::new(Schema::new(vec![
            Field::new("id", DataType::Utf8, false),
            Field::new("file", DataType::Utf8, false),
            Field::new("start_line", DataType::UInt32, false),
            Field::new("end_line", DataType::UInt32, false),
            Field::new("symbol", DataType::Utf8, false),
            Field::new("symbol_kind", DataType::Utf8, false),
            Field::new("language", DataType::Utf8, false),
            Field::new("content", DataType::Utf8, false),
            Field::new(
                "vector",
                DataType::FixedSizeList(
                    Arc::new(Field::new("item", DataType::Float32, true)),
                    self.dimensions as i32,
                ),
                false,
            ),
            Field::new("updated_at", DataType::Utf8, false),
        ]))
    }

    async fn create_table(&self) -> Result<(), IndexError> {
        self.db
            .create_empty_table(TABLE_NAME, self.schema())
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to create table: {e}")))?;
        debug!("created LanceDB table '{TABLE_NAME}'");
        Ok(())
    }

    fn chunks_to_batch(&self, chunks: &[StoredChunk]) -> Result<RecordBatch, IndexError> {
        let dim = self.dimensions as i32;

        let ids = StringArray::from_iter_values(chunks.iter().map(|c| c.id.as_str()));
        let files = StringArray::from_iter_values(chunks.iter().map(|c| c.file.as_str()));
        let start_lines = UInt32Array::from_iter_values(chunks.iter().map(|c| c.start_line));
        let end_lines = UInt32Array::from_iter_values(chunks.iter().map(|c| c.end_line));
        let symbols = StringArray::from_iter_values(chunks.iter().map(|c| c.symbol.as_str()));
        let kinds = StringArray::from_iter_values(chunks.iter().map(|c| c.symbol_kind.as_str()));
        let languages = StringArray::from_iter_values(chunks.iter().map(|c| c.language.as_str()));
        let contents = StringArray::from_iter_values(chunks.iter().map(|c| c.content.as_str()));
        let updated = StringArray::from_iter_values(chunks.iter().map(|c| c.updated_at.as_str()));

        let vectors = FixedSizeListArray::from_iter_primitive::<Float32Type, _, _>(
            chunks
                .iter()
                .map(|c| Some(c.vector.iter().map(|v| Some(*v)))),
            dim,
        );

        RecordBatch::try_new(
            self.schema(),
            vec![
                Arc::new(ids),
                Arc::new(files),
                Arc::new(start_lines),
                Arc::new(end_lines),
                Arc::new(symbols),
                Arc::new(kinds),
                Arc::new(languages),
                Arc::new(contents),
                Arc::new(vectors),
                Arc::new(updated),
            ],
        )
        .map_err(|e| IndexError::StoreError(format!("failed to create RecordBatch: {e}")))
    }

    /// Insert chunks into the table.
    ///
    /// **Note:** This appends rows. For incremental re-indexing, callers must call
    /// `delete_by_file()` first to avoid duplicate chunks. See `IndexPipeline::index_file`.
    pub async fn insert(&self, chunks: &[StoredChunk]) -> Result<(), IndexError> {
        if chunks.is_empty() {
            return Ok(());
        }

        let batch = self.chunks_to_batch(chunks)?;
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to open table: {e}")))?;

        table
            .add(RecordBatchIterator::new(vec![Ok(batch)], self.schema()))
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to add records: {e}")))?;

        debug!("inserted {} chunks", chunks.len());
        Ok(())
    }

    /// Delete all chunks for a given file path.
    pub async fn delete_by_file(&self, file: &Path) -> Result<(), IndexError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to open table: {e}")))?;

        let escaped = file.display().to_string().replace('\'', "''");
        let predicate = format!("file = '{escaped}'");
        table
            .delete(&predicate)
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to delete: {e}")))?;

        debug!("deleted chunks for {}", file.display());
        Ok(())
    }

    /// Vector similarity search with optional SQL filter.
    pub async fn search(
        &self,
        vector: &[f32],
        top_k: usize,
        filter: Option<&str>,
    ) -> Result<Vec<SearchHit>, IndexError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to open table: {e}")))?;

        use lancedb::query::{ExecutableQuery, QueryBase};

        let mut query = table
            .vector_search(vector)
            .map_err(|e| IndexError::StoreError(format!("vector search failed: {e}")))?;
        query = query.limit(top_k);
        if let Some(f) = filter {
            query = query.only_if(f);
        }

        let batches: Vec<RecordBatch> = query
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("search execute failed: {e}")))?
            .try_collect()
            .await
            .map_err(|e| IndexError::StoreError(format!("search collect failed: {e}")))?;

        let mut hits = Vec::new();
        for batch in &batches {
            let ids = batch
                .column_by_name("id")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let files = batch
                .column_by_name("file")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let start_lines = batch
                .column_by_name("start_line")
                .and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let end_lines = batch
                .column_by_name("end_line")
                .and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let symbols = batch
                .column_by_name("symbol")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let kinds = batch
                .column_by_name("symbol_kind")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let languages = batch
                .column_by_name("language")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let contents = batch
                .column_by_name("content")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let distances = batch
                .column_by_name("_distance")
                .and_then(|c| c.as_any().downcast_ref::<Float32Array>());

            let (
                Some(ids),
                Some(files),
                Some(start_lines),
                Some(end_lines),
                Some(symbols),
                Some(kinds),
                Some(languages),
                Some(contents),
            ) = (
                ids,
                files,
                start_lines,
                end_lines,
                symbols,
                kinds,
                languages,
                contents,
            )
            else {
                continue;
            };

            for i in 0..batch.num_rows() {
                hits.push(SearchHit {
                    id: ids.value(i).to_string(),
                    file: files.value(i).to_string(),
                    start_line: start_lines.value(i),
                    end_line: end_lines.value(i),
                    symbol: symbols.value(i).to_string(),
                    symbol_kind: kinds.value(i).to_string(),
                    language: languages.value(i).to_string(),
                    content: contents.value(i).to_string(),
                    distance: distances.map(|d| d.value(i)).unwrap_or(0.0),
                });
            }
        }

        Ok(hits)
    }

    /// Count total rows in the table.
    pub async fn count(&self) -> Result<usize, IndexError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| IndexError::StoreError(format!("failed to open table: {e}")))?;

        table
            .count_rows(None)
            .await
            .map_err(|e| IndexError::StoreError(format!("count failed: {e}")))
    }

    /// Drop and recreate the table.
    pub async fn reset(&self) -> Result<(), IndexError> {
        // Drop the table if it exists (ignore errors).
        let _ = self.db.drop_table(TABLE_NAME, &[]).await;
        self.create_table().await?;
        debug!("reset table '{TABLE_NAME}'");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_stored_chunk(id: &str, file: &str, content: &str, vector: Vec<f32>) -> StoredChunk {
        StoredChunk {
            id: id.to_string(),
            file: file.to_string(),
            start_line: 0,
            end_line: 5,
            symbol: "test_fn".to_string(),
            symbol_kind: "Function".to_string(),
            language: "Rust".to_string(),
            content: content.to_string(),
            vector,
            updated_at: "2026-03-10T00:00:00Z".to_string(),
        }
    }

    fn random_vector(dim: usize, seed: u64) -> Vec<f32> {
        let mut state = seed;
        (0..dim)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                (state as f32 / u64::MAX as f32) * 2.0 - 1.0
            })
            .collect()
    }

    #[tokio::test]
    async fn test_open_creates_table() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();
        let count = store.count().await.unwrap();
        assert_eq!(count, 0);
    }

    #[tokio::test]
    async fn test_insert_and_count() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();

        let chunks = vec![
            make_stored_chunk("id1", "/tmp/a.rs", "fn a() {}", random_vector(128, 1)),
            make_stored_chunk("id2", "/tmp/b.rs", "fn b() {}", random_vector(128, 2)),
        ];
        store.insert(&chunks).await.unwrap();

        let count = store.count().await.unwrap();
        assert_eq!(count, 2);
    }

    #[tokio::test]
    async fn test_search_returns_results() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();

        let target_vec = random_vector(128, 42);
        let chunks = vec![
            make_stored_chunk("id1", "/tmp/a.rs", "fn target() {}", target_vec.clone()),
            make_stored_chunk("id2", "/tmp/b.rs", "fn other() {}", random_vector(128, 99)),
        ];
        store.insert(&chunks).await.unwrap();

        let results = store.search(&target_vec, 1, None).await.unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].file, "/tmp/a.rs");
        assert_eq!(results[0].content, "fn target() {}");
    }

    #[tokio::test]
    async fn test_search_with_filter() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();

        let query_vec = random_vector(128, 42);
        let chunks = vec![
            make_stored_chunk("id1", "/tmp/a.rs", "fn rust_fn() {}", query_vec.clone()),
            make_stored_chunk(
                "id2",
                "/tmp/b.py",
                "def py_fn(): pass",
                random_vector(128, 2),
            ),
        ];
        // Set different languages
        let mut chunks = chunks;
        chunks[1].language = "Python".to_string();
        store.insert(&chunks).await.unwrap();

        let results = store
            .search(&query_vec, 10, Some("language = 'Rust'"))
            .await
            .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].language, "Rust");
    }

    #[tokio::test]
    async fn test_delete_by_file() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();

        let chunks = vec![
            make_stored_chunk("id1", "/tmp/a.rs", "fn a() {}", random_vector(128, 1)),
            make_stored_chunk("id2", "/tmp/a.rs", "fn b() {}", random_vector(128, 2)),
            make_stored_chunk("id3", "/tmp/b.rs", "fn c() {}", random_vector(128, 3)),
        ];
        store.insert(&chunks).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 3);

        store
            .delete_by_file(std::path::Path::new("/tmp/a.rs"))
            .await
            .unwrap();
        assert_eq!(store.count().await.unwrap(), 1);
    }

    #[tokio::test]
    async fn test_reset_clears_all() {
        let dir = tempfile::tempdir().unwrap();
        let store = VectorStore::open(dir.path(), 128).await.unwrap();

        let chunks = vec![make_stored_chunk(
            "id1",
            "/tmp/a.rs",
            "fn a() {}",
            random_vector(128, 1),
        )];
        store.insert(&chunks).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 1);

        store.reset().await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }
}
