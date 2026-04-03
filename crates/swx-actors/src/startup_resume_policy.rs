use swx_core::id::TaskId;
use swx_core::task::{Task, TaskState};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InReviewResumeMode {
    Assurance,
    FinalIntegrationQa,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupResumePlan {
    Retrying,
    InReview { mode: InReviewResumeMode },
    Approved,
    Merged,
    Verified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlockedDependencyRecheck {
    pub task_id: TaskId,
    pub dependency_id: TaskId,
}

pub fn startup_resume_plan(
    task: &Task,
    has_children: bool,
    has_handoff_summary: bool,
) -> Option<StartupResumePlan> {
    match &task.state {
        TaskState::Amending { .. } => Some(StartupResumePlan::Retrying),
        TaskState::InProgress if task.amend_count > 0 || task.gate6_failure_count > 0 => {
            Some(StartupResumePlan::Retrying)
        }
        TaskState::InReview => Some(StartupResumePlan::InReview {
            mode: if has_children && !has_handoff_summary {
                InReviewResumeMode::FinalIntegrationQa
            } else {
                InReviewResumeMode::Assurance
            },
        }),
        TaskState::Approved => Some(StartupResumePlan::Approved),
        TaskState::Merged => Some(StartupResumePlan::Merged),
        TaskState::Verified => Some(StartupResumePlan::Verified),
        _ => None,
    }
}

pub fn blocked_parent_completion_candidates(tasks: &[Task]) -> Vec<TaskId> {
    tasks
        .iter()
        .filter(|t| {
            t.parent_id.is_none()
                && matches!(t.state, TaskState::Blocked { .. })
                && !matches!(
                    &t.state,
                    TaskState::Blocked { reason } if reason == "paused by user"
                )
        })
        .map(|t| t.id)
        .collect()
}

pub fn blocked_dependency_recheck_candidates(tasks: &[Task]) -> Vec<BlockedDependencyRecheck> {
    tasks
        .iter()
        .filter_map(|t| {
            if t.parent_id.is_some()
                && !t.depends_on.is_empty()
                && matches!(t.state, TaskState::Blocked { .. })
                && !matches!(
                    &t.state,
                    TaskState::Blocked { reason } if reason == "paused by user"
                )
            {
                t.depends_on
                    .first()
                    .copied()
                    .map(|dependency_id| BlockedDependencyRecheck {
                        task_id: t.id,
                        dependency_id,
                    })
            } else {
                None
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;

    fn make_task() -> Task {
        Task::new("root".into(), "desc".into(), ProjectId::new())
    }

    #[test]
    fn startup_resume_plan_marks_amending_tasks_as_retrying() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::Amending { attempt: 1 });

        assert_eq!(
            startup_resume_plan(&task, false, false),
            Some(StartupResumePlan::Retrying)
        );
    }

    #[test]
    fn startup_resume_plan_marks_gate6_retry_tasks_as_retrying() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.gate6_failure_count = 1;

        assert_eq!(
            startup_resume_plan(&task, false, false),
            Some(StartupResumePlan::Retrying)
        );
    }

    #[test]
    fn startup_resume_plan_routes_parent_review_without_summary_to_final_qa() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        assert_eq!(
            startup_resume_plan(&task, true, false),
            Some(StartupResumePlan::InReview {
                mode: InReviewResumeMode::FinalIntegrationQa,
            })
        );
    }

    #[test]
    fn startup_resume_plan_routes_leaf_review_to_assurance() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        assert_eq!(
            startup_resume_plan(&task, false, false),
            Some(StartupResumePlan::InReview {
                mode: InReviewResumeMode::Assurance,
            })
        );
    }

    #[test]
    fn startup_resume_plan_ignores_non_resumable_states() {
        let task = make_task();
        assert_eq!(startup_resume_plan(&task, false, false), None);
    }

    #[test]
    fn blocked_parent_completion_candidates_include_non_paused_root_blocked_tasks() {
        let mut root_blocked = make_task();
        let _ = root_blocked.transition(TaskState::Assigned);
        let _ = root_blocked.transition(TaskState::InProgress);
        let _ = root_blocked.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        let mut child_blocked = make_task();
        child_blocked.parent_id = Some(root_blocked.id);
        let _ = child_blocked.transition(TaskState::Assigned);
        let _ = child_blocked.transition(TaskState::InProgress);
        let _ = child_blocked.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        let mut paused = make_task();
        let _ = paused.transition(TaskState::Assigned);
        let _ = paused.transition(TaskState::InProgress);
        let _ = paused.transition(TaskState::Blocked {
            reason: "paused by user".into(),
        });

        let ids =
            blocked_parent_completion_candidates(&[root_blocked.clone(), child_blocked, paused]);
        assert_eq!(ids, vec![root_blocked.id]);
    }

    #[test]
    fn blocked_dependency_recheck_candidates_include_first_dependency_for_subtasks() {
        let parent = make_task();
        let dep = make_task();

        let mut blocked = make_task();
        blocked.parent_id = Some(parent.id);
        blocked.depends_on = vec![dep.id];
        let _ = blocked.transition(TaskState::Assigned);
        let _ = blocked.transition(TaskState::InProgress);
        let _ = blocked.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        let candidates = blocked_dependency_recheck_candidates(&[blocked.clone()]);
        assert_eq!(
            candidates,
            vec![BlockedDependencyRecheck {
                task_id: blocked.id,
                dependency_id: dep.id,
            }]
        );
    }

    #[test]
    fn blocked_dependency_recheck_candidates_skip_user_paused_and_roots() {
        let parent = make_task();
        let dep = make_task();

        let mut paused = make_task();
        paused.parent_id = Some(parent.id);
        paused.depends_on = vec![dep.id];
        let _ = paused.transition(TaskState::Assigned);
        let _ = paused.transition(TaskState::InProgress);
        let _ = paused.transition(TaskState::Blocked {
            reason: "paused by user".into(),
        });

        let mut root_blocked = make_task();
        root_blocked.depends_on = vec![dep.id];
        let _ = root_blocked.transition(TaskState::Assigned);
        let _ = root_blocked.transition(TaskState::InProgress);
        let _ = root_blocked.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });

        assert!(blocked_dependency_recheck_candidates(&[paused, root_blocked]).is_empty());
    }
}
