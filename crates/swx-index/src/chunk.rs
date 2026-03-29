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
    bpe: tiktoken_rs::CoreBPE,
}

impl Chunker {
    pub fn new(max_tokens: usize) -> Self {
        Self {
            max_tokens,
            bpe: tiktoken_rs::cl100k_base().expect("failed to load cl100k_base tokenizer"),
        }
    }

    /// Count tokens in a text string.
    fn count_tokens(&self, text: &str) -> usize {
        self.bpe.encode_with_special_tokens(text).len()
    }

    /// Chunk a file using symbol boundaries from CodeIntel.
    /// Falls back to line-based splitting if no symbols found.
    pub fn chunk_file(&self, path: &Path, symbols: &[Symbol], source: &str) -> Vec<CodeChunk> {
        let lines: Vec<&str> = source.lines().collect();
        let language = Language::from_extension(path).unwrap_or(Language::Rust);

        // Filter to top-level symbols only (parent == None), sorted by start line.
        let mut top_level: Vec<&Symbol> = symbols.iter().filter(|s| s.parent.is_none()).collect();
        top_level.sort_by_key(|s| s.range.start_line);

        if top_level.is_empty() {
            // No symbols — split entire file at line boundaries.
            return self.split_lines_into_chunks(
                path,
                &lines,
                0,
                lines.len().saturating_sub(1),
                None,
                None,
                language,
            );
        }

        let mut chunks = Vec::new();

        for (i, sym) in top_level.iter().enumerate() {
            // Determine chunk start: either after previous symbol or file start.
            let chunk_start = if i == 0 {
                0
            } else {
                top_level[i - 1].range.end_line + 1
            };
            let chunk_end = sym.range.end_line;

            // Clamp to file bounds.
            let start = chunk_start.min(lines.len().saturating_sub(1));
            let end = chunk_end.min(lines.len().saturating_sub(1));

            let content = Self::extract_lines(&lines, start, end);
            let tokens = self.count_tokens(&content);

            if tokens <= self.max_tokens {
                chunks.push(CodeChunk {
                    file: path.to_path_buf(),
                    start_line: start,
                    end_line: end,
                    content,
                    symbol_name: Some(sym.name.clone()),
                    symbol_kind: Some(sym.kind),
                    language,
                    token_count: tokens,
                });
            } else {
                // Try splitting at inner symbol (method) boundaries first.
                let inner: Vec<&Symbol> = symbols
                    .iter()
                    .filter(|s| {
                        s.parent.as_deref() == Some(&sym.name)
                            && s.range.start_line >= start
                            && s.range.end_line <= end
                    })
                    .collect();

                if inner.len() > 1 {
                    chunks.extend(
                        self.split_at_inner_symbols(
                            path, &lines, start, end, &inner, sym, language,
                        ),
                    );
                } else {
                    // No inner symbols — fall back to line-based splitting.
                    chunks.extend(self.split_lines_into_chunks(
                        path,
                        &lines,
                        start,
                        end,
                        Some(sym.name.clone()),
                        Some(sym.kind),
                        language,
                    ));
                }
            }
        }

        // Handle trailing code after the last symbol.
        if let Some(last) = top_level.last() {
            let trailing_start = last.range.end_line + 1;
            if trailing_start < lines.len() {
                let trailing_end = lines.len() - 1;
                let content = Self::extract_lines(&lines, trailing_start, trailing_end);
                let trimmed = content.trim();
                if !trimmed.is_empty() {
                    let tokens = self.count_tokens(&content);
                    chunks.push(CodeChunk {
                        file: path.to_path_buf(),
                        start_line: trailing_start,
                        end_line: trailing_end,
                        content,
                        symbol_name: None,
                        symbol_kind: None,
                        language,
                        token_count: tokens,
                    });
                }
            }
        }

        chunks
    }

