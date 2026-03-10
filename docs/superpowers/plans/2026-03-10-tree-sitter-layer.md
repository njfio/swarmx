# Tree-sitter Layer (Plan 4A) Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provide file-level structural understanding of source code via tree-sitter AST parsing, exposed through a clean Rust API in the `swx-intel` crate.

**Architecture:** Layered crate with modules for parsing, symbol extraction, structural search, scope analysis, and file watching — composed behind a `CodeIntel` facade. Standalone library with no dependency on other swx crates.

**Tech Stack:** tree-sitter 0.25, tree-sitter-rust 0.23, tree-sitter-typescript 0.23, tree-sitter-python 0.25, notify 7, notify-debouncer-full 0.4, thiserror, tracing

**Spec:** `docs/superpowers/specs/2026-03-10-tree-sitter-layer-design.md`

---

## Chunk 1: Crate Scaffold + Language Support

### Task 1: Crate scaffold, error types, and Language enum

**Files:**
- Create: `crates/swx-intel/Cargo.toml`
- Create: `crates/swx-intel/src/lib.rs`
- Create: `crates/swx-intel/src/languages.rs`
- Modify: `Cargo.toml` (workspace members)

- [ ] **Step 1: Add swx-intel to workspace Cargo.toml**

Add `"crates/swx-intel"` to the workspace members list in the root `Cargo.toml`.

- [ ] **Step 2: Create crate Cargo.toml**

Create `crates/swx-intel/Cargo.toml`:

```toml
[package]
name = "swx-intel"
version = "0.1.0"
edition = "2021"

[dependencies]
tree-sitter = "0.25"
tree-sitter-rust = "0.23"
tree-sitter-typescript = "0.23"
tree-sitter-python = "0.25"
notify = "7"
notify-debouncer-full = "0.4"
thiserror = "2"
tracing = "0.1"

[dev-dependencies]
tempfile = "3"
```

- [ ] **Step 3: Create languages.rs with Language enum**

Create `crates/swx-intel/src/languages.rs`:

```rust
use std::path::Path;

/// Supported programming languages.
///
/// Tsx is separate from TypeScript because tree-sitter-typescript exports
/// two grammar constants: `LANGUAGE_TYPESCRIPT` and `LANGUAGE_TSX`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Language {
    Rust,
    TypeScript,
    Tsx,
    Python,
}

impl Language {
    /// Detect language from file extension. Returns None for unsupported extensions.
    pub fn from_extension(path: &Path) -> Option<Self> {
        match path.extension()?.to_str()? {
            "rs" => Some(Language::Rust),
            "ts" => Some(Language::TypeScript),
            "tsx" => Some(Language::Tsx),
            "py" => Some(Language::Python),
            _ => None,
        }
    }

    /// Returns true for TypeScript and Tsx variants.
    pub fn is_typescript_family(&self) -> bool {
        matches!(self, Language::TypeScript | Language::Tsx)
    }

    /// Get the tree-sitter language grammar for this language.
    pub fn grammar(&self) -> tree_sitter::Language {
        match self {
            Language::Rust => tree_sitter_rust::LANGUAGE.into(),
            Language::TypeScript => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            Language::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
            Language::Python => tree_sitter_python::LANGUAGE.into(),
        }
    }
}
```

- [ ] **Step 4: Create lib.rs with error types and module declarations**

Create `crates/swx-intel/src/lib.rs`:

```rust
pub mod languages;

use std::path::PathBuf;

pub use languages::Language;

/// Result type for swx-intel operations.
pub type IntelResult<T> = Result<T, IntelError>;

/// Errors that can occur during code intelligence operations.
#[derive(Debug, thiserror::Error)]
pub enum IntelError {
    #[error("unsupported language for file: {0}")]
    UnsupportedLanguage(PathBuf),

    #[error("file not found: {0}")]
    FileNotFound(PathBuf),

    #[error("file not parsed: {0}")]
    NotParsed(PathBuf),

    #[error("parse failed: {0}")]
    ParseFailed(String),

    #[error("invalid query pattern: {0}")]
    InvalidQuery(String),

    #[error("watcher error: {0}")]
    WatcherError(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
```

- [ ] **Step 5: Verify it compiles**

Run: `cargo build -p swx-intel`
Expected: Compiles successfully with no errors.

- [ ] **Step 6: Commit**

```bash
git add crates/swx-intel/ Cargo.toml Cargo.lock
git commit -m "feat(swx-intel): scaffold crate with Language enum and error types"
```

### Task 2: Parser module — parse files, grammar loading, ParsedFile cache

**Files:**
- Create: `crates/swx-intel/src/parser.rs`
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Write failing test for parser**

Add to the bottom of `crates/swx-intel/src/parser.rs` (create the file):

```rust
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use crate::languages::Language;
use crate::{IntelError, IntelResult};

/// A parsed file with its AST tree, source text, and language.
pub(crate) struct ParsedFile {
    pub tree: tree_sitter::Tree,
    pub source: String,
    pub language: Language,
}

/// File cache shared between Parser and FileWatcher.
pub(crate) type FileCache = Arc<RwLock<HashMap<PathBuf, ParsedFile>>>;

/// Manages tree-sitter parsers and the parsed file cache.
pub struct Parser {
    cache: FileCache,
}

impl Parser {
    /// Create a new Parser with an empty file cache.
    pub fn new() -> Self {
        Self {
            cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Get a clone of the file cache Arc (for sharing with the watcher).
    pub(crate) fn cache(&self) -> FileCache {
        Arc::clone(&self.cache)
    }

    /// Parse a file from disk. If the file was previously parsed, performs incremental reparse.
    pub fn parse_file(&self, path: &Path) -> IntelResult<()> {
        let abs_path = if path.is_absolute() {
            path.to_path_buf()
        } else {
            std::env::current_dir()?.join(path)
        };

        if !abs_path.exists() {
            return Err(IntelError::FileNotFound(abs_path));
        }

        let language = Language::from_extension(&abs_path)
            .ok_or_else(|| IntelError::UnsupportedLanguage(abs_path.clone()))?;

        let source = std::fs::read_to_string(&abs_path)?;
        self.parse_source(&abs_path, &source, language)
    }

    /// Parse source text directly (used by parse_file and the watcher).
    pub(crate) fn parse_source(
        &self,
        path: &Path,
        source: &str,
        language: Language,
    ) -> IntelResult<()> {
        let mut ts_parser = tree_sitter::Parser::new();
        ts_parser
            .set_language(&language.grammar())
            .map_err(|e| IntelError::ParseFailed(format!("failed to set language: {e}")))?;

        // Check for existing tree for incremental parsing
        let old_tree = {
            let cache = self.cache.read().unwrap();
            cache.get(path).map(|pf| pf.tree.clone())
        };

        let tree = ts_parser
            .parse(source, old_tree.as_ref())
            .ok_or_else(|| IntelError::ParseFailed(format!("tree-sitter returned None for {}", path.display())))?;

        let parsed = ParsedFile {
            tree,
            source: source.to_string(),
            language,
        };

        let mut cache = self.cache.write().unwrap();
        cache.insert(path.to_path_buf(), parsed);
        Ok(())
    }

    /// Check if a file has been parsed.
    pub fn is_parsed(&self, path: &Path) -> bool {
        let cache = self.cache.read().unwrap();
        cache.contains_key(path)
    }

    /// Get a read lock on the file cache.
    pub(crate) fn read_cache(&self) -> std::sync::RwLockReadGuard<'_, HashMap<PathBuf, ParsedFile>> {
        self.cache.read().unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn test_parse_rust_file() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        writeln!(f, "fn hello() {{ }}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();
        assert!(parser.is_parsed(f.path()));
    }

    #[test]
    fn test_parse_typescript_file() {
        let mut f = NamedTempFile::with_suffix(".ts").unwrap();
        writeln!(f, "function hello(): void {{ }}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();
        assert!(parser.is_parsed(f.path()));
    }

    #[test]
    fn test_parse_tsx_file() {
        let mut f = NamedTempFile::with_suffix(".tsx").unwrap();
        writeln!(f, "const App = () => <div>Hello</div>;").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();
        assert!(parser.is_parsed(f.path()));
    }

    #[test]
    fn test_parse_python_file() {
        let mut f = NamedTempFile::with_suffix(".py").unwrap();
        writeln!(f, "def hello():\n    pass").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();
        assert!(parser.is_parsed(f.path()));
    }

    #[test]
    fn test_parse_unsupported_extension() {
        let mut f = NamedTempFile::with_suffix(".txt").unwrap();
        writeln!(f, "hello").unwrap();
        let parser = Parser::new();
        let result = parser.parse_file(f.path());
        assert!(matches!(result, Err(IntelError::UnsupportedLanguage(_))));
    }

    #[test]
    fn test_parse_nonexistent_file() {
        let parser = Parser::new();
        let result = parser.parse_file(Path::new("/nonexistent/file.rs"));
        assert!(matches!(result, Err(IntelError::FileNotFound(_))));
    }

    #[test]
    fn test_incremental_reparse() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        writeln!(f, "fn hello() {{ }}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Overwrite with new content
        f.as_file_mut().set_len(0).unwrap();
        f.as_file_mut().seek(std::io::SeekFrom::Start(0)).unwrap();
        writeln!(f, "fn hello() {{ }}\nfn world() {{ }}").unwrap();
        parser.parse_file(f.path()).unwrap();
        assert!(parser.is_parsed(f.path()));
    }
}
```

