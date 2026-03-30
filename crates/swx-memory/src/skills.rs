use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use swx_core::skill::SkillTrigger;

use crate::MemoryError;

/// Metadata for a discoverable skill (Stage 1: Discovery).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub trigger: Option<String>,
    pub version: u32,
    pub path: PathBuf,
    pub scripts: Vec<PathBuf>,
    pub references: Vec<PathBuf>,
    pub success_rate: Option<f32>,
    pub invocation_count: u32,
}

/// YAML frontmatter from SKILL.md.
#[derive(Debug, Deserialize)]
struct SkillFrontmatter {
    name: String,
    description: String,
    #[serde(default)]
    owner: Option<String>,
    #[serde(default)]
    trigger: Option<String>,
    #[serde(default)]
    triggers: Vec<String>,
    #[serde(default = "default_version")]
    version: u32,
}

fn default_version() -> u32 {
    1
}

#[derive(Clone)]
pub struct SkillRegistry {
    skills: HashMap<String, SkillMeta>,
}

impl SkillRegistry {
    fn sorted_skills<'a>(iter: impl Iterator<Item = &'a SkillMeta>) -> Vec<&'a SkillMeta> {
        let mut skills: Vec<&SkillMeta> = iter.collect();
        skills.sort_by(|a, b| a.id.cmp(&b.id));
        skills
    }

    /// Load skills from global and project skill directories.
    /// Project skills override global skills with the same ID.
    pub fn load(global_path: &Path, project_path: Option<&Path>) -> Result<Self, MemoryError> {
        let mut skills = HashMap::new();

        // Load global skills first.
        if global_path.is_dir() {
            Self::load_from_dir(global_path, &mut skills)?;
        }

        // Project skills override global.
        if let Some(pp) = project_path {
            if pp.is_dir() {
                Self::load_from_dir(pp, &mut skills)?;
            }
        }

        debug!("loaded {} skills", skills.len());
        Ok(Self { skills })
    }

    fn load_from_dir(
        dir: &Path,
        skills: &mut HashMap<String, SkillMeta>,
    ) -> Result<(), MemoryError> {
        let entries = std::fs::read_dir(dir).map_err(|e| {
            MemoryError::SkillError(format!("failed to read {}: {e}", dir.display()))
        })?;

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }

            let skill_md = path.join("SKILL.md");
            if !skill_md.exists() {
                continue;
            }

            match Self::parse_skill_md(&skill_md) {
                Ok(meta) => {
                    debug!("loaded skill: {}", meta.id);
                    skills.insert(meta.id.clone(), meta);
                }
                Err(e) => {
                    warn!("failed to parse {}: {e}", skill_md.display());
                }
            }
        }

        Ok(())
    }

    fn parse_skill_md(path: &Path) -> Result<SkillMeta, MemoryError> {
        let content = std::fs::read_to_string(path).map_err(|e| {
            MemoryError::SkillError(format!("failed to read {}: {e}", path.display()))
        })?;

        // Extract YAML frontmatter between --- delimiters.
        let frontmatter = Self::extract_frontmatter(&content).ok_or_else(|| {
            MemoryError::SkillError(format!("no YAML frontmatter in {}", path.display()))
        })?;

        let fm: SkillFrontmatter = serde_yaml::from_str(&frontmatter)
            .map_err(|e| MemoryError::SkillError(format!("frontmatter parse error: {e}")))?;

        // Skill ID is the directory name.
        let skill_dir = path.parent().unwrap_or(Path::new("."));
        let id = skill_dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        // Scan scripts/ and references/ directories.
        let scripts = Self::list_dir_entries(&skill_dir.join("scripts"));
        let references = Self::list_dir_entries(&skill_dir.join("references"));

        let owner = Self::normalize_agent_identifier(fm.owner.as_deref().unwrap_or("any"));
        let trigger = Self::normalize_trigger(&fm)?;

        Ok(SkillMeta {
            id,
            name: fm.name,
            description: fm.description,
            owner,
            trigger,
            version: fm.version,
            path: path.to_path_buf(),
            scripts,
            references,
            success_rate: None,
            invocation_count: 0,
        })
    }

    fn list_dir_entries(dir: &Path) -> Vec<PathBuf> {
        if !dir.is_dir() {
            return Vec::new();
        }
        std::fs::read_dir(dir)
            .ok()
            .map(|entries| {
                entries
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| p.is_file())
                    .collect()
            })
            .unwrap_or_default()
    }

    fn extract_frontmatter(content: &str) -> Option<String> {
        let content = content.trim();
        if !content.starts_with("---") {
            return None;
        }
        let rest = &content[3..];
        let end = rest.find("---")?;
        Some(rest[..end].trim().to_string())
    }

    fn normalize_agent_identifier(value: &str) -> String {
        let normalized = value.trim().trim_start_matches('@').to_ascii_lowercase();
        if normalized.is_empty() || normalized == "any" {
            "any".to_string()
        } else {
            normalized
        }
    }

    fn normalize_trigger(fm: &SkillFrontmatter) -> Result<Option<String>, MemoryError> {
        if fm.trigger.is_some() && !fm.triggers.is_empty() {
            return Err(MemoryError::SkillError(
                "frontmatter cannot define both `trigger` and `triggers`".to_string(),
            ));
        }

        let trigger = match (&fm.trigger, fm.triggers.as_slice()) {
            (Some(trigger), []) => Some(trigger.clone()),
            (None, []) => None,
            (None, [trigger]) => Some(trigger.clone()),
            (None, _) => {
                return Err(MemoryError::SkillError(
                    "frontmatter `triggers` must be empty or contain exactly one trigger"
                        .to_string(),
                ));
            }
            (Some(_), _) => unreachable!("checked above"),
        };

        match trigger {
            Some(trigger) => {
                let normalized = trigger.trim().to_ascii_lowercase();
                if normalized.is_empty() {
                    return Ok(None);
                }
                if SkillTrigger::parse(&normalized).is_none() {
                    return Err(MemoryError::SkillError(format!(
                        "unknown trigger `{normalized}`"
                    )));
                }
                Ok(Some(normalized))
            }
            None => Ok(None),
        }
    }

    pub fn all(&self) -> Vec<&SkillMeta> {
        Self::sorted_skills(self.skills.values())
    }

    pub fn get(&self, id: &str) -> Option<&SkillMeta> {
        self.skills.get(id)
    }

    pub fn resolve(&self, query: &str) -> Option<&SkillMeta> {
        let query = query.trim();
        self.skills.get(query).or_else(|| {
            let mut matches = self.skills.values().filter(|skill| skill.name == query);
            let first = matches.next()?;
            if matches.next().is_some() {
                None
            } else {
                Some(first)
            }
        })
    }

    pub fn for_agent(&self, agent_id: &str) -> Vec<&SkillMeta> {
        let agent_id = Self::normalize_agent_identifier(agent_id);
        Self::sorted_skills(
            self.skills
                .values()
                .filter(|s| s.owner == "any" || s.owner == agent_id),
        )
    }

    /// Load the full SKILL.md body (Stage 2: Activation).
    pub fn load_body(&self, id: &str) -> Result<String, MemoryError> {
        let meta = self
            .skills
            .get(id)
            .ok_or_else(|| MemoryError::SkillError(format!("skill not found: {id}")))?;

        let content = std::fs::read_to_string(&meta.path).map_err(|e| {
            MemoryError::SkillError(format!("failed to read {}: {e}", meta.path.display()))
        })?;

        // Return everything after the closing --- of frontmatter.
        if let Some(pos) = content.find("---") {
            let rest = &content[pos + 3..];
            if let Some(pos2) = rest.find("---") {
                return Ok(rest[pos2 + 3..].trim().to_string());
            }
        }
        Ok(content)
    }

    pub fn record_invocation(&mut self, id: &str, success: bool) {
        if let Some(meta) = self.skills.get_mut(id) {
            meta.invocation_count += 1;
            let total = meta.invocation_count as f32;
            let current_rate = meta.success_rate.unwrap_or(1.0);
            let success_val = if success { 1.0 } else { 0.0 };
            meta.success_rate = Some(current_rate + (success_val - current_rate) / total);
        }
    }

    pub fn count(&self) -> usize {
        self.skills.len()
    }

    /// Load all reference file contents for a skill (Stage 3: Execution).
    pub fn load_references(&self, id: &str) -> Result<Vec<(String, String)>, MemoryError> {
        let meta = self
            .skills
            .get(id)
            .ok_or_else(|| MemoryError::SkillError(format!("skill not found: {id}")))?;

        let mut refs = Vec::new();
        for path in &meta.references {
            match std::fs::read_to_string(path) {
                Ok(content) => {
                    let name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("unknown")
                        .to_string();
                    refs.push((name, content));
                }
                Err(e) => {
                    warn!("failed to read reference {}: {e}", path.display());
                }
            }
        }
        Ok(refs)
    }

    /// Get script paths for a skill (Stage 3: Execution).
    pub fn script_paths(&self, id: &str) -> Vec<PathBuf> {
        self.skills
            .get(id)
            .map(|m| m.scripts.clone())
            .unwrap_or_default()
    }

    /// Find skills that match a given trigger string.
    pub fn for_trigger(&self, trigger: &str) -> Vec<&SkillMeta> {
        let trigger = trigger.trim().to_ascii_lowercase();
        Self::sorted_skills(
            self.skills
                .values()
                .filter(|s| s.trigger.as_deref() == Some(trigger.as_str())),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_skill_dir(parent: &Path, name: &str, frontmatter: &str, body: &str) {
        let dir = parent.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let content = format!("---\n{frontmatter}\n---\n\n{body}");
        std::fs::write(dir.join("SKILL.md"), content).unwrap();
    }

    #[test]
    fn test_load_skills_from_directory() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(), "code-verify",
            "name: code-change-verification\ndescription: Run lint and test\nowner: tester\ntrigger: code_changed\nversion: 1",
            "# Verification\nRun all checks.",
        );
        create_skill_dir(
            dir.path(),
            "docs-sync",
            "name: docs-sync\ndescription: Sync documentation\nowner: docs",
            "# Docs Sync\nAudit docs.",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.count(), 2);

        let skill = registry.get("code-verify").unwrap();
        assert_eq!(skill.name, "code-change-verification");
        assert_eq!(skill.owner, "tester");
        assert_eq!(skill.trigger.as_deref(), Some("code_changed"));
        assert_eq!(skill.version, 1);
    }

    #[test]
    fn test_project_skills_override_global() {
        let global = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();

        create_skill_dir(
            global.path(),
            "code-verify",
            "name: code-verify-global\ndescription: Global version\nowner: tester",
            "Global body",
        );
        create_skill_dir(
            project.path(),
            "code-verify",
            "name: code-verify-project\ndescription: Project version\nowner: tester",
            "Project body",
        );

        let registry = SkillRegistry::load(global.path(), Some(project.path())).unwrap();
        assert_eq!(registry.count(), 1);
        assert_eq!(
            registry.get("code-verify").unwrap().name,
            "code-verify-project"
        );
    }

    #[test]
    fn test_for_agent() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "s1",
            "name: s1\ndescription: d1\nowner: \"@tester\"",
            "",
        );
        create_skill_dir(
            dir.path(),
            "s2",
            "name: s2\ndescription: d2\nowner: backend",
            "",
        );
        create_skill_dir(
            dir.path(),
            "s3",
            "name: s3\ndescription: d3\nowner: any",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let tester_skills = registry.for_agent("@tester");
        // s1 (owner=tester) + s3 (owner=any)
        assert_eq!(tester_skills.len(), 2);
        assert_eq!(registry.get("s1").unwrap().owner, "tester");
    }

    #[test]
    fn test_load_body() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "my-skill",
            "name: my-skill\ndescription: test",
            "This is the body content.",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let body = registry.load_body("my-skill").unwrap();
        assert_eq!(body, "This is the body content.");
    }

    #[test]
    fn test_record_invocation() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(dir.path(), "s1", "name: s1\ndescription: d\nowner: any", "");

        let mut registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.get("s1").unwrap().invocation_count, 0);

        registry.record_invocation("s1", true);
        registry.record_invocation("s1", false);
        registry.record_invocation("s1", true);

        let meta = registry.get("s1").unwrap();
        assert_eq!(meta.invocation_count, 3);
        assert!(meta.success_rate.is_some());
    }

    #[test]
    fn test_trigger_null_parses_as_none() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "s1",
            "name: s1\ndescription: d\nowner: any\ntrigger: null",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.get("s1").unwrap().trigger, None);
    }

    #[test]
    fn test_empty_triggers_list_parses_as_none() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "s1",
            "name: s1\ndescription: d\nowner: any\ntriggers: []",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.get("s1").unwrap().trigger, None);
    }

    #[test]
    fn test_single_trigger_in_triggers_list_is_supported() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "s1",
            "name: s1\ndescription: d\nowner: any\ntriggers:\n  - code_changed",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(
            registry.get("s1").unwrap().trigger.as_deref(),
            Some("code_changed")
        );
    }

    #[test]
    fn test_invalid_trigger_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "broken",
            "name: broken\ndescription: d\nowner: any\ntrigger: not_real",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.count(), 0);
    }

    #[test]
    fn test_resolve_by_name() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(
            dir.path(),
            "code-verify",
            "name: code-change-verification\ndescription: d\nowner: any",
            "",
        );

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.resolve("code-verify").unwrap().id, "code-verify");
        assert_eq!(
            registry.resolve("code-change-verification").unwrap().id,
            "code-verify"
        );
    }

    #[test]
    fn test_all_skills_are_sorted_by_id() {
        let dir = tempfile::tempdir().unwrap();
        create_skill_dir(dir.path(), "z-skill", "name: z-skill\ndescription: z", "");
        create_skill_dir(dir.path(), "a-skill", "name: a-skill\ndescription: a", "");

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let ids: Vec<&str> = registry.all().into_iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["a-skill", "z-skill"]);
    }

    #[test]
    fn test_skip_dirs_without_skill_md() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("no-skill")).unwrap();
        std::fs::write(dir.path().join("no-skill/README.md"), "not a skill").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        assert_eq!(registry.count(), 0);
    }

    #[test]
    fn test_load_nonexistent_directory() {
        let registry = SkillRegistry::load(Path::new("/nonexistent"), None).unwrap();
        assert_eq!(registry.count(), 0);
    }

    #[test]
    fn test_scripts_and_references_loaded() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("my-skill");
        std::fs::create_dir_all(&skill_dir).unwrap();
        std::fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: my-skill\ndescription: test\nowner: any\n---\n\nBody.",
        )
        .unwrap();

        // Create scripts/ and references/ dirs with files.
        let scripts_dir = skill_dir.join("scripts");
        std::fs::create_dir_all(&scripts_dir).unwrap();
        std::fs::write(scripts_dir.join("run.sh"), "#!/bin/bash").unwrap();

        let refs_dir = skill_dir.join("references");
        std::fs::create_dir_all(&refs_dir).unwrap();
        std::fs::write(refs_dir.join("spec.md"), "# Spec").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let meta = registry.get("my-skill").unwrap();
        assert_eq!(meta.scripts.len(), 1);
        assert_eq!(meta.references.len(), 1);
    }
}
