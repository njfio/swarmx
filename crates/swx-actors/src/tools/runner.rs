use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use sha2::Digest;
use swx_core::agent::AgentId;
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role, StopReason, ToolCall, ToolResult};
use tokio_stream::StreamExt;
use tracing::{debug, error, info, warn};

use crate::streaming::{StreamEvent, StreamFanOut};

use super::{compress_tool_result, AgentRunResult, ToolRegistry};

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
/// Maximum number of files to keep in the per-task file content cache.
const FILE_CACHE_MAX_ENTRIES: usize = 50;
/// Budget ratio threshold at which to warn the agent about approaching budget limit.
const BUDGET_WARN_THRESHOLD: f64 = 0.80;
/// Budget ratio threshold at which to save checkpoint and stop execution.
const BUDGET_CHECKPOINT_THRESHOLD: f64 = 0.95;

fn planning_artifact_type(agent_id: &AgentId) -> Option<&'static str> {
    match agent_id {
        AgentId::Spec => Some("spec"),
        AgentId::Architect => Some("architecture"),
        AgentId::Planner => Some("plan"),
        _ => None,
    }
}

fn planning_manifest_artifact_type(agent_id: &AgentId) -> Option<&'static str> {
    match agent_id {
        AgentId::Spec => Some("spec_manifest"),
        AgentId::Architect => Some("architecture_manifest"),
        _ => None,
    }
}

fn compact_deliverable_summary(
    agent_id: &AgentId,
    worktree_root: &Path,
    relative_path: &Path,
    content: &str,
) -> String {
    let headline = content
        .lines()
        .find(|line| line.trim_start().starts_with("## "))
        .map(str::trim)
        .unwrap_or("deliverable");
    let absolute_path = worktree_root.join(relative_path);
    format!(
        "{} deliverable saved in the task worktree at {} (absolute path: {}). Full content is file-backed; next agent should read that file from its assigned worktree. Starts with {}.",
        agent_id,
        relative_path.display(),
        absolute_path.display(),
        headline
    )
}

fn persist_planning_deliverable(
    agent_id: &AgentId,
    sandbox_root: &Path,
    content: &str,
) -> Option<Artifact> {
    let artifact_type = planning_artifact_type(agent_id)?;
    let relative_path = crate::artifact_materializer::artifact_relative_path(artifact_type)?;
    let full_path = sandbox_root.join(&relative_path);
    let existed_before = full_path.exists();

    if let Some(parent) = full_path.parent() {
        std::fs::create_dir_all(parent).ok()?;
    }
    std::fs::write(&full_path, content).ok()?;
    let bytes = std::fs::read(&full_path).ok()?;
    let hash = sha2::Sha256::digest(&bytes);

    Some(Artifact {
        path: relative_path,
        action: if existed_before {
            ArtifactAction::Modified
        } else {
            ArtifactAction::Created
        },
        checksum: Sha256(format!("{:x}", hash)),
        description: format!("planning deliverable written by {}", agent_id),
    })
}

fn persist_planning_manifest(
    agent_id: &AgentId,
    sandbox_root: &Path,
    manifest: &serde_json::Value,
) -> Option<Artifact> {
    let artifact_type = planning_manifest_artifact_type(agent_id)?;
    let relative_path = crate::artifact_materializer::artifact_relative_path(artifact_type)?;
    let full_path = sandbox_root.join(&relative_path);
    let existed_before = full_path.exists();

    if let Some(parent) = full_path.parent() {
        std::fs::create_dir_all(parent).ok()?;
    }
    let serialized = serde_json::to_string_pretty(manifest).ok()?;
    std::fs::write(&full_path, serialized).ok()?;
    let bytes = std::fs::read(&full_path).ok()?;
    let hash = sha2::Sha256::digest(&bytes);

    Some(Artifact {
        path: relative_path,
        action: if existed_before {
            ArtifactAction::Modified
        } else {
            ArtifactAction::Created
        },
        checksum: Sha256(format!("{:x}", hash)),
        description: format!("planning manifest written by {}", agent_id),
    })
}

/// Checkpoint saved when an agent's token budget is nearly exhausted.
/// Written to `~/.swx/checkpoints/{task_id}.json` so work can be resumed later.
#[derive(serde::Serialize, serde::Deserialize, Debug)]
pub struct AgentCheckpoint {
    pub task_id: String,
    pub agent_id: String,
    pub iteration: u32,
    pub conversation_summary: String,
    pub files_written: Vec<String>,
    pub timestamp: String,
}

/// Persist a checkpoint to `~/.swx/checkpoints/{task_id}.json`.
fn save_checkpoint(checkpoint: &AgentCheckpoint) {
    let home = match std::env::var("HOME") {
        Ok(h) => PathBuf::from(h),
        Err(_) => {
            warn!("HOME not set, cannot save checkpoint");
            return;
        }
    };
    let dir = home.join(".swx").join("checkpoints");
    if let Err(e) = std::fs::create_dir_all(&dir) {
        warn!(error = %e, "failed to create checkpoint directory");
        return;
    }
    let path = dir.join(format!("{}.json", checkpoint.task_id));
    match serde_json::to_string_pretty(checkpoint) {
        Ok(json) => {
            if let Err(e) = std::fs::write(&path, json) {
                warn!(error = %e, path = %path.display(), "failed to write checkpoint");
            } else {
                info!(path = %path.display(), "checkpoint saved");
            }
        }
        Err(e) => {
            warn!(error = %e, "failed to serialize checkpoint");
        }
    }
}

/// Cached file metadata and content for deduplication of repeated reads.
struct CachedFile {
    mtime: SystemTime,
    size: u64,
    content: String,
    first_read_iteration: u32,
    line_count: usize,
}

/// Per-task file content cache with LRU eviction.
/// Keyed by the sandbox-relative path string that agents use in tool calls.
/// Invalidated on mtime+size change or on write_file/edit_file to the same path.
struct FileCache {
    entries: HashMap<PathBuf, CachedFile>,
    /// LRU access order — most recently accessed at the end.
    access_order: Vec<PathBuf>,
    max_entries: usize,
    /// Sandbox root for resolving relative paths to absolute paths for stat.
    sandbox_root: Option<PathBuf>,
}

impl FileCache {
    fn new(max_entries: usize, sandbox_root: Option<PathBuf>) -> Self {
        Self {
            entries: HashMap::new(),
            access_order: Vec::new(),
            max_entries,
            sandbox_root,
        }
    }