- [ ] **Step 2: Add parser module to lib.rs**

Add to `crates/swx-intel/src/lib.rs`:

```rust
pub mod parser;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All 7 parser tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-intel/src/parser.rs crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add Parser module with file cache and incremental reparse"
```

---

## Chunk 2: Symbol Extraction — Rust, TypeScript, Python

### Task 3: Symbol types and Rust symbol extraction

**Files:**
- Create: `crates/swx-intel/src/symbols.rs`
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Create symbols.rs with types and Rust extractor**

Create `crates/swx-intel/src/symbols.rs`:

```rust
use std::path::{Path, PathBuf};

use crate::languages::Language;
use crate::parser::ParsedFile;

/// The kind of a source code symbol.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SymbolKind {
    Function,
    Struct,
    Enum,
    Trait,
    Impl,
    Module,
    Constant,
    TypeAlias,
    Import,
    Field,
    Method,
}

/// A byte/line range in a source file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Range {
    pub start_line: usize,
    pub start_col: usize,
    pub end_line: usize,
    pub end_col: usize,
}

impl Range {
    pub fn from_node(node: &tree_sitter::Node) -> Self {
        let start = node.start_position();
        let end = node.end_position();
        Self {
            start_line: start.row,
            start_col: start.column,
            end_line: end.row,
            end_col: end.column,
        }
    }
}

/// A symbol extracted from source code.
#[derive(Debug, Clone)]
pub struct Symbol {
    pub name: String,
    pub kind: SymbolKind,
    pub file: PathBuf,
    pub range: Range,
    pub parent: Option<String>,
    pub language: Language,
}

/// Extract symbols from a parsed file.
pub fn extract_symbols(parsed: &ParsedFile, file_path: &Path) -> Vec<Symbol> {
    match parsed.language {
        Language::Rust => extract_rust_symbols(parsed, file_path),
        Language::TypeScript | Language::Tsx => {
            extract_typescript_symbols(parsed, file_path, parsed.language)
        }
        Language::Python => extract_python_symbols(parsed, file_path),
    }
}

/// Extract symbols from a Rust source file.
fn extract_rust_symbols(parsed: &ParsedFile, file_path: &Path) -> Vec<Symbol> {
    let mut symbols = Vec::new();
    let tree = &parsed.tree;
    let root = tree.root_node();
    extract_rust_node(&root, file_path, &parsed.source, &mut symbols, None);
    symbols
}

fn extract_rust_node(
    node: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    parent: Option<&str>,
) {
    let kind = node.kind();
    match kind {
        "function_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                let sym_kind = if parent.is_some() {
                    SymbolKind::Method
                } else {
                    SymbolKind::Function
                };
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: sym_kind,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
            }
        }
        "struct_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Struct,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
                // Extract fields
                extract_rust_fields(node, file_path, source, symbols, name);
            }
        }
        "enum_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Enum,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
            }
        }
        "trait_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Trait,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
                // Recurse into trait body for method declarations
                let name_owned = name.to_string();
                for i in 0..node.child_count() {
                    if let Some(child) = node.child(i) {
                        extract_rust_node(&child, file_path, source, symbols, Some(&name_owned));
                    }
                }
                return; // Don't recurse again below
            }
        }
        "impl_item" => {
            // Get the type name being implemented
            let type_name = node
                .child_by_field_name("type")
                .map(|n| source[n.byte_range()].to_string());
            let impl_name = type_name.as_deref().unwrap_or("_");
            symbols.push(Symbol {
                name: format!("impl {impl_name}"),
                kind: SymbolKind::Impl,
                file: file_path.to_path_buf(),
                range: Range::from_node(node),
                parent: parent.map(String::from),
                language: Language::Rust,
            });
            // Recurse into impl body with the type as parent
            if let Some(body) = node.child_by_field_name("body") {
                for i in 0..body.child_count() {
                    if let Some(child) = body.child(i) {
                        extract_rust_node(&child, file_path, source, symbols, Some(impl_name));
                    }
                }
            }
            return;
        }
        "mod_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Module,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
            }
        }
        "const_item" | "static_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Constant,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
            }
        }
        "type_item" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::TypeAlias,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Rust,
                });
            }
        }
        "use_declaration" => {
            let text = &source[node.byte_range()];
            symbols.push(Symbol {
                name: text.to_string(),
                kind: SymbolKind::Import,
                file: file_path.to_path_buf(),
                range: Range::from_node(node),
                parent: parent.map(String::from),
                language: Language::Rust,
            });
        }
        _ => {}
    }

    // Recurse into children for top-level items
    for i in 0..node.child_count() {
        if let Some(child) = node.child(i) {
            extract_rust_node(&child, file_path, source, symbols, parent);
        }
    }
}

fn extract_rust_fields(
    struct_node: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    parent_name: &str,
) {
    if let Some(body) = struct_node.child_by_field_name("body") {
        for i in 0..body.child_count() {
            if let Some(child) = body.child(i) {
                if child.kind() == "field_declaration" {
                    if let Some(name_node) = child.child_by_field_name("name") {
                        let name = &source[name_node.byte_range()];
                        symbols.push(Symbol {
                            name: name.to_string(),
                            kind: SymbolKind::Field,
                            file: file_path.to_path_buf(),
                            range: Range::from_node(&child),
                            parent: Some(parent_name.to_string()),
                            language: Language::Rust,
                        });
                    }
                }
            }
        }
    }
}

// Placeholder — implemented in Task 4
fn extract_typescript_symbols(
    _parsed: &ParsedFile,
    _file_path: &Path,
    _language: Language,
) -> Vec<Symbol> {
    Vec::new()
}

// Placeholder — implemented in Task 5
fn extract_python_symbols(_parsed: &ParsedFile, _file_path: &Path) -> Vec<Symbol> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::Parser;
    use std::io::Write;
    use tempfile::NamedTempFile;

    fn parse_and_extract(source: &str, suffix: &str) -> Vec<Symbol> {
        let mut f = NamedTempFile::with_suffix(suffix).unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();
        let cache = parser.read_cache();
        let parsed = cache.get(f.path()).unwrap();
        extract_symbols(parsed, f.path())
    }

    #[test]
    fn test_rust_function() {
        let symbols = parse_and_extract("fn hello() {}\nfn world() {}", ".rs");
        let fns: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Function)
            .collect();
        assert_eq!(fns.len(), 2);
        assert_eq!(fns[0].name, "hello");
        assert_eq!(fns[1].name, "world");
    }

    #[test]
    fn test_rust_struct_with_fields() {
        let symbols = parse_and_extract(
            "struct Point {\n    x: f64,\n    y: f64,\n}",
            ".rs",
        );
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Struct && s.name == "Point"));
        let fields: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Field)
            .collect();
        assert_eq!(fields.len(), 2);
        assert_eq!(fields[0].name, "x");
        assert_eq!(fields[1].name, "y");
        assert_eq!(fields[0].parent.as_deref(), Some("Point"));
    }

    #[test]
    fn test_rust_impl_with_methods() {
        let symbols = parse_and_extract(
            "struct Foo {}\nimpl Foo {\n    fn bar(&self) {}\n    fn baz(&self) {}\n}",
            ".rs",
        );
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Impl && s.name == "impl Foo"));
        let methods: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Method)
            .collect();
        assert_eq!(methods.len(), 2);
        assert_eq!(methods[0].name, "bar");
        assert_eq!(methods[0].parent.as_deref(), Some("Foo"));
    }

    #[test]
    fn test_rust_enum_trait_const() {
        let source = r#"
enum Color { Red, Green, Blue }
trait Drawable { fn draw(&self); }
const MAX: u32 = 100;
type Result<T> = std::result::Result<T, Error>;
"#;
        let symbols = parse_and_extract(source, ".rs");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Enum && s.name == "Color"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Trait && s.name == "Drawable"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Constant && s.name == "MAX"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::TypeAlias && s.name == "Result"));
    }

    #[test]
    fn test_rust_use_declaration() {
        let symbols = parse_and_extract("use std::collections::HashMap;", ".rs");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Import));
    }
}
```

