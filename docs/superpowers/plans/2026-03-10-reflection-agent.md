# ReflectionAgent Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the ReflectionAgent actor that generates structured self-critiques after task completion and failed attempts, storing them as episodic memories via swx-memory.

**Architecture:** New `evolve/` module in swx-actors with a ReflectionAgent that receives ReflectionRequest messages from the Conductor. Two trigger points: Gate 3 failure/amend cycle (is_retry=true) and terminal state (is_retry=false). Memory context injection prepends relevant past experience to task dispatch.

**Tech Stack:** Rust, tokio, swx-core (message types), swx-store (SharedStore), swx-memory (EpisodicStore), swx-llm (LlmGateway), serde_json (LLM response parsing)

**Spec:** `docs/superpowers/specs/2026-03-10-reflection-agent-design.md`

---

## Chunk 1: Message Types and Module Scaffold

### Task 1: Add ReflectionRequest/ReflectionComplete message types to swx-core

**Files:**
- Modify: `crates/swx-core/src/message.rs:44-84`
- Test: `crates/swx-core/src/message.rs` (existing test module)

- [ ] **Step 1: Write failing tests for new message types**

Add to the existing test module in `crates/swx-core/src/message.rs`:

```rust
#[test]
fn reflection_request_payload_serde() {
    let payload = MessagePayload::ReflectionRequest {
        task_description: "Add auth middleware".into(),
        agent_id: "backend".into(),
        outcome: "pass".into(),
        project_id: "proj-1".into(),
        tools_used: vec!["read_file".into(), "write_file".into()],
        skills_invoked: vec![],
        duration_ms: 5000,
        tokens_used: 1200,
        is_retry: false,
    };
    let json = serde_json::to_string(&payload).unwrap();
    assert!(json.contains("\"type\":\"reflection_request\""));
    let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
    if let MessagePayload::ReflectionRequest { task_description, is_retry, .. } = parsed {
        assert_eq!(task_description, "Add auth middleware");
        assert!(!is_retry);
    } else {
        panic!("expected ReflectionRequest payload");
    }
}

#[test]
fn reflection_complete_payload_serde() {
    let payload = MessagePayload::ReflectionComplete {
        episode_id: "01ABCDEF".into(),
    };
    let json = serde_json::to_string(&payload).unwrap();
    assert!(json.contains("\"type\":\"reflection_complete\""));
    let parsed: MessagePayload = serde_json::from_str(&json).unwrap();
    if let MessagePayload::ReflectionComplete { episode_id } = parsed {
        assert_eq!(episode_id, "01ABCDEF");
    } else {
        panic!("expected ReflectionComplete payload");
    }
}

#[test]
fn reflection_request_message_roundtrip() {
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        TaskId::new(),
        MessagePayload::ReflectionRequest {
            task_description: "test".into(),
            agent_id: "backend".into(),
            outcome: "fail:timeout:gate3".into(),
            project_id: "proj-1".into(),
            tools_used: vec![],
            skills_invoked: vec![],
            duration_ms: 0,
            tokens_used: 0,
            is_retry: true,
        },
    );
    let json = serde_json::to_string(&msg).unwrap();
    let parsed: Message = serde_json::from_str(&json).unwrap();
    assert_eq!(msg.id, parsed.id);
    assert!(matches!(parsed.kind, MessageKind::ReflectionRequest));
}
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core -- reflection`
Expected: FAIL — `ReflectionRequest` and `ReflectionComplete` variants don't exist

- [ ] **Step 3: Add message type variants**

In `crates/swx-core/src/message.rs`, add to `MessageKind` enum (after `ReviewRequest`):

```rust
ReflectionRequest,
ReflectionComplete,
```

Add to `MessagePayload` enum (after `ReviewRequest` variant):

```rust
ReflectionRequest {
    task_description: String,
    agent_id: String,
    outcome: String,
    project_id: String,
    #[serde(default)]
    tools_used: Vec<String>,
    #[serde(default)]
    skills_invoked: Vec<String>,
    #[serde(default)]
    duration_ms: u64,
    #[serde(default)]
    tokens_used: u64,
    #[serde(default)]
    is_retry: bool,
},
ReflectionComplete {
    episode_id: String,
},
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-core`
Expected: ALL PASS

