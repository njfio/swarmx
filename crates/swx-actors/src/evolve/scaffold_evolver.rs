use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::evolution::{EvolutionKind, EvolutionStatus, SafetyTier};
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_memory::{EpisodicMemory, EpisodicStore, Outcome};
use swx_store::evolutions::EvolutionRow;
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

pub struct ScaffoldEvolver {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    scaffolds_path: PathBuf,
    config: EvolutionConfig,
}

impl ScaffoldEvolver {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        scaffolds_path: PathBuf,
        config: EvolutionConfig,
    ) -> Result<Self, swx_memory::MemoryError> {
        let episodic = EpisodicStore::new(store.clone())?;
        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            episodic,
            scaffolds_path,
            config,
        })
    }
}

#[async_trait::async_trait]
impl Actor for ScaffoldEvolver {
    fn id(&self) -> AgentId {
        AgentId::ScaffoldEvolver
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (_trigger, project_id) = match msg.payload {
            MessagePayload::ScaffoldEvolveRequest {
                trigger,
                project_id,
            } => (trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, "ScaffoldEvolver processing request");
        self.state = AgentState::Executing;

        // 1. Query episodic memories for systemic failures (no skills invoked)
        let episodes = match self.episodic.unconsolidated().await {
            Ok(eps) => eps,
            Err(e) => {
                tracing::warn!(error = %e, "failed to fetch episodes");
                self.state = AgentState::Idle;
                return Ok(vec![complete_message(task_id, 0, 0)]);
            }
        };

        // Filter to failure episodes where no skills were invoked (systemic failures).
        // NOTE: The spec also mentions including multi-agent/multi-skill failures as systemic,
        // but this initial implementation uses the simpler "no skills" filter as the primary
        // discriminator between SkillEvolver (skill-specific) and ScaffoldEvolver (systemic).
        // Multi-agent pattern detection happens downstream in classify_pattern().
        let failure_episodes: Vec<&EpisodicMemory> = episodes
            .iter()
            .filter(|ep| matches!(ep.outcome, Outcome::Fail { .. }) && ep.skills_invoked.is_empty())
            .collect();

        if failure_episodes.is_empty() {
            tracing::info!("no systemic failures found");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, 0, 0)]);
        }

        // 2. Proceed with any systemic failures (threshold removed — the periodic
        //    trigger interval already gates how often we run)

        // 3. Classify the pattern to determine scaffold target.
        // NOTE: The spec describes grouping failures by pattern type and processing each group
        // separately. This initial implementation classifies all failures as a single group and
        // produces at most one evolution per invocation. Successive invocations will address
        // different pattern types over time.
        let target = classify_pattern(&failure_episodes);
        let safety_tier = classify_scaffold_safety(target);

        // 4. Load current scaffold config
        let default_target_id = target.default_target_id();
        let current_config = load_scaffold_config(&self.scaffolds_path, default_target_id);

        // 5. Format episodes and call LLM
        let episodes_text = format_failure_episodes(&failure_episodes);
        let prompt = build_scaffold_prompt(target, &current_config, &episodes_text);
        let messages = vec![
            ChatMessage::new(Role::System, SCAFFOLD_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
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
                        ChatEvent::TextDelta(text) => full_response.push_str(&text),
                        ChatEvent::Done {
                            input_tokens,
                            output_tokens,
                            ..
                        } => {
                            self.gateway
                                .record_usage_for_agent(
                                    &task_id_str,
                                    "scaffold_evolver",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error during scaffold evolution");
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, "LLM call failed for scaffold evolution");
                self.state = AgentState::Idle;
                return Ok(vec![complete_message(task_id, 0, 0)]);
            }
        }

        // 6. Parse the LLM response
        let parsed = match parse_scaffold_response(&full_response) {
            Some(p) => p,
            None => {
                tracing::warn!("failed to parse scaffold evolution response");
                self.state = AgentState::Idle;
                return Ok(vec![complete_message(task_id, 0, 0)]);
            }
        };

        // 7. Create Evolution record
        let evo_id = Ulid::new().to_string();
        let source_ids: Vec<String> = failure_episodes.iter().map(|e| e.id.clone()).collect();

        let mut status = EvolutionStatus::Proposed;

        // 8. If AutoApply and enabled: write scaffold file with backup
        if safety_tier == SafetyTier::AutoApply && self.config.auto_apply_enabled {
            let target_id = if parsed.target_id.is_empty() {
                default_target_id.to_string()
            } else {
                parsed.target_id.clone()
            };
            if let Err(e) = apply_scaffold_edit(
                &self.scaffolds_path,
                &target_id,
                &parsed.action,
                &parsed.content,
            ) {
                tracing::warn!(error = %e, "failed to apply scaffold edit");
            } else {
                status = EvolutionStatus::Applied;
                tracing::info!(target = %target_id, "auto-applied scaffold evolution");
            }
        }

        let now = Utc::now();
        let applied_at = if status == EvolutionStatus::Applied {
            Some(now.to_rfc3339())
        } else {
            None
        };

        let row = EvolutionRow {
            id: evo_id,
            kind: serde_json::to_string(&target.evolution_kind())
                .unwrap_or_else(|_| "\"prompt_edit\"".into())
                .trim_matches('"')
                .to_string(),
            target: if parsed.target_id.is_empty() {
                default_target_id.to_string()
            } else {
                parsed.target_id.clone()
            },
            // Store the proposed new content so it can be applied on approval
            diff: parsed.content.clone(),
            reason: parsed.reason,
            source_episodes: serde_json::to_string(&source_ids).unwrap_or_default(),
            safety_tier: serde_json::to_string(&safety_tier)
                .unwrap_or_else(|_| "\"auto_apply\"".into())
                .trim_matches('"')
                .to_string(),
            status: serde_json::to_string(&status)
                .unwrap_or_else(|_| "\"proposed\"".into())
                .trim_matches('"')
                .to_string(),
            pre_score: 0.0,
            post_score: None,
            created_at: now.to_rfc3339(),
            applied_at,
            project_id: Some(project_id.clone()),
            project_specific: false,
        };

        if let Err(e) = self.store.insert_evolution(&row).await {
            tracing::error!(error = %e, "failed to store evolution record");
        }

        let proposed = 1u32;
        let applied = if status == EvolutionStatus::Applied {
            1u32
        } else {
            0u32
        };

        self.state = AgentState::Idle;
        Ok(vec![complete_message(task_id, proposed, applied)])
    }
}

