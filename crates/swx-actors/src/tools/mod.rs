use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::provider::{ToolDefinition, ToolResult};

pub mod activate_skill;
pub mod command;
pub mod complete_review;
pub mod edit_file;
pub mod git;
pub mod list_files;
pub mod query_peer;
pub mod read_file;
pub mod runner;
pub mod sandbox;
pub mod search;
pub mod semantic_search;
pub mod submit_deliverable;
pub mod write_file;

/// Directories that should always be skipped when listing or searching files.
/// These are large generated/vendored dirs that blow up LLM context.
pub const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".git",
    "dist",
    "build",
    ".next",
    "__pycache__",
    ".venv",
    "venv",
    ".tox",
    "vendor",
    ".cargo",
];

/// Max bytes of tool output before generic truncation (50KB).
pub const MAX_TOOL_OUTPUT_BYTES: usize = 50_000;

/// Max entries before list_files compression kicks in.
const LIST_FILES_THRESHOLD: usize = 100;
/// Entries to keep when list_files compresses.
const LIST_FILES_KEEP: usize = 50;
/// Large list threshold for directory tree summary.
const LIST_FILES_TREE_THRESHOLD: usize = 500;
/// Max matches before search_files compression kicks in.
const SEARCH_THRESHOLD: usize = 30;
/// Matches to keep when search_files compresses.
const SEARCH_KEEP: usize = 20;
/// Max bytes for head+tail compression (run_command, git_diff).
const HEAD_TAIL_BYTES: usize = 4096;
/// Max bytes for error output preservation.
const ERROR_MAX_BYTES: usize = 8192;

/// Check if a path component matches an ignored directory.
pub fn path_is_ignored(path: &std::path::Path) -> bool {
    path.components().any(|c| {
        if let std::path::Component::Normal(s) = c {
            IGNORED_DIRS.contains(&s.to_str().unwrap_or(""))
        } else {
            false
        }
    })
}

/// Truncate tool output if it exceeds the max size.
/// DEPRECATED: Use compress_tool_result() at the runner level instead.
/// Kept temporarily until per-tool callers are removed.
pub fn truncate_output(output: String) -> String {
    truncate_generic(output)
}

