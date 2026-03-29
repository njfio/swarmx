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
pub(crate) fn extract_symbols(parsed: &ParsedFile, file_path: &Path) -> Vec<Symbol> {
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

/// Extract symbols from a TypeScript or Tsx source file.
fn extract_typescript_symbols(
    parsed: &ParsedFile,
    file_path: &Path,
    language: Language,
) -> Vec<Symbol> {
    let mut symbols = Vec::new();
    let tree = &parsed.tree;
    let root = tree.root_node();
    extract_ts_node(
        &root,
        file_path,
        &parsed.source,
        &mut symbols,
        None,
        language,
    );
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
                    extract_ts_class_members(&body, file_path, source, symbols, name, language);
                }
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
            // Find variable_declarator children and extract their names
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

    // Recurse into children for top-level traversal (skip class bodies, handled above)
    if kind != "class_declaration" {
        for i in 0..node.child_count() {
            if let Some(child) = node.child(i) {
                extract_ts_node(&child, file_path, source, symbols, parent, language);
            }
        }
    }
}

fn extract_ts_class_members(
    body: &tree_sitter::Node,
    file_path: &Path,
    source: &str,
    symbols: &mut Vec<Symbol>,
    class_name: &str,
    language: Language,
) {
    for i in 0..body.child_count() {
        if let Some(child) = body.child(i) {
            let member_kind = child.kind();
            match member_kind {
                "method_definition" => {
                    if let Some(name_node) = child.child_by_field_name("name") {
                        let name = &source[name_node.byte_range()];
                        symbols.push(Symbol {
                            name: name.to_string(),
                            kind: SymbolKind::Method,
                            file: file_path.to_path_buf(),
                            range: Range::from_node(&child),
                            parent: Some(class_name.to_string()),
                            language,
                        });
                    }
                }
                "public_field_definition" | "property_definition" => {
                    if let Some(name_node) = child.child_by_field_name("name") {
                        let name = &source[name_node.byte_range()];
                        symbols.push(Symbol {
                            name: name.to_string(),
                            kind: SymbolKind::Field,
                            file: file_path.to_path_buf(),
                            range: Range::from_node(&child),
                            parent: Some(class_name.to_string()),
                            language,
                        });
                    }
                }
                _ => {}
            }
        }
    }
}

/// Extract symbols from a Python source file.
fn extract_python_symbols(parsed: &ParsedFile, file_path: &Path) -> Vec<Symbol> {
    let mut symbols = Vec::new();
    let tree = &parsed.tree;
    let root = tree.root_node();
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
            return; // Don't recurse into function bodies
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
                // Recurse into class body with class name as parent
                if let Some(body) = node.child_by_field_name("body") {
                    let name_owned = name.to_string();
                    for i in 0..body.child_count() {
                        if let Some(child) = body.child(i) {
                            extract_python_node(
                                &child,
                                file_path,
                                source,
                                symbols,
                                Some(&name_owned),
                            );
                        }
                    }
                }
            }
            return; // Don't recurse again below — body handled above
        }
        "import_statement" => {
            // `import os` → field "name" is a dotted_name
            let name = if let Some(name_node) = node.child_by_field_name("name") {
                source[name_node.byte_range()].to_string()
            } else {
                // Fallback: strip "import " prefix from full text
                let text = &source[node.byte_range()];
                text.strip_prefix("import ").unwrap_or(text).to_string()
            };
            symbols.push(Symbol {
                name,
                kind: SymbolKind::Import,
                file: file_path.to_path_buf(),
                range: Range::from_node(node),
                parent: parent.map(String::from),
                language: Language::Python,
            });
        }
        "import_from_statement" => {
            // `from pathlib import Path` → module_name=pathlib, name=Path
            let module = if let Some(mod_node) = node.child_by_field_name("module_name") {
                source[mod_node.byte_range()].to_string()
            } else {
                // Fallback: parse "from X import Y" from text
                let text = &source[node.byte_range()];
                text.strip_prefix("from ")
                    .and_then(|rest| rest.split_whitespace().next())
                    .unwrap_or(text)
                    .to_string()
            };
            // Get the imported name(s)
            let imported = if let Some(name_node) = node.child_by_field_name("name") {
                source[name_node.byte_range()].to_string()
            } else {
                String::new()
            };
            let display_name = if imported.is_empty() {
                module
            } else {
                format!("{module}.{imported}")
            };
            symbols.push(Symbol {
                name: display_name,
                kind: SymbolKind::Import,
                file: file_path.to_path_buf(),
                range: Range::from_node(node),
                parent: parent.map(String::from),
                language: Language::Python,
            });
        }
        "expression_statement" => {
            // Module-level assignments: `MAX_SIZE = 100`
            // Only treat as Constant when at module level (no parent)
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
                                        range: Range::from_node(node),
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

    // Recurse into children for top-level traversal (skip class bodies, handled above)
    for i in 0..node.child_count() {
        if let Some(child) = node.child(i) {
            extract_python_node(&child, file_path, source, symbols, parent);
        }
    }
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
        let symbols = parse_and_extract("struct Point {\n    x: f64,\n    y: f64,\n}", ".rs");
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Struct && s.name == "Point"));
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
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Impl && s.name == "impl Foo"));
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
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Enum && s.name == "Color"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Trait && s.name == "Drawable"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Constant && s.name == "MAX"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::TypeAlias && s.name == "Result"));
    }

    #[test]
    fn test_rust_use_declaration() {
        let symbols = parse_and_extract("use std::collections::HashMap;", ".rs");
        assert!(symbols.iter().any(|s| s.kind == SymbolKind::Import));
    }

    #[test]
    fn test_typescript_function_and_class() {
        let source = r#"
function greet(name: string): string {
    return `Hello, ${name}`;
}

class Animal {
    species: string;

    constructor(species: string) {
        this.species = species;
    }

    speak(): string {
        return "...";
    }
}
"#;
        let symbols = parse_and_extract(source, ".ts");

        // Function
        let fns: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Function)
            .collect();
        assert_eq!(fns.len(), 1);
        assert_eq!(fns[0].name, "greet");
        assert_eq!(fns[0].language, Language::TypeScript);

        // Class
        let classes: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Struct)
            .collect();
        assert_eq!(classes.len(), 1);
        assert_eq!(classes[0].name, "Animal");

        // Method (constructor + speak)
        let methods: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Method)
            .collect();
        assert_eq!(methods.len(), 2);
        assert_eq!(methods[0].name, "constructor");
        assert_eq!(methods[0].parent.as_deref(), Some("Animal"));
        assert_eq!(methods[1].name, "speak");

        // Field
        let fields: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Field)
            .collect();
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].name, "species");
        assert_eq!(fields[0].parent.as_deref(), Some("Animal"));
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
    Left,
    Right,
}