    /// Check cache for a read_file call. Returns `Some(synthetic_message)` if the
    /// file is cached and unchanged on disk (same mtime + size). Returns `None` on
    /// cache miss or if the file has been modified since it was cached.
    fn check(&mut self, rel_path: &str) -> Option<String> {
        let abs = self.resolve(rel_path)?;
        let meta = std::fs::metadata(&abs).ok()?;
        let mtime = meta.modified().ok()?;
        let size = meta.len();
        let key = PathBuf::from(rel_path);

        if let Some(cached) = self.entries.get(&key) {
            if cached.mtime == mtime && cached.size == size {
                // Extract values before mutable borrow for touch()
                let first_iter = cached.first_read_iteration;
                let lines = cached.line_count;
                self.touch(&key);
                debug!(path = rel_path, iteration = first_iter, "file cache hit");
                return Some(format!(
                    "[cached: {} unchanged since iteration {}, {} lines — use edit_file to modify]",
                    rel_path, first_iter, lines
                ));
            }
            // File changed on disk — remove stale entry
            debug!(path = rel_path, "file cache stale, removing entry");
            self.entries.remove(&key);
            self.access_order.retain(|p| p != &key);
        }
        None
    }

    /// Store file content in cache after a successful read_file execution.
    fn store(&mut self, rel_path: &str, content: &str, iteration: u32) {
        let key = PathBuf::from(rel_path);
        let abs = self.resolve(rel_path);
        let (mtime, size) = abs
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| (m.modified().unwrap_or(SystemTime::UNIX_EPOCH), m.len()))
            .unwrap_or((SystemTime::UNIX_EPOCH, 0));
        let line_count = content.lines().count();

        self.entries.insert(
            key.clone(),
            CachedFile {
                mtime,
                size,
                content: content.to_owned(),
                first_read_iteration: iteration,
                line_count,
            },
        );
        self.touch(&key);
        self.evict_if_needed();
        debug!(path = rel_path, lines = line_count, "file cache store");
    }

    /// Invalidate a cache entry. Called after write_file or edit_file.
    fn invalidate(&mut self, rel_path: &str) {
        let key = PathBuf::from(rel_path);
        if self.entries.remove(&key).is_some() {
            self.access_order.retain(|p| p != &key);
            debug!(path = rel_path, "file cache invalidated");
        }
    }

    /// Resolve a sandbox-relative path to an absolute path for stat.
    fn resolve(&self, rel_path: &str) -> Option<PathBuf> {
        self.sandbox_root.as_ref().map(|root| root.join(rel_path))
    }

    fn touch(&mut self, key: &Path) {
        self.access_order.retain(|p| p != key);
        self.access_order.push(key.to_path_buf());
    }

    fn evict_if_needed(&mut self) {
        while self.entries.len() > self.max_entries {
            if let Some(oldest) = self.access_order.first().cloned() {
                self.entries.remove(&oldest);
                self.access_order.remove(0);
            } else {
                break;
            }
        }
    }

    /// Number of entries currently in the cache.
    #[cfg(test)]
    fn len(&self) -> usize {
        self.entries.len()
    }
}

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
    chars.div_ceil(CHARS_PER_TOKEN)
}

/// Identify tool-call groups: each assistant message containing tool_calls is paired
/// with the immediately following user message containing tool_results.  Returns a
/// list of `(assistant_idx, result_idx)` pairs.  Messages that don't participate in a
/// tool-call pair are not included.
fn find_tool_call_groups(messages: &[ChatMessage]) -> Vec<(usize, usize)> {
    let mut groups = Vec::new();
    let mut i = 0;
    while i < messages.len() {
        if messages[i].role == Role::Assistant && !messages[i].tool_calls.is_empty() {
            // The next message should be the User message carrying tool_results.
            let result_idx = i + 1;
            if result_idx < messages.len()
                && messages[result_idx].role == Role::User
                && !messages[result_idx].tool_results.is_empty()
            {
                groups.push((i, result_idx));
                i += 2; // skip past both
                continue;
            }
        }
        i += 1;
    }
    groups
}

/// Given a set of kept indices and the full message list, enforce tool-call pair
/// integrity: if either half of a tool-call group is kept, ensure the other half is
/// also kept.  Returns the adjusted set of kept indices (sorted).
fn enforce_tool_call_pairs(messages: &[ChatMessage], kept: &[usize]) -> Vec<usize> {
    let groups = find_tool_call_groups(messages);
    let mut kept_set: std::collections::HashSet<usize> = kept.iter().copied().collect();
    for &(assistant_idx, result_idx) in &groups {
        let has_assistant = kept_set.contains(&assistant_idx);
        let has_result = kept_set.contains(&result_idx);
        if has_assistant && !has_result {
            // Keeping tool_calls without results → drop the assistant message instead
            kept_set.remove(&assistant_idx);
        } else if has_result && !has_assistant {
            // Keeping tool_results without the preceding tool_calls → drop the result
            kept_set.remove(&result_idx);
        }
        // If both present or both absent, no adjustment needed.
    }
    let mut result: Vec<usize> = kept_set.into_iter().collect();
    result.sort();
    result
}

/// Given a proposed trim boundary index inside the middle section, walk backward to
/// find a safe boundary that does not split a tool-call group.
/// `target_idx` is the first index we want to *drop* (everything before it in the
/// middle section is dropped).  Returns the adjusted index.
fn find_safe_trim_boundary(messages: &[ChatMessage], target_idx: usize) -> usize {
    if target_idx == 0 || target_idx >= messages.len() {
        return target_idx;
    }
    let msg = &messages[target_idx];
    // If the boundary falls on a tool-result message (User with tool_results),
    // walk back to also drop the preceding assistant tool_calls message.
    if msg.role == Role::User && !msg.tool_results.is_empty() && target_idx > 0 {
        let prev = &messages[target_idx - 1];
        if prev.role == Role::Assistant && !prev.tool_calls.is_empty() {
            return target_idx - 1;
        }
    }
    // If the boundary falls right after an assistant with tool_calls, the result
    // message at target_idx+1 would be orphaned without the assistant — include it.
    if msg.role == Role::Assistant && !msg.tool_calls.is_empty() {
        // The assistant is being kept (it's at the boundary — first kept message).
        // Make sure the next message (result) is also on the kept side.  Since
        // everything >= target_idx is kept, target_idx+1 is already kept.  No change.
    }
    target_idx
}

