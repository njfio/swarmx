//! LLM Gateway resilience: retry with backoff, circuit breaker, rate limiter (PRD §11.2/11.3).

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::{Mutex, Semaphore};
use tracing::{info, warn};

// ── Retry with exponential backoff ──

/// Configuration for retry behavior.
#[derive(Debug, Clone)]
pub struct RetryConfig {
    /// Maximum retry attempts (PRD says 3x).
    pub max_retries: u32,
    /// Initial backoff delay.
    pub initial_backoff: Duration,
    /// Maximum backoff delay.
    pub max_backoff: Duration,
    /// Backoff multiplier (exponential).
    pub backoff_multiplier: f64,
}

impl Default for RetryConfig {
    fn default() -> Self {
        Self {
            max_retries: 3,
            initial_backoff: Duration::from_secs(1),
            max_backoff: Duration::from_secs(30),
            backoff_multiplier: 2.0,
        }
    }
}

/// Execute an async operation with retry and exponential backoff.
///
/// Returns the result of the first successful attempt, or the last error.
/// If `retry_after` is returned in the error message (format: "retry_after:{secs}"),
/// that delay is used instead of exponential backoff.
pub async fn with_retry<F, Fut, T>(config: &RetryConfig, mut op: F) -> anyhow::Result<T>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = anyhow::Result<T>>,
{
    let mut last_err = None;
    let mut backoff = config.initial_backoff;

    for attempt in 0..=config.max_retries {
        match op().await {
            Ok(val) => return Ok(val),
            Err(e) => {
                if attempt == config.max_retries {
                    last_err = Some(e);
                    break;
                }

                let err_str = e.to_string();

                // Check for retry_after hint
                let delay = if let Some(secs_str) = err_str.strip_prefix("retry_after:") {
                    if let Ok(secs) = secs_str.trim().parse::<f64>() {
                        Duration::from_secs_f64(secs)
                    } else {
                        backoff
                    }
                } else {
                    backoff
                };

                warn!(
                    attempt = attempt + 1,
                    max = config.max_retries,
                    delay_ms = delay.as_millis() as u64,
                    error = %e,
                    "retrying after transient error"
                );

                tokio::time::sleep(delay).await;

                // Exponential backoff for next attempt
                backoff = Duration::from_secs_f64(
                    (backoff.as_secs_f64() * config.backoff_multiplier)
                        .min(config.max_backoff.as_secs_f64()),
                );
                last_err = Some(e);
            }
        }
    }

    Err(last_err.unwrap_or_else(|| anyhow::anyhow!("retry exhausted with no error")))
}

// ── Circuit Breaker ──

/// Circuit breaker state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CircuitState {
    /// Normal operation — requests pass through.
    Closed,
    /// Failures exceeded threshold — requests are rejected immediately.
    Open,
    /// Testing recovery — one request allowed through.
    HalfOpen,
}

/// Circuit breaker per PRD §11.3: opens after consecutive failures, auto-resets after timeout.
pub struct CircuitBreaker {
    state: Mutex<CircuitState>,
    consecutive_failures: AtomicU32,
    /// Number of consecutive failures before opening (PRD: 3).
    failure_threshold: u32,
    /// Time to wait before transitioning from Open to HalfOpen.
    recovery_timeout: Duration,
    /// When the circuit was opened.
    opened_at: Mutex<Option<Instant>>,
}

impl CircuitBreaker {
    pub fn new(failure_threshold: u32, recovery_timeout: Duration) -> Self {
        Self {
            state: Mutex::new(CircuitState::Closed),
            consecutive_failures: AtomicU32::new(0),
            failure_threshold,
            recovery_timeout,
            opened_at: Mutex::new(None),
        }
    }

