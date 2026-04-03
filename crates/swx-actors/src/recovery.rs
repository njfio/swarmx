//! Crash recovery: resume in-flight tasks after daemon restart (PRD §4.3).
//!
//! On startup, queries the store for tasks in non-terminal states and
//! re-dispatches them to their assigned agents through the conductor.

use tracing::{info, warn};

use swx_core::agent::AgentId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::TaskState;
use swx_store::StoreProxy;

/// Result of crash recovery.
#[derive(Debug)]
pub struct RecoveryReport {
    /// Number of tasks found in non-terminal states.
    pub found: usize,
    /// Number of tasks successfully re-dispatched.
    pub recovered: usize,
    /// Number of tasks that couldn't be recovered (no agent, terminal state, etc.).
    pub skipped: usize,
    /// Tasks that were recovered, with their IDs and target agents.
    pub details: Vec<RecoveryDetail>,
}

/// Detail for a single recovered task.
#[derive(Debug)]
pub struct RecoveryDetail {
    pub task_id: String,
    pub agent: AgentId,
    pub state: String,
    pub action: RecoveryAction,
}

/// What action was taken for recovery.
#[derive(Debug, Clone, PartialEq)]
pub enum RecoveryAction {
    /// Task was re-dispatched to its assigned agent.
    Redispatched,
    /// Task is owned by conductor startup recovery, not direct agent redispatch.
    DeferredToStartup,
    /// Task was in a hold/blocked state — logged but not re-dispatched.
    LeftInHold,
    /// Task had no assigned agent — skipped.
    NoAgent,
}

