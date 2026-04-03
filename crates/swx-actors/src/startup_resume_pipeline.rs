use swx_core::id::TaskId;
use swx_core::task::{Task, TaskState};

use crate::startup_resume_policy::{
    blocked_dependency_recheck_candidates, blocked_parent_completion_candidates,
    startup_resume_plan, BlockedDependencyRecheck, InReviewResumeMode, StartupResumePlan,
};

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct StartupResumeDispatchPlan {
    pub blocked_parent_ids: Vec<TaskId>,
    pub blocked_dependency_rechecks: Vec<BlockedDependencyRecheck>,
    pub retrying_task_ids: Vec<TaskId>,
    pub in_review_task_ids: Vec<TaskId>,
    pub approved_task_ids: Vec<TaskId>,
    pub merged_task_ids: Vec<TaskId>,
    pub verified_task_ids: Vec<TaskId>,
}

#[derive(Debug, Clone)]
pub enum StartupContinuation {
    Approved,
    Merged,
    Verified { closed_task: Box<Task> },
}

pub fn build_startup_resume_dispatch_plan(tasks: &[Task]) -> StartupResumeDispatchPlan {
    let mut plan = StartupResumeDispatchPlan {
        blocked_parent_ids: blocked_parent_completion_candidates(tasks),
        blocked_dependency_rechecks: blocked_dependency_recheck_candidates(tasks),
        ..StartupResumeDispatchPlan::default()
    };

    for task in tasks {
        match startup_resume_plan(task, false, false) {
            Some(StartupResumePlan::Retrying) => plan.retrying_task_ids.push(task.id),
            Some(StartupResumePlan::InReview { .. }) => plan.in_review_task_ids.push(task.id),
            Some(StartupResumePlan::Approved) => plan.approved_task_ids.push(task.id),
            Some(StartupResumePlan::Merged) => plan.merged_task_ids.push(task.id),
            Some(StartupResumePlan::Verified) => plan.verified_task_ids.push(task.id),
            None => {}
        }
    }

    plan
}

pub fn prepare_startup_in_review_mode(
    task: &Task,
    has_children: bool,
    has_handoff_summary: bool,
) -> Option<InReviewResumeMode> {
    match startup_resume_plan(task, has_children, has_handoff_summary) {
        Some(StartupResumePlan::InReview { mode }) => Some(mode),
        _ => None,
    }
}

