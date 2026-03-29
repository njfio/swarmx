use std::path::{Path, PathBuf};
use std::sync::Arc;

use swx_core::agent::{AgentId, AgentPool, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_memory::skills::SkillRegistry;
use tracing::{info, warn};

use crate::actor::Actor;
use crate::agents::QueryContext;
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;
use crate::tools::{build_execution_tools, build_execution_tools_with_queries, build_handoff};

/// Configuration parsed from a `.swx/agents/{name}.md` file.
#[derive(Debug, Clone)]
pub struct CustomAgentConfig {
    pub name: String,
    pub description: String,
    pub pool: AgentPool,
    pub tools: Vec<String>,
    pub model: Option<String>,
    pub max_iterations: Option<u32>,
    pub system_prompt: String,
}

/// A user-defined agent loaded from Markdown frontmatter.
pub struct CustomAgent {
    id: AgentId,
    config: CustomAgentConfig,
    state: AgentState,
    runner: AgentRunner,
    query_ctx: Option<QueryContext>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl CustomAgent {
    pub fn new(config: CustomAgentConfig, gateway: Arc<LlmGateway>) -> Self {
        let id = AgentId::Custom(config.name.clone());
        let mut runner = AgentRunner::new(gateway);
        if let Some(max) = config.max_iterations {
            runner = runner.with_max_iterations(max);
        }

        Self {
            id,
            config,
            state: AgentState::Idle,
            runner,
            query_ctx: None,
            skill_registry: None,
        }
    }

    pub fn with_query_context(mut self, ctx: QueryContext) -> Self {
        self.query_ctx = Some(ctx);
        self
    }

    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.runner.set_stream_fanout(fanout);
        self
    }

    pub fn with_skill_registry(mut self, registry: Arc<SkillRegistry>) -> Self {
        self.skill_registry = Some(registry);
        self
    }
}

#[async_trait::async_trait]
impl Actor for CustomAgent {
    fn id(&self) -> AgentId {
        self.id.clone()
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;
        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign {
                description,
                worktree_path,
            } => (description.clone(), worktree_path.clone()),
            _ => return Ok(vec![]),
        };

        info!(
            task = %task_id,
            agent = %self.id,
            "CustomAgent processing task"
        );
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        self.runner.set_sandbox_root(sandbox_root.clone());
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let sr = self.skill_registry.clone();
        let (tools, skills_tracker) = if let Some(ref ctx) = self.query_ctx {
            build_execution_tools_with_queries(
                sandbox,
                self.id.clone(),
                task_id,
                ctx.conductor_tx.clone(),
                ctx.pending_queries.clone(),
                sr,
                None,
            )
        } else {
            build_execution_tools(sandbox, sr, None)
        };

        let task_id_str = task_id.to_string();
        let result = self
            .runner
            .run(
                &self.id,
                &task_id_str,
                &self.config.system_prompt,
                &description,
                &tools,
                skills_tracker,
            )
            .await;

        self.state = AgentState::Handoff;
        let handoff = build_handoff(self.id.clone(), task_id, result);
        self.state = AgentState::Idle;
        Ok(vec![handoff])
    }
}

// ---------------------------------------------------------------------------
// Frontmatter parser (no serde_yaml dependency — simple key: value parsing)
// ---------------------------------------------------------------------------

/// Parse YAML-style frontmatter between `---` delimiters.
/// Returns `(frontmatter_map, body_after_frontmatter)`.
fn parse_frontmatter(content: &str) -> Option<(Vec<(String, String)>, String)> {
    let content = content.trim_start_matches('\u{feff}'); // strip BOM
    if !content.starts_with("---") {
        return None;
    }
    let after_first = &content[3..];
    let end_pos = after_first.find("\n---")?;
    let frontmatter_block = &after_first[..end_pos];
    let body_start = 3 + end_pos + 4; // skip closing "---\n"
    let body = if body_start < content.len() {
        content[body_start..].trim().to_string()
    } else {
        String::new()
    };

    let mut pairs = Vec::new();
    for line in frontmatter_block.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((key, value)) = line.split_once(':') {
            pairs.push((key.trim().to_string(), value.trim().to_string()));
        }
    }

    Some((pairs, body))
}

