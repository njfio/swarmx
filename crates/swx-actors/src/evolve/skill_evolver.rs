use std::collections::HashMap;
use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::evolution::{EvolutionKind, EvolutionStatus, SafetyTier};
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_memory::{EpisodicMemory, EpisodicStore, Outcome, SkillRegistry};
use swx_store::evolutions::EvolutionRow;
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

/// Skills exceeding this line count trigger a consolidation proposal
/// instead of incremental delta edits.
const SKILL_CONSOLIDATION_THRESHOLD: usize = 150;

pub struct SkillEvolver {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    episodic: EpisodicStore,
    skills: SkillRegistry,
    config: EvolutionConfig,
}

impl SkillEvolver {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        global_skills_path: &std::path::Path,
        project_skills_path: Option<&std::path::Path>,
        config: EvolutionConfig,
    ) -> Result<Self, swx_memory::MemoryError> {
        let episodic = EpisodicStore::new(store.clone())?;
        let skills = SkillRegistry::load(global_skills_path, project_skills_path)?;
        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            episodic,
            skills,
            config,
        })
    }
}

#[async_trait::async_trait]
impl Actor for SkillEvolver {
    fn id(&self) -> AgentId {
        AgentId::SkillEvolver
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (_trigger, project_id) = match msg.payload {
            MessagePayload::SkillEvolveRequest {
                trigger,
                project_id,
            } => (trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, "SkillEvolver processing request");
        self.state = AgentState::Executing;

        // 1. Query episodic memories for failures that invoked skills
        let episodes = match self.episodic.unconsolidated().await {
            Ok(eps) => eps,
            Err(e) => {
                tracing::warn!(error = %e, "failed to fetch episodes");
                self.state = AgentState::Idle;
                return Ok(vec![complete_message(task_id, 0, 0)]);
            }
        };

        // Filter to failure episodes that mention skills
        let failure_episodes: Vec<&EpisodicMemory> = episodes
            .iter()
            .filter(|ep| {
                matches!(ep.outcome, Outcome::Fail { .. }) && !ep.skills_invoked.is_empty()
            })
            .collect();

        // 2. Group by skill ID
        let mut failures_by_skill: HashMap<String, Vec<&EpisodicMemory>> = HashMap::new();
        for ep in &failure_episodes {
            for skill_id in &ep.skills_invoked {
                failures_by_skill
                    .entry(skill_id.clone())
                    .or_default()
                    .push(ep);
            }
        }

        let failing_skills: Vec<(String, Vec<&EpisodicMemory>)> = failures_by_skill
            .into_iter()
            .filter(|(_, eps)| !eps.is_empty())
            .collect();

        // 3. For each failing skill: analyze + propose edit
        let mut proposed = 0u32;
        let mut applied = 0u32;

        if failing_skills.is_empty() {
            tracing::info!("no skill-related failures found, skipping delta edits");
        }

        for (skill_id, skill_episodes) in &failing_skills {
            let skill_body = match self.skills.load_body(skill_id) {
                Ok(body) => body,
                Err(e) => {
                    tracing::warn!(skill = %skill_id, error = %e, "failed to load skill body");
                    continue;
                }
            };

            let pre_score = self
                .skills
                .get(skill_id)
                .and_then(|m| m.success_rate)
                .unwrap_or(0.0);

            // Format failure episodes for the prompt
            let episodes_text = format_failure_episodes(skill_episodes);

            let skill_name = self
                .skills
                .get(skill_id)
                .map(|m| m.name.as_str())
                .unwrap_or(skill_id);

            // Call LLM
            let prompt = build_evolution_prompt(skill_name, &skill_body, &episodes_text);
            let messages = vec![
                ChatMessage::new(Role::System, EVOLUTION_SYSTEM_PROMPT),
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
                                        "skill_evolver",
                                        &model_name,
                                        input_tokens,
                                        output_tokens,
                                    )
                                    .await;
                            }
                            ChatEvent::Error(e) => {
                                tracing::error!(error = %e, "LLM error during skill evolution");
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) => {
                    tracing::warn!(skill = %skill_id, error = %e, "LLM call failed");
                    continue;
                }
            }

            // Parse the LLM response
            let parsed = match parse_evolution_response(&full_response) {
                Some(p) => p,
                None => {
                    tracing::warn!(skill = %skill_id, "failed to parse evolution response");
                    continue;
                }
            };

            // Create Evolution record
            let evo_id = Ulid::new().to_string();
            let source_ids: Vec<String> = skill_episodes.iter().map(|e| e.id.clone()).collect();
            let safety_tier = classify_safety_tier(&parsed.section);

            let mut status = EvolutionStatus::Proposed;

            // Compute the new body by applying the edit (needed for both auto-apply and storage)
            let new_body = apply_skill_edit(
                &skill_body,
                &parsed.action,
                &parsed.target_text,
                &parsed.new_text,
            );

            // If the edit couldn't find the target text, skip this evolution entirely.
            // Storing the original body would cause a no-op on approval.
            let new_body = match new_body {
                Some(body) => body,
                None => {
                    tracing::warn!(
                        skill = %skill_id,
                        action = %parsed.action,
                        target = %parsed.target_text,
                        "skill edit target text not found in body, skipping evolution"
                    );
                    continue;
                }
            };

            // Apply immediately if AutoApply and enabled
            if safety_tier == SafetyTier::AutoApply && self.config.auto_apply_enabled {
                if let Some(meta) = self.skills.get(skill_id) {
                    // Backup original before modifying
                    let backup_path = meta.path.with_extension("md.bak");
                    let _ = std::fs::copy(&meta.path, &backup_path);
                    if write_skill_body(&meta.path, &new_body).is_ok() {
                        status = EvolutionStatus::Applied;
                        applied += 1;
                        tracing::info!(skill = %skill_id, "auto-applied evolution");
                    }
                }
            }

            // Store the proposed new content for application on approval.
            let diff = new_body;

            let now = Utc::now();
            let applied_at = if status == EvolutionStatus::Applied {
                Some(now.to_rfc3339())
            } else {
                None
            };

            let row = EvolutionRow {
                id: evo_id,
                kind: serde_json::to_string(&EvolutionKind::SkillEdit)
                    .unwrap_or_else(|_| "\"skill_edit\"".into())
                    .trim_matches('"')
                    .to_string(),
                target: skill_id.clone(),
                diff,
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
                pre_score: pre_score as f64,
                post_score: None,
                created_at: now.to_rfc3339(),
                applied_at,
                project_id: Some(project_id.clone()),
                project_specific: false,
            };

            if let Err(e) = self.store.insert_evolution(&row).await {
                tracing::error!(error = %e, "failed to store evolution record");
            }

            proposed += 1;
        }

