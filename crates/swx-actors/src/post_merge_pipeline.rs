use std::path::PathBuf;

use swx_core::agent::AgentId;
use swx_core::task::{Task, TaskState};

use crate::post_merge_policy::{PostMergeVerifyRequestPlan, SuccessfulPostMergePlan};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate6RetryDispatchPlan {
    pub agent: AgentId,
    pub description: String,
    pub worktree_path: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct SuccessfulPostMergeEffect {
    pub verify_request: Option<PostMergeVerifyRequestPlan>,
    pub verified_task: Task,
    pub closed_task: Task,
    pub verification_skipped: bool,
}

pub fn prepare_gate6_retry_dispatch(
    task: &Task,
    gate6_output: &str,
    worktree_path: Option<PathBuf>,
) -> Option<Gate6RetryDispatchPlan> {
    task.agent.clone().map(|agent| Gate6RetryDispatchPlan {
        agent,
        description: format!(
            "{}\n\n[GATE 6 POST-MERGE VERIFICATION FAILED — auto-fix attempt]\n\
             The post-merge verification on the target branch failed with the errors below.\n\
             You MUST fix these errors. This is your ONE chance before the merge is reverted.\n\n\
             {}",
            task.description, gate6_output
        ),
        worktree_path,
    })
}

pub fn prepare_successful_post_merge_effect(
    task: &Task,
    plan: &SuccessfulPostMergePlan,
) -> Result<SuccessfulPostMergeEffect, String> {
    let mut verified_task = task.clone();
    verified_task
        .transition(TaskState::Verified)
        .map_err(|e| format!("failed to transition to Verified: {e}"))?;

    let mut closed_task = verified_task.clone();
    closed_task
        .transition(TaskState::Closed)
        .map_err(|e| format!("failed to transition to Closed: {e}"))?;

    Ok(SuccessfulPostMergeEffect {
        verify_request: plan.verify_request.clone(),
        verified_task,
        closed_task,
        verification_skipped: plan.verification_skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::post_merge_policy::successful_plan_for_verified_close;
    use swx_core::agent::AgentId;
    use swx_core::id::ProjectId;

    #[test]
    fn prepare_gate6_retry_dispatch_shapes_retry_assignment() {
        let mut task = Task::new("root".into(), "Fix build".into(), ProjectId::new());
        task.agent = Some(AgentId::Backend);

        let plan = prepare_gate6_retry_dispatch(
            &task,
            "typecheck failed",
            Some(PathBuf::from("/tmp/worktree")),
        )
        .expect("expected retry plan");

        assert_eq!(plan.agent, AgentId::Backend);
        assert_eq!(plan.worktree_path, Some(PathBuf::from("/tmp/worktree")));
        assert!(plan.description.contains("Fix build"));
        assert!(plan
            .description
            .contains("GATE 6 POST-MERGE VERIFICATION FAILED"));
        assert!(plan.description.contains("typecheck failed"));
    }

    #[test]
    fn prepare_gate6_retry_dispatch_skips_unassigned_tasks() {
        let task = Task::new("root".into(), "Fix build".into(), ProjectId::new());
        assert!(prepare_gate6_retry_dispatch(&task, "boom", None).is_none());
    }

    #[test]
    fn prepare_successful_post_merge_effect_applies_verified_and_closed_transitions() {
        let mut task = Task::new("root".into(), "Finish".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);

        let effect = prepare_successful_post_merge_effect(
            &task,
            &successful_plan_for_verified_close("main"),
        )
        .expect("expected successful post-merge effect");

        assert!(matches!(effect.verified_task.state, TaskState::Verified));
        assert!(matches!(effect.closed_task.state, TaskState::Closed));
        assert_eq!(
            effect.verify_request,
            Some(PostMergeVerifyRequestPlan {
                branch: "main".into(),
                merge_commit: String::new()
            })
        );
        assert!(!effect.verification_skipped);
    }
}