/// Parse a YAML-style array value: `[a, b, c]` or bare `a, b, c`.
fn parse_string_list(value: &str) -> Vec<String> {
    let trimmed = value.trim();
    let inner = if trimmed.starts_with('[') && trimmed.ends_with(']') {
        &trimmed[1..trimmed.len() - 1]
    } else {
        trimmed
    };
    inner
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

/// Parse a pool name string into an AgentPool.
fn parse_pool(value: &str) -> AgentPool {
    match value.trim().to_lowercase().as_str() {
        "orchestration" => AgentPool::Orchestration,
        "planning" => AgentPool::Planning,
        "execution" => AgentPool::Execution,
        "specialist" => AgentPool::Specialist,
        "assurance" => AgentPool::Assurance,
        "delivery" => AgentPool::Delivery,
        "evolve" => AgentPool::Evolve,
        _ => AgentPool::Execution,
    }
}

/// Load a single custom agent config from a Markdown file.
pub fn load_custom_agent_config(path: &Path) -> Option<CustomAgentConfig> {
    let content = match std::fs::read_to_string(path) {
        Ok(c) => c,
        Err(e) => {
            warn!(path = %path.display(), error = %e, "failed to read custom agent file");
            return None;
        }
    };

    let (pairs, body) = match parse_frontmatter(&content) {
        Some(result) => result,
        None => {
            warn!(
                path = %path.display(),
                "custom agent file missing YAML frontmatter (---)"
            );
            return None;
        }
    };

    let mut name = None;
    let mut description = None;
    let mut pool = AgentPool::Execution;
    let mut tools = Vec::new();
    let mut model = None;
    let mut max_iterations = None;

    for (key, value) in &pairs {
        match key.as_str() {
            "name" => name = Some(value.clone()),
            "description" => description = Some(value.clone()),
            "pool" => pool = parse_pool(value),
            "tools" => tools = parse_string_list(value),
            "model" => model = Some(value.clone()),
            "max_iterations" => max_iterations = value.parse().ok(),
            _ => {} // ignore unknown keys
        }
    }

    let name = match name {
        Some(n) if !n.is_empty() => n,
        _ => {
            // Fall back to filename (without .md extension)
            path.file_stem()?.to_str()?.to_string()
        }
    };

    let description = description.unwrap_or_else(|| format!("Custom agent: {}", name));

    Some(CustomAgentConfig {
        name,
        description,
        pool,
        tools,
        model,
        max_iterations,
        system_prompt: body,
    })
}

/// Scan a directory for `.md` files and parse each as a custom agent config.
pub fn load_custom_agents(dir: &Path) -> Vec<CustomAgentConfig> {
    if !dir.exists() || !dir.is_dir() {
        return Vec::new();
    }

    let mut configs = Vec::new();
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) => {
            warn!(dir = %dir.display(), error = %e, "failed to read custom agents directory");
            return Vec::new();
        }
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().is_some_and(|ext| ext == "md") {
            if let Some(config) = load_custom_agent_config(&path) {
                info!(
                    name = %config.name,
                    pool = ?config.pool,
                    tools = ?config.tools,
                    model = ?config.model,
                    max_iterations = ?config.max_iterations,
                    "loaded custom agent definition"
                );
                configs.push(config);
            }
        }
    }

    configs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_frontmatter_basic() {
        let content = r#"---
name: shader-author
description: Writes GLSL/WGSL shaders
pool: execution
tools: [read_file, write_file, edit_file]
model: anthropic/claude-sonnet-4-6
max_iterations: 30
---

You are a shader specialist. You write GLSL/WGSL shaders for game projects."#;

        let (pairs, body) = parse_frontmatter(content).unwrap();
        assert_eq!(pairs.len(), 6);
        assert_eq!(pairs[0], ("name".into(), "shader-author".into()));
        assert_eq!(
            pairs[1],
            ("description".into(), "Writes GLSL/WGSL shaders".into())
        );
        assert_eq!(pairs[2], ("pool".into(), "execution".into()));
        assert!(body.contains("shader specialist"));
    }

    #[test]
    fn parse_string_list_bracket() {
        let result = parse_string_list("[read_file, write_file, edit_file]");
        assert_eq!(result, vec!["read_file", "write_file", "edit_file"]);
    }

    #[test]
    fn parse_string_list_bare() {
        let result = parse_string_list("read_file, write_file");
        assert_eq!(result, vec!["read_file", "write_file"]);
    }

    #[test]
    fn parse_pool_variants() {
        assert_eq!(parse_pool("execution"), AgentPool::Execution);
        assert_eq!(parse_pool("assurance"), AgentPool::Assurance);
        assert_eq!(parse_pool("planning"), AgentPool::Planning);
        assert_eq!(parse_pool("specialist"), AgentPool::Specialist);
        assert_eq!(parse_pool("unknown"), AgentPool::Execution); // default
    }

    #[test]
    fn load_config_from_file() {
        let dir = tempfile::tempdir().unwrap();
        let file_path = dir.path().join("shader-author.md");
        std::fs::write(
            &file_path,
            r#"---
name: shader-author
description: Writes GLSL/WGSL shaders for game projects
pool: execution
tools: [read_file, write_file, edit_file, run_command, search_files]
model: anthropic/claude-sonnet-4-6
max_iterations: 30
---

You are a shader specialist. You write GLSL/WGSL shaders for game projects.

Follow these rules:
- Always use GLSL 4.5 unless told otherwise
- Optimize for mobile GPUs
"#,
        )
        .unwrap();

        let config = load_custom_agent_config(&file_path).unwrap();
        assert_eq!(config.name, "shader-author");
        assert_eq!(
            config.description,
            "Writes GLSL/WGSL shaders for game projects"
        );
        assert_eq!(config.pool, AgentPool::Execution);
        assert_eq!(config.tools.len(), 5);
        assert_eq!(
            config.model,
            Some("anthropic/claude-sonnet-4-6".to_string())
        );
        assert_eq!(config.max_iterations, Some(30));
        assert!(config.system_prompt.contains("shader specialist"));
        assert!(config.system_prompt.contains("mobile GPUs"));
    }

    #[test]
    fn load_custom_agents_from_dir() {
        let dir = tempfile::tempdir().unwrap();

        // Agent 1
        std::fs::write(
            dir.path().join("shader.md"),
            "---\nname: shader\ndescription: shader agent\n---\nYou write shaders.",
        )
        .unwrap();

        // Agent 2
        std::fs::write(
            dir.path().join("devops.md"),
            "---\nname: devops\ndescription: DevOps agent\npool: specialist\n---\nYou handle CI/CD.",
        )
        .unwrap();

        // Non-md file (should be ignored)
        std::fs::write(dir.path().join("notes.txt"), "not an agent").unwrap();

        let configs = load_custom_agents(dir.path());
        assert_eq!(configs.len(), 2);
    }

    #[test]
    fn load_config_name_fallback_to_filename() {
        let dir = tempfile::tempdir().unwrap();
        let file_path = dir.path().join("my-agent.md");
        std::fs::write(
            &file_path,
            "---\ndescription: An agent without a name field\n---\nPrompt body.",
        )
        .unwrap();

        let config = load_custom_agent_config(&file_path).unwrap();
        assert_eq!(config.name, "my-agent");
    }

    #[test]
    fn custom_agent_id_integration() {
        let config = CustomAgentConfig {
            name: "shader-author".to_string(),
            description: "test".to_string(),
            pool: AgentPool::Execution,
            tools: vec![],
            model: None,
            max_iterations: None,
            system_prompt: "You are a shader agent.".to_string(),
        };
        let id = AgentId::Custom(config.name.clone());
        assert_eq!(id.pool(), AgentPool::Execution);
        assert_eq!(id.to_string(), "@custom:shader-author");
        assert!(id.is_custom());
    }
}
