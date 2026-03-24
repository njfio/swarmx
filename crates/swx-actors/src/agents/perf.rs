use std::sync::Arc;
use swx_memory::skills::SkillRegistry;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatMessage, Role};
use tracing::{info, warn};

use crate::actor::Actor;
use crate::agents::reviewer::run_single_llm_call;
use crate::streaming::StreamFanOut;
use crate::tools::{build_assurance_tools, sandbox::Sandbox};
use crate::tools::runner::AgentRunner;

/// The PerfAgent evaluates performance concerns for implementation handoffs.
/// Uses read-only tools to inspect actual code for performance issues.
pub struct PerfAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    stream_fanout: Option<StreamFanOut>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl PerfAgent {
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
impl Actor for PerfAgent {
    fn id(&self) -> AgentId {
        AgentId::Perf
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

        info!(task = %task_id, "PerfAgent processing performance review");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let system_prompt = "You are a performance review agent with access to read-only tools (read_file, list_files, search_files). SCOPE: You are reviewing ONE sub-task of a larger project. Only check for issues in the files THIS task created. If the code compiles (build passes) and the task-specific deliverables exist, lean toward APPROVED unless you find a concrete security/performance bug in the actual code.

Given a task description and implementation summary, check for performance concerns.\n\nIMPORTANT: Use your tools to read the actual source code. Do NOT just review the summary.\n\nCheck for:\n1. N+1 query patterns or excessive database calls\n2. Unnecessary allocations or copies in hot paths\n3. Missing pagination or unbounded collection operations\n4. Blocking operations in async contexts\n5. Algorithm complexity concerns for the expected data scale\n\nWhen done, respond with either:\n- 'APPROVED: [brief assessment]' if no performance concerns found\n- 'ISSUES: [severity: blocker|major|minor] [description]' if there are problems\n\nSCOPE: You are reviewing ONE sub-task, not the whole project. Only evaluate what the task description asks for.

IMPORTANT: Use list_files to check if source files exist. If the workspace is COMPLETELY empty (zero files), respond with 'ISSUES: [severity: blocker] Workspace is completely empty.' But if files DO exist, proceed with your normal review of the actual code — a partial implementation is not an empty workspace.";
        let user_message = format!("Task: {}{}\n\nImplementation summary:\n{}", description, criteria_section, handoff_summary);

        let task_id_str = task_id.to_string();

        let full_response = if let Some(ref wt) = worktree_path {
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
                    recommendation: "Address the identified performance concerns".into(),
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

    fn test_request_msg(task_id: TaskId) -> Message {
        Message::new(
            AgentId::Conductor, AgentId::Perf,
            MessageKind::ReviewRequest, task_id,
            MessagePayload::ReviewRequest {
                description: "Implement user search with pagination and caching".into(),
                handoff_summary: "Added paginated search with Redis caching layer".into(),
                acceptance_criteria: None,
                worktree_path: None,
            },
        )
    }

    #[tokio::test]
    async fn perf_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Implementation uses proper pagination, connection pooling, and caching strategies");
        let mut agent = PerfAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }

    #[tokio::test]
    async fn perf_finds_issues() {
        let gateway = mock_gateway_with_response("ISSUES: [severity: major] N+1 query pattern detected in nested loops without pagination limits");
        let mut agent = PerfAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Feedback));
    }

    #[tokio::test]
    async fn perf_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response("The performance looks okay but might need optimization eventually");
        let mut agent = PerfAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }
}