    /// Check if a request should be allowed through.
    pub async fn allow_request(&self) -> Result<(), String> {
        let mut state = self.state.lock().await;
        match *state {
            CircuitState::Closed => Ok(()),
            CircuitState::Open => {
                // Check if recovery timeout has elapsed
                let opened = self.opened_at.lock().await;
                if let Some(opened_at) = *opened {
                    if opened_at.elapsed() >= self.recovery_timeout {
                        *state = CircuitState::HalfOpen;
                        info!("circuit breaker transitioning to half-open");
                        Ok(())
                    } else {
                        Err(format!(
                            "circuit breaker open, retry after {:.1}s",
                            (self.recovery_timeout - opened_at.elapsed()).as_secs_f64()
                        ))
                    }
                } else {
                    Err("circuit breaker open".into())
                }
            }
            CircuitState::HalfOpen => {
                // Allow one request through for testing
                Ok(())
            }
        }
    }

    /// Record a successful request.
    pub async fn record_success(&self) {
        self.consecutive_failures.store(0, Ordering::Relaxed);
        let mut state = self.state.lock().await;
        if *state == CircuitState::HalfOpen {
            *state = CircuitState::Closed;
            info!("circuit breaker closed after successful recovery");
        }
    }

    /// Record a failed request. Opens the circuit if threshold exceeded.
    pub async fn record_failure(&self) {
        let failures = self.consecutive_failures.fetch_add(1, Ordering::Relaxed) + 1;
        let mut state = self.state.lock().await;

        if failures >= self.failure_threshold && *state != CircuitState::Open {
            *state = CircuitState::Open;
            *self.opened_at.lock().await = Some(Instant::now());
            warn!(
                failures,
                threshold = self.failure_threshold,
                "circuit breaker opened"
            );
        }
    }

    /// Get the current circuit state.
    pub async fn state(&self) -> CircuitState {
        *self.state.lock().await
    }

    /// Get the number of consecutive failures.
    pub fn consecutive_failures(&self) -> u32 {
        self.consecutive_failures.load(Ordering::Relaxed)
    }
}

// ── Rate Limiter (Token Bucket) ──

/// Token bucket rate limiter for per-provider request throttling.
pub struct RateLimiter {
    /// Semaphore for concurrent request limiting.
    semaphore: Arc<Semaphore>,
    /// Minimum interval between requests in milliseconds.
    min_interval_ms: AtomicU64,
    /// Last request timestamp.
    last_request: Mutex<Option<Instant>>,
}

impl RateLimiter {
    /// Create a rate limiter with max concurrent requests and minimum interval.
    pub fn new(max_concurrent: usize, min_interval: Duration) -> Self {
        Self {
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
            min_interval_ms: AtomicU64::new(min_interval.as_millis() as u64),
            last_request: Mutex::new(None),
        }
    }

    /// Acquire permission to make a request. Blocks until both concurrency
    /// and rate limits are satisfied.
    pub async fn acquire(&self) -> RateLimitGuard {
        // Acquire concurrency permit
        let permit = self
            .semaphore
            .clone()
            .acquire_owned()
            .await
            .expect("semaphore closed");

        // Enforce minimum interval
        let min_interval = Duration::from_millis(self.min_interval_ms.load(Ordering::Relaxed));
        let mut last = self.last_request.lock().await;
        if let Some(last_time) = *last {
            let elapsed = last_time.elapsed();
            if elapsed < min_interval {
                tokio::time::sleep(min_interval - elapsed).await;
            }
        }
        *last = Some(Instant::now());

        RateLimitGuard { _permit: permit }
    }

    /// Update the minimum interval (e.g., from Retry-After header).
    pub fn set_min_interval(&self, interval: Duration) {
        self.min_interval_ms
            .store(interval.as_millis() as u64, Ordering::Relaxed);
    }
}

/// Guard that holds the rate limit permit. Drop to release.
pub struct RateLimitGuard {
    _permit: tokio::sync::OwnedSemaphorePermit,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn retry_succeeds_first_attempt() {
        let config = RetryConfig::default();
        let result = with_retry(&config, || async { Ok::<_, anyhow::Error>(42) }).await;
        assert_eq!(result.unwrap(), 42);
    }

