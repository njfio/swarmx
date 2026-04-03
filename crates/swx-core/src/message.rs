use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::agent::AgentId;
use crate::artifact::{Artifact, CodeLocation};
use crate::id::{MessageId, TaskId};
use crate::task::Priority;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: MessageId,
    pub timestamp: DateTime<Utc>,
    pub from: AgentId,
    pub to: AgentId,
    pub kind: MessageKind,
    pub task_ref: TaskId,
    pub priority: Priority,
    pub persisted: bool,
    pub payload: MessagePayload,
}

impl Message {
    pub fn new(
        from: AgentId,
        to: AgentId,
        kind: MessageKind,
        task_ref: TaskId,
        payload: MessagePayload,
    ) -> Self {
        Self {
            id: MessageId::new(),
            timestamp: Utc::now(),
            from,
            to,
            kind,
            task_ref,
            priority: Priority::Normal,
            persisted: true,
            payload,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MessageKind {
    TaskAssign,
    Handoff,
    Feedback,
    Query,
    QueryResponse,
    Escalation,
    Status,
    ToolRequest,
    ArbiterCommand,
    ReviewRequest,
    ReflectionRequest,
    ReflectionComplete,
    SkillEvolveRequest,
    SkillEvolveComplete,
    ScaffoldEvolveRequest,
    ScaffoldEvolveComplete,
    ConsolidateRequest,
    ConsolidateComplete,
    TreeSearchRequest,
    TreeSearchComplete,
    BranchComplete,
    MergeRequest,
    SkillInvokeRequest,
    SkillInvokeComplete,
    PostMergeVerifyRequest,
    PostMergeVerifyComplete,
    EvolutionApprove,
    EvolutionReject,
    EvolutionRollback,
    EvolutionApplyResult,
    LibraryCurateRequest,
    LibraryCurateComplete,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ReviewMode {
    #[default]
    SubtaskScoped,
    FinalIntegration,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum MessagePayload {
    TaskAssign {
        description: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        worktree_path: Option<std::path::PathBuf>,
    },
    Handoff(Handoff),
    Feedback(Feedback),
    Query {
        question: String,
    },
    QueryResponse {
        question: String,
        answer: String,
        /// The agent that answered the query.
        responder: AgentId,
    },
    Escalation {
        reason: String,
        context: String,
    },
    Status {
        state: String,
        detail: Option<String>,
    },
    ArbiterCommand(ArbiterCommand),
    ReviewRequest {
        description: String,
        handoff_summary: String,
        #[serde(default)]
        acceptance_criteria: Option<String>,
        #[serde(default)]
        changed_files: Vec<String>,
        #[serde(default)]
        review_mode: ReviewMode,
        /// Path to the task's worktree so assurance agents can inspect actual code.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        worktree_path: Option<std::path::PathBuf>,
    },
    ReflectionRequest {
        task_description: String,
        agent_id: String,
        outcome: String,
        project_id: String,
        #[serde(default)]
        tools_used: Vec<String>,
        #[serde(default)]
        skills_invoked: Vec<String>,
        #[serde(default)]
        duration_ms: u64,
        #[serde(default)]
        tokens_used: u64,
        #[serde(default)]
        is_retry: bool,
    },
    ReflectionComplete {
        episode_id: String,
    },
    SkillEvolveRequest {
        trigger: String,
        project_id: String,
    },
    SkillEvolveComplete {
        #[serde(default)]
        evolutions_proposed: u32,
        #[serde(default)]
        evolutions_applied: u32,
    },
    ScaffoldEvolveRequest {
        trigger: String,
        project_id: String,
    },
    ScaffoldEvolveComplete {
        #[serde(default)]
        evolutions_proposed: u32,
        #[serde(default)]
        evolutions_applied: u32,
    },
    ConsolidateRequest {
        trigger: String,
        project_id: String,
    },
    ConsolidateComplete {
        #[serde(default)]
        patterns_created: u32,
        #[serde(default)]
        patterns_merged: u32,
        #[serde(default)]
        episodes_archived: u32,
    },
    TreeSearchRequest {
        task_description: String,
        trigger: String,
        project_id: String,
    },
    TreeSearchComplete {
        #[serde(default)]
        winner_node_id: Option<String>,
        #[serde(default)]
        branches_explored: u32,
        #[serde(default)]
        max_depth_reached: u32,
        #[serde(default)]
        winner_score: Option<f64>,
    },
    BranchComplete {
        node_id: String,
        #[serde(default)]
        passed: bool,
        #[serde(default)]
        score: f64,
        summary: String,
    },
    MergeRequest {
        branch: String,
        target: String,
        /// The project root (git repo) where the merge should run.
        /// Falls back to daemon CWD if None.
        #[serde(default)]
        repo_path: Option<std::path::PathBuf>,
    },
    SkillInvokeRequest {
        skill_id: String,
        trigger: String,
        #[serde(default)]
        changed_files: Vec<String>,
        #[serde(default)]
        worktree_path: Option<std::path::PathBuf>,
    },
    SkillInvokeComplete {
        skill_id: String,
        #[serde(default)]
        success: bool,
        output: String,
        #[serde(default)]
        script_outputs: Vec<String>,
    },
    PostMergeVerifyRequest {
        branch: String,
        merge_commit: String,
    },
    PostMergeVerifyComplete {
        #[serde(default)]
        passed: bool,
        output: String,
    },
    EvolutionApprove {
        evolution_id: String,
    },
    EvolutionReject {
        evolution_id: String,
        reason: String,
    },
    EvolutionRollback {
        evolution_id: String,
    },
    EvolutionApplyResult {
        evolution_id: String,
        #[serde(default)]
        success: bool,
        message: String,
    },
    LibraryCurateRequest {
        trigger: String,
        project_id: String,
    },
    LibraryCurateComplete {
        #[serde(default)]
        promoted: u32,
        #[serde(default)]
        adopted: u32,
        #[serde(default)]
        principles_created: u32,
        #[serde(default)]
        conflicts_resolved: u32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Handoff {
    pub summary: String,
    pub artifacts: Vec<Artifact>,
    pub limitations: Vec<String>,
    pub next_focus: Vec<String>,
    pub deviations: Vec<String>,
    /// Optional structured planning-contract manifest attached by planning agents.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub planning_manifest: Option<serde_json::Value>,
    /// Verification report from code-change-verification skill. Populated in Plan 2+.
    pub verification_report: Option<serde_json::Value>,
    /// Total tokens consumed by the agent run (input + output).
    #[serde(default)]
    pub tokens_used: u64,
    /// Tool names used during the agent run.
    #[serde(default)]
    pub tools_used: Vec<String>,
    /// Skill names activated during the agent run.
    #[serde(default)]
    pub skills_invoked: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Blocker,
    Major,
    Minor,
    Suggestion,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Feedback {
    pub severity: Severity,
    pub location: CodeLocation,
    pub description: String,
    pub evidence: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "command", rename_all = "snake_case")]
pub enum ArbiterCommand {
    Redirect { message: String },
    Pause,
    Resume,
    Veto { reason: String, revert: bool },
    LiftVeto,
    Approve,
    Reject { reason: String },
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::id::TaskId;

    #[test]
    fn message_serde_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "implement auth".into(),
                worktree_path: None,
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert_eq!(msg.from, parsed.from);
    }

    #[test]
    fn handoff_payload_serde() {
        let payload = MessagePayload::Handoff(Handoff {
            summary: "done".into(),
            artifacts: vec![],
            limitations: vec!["no tests yet".into()],
            next_focus: vec!["add tests".into()],
            deviations: vec![],
            planning_manifest: None,
            verification_report: None,
            tokens_used: 0,
            tools_used: vec![],
            skills_invoked: vec![],
        });
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"handoff\""));
    }

    #[test]
    fn arbiter_veto_serde() {
        let cmd = ArbiterCommand::Veto {
            reason: "breaks API".into(),
            revert: true,
        };
        let json = serde_json::to_string(&cmd).unwrap();
        assert!(json.contains("\"revert\":true"));
    }

    #[test]
    fn review_request_payload_serde() {
        let payload = MessagePayload::ReviewRequest {
            description: "Add auth".into(),
            handoff_summary: "Implemented JWT middleware".into(),
            acceptance_criteria: None,
            changed_files: vec!["src/auth.rs".into()],
            review_mode: ReviewMode::SubtaskScoped,
            worktree_path: None,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"review_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ReviewRequest {
            description,
            handoff_summary,
            changed_files,
            review_mode,
            ..
        } = parsed
        {
            assert_eq!(description, "Add auth");
            assert_eq!(handoff_summary, "Implemented JWT middleware");
            assert_eq!(changed_files, vec!["src/auth.rs"]);
            assert_eq!(review_mode, ReviewMode::SubtaskScoped);
        } else {
            panic!("expected ReviewRequest payload");
        }
    }

    #[test]
    fn task_assign_with_worktree_path() {
        use std::path::PathBuf;
        let payload = MessagePayload::TaskAssign {
            description: "build feature".into(),
            worktree_path: Some(PathBuf::from("/tmp/worktree-1")),
        };
        let json = serde_json::to_string(&payload).unwrap();
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::TaskAssign {
            description,
            worktree_path,
        } = parsed
        {
            assert_eq!(description, "build feature");
            assert_eq!(worktree_path, Some(PathBuf::from("/tmp/worktree-1")));
        } else {
            panic!("expected TaskAssign");
        }
    }

    #[test]
    fn task_assign_without_worktree_path() {
        // Backward compat: old messages without worktree_path should parse
        let json = r#"{"type":"task_assign","description":"do stuff"}"#;
        let parsed: MessagePayload = serde_json::from_str(json).unwrap();
        if let MessagePayload::TaskAssign { worktree_path, .. } = parsed {
            assert_eq!(worktree_path, None);
        } else {
            panic!("expected TaskAssign");
        }
    }

    #[test]
    fn reflection_request_payload_serde() {
        let payload = MessagePayload::ReflectionRequest {
            task_description: "Add auth middleware".into(),
            agent_id: "backend".into(),
            outcome: "pass".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["read_file".into(), "write_file".into()],
            skills_invoked: vec![],
            duration_ms: 5000,
            tokens_used: 1200,
            is_retry: false,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"reflection_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ReflectionRequest {
            task_description,
            is_retry,
            ..
        } = parsed
        {
            assert_eq!(task_description, "Add auth middleware");
            assert!(!is_retry);
        } else {
            panic!("expected ReflectionRequest payload");
        }
    }

    #[test]
    fn reflection_complete_payload_serde() {
        let payload = MessagePayload::ReflectionComplete {
            episode_id: "01ABCDEF".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"reflection_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ReflectionComplete { episode_id } = parsed {
            assert_eq!(episode_id, "01ABCDEF");
        } else {
            panic!("expected ReflectionComplete payload");
        }
    }

    #[test]
    fn reflection_request_message_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Reflection,
            MessageKind::ReflectionRequest,
            TaskId::new(),
            MessagePayload::ReflectionRequest {
                task_description: "test".into(),
                agent_id: "backend".into(),
                outcome: "fail:timeout:gate3".into(),
                project_id: "proj-1".into(),
                tools_used: vec![],
                skills_invoked: vec![],
                duration_ms: 0,
                tokens_used: 0,
                is_retry: true,
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert!(matches!(parsed.kind, MessageKind::ReflectionRequest));
    }

    #[test]
    fn skill_evolve_request_payload_serde() {
        let payload = MessagePayload::SkillEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"skill_evolve_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::SkillEvolveRequest {
            trigger,
            project_id,
        } = parsed
        {
            assert_eq!(trigger, "periodic");
            assert_eq!(project_id, "proj-1");
        } else {
            panic!("expected SkillEvolveRequest payload");
        }
    }

    #[test]
    fn skill_evolve_complete_payload_serde() {
        let payload = MessagePayload::SkillEvolveComplete {
            evolutions_proposed: 3,
            evolutions_applied: 1,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"skill_evolve_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::SkillEvolveComplete {
            evolutions_proposed,
            evolutions_applied,
        } = parsed
        {
            assert_eq!(evolutions_proposed, 3);
            assert_eq!(evolutions_applied, 1);
        } else {
            panic!("expected SkillEvolveComplete payload");
        }
    }

    #[test]
    fn skill_evolve_request_message_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SkillEvolver,
            MessageKind::SkillEvolveRequest,
            TaskId::new(),
            MessagePayload::SkillEvolveRequest {
                trigger: "pattern_detected".into(),
                project_id: "proj-2".into(),
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert!(matches!(parsed.kind, MessageKind::SkillEvolveRequest));
    }

    #[test]
    fn scaffold_evolve_request_payload_serde() {
        let payload = MessagePayload::ScaffoldEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"scaffold_evolve_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ScaffoldEvolveRequest {
            trigger,
            project_id,
        } = parsed
        {
            assert_eq!(trigger, "periodic");
            assert_eq!(project_id, "proj-1");
        } else {
            panic!("expected ScaffoldEvolveRequest payload");
        }
    }

    #[test]
    fn scaffold_evolve_complete_payload_serde() {
        let payload = MessagePayload::ScaffoldEvolveComplete {
            evolutions_proposed: 3,
            evolutions_applied: 1,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"scaffold_evolve_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ScaffoldEvolveComplete {
            evolutions_proposed,
            evolutions_applied,
        } = parsed
        {
            assert_eq!(evolutions_proposed, 3);
            assert_eq!(evolutions_applied, 1);
        } else {
            panic!("expected ScaffoldEvolveComplete payload");
        }
    }

    #[test]
    fn scaffold_evolve_request_message_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::ScaffoldEvolver,
            MessageKind::ScaffoldEvolveRequest,
            TaskId::new(),
            MessagePayload::ScaffoldEvolveRequest {
                trigger: "pattern_detected".into(),
                project_id: "proj-2".into(),
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert!(matches!(parsed.kind, MessageKind::ScaffoldEvolveRequest));
    }

    #[test]
    fn consolidate_request_payload_serde() {
        let payload = MessagePayload::ConsolidateRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"consolidate_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ConsolidateRequest {
            trigger,
            project_id,
        } = parsed
        {
            assert_eq!(trigger, "periodic");
            assert_eq!(project_id, "proj-1");
        } else {
            panic!("expected ConsolidateRequest payload");
        }
    }

    #[test]
    fn consolidate_complete_payload_serde() {
        let payload = MessagePayload::ConsolidateComplete {
            patterns_created: 3,
            patterns_merged: 1,
            episodes_archived: 10,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"consolidate_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::ConsolidateComplete {
            patterns_created,
            patterns_merged,
            episodes_archived,
        } = parsed
        {
            assert_eq!(patterns_created, 3);
            assert_eq!(patterns_merged, 1);
            assert_eq!(episodes_archived, 10);
        } else {
            panic!("expected ConsolidateComplete payload");
        }
    }

    #[test]
    fn consolidate_request_message_roundtrip() {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::MemoryConsolidator,
            MessageKind::ConsolidateRequest,
            TaskId::new(),
            MessagePayload::ConsolidateRequest {
                trigger: "pattern_detected".into(),
                project_id: "proj-3".into(),
            },
        );
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: Message = serde_json::from_str(&json).unwrap();
        assert_eq!(msg.id, parsed.id);
        assert!(matches!(parsed.kind, MessageKind::ConsolidateRequest));
    }