- [ ] **Step 2: Add symbols module to lib.rs**

Add to `crates/swx-intel/src/lib.rs`:

```rust
pub mod symbols;
pub use symbols::{Symbol, SymbolKind, Range};
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All parser tests + 5 new Rust symbol tests pass.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-intel/src/symbols.rs crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add Symbol types and Rust symbol extraction"
```

### Task 4: TypeScript/Tsx symbol extraction

**Files:**
- Modify: `crates/swx-intel/src/symbols.rs`

- [ ] **Step 1: Write failing tests for TypeScript symbol extraction**

Add to the `tests` module in `symbols.rs`:

```rust
    #[test]
    fn test_typescript_function_and_class() {
        let source = r#"
function greet(name: string): void {}
class Animal {
    name: string;
    speak(): void {}
}
"#;
        let symbols = parse_and_extract(source, ".ts");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Function && s.name == "greet"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Struct && s.name == "Animal"));
        let fields: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Field).collect();
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].name, "name");
        let methods: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Method).collect();
        assert_eq!(methods.len(), 1);
        assert_eq!(methods[0].name, "speak");
    }

    #[test]
    fn test_typescript_interface_and_enum() {
        let source = r#"
interface Printable {
    print(): void;
}
enum Direction {
    Up,
    Down,
}
const MAX_SIZE: number = 100;
type StringOrNumber = string | number;
"#;
        let symbols = parse_and_extract(source, ".ts");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Trait && s.name == "Printable"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Enum && s.name == "Direction"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Constant && s.name == "MAX_SIZE"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::TypeAlias && s.name == "StringOrNumber"));
    }

    #[test]
    fn test_tsx_component() {
        let source = r#"
function App(): JSX.Element {
    return <div>Hello</div>;
}
const Header = () => <h1>Title</h1>;
"#;
        let symbols = parse_and_extract(source, ".tsx");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Function && s.name == "App"));
        // Arrow function assigned to const
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Constant && s.name == "Header"));
    }

    #[test]
    fn test_typescript_import() {
        let source = "import { useState } from 'react';\nimport fs from 'fs';";
        let symbols = parse_and_extract(source, ".ts");
        let imports: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Import).collect();
        assert_eq!(imports.len(), 2);
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-intel test_typescript -- --nocapture`
Expected: Tests fail because `extract_typescript_symbols` returns empty vec.

- [ ] **Step 3: Implement TypeScript symbol extraction**

Replace the placeholder `extract_typescript_symbols` in `symbols.rs`:

```rust
fn extract_typescript_symbols(
    parsed: &ParsedFile,
    file_path: &Path,
    language: Language,
) -> Vec<Symbol> {
    let mut symbols = Vec::new();
    let root = parsed.tree.root_node();
    extract_ts_node(&root, file_path, &parsed.source, &mut symbols, None, language);
    symbols
}

fn extract_ts_node(
    node: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    parent: Option<&str>,
    language: Language,
) {
    let kind = node.kind();
    match kind {
        "function_declaration" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Function,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language,
                });
            }
        }
        "class_declaration" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Struct,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language,
                });
                // Recurse into class body for members
                if let Some(body) = node.child_by_field_name("body") {
                    let name_owned = name.to_string();
                    for i in 0..body.child_count() {
                        if let Some(child) = body.child(i) {
                            extract_ts_class_member(&child, file_path, source, symbols, &name_owned, language);
                        }
                    }
                }
                return;
            }
        }
        "interface_declaration" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Trait,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language,
                });
            }
        }
        "enum_declaration" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Enum,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language,
                });
            }
        }
        "type_alias_declaration" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::TypeAlias,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language,
                });
            }
        }
        "lexical_declaration" => {
            // const/let declarations at module level
            for i in 0..node.child_count() {
                if let Some(child) = node.child(i) {
                    if child.kind() == "variable_declarator" {
                        if let Some(name_node) = child.child_by_field_name("name") {
                            let name = &source[name_node.byte_range()];
                            symbols.push(Symbol {
                                name: name.to_string(),
                                kind: SymbolKind::Constant,
                                file: file_path.to_path_buf(),
                                range: Range::from_node(node),
                                parent: parent.map(String::from),
                                language,
                            });
                        }
                    }
                }
            }
        }
        "import_statement" => {
            let text = &source[node.byte_range()];
            symbols.push(Symbol {
                name: text.to_string(),
                kind: SymbolKind::Import,
                file: file_path.to_path_buf(),
                range: Range::from_node(node),
                parent: parent.map(String::from),
                language,
            });
        }
        _ => {}
    }

    // Recurse into children
    for i in 0..node.child_count() {
        if let Some(child) = node.child(i) {
            extract_ts_node(&child, file_path, source, symbols, parent, language);
        }
    }
}

fn extract_ts_class_member(
    node: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    class_name: &str,
    language: Language,
) {
    match node.kind() {
        "method_definition" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Method,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: Some(class_name.to_string()),
                    language,
                });
            }
        }
        "public_field_definition" | "property_definition" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Field,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: Some(class_name.to_string()),
                    language,
                });
            }
        }
        _ => {}
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All tests pass including the 4 new TypeScript/Tsx tests.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-intel/src/symbols.rs
git commit -m "feat(swx-intel): add TypeScript and Tsx symbol extraction"
```

