use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, ReviewMode, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatMessage, Role};
use swx_memory::skills::SkillRegistry;
use tracing::{info, warn};

use crate::actor::Actor;
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::{build_assurance_tools, sandbox::Sandbox};

/// The ReviewerAgent evaluates implementation handoffs and returns approval or feedback.
/// Uses read-only tools (read_file, list_files, search_files) to inspect actual code.
pub struct ReviewerAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    stream_fanout: Option<StreamFanOut>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl ReviewerAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
            stream_fanout: None,
            skill_registry: None,
        }
    }

    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.stream_fanout = Some(fanout);
        self
    }

    pub fn with_skill_registry(mut self, registry: Arc<SkillRegistry>) -> Self {
        self.skill_registry = Some(registry);
        self
    }
}

fn parse_severity(text: &str) -> Severity {
    let lower = text.to_lowercase();
    if lower.contains("blocker") {
        Severity::Blocker
    } else if lower.contains("major") {
        Severity::Major
    } else if lower.contains("minor") {
        Severity::Minor
    } else {
        Severity::Suggestion
    }
}

pub(crate) fn format_review_scope(review_mode: &ReviewMode, changed_files: &[String]) -> String {
    let mode_line = match review_mode {
        ReviewMode::SubtaskScoped => "subtask_scoped",
        ReviewMode::FinalIntegration => "final_integration",
    };
    let changed_files_block = if changed_files.is_empty() {
        "- (no specific changed files provided)".to_string()
    } else {
        changed_files
            .iter()
            .map(|path| format!("- {}", path))
            .collect::<Vec<_>>()
            .join("\n")
    };
    format!(
        "\n\nReview Scope:\n- mode: {}\n- changed files:\n{}",
        mode_line, changed_files_block
    )
}

#[async_trait::async_trait]
impl Actor for ReviewerAgent {
    fn id(&self) -> AgentId {
        AgentId::Reviewer
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let task_id = msg.task_ref;
        let (
            description,
            handoff_summary,
            acceptance_criteria,
            changed_files,
            review_mode,
            worktree_path,
        ) = match &msg.payload {
            MessagePayload::ReviewRequest {
                description,
                handoff_summary,
                acceptance_criteria,
                changed_files,
                review_mode,
                worktree_path,
                ..
            } => (
                description.clone(),
                handoff_summary.clone(),
                acceptance_criteria.clone(),
                changed_files.clone(),
                review_mode.clone(),
                worktree_path.clone(),
            ),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ReviewerAgent processing review request");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| {
                format!(
                    "\n\nAcceptance Criteria / task-local contracts (verify each is met):\n{}",
                    ac
                )
            })
            .unwrap_or_default();
        let scope_section = format_review_scope(&review_mode, &changed_files);

        let system_prompt = "You are a code review agent with access to read-only tools (read_file, list_files, search_files) and a completion tool (complete_review). Given a task description, acceptance criteria, and the implementation summary, evaluate whether THIS SPECIFIC SUB-TASK is complete. You are reviewing ONE sub-task of a larger project -- only evaluate the scope described in the task description below, NOT the entire project. If the task says create shared types then check if shared types were created -- do not reject because the full game is not implemented yet.

WORKFLOW:
1. Use list_files to check if source files exist. If the workspace is COMPLETELY empty (zero files), call complete_review with verdict 'request_changes' and a blocker finding.
2. Use read_file to READ the actual source code files mentioned in the implementation summary. Do NOT just review the summary text -- inspect the real code.
3. Cite specific file:line references in your findings.
4. For each acceptance criterion, check whether it is MET or NOT MET.
5. When done, you MUST call the complete_review tool with your structured verdict:
   - verdict: 'approved' if all criteria are met and the code quality is good
   - verdict: 'request_changes' if there are problems, with findings array

IMPORTANT: Always finish by calling complete_review. Do not just respond with text.";
        let user_message = format!(
            "Task: {}{}{}\n\nImplementation summary:\n{}",
            description, criteria_section, scope_section, handoff_summary
        );

        let task_id_str = task_id.to_string();

        // Use AgentRunner with read-only tools if worktree is available
        let full_response = if let Some(ref wt) = worktree_path {
            info!(task = %task_id, worktree = %wt.display(), exists = wt.exists(), "ReviewerAgent using worktree");
            let sandbox = Arc::new(Sandbox::new(wt.clone()));
            let (tools, skills_tracker) =
                build_assurance_tools(sandbox, self.skill_registry.clone(), None);
            let mut runner = AgentRunner::new(self.gateway.clone()).with_max_iterations(10);
            if let Some(ref fanout) = self.stream_fanout {
                runner.set_stream_fanout(fanout.clone());
            }
            let result = runner
                .run(
                    &self.id(),
                    &task_id_str,
                    system_prompt,
                    &user_message,
                    &tools,
                    skills_tracker,
                )
                .await;
            result.summary
        } else {
            // Fallback: single LLM call without tools (backward compat)
            warn!(task = %task_id, "no worktree path, reviewing without code access");
            let messages = vec![
                ChatMessage::new(Role::System, system_prompt),
                ChatMessage::new(Role::User, user_message),
            ];
            run_single_llm_call(&self.gateway, &self.id(), &task_id_str, &messages).await
        };

