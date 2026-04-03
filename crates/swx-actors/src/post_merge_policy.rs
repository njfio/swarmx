fn truncate_output(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let truncated: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{truncated}…")
    } else {
        truncated
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PostMergeOutcome {
    VerifiedAndClose,
    RetryExecution { detail: String },
    Hold { reason: String },
    CloseWithoutVerification,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostMergeVerifyRequestPlan {
    pub branch: String,
    pub merge_commit: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SuccessfulPostMergePlan {
    pub verify_request: Option<PostMergeVerifyRequestPlan>,
    pub verification_skipped: bool,
}

pub fn outcome_for_passed_gate6() -> PostMergeOutcome {
    PostMergeOutcome::VerifiedAndClose
}

pub fn outcome_for_missing_worktree() -> PostMergeOutcome {
    PostMergeOutcome::CloseWithoutVerification
}

pub fn successful_plan_for_verified_close(merge_target: &str) -> SuccessfulPostMergePlan {
    SuccessfulPostMergePlan {
        verify_request: Some(PostMergeVerifyRequestPlan {
            branch: merge_target.to_string(),
            merge_commit: String::new(),
        }),
        verification_skipped: false,
    }
}

pub fn successful_plan_for_close_without_verification() -> SuccessfulPostMergePlan {
    SuccessfulPostMergePlan {
        verify_request: None,
        verification_skipped: true,
    }
}

pub fn outcome_for_failed_gate6(output: &str, next_failure_count: u8) -> PostMergeOutcome {
    if next_failure_count <= 1 {
        PostMergeOutcome::RetryExecution {
            detail: truncate_output(output, 200),
        }
    } else {
        PostMergeOutcome::Hold {
            reason: format!(
                "gate 6 failed after retry; merged changes may need manual revert: {}",
                truncate_output(output, 500)
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_gate6_retries_once_before_hold() {
        match outcome_for_failed_gate6("x".repeat(300).as_str(), 1) {
            PostMergeOutcome::RetryExecution { detail } => {
                assert!(detail.len() <= 203);
                assert!(detail.starts_with('x'));
            }
            other => panic!("expected retry, got {other:?}"),
        }

        match outcome_for_failed_gate6("boom", 2) {
            PostMergeOutcome::Hold { reason } => {
                assert!(reason.contains("gate 6 failed after retry"));
                assert!(reason.contains("boom"));
            }
            other => panic!("expected hold, got {other:?}"),
        }
    }

    #[test]
    fn passed_and_missing_worktree_outcomes_are_distinct() {
        assert_eq!(
            outcome_for_passed_gate6(),
            PostMergeOutcome::VerifiedAndClose
        );
        assert_eq!(
            outcome_for_missing_worktree(),
            PostMergeOutcome::CloseWithoutVerification
        );
    }

    #[test]
    fn successful_plan_for_verified_close_requests_resolver_check() {
        let plan = successful_plan_for_verified_close("main");
        assert!(!plan.verification_skipped);
        assert_eq!(
            plan.verify_request,
            Some(PostMergeVerifyRequestPlan {
                branch: "main".into(),
                merge_commit: String::new()
            })
        );
    }

    #[test]
    fn successful_plan_for_missing_worktree_skips_verify_request() {
        let plan = successful_plan_for_close_without_verification();
        assert!(plan.verification_skipped);
        assert!(plan.verify_request.is_none());
    }
}
