use swx_core::task::TaskState;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DependencySnapshot {
    pub id: String,
    pub state: Option<TaskState>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DependencyStatus {
    Ready,
    Waiting,
    Failed(Vec<String>),
}

pub fn evaluate_dependency_status(dependencies: &[DependencySnapshot]) -> DependencyStatus {
    if dependencies.is_empty() {
        return DependencyStatus::Ready;
    }

    let mut failed = Vec::new();
    for dependency in dependencies {
        let Some(state) = dependency.state.as_ref() else {
            return DependencyStatus::Waiting;
        };

        match state {
            TaskState::Closed | TaskState::Verified | TaskState::Merged => {}
            TaskState::Cancelled
            | TaskState::ArbiterHold { .. }
            | TaskState::Reverting
            | TaskState::BudgetExhausted { .. }
            | TaskState::Escalated { .. } => {
                failed.push(format!(
                    "{} ({})",
                    dependency.id,
                    summarize_failed_dependency(state)
                ));
            }
            _ => return DependencyStatus::Waiting,
        }
    }

    if failed.is_empty() {
        DependencyStatus::Ready
    } else {
        DependencyStatus::Failed(failed)
    }
}

pub fn summarize_failed_dependency(state: &TaskState) -> String {
    match state {
        TaskState::ArbiterHold { reason } => {
            if reason.starts_with("dependent task blocked by failed prerequisite:") {
                "arbiter_hold: blocked by failed prerequisite".to_string()
            } else {
                format!("arbiter_hold: {reason}")
            }
        }
        TaskState::Blocked { reason } => {
            if reason.starts_with("dependency failed before dispatch:")
                || reason.starts_with("dependent task blocked by failed prerequisite:")
            {
                "blocked: failed prerequisite".to_string()
            } else {
                format!("blocked: {reason}")
            }
        }
        TaskState::BudgetExhausted { .. } => "budget_exhausted".to_string(),
        TaskState::Cancelled => "cancelled".to_string(),
        TaskState::Reverting => "reverting".to_string(),
        TaskState::Escalated { reason } => format!("escalated: {reason}"),
        other => format!("{other:?}"),
    }
}

pub fn format_failed_dependencies(failed: &[String]) -> String {
    failed.join(", ")
}

pub fn dependent_task_blocked_reason(failed: &[String]) -> String {
    format!(
        "dependent task blocked by failed prerequisite: {}",
        format_failed_dependencies(failed)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarize_failed_dependency_collapses_recursive_reasons() {
        let state = TaskState::ArbiterHold {
            reason: "dependent task blocked by failed prerequisite: 01ABC (ArbiterHold { reason: \"max amendment attempts (5) exceeded\" })".into(),
        };

        assert_eq!(
            summarize_failed_dependency(&state),
            "arbiter_hold: blocked by failed prerequisite"
        );
    }

    #[test]
    fn dependent_task_blocked_reason_joins_failures() {
        let reason = dependent_task_blocked_reason(&[
            "task-a (arbiter_hold: failed prerequisite)".into(),
            "task-b (blocked: failed prerequisite)".into(),
        ]);
        assert!(reason.contains("dependent task blocked by failed prerequisite:"));
        assert!(reason.contains("task-a"));
        assert!(reason.contains("task-b"));
    }

    #[test]
    fn evaluate_dependency_status_waits_on_missing_dependency() {
        let status = evaluate_dependency_status(&[DependencySnapshot {
            id: "task-a".into(),
            state: None,
        }]);
        assert_eq!(status, DependencyStatus::Waiting);
    }

    #[test]
    fn evaluate_dependency_status_collects_failed_terminal_dependencies() {
        let status = evaluate_dependency_status(&[
            DependencySnapshot {
                id: "task-a".into(),
                state: Some(TaskState::Merged),
            },
            DependencySnapshot {
                id: "task-b".into(),
                state: Some(TaskState::ArbiterHold {
                    reason: "max amendment attempts (5) exceeded".into(),
                }),
            },
        ]);

        assert_eq!(
            status,
            DependencyStatus::Failed(vec![
                "task-b (arbiter_hold: max amendment attempts (5) exceeded)".into()
            ])
        );
    }
}