- [ ] **Step 5: Commit**

```bash
git add crates/swx-core/src/message.rs
git commit -m "feat(swx-core): add ReflectionRequest/ReflectionComplete message types"
```

### Task 2: Create evolve module scaffold and ReflectionAgent struct

**Files:**
- Create: `crates/swx-actors/src/evolve/mod.rs`
- Create: `crates/swx-actors/src/evolve/reflection.rs`
- Modify: `crates/swx-actors/src/lib.rs`
- Modify: `crates/swx-actors/Cargo.toml`

- [ ] **Step 1: Write a failing compile test**

Add a test file `crates/swx-actors/tests/reflection_test.rs`:

```rust
use swx_actors::evolve::ReflectionAgent;

#[test]
fn reflection_agent_exists() {
    // Just verifying the type is publicly accessible
    let _: fn() -> &'static str = || std::any::type_name::<ReflectionAgent>();
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test reflection_test`
Expected: FAIL — `evolve` module doesn't exist

- [ ] **Step 3: Add swx-memory and swx-index dependencies to swx-actors**

In `crates/swx-actors/Cargo.toml`, add to `[dependencies]`:

```toml
swx-memory = { path = "../swx-memory" }
swx-index = { path = "../swx-index" }
```

- [ ] **Step 4: Create evolve module files**

Create `crates/swx-actors/src/evolve/mod.rs`:

```rust
pub mod reflection;

pub use reflection::ReflectionAgent;
```

Create `crates/swx-actors/src/evolve/reflection.rs`:

```rust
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
    pub fn new(gateway: Arc<LlmGateway>, store: SharedStore) -> Result<Self, swx_memory::MemoryError> {
        let episodic = EpisodicStore::new(store.clone())?;
        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            episodic,
        })
    }
}
```

- [ ] **Step 5: Register evolve module in lib.rs**

In `crates/swx-actors/src/lib.rs`, add:

```rust
pub mod evolve;
```

- [ ] **Step 6: Run test to verify it passes**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test reflection_test`
Expected: PASS

- [ ] **Step 7: Verify full workspace builds**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace 2>&1 | tail -5`
Expected: ALL PASS

- [ ] **Step 8: Commit**

```bash
git add crates/swx-actors/src/evolve/ crates/swx-actors/src/lib.rs crates/swx-actors/Cargo.toml crates/swx-actors/tests/reflection_test.rs
git commit -m "feat(swx-actors): add evolve module scaffold with ReflectionAgent struct"
```

## Chunk 2: ReflectionAgent Core Logic

### Task 3: Implement LLM response parsing

**Files:**
- Modify: `crates/swx-actors/src/evolve/reflection.rs`

- [ ] **Step 1: Write failing tests for response parsing**

Add to `crates/swx-actors/src/evolve/reflection.rs`:

```rust
/// Parsed reflection from LLM response.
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

/// Parse LLM response text into a ParsedReflection.
/// Falls back to storing raw text as a single what_worked entry on parse failure.
fn parse_reflection(text: &str) -> ParsedReflection {
    // Try to extract JSON from the response (LLM may include markdown fences)
    let json_str = extract_json(text);
    match serde_json::from_str::<ParsedReflection>(&json_str) {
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

/// Extract JSON object from text that may contain markdown fences.
fn extract_json(text: &str) -> String {
    // Try to find ```json ... ``` block first
    if let Some(start) = text.find("```json") {
        let after_fence = &text[start + 7..];
        if let Some(end) = after_fence.find("```") {
            return after_fence[..end].trim().to_string();
        }
    }
    // Try to find ``` ... ``` block
    if let Some(start) = text.find("```") {
        let after_fence = &text[start + 3..];
        if let Some(end) = after_fence.find("```") {
            return after_fence[..end].trim().to_string();
        }
    }
    // Try to find { ... } directly
    if let Some(start) = text.find('{') {
        if let Some(end) = text.rfind('}') {
            return text[start..=end].to_string();
        }
    }
    text.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_valid_json() {
        let input = r#"{"what_worked":["tests passed"],"what_failed":["slow build"],"root_cause":"missing cache","strategy_for_next_attempt":"enable cargo cache","generalizable_lesson":"always cache deps"}"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["tests passed"]);
        assert_eq!(r.what_failed, vec!["slow build"]);
        assert_eq!(r.root_cause.as_deref(), Some("missing cache"));
        assert_eq!(r.strategy_for_next_attempt.as_deref(), Some("enable cargo cache"));
        assert_eq!(r.generalizable_lesson.as_deref(), Some("always cache deps"));
    }

    #[test]
    fn parse_json_in_markdown_fences() {
        let input = "Here's my analysis:\n```json\n{\"what_worked\":[\"good tests\"],\"what_failed\":[]}\n```\n";
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["good tests"]);
        assert!(r.what_failed.is_empty());
    }

    #[test]
    fn parse_malformed_json_falls_back() {
        let input = "This is not JSON at all, just a plain text reflection.";
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec![input.to_string()]);
        assert!(r.what_failed.is_empty());
        assert!(r.root_cause.is_none());
    }

    #[test]
    fn parse_json_with_missing_fields() {
        let input = r#"{"what_worked":["ok"]}"#;
        let r = parse_reflection(input);
        assert_eq!(r.what_worked, vec!["ok"]);
        assert!(r.what_failed.is_empty());
        assert!(r.root_cause.is_none());
    }

    #[test]
    fn parse_json_with_extra_fields_ignored() {
        let input = r#"{"what_worked":[],"what_failed":[],"extra_field":"ignored","difficulty_rating":3}"#;
        let r = parse_reflection(input);
        assert!(r.what_worked.is_empty());
    }
}
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- reflection`
Expected: ALL PASS (these are unit tests with no external deps)

- [ ] **Step 3: Commit**

```bash
git add crates/swx-actors/src/evolve/reflection.rs
git commit -m "feat(swx-actors): add LLM reflection response parsing with JSON extraction"
```

### Task 4: Implement prompt construction and outcome encoding

**Files:**
- Modify: `crates/swx-actors/src/evolve/reflection.rs`

- [ ] **Step 1: Write failing tests for prompt and outcome helpers**

Add to the test module in `reflection.rs`:

```rust
#[test]
fn outcome_encoding_pass() {
    let outcome = encode_outcome(&swx_memory::Outcome::Pass);
    assert_eq!(outcome, "pass");
}

#[test]
fn outcome_encoding_fail() {
    let outcome = encode_outcome(&swx_memory::Outcome::Fail {
        reason: "timeout".into(),
        stage: "gate3".into(),
    });
    assert_eq!(outcome, "fail:timeout:gate3");
}

#[test]
fn outcome_decoding_pass() {
    let outcome = decode_outcome("pass");
    assert!(matches!(outcome, swx_memory::Outcome::Pass));
}

#[test]
fn outcome_decoding_fail() {
    let outcome = decode_outcome("fail:timeout:gate3");
    if let swx_memory::Outcome::Fail { reason, stage } = outcome {
        assert_eq!(reason, "timeout");
        assert_eq!(stage, "gate3");
    } else {
        panic!("expected Fail");
    }
}

#[test]
fn prompt_construction() {
    let prompt = build_reflection_prompt(
        "Add auth middleware",
        "backend",
        "pass",
        5000,
        &["read_file", "write_file"],
        &["code-change-verification"],
        "msg1: hello\nmsg2: done",
    );
    assert!(prompt.contains("Add auth middleware"));
    assert!(prompt.contains("backend"));
    assert!(prompt.contains("pass"));
    assert!(prompt.contains("5000ms"));
    assert!(prompt.contains("read_file, write_file"));
    assert!(prompt.contains("code-change-verification"));
    assert!(prompt.contains("msg1: hello"));
}

