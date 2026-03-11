use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionKind {
    SkillEdit,
    PromptEdit,
    ToolAdd,
    WorkflowChange,
    SpecChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SafetyTier {
    AutoApply,
    ProposeTest,
    ArbiterApproval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EvolutionStatus {
    Proposed,
    Testing,
    Applied,
    RolledBack,
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Evolution {
    pub id: String,
    pub kind: EvolutionKind,
    pub target: String,
    pub diff: String,
    pub reason: String,
    pub source_episodes: Vec<String>,
    pub safety_tier: SafetyTier,
    pub status: EvolutionStatus,
    pub pre_score: f32,
    pub post_score: Option<f32>,
    pub created_at: DateTime<Utc>,
    pub applied_at: Option<DateTime<Utc>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evolution_kind_serde_roundtrip() {
        for kind in [
            EvolutionKind::SkillEdit,
            EvolutionKind::PromptEdit,
            EvolutionKind::ToolAdd,
            EvolutionKind::WorkflowChange,
            EvolutionKind::SpecChange,
        ] {
            let json = serde_json::to_string(&kind).unwrap();
            let parsed: EvolutionKind = serde_json::from_str(&json).unwrap();
            assert_eq!(kind, parsed);
        }
    }

    #[test]
    fn safety_tier_serde_roundtrip() {
        for tier in [
            SafetyTier::AutoApply,
            SafetyTier::ProposeTest,
            SafetyTier::ArbiterApproval,
        ] {
            let json = serde_json::to_string(&tier).unwrap();
            let parsed: SafetyTier = serde_json::from_str(&json).unwrap();
            assert_eq!(tier, parsed);
        }
    }

    #[test]
    fn evolution_status_serde_roundtrip() {
        for status in [
            EvolutionStatus::Proposed,
            EvolutionStatus::Testing,
            EvolutionStatus::Applied,
            EvolutionStatus::RolledBack,
            EvolutionStatus::Rejected,
        ] {
            let json = serde_json::to_string(&status).unwrap();
            let parsed: EvolutionStatus = serde_json::from_str(&json).unwrap();
            assert_eq!(status, parsed);
        }
    }

    #[test]
    fn evolution_full_serde_roundtrip() {
        let evo = Evolution {
            id: "evo-1".into(),
            kind: EvolutionKind::SkillEdit,
            target: "code-verify".into(),
            diff: "- old\n+ new".into(),
            reason: "fix flaky step".into(),
            source_episodes: vec!["ep-1".into(), "ep-2".into()],
            safety_tier: SafetyTier::AutoApply,
            status: EvolutionStatus::Applied,
            pre_score: 0.6,
            post_score: Some(0.9),
            created_at: Utc::now(),
            applied_at: Some(Utc::now()),
        };
        let json = serde_json::to_string(&evo).unwrap();
        let parsed: Evolution = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.id, "evo-1");
        assert_eq!(parsed.kind, EvolutionKind::SkillEdit);
        assert_eq!(parsed.safety_tier, SafetyTier::AutoApply);
        assert_eq!(parsed.status, EvolutionStatus::Applied);
        assert_eq!(parsed.source_episodes, vec!["ep-1", "ep-2"]);
        assert!((parsed.pre_score - 0.6).abs() < f32::EPSILON);
        assert!(parsed.post_score.is_some());
        assert!(parsed.applied_at.is_some());
    }

    #[test]
    fn evolution_without_optional_fields() {
        let evo = Evolution {
            id: "evo-2".into(),
            kind: EvolutionKind::PromptEdit,
            target: "docs-sync".into(),
            diff: "".into(),
            reason: "improve accuracy".into(),
            source_episodes: vec![],
            safety_tier: SafetyTier::ArbiterApproval,
            status: EvolutionStatus::Proposed,
            pre_score: 0.5,
            post_score: None,
            created_at: Utc::now(),
            applied_at: None,
        };
        let json = serde_json::to_string(&evo).unwrap();
        let parsed: Evolution = serde_json::from_str(&json).unwrap();
        assert!(parsed.post_score.is_none());
        assert!(parsed.applied_at.is_none());
    }
}
