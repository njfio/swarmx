//! Evolution application and rollback logic.
//!
//! Handles the actual file-level changes for evolution proposals:
//! - Skill edits: apply/revert delta edits to SKILL.md files
//! - Scaffold edits: apply/revert changes to scaffold config files
//!
//! Pure synchronous logic — no async, no IO beyond std::fs.

use std::path::{Path, PathBuf};

use crate::evolution::{EvolutionKind, SafetyTier};

/// Result of applying or rolling back an evolution.
#[derive(Debug, Clone)]
pub struct ApplyResult {
    pub success: bool,
    pub message: String,
    /// Path to backup file (if created).
    pub backup_path: Option<PathBuf>,
}

/// Determines the safety tier for an evolution kind based on config.
pub fn tier_for_kind(kind: EvolutionKind, arbiter_required: &[String]) -> SafetyTier {
    let kind_str = match kind {
        EvolutionKind::SkillEdit => "SkillEdit",
        EvolutionKind::PromptEdit => "PromptEdit",
        EvolutionKind::ToolAdd => "ToolAdd",
        EvolutionKind::WorkflowChange => "WorkflowChange",
        EvolutionKind::SpecChange => "SpecChange",
    };

    if arbiter_required.iter().any(|r| r == kind_str) {
        return SafetyTier::ArbiterApproval;
    }

    match kind {
        EvolutionKind::SkillEdit | EvolutionKind::PromptEdit => SafetyTier::AutoApply,
        EvolutionKind::ToolAdd | EvolutionKind::WorkflowChange => SafetyTier::ProposeTest,
        EvolutionKind::SpecChange => SafetyTier::ArbiterApproval,
    }
}

/// Apply a skill evolution edit.
///
/// `skills_root`: base directory for skills (e.g., `.agents/skills/`)
/// `target`: skill ID (directory name under skills_root)
/// `diff`: the original SKILL.md body (stored for rollback)
/// `new_content`: the proposed new content to write
pub fn apply_skill_evolution(
    skills_root: &Path,
    target: &str,
    new_content: &str,
) -> ApplyResult {
    let skill_md = skills_root.join(target).join("SKILL.md");

    if !skill_md.exists() {
        return ApplyResult {
            success: false,
            message: format!("SKILL.md not found at {}", skill_md.display()),
            backup_path: None,
        };
    }

    // Create backup
    let backup_path = skill_md.with_extension("md.bak");
    if let Err(e) = std::fs::copy(&skill_md, &backup_path) {
        return ApplyResult {
            success: false,
            message: format!("failed to create backup: {e}"),
            backup_path: None,
        };
    }

    // Read existing file to preserve frontmatter
    let existing = match std::fs::read_to_string(&skill_md) {
        Ok(c) => c,
        Err(e) => {
            return ApplyResult {
                success: false,
                message: format!("failed to read SKILL.md: {e}"),
                backup_path: Some(backup_path),
            };
        }
    };

    // Preserve frontmatter, replace body
    let final_content = if let Some(body_start) = find_body_start(&existing) {
        let frontmatter = &existing[..body_start];
        format!("{frontmatter}{new_content}")
    } else {
        new_content.to_string()
    };

    match std::fs::write(&skill_md, &final_content) {
        Ok(()) => ApplyResult {
            success: true,
            message: format!("applied skill evolution to {target}"),
            backup_path: Some(backup_path),
        },
        Err(e) => {
            // Try to restore from backup
            let _ = std::fs::copy(&backup_path, &skill_md);
            ApplyResult {
                success: false,
                message: format!("failed to write SKILL.md: {e}"),
                backup_path: Some(backup_path),
            }
        }
    }
}