        // ---------------------------------------------------------------
        // Consolidation pass: detect bloated skills and propose rewrites
        // ---------------------------------------------------------------
        let all_skills: Vec<(String, String)> = self
            .skills
            .all()
            .iter()
            .map(|m| (m.id.clone(), m.name.clone()))
            .collect();

        for (skill_id, skill_name) in &all_skills {
            let skill_body = match self.skills.load_body(skill_id) {
                Ok(body) => body,
                Err(_) => continue,
            };

            let line_count = skill_body.lines().count();
            if line_count <= SKILL_CONSOLIDATION_THRESHOLD {
                continue;
            }

            tracing::info!(
                skill = %skill_id,
                lines = line_count,
                "skill exceeds consolidation threshold, proposing consolidation"
            );

            let prompt = build_consolidation_prompt(skill_name, &skill_body, line_count);
            let messages = vec![
                ChatMessage::new(Role::System, CONSOLIDATION_SYSTEM_PROMPT),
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
                                        "skill_evolver",
                                        &model_name,
                                        input_tokens,
                                        output_tokens,
                                    )
                                    .await;
                            }
                            ChatEvent::Error(e) => {
                                tracing::error!(error = %e, "LLM error during skill consolidation");
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) => {
                    tracing::warn!(skill = %skill_id, error = %e, "LLM consolidation call failed");
                    continue;
                }
            }

            // The LLM should return just the consolidated SKILL.md body.
            // Strip any markdown fencing the LLM might wrap it in.
            let consolidated = strip_markdown_fence(&full_response);
            if consolidated.is_empty() {
                tracing::warn!(skill = %skill_id, "empty consolidation response, skipping");
                continue;
            }

            let consolidated_lines = consolidated.lines().count();
            tracing::info!(
                skill = %skill_id,
                before = line_count,
                after = consolidated_lines,
                "consolidation produced"
            );

            let pre_score = self
                .skills
                .get(skill_id)
                .and_then(|m| m.success_rate)
                .unwrap_or(0.0);

            // Consolidation is a full replacement — AutoApply since it only
            // reformats existing content without changing semantics.
            let safety_tier = SafetyTier::AutoApply;
            let mut status = EvolutionStatus::Proposed;

            let new_body = consolidated.clone();

            if safety_tier == SafetyTier::AutoApply && self.config.auto_apply_enabled {
                if let Some(meta) = self.skills.get(skill_id) {
                    let backup_path = meta.path.with_extension("md.bak");
                    let _ = std::fs::copy(&meta.path, &backup_path);
                    if write_skill_body(&meta.path, &new_body).is_ok() {
                        status = EvolutionStatus::Applied;
                        applied += 1;
                        tracing::info!(skill = %skill_id, "auto-applied consolidation");
                    }
                }
            }

            let evo_id = Ulid::new().to_string();
            let now = Utc::now();
            let applied_at = if status == EvolutionStatus::Applied {
                Some(now.to_rfc3339())
            } else {
                None
            };

            let row = EvolutionRow {
                id: evo_id,
                kind: serde_json::to_string(&EvolutionKind::SkillEdit)
                    .unwrap_or_else(|_| "\"skill_edit\"".into())
                    .trim_matches('"')
                    .to_string(),
                target: skill_id.clone(),
                diff: new_body,
                reason: format!(
                    "Consolidated bloated skill from {} to {} lines",
                    line_count, consolidated_lines
                ),
                source_episodes: "[]".to_string(),
                safety_tier: serde_json::to_string(&safety_tier)
                    .unwrap_or_else(|_| "\"auto_apply\"".into())
                    .trim_matches('"')
                    .to_string(),
                status: serde_json::to_string(&status)
                    .unwrap_or_else(|_| "\"proposed\"".into())
                    .trim_matches('"')
                    .to_string(),
                pre_score: pre_score as f64,
                post_score: None,
                created_at: now.to_rfc3339(),
                applied_at,
                project_id: Some(project_id.clone()),
                project_specific: false,
            };

            if let Err(e) = self.store.insert_evolution(&row).await {
                tracing::error!(error = %e, "failed to store consolidation evolution");
            }

            proposed += 1;
        }

        self.state = AgentState::Idle;
        Ok(vec![complete_message(task_id, proposed, applied)])
    }
}