    /// Split an oversized symbol at inner symbol boundaries.
    #[allow(clippy::too_many_arguments)]
    fn split_at_inner_symbols(
        &self,
        path: &Path,
        lines: &[&str],
        region_start: usize,
        region_end: usize,
        inner: &[&Symbol],
        parent: &Symbol,
        language: Language,
    ) -> Vec<CodeChunk> {
        let mut sorted = inner.to_vec();
        sorted.sort_by_key(|s| s.range.start_line);

        let mut chunks = Vec::new();
        let mut current_start = region_start;

        for sym in &sorted {
            let sym_end = sym.range.end_line.min(region_end);
            let content = Self::extract_lines(lines, current_start, sym_end);
            let tokens = self.count_tokens(&content);

            if tokens <= self.max_tokens {
                chunks.push(CodeChunk {
                    file: path.to_path_buf(),
                    start_line: current_start,
                    end_line: sym_end,
                    content,
                    symbol_name: Some(sym.name.clone()),
                    symbol_kind: Some(sym.kind),
                    language,
                    token_count: tokens,
                });
                current_start = sym_end + 1;
            } else {
                // Even a single method is too big — line split it.
                chunks.extend(self.split_lines_into_chunks(
                    path,
                    lines,
                    current_start,
                    sym_end,
                    Some(sym.name.clone()),
                    Some(sym.kind),
                    language,
                ));
                current_start = sym_end + 1;
            }
        }

        // Handle remainder after last inner symbol.
        if current_start <= region_end {
            let content = Self::extract_lines(lines, current_start, region_end);
            let trimmed = content.trim();
            if !trimmed.is_empty() {
                let tokens = self.count_tokens(&content);
                chunks.push(CodeChunk {
                    file: path.to_path_buf(),
                    start_line: current_start,
                    end_line: region_end,
                    content,
                    symbol_name: Some(parent.name.clone()),
                    symbol_kind: Some(parent.kind),
                    language,
                    token_count: tokens,
                });
            }
        }

        chunks
    }

    /// Split a line range into chunks of at most `max_tokens`.
    #[allow(clippy::too_many_arguments)]
    fn split_lines_into_chunks(
        &self,
        path: &Path,
        lines: &[&str],
        start: usize,
        end: usize,
        symbol_name: Option<String>,
        symbol_kind: Option<SymbolKind>,
        language: Language,
    ) -> Vec<CodeChunk> {
        let mut chunks = Vec::new();
        let mut current_start = start;

        while current_start <= end {
            // Binary search for the largest range that fits.
            let mut best_end = current_start;
            for line_idx in current_start..=end {
                let content = Self::extract_lines(lines, current_start, line_idx);
                if self.count_tokens(&content) > self.max_tokens && line_idx > current_start {
                    break;
                }
                best_end = line_idx;
            }

            let content = Self::extract_lines(lines, current_start, best_end);
            let tokens = self.count_tokens(&content);
            if !content.trim().is_empty() {
                chunks.push(CodeChunk {
                    file: path.to_path_buf(),
                    start_line: current_start,
                    end_line: best_end,
                    content,
                    symbol_name: symbol_name.clone(),
                    symbol_kind,
                    language,
                    token_count: tokens,
                });
            }

            current_start = best_end + 1;
        }

        chunks
    }