/// Scan the store for recoverable tasks and generate messages to re-dispatch them.
///
/// Returns a RecoveryReport and a list of messages to feed into the conductor.
pub fn recover_tasks(store: &StoreProxy) -> (RecoveryReport, Vec<Message>) {
    let tasks = match store.blocking_list_recoverable_tasks() {
        Ok(t) => t,
        Err(e) => {
            warn!(error = %e, "failed to query recoverable tasks");
            return (
                RecoveryReport {
                    found: 0,
                    recovered: 0,
                    skipped: 0,
                    details: vec![],
                },
                vec![],
            );
        }
    };
    let found = tasks.len();
    let mut recovered = 0;
    let mut skipped = 0;
    let mut details = Vec::new();
    let mut messages = Vec::new();

    for task in &tasks {
        let task_id_str = task.id.to_string();
        let state_str = format!("{:?}", task.state);

        // Tasks owned by conductor startup recovery: log but don't re-dispatch
        let retrying_task = matches!(task.state, TaskState::Amending { .. })
            || (matches!(task.state, TaskState::InProgress)
                && (task.amend_count > 0 || task.gate6_failure_count > 0));

        if retrying_task {
            info!(
                task = %task_id_str,
                state = %state_str,
                "recovery: task deferred to conductor startup handling"
            );
            details.push(RecoveryDetail {
                task_id: task_id_str,
                agent: AgentId::Conductor,
                state: state_str,
                action: RecoveryAction::DeferredToStartup,
            });
            skipped += 1;
            continue;
        }

        match &task.state {
            TaskState::Blocked { .. }
            | TaskState::InReview
            | TaskState::Approved
            | TaskState::Merged
            | TaskState::Verified => {
                info!(
                    task = %task_id_str,
                    state = %state_str,
                    "recovery: task deferred to conductor startup handling"
                );
                details.push(RecoveryDetail {
                    task_id: task_id_str,
                    agent: AgentId::Conductor,
                    state: state_str,
                    action: RecoveryAction::DeferredToStartup,
                });
                skipped += 1;
                continue;
            }
            TaskState::ArbiterHold { .. }
            | TaskState::BudgetExhausted { .. }
            | TaskState::Escalated { .. } => {
                info!(
                    task = %task_id_str,
                    state = %state_str,
                    "recovery: task in hold state, leaving as-is"
                );
                details.push(RecoveryDetail {
                    task_id: task_id_str,
                    agent: task.agent.clone().unwrap_or(AgentId::Conductor),
                    state: state_str,
                    action: RecoveryAction::LeftInHold,
                });
                skipped += 1;
                continue;
            }
            _ => {}
        }

        // Determine which agent to dispatch to
        let agent = match task.agent.clone() {
            Some(a) => a,
            None => {
                // No agent assigned yet — for Created state, dispatch to conductor for routing
                if task.state == TaskState::Created {
                    info!(
                        task = %task_id_str,
                        "recovery: unassigned task, re-dispatching to conductor"
                    );
                    let msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Conductor,
                        MessageKind::TaskAssign,
                        task.id,
                        MessagePayload::TaskAssign {
                            description: task.description.clone(),
                            worktree_path: None,
                        },
                    );
                    messages.push(msg);
                    details.push(RecoveryDetail {
                        task_id: task_id_str,
                        agent: AgentId::Conductor,
                        state: state_str,
                        action: RecoveryAction::Redispatched,
                    });
                    recovered += 1;
                } else {
                    warn!(
                        task = %task_id_str,
                        state = %state_str,
                        "recovery: task has no assigned agent, skipping"
                    );
                    details.push(RecoveryDetail {
                        task_id: task_id_str,
                        agent: AgentId::Conductor,
                        state: state_str,
                        action: RecoveryAction::NoAgent,
                    });
                    skipped += 1;
                }
                continue;
            }
        };

        // Re-dispatch to assigned agent
        info!(
            task = %task_id_str,
            agent = %agent,
            state = %state_str,
            "recovery: re-dispatching task"
        );

        // Resolve worktree path: prefer the task's own worktree on disk.
        // Fall back to the parent's worktree only for legacy shared-worktree runs.
        let worktree_path = {
            let project_root = task
                .project_path
                .as_deref()
                .unwrap_or_else(|| std::path::Path::new("."));
            let wt_dir = project_root.join(".worktrees").join(task.id.to_string());
            if wt_dir.exists() {
                Some(wt_dir)
            } else if let Some(parent_id) = task.parent_id {
                let parent_wt = project_root.join(".worktrees").join(parent_id.to_string());
                if parent_wt.exists() {
                    info!(
                        task = %task_id_str,
                        parent = %parent_id,
                        path = %parent_wt.display(),
                        "recovery: sub-task falling back to legacy parent worktree"
                    );
                    Some(parent_wt)
                } else {
                    None
                }
            } else {
                None
            }
        };

        let msg = Message::new(
            AgentId::Conductor,
            agent.clone(),
            MessageKind::TaskAssign,
            task.id,
            MessagePayload::TaskAssign {
                description: task.description.clone(),
                worktree_path,
            },
        );
        messages.push(msg);

        details.push(RecoveryDetail {
            task_id: task_id_str,
            agent,
            state: state_str,
            action: RecoveryAction::Redispatched,
        });
        recovered += 1;
    }

    if found > 0 {
        info!(found, recovered, skipped, "crash recovery complete");
    }

    (
        RecoveryReport {
            found,
            recovered,
            skipped,
            details,
        },
        messages,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;
    use swx_core::task::Task;

    fn test_store() -> StoreProxy {
        StoreProxy::new_in_memory().unwrap()
    }

    fn make_task(state: TaskState, agent: Option<AgentId>) -> Task {
        let mut task = Task::new("test".into(), "test task".into(), ProjectId::new());
        // Force state for testing
        task.state = state;
        task.agent = agent;
        task
    }

    #[test]
    fn recovery_no_tasks() {
        let store = test_store();
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 0);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
    }

    #[test]
    fn recovery_skips_terminal_tasks() {
        let store = test_store();
        {
            let mut task = make_task(TaskState::Created, Some(AgentId::Backend));
            task.state = TaskState::Closed;
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 0);
        assert!(messages.is_empty());
    }

    #[test]
    fn recovery_redispatches_in_progress() {
        let store = test_store();
        {
            let task = make_task(TaskState::InProgress, Some(AgentId::Backend));
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.recovered, 1);
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].to, AgentId::Backend);
    }

    #[test]
    fn recovery_leaves_hold_tasks() {
        let store = test_store();
        {
            let task = make_task(
                TaskState::ArbiterHold {
                    reason: "paused".into(),
                },
                Some(AgentId::Backend),
            );
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.skipped, 1);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
        assert_eq!(report.details[0].action, RecoveryAction::LeftInHold);
    }

    #[test]
    fn recovery_defers_blocked_tasks_to_startup() {
        let store = test_store();
        {
            let task = make_task(
                TaskState::Blocked {
                    reason: "dep".into(),
                },
                Some(AgentId::Backend),
            );
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.skipped, 1);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
        assert_eq!(report.details[0].action, RecoveryAction::DeferredToStartup);
        assert_eq!(report.details[0].agent, AgentId::Conductor);
    }

    #[test]
    fn recovery_defers_merged_task_to_startup() {
        let store = test_store();
        {
            let task = make_task(TaskState::Merged, Some(AgentId::Backend));
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.skipped, 1);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
        assert_eq!(report.details[0].action, RecoveryAction::DeferredToStartup);
    }

    #[test]
    fn recovery_defers_in_review_and_approved_to_startup() {
        let store = test_store();
        {
            let in_review = make_task(TaskState::InReview, Some(AgentId::Reviewer));
            store.blocking_insert_task(&in_review).unwrap();

            let approved = make_task(TaskState::Approved, Some(AgentId::Backend));
            store.blocking_insert_task(&approved).unwrap();
        }

        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 2);
        assert_eq!(report.skipped, 2);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
        assert!(report
            .details
            .iter()
            .all(|detail| detail.action == RecoveryAction::DeferredToStartup));
    }

    #[test]
    fn recovery_defers_retrying_tasks_to_startup() {
        let store = test_store();
        {
            let mut amending =
                make_task(TaskState::Amending { attempt: 1 }, Some(AgentId::Backend));
            amending.amend_count = 1;
            store.blocking_insert_task(&amending).unwrap();

            let mut gate6_retry = make_task(TaskState::InProgress, Some(AgentId::Backend));
            gate6_retry.gate6_failure_count = 1;
            store.blocking_insert_task(&gate6_retry).unwrap();
        }

        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 2);
        assert_eq!(report.skipped, 2);
        assert_eq!(report.recovered, 0);
        assert!(messages.is_empty());
        assert!(report
            .details
            .iter()
            .all(|detail| detail.action == RecoveryAction::DeferredToStartup));
    }

    #[test]
    fn recovery_handles_no_agent() {
        let store = test_store();
        {
            let task = make_task(TaskState::InProgress, None);
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.skipped, 1);
        assert!(messages.is_empty());
        assert_eq!(report.details[0].action, RecoveryAction::NoAgent);
    }

    #[test]
    fn recovery_redispatches_created_without_agent() {
        let store = test_store();
        {
            let task = make_task(TaskState::Created, None);
            store.blocking_insert_task(&task).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 1);
        assert_eq!(report.recovered, 1);
        assert_eq!(messages.len(), 1);
        // Created tasks with no agent go to Conductor for routing
        assert_eq!(messages[0].to, AgentId::Conductor);
    }

    #[test]
    fn recovery_multiple_tasks() {
        let store = test_store();
        {
            // Task 1: InProgress with agent
            let t1 = make_task(TaskState::InProgress, Some(AgentId::Frontend));
            store.blocking_insert_task(&t1).unwrap();
            // Task 2: InReview (startup-owned)
            let t2 = make_task(TaskState::InReview, Some(AgentId::Reviewer));
            store.blocking_insert_task(&t2).unwrap();
            // Task 3: Closed (terminal)
            let mut t3 = make_task(TaskState::Created, Some(AgentId::Backend));
            t3.state = TaskState::Closed;
            store.blocking_insert_task(&t3).unwrap();
            // Task 4: Blocked (startup-owned)
            let t4 = make_task(
                TaskState::Blocked {
                    reason: "dep".into(),
                },
                Some(AgentId::Backend),
            );
            store.blocking_insert_task(&t4).unwrap();
        }
        let (report, messages) = recover_tasks(&store);
        assert_eq!(report.found, 3); // 3 non-terminal
        assert_eq!(report.recovered, 1); // InProgress
        assert_eq!(report.skipped, 2); // Blocked + InReview deferred to startup
        assert_eq!(messages.len(), 1);
    }
}
