use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tracing::info;

const ARTIFACT_FILES: &[(&str, &str)] = &[
    ("spec", "spec.md"),
    ("spec_manifest", "spec.contracts.json"),
    ("architecture", "architecture.md"),
    ("architecture_manifest", "architecture.contracts.json"),
    ("plan", "plan.md"),
    ("data_design", "data-design.md"),
    ("api_contract", "api-contracts.md"),
];

pub fn planning_docs_dir_relative() -> PathBuf {
    PathBuf::from(".swx").join("runtime-docs")
}

pub fn legacy_planning_docs_dir_relative() -> PathBuf {
    PathBuf::from(".swx").join("docs")
}

pub fn artifact_relative_path(artifact_type: &str) -> Option<PathBuf> {
    ARTIFACT_FILES
        .iter()
        .find(|(kind, _)| *kind == artifact_type)
        .map(|(_, filename)| planning_docs_dir_relative().join(filename))
}

pub fn legacy_artifact_relative_path(artifact_type: &str) -> Option<PathBuf> {
    ARTIFACT_FILES
        .iter()
        .find(|(kind, _)| *kind == artifact_type)
        .map(|(_, filename)| legacy_planning_docs_dir_relative().join(filename))
}

pub fn artifact_path_for_type(worktree_path: &Path, artifact_type: &str) -> Option<PathBuf> {
    artifact_relative_path(artifact_type).map(|rel| worktree_path.join(rel))
}

pub fn artifact_candidate_paths_for_type(
    worktree_path: &Path,
    artifact_type: &str,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(path) = artifact_path_for_type(worktree_path, artifact_type) {
        candidates.push(path);
    }
    if let Some(legacy_relative) = legacy_artifact_relative_path(artifact_type) {
        candidates.push(worktree_path.join(legacy_relative));
    }
    candidates
}

/// Materialize planning artifacts as files in `{worktree}/.swx/runtime-docs/`.
pub fn materialize_artifacts(
    worktree_path: &Path,
    artifacts: &HashMap<String, String>,
) -> std::io::Result<Vec<PathBuf>> {
    let docs_dir = worktree_path.join(planning_docs_dir_relative());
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
        assert!(dir.path().join(".swx/runtime-docs/spec.md").exists());
        assert!(dir
            .path()
            .join(".swx/runtime-docs/architecture.md")
            .exists());

        let content =
            std::fs::read_to_string(dir.path().join(".swx/runtime-docs/spec.md")).unwrap();
        assert_eq!(content, "# Spec\nContent here");
    }

    #[test]
    fn materialize_skips_missing_types() {
        let dir = tempfile::tempdir().unwrap();
        let mut artifacts = HashMap::new();
        artifacts.insert("spec".to_string(), "content".to_string());

        let written = materialize_artifacts(dir.path(), &artifacts).unwrap();
        assert_eq!(written.len(), 1);
        assert!(!dir
            .path()
            .join(".swx/runtime-docs/architecture.md")
            .exists());
    }

    #[test]
    fn artifact_relative_path_maps_known_type() {
        assert_eq!(
            artifact_relative_path("spec").unwrap(),
            PathBuf::from(".swx").join("runtime-docs").join("spec.md")
        );
        assert!(artifact_relative_path("unknown").is_none());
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
