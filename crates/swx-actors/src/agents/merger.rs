use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_git::ops::git;
use tracing::{error, info};

use crate::actor::Actor;

/// Error types for merge operations.
#[derive(Debug, Clone)]
pub enum MergeError {
    Conflict(String),
    GitError(String),
}

impl std::fmt::Display for MergeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            MergeError::Conflict(msg) => write!(f, "merge conflict: {}", msg),
            MergeError::GitError(msg) => write!(f, "git error: {}", msg),
        }
    }
}

/// Trait abstracting git merge operations for testability.
#[async_trait::async_trait]
pub trait GitMerger: Send + Sync {
    async fn merge_squash(
        &self,
        branch: &str,
        target: &str,
        repo_path: Option<&std::path::Path>,
    ) -> Result<String, MergeError>;
}

/// Default implementation using swx_git::ops::git().
pub struct DefaultGitMerger;

/// The ordered list of branch names to try when resolving the merge target.
const TARGET_BRANCH_CANDIDATES: &[&str] = &["master", "main", "develop"];

impl DefaultGitMerger {
    /// Resolve the target branch by checking which branches actually exist in the repo.
    /// First tries the requested target, then falls back to `master`, `main`, `develop`.
    /// Returns the first one that exists, or an error if none do.
    async fn resolve_target_branch(
        &self,
        repo: &std::path::Path,
        requested: &str,
    ) -> Result<String, MergeError> {
        // Try the requested target first
        if git(repo, &["rev-parse", "--verify", requested])
            .await
            .is_ok()
        {
            return Ok(requested.to_string());
        }
        // Fall back to well-known branch names
        for candidate in TARGET_BRANCH_CANDIDATES {
            if *candidate == requested {
                continue; // Already tried
            }
            if git(repo, &["rev-parse", "--verify", candidate])
                .await
                .is_ok()
            {
                return Ok(candidate.to_string());
            }
        }
        Err(MergeError::GitError(format!(
            "no target branch found: neither '{}' nor any of {} exist in the repository",
            requested,
            TARGET_BRANCH_CANDIDATES.join(", ")
        )))
    }
}

#[async_trait::async_trait]
impl GitMerger for DefaultGitMerger {
    async fn merge_squash(
        &self,
        branch: &str,
        target: &str,
        repo_path: Option<&std::path::Path>,
    ) -> Result<String, MergeError> {
        let repo = if let Some(path) = repo_path {
            path.to_path_buf()
        } else {
            std::env::current_dir()
                .map_err(|e| MergeError::GitError(format!("current_dir: {}", e)))?
        };

        // Resolve the actual target branch — the caller may request "develop" but
        // the repo might only have "main" or "master".
        let resolved_target = self.resolve_target_branch(&repo, target).await?;
        if resolved_target != target {
            tracing::info!(
                requested = %target,
                resolved = %resolved_target,
                "target branch not found, falling back"
            );
        }
        let target = resolved_target.as_str();

        // Checkout target branch
        git(&repo, &["checkout", target])
            .await
            .map_err(|e| MergeError::GitError(format!("checkout {}: {}", target, e)))?;

        // Pull latest
        let _ = git(&repo, &["pull", "origin", target]).await;

        // Squash merge the task branch
        match git(&repo, &["merge", "--squash", branch]).await {
            Ok(_) => {}
            Err(e) => {
                // Abort merge on conflict
                let _ = git(&repo, &["merge", "--abort"]).await;
                return Err(MergeError::Conflict(format!(
                    "conflict merging {} into {}: {}",
                    branch, target, e
                )));
            }
        }

        // Commit the squash merge
        let commit_msg = format!("merge: {} into {}", branch, target);
        git(&repo, &["commit", "-m", &commit_msg])
            .await
            .map_err(|e| MergeError::GitError(format!("commit failed: {}", e)))?;

        // Get the commit SHA
        let sha = git(&repo, &["rev-parse", "HEAD"])
            .await
            .map_err(|e| MergeError::GitError(format!("rev-parse failed: {}", e)))?;

        Ok(sha.trim().to_string())
    }
}

/// The MergerAgent performs deterministic git merge operations after Gate 5.
pub struct MergerAgent {
    state: AgentState,
    merger: Arc<dyn GitMerger>,
}

impl MergerAgent {
    pub fn new() -> Self {
        Self {
            state: AgentState::Idle,
            merger: Arc::new(DefaultGitMerger),
        }
    }

    /// Create a MergerAgent with a custom GitMerger (for testing).
    pub fn with_merger(merger: Arc<dyn GitMerger>) -> Self {
        Self {
            state: AgentState::Idle,
            merger,
        }
    }
}

impl Default for MergerAgent {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait::async_trait]
impl Actor for MergerAgent {
    fn id(&self) -> AgentId {
        AgentId::Merger
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (branch, target, repo_path) = match &msg.payload {
            MessagePayload::MergeRequest {
                branch,
                target,
                repo_path,
            } => (branch.clone(), target.clone(), repo_path.clone()),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, branch = %branch, target = %target, repo = ?repo_path, "MergerAgent processing merge");
        self.state = AgentState::Executing;

        let result = self
            .merger
            .merge_squash(&branch, &target, repo_path.as_deref())
            .await;

        self.state = AgentState::Handoff;

        let response = match result {
            Ok(sha) => {
                info!(task = %task_id, sha = %sha, "merge successful");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_complete".into(),
                        detail: Some(sha),
                    },
                )
            }
            Err(MergeError::Conflict(desc)) => {
                error!(task = %task_id, error = %desc, "merge conflict");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_conflict".into(),
                        detail: Some(desc),
                    },
                )
            }
            Err(MergeError::GitError(desc)) => {
                error!(task = %task_id, error = %desc, "merge error");
                Message::new(
                    self.id(),
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "merge_error".into(),
                        detail: Some(desc),
                    },
                )
            }
        };

        self.state = AgentState::Idle;
        Ok(vec![response])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;

    struct MockGitMerger {
        result: Result<String, MergeError>,
    }

    #[async_trait::async_trait]
    impl GitMerger for MockGitMerger {
        async fn merge_squash(
            &self,
            _branch: &str,
            _target: &str,
            _repo_path: Option<&std::path::Path>,
        ) -> Result<String, MergeError> {
            self.result.clone()
        }
    }

    fn make_merge_request(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Merger,
            MessageKind::MergeRequest,
            task_id,
            MessagePayload::MergeRequest {
                branch: "task/01JARXYZ-add-auth".into(),
                target: "develop".into(),
                repo_path: None,
            },
        )
    }

    #[tokio::test]
    async fn merger_handles_successful_merge() {
        let merger = Arc::new(MockGitMerger {
            result: Ok("abc123def".into()),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = make_merge_request(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Merger);
        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "merge_complete");
            assert_eq!(detail.as_deref(), Some("abc123def"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn merger_handles_conflict() {
        let merger = Arc::new(MockGitMerger {
            result: Err(MergeError::Conflict(
                "conflicting changes in auth.rs".into(),
            )),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = make_merge_request(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "merge_conflict");
            assert!(detail.as_deref().unwrap().contains("auth.rs"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn merger_ignores_non_merge_request() {
        let merger = Arc::new(MockGitMerger {
            result: Ok("should not be called".into()),
        });
        let mut agent = MergerAgent::with_merger(merger);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Merger,
            MessageKind::Status,
            TaskId::new(),
            MessagePayload::Status {
                state: "something".into(),
                detail: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(responses.is_empty());
    }
}
