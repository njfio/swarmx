use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_llm::provider::{ToolDefinition, ToolResult};

pub mod sandbox;
pub mod read_file;
pub mod write_file;
pub mod edit_file;
pub mod list_files;
pub mod search;
pub mod command;
pub mod git;
pub mod runner;
pub mod query_peer;
pub mod activate_skill;

/// Directories that should always be skipped when listing or searching files.
/// These are large generated/vendored dirs that blow up LLM context.
pub const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".git",
    ".worktrees",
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

/// Max bytes of tool output before truncation (200KB — leaves room in 8MB context).
pub const MAX_TOOL_OUTPUT_BYTES: usize = 200_000;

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

/// Truncate tool output if it exceeds the max size, appending a warning.
pub fn truncate_output(output: String) -> String {
    if output.len() <= MAX_TOOL_OUTPUT_BYTES {
        return output;
    }
    let truncated = &output[..MAX_TOOL_OUTPUT_BYTES];
    // Find last newline to avoid cutting mid-line
    let cut = truncated.rfind('\n').unwrap_or(MAX_TOOL_OUTPUT_BYTES);
    format!(
        "{}\n\n... [OUTPUT TRUNCATED — {} bytes total, showing first {}. Use a more specific path or glob to narrow results.]",
        &output[..cut],
        output.len(),
        cut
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
        self.tools.values().map(|t| ToolDefinition {
            name: t.name().to_string(),
            description: t.description().to_string(),
            input_schema: t.parameters_schema(),
        }).collect()
    }

    pub async fn execute(&self, name: &str, call_id: &str, params: serde_json::Value) -> ToolResult {
        match self.tools.get(name) {
            Some(tool) => {
                match tool.execute(params).await {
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
                }
            }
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
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(sr, skills_tracker.clone())));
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
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let (mut registry, skills_tracker) = build_execution_tools(sandbox, skill_registry);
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
) -> (ToolRegistry, Arc<std::sync::Mutex<Vec<String>>>) {
    let skills_tracker = Arc::new(std::sync::Mutex::new(Vec::new()));
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(read_file::ReadFileTool::new(sandbox.clone())));
    registry.register(Arc::new(list_files::ListFilesTool::new(sandbox.clone())));
    registry.register(Arc::new(search::SearchFilesTool::new(sandbox)));
    if let Some(sr) = skill_registry {
        registry.register(Arc::new(activate_skill::ActivateSkillTool::new(sr, skills_tracker.clone())));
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
        fn name(&self) -> &str { "echo" }
        fn description(&self) -> &str { "Echoes input back" }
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
        let result = registry.execute("echo", "call_1", serde_json::json!({"text": "hello"})).await;
        assert_eq!(result.tool_use_id, "call_1");
        assert!(!result.is_error);
        assert_eq!(result.content, "hello");
    }

    #[tokio::test]
    async fn registry_unknown_tool_returns_error() {
        let registry = ToolRegistry::new();
        let result = registry.execute("nonexistent", "call_1", serde_json::json!({})).await;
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
        let (registry, _) = build_execution_tools(sandbox, None);
        let defs = registry.definitions();
        assert_eq!(defs.len(), 9);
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
    }

    #[test]
    fn build_handoff_produces_correct_message() {
        use swx_core::id::TaskId;
        use swx_core::artifact::{Artifact, ArtifactAction, Sha256};

        let task_id = TaskId::new();
        let result = AgentRunResult {
            summary: "Implemented feature X".into(),
            artifacts: vec![Artifact {
                path: "src/main.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("placeholder".into()),
                description: "write_file by agent".into(),
            }],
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
        let (registry, _) = build_planning_tools(sandbox, None);
        let defs = registry.definitions();
        assert_eq!(defs.len(), 3);
        let names: Vec<&str> = defs.iter().map(|d| d.name.as_str()).collect();
        assert!(names.contains(&"read_file"));
        assert!(names.contains(&"list_files"));
        assert!(names.contains(&"search_files"));
        assert!(!names.contains(&"write_file"));
        assert!(!names.contains(&"edit_file"));
        assert!(!names.contains(&"run_command"));
        assert!(!names.contains(&"git_status"));
        assert!(!names.contains(&"git_diff"));
        assert!(!names.contains(&"git_commit"));
    }
}
