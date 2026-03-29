use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

use crate::agent::AgentId;
use crate::artifact::Artifact;
#[allow(unused_imports)]
use crate::id::SkillId;
use crate::id::{EpicId, ProjectId, TaskId, WorktreeId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    Critical,
    High,
    #[default]
    Normal,
    Low,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum TaskState {
    Created,
    Assigned,
    InProgress,
    InReview,
    Approved,
    Merged,
    Verified,
    Closed,
    Blocked { reason: String },
    Escalated { reason: String },
    ArbiterHold { reason: String },
    BudgetExhausted { reason: String },
    Cancelled,
    Amending { attempt: u8 },
    Reverting,
}

impl TaskState {
    pub fn valid_transitions(&self) -> Vec<TaskState> {
        use TaskState::*;
        match self {
            Created => vec![
                Assigned,
                Blocked {
                    reason: String::new(),
                },
                Cancelled,
            ],
            Assigned => vec![
                InProgress,
                InReview,
                Blocked {
                    reason: String::new(),
                },
                ArbiterHold {
                    reason: String::new(),
                },
                Cancelled,
            ],
            InProgress => vec![
                InReview,
                Amending { attempt: 0 },
                Blocked {
                    reason: String::new(),
                },
                Escalated {
                    reason: String::new(),
                },
                ArbiterHold {
                    reason: String::new(),
                },
                BudgetExhausted {
                    reason: String::new(),
                },
                Cancelled,
            ],
            InReview => vec![
                Approved,
                Amending { attempt: 0 },
                ArbiterHold {
                    reason: String::new(),
                },
            ],
            Approved => vec![
                Merged,
                Amending { attempt: 0 },
                ArbiterHold {
                    reason: String::new(),
                },
            ],
            Merged => vec![
                Verified,
                Reverting,
                Amending { attempt: 0 },
                ArbiterHold {
                    reason: String::new(),
                },
            ],
            Verified => vec![Closed],
            Amending { .. } => vec![InProgress],
            Blocked { .. } => vec![
                Assigned,
                InProgress,
                ArbiterHold {
                    reason: String::new(),
                },
                Cancelled,
            ],
            Escalated { .. } => vec![Assigned, Cancelled],
            ArbiterHold { .. } => vec![Assigned, InProgress, Amending { attempt: 0 }, Cancelled],
            BudgetExhausted { .. } => vec![Assigned, InProgress, Cancelled],
            Reverting => vec![Amending { attempt: 0 }, Cancelled],
            Closed | Cancelled => vec![],
        }
    }

    pub fn can_transition_to(&self, target: &TaskState) -> bool {
        self.valid_transitions()
            .iter()
            .any(|s| std::mem::discriminant(s) == std::mem::discriminant(target))
    }

    pub fn is_terminal(&self) -> bool {
        matches!(self, TaskState::Closed | TaskState::Cancelled)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: TaskId,
    pub epic: Option<EpicId>,
    pub title: String,
    pub description: String,
    pub agent: Option<AgentId>,
    pub state: TaskState,
    pub priority: Priority,
    pub acceptance_criteria: Vec<String>,
    pub inputs: Vec<Artifact>,
    pub outputs: Vec<Artifact>,
    pub constraints: Vec<String>,
    pub context_files: Vec<PathBuf>,
    pub depends_on: Vec<TaskId>,
    pub blocks: Vec<TaskId>,
    pub parent_id: Option<TaskId>,
    pub project: ProjectId,
    /// Filesystem path to the project repo agents work within.
    /// Persisted so it survives daemon restarts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_path: Option<PathBuf>,
    pub worktree: Option<WorktreeId>,
    pub branch: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub token_budget: Option<u64>,
    pub tokens_used: u64,
    /// Persistent amend attempt counter — survives state transitions.
    /// Incremented each time the task enters an amend cycle (gate 3 failure
    /// or reviewer feedback).  Compared against `max_amend_attempts` to
    /// decide when to escalate instead of retrying.
    #[serde(default)]
    pub amend_count: u8,
    /// Consecutive Gate 3 failure counter. When this reaches the circuit
    /// breaker threshold (`GATE3_DEBUG_THRESHOLD` in the Conductor), the
    /// task is dispatched to `@debug` for root cause analysis instead of
    /// re-dispatching to the same agent.  Reset to 0 on Gate 3 pass.
    #[serde(default)]
    pub gate3_failure_count: u8,
    /// Gate 6 (post-merge verification) failure counter.  On the first
    /// failure the task is re-dispatched to the original execution agent
    /// with the error output appended.  On the second failure the task
    /// transitions to `Reverting`.
    #[serde(default)]
    pub gate6_failure_count: u8,
    /// Number of times this task has been sent back through the planning
    /// pipeline after a sub-task failure indicated the plan itself was wrong.
    /// Bounded by `MAX_REPLANS` in the Conductor to prevent infinite loops.
    #[serde(default)]
    pub replan_count: u8,
}

impl Task {
    pub fn new(title: String, description: String, project: ProjectId) -> Self {
        let now = Utc::now();
        Self {
            id: TaskId::new(),
            epic: None,
            title,
            description,
            agent: None,
            state: TaskState::Created,
            priority: Priority::default(),
            acceptance_criteria: vec![],
            inputs: vec![],
            outputs: vec![],
            constraints: vec![],
            context_files: vec![],
            depends_on: vec![],
            blocks: vec![],
            parent_id: None,
            project,
            project_path: None,
            worktree: None,
            branch: None,
            created_at: now,
            updated_at: now,
            token_budget: None,
            tokens_used: 0,
            amend_count: 0,
            gate3_failure_count: 0,
            gate6_failure_count: 0,
            replan_count: 0,
        }
    }

    pub fn transition(&mut self, new_state: TaskState) -> Result<(), TaskTransitionError> {
        // Idempotent: if already in the target state, treat as no-op.
        // This prevents errors from duplicate fan-out completions and race conditions.
        if std::mem::discriminant(&self.state) == std::mem::discriminant(&new_state) {
            return Ok(());
        }
        if !self.state.can_transition_to(&new_state) {
            return Err(TaskTransitionError {
                from: self.state.clone(),
                to: new_state,
            });
        }
        self.state = new_state;
        self.updated_at = Utc::now();
        Ok(())
    }
}

#[derive(Debug, thiserror::Error)]
#[error("invalid task transition from {from:?} to {to:?}")]
pub struct TaskTransitionError {
    pub from: TaskState,
    pub to: TaskState,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_state_created_to_assigned() {
        let state = TaskState::Created;
        assert!(state.can_transition_to(&TaskState::Assigned));
    }

    #[test]
    fn task_state_created_cannot_skip_to_merged() {
        let state = TaskState::Created;
        assert!(!state.can_transition_to(&TaskState::Merged));
    }

    #[test]
    fn task_state_closed_is_terminal() {
        assert!(TaskState::Closed.is_terminal());
        assert!(TaskState::Cancelled.is_terminal());
        assert!(!TaskState::InProgress.is_terminal());
    }

    #[test]
    fn task_transition_updates_state() {
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        assert!(matches!(task.state, TaskState::Created));
        task.transition(TaskState::Assigned).unwrap();
        assert!(matches!(task.state, TaskState::Assigned));
    }

    #[test]
    fn task_transition_rejects_invalid() {
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        let result = task.transition(TaskState::Merged);
        assert!(result.is_err());
    }

    #[test]
    fn task_state_serde_roundtrip() {
        let state = TaskState::Blocked {
            reason: "waiting on API".into(),
        };
        let json = serde_json::to_string(&state).unwrap();
        let parsed: TaskState = serde_json::from_str(&json).unwrap();
        assert_eq!(state, parsed);
    }

    #[test]
    fn arbiter_hold_transition() {
        let state = TaskState::InProgress;
        assert!(state.can_transition_to(&TaskState::ArbiterHold {
            reason: "veto".into()
        }));
    }

    #[test]
    fn blocked_to_arbiter_hold_transition() {
        let state = TaskState::Blocked {
            reason: "waiting on dependency".into(),
        };
        assert!(state.can_transition_to(&TaskState::ArbiterHold {
            reason: "dependency failed".into()
        }));
    }

    #[test]
    fn arbiter_hold_to_amending() {
        let state = TaskState::ArbiterHold {
            reason: "merge failure".into(),
        };
        assert!(state.can_transition_to(&TaskState::Amending { attempt: 1 }));
    }

    #[test]
    fn in_progress_to_amending() {
        let state = TaskState::InProgress;
        assert!(state.can_transition_to(&TaskState::Amending { attempt: 1 }));
    }

    #[test]
    fn approved_to_amending() {
        let state = TaskState::Approved;
        assert!(state.can_transition_to(&TaskState::Amending { attempt: 1 }));
    }

    #[test]
    fn in_progress_to_budget_exhausted() {
        let state = TaskState::InProgress;
        assert!(state.can_transition_to(&TaskState::BudgetExhausted {
            reason: "budget hit".into()
        }));
    }

    #[test]
    fn budget_exhausted_to_assigned() {
        let state = TaskState::BudgetExhausted {
            reason: "budget hit".into(),
        };
        assert!(state.can_transition_to(&TaskState::Assigned));
    }

    #[test]
    fn budget_exhausted_to_in_progress() {
        let state = TaskState::BudgetExhausted {
            reason: "budget hit".into(),
        };
        assert!(state.can_transition_to(&TaskState::InProgress));
    }

    #[test]
    fn budget_exhausted_to_cancelled() {
        let state = TaskState::BudgetExhausted {
            reason: "budget hit".into(),
        };
        assert!(state.can_transition_to(&TaskState::Cancelled));
    }

    #[test]
    fn budget_exhausted_is_not_terminal() {
        assert!(!TaskState::BudgetExhausted {
            reason: "test".into()
        }
        .is_terminal());
    }

    #[test]
    fn budget_exhausted_serde_roundtrip() {
        let state = TaskState::BudgetExhausted {
            reason: "token budget exhausted (500000/500000)".into(),
        };
        let json = serde_json::to_string(&state).unwrap();
        let parsed: TaskState = serde_json::from_str(&json).unwrap();
        assert_eq!(state, parsed);
    }
}
