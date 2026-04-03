use swx_core::task::Task;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RetryResumePlan {
    Gate6 {
        state_detail: String,
        gate6_output: String,
    },
    Gate3 {
        state_detail: String,
        active_feedback: String,
    },
    ReviewerAmend {
        state_detail: String,
        active_feedback: String,
    },
    Unrecoverable {
        reason: String,
    },
}

pub fn budget_resume_feedback(checkpoint_summary: &str, gate3_output: Option<&str>) -> String {
    if let Some(gate3_output) = gate3_output {
        format!(
            "[Previous run stopped due to token budget exhaustion]\n\
             Resume from the saved checkpoint below instead of restarting from scratch.\n\n\
             Last checkpoint summary:\n{}\n\n\
             Before the budget was exhausted, Gate 3 verification failed with:\n{}\n\n\
             Continue from the checkpoint, preserve completed work, and address the remaining verification issues.",
            checkpoint_summary, gate3_output
        )
    } else {
        format!(
            "[Previous run stopped due to token budget exhaustion]\n\
             Resume from the saved checkpoint below instead of restarting from scratch.\n\n\
             Last checkpoint summary:\n{}",
            checkpoint_summary
        )
    }
}

pub fn retry_resume_plan(
    task: &Task,
    gate6_output: Option<&str>,
    gate3_output: Option<&str>,
    amend_detail: Option<&str>,
    max_amend_attempts: u32,
) -> RetryResumePlan {
    if task.gate6_failure_count > 0 {
        if let Some(gate6_output) = gate6_output {
            return RetryResumePlan::Gate6 {
                state_detail: "resuming Gate 6 retry after restart".into(),
                gate6_output: gate6_output.to_string(),
            };
        }
    }

    if task.amend_count > 0 {
        if let Some(gate3_output) = gate3_output {
            return RetryResumePlan::Gate3 {
                state_detail: "resuming Gate 3 amend after restart".into(),
                active_feedback: format!(
                    "[Gate 3 BUILD VERIFICATION FAILED — attempt {}/{}]\n\
                     The build/typecheck command failed with the errors below. You MUST fix these errors using edit_file.\n\
                     Read the error messages carefully — each one tells you the file, line number, and what's wrong.\n\
                     Common fixes: add null checks (x!), add missing properties, fix type mismatches.\n\n\
                     {}",
                    task.amend_count, max_amend_attempts, gate3_output
                ),
            };
        }

        if let Some(amend_detail) = amend_detail {
            return RetryResumePlan::ReviewerAmend {
                state_detail: "resuming reviewer amend after restart".into(),
                active_feedback: format!(
                    "[Amendment attempt {}/{}]: {}",
                    task.amend_count, max_amend_attempts, amend_detail
                ),
            };
        }
    }

    RetryResumePlan::Unrecoverable {
        reason: format!(
            "startup could not reconstruct retry context for task in {:?}",
            task.state
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;
    use swx_core::task::TaskState;

    #[test]
    fn budget_resume_feedback_includes_gate3_context_when_present() {
        let text = budget_resume_feedback("checkpoint", Some("typecheck failed"));
        assert!(text.contains("checkpoint"));
        assert!(text.contains("typecheck failed"));
        assert!(text.contains("token budget exhaustion"));
    }

    #[test]
    fn retry_resume_plan_prefers_gate6_when_available() {
        let mut task = Task::new("root".into(), "desc".into(), ProjectId::new());
        task.gate6_failure_count = 1;

        match retry_resume_plan(&task, Some("gate6 broke"), Some("gate3 broke"), None, 5) {
            RetryResumePlan::Gate6 {
                state_detail,
                gate6_output,
            } => {
                assert!(state_detail.contains("Gate 6"));
                assert_eq!(gate6_output, "gate6 broke");
            }
            other => panic!("expected Gate6 plan, got {other:?}"),
        }
    }

    #[test]
    fn retry_resume_plan_falls_back_to_reviewer_amend_detail() {
        let mut task = Task::new("root".into(), "desc".into(), ProjectId::new());
        task.amend_count = 2;
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Amending { attempt: 2 });

        match retry_resume_plan(&task, None, None, Some("fix review findings"), 5) {
            RetryResumePlan::ReviewerAmend {
                state_detail,
                active_feedback,
            } => {
                assert!(state_detail.contains("reviewer amend"));
                assert!(active_feedback.contains("fix review findings"));
                assert!(active_feedback.contains("2/5"));
            }
            other => panic!("expected ReviewerAmend plan, got {other:?}"),
        }
    }
}
