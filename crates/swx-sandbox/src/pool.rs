use std::collections::HashMap;
use std::path::PathBuf;
use swx_core::id::WorktreeId;
use swx_git::worktree;
use thiserror::Error;
use tokio::sync::Mutex;
use tracing::info;

#[derive(Error, Debug)]
pub enum PoolError {
    #[error("pool exhausted: all {0} worktrees in use")]
    Exhausted(usize),
    #[error("worktree not found: {0}")]
    NotFound(WorktreeId),
    #[error("git error: {0}")]
    Git(#[from] swx_git::ops::GitError),
}

#[derive(Debug)]
#[allow(dead_code)]
struct PoolEntry {
    id: WorktreeId,
    path: PathBuf,
    branch: String,
    in_use: bool,
}

pub struct WorktreePool {
    repo: PathBuf,
    base_dir: PathBuf,
    max_size: usize,
    entries: Mutex<HashMap<WorktreeId, PoolEntry>>,
}

impl WorktreePool {
    pub fn new(repo: PathBuf, base_dir: PathBuf, max_size: usize) -> Self {
        Self {
            repo,
            base_dir,
            max_size,
            entries: Mutex::new(HashMap::new()),
        }
    }

    /// Acquire a worktree for a task. Creates one if pool isn't full.
    pub async fn acquire(&self, branch_name: &str) -> Result<(WorktreeId, PathBuf), PoolError> {
        let mut entries = self.entries.lock().await;

        if entries.values().filter(|e| e.in_use).count() >= self.max_size {
            return Err(PoolError::Exhausted(self.max_size));
        }

        let id = WorktreeId::new();
        let wt_path = self.base_dir.join(id.to_string());

        worktree::create(&self.repo, &wt_path, branch_name).await?;

        info!(id = %id, branch = branch_name, "acquired worktree from pool");

        entries.insert(
            id,
            PoolEntry {
                id,
                path: wt_path.clone(),
                branch: branch_name.to_string(),
                in_use: true,
            },
        );

        Ok((id, wt_path))
    }

    /// Release a worktree back to the pool (removes it).
    pub async fn release(&self, id: &WorktreeId) -> Result<(), PoolError> {
        let mut entries = self.entries.lock().await;
        let entry = entries.remove(id).ok_or(PoolError::NotFound(*id))?;

        worktree::remove(&self.repo, &entry.path).await?;
        info!(id = %id, "released worktree to pool");
        Ok(())
    }

    pub async fn active_count(&self) -> usize {
        self.entries
            .lock()
            .await
            .values()
            .filter(|e| e.in_use)
            .count()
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

    #[tokio::test]
    async fn acquire_and_release() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = WorktreePool::new(repo, base, 4);

        let (id, path) = pool.acquire("task/test-1").await.unwrap();
        assert!(path.exists());
        assert_eq!(pool.active_count().await, 1);

        pool.release(&id).await.unwrap();
        assert_eq!(pool.active_count().await, 0);
    }

    #[tokio::test]
    async fn pool_exhaustion() {
        let (dir, repo) = temp_repo().await;
        let base = dir.path().join("worktrees");
        fs::create_dir_all(&base).unwrap();
        let pool = WorktreePool::new(repo, base, 1);

        pool.acquire("task/a").await.unwrap();
        let result = pool.acquire("task/b").await;
        assert!(matches!(result, Err(PoolError::Exhausted(1))));
    }
}