/// Find the last valid UTF-8 char boundary at or before `index`.
fn utf8_safe_index(s: &str, index: usize) -> usize {
    if index >= s.len() {
        return s.len();
    }
    let mut i = index;
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

/// Generic truncation at MAX_TOOL_OUTPUT_BYTES, cutting at last newline.
fn truncate_generic(output: String) -> String {
    if output.len() <= MAX_TOOL_OUTPUT_BYTES {
        return output;
    }
    let safe_end = utf8_safe_index(&output, MAX_TOOL_OUTPUT_BYTES);
    let cut = output[..safe_end].rfind('\n').unwrap_or(safe_end);
    format!(
        "{}\n\n... [OUTPUT TRUNCATED — {} bytes total, showing first {}]",
        &output[..cut],
        output.len(),
        cut
    )
}

/// Compress tool result based on tool-specific strategies.
/// Called by AgentRunner after tool execution, before appending to conversation.
#[must_use]
pub fn compress_tool_result(tool_name: &str, mut result: ToolResult) -> ToolResult {
    let original_len = result.content.len();

    let strategy = match tool_name {
        "list_files" => {
            result.content = compress_list_files(result.content);
            "list_files"
        }
        "search_files" => {
            result.content = compress_search_files(result.content);
            "search_files"
        }
        "run_command" | "git_diff" => {
            result.content = compress_head_tail(result.content, result.is_error);
            "head_tail"
        }
        // These tools produce bounded/small output — no compression
        "read_file" | "write_file" | "edit_file" | "git_status" | "git_commit"
        | "activate_skill" | "complete_review" | "submit_deliverable" => "passthrough",
        // Generic fallback for query_peer, unknown tools
        _ => {
            result.content = truncate_generic(result.content);
            "generic"
        }
    };

    let compressed_len = result.content.len();
    if compressed_len < original_len {
        tracing::debug!(
            tool = tool_name,
            original = original_len,
            compressed = compressed_len,
            strategy = strategy,
            "tool result compressed"
        );
    }

    result
}

fn compress_list_files(output: String) -> String {
    let lines: Vec<&str> = output.lines().collect();
    if lines.len() <= LIST_FILES_THRESHOLD {
        return output;
    }
    // Very large listings: produce directory tree summary
    if lines.len() > LIST_FILES_TREE_THRESHOLD {
        use std::collections::HashMap;
        let mut dir_counts: HashMap<&str, usize> = HashMap::new();
        for line in &lines {
            let dir = line.rsplit_once('/').map(|(d, _)| d).unwrap_or(".");
            // Take only the first path component for top-level grouping
            let top = dir.split('/').next().unwrap_or(".");
            *dir_counts.entry(top).or_default() += 1;
        }
        let mut dirs: Vec<_> = dir_counts.into_iter().collect();
        dirs.sort_by(|a, b| b.1.cmp(&a.1));
        let tree: Vec<String> = dirs
            .iter()
            .map(|(d, c)| format!("  {}/  ({} files)", d, c))
            .collect();
        return format!(
            "{} files total. Directory tree:\n{}\n\n[Use a more specific path to list individual files.]",
            lines.len(),
            tree.join("\n")
        );
    }
    let kept: Vec<&str> = lines[..LIST_FILES_KEEP].to_vec();
    format!(
        "{}\n\n... [{} total files, showing first {}. Use a more specific path to narrow results.]",
        kept.join("\n"),
        lines.len(),
        LIST_FILES_KEEP
    )
}

fn compress_search_files(output: String) -> String {
    let lines: Vec<&str> = output.lines().collect();
    if lines.len() <= SEARCH_THRESHOLD {
        return output;
    }
    let kept: Vec<&str> = lines[..SEARCH_KEEP].to_vec();
    format!(
        "{}\n\n... [{} total matches, showing first {}. Use a more specific pattern to narrow results.]",
        kept.join("\n"),
        lines.len(),
        SEARCH_KEEP
    )
}

fn compress_head_tail(output: String, is_error: bool) -> String {
    // Errors: preserve full content up to ERROR_MAX_BYTES
    if is_error {
        if output.len() <= ERROR_MAX_BYTES {
            return output;
        }
        return head_tail_split(&output, ERROR_MAX_BYTES / 2);
    }

    let total_budget = HEAD_TAIL_BYTES * 2; // 8KB total
    if output.len() <= total_budget {
        return output;
    }
    head_tail_split(&output, HEAD_TAIL_BYTES)
}

fn head_tail_split(output: &str, half_budget: usize) -> String {
    let safe_head = utf8_safe_index(output, half_budget);
    let head_end = output[..safe_head].rfind('\n').unwrap_or(safe_head);
    let tail_start_search = output.len().saturating_sub(half_budget);
    let safe_tail_search = utf8_safe_index(output, tail_start_search);
    let tail_start = output[safe_tail_search..]
        .find('\n')
        .map(|p| safe_tail_search + p + 1)
        .unwrap_or(safe_tail_search);

    let head_lines = output[..head_end].lines().count();
    let tail_lines = output[tail_start..].lines().count();
    let total_lines = output.lines().count();
    let trimmed_lines = total_lines.saturating_sub(head_lines + tail_lines);

    format!(
        "{}\n\n... [trimmed {} lines out of {} total]\n\n{}",
        &output[..head_end],
        trimmed_lines,
        total_lines,
        &output[tail_start..]
    )
}

/// Trait for all agent tools. Tools return Ok(content) on success or Err(message) on failure.
#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    fn parameters_schema(&self) -> serde_json::Value;
    async fn execute(&self, params: serde_json::Value) -> Result<String, String>;
}

/// Registry of available tools.
#[derive(Default)]
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

