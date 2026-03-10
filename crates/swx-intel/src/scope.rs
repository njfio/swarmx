use std::path::Path;

use crate::languages::Language;
use crate::parser::Parser;
use crate::symbols::{extract_symbols, Symbol};
use crate::{IntelError, IntelResult};

/// Information about the scope at a given source position.
#[derive(Debug, Clone)]
pub struct ScopeInfo {
    /// The innermost symbol that contains the position.
    pub enclosing_symbol: Option<Symbol>,
    /// Symbols visible (defined before) the target position.
    pub visible_symbols: Vec<Symbol>,
    /// Names of enclosing scopes from outermost to innermost.
    pub parent_scopes: Vec<String>,
}

/// Analyze the scope at a specific line and column in a parsed file.
///
/// The file must already be parsed via `parser.parse_file(path)`.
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

    let symbols = extract_symbols(parsed, path);

    let enclosing_symbol = find_enclosing_symbol(&symbols, line, col);

    let visible_symbols = symbols
        .into_iter()
        .filter(|s| {
            s.range.start_line < line
                || (s.range.start_line == line && s.range.start_col <= col)
        })
        .collect();

    let scope_kinds: &[&str] = match parsed.language {
        Language::Rust => &[
            "function_item",
            "impl_item",
            "trait_item",
            "mod_item",
            "source_file",
        ],
        Language::TypeScript | Language::Tsx => &[
            "function_declaration",
            "arrow_function",
            "class_declaration",
            "method_definition",
        ],
        Language::Python => &[
            "function_definition",
            "class_definition",
            "module",
        ],
    };

    let point = tree_sitter::Point::new(line, col);
    let parent_scopes = if let Some(node) = parsed
        .tree
        .root_node()
        .descendant_for_point_range(point, point)
    {
        build_parent_scopes(&node, &parsed.source, scope_kinds)
    } else {
        Vec::new()
    };

    Ok(ScopeInfo {
        enclosing_symbol,
        visible_symbols,
        parent_scopes,
    })
}

/// Find the innermost symbol whose range contains (line, col).
fn find_enclosing_symbol(symbols: &[Symbol], line: usize, col: usize) -> Option<Symbol> {
    symbols
        .iter()
        .filter(|s| {
            let start_ok = s.range.start_line < line
                || (s.range.start_line == line && s.range.start_col <= col);
            let end_ok = s.range.end_line > line
                || (s.range.end_line == line && s.range.end_col >= col);
            start_ok && end_ok
        })
        .min_by_key(|s| {
            (s.range.end_line - s.range.start_line) * 1000
                + s.range.end_col.saturating_sub(s.range.start_col)
        })
        .cloned()
}

/// Walk up from `node` through the AST, collecting names of enclosing scopes.
///
/// Returns scope names from outermost to innermost.
fn build_parent_scopes(
    node: &tree_sitter::Node,
    source: &str,
    scope_kinds: &[&str],
) -> Vec<String> {
    let mut scopes = Vec::new();
    let mut current = Some(*node);

    while let Some(n) = current {
        if scope_kinds.contains(&n.kind()) {
            let name = scope_name_for_node(&n, source);
            scopes.push(name);
        }
        current = n.parent();
    }

    // We collected from innermost to outermost; reverse for outermost-first order.
    scopes.reverse();
    scopes
}

