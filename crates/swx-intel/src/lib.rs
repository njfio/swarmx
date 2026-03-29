pub mod languages;
pub mod parser;
pub mod query;
pub mod scope;
pub mod symbols;
pub(crate) mod watcher;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub use languages::Language;
pub use query::QueryMatch;
pub use scope::ScopeInfo;
pub use symbols::{Range, Symbol, SymbolKind};

pub type IntelResult<T> = Result<T, IntelError>;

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

// ── CodeIntel facade ─────────────────────────────────────────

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
const MAX_SCAN_FILE_SIZE: u64 = 100 * 1024;

/// High-level facade that composes the parser, watcher, query, scope, and
/// symbol modules into a single entry point for code intelligence.
pub struct CodeIntel {
    parser: parser::Parser,
    watcher: Mutex<Option<watcher::FileWatcher>>,
    root: PathBuf,
}

impl CodeIntel {
    /// Create a new `CodeIntel` instance rooted at `root`.
    ///
    /// Scans the directory tree (skipping excluded dirs and large files),
    /// parses every supported file, and starts a file-system watcher that
    /// keeps the cache up to date.
    pub fn new(root: PathBuf) -> IntelResult<Self> {
        let parser = parser::Parser::new();
        Self::scan_directory(&parser, &root)?;
        let watcher = Mutex::new(Some(watcher::FileWatcher::start(&root, parser.cache())?));
        Ok(Self {
            parser,
            watcher,
            root,
        })
    }

    /// Create a `CodeIntel` instance **without** a file-system watcher.
    ///
    /// Useful for testing or one-shot analysis where live updates are not needed.
    pub fn without_watcher(root: PathBuf) -> IntelResult<Self> {
        let parser = parser::Parser::new();
        Self::scan_directory(&parser, &root)?;
        Ok(Self {
            parser,
            watcher: Mutex::new(None),
            root,
        })
    }

