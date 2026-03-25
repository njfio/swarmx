use std::sync::Arc;
use swx_memory::skills::SkillRegistry;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatMessage, Role};
use tracing::{info, warn};

use crate::actor::Actor;
use crate::streaming::StreamFanOut;
use crate::tools::{build_assurance_tools, sandbox::Sandbox};
use crate::tools::runner::AgentRunner;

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
        let (description, handoff_summary, acceptance_criteria, worktree_path) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary, acceptance_criteria, worktree_path } => {
                (description.clone(), handoff_summary.clone(), acceptance_criteria.clone(), worktree_path.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "ReviewerAgent processing review request");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec -- verify each is met):\n{}", ac))
            .unwrap_or_default();

        let system_prompt = "You are a code review agent with access to read-only tools (read_file, list_files, search_files). Given a task description, acceptance criteria, and the implementation summary, evaluate whether THIS SPECIFIC SUB-TASK is complete. You are reviewing ONE sub-task of a larger project -- only evaluate the scope described in the task description below, NOT the entire project. If the task says create shared types then check if shared types were created -- do not reject because the full game is not implemented yet.\n\nIMPORTANT: Use your tools to read the actual source code files mentioned in the implementation summary. Do NOT just review the summary text -- inspect the real code.\n\nFor each acceptance criterion, explicitly state whether it is MET or NOT MET.\n\nWhen you are done reviewing, respond with either:\n- 'APPROVED: [brief reason]' if all criteria are met and the code quality is good\n- 'ISSUES: [severity: blocker|major|minor] [description of the issue]' if there are problems\n\nIMPORTANT: Use list_files to check if source files exist. If the workspace is COMPLETELY empty (zero files), respond with 'ISSUES: [severity: blocker] Workspace is completely empty.' But if files DO exist, proceed with your normal review of the actual code -- a partial implementation is not an empty workspace.";
        let user_message = format!("Task: {}{}\n\nImplementation summary:\n{}", description, criteria_section, handoff_summary);

        let task_id_str = task_id.to_string();

        // Use AgentRunner with read-only tools if worktree is available
        let full_response = if let Some(ref wt) = worktree_path {
            info!(task = %task_id, worktree = %wt.display(), exists = wt.exists(), "ReviewerAgent using worktree");
            let sandbox = Arc::new(Sandbox::new(wt.clone()));
            let (tools, skills_tracker) = build_assurance_tools(sandbox, self.skill_registry.clone(), None);
            let mut runner = AgentRunner::new(self.gateway.clone())
                .with_max_iterations(10);
            if let Some(ref fanout) = self.stream_fanout {
                runner.set_stream_fanout(fanout.clone());
            }
            let result = runner.run(&self.id(), &task_id_str, system_prompt, &user_message, &tools, skills_tracker).await;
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

        let trimmed = full_response.trim();
        let upper = trimmed.to_uppercase();
        let response_msg = if upper.contains("ISSUES") || upper.contains("REJECTED") || upper.contains("FAIL") {
            let severity = parse_severity(trimmed);
            let issue_text = trimmed
                .strip_prefix("ISSUES:")
                .unwrap_or(trimmed)
                .trim()
                .to_string();
            Message::new(
                self.id(),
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
                    evidence: handoff_summary.clone(),
                    recommendation: "Address the identified issues".into(),
                }),
            )
        } else {
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_approved".into(),
                    detail: Some(trimmed.to_string()),
                },
            )
        };

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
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
                    ChatEvent::Done { input_tokens, output_tokens, .. } => {
                        gateway.record_usage(task_id_str, &model_name, input_tokens, output_tokens).await;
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
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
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
        let gateway = mock_gateway_with_response(
            "APPROVED: All acceptance criteria met. 1. MET 2. MET",
        );
        let mut agent = ReviewerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Reviewer,
            MessageKind::ReviewRequest, TaskId::new(),
            MessagePayload::ReviewRequest {
                description: "Add auth".into(),
                handoff_summary: "Implemented JWT".into(),
                acceptance_criteria: Some("1. MUST: validate JWT tokens\n2. MUST: return 401 for invalid tokens".into()),
                worktree_path: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }
}