fn complete_message(task_id: TaskId, proposed: u32, applied: u32) -> Message {
    Message::new(
        AgentId::ScaffoldEvolver,
        AgentId::Conductor,
        MessageKind::ScaffoldEvolveComplete,
        task_id,
        MessagePayload::ScaffoldEvolveComplete {
            evolutions_proposed: proposed,
            evolutions_applied: applied,
        },
    )
}

// ---------------------------------------------------------------------------
// Scaffold target classification
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
enum ScaffoldTarget {
    Prompt,
    Tool,
    Workflow,
    Spec,
}

impl ScaffoldTarget {
    fn evolution_kind(&self) -> EvolutionKind {
        match self {
            ScaffoldTarget::Prompt => EvolutionKind::PromptEdit,
            ScaffoldTarget::Tool => EvolutionKind::ToolAdd,
            ScaffoldTarget::Workflow => EvolutionKind::WorkflowChange,
            ScaffoldTarget::Spec => EvolutionKind::SpecChange,
        }
    }

    fn default_target_id(&self) -> &str {
        match self {
            ScaffoldTarget::Prompt => "prompts/system.md",
            ScaffoldTarget::Tool => "tools/new_tool.toml",
            ScaffoldTarget::Workflow => "workflow.toml",
            ScaffoldTarget::Spec => "spec_amendments.md",
        }
    }
}

