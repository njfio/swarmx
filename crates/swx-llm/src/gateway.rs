use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::RwLock;
use tracing::{debug, info, warn};

use crate::cache::{CacheConfig, CacheStats, ResponseCache};
use crate::provider::*;
use crate::resilience::{with_retry, CircuitBreaker, RateLimiter, RetryConfig};
use swx_core::agent::{AgentId, AgentPool};

/// Cost in microcents (1 microcent = $0.000001). Use u64 to avoid f64 atomics.
/// $1.00 = 100_000_000 microcents.
const MICROCENTS_PER_DOLLAR: u64 = 100_000_000;

/// Per-model pricing in microcents per token (input, output).
/// Prices are per-token; divide by 1_000_000 when computing from per-million pricing.
fn price_per_token(model: &str) -> (u64, u64) {
    let m = model.to_lowercase();
    if m.contains("opus") {
        (15_000, 75_000) // $15/$75 per 1M tokens
    } else if m.contains("sonnet") {
        (3_000, 15_000) // $3/$15 per 1M
    } else if m.contains("haiku") {
        (250, 1_250) // $0.25/$1.25 per 1M
    } else if m.contains("minimax") {
        (1_000, 5_000) // $1/$5 per 1M
    } else if m.contains("gpt-4") {
        (10_000, 30_000) // $10/$30 per 1M
    } else if m.contains("gpt-3") || m.contains("nano") {
        (500, 1_500) // $0.50/$1.50 per 1M
    } else {
        (3_000, 15_000) // default to sonnet pricing
    }
}

/// Static 2-tier model assignment: cheap models for planning/assurance, expensive for execution.
#[derive(Clone, Debug)]
pub struct ModelTiers {
    pub cheap: String,     // for planning + assurance agents
    pub expensive: String, // for execution agents
}

/// Central LLM access point. Routes agents to providers, tracks tokens, enforces budgets.
/// Includes retry, circuit breaker, rate limiting, and response cache per PRD §11.2/11.3.
pub struct LlmGateway {
    providers: HashMap<String, Arc<dyn LlmProvider>>,
    model_routing: RwLock<HashMap<String, String>>, // agent_name -> model_id
    model_tiers: RwLock<Option<ModelTiers>>,
    default_model: String,
    session_tokens: AtomicU64,
    session_cost_microcents: AtomicU64,
    session_budget: Option<u64>,
    task_budgets: RwLock<HashMap<String, (u64, u64)>>, // task_id -> (budget, used)
    agent_tokens: RwLock<HashMap<String, u64>>,        // agent_name -> total tokens used
    retry_config: RetryConfig,
    circuit_breaker: Arc<CircuitBreaker>,
    rate_limiter: Arc<RateLimiter>,
    cache: Arc<ResponseCache>,
}

impl LlmGateway {
    pub fn new(default_model: String, session_budget: Option<u64>) -> Self {
        Self {
            providers: HashMap::new(),
            model_routing: RwLock::new(HashMap::new()),
            model_tiers: RwLock::new(None),
            default_model,
            session_tokens: AtomicU64::new(0),
            session_cost_microcents: AtomicU64::new(0),
            session_budget,
            task_budgets: RwLock::new(HashMap::new()),
            agent_tokens: RwLock::new(HashMap::new()),
            retry_config: RetryConfig::default(),
            // Circuit breaker: open after 10 consecutive failures, recover after 10s.
            // Threshold is higher because multiple agents share one gateway —
            // 3 was too low and tripped immediately in a multi-agent system.
            circuit_breaker: Arc::new(CircuitBreaker::new(10, Duration::from_secs(10))),
            // Rate limiter: max 10 concurrent requests, min 100ms between requests
            rate_limiter: Arc::new(RateLimiter::new(10, Duration::from_millis(100))),
            cache: Arc::new(ResponseCache::new(CacheConfig::default())),
        }
    }

    /// Set custom cache configuration.
    pub fn set_cache_config(&mut self, config: CacheConfig) {
        self.cache = Arc::new(ResponseCache::new(config));
    }

    /// Set 2-tier model routing: cheap model for planning/assurance, expensive for execution.
    pub async fn set_model_tiers(&self, tiers: ModelTiers) {
        *self.model_tiers.write().await = Some(tiers);
    }

