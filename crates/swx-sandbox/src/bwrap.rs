use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio::process::Command;
use tracing::{debug, info, warn};

use crate::profiles::SandboxProfile;

/// Configuration for bwrap process isolation.
#[derive(Debug, Clone)]
pub struct BwrapConfig {
    /// Path to bwrap binary. Auto-detected if None.
    pub bwrap_path: Option<PathBuf>,
    /// Per-command timeout.
    pub timeout: Duration,
    /// Whether to fall back to bare execution if bwrap is unavailable.
    pub fallback_allowed: bool,
}

impl Default for BwrapConfig {
    fn default() -> Self {
        Self {
            bwrap_path: None,
            timeout: Duration::from_secs(1800), // 30 minutes
            fallback_allowed: true,
        }
    }
}

/// Result of a sandboxed command execution.
#[derive(Debug, Clone)]
pub struct SandboxedOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub used_bwrap: bool,
}

/// Build the bwrap command-line arguments for a given profile and worktree.
///
/// Per PRD §10.2:
/// - `--unshare-pid` — isolated PID namespace
/// - `--unshare-net` — network blocked (unless Network profile)
/// - `--ro-bind /usr /usr`, `--ro-bind /lib /lib` etc. — read-only system dirs
/// - `--bind <worktree> <worktree>` — writable only in agent's worktree
/// - `--tmpfs /tmp` — isolated temp
/// - `--die-with-parent` — auto-kill on agent crash
pub fn build_bwrap_args(
    profile: &SandboxProfile,
    worktree: &Path,
) -> Vec<String> {
    let mut args = Vec::new();

    // Die with parent process
    args.push("--die-with-parent".into());

    // PID namespace isolation
    args.push("--unshare-pid".into());

    // Network isolation (unless profile allows network)
    if !profile.has_network() {
        args.push("--unshare-net".into());
    }

    // Read-only bind mounts for system directories
    for dir in &["/usr", "/lib", "/lib64", "/bin", "/sbin", "/etc"] {
        if Path::new(dir).exists() {
            args.push("--ro-bind".into());
            args.push(dir.to_string());
            args.push(dir.to_string());
        }
    }

    // /proc and /dev are needed for basic process execution
    args.push("--proc".into());
    args.push("/proc".into());
    args.push("--dev".into());
    args.push("/dev".into());

    // Isolated /tmp
    args.push("--tmpfs".into());
    args.push("/tmp".into());

    // Worktree binding — writable if profile allows, read-only otherwise
    let worktree_str = worktree.to_string_lossy().to_string();
    if profile.can_write() {
        args.push("--bind".into());
    } else {
        args.push("--ro-bind".into());
    }
    args.push(worktree_str.clone());
    args.push(worktree_str);

    // Home directory (read-only for tool access like cargo, node, etc.)
    if let Ok(home) = std::env::var("HOME") {
        if Path::new(&home).exists() {
            args.push("--ro-bind".into());
            args.push(home.clone());
            args.push(home);
        }
    }

    args
}