        self.state = AgentState::Handoff;

        let response_msg = parse_review_response(
            &full_response,
            self.id(),
            task_id,
            &handoff_summary,
            "Address the identified issues",
        );

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
    }
}

/// Parse a review response from either the structured `complete_review` tool output
/// (JSON with verdict/summary/findings) or legacy free-form text (APPROVED/ISSUES keywords).
///
/// This is shared by all assurance agents (reviewer, tester, security, perf, docs).
pub(crate) fn parse_review_response(
    full_response: &str,
    agent_id: AgentId,
    task_id: swx_core::id::TaskId,
    handoff_summary: &str,
    recommendation: &str,
) -> Message {
    let trimmed = full_response.trim();

    // Try structured JSON from complete_review tool first
    if let Ok(json) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(verdict) = json["verdict"].as_str() {
            let summary = json["summary"].as_str().unwrap_or("").to_string();
            let findings = json["findings"].as_array();

            if verdict == "approved" {
                return Message::new(
                    agent_id,
                    AgentId::Conductor,
                    MessageKind::Status,
                    task_id,
                    MessagePayload::Status {
                        state: "review_approved".into(),
                        detail: Some(format!("APPROVED: {}", summary)),
                    },
                );
            } else if verdict == "request_changes" {
                // Extract the highest severity from findings
                let severity = findings
                    .and_then(|f| {
                        f.iter()
                            .filter_map(|item| item["severity"].as_str())
                            .map(|s| match s {
                                "blocker" => Severity::Blocker,
                                "major" => Severity::Major,
                                "minor" => Severity::Minor,
                                _ => Severity::Suggestion,
                            })
                            .max_by_key(|s| match s {
                                Severity::Blocker => 4,
                                Severity::Major => 3,
                                Severity::Minor => 2,
                                Severity::Suggestion => 1,
                            })
                    })
                    .unwrap_or(Severity::Major);

                // Extract first finding's file:line for location
                let (file, line) = findings
                    .and_then(|f| f.first())
                    .map(|f| {
                        let file = f["file"].as_str().unwrap_or("unknown").to_string();
                        let line = f["line"].as_u64().map(|l| l as u32);
                        (file, line)
                    })
                    .unwrap_or_else(|| ("unknown".to_string(), None));

                // Build description from all findings
                let description = if let Some(findings) = findings {
                    let parts: Vec<String> = findings
                        .iter()
                        .map(|f| {
                            let sev = f["severity"].as_str().unwrap_or("unknown");
                            let desc = f["description"].as_str().unwrap_or("");
                            let loc = f["file"]
                                .as_str()
                                .map(|file| {
                                    if let Some(line) = f["line"].as_u64() {
                                        format!(" ({}:{})", file, line)
                                    } else {
                                        format!(" ({})", file)
                                    }
                                })
                                .unwrap_or_default();
                            format!("[{}]{} {}", sev, loc, desc)
                        })
                        .collect();
                    if parts.is_empty() {
                        summary.clone()
                    } else {
                        parts.join("; ")
                    }
                } else {
                    summary.clone()
                };

                return Message::new(
                    agent_id,
                    AgentId::Conductor,
                    MessageKind::Feedback,
                    task_id,
                    MessagePayload::Feedback(Feedback {
                        severity,
                        location: CodeLocation {
                            file: file.into(),
                            line,
                            column: None,
                            function: None,
                            symbol: None,
                        },
                        description,
                        evidence: handoff_summary.to_string(),
                        recommendation: recommendation.to_string(),
                    }),
                );
            }
        }
    }

    // Fallback: legacy text-based parsing
    let upper = trimmed.to_uppercase();
    let explicit_request_changes = upper.contains("REQUEST CHANGES")
        || upper.contains("REQUEST_CHANGES")
        || upper.contains("NOT MET");
    if upper.contains("ISSUES")
        || upper.contains("REJECTED")
        || upper.contains("FAIL")
        || explicit_request_changes
    {
        let parsed = parse_severity(trimmed);
        let severity = if explicit_request_changes && matches!(parsed, Severity::Suggestion) {
            Severity::Major
        } else {
            parsed
        };
        let issue_text = trimmed
            .strip_prefix("ISSUES:")
            .unwrap_or(trimmed)
            .trim()
            .to_string();
        Message::new(
            agent_id,
            AgentId::Conductor,
            MessageKind::Feedback,
            task_id,
            MessagePayload::Feedback(Feedback {
                severity,
                location: CodeLocation {
                    file: "unknown".into(),
                    line: None,
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: issue_text,
                evidence: handoff_summary.to_string(),
                recommendation: recommendation.to_string(),
            }),
        )
    } else {
        Message::new(
            agent_id,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: "review_approved".into(),
                detail: Some(trimmed.to_string()),
            },
        )
    }
}