impl ToolRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&mut self, tool: Arc<dyn Tool>) {
        self.tools.insert(tool.name().to_string(), tool);
    }

    pub fn has_tool(&self, name: &str) -> bool {
        self.tools.contains_key(name)
    }

    pub fn definitions(&self) -> Vec<ToolDefinition> {
        self.tools
            .values()
            .map(|t| ToolDefinition {
                name: t.name().to_string(),
                description: t.description().to_string(),
                input_schema: t.parameters_schema(),
            })
            .collect()
    }

    pub async fn execute(
        &self,
        name: &str,
        call_id: &str,
        params: serde_json::Value,
    ) -> ToolResult {
        match self.tools.get(name) {
            Some(tool) => match tool.execute(params).await {
                Ok(content) => ToolResult {
                    tool_use_id: call_id.to_string(),
                    content,
                    is_error: false,
                },
                Err(error) => ToolResult {
                    tool_use_id: call_id.to_string(),
                    content: error,
                    is_error: true,
                },
            },
            None => ToolResult {
                tool_use_id: call_id.to_string(),
                content: format!("unknown tool: {}", name),
                is_error: true,
            },
        }
    }

    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>> {
        self.tools.get(name).cloned()
    }
}

/// Result of an AgentRunner execution.
pub struct AgentRunResult {
    pub summary: String,
    pub artifacts: Vec<swx_core::artifact::Artifact>,
    pub planning_manifest: Option<serde_json::Value>,
    pub iterations: u32,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
    /// Deduplicated tool names used during execution.
    pub tools_used: Vec<String>,
    /// Skill names activated via activate_skill tool during execution.
    pub skills_invoked: Vec<String>,
}

/// Create a ToolRegistry with all execution tools bound to the given sandbox.
pub fn build_execution_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
    repo_index: Option<Arc<swx_index::RepoIndex>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(write_file::WriteFileTool::new(sandbox.clone())));
    registry.register(Arc::new(edit_file::EditFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(command::RunCommandTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitStatusTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitDiffTool::new(sandbox.clone())));
    registry.register(Arc::new(git::GitCommitTool::new(sandbox)));
    registry.register(Arc::new(semantic_search::SemanticSearchTool::new(
        repo_index,
    )));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(
            sr,
            skills_tracker.clone(),
        )));
    }
    (registry, skills_tracker)
}

/// Create a ToolRegistry with execution tools plus the query_peer tool for inter-agent communication.
pub fn build_execution_tools_with_queries(
    sandbox: Arc<sandbox::Sandbox>,
    agent_id: AgentId,
    task_id: TaskId,
    conductor_tx: tokio::sync::mpsc::Sender<Message>,
    pending_queries: query_peer::PendingQueries,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
    repo_index: Option<Arc<swx_index::RepoIndex>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let (mut registry, skills_tracker) = build_execution_tools(sandbox, skill_registry, repo_index);
    registry.register(Arc::new(query_peer::QueryPeerTool::new(
        agent_id,
        task_id,
        conductor_tx,
        pending_queries,
    )));
    (registry, skills_tracker)
}

/// Create a ToolRegistry with only read-only tools for planning agents (Spec, Architect, Planner).
pub fn build_planning_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
    repo_index: Option<Arc<swx_index::RepoIndex>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox)));
    registry.register(Arc::new(semantic_search::SemanticSearchTool::new(
        repo_index,
    )));
    registry.register(Arc::new(submit_deliverable::SubmitDeliverableTool::new()));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(
            sr,
            skills_tracker.clone(),
        )));
    }
    (registry, skills_tracker)
}

/// Create a ToolRegistry with read-only tools for assurance agents (Reviewer, Security, Perf, Docs).
/// Includes: read_file, list_files, search_files, semantic_search, complete_review,
/// plus optional activate_skill.
///
/// The `complete_review` tool is a termination signal — when called, the AgentRunner
/// stops the loop and returns the structured verdict as the final summary.
pub fn build_assurance_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
    repo_index: Option<Arc<swx_index::RepoIndex>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox)));
    registry.register(Arc::new(semantic_search::SemanticSearchTool::new(
        repo_index,
    )));
    registry.register(Arc::new(complete_review::CompleteReviewTool::new()));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(
            sr,
            skills_tracker.clone(),
        )));
    }
    (registry, skills_tracker)
}

