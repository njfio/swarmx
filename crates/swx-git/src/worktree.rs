use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use swx_core::id::TaskId;
use swx_core::task::TaskState;
use swx_store::StoreProxy;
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
    create_from_ref(repo, worktree_dir, branch, None).await
}

/// Create a new worktree with a new branch starting from an explicit ref.
///
/// When `start_point` is provided, the new branch is based on that branch/ref
/// instead of the repository's current HEAD. This is used for isolated
/// sub-task worktrees that should inherit their parent branch state.
pub async fn create_from_ref(
    repo: &Path,
    worktree_dir: &Path,
    branch: &str,
    start_point: Option<&str>,
) -> GitResult<Worktree> {
    if !has_commits(repo).await {
        warn!(repo = %repo.display(), "empty repo detected — creating initial commit for worktree support");
        git(
            repo,
            &[
                "-c",
                "user.name=swxd",
                "-c",
                "user.email=swxd@localhost",
                "commit",
                "--allow-empty",
                "-m",
                "chore: initial commit (auto-created by swxd)",
            ],
        )
        .await?;
    }

    // If the repo has existing untracked/modified files (e.g., from a previous run),
    // commit them to the current branch so worktrees inherit the existing codebase.
    let status = git(repo, &["status", "--porcelain"])
        .await
        .unwrap_or_default();
    if !status.is_empty() {
        info!(repo = %repo.display(), "existing files detected — committing to current branch before worktree creation");
        let _ = git(repo, &["add", "-A"]).await;
        let _ = git(
            repo,
            &[
                "-c",
                "user.name=swxd",
                "-c",
                "user.email=swxd@localhost",
                "commit",
                "-m",
                "chore: commit existing project files (auto-created by swxd)",
            ],
        )
        .await;
    }

    let worktree_dir_string = worktree_dir.to_string_lossy().to_string();
    match start_point {
        Some(start_point) => {
            git(
                repo,
                &[
                    "worktree",
                    "add",
                    "-b",
                    branch,
                    &worktree_dir_string,
                    start_point,
                ],
            )
            .await?;
        }
        None => {
            git(
                repo,
                &["worktree", "add", "-b", branch, &worktree_dir_string],
            )
            .await?;
        }
    }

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
    git(
        repo,
        &[
            "worktree",
            "remove",
            "--force",
            &worktree_dir.to_string_lossy(),
        ],
    )
    .await?;
    info!(path = %worktree_dir.display(), "removed worktree");
    Ok(())
}

/// The minimum age a worktree directory must have before it can be cleaned up
/// (only applies to tasks in terminal state; orphaned worktrees are cleaned
/// immediately regardless of age).
const STALE_WORKTREE_AGE: Duration = Duration::from_secs(60 * 60); // 1 hour

/// Clean up stale worktree directories under `{project_root}/.worktrees/`.
///
/// A worktree is considered stale and will be removed when:
/// - Its directory name parses as a TaskId (ULID) and the corresponding task is
///   in a terminal state (Closed, Cancelled) **and** the directory is older than
///   1 hour.
/// - Its directory name parses as a TaskId but no matching task exists in the
///   Store (orphaned worktree) — removed immediately.
///
/// Worktrees for tasks in any non-terminal state (InProgress, InReview, Blocked,
/// ArbiterHold, etc.) are **never** removed.
///
/// Returns the number of worktrees removed.
pub async fn cleanup_stale_worktrees(project_root: &Path, store: &StoreProxy) -> usize {
    let worktrees_dir = project_root.join(".worktrees");
    if !worktrees_dir.exists() {
        return 0;
    }

    let entries = match std::fs::read_dir(&worktrees_dir) {
        Ok(entries) => entries,
        Err(e) => {
            warn!(path = %worktrees_dir.display(), error = %e, "failed to read worktrees directory");
            return 0;
        }
    };

    let now = SystemTime::now();
    let mut removed = 0usize;

    for entry in entries.flatten() {
        let dir_name = match entry.file_name().into_string() {
            Ok(name) => name,
            Err(_) => continue, // skip non-UTF8 directory names
        };

        let entry_path = entry.path();

        // Only process directories
        if !entry_path.is_dir() {
            continue;
        }

        // Try to parse the directory name as a TaskId (ULID)
        let task_id = match TaskId::from_string(&dir_name) {
            Ok(id) => id,
            Err(_) => continue, // not a task worktree directory, skip
        };

        // Look up the task in the Store
        let task_result = store.get_task(&task_id).await;

        match task_result {
            Ok(task) => {
                // Task exists — only clean up if it is in a terminal state
                if !task.state.is_terminal() {
                    // Non-terminal state: never delete
                    continue;
                }

                // Terminal state: check directory age
                let dir_age = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|modified| now.duration_since(modified).ok())
                    .unwrap_or(Duration::ZERO);

                if dir_age < STALE_WORKTREE_AGE {
                    continue; // too young, skip
                }

                let state_label = match &task.state {
                    TaskState::Closed => "Closed",
                    TaskState::Cancelled => "Cancelled",
                    _ => "terminal",
                };

                // Remove via git worktree remove first, fall back to fs removal
                if let Err(e) = remove(project_root, &entry_path).await {
                    warn!(
                        path = %entry_path.display(),
                        task_id = %task_id,
                        error = %e,
                        "git worktree remove failed, falling back to fs removal"
                    );
                    if let Err(e2) = std::fs::remove_dir_all(&entry_path) {
                        warn!(
                            path = %entry_path.display(),
                            error = %e2,
                            "failed to remove stale worktree directory"
                        );
                        continue;
                    }
                }

                info!(
                    path = %entry_path.display(),
                    task_id = %task_id,
                    state = state_label,
                    age_secs = dir_age.as_secs(),
                    "cleaned up stale worktree (task in terminal state)"
                );
                removed += 1;
            }
            Err(_) => {
                // Task not found in Store — orphaned worktree, remove immediately
                if let Err(e) = remove(project_root, &entry_path).await {
                    warn!(
                        path = %entry_path.display(),
                        task_id = %task_id,
                        error = %e,
                        "git worktree remove failed for orphan, falling back to fs removal"
                    );
                    if let Err(e2) = std::fs::remove_dir_all(&entry_path) {
                        warn!(
                            path = %entry_path.display(),
                            error = %e2,
                            "failed to remove orphaned worktree directory"
                        );
                        continue;
                    }
                }

                info!(
                    path = %entry_path.display(),
                    task_id = %task_id,
                    "cleaned up orphaned worktree (task not found in store)"
                );
                removed += 1;
            }
        }
    }

    if removed > 0 {
        info!(count = removed, "worktree cleanup complete");
    }

    removed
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
