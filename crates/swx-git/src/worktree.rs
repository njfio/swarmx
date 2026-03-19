use std::path::{Path, PathBuf};
use tracing::{info, warn};

use crate::ops::{git, has_commits, GitResult};

#[derive(Debug, Clone)]
pub struct Worktree {
    pub path: PathBuf,
    pub branch: String,
}

/// List all worktrees for a repository.
pub async fn list(repo: &Path) -> GitResult<Vec<Worktree>> {
    let output = git(repo, &["worktree", "list", "--porcelain"]).await?;
    let mut worktrees = Vec::new();
    let mut current_path: Option<PathBuf> = None;
    let mut current_branch: Option<String> = None;

    for line in output.lines() {
        if let Some(path) = line.strip_prefix("worktree ") {
            if let (Some(p), Some(b)) = (current_path.take(), current_branch.take()) {
                worktrees.push(Worktree { path: p, branch: b });
            }
            current_path = Some(PathBuf::from(path));
        } else if let Some(branch) = line.strip_prefix("branch refs/heads/") {
            current_branch = Some(branch.to_string());
        } else if line == "detached" {
            current_branch = Some("(detached)".to_string());
        }
    }
    if let (Some(p), Some(b)) = (current_path, current_branch) {
        worktrees.push(Worktree { path: p, branch: b });
    }

    Ok(worktrees)
}

/// Create a new worktree with a new branch.
///
/// If the repo has no commits (orphaned HEAD), an empty initial commit is
/// auto-created so that `git worktree add` can succeed.
pub async fn create(repo: &Path, worktree_dir: &Path, branch: &str) -> GitResult<Worktree> {
    if !has_commits(repo).await {
        warn!(repo = %repo.display(), "empty repo detected — creating initial commit for worktree support");
        git(repo, &[
            "-c", "user.name=swxd",
            "-c", "user.email=swxd@localhost",
            "commit", "--allow-empty", "-m", "chore: initial commit (auto-created by swxd)",
        ]).await?;
    }

    // If the repo has existing untracked/modified files (e.g., from a previous run),
    // commit them to the current branch so worktrees inherit the existing codebase.
    let status = git(repo, &["status", "--porcelain"]).await.unwrap_or_default();
    if !status.is_empty() {
        info!(repo = %repo.display(), "existing files detected — committing to current branch before worktree creation");
        let _ = git(repo, &["add", "-A"]).await;
        let _ = git(repo, &[
            "-c", "user.name=swxd",
            "-c", "user.email=swxd@localhost",
            "commit", "-m", "chore: commit existing project files (auto-created by swxd)",
        ]).await;
    }

    git(repo, &[
        "worktree", "add", "-b", branch,
        &worktree_dir.to_string_lossy(),
    ]).await?;

    // Ensure .swx directory exists in the worktree so auto-detect verification works
    let swx_dir = worktree_dir.join(".swx");
    if !swx_dir.exists() {
        let _ = tokio::fs::create_dir_all(&swx_dir).await;
    }

    info!(path = %worktree_dir.display(), branch, "created worktree");

    Ok(Worktree {
        path: worktree_dir.to_path_buf(),
        branch: branch.to_string(),
    })
}

/// Remove a worktree.
pub async fn remove(repo: &Path, worktree_dir: &Path) -> GitResult<()> {
    git(repo, &["worktree", "remove", "--force", &worktree_dir.to_string_lossy()]).await?;
    info!(path = %worktree_dir.display(), "removed worktree");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops;
    use std::fs;

    async fn temp_repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_path_buf();
        ops::git(&path, &["init"]).await.unwrap();
        ops::git(&path, &["config", "user.email", "t@t.com"]).await.unwrap();
        ops::git(&path, &["config", "user.name", "T"]).await.unwrap();
        fs::write(path.join("f.txt"), "x").unwrap();
        ops::git(&path, &["add", "."]).await.unwrap();
        ops::git(&path, &["commit", "-m", "init"]).await.unwrap();
        (dir, path)
    }

    #[tokio::test]
    async fn create_and_list_worktree() {
        let (dir, repo) = temp_repo().await;
        let wt_path = dir.path().join("wt-1");

        let wt = create(&repo, &wt_path, "task/test-1").await.unwrap();
        assert_eq!(wt.branch, "task/test-1");
        assert!(wt_path.exists());

        let worktrees = list(&repo).await.unwrap();
        // Main worktree + our new one
        assert!(worktrees.len() >= 2);
        assert!(worktrees.iter().any(|w| w.branch == "task/test-1"));
    }

    #[tokio::test]
    async fn create_worktree_in_empty_repo() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().to_path_buf();
        ops::git(&repo, &["init"]).await.unwrap();
        // No commits — HEAD is orphaned
        assert!(!crate::ops::has_commits(&repo).await);

        let wt_path = dir.path().join("wt-empty");
        let wt = create(&repo, &wt_path, "task/empty-repo").await.unwrap();
        assert_eq!(wt.branch, "task/empty-repo");
        assert!(wt_path.exists());

        // Repo should now have a commit
        assert!(crate::ops::has_commits(&repo).await);
    }

    #[tokio::test]
    async fn remove_worktree() {
        let (dir, repo) = temp_repo().await;
        let wt_path = dir.path().join("wt-rm");

        create(&repo, &wt_path, "task/rm-test").await.unwrap();
        assert!(wt_path.exists());

        remove(&repo, &wt_path).await.unwrap();
        assert!(!wt_path.exists());
    }
}