#[test]
fn prompt_truncation() {
    let long_history = "x".repeat(40000); // > 32000 char limit
    let prompt = build_reflection_prompt(
        "task", "agent", "pass", 100, &[], &[], &long_history,
    );
    assert!(prompt.len() < 40000); // Should be truncated
    assert!(prompt.contains("[truncated]"));
}
```

- [ ] **Step 2: Implement outcome encoding/decoding and prompt construction**

Add to `crates/swx-actors/src/evolve/reflection.rs` (above the test module):

```rust
/// Maximum characters for message history in the reflection prompt.
const MAX_HISTORY_CHARS: usize = 32000;

fn encode_outcome(outcome: &swx_memory::Outcome) -> String {
    match outcome {
        swx_memory::Outcome::Pass => "pass".to_string(),
        swx_memory::Outcome::Fail { reason, stage } => format!("fail:{reason}:{stage}"),
    }
}

fn decode_outcome(s: &str) -> swx_memory::Outcome {
    if s == "pass" {
        swx_memory::Outcome::Pass
    } else if let Some(rest) = s.strip_prefix("fail:") {
        let (reason, stage) = rest.split_once(':').unwrap_or((rest, "unknown"));
        swx_memory::Outcome::Fail {
            reason: reason.to_string(),
            stage: stage.to_string(),
        }
    } else {
        swx_memory::Outcome::Fail {
            reason: s.to_string(),
            stage: "unknown".to_string(),
        }
    }
}

const REFLECTION_SYSTEM_PROMPT: &str = "You are a reflection analyst for an AI agent swarm. Analyze task execution traces and produce structured self-critiques as JSON.";

fn build_reflection_prompt(
    task_description: &str,
    agent_id: &str,
    outcome: &str,
    duration_ms: u64,
    tools_used: &[&str],
    skills_invoked: &[&str],
    message_history: &str,
) -> String {
    let tools = if tools_used.is_empty() { "none".to_string() } else { tools_used.join(", ") };
    let skills = if skills_invoked.is_empty() { "none".to_string() } else { skills_invoked.join(", ") };

    let history = if message_history.len() > MAX_HISTORY_CHARS {
        let truncated = &message_history[message_history.len() - MAX_HISTORY_CHARS..];
        format!("[truncated]...{truncated}")
    } else {
        message_history.to_string()
    };

    format!(
        "Analyze the following task execution trace and produce a structured self-critique.\n\n\
         Task: {task_description}\n\
         Agent: {agent_id}\n\
         Outcome: {outcome}\n\
         Duration: {duration_ms}ms\n\
         Tools used: {tools}\n\
         Skills invoked: {skills}\n\n\
         Message history:\n{history}\n\n\
         Respond with JSON only:\n\
         {{\n\
           \"what_worked\": [\"...\"],\n\
           \"what_failed\": [\"...\"],\n\
           \"root_cause\": \"...\" or null,\n\
           \"strategy_for_next_attempt\": \"...\" or null,\n\
           \"generalizable_lesson\": \"...\" or null\n\
         }}"
    )
}
```

- [ ] **Step 3: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- reflection`
Expected: ALL PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/evolve/reflection.rs
git commit -m "feat(swx-actors): add reflection prompt construction and outcome encoding"
```

### Task 5: Implement Actor trait for ReflectionAgent

**Files:**
- Modify: `crates/swx-actors/src/evolve/reflection.rs`

- [ ] **Step 1: Write failing integration test**

Add to `crates/swx-actors/tests/reflection_test.rs`:

```rust
use std::sync::Arc;
use swx_actors::actor::Actor;
use swx_actors::evolve::ReflectionAgent;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::db::Store;
use tokio::sync::Mutex;

fn mock_gateway_with_reflection() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![
        MockResponse::text(r#"{"what_worked":["clean implementation"],"what_failed":["slow tests"],"root_cause":"no caching","strategy_for_next_attempt":"add test cache","generalizable_lesson":"always cache test deps"}"#),
    ]).with_cycling(true));
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

