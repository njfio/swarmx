use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::time::{Duration, Instant};

use tokio::sync::RwLock;
use tracing::{debug, info};

use crate::provider::{ChatEvent, ChatMessage, ChatStream, ModelConfig, ToolDefinition};

/// A cached LLM response: the collected events from a chat completion.
#[derive(Debug, Clone)]
struct CacheEntry {
    events: Vec<ChatEvent>,
    created_at: Instant,
}

/// Configuration for the LLM response cache.
#[derive(Debug, Clone)]
pub struct CacheConfig {
    /// Maximum number of cached entries.
    pub max_entries: usize,
    /// Time-to-live for cache entries. None means no expiration.
    pub ttl: Option<Duration>,
    /// Whether the cache is enabled.
    pub enabled: bool,
}

impl Default for CacheConfig {
    fn default() -> Self {
        Self {
            max_entries: 256,
            ttl: Some(Duration::from_secs(3600)), // 1 hour
            enabled: true,
        }
    }
}

/// Cache statistics for monitoring.
#[derive(Debug, Clone, Default)]
pub struct CacheStats {
    pub hits: u64,
    pub misses: u64,
    pub evictions: u64,
    pub entries: usize,
}

/// Content-addressed LLM response cache per PRD §11.2.
///
/// Hashes the messages, tools, and model config to produce a cache key.
/// On cache hit, replays the stored ChatEvents as a stream.
/// LRU eviction when max_entries is reached, optional TTL expiration.
pub struct ResponseCache {
    entries: RwLock<HashMap<u64, CacheEntry>>,
    /// LRU order: most recently used key at the end.
    lru_order: RwLock<Vec<u64>>,
    config: CacheConfig,
    hits: RwLock<u64>,
    misses: RwLock<u64>,
    evictions: RwLock<u64>,
}

impl ResponseCache {
    pub fn new(config: CacheConfig) -> Self {
        Self {
            entries: RwLock::new(HashMap::new()),
            lru_order: RwLock::new(Vec::new()),
            config,
            hits: RwLock::new(0),
            misses: RwLock::new(0),
            evictions: RwLock::new(0),
        }
    }