fn classify_pattern(episodes: &[&EpisodicMemory]) -> ScaffoldTarget {
    let unique_agents: HashSet<&str> = episodes.iter().map(|e| e.agent_id.as_str()).collect();
    let has_skills = episodes.iter().any(|e| !e.skills_invoked.is_empty());

    if unique_agents.len() >= 2 && !has_skills {
        // Same failure across multiple agents without skill involvement -> prompt/context
        return ScaffoldTarget::Prompt;
    }

    if episodes
        .iter()
        .any(|e| e.what_failed.iter().any(|f| f.contains("tool")))
    {
        return ScaffoldTarget::Tool;
    }

    if episodes.iter().any(|e| {
        matches!(&e.outcome, Outcome::Fail { stage, .. } if stage == "gate3" || stage == "gate5")
    }) {
        return ScaffoldTarget::Workflow;
    }

    ScaffoldTarget::Prompt // default
}

fn classify_scaffold_safety(target: ScaffoldTarget) -> SafetyTier {
    match target {
        ScaffoldTarget::Prompt => SafetyTier::ArbiterApproval,
        ScaffoldTarget::Tool => SafetyTier::ProposeTest,
        ScaffoldTarget::Workflow => SafetyTier::ProposeTest,
        ScaffoldTarget::Spec => SafetyTier::ArbiterApproval,
    }
}

// ---------------------------------------------------------------------------
// LLM prompt
// ---------------------------------------------------------------------------

const SCAFFOLD_SYSTEM_PROMPT: &str = "\
You are the Scaffold Evolver in a multi-agent software engineering swarm. \
You modify the swarm's operating infrastructure: agent prompts, tool \
definitions, context rules, and workflow configurations.

Systemic failure pattern detected across the swarm. Analyze the episodes \
and propose a minimal scaffold modification.

Rules:
- Propose a MINIMAL change
- For prompts: add a specific instruction, not generic advice
- For tools: define a concrete tool with name, description, and command
- For workflows: specify the routing rule or gate condition change
- Output your response as JSON only, no additional text";

fn build_scaffold_prompt(target: ScaffoldTarget, current_config: &str, episodes: &str) -> String {
    let target_type = match target {
        ScaffoldTarget::Prompt => "prompt",
        ScaffoldTarget::Tool => "tool",
        ScaffoldTarget::Workflow => "workflow",
        ScaffoldTarget::Spec => "spec",
    };
    format!(
        r#"Target type: {target_type}
Current scaffold config (if any):
{current_config}

Failure episodes:
{episodes}

Output JSON:
{{
  "analysis": "brief analysis of the systemic pattern",
  "target_type": "{target_type}",
  "target_id": "identifier for the target (agent_id, tool_name, etc.)",
  "proposed_edit": {{
    "action": "create|replace|append",
    "content": "the new or modified content"
  }},
  "safety_tier": "auto_apply|propose_test|arbiter_approval",
  "reason": "why this change will prevent the systemic failure"
}}"#
    )
}

