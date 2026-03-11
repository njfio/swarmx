use std::sync::Arc;

use swx_core::agent::{AgentId, AgentState};
use swx_llm::gateway::LlmGateway;
use swx_memory::EpisodicStore;

use crate::gatekeeper::SharedStore;

pub struct ReflectionAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
}

impl ReflectionAgent {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
    ) -> Result<Self, swx_memory::MemoryError> {
        let episodic = EpisodicStore::new(store.clone())?;
        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            episodic,
        })
    }

    pub fn episodic(&self) -> &EpisodicStore {
        &self.episodic
    }
}
