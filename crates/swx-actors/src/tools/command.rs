use std::sync::Arc;

use async_trait::async_trait;
use tokio::process::Command;

use super::sandbox::Sandbox;
use super::Tool;

pub struct RunCommandTool {
    sandbox: Arc<Sandbox>,
}

impl RunCommandTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for RunCommandTool {
    fn name(&self) -> &str {
        "run_command"
    }

    fn description(&self) -> &str {
        "Execute a shell command in the project directory. Returns stdout and stderr."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "command": {
                    "type": "string",
                    "description": "The shell command to execute"
                },
                "timeout_ms": {
                    "type": "integer",
                    "description": "Timeout in milliseconds (default: 30000)"
                }
            },
            "required": ["command"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let command = params["command"]
            .as_str()
            .ok_or_else(|| "missing required parameter: command".to_string())?;

        let timeout_ms = params["timeout_ms"].as_u64().unwrap_or(30000);
        let timeout_duration = std::time::Duration::from_millis(timeout_ms);

        let child = Command::new("sh")
            .arg("-c")
            .arg(command)
            .current_dir(self.sandbox.root())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("failed to spawn command: {}", e))?;

        match tokio::time::timeout(timeout_duration, child.wait_with_output()).await {
            Ok(Ok(output)) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                let combined = format!("{}{}", stdout, stderr);

                if output.status.success() {
                    Ok(combined)
                } else {
                    let code = output.status.code().unwrap_or(-1);
                    Err(format!(
                        "command failed with exit code {}\n{}",
                        code, combined
                    ))
                }
            }
            Ok(Err(e)) => Err(format!("command execution error: {}", e)),
            Err(_) => Err(format!("command timed out after {}ms", timeout_ms)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn command_success() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = RunCommandTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "command": "echo hello" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        assert!(result.unwrap().contains("hello"));
    }

    #[tokio::test]
    async fn command_nonzero_exit() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = RunCommandTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "command": "false" }))
            .await;

        assert!(result.is_err(), "expected Err for nonzero exit");
        assert!(
            result.unwrap_err().contains("exit code"),
            "error should mention exit code"
        );
    }

    #[tokio::test]
    async fn command_timeout() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = RunCommandTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "command": "sleep 60", "timeout_ms": 100 }))
            .await;

        assert!(result.is_err(), "expected Err for timeout");
        assert!(
            result.unwrap_err().contains("timed out"),
            "error should mention timed out"
        );
    }
}
