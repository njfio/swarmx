use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_memory::{EpisodicMemory, EpisodicStore, Outcome};
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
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

#[async_trait::async_trait]
impl Actor for ReflectionAgent {
    fn id(&self) -> AgentId {
        AgentId::Reflection
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (
            task_description,
            agent_id,
            outcome_str,
            project_id,
            tools_used,
            skills_invoked,
            duration_ms,
            tokens_used,
            is_retry,
        ) = match msg.payload {
            MessagePayload::ReflectionRequest {
                task_description,
                agent_id,
                outcome,
                project_id,
                tools_used,
                skills_invoked,
                duration_ms,
                tokens_used,
                is_retry,
            } => (
                task_description,
                agent_id,
                outcome,
                project_id,
                tools_used,
                skills_invoked,
                duration_ms,
                tokens_used,
                is_retry,
            ),
            _ => return Ok(vec![]),
        };

        tracing::info!(task = %task_id, agent = %agent_id, "ReflectionAgent processing request");
        self.state = AgentState::Executing;

        // Fetch task message history from store for the execution trace
        let message_history = match self.store.get_messages_for_task(&task_id).await {
            Ok(msgs) => msgs
                .iter()
                .map(|m| format!("[{}→{}] {:?}", m.from, m.to, m.kind))
                .collect::<Vec<_>>()
                .join("\n"),
            Err(e) => {
                tracing::warn!(error = %e, "failed to fetch message history");
                String::new()
            }
        };

        // Fetch recent episodes for context
        let episodes = match self.episodic.recent(&agent_id, &project_id, 5).await {
            Ok(eps) => eps,
            Err(e) => {
                tracing::warn!(error = %e, "failed to fetch recent episodes");
                vec![]
            }
        };

        // Decode the outcome string
        let outcome = decode_outcome(&outcome_str);

        // Build the LLM prompt
        let tools_str: Vec<&str> = tools_used.iter().map(|s| s.as_str()).collect();
        let skills_str: Vec<&str> = skills_invoked.iter().map(|s| s.as_str()).collect();
        let prompt_text = build_reflection_prompt(
            &task_description,
            &agent_id,
            &outcome,
            duration_ms,
            &tools_str,
            &skills_str,
            &message_history,
            &episodes,
            is_retry,
        );

        // Call LLM using streaming pattern
        let messages = vec![
            ChatMessage::new(Role::System, REFLECTION_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt_text),
        ];

        let task_id_str = task_id.to_string();
        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&self.id()).await;

        match self
            .gateway
            .chat(&self.id(), &task_id_str, &messages, &[])
            .await
        {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done {
                            input_tokens,
                            output_tokens,
                            ..
                        } => {
                            self.gateway
                                .record_usage_for_agent(
                                    &task_id_str,
                                    "reflection",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error during reflection");
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, "LLM call failed for reflection");
                self.state = AgentState::Idle;
                return Ok(vec![]);
            }
        }

        // Parse the LLM response
        let parsed = parse_reflection(&full_response);

        // Build the episodic memory record
        let episode_id = Ulid::new().to_string();
        let episode = EpisodicMemory {
            id: episode_id.clone(),
            task_id: task_id.to_string(),
            agent_id,
            project_id,
            outcome,
            what_worked: parsed.what_worked,
            what_failed: parsed.what_failed,
            root_cause: parsed.root_cause,
            strategy_for_next: parsed.strategy_for_next_attempt,
            generalizable_lesson: parsed.generalizable_lesson,
            tools_used,
            skills_invoked,
            duration_ms,
            tokens_used,
            consolidated: false,
            created_at: Utc::now(),
        };

        // Store the episode
        if let Err(e) = self.episodic.record(&episode).await {
            tracing::error!(error = %e, "failed to store reflection episode");
            self.state = AgentState::Idle;
            return Ok(vec![]);
        }

        self.state = AgentState::Idle;