    #[tokio::test]
    async fn retry_succeeds_after_failures() {
        let config = RetryConfig {
            max_retries: 3,
            initial_backoff: Duration::from_millis(10),
            max_backoff: Duration::from_millis(100),
            backoff_multiplier: 2.0,
        };
        let attempt = Arc::new(AtomicU32::new(0));
        let attempt_clone = attempt.clone();

        let result = with_retry(&config, move || {
            let attempt = attempt_clone.clone();
            async move {
                let n = attempt.fetch_add(1, Ordering::Relaxed);
                if n < 2 {
                    Err(anyhow::anyhow!("transient error"))
                } else {
                    Ok(42)
                }
            }
        })
        .await;

        assert_eq!(result.unwrap(), 42);
        assert_eq!(attempt.load(Ordering::Relaxed), 3); // 2 failures + 1 success
    }

    #[tokio::test]
    async fn retry_exhausts_all_attempts() {
        let config = RetryConfig {
            max_retries: 2,
            initial_backoff: Duration::from_millis(1),
            max_backoff: Duration::from_millis(10),
            backoff_multiplier: 2.0,
        };

        let result = with_retry(&config, || async {
            Err::<i32, _>(anyhow::anyhow!("permanent error"))
        })
        .await;

        assert!(result.is_err());
        assert!(result
            .err()
            .unwrap()
            .to_string()
            .contains("permanent error"));
    }

    #[tokio::test]
    async fn circuit_breaker_opens_on_failures() {
        let cb = CircuitBreaker::new(3, Duration::from_millis(100));

        assert_eq!(cb.state().await, CircuitState::Closed);

        cb.record_failure().await;
        cb.record_failure().await;
        assert_eq!(cb.state().await, CircuitState::Closed);

        cb.record_failure().await; // 3rd failure — opens
        assert_eq!(cb.state().await, CircuitState::Open);

        // Requests should be rejected
        assert!(cb.allow_request().await.is_err());
    }

    #[tokio::test]
    async fn circuit_breaker_recovers() {
        let cb = CircuitBreaker::new(2, Duration::from_millis(50));

        cb.record_failure().await;
        cb.record_failure().await;
        assert_eq!(cb.state().await, CircuitState::Open);

        // Wait for recovery timeout
        tokio::time::sleep(Duration::from_millis(60)).await;

        // Should transition to HalfOpen
        assert!(cb.allow_request().await.is_ok());
        assert_eq!(cb.state().await, CircuitState::HalfOpen);

        // Success closes the circuit
        cb.record_success().await;
        assert_eq!(cb.state().await, CircuitState::Closed);
    }

    #[tokio::test]
    async fn circuit_breaker_resets_on_success() {
        let cb = CircuitBreaker::new(3, Duration::from_millis(100));

        cb.record_failure().await;
        cb.record_failure().await;
        cb.record_success().await; // resets counter
        cb.record_failure().await;
        // Only 1 failure after reset, should still be closed
        assert_eq!(cb.state().await, CircuitState::Closed);
    }

    #[tokio::test]
    async fn rate_limiter_basic() {
        let rl = RateLimiter::new(2, Duration::from_millis(1));

        // Should be able to acquire immediately
        let _g1 = rl.acquire().await;
        let _g2 = rl.acquire().await;

        // Third would block (but we'll just test the first two work)
        drop(_g1);
        drop(_g2);
    }

    #[tokio::test]
    async fn rate_limiter_enforces_interval() {
        let rl = RateLimiter::new(10, Duration::from_millis(50));

        let start = Instant::now();
        let _g1 = rl.acquire().await;
        let _g2 = rl.acquire().await;
        let elapsed = start.elapsed();

        // Second acquire should have waited ~50ms
        assert!(
            elapsed >= Duration::from_millis(45),
            "elapsed: {:?}",
            elapsed
        );
    }
}
