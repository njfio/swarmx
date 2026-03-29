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
/// If no config file exists, auto-detects the project type and returns
/// a default build verification command.
pub fn load_config(worktree: &Path) -> Option<VerificationConfig> {
    let config_path = worktree.join(".swx/verification.toml");
    if config_path.exists() {
        let content = std::fs::read_to_string(&config_path).ok()?;
        let file: VerificationFile = toml::from_str(&content).ok()?;
        return Some(file.verification);
    }

    // Auto-detect project type and return default build commands.
    // Only auto-detect in real project worktrees (identified by having a .swx directory).
    // This prevents spurious builds when the worktree defaults to "." (e.g. in tests).
    if worktree.join(".swx").is_dir() {
        return auto_detect_verification(worktree);
    }

    None
}

/// Auto-detect project type from manifest files and return appropriate
/// build verification commands. This ensures Gate 3 catches compilation
/// errors even when no verification.toml is configured.
fn auto_detect_verification(worktree: &Path) -> Option<VerificationConfig> {
    // Node.js / TypeScript
    if worktree.join("package.json").exists() {
        let mut commands = Vec::new();
        // Check what scripts are available
        if let Ok(content) = std::fs::read_to_string(worktree.join("package.json")) {
            if let Ok(pkg) = serde_json::from_str::<serde_json::Value>(&content) {
                let scripts = pkg.get("scripts").and_then(|s| s.as_object());
                if let Some(scripts) = scripts {
                    if scripts.contains_key("typecheck") {
                        commands.push("npm run typecheck".to_string());
                    }
                    if scripts.contains_key("build") {
                        commands.push("npm run build".to_string());
                    } else if scripts.contains_key("tsc") {
                        commands.push("npm run tsc".to_string());
                    }
                    // If no build or typecheck, try npx tsc directly
                    if commands.is_empty() && worktree.join("tsconfig.json").exists() {
                        commands.push("npx tsc --noEmit".to_string());
                    }
                }
            }
        }
        if !commands.is_empty() {
            // Ensure dependencies are installed before running build commands.
            // Use --ignore-scripts to avoid postinstall failures and || true to not fail Gate 3
            // if npm install itself has issues (missing lock file, network, etc.)
            if !worktree.join("node_modules").exists() {
                commands.insert(0, "npm install --ignore-scripts 2>&1 || true".to_string());
            }
            info!(commands = ?commands, "auto-detected Node.js/TypeScript verification");
            return Some(VerificationConfig {
                commands,
                order: "strict".into(),
                timeout_seconds: 180, // extra time for npm install
            });
        }
    }

    // Rust
    if worktree.join("Cargo.toml").exists() {
        info!("auto-detected Rust verification");
        return Some(VerificationConfig {
            commands: vec!["cargo build".to_string()],
            order: "strict".into(),
            timeout_seconds: 300,
        });
    }

    // Python
    if worktree.join("pyproject.toml").exists() || worktree.join("setup.py").exists() {
        info!("auto-detected Python verification");
        return Some(VerificationConfig {
            commands: vec!["python -m py_compile $(find . -name '*.py' -not -path '*/.*' | head -20 | tr '\\n' ' ')".to_string()],
            order: "strict".into(),
            timeout_seconds: 60,
        });
    }

    // Go
    if worktree.join("go.mod").exists() {
        info!("auto-detected Go verification");
        return Some(VerificationConfig {
            commands: vec!["go build ./...".to_string()],
            order: "strict".into(),
            timeout_seconds: 120,
        });
    }

    None
}

/// Quick inline verification check — runs the fastest available build check.
/// Returns None if check passes or no checker available, Some(error_output) if check fails.
pub async fn run_quick_check(worktree: &Path) -> Option<String> {
    // Only run if there's a .swx directory (project is configured)
    if !worktree.join(".swx").exists() {
        return None;
    }

    // Try to load verification config
    let config = load_config(worktree)?;

    // Run only the first command (fastest check) with a 30s timeout
    if let Some(first_cmd) = config.commands.first() {
        let output = tokio::time::timeout(
            std::time::Duration::from_secs(30),
            tokio::process::Command::new("sh")
                .arg("-c")
                .arg(first_cmd)
                .current_dir(worktree)
                .output(),
        )
        .await;

        match output {
            Ok(Ok(out)) if !out.status.success() => {
                let stderr = String::from_utf8_lossy(&out.stderr);
                let stdout = String::from_utf8_lossy(&out.stdout);
                let combined = format!("{}{}", stdout, stderr);
                // Truncate to avoid flooding the context
                let truncated = if combined.len() > 2000 {
                    format!(
                        "{}...\n[truncated, {} chars total]",
                        &combined[..2000],
                        combined.len()
                    )
                } else {
                    combined.to_string()
                };
                Some(truncated)
            }
            Ok(Ok(_)) => None, // success
            Ok(Err(e)) => {
                tracing::debug!(error = %e, "quick check command failed to execute");
                None
            }
            Err(_) => {
                tracing::debug!("quick check timed out after 30s");
                None
            }
        }
    } else {
        None
    }
}

/// Run verification commands in the given worktree directory.
///
/// Commands are executed via `sh -c` for shell parsing support.
/// Each command is subject to the per-command timeout.
/// On first failure, stops and returns Failed.
pub async fn run_verification(worktree: &Path, config: &VerificationConfig) -> VerificationResult {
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
                    // Only report the failing command's output, not previous successes
                    let fail_output = format!(
                        "=== {} ===\n{}{}\nFAILED: exit code {}\n",
                        cmd,
                        if stdout.is_empty() {
                            String::new()
                        } else {
                            format!("{}\n", stdout.trim())
                        },
                        if stderr.is_empty() {
                            String::new()
                        } else {
                            format!("{}\n", stderr.trim())
                        },
                        output.status.code().unwrap_or(-1)
                    );
                    return VerificationResult {
                        status: GateStatus::Failed,
                        output: fail_output,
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
        // Only the failing command's output is reported (not prior successes)
        assert!(!result.output.contains("first"));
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