    #[test]
    fn tree_search_request_payload_serde() {
        let payload = MessagePayload::TreeSearchRequest {
            task_description: "Implement auth".into(),
            trigger: "manual".into(),
            project_id: "proj-1".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"tree_search_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::TreeSearchRequest {
            task_description,
            trigger,
            project_id,
        } = parsed
        {
            assert_eq!(task_description, "Implement auth");
            assert_eq!(trigger, "manual");
            assert_eq!(project_id, "proj-1");
        } else {
            panic!("expected TreeSearchRequest payload");
        }
    }

    #[test]
    fn tree_search_complete_payload_serde() {
        let payload = MessagePayload::TreeSearchComplete {
            winner_node_id: Some("node-42".into()),
            branches_explored: 6,
            max_depth_reached: 3,
            winner_score: Some(0.95),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"tree_search_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::TreeSearchComplete {
            winner_node_id,
            branches_explored,
            max_depth_reached,
            winner_score,
        } = parsed
        {
            assert_eq!(winner_node_id, Some("node-42".into()));
            assert_eq!(branches_explored, 6);
            assert_eq!(max_depth_reached, 3);
            assert!((winner_score.unwrap() - 0.95).abs() < f64::EPSILON);
        } else {
            panic!("expected TreeSearchComplete payload");
        }
    }

