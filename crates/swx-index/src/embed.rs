use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::time::Duration;

use async_trait::async_trait;
use tracing::{debug, warn};

/// Errors from embedding providers.
#[derive(Debug, thiserror::Error)]
pub enum EmbedError {
    #[error("API request failed: {0}")]
    RequestFailed(String),

    #[error("API unavailable after retries: {0}")]
    ApiUnavailable(String),

    #[error("invalid response: {0}")]
    InvalidResponse(String),
}

/// Trait for embedding text into vectors.
#[async_trait]
pub trait EmbeddingProvider: Send + Sync {
    /// Embed document texts (for indexing). Returns one vector per input text.
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError>;

    /// Embed a query text (for searching). Uses query-optimized embedding when available.
    /// Default implementation delegates to `embed()`.
    async fn embed_query(&self, text: &str) -> Result<Vec<f32>, EmbedError> {
        let vecs = self.embed(&[text.to_string()]).await?;
        vecs.into_iter()
            .next()
            .ok_or_else(|| EmbedError::InvalidResponse("empty result".into()))
    }

    /// Dimensionality of the embedding vectors.
    fn dimensions(&self) -> usize;

    /// Model identifier string.
    fn model_name(&self) -> &str;
}

// ── MockProvider ─────────────────────────────────────────────

/// Deterministic mock embedding provider for testing.
pub struct MockProvider {
    dimensions: usize,
}

impl MockProvider {
    pub fn new(dimensions: usize) -> Self {
        Self { dimensions }
    }

    fn deterministic_vector(&self, text: &str) -> Vec<f32> {
        let mut hasher = DefaultHasher::new();
        text.hash(&mut hasher);
        let seed = hasher.finish();

        let mut rng_state = seed;
        let raw: Vec<f32> = (0..self.dimensions)
            .map(|_| {
                // Simple xorshift-style PRNG
                rng_state ^= rng_state << 13;
                rng_state ^= rng_state >> 7;
                rng_state ^= rng_state << 17;
                (rng_state as f32 / u64::MAX as f32) * 2.0 - 1.0
            })
            .collect();

        // Normalize to unit length.
        let norm: f32 = raw.iter().map(|x| x * x).sum::<f32>().sqrt();
        if norm > 0.0 {
            raw.into_iter().map(|x| x / norm).collect()
        } else {
            raw
        }
    }
}

#[async_trait]
impl EmbeddingProvider for MockProvider {
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError> {
        Ok(texts.iter().map(|t| self.deterministic_vector(t)).collect())
    }

    fn dimensions(&self) -> usize {
        self.dimensions
    }

    fn model_name(&self) -> &str {
        "mock"
    }
}

// ── VoyageProvider ───────────────────────────────────────────

const VOYAGE_API_URL: &str = "https://api.voyageai.com/v1/embeddings";
const VOYAGE_MODEL: &str = "voyage-code-3";
const VOYAGE_DIMENSIONS: usize = 1024;
const VOYAGE_MAX_BATCH: usize = 128;
const MAX_RETRIES: usize = 3;

/// Voyage Code 3 embedding provider.
pub struct VoyageProvider {
    api_key: String,
    client: reqwest::Client,
    batch_delay: Duration,
}