    /// Extract lines [start..=end] and join with newlines.
    fn extract_lines(lines: &[&str], start: usize, end: usize) -> String {
        let start = start.min(lines.len());
        let end = (end + 1).min(lines.len());
        lines[start..end].join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_intel::{Language, Range, SymbolKind};

    fn make_symbol(
        name: &str,
        kind: SymbolKind,
        start: usize,
        end: usize,
        parent: Option<&str>,
    ) -> Symbol {
        Symbol {
            name: name.to_string(),
            kind,
            file: PathBuf::from("test.rs"),
            range: Range {
                start_line: start,
                start_col: 0,
                end_line: end,
                end_col: 0,
            },
            parent: parent.map(|s| s.to_string()),
            language: Language::Rust,
        }
    }

    #[test]
    fn test_single_function_within_limit() {
        let source = "fn hello() {\n    println!(\"hello\");\n}\n";
        let symbols = vec![make_symbol("hello", SymbolKind::Function, 0, 2, None)];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, source);

        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].symbol_name.as_deref(), Some("hello"));
        assert_eq!(chunks[0].start_line, 0);
        assert_eq!(chunks[0].end_line, 2);
        assert!(chunks[0].content.contains("fn hello()"));
    }

    #[test]
    fn test_multiple_functions() {
        let source = "fn a() {}\n\nfn b() {}\n\nfn c() {}\n";
        let symbols = vec![
            make_symbol("a", SymbolKind::Function, 0, 0, None),
            make_symbol("b", SymbolKind::Function, 2, 2, None),
            make_symbol("c", SymbolKind::Function, 4, 4, None),
        ];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, source);

        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0].symbol_name.as_deref(), Some("a"));
        assert_eq!(chunks[1].symbol_name.as_deref(), Some("b"));
        assert_eq!(chunks[2].symbol_name.as_deref(), Some("c"));
    }

    #[test]
    fn test_imports_attached_to_next_symbol() {
        // Lines 0-1: imports, Line 2: blank, Lines 3-5: function
        let source = "use std::io;\nuse std::path;\n\nfn main() {\n    println!(\"hi\");\n}\n";
        let symbols = vec![make_symbol("main", SymbolKind::Function, 3, 5, None)];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, source);

        assert_eq!(chunks.len(), 1);
        // The imports should be included in the chunk
        assert!(chunks[0].content.contains("use std::io"));
        assert!(chunks[0].content.contains("fn main()"));
        assert_eq!(chunks[0].start_line, 0);
    }

    #[test]
    fn test_nested_methods_in_parent_chunk() {
        let source = "impl Foo {\n    fn bar() {}\n    fn baz() {}\n}\n";
        let symbols = vec![
            make_symbol("Foo", SymbolKind::Impl, 0, 3, None),
            make_symbol("bar", SymbolKind::Method, 1, 1, Some("Foo")),
            make_symbol("baz", SymbolKind::Method, 2, 2, Some("Foo")),
        ];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, source);

        // Only the top-level impl should produce a chunk (methods are nested)
        assert_eq!(chunks.len(), 1);
        assert_eq!(chunks[0].symbol_name.as_deref(), Some("Foo"));
        assert!(chunks[0].content.contains("fn bar()"));
        assert!(chunks[0].content.contains("fn baz()"));
    }

    #[test]
    fn test_file_with_no_symbols() {
        let source = "# Configuration\nkey = value\nanother = thing\n";
        let symbols: Vec<Symbol> = vec![];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("config.toml"), &symbols, source);

        assert_eq!(chunks.len(), 1);
        assert!(chunks[0].symbol_name.is_none());
        assert!(chunks[0].content.contains("key = value"));
    }

    #[test]
    fn test_oversized_impl_splits_at_methods() {
        // Create an impl block that would exceed a very low token limit
        let mut lines = vec!["impl BigStruct {".to_string()];
        for i in 0..10 {
            lines.push(format!("    fn method_{i}() {{ let x = {i}; }}"));
        }
        lines.push("}".to_string());
        let source = lines.join("\n");

        let mut symbols = vec![make_symbol("BigStruct", SymbolKind::Impl, 0, 11, None)];
        for i in 0..10 {
            symbols.push(make_symbol(
                &format!("method_{i}"),
                SymbolKind::Method,
                i + 1,
                i + 1,
                Some("BigStruct"),
            ));
        }

        // Very low limit to force splitting
        let chunker = Chunker::new(20);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, &source);

        // Should have more than 1 chunk since the impl was too large
        assert!(
            chunks.len() > 1,
            "expected multiple chunks, got {}",
            chunks.len()
        );
        // Each chunk should be from the same file
        for chunk in &chunks {
            assert_eq!(chunk.file, PathBuf::from("test.rs"));
        }
    }

    #[test]
    fn test_oversized_single_function_splits_at_lines() {
        // A huge function with no inner symbols
        let mut lines = vec!["fn huge() {".to_string()];
        for i in 0..50 {
            lines.push(format!("    let x{i} = {i};"));
        }
        lines.push("}".to_string());
        let source = lines.join("\n");

        let symbols = vec![make_symbol("huge", SymbolKind::Function, 0, 51, None)];

        let chunker = Chunker::new(20);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, &source);

        assert!(
            chunks.len() > 1,
            "expected line-based split, got {} chunks",
            chunks.len()
        );
    }

    #[test]
    fn test_trailing_code_after_last_symbol() {
        let source = "fn first() {}\n\n// trailing comment\n// more trailing\n";
        let symbols = vec![make_symbol("first", SymbolKind::Function, 0, 0, None)];
        let chunker = Chunker::new(512);
        let chunks = chunker.chunk_file(Path::new("test.rs"), &symbols, source);

        // Trailing code should form its own chunk or be attached
        // Either 1 chunk (attached) or 2 chunks is acceptable.
        assert!(!chunks.is_empty());
        // All source should be covered
        let all_content: String = chunks
            .iter()
            .map(|c| c.content.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(all_content.contains("fn first()"));
        assert!(all_content.contains("trailing comment"));
    }
}
