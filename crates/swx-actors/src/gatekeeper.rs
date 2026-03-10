use std::path::Path;
use std::sync::Arc;

use swx_core::gate::{GateId, GateResult, GateStatus};
use swx_core::task::{Task, TaskState};
use swx_sandbox::verification;
use swx_store::db::Store;
use tokio::sync::Mutex;
use tracing::{error, info, warn};

/// Shared store type used throughout the daemon.
pub type SharedStore = Arc<Mutex<Store>>;

/// GateKeeper evaluates gate conditions and persists results.
/// Not an actor — owned by the Conductor, called synchronously.
pub struct GateKeeper {
    store: SharedStore,
}

impl GateKeeper {
    pub fn new(store: SharedStore) -> Self {
        Self { store }
    }

    /// Check Gate 3: Implementation Complete.
    ///
    /// Conditions:
    /// - Verification stack passes (or skipped if no config)
    /// - Task has at least one artifact in outputs
    pub async fn check_gate3(
        &self,
        task: &Task,
        worktree_path: &Path,
    ) -> GateResult {
        info!(task = %task.id, "checking gate 3: implementation complete");

        // Check artifacts
        if task.outputs.is_empty() {
            let result = GateResult::new(
                GateId::Gate3Implementation,
                task.id,
                GateStatus::Failed,
                "no artifacts in task outputs".into(),
            );
            self.record(&result).await;
            return result;
        }

        // Run verification
        let config = verification::load_config(worktree_path);
        let (status, output) = match config {
            Some(cfg) => {
                let vr = verification::run_verification(worktree_path, &cfg).await;
                (vr.status, vr.output)
            }
            None => {
                warn!(task = %task.id, "no verification config found, skipping");
                (GateStatus::Skipped, "no .swx/verification.toml found".into())
            }
        };

        // Skipped verification still passes the gate (with warning)
        let gate_status = match status {
            GateStatus::Passed | GateStatus::Skipped => GateStatus::Passed,
            GateStatus::Failed => GateStatus::Failed,
        };

        let result = GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            gate_status,
            output,
        );
        self.record(&result).await;
        result
    }

    /// Check Gate 5: Merge Ready.
    ///
    /// Conditions:
    /// - Gate 3 passed for this task
    /// - Task is in InReview state
    /// - Task is not in ArbiterHold
    pub async fn check_gate5(&self, task: &Task) -> GateResult {
        info!(task = %task.id, "checking gate 5: merge ready");

        // Check Gate 3 passed
        let gate3_passed = {
            let store = self.store.lock().await;
            store
                .get_latest_gate_result(&task.id, GateId::Gate3Implementation)
                .ok()
                .flatten()
                .map(|r| r.passed())
                .unwrap_or(false)
        };

        if !gate3_passed {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                "gate 3 has not passed".into(),
            );
            self.record(&result).await;
            return result;
        }

        // Check task state
        if !matches!(task.state, TaskState::InReview) {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                format!("task state is {:?}, expected InReview", task.state),
            );
            self.record(&result).await;
            return result;
        }

        // Check not ArbiterHold
        if matches!(task.state, TaskState::ArbiterHold { .. }) {
            let result = GateResult::new(
                GateId::Gate5MergeReady,
                task.id,
                GateStatus::Failed,
                "task is in arbiter hold".into(),
            );
            self.record(&result).await;
            return result;
        }

        let result = GateResult::new(
            GateId::Gate5MergeReady,
            task.id,
            GateStatus::Passed,
            "all conditions met".into(),
        );
        self.record(&result).await;
        result
    }

    /// Persist a gate result. Logs errors but does not fail.
    async fn record(&self, result: &GateResult) {
        let store = self.store.lock().await;
        if let Err(e) = store.insert_gate_result(result) {
            error!(
                gate = %result.gate,
                task = %result.task_id,
                error = %e,
                "failed to persist gate result"
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::id::ProjectId;
    use swx_core::task::Task;
    use std::fs;

    fn test_store() -> SharedStore {
        Arc::new(Mutex::new(Store::open_in_memory().unwrap()))
    }

    async fn insert_test_task(store: &SharedStore) -> Task {
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/main.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("abc123".into()),
            description: "main file".into(),
        });
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
        drop(s);
        task
    }

    #[tokio::test]
    async fn gate3_passes_with_artifacts_and_verification() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Create a temp worktree with verification config
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate3_fails_no_artifacts() {
        let store = test_store();
        let task = Task::new("test".into(), "desc".into(), ProjectId::new());
        // No artifacts
        let s = store.lock().await;
        s.insert_task(&task).unwrap();
        drop(s);

        let gk = GateKeeper::new(store);
        let dir = tempfile::tempdir().unwrap();
        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("no artifacts"));
    }

    #[tokio::test]
    async fn gate3_fails_verification() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"false\"]\n",
        )
        .unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
    }

    #[tokio::test]
    async fn gate5_passes_when_gate3_passed_and_in_review() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Insert a passing gate3 result
        let g3 = GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            GateStatus::Passed,
            "ok".into(),
        );
        {
            let s = store.lock().await;
            s.insert_gate_result(&g3).unwrap();
        }

        // Transition task to InReview
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        let result = gk.check_gate5(&task).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate5_fails_without_gate3() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);

        let result = gk.check_gate5(&task).await;
        assert!(!result.passed());
        assert!(result.output.contains("gate 3 has not passed"));
    }
}