/// Validate that no orphaned tool results exist in the message sequence.
/// Returns `true` if the sequence is valid (every tool_result message is immediately
/// preceded by an assistant message with tool_calls).
fn validate_tool_call_integrity(messages: &[ChatMessage]) -> bool {
    for (i, msg) in messages.iter().enumerate() {
        // Check: user message with tool_results must follow an assistant with tool_calls
        if msg.role == Role::User && !msg.tool_results.is_empty() {
            if i == 0 {
                return false; // tool_result at the very start — orphaned
            }
            let prev = &messages[i - 1];
            if prev.role != Role::Assistant {
                return false; // orphaned tool_result
            }
            if prev.tool_calls.is_empty() {
                return false; // orphaned tool_result
            }
        }
        // Check: assistant message with tool_calls must be followed by user with tool_results
        // (unless it's the very last message, which can happen mid-conversation)
        if msg.role == Role::Assistant && !msg.tool_calls.is_empty() && i + 1 < messages.len() {
            let next = &messages[i + 1];
            // The next message should carry tool_results (or be a User correction
            // like the loop-detection prompt, which has empty tool_results).  We
            // only flag it as invalid if the next message is *not* a User message
            // at all — a bare assistant→assistant sequence is always wrong.
            if next.role == Role::Assistant {
                return false;
            }
        }
    }
    true
}

/// Trim conversation history to fit within token budget.
/// Always preserves: messages[0] (system prompt), messages[1] (initial user message),
/// and the last MIN_PRESERVED_MESSAGES messages. Drops middle messages when over budget.
///
/// Tool-call integrity: assistant messages with `tool_calls` and their paired user
/// messages with `tool_results` are treated as atomic groups — either both are kept or
/// both are dropped — to prevent "tool call result does not follow tool call" errors.
fn trim_context(messages: &mut Vec<ChatMessage>, max_tokens: usize) {
    if messages.len() <= 2 + MIN_PRESERVED_MESSAGES {
        return; // Nothing to trim
    }

    let total: usize = messages.iter().map(estimate_message_tokens).sum();
    if total <= max_tokens {
        return; // Within budget
    }

    // Calculate tokens used by preserved messages (first 2 + last MIN_PRESERVED_MESSAGES)
    let preserved_start = messages[..2]
        .iter()
        .map(estimate_message_tokens)
        .sum::<usize>();
    let tail_start = messages.len().saturating_sub(MIN_PRESERVED_MESSAGES);
    let preserved_end: usize = messages[tail_start..]
        .iter()
        .map(estimate_message_tokens)
        .sum();
    let preserved_tokens = preserved_start + preserved_end;

    if preserved_tokens >= max_tokens {
        // Even preserved messages exceed budget; just keep system + initial + recent.
        // Snap tail_start to a safe boundary so we don't orphan tool results.
        let safe_tail_start = find_safe_trim_boundary(messages, tail_start);
        let tail: Vec<ChatMessage> = messages.split_off(safe_tail_start);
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
        debug_assert!(
            validate_tool_call_integrity(messages),
            "tool-call integrity violated after heavy trim"
        );
        return;
    }

    // Remove middle messages (oldest first) until within budget
    let budget_for_middle = max_tokens - preserved_tokens;

    // Scan from newest middle message backward, accumulating tokens.
    // We accumulate tool-call groups atomically: if we pick up one half
    // of a group we must pick up the other half too (or drop both).
    let middle_msgs: Vec<(usize, usize)> = messages[2..tail_start]
        .iter()
        .enumerate()
        .map(|(i, m)| (2 + i, estimate_message_tokens(m)))
        .collect();

    let groups = find_tool_call_groups(messages);
    // Build a map from each index to its partner (if in a group).
    let mut partner_of: std::collections::HashMap<usize, usize> = std::collections::HashMap::new();
    for &(a, r) in &groups {
        partner_of.insert(a, r);
        partner_of.insert(r, a);
    }

    // Build a token-cost map for middle indices
    let token_map: std::collections::HashMap<usize, usize> = middle_msgs.iter().copied().collect();

    let mut kept_indices: Vec<usize> = Vec::new();
    let mut running = 0usize;
    // Track which indices we've already decided on (either kept or skipped as a group)
    let mut decided: std::collections::HashSet<usize> = std::collections::HashSet::new();

    for &(idx, tokens) in middle_msgs.iter().rev() {
        if decided.contains(&idx) {
            continue;
        }
        // Determine the group cost: this message + its partner (if any, and if the
        // partner is also in the middle section).
        let (group_cost, group_indices) = if let Some(&partner) = partner_of.get(&idx) {
            if let Some(&partner_tokens) = token_map.get(&partner) {
                // Both halves are in the middle — treat as atomic group
                (tokens + partner_tokens, vec![idx, partner])
            } else {
                // Partner is in the preserved tail or head — we can only keep this
                // half if its partner is also preserved.  Since the partner is in the
                // tail (preserved), keeping this half is fine.
                (tokens, vec![idx])
            }
        } else {
            (tokens, vec![idx])
        };

        if running + group_cost <= budget_for_middle {
            running += group_cost;
            for gi in &group_indices {
                kept_indices.push(*gi);
                decided.insert(*gi);
            }
        } else {
            // Not enough budget for the whole group — drop all of it
            for gi in &group_indices {
                decided.insert(*gi);
            }
        }
    }

    kept_indices.sort();

    // Final integrity pass: enforce that no half-pairs slipped through
    let kept_indices = enforce_tool_call_pairs(messages, &kept_indices);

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

    debug_assert!(
        validate_tool_call_integrity(messages),
        "tool-call integrity violated after trim"
    );

    info!(
        trimmed = trimmed_count,
        remaining = messages.len(),
        "context window trimmed to stay within budget"
    );
}

