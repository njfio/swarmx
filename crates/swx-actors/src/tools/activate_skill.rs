use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use swx_memory::skills::SkillRegistry;

use super::Tool;

/// Tool that lets agents load a skill's full SKILL.md body and references.
/// Stage 2 + Stage 3 activation per PRD §14.1.
pub struct ActivateSkillTool {
    registry: Arc<SkillRegistry>,
    /// Shared tracker for skill activations — drained by AgentRunner after execution.
    pub skills_tracker: Arc<Mutex<Vec<String>>>,
}

impl ActivateSkillTool {
    pub fn new(registry: Arc<SkillRegistry>, skills_tracker: Arc<Mutex<Vec<String>>>) -> Self {
        Self {
            registry,
            skills_tracker,
        }
    }
}

#[async_trait]
impl Tool for ActivateSkillTool {
    fn name(&self) -> &str {
        "activate_skill"
    }

    fn description(&self) -> &str {
        "Load a skill's full instructions and references by name. Returns the SKILL.md body and any reference documents. Use this when you see a relevant skill in your Available Skills list."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "skill_name": {
                    "type": "string",
                    "description": "Name of the skill to activate (from the Available Skills list)"
                }
            },
            "required": ["skill_name"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let skill_name = params
            .get("skill_name")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "missing required parameter: skill_name".to_string())?;

        let skill = self.registry.resolve(skill_name).ok_or_else(|| {
            let mut available: Vec<String> = self
                .registry
                .all()
                .iter()
                .map(|s| format!("{} ({})", s.id, s.name))
                .collect();
            available.sort();
            format!(
                "skill '{}' not found. Available skills: {}",
                skill_name,
                if available.is_empty() {
                    "(none loaded)".to_string()
                } else {
                    available.join(", ")
                }
            )
        })?;

        let skill_id = skill.id.clone();

        // Stage 2: load full SKILL.md body
        let body = self
            .registry
            .load_body(&skill_id)
            .map_err(|e| e.to_string())?;

        // Stage 3: load references
        let refs = self.registry.load_references(&skill_id).unwrap_or_default();

        // Track this activation — AgentRunner drains this into the handoff,
        // and the Conductor records aggregate telemetry only when a skill
        // execution actually completes or a handoff explicitly reports usage.
        if let Ok(mut tracker) = self.skills_tracker.lock() {
            tracker.push(skill_id.clone());
        }

        let mut result = format!("# Skill: {}\n\n{}", skill_id, body);
        for (name, content) in &refs {
            result.push_str(&format!("\n\n--- Reference: {} ---\n{}", name, content));
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn setup_skill_dir() -> (tempfile::TempDir, SkillRegistry) {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("test-skill");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: test-skill\ndescription: A test skill\nowner: any\ntrigger: code_changed\n---\n\n## Instructions\n\nDo the thing.\n",
        ).unwrap();

        let refs_dir = skill_dir.join("references");
        fs::create_dir_all(&refs_dir).unwrap();
        fs::write(refs_dir.join("guide.md"), "Reference content here").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        (dir, registry)
    }

    #[tokio::test]
    async fn activate_existing_skill() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker.clone());

        let result = tool
            .execute(serde_json::json!({"skill_name": "test-skill"}))
            .await;
        assert!(result.is_ok());
        let text = result.unwrap();
        assert!(text.contains("# Skill: test-skill"));
        assert!(text.contains("Do the thing."));
        assert!(text.contains("Reference: guide.md"));

        // Verify tracking
        let tracked = tracker.lock().unwrap();
        assert_eq!(tracked.len(), 1);
        assert_eq!(tracked[0], "test-skill");
    }

    #[tokio::test]
    async fn activate_nonexistent_skill() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker.clone());

        let result = tool
            .execute(serde_json::json!({"skill_name": "nope"}))
            .await;
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(err.contains("not found"));
        assert!(err.contains("test-skill")); // lists available skills
    }

    #[tokio::test]
    async fn activate_missing_param() {
        let (_dir, registry) = setup_skill_dir();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker);

        let result = tool.execute(serde_json::json!({})).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("missing required parameter"));
    }

    #[tokio::test]
    async fn activate_skill_resolves_by_name_and_tracks_canonical_id() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("skill-id");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: human-friendly-skill\ndescription: A test skill\nowner: any\n---\n\n## Instructions\n\nDo the thing.\n",
        )
        .unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let tool = ActivateSkillTool::new(Arc::new(registry), tracker.clone());

        let result = tool
            .execute(serde_json::json!({"skill_name": "human-friendly-skill"}))
            .await;
        assert!(result.is_ok());
        assert!(result.unwrap().contains("# Skill: skill-id"));

        let tracked = tracker.lock().unwrap();
        assert_eq!(tracked.as_slice(), ["skill-id"]);
    }
}