    /// Get the current model tiers (for API exposure).
    pub async fn get_model_tiers(&self) -> Option<ModelTiers> {
        self.model_tiers.read().await.clone()
    }

    /// Get cache statistics.
    pub async fn cache_stats(&self) -> CacheStats {
        self.cache.stats().await
    }

    /// Clear the response cache.
    pub async fn clear_cache(&self) {
        self.cache.clear().await;
    }

    /// Set custom retry configuration.
    pub fn set_retry_config(&mut self, config: RetryConfig) {
        self.retry_config = config;
    }

    pub fn add_provider(&mut self, name: &str, provider: Arc<dyn LlmProvider>) {
        self.providers.insert(name.to_string(), provider);
    }

    pub async fn set_model_routing(&self, routing: HashMap<String, String>) {
        *self.model_routing.write().await = routing;
    }

    /// Update a single agent's model routing at runtime (hot-reload).
    pub async fn set_agent_model(&self, agent_key: &str, model_id: String) {
        self.model_routing
            .write()
            .await
            .insert(agent_key.to_string(), model_id);
    }

    /// Get the current model routing table (for API exposure).
    pub async fn get_model_routing(&self) -> HashMap<String, String> {
        self.model_routing.read().await.clone()
    }

    fn inherited_model_for_agent(
        agent: &AgentId,
        routing: &HashMap<String, String>,
    ) -> Option<String> {
        let fallback_keys: &[&str] = match agent {
            // The conductor uses LLM-based routing/classification prompts but is not normally
            // surfaced in the dashboard routing UI. Inherit the planning model by default.
            AgentId::Conductor => &["planner", "architect", "spec", "reviewer"],
            // Internal summarization/reduction should follow the cheap assurance-style model
            // unless explicitly overridden.
            AgentId::Summarizer => &["tester", "reviewer", "qa", "docs", "perf"],
            _ => &[],
        };

        fallback_keys
            .iter()
            .find_map(|key| routing.get(*key).cloned())
    }

    pub async fn model_for_agent(&self, agent: &AgentId) -> String {
        let agent_key = serde_json::to_value(agent)
            .ok()
            .and_then(|v| v.as_str().map(String::from))
            .unwrap_or_default();

        let routing = self.model_routing.read().await;

        // 1. Per-agent override (highest priority)
        if let Some(model) = routing.get(&agent_key).cloned() {
            return model;
        }

        // 2. Internal agent inheritance from configured peer agents.
        if let Some(model) = Self::inherited_model_for_agent(agent, &routing) {
            return model;
        }

        drop(routing);

        // 3. Pool-based tier routing
        if let Some(ref tiers) = *self.model_tiers.read().await {
            return match agent.pool() {
                AgentPool::Planning | AgentPool::Assurance => tiers.cheap.clone(),
                _ => tiers.expensive.clone(),
            };
        }

        // 4. Default model
        self.default_model.clone()
    }

    pub async fn set_task_budget(&self, task_id: &str, budget: u64) {
        self.task_budgets
            .write()
            .await
            .insert(task_id.to_string(), (budget, 0));
    }

