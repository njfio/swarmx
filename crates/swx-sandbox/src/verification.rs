use std::path::Path;
use std::time::{Duration, Instant};

use serde::Deserialize;
use swx_core::gate::GateStatus;
use tokio::process::Command;
use tracing::{info, warn};

#[derive(Debug, Clone, Deserialize)]
pub struct VerificationConfig {
    pub commands: Vec<String>,
    #[serde(default = "default_order")]
    pub order: String,
    #[serde(default = "default_timeout")]
    pub timeout_seconds: u64,
}

fn default_order() -> String {
    "strict".into()
}

fn default_timeout() -> u64 {
    300
}

#[derive(Debug, Clone)]
pub struct VerificationResult {
    pub status: GateStatus,
    pub output: String,
    pub duration_ms: u64,
}

/// Wrapper for the TOML file structure.
#[derive(Debug, Deserialize)]
struct VerificationFile {
    verification: VerificationConfig,
}

/// Load verification config from a worktree's `.swx/verification.toml`.
pub fn load_config(worktree: &Path) -> Option<VerificationConfig> {
    let config_path = worktree.join(".swx/verification.toml");
    if !config_path.exists() {
        return None;
    }
    let content = std::fs::read_to_string(&config_path).ok()?;
    let file: VerificationFile = toml::from_str(&content).ok()?;
    Some(file.verification)
}

/// Run verification commands in the given worktree directory.
///
/// Commands are executed via `sh -c` for shell parsing support.
/// Each command is subject to the per-command timeout.
/// On first failure, stops and returns Failed.
pub async fn run_verification(
    worktree: &Path,
    config: &VerificationConfig,
) -> VerificationResult {
    if config.order != "strict" {
        warn!(order = %config.order, "unsupported verification order, treating as strict");
    }

    let start = Instant::now();
    let timeout = Duration::from_secs(config.timeout_seconds);
    let mut combined_output = String::new();

    for (i, cmd) in config.commands.iter().enumerate() {
        info!(command = %cmd, step = i + 1, total = config.commands.len(), "running verification");

        let result = tokio::time::timeout(timeout, async {
            Command::new("sh")
                .arg("-c")
                .arg(cmd)
                .current_dir(worktree)
                .output()
                .await
        })
        .await;

        match result {
            Ok(Ok(output)) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                combined_output.push_str(&format!("=== {} ===\n", cmd));
                if !stdout.is_empty() {
                    combined_output.push_str(&stdout);
                    combined_output.push('\n');
                }
                if !stderr.is_empty() {
                    combined_output.push_str(&stderr);
                    combined_output.push('\n');
                }

                if !output.status.success() {
                    combined_output.push_str(&format!(
                        "FAILED: exit code {}\n",
                        output.status.code().unwrap_or(-1)
                    ));
                    return VerificationResult {
                        status: GateStatus::Failed,
                        output: combined_output,
                        duration_ms: start.elapsed().as_millis() as u64,
                    };
                }
            }
            Ok(Err(e)) => {
                combined_output.push_str(&format!("=== {} ===\nERROR: {}\n", cmd, e));
                return VerificationResult {
                    status: GateStatus::Failed,
                    output: combined_output,
                    duration_ms: start.elapsed().as_millis() as u64,
                };
            }
            Err(_) => {
                combined_output.push_str(&format!(
                    "=== {} ===\nTIMEOUT: exceeded {}s\n",
                    cmd, config.timeout_seconds
                ));
                return VerificationResult {
                    status: GateStatus::Failed,
                    output: combined_output,
                    duration_ms: start.elapsed().as_millis() as u64,
                };
            }
        }
    }

    VerificationResult {
        status: GateStatus::Passed,
        output: combined_output,
        duration_ms: start.elapsed().as_millis() as u64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_worktree_with_config(commands: &[&str]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        let config = format!(
            "[verification]\ncommands = [{}]\ntimeout_seconds = 10\n",
            commands
                .iter()
                .map(|c| format!("\"{}\"", c))
                .collect::<Vec<_>>()
                .join(", ")
        );
        fs::write(swx_dir.join("verification.toml"), config).unwrap();
        dir
    }

    #[tokio::test]
    async fn verification_all_pass() {
        let dir = temp_worktree_with_config(&["echo ok", "echo done"]);
        let config = load_config(dir.path()).unwrap();
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Passed);
        assert!(result.output.contains("ok"));
    }

    #[tokio::test]
    async fn verification_partial_failure() {
        let dir = temp_worktree_with_config(&["echo first", "false", "echo should_not_run"]);
        let config = load_config(dir.path()).unwrap();
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Failed);
        assert!(result.output.contains("first"));
        assert!(result.output.contains("FAILED"));
        assert!(!result.output.contains("should_not_run"));
    }

    #[tokio::test]
    async fn verification_timeout() {
        let dir = temp_worktree_with_config(&["sleep 30"]);
        let mut config = load_config(dir.path()).unwrap();
        config.timeout_seconds = 1;
        let result = run_verification(dir.path(), &config).await;
        assert_eq!(result.status, GateStatus::Failed);
        assert!(result.output.contains("TIMEOUT"));
    }

    #[test]
    fn load_config_missing() {
        let dir = tempfile::tempdir().unwrap();
        assert!(load_config(dir.path()).is_none());
    }
}
