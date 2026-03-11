use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentId {
    // Orchestration
    Conductor,
    // Planning
    Spec,
    Architect,
    Planner,
    // Execution
    Frontend,
    Backend,
    Api,
    Data,
    Infra,
    Integrator,
    // Specialist (on-demand)
    Refactor,
    Debug,
    Migrate,
    A11y,
    I18n,
    // Assurance
    Tester,
    Reviewer,
    Security,
    Perf,
    Docs,
    // Delivery
    Merger,
    Resolver,
    // Evolution
    Reflection,
    SkillEvolver,
    ScaffoldEvolver,
    MemoryConsolidator,
    SolutionTree,
}

impl fmt::Display for AgentId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            AgentId::Conductor => "conductor",
            AgentId::Spec => "spec",
            AgentId::Architect => "architect",
            AgentId::Planner => "planner",
            AgentId::Frontend => "frontend",
            AgentId::Backend => "backend",
            AgentId::Api => "api",
            AgentId::Data => "data",
            AgentId::Infra => "infra",
            AgentId::Integrator => "integrator",
            AgentId::Refactor => "refactor",
            AgentId::Debug => "debug",
            AgentId::Migrate => "migrate",
            AgentId::A11y => "a11y",
            AgentId::I18n => "i18n",
            AgentId::Tester => "tester",
            AgentId::Reviewer => "reviewer",
            AgentId::Security => "security",
            AgentId::Perf => "perf",
            AgentId::Docs => "docs",
            AgentId::Merger => "merger",
            AgentId::Resolver => "resolver",
            AgentId::Reflection => "reflection",
            AgentId::SkillEvolver => "skill_evolver",
            AgentId::ScaffoldEvolver => "scaffold_evolver",
            AgentId::MemoryConsolidator => "memory_consolidator",
            AgentId::SolutionTree => "solution_tree",
        };
        write!(f, "@{}", name)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentState {
    Idle,
    Activated,
    Executing,
    Handoff,
    Crashed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentPool {
    Orchestration,
    Planning,
    Execution,
    Specialist,
    Assurance,
    Delivery,
    Evolve,
}

impl AgentId {
    pub fn pool(&self) -> AgentPool {
        match self {
            Self::Conductor => AgentPool::Orchestration,
            Self::Spec | Self::Architect | Self::Planner => AgentPool::Planning,
            Self::Frontend | Self::Backend | Self::Api
            | Self::Data | Self::Infra | Self::Integrator => AgentPool::Execution,
            Self::Refactor | Self::Debug | Self::Migrate
            | Self::A11y | Self::I18n => AgentPool::Specialist,
            Self::Tester | Self::Reviewer | Self::Security
            | Self::Perf | Self::Docs => AgentPool::Assurance,
            Self::Merger | Self::Resolver => AgentPool::Delivery,
            Self::Reflection | Self::SkillEvolver
            | Self::ScaffoldEvolver | Self::MemoryConsolidator
            | Self::SolutionTree => AgentPool::Evolve,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_id_display() {
        assert_eq!(AgentId::Backend.to_string(), "@backend");
        assert_eq!(AgentId::SkillEvolver.to_string(), "@skill_evolver");
    }

    #[test]
    fn agent_id_serde_roundtrip() {
        let id = AgentId::Frontend;
        let json = serde_json::to_string(&id).unwrap();
        assert_eq!(json, "\"frontend\"");
        let parsed: AgentId = serde_json::from_str(&json).unwrap();
        assert_eq!(id, parsed);
    }

    #[test]
    fn agent_pool_mapping() {
        assert_eq!(AgentId::Conductor.pool(), AgentPool::Orchestration);
        assert_eq!(AgentId::Frontend.pool(), AgentPool::Execution);
        assert_eq!(AgentId::Tester.pool(), AgentPool::Assurance);
        assert_eq!(AgentId::Merger.pool(), AgentPool::Delivery);
        assert_eq!(AgentId::Reflection.pool(), AgentPool::Evolve);
        assert_eq!(AgentId::Refactor.pool(), AgentPool::Specialist);
    }
}
