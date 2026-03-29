use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tracing::info;

const ARTIFACT_FILES: &[(&str, &str)] = &[
    ("spec", "spec.md"),
    ("architecture", "architecture.md"),
    ("plan", "plan.md"),
    ("data_design", "data-design.md"),
    ("api_contract", "api-contracts.md"),
];

/// Materialize planning artifacts as files in `{worktree}/.swx/docs/`.
pub fn materialize_artifacts(
    worktree_path: &Path,
    artifacts: &HashMap<String, String>,
) -> std::io::Result<Vec<PathBuf>> {
    let docs_dir = worktree_path.join(".swx").join("docs");
    std::fs::create_dir_all(&docs_dir)?;

    let mut written = Vec::new();
    for (artifact_type, filename) in ARTIFACT_FILES {
        if let Some(content) = artifacts.get(*artifact_type) {
            let path = docs_dir.join(filename);
            std::fs::write(&path, content)?;
            info!(path = %path.display(), "materialized planning artifact");
            written.push(path);
        }
    }
    Ok(written)
}

/// Extract acceptance criteria section from spec content.
pub fn extract_acceptance_criteria(spec_content: &str) -> Option<String> {
    extract_section(spec_content, "Acceptance Criteria")
}

/// Extract a named section from markdown content.
pub fn extract_section(content: &str, section_name: &str) -> Option<String> {
    let marker = format!("## {}", section_name);
    let start = content.find(&marker)?;
    let after_header = &content[start + marker.len()..];
    let end = after_header.find("\n## ").unwrap_or(after_header.len());
    let section = after_header[..end].trim().to_string();
    if section.is_empty() {
        None
    } else {
        Some(section)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn materialize_creates_files() {
        let dir = tempfile::tempdir().unwrap();
        let mut artifacts = HashMap::new();
        artifacts.insert("spec".to_string(), "# Spec\nContent here".to_string());
        artifacts.insert(
            "architecture".to_string(),
            "# Arch\nDesign here".to_string(),
        );

        let written = materialize_artifacts(dir.path(), &artifacts).unwrap();
        assert_eq!(written.len(), 2);
        assert!(dir.path().join(".swx/docs/spec.md").exists());
        assert!(dir.path().join(".swx/docs/architecture.md").exists());

        let content = std::fs::read_to_string(dir.path().join(".swx/docs/spec.md")).unwrap();
        assert_eq!(content, "# Spec\nContent here");
    }

    #[test]
    fn materialize_skips_missing_types() {
        let dir = tempfile::tempdir().unwrap();
        let mut artifacts = HashMap::new();
        artifacts.insert("spec".to_string(), "content".to_string());

        let written = materialize_artifacts(dir.path(), &artifacts).unwrap();
        assert_eq!(written.len(), 1);
        assert!(!dir.path().join(".swx/docs/architecture.md").exists());
    }

    #[test]
    fn extract_acceptance_criteria_works() {
        let spec = "## Scope\nIn scope: X\n\n## Acceptance Criteria\n1. Must do X\n2. Must do Y\n\n## Edge Cases\n- Empty input";
        let criteria = extract_acceptance_criteria(spec).unwrap();
        assert!(criteria.contains("1. Must do X"));
        assert!(criteria.contains("2. Must do Y"));
        assert!(!criteria.contains("Edge Cases"));
    }

    #[test]
    fn extract_acceptance_criteria_none() {
        let spec = "## Scope\nJust scope, no acceptance criteria";
        assert!(extract_acceptance_criteria(spec).is_none());
    }

    #[test]
    fn extract_section_works() {
        let content =
            "## Approach\nDo X\n\n## Contracts\ninterface Foo { bar: string }\n\n## Risks\nNone";
        let contracts = extract_section(content, "Contracts").unwrap();
        assert!(contracts.contains("interface Foo"));
        assert!(!contracts.contains("Risks"));
    }
}
