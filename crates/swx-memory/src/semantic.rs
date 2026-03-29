use std::path::Path;
use std::sync::Arc;

use arrow_array::types::Float32Type;
use arrow_array::{
    FixedSizeListArray, Float32Array, RecordBatch, RecordBatchIterator, StringArray, UInt32Array,
};
use arrow_schema::{DataType, Field, Schema};
use futures::TryStreamExt;
use tracing::debug;

use crate::MemoryError;

/// A generalized pattern extracted from multiple episodes.
#[derive(Debug, Clone)]
pub struct SemanticPattern {
    pub id: String,
    pub pattern_name: String,
    pub description: String,
    pub rule: String,
    pub confidence: f32,
    pub observation_count: u32,
    pub source_episodes: Vec<String>,
    pub projects: Vec<String>,
    pub vector: Vec<f32>,
    pub created_at: String,
    pub last_confirmed: String,
}

/// A search hit from semantic memory.
#[derive(Debug, Clone)]
pub struct PatternHit {
    pub pattern: SemanticPattern,
    pub score: f32,
}

const TABLE_NAME: &str = "semantic_patterns";

/// LanceDB-backed semantic memory store.
pub struct SemanticStore {
    db: lancedb::Connection,
    dimensions: usize,
}

impl SemanticStore {
    /// Open (or create) the LanceDB semantic_patterns table.
    pub async fn open(db_path: &Path, dimensions: usize) -> Result<Self, MemoryError> {
        let path_str = db_path
            .to_str()
            .ok_or_else(|| MemoryError::StoreError("non-UTF8 database path".into()))?;
        let db = lancedb::connect(path_str)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open LanceDB: {e}")))?;

        let store = Self { db, dimensions };

        let tables = store
            .db
            .table_names()
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to list tables: {e}")))?;

        if !tables.contains(&TABLE_NAME.to_string()) {
            store.create_table().await?;
        }

        Ok(store)
    }

    fn schema(&self) -> Arc<Schema> {
        Arc::new(Schema::new(vec![
            Field::new("id", DataType::Utf8, false),
            Field::new("pattern_name", DataType::Utf8, false),
            Field::new("description", DataType::Utf8, false),
            Field::new("rule", DataType::Utf8, false),
            Field::new("confidence", DataType::Float32, false),
            Field::new("observation_count", DataType::UInt32, false),
            Field::new("source_episodes", DataType::Utf8, false), // JSON array
            Field::new("projects", DataType::Utf8, false),        // JSON array
            Field::new(
                "vector",
                DataType::FixedSizeList(
                    Arc::new(Field::new("item", DataType::Float32, true)),
                    self.dimensions as i32,
                ),
                false,
            ),
            Field::new("created_at", DataType::Utf8, false),
            Field::new("last_confirmed", DataType::Utf8, false),
        ]))
    }

    async fn create_table(&self) -> Result<(), MemoryError> {
        self.db
            .create_empty_table(TABLE_NAME, self.schema())
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to create table: {e}")))?;
        debug!("created LanceDB table '{TABLE_NAME}'");
        Ok(())
    }

    fn pattern_to_batch(&self, pattern: &SemanticPattern) -> Result<RecordBatch, MemoryError> {
        let dim = self.dimensions as i32;
        let episodes_json = serde_json::to_string(&pattern.source_episodes)
            .map_err(|e| MemoryError::StoreError(format!("serialize error: {e}")))?;
        let projects_json = serde_json::to_string(&pattern.projects)
            .map_err(|e| MemoryError::StoreError(format!("serialize error: {e}")))?;

        let vectors = FixedSizeListArray::from_iter_primitive::<Float32Type, _, _>(
            std::iter::once(Some(pattern.vector.iter().map(|v| Some(*v)))),
            dim,
        );

        RecordBatch::try_new(
            self.schema(),
            vec![
                Arc::new(StringArray::from(vec![pattern.id.as_str()])),
                Arc::new(StringArray::from(vec![pattern.pattern_name.as_str()])),
                Arc::new(StringArray::from(vec![pattern.description.as_str()])),
                Arc::new(StringArray::from(vec![pattern.rule.as_str()])),
                Arc::new(Float32Array::from(vec![pattern.confidence])),
                Arc::new(UInt32Array::from(vec![pattern.observation_count])),
                Arc::new(StringArray::from(vec![episodes_json.as_str()])),
                Arc::new(StringArray::from(vec![projects_json.as_str()])),
                Arc::new(vectors),
                Arc::new(StringArray::from(vec![pattern.created_at.as_str()])),
                Arc::new(StringArray::from(vec![pattern.last_confirmed.as_str()])),
            ],
        )
        .map_err(|e| MemoryError::StoreError(format!("failed to create RecordBatch: {e}")))
    }