/// Fallback: single LLM call without tools for when no worktree is available.
pub(crate) async fn run_single_llm_call(
    gateway: &Arc<LlmGateway>,
    agent_id: &AgentId,
    task_id_str: &str,
    messages: &[ChatMessage],
) -> String {
    use swx_llm::provider::ChatEvent;
    use tokio_stream::StreamExt;

    let mut full_response = String::new();
    let model_name = gateway.model_for_agent(agent_id).await;
    match gateway.chat(agent_id, task_id_str, messages, &[]).await {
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
                        gateway
                            .record_usage_for_agent(
                                task_id_str,
                                "reviewer",
                                &model_name,
                                input_tokens,
                                output_tokens,
                            )
                            .await;
                    }
                    ChatEvent::ToolUse(_) | ChatEvent::Error(_) => {}
                }
            }
        }
        Err(e) => {
            full_response = format!("Error: {}", e);
        }
    }
    full_response
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text(text)]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn review_request_msg(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor,
            AgentId::Reviewer,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add JWT auth middleware".into(),
                handoff_summary: "Implemented JWT middleware with token validation".into(),
                acceptance_criteria: None,
                changed_files: vec![],
                review_mode: swx_core::message::ReviewMode::SubtaskScoped,
                worktree_path: None,
            },
        )
    }

    #[tokio::test]
    async fn reviewer_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Implementation looks correct");
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("correct"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn reviewer_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] Missing error handling for invalid tokens",
        );
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("error handling"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn reviewer_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response(
            "I think the code looks fine overall, nothing major to flag",
        );
        let mut agent = ReviewerAgent::new(gateway);

        let msg = review_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Reviewer);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_approved");
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn reviewer_checks_acceptance_criteria() {
        let gateway =
            mock_gateway_with_response("APPROVED: All acceptance criteria met. 1. MET 2. MET");
        let mut agent = ReviewerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Reviewer,
            MessageKind::ReviewRequest,
            TaskId::new(),
            MessagePayload::ReviewRequest {
                description: "Add auth".into(),
                handoff_summary: "Implemented JWT".into(),
                acceptance_criteria: Some(
                    "1. MUST: validate JWT tokens\n2. MUST: return 401 for invalid tokens".into(),
                ),
                changed_files: vec!["src/auth.rs".into()],
                review_mode: swx_core::message::ReviewMode::SubtaskScoped,
                worktree_path: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }

    #[test]
    fn parse_structured_approved() {
        let json = r#"{"verdict":"approved","summary":"All criteria met.","findings":[]}"#;
        let msg = parse_review_response(json, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Status));
        if let MessagePayload::Status { state, detail } = &msg.payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("All criteria met"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[test]
    fn parse_structured_request_changes() {
        let json = r#"{"verdict":"request_changes","summary":"Missing error handling.","findings":[{"severity":"major","file":"src/auth.rs","line":42,"description":"No error handling for invalid tokens"}]}"#;
        let msg = parse_review_response(json, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Feedback));
        if let MessagePayload::Feedback(fb) = &msg.payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("No error handling"));
            assert_eq!(fb.location.file, std::path::PathBuf::from("src/auth.rs"));
            assert_eq!(fb.location.line, Some(42));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[test]
    fn parse_structured_blocker_severity() {
        let json = r#"{"verdict":"request_changes","summary":"Build fails.","findings":[{"severity":"blocker","description":"Code does not compile"},{"severity":"minor","description":"Missing doc comment"}]}"#;
        let msg = parse_review_response(json, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        if let MessagePayload::Feedback(fb) = &msg.payload {
            // Should use highest severity from findings
            assert_eq!(fb.severity, Severity::Blocker);
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[test]
    fn parse_legacy_text_approved() {
        let text = "APPROVED: Implementation looks correct and complete.";
        let msg = parse_review_response(text, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Status));
    }

    #[test]
    fn parse_legacy_text_issues() {
        let text = "ISSUES: [severity: major] Missing error handling for invalid tokens";
        let msg = parse_review_response(text, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Feedback));
        if let MessagePayload::Feedback(fb) = &msg.payload {
            assert_eq!(fb.severity, Severity::Major);
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[test]
    fn parse_markdown_request_changes_as_feedback() {
        let text = "## Verdict\n**Request changes**\n\n## Findings\n- `ActionState.special` is inconsistent.";
        let msg = parse_review_response(text, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Feedback));
        if let MessagePayload::Feedback(fb) = &msg.payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("Request changes"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[test]
    fn parse_not_met_text_as_feedback() {
        let text =
            "Acceptance Criteria\n1. NOT MET — shared contract diverges from the architecture.";
        let msg = parse_review_response(text, AgentId::Reviewer, TaskId::new(), "summary", "fix");
        assert!(matches!(msg.kind, MessageKind::Feedback));
        if let MessagePayload::Feedback(fb) = &msg.payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("NOT MET"));
        } else {
            panic!("expected Feedback payload");
        }
    }
}