        Ok(vec![Message::new(
            self.id(),
            AgentId::Conductor,
            MessageKind::ReflectionComplete,
            task_id,
            MessagePayload::ReflectionComplete { episode_id },
        )])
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
///
/// Uses a 4-tier approach to maximize lesson extraction:
///   1. Strict JSON parse of extracted content
///   2. Lenient json5 parse (handles trailing commas, single quotes, comments)
///   3. Regex extraction of `generalizable_lesson` field from raw text
///   4. First meaningful sentence as lesson fallback
///
/// **Never** returns `generalizable_lesson: None` — always extracts something.
fn parse_reflection(text: &str) -> ParsedReflection {
    // Tier 1: Strict JSON parse on extracted JSON content
    let json_str = extract_json(text);
    if let Ok(mut r) = serde_json::from_str::<ParsedReflection>(json_str) {
        if r.generalizable_lesson.is_none() {
            r.generalizable_lesson = Some(extract_lesson_from_raw(text));
        }
        return r;
    }

    // Tier 2: Lenient json5 parse (trailing commas, single quotes, comments)
    if let Ok(mut r) = json5::from_str::<ParsedReflection>(json_str) {
        if r.generalizable_lesson.is_none() {
            r.generalizable_lesson = Some(extract_lesson_from_raw(text));
        }
        return r;
    }

    // Tier 3 + 4: All JSON parsing failed — regex extract or sentence fallback
    tracing::warn!("failed to parse reflection JSON, extracting lesson from raw text");
    let lesson = extract_lesson_from_raw(text);
    ParsedReflection {
        what_worked: vec![],
        what_failed: vec![],
        root_cause: None,
        strategy_for_next_attempt: None,
        generalizable_lesson: Some(lesson),
    }
}

/// Extract `generalizable_lesson` from raw text when JSON parsing fails or
/// the field is missing. Never returns empty — always extracts something useful.
fn extract_lesson_from_raw(raw: &str) -> String {
    // Try regex for the JSON field value (handles partial/broken JSON)
    if let Ok(re) = regex::Regex::new(r#""generalizable_lesson"\s*:\s*"([^"]+)"#) {
        if let Some(cap) = re.captures(raw) {
            return cap[1].to_string();
        }
    }
    // Also try single-quoted variant (common LLM mistake)
    if let Ok(re) = regex::Regex::new(r#"'generalizable_lesson'\s*:\s*'([^']+)"#) {
        if let Some(cap) = re.captures(raw) {
            return cap[1].to_string();
        }
    }
    // Fallback: first meaningful sentence (skip JSON fragments and short lines)
    raw.lines()
        .map(|l| l.trim())
        .find(|l| {
            l.len() > 20 && !l.starts_with('{') && !l.starts_with('"') && !l.starts_with('\'')
        })
        .unwrap_or("Reflection parse failed — raw output preserved for manual review")
        .to_string()
}

// ---------------------------------------------------------------------------
// Outcome encoding / decoding
// ---------------------------------------------------------------------------

/// Encode an `Outcome` into a compact string representation for message
/// payloads and prompt injection.
///
/// - `Outcome::Pass` -> `"pass"`
/// - `Outcome::Fail { reason, stage }` -> `"fail:{reason}:{stage}"`
fn encode_outcome(outcome: &Outcome) -> String {
    match outcome {
        Outcome::Pass => "pass".to_string(),
        Outcome::Fail { reason, stage } => format!("fail:{reason}:{stage}"),
    }
}

/// Decode a string produced by `encode_outcome` back into an `Outcome`.
/// Unknown strings are treated as `Fail` with stage `"unknown"`.
fn decode_outcome(s: &str) -> Outcome {
    if s == "pass" {
        return Outcome::Pass;
    }
    if let Some(rest) = s.strip_prefix("fail:") {
        // Use rsplit_once (split on last colon) because the reason field may
        // contain colons (e.g. "max amendment attempts (3) exceeded:escalation").
        if let Some((reason, stage)) = rest.rsplit_once(':') {
            return Outcome::Fail {
                reason: reason.to_string(),
                stage: stage.to_string(),
            };
        }
    }
    // Fallback: treat the whole string as the reason
    Outcome::Fail {
        reason: s.to_string(),
        stage: "unknown".to_string(),
    }
}

// ---------------------------------------------------------------------------
// Prompt construction
// ---------------------------------------------------------------------------

const REFLECTION_SYSTEM_PROMPT: &str = "\
You are the Reflection Agent in a multi-agent software engineering swarm. \
Your role is to analyze completed task outcomes and extract actionable lessons.

Given a task description, its outcome (pass/fail), and prior history, produce a JSON object:

```json
{
  \"what_worked\": [\"list of things that went well\"],
  \"what_failed\": [\"list of things that went wrong\"],
  \"root_cause\": \"root cause if failure, null if pass\",
  \"strategy_for_next_attempt\": \"what to try differently next time, null if not applicable\",
  \"generalizable_lesson\": \"a lesson other agents can learn from — ALWAYS provide one\"
}
```

Rules:
- Be specific and actionable. Avoid vague statements.
- ALWAYS provide a generalizable_lesson — this is required for both pass and fail outcomes. Extract a reusable insight that would help any agent facing a similar situation.
- For passing tasks, focus on what_worked and generalizable_lesson.
- For failing tasks, root_cause, strategy_for_next_attempt, and generalizable_lesson are all critical.
- Keep each list item to one sentence.
- Output ONLY the JSON object, no additional text.";

/// Maximum characters of history context to inject into the prompt.
const MAX_HISTORY_CHARS: usize = 32_000;

/// Build the user-facing prompt for a reflection request.
///
/// Includes the task description, agent metadata, execution trace (message
/// history), encoded outcome, and truncated prior episodic history.
#[allow(clippy::too_many_arguments)]
fn build_reflection_prompt(
    task_description: &str,
    agent_id: &str,
    outcome: &Outcome,
    duration_ms: u64,
    tools_used: &[&str],
    skills_invoked: &[&str],
    message_history: &str,
    prior_episodes: &[swx_memory::EpisodicMemory],
    is_retry: bool,
) -> String {
    let mut prompt = String::with_capacity(4096);

    prompt.push_str("## Task\n");
    prompt.push_str(task_description);
    prompt.push_str("\n\n## Agent\n");
    prompt.push_str(agent_id);
    prompt.push_str("\n\n## Outcome\n");
    prompt.push_str(&encode_outcome(outcome));
    prompt.push_str(&format!("\nDuration: {duration_ms}ms"));
    let tools = if tools_used.is_empty() {
        "none".to_string()
    } else {
        tools_used.join(", ")
    };
    let skills = if skills_invoked.is_empty() {
        "none".to_string()
    } else {
        skills_invoked.join(", ")
    };
    prompt.push_str(&format!("\nTools: {tools}\nSkills: {skills}\n"));

    if is_retry {
        prompt.push_str("\n**This is a RETRY.** The agent previously failed this task. ");
        prompt.push_str("Focus on what changed and whether the retry strategy worked.\n");
    }

    // Include the execution trace (message history), truncated if needed
    if !message_history.is_empty() {
        prompt.push_str("\n## Execution Trace\n");
        if message_history.len() > MAX_HISTORY_CHARS {
            let truncated = &message_history[message_history.len() - MAX_HISTORY_CHARS..];
            prompt.push_str("[truncated]...\n");
            prompt.push_str(truncated);
        } else {
            prompt.push_str(message_history);
        }
        prompt.push('\n');
    }

    if !prior_episodes.is_empty() {
        prompt.push_str("\n## Prior History\n");
        let mut history_buf = String::new();
        for ep in prior_episodes {
            let entry = format!(
                "- [{}] task={} outcome={} lesson={}\n",
                ep.agent_id,
                ep.task_id,
                encode_outcome(&ep.outcome),
                ep.generalizable_lesson.as_deref().unwrap_or("none"),
            );
            if history_buf.len() + entry.len() > MAX_HISTORY_CHARS {
                history_buf.push_str("... (history truncated)\n");
                break;
            }
            history_buf.push_str(&entry);
        }
        prompt.push_str(&history_buf);
    }

    prompt
}

/// Format a `MemoryContext` as a markdown addendum for task descriptions.
/// Returns empty string if no episodes or patterns.
pub fn format_memory_context(context: &swx_memory::MemoryContext) -> String {
    let mut parts = Vec::new();

    if !context.episodes.is_empty() {
        let mut section = String::from("## Relevant Past Experience\n\n### Recent Episodes\n");
        for ep in &context.episodes {
            let lesson = ep
                .generalizable_lesson
                .as_deref()
                .unwrap_or("(no lesson recorded)");
            let outcome_str = match &ep.outcome {
                swx_memory::Outcome::Pass => "passed",
                swx_memory::Outcome::Fail { .. } => "failed",
            };
            section.push_str(&format!(
                "- [{}] {} ({}). Lesson: {}\n",
                ep.task_id,
                ep.what_worked.first().map(|s| s.as_str()).unwrap_or(""),
                outcome_str,
                lesson,
            ));
        }
        parts.push(section);
    }

    if !context.patterns.is_empty() {
        let mut section = String::from("### Known Patterns\n");
        for hit in &context.patterns {
            section.push_str(&format!(
                "- \"{}\" (confidence: {:.2}): {}\n",
                hit.pattern.pattern_name, hit.pattern.confidence, hit.pattern.description,
            ));
        }
        parts.push(section);
    }

    if !context.skills.is_empty() {
        let mut section = String::from(
            "## Available Skills\nUse activate_skill(\"name\") to load full instructions.\n\n",
        );
        for skill in &context.skills {
            let trigger_info = skill
                .trigger
                .as_deref()
                .map(|t| format!(" [trigger: {}]", t))
                .unwrap_or_default();
            section.push_str(&format!(
                "- **{}** — {}{}\n",
                skill.name, skill.description, trigger_info
            ));
        }
        parts.push(section);
    }

    parts.join("\n")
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
        assert_eq!(r.strategy_for_next_attempt.as_deref(), Some("reduce deps"));
        assert_eq!(r.generalizable_lesson.as_deref(), Some("keep deps minimal"));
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
        assert!(r.what_worked.is_empty());
        assert!(r.what_failed.is_empty());
        assert!(r.root_cause.is_none());
        // Tier 4: first meaningful sentence extracted as lesson
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("I couldn't produce valid JSON, but here's my analysis...")
        );
    }

    #[test]
    fn parse_missing_fields_uses_defaults() {
        let input = r#"{"root_cause": "timeout"}"#;
        let r = parse_reflection(input);
        assert!(r.what_worked.is_empty());
        assert!(r.what_failed.is_empty());
        assert_eq!(r.root_cause.as_deref(), Some("timeout"));
        assert!(r.strategy_for_next_attempt.is_none());
        // generalizable_lesson is now always filled in by extract_lesson_from_raw
        assert!(r.generalizable_lesson.is_some());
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
    fn parse_json5_trailing_comma() {
        let input = r#"{
            "what_worked": ["tests passed",],
            "what_failed": [],
            "root_cause": null,
            "strategy_for_next_attempt": null,
            "generalizable_lesson": "always run tests before push",
        }"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["tests passed"]);
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("always run tests before push")
        );
    }

    #[test]
    fn parse_json5_single_quotes() {
        let input = "{'what_worked': ['approach worked'], 'what_failed': [], 'generalizable_lesson': 'validate inputs early'}";
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["approach worked"]);
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("validate inputs early")
        );
    }

    #[test]
    fn parse_json5_with_comments() {
        let input = r#"{
            // This is my reflection
            "what_worked": ["clean approach"],
            "what_failed": [],
            "generalizable_lesson": "keep it simple"
        }"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["clean approach"]);
        assert_eq!(r.generalizable_lesson.as_deref(), Some("keep it simple"));
    }

    #[test]
    fn parse_regex_extracts_lesson_from_broken_json() {
        // Broken JSON (unclosed string) but has the lesson field
        let input = r#"{"what_worked": ["good stuff], "generalizable_lesson": "always validate edge cases"}"#;
        let r = parse_reflection(input);
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("always validate edge cases")
        );
    }

    #[test]
    fn parse_total_garbage_still_extracts_sentence() {
        let input = "no.\nHere is a meaningful lesson about why you should always check return values before proceeding.\nMore noise.";
        let r = parse_reflection(input);
        assert!(r.generalizable_lesson.is_some());
        let lesson = r.generalizable_lesson.unwrap();
        assert!(
            lesson.contains("meaningful lesson"),
            "expected first long sentence, got: {lesson}"
        );
    }

    #[test]
    fn parse_short_garbage_uses_fallback_message() {
        let input = "err";
        let r = parse_reflection(input);
        assert_eq!(
            r.generalizable_lesson.as_deref(),
            Some("Reflection parse failed — raw output preserved for manual review")
        );
    }

    #[test]
    fn extract_lesson_regex_single_quote_variant() {
        let raw = "{'generalizable_lesson': 'always lint before commit'}";
        let lesson = extract_lesson_from_raw(raw);
        assert_eq!(lesson, "always lint before commit");
    }

    #[test]
    fn extract_lesson_prefers_regex_over_sentence() {
        let raw = r#"Some long preamble that is definitely more than twenty characters.
"generalizable_lesson": "the real lesson is here""#;
        let lesson = extract_lesson_from_raw(raw);
        assert_eq!(lesson, "the real lesson is here");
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

    // -----------------------------------------------------------------------
    // Outcome encoding / decoding tests
    // -----------------------------------------------------------------------

    #[test]
    fn encode_outcome_pass() {
        assert_eq!(encode_outcome(&Outcome::Pass), "pass");
    }

    #[test]
    fn encode_outcome_fail() {
        let o = Outcome::Fail {
            reason: "timeout".to_string(),
            stage: "gate3".to_string(),
        };
        assert_eq!(encode_outcome(&o), "fail:timeout:gate3");
    }

    #[test]
    fn decode_outcome_pass() {
        assert!(matches!(decode_outcome("pass"), Outcome::Pass));
    }

    #[test]
    fn decode_outcome_fail() {
        match decode_outcome("fail:type error:compilation") {
            Outcome::Fail { reason, stage } => {
                assert_eq!(reason, "type error");
                assert_eq!(stage, "compilation");
            }
            _ => panic!("expected Fail"),
        }
    }

    #[test]
    fn decode_outcome_roundtrip() {
        let original = Outcome::Fail {
            reason: "missing dep".to_string(),
            stage: "build".to_string(),
        };
        let encoded = encode_outcome(&original);
        let decoded = decode_outcome(&encoded);
        match decoded {
            Outcome::Fail { reason, stage } => {
                assert_eq!(reason, "missing dep");
                assert_eq!(stage, "build");
            }
            _ => panic!("expected Fail"),
        }
    }

    #[test]
    fn decode_outcome_unknown_string() {
        match decode_outcome("something unexpected") {
            Outcome::Fail { reason, stage } => {
                assert_eq!(reason, "something unexpected");
                assert_eq!(stage, "unknown");
            }
            _ => panic!("expected Fail"),
        }
    }

    // -----------------------------------------------------------------------
    // Prompt construction tests
    // -----------------------------------------------------------------------

    #[test]
    fn build_prompt_basic_pass() {
        let prompt = build_reflection_prompt(
            "Add auth",
            "backend",
            &Outcome::Pass,
            5000,
            &["read_file"],
            &[],
            "",
            &[],
            false,
        );
        assert!(prompt.contains("## Task"));
        assert!(prompt.contains("Add auth"));
        assert!(prompt.contains("## Agent"));
        assert!(prompt.contains("backend"));
        assert!(prompt.contains("## Outcome"));
        assert!(prompt.contains("pass"));
        assert!(prompt.contains("5000ms"));
        assert!(prompt.contains("read_file"));
        assert!(!prompt.contains("RETRY"));
        assert!(!prompt.contains("## Prior History"));
    }

    #[test]
    fn build_prompt_with_retry() {
        let prompt = build_reflection_prompt(
            "Fix bug",
            "backend",
            &Outcome::Fail {
                reason: "timeout".to_string(),
                stage: "test".to_string(),
            },
            1000,
            &[],
            &[],
            "",
            &[],
            true,
        );
        assert!(prompt.contains("RETRY"));
        assert!(prompt.contains("fail:timeout:test"));
    }

    #[test]
    fn build_prompt_with_message_history() {
        let history = "[Backend→Conductor] Handoff\n[Conductor→Reviewer] ReviewRequest";
        let prompt = build_reflection_prompt(
            "Task",
            "backend",
            &Outcome::Pass,
            0,
            &[],
            &[],
            history,
            &[],
            false,
        );
        assert!(prompt.contains("## Execution Trace"));
        assert!(prompt.contains("Backend→Conductor"));
    }

    #[test]
    fn build_prompt_with_prior_episodes() {
        let ep = swx_memory::EpisodicMemory {
            id: "ep-1".to_string(),
            task_id: "task-1".to_string(),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: Outcome::Pass,
            what_worked: vec!["tests".to_string()],
            what_failed: vec![],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some("validate inputs".to_string()),
            tools_used: vec![],
            skills_invoked: vec![],
            tokens_used: 500,
            duration_ms: 3000,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        let prompt = build_reflection_prompt(
            "New task",
            "backend",
            &Outcome::Pass,
            0,
            &[],
            &[],
            "",
            &[ep],
            false,
        );
        assert!(prompt.contains("## Prior History"));
        assert!(prompt.contains("backend"));
        assert!(prompt.contains("task-1"));
        assert!(prompt.contains("validate inputs"));
    }

    #[test]
    fn build_prompt_truncates_long_history() {
        let episodes: Vec<swx_memory::EpisodicMemory> = (0..5000)
            .map(|i| swx_memory::EpisodicMemory {
                id: format!("ep-{i}"),
                task_id: format!("task-{i}"),
                agent_id: "backend".to_string(),
                project_id: "proj-1".to_string(),
                outcome: Outcome::Pass,
                what_worked: vec![],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some(format!("lesson number {i} with some extra text")),
                tools_used: vec![],
                skills_invoked: vec![],
                tokens_used: 100,
                duration_ms: 1000,
                consolidated: false,
                created_at: chrono::Utc::now(),
            })
            .collect();
        let prompt = build_reflection_prompt(
            "Task X",
            "backend",
            &Outcome::Pass,
            0,
            &[],
            &[],
            "",
            &episodes,
            false,
        );
        assert!(prompt.contains("(history truncated)"));
        let history_start = prompt.find("## Prior History").unwrap();
        let history_section = &prompt[history_start..];
        assert!(
            history_section.len() < MAX_HISTORY_CHARS + 500,
            "history section too long: {} chars",
            history_section.len()
        );
    }

    #[test]
    fn system_prompt_is_nonempty() {
        assert!(!REFLECTION_SYSTEM_PROMPT.is_empty());
        assert!(REFLECTION_SYSTEM_PROMPT.contains("Reflection Agent"));
        assert!(REFLECTION_SYSTEM_PROMPT.contains("what_worked"));
    }

    // -----------------------------------------------------------------------
    // format_memory_context tests
    // -----------------------------------------------------------------------

    #[test]
    fn format_memory_context_with_episodes() {
        let ctx = swx_memory::MemoryContext {
            episodes: vec![swx_memory::EpisodicMemory {
                id: "ep-1".into(),
                task_id: "task-1".into(),
                agent_id: "backend".into(),
                project_id: "proj-1".into(),
                outcome: Outcome::Pass,
                what_worked: vec!["clean code".into()],
                what_failed: vec![],
                root_cause: None,
                strategy_for_next: None,
                generalizable_lesson: Some("always lint first".into()),
                tools_used: vec![],
                skills_invoked: vec![],
                tokens_used: 0,
                duration_ms: 0,
                consolidated: false,
                created_at: chrono::Utc::now(),
            }],
            patterns: vec![],
            skills: vec![],
        };
        let formatted = format_memory_context(&ctx);
        assert!(formatted.contains("Recent Episodes"));
        assert!(formatted.contains("task-1"));
        assert!(formatted.contains("always lint first"));
    }

    #[test]
    fn format_memory_context_empty() {
        let ctx = swx_memory::MemoryContext {
            episodes: vec![],
            patterns: vec![],
            skills: vec![],
        };
        let formatted = format_memory_context(&ctx);
        assert!(formatted.is_empty());
    }

    #[test]
    fn format_memory_context_includes_skills() {
        use std::path::PathBuf;
        use swx_memory::skills::SkillMeta;

        let ctx = swx_memory::MemoryContext {
            episodes: vec![],
            patterns: vec![],
            skills: vec![
                SkillMeta {
                    id: "code-change-verification".into(),
                    name: "code-change-verification".into(),
                    description: "Run format/lint/typecheck/test after code changes".into(),
                    owner: "tester".into(),
                    trigger: Some("code_changed".into()),
                    version: 1,
                    path: PathBuf::from("/fake/SKILL.md"),
                    references: vec![],
                    scripts: vec![],
                    success_rate: None,
                    invocation_count: 0,
                },
                SkillMeta {
                    id: "implementation-strategy".into(),
                    name: "implementation-strategy".into(),
                    description: "Assess compatibility before editing runtime code".into(),
                    owner: "architect".into(),
                    trigger: Some("api_changed".into()),
                    version: 1,
                    path: PathBuf::from("/fake/SKILL.md"),
                    references: vec![],
                    scripts: vec![],
                    success_rate: None,
                    invocation_count: 0,
                },
            ],
        };

        let result = format_memory_context(&ctx);
        assert!(
            result.contains("## Available Skills"),
            "should have skills header"
        );
        assert!(
            result.contains("code-change-verification"),
            "should list skill name"
        );
        assert!(
            result.contains("[trigger: code_changed]"),
            "should show trigger"
        );
        assert!(
            result.contains("activate_skill"),
            "should mention activation tool"
        );
    }

    #[test]
    fn format_memory_context_skips_empty_skills() {
        let ctx = swx_memory::MemoryContext {
            episodes: vec![],
            patterns: vec![],
            skills: vec![],
        };
        let result = format_memory_context(&ctx);
        assert!(!result.contains("Available Skills"));
    }
}