#[tokio::test]
async fn reflection_agent_processes_request() {
    let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store.clone()).unwrap();

    // Insert a task so the agent can look it up
    let task_id = TaskId::new();
    {
        let s = store.lock().await;
        let task = swx_core::task::Task::new(
            "test".into(),
            "Add caching".into(),
            swx_core::id::ProjectId::new(),
        );
        // We need to use the same task_id, so we modify it
        let mut task = task;
        // TaskId is generated, we'll use whatever was generated
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Add caching layer".into(),
            agent_id: "backend".into(),
            outcome: "pass".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["read_file".into()],
            skills_invoked: vec![],
            duration_ms: 3000,
            tokens_used: 500,
            is_retry: false,
        },
    );

    let responses = agent.handle(msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    assert!(matches!(responses[0].kind, MessageKind::ReflectionComplete));
    if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
        assert!(!episode_id.is_empty());
    } else {
        panic!("expected ReflectionComplete payload");
    }

    // Verify episode was stored
    let ep = agent.episodic().get(
        if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
            episode_id
        } else { "" }
    ).await.unwrap();
    assert!(ep.is_some());
    let ep = ep.unwrap();
    assert_eq!(ep.what_worked, vec!["clean implementation"]);
    assert_eq!(ep.what_failed, vec!["slow tests"]);
    assert_eq!(ep.root_cause.as_deref(), Some("no caching"));
    assert_eq!(ep.strategy_for_next.as_deref(), Some("add test cache"));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test reflection_test -- reflection_agent_processes_request`
Expected: FAIL — Actor trait not implemented

- [ ] **Step 3: Implement Actor trait**

Update `crates/swx-actors/src/evolve/reflection.rs` — add `Actor` implementation:

```rust
use swx_core::message::{Message, MessageKind, MessagePayload};
use ulid::Ulid;
use chrono::Utc;

impl ReflectionAgent {
    /// Expose episodic store for testing.
    pub fn episodic(&self) -> &EpisodicStore { &self.episodic }
}

#[async_trait::async_trait]
impl crate::actor::Actor for ReflectionAgent {
    fn id(&self) -> AgentId { AgentId::Reflection }
    fn state(&self) -> AgentState { self.state }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let task_id = msg.task_ref;

        let (task_description, agent_id, outcome_str, project_id, tools_used, skills_invoked, duration_ms, tokens_used, _is_retry) = match &msg.payload {
            MessagePayload::ReflectionRequest {
                task_description, agent_id, outcome, project_id,
                tools_used, skills_invoked, duration_ms, tokens_used, is_retry,
            } => (
                task_description.clone(), agent_id.clone(), outcome.clone(),
                project_id.clone(), tools_used.clone(), skills_invoked.clone(),
                *duration_ms, *tokens_used, *is_retry,
            ),
            _ => return Ok(vec![]),
        };

        self.state = AgentState::Activated;
        tracing::info!(task = %task_id, agent = %agent_id, "generating reflection");

        // Fetch message history from store
        let message_history = {
            let store = self.store.lock().await;
            match store.get_messages_for_task(&task_id) {
                Ok(msgs) => msgs.iter()
                    .map(|m| format!("[{}→{}] {:?}: {:?}", m.from, m.to, m.kind, m.payload))
                    .collect::<Vec<_>>()
                    .join("\n"),
                Err(e) => {
                    tracing::warn!(error = %e, "failed to fetch message history");
                    String::new()
                }
            }
        };

        // Build prompt
        let tools_refs: Vec<&str> = tools_used.iter().map(|s| s.as_str()).collect();
        let skills_refs: Vec<&str> = skills_invoked.iter().map(|s| s.as_str()).collect();
        let prompt = build_reflection_prompt(
            &task_description, &agent_id, &outcome_str, duration_ms,
            &tools_refs, &skills_refs, &message_history,
        );

        // Call LLM
        let llm_response = match self.gateway.send(
            "reflection",
            &[
                swx_llm::types::LlmMessage { role: "system".into(), content: REFLECTION_SYSTEM_PROMPT.into() },
                swx_llm::types::LlmMessage { role: "user".into(), content: prompt },
            ],
        ).await {
            Ok(resp) => resp.content,
            Err(e) => {
                tracing::warn!(error = %e, task = %task_id, "LLM call failed for reflection");
                self.state = AgentState::Idle;
                return Ok(vec![]);
            }
        };

        // Parse response
        let parsed = parse_reflection(&llm_response);