/// Apply a scaffold evolution edit.
///
/// `scaffolds_root`: base directory for scaffolds
/// `target`: file path relative to scaffolds_root
/// `action`: "create", "replace", or "append"
/// `content`: the new content
pub fn apply_scaffold_evolution(
    scaffolds_root: &Path,
    target: &str,
    action: &str,
    content: &str,
) -> ApplyResult {
    let path = scaffolds_root.join(target);

    // Create parent directories if needed
    if let Some(parent) = path.parent() {
        if let Err(e) = std::fs::create_dir_all(parent) {
            return ApplyResult {
                success: false,
                message: format!("failed to create parent dir: {e}"),
                backup_path: None,
            };
        }
    }

    // Backup existing file if it exists
    let backup_path = if path.exists() {
        let bak = path.with_extension("bak");
        if let Err(e) = std::fs::copy(&path, &bak) {
            return ApplyResult {
                success: false,
                message: format!("failed to create backup: {e}"),
                backup_path: None,
            };
        }
        Some(bak)
    } else {
        None
    };

    let result = match action {
        "append" => {
            let existing = std::fs::read_to_string(&path).unwrap_or_default();
            let new = if existing.is_empty() {
                content.to_string()
            } else {
                format!("{existing}\n{content}")
            };
            std::fs::write(&path, new)
        }
        _ => std::fs::write(&path, content), // create/replace
    };

    match result {
        Ok(()) => ApplyResult {
            success: true,
            message: format!("applied scaffold evolution to {target}"),
            backup_path,
        },
        Err(e) => {
            // Restore backup
            if let Some(ref bak) = backup_path {
                let _ = std::fs::copy(bak, &path);
            }
            ApplyResult {
                success: false,
                message: format!("failed to write scaffold: {e}"),
                backup_path,
            }
        }
    }
}

/// Rollback a skill evolution by restoring from backup.
pub fn rollback_skill_evolution(skills_root: &Path, target: &str) -> ApplyResult {
    let skill_md = skills_root.join(target).join("SKILL.md");
    let backup = skill_md.with_extension("md.bak");

    if !backup.exists() {
        return ApplyResult {
            success: false,
            message: format!("no backup found at {}", backup.display()),
            backup_path: None,
        };
    }

    match std::fs::copy(&backup, &skill_md) {
        Ok(_) => {
            let _ = std::fs::remove_file(&backup);
            ApplyResult {
                success: true,
                message: format!("rolled back skill evolution for {target}"),
                backup_path: None,
            }
        }
        Err(e) => ApplyResult {
            success: false,
            message: format!("failed to restore backup: {e}"),
            backup_path: Some(backup),
        },
    }
}

/// Rollback a scaffold evolution by restoring from backup.
pub fn rollback_scaffold_evolution(scaffolds_root: &Path, target: &str) -> ApplyResult {
    let path = scaffolds_root.join(target);
    let backup = path.with_extension("bak");

    if !backup.exists() {
        return ApplyResult {
            success: false,
            message: format!("no backup found at {}", backup.display()),
            backup_path: None,
        };
    }

    match std::fs::copy(&backup, &path) {
        Ok(_) => {
            let _ = std::fs::remove_file(&backup);
            ApplyResult {
                success: true,
                message: format!("rolled back scaffold evolution for {target}"),
                backup_path: None,
            }
        }
        Err(e) => ApplyResult {
            success: false,
            message: format!("failed to restore backup: {e}"),
            backup_path: Some(backup),
        },
    }
}

