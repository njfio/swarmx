use std::sync::Arc;

use async_trait::async_trait;

use super::sandbox::Sandbox;
use super::Tool;

async fn git_cmd(sandbox: &Sandbox, args: &[&str]) -> Result<String, String> {
    let output = tokio::process::Command::new("git")
        .args(args)
        .current_dir(sandbox.root())
        .output()
        .await
        .map_err(|e| format!("failed to run git: {}", e))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok(stdout)
    } else {
        Err(format!("git error: {}{}", stdout, stderr))
    }
}

// ---------------------------------------------------------------------------
// GitStatusTool
// ---------------------------------------------------------------------------

pub struct GitStatusTool {
    sandbox: Arc<Sandbox>,
}

impl GitStatusTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for GitStatusTool {
    fn name(&self) -> &str {
        "git_status"
    }

    fn description(&self) -> &str {
        "Show the working tree status of the repository (git status --short)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {}
        })
    }

    async fn execute(&self, _params: serde_json::Value) -> Result<String, String> {
        git_cmd(&self.sandbox, &["status", "--short"]).await
    }
}

// ---------------------------------------------------------------------------
// GitDiffTool
// ---------------------------------------------------------------------------

pub struct GitDiffTool {
    sandbox: Arc<Sandbox>,
}

impl GitDiffTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for GitDiffTool {
    fn name(&self) -> &str {
        "git_diff"
    }

    fn description(&self) -> &str {
        "Show changes between working tree and index, or staged changes when staged=true."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "staged": {
                    "type": "boolean",
                    "description": "When true, show staged (cached) changes instead of unstaged changes"
                }
            }
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let staged = params["staged"].as_bool().unwrap_or(false);
        if staged {
            git_cmd(&self.sandbox, &["diff", "--cached"]).await
        } else {
            git_cmd(&self.sandbox, &["diff"]).await
        }
    }
}

// ---------------------------------------------------------------------------
// GitCommitTool
// ---------------------------------------------------------------------------

pub struct GitCommitTool {
    sandbox: Arc<Sandbox>,
}

impl GitCommitTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for GitCommitTool {
    fn name(&self) -> &str {
        "git_commit"
    }

    fn description(&self) -> &str {
        "Stage the given files and create a git commit with the provided message."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "files": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Relative paths of files to stage"
                },
                "message": {
                    "type": "string",
                    "description": "Commit message"
                }
            },
            "required": ["files", "message"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let files: Vec<String> = params["files"]
            .as_array()
            .ok_or_else(|| "missing required parameter: files".to_string())?
            .iter()
            .map(|v| {
                v.as_str()
                    .ok_or_else(|| "files must be an array of strings".to_string())
                    .map(|s| s.to_string())
            })
            .collect::<Result<Vec<_>, _>>()?;

        let message = params["message"]
            .as_str()
            .ok_or_else(|| "missing required parameter: message".to_string())?;

        // Validate all file paths through sandbox before staging
        for file in &files {
            self.sandbox
                .resolve_path(file)
                .map_err(|e| format!("file path rejected: {}", e))?;
        }

        // Stage the files
        let mut add_args = vec!["add"];
        let file_refs: Vec<&str> = files.iter().map(|s| s.as_str()).collect();
        add_args.extend_from_slice(&file_refs);
        git_cmd(&self.sandbox, &add_args).await?;

        // Commit
        git_cmd(&self.sandbox, &["commit", "-m", message]).await
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::process::Command;
    use tempfile::tempdir;

    fn setup_git_repo() -> (Arc<Sandbox>, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        Command::new("git")
            .args(["init"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        Command::new("git")
            .args(["config", "user.email", "test@test.com"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        Command::new("git")
            .args(["config", "user.name", "Test"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        fs::write(dir.path().join("README.md"), "# test").unwrap();
        Command::new("git")
            .args(["add", "."])
            .current_dir(dir.path())
            .output()
            .unwrap();
        Command::new("git")
            .args(["commit", "-m", "init"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        (sandbox, dir)
    }

    #[tokio::test]
    async fn git_status_clean() {
        let (sandbox, _dir) = setup_git_repo();
        let tool = GitStatusTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        assert_eq!(
            result.unwrap().trim(),
            "",
            "expected empty output for clean repo"
        );
    }

    #[tokio::test]
    async fn git_status_dirty() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("new.txt"), "hello").unwrap();
        let tool = GitStatusTool::new(sandbox);
        let result = tool.execute(serde_json::json!({})).await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        assert!(
            result.unwrap().contains("new.txt"),
            "expected new.txt in status output"
        );
    }

    #[tokio::test]
    async fn git_diff_unstaged() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("README.md"), "# test\nmodified content").unwrap();
        let tool = GitDiffTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"staged": false})).await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("modified") || output.contains("README"),
            "expected diff output to reference the modified file, got: {}",
            output
        );
    }

    #[tokio::test]
    async fn git_diff_staged() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("README.md"), "# test\nstaged change").unwrap();
        Command::new("git")
            .args(["add", "."])
            .current_dir(dir.path())
            .output()
            .unwrap();
        let tool = GitDiffTool::new(sandbox);
        let result = tool.execute(serde_json::json!({"staged": true})).await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("staged change"),
            "expected staged diff to contain 'staged change', got: {}",
            output
        );
    }

    #[tokio::test]
    async fn git_commit_success() {
        let (sandbox, dir) = setup_git_repo();
        fs::write(dir.path().join("new.txt"), "content").unwrap();
        let tool = GitCommitTool::new(sandbox.clone());
        let result = tool
            .execute(serde_json::json!({
                "files": ["new.txt"],
                "message": "add new.txt for testing"
            }))
            .await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);

        // Verify the commit appears in git log
        let log_output = Command::new("git")
            .args(["log", "--oneline"])
            .current_dir(dir.path())
            .output()
            .unwrap();
        let log = String::from_utf8_lossy(&log_output.stdout);
        assert!(
            log.contains("add new.txt for testing"),
            "expected commit message in git log, got: {}",
            log
        );
    }
}