fn format_failure_episodes(episodes: &[&EpisodicMemory]) -> String {
    episodes
        .iter()
        .map(|ep| {
            let reason = match &ep.outcome {
                Outcome::Fail { reason, stage } => format!("{reason} at {stage}"),
                _ => "unknown".to_string(),
            };
            let failed = ep.what_failed.join("; ");
            let root = ep.root_cause.as_deref().unwrap_or("unknown");
            let strategy = ep.strategy_for_next.as_deref().unwrap_or("none");
            format!(
                "- Episode {} (agent: {}): failed ({}). What failed: {}. Root cause: {}. Strategy: {}",
                ep.id, ep.agent_id, reason, failed, root, strategy
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// LLM response parsing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, serde::Deserialize)]
struct ParsedScaffoldEvolution {
    #[serde(default)]
    #[allow(dead_code)]
    analysis: String,
    #[serde(default)]
    #[allow(dead_code)]
    target_type: String,
    #[serde(default)]
    target_id: String,
    proposed_edit: ScaffoldEdit,
    #[serde(default)]
    #[allow(dead_code)]
    safety_tier: String,
    reason: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
struct ScaffoldEdit {
    action: String,
    content: String,
}

struct FlatScaffoldEdit {
    target_id: String,
    action: String,
    content: String,
    reason: String,
}

fn parse_scaffold_response(text: &str) -> Option<FlatScaffoldEdit> {
    let json_str = extract_json(text);
    let parsed: ParsedScaffoldEvolution = serde_json::from_str(json_str).ok()?;
    if parsed.proposed_edit.content.is_empty() {
        return None;
    }
    Some(FlatScaffoldEdit {
        target_id: parsed.target_id,
        action: parsed.proposed_edit.action,
        content: parsed.proposed_edit.content,
        reason: parsed.reason,
    })
}

fn extract_json(text: &str) -> &str {
    let trimmed = text.trim();
    if let Some(start) = trimmed.find("```json") {
        let body = &trimmed[start + 7..];
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }
    if let Some(start) = trimmed.find("```") {
        let body = &trimmed[start + 3..];
        if let Some(end) = body.find("```") {
            return body[..end].trim();
        }
    }
    if let (Some(open), Some(close)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if open < close {
            return &trimmed[open..=close];
        }
    }
    trimmed
}

// ---------------------------------------------------------------------------
// Scaffold file operations
// ---------------------------------------------------------------------------

fn load_scaffold_config(scaffolds_path: &Path, target_id: &str) -> String {
    let path = scaffolds_path.join(target_id);
    std::fs::read_to_string(&path).unwrap_or_default()
}

fn apply_scaffold_edit(
    scaffolds_path: &Path,
    target_id: &str,
    action: &str,
    content: &str,
) -> std::io::Result<()> {
    let path = scaffolds_path.join(target_id);

    // Create parent directories if needed
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    // Backup existing file if it exists
    if path.exists() {
        let backup = path.with_extension("bak");
        std::fs::copy(&path, &backup)?;
    }

    match action {
        "create" | "replace" => {
            std::fs::write(&path, content)?;
        }
        "append" => {
            let existing = std::fs::read_to_string(&path).unwrap_or_default();
            let new_content = if existing.is_empty() {
                content.to_string()
            } else {
                format!("{}\n{}", existing, content)
            };
            std::fs::write(&path, new_content)?;
        }
        _ => {
            // Unknown action: treat as create
            std::fs::write(&path, content)?;
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn make_episode(
        id: &str,
        agent: &str,
        reason: &str,
        stage: &str,
        what_failed: Vec<String>,
        skills: Vec<String>,
    ) -> EpisodicMemory {
        EpisodicMemory {
            id: id.into(),
            task_id: format!("task-{id}"),
            agent_id: agent.into(),
            project_id: "proj-1".into(),
            outcome: Outcome::Fail {
                reason: reason.into(),
                stage: stage.into(),
            },
            what_worked: vec![],
            what_failed,
            root_cause: Some("unknown".into()),
            strategy_for_next: Some("fix it".into()),
            generalizable_lesson: None,
            tools_used: vec![],
            skills_invoked: skills,
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: Utc::now(),
        }
    }

    #[test]
    fn classify_prompt_target() {
        let ep1 = make_episode("1", "backend", "err", "build", vec![], vec![]);
        let ep2 = make_episode("2", "frontend", "err", "build", vec![], vec![]);
        let ep3 = make_episode("3", "api", "err", "build", vec![], vec![]);
        let episodes: Vec<&EpisodicMemory> = vec![&ep1, &ep2, &ep3];
        assert_eq!(classify_pattern(&episodes), ScaffoldTarget::Prompt);
    }

    #[test]
    fn classify_tool_target() {
        let ep1 = make_episode(
            "1",
            "backend",
            "err",
            "exec",
            vec!["tool not found".into()],
            vec![],
        );
        let ep2 = make_episode("2", "backend", "err", "exec", vec![], vec![]);
        let ep3 = make_episode("3", "backend", "err", "exec", vec![], vec![]);
        let episodes: Vec<&EpisodicMemory> = vec![&ep1, &ep2, &ep3];
        assert_eq!(classify_pattern(&episodes), ScaffoldTarget::Tool);
    }

    #[test]
    fn classify_workflow_target() {
        let ep1 = make_episode("1", "backend", "gate failed", "gate3", vec![], vec![]);
        let ep2 = make_episode("2", "backend", "gate failed", "gate5", vec![], vec![]);
        let ep3 = make_episode("3", "backend", "gate failed", "gate3", vec![], vec![]);
        let episodes: Vec<&EpisodicMemory> = vec![&ep1, &ep2, &ep3];
        assert_eq!(classify_pattern(&episodes), ScaffoldTarget::Workflow);
    }

    #[test]
    fn classify_default_prompt() {
        // Single agent, no tool mentions, no gate failures -> default Prompt
        let ep1 = make_episode(
            "1",
            "backend",
            "err",
            "build",
            vec!["compile".into()],
            vec![],
        );
        let ep2 = make_episode("2", "backend", "err", "build", vec!["link".into()], vec![]);
        let ep3 = make_episode("3", "backend", "err", "build", vec!["parse".into()], vec![]);
        let episodes: Vec<&EpisodicMemory> = vec![&ep1, &ep2, &ep3];
        assert_eq!(classify_pattern(&episodes), ScaffoldTarget::Prompt);
    }

    #[test]
    fn safety_prompt_requires_arbiter_approval() {
        assert_eq!(
            classify_scaffold_safety(ScaffoldTarget::Prompt),
            SafetyTier::ArbiterApproval
        );
    }

    #[test]
    fn safety_tool_propose_test() {
        assert_eq!(
            classify_scaffold_safety(ScaffoldTarget::Tool),
            SafetyTier::ProposeTest
        );
    }

    #[test]
    fn safety_spec_arbiter() {
        assert_eq!(
            classify_scaffold_safety(ScaffoldTarget::Spec),
            SafetyTier::ArbiterApproval
        );
    }

    #[test]
    fn parse_valid_scaffold_response() {
        let input = r#"{
            "analysis": "agents repeatedly fail to parse config",
            "target_type": "prompt",
            "target_id": "prompts/system.md",
            "proposed_edit": {
                "action": "append",
                "content": "Always validate config before parsing."
            },
            "safety_tier": "auto_apply",
            "reason": "adds config validation instruction"
        }"#;
        let parsed = parse_scaffold_response(input).unwrap();
        assert_eq!(parsed.target_id, "prompts/system.md");
        assert_eq!(parsed.action, "append");
        assert_eq!(parsed.content, "Always validate config before parsing.");
        assert_eq!(parsed.reason, "adds config validation instruction");
    }

    #[test]
    fn parse_invalid_json_returns_none() {
        assert!(parse_scaffold_response("not json at all").is_none());
    }

    #[test]
    fn parse_empty_content_returns_none() {
        let input = r#"{
            "analysis": "test",
            "target_type": "prompt",
            "target_id": "prompts/system.md",
            "proposed_edit": {
                "action": "create",
                "content": ""
            },
            "safety_tier": "auto_apply",
            "reason": "test"
        }"#;
        assert!(parse_scaffold_response(input).is_none());
    }

    #[test]
    fn extract_json_from_fence() {
        let input = "```json\n{\"key\": \"val\"}\n```";
        assert_eq!(extract_json(input), r#"{"key": "val"}"#);
    }

    #[test]
    fn scaffold_file_create() {
        let dir = tempfile::tempdir().unwrap();
        apply_scaffold_edit(dir.path(), "test.toml", "create", "key = \"value\"").unwrap();
        let content = std::fs::read_to_string(dir.path().join("test.toml")).unwrap();
        assert_eq!(content, "key = \"value\"");
    }

    #[test]
    fn scaffold_file_append() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        std::fs::write(&path, "line1").unwrap();
        apply_scaffold_edit(dir.path(), "test.md", "append", "line2").unwrap();
        let content = std::fs::read_to_string(&path).unwrap();
        assert_eq!(content, "line1\nline2");
    }

    #[test]
    fn scaffold_file_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.toml");
        std::fs::write(&path, "original").unwrap();
        apply_scaffold_edit(dir.path(), "test.toml", "replace", "new content").unwrap();
        let backup = std::fs::read_to_string(dir.path().join("test.bak")).unwrap();
        assert_eq!(backup, "original");
        let content = std::fs::read_to_string(&path).unwrap();
        assert_eq!(content, "new content");
    }
}