    #[test]
    fn branch_complete_payload_serde() {
        let payload = MessagePayload::BranchComplete {
            node_id: "node-7".into(),
            passed: true,
            score: 0.88,
            summary: "All tests pass".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"branch_complete\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::BranchComplete {
            node_id,
            passed,
            score,
            summary,
        } = parsed
        {
            assert_eq!(node_id, "node-7");
            assert!(passed);
            assert!((score - 0.88).abs() < f64::EPSILON);
            assert_eq!(summary, "All tests pass");
        } else {
            panic!("expected BranchComplete payload");
        }
    }

    #[test]
    fn merge_request_payload_serde() {
        let payload = MessagePayload::MergeRequest {
            branch: "task/01JARXYZ-add-auth".into(),
            target: "develop".into(),
            repo_path: None,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"merge_request\""));
        let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
        if let MessagePayload::MergeRequest {
            branch,
            target,
            repo_path,
        } = parsed
        {
            assert_eq!(branch, "task/01JARXYZ-add-auth");
            assert_eq!(target, "develop");
            assert!(repo_path.is_none());
        } else {
            panic!("expected MergeRequest payload");
        }
    }

    #[test]
    fn test_library_curate_request_serde() {
        let payload = MessagePayload::LibraryCurateRequest {
            trigger: "periodic".into(),
            project_id: "proj-123".into(),
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"library_curate_request\""));
        assert!(json.contains("\"trigger\":\"periodic\""));
        let back: MessagePayload = serde_json::from_str(&json).unwrap();
        match back {
            MessagePayload::LibraryCurateRequest {
                trigger,
                project_id,
            } => {
                assert_eq!(trigger, "periodic");
                assert_eq!(project_id, "proj-123");
            }
            _ => panic!("wrong variant"),
        }
    }

    #[test]
    fn test_library_curate_complete_serde() {
        let payload = MessagePayload::LibraryCurateComplete {
            promoted: 2,
            adopted: 1,
            principles_created: 1,
            conflicts_resolved: 0,
        };
        let json = serde_json::to_string(&payload).unwrap();
        assert!(json.contains("\"type\":\"library_curate_complete\""));
        let back: MessagePayload = serde_json::from_str(&json).unwrap();
        match back {
            MessagePayload::LibraryCurateComplete {
                promoted,
                adopted,
                principles_created,
                conflicts_resolved,
            } => {
                assert_eq!(promoted, 2);
                assert_eq!(adopted, 1);
                assert_eq!(principles_created, 1);
                assert_eq!(conflicts_resolved, 0);
            }
            _ => panic!("wrong variant"),
        }
    }
}