### Task 5: Python symbol extraction

**Files:**
- Modify: `crates/swx-intel/src/symbols.rs`

- [ ] **Step 1: Write failing tests for Python symbol extraction**

Add to the `tests` module in `symbols.rs`:

```rust
    #[test]
    fn test_python_function_and_class() {
        let source = r#"
def greet(name: str) -> None:
    pass

class Animal:
    name: str

    def speak(self) -> None:
        pass
"#;
        let symbols = parse_and_extract(source, ".py");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Function && s.name == "greet"));
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Struct && s.name == "Animal"));
        let methods: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Method).collect();
        assert_eq!(methods.len(), 1);
        assert_eq!(methods[0].name, "speak");
        assert_eq!(methods[0].parent.as_deref(), Some("Animal"));
    }

    #[test]
    fn test_python_imports() {
        let source = "import os\nfrom pathlib import Path\nfrom collections import OrderedDict";
        let symbols = parse_and_extract(source, ".py");
        let imports: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Import).collect();
        assert_eq!(imports.len(), 3);
        // import_statement should capture module name
        assert!(imports.iter().any(|s| s.name == "os"));
        // import_from_statement should capture module name
        assert!(imports.iter().any(|s| s.name == "pathlib"));
    }

    #[test]
    fn test_python_constant_and_assignment() {
        let source = "MAX_SIZE = 100\nPI = 3.14";
        let symbols = parse_and_extract(source, ".py");
        let consts: Vec<_> = symbols.iter().filter(|s| s.kind == SymbolKind::Constant).collect();
        assert_eq!(consts.len(), 2);
        assert!(consts.iter().any(|s| s.name == "MAX_SIZE"));
        assert!(consts.iter().any(|s| s.name == "PI"));
    }
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p swx-intel test_python -- --nocapture`
Expected: Tests fail because `extract_python_symbols` returns empty vec.

- [ ] **Step 3: Implement Python symbol extraction**

Replace the placeholder `extract_python_symbols` in `symbols.rs`:

```rust
fn extract_python_symbols(parsed: &ParsedFile, file_path: &Path) -> Vec<Symbol> {
    let mut symbols = Vec::new();
    let root = parsed.tree.root_node();
    extract_python_node(&root, file_path, &parsed.source, &mut symbols, None);
    symbols
}

fn extract_python_node(
    node: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    parent: Option<&str>,
) {
    let kind = node.kind();
    match kind {
        "function_definition" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                let sym_kind = if parent.is_some() {
                    SymbolKind::Method
                } else {
                    SymbolKind::Function
                };
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: sym_kind,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
            }
        }
        "class_definition" => {
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Struct,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
                // Recurse into class body with class as parent
                if let Some(body) = node.child_by_field_name("body") {
                    let name_owned = name.to_string();
                    for i in 0..body.child_count() {
                        if let Some(child) = body.child(i) {
                            extract_python_node(&child, file_path, source, symbols, Some(&name_owned));
                        }
                    }
                }
                return;
            }
        }
        "import_statement" => {
            // `import os` — get the module name via child_by_field_name
            if let Some(name_node) = node.child_by_field_name("name") {
                let name = &source[name_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Import,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
            } else {
                // Fallback: use full text
                let text = &source[node.byte_range()];
                let name = text.strip_prefix("import ").unwrap_or(text).trim();
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Import,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
            }
        }
        "import_from_statement" => {
            // `from pathlib import Path` — get the module name
            if let Some(module_node) = node.child_by_field_name("module_name") {
                let name = &source[module_node.byte_range()];
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Import,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
            } else {
                // Fallback: extract from text
                let text = &source[node.byte_range()];
                let name = text
                    .strip_prefix("from ")
                    .and_then(|s| s.split_whitespace().next())
                    .unwrap_or(text);
                symbols.push(Symbol {
                    name: name.to_string(),
                    kind: SymbolKind::Import,
                    file: file_path.to_path_buf(),
                    range: Range::from_node(node),
                    parent: parent.map(String::from),
                    language: Language::Python,
                });
            }
        }
        "expression_statement" => {
            // Module-level assignment: `MAX_SIZE = 100`
            if parent.is_none() {
                for i in 0..node.child_count() {
                    if let Some(child) = node.child(i) {
                        if child.kind() == "assignment" {
                            if let Some(left) = child.child_by_field_name("left") {
                                if left.kind() == "identifier" {
                                    let name = &source[left.byte_range()];
                                    symbols.push(Symbol {
                                        name: name.to_string(),
                                        kind: SymbolKind::Constant,
                                        file: file_path.to_path_buf(),
                                        range: Range::from_node(&child),
                                        parent: None,
                                        language: Language::Python,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
        _ => {}
    }

    // Recurse into children (except class bodies, handled above)
    for i in 0..node.child_count() {
        if let Some(child) = node.child(i) {
            extract_python_node(&child, file_path, source, symbols, parent);
        }
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All tests pass including the 3 new Python tests.

- [ ] **Step 5: Commit**

```bash
git add crates/swx-intel/src/symbols.rs
git commit -m "feat(swx-intel): add Python symbol extraction"
```

---

## Chunk 3: Structural Search + Scope Analysis

### Task 6: Query module — tree-sitter S-expression queries

**Files:**
- Create: `crates/swx-intel/src/query.rs`
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Create query.rs with QueryMatch type and query engine**

Create `crates/swx-intel/src/query.rs`:

```rust
use std::path::{Path, PathBuf};

use crate::parser::Parser;
use crate::symbols::Range;
use crate::{IntelError, IntelResult};

/// A match from a structural tree-sitter query.
#[derive(Debug, Clone)]
pub struct QueryMatch {
    pub file: PathBuf,
    pub capture_name: String,
    pub text: String,
    pub range: Range,
}

