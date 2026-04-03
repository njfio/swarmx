use std::sync::{Arc, Mutex};

use swx_memory::skills::SkillRegistry;
use tracing::warn;

fn append_reference_block(target: &mut String, name: &str, content: &str) {
    target.push_str("\n\n--- Reference: ");
    target.push_str(name);
    target.push_str(" ---\n");
    target.push_str(content);
}

pub fn preload_required_planning_skill(
    description: &str,
    registry: Option<&Arc<SkillRegistry>>,
    skills_tracker: &Arc<Mutex<Vec<String>>>,
    skill_id: &str,
) -> String {
    let Some(registry) = registry else {
        return description.to_string();
    };

    let Some(skill) = registry.get(skill_id) else {
        return description.to_string();
    };

    let body = match registry.load_body(skill_id) {
        Ok(body) => body,
        Err(error) => {
            warn!(skill = skill_id, error = %error, "failed to preload required planning skill");
            return description.to_string();
        }
    };

    if let Ok(mut tracker) = skills_tracker.lock() {
        if !tracker.iter().any(|existing| existing == skill_id) {
            tracker.push(skill_id.to_string());
        }
    }

    let mut augmented = String::with_capacity(description.len() + body.len() + 512);
    augmented.push_str(description);
    augmented.push_str("\n\n## Preloaded Required Skill\n");
    augmented.push_str("The following workflow skill is mandatory for this planning stage. Follow it while producing the deliverable.\n\n");
    augmented.push_str("# Skill: ");
    augmented.push_str(&skill.id);
    augmented.push_str("\n\n");
    augmented.push_str(&body);

    match registry.load_references(skill_id) {
        Ok(references) => {
            for (name, content) in references {
                append_reference_block(&mut augmented, &name, &content);
            }
        }
        Err(error) => {
            warn!(skill = skill_id, error = %error, "failed to preload planning skill references");
        }
    }

    augmented
}

#[cfg(test)]
mod tests {
    use super::preload_required_planning_skill;
    use std::fs;
    use std::sync::{Arc, Mutex};
    use swx_memory::skills::SkillRegistry;

    #[test]
    fn preload_required_planning_skill_augments_description_and_tracks_usage() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("spec-writing-best-practices");
        fs::create_dir_all(skill_dir.join("references")).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: spec-writing-best-practices\ndescription: tighten spec quality\nowner: spec\ntrigger: null\nversion: 1\n---\n\n## Checklist\n- make criteria testable\n",
        )
        .unwrap();
        fs::write(
            skill_dir.join("references").join("guide.md"),
            "reference body",
        )
        .unwrap();

        let registry = Arc::new(SkillRegistry::load(dir.path(), None).unwrap());
        let tracker = Arc::new(Mutex::new(Vec::new()));
        let augmented = preload_required_planning_skill(
            "write a spec",
            Some(&registry),
            &tracker,
            "spec-writing-best-practices",
        );

        assert!(augmented.contains("write a spec"));
        assert!(augmented.contains("## Preloaded Required Skill"));
        assert!(augmented.contains("# Skill: spec-writing-best-practices"));
        assert!(augmented.contains("make criteria testable"));
        assert!(augmented.contains("Reference: guide.md"));
        assert_eq!(
            tracker.lock().unwrap().as_slice(),
            ["spec-writing-best-practices"]
        );
    }
}