pub fn prepare_startup_continuation(task: &Task) -> Result<Option<StartupContinuation>, String> {
    match startup_resume_plan(task, false, false) {
        Some(StartupResumePlan::Approved) => Ok(Some(StartupContinuation::Approved)),
        Some(StartupResumePlan::Merged) => Ok(Some(StartupContinuation::Merged)),
        Some(StartupResumePlan::Verified) => {
            let mut closed_task = task.clone();
            closed_task
                .transition(TaskState::Closed)
                .map_err(|err| err.to_string())?;
            Ok(Some(StartupContinuation::Verified {
                closed_task: Box::new(closed_task),
            }))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;

    fn make_task() -> Task {
        Task::new("root".into(), "desc".into(), ProjectId::new())
    }

    #[test]
    fn build_startup_resume_dispatch_plan_buckets_tasks_by_startup_path() {
        let mut blocked_parent = make_task();
        let _ = blocked_parent.transition(TaskState::Assigned);
        let _ = blocked_parent.transition(TaskState::InProgress);
        let _ = blocked_parent.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        let mut blocked_child = make_task();
        blocked_child.parent_id = Some(blocked_parent.id);
        blocked_child.depends_on = vec![blocked_parent.id];
        let _ = blocked_child.transition(TaskState::Assigned);
        let _ = blocked_child.transition(TaskState::InProgress);
        let _ = blocked_child.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        let mut retrying = make_task();
        let _ = retrying.transition(TaskState::Assigned);
        let _ = retrying.transition(TaskState::InProgress);
        retrying.gate6_failure_count = 1;

        let mut review = make_task();
        let _ = review.transition(TaskState::Assigned);
        let _ = review.transition(TaskState::InProgress);
        let _ = review.transition(TaskState::InReview);

        let mut approved = make_task();
        let _ = approved.transition(TaskState::Assigned);
        let _ = approved.transition(TaskState::InProgress);
        let _ = approved.transition(TaskState::InReview);
        let _ = approved.transition(TaskState::Approved);

        let mut merged = make_task();
        let _ = merged.transition(TaskState::Assigned);
        let _ = merged.transition(TaskState::InProgress);
        let _ = merged.transition(TaskState::InReview);
        let _ = merged.transition(TaskState::Approved);
        let _ = merged.transition(TaskState::Merged);

        let mut verified = make_task();
        let _ = verified.transition(TaskState::Assigned);
        let _ = verified.transition(TaskState::InProgress);
        let _ = verified.transition(TaskState::InReview);
        let _ = verified.transition(TaskState::Approved);
        let _ = verified.transition(TaskState::Merged);
        let _ = verified.transition(TaskState::Verified);

        let plan = build_startup_resume_dispatch_plan(&[
            blocked_parent.clone(),
            blocked_child.clone(),
            retrying.clone(),
            review.clone(),
            approved.clone(),
            merged.clone(),
            verified.clone(),
        ]);

        assert_eq!(plan.blocked_parent_ids, vec![blocked_parent.id]);
        assert_eq!(plan.retrying_task_ids, vec![retrying.id]);
        assert_eq!(plan.in_review_task_ids, vec![review.id]);
        assert_eq!(plan.approved_task_ids, vec![approved.id]);
        assert_eq!(plan.merged_task_ids, vec![merged.id]);
        assert_eq!(plan.verified_task_ids, vec![verified.id]);
        assert_eq!(
            plan.blocked_dependency_rechecks,
            vec![BlockedDependencyRecheck {
                task_id: blocked_child.id,
                dependency_id: blocked_parent.id,
            }]
        );
    }

    #[test]
    fn prepare_startup_in_review_mode_selects_final_qa_for_parent_without_summary() {
        let mut review = make_task();
        let _ = review.transition(TaskState::Assigned);
        let _ = review.transition(TaskState::InProgress);
        let _ = review.transition(TaskState::InReview);

        assert_eq!(
            prepare_startup_in_review_mode(&review, true, false),
            Some(InReviewResumeMode::FinalIntegrationQa)
        );
    }

    #[test]
    fn prepare_startup_continuation_classifies_approved_and_merged() {
        let mut approved = make_task();
        let _ = approved.transition(TaskState::Assigned);
        let _ = approved.transition(TaskState::InProgress);
        let _ = approved.transition(TaskState::InReview);
        let _ = approved.transition(TaskState::Approved);

        let mut merged = approved.clone();
        let _ = merged.transition(TaskState::Merged);

        assert!(matches!(
            prepare_startup_continuation(&approved).unwrap(),
            Some(StartupContinuation::Approved)
        ));
        assert!(matches!(
            prepare_startup_continuation(&merged).unwrap(),
            Some(StartupContinuation::Merged)
        ));
    }

    #[test]
    fn prepare_startup_continuation_closes_verified_task() {
        let mut verified = make_task();
        let _ = verified.transition(TaskState::Assigned);
        let _ = verified.transition(TaskState::InProgress);
        let _ = verified.transition(TaskState::InReview);
        let _ = verified.transition(TaskState::Approved);
        let _ = verified.transition(TaskState::Merged);
        let _ = verified.transition(TaskState::Verified);

        let continuation = prepare_startup_continuation(&verified).unwrap();
        let Some(StartupContinuation::Verified { closed_task }) = continuation else {
            panic!("expected verified startup continuation");
        };
        assert!(matches!(closed_task.state, TaskState::Closed));
    }
}
