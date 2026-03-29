use serde::{Deserialize, Serialize};
use swx_core::agent::AgentId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SandboxProfile {
    ReadOnly,
    Standard,
    Network,
    EvolveSkill,
    EvolveScaffold,
}

impl SandboxProfile {
    pub fn for_agent(agent: &AgentId) -> Self {
        match agent {
            AgentId::Reviewer | AgentId::Security | AgentId::Perf => Self::ReadOnly,
            AgentId::Integrator => Self::Network,
            AgentId::SkillEvolver => Self::EvolveSkill,
            AgentId::ScaffoldEvolver => Self::EvolveScaffold,
            _ => Self::Standard,
        }
    }

    pub fn can_write(&self) -> bool {
        !matches!(self, Self::ReadOnly)
    }

    pub fn has_network(&self) -> bool {
        matches!(self, Self::Network)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reviewer_is_readonly() {
        assert_eq!(
            SandboxProfile::for_agent(&AgentId::Reviewer),
            SandboxProfile::ReadOnly
        );
    }

    #[test]
    fn backend_is_standard() {
        assert_eq!(
            SandboxProfile::for_agent(&AgentId::Backend),
            SandboxProfile::Standard
        );
    }

    #[test]
    fn integrator_has_network() {
        let profile = SandboxProfile::for_agent(&AgentId::Integrator);
        assert!(profile.has_network());
    }
}