        // Build EpisodicMemory
        let episode_id = Ulid::new().to_string();
        let episode = swx_memory::EpisodicMemory {
            id: episode_id.clone(),
            task_id: task_id.to_string(),
            agent_id: agent_id.clone(),
            project_id: project_id.clone(),
            outcome: decode_outcome(&outcome_str),
            what_worked: parsed.what_worked,
            what_failed: parsed.what_failed,
            root_cause: parsed.root_cause,
            strategy_for_next: parsed.strategy_for_next_attempt,
            generalizable_lesson: parsed.generalizable_lesson,
            tools_used,
            skills_invoked,
            tokens_used,
            duration_ms,
            consolidated: false,
            created_at: Utc::now(),
        };

        // Store
        if let Err(e) = self.episodic.record(&episode).await {
            tracing::error!(error = %e, task = %task_id, "failed to store reflection");
            self.state = AgentState::Idle;
            return Ok(vec![]);
        }

        tracing::info!(task = %task_id, episode = %episode_id, "reflection stored");
        self.state = AgentState::Idle;

        Ok(vec![Message::new(
            AgentId::Reflection,
            AgentId::Conductor,
            MessageKind::ReflectionComplete,
            task_id,
            MessagePayload::ReflectionComplete { episode_id },
        )])
    }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test reflection_test`
Expected: PASS

- [ ] **Step 5: Run all swx-actors tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors`
Expected: ALL PASS

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/evolve/reflection.rs crates/swx-actors/tests/reflection_test.rs
git commit -m "feat(swx-actors): implement Actor trait for ReflectionAgent with full reflection flow"
```

## Chunk 3: Conductor Integration

### Task 6: Add ReflectionAgent spawning and ReflectionRequest dispatch to Conductor

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Write failing test for reflection dispatch on Merged state**

Add to `crates/swx-actors/src/conductor.rs` test module:

```rust
#[tokio::test]
async fn conductor_sends_reflection_on_merged() {
    use std::time::Duration;

    let (conductor_handle, conductor_tx, mut event_rx, store) =
        setup_conductor_with_agents(ConductorConfig::default()).await;

    let task = insert_in_progress_task(&store).await;
    let task_id = task.id;

    // Send handoff (Gate3 will pass, reviewer will approve, task goes to Merged)
    let handoff_msg = Message::new(
        AgentId::Backend,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: "done".into(),
            artifacts: vec![Artifact {
                path: "src/lib.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("abc".into()),
                description: "impl".into(),
            }],
            limitations: vec![],
            next_focus: vec![],
            deviations: vec![],
            verification_report: None,
        }),
    );
    conductor_tx.send(handoff_msg).await.unwrap();

    // Check event bus for ReflectionRequest
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let mut found_reflection = false;
    while std::time::Instant::now() < deadline {
        match tokio::time::timeout(Duration::from_millis(100), event_rx.recv()).await {
            Ok(Ok(msg)) if matches!(msg.kind, MessageKind::ReflectionRequest) => {
                found_reflection = true;
                break;
            }
            _ => continue,
        }
    }

    assert!(found_reflection, "expected ReflectionRequest on event bus after task merged");

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- conductor_sends_reflection_on_merged`
Expected: FAIL — no ReflectionRequest sent

- [ ] **Step 3: Add reflection dispatch to Conductor**

In `crates/swx-actors/src/conductor.rs`:

1. Add a helper method to build and send ReflectionRequest:

```rust
/// Send a fire-and-forget ReflectionRequest to the ReflectionAgent.
async fn send_reflection_request(&self, task: &Task, outcome: &str, is_retry: bool) {
    if !self.agents.contains_key(&AgentId::Reflection) {
        return; // No ReflectionAgent registered, skip silently
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task.id,
        MessagePayload::ReflectionRequest {
            task_description: task.description.clone(),
            agent_id: task.agent.map(|a| a.to_string()).unwrap_or_default(),
            outcome: outcome.to_string(),
            project_id: task.project_id.to_string(),
            tools_used: vec![],  // Populated from message history in future enhancement
            skills_invoked: vec![],
            duration_ms: 0,
            tokens_used: 0,
            is_retry,
        },
    );
    self.route_to_agent(&msg).await;
}
```

2. In `advance_through_gate5`, after the task transitions to Merged, add:

```rust
// Send reflection for completed task
self.send_reflection_request(task, "pass", false).await;
```

3. In `handle_handoff`, when Gate 3 fails, add before the early return:

```rust
// Send reflection for failed attempt
self.send_reflection_request(&task, "fail:gate3_failed:gate3", true).await;
```

4. In `handle_amend`, before re-dispatching to the execution agent, add:

```rust
// Send reflection for the amend cycle (failed attempt)
self.send_reflection_request(&task, "fail:reviewer_feedback:review", true).await;
```

5. In `escalate_to_arbiter_hold`, after transitioning to ArbiterHold, add:

```rust
// Send reflection for escalation (terminal failure)
self.send_reflection_request(&task, &format!("fail:{}:escalation", reason), false).await;
```

6. In `handle_status`, add a match arm for `ReflectionComplete`:
```rust
(AgentId::Reflection, _) => {
    // ReflectionComplete — informational only, log it
    tracing::info!(task = %msg.task_ref, "reflection complete");
}
```

- [ ] **Step 4: Run the new test**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- conductor_sends_reflection_on_merged`
Expected: PASS

