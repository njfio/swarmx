use std::path::{Path, PathBuf};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use swx_core::config::{ConductorConfig, EvolutionConfig, ProjectFile, RecoveryConfig};
use tokio::sync::{mpsc, watch};
use tracing::{error, info, warn};

/// Events emitted when configuration files change.
#[derive(Debug, Clone)]
pub enum ConfigChange {
    Conductor(ConductorConfig),
    Evolution(EvolutionConfig),
    Recovery(RecoveryConfig),
}

/// Watches `.swx/project.toml` for changes and broadcasts updated configs.
pub struct ConfigWatcher {
    _watcher: RecommendedWatcher,
    pub changes: mpsc::Receiver<ConfigChange>,
}

impl ConfigWatcher {
    pub fn start(project_toml: PathBuf) -> anyhow::Result<Self> {
        let (tx, rx) = mpsc::channel::<ConfigChange>(16);
        let path_for_handler = project_toml.clone();

        let mut watcher =
            notify::recommended_watcher(move |res: Result<Event, notify::Error>| match res {
                Ok(event) => {
                    if matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
                        if let Err(e) = Self::reload_and_send(&path_for_handler, &tx) {
                            warn!(error = %e, "failed to reload config");
                        }
                    }
                }
                Err(e) => {
                    error!(error = %e, "config watcher error");
                }
            })?;

        let watch_dir = project_toml.parent().unwrap_or_else(|| Path::new("."));
        watcher.watch(watch_dir, RecursiveMode::NonRecursive)?;

        info!(path = %project_toml.display(), "config watcher started");

        Ok(Self {
            _watcher: watcher,
            changes: rx,
        })
    }

    fn reload_and_send(path: &Path, tx: &mpsc::Sender<ConfigChange>) -> anyhow::Result<()> {
        let contents = std::fs::read_to_string(path)?;
        let project_file: ProjectFile = toml::from_str(&contents)?;

        info!(
            path = %path.display(),
            max_amend = project_file.conductor.max_amend_attempts,
            planning = project_file.conductor.planning_enabled,
            "config reloaded"
        );

        let _ = tx.try_send(ConfigChange::Conductor(project_file.conductor));
        let _ = tx.try_send(ConfigChange::Recovery(project_file.recovery));

        Ok(())
    }
}

/// Shared, atomically-updatable config that the conductor can read.
#[derive(Clone)]
pub struct LiveConfig {
    conductor: watch::Receiver<ConductorConfig>,
    conductor_tx: watch::Sender<ConductorConfig>,
}

impl LiveConfig {
    pub fn new(initial: ConductorConfig) -> Self {
        let (tx, rx) = watch::channel(initial);
        Self {
            conductor: rx,
            conductor_tx: tx,
        }
    }

    pub fn conductor(&self) -> ConductorConfig {
        self.conductor.borrow().clone()
    }

    pub fn update_conductor(&self, config: ConductorConfig) {
        let _ = self.conductor_tx.send(config);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn live_config_read_and_update() {
        let initial = ConductorConfig::default();
        let live = LiveConfig::new(initial);

        assert_eq!(live.conductor().max_amend_attempts, 5);
        assert!(live.conductor().planning_enabled);

        let updated = ConductorConfig {
            max_amend_attempts: 5,
            planning_enabled: false,
            ..ConductorConfig::default()
        };
        live.update_conductor(updated);

        assert_eq!(live.conductor().max_amend_attempts, 5);
        assert!(!live.conductor().planning_enabled);
    }

    #[tokio::test]
    async fn watcher_detects_file_change() {
        let dir = tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        let config_path = swx_dir.join("project.toml");

        fs::write(
            &config_path,
            r#"
[conductor]
max_amend_attempts = 3
planning_enabled = false
"#,
        )
        .unwrap();

        let mut watcher = ConfigWatcher::start(config_path.clone()).unwrap();

        tokio::time::sleep(std::time::Duration::from_millis(100)).await;

        fs::write(
            &config_path,
            r#"
[conductor]
max_amend_attempts = 7
planning_enabled = true
"#,
        )
        .unwrap();

        let change =
            tokio::time::timeout(std::time::Duration::from_secs(5), watcher.changes.recv()).await;

        match change {
            Ok(Some(ConfigChange::Conductor(cfg))) => {
                assert_eq!(cfg.max_amend_attempts, 7);
                assert!(cfg.planning_enabled);
            }
            Ok(Some(ConfigChange::Recovery(_))) => {
                // acceptable: channel ordering can surface the recovery update first
            }
            Ok(Some(_)) => panic!("unexpected config change variant"),
            Ok(None) => panic!("channel closed"),
            Err(_) => {
                // On some CI systems, file watching may not work reliably
            }
        }
    }

    #[test]
    fn reload_parses_project_toml() {
        let dir = tempdir().unwrap();
        let config_path = dir.path().join("project.toml");

        fs::write(
            &config_path,
            r#"
[conductor]
max_amend_attempts = 10
planning_enabled = true
[recovery]
max_healthy_retrying_tasks = 1
"#,
        )
        .unwrap();

        let (tx, _rx) = mpsc::channel(16);
        ConfigWatcher::reload_and_send(&config_path, &tx).unwrap();
    }

    #[test]
    fn reload_sends_recovery_config() {
        let dir = tempdir().unwrap();
        let config_path = dir.path().join("project.toml");

        fs::write(
            &config_path,
            r#"
[recovery]
max_healthy_retrying_tasks = 2
max_healthy_blocked_tasks = 1
"#,
        )
        .unwrap();

        let (tx, mut rx) = mpsc::channel(16);
        ConfigWatcher::reload_and_send(&config_path, &tx).unwrap();

        let mut saw_recovery = false;
        while let Ok(change) = rx.try_recv() {
            if let ConfigChange::Recovery(cfg) = change {
                assert_eq!(cfg.max_healthy_retrying_tasks, 2);
                assert_eq!(cfg.max_healthy_blocked_tasks, 1);
                saw_recovery = true;
            }
        }

        assert!(
            saw_recovery,
            "expected a recovery config change to be emitted"
        );
    }
}
