use std::path::{Path, PathBuf};
use thiserror::Error;
use tokio::process::Command;

#[derive(Error, Debug)]
pub enum GitError {
    #[error("git command failed: {stderr}")]
    CommandFailed { stderr: String, code: Option<i32> },
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("not a git repository: {0}")]
    NotARepo(PathBuf),
}

pub type GitResult<T> = Result<T, GitError>;

/// Execute a git command in the given directory.
pub async fn git(repo: &Path, args: &[&str]) -> GitResult<String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .await?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        Err(GitError::CommandFailed {
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
            code: output.status.code(),
        })
    }
}

/// Check if a path is inside a git repository.
pub async fn is_repo(path: &Path) -> bool {
    git(path, &["rev-parse", "--git-dir"]).await.is_ok()
}

/// Get the root of the git repository.
pub async fn repo_root(path: &Path) -> GitResult<PathBuf> {
    let root = git(path, &["rev-parse", "--show-toplevel"]).await?;
    Ok(PathBuf::from(root))
}

/// Get current branch name.
pub async fn current_branch(repo: &Path) -> GitResult<String> {
    git(repo, &["rev-parse", "--abbrev-ref", "HEAD"]).await
}

/// Create and checkout a new branch.
pub async fn create_branch(repo: &Path, branch: &str) -> GitResult<()> {
    git(repo, &["checkout", "-b", branch]).await?;
    Ok(())
}

/// Get short diff stat.
pub async fn diff_stat(repo: &Path) -> GitResult<String> {
    git(repo, &["diff", "--stat"]).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        git(&path, &["init"]).await.unwrap();
        git(&path, &["config", "user.email", "test@test.com"]).await.unwrap();
        git(&path, &["config", "user.name", "Test"]).await.unwrap();
        fs::write(path.join("README.md"), "# test").unwrap();
        git(&path, &["add", "."]).await.unwrap();
        git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn is_repo_true() {
        let (_dir, path) = temp_repo().await;
        assert!(is_repo(&path).await);
    }

    #[tokio::test]
    async fn is_repo_false() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!is_repo(dir.path()).await);
    }

    #[tokio::test]
    async fn current_branch_is_main_or_master() {
        let (_dir, path) = temp_repo().await;
        let branch = current_branch(&path).await.unwrap();
        assert!(branch == "main" || branch == "master");
    }

    #[tokio::test]
    async fn create_and_switch_branch() {
        let (_dir, path) = temp_repo().await;
        create_branch(&path, "task/test-123").await.unwrap();
        let branch = current_branch(&path).await.unwrap();
        assert_eq!(branch, "task/test-123");
    }
}
