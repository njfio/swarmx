use std::path::PathBuf;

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

/// LanceDB-backed vector store.
pub struct VectorStore;