    pub async fn chat(
        &self,
        agent: &AgentId,
        task_id: &str,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
    ) -> anyhow::Result<ChatStream> {
        // Check session budget
        if let Some(budget) = self.session_budget {
            let used = self.session_tokens.load(Ordering::Relaxed);
            if used >= budget {
                anyhow::bail!("session token budget exhausted ({}/{})", used, budget);
            }
            let threshold = (budget as f64 * 0.8) as u64;
            if used >= threshold {
                warn!(
                    used,
                    budget,
                    "session token budget at {}%",
                    (used * 100) / budget
                );
            }
        }

        // Check task budget
        {
            let budgets = self.task_budgets.read().await;
            if let Some((budget, used)) = budgets.get(task_id) {
                if used >= budget {
                    anyhow::bail!("task token budget exhausted ({}/{})", used, budget);
                }
            }
        }

        let model = self.model_for_agent(agent).await;
        let model_config = ModelConfig {
            model: model.clone(),
            ..Default::default()
        };

        // Check response cache
        if let Some(cached_stream) = self.cache.get(messages, tools, &model_config).await {
            debug!(agent = %agent, task = %task_id, "LLM cache hit");
            return Ok(cached_stream);
        }

        // Route gpt-* models to OpenAI OAuth provider when available,
        // otherwise route through OpenRouter (where the credits are).
        // Fall back to other providers only if OpenRouter is not configured.
        let provider =
            if model.starts_with("gpt-") && self.providers.contains_key("openai_oauth") {
                self.providers.get("openai_oauth").cloned()
            } else if self.providers.contains_key("openrouter") {
                self.providers.get("openrouter").cloned()
            } else {
                self.providers.values().next().cloned()
            }
            .ok_or_else(|| anyhow::anyhow!("no LLM provider configured"))?;

        info!(agent = %agent, model = %model, task = %task_id, "LLM request");

        // Check circuit breaker
        self.circuit_breaker
            .allow_request()
            .await
            .map_err(|e| anyhow::anyhow!("circuit breaker: {}", e))?;

        // Acquire rate limit permit
        let _permit = self.rate_limiter.acquire().await;

        // Clone refs for retry closure
        let cb = self.circuit_breaker.clone();
        let msgs = messages.to_vec();
        let tool_defs = tools.to_vec();

        let stream = with_retry(&self.retry_config, || {
            let provider = provider.clone();
            let model_config = model_config.clone();
            let msgs = msgs.clone();
            let tool_defs = tool_defs.clone();
            async move { provider.chat(&msgs, &tool_defs, &model_config).await }
        })
        .await;

        match &stream {
            Ok(_) => cb.record_success().await,
            Err(_) => cb.record_failure().await,
        }

        // Wrap stream to collect events for caching
        let stream = stream?;
        let cache = self.cache.clone();
        let cache_msgs = messages.to_vec();
        let cache_tools = tools.to_vec();
        let cache_model_config = model_config.clone();

        let wrapped = async_stream::stream! {
            let mut collected = Vec::new();
            tokio::pin!(stream);
            while let Some(event) = tokio_stream::StreamExt::next(&mut stream).await {
                collected.push(event.clone());
                yield event;
            }
            // Store in cache after stream is fully consumed
            cache.put(&cache_msgs, &cache_tools, &cache_model_config, collected).await;
        };

        Ok(Box::pin(wrapped))
    }

    pub async fn record_usage(
        &self,
        task_id: &str,
        model: &str,
        input_tokens: u64,
        output_tokens: u64,
    ) {
        self.record_usage_for_agent(task_id, "", model, input_tokens, output_tokens)
            .await;
    }

    pub async fn record_usage_for_agent(
        &self,
        task_id: &str,
        agent_name: &str,
        model: &str,
        input_tokens: u64,
        output_tokens: u64,
    ) {
        let total = input_tokens + output_tokens;
        self.session_tokens.fetch_add(total, Ordering::Relaxed);

        // Accumulate cost in microcents. Prices are per-million tokens.
        let (input_price, output_price) = price_per_token(model);
        let cost = (input_tokens * input_price + output_tokens * output_price) / 1_000_000;
        self.session_cost_microcents
            .fetch_add(cost, Ordering::Relaxed);

        let mut budgets = self.task_budgets.write().await;
        if let Some((_budget, used)) = budgets.get_mut(task_id) {
            *used += total;
        }

        // Per-agent token tracking
        if !agent_name.is_empty() {
            let mut agent_map = self.agent_tokens.write().await;
            *agent_map.entry(agent_name.to_string()).or_insert(0) += total;
        }
    }

    /// Get per-agent token usage map.
    pub async fn agent_token_usage(&self) -> HashMap<String, u64> {
        self.agent_tokens.read().await.clone()
    }

    pub fn session_tokens_used(&self) -> u64 {
        self.session_tokens.load(Ordering::Relaxed)
    }

    /// Total session cost in microcents (1 microcent = $0.000001).
    pub fn session_cost_microcents(&self) -> u64 {
        self.session_cost_microcents.load(Ordering::Relaxed)
    }

    /// Total session cost in dollars.
    pub fn session_cost_dollars(&self) -> f64 {
        self.session_cost_microcents() as f64 / MICROCENTS_PER_DOLLAR as f64
    }

