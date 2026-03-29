use serde::{Deserialize, Serialize};

use swx_core::id::TaskId;
use swx_core::task::TaskState;

/// Request to create a GitHub issue.
#[derive(Debug, Clone)]
pub struct IssueRequest {
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
}

/// GitHub issue response (subset of fields).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IssueResponse {
    pub number: u64,
    pub html_url: String,
    pub state: String,
    pub title: String,
    pub body: Option<String>,
}

/// GitHub issue comment response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IssueComment {
    pub id: u64,
    pub html_url: String,
    pub body: String,
}

impl IssueRequest {
    /// Create an issue request from a SwarmX task.
    pub fn from_task(task_id: &TaskId, title: &str, description: &str) -> Self {
        let body =
            format!("**SwarmX Task:** `{task_id}`\n\n{description}\n\n---\n*Tracked by SwarmX*");
        Self {
            title: title.to_string(),
            body,
            labels: vec!["swarmx".to_string(), "created".to_string()],
        }
    }
}

/// Map a TaskState to GitHub issue labels.
pub fn state_to_labels(state: &TaskState) -> Vec<&'static str> {
    match state {
        TaskState::Created => vec!["swarmx", "created"],
        TaskState::Assigned => vec!["swarmx", "assigned"],
        TaskState::InProgress => vec!["swarmx", "in-progress"],
        TaskState::InReview => vec!["swarmx", "in-review"],
        TaskState::Approved => vec!["swarmx", "approved"],
        TaskState::Merged => vec!["swarmx", "merged"],
        TaskState::Verified => vec!["swarmx", "verified"],
        TaskState::Closed => vec!["swarmx", "closed"],
        TaskState::Cancelled => vec!["swarmx", "cancelled"],
        TaskState::Blocked { .. } => vec!["swarmx", "blocked"],
        TaskState::Escalated { .. } => vec!["swarmx", "escalated"],
        TaskState::ArbiterHold { .. } => vec!["swarmx", "hold"],
        TaskState::BudgetExhausted { .. } => vec!["swarmx", "budget-exhausted"],
        TaskState::Amending { .. } => vec!["swarmx", "amending"],
        TaskState::Reverting => vec!["swarmx", "reverting"],
    }
}

/// Generate a task-completion comment body.
pub fn completion_comment(task_id: &TaskId, state: &TaskState, summary: &str) -> String {
    let status = match state {
        TaskState::Verified => "verified successfully",
        TaskState::Merged => "merged",
        TaskState::Closed => "closed",
        TaskState::Escalated { reason } => &format!("escalated: {reason}"),
        TaskState::Cancelled => "cancelled",
        _ => "finished",
    };
    format!("## Task {status}\n\n**Task ID:** `{task_id}`\n\n{summary}\n\n---\n*Updated by SwarmX*")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn issue_from_task() {
        let task_id = TaskId::new();
        let req = IssueRequest::from_task(&task_id, "Fix auth", "Auth is broken");
        assert_eq!(req.title, "Fix auth");
        assert!(req.body.contains("Auth is broken"));
        assert!(req.body.contains(&task_id.to_string()));
        assert_eq!(req.labels, vec!["swarmx", "created"]);
    }

    #[test]
    fn state_labels_mapping() {
        assert_eq!(
            state_to_labels(&TaskState::Created),
            vec!["swarmx", "created"]
        );
        assert_eq!(
            state_to_labels(&TaskState::InProgress),
            vec!["swarmx", "in-progress"]
        );
        assert_eq!(
            state_to_labels(&TaskState::ArbiterHold {
                reason: "test".into()
            }),
            vec!["swarmx", "hold"]
        );
    }

    #[test]
    fn completion_comment_format() {
        let task_id = TaskId::new();
        let comment = completion_comment(
            &task_id,
            &TaskState::Verified,
            "All tests passing, feature deployed",
        );
        assert!(comment.contains("verified successfully"));
        assert!(comment.contains("All tests passing"));
    }
}