/// Run a tree-sitter S-expression query against parsed files.
///
/// If `path` is Some, query only that file. If None, query all parsed files.
pub fn run_query(
    parser: &Parser,
    pattern: &str,
    path: Option<&Path>,
) -> IntelResult<Vec<QueryMatch>> {
    let cache = parser.read_cache();
    let mut results = Vec::new();

    let files: Vec<(&PathBuf, _)> = if let Some(p) = path {
        let parsed = cache
            .get(p)
            .ok_or_else(|| IntelError::NotParsed(p.to_path_buf()))?;
        vec![(
            cache.keys().find(|k| k.as_path() == p).unwrap(),
            parsed,
        )]
    } else {
        cache.iter().collect()
    };

    for (file_path, parsed) in files {
        let lang = parsed.language.grammar();
        let query = tree_sitter::Query::new(&lang, pattern)
            .map_err(|e| IntelError::InvalidQuery(format!("{e}")))?;

        let mut cursor = tree_sitter::QueryCursor::new();
        let matches = cursor.matches(&query, parsed.tree.root_node(), parsed.source.as_bytes());

        for m in matches {
            for capture in m.captures {
                let node = capture.node;
                let capture_name = query.capture_names()[capture.index as usize].to_string();
                let text = parsed.source[node.byte_range()].to_string();
                results.push(QueryMatch {
                    file: file_path.clone(),
                    capture_name,
                    text,
                    range: Range::from_node(&node),
                });
            }
        }
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::Parser;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn test_query_rust_functions() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "fn hello() {{}}\nfn world() {{}}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let matches = run_query(
            &parser,
            "(function_item name: (identifier) @fn_name)",
            Some(f.path()),
        )
        .unwrap();

        assert_eq!(matches.len(), 2);
        assert_eq!(matches[0].capture_name, "fn_name");
        assert_eq!(matches[0].text, "hello");
        assert_eq!(matches[1].text, "world");
    }

    #[test]
    fn test_query_typescript_classes() {
        let mut f = NamedTempFile::with_suffix(".ts").unwrap();
        write!(f, "class Foo {{}}\nclass Bar {{}}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let matches = run_query(
            &parser,
            "(class_declaration name: (type_identifier) @class_name)",
            Some(f.path()),
        )
        .unwrap();

        assert_eq!(matches.len(), 2);
        assert_eq!(matches[0].text, "Foo");
        assert_eq!(matches[1].text, "Bar");
    }

    #[test]
    fn test_query_python_functions() {
        let mut f = NamedTempFile::with_suffix(".py").unwrap();
        write!(f, "def foo():\n    pass\ndef bar():\n    pass").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let matches = run_query(
            &parser,
            "(function_definition name: (identifier) @fn_name)",
            Some(f.path()),
        )
        .unwrap();

        assert_eq!(matches.len(), 2);
        assert_eq!(matches[0].text, "foo");
        assert_eq!(matches[1].text, "bar");
    }

    #[test]
    fn test_query_invalid_pattern() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "fn hello() {{}}").unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let result = run_query(&parser, "(invalid_node_type_xyz)", Some(f.path()));
        assert!(matches!(result, Err(IntelError::InvalidQuery(_))));
    }

    #[test]
    fn test_query_all_files() {
        let mut f1 = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f1, "fn alpha() {{}}").unwrap();
        let mut f2 = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f2, "fn beta() {{}}").unwrap();

        let parser = Parser::new();
        parser.parse_file(f1.path()).unwrap();
        parser.parse_file(f2.path()).unwrap();

        let matches = run_query(
            &parser,
            "(function_item name: (identifier) @fn_name)",
            None,
        )
        .unwrap();

        assert_eq!(matches.len(), 2);
        let names: Vec<_> = matches.iter().map(|m| m.text.as_str()).collect();
        assert!(names.contains(&"alpha"));
        assert!(names.contains(&"beta"));
    }
}
```

- [ ] **Step 2: Add query module to lib.rs**

Add to `crates/swx-intel/src/lib.rs`:

```rust
pub mod query;
pub use query::QueryMatch;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All tests pass including the 5 new query tests.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-intel/src/query.rs crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add structural search via tree-sitter queries"
```

### Task 7: Scope analysis — Rust

**Files:**
- Create: `crates/swx-intel/src/scope.rs`
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Create scope.rs with ScopeInfo type and Rust scope analysis**

Create `crates/swx-intel/src/scope.rs`:

```rust
use std::path::Path;

use crate::languages::Language;
use crate::parser::Parser;
use crate::symbols::{extract_symbols, Range, Symbol};
use crate::{IntelError, IntelResult};

/// Scope information at a given position in a file.
#[derive(Debug)]
pub struct ScopeInfo {
    /// The immediately enclosing symbol (function, class, impl, etc.)
    pub enclosing_symbol: Option<Symbol>,
    /// Symbols visible at this position
    pub visible_symbols: Vec<Symbol>,
    /// Chain of enclosing scope names from outermost to innermost
    pub parent_scopes: Vec<String>,
}

/// Get scope information at a specific position in a file.
pub fn scope_at(
    parser: &Parser,
    path: &Path,
    line: usize,
    col: usize,
) -> IntelResult<ScopeInfo> {
    let cache = parser.read_cache();
    let parsed = cache
        .get(path)
        .ok_or_else(|| IntelError::NotParsed(path.to_path_buf()))?;

    let all_symbols = extract_symbols(parsed, path);

    match parsed.language {
        Language::Rust => rust_scope(&parsed.tree, &parsed.source, path, line, col, &all_symbols),
        Language::TypeScript | Language::Tsx => {
            typescript_scope(&parsed.tree, &parsed.source, path, line, col, &all_symbols, parsed.language)
        }
        Language::Python => {
            python_scope(&parsed.tree, &parsed.source, path, line, col, &all_symbols)
        }
    }
}

/// Find the deepest named node at (line, col).
fn deepest_node_at(tree: &tree_sitter::Tree, line: usize, col: usize) -> Option<tree_sitter::Node<'_>> {
    let point = tree_sitter::Point::new(line, col);
    let root = tree.root_node();
    let mut node = root.descendant_for_point_range(point, point)?;

    // Walk up to the nearest named node if we landed on an anonymous one
    while !node.is_named() {
        node = node.parent()?;
    }
    Some(node)
}

/// Build parent scopes by walking up the AST from a node.
fn build_parent_scopes(
    node: &tree_sitter::Node,
    source: &str,
    scope_kinds: &[&str],
) -> Vec<String> {
    let mut scopes = Vec::new();
    let mut current = node.parent();
    while let Some(n) = current {
        if scope_kinds.contains(&n.kind()) {
            if let Some(name_node) = n.child_by_field_name("name") {
                let name = source[name_node.byte_range()].to_string();
                scopes.push(name);
            } else if n.kind() == "impl_item" {
                if let Some(type_node) = n.child_by_field_name("type") {
                    scopes.push(format!("impl {}", &source[type_node.byte_range()]));
                }
            }
        }
        current = n.parent();
    }
    scopes.reverse();
    scopes
}

fn rust_scope(
    tree: &tree_sitter::Tree,
    source: &str,
    path: &Path,
    line: usize,
    col: usize,
    all_symbols: &[Symbol],
) -> IntelResult<ScopeInfo> {
    let scope_kinds = &[
        "function_item",
        "impl_item",
        "trait_item",
        "mod_item",
        "source_file",
    ];

    let node = deepest_node_at(tree, line, col);
    let parent_scopes = node
        .as_ref()
        .map(|n| build_parent_scopes(n, source, scope_kinds))
        .unwrap_or_default();

    // Find enclosing symbol
    let enclosing_symbol = find_enclosing_symbol(all_symbols, line, col);

    // Visible symbols: all symbols in file whose range starts before (line, col),
    // or that are in an enclosing scope
    let visible_symbols: Vec<Symbol> = all_symbols
        .iter()
        .filter(|s| {
            // Symbol is defined before our position
            s.range.start_line < line || (s.range.start_line == line && s.range.start_col <= col)
        })
        .cloned()
        .collect();

    Ok(ScopeInfo {
        enclosing_symbol,
        visible_symbols,
        parent_scopes,
    })
}

