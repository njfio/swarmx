use std::collections::VecDeque;
use std::sync::Arc;

use sha2::Digest;
use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason, ToolCall, ToolResult};
use tokio_stream::StreamExt;
use tracing::{error, info, warn};

use crate::streaming::{StreamEvent, StreamFanOut};

use super::{AgentRunResult, ToolRegistry, compress_tool_result};

/// Maximum recent tool calls to track for loop detection.
const LOOP_HISTORY_SIZE: usize = 10;
/// Number of identical calls that triggers a loop correction.
const LOOP_THRESHOLD: usize = 3;
/// Maximum correction attempts before auto-stop.
const MAX_CORRECTIONS: u32 = 3;
/// Maximum artifact-nudge retries when agent finishes without creating files.
const MAX_ARTIFACT_NUDGES: u32 = 2;
/// Maximum build-check retries after agent finishes (verify code compiles).
const MAX_BUILD_CHECKS: u32 = 2;
/// Default max context tokens before sliding window trims old messages.
/// ~120K tokens leaves room for response within Claude's 200K context.
const DEFAULT_MAX_CONTEXT_TOKENS: usize = 120_000;
/// Approximate characters per token for estimation.
const CHARS_PER_TOKEN: usize = 4;
/// Minimum number of recent messages to always preserve (beyond system + initial user).
const MIN_PRESERVED_MESSAGES: usize = 6;
/// Default message count threshold before context summarization triggers.
const DEFAULT_SUMMARIZATION_THRESHOLD: usize = 14;
/// Number of recent messages (from the tail) to preserve verbatim.
const PRESERVED_TAIL_MESSAGES: usize = 6;
/// Max chars of tool result content in summarization input.
const SUMMARIZER_TOOL_RESULT_MAX: usize = 200;
/// Max chars to keep for a read_file result in older messages (head + tail).
const STALE_READ_FILE_MAX: usize = 800;
/// Number of recent messages whose tool results are NOT compressed (freshness window).
const TOOL_RESULT_FRESHNESS_WINDOW: usize = 8;

/// Tracks a tool call signature for loop detection.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct ToolCallSignature {
    name: String,
    /// Canonical JSON string of parameters for comparison.
    params_hash: String,
}

impl ToolCallSignature {
    fn from_tool_call(tc: &ToolCall) -> Self {
        // Use canonical (sorted) JSON string for deterministic comparison
        let params_hash = canonical_json(&tc.input);
        Self {
            name: tc.name.clone(),
            params_hash,
        }
    }
}

/// Produce a canonical JSON string for comparison (sorted keys).
fn canonical_json(value: &serde_json::Value) -> String {
    match value {
        serde_json::Value::Object(map) => {
            let mut pairs: Vec<_> = map.iter().collect();
            pairs.sort_by_key(|(k, _)| (*k).clone());
            let parts: Vec<String> = pairs
                .into_iter()
                .map(|(k, v)| format!("\"{}\":{}", k, canonical_json(v)))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        serde_json::Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(canonical_json).collect();
            format!("[{}]", parts.join(","))
        }
        other => other.to_string(),
    }
}

/// Detects infinite loops by tracking recent tool calls.
struct LoopDetector {
    history: VecDeque<ToolCallSignature>,
    corrections: u32,
}

impl LoopDetector {
    fn new() -> Self {
        Self {
            history: VecDeque::with_capacity(LOOP_HISTORY_SIZE + 1),
            corrections: 0,
        }
    }

    /// Record a tool call and return true if a loop is detected.
    fn record(&mut self, sig: ToolCallSignature) -> bool {
        self.history.push_back(sig.clone());
        if self.history.len() > LOOP_HISTORY_SIZE {
            self.history.pop_front();
        }

        // Count occurrences of this signature in history
        let count = self.history.iter().filter(|s| **s == sig).count();
        count >= LOOP_THRESHOLD
    }

    /// Record a correction attempt. Returns true if max corrections exceeded.
    fn record_correction(&mut self) -> bool {
        self.corrections += 1;
        self.corrections > MAX_CORRECTIONS
    }

    /// Get the number of corrections so far.
    fn correction_count(&self) -> u32 {
        self.corrections
    }
}

/// Estimate token count from a chat message.
fn estimate_message_tokens(msg: &ChatMessage) -> usize {
    let mut chars = msg.content.len();
    for tc in &msg.tool_calls {
        chars += tc.name.len() + tc.input.to_string().len();
    }
    for tr in &msg.tool_results {
        chars += tr.content.len();
    }
    (chars + CHARS_PER_TOKEN - 1) / CHARS_PER_TOKEN
}

