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
#[derive(Default)]
pub struct Parser {
    cache: FileCache,
}

impl Parser {
    pub fn new() -> Self {
        Self {
            cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub(crate) fn cache(&self) -> FileCache {
        Arc::clone(&self.cache)
    }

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

        // Do not pass old_tree: without providing InputEdit information,
        // incremental parsing can yield byte ranges that exceed the new
        // source length. Always do a full fresh parse.
        let tree = ts_parser
            .parse(source, None)
            .ok_or_else(|| {
                IntelError::ParseFailed(format!(
                    "tree-sitter returned None for {}",
                    path.display()
                ))
            })?;

        let parsed = ParsedFile {
            tree,
            source: source.to_string(),
            language,
        };

        let mut cache = self.cache.write().unwrap();
        cache.insert(path.to_path_buf(), parsed);
        Ok(())
    }

    pub fn is_parsed(&self, path: &Path) -> bool {
        let cache = self.cache.read().unwrap();
        cache.contains_key(path)
    }

    pub(crate) fn read_cache(
        &self,
    ) -> std::sync::RwLockReadGuard<'_, HashMap<PathBuf, ParsedFile>> {
        self.cache.read().unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Seek, Write};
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