- [ ] **Step 5: Run all conductor tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- conductor`
Expected: ALL PASS

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(swx-actors): integrate ReflectionAgent into Conductor pipeline"
```

### Task 7: Add memory context injection to Conductor task dispatch

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

- [ ] **Step 1: Write test for context formatting**

Add a standalone formatting function test to `crates/swx-actors/src/evolve/reflection.rs`:

```rust
/// Format memory context as a markdown addendum for task descriptions.
pub fn format_memory_context(context: &swx_memory::MemoryContext) -> String {
    let mut parts = Vec::new();

    if !context.episodes.is_empty() {
        let mut section = String::from("## Relevant Past Experience\n\n### Recent Episodes\n");
        for ep in &context.episodes {
            let lesson = ep.generalizable_lesson.as_deref().unwrap_or("(no lesson recorded)");
            let outcome = match &ep.outcome {
                swx_memory::Outcome::Pass => "passed",
                swx_memory::Outcome::Fail { .. } => "failed",
            };
            section.push_str(&format!("- [{}] {} ({}). Lesson: {}\n", ep.task_id, ep.what_worked.first().unwrap_or(&String::new()), outcome, lesson));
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

    parts.join("\n")
}
```

And test:

```rust
#[test]
fn format_memory_context_with_episodes() {
    let ctx = swx_memory::MemoryContext {
        episodes: vec![swx_memory::EpisodicMemory {
            id: "ep-1".into(),
            task_id: "task-1".into(),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Pass,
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
```

- [ ] **Step 2: Run tests to verify they pass**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- format_memory`
Expected: PASS

- [ ] **Step 3: Add optional MemoryStore to Conductor**

In `crates/swx-actors/src/conductor.rs`:

1. Add `memory: Option<swx_memory::MemoryStore>` field to the Conductor struct
2. Add `pub fn set_memory_store(&mut self, memory: swx_memory::MemoryStore)` setter
3. In `handle_task_assign`, before forwarding to the classified agent, if memory is available:

```rust
// Inject memory context if available
let mut description = description;
if let Some(ref memory) = self.memory {
    let agent_str = target.to_string();
    let project_str = task.project_id.to_string();
    match memory.context_for_task(&description, &agent_str, &project_str, 5, 3).await {
        Ok(ctx) => {
            let context_text = crate::evolve::reflection::format_memory_context(&ctx);
            if !context_text.is_empty() {
                description = format!("{context_text}\n\n---\n\n{description}");
            }
        }
        Err(e) => {
            tracing::warn!(error = %e, "failed to fetch memory context");
        }
    }
}
```

4. Similarly in `handle_amend`, before re-dispatching.

- [ ] **Step 4: Run all conductor tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors -- conductor`
Expected: ALL PASS (existing tests don't set memory, so it's None and skipped)

