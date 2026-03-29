use swx_core::task::{Task, TaskState};

pub(crate) const LEGACY_USER_PAUSE_REASON: &str = "paused by user";

pub(crate) fn can_user_pause_task(task: &Task) -> bool {
    task.state.can_transition_to(&TaskState::ArbiterHold {
        reason: String::new(),
    })
}

pub(crate) fn can_user_veto_task(task: &Task) -> bool {
    can_user_pause_task(task)
}

pub(crate) fn is_legacy_user_paused(state: &TaskState) -> bool {
    matches!(state, TaskState::Blocked { reason } if reason == LEGACY_USER_PAUSE_REASON)
}

pub(crate) fn can_user_resume_task(task: &Task) -> bool {
    matches!(
        task.state,
        TaskState::ArbiterHold { .. } | TaskState::BudgetExhausted { .. }
    ) || is_legacy_user_paused(&task.state)
}

pub(crate) fn can_user_lift_veto(task: &Task) -> bool {
    matches!(task.state, TaskState::ArbiterHold { .. })
}

pub(crate) fn can_user_approve_review(task: &Task) -> bool {
    matches!(task.state, TaskState::InReview)
}

pub(crate) fn can_user_reject_review(task: &Task) -> bool {
    matches!(task.state, TaskState::InReview)
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;

    #[test]
    fn user_pause_checks_arbiter_hold_transition() {
        let mut task = Task::new("pause".into(), "pause desc".into(), ProjectId::new());
        assert!(!can_user_pause_task(&task));

        task.transition(TaskState::Assigned).unwrap();
        assert!(can_user_pause_task(&task));
    }

    #[test]
    fn user_resume_allows_legacy_blocked_pause_only() {
        let mut task = Task::new("resume".into(), "resume desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::Blocked {
            reason: LEGACY_USER_PAUSE_REASON.into(),
        });
        assert!(can_user_resume_task(&task));

        task.state = TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        };
        assert!(!can_user_resume_task(&task));
    }

    #[test]
    fn approve_and_lift_veto_checks_are_state_specific() {
        let mut task = Task::new("review".into(), "review desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        assert!(can_user_approve_review(&task));
        assert!(can_user_reject_review(&task));
        assert!(!can_user_lift_veto(&task));

        task.state = TaskState::ArbiterHold {
            reason: "vetoed".into(),
        };
        assert!(can_user_lift_veto(&task));
        assert!(!can_user_approve_review(&task));
        assert!(!can_user_reject_review(&task));
    }
}
