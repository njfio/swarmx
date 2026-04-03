use crate::context_builder::ContextBuilder;
use crate::retry_policy::{retry_resume_plan, RetryResumePlan};
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::task::{Task, TaskState};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RetryReplayAction {
    Gate6 {
        state_detail: String,
        gate6_output: String,
    },
    Contextual {
        state_detail: String,
        active_feedback: String,
        dispatch_label: &'static str,
    },
    Unrecoverable {
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReviewerAmendAction {
    Debounced,
    Escalate {
        reason: String,
    },
    Amend {
        new_attempt: u8,
        state_detail: String,
        active_feedback: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Gate3FailureAction {
    BudgetExhausted(Gate3BudgetExhaustedPlan),
    Escalate {
        reason: String,
    },
    Debug(Gate3DebugPlan),
    Amend {
        new_attempt: u8,
        state_detail: String,
        active_feedback: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DebugDiagnosisAction {
    Escalate { reason: String },
    Replan,
    Redispatch(DebugRedispatchPlan),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DebugHandoffAction {
    EscalateTask {
        reason: String,
    },
    EscalateParent {
        parent_id: TaskId,
        reason: String,
    },
    ReplanParent(DebugParentReplanPlan),
    Redispatch {
        original_agent: AgentId,
        plan: DebugRedispatchPlan,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate3FailureMetadata {
    pub state_event: &'static str,
    pub state_detail: String,
    pub reflection_outcome: &'static str,
    pub trigger_actions: Vec<&'static str>,
    pub skill_detail_prefix: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DebugReplanPlan {
    pub state_detail: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DebugRedispatchPlan {
    pub state_event: &'static str,
    pub state_detail: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DebugParentReplanPlan {
    pub parent_id: TaskId,
    pub new_replan_count: u8,
    pub state_event: &'static str,
    pub state_detail: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate3BudgetExhaustedPlan {
    pub state_event: &'static str,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gate3DebugPlan {
    pub state_event: &'static str,
    pub state_detail: String,
    pub original_agent: AgentId,
    pub description: String,
}

pub fn build_contextual_retry_description(
    task_description: &str,
    active_feedback: &str,
    episodic_memories: Option<&str>,
    skill_injections: &[(String, String)],
    scaffold_context: &str,
) -> String {
    let mut builder = ContextBuilder::new(150_000)
        .task_spec(task_description)
        .active_feedback(active_feedback);

    if let Some(context_text) = episodic_memories.filter(|text| !text.is_empty()) {
        builder = builder.episodic_memories(context_text);
    }

    for (skill_id, body) in skill_injections {
        builder = builder.active_skill(skill_id, body);
    }

    let built = builder.build();
    if scaffold_context.is_empty() {
        built.user_message
    } else {
        format!("{}{}", built.user_message, scaffold_context)
    }
}

pub fn prepare_retry_replay_action(
    task: &Task,
    gate6_output: Option<&str>,
    gate3_output: Option<&str>,
    amend_detail: Option<&str>,
    max_amend_attempts: u32,
) -> RetryReplayAction {
    match retry_resume_plan(
        task,
        gate6_output,
        gate3_output,
        amend_detail,
        max_amend_attempts,
    ) {
        RetryResumePlan::Gate6 {
            state_detail,
            gate6_output,
        } => RetryReplayAction::Gate6 {
            state_detail,
            gate6_output,
        },
        RetryResumePlan::Gate3 {
            state_detail,
            active_feedback,
        } => RetryReplayAction::Contextual {
            state_detail,
            active_feedback,
            dispatch_label: "gate 3 amend",
        },
        RetryResumePlan::ReviewerAmend {
            state_detail,
            active_feedback,
        } => RetryReplayAction::Contextual {
            state_detail,
            active_feedback,
            dispatch_label: "amend",
        },
        RetryResumePlan::Unrecoverable { reason } => RetryReplayAction::Unrecoverable { reason },
    }
}

pub fn prepare_gate3_failure_action(
    task: &Task,
    gate3_output: &str,
    budget_exhausted: bool,
    max_amend_attempts: u8,
    max_total_failures: u8,
    debug_threshold: u8,
    worktree_display: &str,
) -> Gate3FailureAction {
    if budget_exhausted {
        return Gate3FailureAction::BudgetExhausted(Gate3BudgetExhaustedPlan {
            state_event: "budget_exhausted",
            reason: format!("token budget exhausted, checkpoint saved: {}", gate3_output),
        });
    }

    if task.gate3_failure_count >= max_total_failures {
        return Gate3FailureAction::Escalate {
            reason: format!(
                "Gate 3 failed {} times (max {}). Last error: {}",
                task.gate3_failure_count, max_total_failures, gate3_output
            ),
        };
    }

    if task.gate3_failure_count >= debug_threshold {
        if let Some(original_agent) = task.agent.clone() {
            return Gate3FailureAction::Debug(Gate3DebugPlan {
                state_event: "gate3_debug_escalation",
                state_detail: format!(
                    "circuit breaker: {} consecutive gate 3 failures, escalating to @debug",
                    task.gate3_failure_count
                ),
                description: format!(
                    "[GATE 3 CIRCUIT BREAKER — DEBUG DIAGNOSIS REQUESTED]\n\n\
                     Task: {}\n\n\
                     Original agent: @{}\n\n\
                     Consecutive Gate 3 failures: {}\n\n\
                     Worktree: {}\n\n\
                     The following build/typecheck errors have persisted across {} attempts.\n\n\
                     Diagnose the root cause. If the issue is a fundamental architecture or \
                     design problem that cannot be fixed by the execution agent, include the \
                     word UNFIXABLE or STRUCTURAL in your summary.\n\n\
                     Otherwise, provide a clear diagnosis with the specific fix instructions.\n\n\
                     Build output:\n{}",
                    task.description,
                    original_agent,
                    task.gate3_failure_count,
                    worktree_display,
                    task.gate3_failure_count,
                    gate3_output
                ),
                original_agent,
            });
        }
    }

    let current_attempt = task.amend_count;
    if current_attempt >= max_amend_attempts {
        return Gate3FailureAction::Escalate {
            reason: format!(
                "gate 3 failed after {} amendment attempts: {}",
                max_amend_attempts, gate3_output
            ),
        };
    }

    let new_attempt = current_attempt + 1;
    Gate3FailureAction::Amend {
        new_attempt,
        state_detail: format!(
            "gate3 attempt {}/{}: {}",
            new_attempt, max_amend_attempts, gate3_output
        ),
        active_feedback: format!(
            "[Gate 3 BUILD VERIFICATION FAILED — attempt {}/{}]\n\n\
             The build/typecheck command failed with the errors below. You MUST fix these errors using edit_file.\n\n\
             Read the error messages carefully — each one tells you the file, line number, and what's wrong.\n\n\
             Common fixes: add null checks (x!), add missing properties, fix type mismatches.\n\n\
             {}",
            new_attempt, max_amend_attempts, gate3_output
        ),
    }
}

pub fn prepare_reviewer_amend_action(
    task: &Task,
    feedback_detail: &str,
    max_amend_attempts: u8,
) -> ReviewerAmendAction {
    if matches!(task.state, TaskState::InProgress) {
        return ReviewerAmendAction::Debounced;
    }

    let current_attempt = task.amend_count;
    if current_attempt >= max_amend_attempts {
        return ReviewerAmendAction::Escalate {
            reason: format!("max amendment attempts ({}) exceeded", max_amend_attempts),
        };
    }

    let new_attempt = current_attempt + 1;
    ReviewerAmendAction::Amend {
        new_attempt,
        state_detail: format!(
            "attempt {}/{}: {}",
            new_attempt, max_amend_attempts, feedback_detail
        ),
        active_feedback: format!(
            "[Amendment attempt {}/{}]: {}",
            new_attempt, max_amend_attempts, feedback_detail
        ),
    }
}

pub fn prepare_debug_diagnosis_action(task: &Task, diagnosis: &str) -> DebugDiagnosisAction {
    if diagnosis.contains("UNFIXABLE") || diagnosis.contains("STRUCTURAL") {
        return DebugDiagnosisAction::Escalate {
            reason: format!(
                "@debug diagnosed gate 3 failure as unrecoverable: {}",
                diagnosis.chars().take(300).collect::<String>()
            ),
        };
    }

    if diagnosis.contains("PLAN_WRONG") || diagnosis.contains("REPLAN") {
        return DebugDiagnosisAction::Replan;
    }

    DebugDiagnosisAction::Redispatch(DebugRedispatchPlan {
        state_event: "debug_diagnosis",
        state_detail: diagnosis.chars().take(200).collect::<String>(),
        description: format!(
            "{}\n\n[DEBUG AGENT DIAGNOSIS]\n\
             The @debug agent analyzed your repeated Gate 3 failures and identified the root cause:\n\n\
             {}\n\n\
             Apply the above diagnosis to fix the remaining build/typecheck errors.",
            task.description, diagnosis
        ),
    })
}

pub fn gate3_failure_metadata(gate3_output: &str) -> Gate3FailureMetadata {
    Gate3FailureMetadata {
        state_event: "gate3_failed",
        state_detail: gate3_output.chars().take(200).collect(),
        reflection_outcome: "fail:gate3_failed:gate3",
        trigger_actions: vec!["verification_failed"],
        skill_detail_prefix: "verification_failed",
    }
}

pub fn prepare_debug_replan_plan(
    failed_task_id: TaskId,
    diagnosis: &str,
    completed_siblings: &[String],
    parent_description: &str,
    replan_count: u8,
) -> DebugReplanPlan {
    let completed_list = if completed_siblings.is_empty() {
        "none".to_string()
    } else {
        completed_siblings.join(", ")
    };

    DebugReplanPlan {
        state_detail: format!(
            "sub-task {} failed, replanning (attempt {})",
            failed_task_id, replan_count
        ),
        description: format!(
            "REPLAN: Sub-task {} failed with: {}\n\
             Completed sub-tasks: {}\n\
             Revise the remaining plan.\n\n\
             Original description:\n{}",
            failed_task_id,
            diagnosis.chars().take(500).collect::<String>(),
            completed_list,
            parent_description,
        ),
    }
}

pub fn prepare_debug_handoff_action(
    task: &Task,
    original_agent: AgentId,
    diagnosis: &str,
    parent: Option<&Task>,
    completed_siblings: &[String],
    max_replans: u8,
) -> DebugHandoffAction {
    match prepare_debug_diagnosis_action(task, diagnosis) {
        DebugDiagnosisAction::Escalate { reason } => DebugHandoffAction::EscalateTask { reason },
        DebugDiagnosisAction::Redispatch(plan) => DebugHandoffAction::Redispatch {
            original_agent,
            plan,
        },
        DebugDiagnosisAction::Replan => {
            if let Some(parent) = parent {
                if parent.replan_count >= max_replans {
                    return DebugHandoffAction::EscalateParent {
                        parent_id: parent.id,
                        reason: format!(
                            "replan limit ({}) reached for parent task after sub-task {} failure",
                            max_replans, task.id
                        ),
                    };
                }

                let new_replan_count = parent.replan_count.saturating_add(1);
                let replan_plan = prepare_debug_replan_plan(
                    task.id,
                    diagnosis,
                    completed_siblings,
                    &parent.description,
                    new_replan_count,
                );
                DebugHandoffAction::ReplanParent(DebugParentReplanPlan {
                    parent_id: parent.id,
                    new_replan_count,
                    state_event: "replanning",
                    state_detail: replan_plan.state_detail,
                    description: replan_plan.description,
                })
            } else {
                DebugHandoffAction::Redispatch {
                    original_agent,
                    plan: DebugRedispatchPlan {
                        state_event: "debug_diagnosis",
                        state_detail: format!(
                            "@debug requested replanning but no parent task exists; redispatching with diagnosis: {}",
                            diagnosis.trim()
                        ),
                        description: format!(
                            "{}\n\n[DEBUG AGENT DIAGNOSIS]\n\
                             The @debug agent requested replanning, but no parent task exists.\n\n\
                             Apply this diagnosis directly:\n{}",
                            task.description,
                            diagnosis.trim()
                        ),
                    },
                }
            }
        }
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
    fn prepare_retry_replay_action_prefers_gate6() {
        let mut task = make_task();
        task.gate6_failure_count = 1;

        match prepare_retry_replay_action(
            &task,
            Some("post-merge broke"),
            Some("build broke"),
            None,
            5,
        ) {
            RetryReplayAction::Gate6 {
                state_detail,
                gate6_output,
            } => {
                assert!(state_detail.contains("Gate 6"));
                assert_eq!(gate6_output, "post-merge broke");
            }
            other => panic!("expected Gate6 action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_retry_replay_action_routes_gate3_to_contextual_dispatch() {
        let mut task = make_task();
        task.amend_count = 2;

        match prepare_retry_replay_action(&task, None, Some("missing semicolon"), None, 5) {
            RetryReplayAction::Contextual {
                state_detail,
                active_feedback,
                dispatch_label,
            } => {
                assert!(state_detail.contains("Gate 3"));
                assert!(active_feedback.contains("missing semicolon"));
                assert_eq!(dispatch_label, "gate 3 amend");
            }
            other => panic!("expected contextual gate3 action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_retry_replay_action_routes_reviewer_amend_to_contextual_dispatch() {
        let mut task = make_task();
        task.amend_count = 1;

        match prepare_retry_replay_action(&task, None, None, Some("fix the review"), 5) {
            RetryReplayAction::Contextual {
                state_detail,
                active_feedback,
                dispatch_label,
            } => {
                assert!(state_detail.contains("reviewer amend"));
                assert!(active_feedback.contains("fix the review"));
                assert_eq!(dispatch_label, "amend");
            }
            other => panic!("expected reviewer amend action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_reviewer_amend_action_debounces_in_progress_task() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);

        assert_eq!(
            prepare_reviewer_amend_action(&task, "fix review findings", 5),
            ReviewerAmendAction::Debounced
        );
    }

    #[test]
    fn prepare_reviewer_amend_action_escalates_at_limit() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.amend_count = 5;

        match prepare_reviewer_amend_action(&task, "fix review findings", 5) {
            ReviewerAmendAction::Escalate { reason } => {
                assert!(reason.contains("max amendment attempts"));
            }
            other => panic!("expected escalate action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_reviewer_amend_action_builds_retry_feedback() {
        let mut task = make_task();
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.amend_count = 1;

        match prepare_reviewer_amend_action(&task, "fix missing validation", 5) {
            ReviewerAmendAction::Amend {
                new_attempt,
                state_detail,
                active_feedback,
            } => {
                assert_eq!(new_attempt, 2);
                assert!(state_detail.contains("2/5"));
                assert!(active_feedback.contains("fix missing validation"));
            }
            other => panic!("expected amend action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_gate3_failure_action_routes_budget_exhaustion() {
        let task = make_task();

        match prepare_gate3_failure_action(&task, "compile failed", true, 5, 8, 3, ".") {
            Gate3FailureAction::BudgetExhausted(Gate3BudgetExhaustedPlan {
                state_event,
                reason,
            }) => {
                assert_eq!(state_event, "budget_exhausted");
                assert!(reason.contains("budget exhausted"));
            }
            other => panic!("expected budget exhausted action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_gate3_failure_action_routes_debug_after_threshold() {
        let mut task = make_task();
        task.agent = Some(AgentId::Backend);
        task.gate3_failure_count = 3;

        match prepare_gate3_failure_action(&task, "compile failed", false, 5, 8, 3, "/tmp/wt") {
            Gate3FailureAction::Debug(Gate3DebugPlan {
                state_event,
                original_agent,
                state_detail,
                description,
            }) => {
                assert_eq!(state_event, "gate3_debug_escalation");
                assert_eq!(original_agent, AgentId::Backend);
                assert!(state_detail.contains("circuit breaker"));
                assert!(description.contains("Original agent:"));
                assert!(description.contains("/tmp/wt"));
            }
            other => panic!("expected debug action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_gate3_failure_action_builds_amend_feedback() {
        let mut task = make_task();
        task.amend_count = 1;
        task.gate3_failure_count = 1;

        match prepare_gate3_failure_action(&task, "missing field", false, 5, 8, 3, ".") {
            Gate3FailureAction::Amend {
                new_attempt,
                state_detail,
                active_feedback,
            } => {
                assert_eq!(new_attempt, 2);
                assert!(state_detail.contains("gate3 attempt 2/5"));
                assert!(active_feedback.contains("missing field"));
            }
            other => panic!("expected amend action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_gate3_failure_action_escalates_after_amend_limit() {
        let mut task = make_task();
        task.amend_count = 5;

        match prepare_gate3_failure_action(&task, "missing field", false, 5, 8, 3, ".") {
            Gate3FailureAction::Escalate { reason } => {
                assert!(reason.contains("gate 3 failed after 5 amendment attempts"));
            }
            other => panic!("expected escalate action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_debug_diagnosis_action_escalates_unfixable() {
        let task = make_task();

        match prepare_debug_diagnosis_action(&task, "STRUCTURAL: shared contract is broken") {
            DebugDiagnosisAction::Escalate { reason } => {
                assert!(reason.contains("unrecoverable"));
                assert!(reason.contains("STRUCTURAL"));
            }
            other => panic!("expected escalate action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_debug_diagnosis_action_routes_replan() {
        let task = make_task();
        assert_eq!(
            prepare_debug_diagnosis_action(&task, "REPLAN: architecture boundary is wrong"),
            DebugDiagnosisAction::Replan
        );
    }

    #[test]
    fn prepare_debug_diagnosis_action_builds_redispatch_payload() {
        let task = make_task();

        match prepare_debug_diagnosis_action(&task, "rename the field and fix the type mismatch") {
            DebugDiagnosisAction::Redispatch(DebugRedispatchPlan {
                state_event,
                state_detail,
                description,
            }) => {
                assert_eq!(state_event, "debug_diagnosis");
                assert!(state_detail.contains("rename the field"));
                assert!(description.contains("[DEBUG AGENT DIAGNOSIS]"));
                assert!(description.contains("fix the type mismatch"));
            }
            other => panic!("expected redispatch action, got {other:?}"),
        }
    }

    #[test]
    fn gate3_failure_metadata_uses_expected_labels() {
        let meta = gate3_failure_metadata("a very long gate3 error");
        assert_eq!(meta.state_event, "gate3_failed");
        assert_eq!(meta.reflection_outcome, "fail:gate3_failed:gate3");
        assert_eq!(meta.trigger_actions, vec!["verification_failed"]);
        assert_eq!(meta.skill_detail_prefix, "verification_failed");
        assert!(meta.state_detail.contains("gate3 error"));
    }

    #[test]
    fn build_contextual_retry_description_includes_context_sections_and_scaffold() {
        let description = build_contextual_retry_description(
            "Fix the broken build",
            "Typecheck failed in src/main.ts",
            Some("Previous similar failure was caused by a missing import."),
            &[(
                "code-change-verification".into(),
                "Run the build again after edits.".into(),
            )],
            "\n\n# Scaffold Context\n\nUse the shared app shell.",
        );

        assert!(description.contains("# Task"));
        assert!(description.contains("Fix the broken build"));
        assert!(description.contains("# Previous Feedback"));
        assert!(description.contains("Typecheck failed in src/main.ts"));
        assert!(description.contains("# Active Skills"));
        assert!(description.contains("code-change-verification"));
        assert!(description.contains("# Episodic Memories"));
        assert!(description.contains("missing import"));
        assert!(description.contains("# Scaffold Context"));
    }

    #[test]
    fn prepare_debug_replan_plan_formats_completed_siblings_and_attempt() {
        let plan = prepare_debug_replan_plan(
            TaskId::new(),
            "architecture is wrong and must be replanned",
            &["01A: bootstrap done".into(), "01B: assets done".into()],
            "Build the remaining game loop",
            2,
        );

        assert!(plan.state_detail.contains("replanning (attempt 2)"));
        assert!(plan
            .description
            .contains("Completed sub-tasks: 01A: bootstrap done, 01B: assets done"));
        assert!(plan
            .description
            .contains("Original description:\nBuild the remaining game loop"));
        assert!(plan.description.contains("architecture is wrong"));
    }

    #[test]
    fn prepare_debug_handoff_action_replans_parent_when_available() {
        let mut task = make_task();
        task.agent = Some(AgentId::Backend);
        task.parent_id = Some(TaskId::new());
        let mut parent = Task::new(
            "parent".into(),
            "Build the remaining game loop".into(),
            ProjectId::new(),
        );
        parent.replan_count = 1;

        match prepare_debug_handoff_action(
            &task,
            AgentId::Backend,
            "REPLAN: architecture boundary is wrong",
            Some(&parent),
            &["01A: bootstrap done".into()],
            3,
        ) {
            DebugHandoffAction::ReplanParent(plan) => {
                assert_eq!(plan.parent_id, parent.id);
                assert_eq!(plan.new_replan_count, 2);
                assert_eq!(plan.state_event, "replanning");
                assert!(plan.state_detail.contains("replanning (attempt 2)"));
                assert!(plan.description.contains("01A: bootstrap done"));
            }
            other => panic!("expected replan parent action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_debug_handoff_action_escalates_parent_at_replan_limit() {
        let mut task = make_task();
        task.parent_id = Some(TaskId::new());
        let mut parent = Task::new("parent".into(), "desc".into(), ProjectId::new());
        parent.replan_count = 3;

        match prepare_debug_handoff_action(
            &task,
            AgentId::Backend,
            "REPLAN: architecture boundary is wrong",
            Some(&parent),
            &[],
            3,
        ) {
            DebugHandoffAction::EscalateParent { parent_id, reason } => {
                assert_eq!(parent_id, parent.id);
                assert!(reason.contains("replan limit (3)"));
            }
            other => panic!("expected escalate parent action, got {other:?}"),
        }
    }

    #[test]
    fn prepare_debug_handoff_action_falls_back_to_redispatch_without_parent() {
        let task = make_task();

        match prepare_debug_handoff_action(
            &task,
            AgentId::Backend,
            "REPLAN: architecture boundary is wrong",
            None,
            &[],
            3,
        ) {
            DebugHandoffAction::Redispatch {
                original_agent,
                plan,
            } => {
                assert_eq!(original_agent, AgentId::Backend);
                assert_eq!(plan.state_event, "debug_diagnosis");
                assert!(plan.state_detail.contains("no parent task exists"));
                assert!(plan.description.contains("Apply this diagnosis directly"));
            }
            other => panic!("expected redispatch fallback, got {other:?}"),
        }
    }
}
