use std::collections::HashSet;

use swx_core::agent::{AgentId, AgentPool};
use swx_core::message::{Feedback, Severity};
use swx_core::task::Task;

pub fn docs_review_relevant(task: &Task) -> bool {
    let desc = task.description.to_lowercase();
    if ["doc", "readme", "comment", "documentation"]
        .iter()
        .any(|needle| desc.contains(needle))
    {
        return true;
    }
    task.outputs.iter().any(|artifact| {
        let path = artifact.path.display().to_string().to_lowercase();
        path.ends_with(".md")
            || path.contains("/docs/")
            || path.contains("readme")
            || path.contains("changelog")
    })
}

pub fn perf_review_relevant(task: &Task) -> bool {
    let desc = task.description.to_lowercase();
    if [
        "performance",
        "optimiz",
        "latency",
        "throughput",
        "fps",
        "frame time",
        "render loop",
        "hot path",
        "query performance",
    ]
    .iter()
    .any(|needle| desc.contains(needle))
    {
        return true;
    }
    task.outputs.iter().any(|artifact| {
        let path = artifact.path.display().to_string().to_lowercase();
        path.contains("perf")
            || path.contains("benchmark")
            || path.contains("/renderer/")
            || path.contains("/physics/")
    })
}

pub fn assurance_agents_for_task(
    registered_agents: &HashSet<AgentId>,
    task: &Task,
) -> HashSet<AgentId> {
    let mut agents: HashSet<AgentId> = registered_agents
        .iter()
        .filter(|id| id.pool() == AgentPool::Assurance)
        .filter(|id| task.parent_id.is_none() || **id != AgentId::Qa)
        .cloned()
        .collect();

    if task.parent_id.is_some() {
        if !docs_review_relevant(task) {
            agents.remove(&AgentId::Docs);
        }
        if !perf_review_relevant(task) {
            agents.remove(&AgentId::Perf);
        }
    }

    agents
}

pub struct AssuranceDispatchPlan {
    pub pending: HashSet<AgentId>,
    pub budget: u64,
}

/// Tracks which assurance agents have pending reviews for a task.
pub struct AssuranceState {
    pub pending: HashSet<AgentId>,
    pub collected_feedback: Vec<(AgentId, Feedback)>,
}

pub fn new_assurance_state(pending: HashSet<AgentId>) -> AssuranceState {
    AssuranceState {
        pending,
        collected_feedback: Vec::new(),
    }
}

pub fn mark_assurance_approved(state: &mut AssuranceState, agent_id: &AgentId) -> bool {
    state.pending.remove(agent_id);
    state.pending.is_empty()
}

pub fn remove_pending_assurance_agent(state: &mut AssuranceState, agent_id: &AgentId) {
    state.pending.remove(agent_id);
}

pub fn assurance_dispatch_plan(
    agents: &HashSet<AgentId>,
    default_task_budget: u64,
) -> AssuranceDispatchPlan {
    AssuranceDispatchPlan {
        pending: agents.clone(),
        budget: default_task_budget * agents.len() as u64,
    }
}

#[derive(Debug, Clone)]
pub struct BundledAssuranceFeedback {
    pub severity: Severity,
    pub description: String,
    pub feedback: Feedback,
}

pub enum AssuranceRoundOutcome {
    AllApproved,
    ForceAmend(BundledAssuranceFeedback),
    SendToResolver(BundledAssuranceFeedback),
}

pub enum Gate5Decision {
    Hold { reason: String, detail: String },
    Approve { detail: String },
}

pub fn gate5_decision(passed: bool, output: &str) -> Gate5Decision {
    if passed {
        Gate5Decision::Approve {
            detail: "gate 5 passed, all assurance agents approved".into(),
        }
    } else {
        Gate5Decision::Hold {
            reason: format!("gate 5 failed: {}", output),
            detail: format!("gate 5: {}", output),
        }
    }
}

pub fn assurance_parse_error_reason(agent_id: &AgentId) -> String {
    format!("{:?} review parse error", agent_id)
}

pub fn bundle_assurance_round(
    scope_context: &str,
    feedback_items: &[(AgentId, Feedback)],
) -> AssuranceRoundOutcome {
    if feedback_items.is_empty() {
        return AssuranceRoundOutcome::AllApproved;
    }

    let max_severity = feedback_items
        .iter()
        .map(|(_, fb)| severity_rank(&fb.severity))
        .max()
        .unwrap_or(1);
    let severity = match max_severity {
        4 => Severity::Blocker,
        3 => Severity::Major,
        2 => Severity::Minor,
        _ => Severity::Suggestion,
    };

    let combined_description = feedback_items
        .iter()
        .map(|(agent, fb)| format!("[{}] ({:?}) {}", agent, fb.severity, fb.description))
        .collect::<Vec<_>>()
        .join("\n\n---\n\n");

    let bundled_description = format!("{scope_context}\n\nFeedback:\n{combined_description}");
    let bundled_feedback = BundledAssuranceFeedback {
        severity: severity.clone(),
        description: bundled_description.clone(),
        feedback: Feedback {
            severity: severity.clone(),
            location: feedback_items[0].1.location.clone(),
            description: bundled_description,
            evidence: String::new(),
            recommendation: "Address all issues listed above.".to_string(),
        },
    };

    if matches!(severity, Severity::Blocker) {
        AssuranceRoundOutcome::ForceAmend(bundled_feedback)
    } else {
        AssuranceRoundOutcome::SendToResolver(bundled_feedback)
    }
}

