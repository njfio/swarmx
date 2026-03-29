use std::sync::{Arc, Mutex, OnceLock};

use async_trait::async_trait;
use swx_memory::skills::SkillRegistry;

use super::Tool;

/// Global shared skill registry, set once at daemon startup.
/// Used by all `ActivateSkillTool` instances to record invocations for dashboard telemetry.
static SHARED_REGISTRY: OnceLock<Arc<std::sync::RwLock<SkillRegistry>>> = OnceLock::new();

/// Set the global shared skill registry. Called once at daemon startup.
/// Subsequent calls are silently ignored (OnceLock semantics).
pub fn set_global_shared_registry(registry: Arc<std::sync::RwLock<SkillRegistry>>) {
    let _ = SHARED_REGISTRY.set(registry);
}

/// Tool that lets agents load a skill's full SKILL.md body and references.
/// Stage 2 + Stage 3 activation per PRD §14.1.
pub struct ActivateSkillTool {
    registry: Arc<SkillRegistry>,
    /// Shared mutable registry for recording invocations (dashboard telemetry).
    shared_registry: Option<Arc<std::sync::RwLock<SkillRegistry>>>,
    /// Shared tracker for skill activations — drained by AgentRunner after execution.
    pub skills_tracker: Arc<Mutex<Vec<String>>>,
}

impl ActivateSkillTool {
    pub fn new(registry: Arc<SkillRegistry>, skills_tracker: Arc<Mutex<Vec<String>>>) -> Self {
        Self {
            registry,
            shared_registry: None,
            skills_tracker,
        }
    }

    pub fn with_shared_registry(mut self, shared: Arc<std::sync::RwLock<SkillRegistry>>) -> Self {
        self.shared_registry = Some(shared);
        self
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

        // Stage 2: load full SKILL.md body
        let body = self.registry.load_body(skill_name).map_err(|_| {
            let available: Vec<&str> = self
                .registry
                .all()
                .iter()
                .map(|s| s.name.as_str())
                .collect();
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

        // Stage 3: load references
        let refs = self
            .registry
            .load_references(skill_name)
            .unwrap_or_default();

        // Track this activation — AgentRunner drains this into the handoff,
        // and the Conductor records the invocation in the shared RwLock registry.
        if let Ok(mut tracker) = self.skills_tracker.lock() {
            tracker.push(skill_name.to_string());
        }
        // Record invocation in shared registry for dashboard telemetry.
        // Prefer the instance-level shared_registry if set; fall back to the global one.
        let shared = self
            .shared_registry
            .as_ref()
            .or_else(|| SHARED_REGISTRY.get());
        if let Some(shared) = shared {
            if let Ok(mut reg) = shared.write() {
                reg.record_invocation(skill_name, true);
            }
        }

        let mut result = format!("# Skill: {}\n\n{}", skill_name, body);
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
}