- [ ] **Step 5: Run full workspace tests**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace 2>&1 | tail -5`
Expected: ALL PASS

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/evolve/reflection.rs crates/swx-actors/src/conductor.rs
git commit -m "feat(swx-actors): add memory context injection to Conductor task dispatch"
```

## Chunk 4: Integration Tests and Cleanup

### Task 8: Add end-to-end reflection integration test

**Files:**
- Modify: `crates/swx-actors/tests/reflection_test.rs`

- [ ] **Step 1: Write full integration test**

Add to `crates/swx-actors/tests/reflection_test.rs`:

```rust
#[tokio::test]
async fn reflection_full_lifecycle() {
    // 1. Create store, gateway, reflection agent
    let store = Arc::new(Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store.clone()).unwrap();

    // 2. Send ReflectionRequest for a failed attempt (is_retry=true)
    let task_id = TaskId::new();
    let retry_msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Build user API".into(),
            agent_id: "backend".into(),
            outcome: "fail:gate3_failed:gate3".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["write_file".into()],
            skills_invoked: vec!["code-change-verification".into()],
            duration_ms: 10000,
            tokens_used: 2000,
            is_retry: true,
        },
    );
    let responses = agent.handle(retry_msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    let retry_episode_id = if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
        episode_id.clone()
    } else { panic!("expected ReflectionComplete") };

    // 3. Send ReflectionRequest for terminal state (is_retry=false)
    let terminal_msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Build user API".into(),
            agent_id: "backend".into(),
            outcome: "pass".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["write_file".into(), "run_command".into()],
            skills_invoked: vec![],
            duration_ms: 15000,
            tokens_used: 3000,
            is_retry: false,
        },
    );
    let responses = agent.handle(terminal_msg).await.unwrap();
    assert_eq!(responses.len(), 1);

    // 4. Verify both episodes stored
    let retry_ep = agent.episodic().get(&retry_episode_id).await.unwrap().unwrap();
    assert!(matches!(retry_ep.outcome, swx_memory::Outcome::Fail { .. }));
    assert_eq!(retry_ep.tools_used, vec!["write_file"]);
    assert_eq!(retry_ep.skills_invoked, vec!["code-change-verification"]);

    // 5. Verify episode count
    assert_eq!(agent.episodic().count().await.unwrap(), 2);
}
```

- [ ] **Step 2: Run integration test**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test -p swx-actors --test reflection_test -- reflection_full_lifecycle`
Expected: PASS

- [ ] **Step 3: Run all tests in workspace**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace`
Expected: ALL PASS

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/tests/reflection_test.rs
git commit -m "test(swx-actors): add end-to-end reflection lifecycle integration test"
```

### Task 9: Update CLAUDE.md with evolve module documentation

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update architecture section in CLAUDE.md**

In the `swx-actors` description, update to include the evolve module:

```
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (Store-backed message router with gate pipeline, LLM-based TaskRouter, reviewer/amend cycle, reflection dispatch, memory context injection), `GateKeeper` service, `TaskRouter` (LLM classification), agent implementations (Backend, Frontend, Api, Data, Reviewer, Resolver). **Evolve module**: `ReflectionAgent` (post-task self-critique, Reflexion pattern). **Tools module**: `Tool` trait, `ToolRegistry`, `AgentRunner` (multi-turn LLM tool-use loop), `Sandbox` (path-scoped security), 9 built-in tools (read_file, write_file, edit_file, list_files, search_files, run_command, git_status, git_diff, git_commit).
```

Update the Message Flow diagram to show reflection:

```
CLI (swx) → gRPC → swxd → Conductor → TaskRouter → Agent → LlmGateway → Claude API
                               ↑              |
                               |    Reviewer ←-+ (ReviewRequest)
                               |        |
                               +←-------+ (Status/Feedback)
                               |
                               +→ Resolver (Feedback)
                               |     |
                               +←----+ (amend/defer)
                               |
                               +→ ReflectionAgent (fire-and-forget on completion/failure)
```

- [ ] **Step 2: Verify no test regressions**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo test --workspace 2>&1 | tail -5`
Expected: ALL PASS

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update architecture docs with ReflectionAgent and evolve module"
```