fn typescript_scope(
    tree: &tree_sitter::Tree,
    source: &str,
    path: &Path,
    line: usize,
    col: usize,
    all_symbols: &[Symbol],
    _language: Language,
) -> IntelResult<ScopeInfo> {
    let scope_kinds = &[
        "function_declaration",
        "arrow_function",
        "class_declaration",
        "method_definition",
    ];

    let node = deepest_node_at(tree, line, col);
    let parent_scopes = node
        .as_ref()
        .map(|n| build_parent_scopes(n, source, scope_kinds))
        .unwrap_or_default();

    let enclosing_symbol = find_enclosing_symbol(all_symbols, line, col);

    let visible_symbols: Vec<Symbol> = all_symbols
        .iter()
        .filter(|s| {
            s.range.start_line < line || (s.range.start_line == line && s.range.start_col <= col)
        })
        .cloned()
        .collect();

    Ok(ScopeInfo {
        enclosing_symbol,
        visible_symbols,
        parent_scopes,
    })
}

fn python_scope(
    tree: &tree_sitter::Tree,
    source: &str,
    path: &Path,
    line: usize,
    col: usize,
    all_symbols: &[Symbol],
) -> IntelResult<ScopeInfo> {
    let scope_kinds = &[
        "function_definition",
        "class_definition",
        "module",
    ];

    let node = deepest_node_at(tree, line, col);
    let parent_scopes = node
        .as_ref()
        .map(|n| build_parent_scopes(n, source, scope_kinds))
        .unwrap_or_default();

    let enclosing_symbol = find_enclosing_symbol(all_symbols, line, col);

    let visible_symbols: Vec<Symbol> = all_symbols
        .iter()
        .filter(|s| {
            s.range.start_line < line || (s.range.start_line == line && s.range.start_col <= col)
        })
        .cloned()
        .collect();

    Ok(ScopeInfo {
        enclosing_symbol,
        visible_symbols,
        parent_scopes,
    })
}

/// Find the innermost symbol that encloses the given position.
fn find_enclosing_symbol(symbols: &[Symbol], line: usize, col: usize) -> Option<Symbol> {
    symbols
        .iter()
        .filter(|s| {
            let start_ok =
                s.range.start_line < line || (s.range.start_line == line && s.range.start_col <= col);
            let end_ok =
                s.range.end_line > line || (s.range.end_line == line && s.range.end_col >= col);
            start_ok && end_ok
        })
        // Innermost = smallest range
        .min_by_key(|s| {
            (s.range.end_line - s.range.start_line) * 1000
                + s.range.end_col.saturating_sub(s.range.start_col)
        })
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::Parser;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn test_rust_scope_in_function() {
        let source = r#"fn outer() {
    let x = 1;
    fn inner() {
        let y = 2;
    }
}
"#;
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Position inside inner() — line 3, col 8 (inside `let y = 2;`)
        let info = scope_at(&parser, f.path(), 3, 8).unwrap();
        assert!(info.parent_scopes.contains(&"inner".to_string()));
        assert!(info.enclosing_symbol.is_some());
    }

    #[test]
    fn test_rust_scope_in_impl() {
        let source = r#"struct Foo {}
impl Foo {
    fn bar(&self) {
        let z = 3;
    }
}
"#;
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Position inside bar() — line 3, col 8
        let info = scope_at(&parser, f.path(), 3, 8).unwrap();
        assert!(info.parent_scopes.iter().any(|s| s.contains("Foo")));
    }
}
```

- [ ] **Step 2: Add scope module to lib.rs**

Add to `crates/swx-intel/src/lib.rs`:

```rust
pub mod scope;
pub use scope::ScopeInfo;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All tests pass including the 2 new scope tests.

- [ ] **Step 4: Commit**

```bash
git add crates/swx-intel/src/scope.rs crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add scope analysis with per-language scope rules"
```

### Task 8: Scope analysis — TypeScript tests

**Files:**
- Modify: `crates/swx-intel/src/scope.rs`

- [ ] **Step 1: Add TypeScript scope tests**

Add to the `tests` module in `scope.rs`:

```rust
    #[test]
    fn test_typescript_scope_in_class_method() {
        let source = r#"class Widget {
    render(): void {
        const el = document.createElement('div');
    }
}
"#;
        let mut f = NamedTempFile::with_suffix(".ts").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Inside render() — line 2, col 8
        let info = scope_at(&parser, f.path(), 2, 8).unwrap();
        assert!(info.enclosing_symbol.is_some());
    }

    #[test]
    fn test_typescript_scope_module_level() {
        let source = r#"const API_URL = "https://api.example.com";
function fetchData() {}
"#;
        let mut f = NamedTempFile::with_suffix(".ts").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Module level — line 1, col 0
        let info = scope_at(&parser, f.path(), 1, 0).unwrap();
        // Should see API_URL as visible
        assert!(!info.visible_symbols.is_empty());
    }
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `cargo test -p swx-intel scope -- --nocapture`
Expected: All scope tests pass.

- [ ] **Step 3: Commit**

```bash
git add crates/swx-intel/src/scope.rs
git commit -m "test(swx-intel): add TypeScript scope analysis tests"
```

### Task 9: Scope analysis — Python tests

**Files:**
- Modify: `crates/swx-intel/src/scope.rs`

- [ ] **Step 1: Add Python scope tests**

Add to the `tests` module in `scope.rs`:

```rust
    #[test]
    fn test_python_scope_in_method() {
        let source = r#"class MyClass:
    def method(self):
        x = 1
        y = 2
"#;
        let mut f = NamedTempFile::with_suffix(".py").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Inside method — line 2, col 8
        let info = scope_at(&parser, f.path(), 2, 8).unwrap();
        assert!(info.parent_scopes.contains(&"method".to_string()));
    }

    #[test]
    fn test_python_scope_in_nested_function() {
        let source = r#"def outer():
    x = 1
    def inner():
        y = 2
"#;
        let mut f = NamedTempFile::with_suffix(".py").unwrap();
        write!(f, "{}", source).unwrap();
        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        // Inside inner() — line 3, col 8
        let info = scope_at(&parser, f.path(), 3, 8).unwrap();
        assert!(info.parent_scopes.contains(&"inner".to_string()));
    }
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `cargo test -p swx-intel scope -- --nocapture`
Expected: All scope tests pass.

- [ ] **Step 3: Commit**

```bash
git add crates/swx-intel/src/scope.rs
git commit -m "test(swx-intel): add Python scope analysis tests"
```

---

## Chunk 4: File Watcher

### Task 10: File watcher with notify-debouncer-full

**Files:**
- Create: `crates/swx-intel/src/watcher.rs`
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Create watcher.rs**

Create `crates/swx-intel/src/watcher.rs`:

