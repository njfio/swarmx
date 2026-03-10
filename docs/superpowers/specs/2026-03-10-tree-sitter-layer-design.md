# Tree-sitter Layer Design (Plan 4A)

> Part of Plan 4: Code Intelligence. This spec covers the tree-sitter parsing layer only. LSP Bridge (4B), Repo Indexer (4C), and Multi-Repo Context (4D) are separate specs.

## 1. Goal

Provide file-level structural understanding of source code via tree-sitter AST parsing. Expose symbol extraction, structural search, and scope analysis through a clean Rust API. Maintain a live symbol index via file watching with incremental re-parsing.

## 2. Architecture

Layered crate design with three internal modules composed behind a `CodeIntel` facade:

- **parser** — Grammar loading, tree-sitter parse/reparse, manages parsed file cache
- **symbols/query/scope** — Symbol extraction, structural search, scope analysis (consumers of parsed trees)
- **watcher** — notify-based file watcher that triggers reparse on file changes

`swx-intel` has no dependency on other swx crates. It is a standalone library. Integration with agents (exposing as tools) happens in `swx-actors` in a later plan.

## 3. Crate Structure

```
crates/swx-intel/
├── Cargo.toml
└── src/
    ├── lib.rs              # pub mod declarations, CodeIntel facade
    ├── parser.rs           # Grammar loading, tree-sitter parse/reparse
    ├── symbols.rs          # Symbol extraction, SymbolIndex, SymbolKind
    ├── query.rs            # Structural search via tree-sitter S-expression queries
    ├── scope.rs            # Scope analysis (variables in scope, parent/child)
    ├── watcher.rs          # notify-based file watcher, triggers reparse
    └── languages.rs        # Language enum, grammar config, file extension mapping
```

### Dependencies

| Crate | Purpose |
|-------|---------|
| `tree-sitter` | Core parsing engine (Rust bindings to C library) |
| `tree-sitter-rust` | Rust grammar |
| `tree-sitter-typescript` | TypeScript grammar |
| `tree-sitter-python` | Python grammar |
| `notify` | Cross-platform file watcher |
| (none — uses `std::sync::RwLock`) | Concurrent read access to symbol index |
| `thiserror` | Error types |
| `tracing` | Logging |

## 4. Core Types

### 4.1 Language

```rust
// languages.rs
pub enum Language {
    Rust,
    TypeScript,
    Python,
}
```

Maps file extensions to languages: `.rs` → Rust, `.ts`/`.tsx` → TypeScript, `.py` → Python. Returns `None` for unsupported extensions. Loads the correct tree-sitter grammar for each language.

### 4.2 Symbol Types

```rust
// symbols.rs
pub enum SymbolKind {
    Function,
    Struct,       // also class (Python/TS)
    Enum,
    Trait,        // also interface (TS), protocol (Python)
    Impl,
    Module,
    Constant,
    TypeAlias,
    Import,
    Field,
    Method,
}

pub struct Symbol {
    pub name: String,
    pub kind: SymbolKind,
    pub file: PathBuf,
    pub range: Range,
    pub parent: Option<String>, // enclosing symbol name
    pub language: Language,
}

pub struct Range {
    pub start_line: usize,
    pub start_col: usize,
    pub end_line: usize,
    pub end_col: usize,
}
```

`SymbolKind` covers the union of Rust/TypeScript/Python constructs, mapped per language. E.g., Python `class` → `Struct`, TypeScript `interface` → `Trait`.

### 4.3 Query and Scope Types

```rust
// query.rs
pub struct QueryMatch {
    pub file: PathBuf,
    pub capture_name: String,
    pub text: String,
    pub range: Range,
}

// scope.rs
pub struct ScopeInfo {
    pub enclosing_symbol: Option<Symbol>,
    pub visible_symbols: Vec<Symbol>,
    pub parent_scopes: Vec<String>, // e.g., ["MyStruct", "impl MyStruct", "my_method"]
}
```

### 4.4 Result Type

