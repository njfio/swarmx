use std::path::{Path, PathBuf};

use swx_core::agent::AgentId;
use swx_core::message::{MessageKind, MessagePayload, ReviewMode};
use swx_core::task::{Task, TaskState};

pub fn acceptance_criteria_for_review(
    task: &Task,
    root_task_acceptance_criteria: Option<String>,
) -> Option<String> {
    if task.parent_id.is_none() {
        root_task_acceptance_criteria
    } else if task.acceptance_criteria.is_empty() {
        None
    } else {
        Some(task.acceptance_criteria.join("\n"))
    }
}

pub fn review_mode_for_task(task: &Task) -> ReviewMode {
    if task.parent_id.is_some() {
        ReviewMode::SubtaskScoped
    } else {
        ReviewMode::FinalIntegration
    }
}

pub fn review_description_for_task(task: &Task, output_scope: &str) -> String {
    if task.parent_id.is_some() {
        format!(
            "{}\n\nSub-task review scope:\n- Review ONLY this sub-task, not the whole project.\n- Prioritize the files changed by this task:\n{}\n- This review runs against an isolated sub-task snapshot.\n- Only fail this sub-task for issues in the files above or for issues directly caused by this sub-task's changes.",
            task.description, output_scope,
        )
    } else {
        format!(
            "{}\n\nTask review scope:\n- Review ONLY this task, not unrelated whole-project concerns.\n- Prioritize the files changed by this task:\n{}\n- Only request changes for defects in the files above or issues directly caused by this task's deliverable.\n- If the deliverable is intentionally narrow, do not fail it for missing future work outside this task description.",
            task.description, output_scope,
        )
    }
}

pub fn build_review_snapshot(
    task: &Task,
    source_worktree: &Path,
    handoff_summary: &str,
    changed_files: &[String],
) -> Option<PathBuf> {
    let snapshot_root = source_worktree
        .join(".swx")
        .join("review-snapshots")
        .join(task.id.to_string());
    let _ = std::fs::remove_dir_all(&snapshot_root);
    std::fs::create_dir_all(&snapshot_root).ok()?;

    for rel in changed_files {
        let rel_path = PathBuf::from(rel);
        let src = source_worktree.join(&rel_path);
        if !src.exists() || !src.is_file() {
            continue;
        }
        let dest = snapshot_root.join(&rel_path);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).ok()?;
        }
        std::fs::copy(&src, &dest).ok()?;
    }

    for artifact_type in ["spec", "architecture", "plan"] {
        let Some(filename) = crate::artifact_materializer::artifact_relative_path(artifact_type)
            .and_then(|path| path.file_name().map(|name| name.to_owned()))
        else {
            continue;
        };
        let candidates = crate::artifact_materializer::artifact_candidate_paths_for_type(
            source_worktree,
            artifact_type,
        );
        let Some(src) = candidates
            .into_iter()
            .find(|path| path.exists() && path.is_file())
        else {
            continue;
        };
        let dest = snapshot_root
            .join(crate::artifact_materializer::planning_docs_dir_relative())
            .join(filename);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).ok()?;
        }
        std::fs::copy(&src, &dest).ok()?;
    }

    let scope_doc = format!(
        "# Review Scope\n\n\
         Task: {}\n\
         Review mode: subtask_scoped\n\
         Source worktree: {}\n\n\
         Changed files:\n{}\n\n\
         Handoff summary:\n{}\n",
        task.description,
        source_worktree.display(),
        if changed_files.is_empty() {
            "- (no recorded output files)".to_string()
        } else {
            changed_files
                .iter()
                .map(|path| format!("- {}", path))
                .collect::<Vec<_>>()
                .join("\n")
        },
        handoff_summary
    );
    let scope_path = snapshot_root.join(".swx").join("review-scope.md");
    if let Some(parent) = scope_path.parent() {
        std::fs::create_dir_all(parent).ok()?;
    }
    std::fs::write(scope_path, scope_doc).ok()?;

    Some(snapshot_root)
}

pub fn final_integration_qa_description(sibling_count: usize, parent_description: &str) -> String {
    format!(
        "FINAL INTEGRATION QA: All {} sub-tasks merged. Project compiles.\n\
        Run the FULL application end-to-end:\n\
        1. Start the application\n\
        2. Verify it loads completely (not stuck on loading/splash screen)\n\
        3. Check for console errors, runtime crashes\n\
        4. Run browser tests if web app\n\
        5. Report ALL errors found\n\n\
        Original task: {}",
        sibling_count, parent_description
    )
}

pub fn build_review_request_payload(
    description: String,
    handoff_summary: String,
    acceptance_criteria: Option<String>,
    changed_files: Vec<String>,
    review_mode: ReviewMode,
    worktree_path: Option<PathBuf>,
) -> MessagePayload {
    MessagePayload::ReviewRequest {
        description,
        handoff_summary,
        acceptance_criteria,
        changed_files,
        review_mode,
        worktree_path,
    }
}

