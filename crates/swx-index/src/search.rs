use std::path::PathBuf;

/// A search result from semantic or keyword search.
#[derive(Debug, Clone)]
pub struct SearchResult {
    pub file: PathBuf,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub symbol_name: Option<String>,
    pub score: f32,
    pub search_type: SearchType,
}

/// How the result was found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchType {
    Semantic,
    Keyword,
}

/// Search engine with semantic + keyword fallback.
pub struct SearchEngine;
