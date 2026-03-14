# Fix Worktree Creation for Empty Git Repos

## Problem

When SwarmX dispatches tasks to a project repo that has been `git init`-ed but has no commits, `git worktree add -b <branch> <path>` fails with `fatal: invalid reference: HEAD`. This causes all tasks to escalate to ArbiterHold with "worktree creation failed".

## Root Cause

`git worktree add` requires HEAD to point to a valid commit. A freshly initialized repo has HEAD pointing to `refs/heads/master` (or `main`), but that ref doesn't exist until the first commit.

## Solution

In `worktree::create()`, detect orphaned HEAD before running `git worktree add`. If HEAD is invalid, auto-create an empty initial commit so the worktree command succeeds.

## Acceptance Criteria

1. MUST: `worktree::create()` succeeds on a repo with `git init` but zero commits
2. MUST: `worktree::create()` continues to work normally on repos with existing commits
3. MUST: The auto-created commit uses swxd-specific author info (not rely on user git config)
4. MUST: The auto-commit message clearly indicates it was auto-created
5. SHOULD: A new `has_commits()` helper in ops.rs checks HEAD validity

## Data Design

N/A — no new data structures required.

## API Contracts

New function in `crates/swx-git/src/ops.rs`:
```rust
pub async fn has_commits(repo: &Path) -> bool
```
Returns true if `git rev-parse HEAD` succeeds (repo has at least one commit).

Modified function in `crates/swx-git/src/worktree.rs`:
```rust
pub async fn create(repo: &Path, worktree_dir: &Path, branch: &str) -> GitResult<Worktree>
```
Now auto-creates initial commit if `has_commits()` returns false.

## Edge Cases

- Repo with no user.name/user.email git config: use `-c` flags to override
- Non-git directory: existing error propagation unchanged
- Concurrent worktree creation on same empty repo: first call creates the commit, second finds HEAD valid

## Non-Functional Requirements

- No performance impact on repos that already have commits (single `git rev-parse HEAD` check)

## Scope

In scope: Fix `worktree::create`, add `has_commits` helper, add test.
Out of scope: WorktreePool changes, conductor changes, UI changes.
