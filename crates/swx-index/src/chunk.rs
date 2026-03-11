use std::path::{Path, PathBuf};
use swx_intel::{Language, Symbol, SymbolKind};

/// A chunk of source code, ready for embedding.
#[derive(Debug, Clone)]
pub struct CodeChunk {
    pub file: PathBuf,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub symbol_name: Option<String>,
    pub symbol_kind: Option<SymbolKind>,
    pub language: Language,
    pub token_count: usize,
}

/// Tree-sitter-aware code chunker.
pub struct Chunker {
    max_tokens: usize,
}

impl Chunker {
    pub fn new(max_tokens: usize) -> Self {
        Self { max_tokens }
    }

    pub fn chunk_file(
        &self,
        _path: &Path,
        _symbols: &[Symbol],
        _source: &str,
    ) -> Vec<CodeChunk> {
        todo!()
    }
}