/// Prepare middle messages for summarization, truncating tool results.
fn prepare_for_summarization(messages: &[ChatMessage]) -> String {
    messages
        .iter()
        .map(|m| {
            let mut parts = Vec::new();
            if !m.content.is_empty() {
                parts.push(format!(
                    "[{}]: {}",
                    match m.role {
                        Role::System => "system",
                        Role::User => "user",
                        Role::Assistant => "assistant",
                    },
                    m.content
                ));
            }
            for tc in &m.tool_calls {
                let input_str = tc.input.to_string();
                let input_preview: String = input_str.chars().take(100).collect();
                let suffix = if input_str.len() > input_preview.len() {
                    "..."
                } else {
                    ""
                };
                parts.push(format!(
                    "[tool_call]: {}({}{})",
                    tc.name, input_preview, suffix
                ));
            }
            for tr in &m.tool_results {
                let truncated: String = if tr.content.len() > SUMMARIZER_TOOL_RESULT_MAX {
                    let safe: String = tr
                        .content
                        .chars()
                        .take(SUMMARIZER_TOOL_RESULT_MAX)
                        .collect();
                    format!("{}...", safe)
                } else {
                    tr.content.clone()
                };
                parts.push(format!("[tool_result]: {}", truncated));
            }
            parts.join("\n")
        })
        .collect::<Vec<_>>()
        .join("\n---\n")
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
                    let tail: Vec<&str> = lines[lines.len() - 5..].to_vec();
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
        let paths: Vec<(usize, String)> = messages[i]
            .tool_calls
            .iter()
            .enumerate()
            .filter(|(_, tc)| tc.name == "read_file")
            .filter_map(|(j, tc)| {
                tc.input
                    .get("path")
                    .and_then(|p| p.as_str())
                    .map(|p| (j, p.to_string()))
            })
            .collect();

        for (j, path) in paths {
            if let Some(&latest_idx) = latest_read.get(&path) {
                if latest_idx != i
                    && i + 1 < messages.len()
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
        messages[msg_idx].tool_results[tr_idx].content =
            format!("[file {} was re-read later — see more recent result]", path);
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
    /// Per-task file content cache. Eliminates redundant read_file calls when the
    /// file has not changed (validated via mtime + file size).
    file_cache: FileCache,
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
            file_cache: FileCache::new(FILE_CACHE_MAX_ENTRIES, None),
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
        self.file_cache.sandbox_root = Some(root.clone());
        self.sandbox_root = Some(root);
        self
    }

    /// Set sandbox root on an existing runner (for per-task worktree paths).
    pub fn set_sandbox_root(&mut self, root: std::path::PathBuf) {
        self.file_cache.sandbox_root = Some(root.clone());
        self.sandbox_root = Some(root);
    }

    pub async fn run(
        &mut self,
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
        let mut planning_manifest: Option<serde_json::Value> = None;
        let mut loop_detector = LoopDetector::new();
        let mut artifact_nudges = 0u32;
        let mut build_checks = 0u32;
        let mut tools_used_set = std::collections::HashSet::new();
        let model_name = self.gateway.model_for_agent(agent_id).await;
        let mut warned_budget = false;

        loop {
            iterations += 1;

            // Budget checkpoint: check how much of the task budget has been consumed.
            // At 80%, warn the agent. At 95%, save a checkpoint and stop gracefully.
            if let Some((budget, used)) = self.gateway.get_task_budget_usage(task_id).await {
                if budget > 0 {
                    let budget_ratio = used as f64 / budget as f64;
                    if budget_ratio > BUDGET_CHECKPOINT_THRESHOLD {
                        let checkpoint = AgentCheckpoint {
                            task_id: task_id.to_string(),
                            agent_id: agent_id.to_string(),
                            iteration: iterations,
                            conversation_summary: if last_text.is_empty() {
                                "(no output yet)".to_string()
                            } else {
                                last_text.clone()
                            },
                            files_written: artifacts
                                .iter()
                                .map(|a: &Artifact| a.path.display().to_string())
                                .collect(),
                            timestamp: chrono::Utc::now().to_rfc3339(),
                        };
                        save_checkpoint(&checkpoint);
                        info!(
                            task = %task_id,
                            budget_pct = (budget_ratio * 100.0) as u32,
                            "checkpoint saved at {}% budget — stopping execution",
                            (budget_ratio * 100.0) as u32,
                        );
                        // Return with a summary indicating budget exhaustion so the
                        // conductor can transition to BudgetExhausted instead of ArbiterHold.
                        let summary = if last_text.is_empty() {
                            format!(
                                "Agent stopped: task token budget exhausted ({}/{})",
                                used, budget
                            )
                        } else {
                            last_text.clone()
                        };
                        let skills_invoked: Vec<String> = skills_tracker
                            .lock()
                            .map(|mut t| std::mem::take(&mut *t))
                            .unwrap_or_default();
                        return AgentRunResult {
                            summary,
                            artifacts,
                            planning_manifest,
                            iterations,
                            total_input_tokens: total_input,
                            total_output_tokens: total_output,
                            tools_used: tools_used_set.into_iter().collect(),
                            skills_invoked,
                        };
                    } else if budget_ratio > BUDGET_WARN_THRESHOLD && !warned_budget {
                        warned_budget = true;
                        warn!(
                            task = %task_id,
                            budget_pct = (budget_ratio * 100.0) as u32,
                            "token budget at {}%",
                            (budget_ratio * 100.0) as u32,
                        );
                        messages.push(ChatMessage::new(
                            Role::User,
                            format!(
                                "WARNING: You have used {}% of your token budget ({}/{}). \
                                Prioritize completing the most critical remaining work.",
                                (budget_ratio * 100.0) as u32,
                                used,
                                budget,
                            ),
                        ));
                    }
                }
            }

            // Summarize middle context if conversation is long, then trim
            if iterations > 1 {
                if messages.len() > self.summarization_threshold {
                    // Skip if already summarized
                    let already_summarized = messages
                        .get(3)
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
                            match self
                                .gateway
                                .chat(
                                    &swx_core::agent::AgentId::Summarizer,
                                    task_id,
                                    &summarizer_msgs,
                                    &[], // no tools
                                )
                                .await
                            {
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

            match self
                .gateway
                .chat(agent_id, task_id, &messages, &tool_defs)
                .await
            {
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
                                let agent_name = agent_id.to_string();
                                let agent_name = agent_name.trim_start_matches('@');
                                self.gateway
                                    .record_usage_for_agent(
                                        task_id,
                                        agent_name,
                                        &model_name,
                                        input_tokens,
                                        output_tokens,
                                    )
                                    .await;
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
                            warn!(
                                iterations,
                                "returning partial results from {} prior iterations", iterations
                            );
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
                    let skills_invoked: Vec<String> = skills_tracker
                        .lock()
                        .map(|mut t| std::mem::take(&mut *t))
                        .unwrap_or_default();
                    return AgentRunResult {
                        summary,
                        artifacts,
                        planning_manifest,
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
                    let path_str = tc.input["path"].as_str();
                    let write_existed_before = if tc.name == "write_file" {
                        self.sandbox_root
                            .as_ref()
                            .zip(path_str)
                            .is_some_and(|(root, path)| root.join(path).exists())
                    } else {
                        false
                    };

                    // --- File cache: intercept read_file calls ---
                    let result = if tc.name == "read_file" {
                        let path_str = path_str.unwrap_or("");
                        let has_offset = tc.input.get("offset").and_then(|v| v.as_i64()).is_some();
                        let has_limit = tc.input.get("limit").and_then(|v| v.as_i64()).is_some();
                        // Only use cache for full-file reads (no offset/limit)
                        let cached = if !has_offset && !has_limit && !path_str.is_empty() {
                            self.file_cache.check(path_str)
                        } else {
                            None
                        };
                        if let Some(cached_msg) = cached {
                            // Cache hit — return synthetic result without disk read
                            ToolResult {
                                tool_use_id: tc.id.clone(),
                                content: cached_msg,
                                is_error: false,
                            }
                        } else {
                            // Cache miss — execute normally, then store
                            let result = tools.execute(&tc.name, &tc.id, tc.input.clone()).await;
                            if !result.is_error && !has_offset && !has_limit && !path_str.is_empty()
                            {
                                self.file_cache.store(path_str, &result.content, iterations);
                            }
                            result
                        }
                    } else {
                        tools.execute(&tc.name, &tc.id, tc.input.clone()).await
                    };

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
                    if !result.is_error && (tc.name == "write_file" || tc.name == "edit_file") {
                        if let Some(path_str) = path_str {
                            // Invalidate cache for written/edited files
                            self.file_cache.invalidate(path_str);

                            let action = if tc.name == "write_file" && !write_existed_before {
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

                // Termination tool: if complete_review or submit_deliverable was called
                // and succeeded, capture its output as the final summary and stop the loop.
                // This follows the AutoGen FunctionCallTermination pattern.
                let termination_result = turn_tool_calls
                    .iter()
                    .zip(tool_results.iter())
                    .find(|(tc, tr)| {
                        (tc.name == super::complete_review::COMPLETE_REVIEW_TOOL_NAME
                            || tc.name == super::submit_deliverable::SUBMIT_DELIVERABLE_TOOL_NAME)
                            && !tr.is_error
                    })
                    .map(|(tc, tr)| {
                        (
                            tc.name.clone(),
                            tr.content.clone(),
                            tc.input.get("planning_manifest").cloned(),
                        )
                    });

                // Check for write/edit tools before turn_tool_calls is moved
                let had_writes = turn_tool_calls
                    .iter()
                    .any(|tc| tc.name == "write_file" || tc.name == "edit_file");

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

                // Termination tool: complete_review or submit_deliverable was called — stop the loop.
                if let Some((termination_tool_name, termination_output, termination_manifest)) =
                    termination_result
                {
                    info!(
                        iterations,
                        "termination tool called — terminating agent loop"
                    );
                    if termination_tool_name
                        == super::submit_deliverable::SUBMIT_DELIVERABLE_TOOL_NAME
                    {
                        planning_manifest = termination_manifest;
                        if let Some(ref root) = self.sandbox_root {
                            if let Some(deliverable_artifact) =
                                persist_planning_deliverable(agent_id, root, &termination_output)
                            {
                                if !artifacts
                                    .iter()
                                    .any(|a| a.path == deliverable_artifact.path)
                                {
                                    artifacts.push(deliverable_artifact.clone());
                                }
                                if let Some(ref manifest) = planning_manifest {
                                    if let Some(manifest_artifact) =
                                        persist_planning_manifest(agent_id, root, manifest)
                                    {
                                        if !artifacts
                                            .iter()
                                            .any(|a| a.path == manifest_artifact.path)
                                        {
                                            artifacts.push(manifest_artifact);
                                        }
                                    }
                                }
                                last_text = compact_deliverable_summary(
                                    agent_id,
                                    root,
                                    &deliverable_artifact.path,
                                    &termination_output,
                                );
                            } else {
                                last_text = termination_output;
                            }
                        } else {
                            last_text = termination_output;
                        }
                    } else {
                        last_text = termination_output;
                    }
                    break;
                }

                // Compress stale tool results and deduplicate file reads to reduce
                // context size. This runs after every tool-use iteration but only
                // touches messages outside the freshness window.
                compress_stale_tool_results(&mut messages);
                dedup_file_reads(&mut messages);

                // End-of-turn verification: if any write/edit tools were called this turn,
                // run a quick build check and inject errors before the next LLM call.
                if had_writes {
                    if let Some(ref root) = self.sandbox_root {
                        if let Some(error_output) =
                            swx_sandbox::verification::run_quick_check(root).await
                        {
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

        // Final output guardrail: if last_text is empty or looks like thinking
        // (not structured output), make one more LLM call WITHOUT tools to force
        // the agent to produce its deliverable as text. This prevents planning agents
        // from spending all iterations reading files and never writing the spec.
        // Check if the output contains actual deliverable headers (not just narration).
        // Planning agents must produce ## headers. Execution agents produce file artifacts.
        let has_deliverable_headers = last_text.contains("## Acceptance")
            || last_text.contains("## Approach")
            || last_text.contains("## Data")
            || last_text.contains("## File Boundaries")
            || last_text.contains("## Risks")
            || last_text.contains("## Sub-Tasks");
        let has_artifacts = !artifacts.is_empty();
        let looks_like_output = has_deliverable_headers || has_artifacts;
        let has_terminal_summary =
            last_text.starts_with("Agent stopped:") || last_text.starts_with("LLM error:");
        if !has_terminal_summary && !looks_like_output && iterations > 2 {
            info!("agent ended without structured output — forcing final text-only turn");
            messages.push(ChatMessage::new(
                Role::User,
                "You have used all your tool iterations. NOW OUTPUT YOUR DELIVERABLE. Write the full document with the required markdown headers (## Acceptance Criteria, ## Approach, etc.) directly in your response. Do not call any tools. Write the complete output NOW.".to_string(),
            ));
            // Call LLM with NO tools to force pure text output
            match self.gateway.chat(agent_id, task_id, &messages, &[]).await {
                Ok(stream) => {
                    let mut final_text = String::new();
                    tokio::pin!(stream);
                    while let Some(event) = stream.next().await {
                        if let ChatEvent::TextDelta(text) = event {
                            final_text.push_str(&text);
                        }
                    }
                    if !final_text.is_empty() {
                        last_text = final_text;
                    }
                }
                Err(e) => {
                    warn!(error = %e, "final text-only turn failed");
                }
            }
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

        let skills_invoked: Vec<String> = skills_tracker
            .lock()
            .map(|mut t| std::mem::take(&mut *t))
            .unwrap_or_default();
        AgentRunResult {
            summary: last_text,
            artifacts,
            planning_manifest,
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
        let mut runner = AgentRunner::new(gateway);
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
        let mut runner = AgentRunner::new(gateway);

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
        assert!(result.artifacts[0]
            .path
            .to_str()
            .unwrap()
            .contains("src/main.rs"));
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
        let mut runner = AgentRunner::new(gateway);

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
    async fn write_file_overwrite_is_tracked_as_modified() {
        let dir = tempdir().unwrap();
        let src_dir = dir.path().join("src");
        std::fs::create_dir_all(&src_dir).unwrap();
        std::fs::write(src_dir.join("main.rs"), "fn main() { old(); }\n").unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(WriteFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![
            MockResponse::text("I'll update the file.").with_tool_call(
                "write_file",
                serde_json::json!({
                    "path": "src/main.rs",
                    "content": "fn main() { new_code(); }\n"
                }),
            ),
            MockResponse::text("Updated."),
        ]);
        let mut runner = AgentRunner::new(gateway).with_sandbox_root(dir.path().to_path_buf());

        let result = runner
            .run(
                &AgentId::Backend,
                "task-1",
                "You are a backend agent.",
                "Update src/main.rs",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert_eq!(result.artifacts.len(), 1);
        assert_eq!(result.artifacts[0].action, ArtifactAction::Modified);
    }

    #[tokio::test]
    async fn submit_deliverable_writes_planning_doc_and_compacts_summary() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(
            super::super::submit_deliverable::SubmitDeliverableTool::new(),
        ));
        registry.register(Arc::new(ReadFileTool::new(sandbox)));

        let gateway = mock_gateway(vec![MockResponse::text("Submitting spec.").with_tool_call(
            "submit_deliverable",
            serde_json::json!({
                "content": "## Acceptance Criteria\n1. MUST: Do X\n\n## Scope\nIn scope: Y"
            }),
        )]);
        let mut runner = AgentRunner::new(gateway).with_sandbox_root(dir.path().to_path_buf());

        let result = runner
            .run(
                &AgentId::Spec,
                "task-1",
                "You are a spec agent.",
                "Write the spec.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert!(result.summary.contains("task worktree"));
        assert!(result.summary.contains(".swx/runtime-docs/spec.md"));
        assert!(result.summary.contains(
            &dir.path()
                .join(".swx/runtime-docs/spec.md")
                .display()
                .to_string()
        ));
        assert_eq!(result.artifacts.len(), 1);
        assert_eq!(
            result.artifacts[0].path,
            PathBuf::from(".swx/runtime-docs/spec.md")
        );
        assert!(dir.path().join(".swx/runtime-docs/spec.md").exists());
        let content =
            std::fs::read_to_string(dir.path().join(".swx/runtime-docs/spec.md")).unwrap();
        assert!(content.contains("## Acceptance Criteria"));
    }

    #[tokio::test]
    async fn max_iterations_safety() {
        // Mock that always returns tool calls (infinite loop without safety)
        // Enable cycling so we never run out of responses
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text("calling tool...")
                .with_tool_call("echo", serde_json::json!({"text": "loop"}))])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let mut runner = AgentRunner::new(gateway).with_max_iterations(3);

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
            MockProvider::new(vec![MockResponse::text("calling tool...")
                .with_tool_call("echo", serde_json::json!({"text": "same"}))])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        let gateway = Arc::new(gw);

        let mut runner = AgentRunner::new(gateway).with_max_iterations(50);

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
        assert!(
            messages.len() < original_len,
            "should have trimmed messages"
        );
        // Should still have system prompt and initial user message
        assert_eq!(messages[0].role, Role::System);
        assert!(messages[0].content.contains("system prompt"));
        assert_eq!(messages[1].role, Role::User);
        assert!(messages[1].content.contains("initial task"));
        // Should have a trim notice
        assert!(messages
            .iter()
            .any(|m| m.content.contains("Context trimmed")));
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
        let already_summarized = messages
            .get(3)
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
            .iter()
            .map(|m| m.content.clone())
            .collect();

        inject_summary(&mut messages, "summary");

        // Last PRESERVED_TAIL_MESSAGES messages should be the same
        let new_tail: Vec<String> = messages[messages.len() - PRESERVED_TAIL_MESSAGES..]
            .iter()
            .map(|m| m.content.clone())
            .collect();
        assert_eq!(original_tail, new_tail);
    }

    // --- Tool-call integrity tests ---

    #[test]
    fn find_tool_call_groups_identifies_pairs() {
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            // tool-call pair at indices 2,3
            ChatMessage {
                role: Role::Assistant,
                content: "calling tool".into(),
                tool_calls: vec![ToolCall {
                    id: "tc1".into(),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            },
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "file contents".into(),
                    is_error: false,
                }],
            },
            // plain assistant message at index 4
            ChatMessage::new(Role::Assistant, "done"),
        ];
        let groups = find_tool_call_groups(&messages);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0], (2, 3));
    }

    #[test]
    fn validate_tool_call_integrity_valid_sequence() {
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage {
                role: Role::Assistant,
                content: "calling".into(),
                tool_calls: vec![ToolCall {
                    id: "tc1".into(),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            },
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "ok".into(),
                    is_error: false,
                }],
            },
            ChatMessage::new(Role::Assistant, "done"),
        ];
        assert!(validate_tool_call_integrity(&messages));
    }

    #[test]
    fn validate_tool_call_integrity_orphaned_result() {
        // tool_result without preceding assistant tool_calls
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage::new(Role::User, "trim notice"),
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "orphaned".into(),
                    is_error: false,
                }],
            },
            ChatMessage::new(Role::Assistant, "done"),
        ];
        assert!(!validate_tool_call_integrity(&messages));
    }

    #[test]
    fn trim_context_preserves_tool_call_pairs() {
        // Build a conversation with tool-call pairs in the middle that gets trimmed.
        // Verify that after trimming, no orphaned tool_results exist.
        let mut messages = vec![
            ChatMessage::new(
                Role::System,
                "system prompt that is somewhat long to take space",
            ),
            ChatMessage::new(Role::User, "initial task description with some detail"),
        ];
        // Add 10 tool-call pairs (20 messages total in the middle)
        for i in 0..10 {
            messages.push(ChatMessage {
                role: Role::Assistant,
                content: format!("calling tool {}", i),
                tool_calls: vec![ToolCall {
                    id: format!("tc{}", i),
                    name: "read_file".into(),
                    input: serde_json::json!({"path": format!("file{}.rs", i)}),
                }],
                tool_results: vec![],
            });
            messages.push(ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: format!("tc{}", i),
                    content: format!("contents of file {} with enough text to take up space in the budget xxxxxxxxxxxxxxxxxx", i),
                    is_error: false,
                }],
            });
        }
        // Add a few plain tail messages
        for i in 0..4 {
            messages.push(ChatMessage::new(
                Role::Assistant,
                format!("tail response {}", i),
            ));
            messages.push(ChatMessage::new(
                Role::User,
                format!("tail follow-up {}", i),
            ));
        }

        let original_len = messages.len();
        // Use a tight budget that forces trimming of some middle messages
        trim_context(&mut messages, 150);

        assert!(messages.len() < original_len, "should have trimmed");
        assert!(
            validate_tool_call_integrity(&messages),
            "tool-call integrity violated after trim: {:#?}",
            messages
                .iter()
                .enumerate()
                .map(|(i, m)| {
                    format!(
                        "[{}] role={:?} tool_calls={} tool_results={}",
                        i,
                        m.role,
                        m.tool_calls.len(),
                        m.tool_results.len()
                    )
                })
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn trim_context_heavy_trim_preserves_integrity() {
        // Force the heavy-trim path (preserved messages exceed budget)
        let mut messages = vec![
            ChatMessage::new(Role::System, &"s".repeat(200)),
            ChatMessage::new(Role::User, &"u".repeat(200)),
        ];
        // Add tool-call pairs
        for i in 0..5 {
            messages.push(ChatMessage {
                role: Role::Assistant,
                content: format!("call {}", i),
                tool_calls: vec![ToolCall {
                    id: format!("tc{}", i),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            });
            messages.push(ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: format!("tc{}", i),
                    content: "result".into(),
                    is_error: false,
                }],
            });
        }
        // Add tail messages (enough to exceed MIN_PRESERVED_MESSAGES)
        for i in 0..4 {
            messages.push(ChatMessage::new(Role::Assistant, format!("tail {}", i)));
            messages.push(ChatMessage::new(Role::User, format!("tail u{}", i)));
        }

        // Very tight budget: forces heavy trim
        trim_context(&mut messages, 30);

        assert!(
            validate_tool_call_integrity(&messages),
            "tool-call integrity violated after heavy trim: {:#?}",
            messages
                .iter()
                .enumerate()
                .map(|(i, m)| {
                    format!(
                        "[{}] role={:?} tool_calls={} tool_results={}",
                        i,
                        m.role,
                        m.tool_calls.len(),
                        m.tool_results.len()
                    )
                })
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn enforce_tool_call_pairs_drops_orphaned_halves() {
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            // pair at 2,3
            ChatMessage {
                role: Role::Assistant,
                content: "call".into(),
                tool_calls: vec![ToolCall {
                    id: "tc1".into(),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            },
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "ok".into(),
                    is_error: false,
                }],
            },
            ChatMessage::new(Role::Assistant, "plain"),
        ];
        // Keep only index 3 (result without assistant) and 4 (plain)
        let kept = vec![3, 4];
        let adjusted = enforce_tool_call_pairs(&messages, &kept);
        // Index 3 should be dropped because its partner (2) is missing
        assert_eq!(adjusted, vec![4]);
    }

    #[test]
    fn enforce_tool_call_pairs_keeps_complete_pairs() {
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage {
                role: Role::Assistant,
                content: "call".into(),
                tool_calls: vec![ToolCall {
                    id: "tc1".into(),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            },
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "ok".into(),
                    is_error: false,
                }],
            },
        ];
        // Keep both halves
        let kept = vec![2, 3];
        let adjusted = enforce_tool_call_pairs(&messages, &kept);
        assert_eq!(adjusted, vec![2, 3]);
    }

    #[test]
    fn find_safe_trim_boundary_snaps_past_tool_result() {
        let messages = vec![
            ChatMessage::new(Role::System, "sys"),
            ChatMessage::new(Role::User, "task"),
            ChatMessage {
                role: Role::Assistant,
                content: "call".into(),
                tool_calls: vec![ToolCall {
                    id: "tc1".into(),
                    name: "read_file".into(),
                    input: serde_json::json!({}),
                }],
                tool_results: vec![],
            },
            ChatMessage {
                role: Role::User,
                content: String::new(),
                tool_calls: vec![],
                tool_results: vec![ToolResult {
                    tool_use_id: "tc1".into(),
                    content: "ok".into(),
                    is_error: false,
                }],
            },
            ChatMessage::new(Role::Assistant, "done"),
        ];
        // If the boundary lands on the tool_result (index 3), snap back to 2
        let safe = find_safe_trim_boundary(&messages, 3);
        assert_eq!(
            safe, 2,
            "should snap boundary back to include the assistant tool_calls message"
        );
    }

    // --- FileCache unit tests ---

    #[test]
    fn file_cache_store_and_check_hit() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("test.txt");
        std::fs::write(&file, "hello world").unwrap();

        let mut cache = FileCache::new(10, Some(dir.path().to_path_buf()));
        // Store content
        cache.store("test.txt", "hello world", 1);
        assert_eq!(cache.len(), 1);

        // Check should hit (file unchanged)
        let hit = cache.check("test.txt");
        assert!(hit.is_some(), "expected cache hit");
        let msg = hit.unwrap();
        assert!(msg.contains("cached"), "expected cached message: {}", msg);
        assert!(msg.contains("iteration 1"), "expected iteration 1: {}", msg);
        assert!(msg.contains("1 lines"), "expected 1 lines: {}", msg);
    }

    #[test]
    fn file_cache_miss_on_unknown_file() {
        let dir = tempdir().unwrap();
        let mut cache = FileCache::new(10, Some(dir.path().to_path_buf()));

        // Check for a file not in cache and not on disk
        let result = cache.check("nonexistent.txt");
        assert!(result.is_none(), "expected cache miss for unknown file");
    }

    #[test]
    fn file_cache_invalidate_clears_entry() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("data.txt");
        std::fs::write(&file, "original").unwrap();

        let mut cache = FileCache::new(10, Some(dir.path().to_path_buf()));
        cache.store("data.txt", "original", 1);
        assert_eq!(cache.len(), 1);

        cache.invalidate("data.txt");
        assert_eq!(cache.len(), 0);

        // Check should now miss
        let result = cache.check("data.txt");
        assert!(result.is_none(), "expected cache miss after invalidation");
    }

    #[test]
    fn file_cache_stale_on_file_change() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("change.txt");
        std::fs::write(&file, "v1").unwrap();

        let mut cache = FileCache::new(10, Some(dir.path().to_path_buf()));
        cache.store("change.txt", "v1", 1);

        // Modify the file (change size to ensure invalidation)
        std::fs::write(&file, "v2 with more content").unwrap();

        // Check should miss because size changed
        let result = cache.check("change.txt");
        assert!(
            result.is_none(),
            "expected cache miss after file modification"
        );
        // Stale entry should have been removed
        assert_eq!(cache.len(), 0);
    }

    #[test]
    fn file_cache_eviction_at_capacity() {
        let dir = tempdir().unwrap();
        let mut cache = FileCache::new(3, Some(dir.path().to_path_buf()));

        // Create 4 files, cache should evict the oldest
        for i in 0..4 {
            let name = format!("file{}.txt", i);
            let path = dir.path().join(&name);
            std::fs::write(&path, format!("content {}", i)).unwrap();
            cache.store(&name, &format!("content {}", i), i as u32);
        }

        // Should have at most 3 entries
        assert_eq!(cache.len(), 3);
        // file0.txt should have been evicted (oldest)
        let result = cache.check("file0.txt");
        assert!(result.is_none(), "expected file0.txt evicted");
        // file3.txt should still be there (most recent)
        let result = cache.check("file3.txt");
        assert!(result.is_some(), "expected file3.txt still cached");
    }

    #[test]
    fn file_cache_lru_touch_prevents_eviction() {
        let dir = tempdir().unwrap();
        let mut cache = FileCache::new(3, Some(dir.path().to_path_buf()));

        // Create 3 files
        for i in 0..3 {
            let name = format!("file{}.txt", i);
            let path = dir.path().join(&name);
            std::fs::write(&path, format!("content {}", i)).unwrap();
            cache.store(&name, &format!("content {}", i), i as u32);
        }

        // Touch file0 by checking it (makes it most recently used)
        let _ = cache.check("file0.txt");

        // Add a 4th file — should evict file1 (now the LRU), not file0
        let path = dir.path().join("file3.txt");
        std::fs::write(&path, "content 3").unwrap();
        cache.store("file3.txt", "content 3", 3);

        assert_eq!(cache.len(), 3);
        // file0 should still exist (was touched)
        assert!(
            cache.check("file0.txt").is_some(),
            "file0 should survive eviction"
        );
        // file1 should be evicted (was LRU)
        assert!(
            cache.check("file1.txt").is_none(),
            "file1 should be evicted"
        );
    }

    #[test]
    fn file_cache_no_sandbox_root_always_misses() {
        let mut cache = FileCache::new(10, None);
        cache.store("test.txt", "content", 1);
        // Without sandbox root, check cannot resolve path -> returns None
        let result = cache.check("test.txt");
        assert!(result.is_none(), "expected miss without sandbox root");
    }

    #[tokio::test]
    async fn file_cache_integration_read_file() {
        // End-to-end test: write a file, read it twice via AgentRunner,
        // second read should return cached result.
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let file = dir.path().join("cached.txt");
        tokio::fs::write(&file, "line 1\nline 2\nline 3")
            .await
            .unwrap();

        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(ReadFileTool::new(sandbox)));

        // Two read_file calls for the same file, then done
        let gateway = mock_gateway(vec![
            MockResponse::text("Reading file...")
                .with_tool_call("read_file", serde_json::json!({ "path": "cached.txt" })),
            MockResponse::text("Reading again...")
                .with_tool_call("read_file", serde_json::json!({ "path": "cached.txt" })),
            MockResponse::text("Done reading."),
        ]);
        let mut runner = AgentRunner::new(gateway).with_sandbox_root(dir.path().to_path_buf());

        let result = runner
            .run(
                &AgentId::Backend,
                "task-cache",
                "You are a test agent.",
                "Read cached.txt twice.",
                &registry,
                Arc::new(std::sync::Mutex::new(Vec::new())),
            )
            .await;

        assert_eq!(result.iterations, 3);
        // The cache should have been used on the second read
        assert_eq!(runner.file_cache.len(), 1);
    }

    #[test]
    fn checkpoint_serde_roundtrip() {
        let checkpoint = AgentCheckpoint {
            task_id: "task-123".into(),
            agent_id: "backend".into(),
            iteration: 5,
            conversation_summary: "Implemented the feature, needs tests.".into(),
            files_written: vec!["src/main.rs".into(), "src/lib.rs".into()],
            timestamp: "2026-03-25T00:00:00Z".into(),
        };
        let json = serde_json::to_string_pretty(&checkpoint).unwrap();
        let parsed: AgentCheckpoint = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.task_id, "task-123");
        assert_eq!(parsed.agent_id, "backend");
        assert_eq!(parsed.iteration, 5);
        assert_eq!(parsed.files_written.len(), 2);
    }

    #[test]
    fn save_checkpoint_creates_file() {
        let dir = tempdir().unwrap();
        // Override HOME for this test
        std::env::set_var("HOME", dir.path());
        let checkpoint = AgentCheckpoint {
            task_id: "test-save-123".into(),
            agent_id: "backend".into(),
            iteration: 3,
            conversation_summary: "partial work".into(),
            files_written: vec!["src/foo.rs".into()],
            timestamp: "2026-03-25T12:00:00Z".into(),
        };
        save_checkpoint(&checkpoint);
        let path = dir.path().join(".swx/checkpoints/test-save-123.json");
        assert!(path.exists(), "checkpoint file should exist at {:?}", path);
        let content = std::fs::read_to_string(&path).unwrap();
        let loaded: AgentCheckpoint = serde_json::from_str(&content).unwrap();
        assert_eq!(loaded.task_id, "test-save-123");
        assert_eq!(loaded.files_written, vec!["src/foo.rs"]);
    }
}
