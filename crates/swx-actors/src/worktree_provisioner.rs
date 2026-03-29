use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use swx_core::id::{TaskId, WorktreeId};
use swx_sandbox::pool::{PoolError, WorktreePool};
use tracing::{error, info, warn};

/// Per-task worktree provisioning per PRD §10.
///
/// Automatically creates isolated git worktrees when tasks are assigned to agents,
/// and releases them when tasks reach a terminal state (Closed/Cancelled).
/// Uses `WorktreePool` from swx-sandbox for bounded concurrency.
pub struct WorktreeProvisioner {
    pool: Arc<WorktreePool>,
    /// Maps task_id → (worktree_id, worktree_path) for lifecycle tracking.
    assignments: HashMap<TaskId, (WorktreeId, PathBuf)>,
}

impl WorktreeProvisioner {
    pub fn new(pool: Arc<WorktreePool>) -> Self {
        Self {
            pool,
            assignments: HashMap::new(),
        }
    }

    /// Provision a worktree for a task. Returns the worktree path.
    ///
    /// Branch name follows convention: `task/{task_id_short}` where
    /// task_id_short is the first 10 chars of the ULID.
    pub async fn provision(&mut self, task_id: &TaskId) -> Result<PathBuf, PoolError> {
        // Don't double-provision
        if let Some((_, path)) = self.assignments.get(task_id) {
            info!(task = %task_id, path = %path.display(), "worktree already provisioned");
            return Ok(path.clone());
        }

        let branch = format!("task/{}", task_id);
        let (wt_id, path) = self.pool.acquire(&branch).await?;

        info!(
            task = %task_id,
            worktree = %wt_id,
            path = %path.display(),
            branch = %branch,
            "provisioned worktree for task"
        );

        self.assignments.insert(*task_id, (wt_id, path.clone()));
        Ok(path)
    }

    /// Release the worktree for a completed/cancelled task.
    pub async fn release(&mut self, task_id: &TaskId) {
        if let Some((wt_id, path)) = self.assignments.remove(task_id) {
            match self.pool.release(&wt_id).await {
                Ok(()) => {
                    info!(
                        task = %task_id,
                        worktree = %wt_id,
                        path = %path.display(),
                        "released worktree for completed task"
                    );
                }
                Err(e) => {
                    error!(
                        task = %task_id,
                        worktree = %wt_id,
                        error = %e,
                        "failed to release worktree"
                    );
                }
            }
        } else {
            warn!(task = %task_id, "no worktree to release for task");
        }
    }

    /// Get the worktree path for a task, if provisioned.
    pub fn get_path(&self, task_id: &TaskId) -> Option<&PathBuf> {
        self.assignments.get(task_id).map(|(_, path)| path)
    }

    /// Number of currently active worktrees.
    pub fn active_count(&self) -> usize {
        self.assignments.len()
    }

    /// Release all worktrees (for shutdown).
    pub async fn release_all(&mut self) {
        let task_ids: Vec<TaskId> = self.assignments.keys().copied().collect();
        for task_id in task_ids {
            self.release(&task_id).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use swx_git::ops;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        ops::git(&path, &["init"]).await.unwrap();
        ops::git(&path, &["config", "user.email", "t@t.com"])
            .await
            .unwrap();
        ops::git(&path, &["config", "user.name", "T"])
            .await
            .unwrap();
        fs::write(path.join("f.txt"), "x").unwrap();
        ops::git(&path, &["add", "."]).await.unwrap();
        ops::git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    fn make_pool(repo: PathBuf, base: PathBuf, max: usize) -> Arc<WorktreePool> {
        Arc::new(WorktreePool::new(repo, base, max))
    }

    #[tokio::test]
    async fn provision_creates_worktree() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 4);
        let mut prov = WorktreeProvisioner::new(pool);

        let task_id = TaskId::new();
        let path = prov.provision(&task_id).await.unwrap();

        assert!(path.exists());
        assert_eq!(prov.active_count(), 1);
        assert_eq!(prov.get_path(&task_id), Some(&path));
    }

    #[tokio::test]
    async fn provision_idempotent() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 4);
        let mut prov = WorktreeProvisioner::new(pool);

        let task_id = TaskId::new();
        let path1 = prov.provision(&task_id).await.unwrap();
        let path2 = prov.provision(&task_id).await.unwrap();
        assert_eq!(path1, path2);
        assert_eq!(prov.active_count(), 1);
    }

    #[tokio::test]
    async fn release_removes_worktree() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 4);
        let mut prov = WorktreeProvisioner::new(pool);

        let task_id = TaskId::new();
        let path = prov.provision(&task_id).await.unwrap();
        assert!(path.exists());

        prov.release(&task_id).await;
        assert!(!path.exists());
        assert_eq!(prov.active_count(), 0);
        assert!(prov.get_path(&task_id).is_none());
    }

    #[tokio::test]
    async fn pool_exhaustion_propagates() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 1);
        let mut prov = WorktreeProvisioner::new(pool);

        let t1 = TaskId::new();
        prov.provision(&t1).await.unwrap();

        let t2 = TaskId::new();
        let result = prov.provision(&t2).await;
        assert!(matches!(result, Err(PoolError::Exhausted(1))));
    }

    #[tokio::test]
    async fn release_all_cleans_up() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 4);
        let mut prov = WorktreeProvisioner::new(pool);

        let t1 = TaskId::new();
        let t2 = TaskId::new();
        let p1 = prov.provision(&t1).await.unwrap();
        let p2 = prov.provision(&t2).await.unwrap();

        prov.release_all().await;
        assert_eq!(prov.active_count(), 0);
        assert!(!p1.exists());
        assert!(!p2.exists());
    }

    #[tokio::test]
    async fn release_nonexistent_is_noop() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = make_pool(repo, base, 4);
        let mut prov = WorktreeProvisioner::new(pool);

        let task_id = TaskId::new();
        // Should not panic
        prov.release(&task_id).await;
        assert_eq!(prov.active_count(), 0);
    }
}
