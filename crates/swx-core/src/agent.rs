use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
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
    Qa,
    // Delivery
    Merger,
    Resolver,
    // Evolution
    Reflection,
    SkillEvolver,
    ScaffoldEvolver,
    MemoryConsolidator,
    SolutionTree,
    LibraryCurator,
    // Internal (no actor, used for budget tracking only)
    Summarizer,
    // User-defined agents loaded from .swx/agents/*.md
    Custom(String),
}

impl Serialize for AgentId {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let s = match self {
            AgentId::Conductor => "conductor".to_string(),
            AgentId::Spec => "spec".to_string(),
            AgentId::Architect => "architect".to_string(),
            AgentId::Planner => "planner".to_string(),
            AgentId::Frontend => "frontend".to_string(),
            AgentId::Backend => "backend".to_string(),
            AgentId::Api => "api".to_string(),
            AgentId::Data => "data".to_string(),
            AgentId::Infra => "infra".to_string(),
            AgentId::Integrator => "integrator".to_string(),
            AgentId::Refactor => "refactor".to_string(),
            AgentId::Debug => "debug".to_string(),
            AgentId::Migrate => "migrate".to_string(),
            AgentId::A11y => "a11y".to_string(),
            AgentId::I18n => "i18n".to_string(),
            AgentId::Tester => "tester".to_string(),
            AgentId::Reviewer => "reviewer".to_string(),
            AgentId::Security => "security".to_string(),
            AgentId::Perf => "perf".to_string(),
            AgentId::Docs => "docs".to_string(),
            AgentId::Qa => "qa".to_string(),
            AgentId::Merger => "merger".to_string(),
            AgentId::Resolver => "resolver".to_string(),
            AgentId::Reflection => "reflection".to_string(),
            AgentId::SkillEvolver => "skill_evolver".to_string(),
            AgentId::ScaffoldEvolver => "scaffold_evolver".to_string(),
            AgentId::MemoryConsolidator => "memory_consolidator".to_string(),
            AgentId::SolutionTree => "solution_tree".to_string(),
            AgentId::LibraryCurator => "library_curator".to_string(),
            AgentId::Summarizer => "summarizer".to_string(),
            AgentId::Custom(name) => format!("custom:{}", name),
        };
        serializer.serialize_str(&s)
    }
}

impl<'de> Deserialize<'de> for AgentId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = String::deserialize(deserializer)?;
        s.parse::<AgentId>().map_err(serde::de::Error::custom)
    }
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
            AgentId::Qa => "qa",
            AgentId::Merger => "merger",
            AgentId::Resolver => "resolver",
            AgentId::Reflection => "reflection",
            AgentId::SkillEvolver => "skill_evolver",
            AgentId::ScaffoldEvolver => "scaffold_evolver",
            AgentId::MemoryConsolidator => "memory_consolidator",
            AgentId::SolutionTree => "solution_tree",
            AgentId::LibraryCurator => "library_curator",
            AgentId::Summarizer => "summarizer",
            AgentId::Custom(name) => return write!(f, "@custom:{}", name),
        };
        write!(f, "@{}", name)
    }
}

impl std::str::FromStr for AgentId {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        // Strip optional @ prefix
        let name = s.strip_prefix('@').unwrap_or(s);

        // Check for custom: prefix
        if let Some(custom_name) = name.strip_prefix("custom:") {
            if custom_name.is_empty() {
                return Err("custom agent name cannot be empty".to_string());
            }
            return Ok(AgentId::Custom(custom_name.to_string()));
        }