/// Trim conversation history to fit within token budget.
/// Always preserves: messages[0] (system prompt), messages[1] (initial user message),
/// and the last MIN_PRESERVED_MESSAGES messages. Drops middle messages when over budget.
fn trim_context(messages: &mut Vec<ChatMessage>, max_tokens: usize) {
    if messages.len() <= 2 + MIN_PRESERVED_MESSAGES {
        return; // Nothing to trim
    }

    let total: usize = messages.iter().map(estimate_message_tokens).sum();
    if total <= max_tokens {
        return; // Within budget
    }

    // Calculate tokens used by preserved messages (first 2 + last MIN_PRESERVED_MESSAGES)
    let preserved_start = messages[..2].iter().map(estimate_message_tokens).sum::<usize>();
    let tail_start = messages.len().saturating_sub(MIN_PRESERVED_MESSAGES);
    let preserved_end: usize = messages[tail_start..].iter().map(estimate_message_tokens).sum();
    let preserved_tokens = preserved_start + preserved_end;

    if preserved_tokens >= max_tokens {
        // Even preserved messages exceed budget; just keep system + initial + recent
        let tail: Vec<ChatMessage> = messages.split_off(tail_start);
        messages.truncate(2);
        messages.push(ChatMessage::new(
            Role::User,
            "[Context trimmed: earlier conversation history was removed to fit within the context window. Continue from the most recent state.]".to_string(),
        ));
        messages.extend(tail);
        warn!(
            preserved = messages.len(),
            "context heavily trimmed — only system prompt + initial + recent turns remain"
        );
        return;
    }

    // Remove middle messages (oldest first) until within budget
    let budget_for_middle = max_tokens - preserved_tokens;

    // Scan from newest middle message backward, accumulating tokens
    let middle_msgs: Vec<(usize, usize)> = messages[2..tail_start]
        .iter()
        .enumerate()
        .map(|(i, m)| (2 + i, estimate_message_tokens(m)))
        .collect();

    let mut kept_indices: Vec<usize> = Vec::new();
    let mut running = 0;
    for &(idx, tokens) in middle_msgs.iter().rev() {
        if running + tokens <= budget_for_middle {
            running += tokens;
            kept_indices.push(idx);
        }
    }
    kept_indices.sort();

    let trimmed_count = middle_msgs.len() - kept_indices.len();
    if trimmed_count == 0 {
        return;
    }

    // Rebuild messages: [system, initial, trim_notice, kept_middle..., tail...]
    let system = messages[0].clone();
    let initial = messages[1].clone();
    let tail: Vec<ChatMessage> = messages[tail_start..].to_vec();
    let kept_middle: Vec<ChatMessage> = kept_indices.iter().map(|&i| messages[i].clone()).collect();

    messages.clear();
    messages.push(system);
    messages.push(initial);
    messages.push(ChatMessage::new(
        Role::User,
        format!(
            "[Context trimmed: {} earlier messages removed to fit within context window. Continue from the most recent state.]",
            trimmed_count
        ),
    ));
    messages.extend(kept_middle);
    messages.extend(tail);

    info!(
        trimmed = trimmed_count,
        remaining = messages.len(),
        "context window trimmed to stay within budget"
    );
}

/// Prepare middle messages for summarization, truncating tool results.
fn prepare_for_summarization(messages: &[ChatMessage]) -> String {
    messages.iter().map(|m| {
        let mut parts = Vec::new();
        if !m.content.is_empty() {
            parts.push(format!("[{}]: {}", match m.role {
                Role::System => "system",
                Role::User => "user",
                Role::Assistant => "assistant",
            }, m.content));
        }
        for tc in &m.tool_calls {
            let input_str = tc.input.to_string();
            let input_preview: String = input_str.chars().take(100).collect();
            let suffix = if input_str.len() > input_preview.len() { "..." } else { "" };
            parts.push(format!("[tool_call]: {}({}{})", tc.name, input_preview, suffix));
        }
        for tr in &m.tool_results {
            let truncated: String = if tr.content.len() > SUMMARIZER_TOOL_RESULT_MAX {
                let safe: String = tr.content.chars().take(SUMMARIZER_TOOL_RESULT_MAX).collect();
                format!("{}...", safe)
            } else {
                tr.content.clone()
            };
            parts.push(format!("[tool_result]: {}", truncated));
        }
        parts.join("\n")
    }).collect::<Vec<_>>().join("\n---\n")
}

/// Inject a summary into the message list, maintaining user/assistant alternation.
/// Removes middle messages (index 2 through len-PRESERVED_TAIL_MESSAGES) and
/// inserts [Assistant(ack), User(summary)] at index 2.
fn inject_summary(messages: &mut Vec<ChatMessage>, summary: &str) {
    let tail_start = messages.len().saturating_sub(PRESERVED_TAIL_MESSAGES);
    if tail_start <= 2 {
        return; // Nothing to summarize
    }
    let tail: Vec<ChatMessage> = messages.split_off(tail_start);
    messages.truncate(2); // Keep system + initial user

    // Insert assistant ack + user summary to maintain alternation
    messages.push(ChatMessage::new(
        Role::Assistant,
        "Understood. Continuing work on this task.",
    ));
    messages.push(ChatMessage::new(Role::User, summary));
    messages.extend(tail);
}