```rust
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use tracing::{debug, warn};

use crate::languages::Language;
use crate::parser::FileCache;
use crate::{IntelError, IntelResult};

/// Maximum file size to parse (100KB).
const MAX_FILE_SIZE: u64 = 100 * 1024;

/// File watcher that triggers reparse on file changes.
pub(crate) struct FileWatcher {
    _debouncer: Debouncer<notify::RecommendedWatcher, RecommendedCache>,
    _stop_tx: mpsc::Sender<()>,
}

impl FileWatcher {
    /// Start watching the given directory for file changes.
    /// Updates the shared file cache when supported files change.
    pub fn start(root: &Path, cache: FileCache) -> IntelResult<Self> {
        let (stop_tx, stop_rx) = mpsc::channel::<()>();
        let cache_clone = cache.clone();

        let mut debouncer = new_debouncer(
            Duration::from_millis(300),
            None,
            move |result: DebounceEventResult| {
                // Check for stop signal
                if stop_rx.try_recv().is_ok() {
                    return;
                }

                match result {
                    Ok(events) => {
                        for event in events {
                            for path in &event.paths {
                                handle_file_event(
                                    &event.kind,
                                    path,
                                    &cache_clone,
                                );
                            }
                        }
                    }
                    Err(errors) => {
                        for e in errors {
                            warn!("file watcher error: {e}");
                        }
                    }
                }
            },
        )
        .map_err(|e| IntelError::WatcherError(format!("failed to create debouncer: {e}")))?;

        debouncer
            .watch(root, notify::RecursiveMode::Recursive)
            .map_err(|e| IntelError::WatcherError(format!("failed to watch {}: {e}", root.display())))?;

        debug!("file watcher started for {}", root.display());

        Ok(Self {
            _debouncer: debouncer,
            _stop_tx: stop_tx,
        })
    }
}

fn handle_file_event(
    kind: &notify::EventKind,
    path: &Path,
    cache: &FileCache,
) {
    use notify::EventKind;

    match kind {
        EventKind::Create(_) | EventKind::Modify(_) => {
            // Only process supported file extensions
            let Some(lang) = Language::from_extension(path) else {
                return;
            };

            // Skip directories
            if path.is_dir() {
                return;
            }

            // Skip files over size limit
            if let Ok(meta) = std::fs::metadata(path) {
                if meta.len() > MAX_FILE_SIZE {
                    debug!("skipping large file: {} ({} bytes)", path.display(), meta.len());
                    return;
                }
            }

            // Parse the file
            let Ok(source) = std::fs::read_to_string(path) else {
                return;
            };

            let mut ts_parser = tree_sitter::Parser::new();
            if ts_parser.set_language(&lang.grammar()).is_err() {
                return;
            }

            // Get old tree for incremental parsing
            let old_tree = {
                let c = cache.read().unwrap();
                c.get(path).map(|pf| pf.tree.clone())
            };

            if let Some(tree) = ts_parser.parse(&source, old_tree.as_ref()) {
                let parsed = crate::parser::ParsedFile {
                    tree,
                    source,
                    language: lang,
                };
                let mut c = cache.write().unwrap();
                c.insert(path.to_path_buf(), parsed);
                debug!("reparsed: {}", path.display());
            }
        }
        EventKind::Remove(_) => {
            // File was deleted — remove from cache
            // Cannot canonicalize a deleted file, so use retain with filename match
            if let Some(file_name) = path.file_name() {
                let mut c = cache.write().unwrap();
                c.retain(|k, _| {
                    k.file_name() != Some(file_name) || k != path
                });
                debug!("removed from cache: {}", path.display());
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    #[test]
    fn test_watcher_detects_new_file() {
        let dir = TempDir::new().unwrap();
        let cache: FileCache = std::sync::Arc::new(std::sync::RwLock::new(
            std::collections::HashMap::new(),
        ));

        let watcher = FileWatcher::start(dir.path(), cache.clone()).unwrap();

        // Create a file
        let file_path = dir.path().join("test.rs");
        let mut f = std::fs::File::create(&file_path).unwrap();
        writeln!(f, "fn hello() {{}}").unwrap();
        drop(f);

        // Wait for debounce
        std::thread::sleep(Duration::from_millis(500));

        let c = cache.read().unwrap();
        assert!(
            c.contains_key(&file_path),
            "watcher should have parsed the new file"
        );

        drop(watcher);
    }

    #[test]
    fn test_watcher_detects_modification() {
        let dir = TempDir::new().unwrap();
        let file_path = dir.path().join("test.rs");

        // Create initial file
        std::fs::write(&file_path, "fn hello() {}").unwrap();

        let cache: FileCache = std::sync::Arc::new(std::sync::RwLock::new(
            std::collections::HashMap::new(),
        ));

        let watcher = FileWatcher::start(dir.path(), cache.clone()).unwrap();

        // Modify the file
        std::thread::sleep(Duration::from_millis(100));
        std::fs::write(&file_path, "fn hello() {}\nfn world() {}").unwrap();

        // Wait for debounce
        std::thread::sleep(Duration::from_millis(500));

        let c = cache.read().unwrap();
        if let Some(parsed) = c.get(&file_path) {
            assert!(parsed.source.contains("world"));
        }

        drop(watcher);
    }
}
```

- [ ] **Step 2: Add watcher module to lib.rs**

Add to `crates/swx-intel/src/lib.rs`:

```rust
pub(crate) mod watcher;
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `cargo test -p swx-intel watcher -- --nocapture`
Expected: Both watcher tests pass (may be slightly slow due to sleep).

- [ ] **Step 4: Commit**

```bash
git add crates/swx-intel/src/watcher.rs crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add file watcher with notify-debouncer-full"
```

---

## Chunk 5: CodeIntel Facade + Final Verification

### Task 11: CodeIntel facade — compose all modules

**Files:**
- Modify: `crates/swx-intel/src/lib.rs`

- [ ] **Step 1: Write integration test for CodeIntel**

Add to the bottom of `crates/swx-intel/src/lib.rs`:

```rust
/// The main entry point for code intelligence.
/// Composes parsing, symbol extraction, queries, scope analysis, and file watching.
pub struct CodeIntel {
    parser: parser::Parser,
    watcher: Option<watcher::FileWatcher>,
    root: std::path::PathBuf,
}

/// Directories to exclude from initial scan.
const EXCLUDED_DIRS: &[&str] = &[
    ".git", ".svn", ".hg",
    "target", "node_modules", "__pycache__", ".tox", "dist", "build",
    ".worktrees",
];

/// Max file size for initial scan (100KB).
const MAX_SCAN_FILE_SIZE: u64 = 100 * 1024;

impl CodeIntel {
    /// Create a new CodeIntel instance.
    /// Walks the root directory and parses all supported files.
    /// Starts a file watcher for live updates.
    pub fn new(root: std::path::PathBuf) -> IntelResult<Self> {
        let parser = parser::Parser::new();

        // Initial scan
        Self::scan_directory(&parser, &root)?;

        // Start watcher
        let watcher = watcher::FileWatcher::start(&root, parser.cache())?;

        Ok(Self {
            parser,
            watcher: Some(watcher),
            root,
        })
    }

