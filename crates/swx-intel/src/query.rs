use std::path::{Path, PathBuf};

use tree_sitter::StreamingIterator;

use crate::parser::Parser;
use crate::symbols::Range;
use crate::{IntelError, IntelResult};

/// A single capture from a tree-sitter S-expression query match.
#[derive(Debug, Clone)]
pub struct QueryMatch {
    pub file: PathBuf,
    pub capture_name: String,
    pub text: String,
    pub range: Range,
}

/// Run a tree-sitter S-expression query against parsed files.
///
/// If `path` is `Some`, only the specified file is searched (it must already be
/// parsed). If `path` is `None`, all currently-parsed files are searched.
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
        vec![(cache.keys().find(|k| k.as_path() == p).unwrap(), parsed)]
    } else {
        cache.iter().collect()
    };

    for (file_path, parsed) in files {
        let lang = parsed.language.grammar();
        let query = tree_sitter::Query::new(&lang, pattern)
            .map_err(|e| IntelError::InvalidQuery(format!("{e}")))?;

        let mut cursor = tree_sitter::QueryCursor::new();
        let mut matches =
            cursor.matches(&query, parsed.tree.root_node(), parsed.source.as_bytes());

        while let Some(m) = matches.next() {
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
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn test_query_rust_functions() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "fn alpha() {{}}\nfn beta(x: i32) -> i32 {{ x }}").unwrap();

        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let pattern = "(function_item name: (identifier) @fn_name)";
        let matches = run_query(&parser, pattern, Some(f.path())).unwrap();

        let names: Vec<&str> = matches.iter().map(|m| m.text.as_str()).collect();
        assert_eq!(names, vec!["alpha", "beta"]);
        assert!(matches.iter().all(|m| m.capture_name == "fn_name"));
        assert!(matches.iter().all(|m| m.file == f.path()));
    }

    #[test]
    fn test_query_typescript_classes() {
        let mut f = NamedTempFile::with_suffix(".ts").unwrap();
        write!(
            f,
            "class Foo {{}}\nclass Bar extends Foo {{}}\nfunction baz() {{}}"
        )
        .unwrap();

        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let pattern = "(class_declaration name: (type_identifier) @class_name)";
        let matches = run_query(&parser, pattern, Some(f.path())).unwrap();

        let names: Vec<&str> = matches.iter().map(|m| m.text.as_str()).collect();
        assert_eq!(names, vec!["Foo", "Bar"]);
        assert!(matches.iter().all(|m| m.capture_name == "class_name"));
    }

    #[test]
    fn test_query_python_functions() {
        let mut f = NamedTempFile::with_suffix(".py").unwrap();
        write!(
            f,
            "def hello():\n    pass\n\ndef world(x):\n    return x"
        )
        .unwrap();

        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let pattern = "(function_definition name: (identifier) @fn_name)";
        let matches = run_query(&parser, pattern, Some(f.path())).unwrap();

        let names: Vec<&str> = matches.iter().map(|m| m.text.as_str()).collect();
        assert_eq!(names, vec!["hello", "world"]);
        assert!(matches.iter().all(|m| m.capture_name == "fn_name"));
    }

    #[test]
    fn test_query_invalid_pattern() {
        let mut f = NamedTempFile::with_suffix(".rs").unwrap();
        write!(f, "fn main() {{}}").unwrap();

        let parser = Parser::new();
        parser.parse_file(f.path()).unwrap();

        let result = run_query(&parser, "(nonexistent_node_xyz_999 @cap)", Some(f.path()));
        assert!(
            matches!(result, Err(IntelError::InvalidQuery(_))),
            "expected InvalidQuery error, got: {result:?}"
        );
    }

    #[test]
    fn test_query_all_files() {
        let mut rs = NamedTempFile::with_suffix(".rs").unwrap();
        write!(rs, "fn rust_fn() {{}}").unwrap();

        let mut py = NamedTempFile::with_suffix(".py").unwrap();
        write!(py, "def python_fn():\n    pass").unwrap();

        let parser = Parser::new();
        parser.parse_file(rs.path()).unwrap();
        parser.parse_file(py.path()).unwrap();

        // Query for identifiers — this pattern matches any identifier node in any grammar.
        let pattern = "(identifier) @id";
        let matches = run_query(&parser, pattern, None).unwrap();

        // We should get results from both files.
        let rs_matches: Vec<_> = matches.iter().filter(|m| m.file == rs.path()).collect();
        let py_matches: Vec<_> = matches.iter().filter(|m| m.file == py.path()).collect();

        assert!(
            !rs_matches.is_empty(),
            "expected matches from Rust file, found none"
        );
        assert!(
            !py_matches.is_empty(),
            "expected matches from Python file, found none"
        );

        // Check that specific identifiers appear
        let all_texts: Vec<&str> = matches.iter().map(|m| m.text.as_str()).collect();
        assert!(
            all_texts.contains(&"rust_fn"),
            "expected 'rust_fn' in results: {all_texts:?}"
        );
        assert!(
            all_texts.contains(&"python_fn"),
            "expected 'python_fn' in results: {all_texts:?}"
        );
    }
}