    /// Insert a new semantic pattern.
    pub async fn store(&self, pattern: &SemanticPattern) -> Result<(), MemoryError> {
        let batch = self.pattern_to_batch(pattern)?;
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        table
            .add(RecordBatchIterator::new(vec![Ok(batch)], self.schema()))
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to add pattern: {e}")))?;

        debug!("stored pattern {}", pattern.id);
        Ok(())
    }

    /// Update an existing pattern by deleting and re-inserting.
    pub async fn update(&self, pattern: &SemanticPattern) -> Result<(), MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        let escaped_id = pattern.id.replace('\'', "''");
        table
            .delete(&format!("id = '{escaped_id}'"))
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to delete old pattern: {e}")))?;

        self.store(pattern).await
    }

    /// Get a pattern by ID.
    pub async fn get(&self, id: &str) -> Result<Option<SemanticPattern>, MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        use lancedb::query::{ExecutableQuery, QueryBase};

        let escaped_id = id.replace('\'', "''");
        let batches: Vec<RecordBatch> = table
            .query()
            .only_if(format!("id = '{escaped_id}'"))
            .limit(1)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("get query failed: {e}")))?
            .try_collect()
            .await
            .map_err(|e| MemoryError::StoreError(format!("get collect failed: {e}")))?;

        for batch in &batches {
            if batch.num_rows() == 0 {
                continue;
            }
            let ids = batch
                .column_by_name("id")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let names = batch
                .column_by_name("pattern_name")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let descs = batch
                .column_by_name("description")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let rules = batch
                .column_by_name("rule")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confs = batch
                .column_by_name("confidence")
                .and_then(|c| c.as_any().downcast_ref::<Float32Array>());
            let counts = batch
                .column_by_name("observation_count")
                .and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let episodes_col = batch
                .column_by_name("source_episodes")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let projects_col = batch
                .column_by_name("projects")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let created = batch
                .column_by_name("created_at")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confirmed = batch
                .column_by_name("last_confirmed")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());

            let (
                Some(ids),
                Some(names),
                Some(descs),
                Some(rules),
                Some(confs),
                Some(counts),
                Some(episodes_col),
                Some(projects_col),
                Some(created),
                Some(confirmed),
            ) = (
                ids,
                names,
                descs,
                rules,
                confs,
                counts,
                episodes_col,
                projects_col,
                created,
                confirmed,
            )
            else {
                continue;
            };

            let source_episodes: Vec<String> =
                serde_json::from_str(episodes_col.value(0)).unwrap_or_default();
            let projects: Vec<String> =
                serde_json::from_str(projects_col.value(0)).unwrap_or_default();

            return Ok(Some(SemanticPattern {
                id: ids.value(0).to_string(),
                pattern_name: names.value(0).to_string(),
                description: descs.value(0).to_string(),
                rule: rules.value(0).to_string(),
                confidence: confs.value(0),
                observation_count: counts.value(0),
                source_episodes,
                projects,
                vector: Vec::new(), // Don't return full vector by default
                created_at: created.value(0).to_string(),
                last_confirmed: confirmed.value(0).to_string(),
            }));
        }

        Ok(None)
    }

    /// Vector similarity search for patterns.
    pub async fn search(
        &self,
        vector: &[f32],
        top_k: usize,
        project_filter: Option<&str>,
    ) -> Result<Vec<PatternHit>, MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        use lancedb::query::{ExecutableQuery, QueryBase};

        let mut query = table
            .vector_search(vector)
            .map_err(|e| MemoryError::StoreError(format!("vector search failed: {e}")))?;
        query = query.limit(top_k);
        if let Some(f) = project_filter {
            query = query.only_if(f);
        }

        let batches: Vec<RecordBatch> = query
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("search execute failed: {e}")))?
            .try_collect()
            .await
            .map_err(|e| MemoryError::StoreError(format!("search collect failed: {e}")))?;

        let mut hits = Vec::new();
        for batch in &batches {
            let ids = batch
                .column_by_name("id")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let names = batch
                .column_by_name("pattern_name")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let descs = batch
                .column_by_name("description")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let rules = batch
                .column_by_name("rule")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confs = batch
                .column_by_name("confidence")
                .and_then(|c| c.as_any().downcast_ref::<Float32Array>());
            let counts = batch
                .column_by_name("observation_count")
                .and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let episodes_col = batch
                .column_by_name("source_episodes")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let projects_col = batch
                .column_by_name("projects")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let created = batch
                .column_by_name("created_at")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confirmed = batch
                .column_by_name("last_confirmed")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let distances = batch
                .column_by_name("_distance")
                .and_then(|c| c.as_any().downcast_ref::<Float32Array>());

            let (
                Some(ids),
                Some(names),
                Some(descs),
                Some(rules),
                Some(confs),
                Some(counts),
                Some(episodes_col),
                Some(projects_col),
                Some(created),
                Some(confirmed),
            ) = (
                ids,
                names,
                descs,
                rules,
                confs,
                counts,
                episodes_col,
                projects_col,
                created,
                confirmed,
            )
            else {
                continue;
            };

            for i in 0..batch.num_rows() {
                let source_episodes: Vec<String> =
                    serde_json::from_str(episodes_col.value(i)).unwrap_or_default();
                let projects: Vec<String> =
                    serde_json::from_str(projects_col.value(i)).unwrap_or_default();
                let distance = distances.map(|d| d.value(i)).unwrap_or(0.0);

                hits.push(PatternHit {
                    pattern: SemanticPattern {
                        id: ids.value(i).to_string(),
                        pattern_name: names.value(i).to_string(),
                        description: descs.value(i).to_string(),
                        rule: rules.value(i).to_string(),
                        confidence: confs.value(i),
                        observation_count: counts.value(i),
                        source_episodes,
                        projects,
                        vector: Vec::new(), // Don't return full vector in search results
                        created_at: created.value(i).to_string(),
                        last_confirmed: confirmed.value(i).to_string(),
                    },
                    score: 1.0 / (1.0 + distance),
                });
            }
        }

        Ok(hits)
    }

    /// Count total patterns.
    pub async fn count(&self) -> Result<usize, MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;
        table
            .count_rows(None)
            .await
            .map_err(|e| MemoryError::StoreError(format!("count failed: {e}")))
    }

    /// Delete a pattern by ID.
    pub async fn delete(&self, id: &str) -> Result<(), MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;
        let escaped_id = id.replace('\'', "''");
        table
            .delete(&format!("id = '{escaped_id}'"))
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to delete pattern: {e}")))?;
        Ok(())
    }

    /// Retrieve all patterns including their vectors.
    pub async fn all_patterns(&self) -> Result<Vec<SemanticPattern>, MemoryError> {
        let table = self
            .db
            .open_table(TABLE_NAME)
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("failed to open table: {e}")))?;

        use lancedb::query::ExecutableQuery;

        let batches: Vec<RecordBatch> = table
            .query()
            .execute()
            .await
            .map_err(|e| MemoryError::StoreError(format!("query failed: {e}")))?
            .try_collect()
            .await
            .map_err(|e| MemoryError::StoreError(format!("collect failed: {e}")))?;

        let mut patterns = Vec::new();
        for batch in &batches {
            let ids = batch
                .column_by_name("id")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let names = batch
                .column_by_name("pattern_name")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let descs = batch
                .column_by_name("description")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let rules = batch
                .column_by_name("rule")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confs = batch
                .column_by_name("confidence")
                .and_then(|c| c.as_any().downcast_ref::<Float32Array>());
            let counts = batch
                .column_by_name("observation_count")
                .and_then(|c| c.as_any().downcast_ref::<UInt32Array>());
            let episodes_col = batch
                .column_by_name("source_episodes")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let projects_col = batch
                .column_by_name("projects")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let vectors_col = batch
                .column_by_name("vector")
                .and_then(|c| c.as_any().downcast_ref::<FixedSizeListArray>());
            let created = batch
                .column_by_name("created_at")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());
            let confirmed = batch
                .column_by_name("last_confirmed")
                .and_then(|c| c.as_any().downcast_ref::<StringArray>());

            let (
                Some(ids),
                Some(names),
                Some(descs),
                Some(rules),
                Some(confs),
                Some(counts),
                Some(episodes_col),
                Some(projects_col),
                Some(vectors_col),
                Some(created),
                Some(confirmed),
            ) = (
                ids,
                names,
                descs,
                rules,
                confs,
                counts,
                episodes_col,
                projects_col,
                vectors_col,
                created,
                confirmed,
            )
            else {
                continue;
            };

            for i in 0..batch.num_rows() {
                let source_episodes: Vec<String> =
                    serde_json::from_str(episodes_col.value(i)).unwrap_or_default();
                let projects: Vec<String> =
                    serde_json::from_str(projects_col.value(i)).unwrap_or_default();

                // Extract vector from FixedSizeListArray
                let vector_array = vectors_col.value(i);
                let float_array = vector_array
                    .as_any()
                    .downcast_ref::<Float32Array>()
                    .map(|a| a.values().to_vec())
                    .unwrap_or_default();

                patterns.push(SemanticPattern {
                    id: ids.value(i).to_string(),
                    pattern_name: names.value(i).to_string(),
                    description: descs.value(i).to_string(),
                    rule: rules.value(i).to_string(),
                    confidence: confs.value(i),
                    observation_count: counts.value(i),
                    source_episodes,
                    projects,
                    vector: float_array,
                    created_at: created.value(i).to_string(),
                    last_confirmed: confirmed.value(i).to_string(),
                });
            }
        }

        Ok(patterns)
    }

    /// Drop and recreate the table.
    pub async fn reset(&self) -> Result<(), MemoryError> {
        let _ = self.db.drop_table(TABLE_NAME, &[]).await;
        self.create_table().await?;
        debug!("reset table '{TABLE_NAME}'");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn make_pattern(id: &str, name: &str, vector: Vec<f32>) -> SemanticPattern {
        SemanticPattern {
            id: id.to_string(),
            pattern_name: name.to_string(),
            description: format!("Description for {name}"),
            rule: format!("Always {name}"),
            confidence: 0.8,
            observation_count: 3,
            source_episodes: vec!["ep-1".to_string(), "ep-2".to_string()],
            projects: vec!["proj-1".to_string()],
            vector,
            created_at: "2026-03-10T00:00:00Z".to_string(),
            last_confirmed: "2026-03-10T00:00:00Z".to_string(),
        }
    }

    #[tokio::test]
    async fn test_open_creates_table() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }

    #[tokio::test]
    async fn test_store_and_count() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let p = make_pattern("p1", "check types", random_vector(128, 1));
        store.store(&p).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 1);
    }

    #[tokio::test]
    async fn test_search_returns_results() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let vec1 = random_vector(128, 42);
        let p1 = make_pattern("p1", "target pattern", vec1.clone());
        let p2 = make_pattern("p2", "other pattern", random_vector(128, 99));
        store.store(&p1).await.unwrap();
        store.store(&p2).await.unwrap();

        let hits = store.search(&vec1, 1, None).await.unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].pattern.id, "p1");
        assert!(hits[0].score > 0.0);
    }

    #[tokio::test]
    async fn test_update_replaces_pattern() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let vec1 = random_vector(128, 1);
        let mut p = make_pattern("p1", "original", vec1.clone());
        store.store(&p).await.unwrap();

        p.pattern_name = "updated".to_string();
        p.observation_count = 5;
        store.update(&p).await.unwrap();

        assert_eq!(store.count().await.unwrap(), 1);
        let hits = store.search(&vec1, 1, None).await.unwrap();
        assert_eq!(hits[0].pattern.pattern_name, "updated");
        assert_eq!(hits[0].pattern.observation_count, 5);
    }

    #[tokio::test]
    async fn test_delete_pattern() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let p = make_pattern("p1", "check types", random_vector(128, 1));
        store.store(&p).await.unwrap();
        assert_eq!(store.count().await.unwrap(), 1);

        store.delete("p1").await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }

    #[tokio::test]
    async fn test_all_patterns_returns_with_vectors() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        let vec1 = random_vector(128, 42);
        let vec2 = random_vector(128, 99);
        let p1 = make_pattern("p1", "pattern one", vec1.clone());
        let p2 = make_pattern("p2", "pattern two", vec2.clone());
        store.store(&p1).await.unwrap();
        store.store(&p2).await.unwrap();

        let all = store.all_patterns().await.unwrap();
        assert_eq!(all.len(), 2);

        for p in &all {
            assert!(!p.vector.is_empty(), "vector should not be empty");
            assert_eq!(p.vector.len(), 128, "vector should have correct dimensions");
        }
    }

    #[tokio::test]
    async fn test_reset_clears_all() {
        let dir = tempfile::tempdir().unwrap();
        let store = SemanticStore::open(dir.path(), 128).await.unwrap();

        store
            .store(&make_pattern("p1", "test", random_vector(128, 1)))
            .await
            .unwrap();
        assert_eq!(store.count().await.unwrap(), 1);

        store.reset().await.unwrap();
        assert_eq!(store.count().await.unwrap(), 0);
    }
}