    /// Create a CodeIntel instance without file watching (for testing).
    pub fn without_watcher(root: std::path::PathBuf) -> IntelResult<Self> {
        let parser = parser::Parser::new();
        Self::scan_directory(&parser, &root)?;
        Ok(Self {
            parser,
            watcher: None,
            root,
        })
    }

    fn scan_directory(parser: &parser::Parser, root: &std::path::Path) -> IntelResult<()> {
        use std::fs;
        let mut stack = vec![root.to_path_buf()];

        while let Some(dir) = stack.pop() {
            let entries = match fs::read_dir(&dir) {
                Ok(e) => e,
                Err(_) => continue,
            };

            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let dir_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                    if !EXCLUDED_DIRS.contains(&dir_name) {
                        stack.push(path);
                    }
                } else if Language::from_extension(&path).is_some() {
                    // Check file size
                    if let Ok(meta) = fs::metadata(&path) {
                        if meta.len() > MAX_SCAN_FILE_SIZE {
                            tracing::warn!("skipping large file: {} ({} bytes)", path.display(), meta.len());
                            continue;
                        }
                    }
                    if let Err(e) = parser.parse_file(&path) {
                        tracing::warn!("failed to parse {}: {e}", path.display());
                    }
                }
            }
        }
        Ok(())
    }

    /// Parse (or reparse) a single file.
    pub fn parse_file(&self, path: &std::path::Path) -> IntelResult<()> {
        self.parser.parse_file(path)
    }

    /// Get all symbols in a file.
    pub fn symbols(&self, path: &std::path::Path) -> IntelResult<Vec<symbols::Symbol>> {
        let cache = self.parser.read_cache();
        let parsed = cache
            .get(path)
            .ok_or_else(|| IntelError::NotParsed(path.to_path_buf()))?;
        Ok(symbols::extract_symbols(parsed, path))
    }

    /// Get all symbols across all parsed files, optionally filtered by kind.
    pub fn all_symbols(&self, filter: Option<symbols::SymbolKind>) -> Vec<symbols::Symbol> {
        let cache = self.parser.read_cache();
        let mut result = Vec::new();
        for (path, parsed) in cache.iter() {
            let syms = symbols::extract_symbols(parsed, path);
            if let Some(ref kind) = filter {
                result.extend(syms.into_iter().filter(|s| &s.kind == kind));
            } else {
                result.extend(syms);
            }
        }
        result
    }

    /// Find symbols by name pattern (substring match, case-insensitive).
    pub fn find_symbols(&self, pattern: &str) -> Vec<symbols::Symbol> {
        let lower = pattern.to_lowercase();
        self.all_symbols(None)
            .into_iter()
            .filter(|s| s.name.to_lowercase().contains(&lower))
            .collect()
    }

    /// Run a tree-sitter S-expression query.
    pub fn query(
        &self,
        pattern: &str,
        path: Option<&std::path::Path>,
    ) -> IntelResult<Vec<query::QueryMatch>> {
        query::run_query(&self.parser, pattern, path)
    }

    /// Get scope information at a position.
    pub fn scope_at(
        &self,
        path: &std::path::Path,
        line: usize,
        col: usize,
    ) -> IntelResult<scope::ScopeInfo> {
        scope::scope_at(&self.parser, path, line, col)
    }

    /// Stop the file watcher.
    pub fn stop(&mut self) {
        self.watcher.take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    #[test]
    fn test_codeintel_new_scans_directory() {
        let dir = TempDir::new().unwrap();
        // Create some files
        std::fs::write(dir.path().join("main.rs"), "fn main() {}").unwrap();
        std::fs::write(dir.path().join("lib.py"), "def hello():\n    pass").unwrap();
        std::fs::write(dir.path().join("app.ts"), "function start() {}").unwrap();
        std::fs::write(dir.path().join("readme.txt"), "not code").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        // Should have parsed 3 files
        let all = intel.all_symbols(None);
        assert!(all.len() >= 3, "should find symbols from 3 files, got {}", all.len());

        // Should find specific symbols
        let fns = intel.all_symbols(Some(SymbolKind::Function));
        let names: Vec<_> = fns.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"main"));
        assert!(names.contains(&"hello"));
        assert!(names.contains(&"start"));
    }

    #[test]
    fn test_codeintel_excludes_directories() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("main.rs"), "fn main() {}").unwrap();

        // Create excluded directory with a file
        let target_dir = dir.path().join("target");
        std::fs::create_dir(&target_dir).unwrap();
        std::fs::write(target_dir.join("generated.rs"), "fn generated() {}").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let all = intel.find_symbols("generated");
        assert!(all.is_empty(), "should not parse files in target/");
    }

    #[test]
    fn test_codeintel_find_symbols() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("lib.rs"),
            "fn hello_world() {}\nfn goodbye_world() {}\nfn hello_mars() {}",
        )
        .unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let matches = intel.find_symbols("hello");
        assert_eq!(matches.len(), 2);
        assert!(matches.iter().any(|s| s.name == "hello_world"));
        assert!(matches.iter().any(|s| s.name == "hello_mars"));
    }

    #[test]
    fn test_codeintel_query() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("lib.rs"),
            "struct Foo {}\nstruct Bar {}",
        )
        .unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let matches = intel
            .query("(struct_item name: (type_identifier) @name)", None)
            .unwrap();
        assert_eq!(matches.len(), 2);
        let names: Vec<_> = matches.iter().map(|m| m.text.as_str()).collect();
        assert!(names.contains(&"Foo"));
        assert!(names.contains(&"Bar"));
    }

    #[test]
    fn test_codeintel_scope_at() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("lib.rs");
        std::fs::write(&file, "fn outer() {\n    let x = 1;\n}").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let scope = intel.scope_at(&file, 1, 4).unwrap();
        assert!(scope.enclosing_symbol.is_some());
    }

    #[test]
    fn test_codeintel_stop() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("main.rs"), "fn main() {}").unwrap();

        let mut intel = CodeIntel::new(dir.path().to_path_buf()).unwrap();
        intel.stop();
        assert!(intel.watcher.is_none());
    }
}
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `cargo test -p swx-intel -- --nocapture`
Expected: All tests pass (~25-30 tests total).

- [ ] **Step 3: Commit**

```bash
git add crates/swx-intel/src/lib.rs
git commit -m "feat(swx-intel): add CodeIntel facade composing all modules"
```

### Task 12: Final verification — full test suite, clippy, CLAUDE.md update

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Run full test suite**

Run: `cargo test --workspace`
Expected: All tests pass across all crates.

- [ ] **Step 2: Run clippy**

Run: `cargo clippy --workspace -- -D warnings`
Expected: No warnings. Fix any that appear.

- [ ] **Step 3: Update CLAUDE.md**

Add `swx-intel` to the Architecture section in `CLAUDE.md`:

After the `swx-sandbox` entry, add:

```
- **swx-intel** — Code intelligence via tree-sitter. `CodeIntel` facade provides symbol extraction, structural search (S-expression queries), and scope analysis for Rust, TypeScript/Tsx, and Python. Live symbol index via `notify`-based file watcher. Standalone crate — no dependency on other swx crates.
```

Also add to the Build and Test section:

```bash
# Run swx-intel tests
cargo test -p swx-intel
```

- [ ] **Step 4: Run tests once more to confirm**

Run: `cargo test --workspace`
Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add swx-intel crate to CLAUDE.md"
```
