use std::sync::Arc;

use swx_index::embed::EmbeddingProvider;

use crate::{EpisodicMemory, MemoryError};
use crate::semantic::SemanticPattern;

pub struct Consolidator {
    embedder: Arc<dyn EmbeddingProvider>,
}

impl Consolidator {
    pub fn new(embedder: Arc<dyn EmbeddingProvider>) -> Self {
        Self { embedder }
    }

    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider> {
        &self.embedder
    }

    pub async fn consolidate(&self, _episodes: &[EpisodicMemory]) -> Result<Vec<SemanticPattern>, MemoryError> {
        Ok(Vec::new())
    }
}