/// Compress tool results in older messages to reduce context bloat.
/// Messages within the freshness window (most recent N) are left untouched.
/// Older read_file results are truncated to head+tail; older run_command/git_diff
/// results are truncated further.
fn compress_stale_tool_results(messages: &mut [ChatMessage]) {
    let len = messages.len();
    if len <= 2 + TOOL_RESULT_FRESHNESS_WINDOW {
        return; // Not enough messages to have stale results
    }
    // Only process messages outside the freshness window
    let stale_end = len.saturating_sub(TOOL_RESULT_FRESHNESS_WINDOW);
    // Start at index 2 (skip system + initial user)
    for msg in &mut messages[2..stale_end] {
        for tr in &mut msg.tool_results {
            if tr.content.len() > STALE_READ_FILE_MAX {
                let lines: Vec<&str> = tr.content.lines().collect();
                if lines.len() > 20 {
                    let head: Vec<&str> = lines[..10].to_vec();
                    let tail: Vec<&str> = lines[lines.len()-5..].to_vec();
                    tr.content = format!(
                        "{}\n\n[... {} lines omitted from older tool result ...]\n\n{}",
                        head.join("\n"),
                        lines.len() - 15,
                        tail.join("\n")
                    );
                }
            }
        }
    }
}

/// Deduplicate repeated file reads in conversation history.
/// If the same file path is read multiple times, only keep the most recent result.
/// Older duplicate results are replaced with a short pointer.
fn dedup_file_reads(messages: &mut [ChatMessage]) {
    use std::collections::HashMap;

    // Pass 1: scan to find the latest read index for each file path
    let mut latest_read: HashMap<String, usize> = HashMap::new();
    for (i, msg) in messages.iter().enumerate().rev() {
        for tc in &msg.tool_calls {
            if tc.name == "read_file" {
                if let Some(path) = tc.input.get("path").and_then(|p| p.as_str()) {
                    latest_read.entry(path.to_string()).or_insert(i);
                }
            }
        }
    }

    // Pass 2: collect (message_index, tool_result_index, path) for older duplicates
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    for i in 0..messages.len() {
        let paths: Vec<(usize, String)> = messages[i].tool_calls.iter().enumerate()
            .filter(|(_, tc)| tc.name == "read_file")
            .filter_map(|(j, tc)| {
                tc.input.get("path").and_then(|p| p.as_str()).map(|p| (j, p.to_string()))
            })
            .collect();

        for (j, path) in paths {
            if let Some(&latest_idx) = latest_read.get(&path) {
                if latest_idx != i && i + 1 < messages.len()
                    && j < messages[i + 1].tool_results.len()
                    && messages[i + 1].tool_results[j].content.len() > 200
                {
                    replacements.push((i + 1, j, path));
                }
            }
        }
    }

    // Pass 3: apply replacements
    for (msg_idx, tr_idx, path) in replacements {
        messages[msg_idx].tool_results[tr_idx].content = format!(
            "[file {} was re-read later — see more recent result]", path
        );
    }
}

pub struct AgentRunner {
    gateway: Arc<LlmGateway>,
    max_iterations: u32,
    max_context_tokens: usize,
    summarization_threshold: usize,
    stream_fanout: Option<StreamFanOut>,
    /// Sandbox root for computing artifact checksums. If None, checksums are "unknown".
    sandbox_root: Option<std::path::PathBuf>,
}