fn severity_rank(severity: &Severity) -> u8 {
    match severity {
        Severity::Blocker => 4,
        Severity::Major => 3,
        Severity::Minor => 2,
        Severity::Suggestion => 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::agent::AgentId;
    use swx_core::artifact::{Artifact, ArtifactAction, CodeLocation, Sha256};
    use swx_core::id::ProjectId;

    #[test]
    fn docs_review_relevant_matches_docs_work() {
        let mut task = Task::new(
            "Update runtime docs".into(),
            "Refresh the README and API documentation".into(),
            ProjectId::new(),
        );
        task.outputs.push(Artifact {
            path: "docs/guide.md".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("docs".into()),
            description: String::new(),
        });

        assert!(docs_review_relevant(&task));
    }

    #[test]
    fn perf_review_relevant_matches_runtime_hot_paths() {
        let mut task = Task::new(
            "Optimize renderer".into(),
            "Improve frame time in the render loop".into(),
            ProjectId::new(),
        );
        task.outputs.push(Artifact {
            path: "src/renderer/frame.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("perf".into()),
            description: String::new(),
        });

        assert!(perf_review_relevant(&task));
    }

    #[test]
    fn subtask_assurance_excludes_qa_and_irrelevant_agents() {
        let registered: HashSet<AgentId> = [
            AgentId::Reviewer,
            AgentId::Tester,
            AgentId::Security,
            AgentId::Perf,
            AgentId::Docs,
            AgentId::Qa,
        ]
        .into_iter()
        .collect();

        let mut task = Task::new(
            "Scaffold runtime state".into(),
            "Create core game state types".into(),
            ProjectId::new(),
        );
        task.parent_id = Some(swx_core::id::TaskId::new());

        let agents = assurance_agents_for_task(&registered, &task);
        assert!(!agents.contains(&AgentId::Qa));
        assert!(!agents.contains(&AgentId::Docs));
        assert!(!agents.contains(&AgentId::Perf));
        assert!(agents.contains(&AgentId::Reviewer));
        assert!(agents.contains(&AgentId::Tester));
        assert!(agents.contains(&AgentId::Security));
    }

    #[test]
    fn bundle_assurance_round_forces_amend_on_blocker() {
        let feedback = [(
            AgentId::Reviewer,
            Feedback {
                severity: Severity::Blocker,
                location: CodeLocation {
                    file: "src/main.ts".into(),
                    line: Some(10),
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "build is broken".into(),
                evidence: String::new(),
                recommendation: "fix it".into(),
            },
        )];

        match bundle_assurance_round("scope", &feedback) {
            AssuranceRoundOutcome::ForceAmend(bundled) => {
                assert!(bundled.description.contains("build is broken"));
                assert!(matches!(bundled.severity, Severity::Blocker));
            }
            _ => panic!("expected blocker feedback to force amend"),
        }
    }

    #[test]
    fn bundle_assurance_round_routes_minor_feedback_to_resolver() {
        let feedback = [(
            AgentId::Docs,
            Feedback {
                severity: Severity::Minor,
                location: CodeLocation {
                    file: "README.md".into(),
                    line: None,
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "doc drift".into(),
                evidence: String::new(),
                recommendation: "update docs".into(),
            },
        )];

        match bundle_assurance_round("scope", &feedback) {
            AssuranceRoundOutcome::SendToResolver(bundled) => {
                assert!(bundled.description.contains("doc drift"));
                assert!(matches!(bundled.severity, Severity::Minor));
            }
            _ => panic!("expected non-blocker feedback to go to resolver"),
        }
    }

    #[test]
    fn assurance_dispatch_plan_scales_budget_by_agent_count() {
        let agents: HashSet<AgentId> = [AgentId::Reviewer, AgentId::Tester].into_iter().collect();
        let plan = assurance_dispatch_plan(&agents, 500);
        assert_eq!(plan.pending, agents);
        assert_eq!(plan.budget, 1000);
    }

    #[test]
    fn mark_assurance_approved_reports_when_round_is_complete() {
        let mut state =
            new_assurance_state([AgentId::Reviewer, AgentId::Tester].into_iter().collect());
        assert!(!mark_assurance_approved(&mut state, &AgentId::Reviewer));
        assert!(mark_assurance_approved(&mut state, &AgentId::Tester));
    }

    #[test]
    fn gate5_decision_formats_hold_and_approve_details() {
        match gate5_decision(false, "missing gate 3") {
            Gate5Decision::Hold { reason, detail } => {
                assert!(reason.contains("gate 5 failed"));
                assert!(detail.contains("missing gate 3"));
            }
            _ => panic!("expected hold"),
        }

        match gate5_decision(true, "ok") {
            Gate5Decision::Approve { detail } => {
                assert!(detail.contains("gate 5 passed"));
            }
            _ => panic!("expected approve"),
        }
    }
}
