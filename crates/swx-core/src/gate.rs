use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::str::FromStr;

use crate::id::TaskId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateId {
    Gate3Implementation,
    Gate5MergeReady,
    Gate6PostMerge,
}

impl GateId {
    pub fn as_str(&self) -> &'static str {
        match self {
            GateId::Gate3Implementation => "gate3_implementation",
            GateId::Gate5MergeReady => "gate5_merge_ready",
            GateId::Gate6PostMerge => "gate6_post_merge",
        }
    }
}

impl std::fmt::Display for GateId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.as_str())
    }
}

impl FromStr for GateId {
    type Err = &'static str;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "gate3_implementation" => Ok(GateId::Gate3Implementation),
            "gate5_merge_ready" => Ok(GateId::Gate5MergeReady),
            "gate6_post_merge" => Ok(GateId::Gate6PostMerge),
            _ => Err("unknown gate id"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateStatus {
    Passed,
    Failed,
    Skipped,
}

impl std::fmt::Display for GateStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            GateStatus::Passed => write!(f, "passed"),
            GateStatus::Failed => write!(f, "failed"),
            GateStatus::Skipped => write!(f, "skipped"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GateResult {
    pub id: String,
    pub gate: GateId,
    pub task_id: TaskId,
    pub status: GateStatus,
    pub output: String,
    pub checked_at: DateTime<Utc>,
}

impl GateResult {
    pub fn new(gate: GateId, task_id: TaskId, status: GateStatus, output: String) -> Self {
        Self {
            id: ulid::Ulid::new().to_string(),
            gate,
            task_id,
            status,
            output,
            checked_at: Utc::now(),
        }
    }

    pub fn passed(&self) -> bool {
        matches!(self.status, GateStatus::Passed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_result_new_and_passed() {
        let result = GateResult::new(
            GateId::Gate3Implementation,
            TaskId::new(),
            GateStatus::Passed,
            "all checks green".into(),
        );
        assert!(result.passed());
        assert_eq!(result.gate, GateId::Gate3Implementation);
    }

    #[test]
    fn gate_result_failed() {
        let result = GateResult::new(
            GateId::Gate3Implementation,
            TaskId::new(),
            GateStatus::Failed,
            "cargo test failed".into(),
        );
        assert!(!result.passed());
    }

    #[test]
    fn gate_id_display() {
        assert_eq!(
            GateId::Gate3Implementation.to_string(),
            "gate3_implementation"
        );
        assert_eq!(GateId::Gate5MergeReady.to_string(), "gate5_merge_ready");
        assert_eq!(GateId::Gate6PostMerge.to_string(), "gate6_post_merge");
    }

    #[test]
    fn gate_id_from_str() {
        assert_eq!(
            "gate3_implementation".parse::<GateId>().unwrap(),
            GateId::Gate3Implementation
        );
        assert_eq!(
            "gate5_merge_ready".parse::<GateId>().unwrap(),
            GateId::Gate5MergeReady
        );
        assert_eq!(
            "gate6_post_merge".parse::<GateId>().unwrap(),
            GateId::Gate6PostMerge
        );
        assert!("unknown".parse::<GateId>().is_err());
    }
}
