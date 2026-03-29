use std::path::PathBuf;

/// A location in a source file (0-indexed line/col).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LspLocation {
    pub file: PathBuf,
    pub line: usize,
    pub col: usize,
}

/// A text edit proposed by rename.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LspTextEdit {
    pub file: PathBuf,
    pub start_line: usize,
    pub start_col: usize,
    pub end_line: usize,
    pub end_col: usize,
    pub new_text: String,
}

/// A diagnostic (error/warning) from the language server.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LspDiagnostic {
    pub file: PathBuf,
    pub line: usize,
    pub col: usize,
    pub severity: DiagnosticSeverity,
    pub message: String,
    pub code: Option<String>,
}

/// Severity level for diagnostics.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Information,
    Hint,
}

// --- Internal helper ---

/// Convert an lsp_types::Uri (file:// scheme) to a PathBuf.
/// Uses the `url` crate for robust parsing and `to_file_path()`.
fn uri_to_path(uri: &lsp_types::Uri) -> Option<PathBuf> {
    let url = url::Url::parse(uri.as_str()).ok()?;
    url.to_file_path().ok()
}

// --- Conversion from lsp-types ---

impl LspLocation {
    /// Convert from lsp_types::Location, resolving the URI to a file path.
    pub fn from_lsp(loc: &lsp_types::Location) -> Option<Self> {
        let file = uri_to_path(&loc.uri)?;
        Some(Self {
            file,
            line: loc.range.start.line as usize,
            col: loc.range.start.character as usize,
        })
    }
}

impl LspTextEdit {
    /// Convert from a (uri, lsp_types::TextEdit) pair.
    pub fn from_lsp(uri: &lsp_types::Uri, edit: &lsp_types::TextEdit) -> Option<Self> {
        let file = uri_to_path(uri)?;
        Some(Self {
            file,
            start_line: edit.range.start.line as usize,
            start_col: edit.range.start.character as usize,
            end_line: edit.range.end.line as usize,
            end_col: edit.range.end.character as usize,
            new_text: edit.new_text.clone(),
        })
    }
}

impl DiagnosticSeverity {
    /// Convert from lsp_types::DiagnosticSeverity.
    pub fn from_lsp(severity: lsp_types::DiagnosticSeverity) -> Self {
        match severity {
            lsp_types::DiagnosticSeverity::ERROR => DiagnosticSeverity::Error,
            lsp_types::DiagnosticSeverity::WARNING => DiagnosticSeverity::Warning,
            lsp_types::DiagnosticSeverity::INFORMATION => DiagnosticSeverity::Information,
            lsp_types::DiagnosticSeverity::HINT => DiagnosticSeverity::Hint,
            _ => DiagnosticSeverity::Warning,
        }
    }
}

impl LspDiagnostic {
    /// Convert from lsp_types diagnostic + file URI.
    pub fn from_lsp(uri: &lsp_types::Uri, diag: &lsp_types::Diagnostic) -> Option<Self> {
        let file = uri_to_path(uri)?;
        let severity = diag
            .severity
            .map(DiagnosticSeverity::from_lsp)
            .unwrap_or(DiagnosticSeverity::Warning);
        let code = diag.code.as_ref().map(|c| match c {
            lsp_types::NumberOrString::Number(n) => n.to_string(),
            lsp_types::NumberOrString::String(s) => s.clone(),
        });
        Some(Self {
            file,
            line: diag.range.start.line as usize,
            col: diag.range.start.character as usize,
            severity,
            message: diag.message.clone(),
            code,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    fn make_uri(path: &str) -> lsp_types::Uri {
        let url = url::Url::from_file_path(path).unwrap();
        lsp_types::Uri::from_str(url.as_str()).unwrap()
    }

    #[test]
    fn test_location_from_lsp() {
        let uri = make_uri("/tmp/test.rs");
        let loc = lsp_types::Location {
            uri,
            range: lsp_types::Range {
                start: lsp_types::Position {
                    line: 10,
                    character: 5,
                },
                end: lsp_types::Position {
                    line: 10,
                    character: 15,
                },
            },
        };
        let result = LspLocation::from_lsp(&loc).unwrap();
        assert_eq!(result.file, PathBuf::from("/tmp/test.rs"));
        assert_eq!(result.line, 10);
        assert_eq!(result.col, 5);
    }

    #[test]
    fn test_text_edit_from_lsp() {
        let uri = make_uri("/tmp/test.rs");
        let edit = lsp_types::TextEdit {
            range: lsp_types::Range {
                start: lsp_types::Position {
                    line: 5,
                    character: 0,
                },
                end: lsp_types::Position {
                    line: 5,
                    character: 10,
                },
            },
            new_text: "new_name".to_string(),
        };
        let result = LspTextEdit::from_lsp(&uri, &edit).unwrap();
        assert_eq!(result.start_line, 5);
        assert_eq!(result.end_col, 10);
        assert_eq!(result.new_text, "new_name");
    }

    #[test]
    fn test_diagnostic_from_lsp() {
        let uri = make_uri("/tmp/test.rs");
        let diag = lsp_types::Diagnostic {
            range: lsp_types::Range {
                start: lsp_types::Position {
                    line: 3,
                    character: 0,
                },
                end: lsp_types::Position {
                    line: 3,
                    character: 20,
                },
            },
            severity: Some(lsp_types::DiagnosticSeverity::ERROR),
            code: Some(lsp_types::NumberOrString::String("E0308".to_string())),
            message: "mismatched types".to_string(),
            ..Default::default()
        };
        let result = LspDiagnostic::from_lsp(&uri, &diag).unwrap();
        assert_eq!(result.severity, DiagnosticSeverity::Error);
        assert_eq!(result.code.as_deref(), Some("E0308"));
        assert_eq!(result.message, "mismatched types");
    }

    #[test]
    fn test_diagnostic_severity_conversion() {
        assert_eq!(
            DiagnosticSeverity::from_lsp(lsp_types::DiagnosticSeverity::ERROR),
            DiagnosticSeverity::Error
        );
        assert_eq!(
            DiagnosticSeverity::from_lsp(lsp_types::DiagnosticSeverity::WARNING),
            DiagnosticSeverity::Warning
        );
        assert_eq!(
            DiagnosticSeverity::from_lsp(lsp_types::DiagnosticSeverity::INFORMATION),
            DiagnosticSeverity::Information
        );
        assert_eq!(
            DiagnosticSeverity::from_lsp(lsp_types::DiagnosticSeverity::HINT),
            DiagnosticSeverity::Hint
        );
    }
}
