use async_trait::async_trait;

/// Errors from embedding providers.
#[derive(Debug, thiserror::Error)]
pub enum EmbedError {
    #[error("API request failed: {0}")]
    RequestFailed(String),

    #[error("API unavailable after retries")]
    ApiUnavailable,

    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

/// Trait for embedding text into vectors.
#[async_trait]
pub trait EmbeddingProvider: Send + Sync {
    /// Embed document texts (for indexing).
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError>;
    /// Embed a query text (for searching). Default delegates to embed().
    async fn embed_query(&self, text: &str) -> Result<Vec<f32>, EmbedError> {
        let vecs = self.embed(&[text.to_string()]).await?;
        vecs.into_iter().next().ok_or_else(|| EmbedError::InvalidResponse("empty result".into()))
    }
    fn dimensions(&self) -> usize;
    fn model_name(&self) -> &str;
}