impl VoyageProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            api_key,
            client: reqwest::Client::new(),
            batch_delay: Duration::from_millis(100),
        }
    }

    pub fn with_batch_delay(mut self, delay: Duration) -> Self {
        self.batch_delay = delay;
        self
    }

    /// Embed a single batch (up to VOYAGE_MAX_BATCH texts).
    async fn embed_batch(
        &self,
        texts: &[String],
        input_type: &str,
    ) -> Result<Vec<Vec<f32>>, EmbedError> {
        let body = serde_json::json!({
            "model": VOYAGE_MODEL,
            "input": texts,
            "input_type": input_type,
        });

        let mut _last_err = None;
        for attempt in 0..MAX_RETRIES {
            if attempt > 0 {
                let delay = Duration::from_secs(1 << attempt);
                debug!("retrying Voyage API in {delay:?} (attempt {attempt})");
                tokio::time::sleep(delay).await;
            }

            match self
                .client
                .post(VOYAGE_API_URL)
                .bearer_auth(&self.api_key)
                .json(&body)
                .send()
                .await
            {
                Ok(resp) => {
                    if resp.status().is_success() {
                        let json: serde_json::Value = resp
                            .json()
                            .await
                            .map_err(|e| EmbedError::InvalidResponse(e.to_string()))?;

                        return self.parse_response(&json, texts.len());
                    }
                    let status = resp.status();
                    let text = resp.text().await.unwrap_or_default();
                    _last_err = Some(format!("HTTP {status}: {text}"));
                    warn!("Voyage API error (attempt {attempt}): HTTP {status}");
                }
                Err(e) => {
                    _last_err = Some(e.to_string());
                    warn!("Voyage API request failed (attempt {attempt}): {e}");
                }
            }
        }

        Err(EmbedError::ApiUnavailable(
            _last_err.unwrap_or_else(|| "unknown error".into()),
        ))
    }

    fn parse_response(
        &self,
        json: &serde_json::Value,
        expected_count: usize,
    ) -> Result<Vec<Vec<f32>>, EmbedError> {
        let data = json
            .get("data")
            .and_then(|d| d.as_array())
            .ok_or_else(|| EmbedError::InvalidResponse("missing 'data' array".to_string()))?;

        if data.len() != expected_count {
            return Err(EmbedError::InvalidResponse(format!(
                "expected {expected_count} embeddings, got {}",
                data.len()
            )));
        }

        let mut result: Vec<(usize, Vec<f32>)> = Vec::with_capacity(expected_count);
        for item in data {
            let index = item
                .get("index")
                .and_then(|i| i.as_u64())
                .ok_or_else(|| EmbedError::InvalidResponse("missing 'index'".to_string()))?
                as usize;
            let embedding = item
                .get("embedding")
                .and_then(|e| e.as_array())
                .ok_or_else(|| EmbedError::InvalidResponse("missing 'embedding'".to_string()))?
                .iter()
                .map(|v| v.as_f64().unwrap_or(0.0) as f32)
                .collect();
            result.push((index, embedding));
        }

        // Sort by index to match input order.
        result.sort_by_key(|(i, _)| *i);
        Ok(result.into_iter().map(|(_, v)| v).collect())
    }
}

#[async_trait]
impl EmbeddingProvider for VoyageProvider {
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError> {
        let mut all_vectors = Vec::with_capacity(texts.len());

        for (i, batch) in texts.chunks(VOYAGE_MAX_BATCH).enumerate() {
            if i > 0 {
                tokio::time::sleep(self.batch_delay).await;
            }
            let batch_texts: Vec<String> = batch.to_vec();
            let vectors = self.embed_batch(&batch_texts, "document").await?;
            all_vectors.extend(vectors);
        }

        Ok(all_vectors)
    }

    async fn embed_query(&self, text: &str) -> Result<Vec<f32>, EmbedError> {
        let vecs = self.embed_batch(&[text.to_string()], "query").await?;
        vecs.into_iter()
            .next()
            .ok_or_else(|| EmbedError::InvalidResponse("empty result".into()))
    }

    fn dimensions(&self) -> usize {
        VOYAGE_DIMENSIONS
    }

    fn model_name(&self) -> &str {
        VOYAGE_MODEL
    }
}

// ── OpenRouterEmbeddingProvider ─────────────────────────────

const OPENROUTER_EMBED_URL: &str = "https://openrouter.ai/api/v1/embeddings";
const OPENROUTER_EMBED_MODEL: &str = "perplexity/pplx-embed-v1-4b";
const OPENROUTER_EMBED_DIMENSIONS: usize = 2560; // pplx-embed-v1-4b actually outputs 2560 dims
const OPENROUTER_MAX_BATCH: usize = 128;

/// OpenRouter embedding provider using Perplexity's pplx-embed-v1-4b model.
pub struct OpenRouterEmbeddingProvider {
    api_key: String,
    client: reqwest::Client,
    batch_delay: Duration,
}

impl OpenRouterEmbeddingProvider {
    pub fn new(api_key: String) -> Self {
        Self {
            api_key,
            client: reqwest::Client::new(),
            batch_delay: Duration::from_millis(100),
        }
    }

    pub fn with_batch_delay(mut self, delay: Duration) -> Self {
        self.batch_delay = delay;
        self
    }