        match name.to_lowercase().as_str() {
            "conductor" => Ok(AgentId::Conductor),
            "spec" => Ok(AgentId::Spec),
            "architect" => Ok(AgentId::Architect),
            "planner" => Ok(AgentId::Planner),
            "frontend" => Ok(AgentId::Frontend),
            "backend" => Ok(AgentId::Backend),
            "api" => Ok(AgentId::Api),
            "data" => Ok(AgentId::Data),
            "infra" => Ok(AgentId::Infra),
            "integrator" => Ok(AgentId::Integrator),
            "refactor" => Ok(AgentId::Refactor),
            "debug" => Ok(AgentId::Debug),
            "migrate" => Ok(AgentId::Migrate),
            "a11y" => Ok(AgentId::A11y),
            "i18n" => Ok(AgentId::I18n),
            "tester" => Ok(AgentId::Tester),
            "reviewer" => Ok(AgentId::Reviewer),
            "security" => Ok(AgentId::Security),
            "perf" => Ok(AgentId::Perf),
            "docs" => Ok(AgentId::Docs),
            "qa" => Ok(AgentId::Qa),
            "merger" => Ok(AgentId::Merger),
            "resolver" => Ok(AgentId::Resolver),
            "reflection" => Ok(AgentId::Reflection),
            "skill_evolver" => Ok(AgentId::SkillEvolver),
            "scaffold_evolver" => Ok(AgentId::ScaffoldEvolver),
            "memory_consolidator" => Ok(AgentId::MemoryConsolidator),
            "solution_tree" => Ok(AgentId::SolutionTree),
            "library_curator" => Ok(AgentId::LibraryCurator),
            "summarizer" => Ok(AgentId::Summarizer),
            _ => Err(format!("unknown agent: {}", name)),
        }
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
            Self::Frontend
            | Self::Backend
            | Self::Api
            | Self::Data
            | Self::Infra
            | Self::Integrator => AgentPool::Execution,
            Self::Refactor | Self::Debug | Self::Migrate | Self::A11y | Self::I18n => {
                AgentPool::Specialist
            }
            Self::Tester | Self::Reviewer | Self::Security | Self::Perf | Self::Docs | Self::Qa => {
                AgentPool::Assurance
            }
            Self::Merger | Self::Resolver => AgentPool::Delivery,
            Self::Reflection
            | Self::SkillEvolver
            | Self::ScaffoldEvolver
            | Self::MemoryConsolidator
            | Self::SolutionTree
            | Self::LibraryCurator
            | Self::Summarizer => AgentPool::Evolve,
            // Custom agents default to Execution pool; callers can override via
            // CustomAgentConfig.pool after loading the frontmatter.
            Self::Custom(_) => AgentPool::Execution,
        }
    }

    /// Returns the pool for custom agents with an explicit override.
    /// For built-in agents this returns the same as `pool()`.
    pub fn pool_or(&self, override_pool: Option<AgentPool>) -> AgentPool {
        if let Some(p) = override_pool {
            if matches!(self, Self::Custom(_)) {
                return p;
            }
        }
        self.pool()
    }

    /// Returns true if this is a user-defined custom agent.
    pub fn is_custom(&self) -> bool {
        matches!(self, Self::Custom(_))
    }

    /// Returns the custom agent name (without prefix), or None for built-in agents.
    pub fn custom_name(&self) -> Option<&str> {
        match self {
            Self::Custom(name) => Some(name),
            _ => None,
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

    #[test]
    fn agent_id_from_str() {
        assert_eq!("backend".parse::<AgentId>().unwrap(), AgentId::Backend);
        assert_eq!("@frontend".parse::<AgentId>().unwrap(), AgentId::Frontend);
        assert_eq!("Backend".parse::<AgentId>().unwrap(), AgentId::Backend);
        assert_eq!(
            "skill_evolver".parse::<AgentId>().unwrap(),
            AgentId::SkillEvolver
        );
        assert!("nonexistent".parse::<AgentId>().is_err());
    }

    #[test]
    fn custom_agent_id() {
        let id = AgentId::Custom("shader-author".to_string());
        assert_eq!(id.to_string(), "@custom:shader-author");
        assert_eq!(id.pool(), AgentPool::Execution);
        assert!(id.is_custom());
        assert_eq!(id.custom_name(), Some("shader-author"));

        // Serde roundtrip
        let json = serde_json::to_string(&id).unwrap();
        assert_eq!(json, "\"custom:shader-author\"");
        let parsed: AgentId = serde_json::from_str(&json).unwrap();
        assert_eq!(id, parsed);
    }

    #[test]
    fn custom_agent_from_str() {
        let id: AgentId = "custom:shader-author".parse().unwrap();
        assert_eq!(id, AgentId::Custom("shader-author".to_string()));
        let id2: AgentId = "@custom:shader-author".parse().unwrap();
        assert_eq!(id2, AgentId::Custom("shader-author".to_string()));
        assert!("custom:".parse::<AgentId>().is_err());
    }

    #[test]
    fn custom_agent_pool_override() {
        let id = AgentId::Custom("my-reviewer".to_string());
        assert_eq!(id.pool(), AgentPool::Execution); // default
        assert_eq!(id.pool_or(Some(AgentPool::Assurance)), AgentPool::Assurance);
        // Built-in agent ignores override
        assert_eq!(
            AgentId::Backend.pool_or(Some(AgentPool::Assurance)),
            AgentPool::Execution
        );
    }
}