/// Check if bwrap is available on the system.
pub fn bwrap_available(config: &BwrapConfig) -> bool {
    let bwrap = config.bwrap_path
        .as_deref()
        .unwrap_or(Path::new("bwrap"));

    std::process::Command::new(bwrap)
        .arg("--version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// Execute a command inside a bwrap sandbox.
///
/// Falls back to bare `sh -c` if bwrap is unavailable and `fallback_allowed` is true.
pub async fn run_sandboxed(
    cmd: &str,
    worktree: &Path,
    profile: &SandboxProfile,
    config: &BwrapConfig,
) -> anyhow::Result<SandboxedOutput> {
    let use_bwrap = bwrap_available(config);

    if !use_bwrap && !config.fallback_allowed {
        anyhow::bail!("bwrap not available and fallback not allowed");
    }

    if !use_bwrap {
        debug!(cmd, "bwrap unavailable, falling back to bare execution");
        return run_bare(cmd, worktree, config.timeout).await;
    }

    let bwrap_path = config.bwrap_path
        .as_deref()
        .unwrap_or(Path::new("bwrap"));

    let bwrap_args = build_bwrap_args(profile, worktree);

    info!(
        cmd,
        profile = ?profile,
        worktree = %worktree.display(),
        "running sandboxed command"
    );

    let result = tokio::time::timeout(config.timeout, async {
        Command::new(bwrap_path)
            .args(&bwrap_args)
            .arg("sh")
            .arg("-c")
            .arg(cmd)
            .current_dir(worktree)
            .output()
            .await
    })
    .await;

    match result {
        Ok(Ok(output)) => Ok(SandboxedOutput {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            used_bwrap: true,
        }),
        Ok(Err(e)) => {
            if config.fallback_allowed {
                warn!(error = %e, "bwrap execution failed, falling back to bare");
                run_bare(cmd, worktree, config.timeout).await
            } else {
                Err(e.into())
            }
        }
        Err(_) => {
            anyhow::bail!(
                "sandboxed command timed out after {}s",
                config.timeout.as_secs()
            );
        }
    }
}

/// Execute a command without sandboxing (fallback).
async fn run_bare(
    cmd: &str,
    worktree: &Path,
    timeout: Duration,
) -> anyhow::Result<SandboxedOutput> {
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
        Ok(Ok(output)) => Ok(SandboxedOutput {
            exit_code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
            used_bwrap: false,
        }),
        Ok(Err(e)) => Err(e.into()),
        Err(_) => anyhow::bail!("command timed out after {}s", timeout.as_secs()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::agent::AgentId;

    #[test]
    fn bwrap_args_standard_profile() {
        let profile = SandboxProfile::Standard;
        let worktree = Path::new("/tmp/test-worktree");
        let args = build_bwrap_args(&profile, worktree);

        assert!(args.contains(&"--die-with-parent".to_string()));
        assert!(args.contains(&"--unshare-pid".to_string()));
        assert!(args.contains(&"--unshare-net".to_string()));
        assert!(args.contains(&"--tmpfs".to_string()));

        // Worktree should be writable (--bind)
        let bind_idx = args.iter().position(|a| a == "--bind"
            && args.get(args.iter().position(|a| a == "--bind").unwrap() + 1)
                .map_or(false, |v| v == "/tmp/test-worktree"));
        assert!(bind_idx.is_some());
    }

    #[test]
    fn bwrap_args_readonly_profile() {
        let profile = SandboxProfile::ReadOnly;
        let worktree = Path::new("/tmp/test-worktree");
        let args = build_bwrap_args(&profile, worktree);

        // Worktree should be read-only (--ro-bind)
        // Find the ro-bind that matches our worktree
        let mut found_ro_bind = false;
        for (i, arg) in args.iter().enumerate() {
            if arg == "--ro-bind" {
                if let Some(next) = args.get(i + 1) {
                    if next == "/tmp/test-worktree" {
                        found_ro_bind = true;
                        break;
                    }
                }
            }
        }
        assert!(found_ro_bind, "worktree should be --ro-bind for ReadOnly profile");
    }

    #[test]
    fn bwrap_args_network_profile() {
        let profile = SandboxProfile::Network;
        let worktree = Path::new("/tmp/test-worktree");
        let args = build_bwrap_args(&profile, worktree);

        // Should NOT have --unshare-net for Network profile
        assert!(!args.contains(&"--unshare-net".to_string()));
        // Should still have PID isolation
        assert!(args.contains(&"--unshare-pid".to_string()));
    }

    #[test]
    fn profile_determines_bwrap_args() {
        // Backend → Standard → writable + no network
        let profile = SandboxProfile::for_agent(&AgentId::Backend);
        let args = build_bwrap_args(&profile, Path::new("/w"));
        assert!(args.contains(&"--unshare-net".to_string()));

        // Integrator → Network → writable + network
        let profile = SandboxProfile::for_agent(&AgentId::Integrator);
        let args = build_bwrap_args(&profile, Path::new("/w"));
        assert!(!args.contains(&"--unshare-net".to_string()));

        // Reviewer → ReadOnly → read-only + no network
        let profile = SandboxProfile::for_agent(&AgentId::Reviewer);
        let args = build_bwrap_args(&profile, Path::new("/w"));
        assert!(args.contains(&"--unshare-net".to_string()));
    }

    #[tokio::test]
    async fn run_sandboxed_fallback() {
        // bwrap likely not available in test env, should fall back
        let config = BwrapConfig {
            bwrap_path: None,
            timeout: Duration::from_secs(10),
            fallback_allowed: true,
        };
        let dir = tempfile::tempdir().unwrap();
        let result = run_sandboxed(
            "echo hello",
            dir.path(),
            &SandboxProfile::Standard,
            &config,
        )
        .await
        .unwrap();

        assert_eq!(result.exit_code, 0);
        assert!(result.stdout.contains("hello"));
        // In CI/test, bwrap is typically not available
        // result.used_bwrap may be true or false depending on environment
    }

    #[tokio::test]
    async fn run_sandboxed_timeout() {
        let config = BwrapConfig {
            bwrap_path: None,
            timeout: Duration::from_millis(100),
            fallback_allowed: true,
        };
        let dir = tempfile::tempdir().unwrap();
        let result: anyhow::Result<SandboxedOutput> = run_sandboxed(
            "sleep 30",
            dir.path(),
            &SandboxProfile::Standard,
            &config,
        )
        .await;

        assert!(result.is_err());
        assert!(result.unwrap_err().to_string().contains("timed out"));
    }

    #[tokio::test]
    async fn run_sandboxed_captures_stderr() {
        let config = BwrapConfig {
            bwrap_path: None,
            timeout: Duration::from_secs(10),
            fallback_allowed: true,
        };
        let dir = tempfile::tempdir().unwrap();
        let result = run_sandboxed(
            "echo err >&2",
            dir.path(),
            &SandboxProfile::Standard,
            &config,
        )
        .await
        .unwrap();

        assert_eq!(result.exit_code, 0);
        assert!(result.stderr.contains("err"));
    }

    #[tokio::test]
    async fn run_sandboxed_nonzero_exit() {
        let config = BwrapConfig {
            bwrap_path: None,
            timeout: Duration::from_secs(10),
            fallback_allowed: true,
        };
        let dir = tempfile::tempdir().unwrap();
        let result = run_sandboxed(
            "exit 42",
            dir.path(),
            &SandboxProfile::Standard,
            &config,
        )
        .await
        .unwrap();

        assert_eq!(result.exit_code, 42);
    }
}