pub struct FinalIntegrationQaPlan {
    pub target_agent: AgentId,
    pub pending_agents: std::collections::HashSet<AgentId>,
    pub handoff_summary: String,
    pub payload: MessagePayload,
    pub budget: u64,
}

pub fn required_final_integration_transitions(state: &TaskState) -> (bool, bool) {
    let needs_in_progress = !matches!(state, TaskState::InProgress | TaskState::InReview);
    let needs_in_review = !matches!(state, TaskState::InReview);
    (needs_in_progress, needs_in_review)
}

pub fn prepare_final_integration_qa(
    sibling_count: usize,
    parent_description: &str,
    worktree_path: Option<PathBuf>,
    default_task_budget: u64,
) -> FinalIntegrationQaPlan {
    let description = final_integration_qa_description(sibling_count, parent_description);
    let handoff_summary = format!("{} sub-tasks completed", sibling_count);
    FinalIntegrationQaPlan {
        target_agent: AgentId::Qa,
        pending_agents: [AgentId::Qa].into_iter().collect(),
        payload: build_review_request_payload(
            description,
            handoff_summary.clone(),
            None,
            vec![],
            ReviewMode::FinalIntegration,
            worktree_path,
        ),
        handoff_summary,
        budget: default_task_budget,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::id::ProjectId;

    #[test]
    fn review_description_scopes_subtasks() {
        let mut task = Task::new("Child".into(), "Implement child".into(), ProjectId::new());
        task.parent_id = Some(swx_core::id::TaskId::new());
        let description = review_description_for_task(&task, "- src/main.ts");
        assert!(description.contains("Review ONLY this sub-task"));
        assert!(description.contains("src/main.ts"));
    }

    #[test]
    fn review_description_scopes_root_tasks_to_deliverable() {
        let task = Task::new(
            "Root".into(),
            "Create the retry proof marker".into(),
            ProjectId::new(),
        );
        let description =
            review_description_for_task(&task, "- index.html\n- src/live_provider_proof.ts");
        assert!(description.contains("Review ONLY this task"));
        assert!(description.contains("src/live_provider_proof.ts"));
        assert!(description.contains("outside this task description"));
    }

    #[test]
    fn final_integration_qa_description_mentions_full_run() {
        let description = final_integration_qa_description(5, "Build the app");
        assert!(description.contains("FINAL INTEGRATION QA"));
        assert!(description.contains("All 5 sub-tasks merged"));
        assert!(description.contains("Build the app"));
    }

    #[test]
    fn build_review_snapshot_copies_changed_files_and_planning_docs() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("worktree");
        std::fs::create_dir_all(source.join("src")).unwrap();
        std::fs::write(source.join("src/main.ts"), "export const ok = true;").unwrap();

        let mut artifacts = HashMap::new();
        artifacts.insert(
            "spec".to_string(),
            "## Acceptance Criteria\n1. Ship".to_string(),
        );
        crate::artifact_materializer::materialize_artifacts(&source, &artifacts).unwrap();

        let mut task = Task::new("Child".into(), "Implement child".into(), ProjectId::new());
        task.parent_id = Some(swx_core::id::TaskId::new());
        task.outputs.push(Artifact {
            path: "src/main.ts".into(),
            action: ArtifactAction::Modified,
            checksum: Sha256("abc".into()),
            description: String::new(),
        });

        let snapshot = build_review_snapshot(&task, &source, "summary", &["src/main.ts".into()])
            .expect("snapshot");

        assert!(snapshot.join("src/main.ts").exists());
        assert!(snapshot.join(".swx/runtime-docs/spec.md").exists());
        assert!(snapshot.join(".swx/review-scope.md").exists());
    }

    #[test]
    fn required_final_integration_transitions_match_state() {
        assert_eq!(
            required_final_integration_transitions(&TaskState::Created),
            (true, true)
        );
        assert_eq!(
            required_final_integration_transitions(&TaskState::InProgress),
            (false, true)
        );
        assert_eq!(
            required_final_integration_transitions(&TaskState::InReview),
            (false, false)
        );
    }

    #[test]
    fn prepare_final_integration_qa_targets_qa_with_budget() {
        let plan = prepare_final_integration_qa(3, "Ship it", Some("wt".into()), 700);
        assert_eq!(plan.target_agent, AgentId::Qa);
        assert!(plan.pending_agents.contains(&AgentId::Qa));
        assert_eq!(plan.budget, 700);
        match plan.payload {
            MessagePayload::ReviewRequest {
                description,
                handoff_summary,
                review_mode,
                worktree_path,
                ..
            } => {
                assert!(description.contains("All 3 sub-tasks merged"));
                assert_eq!(handoff_summary, "3 sub-tasks completed");
                assert_eq!(review_mode, ReviewMode::FinalIntegration);
                assert_eq!(worktree_path, Some(PathBuf::from("wt")));
            }
            _ => panic!("expected review request"),
        }
    }
}
