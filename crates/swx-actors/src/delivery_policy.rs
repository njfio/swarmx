use std::path::PathBuf;

use swx_core::config::{EvolutionConfig, LibraryConfig};
use swx_core::id::TaskId;
use swx_core::task::Task;

pub enum ApprovalContinuation {
    SubtaskMerged {
        parent_id: TaskId,
        detail: String,
    },
    RequestMerge {
        branch: String,
        target: String,
        repo_path: Option<PathBuf>,
    },
    DirectMerge {
        detail: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SuccessfulTaskMaintenancePlan {
    pub unblock_dependents: bool,
    pub next_tasks_since_evolution: u32,
    pub trigger_skill_evolution: bool,
    pub next_tasks_since_scaffold_evolution: u32,
    pub trigger_scaffold_evolution: bool,
    pub next_tasks_since_consolidation: u32,
    pub trigger_consolidation: bool,
    pub next_tasks_since_library_curation: u32,
    pub trigger_library_curation: bool,
}

fn calculate_maintenance_plan(
    unblock_dependents: bool,
    tasks_since_evolution: u32,
    tasks_since_scaffold_evolution: u32,
    tasks_since_consolidation: u32,
    tasks_since_library_curation: u32,
    evolution_config: &EvolutionConfig,
    library_config: Option<&LibraryConfig>,
) -> SuccessfulTaskMaintenancePlan {
    let next_tasks_since_evolution = tasks_since_evolution.saturating_add(1);
    let trigger_skill_evolution = next_tasks_since_evolution >= evolution_config.evolution_interval;

    let next_tasks_since_scaffold_evolution = tasks_since_scaffold_evolution.saturating_add(1);
    let trigger_scaffold_evolution =
        next_tasks_since_scaffold_evolution >= evolution_config.scaffold_evolution_interval;

    let next_tasks_since_consolidation = tasks_since_consolidation.saturating_add(1);
    let trigger_consolidation =
        next_tasks_since_consolidation >= evolution_config.consolidation_interval;

    let next_tasks_since_library_curation = tasks_since_library_curation.saturating_add(1);
    let trigger_library_curation = library_config
        .filter(|cfg| cfg.enabled)
        .map(|cfg| next_tasks_since_library_curation >= cfg.promotion_interval)
        .unwrap_or(false);

    SuccessfulTaskMaintenancePlan {
        unblock_dependents,
        next_tasks_since_evolution: if trigger_skill_evolution {
            0
        } else {
            next_tasks_since_evolution
        },
        trigger_skill_evolution,
        next_tasks_since_scaffold_evolution: if trigger_scaffold_evolution {
            0
        } else {
            next_tasks_since_scaffold_evolution
        },
        trigger_scaffold_evolution,
        next_tasks_since_consolidation: if trigger_consolidation {
            0
        } else {
            next_tasks_since_consolidation
        },
        trigger_consolidation,
        next_tasks_since_library_curation: if trigger_library_curation {
            0
        } else {
            next_tasks_since_library_curation
        },
        trigger_library_curation,
    }
}

pub fn continuation_after_approval(
    task: &Task,
    merger_registered: bool,
    merge_target: &str,
    repo_path: Option<PathBuf>,
) -> ApprovalContinuation {
    if let Some(parent_id) = task.parent_id {
        return ApprovalContinuation::SubtaskMerged {
            parent_id,
            detail: "sub-task branch verified and queued for parent branch consolidation".into(),
        };
    }

    if merger_registered {
        ApprovalContinuation::RequestMerge {
            branch: task
                .branch
                .clone()
                .unwrap_or_else(|| format!("task/{}", task.id)),
            target: merge_target.to_string(),
            repo_path,
        }
    } else {
        ApprovalContinuation::DirectMerge { detail: None }
    }
}

pub fn successful_task_maintenance_plan(
    task: &Task,
    tasks_since_evolution: u32,
    tasks_since_scaffold_evolution: u32,
    tasks_since_consolidation: u32,
    tasks_since_library_curation: u32,
    evolution_config: &EvolutionConfig,
    library_config: Option<&LibraryConfig>,
) -> SuccessfulTaskMaintenancePlan {
    calculate_maintenance_plan(
        task.parent_id.is_some(),
        tasks_since_evolution,
        tasks_since_scaffold_evolution,
        tasks_since_consolidation,
        tasks_since_library_curation,
        evolution_config,
        library_config,
    )
}

pub fn failure_task_maintenance_plan(
    tasks_since_evolution: u32,
    tasks_since_scaffold_evolution: u32,
    tasks_since_consolidation: u32,
    tasks_since_library_curation: u32,
    evolution_config: &EvolutionConfig,
    library_config: Option<&LibraryConfig>,
) -> SuccessfulTaskMaintenancePlan {
    calculate_maintenance_plan(
        false,
        tasks_since_evolution,
        tasks_since_scaffold_evolution,
        tasks_since_consolidation,
        tasks_since_library_curation,
        evolution_config,
        library_config,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::config::{EvolutionConfig, LibraryConfig};
    use swx_core::id::ProjectId;

    #[test]
    fn subtask_approval_stays_on_parent_merge_path() {
        let mut task = Task::new("child".into(), "desc".into(), ProjectId::new());
        let parent_id = TaskId::new();
        task.parent_id = Some(parent_id);

        match continuation_after_approval(&task, true, "main", None) {
            ApprovalContinuation::SubtaskMerged {
                parent_id: actual,
                detail,
            } => {
                assert_eq!(actual, parent_id);
                assert!(detail.contains("parent branch consolidation"));
            }
            _ => panic!("expected subtask continuation"),
        }
    }

    #[test]
    fn top_level_task_routes_to_merger_when_available() {
        let mut task = Task::new("root".into(), "desc".into(), ProjectId::new());
        task.branch = Some("task/123".into());

        match continuation_after_approval(&task, true, "release", Some(PathBuf::from("/tmp/repo")))
        {
            ApprovalContinuation::RequestMerge {
                branch,
                target,
                repo_path,
            } => {
                assert_eq!(branch, "task/123");
                assert_eq!(target, "release");
                assert_eq!(repo_path, Some(PathBuf::from("/tmp/repo")));
            }
            _ => panic!("expected merge request continuation"),
        }
    }

    #[test]
    fn top_level_task_direct_merges_without_merger() {
        let task = Task::new("root".into(), "desc".into(), ProjectId::new());

        match continuation_after_approval(&task, false, "main", None) {
            ApprovalContinuation::DirectMerge { .. } => {}
            _ => panic!("expected direct merge continuation"),
        }
    }

    #[test]
    fn successful_task_maintenance_plan_resets_counters_at_thresholds() {
        let mut task = Task::new("child".into(), "desc".into(), ProjectId::new());
        task.parent_id = Some(TaskId::new());

        let evolution = EvolutionConfig {
            evolution_interval: 3,
            scaffold_evolution_interval: 5,
            consolidation_interval: 4,
            ..EvolutionConfig::default()
        };
        let library = LibraryConfig {
            enabled: true,
            promotion_interval: 2,
            ..LibraryConfig::default()
        };

        let plan = successful_task_maintenance_plan(&task, 2, 4, 3, 1, &evolution, Some(&library));

        assert!(plan.unblock_dependents);
        assert!(plan.trigger_skill_evolution);
        assert!(plan.trigger_scaffold_evolution);
        assert!(plan.trigger_consolidation);
        assert!(plan.trigger_library_curation);
        assert_eq!(plan.next_tasks_since_evolution, 0);
        assert_eq!(plan.next_tasks_since_scaffold_evolution, 0);
        assert_eq!(plan.next_tasks_since_consolidation, 0);
        assert_eq!(plan.next_tasks_since_library_curation, 0);
    }

    #[test]
    fn successful_task_maintenance_plan_skips_disabled_library_trigger() {
        let task = Task::new("root".into(), "desc".into(), ProjectId::new());
        let evolution = EvolutionConfig::default();
        let library = LibraryConfig {
            enabled: false,
            promotion_interval: 1,
            ..LibraryConfig::default()
        };

        let plan = successful_task_maintenance_plan(&task, 0, 0, 0, 0, &evolution, Some(&library));

        assert!(!plan.unblock_dependents);
        assert!(!plan.trigger_library_curation);
        assert_eq!(plan.next_tasks_since_library_curation, 1);
    }

    #[test]
    fn failure_task_maintenance_plan_never_unblocks_dependents() {
        let evolution = EvolutionConfig {
            evolution_interval: 1,
            scaffold_evolution_interval: 1,
            consolidation_interval: 1,
            ..EvolutionConfig::default()
        };
        let library = LibraryConfig {
            enabled: true,
            promotion_interval: 1,
            ..LibraryConfig::default()
        };

        let plan = failure_task_maintenance_plan(0, 0, 0, 0, &evolution, Some(&library));

        assert!(!plan.unblock_dependents);
        assert!(plan.trigger_skill_evolution);
        assert!(plan.trigger_scaffold_evolution);
        assert!(plan.trigger_consolidation);
        assert!(plan.trigger_library_curation);
    }
}
