use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_git::ops::git;
use tracing::{error, info};
use ulid::Ulid;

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
    async fn cleanup_isolated_worktree(
        &self,
        repo: &std::path::Path,
        worktree_path: &std::path::Path,
    ) {
        let worktree_path_string = worktree_path.to_string_lossy().to_string();
        if let Err(error) = git(
            repo,
            &["worktree", "remove", "--force", &worktree_path_string],
        )
        .await
        {
            tracing::warn!(
                repo = %repo.display(),
                path = %worktree_path.display(),
                error = %error,
                "failed to remove isolated merge worktree"
            );
        }
        let _ = std::fs::remove_dir_all(worktree_path);
    }

    async fn merge_via_isolated_worktree(
        &self,
        repo: &std::path::Path,
        branch: &str,
        target: &str,
    ) -> Result<String, MergeError> {
        let isolated_worktree = std::env::temp_dir().join(format!("swx-merge-{}", Ulid::new()));
        std::fs::create_dir_all(&isolated_worktree)
            .map_err(|e| MergeError::GitError(format!("create isolated worktree dir: {}", e)))?;
        let isolated_worktree_string = isolated_worktree.to_string_lossy().to_string();

        if let Err(error) = git(
            repo,
            &[
                "worktree",
                "add",
                "--force",
                &isolated_worktree_string,
                target,
            ],
        )
        .await
        {
            let _ = std::fs::remove_dir_all(&isolated_worktree);
            return Err(MergeError::GitError(format!(
                "create isolated merge worktree for {}: {}",
                target, error
            )));
        }

        let result = async {
            let _ = git(&isolated_worktree, &["pull", "origin", target]).await;

            match git(&isolated_worktree, &["merge", "--squash", branch]).await {
                Ok(_) => {}
                Err(e) => {
                    let _ = git(&isolated_worktree, &["merge", "--abort"]).await;
                    return Err(MergeError::Conflict(format!(
                        "conflict merging {} into {}: {}",
                        branch, target, e
                    )));
                }
            }

            let commit_msg = format!("merge: {} into {}", branch, target);
            git(&isolated_worktree, &["commit", "-m", &commit_msg])
                .await
                .map_err(|e| MergeError::GitError(format!("commit failed: {}", e)))?;

            let sha = git(&isolated_worktree, &["rev-parse", "HEAD"])
                .await
                .map_err(|e| MergeError::GitError(format!("rev-parse failed: {}", e)))?;

            Ok(sha.trim().to_string())
        }
        .await;

        self.cleanup_isolated_worktree(repo, &isolated_worktree)
            .await;
        result
    }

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
        self.merge_via_isolated_worktree(&repo, branch, &resolved_target)
            .await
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
    use std::fs;
    use std::path::PathBuf;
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

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        git(&path, &["init", "-b", "main"]).await.unwrap();
        git(&path, &["config", "user.email", "test@test.com"])
            .await
            .unwrap();
        git(&path, &["config", "user.name", "Test"]).await.unwrap();
        fs::write(path.join("README.md"), "# test\n").unwrap();
        git(&path, &["add", "."]).await.unwrap();
        git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn default_git_merger_uses_isolated_worktree_when_target_is_dirty() {
        let (_dir, repo) = temp_repo().await;

        let feature_worktree = repo.join(".worktrees").join("feature");
        let feature_worktree_string = feature_worktree.to_string_lossy().to_string();
        git(
            &repo,
            &[
                "worktree",
                "add",
                "-b",
                "task/feature",
                &feature_worktree_string,
            ],
        )
        .await
        .unwrap();

        fs::write(feature_worktree.join("README.md"), "# merged\n").unwrap();
        git(&feature_worktree, &["add", "README.md"]).await.unwrap();
        git(&feature_worktree, &["commit", "-m", "feature"])
            .await
            .unwrap();

        fs::write(repo.join("README.md"), "# dirty root\n").unwrap();

        let merger = DefaultGitMerger;
        let sha = merger
            .merge_squash("task/feature", "main", Some(&repo))
            .await
            .expect("isolated merge should succeed");

        assert!(!sha.is_empty());
        let head = git(&repo, &["rev-parse", "main"]).await.unwrap();
        assert_eq!(head, sha);

        let root_status = git(&repo, &["status", "--short"]).await.unwrap();
        assert!(
            root_status.contains("README.md"),
            "original dirty root state should remain visible"
        );
    }
}
