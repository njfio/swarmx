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

/// Check if a repo has at least one commit (HEAD is valid).
pub async fn has_commits(repo: &Path) -> bool {
    git(repo, &["rev-parse", "HEAD"]).await.is_ok()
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

/// Detect the default branch name for a repository.
pub async fn default_branch(repo: &Path) -> GitResult<String> {
    if git(repo, &["rev-parse", "--verify", "main"]).await.is_ok() {
        Ok("main".to_string())
    } else {
        Ok("master".to_string())
    }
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

/// Get the unified diff of a branch against its merge-base with the default branch.
/// Returns the full `git diff` output as a string.
pub async fn diff_branch(repo: &Path, branch: &str) -> GitResult<String> {
    let default_branch = default_branch(repo).await?;

    // Find merge-base between default branch and the task branch
    let merge_base = git(repo, &["merge-base", &default_branch, branch]).await?;

    // Get the full diff from merge-base to branch tip
    git(repo, &["diff", &merge_base, branch]).await
}

/// Get the diff stat of a branch against its merge-base.
pub async fn diff_branch_stat(repo: &Path, branch: &str) -> GitResult<String> {
    let default_branch = default_branch(repo).await?;

    let merge_base = git(repo, &["merge-base", &default_branch, branch]).await?;
    git(repo, &["diff", "--stat", &merge_base, branch]).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        git(&path, &["init"]).await.unwrap();
        git(&path, &["config", "user.email", "test@test.com"])
            .await
            .unwrap();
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
    async fn has_commits_true_after_commit() {
        let (_dir, path) = temp_repo().await;
        assert!(has_commits(&path).await);
    }

    #[tokio::test]
    async fn has_commits_false_on_empty_repo() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        git(&path, &["init"]).await.unwrap();
        assert!(!has_commits(&path).await);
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

    #[tokio::test]
    async fn diff_branch_shows_changes() {
        let (_dir, path) = temp_repo().await;

        // Create a feature branch and make changes
        create_branch(&path, "task/diff-test").await.unwrap();
        fs::write(path.join("new_file.txt"), "hello world\n").unwrap();
        git(&path, &["add", "."]).await.unwrap();
        git(&path, &["commit", "-m", "add new file"]).await.unwrap();

        // Get the diff of this branch against the default branch
        let diff = diff_branch(&path, "task/diff-test").await.unwrap();
        assert!(
            diff.contains("new_file.txt"),
            "diff should mention the new file"
        );
        assert!(
            diff.contains("hello world"),
            "diff should contain the new content"
        );
    }

    #[tokio::test]
    async fn diff_branch_stat_shows_summary() {
        let (_dir, path) = temp_repo().await;

        create_branch(&path, "task/stat-test").await.unwrap();
        fs::write(path.join("stats.txt"), "data\n").unwrap();
        git(&path, &["add", "."]).await.unwrap();
        git(&path, &["commit", "-m", "add stats"]).await.unwrap();

        let stat = diff_branch_stat(&path, "task/stat-test").await.unwrap();
        assert!(
            stat.contains("stats.txt"),
            "stat should mention the changed file"
        );
    }

    #[tokio::test]
    async fn diff_branch_empty_when_no_changes() {
        let (_dir, path) = temp_repo().await;

        // Create a branch with no changes
        create_branch(&path, "task/empty-diff").await.unwrap();

        let diff = diff_branch(&path, "task/empty-diff").await.unwrap();
        assert!(diff.is_empty(), "diff should be empty when no changes");
    }
}