```rust
// lib.rs
pub type IntelResult<T> = Result<T, IntelError>;
```

All public API methods return `IntelResult<T>`, following the codebase convention (`StoreResult`, `GitResult`, etc.).

### 4.5 Internal Types

```rust
// parser.rs (not public)
struct ParsedFile {
    tree: tree_sitter::Tree,
    source: String,         // kept for incremental reparse and text extraction
    language: Language,
    symbols: Vec<Symbol>,   // cached, rebuilt on reparse
}
```

## 5. Public API

```rust
// lib.rs
pub struct CodeIntel {
    parser: Parser,
    watcher: FileWatcher,
}

impl CodeIntel {
    /// Create a new CodeIntel instance watching the given root directory.
    /// Performs initial parse of all supported files.
    pub fn new(root: PathBuf) -> IntelResult<Self>;

    /// Parse a single file (or reparse if already tracked).
    /// Uses interior mutability (Arc<RwLock<...>>) so &self suffices.
    pub fn parse_file(&self, path: &Path) -> IntelResult<()>;

    /// Get all symbols in a file.
    pub fn symbols(&self, path: &Path) -> IntelResult<Vec<Symbol>>;

    /// Get all symbols across all parsed files, optionally filtered by kind.
    pub fn all_symbols(&self, filter: Option<SymbolKind>) -> Vec<Symbol>;

    /// Find symbols by name pattern (substring match).
    pub fn find_symbols(&self, pattern: &str) -> Vec<Symbol>;

    /// Run a tree-sitter S-expression query across one or all files.
    pub fn query(&self, pattern: &str, path: Option<&Path>) -> IntelResult<Vec<QueryMatch>>;

    /// Get scope information at a specific position in a file.
    pub fn scope_at(&self, path: &Path, line: usize, col: usize) -> IntelResult<ScopeInfo>;

    /// Stop the file watcher.
    pub fn stop(&self);
}
```

### Concurrency Model

`Parser` owns an `Arc<std::sync::RwLock<HashMap<PathBuf, ParsedFile>>>` (the "file cache"). Read operations (`symbols`, `query`, `scope_at`) take read locks. Parse/reparse takes write locks.

**Shared state wiring:** `CodeIntel::new()` creates the `Parser` (which creates the `Arc`), then passes an `Arc::clone()` of the file cache plus a clone of the `GrammarSet` to `FileWatcher::start()`. The watcher thread holds its own reference to the shared file cache and acquires write locks when updating.

### Incremental Re-parsing

When reparsing a file that was previously parsed, the parser uses tree-sitter's incremental parsing:

1. Read the new file contents
2. Compute the byte-level edit range (diff old source vs new source, or use the watcher's change event offset if available)
3. Call `old_tree.edit(&InputEdit { ... })` with the changed byte range
4. Call `parser.parse(new_source, Some(&old_tree))` — tree-sitter reuses unchanged subtrees
5. Rebuild the symbol cache for this file

This achieves the PRD's `<1ms` re-parse requirement for typical edits (single-function changes). Full re-parse is used when the old tree is unavailable (first parse, or when the change range cannot be determined).

### Initial Scan

`CodeIntel::new()` walks the root directory, filters by supported extensions, and parses all files upfront. Files over a configurable size limit (default 100KB) are skipped with a log warning.

**Directory exclusion:** The initial scan skips directories that should not be parsed:
- `.git/`, `.svn/`, `.hg/` (VCS internals)
- `target/`, `node_modules/`, `__pycache__/`, `.tox/`, `dist/`, `build/` (build artifacts)
- Any directory listed in `.gitignore` (if present, parsed via `ignore` crate or simple glob matching)

This prevents expensive parsing of generated/vendored code and keeps the symbol index focused on project source.

## 6. File Watcher

```rust
// watcher.rs
pub struct FileWatcher {
    watcher: notify::RecommendedWatcher,
    stop_tx: std::sync::mpsc::Sender<()>,  // std::sync, not tokio — watcher runs on std::thread
}
```

Uses `notify` in debounced mode (300ms debounce to coalesce rapid saves).

**Event handling:**
- **Create/Modify** → parse file if extension is supported, update `ParsedFile` entry
- **Delete** → remove from `parsed_files` map
- **Rename** → delete old path + create new path
- Ignores directories, unsupported extensions, and files over size limit

The watcher runs on a dedicated `std::thread` (not tokio) since `notify` uses its own threading model.

## 7. Scope Analysis

Walks the tree-sitter AST from a given position upward to determine what's visible.

**Algorithm:**
1. Find the deepest AST node at `(line, col)`
2. Walk up the tree, collecting enclosing named nodes (function, block, impl, class, module)
3. At each scope level, collect sibling declarations that precede the target position
4. Build `parent_scopes` chain from the walk-up path

**Per-language scope rules:**
- **Rust:** `fn` params + body locals, `impl` methods, `mod` items, `use` imports. Closures capture enclosing scope.
- **TypeScript:** `function`/arrow params + body, `class` members, module-level declarations. `let`/`const` are block-scoped, `var` is function-scoped.
- **Python:** `def` params + body, `class` members, module-level. LEGB rule — we track Local, Enclosing, Global. Skip built-ins.

Each language gets its own scope extraction function (`rust_scope`, `typescript_scope`, `python_scope`) to keep per-language logic isolated and testable.

## 8. Error Handling

```rust
#[derive(Debug, thiserror::Error)]
pub enum IntelError {
    #[error("unsupported language for file: {0}")]
    UnsupportedLanguage(PathBuf),
    #[error("file not found: {0}")]
    FileNotFound(PathBuf),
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

Parse errors are non-fatal. Tree-sitter produces partial trees for malformed code. The parser stores whatever tree it gets and logs a warning. Symbol extraction works on partial trees and returns what it can find.

## 9. Testing Strategy

| Module | Tests | Approach |
|--------|-------|----------|
| parser.rs | Parse known snippets, verify tree non-null, verify node types. Test incremental reparse. | Inline fixture strings |
| symbols.rs | Parse fixture per language, extract symbols, assert names/kinds/ranges | Inline fixtures, one test per language |
| query.rs | Run S-expression queries against fixtures, assert matches | Inline fixtures |
| scope.rs | Parse fixtures with nested scopes, query scope_at various positions | One test function per language |
| watcher.rs | Create CodeIntel, write file to tempdir, wait, assert symbols updated | tempdir + sleep |
| lib.rs | CodeIntel::new on tempdir with mixed-language files, verify full API | Integration test |

Estimated ~25-30 tests. No mock LLM needed — this crate is pure parsing.

## 10. Known Limitations

- **No type inference** — symbols are reported by name and kind, not resolved types.
- **No cross-file resolution** — imports are listed as symbols but not followed. That's Plan 4B (LSP Bridge).
- **Macro-expanded code** — Rust macros are invisible to tree-sitter. `derive` attributes, `macro_rules!` expansions, and proc macros produce no AST nodes.
- **Three languages only** — Rust, TypeScript, Python. The PRD specifies "language grammars loaded dynamically per project" — this is intentionally deferred. Plan 4A uses compile-time grammar crates for simplicity. Dynamic grammar loading (loading `.so`/`.dylib` grammar files at runtime) can be added later by extending the `Language` enum and the grammar loading path without changing the public API.

## 11. Future Integration Points

- **Plan 4B (LSP Bridge):** LSP provides cross-file resolution that tree-sitter cannot. The symbol index from 4A feeds into LSP-aware queries.
- **Plan 4C (Repo Indexer):** Tree-sitter-aware chunking uses the symbol boundaries from this layer to split code at function/class boundaries for embedding.
- **Agent tools:** A future plan adds `find_symbols`, `query_code`, `scope_at` tools to the agent tool registry, wrapping this API.
- **Context assembly:** PRD §11.4 priority #8 — "Files identified by code intelligence" — uses this layer to find callers/callees/type definitions.