fn complete_message(task_id: TaskId, proposed: u32, applied: u32) -> Message {
    Message::new(
        AgentId::SkillEvolver,
        AgentId::Conductor,
        MessageKind::SkillEvolveComplete,
        task_id,
        MessagePayload::SkillEvolveComplete {
            evolutions_proposed: proposed,
            evolutions_applied: applied,
        },
    )
}

// ---------------------------------------------------------------------------
// LLM prompt
// ---------------------------------------------------------------------------

const EVOLUTION_SYSTEM_PROMPT: &str = "\
You are the Skill Evolver in a multi-agent software engineering swarm. \
A skill has been failing repeatedly. Analyze the failure episodes and \
propose a minimal edit to the skill's SKILL.md to prevent future failures.

Rules:
- Propose a MINIMAL delta edit, not a full rewrite
- Focus on the root cause identified in the reflections
- Output your response as JSON only, no additional text";

fn build_evolution_prompt(skill_name: &str, skill_body: &str, episodes: &str) -> String {
    format!(
        r#"Skill: {skill_name}
Current SKILL.md content:
{skill_body}

Recent failure episodes:
{episodes}

Output JSON:
{{
  "analysis": "brief analysis of the failure pattern",
  "proposed_edit": {{
    "section": "which section to edit (frontmatter/instructions/checklist)",
    "action": "replace|insert_after|insert_before|delete",
    "target_text": "the existing text to find",
    "new_text": "the replacement or new text"
  }},
  "safety_tier": "auto_apply|propose_test|arbiter_approval",
  "reason": "why this edit will prevent the failure pattern"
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
                "- Episode {}: failed ({}). What failed: {}. Root cause: {}. Strategy: {}",
                ep.id, reason, failed, root, strategy
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------
// Consolidation prompt
// ---------------------------------------------------------------------------

const CONSOLIDATION_SYSTEM_PROMPT: &str = "\
You are the Skill Evolver in a multi-agent software engineering swarm. \
A skill file has grown bloated through accumulated incremental edits. \
Your job is to consolidate it into a clean, concise version that preserves \
all unique, actionable rules. Output ONLY the consolidated skill body \
(everything after the frontmatter). No JSON wrapping, no explanation.";

fn build_consolidation_prompt(skill_name: &str, skill_body: &str, line_count: usize) -> String {
    format!(
        r#"This skill file "{skill_name}" has grown to {line_count} lines through accumulated edits.
Consolidate it to under 100 lines while preserving all unique, actionable rules.

Rules for consolidation:
- Remove duplicate rules (same instruction phrased multiple ways)
- Remove episode-specific references (task IDs, timestamps)
- Remove project-specific instructions (game names, framework details)
- Keep only universally applicable rules
- Preserve the frontmatter exactly (but bump version)
- Output ONLY the consolidated SKILL.md content (body after frontmatter)

Current content:
{skill_body}"#
    )
}

/// Strip markdown code fences that an LLM might wrap around its response.
fn strip_markdown_fence(text: &str) -> String {
    let trimmed = text.trim();
    // Try ```markdown ... ``` or ```md ... ``` or ``` ... ```
    if let Some(start) = trimmed.find("```") {
        let after_backticks = &trimmed[start + 3..];
        // Skip the language tag on the first line
        let body_start = after_backticks.find('\n').map(|p| p + 1).unwrap_or(0);
        let body = &after_backticks[body_start..];
        if let Some(end) = body.rfind("```") {
            return body[..end].trim().to_string();
        }
    }
    trimmed.to_string()
}

// ---------------------------------------------------------------------------
// LLM response parsing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, serde::Deserialize)]
struct ParsedEvolution {
    #[serde(default)]
    #[allow(dead_code)]
    analysis: String,
    proposed_edit: ProposedEdit,
    #[serde(default)]
    #[allow(dead_code)]
    safety_tier: String,
    reason: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
struct ProposedEdit {
    section: String,
    action: String,
    #[serde(default)]
    target_text: String,
    #[serde(default)]
    new_text: String,
}

struct FlatEdit {
    section: String,
    action: String,
    target_text: String,
    new_text: String,
    reason: String,
}

fn parse_evolution_response(text: &str) -> Option<FlatEdit> {
    let json_str = extract_json(text);
    let parsed: ParsedEvolution = serde_json::from_str(json_str).ok()?;
    Some(FlatEdit {
        section: parsed.proposed_edit.section,
        action: parsed.proposed_edit.action,
        target_text: parsed.proposed_edit.target_text,
        new_text: parsed.proposed_edit.new_text,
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
// Safety tier classification
// ---------------------------------------------------------------------------

fn classify_safety_tier(section: &str) -> SafetyTier {
    match section.to_lowercase().as_str() {
        "instructions" | "checklist" | "frontmatter" => SafetyTier::AutoApply,
        "scripts" | "verification" => SafetyTier::ProposeTest,
        _ => SafetyTier::ArbiterApproval,
    }
}

// ---------------------------------------------------------------------------
// Skill editing
// ---------------------------------------------------------------------------

/// Find target_text in body with fuzzy matching.
/// Tries exact match first, then trimmed line matching, then normalized whitespace.
fn find_fuzzy(body: &str, target_text: &str) -> Option<(usize, usize)> {
    // Exact match
    if let Some(pos) = body.find(target_text) {
        return Some((pos, pos + target_text.len()));
    }

    // Trimmed: try matching each line after trimming whitespace
    let target_trimmed = target_text.trim();
    for (i, line) in body.lines().enumerate() {
        if line.trim() == target_trimmed {
            let pos = body.lines().take(i).map(|l| l.len() + 1).sum::<usize>();
            return Some((pos, pos + line.len()));
        }
    }

    // Normalized whitespace: collapse all whitespace to single spaces
    let normalize = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    let body_norm = normalize(body);
    let target_norm = normalize(target_text);
    if let Some(norm_pos) = body_norm.find(&target_norm) {
        // Map back to approximate position in original body
        // Find the start by counting characters
        let mut orig_pos = 0;
        let mut norm_count = 0;
        for (i, ch) in body.char_indices() {
            if !ch.is_whitespace() {
                if norm_count == norm_pos {
                    orig_pos = i;
                    break;
                }
                norm_count += 1;
            } else if norm_count > 0 && norm_count < norm_pos {
                norm_count += 1; // count collapsed space
            }
        }
        // Find the end similarly
        let mut end_pos = body.len();
        let target_end = norm_pos + target_norm.len();
        let mut nc = 0;
        for (i, ch) in body.char_indices() {
            if !ch.is_whitespace() || nc > 0 {
                nc += 1;
            }
            if nc >= target_end {
                end_pos = i + ch.len_utf8();
                break;
            }
        }
        return Some((orig_pos, end_pos));
    }

    None
}

fn apply_skill_edit(body: &str, action: &str, target_text: &str, new_text: &str) -> Option<String> {
    if target_text.is_empty() {
        // Empty target with insert_after at end of file
        if action == "insert_after" {
            let mut result = body.to_string();
            result.push('\n');
            result.push_str(new_text);
            return Some(result);
        }
        return None;
    }

    match action {
        "replace" => {
            if let Some((start, end)) = find_fuzzy(body, target_text) {
                let mut result = body[..start].to_string();
                result.push_str(new_text);
                result.push_str(&body[end..]);
                Some(result)
            } else {
                None
            }
        }
        "insert_after" => {
            if let Some((_, end)) = find_fuzzy(body, target_text) {
                let mut result = body[..end].to_string();
                result.push('\n');
                result.push_str(new_text);
                result.push_str(&body[end..]);
                Some(result)
            } else {
                None
            }
        }
        "insert_before" => {
            if let Some((start, _)) = find_fuzzy(body, target_text) {
                let mut result = body[..start].to_string();
                result.push_str(new_text);
                result.push('\n');
                result.push_str(&body[start..]);
                Some(result)
            } else {
                None
            }
        }
        "delete" => {
            if let Some((start, end)) = find_fuzzy(body, target_text) {
                let mut result = body[..start].to_string();
                result.push_str(&body[end..]);
                Some(result)
            } else {
                None
            }
        }
        _ => None,
    }
}

fn write_skill_body(skill_md_path: &std::path::Path, new_body: &str) -> std::io::Result<()> {
    let content = std::fs::read_to_string(skill_md_path)?;

    if let Some(first_delim) = content.find("---") {
        let rest = &content[first_delim + 3..];
        if let Some(second_delim) = rest.find("---") {
            let frontmatter = &content[..first_delim + 3 + second_delim + 3];
            let new_content = format!("{}\n\n{}", frontmatter, new_body);
            std::fs::write(skill_md_path, new_content)?;
            return Ok(());
        }
    }

    std::fs::write(skill_md_path, new_body)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_json_from_fence() {
        let input = "```json\n{\"key\": \"val\"}\n```";
        assert_eq!(extract_json(input), r#"{"key": "val"}"#);
    }

    #[test]
    fn extract_json_raw() {
        let input = "blah {\"a\": 1} blah";
        assert_eq!(extract_json(input), r#"{"a": 1}"#);
    }

    #[test]
    fn classify_instructions_as_auto_apply() {
        assert_eq!(classify_safety_tier("instructions"), SafetyTier::AutoApply);
        assert_eq!(classify_safety_tier("checklist"), SafetyTier::AutoApply);
        assert_eq!(classify_safety_tier("frontmatter"), SafetyTier::AutoApply);
    }

    #[test]
    fn classify_scripts_as_propose_test() {
        assert_eq!(classify_safety_tier("scripts"), SafetyTier::ProposeTest);
        assert_eq!(
            classify_safety_tier("verification"),
            SafetyTier::ProposeTest
        );
    }

    #[test]
    fn classify_unknown_as_arbiter() {
        assert_eq!(
            classify_safety_tier("trigger_rules"),
            SafetyTier::ArbiterApproval
        );
        assert_eq!(classify_safety_tier("unknown"), SafetyTier::ArbiterApproval);
    }

    #[test]
    fn edit_replace() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result = apply_skill_edit(body, "replace", "Do A", "Do X").unwrap();
        assert_eq!(result, "Step 1: Do X\nStep 2: Do B");
    }

    #[test]
    fn edit_insert_after() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result =
            apply_skill_edit(body, "insert_after", "Step 1: Do A", "Step 1.5: Do C").unwrap();
        assert!(result.contains("Step 1: Do A\nStep 1.5: Do C\nStep 2: Do B"));
    }

    #[test]
    fn edit_insert_before() {
        let body = "Step 1: Do A\nStep 2: Do B";
        let result =
            apply_skill_edit(body, "insert_before", "Step 2: Do B", "Step 1.5: Do C").unwrap();
        assert!(result.contains("Step 1.5: Do C\nStep 2: Do B"));
    }

    #[test]
    fn edit_delete() {
        let body = "Step 1: Do A\nStep 2: Do B\nStep 3: Do C";
        let result = apply_skill_edit(body, "delete", "Step 2: Do B\n", "").unwrap();
        assert_eq!(result, "Step 1: Do A\nStep 3: Do C");
    }

    #[test]
    fn edit_target_not_found_returns_none() {
        let body = "Step 1: Do A";
        let result = apply_skill_edit(body, "replace", "nonexistent", "new");
        assert!(result.is_none());
    }

    #[test]
    fn edit_unknown_action_returns_none() {
        let body = "Step 1: Do A";
        let result = apply_skill_edit(body, "append", "Do A", "new");
        assert!(result.is_none());
    }

    #[test]
    fn parse_valid_evolution_response() {
        let input = r#"{
            "analysis": "tests fail due to missing validation",
            "proposed_edit": {
                "section": "checklist",
                "action": "insert_after",
                "target_text": "- [ ] Run tests",
                "new_text": "- [ ] Validate input types"
            },
            "safety_tier": "auto_apply",
            "reason": "adds missing validation step"
        }"#;
        let parsed = parse_evolution_response(input).unwrap();
        assert_eq!(parsed.section, "checklist");
        assert_eq!(parsed.action, "insert_after");
        assert_eq!(parsed.target_text, "- [ ] Run tests");
        assert_eq!(parsed.new_text, "- [ ] Validate input types");
        assert_eq!(parsed.reason, "adds missing validation step");
    }

    #[test]
    fn parse_invalid_json_returns_none() {
        assert!(parse_evolution_response("not json at all").is_none());
    }

    #[test]
    fn parse_missing_required_field_returns_none() {
        let input = r#"{"analysis": "test"}"#;
        assert!(parse_evolution_response(input).is_none());
    }

    #[test]
    fn format_episodes_produces_readable_output() {
        let ep = EpisodicMemory {
            id: "ep-1".into(),
            task_id: "task-1".into(),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: Outcome::Fail {
                reason: "type error".into(),
                stage: "compilation".into(),
            },
            what_worked: vec![],
            what_failed: vec!["build failed".into()],
            root_cause: Some("missing import".into()),
            strategy_for_next: Some("add import".into()),
            generalizable_lesson: None,
            tools_used: vec![],
            skills_invoked: vec!["code-verify".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: Utc::now(),
        };
        let output = format_failure_episodes(&[&ep]);
        assert!(output.contains("ep-1"));
        assert!(output.contains("type error at compilation"));
        assert!(output.contains("build failed"));
        assert!(output.contains("missing import"));
    }

    #[test]
    fn strip_markdown_fence_with_lang_tag() {
        let input = "```markdown\n# Heading\nSome content\n```";
        assert_eq!(strip_markdown_fence(input), "# Heading\nSome content");
    }

    #[test]
    fn strip_markdown_fence_without_lang_tag() {
        let input = "```\n# Heading\nSome content\n```";
        assert_eq!(strip_markdown_fence(input), "# Heading\nSome content");
    }

    #[test]
    fn strip_markdown_fence_no_fence() {
        let input = "# Heading\nSome content";
        assert_eq!(strip_markdown_fence(input), "# Heading\nSome content");
    }

    #[test]
    fn strip_markdown_fence_with_surrounding_whitespace() {
        let input = "  \n```md\ncontent here\n```\n  ";
        assert_eq!(strip_markdown_fence(input), "content here");
    }

    #[test]
    fn consolidation_prompt_includes_line_count() {
        let prompt = build_consolidation_prompt("test-skill", "line1\nline2", 200);
        assert!(prompt.contains("200 lines"));
        assert!(prompt.contains("test-skill"));
        assert!(prompt.contains("line1\nline2"));
        assert!(prompt.contains("Remove duplicate rules"));
    }

    #[test]
    fn consolidation_threshold_is_150() {
        assert_eq!(SKILL_CONSOLIDATION_THRESHOLD, 150);
    }
}