/// Create a ToolRegistry for the QA Agent with only operational tools.
/// QA agents run the app — they don't read source code.
/// Includes: run_command, write_file (for test scripts), activate_skill, complete_review.
pub fn build_qa_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(command::RunCommandTool::new(sandbox.clone())));
    registry.register(Arc::new(write_file::WriteFileTool::new(sandbox)));
    registry.register(Arc::new(complete_review::CompleteReviewTool::new()));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(
            sr,
            skills_tracker.clone(),
        )));
    }
    (registry, skills_tracker)
}

/// Create a ToolRegistry with read-only tools plus run_command for the TesterAgent.
/// Also includes `complete_review` for structured verdict delivery.
pub fn build_tester_tools(
    sandbox: Arc<sandbox::Sandbox>,
    skill_registry: Option<Arc<swx_memory::skills::SkillRegistry>>,
    repo_index: Option<Arc<swx_index::RepoIndex>>,
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(command::RunCommandTool::new(sandbox)));
    registry.register(Arc::new(semantic_search::SemanticSearchTool::new(
        repo_index,
    )));
    registry.register(Arc::new(complete_review::CompleteReviewTool::new()));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(
            sr,
            skills_tracker.clone(),
        )));
    }
    (registry, skills_tracker)
}

/// Build a Handoff message from an AgentRunResult.
pub fn build_handoff(agent_id: AgentId, task_id: TaskId, result: AgentRunResult) -> Message {
    Message::new(
        agent_id,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: result.summary,
            artifacts: result.artifacts,
            limitations: vec![],
            next_focus: vec![],
            deviations: vec![],
            planning_manifest: result.planning_manifest,
            verification_report: None,
            tokens_used: result.total_input_tokens + result.total_output_tokens,
            tools_used: result.tools_used,
            skills_invoked: result.skills_invoked,
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EchoTool;

    #[async_trait]
    impl Tool for EchoTool {
        fn name(&self) -> &str {
            "echo"
        }
        fn description(&self) -> &str {
            "Echoes input back"
        }
        fn parameters_schema(&self) -> serde_json::Value {
            serde_json::json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string" }
                },
                "required": ["text"]
            })
        }
        async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
            let text = params["text"].as_str().unwrap_or("").to_string();
            Ok(text)
        }
    }

    #[tokio::test]
    async fn registry_register_and_dispatch() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));
        let result = registry
            .execute("echo", "call_1", serde_json::json!({"text": "hello"}))
            .await;
        assert_eq!(result.tool_use_id, "call_1");
        assert!(!result.is_error);
        assert_eq!(result.content, "hello");
    }

    #[tokio::test]
    async fn registry_unknown_tool_returns_error() {
        let registry = ToolRegistry::new();
        let result = registry
            .execute("nonexistent", "call_1", serde_json::json!({}))
            .await;
        assert!(result.is_error);
        assert!(result.content.contains("unknown tool"));
    }

    #[test]
    fn registry_definitions_output() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));
        let defs = registry.definitions();
        assert_eq!(defs.len(), 1);
        assert_eq!(defs[0].name, "echo");
        assert_eq!(defs[0].description, "Echoes input back");
    }

    #[test]
    fn build_execution_tools_registers_all() {
        let dir = tempfile::tempdir().unwrap();
        let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
        let (registry, _) = build_execution_tools(sandbox, None, None);
        let defs = registry.definitions();
        assert_eq!(defs.len(), 10);
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"read_file"));
        assert!(names.contains(&"write_file"));
        assert!(names.contains(&"edit_file"));
        assert!(names.contains(&"list_files"));
        assert!(names.contains(&"search_files"));
        assert!(names.contains(&"run_command"));
        assert!(names.contains(&"git_status"));
        assert!(names.contains(&"git_diff"));
        assert!(names.contains(&"git_commit"));
        assert!(names.contains(&"semantic_search"));
    }

    #[test]
    fn build_handoff_produces_correct_message() {
        use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
        use swx_core::id::TaskId;

        let task_id = TaskId::new();
        let result = AgentRunResult {
            summary: "Implemented feature X".into(),
            artifacts: vec![Artifact {
                path: "src/main.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("placeholder".into()),
                description: "write_file by agent".into(),
            }],
            planning_manifest: None,
            iterations: 3,
            total_input_tokens: 1000,
            total_output_tokens: 500,
            tools_used: vec!["read_file".into(), "write_file".into()],
            skills_invoked: vec![],
        };

        let msg = build_handoff(AgentId::Backend, task_id, result);
        assert_eq!(msg.from, AgentId::Backend);
        assert_eq!(msg.to, AgentId::Conductor);
        assert!(matches!(msg.kind, MessageKind::Handoff));
        assert_eq!(msg.task_ref, task_id);

        if let MessagePayload::Handoff(h) = &msg.payload {
            assert_eq!(h.summary, "Implemented feature X");
            assert_eq!(h.artifacts.len(), 1);
            assert!(h.limitations.is_empty());
            assert!(h.next_focus.is_empty());
            assert!(h.deviations.is_empty());
            assert!(h.verification_report.is_none());
        } else {
            panic!("expected Handoff payload");
        }
    }

    #[test]
    fn build_planning_tools_registers_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
        let (registry, _) = build_planning_tools(sandbox, None, None);
        let defs = registry.definitions();
        assert_eq!(defs.len(), 5);
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"read_file"));
        assert!(names.contains(&"list_files"));
        assert!(names.contains(&"search_files"));
        assert!(names.contains(&"semantic_search"));
        assert!(names.contains(&"submit_deliverable"));
        assert!(!names.contains(&"write_file"));
        assert!(!names.contains(&"edit_file"));
        assert!(!names.contains(&"run_command"));
        assert!(!names.contains(&"git_status"));
        assert!(!names.contains(&"git_diff"));
        assert!(!names.contains(&"git_commit"));
    }

    #[test]
    fn build_assurance_tools_registers_read_only_plus_complete_review() {
        let dir = tempfile::tempdir().unwrap();
        let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
        let (registry, _) = build_assurance_tools(sandbox, None, None);
        let defs = registry.definitions();
        // read_file, list_files, search_files, semantic_search, complete_review = 5
        assert_eq!(defs.len(), 5);
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"read_file"));
        assert!(names.contains(&"list_files"));
        assert!(names.contains(&"search_files"));
        assert!(names.contains(&"semantic_search"));
        assert!(names.contains(&"complete_review"));
        // Must NOT contain write tools
        assert!(!names.contains(&"write_file"));
        assert!(!names.contains(&"edit_file"));
        assert!(!names.contains(&"run_command"));
        assert!(!names.contains(&"git_status"));
        assert!(!names.contains(&"git_diff"));
        assert!(!names.contains(&"git_commit"));
    }

    #[test]
    fn build_tester_tools_registers_run_command_plus_complete_review() {
        let dir = tempfile::tempdir().unwrap();
        let sandbox = Arc::new(sandbox::Sandbox::new(dir.path().to_path_buf()));
        let (registry, _) = build_tester_tools(sandbox, None, None);
        let defs = registry.definitions();
        // read_file, list_files, search_files, run_command, semantic_search, complete_review = 6
        assert_eq!(defs.len(), 6);
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"read_file"));
        assert!(names.contains(&"list_files"));
        assert!(names.contains(&"search_files"));
        assert!(names.contains(&"run_command"));
        assert!(names.contains(&"semantic_search"));
        assert!(names.contains(&"complete_review"));
        // Must NOT contain write tools
        assert!(!names.contains(&"write_file"));
        assert!(!names.contains(&"edit_file"));
    }

    #[test]
    fn compress_list_files_under_threshold() {
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: (0..50)
                .map(|i| format!("file_{}.rs", i))
                .collect::<Vec<_>>()
                .join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("list_files", result);
        assert!(!compressed.content.contains("more files"));
    }

    #[test]
    fn compress_list_files_over_threshold() {
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: (0..150)
                .map(|i| format!("file_{}.rs", i))
                .collect::<Vec<_>>()
                .join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("list_files", result);
        assert!(
            compressed.content.contains("more files") || compressed.content.contains("total files")
        );
        // Should keep first 50
        assert!(compressed.content.contains("file_0.rs"));
        assert!(compressed.content.contains("file_49.rs"));
        assert!(!compressed.content.contains("file_50.rs"));
    }

    #[test]
    fn compress_search_files_over_threshold() {
        let lines: Vec<String> = (0..40)
            .map(|i| format!("src/file_{}.rs:10: match line {}", i, i))
            .collect();
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: lines.join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("search_files", result);
        assert!(
            compressed.content.contains("more matches")
                || compressed.content.contains("total matches")
        );
    }

    #[test]
    fn compress_run_command_large_output() {
        let lines: Vec<String> = (0..5000).map(|i| format!("line {}", i)).collect();
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: lines.join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("run_command", result);
        assert!(compressed.content.contains("trimmed"));
        assert!(compressed.content.contains("line 0"));
        assert!(compressed.content.contains("line 4999"));
        assert!(compressed.content.len() < 10000);
    }

    #[test]
    fn compress_run_command_error_preserved() {
        let content = "x".repeat(6000);
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: content.clone(),
            is_error: true,
        };
        let compressed = compress_tool_result("run_command", result);
        // Errors under 8KB should be preserved fully
        assert_eq!(compressed.content, content);
    }

    #[test]
    fn compress_git_diff_large() {
        let lines: Vec<String> = (0..3000).map(|i| format!("+added line {}", i)).collect();
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: lines.join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("git_diff", result);
        assert!(compressed.content.contains("trimmed"));
        assert!(compressed.content.len() < 10000);
    }

    #[test]
    fn compress_generic_fallback() {
        let content = "x".repeat(60_000);
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content,
            is_error: false,
        };
        let compressed = compress_tool_result("unknown_tool", result);
        assert!(compressed.content.len() <= MAX_TOOL_OUTPUT_BYTES + 200);
    }

    #[test]
    fn compress_small_output_unchanged() {
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: "small output".into(),
            is_error: false,
        };
        let compressed = compress_tool_result("run_command", result);
        assert_eq!(compressed.content, "small output");
    }

    #[test]
    fn compress_list_files_tree_summary() {
        // >500 entries should produce directory tree summary
        let lines: Vec<String> = (0..600)
            .map(|i| format!("src/dir{}/{}.rs", i % 10, i))
            .collect();
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content: lines.join("\n"),
            is_error: false,
        };
        let compressed = compress_tool_result("list_files", result);
        assert!(compressed.content.contains("600 files total"));
        assert!(compressed.content.contains("Directory tree"));
    }

    #[test]
    fn compress_utf8_safe_truncation() {
        let emoji_line = "result: \u{1F600}".to_string();
        let content = std::iter::repeat(emoji_line.as_str())
            .take(10000)
            .collect::<Vec<_>>()
            .join("\n");
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content,
            is_error: false,
        };
        let compressed = compress_tool_result("unknown_tool", result);
        assert!(!compressed.content.is_empty());
    }

    #[test]
    fn compress_head_tail_utf8_safe() {
        let emoji_line = "diff: \u{1F4A5}".to_string();
        let content = std::iter::repeat(emoji_line.as_str())
            .take(5000)
            .collect::<Vec<_>>()
            .join("\n");
        let result = ToolResult {
            tool_use_id: "t1".into(),
            content,
            is_error: false,
        };
        let compressed = compress_tool_result("git_diff", result);
        assert!(compressed.content.contains("trimmed"));
    }
}