const MAX_RETRIES = 3;

type StringOrNumber = string | number;
"#;
        let symbols = parse_and_extract(source, ".ts");

        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Trait && s.name == "Printable"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Enum && s.name == "Direction"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::Constant && s.name == "MAX_RETRIES"));
        assert!(symbols
            .iter()
            .any(|s| s.kind == SymbolKind::TypeAlias && s.name == "StringOrNumber"));
    }

    #[test]
    fn test_tsx_component() {
        let source = r#"
function Button({ label }: { label: string }) {
    return <button>{label}</button>;
}

const Card = ({ title }: { title: string }) => {
    return <div>{title}</div>;
};
"#;
        let symbols = parse_and_extract(source, ".tsx");

        // Function component
        let fns: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Function)
            .collect();
        assert_eq!(fns.len(), 1);
        assert_eq!(fns[0].name, "Button");
        assert_eq!(fns[0].language, Language::Tsx);

        // Arrow component via const
        let consts: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Constant)
            .collect();
        assert_eq!(consts.len(), 1);
        assert_eq!(consts[0].name, "Card");
        assert_eq!(consts[0].language, Language::Tsx);
    }

    #[test]
    fn test_typescript_import() {
        let source = r#"
import { useState } from 'react';
import fs from 'fs';
"#;
        let symbols = parse_and_extract(source, ".ts");

        let imports: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Import)
            .collect();
        assert_eq!(imports.len(), 2);
        assert!(imports[0].name.contains("useState"));
        assert!(imports[1].name.contains("fs"));
    }

    #[test]
    fn test_python_function_and_class() {
        let source = r#"
def greet(name):
    return f"Hello, {name}"

class Animal:
    def speak(self):
        return "..."

    def eat(self, food):
        return f"eating {food}"
"#;
        let symbols = parse_and_extract(source, ".py");

        // Top-level function
        let fns: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Function)
            .collect();
        assert_eq!(fns.len(), 1);
        assert_eq!(fns[0].name, "greet");
        assert!(fns[0].parent.is_none());
        assert_eq!(fns[0].language, Language::Python);

        // Class
        let classes: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Struct)
            .collect();
        assert_eq!(classes.len(), 1);
        assert_eq!(classes[0].name, "Animal");

        // Methods inside class
        let methods: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Method)
            .collect();
        assert_eq!(methods.len(), 2);
        assert_eq!(methods[0].name, "speak");
        assert_eq!(methods[0].parent.as_deref(), Some("Animal"));
        assert_eq!(methods[1].name, "eat");
        assert_eq!(methods[1].parent.as_deref(), Some("Animal"));
    }

    #[test]
    fn test_python_imports() {
        let source = r#"
import os
from pathlib import Path
from collections import OrderedDict
"#;
        let symbols = parse_and_extract(source, ".py");

        let imports: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Import)
            .collect();
        assert_eq!(imports.len(), 3);

        // `import os`
        assert_eq!(imports[0].name, "os");
        assert_eq!(imports[0].language, Language::Python);

        // `from pathlib import Path`
        assert_eq!(imports[1].name, "pathlib.Path");

        // `from collections import OrderedDict`
        assert_eq!(imports[2].name, "collections.OrderedDict");
    }

    #[test]
    fn test_python_constant_and_assignment() {
        let source = r#"
MAX_SIZE = 100
DEBUG = True

def helper():
    local_var = 42
"#;
        let symbols = parse_and_extract(source, ".py");

        let consts: Vec<_> = symbols
            .iter()
            .filter(|s| s.kind == SymbolKind::Constant)
            .collect();
        // Only module-level assignments, not `local_var` inside the function
        assert_eq!(consts.len(), 2);
        assert_eq!(consts[0].name, "MAX_SIZE");
        assert_eq!(consts[1].name, "DEBUG");
        assert!(consts[0].parent.is_none());
    }
}