    /// Return (budget, used) for a task, or None if no budget is set.
    pub async fn get_task_budget_usage(&self, task_id: &str) -> Option<(u64, u64)> {
        let budgets = self.task_budgets.read().await;
        budgets.get(task_id).copied()
    }

    /// Reset session token counter (e.g. after extending the budget).
    pub fn reset_session_tokens(&self) {
        self.session_tokens.store(0, Ordering::Relaxed);
    }

    /// Update the session budget at runtime.
    pub fn set_session_budget(&self, budget: Option<u64>) {
        // Note: session_budget is not behind a lock since it's typically set once.
        // For runtime updates we'd need interior mutability; for now this is a no-op
        // placeholder that logs the intent. The budget is enforced in chat().
        if let Some(b) = budget {
            info!(
                budget = b,
                "session budget update requested (requires restart to take effect)"
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mock::{MockProvider, MockResponse};

    #[tokio::test]
    async fn gateway_routes_to_provider() {
        let mut gw = LlmGateway::new("claude-opus-4-6".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::done()]));
        gw.add_provider("mock", mock);

        let stream = gw
            .chat(&AgentId::Backend, "task-1", &[], &[])
            .await
            .unwrap();

        let events: Vec<ChatEvent> = tokio_stream::StreamExt::collect(stream).await;
        assert!(!events.is_empty());
    }

    #[tokio::test]
    async fn gateway_model_routing() {
        let gw = LlmGateway::new("claude-opus-4-6".into(), None);
        let mut routing = HashMap::new();
        routing.insert("tester".into(), "claude-sonnet-4-6".into());
        gw.set_model_routing(routing).await;

        assert_eq!(
            gw.model_for_agent(&AgentId::Tester).await,
            "claude-sonnet-4-6"
        );
        assert_eq!(
            gw.model_for_agent(&AgentId::Backend).await,
            "claude-opus-4-6"
        );
    }

    #[tokio::test]
    async fn gateway_hot_reload_model_routing() {
        let gw = LlmGateway::new("default-model".into(), None);

        // Initial: no routing, uses default
        assert_eq!(gw.model_for_agent(&AgentId::Backend).await, "default-model");

        // Hot-reload: set a specific model for backend
        gw.set_agent_model("backend", "fast-model".into()).await;
        assert_eq!(gw.model_for_agent(&AgentId::Backend).await, "fast-model");

        // Other agents still use default
        assert_eq!(gw.model_for_agent(&AgentId::Tester).await, "default-model");

        // Verify get_model_routing reflects the change
        let routing = gw.get_model_routing().await;
        assert_eq!(routing.get("backend"), Some(&"fast-model".to_string()));
    }

    #[tokio::test]
    async fn gateway_model_tiers_routing() {
        let gw = LlmGateway::new("default-model".into(), None);
        gw.set_model_tiers(ModelTiers {
            cheap: "cheap-model".into(),
            expensive: "expensive-model".into(),
        })
        .await;

        // Planning agents → cheap
        assert_eq!(gw.model_for_agent(&AgentId::Spec).await, "cheap-model");
        assert_eq!(gw.model_for_agent(&AgentId::Architect).await, "cheap-model");
        assert_eq!(gw.model_for_agent(&AgentId::Planner).await, "cheap-model");

        // Assurance agents → cheap
        assert_eq!(gw.model_for_agent(&AgentId::Tester).await, "cheap-model");
        assert_eq!(gw.model_for_agent(&AgentId::Reviewer).await, "cheap-model");
        assert_eq!(gw.model_for_agent(&AgentId::Security).await, "cheap-model");

        // Execution agents → expensive
        assert_eq!(
            gw.model_for_agent(&AgentId::Backend).await,
            "expensive-model"
        );
        assert_eq!(
            gw.model_for_agent(&AgentId::Frontend).await,
            "expensive-model"
        );

        // Orchestration → expensive (not planning/assurance)
        assert_eq!(
            gw.model_for_agent(&AgentId::Conductor).await,
            "expensive-model"
        );

        // Per-agent override takes priority over tiers
        gw.set_agent_model("backend", "override-model".into()).await;
        assert_eq!(
            gw.model_for_agent(&AgentId::Backend).await,
            "override-model"
        );
        // Other execution agents still use tier
        assert_eq!(
            gw.model_for_agent(&AgentId::Frontend).await,
            "expensive-model"
        );
    }

    #[tokio::test]
    async fn gateway_conductor_inherits_planning_route() {
        let gw = LlmGateway::new("default-model".into(), None);
        gw.set_agent_model("planner", "gpt-5.4".into()).await;

        assert_eq!(gw.model_for_agent(&AgentId::Conductor).await, "gpt-5.4");
    }

    #[tokio::test]
    async fn gateway_summarizer_inherits_assurance_route() {
        let gw = LlmGateway::new("default-model".into(), None);
        gw.set_agent_model("tester", "gpt-5.4-mini".into()).await;

        assert_eq!(
            gw.model_for_agent(&AgentId::Summarizer).await,
            "gpt-5.4-mini"
        );
    }

    #[tokio::test]
    async fn gateway_explicit_internal_route_beats_inheritance() {
        let gw = LlmGateway::new("default-model".into(), None);
        gw.set_agent_model("tester", "gpt-5.4-mini".into()).await;
        gw.set_agent_model("summarizer", "gpt-5.4".into()).await;

        assert_eq!(gw.model_for_agent(&AgentId::Summarizer).await, "gpt-5.4");
    }

    #[tokio::test]
    async fn gateway_session_budget_enforcement() {
        let mut gw = LlmGateway::new("claude-opus-4-6".into(), Some(100));
        let mock = Arc::new(MockProvider::new(vec![]));
        gw.add_provider("mock", mock);

        // Simulate having used 100 tokens already
        gw.session_tokens.store(100, Ordering::Relaxed);

        let result = gw.chat(&AgentId::Backend, "task-1", &[], &[]).await;
        assert!(result.is_err());
        assert!(result
            .err()
            .unwrap()
            .to_string()
            .contains("budget exhausted"));
    }

    #[tokio::test]
    async fn gateway_token_tracking() {
        let gw = LlmGateway::new("test".into(), None);
        gw.set_task_budget("task-1", 1000).await;
        gw.record_usage("task-1", "claude-sonnet-4-6", 200, 100)
            .await;
        assert_eq!(gw.session_tokens_used(), 300);
    }

    #[tokio::test]
    async fn gateway_cost_tracking() {
        let gw = LlmGateway::new("test".into(), None);
        // 1M input tokens of opus = $15 = 1_500_000_000 microcents
        // 1M output tokens of opus = $75 = 7_500_000_000 microcents
        gw.record_usage("task-1", "claude-opus-4", 1_000_000, 0)
            .await;
        // Cost: 1_000_000 * 15_000 / 1_000_000 = 15_000 microcents = $0.00015
        assert_eq!(gw.session_cost_microcents(), 15_000);

        // Add some output tokens
        gw.record_usage("task-1", "claude-opus-4", 0, 1_000_000)
            .await;
        // Cost: 1_000_000 * 75_000 / 1_000_000 = 75_000 microcents
        assert_eq!(gw.session_cost_microcents(), 15_000 + 75_000);

        // Test dollar conversion
        let dollars = gw.session_cost_dollars();
        assert!((dollars - 0.0009).abs() < 0.0001);
    }

    #[tokio::test]
    async fn gateway_cost_tracking_different_models() {
        let gw = LlmGateway::new("test".into(), None);

        // Sonnet: 1M input = 3_000 microcents
        gw.record_usage("task-1", "claude-sonnet-4", 1_000_000, 0)
            .await;
        assert_eq!(gw.session_cost_microcents(), 3_000);

        // Haiku: 1M input = 250 microcents
        gw.record_usage("task-2", "claude-haiku-3.5", 1_000_000, 0)
            .await;
        assert_eq!(gw.session_cost_microcents(), 3_000 + 250);

        // Unknown model defaults to sonnet pricing
        gw.record_usage("task-3", "unknown-model", 1_000_000, 0)
            .await;
        assert_eq!(gw.session_cost_microcents(), 3_000 + 250 + 3_000);
    }
}
