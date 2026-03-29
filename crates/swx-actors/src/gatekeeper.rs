use std::path::Path;

use swx_core::artifact::ArtifactAction;
use swx_core::gate::{GateId, GateResult, GateStatus};
use swx_core::skill::{detect_triggers, ScriptResult, SkillInvocationResult, SkillTrigger};
use swx_core::task::{Task, TaskState};
use swx_memory::SkillRegistry;
use swx_sandbox::verification;
use swx_store::StoreProxy;
use tokio::process::Command;
use tracing::{debug, error, info, warn};

/// Shared store type used throughout the daemon.
///
/// Backed by a dedicated database thread — no Mutex, no contention.
/// `StoreProxy` is `Clone + Send + Sync` and communicates with the
/// owning thread via an mpsc channel.
pub type SharedStore = StoreProxy;

/// Result of evaluating triggers for a set of changed files.
#[derive(Debug, Clone)]
pub struct TriggerResult {
    pub triggers: Vec<SkillTrigger>,
    pub skills_to_invoke: Vec<String>,
}

/// GateKeeper evaluates gate conditions, enforces mandatory triggers,
/// and runs skill invocations. Not an actor — owned by the Conductor,
/// called synchronously.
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
    pub async fn check_gate3(&self, task: &Task, worktree_path: &Path) -> GateResult {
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

        // Verify every reported artifact matches its expected disk state.
        let mismatches: Vec<String> = task
            .outputs
            .iter()
            .filter_map(|artifact| {
                let path = worktree_path.join(&artifact.path);
                let exists = path.exists();
                match artifact.action {
                    ArtifactAction::Created
                    | ArtifactAction::Modified
                    | ArtifactAction::Reviewed
                        if !exists =>
                    {
                        Some(format!(
                            "{:?} missing: {}",
                            artifact.action,
                            artifact.path.display()
                        ))
                    }
                    ArtifactAction::Deleted if exists => {
                        Some(format!("Deleted still exists: {}", artifact.path.display()))
                    }
                    _ => None,
                }
            })
            .collect();
        if !mismatches.is_empty() {
            let artifact_paths: Vec<String> = mismatches.into_iter().take(5).collect();
            let result = GateResult::new(
                GateId::Gate3Implementation,
                task.id,
                GateStatus::Failed,
                format!("artifact disk-state mismatch: {:?}", artifact_paths),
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
                warn!(task = %task.id, "no .swx/verification.toml found — gate 3 verification skipped. Create .swx/verification.toml with [verification] commands = [...] to enable.");
                (
                    GateStatus::Skipped,
                    "no .swx/verification.toml found".into(),
                )
            }
        };

        // Skipped verification still passes the gate (with warning)
        let gate_status = match status {
            GateStatus::Passed | GateStatus::Skipped => GateStatus::Passed,
            GateStatus::Failed => GateStatus::Failed,
        };

        let result = GateResult::new(GateId::Gate3Implementation, task.id, gate_status, output);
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

        // Parent tasks don't have their own implementation artifacts. They are merge-ready
        // only when every non-cancelled child task has passed Gate 3 and reached a successful
        // post-execution state.
        let child_tasks = self
            .store
            .list_tasks(None, None)
            .await
            .ok()
            .map(|tasks| {
                tasks
                    .into_iter()
                    .filter(|t| t.parent_id == Some(task.id))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        if child_tasks.is_empty() {
            let gate3_passed = self
                .store
                .get_latest_gate_result(&task.id, GateId::Gate3Implementation)
                .await
                .ok()
                .flatten()
                .map(|r| r.passed())
                .unwrap_or(false);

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
        } else {
            let mut blocking_children = Vec::new();
            for child in child_tasks
                .iter()
                .filter(|t| !matches!(t.state, TaskState::Cancelled))
            {
                let child_gate3_passed = self
                    .store
                    .get_latest_gate_result(&child.id, GateId::Gate3Implementation)
                    .await
                    .ok()
                    .flatten()
                    .map(|r| r.passed())
                    .unwrap_or(false);
                let child_merge_ready = matches!(
                    child.state,
                    TaskState::Merged | TaskState::Verified | TaskState::Closed
                );

                if !child_gate3_passed || !child_merge_ready {
                    blocking_children.push(format!(
                        "{} ({:?}, gate3={})",
                        child.id, child.state, child_gate3_passed
                    ));
                }
            }

            if !blocking_children.is_empty() {
                let result = GateResult::new(
                    GateId::Gate5MergeReady,
                    task.id,
                    GateStatus::Failed,
                    format!(
                        "child tasks not ready for parent merge: {:?}",
                        blocking_children.into_iter().take(5).collect::<Vec<_>>()
                    ),
                );
                self.record(&result).await;
                return result;
            }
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

    /// Check Gate 6: Post-Merge Verified.
    ///
    /// Conditions:
    /// - Task is in Merged state
    /// - Gate 5 passed for this task
    /// - Verification stack passes on the target branch (if configured)
    ///
    /// On pass: task transitions to Verified → Closed.
    /// On fail: task transitions to Reverting (Conductor initiates revert).
    pub async fn check_gate6(&self, task: &Task, target_worktree: &Path) -> GateResult {
        info!(task = %task.id, "checking gate 6: post-merge verified");

        // Must be in Merged state
        if !matches!(task.state, TaskState::Merged) {
            let result = GateResult::new(
                GateId::Gate6PostMerge,
                task.id,
                GateStatus::Failed,
                format!("task state is {:?}, expected Merged", task.state),
            );
            self.record(&result).await;
            return result;
        }

        // Gate 5 must have passed
        let gate5_passed = self
            .store
            .get_latest_gate_result(&task.id, GateId::Gate5MergeReady)
            .await
            .ok()
            .flatten()
            .map(|r| r.passed())
            .unwrap_or(false);

        if !gate5_passed {
            let result = GateResult::new(
                GateId::Gate6PostMerge,
                task.id,
                GateStatus::Failed,
                "gate 5 has not passed".into(),
            );
            self.record(&result).await;
            return result;
        }

        // Run verification on the target branch
        let config = verification::load_config(target_worktree);
        let (status, output) = match config {
            Some(cfg) => {
                info!(task = %task.id, "running post-merge verification on target branch");
                let vr = verification::run_verification(target_worktree, &cfg).await;
                (vr.status, vr.output)
            }
            None => {
                warn!(task = %task.id, "no .swx/verification.toml found — gate 6 post-merge verification skipped. Create .swx/verification.toml with [verification] commands = [...] to enable.");
                (
                    GateStatus::Skipped,
                    "no .swx/verification.toml found".into(),
                )
            }
        };

        let gate_status = match status {
            GateStatus::Passed | GateStatus::Skipped => GateStatus::Passed,
            GateStatus::Failed => GateStatus::Failed,
        };

        let result = GateResult::new(GateId::Gate6PostMerge, task.id, gate_status, output);
        self.record(&result).await;
        result
    }

    /// Evaluate which mandatory triggers fire for a set of changed files.
    ///
    /// Returns the triggers that fired and the default skill IDs that
    /// must be invoked. The Conductor uses this to dispatch
    /// SkillInvokeRequest messages.
    pub fn check_triggers(&self, changed_files: &[String]) -> TriggerResult {
        self.check_triggers_with_actions(changed_files, &[])
    }

    pub fn check_triggers_with_actions(
        &self,
        changed_files: &[String],
        actions: &[&str],
    ) -> TriggerResult {
        let triggers = swx_core::skill::detect_triggers_with_actions(changed_files, actions);
        let skills_to_invoke: Vec<String> = triggers
            .iter()
            .map(|t| t.default_skill_id().to_string())
            .collect();

        debug!(
            triggers = ?triggers,
            skills = ?skills_to_invoke,
            "evaluated mandatory triggers for {} changed files",
            changed_files.len()
        );

        TriggerResult {
            triggers,
            skills_to_invoke,
        }
    }

    /// Execute a skill's 3-stage invocation: load body, run scripts,
    /// load references. Returns the invocation result.
    ///
    /// Stage 1 (Discovery) is handled by SkillRegistry::load().
    /// Stage 2 (Activation) loads the full SKILL.md body.
    /// Stage 3 (Execution) runs scripts and loads references.
    pub async fn invoke_skill(
        &self,
        skill_id: &str,
        registry: &SkillRegistry,
        worktree_path: &Path,
    ) -> SkillInvocationResult {
        info!(skill = %skill_id, "invoking skill (3-stage)");

        // Stage 2: Load body
        let body_loaded = match registry.load_body(skill_id) {
            Ok(body) => {
                debug!(skill = %skill_id, body_len = body.len(), "stage 2: body loaded");
                true
            }
            Err(e) => {
                warn!(skill = %skill_id, error = %e, "stage 2: failed to load body");
                false
            }
        };

        // Stage 3a: Load references
        let references_loaded = match registry.load_references(skill_id) {
            Ok(refs) => {
                debug!(skill = %skill_id, count = refs.len(), "stage 3: references loaded");
                refs.into_iter().map(|(name, _content)| name).collect()
            }
            Err(e) => {
                warn!(skill = %skill_id, error = %e, "stage 3: failed to load references");
                Vec::new()
            }
        };

        // Stage 3b: Run scripts
        let script_paths = registry.script_paths(skill_id);
        let mut scripts_run = Vec::new();
        let mut all_scripts_passed = true;

        for script_path in &script_paths {
            let result = Self::run_script(script_path, worktree_path).await;
            if result.exit_code != 0 {
                all_scripts_passed = false;
            }
            scripts_run.push(result);
        }

        let success = body_loaded && all_scripts_passed;
        info!(
            skill = %skill_id,
            success = success,
            scripts = scripts_run.len(),
            refs = references_loaded.len(),
            "skill invocation complete"
        );

        SkillInvocationResult {
            skill_id: skill_id.to_string(),
            success,
            body_loaded,
            scripts_run,
            references_loaded,
        }
    }

    /// Run a single skill script in the given worktree directory.
    async fn run_script(script_path: &Path, worktree: &Path) -> ScriptResult {
        let path_str = script_path.display().to_string();
        debug!(script = %path_str, "running skill script");

        let result = tokio::time::timeout(
            std::time::Duration::from_secs(120),
            Command::new("sh")
                .arg(script_path)
                .current_dir(worktree)
                .output(),
        )
        .await;

        match result {
            Ok(Ok(output)) => ScriptResult {
                path: path_str,
                exit_code: output.status.code().unwrap_or(-1),
                stdout: String::from_utf8_lossy(&output.stdout).to_string(),
                stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            },
            Ok(Err(e)) => ScriptResult {
                path: path_str,
                exit_code: -1,
                stdout: String::new(),
                stderr: format!("failed to execute: {e}"),
            },
            Err(_) => ScriptResult {
                path: path_str,
                exit_code: -1,
                stdout: String::new(),
                stderr: "timeout: exceeded 120s".to_string(),
            },
        }
    }

    /// Persist a gate result. Logs errors but does not fail.
    async fn record(&self, result: &GateResult) {
        if let Err(e) = self.store.insert_gate_result(result).await {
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
    use std::fs;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::id::ProjectId;
    use swx_core::skill::SkillTrigger;
    use swx_core::task::Task;
    use swx_memory::SkillRegistry;

    fn test_store() -> SharedStore {
        StoreProxy::new_in_memory().unwrap()
    }

    async fn insert_test_task(store: &SharedStore) -> Task {
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/main.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("abc123".into()),
            description: "main file".into(),
        });
        store.insert_task(&task).await.unwrap();
        task
    }

    #[tokio::test]
    async fn gate3_passes_with_artifacts_and_verification() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Create a temp worktree with verification config and the artifact file
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();
        // Create the artifact file so the disk-existence check passes
        let src_dir = dir.path().join("src");
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(src_dir.join("main.rs"), "fn main() {}").unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate3_fails_no_artifacts() {
        let store = test_store();
        let task = Task::new("test".into(), "desc".into(), ProjectId::new());
        // No artifacts
        store.insert_task(&task).await.unwrap();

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
    async fn gate3_fails_when_any_created_artifact_is_missing() {
        let store = test_store();
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/main.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("abc123".into()),
            description: "present file".into(),
        });
        task.outputs.push(Artifact {
            path: "src/lib.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("def456".into()),
            description: "missing file".into(),
        });
        store.insert_task(&task).await.unwrap();

        let gk = GateKeeper::new(store);
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        let src_dir = dir.path().join("src");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();
        fs::write(src_dir.join("main.rs"), "fn main() {}").unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("src/lib.rs"));
    }

    #[tokio::test]
    async fn gate3_passes_deleted_artifact_when_file_is_absent() {
        let store = test_store();
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/old.rs".into(),
            action: ArtifactAction::Deleted,
            checksum: Sha256("abc123".into()),
            description: "deleted file".into(),
        });
        store.insert_task(&task).await.unwrap();

        let gk = GateKeeper::new(store);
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
    async fn gate3_fails_deleted_artifact_when_file_still_exists() {
        let store = test_store();
        let mut task = Task::new("test".into(), "desc".into(), ProjectId::new());
        task.outputs.push(Artifact {
            path: "src/old.rs".into(),
            action: ArtifactAction::Deleted,
            checksum: Sha256("abc123".into()),
            description: "deleted file".into(),
        });
        store.insert_task(&task).await.unwrap();

        let gk = GateKeeper::new(store);
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        let src_dir = dir.path().join("src");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();
        fs::write(src_dir.join("old.rs"), "fn old() {}").unwrap();

        let result = gk.check_gate3(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("Deleted still exists"));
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
        store.insert_gate_result(&g3).await.unwrap();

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

    #[tokio::test]
    async fn parent_gate5_fails_when_child_is_not_gate3_complete() {
        let store = test_store();
        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        child.branch = Some(format!("task/{}", child.id));
        store.insert_task(&parent).await.unwrap();
        store.insert_task(&child).await.unwrap();

        let _ = parent.transition(TaskState::Assigned);
        let _ = parent.transition(TaskState::InProgress);
        let _ = parent.transition(TaskState::InReview);

        let gk = GateKeeper::new(store);
        let result = gk.check_gate5(&parent).await;
        assert!(!result.passed());
        assert!(result.output.contains("child tasks not ready"));
    }

    #[tokio::test]
    async fn parent_gate5_passes_when_children_are_terminal_and_gate3_passed() {
        let store = test_store();
        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        child.branch = Some(format!("task/{}", child.id));
        let _ = child.transition(TaskState::Assigned);
        let _ = child.transition(TaskState::InProgress);
        let _ = child.transition(TaskState::InReview);
        let _ = child.transition(TaskState::Approved);
        let _ = child.transition(TaskState::Merged);
        let _ = child.transition(TaskState::Verified);
        let _ = child.transition(TaskState::Closed);

        store.insert_task(&parent).await.unwrap();
        store.insert_task(&child).await.unwrap();
        store
            .insert_gate_result(&GateResult::new(
                GateId::Gate3Implementation,
                child.id,
                GateStatus::Passed,
                "ok".into(),
            ))
            .await
            .unwrap();

        let _ = parent.transition(TaskState::Assigned);
        let _ = parent.transition(TaskState::InProgress);
        let _ = parent.transition(TaskState::InReview);

        let gk = GateKeeper::new(store);
        let result = gk.check_gate5(&parent).await;
        assert!(result.passed());
    }

    #[test]
    fn check_triggers_code_changed() {
        let store = test_store();
        let gk = GateKeeper::new(store);

        let files = vec!["src/main.rs".to_string()];
        let result = gk.check_triggers(&files);
        assert!(result.triggers.contains(&SkillTrigger::CodeChanged));
        assert!(result
            .skills_to_invoke
            .contains(&"code-change-verification".to_string()));
    }

    #[test]
    fn check_triggers_multiple() {
        let store = test_store();
        let gk = GateKeeper::new(store);

        let files = vec![
            "Cargo.toml".to_string(),
            "src/routes.rs".to_string(),
            "migrations/001.sql".to_string(),
        ];
        let result = gk.check_triggers(&files);
        assert!(result.triggers.contains(&SkillTrigger::CodeChanged));
        assert!(result.triggers.contains(&SkillTrigger::DependencyAdded));
        assert!(result.triggers.contains(&SkillTrigger::ApiChanged));
        assert!(result.triggers.contains(&SkillTrigger::SchemaChanged));
        assert_eq!(result.triggers.len(), result.skills_to_invoke.len());
    }

    #[test]
    fn check_triggers_empty_files() {
        let store = test_store();
        let gk = GateKeeper::new(store);

        let result = gk.check_triggers(&[]);
        assert!(result.triggers.is_empty());
        assert!(result.skills_to_invoke.is_empty());
    }

    #[tokio::test]
    async fn invoke_skill_with_scripts() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("test-skill");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: test-skill\ndescription: A test skill\nowner: any\ntrigger: code_changed\n---\n\n# Test Skill\nRun verification.",
        ).unwrap();

        // Create a script
        let scripts_dir = skill_dir.join("scripts");
        fs::create_dir_all(&scripts_dir).unwrap();
        fs::write(scripts_dir.join("check.sh"), "echo 'all good'").unwrap();

        // Create a reference
        let refs_dir = skill_dir.join("references");
        fs::create_dir_all(&refs_dir).unwrap();
        fs::write(refs_dir.join("spec.md"), "# Spec\nDetails here.").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let store = test_store();
        let gk = GateKeeper::new(store);

        let worktree = tempfile::tempdir().unwrap();
        let result = gk
            .invoke_skill("test-skill", &registry, worktree.path())
            .await;

        assert!(result.success);
        assert!(result.body_loaded);
        assert_eq!(result.scripts_run.len(), 1);
        assert_eq!(result.scripts_run[0].exit_code, 0);
        assert!(result.scripts_run[0].stdout.contains("all good"));
        assert_eq!(result.references_loaded.len(), 1);
        assert_eq!(result.references_loaded[0], "spec.md");
    }

    #[tokio::test]
    async fn invoke_skill_script_failure() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("fail-skill");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: fail-skill\ndescription: A failing skill\nowner: any\n---\n\nBody.",
        )
        .unwrap();

        let scripts_dir = skill_dir.join("scripts");
        fs::create_dir_all(&scripts_dir).unwrap();
        fs::write(scripts_dir.join("fail.sh"), "exit 1").unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let store = test_store();
        let gk = GateKeeper::new(store);

        let worktree = tempfile::tempdir().unwrap();
        let result = gk
            .invoke_skill("fail-skill", &registry, worktree.path())
            .await;

        assert!(!result.success);
        assert!(result.body_loaded);
        assert_eq!(result.scripts_run.len(), 1);
        assert_ne!(result.scripts_run[0].exit_code, 0);
    }

    #[tokio::test]
    async fn invoke_skill_no_scripts() {
        let dir = tempfile::tempdir().unwrap();
        let skill_dir = dir.path().join("simple-skill");
        fs::create_dir_all(&skill_dir).unwrap();
        fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: simple-skill\ndescription: No scripts\nowner: any\n---\n\nJust body.",
        )
        .unwrap();

        let registry = SkillRegistry::load(dir.path(), None).unwrap();
        let store = test_store();
        let gk = GateKeeper::new(store);

        let worktree = tempfile::tempdir().unwrap();
        let result = gk
            .invoke_skill("simple-skill", &registry, worktree.path())
            .await;

        assert!(result.success);
        assert!(result.body_loaded);
        assert!(result.scripts_run.is_empty());
    }

    #[tokio::test]
    async fn gate6_passes_with_verification() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Insert passing gate5 result
        let g5 = GateResult::new(
            GateId::Gate5MergeReady,
            task.id,
            GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        // Transition to Merged
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);

        // Create worktree with passing verification
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();

        let result = gk.check_gate6(&task, dir.path()).await;
        assert!(result.passed());
    }

    #[tokio::test]
    async fn gate6_fails_verification() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        // Insert passing gate5
        let g5 = GateResult::new(
            GateId::Gate5MergeReady,
            task.id,
            GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);

        // Failing verification
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"false\"]\n",
        )
        .unwrap();

        let result = gk.check_gate6(&task, dir.path()).await;
        assert!(!result.passed());
    }

    #[tokio::test]
    async fn gate6_fails_not_merged() {
        let store = test_store();
        let task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let dir = tempfile::tempdir().unwrap();
        let result = gk.check_gate6(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("expected Merged"));
    }

    #[tokio::test]
    async fn gate6_fails_without_gate5() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store);

        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);

        let dir = tempfile::tempdir().unwrap();
        let result = gk.check_gate6(&task, dir.path()).await;
        assert!(!result.passed());
        assert!(result.output.contains("gate 5 has not passed"));
    }

    #[tokio::test]
    async fn gate6_skips_without_config() {
        let store = test_store();
        let mut task = insert_test_task(&store).await;
        let gk = GateKeeper::new(store.clone());

        let g5 = GateResult::new(
            GateId::Gate5MergeReady,
            task.id,
            GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);

        // No verification config → skipped → passes
        let dir = tempfile::tempdir().unwrap();
        let result = gk.check_gate6(&task, dir.path()).await;
        assert!(result.passed());
    }
}