    /// Embed a single batch (up to OPENROUTER_MAX_BATCH texts).
    async fn embed_batch(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError> {
        let body = serde_json::json!({
            "model": OPENROUTER_EMBED_MODEL,
            "input": texts,
        });

        let mut _last_err = None;
        for attempt in 0..MAX_RETRIES {
            if attempt > 0 {
                let delay = Duration::from_secs(1 << attempt);
                debug!("retrying OpenRouter API in {delay:?} (attempt {attempt})");
                tokio::time::sleep(delay).await;
            }

            match self
                .client
                .post(OPENROUTER_EMBED_URL)
                .bearer_auth(&self.api_key)
                .json(&body)
                .send()
                .await
            {
                Ok(resp) => {
                    if resp.status().is_success() {
                        let json: serde_json::Value = resp
                            .json()
                            .await
                            .map_err(|e| EmbedError::InvalidResponse(e.to_string()))?;

                        return self.parse_response(&json, texts.len());
                    }
                    let status = resp.status();
                    let text = resp.text().await.unwrap_or_default();
                    _last_err = Some(format!("HTTP {status}: {text}"));
                    warn!("OpenRouter API error (attempt {attempt}): HTTP {status}");
                }
                Err(e) => {
                    _last_err = Some(e.to_string());
                    warn!("OpenRouter API request failed (attempt {attempt}): {e}");
                }
            }
        }

        Err(EmbedError::ApiUnavailable(
            _last_err.unwrap_or_else(|| "unknown error".into()),
        ))
    }

    fn parse_response(
        &self,
        json: &serde_json::Value,
        expected_count: usize,
    ) -> Result<Vec<Vec<f32>>, EmbedError> {
        let data = json
            .get("data")
            .and_then(|d| d.as_array())
            .ok_or_else(|| EmbedError::InvalidResponse("missing 'data' array".to_string()))?;

        if data.len() != expected_count {
            return Err(EmbedError::InvalidResponse(format!(
                "expected {expected_count} embeddings, got {}",
                data.len()
            )));
        }

        let mut result: Vec<(usize, Vec<f32>)> = Vec::with_capacity(expected_count);
        for item in data {
            let index = item
                .get("index")
                .and_then(|i| i.as_u64())
                .ok_or_else(|| EmbedError::InvalidResponse("missing 'index'".to_string()))?
                as usize;
            let embedding = item
                .get("embedding")
                .and_then(|e| e.as_array())
                .ok_or_else(|| EmbedError::InvalidResponse("missing 'embedding'".to_string()))?
                .iter()
                .map(|v| v.as_f64().unwrap_or(0.0) as f32)
                .collect();
            result.push((index, embedding));
        }

        // Sort by index to match input order.
        result.sort_by_key(|(i, _)| *i);
        Ok(result.into_iter().map(|(_, v)| v).collect())
    }
}

#[async_trait]
impl EmbeddingProvider for OpenRouterEmbeddingProvider {
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError> {
        let mut all_vectors = Vec::with_capacity(texts.len());

        for (i, batch) in texts.chunks(OPENROUTER_MAX_BATCH).enumerate() {
            if i > 0 {
                tokio::time::sleep(self.batch_delay).await;
            }
            let batch_texts: Vec<String> = batch.to_vec();
            let vectors = self.embed_batch(&batch_texts).await?;
            all_vectors.extend(vectors);
        }

        Ok(all_vectors)
    }

    fn dimensions(&self) -> usize {
        OPENROUTER_EMBED_DIMENSIONS
    }

    fn model_name(&self) -> &str {
        OPENROUTER_EMBED_MODEL
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_mock_provider_dimensions() {
        let provider = MockProvider::new(1024);
        assert_eq!(provider.dimensions(), 1024);
        assert_eq!(provider.model_name(), "mock");
    }

    #[tokio::test]
    async fn test_mock_provider_embed_returns_correct_count() {
        let provider = MockProvider::new(1024);
        let texts = vec!["hello world".to_string(), "foo bar".to_string()];
        let vectors = provider.embed(&texts).await.unwrap();
        assert_eq!(vectors.len(), 2);
        assert_eq!(vectors[0].len(), 1024);
        assert_eq!(vectors[1].len(), 1024);
    }

    #[tokio::test]
    async fn test_mock_provider_deterministic() {
        let provider = MockProvider::new(128);
        let texts = vec!["hello world".to_string()];
        let v1 = provider.embed(&texts).await.unwrap();
        let v2 = provider.embed(&texts).await.unwrap();
        assert_eq!(v1, v2, "same input should produce same vector");
    }

    #[tokio::test]
    async fn test_mock_provider_different_inputs() {
        let provider = MockProvider::new(128);
        let v1 = provider.embed(&["hello".to_string()]).await.unwrap();
        let v2 = provider.embed(&["world".to_string()]).await.unwrap();
        assert_ne!(
            v1[0], v2[0],
            "different inputs should produce different vectors"
        );
    }

    #[tokio::test]
    async fn test_mock_provider_unit_length() {
        let provider = MockProvider::new(128);
        let vectors = provider.embed(&["test".to_string()]).await.unwrap();
        let norm: f32 = vectors[0].iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!(
            (norm - 1.0).abs() < 0.01,
            "vector should be unit length, got norm={norm}"
        );
    }

    #[test]
    fn test_voyage_provider_construction() {
        let provider = VoyageProvider::new("test-key".to_string());
        assert_eq!(provider.dimensions(), 1024);
        assert_eq!(provider.model_name(), "voyage-code-3");
    }

    #[test]
    fn test_openrouter_provider_construction() {
        let provider = OpenRouterEmbeddingProvider::new("test-key".to_string());
        assert_eq!(provider.dimensions(), 2560);
        assert_eq!(provider.model_name(), "perplexity/pplx-embed-v1-4b");
    }
}
