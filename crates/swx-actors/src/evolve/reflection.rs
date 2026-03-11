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

// ---------------------------------------------------------------------------
// LLM response parsing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, serde::Deserialize)]
struct ParsedReflection {
    #[serde(default)]
    what_worked: Vec<String>,
    #[serde(default)]
    what_failed: Vec<String>,
    root_cause: Option<String>,
    strategy_for_next_attempt: Option<String>,
    generalizable_lesson: Option<String>,
}

/// Extract a JSON object string from LLM output that may include markdown
/// fences, prose, or raw JSON.
fn extract_json(text: &str) -> &str {
    let trimmed = text.trim();

    // Try ```json ... ``` fences first
    if let Some(start) = trimmed.find("```json") {
        let body = &trimmed[start + 7..]; // skip "```json"
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }

    // Try ``` ... ``` fences (without language tag)
    if let Some(start) = trimmed.find("```") {
        let body = &trimmed[start + 3..]; // skip "```"
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }

    // Try raw { ... } JSON
    if let (Some(open), Some(close)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if open < close {
            return &trimmed[open..=close];
        }
    }

    // Fallback: return the whole text
    trimmed
}

/// Parse an LLM reflection response into a structured `ParsedReflection`.
/// Falls back gracefully when the LLM produces non-JSON output.
fn parse_reflection(text: &str) -> ParsedReflection {
    let json_str = extract_json(text);
    match serde_json::from_str::<ParsedReflection>(json_str) {
        Ok(r) => r,
        Err(_) => {
            tracing::warn!("failed to parse reflection JSON, storing raw text");
            ParsedReflection {
                what_worked: vec![text.to_string()],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next_attempt: None,
                generalizable_lesson: None,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_valid_json() {
        let input = r#"{
            "what_worked": ["tests passed", "clean code"],
            "what_failed": ["slow build"],
            "root_cause": "too many deps",
            "strategy_for_next_attempt": "reduce deps",
            "generalizable_lesson": "keep deps minimal"
        }"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["tests passed", "clean code"]);
        assert_eq!(r.what_failed, vec!["slow build"]);
        assert_eq!(r.root_cause.as_deref(), Some("too many deps"));
        assert_eq!(
            r.strategy_for_next_attempt.as_deref(),
            Some("reduce deps")
        );
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("keep deps minimal")
        );
    }

    #[test]
    fn parse_json_in_markdown_fence() {
        let input = r#"Here is my reflection:

```json
{
    "what_worked": ["approach was solid"],
    "what_failed": [],
    "root_cause": null,
    "strategy_for_next_attempt": null,
    "generalizable_lesson": "validate early"
}
```

Hope that helps!"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["approach was solid"]);
        assert!(r.what_failed.is_empty());
        assert_eq!(r.generalizable_lesson.as_deref(), Some("validate early"));
    }

    #[test]
    fn parse_json_in_plain_fence() {
        let input = "```\n{\"what_worked\": [\"ok\"], \"what_failed\": []}\n```";
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["ok"]);
        assert!(r.what_failed.is_empty());
    }

    #[test]
    fn parse_malformed_falls_back() {
        let input = "I couldn't produce valid JSON, but here's my analysis...";
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec![input.to_string()]);
        assert!(r.what_failed.is_empty());
        assert!(r.root_cause.is_none());
    }

    #[test]
    fn parse_missing_fields_uses_defaults() {
        let input = r#"{"root_cause": "timeout"}"#;
        let r = parse_reflection(input);
        assert!(r.what_worked.is_empty());
        assert!(r.what_failed.is_empty());
        assert_eq!(r.root_cause.as_deref(), Some("timeout"));
        assert!(r.strategy_for_next_attempt.is_none());
        assert!(r.generalizable_lesson.is_none());
    }

    #[test]
    fn parse_extra_fields_ignored() {
        let input = r#"{
            "what_worked": ["good"],
            "what_failed": [],
            "root_cause": null,
            "strategy_for_next_attempt": null,
            "generalizable_lesson": null,
            "confidence": 0.95,
            "extra_notes": "some extra data"
        }"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["good"]);
    }

    #[test]
    fn extract_json_raw_braces() {
        let input = "Some text before {\"key\": \"val\"} some text after";
        let extracted = extract_json(input);
        assert_eq!(extracted, r#"{"key": "val"}"#);
    }

    #[test]
    fn extract_json_prefers_json_fence_over_plain() {
        let input = "```json\n{\"a\": 1}\n```\n\n```\n{\"b\": 2}\n```";
        let extracted = extract_json(input);
        assert_eq!(extracted, r#"{"a": 1}"#);
    }
}