/// Find the byte offset where the body starts (after frontmatter).
fn find_body_start(content: &str) -> Option<usize> {
    if let Some(first) = content.find("---") {
        let rest = &content[first + 3..];
        if let Some(second) = rest.find("---") {
            let end = first + 3 + second + 3;
            // Skip any whitespace/newlines after closing ---
            let remaining = &content[end..];
            let trimmed_start = remaining.len() - remaining.trim_start().len();
            return Some(end + trimmed_start);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tier_defaults_for_skill_edit() {
        assert_eq!(
            tier_for_kind(EvolutionKind::SkillEdit, &[]),
            SafetyTier::AutoApply
        );
    }

    #[test]
    fn tier_defaults_for_spec_change() {
        assert_eq!(
            tier_for_kind(EvolutionKind::SpecChange, &[]),
            SafetyTier::ArbiterApproval
        );
    }

    #[test]
    fn tier_override_by_config() {
        let required = vec!["SkillEdit".to_string()];
        assert_eq!(
            tier_for_kind(EvolutionKind::SkillEdit, &required),
            SafetyTier::ArbiterApproval
        );
    }

    #[test]
    fn tier_tool_add_is_propose_test() {
        assert_eq!(
            tier_for_kind(EvolutionKind::ToolAdd, &[]),
            SafetyTier::ProposeTest
        );
    }

    #[test]
    fn apply_skill_evolution_creates_backup() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("my-skill");
        std::fs::create_dir_all(&skill_dir).unwrap();
        std::fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: my-skill\n---\n\nOriginal body",
        )
        .unwrap();

        let result = apply_skill_evolution(dir.path(), "my-skill", "New body");
        assert!(result.success);
        assert!(result.backup_path.is_some());

        let content = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
        assert!(content.contains("New body"));
        assert!(content.contains("---\nname: my-skill\n---"));

        let backup = std::fs::read_to_string(skill_dir.join("SKILL.md.bak")).unwrap();
        assert!(backup.contains("Original body"));
    }

    #[test]
    fn apply_skill_evolution_missing_skill() {
        let dir = tempfile::tempdir().unwrap();
        let result = apply_skill_evolution(dir.path(), "nonexistent", "content");
        assert!(!result.success);
        assert!(result.message.contains("not found"));
    }

    #[test]
    fn apply_scaffold_create() {
        let dir = tempfile::tempdir().unwrap();
        let result =
            apply_scaffold_evolution(dir.path(), "prompts/system.md", "create", "new prompt");
        assert!(result.success);
        let content =
            std::fs::read_to_string(dir.path().join("prompts/system.md")).unwrap();
        assert_eq!(content, "new prompt");
    }

    #[test]
    fn apply_scaffold_append() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.toml");
        std::fs::write(&path, "line1").unwrap();

        let result = apply_scaffold_evolution(dir.path(), "config.toml", "append", "line2");
        assert!(result.success);
        let content = std::fs::read_to_string(&path).unwrap();
        assert_eq!(content, "line1\nline2");
    }

    #[test]
    fn apply_scaffold_replace_with_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("workflow.toml");
        std::fs::write(&path, "original").unwrap();

        let result = apply_scaffold_evolution(dir.path(), "workflow.toml", "replace", "new");
        assert!(result.success);
        assert!(result.backup_path.is_some());

        let content = std::fs::read_to_string(&path).unwrap();
        assert_eq!(content, "new");
        let backup =
            std::fs::read_to_string(dir.path().join("workflow.bak")).unwrap();
        assert_eq!(backup, "original");
    }

    #[test]
    fn rollback_skill_evolution_restores() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("my-skill");
        std::fs::create_dir_all(&skill_dir).unwrap();
        std::fs::write(skill_dir.join("SKILL.md"), "modified").unwrap();
        std::fs::write(skill_dir.join("SKILL.md.bak"), "original").unwrap();

        let result = rollback_skill_evolution(dir.path(), "my-skill");
        assert!(result.success);

        let content = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
        assert_eq!(content, "original");
        assert!(!skill_dir.join("SKILL.md.bak").exists());
    }

    #[test]
    fn rollback_skill_no_backup() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("my-skill");
        std::fs::create_dir_all(&skill_dir).unwrap();
        std::fs::write(skill_dir.join("SKILL.md"), "content").unwrap();

        let result = rollback_skill_evolution(dir.path(), "my-skill");
        assert!(!result.success);
        assert!(result.message.contains("no backup"));
    }

    #[test]
    fn rollback_scaffold_restores() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("config.toml"), "modified").unwrap();
        std::fs::write(dir.path().join("config.bak"), "original").unwrap();

        let result = rollback_scaffold_evolution(dir.path(), "config.toml");
        assert!(result.success);

        let content =
            std::fs::read_to_string(dir.path().join("config.toml")).unwrap();
        assert_eq!(content, "original");
        assert!(!dir.path().join("config.bak").exists());
    }

    #[test]
    fn find_body_start_with_frontmatter() {
        let content = "---\nname: test\n---\n\nBody here";
        let pos = find_body_start(content).unwrap();
        assert_eq!(&content[pos..], "Body here");
    }

    #[test]
    fn find_body_start_no_frontmatter() {
        let content = "Just body text";
        assert!(find_body_start(content).is_none());
    }
}