    /// Compute a cache key from the request parameters.
    pub fn cache_key(
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> u64 {
        let mut hasher = DefaultHasher::new();

        // Hash model config
        config.model.hash(&mut hasher);
        config.max_tokens.hash(&mut hasher);
        // Hash temperature as bits to handle f32
        if let Some(temp) = config.temperature {
            temp.to_bits().hash(&mut hasher);
        }

        // Hash messages
        for msg in messages {
            // Hash role via debug repr (stable for enum)
            format!("{:?}", msg.role).hash(&mut hasher);
            msg.content.hash(&mut hasher);
            for tc in &msg.tool_calls {
                tc.name.hash(&mut hasher);
                tc.input.to_string().hash(&mut hasher);
            }
            for tr in &msg.tool_results {
                tr.tool_use_id.hash(&mut hasher);
                tr.content.hash(&mut hasher);
                tr.is_error.hash(&mut hasher);
            }
        }

        // Hash tool definitions
        for tool in tools {
            tool.name.hash(&mut hasher);
            tool.description.hash(&mut hasher);
            tool.input_schema.to_string().hash(&mut hasher);
        }

        hasher.finish()
    }

    /// Look up a cached response. Returns a stream of replayed events on hit.
    pub async fn get(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> Option<ChatStream> {
        if !self.config.enabled {
            return None;
        }

        let key = Self::cache_key(messages, tools, config);

        let entries = self.entries.read().await;
        if let Some(entry) = entries.get(&key) {
            // Check TTL
            if let Some(ttl) = self.config.ttl {
                if entry.created_at.elapsed() > ttl {
                    drop(entries);
                    // Entry expired — remove it
                    self.entries.write().await.remove(&key);
                    let mut order = self.lru_order.write().await;
                    order.retain(|k| *k != key);
                    *self.misses.write().await += 1;
                    debug!(key, "cache miss (expired)");
                    return None;
                }
            }

            let events = entry.events.clone();
            drop(entries);

            // Update LRU order
            let mut order = self.lru_order.write().await;
            order.retain(|k| *k != key);
            order.push(key);

            *self.hits.write().await += 1;
            debug!(key, events = events.len(), "cache hit");

            // Replay events as a stream
            let stream = async_stream::stream! {
                for event in events {
                    yield event;
                }
            };
            Some(Box::pin(stream))
        } else {
            *self.misses.write().await += 1;
            debug!(key, "cache miss");
            None
        }
    }

    /// Store a response in the cache.
    pub async fn put(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
        events: Vec<ChatEvent>,
    ) {
        if !self.config.enabled || events.is_empty() {
            return;
        }

        // Don't cache error responses
        if events.iter().any(|e| matches!(e, ChatEvent::Error(_))) {
            return;
        }

        let key = Self::cache_key(messages, tools, config);

        // Evict if at capacity
        let mut entries = self.entries.write().await;
        let mut order = self.lru_order.write().await;

        while entries.len() >= self.config.max_entries {
            if let Some(oldest_key) = order.first().copied() {
                entries.remove(&oldest_key);
                order.remove(0);
                *self.evictions.write().await += 1;
            } else {
                break;
            }
        }

        entries.insert(
            key,
            CacheEntry {
                events,
                created_at: Instant::now(),
            },
        );

        // Update LRU
        order.retain(|k| *k != key);
        order.push(key);

        debug!(key, total = entries.len(), "cache put");
    }

    /// Get cache statistics.
    pub async fn stats(&self) -> CacheStats {
        CacheStats {
            hits: *self.hits.read().await,
            misses: *self.misses.read().await,
            evictions: *self.evictions.read().await,
            entries: self.entries.read().await.len(),
        }
    }

    /// Clear all cached entries.
    pub async fn clear(&self) {
        self.entries.write().await.clear();
        self.lru_order.write().await.clear();
        info!("response cache cleared");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::{ChatEvent, ChatMessage, ModelConfig, Role, StopReason, ToolDefinition};

    fn test_config() -> CacheConfig {
        CacheConfig {
            max_entries: 4,
            ttl: Some(Duration::from_secs(60)),
            enabled: true,
        }
    }

    fn sample_messages() -> Vec<ChatMessage> {
        vec![ChatMessage::new(Role::User, "Hello, world")]
    }

    fn sample_events() -> Vec<ChatEvent> {
        vec![
            ChatEvent::TextDelta("Hello!".into()),
            ChatEvent::Done {
                stop_reason: StopReason::EndTurn,
                input_tokens: 10,
                output_tokens: 5,
            },
        ]
    }

    #[tokio::test]
    async fn cache_miss_then_hit() {
        let cache = ResponseCache::new(test_config());
        let msgs = sample_messages();
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        // Miss
        assert!(cache.get(&msgs, &tools, &config).await.is_none());

        // Put
        cache.put(&msgs, &tools, &config, sample_events()).await;

        // Hit
        let stream = cache.get(&msgs, &tools, &config).await;
        assert!(stream.is_some());

        // Collect events from stream
        let events: Vec<ChatEvent> = tokio_stream::StreamExt::collect(stream.unwrap()).await;
        assert_eq!(events.len(), 2);
        assert!(matches!(&events[0], ChatEvent::TextDelta(t) if t == "Hello!"));

        let stats = cache.stats().await;
        assert_eq!(stats.hits, 1);
        assert_eq!(stats.misses, 1);
        assert_eq!(stats.entries, 1);
    }

    #[tokio::test]
    async fn cache_different_messages_dont_collide() {
        let cache = ResponseCache::new(test_config());
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        let msgs1 = vec![ChatMessage::new(Role::User, "msg1")];
        let msgs2 = vec![ChatMessage::new(Role::User, "msg2")];

        cache.put(&msgs1, &tools, &config, sample_events()).await;

        // Different message should miss
        assert!(cache.get(&msgs2, &tools, &config).await.is_none());
        // Same message should hit
        assert!(cache.get(&msgs1, &tools, &config).await.is_some());
    }

    #[tokio::test]
    async fn cache_lru_eviction() {
        let cache = ResponseCache::new(CacheConfig {
            max_entries: 2,
            ttl: None,
            enabled: true,
        });
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        // Fill cache with 2 entries
        let msgs1 = vec![ChatMessage::new(Role::User, "a")];
        let msgs2 = vec![ChatMessage::new(Role::User, "b")];
        cache.put(&msgs1, &tools, &config, sample_events()).await;
        cache.put(&msgs2, &tools, &config, sample_events()).await;

        // Add a 3rd — should evict the LRU (msgs1)
        let msgs3 = vec![ChatMessage::new(Role::User, "c")];
        cache.put(&msgs3, &tools, &config, sample_events()).await;

        // msgs1 should be evicted
        assert!(cache.get(&msgs1, &tools, &config).await.is_none());
        // msgs2 and msgs3 should still be present
        assert!(cache.get(&msgs2, &tools, &config).await.is_some());
        assert!(cache.get(&msgs3, &tools, &config).await.is_some());

        let stats = cache.stats().await;
        assert_eq!(stats.evictions, 1);
    }

    #[tokio::test]
    async fn cache_ttl_expiration() {
        let cache = ResponseCache::new(CacheConfig {
            max_entries: 10,
            ttl: Some(Duration::from_millis(50)),
            enabled: true,
        });
        let msgs = sample_messages();
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        cache.put(&msgs, &tools, &config, sample_events()).await;

        // Should hit before expiration
        assert!(cache.get(&msgs, &tools, &config).await.is_some());

        // Wait for TTL to expire
        tokio::time::sleep(Duration::from_millis(60)).await;

        // Should miss after expiration
        assert!(cache.get(&msgs, &tools, &config).await.is_none());
    }

    #[tokio::test]
    async fn cache_disabled() {
        let cache = ResponseCache::new(CacheConfig {
            max_entries: 10,
            ttl: None,
            enabled: false,
        });
        let msgs = sample_messages();
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        cache.put(&msgs, &tools, &config, sample_events()).await;
        assert!(cache.get(&msgs, &tools, &config).await.is_none());
    }

    #[tokio::test]
    async fn cache_skips_error_responses() {
        let cache = ResponseCache::new(test_config());
        let msgs = sample_messages();
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        let error_events = vec![ChatEvent::Error("API error".into())];

        cache.put(&msgs, &tools, &config, error_events).await;
        assert!(cache.get(&msgs, &tools, &config).await.is_none());
        assert_eq!(cache.stats().await.entries, 0);
    }

    #[tokio::test]
    async fn cache_clear() {
        let cache = ResponseCache::new(test_config());
        let msgs = sample_messages();
        let tools: Vec<ToolDefinition> = vec![];
        let config = ModelConfig::default();

        cache.put(&msgs, &tools, &config, sample_events()).await;
        assert_eq!(cache.stats().await.entries, 1);

        cache.clear().await;
        assert_eq!(cache.stats().await.entries, 0);
        assert!(cache.get(&msgs, &tools, &config).await.is_none());
    }
}
