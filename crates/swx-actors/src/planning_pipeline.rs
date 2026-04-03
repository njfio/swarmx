use crate::planning::{
    check_gate1, check_gate2, compare_planning_contract_manifests, parse_sub_tasks,
    reconcile_architecture_manifest, ManifestComparison, PlanningContractManifest,
};
use std::path::PathBuf;
use swx_core::id::{ProjectId, TaskId};
use swx_core::task::Task;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanningFailureAction {
    Retry { description: String },
    Hold { reason: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanningRetryCounter {
    Gate1,
    Gate2,
    SpecManifest,
    ArchitectureManifest,
    PlanningConsistency,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanningValidationOutcome<T> {
    Continue {
        manifest: T,
        warnings: Vec<String>,
    },
    Retry {
        event: &'static str,
        reason: String,
        reflection_outcome: String,
        description: String,
        counter: PlanningRetryCounter,
    },
    Hold {
        event: &'static str,
        reason: String,
        reflection_outcome: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanningSubtaskDraft {
    pub title: String,
    pub description: String,
    pub agent_hint: Option<String>,
    pub files: Vec<String>,
    pub contracts: Vec<String>,
    pub depends_on: Vec<usize>,
}

#[derive(Debug, Clone)]
pub struct PlannedSubtaskRecord {
    pub task: Task,
    pub agent_hint: Option<String>,
    pub dependency_indexes: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlannerPreparationOutcome {
    Ready { drafts: Vec<PlanningSubtaskDraft> },
    Retry { reason: String, description: String },
    Hold { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlanningDependencyState {
    Ready,
    Waiting,
    Failed(Vec<String>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlannerDispatchDecision {
    RouteNow,
    BlockWaiting {
        reason: String,
    },
    BlockFailed {
        blocked_reason: String,
        hold_reason: String,
    },
}

pub const MAX_SECTION_RETRIES: u32 = 2;
pub const MAX_MANIFEST_RETRIES: u32 = 1;
pub const MAX_CONSISTENCY_RETRIES: u32 = 2;
pub const MAX_PLANNER_STRUCTURE_RETRIES: u32 = 2;
pub const MAX_SUBTASKS_PER_PLAN: usize = 10;
pub const MAX_DEPENDENCY_DEPTH: usize = 4;

pub fn gate1_failure_action(
    original_description: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_SECTION_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[Gate 1 FAILED]: {}. Your output MUST include these exact markdown headers: \
                 \"## Acceptance Criteria\" (with numbered items), \"## Edge Cases\", \
                 \"## Non-Functional Requirements\", \"## Scope\". Please try again.",
                original_description, reason
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn spec_manifest_failure_action(
    original_description: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_MANIFEST_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[MISSING STRUCTURED CONTRACT MANIFEST]: {}. Re-submit the spec using submit_deliverable with both `content` and a valid `planning_manifest`. The manifest must include only the shared entities/functions that downstream agents must agree on, with field/param `name`, `required`, and canonical `type`.",
                original_description, reason
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn gate2_failure_action(
    architect_assignment: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_SECTION_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[Gate 2 FAILED]: {}. Your output MUST include these exact markdown headers: \
                 \"## Approach\", \"## Data Design\", \"## API Contracts\", \
                 \"## Shared Types\", \"## File Boundaries\", \"## Risks\" (with severity and mitigations). Please try again.",
                architect_assignment, reason,
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn architecture_manifest_failure_action(
    architect_assignment: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_MANIFEST_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[MISSING STRUCTURED CONTRACT MANIFEST]: {}. Re-submit the architecture using submit_deliverable with both `content` and a valid `planning_manifest`. The manifest must include only shared entities/functions with field/param `name`, `required`, and canonical `type`.",
                architect_assignment, reason
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn planning_consistency_failure_action(
    architect_assignment: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_CONSISTENCY_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[PLANNING CONSISTENCY FAILED]: {}.\n\nDo NOT redesign the model. This is a repair pass, not a fresh architecture rewrite.\n\nRequired repair rules:\n1. Preserve every shared entity/function name from the spec exactly.\n2. Preserve spec requiredness exactly for every shared field/parameter.\n3. Add back any shared field/function missing from the architecture manifest.\n4. Keep the architecture content and `planning_manifest` narrowly aligned to the spec contract.\n5. Type-text differences are allowed, but missing shared fields/functions and required/optional drift are not.\n\nYour next submit_deliverable MUST focus on eliminating only the listed contract drift while keeping the rest of the architecture stable.",
                architect_assignment, reason
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn planner_llm_failure_reason(summary: &str) -> String {
    format!("Planner LLM failure: {}", summary)
}

pub fn planner_structure_failure_action(
    planner_assignment: &str,
    reason: &str,
    attempts: u32,
) -> PlanningFailureAction {
    if attempts < MAX_PLANNER_STRUCTURE_RETRIES {
        PlanningFailureAction::Retry {
            description: format!(
                "{}\n\n[PLANNER DECOMPOSITION FAILED]: {}. Regenerate the sub-task plan with fewer dependency layers, broader boundary-centered tasks, and no chains deeper than {}. Preserve clear Files/Contracts ownership while flattening the graph.",
                planner_assignment, reason, MAX_DEPENDENCY_DEPTH
            ),
        }
    } else {
        PlanningFailureAction::Hold {
            reason: reason.to_string(),
        }
    }
}

pub fn format_subtask_description(parent_context: &str, sub_description: &str) -> String {
    if parent_context.is_empty() {
        sub_description.to_string()
    } else {
        format!(
            "{}\n\n---\n\n# Sub-Task\n{}",
            parent_context, sub_description
        )
    }
}

pub fn prepare_planner_subtasks(
    summary: &str,
    parent_context: &str,
    planner_assignment: &str,
    planner_retry_attempts: u32,
) -> PlannerPreparationOutcome {
    if summary.starts_with("LLM error:") {
        return PlannerPreparationOutcome::Hold {
            reason: planner_llm_failure_reason(summary),
        };
    }

    let sub_tasks = parse_sub_tasks(summary);
    if sub_tasks.is_empty() {
        return PlannerPreparationOutcome::Hold {
            reason: "planner produced no sub-tasks".to_string(),
        };
    }

    let total = sub_tasks.len();
    if total > MAX_SUBTASKS_PER_PLAN {
        return PlannerPreparationOutcome::Hold {
            reason: format!(
                "planner produced {} sub-tasks, exceeding the limit of {}. Decompose around stable shared boundaries instead of maximal fanout.",
                total, MAX_SUBTASKS_PER_PLAN
            ),
        };
    }
    let mut drafts = Vec::with_capacity(total);
    for (index, sub) in sub_tasks.into_iter().enumerate() {
        if sub.description.trim().is_empty() {
            return PlannerPreparationOutcome::Hold {
                reason: format!(
                    "planner produced empty description for sub-task {}",
                    index + 1
                ),
            };
        }
        for dependency in &sub.depends_on {
            if *dependency == index + 1 {
                return PlannerPreparationOutcome::Hold {
                    reason: format!("planner produced self-dependent sub-task {}", index + 1),
                };
            }
            if *dependency == 0 || *dependency > total {
                return PlannerPreparationOutcome::Hold {
                    reason: format!(
                        "planner produced invalid dependency {} for sub-task {} (expected 1..={})",
                        dependency,
                        index + 1,
                        total
                    ),
                };
            }
        }

        drafts.push(PlanningSubtaskDraft {
            title: sub.description.clone(),
            description: format_subtask_description(parent_context, &sub.description),
            agent_hint: sub.agent_hint,
            files: sub.files,
            contracts: sub.contracts,
            depends_on: sub.depends_on,
        });
    }

    if let Err(reason) = lint_subtask_decomposition(&drafts) {
        return match planner_structure_failure_action(
            planner_assignment,
            &reason,
            planner_retry_attempts,
        ) {
            PlanningFailureAction::Retry { description } => PlannerPreparationOutcome::Retry {
                reason,
                description,
            },
            PlanningFailureAction::Hold { reason } => PlannerPreparationOutcome::Hold { reason },
        };
    }

    PlannerPreparationOutcome::Ready { drafts }
}

pub fn build_planned_subtasks(
    parent_task_id: TaskId,
    project_id: ProjectId,
    project_path: Option<PathBuf>,
    parent_replan_count: u8,
    drafts: Vec<PlanningSubtaskDraft>,
) -> Vec<PlannedSubtaskRecord> {
    drafts
        .into_iter()
        .map(|draft| {
            let mut task = Task::new(draft.title.clone(), draft.description.clone(), project_id);
            task.parent_id = Some(parent_task_id);
            task.acceptance_criteria = draft.contracts.clone();
            task.project_path = project_path.clone();
            task.replan_count = parent_replan_count;

            PlannedSubtaskRecord {
                task,
                agent_hint: draft.agent_hint,
                dependency_indexes: draft.depends_on,
            }
        })
        .collect()
}

fn lint_subtask_decomposition(drafts: &[PlanningSubtaskDraft]) -> Result<(), String> {
    let total = drafts.len();
    let scope_less = drafts
        .iter()
        .filter(|draft| draft.files.is_empty() && draft.contracts.is_empty())
        .count();
    if total >= 6 && scope_less * 2 >= total {
        return Err(format!(
            "planner produced a broad {}-task plan but {} subtasks lack explicit files or contract references. Tighten decomposition around shared boundaries.",
            total, scope_less
        ));
    }

    let mut memo = vec![0usize; total];
    let mut visiting = vec![false; total];
    for index in 0..total {
        let depth = dependency_depth(index, drafts, &mut memo, &mut visiting)?;
        if depth > MAX_DEPENDENCY_DEPTH {
            return Err(format!(
                "planner produced dependency depth {} for sub-task {} (max {}). Prefer fewer layers and broader boundary-centered tasks.",
                depth,
                index + 1,
                MAX_DEPENDENCY_DEPTH
            ));
        }
    }

    Ok(())
}

fn dependency_depth(
    index: usize,
    drafts: &[PlanningSubtaskDraft],
    memo: &mut [usize],
    visiting: &mut [bool],
) -> Result<usize, String> {
    if memo[index] != 0 {
        return Ok(memo[index]);
    }
    if visiting[index] {
        return Err(format!(
            "planner produced a dependency cycle involving sub-task {}",
            index + 1
        ));
    }

    visiting[index] = true;
    let mut max_parent_depth = 0usize;
    for dependency in &drafts[index].depends_on {
        let parent_depth = dependency_depth(dependency - 1, drafts, memo, visiting)?;
        max_parent_depth = max_parent_depth.max(parent_depth);
    }
    visiting[index] = false;
    let depth = max_parent_depth + 1;
    memo[index] = depth;
    Ok(depth)
}

pub fn parse_required_planning_manifest(
    stage: &str,
    manifest: Option<&serde_json::Value>,
) -> Result<PlanningContractManifest, String> {
    let Some(manifest) = manifest else {
        return Err(format!(
            "{} handoff missing required planning_manifest",
            stage
        ));
    };
    serde_json::from_value::<PlanningContractManifest>(manifest.clone()).map_err(|error| {
        format!(
            "{} handoff included invalid planning_manifest: {}",
            stage, error
        )
    })
}

pub fn decide_planner_dispatch(state: PlanningDependencyState) -> PlannerDispatchDecision {
    match state {
        PlanningDependencyState::Ready => PlannerDispatchDecision::RouteNow,
        PlanningDependencyState::Waiting => PlannerDispatchDecision::BlockWaiting {
            reason: "waiting for dependencies".to_string(),
        },
        PlanningDependencyState::Failed(failed) => {
            let formatted = failed.join(", ");
            let reason = format!("dependency failed before dispatch: {}", formatted);
            PlannerDispatchDecision::BlockFailed {
                blocked_reason: reason.clone(),
                hold_reason: reason,
            }
        }
    }
}

pub fn validate_spec_handoff(
    summary: &str,
    manifest: Option<&serde_json::Value>,
    original_description: &str,
    gate1_attempts: u32,
    spec_manifest_attempts: u32,
) -> PlanningValidationOutcome<PlanningContractManifest> {
    if let Err(reason) = check_gate1(summary) {
        return match gate1_failure_action(original_description, &reason, gate1_attempts) {
            PlanningFailureAction::Retry { description } => PlanningValidationOutcome::Retry {
                event: "gate1_failed",
                reason: reason.clone(),
                reflection_outcome: format!("gate1_fail: {}", reason),
                description,
                counter: PlanningRetryCounter::Gate1,
            },
            PlanningFailureAction::Hold { reason } => PlanningValidationOutcome::Hold {
                event: "gate1_failed",
                reflection_outcome: Some(format!("gate1_fail: {}", reason)),
                reason,
            },
        };
    }

    match parse_required_planning_manifest("spec", manifest) {
        Ok(manifest) => PlanningValidationOutcome::Continue {
            manifest,
            warnings: Vec::new(),
        },
        Err(reason) => match spec_manifest_failure_action(
            original_description,
            &reason,
            spec_manifest_attempts,
        ) {
            PlanningFailureAction::Retry { description } => PlanningValidationOutcome::Retry {
                event: "planning_manifest_missing",
                reason: reason.clone(),
                reflection_outcome: format!("gate1_manifest_fail: {}", reason),
                description,
                counter: PlanningRetryCounter::SpecManifest,
            },
            PlanningFailureAction::Hold { reason } => PlanningValidationOutcome::Hold {
                event: "planning_manifest_missing",
                reflection_outcome: Some(format!("gate1_manifest_fail: {}", reason)),
                reason,
            },
        },
    }
}

pub fn validate_architecture_handoff(
    summary: &str,
    manifest: Option<&serde_json::Value>,
    spec_manifest: Option<&PlanningContractManifest>,
    architect_assignment: &str,
    gate2_attempts: u32,
    architecture_manifest_attempts: u32,
    planning_consistency_attempts: u32,
) -> PlanningValidationOutcome<PlanningContractManifest> {
    if let Err(reason) = check_gate2(summary) {
        return match gate2_failure_action(architect_assignment, &reason, gate2_attempts) {
            PlanningFailureAction::Retry { description } => PlanningValidationOutcome::Retry {
                event: "gate2_failed",
                reason: reason.clone(),
                reflection_outcome: format!("gate2_fail: {}", reason),
                description,
                counter: PlanningRetryCounter::Gate2,
            },
            PlanningFailureAction::Hold { reason } => PlanningValidationOutcome::Hold {
                event: "gate2_failed",
                reflection_outcome: Some(format!("gate2_fail: {}", reason)),
                reason,
            },
        };
    }

    let architecture_manifest = match parse_required_planning_manifest("architecture", manifest) {
        Ok(manifest) => manifest,
        Err(reason) => {
            return match architecture_manifest_failure_action(
                architect_assignment,
                &reason,
                architecture_manifest_attempts,
            ) {
                PlanningFailureAction::Retry { description } => PlanningValidationOutcome::Retry {
                    event: "planning_manifest_missing",
                    reason: reason.clone(),
                    reflection_outcome: format!("gate2_manifest_fail: {}", reason),
                    description,
                    counter: PlanningRetryCounter::ArchitectureManifest,
                },
                PlanningFailureAction::Hold { reason } => PlanningValidationOutcome::Hold {
                    event: "planning_manifest_missing",
                    reflection_outcome: Some(format!("gate2_manifest_fail: {}", reason)),
                    reason,
                },
            };
        }
    };

    let Some(spec_manifest) = spec_manifest else {
        return PlanningValidationOutcome::Hold {
            event: "planning_manifest_missing",
            reason: "missing stored spec planning manifest from the prior planning stage"
                .to_string(),
            reflection_outcome: None,
        };
    };

    let ManifestComparison {
        hard_errors,
        mut warnings,
    } = compare_planning_contract_manifests(spec_manifest, &architecture_manifest);
    if !hard_errors.is_empty() {
        let reason = format!(
            "Planning contract drift detected: {}",
            hard_errors.join("; ")
        );
        let reconciled_manifest =
            reconcile_architecture_manifest(spec_manifest, &architecture_manifest);
        let post_reconcile =
            compare_planning_contract_manifests(spec_manifest, &reconciled_manifest);
        if post_reconcile.hard_errors.is_empty() {
            warnings.push(format!(
                "auto-reconciled architecture manifest to preserve shared spec contract: {}",
                hard_errors.join("; ")
            ));
            warnings.extend(post_reconcile.warnings);
            return PlanningValidationOutcome::Continue {
                manifest: reconciled_manifest,
                warnings,
            };
        }
        return match planning_consistency_failure_action(
            architect_assignment,
            &reason,
            planning_consistency_attempts,
        ) {
            PlanningFailureAction::Retry { description } => PlanningValidationOutcome::Retry {
                event: "planning_consistency_failed",
                reason: reason.clone(),
                reflection_outcome: format!("gate2_consistency_fail: {}", reason),
                description,
                counter: PlanningRetryCounter::PlanningConsistency,
            },
            PlanningFailureAction::Hold { reason } => PlanningValidationOutcome::Hold {
                event: "planning_consistency_failed",
                reflection_outcome: Some(format!("gate2_consistency_fail: {}", reason)),
                reason,
            },
        };
    }

    PlanningValidationOutcome::Continue {
        manifest: architecture_manifest,
        warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn gate1_failure_retries_before_hold() {
        assert!(matches!(
            gate1_failure_action("task", "bad", 0),
            PlanningFailureAction::Retry { .. }
        ));
        assert!(matches!(
            gate1_failure_action("task", "bad", MAX_SECTION_RETRIES),
            PlanningFailureAction::Hold { .. }
        ));
    }

    #[test]
    fn manifest_failures_only_retry_once() {
        assert!(matches!(
            spec_manifest_failure_action("task", "missing", 0),
            PlanningFailureAction::Retry { .. }
        ));
        assert!(matches!(
            spec_manifest_failure_action("task", "missing", MAX_MANIFEST_RETRIES),
            PlanningFailureAction::Hold { .. }
        ));
        assert!(matches!(
            architecture_manifest_failure_action("task", "missing", 0),
            PlanningFailureAction::Retry { .. }
        ));
    }

    #[test]
    fn subtask_description_includes_parent_context_when_present() {
        assert_eq!(format_subtask_description("", "child"), "child");
        assert!(format_subtask_description("parent", "child").contains("# Sub-Task"));
    }

    #[test]
    fn validate_spec_handoff_returns_manifest_on_success() {
        let manifest = json!({
            "entities": [{"name": "RunConfig", "fields": [{"name": "seed", "required": true, "type": "string"}]}]
        });

        let outcome = validate_spec_handoff(
            "## Acceptance Criteria\n1. one\n## Non-Functional Requirements\n- nfr\n## Scope\n- scope\n## Data Design\n- data\n## API Contracts\n- api",
            Some(&manifest),
            "task",
            0,
            0,
        );

        assert!(matches!(
            outcome,
            PlanningValidationOutcome::Continue { .. }
        ));
    }

    #[test]
    fn validate_architecture_handoff_warns_on_type_text_drift_without_holding() {
        let spec_manifest = PlanningContractManifest {
            schema_version: 1,
            entities: vec![crate::planning::ManifestEntity {
                name: "RunConfig".into(),
                fields: vec![crate::planning::ManifestField {
                    name: "objectiveMode".into(),
                    required: true,
                    type_ref: "'exit'|'boss'".into(),
                }],
            }],
            functions: Vec::new(),
        };
        let architecture_manifest = json!({
            "entities": [{"name": "RunConfig", "fields": [{"name": "objectiveMode", "required": true, "type": "ObjectiveMode"}]}]
        });

        let outcome = validate_architecture_handoff(
            "## Approach\n- a\n## Data Design\n- d\n## API Contracts\n- api\n## Shared Types\n- types\n## File Boundaries\n- files\n## Risks\n- low",
            Some(&architecture_manifest),
            Some(&spec_manifest),
            "architect assignment",
            0,
            0,
            0,
        );

        match outcome {
            PlanningValidationOutcome::Continue { warnings, .. } => {
                assert_eq!(warnings.len(), 1);
            }
            other => panic!("expected continue outcome, got {other:?}"),
        }
    }

    #[test]
    fn validate_architecture_handoff_uses_dedicated_consistency_retry_budget() {
        let spec_manifest = PlanningContractManifest {
            schema_version: 1,
            entities: vec![crate::planning::ManifestEntity {
                name: "ScoreState".into(),
                fields: vec![crate::planning::ManifestField {
                    name: "combo".into(),
                    required: true,
                    type_ref: "number".into(),
                }],
            }],
            functions: Vec::new(),
        };
        let architecture_manifest = json!({
            "entities": [{"name": "ScoreState", "fields": [{"name": "combo", "required": false, "type": "number"}]}]
        });

        let outcome = validate_architecture_handoff(
            "## Approach\n- a\n## Data Design\n- d\n## API Contracts\n- api\n## Shared Types\n- types\n## File Boundaries\n- files\n## Risks\n- low",
            Some(&architecture_manifest),
            Some(&spec_manifest),
            "architect assignment",
            MAX_SECTION_RETRIES,
            0,
            0,
        );

        assert!(matches!(
            outcome,
            PlanningValidationOutcome::Retry {
                counter: PlanningRetryCounter::PlanningConsistency,
                ..
            }
        ));
    }

    #[test]
    fn planning_consistency_failure_action_uses_narrow_repair_prompt() {
        let outcome = planning_consistency_failure_action("architect assignment", "drift here", 0);

        match outcome {
            PlanningFailureAction::Retry { description } => {
                assert!(description.contains("Do NOT redesign the model"));
                assert!(description.contains("Preserve spec requiredness exactly"));
                assert!(description.contains("repair pass"));
            }
            other => panic!("expected retry, got {other:?}"),
        }
    }

    #[test]
    fn validate_architecture_handoff_auto_reconciles_requiredness_drift() {
        let spec_manifest = PlanningContractManifest {
            schema_version: 1,
            entities: vec![crate::planning::ManifestEntity {
                name: "ScoreState".into(),
                fields: vec![crate::planning::ManifestField {
                    name: "combo".into(),
                    required: true,
                    type_ref: "number".into(),
                }],
            }],
            functions: Vec::new(),
        };
        let architecture_manifest = json!({
            "entities": [{"name": "ScoreState", "fields": [{"name": "combo", "required": false, "type": "number"}]}]
        });

        let outcome = validate_architecture_handoff(
            "## Approach\n- a\n## Data Design\n- d\n## API Contracts\n- api\n## Shared Types\n- types\n## File Boundaries\n- files\n## Risks\n- low",
            Some(&architecture_manifest),
            Some(&spec_manifest),
            "architect assignment",
            0,
            0,
            0,
        );

        match outcome {
            PlanningValidationOutcome::Continue { manifest, warnings } => {
                assert!(warnings
                    .iter()
                    .any(|warning| warning.contains("auto-reconciled")));
                assert!(manifest.entities[0].fields[0].required);
            }
            other => panic!("expected continue outcome, got {other:?}"),
        }
    }

    #[test]
    fn prepare_planner_subtasks_formats_drafts_and_dependencies() {
        let outcome = prepare_planner_subtasks(
            "### 1. Build shared types\nAgent: backend\nContracts:\n- RunConfig shape\n### 2. Build UI\nAgent: frontend\nDependencies: 1",
            "# Parent Task\nmake game",
            "planner assignment",
            0,
        );

        match outcome {
            PlannerPreparationOutcome::Ready { drafts } => {
                assert_eq!(drafts.len(), 2);
                assert_eq!(drafts[0].title, "Build shared types");
                assert!(drafts[0].description.contains("# Parent Task"));
                assert_eq!(drafts[1].depends_on, vec![1]);
            }
            other => panic!("expected ready outcome, got {other:?}"),
        }
    }

    #[test]
    fn prepare_planner_subtasks_rejects_invalid_dependency_indexes() {
        let outcome = prepare_planner_subtasks(
            "### 1. Build shared types\nDependencies: 2",
            "",
            "planner assignment",
            MAX_PLANNER_STRUCTURE_RETRIES,
        );

        match outcome {
            PlannerPreparationOutcome::Hold { reason } => {
                assert!(reason.contains("invalid dependency"));
            }
            other => panic!("expected hold outcome, got {other:?}"),
        }
    }

    #[test]
    fn prepare_planner_subtasks_rejects_overly_deep_dependency_chain() {
        let outcome = prepare_planner_subtasks(
            "### 1. One\nFiles: src/one.rs\n\
             ### 2. Two\nFiles: src/two.rs\nDependencies: 1\n\
             ### 3. Three\nFiles: src/three.rs\nDependencies: 2\n\
             ### 4. Four\nFiles: src/four.rs\nDependencies: 3\n\
             ### 5. Five\nFiles: src/five.rs\nDependencies: 4",
            "",
            "planner assignment",
            MAX_PLANNER_STRUCTURE_RETRIES,
        );

        match outcome {
            PlannerPreparationOutcome::Hold { reason } => {
                assert!(reason.contains("dependency depth"));
            }
            other => panic!("expected hold outcome, got {other:?}"),
        }
    }

    #[test]
    fn prepare_planner_subtasks_retries_overly_deep_dependency_chain_before_hold() {
        let outcome = prepare_planner_subtasks(
            "### 1. One\nFiles: src/one.rs\n\
             ### 2. Two\nFiles: src/two.rs\nDependencies: 1\n\
             ### 3. Three\nFiles: src/three.rs\nDependencies: 2\n\
             ### 4. Four\nFiles: src/four.rs\nDependencies: 3\n\
             ### 5. Five\nFiles: src/five.rs\nDependencies: 4",
            "",
            "planner assignment",
            0,
        );

        match outcome {
            PlannerPreparationOutcome::Retry {
                reason,
                description,
            } => {
                assert!(reason.contains("dependency depth"));
                assert!(description.contains("fewer dependency layers"));
            }
            other => panic!("expected retry outcome, got {other:?}"),
        }
    }

    #[test]
    fn prepare_planner_subtasks_rejects_broad_scope_less_plan() {
        let outcome = prepare_planner_subtasks(
            "### 1. One\n### 2. Two\n### 3. Three\n### 4. Four\n### 5. Five\nFiles: src/five.rs\n### 6. Six",
            "",
            "planner assignment",
            MAX_PLANNER_STRUCTURE_RETRIES,
        );

        match outcome {
            PlannerPreparationOutcome::Hold { reason } => {
                assert!(reason.contains("lack explicit files or contract references"));
            }
            other => panic!("expected hold outcome, got {other:?}"),
        }
    }

    #[test]
    fn build_planned_subtasks_sets_parent_project_and_contracts() {
        let parent_task_id = TaskId::new();
        let project_id = ProjectId::new();
        let project_path = Some(PathBuf::from("/tmp/example"));
        let records = build_planned_subtasks(
            parent_task_id,
            project_id,
            project_path.clone(),
            0,
            vec![PlanningSubtaskDraft {
                title: "Build shared types".into(),
                description: "Subtask body".into(),
                agent_hint: Some("backend".into()),
                files: vec!["src/types.ts".into()],
                contracts: vec!["RunConfig".into()],
                depends_on: vec![],
            }],
        );

        assert_eq!(records.len(), 1);
        assert_eq!(records[0].task.parent_id, Some(parent_task_id));
        assert_eq!(records[0].task.replan_count, 0);
        assert_eq!(records[0].task.project_path, project_path);
        assert_eq!(records[0].task.acceptance_criteria, vec!["RunConfig"]);
        assert_eq!(records[0].agent_hint.as_deref(), Some("backend"));
    }

    #[test]
    fn decide_planner_dispatch_waiting_blocks_without_hold() {
        let decision = decide_planner_dispatch(PlanningDependencyState::Waiting);
        assert!(matches!(
            decision,
            PlannerDispatchDecision::BlockWaiting { ref reason }
            if reason == "waiting for dependencies"
        ));
    }

    #[test]
    fn decide_planner_dispatch_failed_formats_hold_reason() {
        let decision = decide_planner_dispatch(PlanningDependencyState::Failed(vec![
            "task-a (arbiter_hold: failed prerequisite)".into(),
        ]));
        assert!(matches!(
            decision,
            PlannerDispatchDecision::BlockFailed { ref hold_reason, .. }
            if hold_reason.contains("dependency failed before dispatch")
        ));
    }
}