/// Extract a human-readable name for a scope node.
fn scope_name_for_node(node: &tree_sitter::Node, source: &str) -> String {
    // Try common field names that carry the scope's identifier.
    if let Some(name_node) = node.child_by_field_name("name") {
        return source[name_node.byte_range()].to_string();
    }

    // For impl_item, the type field holds the name.
    if node.kind() == "impl_item" {
        if let Some(type_node) = node.child_by_field_name("type") {
            return format!("impl {}", &source[type_node.byte_range()]);
        }
    }

    // Fallback: use the node kind itself.
    node.kind().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::Parser;
    use std::io::Write;
    use tempfile::NamedTempFile;

    fn setup(source: &str, suffix: &str) -> (Parser, std::path::PathBuf) {
        let mut f = NamedTempFile::with_suffix(suffix).unwrap();
        write!(f, "{}", source).unwrap();
        let path = f.path().to_path_buf();
        let parser = Parser::new();
        parser.parse_file(&path).unwrap();
        // Keep the temp file alive by leaking it (tests are short-lived).
        let (_file, pathbuf) = f.into_parts();
        let _ = pathbuf; // NamedTempFile keeps file alive via TempPath
        (parser, path)
    }

    // ── Rust tests ─────────────────────────────────────────────

    #[test]
    fn test_rust_scope_in_function() {
        let source = r#"fn outer() {
    fn inner() {
        let x = 1;
    }
}
"#;
        let (parser, path) = setup(source, ".rs");
        // Line 2: inside `inner`, col 8 → `let x = 1;`
        let info = scope_at(&parser, &path, 2, 8).unwrap();

        // parent_scopes should include both outer and inner function names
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
    fn test_rust_scope_in_impl() {
        let source = r#"struct Foo {}

impl Foo {
    fn bar(&self) {
        let y = 2;
    }
}
"#;
        let (parser, path) = setup(source, ".rs");
        // Line 4: inside `bar` method within `impl Foo`
        let info = scope_at(&parser, &path, 4, 8).unwrap();

        assert!(
            info.parent_scopes.iter().any(|s| s.contains("Foo")),
            "expected scope containing 'Foo' in parent_scopes: {:?}",
            info.parent_scopes
        );

        // The enclosing symbol should be the method `bar`
        assert!(info.enclosing_symbol.is_some());
        assert_eq!(info.enclosing_symbol.as_ref().unwrap().name, "bar");
    }

    // ── TypeScript tests ───────────────────────────────────────

    #[test]
    fn test_typescript_scope_in_class_method() {
        let source = r#"class Greeter {
    greet(name: string): string {
        return "Hello, " + name;
    }
}
"#;
        let (parser, path) = setup(source, ".ts");
        // Line 2: inside `greet` method of `Greeter`
        let info = scope_at(&parser, &path, 2, 8).unwrap();

        assert!(
            info.parent_scopes.iter().any(|s| s == "Greeter"),
            "expected 'Greeter' in parent_scopes: {:?}",
            info.parent_scopes
        );
        assert!(
            info.parent_scopes.iter().any(|s| s == "greet"),
            "expected 'greet' in parent_scopes: {:?}",
            info.parent_scopes
        );
    }

    #[test]
    fn test_typescript_scope_module_level() {
        let source = r#"const MAX = 100;

function helper() {
    return MAX;
}

const result = helper();
"#;
        let (parser, path) = setup(source, ".ts");
        // Line 6: module level, after both MAX and helper are defined
        let info = scope_at(&parser, &path, 6, 0).unwrap();

        // visible_symbols should include MAX and helper (both defined before line 6)
        let visible_names: Vec<&str> = info
            .visible_symbols
            .iter()
            .map(|s| s.name.as_str())
            .collect();
        assert!(
            visible_names.contains(&"MAX"),
            "expected 'MAX' in visible_symbols: {:?}",
            visible_names
        );
        assert!(
            visible_names.contains(&"helper"),
            "expected 'helper' in visible_symbols: {:?}",
            visible_names
        );
    }

    // ── Python tests ───────────────────────────────────────────

    #[test]
    fn test_python_scope_in_method() {
        let source = r#"class MyClass:
    def method(self):
        x = 1
"#;
        let (parser, path) = setup(source, ".py");
        // Line 2: inside `method` of `MyClass`
        let info = scope_at(&parser, &path, 2, 8).unwrap();

        assert!(
            info.parent_scopes.iter().any(|s| s == "method"),
            "expected 'method' in parent_scopes: {:?}",
            info.parent_scopes
        );
        assert!(
            info.parent_scopes.iter().any(|s| s == "MyClass"),
            "expected 'MyClass' in parent_scopes: {:?}",
            info.parent_scopes
        );
    }

    #[test]
    fn test_python_scope_in_nested_function() {
        let source = r#"def outer():
    def inner():
        x = 1
"#;
        let (parser, path) = setup(source, ".py");
        // Line 2: inside `inner` nested within `outer`
        let info = scope_at(&parser, &path, 2, 8).unwrap();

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
}