    /// Recursively walk `root`, skipping excluded directories and files
    /// larger than [`MAX_SCAN_FILE_SIZE`], and parse every supported file.
    fn scan_directory(parser: &parser::Parser, root: &Path) -> IntelResult<()> {
        let mut stack = vec![root.to_path_buf()];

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

                // Skip unsupported extensions early
                if Language::from_extension(&path).is_none() {
                    continue;
                }

                // Skip files that are too large
                if let Ok(meta) = std::fs::metadata(&path) {
                    if meta.len() > MAX_SCAN_FILE_SIZE {
                        tracing::warn!(
                            "skipping large file: {} ({} bytes)",
                            path.display(),
                            meta.len()
                        );
                        continue;
                    }
                }

                // Best-effort: skip files that fail to parse
                if let Err(e) = parser.parse_file(&path) {
                    tracing::warn!("failed to parse {}: {e}", path.display());
                }
            }
        }

        Ok(())
    }

    /// Return a reference to the project root.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Parse (or re-parse) a single file into the cache.
    pub fn parse_file(&self, path: &Path) -> IntelResult<()> {
        self.parser.parse_file(path)
    }

    /// Return the symbols defined in a single cached file.
    pub fn symbols(&self, path: &Path) -> IntelResult<Vec<Symbol>> {
        let cache = self.parser.read_cache();
        let parsed = cache
            .get(path)
            .ok_or_else(|| IntelError::NotParsed(path.to_path_buf()))?;
        Ok(symbols::extract_symbols(parsed, path))
    }

    /// Return symbols from **all** cached files, optionally filtered by kind.
    pub fn all_symbols(&self, filter: Option<SymbolKind>) -> Vec<Symbol> {
        let cache = self.parser.read_cache();
        let mut result = Vec::new();
        for (path, parsed) in cache.iter() {
            let syms = symbols::extract_symbols(parsed, path);
            match filter {
                Some(kind) => result.extend(syms.into_iter().filter(|s| s.kind == kind)),
                None => result.extend(syms),
            }
        }
        result
    }

    /// Find symbols whose name contains `pattern` (case-insensitive substring match).
    pub fn find_symbols(&self, pattern: &str) -> Vec<Symbol> {
        let lower = pattern.to_lowercase();
        let cache = self.parser.read_cache();
        let mut result = Vec::new();
        for (path, parsed) in cache.iter() {
            let syms = symbols::extract_symbols(parsed, path);
            result.extend(
                syms.into_iter()
                    .filter(|s| s.name.to_lowercase().contains(&lower)),
            );
        }
        result
    }

    /// Run a tree-sitter S-expression query.
    ///
    /// If `path` is `Some`, only that file is searched (it must be cached).
    /// If `path` is `None`, all cached files are searched.
    pub fn query(&self, pattern: &str, path: Option<&Path>) -> IntelResult<Vec<QueryMatch>> {
        query::run_query(&self.parser, pattern, path)
    }

    /// Return scope information at a specific position in a cached file.
    pub fn scope_at(&self, path: &Path, line: usize, col: usize) -> IntelResult<ScopeInfo> {
        scope::scope_at(&self.parser, path, line, col)
    }

    /// Stop the file-system watcher (if running). The watcher is dropped.
    pub fn stop(&self) {
        self.watcher.lock().unwrap().take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn test_codeintel_new_scans_directory() {
        let dir = tempdir().unwrap();

        // Create supported files
        fs::write(dir.path().join("main.rs"), "fn main() {}").unwrap();
        fs::write(dir.path().join("lib.py"), "def helper():\n    pass").unwrap();
        fs::write(dir.path().join("app.ts"), "function run(): void {}").unwrap();

        // Create unsupported file
        fs::write(dir.path().join("readme.txt"), "hello world").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        // Supported files should be parsed
        let rs_path = dir.path().join("main.rs");
        let py_path = dir.path().join("lib.py");
        let ts_path = dir.path().join("app.ts");

        assert!(intel.symbols(&rs_path).is_ok(), "main.rs should be parsed");
        assert!(intel.symbols(&py_path).is_ok(), "lib.py should be parsed");
        assert!(intel.symbols(&ts_path).is_ok(), "app.ts should be parsed");

        // Unsupported file should NOT be parsed
        let txt_path = dir.path().join("readme.txt");
        assert!(
            matches!(intel.symbols(&txt_path), Err(IntelError::NotParsed(_))),
            "readme.txt should not be parsed"
        );
    }

    #[test]
    fn test_codeintel_excludes_directories() {
        let dir = tempdir().unwrap();

        // Create a file in an excluded directory
        let target_dir = dir.path().join("target");
        fs::create_dir(&target_dir).unwrap();
        fs::write(target_dir.join("generated.rs"), "fn generated() {}").unwrap();

        // Create a file in a non-excluded directory
        fs::write(dir.path().join("src.rs"), "fn real() {}").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        // The file inside target/ should NOT be parsed
        let gen_path = target_dir.join("generated.rs");
        assert!(
            matches!(intel.symbols(&gen_path), Err(IntelError::NotParsed(_))),
            "files in target/ should be excluded"
        );

        // The file at root should be parsed
        let src_path = dir.path().join("src.rs");
        assert!(intel.symbols(&src_path).is_ok(), "src.rs should be parsed");
    }

    #[test]
    fn test_codeintel_find_symbols() {
        let dir = tempdir().unwrap();
        fs::write(
            dir.path().join("example.rs"),
            "fn my_function() {}\nfn another_func() {}\nstruct MyStruct {}",
        )
        .unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        // Case-insensitive substring match
        let results = intel.find_symbols("my");
        let names: Vec<&str> = results.iter().map(|s| s.name.as_str()).collect();
        assert!(
            names.contains(&"my_function"),
            "should find my_function: {names:?}"
        );
        assert!(
            names.contains(&"MyStruct"),
            "should find MyStruct (case-insensitive): {names:?}"
        );
        assert!(
            !names.contains(&"another_func"),
            "should not match another_func: {names:?}"
        );
    }

    #[test]
    fn test_codeintel_query() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("funcs.rs"), "fn alpha() {}\nfn beta() {}").unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let path = dir.path().join("funcs.rs");
        let matches = intel
            .query("(function_item name: (identifier) @fn_name)", Some(&path))
            .unwrap();

        let names: Vec<&str> = matches.iter().map(|m| m.text.as_str()).collect();
        assert_eq!(names, vec!["alpha", "beta"]);
    }

    #[test]
    fn test_codeintel_scope_at() {
        let dir = tempdir().unwrap();
        let source = "fn outer() {\n    fn inner() {\n        let x = 1;\n    }\n}\n";
        fs::write(dir.path().join("scope.rs"), source).unwrap();

        let intel = CodeIntel::without_watcher(dir.path().to_path_buf()).unwrap();

        let path = dir.path().join("scope.rs");
        let info = intel.scope_at(&path, 2, 8).unwrap();

        assert!(
            info.parent_scopes.iter().any(|s| s == "inner"),
            "expected 'inner' in parent_scopes: {:?}",
            info.parent_scopes
        );
        assert!(
            info.parent_scopes.iter().any(|s| s == "outer"),
            "expected 'outer' in parent_scopes: {:?}",
            info.parent_scopes
        );
    }

    #[test]
    fn test_codeintel_stop() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("stop.rs"), "fn x() {}").unwrap();

        let intel = CodeIntel::new(dir.path().to_path_buf()).unwrap();
        assert!(
            intel.watcher.lock().unwrap().is_some(),
            "watcher should be active after new()"
        );

        intel.stop();
        assert!(
            intel.watcher.lock().unwrap().is_none(),
            "watcher should be None after stop()"
        );
    }
}
