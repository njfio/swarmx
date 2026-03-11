use crate::{EpisodicMemory, MemoryError, SharedStore};

pub struct EpisodicStore {
    store: SharedStore,
}

impl EpisodicStore {
    pub fn new(store: SharedStore) -> Self {
        Self { store }
    }

    pub fn record(&self, _memory: &EpisodicMemory) -> Result<(), MemoryError> {
        todo!()
    }

    pub fn get(&self, _id: &str) -> Result<Option<EpisodicMemory>, MemoryError> {
        todo!()
    }

    pub fn recent(&self, _agent_id: &str, _project_id: &str, _limit: usize) -> Result<Vec<EpisodicMemory>, MemoryError> {
        Ok(Vec::new())
    }

    pub fn unconsolidated(&self) -> Result<Vec<EpisodicMemory>, MemoryError> {
        Ok(Vec::new())
    }

    pub fn mark_consolidated(&self, _ids: &[String]) -> Result<(), MemoryError> {
        Ok(())
    }

    pub fn count(&self) -> Result<usize, MemoryError> {
        Ok(0)
    }
}