impl AgentRunner {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            gateway,
            max_iterations: 50,
            max_context_tokens: DEFAULT_MAX_CONTEXT_TOKENS,
            summarization_threshold: DEFAULT_SUMMARIZATION_THRESHOLD,
            stream_fanout: None,
            sandbox_root: None,
        }
    }

    pub fn with_max_iterations(mut self, max: u32) -> Self {
        self.max_iterations = max;
        self
    }

    pub fn with_max_context_tokens(mut self, max: usize) -> Self {
        self.max_context_tokens = max;
        self
    }

    pub fn with_summarization_threshold(mut self, threshold: usize) -> Self {
        self.summarization_threshold = threshold;
        self
    }

    /// Set a stream fan-out for broadcasting live LLM events to subscribers.
    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.stream_fanout = Some(fanout);
        self
    }

    /// Set the stream fan-out on an already-constructed runner (mutable borrow).
    pub fn set_stream_fanout(&mut self, fanout: StreamFanOut) {
        self.stream_fanout = Some(fanout);
    }

    /// Set the sandbox root for computing real artifact checksums.
    pub fn with_sandbox_root(mut self, root: std::path::PathBuf) -> Self {
        self.sandbox_root = Some(root);
        self
    }

    /// Set sandbox root on an existing runner (for per-task worktree paths).
    pub fn set_sandbox_root(&mut self, root: std::path::PathBuf) {
        self.sandbox_root = Some(root);
    }

    pub async fn run(
        &self,
        agent_id: &AgentId,
        task_id: &str,
        system_prompt: &str,
        user_message: &str,
        tools: &ToolRegistry,
        skills_tracker: Arc<std::sync::Mutex<Vec<String>>>,
    ) -> AgentRunResult {
        let mut messages = vec![
            ChatMessage::new(Role::System, system_prompt),
            ChatMessage::new(Role::User, user_message),
        ];
        let tool_defs = tools.definitions();
        let mut iterations = 0u32;
        let mut total_input = 0u64;
        let mut total_output = 0u64;
        let mut last_text = String::new();
        let mut artifacts = Vec::new();
        let mut loop_detector = LoopDetector::new();
        let mut artifact_nudges = 0u32;
        let mut build_checks = 0u32;
        let mut tools_used_set = std::collections::HashSet::new();

        loop {
            iterations += 1;

            // Summarize middle context if conversation is long, then trim
            if iterations > 1 {
                if messages.len() > self.summarization_threshold {
                    // Skip if already summarized
                    let already_summarized = messages.get(3)
                        .map(|m| m.content.contains("[CONVERSATION SUMMARY"))
                        .unwrap_or(false);
                    if !already_summarized {
                        let tail_start = messages.len().saturating_sub(PRESERVED_TAIL_MESSAGES);
                        if tail_start > 2 {
                            let middle = &messages[2..tail_start];
                            let input_text = prepare_for_summarization(middle);
                            let summarizer_msgs = vec![
                                ChatMessage::new(Role::System,
                                    "You are a conversation summarizer. Given a sequence of agent messages, produce a structured summary in UNDER 200 WORDS. Include: files modified, approach taken, key decisions, current status. Do not exceed 200 words."),
                                ChatMessage::new(Role::User, input_text),
                            ];
                            match self.gateway.chat(
                                &swx_core::agent::AgentId::Summarizer,
                                task_id,
                                &summarizer_msgs,
                                &[], // no tools
                            ).await {
                                Ok(mut stream) => {
                                    let mut summary_text = String::new();
                                    while let Some(event) = stream.next().await {
                                        if let ChatEvent::TextDelta(t) = event {
                                            summary_text.push_str(&t);
                                        }
                                    }
                                    if !summary_text.is_empty() {
                                        let formatted = format!(
                                            "[CONVERSATION SUMMARY - {} middle messages compressed]\n{}\n[END SUMMARY]",
                                            tail_start - 2,
                                            summary_text
                                        );
                                        inject_summary(&mut messages, &formatted);
                                        info!(
                                            compressed_messages = tail_start - 2,
                                            remaining = messages.len(),
                                            "context summarized"
                                        );
                                    }
                                }
                                Err(e) => {
                                    warn!(error = %e, "context summarization failed, falling back to trim");
                                }
                            }
                        }
                    }
                }
                trim_context(&mut messages, self.max_context_tokens);
            }

            let mut turn_text = String::new();
            let mut turn_tool_calls: Vec<ToolCall> = Vec::new();
            let mut stop_reason = StopReason::EndTurn;

            match self.gateway.chat(agent_id, task_id, &messages, &tool_defs).await {
                Ok(stream) => {
                    tokio::pin!(stream);
                    while let Some(event) = stream.next().await {
                        match event {
                            ChatEvent::TextDelta(text) => {
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::TextDelta {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        text: text.clone(),
                                    });
                                }
                                turn_text.push_str(&text);
                            }
                            ChatEvent::ToolUse(tc) => {
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::ToolCall {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        tool_name: tc.name.clone(),
                                        tool_id: tc.id.clone(),
                                    });
                                }
                                turn_tool_calls.push(tc);
                            }
                            ChatEvent::Done {
                                stop_reason: sr,
                                input_tokens,
                                output_tokens,
                            } => {
                                stop_reason = sr;
                                total_input += input_tokens;
                                total_output += output_tokens;
                                self.gateway.record_usage(task_id, input_tokens, output_tokens).await;
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::TurnComplete {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        input_tokens,
                                        output_tokens,
                                        iteration: iterations,
                                    });
                                }
                            }
                            ChatEvent::Error(e) => {
                                error!(error = %e, "LLM error during agent run");
                                if let Some(ref fanout) = self.stream_fanout {
                                    fanout.send(StreamEvent::Error {
                                        agent_id: agent_id.to_string(),
                                        task_id: task_id.to_string(),
                                        error: e.clone(),
                                    });
                                }
                            }
                        }
                    }
                }
                Err(e) => {
                    let err_str = e.to_string();
                    // On budget exhaustion, return what we have so far instead of a raw error
                    let summary = if err_str.contains("budget exhausted") {
                        warn!(error = %e, iterations, "token budget exhausted, returning partial results");
                        if last_text.is_empty() {
                            format!("Agent stopped: {}", err_str)
                        } else {
                            last_text.clone()
                        }
                    } else {
                        error!(error = %e, "LLM call failed");
                        // If we accumulated text from prior iterations, return that
                        // instead of overwriting with the error message
                        if !last_text.is_empty() {
                            warn!(iterations, "returning partial results from {} prior iterations", iterations);
                            last_text.clone()
                        } else {
                            format!("LLM error: {}", e)
                        }
                    };
                    if let Some(ref fanout) = self.stream_fanout {
                        fanout.send(StreamEvent::Error {
                            agent_id: agent_id.to_string(),
                            task_id: task_id.to_string(),
                            error: err_str,
                        });
                    }
                    let skills_invoked: Vec<String> = skills_tracker.lock()
                        .map(|mut t| std::mem::take(&mut *t))
                        .unwrap_or_default();
                    return AgentRunResult {
                        summary,
                        artifacts,
                        iterations,
                        total_input_tokens: total_input,
                        total_output_tokens: total_output,
                        tools_used: tools_used_set.into_iter().collect(),
                        skills_invoked,
                    };
                }
            }

            if !turn_text.is_empty() {
                last_text = turn_text.clone();
            }

            if stop_reason == StopReason::ToolUse && !turn_tool_calls.is_empty() {
                // Check for loop detection before executing tools
                let mut loop_detected = false;
                for tc in &turn_tool_calls {
                    let sig = ToolCallSignature::from_tool_call(tc);
                    if loop_detector.record(sig) {
                        loop_detected = true;
                    }
                }

                if loop_detected {
                    if loop_detector.record_correction() {
                        warn!(
                            corrections = loop_detector.correction_count(),
                            "loop detection: max corrections exceeded, stopping agent"
                        );
                        last_text = "Agent stopped: repeated tool call loop detected after multiple correction attempts.".into();
                        break;
                    }

                    warn!(
                        corrections = loop_detector.correction_count(),
                        "loop detection: injecting correction prompt"
                    );

                    // Append assistant message with tool calls (but don't execute them)
                    messages.push(ChatMessage {
                        role: Role::Assistant,
                        content: turn_text,
                        tool_calls: turn_tool_calls,
                        tool_results: vec![],
                    });
                    // Inject correction prompt instead of tool results
                    messages.push(ChatMessage {
                        role: Role::User,
                        content: format!(
                            "LOOP DETECTED: You have made the same tool call {} or more times. \
                             This is correction attempt {} of {}. \
                             You MUST try a different approach or conclude your work. \
                             Do not repeat the same tool call.",
                            LOOP_THRESHOLD,
                            loop_detector.correction_count(),
                            MAX_CORRECTIONS,
                        ),
                        tool_calls: vec![],
                        tool_results: vec![],
                    });

                    if iterations >= self.max_iterations {
                        warn!(
                            iterations,
                            max = self.max_iterations,
                            "agent runner hit max iterations"
                        );
                        break;
                    }
                    continue;
                }

                let mut tool_results = Vec::new();
                for tc in &turn_tool_calls {
                    info!(tool = %tc.name, id = %tc.id, "executing tool call");
                    tools_used_set.insert(tc.name.clone());
                    let result = tools.execute(&tc.name, &tc.id, tc.input.clone()).await;
                    if let Some(ref fanout) = self.stream_fanout {
                        fanout.send(StreamEvent::ToolResult {
                            agent_id: agent_id.to_string(),
                            task_id: task_id.to_string(),
                            tool_name: tc.name.clone(),
                            tool_id: tc.id.clone(),
                            is_error: result.is_error,
                        });
                    }
                    // Track artifacts for write/edit tools
                    if !result.is_error
                        && (tc.name == "write_file" || tc.name == "edit_file")
                    {
                        if let Some(path_str) = tc.input["path"].as_str() {
                            let action = if tc.name == "write_file" {
                                ArtifactAction::Created
                            } else {
                                ArtifactAction::Modified
                            };
                            // Compute real SHA-256 checksum if sandbox root is available
                            let checksum = if let Some(ref root) = self.sandbox_root {
                                let resolved = root.join(path_str);
                                match std::fs::read(&resolved) {
                                    Ok(bytes) => {
                                        let hash = sha2::Sha256::digest(&bytes);
                                        Sha256(format!("{:x}", hash))
                                    }
                                    Err(_) => Sha256("unreadable".into()),
                                }
                            } else {
                                Sha256("unknown".into())
                            };
                            artifacts.push(Artifact {
                                path: path_str.into(),
                                action,
                                checksum,
                                description: format!("{} by agent", tc.name),
                            });
                        }
                    }
                    let result = compress_tool_result(&tc.name, result);
                    tool_results.push(result);
                }

                // Check for write/edit tools before turn_tool_calls is moved
                let had_writes = turn_tool_calls.iter().any(|tc| {
                    tc.name == "write_file" || tc.name == "edit_file"
                });

                // Append assistant message with tool calls
                messages.push(ChatMessage {
                    role: Role::Assistant,
                    content: turn_text,
                    tool_calls: turn_tool_calls,
                    tool_results: vec![],
                });
                // Append user message with tool results
                messages.push(ChatMessage {
                    role: Role::User,
                    content: String::new(),
                    tool_calls: vec![],
                    tool_results,
                });

                // Compress stale tool results and deduplicate file reads to reduce
                // context size. This runs after every tool-use iteration but only
                // touches messages outside the freshness window.
                compress_stale_tool_results(&mut messages);
                dedup_file_reads(&mut messages);

                // End-of-turn verification: if any write/edit tools were called this turn,
                // run a quick build check and inject errors before the next LLM call.
                if had_writes {
                    if let Some(ref root) = self.sandbox_root {
                        if let Some(error_output) = swx_sandbox::verification::run_quick_check(root).await {
                            // Inject build error as system message so agent sees it
                            messages.push(ChatMessage::new(
                                Role::User,
                                format!("BUILD CHECK FAILED after your edits:\n\n{}\n\nFix these errors before continuing.", error_output),
                            ));
                        }
                    }
                }

                if iterations >= self.max_iterations {
                    warn!(
                        iterations,
                        max = self.max_iterations,
                        "agent runner hit max iterations"
                    );
                    break;
                }
                continue;
            }

            if stop_reason == StopReason::MaxTokens {
                warn!("agent response truncated (MaxTokens)");
            }

            // Artifact guardrail: if the agent finished without producing any file
            // artifacts and hasn't been nudged too many times, inject a reminder to
            // use write_file/edit_file and give it another turn.
            // Only applies to agents that have write/edit tools registered.
            let has_write_tools = tools.has_tool("write_file") || tools.has_tool("edit_file");
            if artifacts.is_empty()
                && artifact_nudges < MAX_ARTIFACT_NUDGES
                && iterations < self.max_iterations
                && has_write_tools
            {
                artifact_nudges += 1;
                warn!(
                    nudge = artifact_nudges,
                    max = MAX_ARTIFACT_NUDGES,
                    "agent finished without file artifacts, injecting artifact nudge"
                );
                messages.push(ChatMessage {
                    role: Role::Assistant,
                    content: turn_text,
                    tool_calls: vec![],
                    tool_results: vec![],
                });
                messages.push(ChatMessage::new(
                    Role::User,
                    "You have not created or modified any files yet. Your task REQUIRES you to produce file artifacts using the write_file or edit_file tools. Please implement the requested changes now by writing actual code files. Do not just describe what to do — use the tools to create the files.".to_string(),
                ));
                continue;
            }

            // Build verification: if the agent produced artifacts and we have a sandbox root,
            // run the project's build/typecheck command. If it fails, inject the errors and
            // give the agent a chance to fix them — much faster than the Gate 3 amend cycle.
            if !artifacts.is_empty()
                && build_checks < MAX_BUILD_CHECKS
                && iterations < self.max_iterations
            {
                if let Some(ref root) = self.sandbox_root {
                    let config = swx_sandbox::verification::load_config(root);
                    if let Some(cfg) = config {
                        let vresult = swx_sandbox::verification::run_verification(root, &cfg).await;
                        if vresult.status != swx_core::gate::GateStatus::Passed {
                            build_checks += 1;
                            warn!(
                                build_check = build_checks,
                                max = MAX_BUILD_CHECKS,
                                "build verification failed after agent finished, injecting errors"
                            );
                            messages.push(ChatMessage {
                                role: Role::Assistant,
                                content: turn_text,
                                tool_calls: vec![],
                                tool_results: vec![],
                            });
                            messages.push(ChatMessage::new(
                                Role::User,
                                format!(
                                    "BUILD VERIFICATION FAILED. Your code does not compile. Fix these errors using edit_file before finishing:\n\n{}",
                                    vresult.output
                                ),
                            ));
                            continue;
                        } else {
                            info!("build verification passed");
                        }
                    }
                }
            }

            break;
        }

        if let Some(ref fanout) = self.stream_fanout {
            fanout.send(StreamEvent::RunComplete {
                agent_id: agent_id.to_string(),
                task_id: task_id.to_string(),
                total_iterations: iterations,
                total_input_tokens: total_input,
                total_output_tokens: total_output,
            });
        }

        let skills_invoked: Vec<String> = skills_tracker.lock()
            .map(|mut t| std::mem::take(&mut *t))
            .unwrap_or_default();
        AgentRunResult {
            summary: last_text,
            artifacts,
            iterations,
            total_input_tokens: total_input,
            total_output_tokens: total_output,
            tools_used: tools_used_set.into_iter().collect(),
            skills_invoked,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::read_file::ReadFileTool;
    use crate::tools::sandbox::Sandbox;
    use crate::tools::write_file::WriteFileTool;
    use swx_llm::mock::{MockProvider, MockResponse};
    use tempfile::tempdir;

    fn mock_gateway(responses: Vec<MockResponse>) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(responses));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn no_tool_turn() {
        let gateway = mock_gateway(vec![MockResponse::text(
            "Task complete. I've analyzed the requirements.",
        )]);
        let runner = AgentRunner::new(gateway);
        let registry = ToolRegistry::new();

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Analyze the requirements.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert!(result.summary.contains("analyzed"));
        assert_eq!(result.iterations, 1);
        assert!(result.artifacts.is_empty());
    }

    #[tokio::test]
    async fn single_tool_turn() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: LLM calls write_file
            MockResponse::text("I'll create the file.").with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() {}"
                }),
            ),
            // Turn 2: LLM says done after seeing tool result
            MockResponse::text("File created successfully."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Create src/main.rs",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert!(result.summary.contains("created"));
        assert_eq!(result.iterations, 2);
        assert_eq!(result.artifacts.len(), 1);
        assert!(result.artifacts[0].path.to_str().unwrap().contains("src/main.rs"));
        // Verify file actually exists
        assert!(dir.path().join("src/main.rs").exists());
    }

    #[tokio::test]
    async fn multi_turn_loop() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox.clone())));
        registry.register(Arc::new(ReadFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            // Turn 1: write file
            MockResponse::text("Writing file...").with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "data.txt",
                    "content": "hello"
                }),
            ),
            // Turn 2: read it back
            MockResponse::text("Reading file...").with_tool_call(
                "read_file",
                serde_json::json!({
                    "path": "data.txt"
                }),
            ),
            // Turn 3: done
            MockResponse::text("All done. File contains hello."),
        ]);
        let runner = AgentRunner::new(gateway);

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Create data.txt and verify contents.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert_eq!(result.iterations, 3);
        assert_eq!(result.artifacts.len(), 1); // only write_file creates artifacts
    }

    #[tokio::test]
    async fn max_iterations_safety() {
        // Mock that always returns tool calls (infinite loop without safety)
        // Enable cycling so we never run out of responses
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text("calling tool...").with_tool_call(
                "echo",
                serde_json::json!({"text": "loop"}),
            )])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let runner = AgentRunner::new(gateway).with_max_iterations(3);

        // Use an echo tool that always succeeds
        struct EchoTool;
        #[async_trait::async_trait]
        impl crate::tools::Tool for EchoTool {
            fn name(&self) -> &str {
                "echo"
            }
            fn description(&self) -> &str {
                "echo"
            }
            fn parameters_schema(&self) -> serde_json::Value {
                serde_json::json!({})
            }
            async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
                Ok(params["text"].as_str().unwrap_or("").to_string())
            }
        }

        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Do something.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert_eq!(result.iterations, 3); // stopped at max
    }

    #[test]
    fn canonical_json_sorts_keys() {
        let val = serde_json::json!({"z": 1, "a": 2, "m": 3});
        let result = canonical_json(&val);
        assert_eq!(result, r#"{"a":2,"m":3,"z":1}"#);
    }

    #[test]
    fn canonical_json_nested_objects() {
        let val = serde_json::json!({"b": {"z": 1, "a": 2}, "a": 3});
        let result = canonical_json(&val);
        assert_eq!(result, r#"{"a":3,"b":{"a":2,"z":1}}"#);
    }

    #[test]
    fn loop_detector_no_loop_with_varied_calls() {
        let mut detector = LoopDetector::new();
        for i in 0..10 {
            let sig = ToolCallSignature {
                name: format!("tool_{}", i),
                params_hash: "{}".into(),
            };
            assert!(!detector.record(sig));
        }
    }

    #[test]
    fn loop_detector_triggers_on_threshold() {
        let mut detector = LoopDetector::new();
        let sig = ToolCallSignature {
            name: "read_file".into(),
            params_hash: r#"{"path":"foo.txt"}"#.into(),
        };
        assert!(!detector.record(sig.clone())); // 1st
        assert!(!detector.record(sig.clone())); // 2nd
        assert!(detector.record(sig)); // 3rd — triggers
    }

    #[test]
    fn loop_detector_different_params_no_loop() {
        let mut detector = LoopDetector::new();
        for i in 0..5 {
            let sig = ToolCallSignature {
                name: "read_file".into(),
                params_hash: format!(r#"{{"path":"file{}.txt"}}"#, i),
            };
            assert!(!detector.record(sig));
        }
    }

    #[test]
    fn loop_detector_correction_limit() {
        let mut detector = LoopDetector::new();
        assert!(!detector.record_correction()); // 1
        assert!(!detector.record_correction()); // 2
        assert!(!detector.record_correction()); // 3
        assert!(detector.record_correction()); // 4 — exceeds MAX_CORRECTIONS (3)
    }

    #[tokio::test]
    async fn loop_detection_stops_repeated_calls() {
        // Mock that always returns the same tool call (cycling)
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text("calling tool...").with_tool_call(
                "echo",
                serde_json::json!({"text": "same"}),
            )])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let runner = AgentRunner::new(gateway).with_max_iterations(50);

        struct EchoTool;
        #[async_trait::async_trait]
        impl crate::tools::Tool for EchoTool {
            fn name(&self) -> &str {
                "echo"
            }
            fn description(&self) -> &str {
                "echo"
            }
            fn parameters_schema(&self) -> serde_json::Value {
                serde_json::json!({})
            }
            async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
                Ok(params["text"].as_str().unwrap_or("").to_string())
            }
        }

        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Do something.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        // Should stop well before max_iterations (50) due to loop detection
        // 3 calls to trigger loop + up to 3 corrections (each needing 3 more calls) + final stop
        // But since cycling always gives same call, it should be:
        // iter 1,2: normal (calls 1,2), iter 3: loop detected (correction 1),
        // iter 4,5: normal (history reset matters - but history retains), iter 5: loop (correction 2),
        // Actually: iter 3 triggers loop (3 identical in history), correction 1 injected
        // iter 4: LLM gives same call again, that's call 4 in history (still 3+ identical), loop again, correction 2
        // iter 5: same, correction 3
        // iter 6: same, correction 4 > MAX_CORRECTIONS, break
        assert!(result.iterations < 50, "should stop before max iterations");
        assert!(
            result.summary.contains("loop detected"),
            "summary should mention loop: {}",
            result.summary
        );
    }

    #[test]
    fn estimate_message_tokens_basic() {
        let msg = ChatMessage::new(Role::User, "hello world"); // 11 chars -> ~3 tokens
        let tokens = estimate_message_tokens(&msg);
        assert_eq!(tokens, 3); // ceil(11/4) = 3
    }

    #[test]
    fn trim_context_noop_when_under_budget() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage::new(Role::Assistant, "reply"),
        ];
        trim_context(&mut messages, 100_000);
        assert_eq!(messages.len(), 3); // Nothing trimmed
    }

    #[test]
    fn trim_context_noop_when_few_messages() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "task"),
        ];
        trim_context(&mut messages, 1); // Very tight budget
        assert_eq!(messages.len(), 2); // Can't trim below minimum
    }

    #[test]
    fn trim_context_removes_old_middle_messages() {
        // Create a conversation with many turns that exceeds budget
        let mut messages = vec![
            ChatMessage::new(Role::System, "system prompt"),
            ChatMessage::new(Role::User, "initial task"),
        ];
        // Add 20 assistant/user turns (40 messages)
        for i in 0..20 {
            messages.push(ChatMessage::new(Role::Assistant, format!("response {}", i)));
            messages.push(ChatMessage::new(Role::User, format!("follow up {}", i)));
        }
        let original_len = messages.len(); // 42

        // Set a tight budget that can't hold all messages
        // Each message is ~3-4 tokens, 42 messages ~ 150 tokens
        // Set budget to ~50 tokens
        trim_context(&mut messages, 50);

        // Should have trimmed some middle messages
        assert!(messages.len() < original_len, "should have trimmed messages");
        // Should still have system prompt and initial user message
        assert_eq!(messages[0].role, Role::System);
        assert!(messages[0].content.contains("system prompt"));
        assert_eq!(messages[1].role, Role::User);
        assert!(messages[1].content.contains("initial task"));
        // Should have a trim notice
        assert!(messages.iter().any(|m| m.content.contains("Context trimmed")));
    }

    #[test]
    fn trim_context_preserves_recent_messages() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "s"),
            ChatMessage::new(Role::User, "u"),
        ];
        for i in 0..20 {
            messages.push(ChatMessage::new(Role::Assistant, format!("a{}", i)));
            messages.push(ChatMessage::new(Role::User, format!("u{}", i)));
        }
        // The last few messages should be a19, u19 etc
        let last_content = messages.last().unwrap().content.clone();

        trim_context(&mut messages, 30);

        // Last message should still be present
        assert!(messages.iter().any(|m| m.content == last_content));
    }

    #[test]
    fn summarize_skipped_when_under_threshold() {
        let messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage::new(Role::Assistant, "response"),
        ];
        // 3 messages < 24 threshold — should not trigger summarization
        assert!(messages.len() <= DEFAULT_SUMMARIZATION_THRESHOLD);
    }

    #[test]
    fn prepare_summarization_input_truncates_tool_results() {
        let long_result = "x".repeat(500);
        let msg = ChatMessage {
            role: Role::User,
            content: String::new(),
            tool_calls: vec![],
            tool_results: vec![ToolResult {
                tool_use_id: "t1".into(),
                content: long_result,
                is_error: false,
            }],
        };
        let prepared = prepare_for_summarization(&[msg]);
        // Tool results should be truncated to 200 chars
        assert!(prepared.len() < 500);
        assert!(prepared.contains("..."));
    }

    #[test]
    fn message_alternation_after_summary_injection() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "initial task"),
        ];
        // Add enough messages to trigger summarization
        for i in 0..12 {
            messages.push(ChatMessage::new(Role::Assistant, format!("response {}", i)));
            messages.push(ChatMessage::new(Role::User, format!("followup {}", i)));
        }
        assert!(messages.len() > 24);

        let summary_text = "[CONVERSATION SUMMARY]\nFiles modified: foo.rs\n[END SUMMARY]";
        inject_summary(&mut messages, summary_text);

        // Check alternation: System, User, Assistant, User(summary), ...tail
        assert!(matches!(messages[0].role, Role::System));
        assert!(matches!(messages[1].role, Role::User));
        assert!(matches!(messages[2].role, Role::Assistant));
        assert!(matches!(messages[3].role, Role::User));
        assert!(messages[3].content.contains("CONVERSATION SUMMARY"));
        // Tail should still be present (last 6 messages)
        assert!(messages.len() >= 4 + PRESERVED_TAIL_MESSAGES);
    }

    #[test]
    fn re_summarization_skipped_when_marker_present() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "initial task"),
            ChatMessage::new(Role::Assistant, "Understood. Continuing work on this task."),
            ChatMessage::new(Role::User, "[CONVERSATION SUMMARY - 5 middle messages compressed]\nSummary here\n[END SUMMARY]"),
        ];
        // Add tail messages
        for i in 0..12 {
            messages.push(ChatMessage::new(Role::Assistant, format!("response {}", i)));
            messages.push(ChatMessage::new(Role::User, format!("followup {}", i)));
        }
        // Should detect existing summary marker and skip
        let already_summarized = messages.get(3)
            .map(|m| m.content.contains("[CONVERSATION SUMMARY"))
            .unwrap_or(false);
        assert!(already_summarized, "should detect existing summary marker");
    }

    #[test]
    fn inject_summary_preserves_tail_count() {
        let mut messages = vec![
            ChatMessage::new(Role::System, "system"),
            ChatMessage::new(Role::User, "initial task"),
        ];
        for i in 0..20 {
            messages.push(ChatMessage::new(Role::Assistant, format!("r{}", i)));
            messages.push(ChatMessage::new(Role::User, format!("f{}", i)));
        }
        let original_tail: Vec<String> = messages[messages.len() - PRESERVED_TAIL_MESSAGES..]
            .iter().map(|m| m.content.clone()).collect();

        inject_summary(&mut messages, "summary");

        // Last PRESERVED_TAIL_MESSAGES messages should be the same
        let new_tail: Vec<String> = messages[messages.len() - PRESERVED_TAIL_MESSAGES..]
            .iter().map(|m| m.content.clone()).collect();
        assert_eq!(original_tail, new_tail);
    }
}
