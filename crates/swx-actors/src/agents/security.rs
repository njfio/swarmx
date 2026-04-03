use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatMessage, Role};
use swx_memory::skills::SkillRegistry;
use tracing::{info, warn};

use crate::actor::Actor;
use crate::agents::reviewer::{format_review_scope, run_single_llm_call};
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::{build_assurance_tools, sandbox::Sandbox};

/// The SecurityAgent evaluates security vulnerabilities for implementation handoffs.
/// Uses read-only tools to inspect actual code for security concerns.
pub struct SecurityAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    stream_fanout: Option<StreamFanOut>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl SecurityAgent {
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

#[async_trait::async_trait]
impl Actor for SecurityAgent {
    fn id(&self) -> AgentId {
        AgentId::Security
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

        info!(task = %task_id, "SecurityAgent processing security review");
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

        let system_prompt = "You are a security review agent with access to read-only tools (read_file, list_files, search_files) and a completion tool (complete_review). SCOPE: You are reviewing ONE sub-task of a larger project. Only check for issues in the files THIS task created. If the code compiles and the task-specific deliverables exist, lean toward approved unless you find a concrete security bug in the actual code.

WORKFLOW:
1. Use list_files to check if source files exist. If the workspace is COMPLETELY empty, call complete_review with verdict 'request_changes' and a blocker finding.
2. Use read_file to READ the actual source code. Do NOT just review the summary.
3. Use search_files to look for security-sensitive patterns.
4. Cite specific file:line references in your findings.

Check for:
1. Input validation and sanitization (SQL injection, XSS, command injection)
2. Authentication and authorization issues
3. Secrets or credentials in code
4. Unsafe deserialization or file operations
5. Missing error handling that could leak information

SCOPE: You are reviewing ONE sub-task, not the whole project. Only evaluate what the task description asks for.

When done, you MUST call the complete_review tool with your structured verdict:
- verdict: 'approved' if no security concerns found
- verdict: 'request_changes' if there are problems, with findings array

IMPORTANT: Always finish by calling complete_review. Do not just respond with text.";
        let user_message = format!(
            "Task: {}{}{}\n\nImplementation summary:\n{}",
            description, criteria_section, scope_section, handoff_summary
        );

        let task_id_str = task_id.to_string();

        let full_response = if let Some(ref wt) = worktree_path {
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
            warn!(task = %task_id, "no worktree path, reviewing without code access");
            let messages = vec![
                ChatMessage::new(Role::System, system_prompt),
                ChatMessage::new(Role::User, user_message),
            ];
            run_single_llm_call(&self.gateway, &self.id(), &task_id_str, &messages).await
        };

        self.state = AgentState::Handoff;

        let response_msg = crate::agents::reviewer::parse_review_response(
            &full_response,
            self.id(),
            task_id,
            &handoff_summary,
            "Address the identified security issues",
        );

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
            AgentId::Conductor,
            AgentId::Security,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add JWT auth middleware with token validation".into(),
                handoff_summary:
                    "Implemented JWT middleware with input validation and secure error handling"
                        .into(),
                acceptance_criteria: None,
                changed_files: vec![],
                review_mode: swx_core::message::ReviewMode::SubtaskScoped,
                worktree_path: None,
            },
        )
    }

    #[tokio::test]
    async fn security_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Security controls are adequate with proper input validation and error handling");
        let mut agent = SecurityAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }

    #[tokio::test]
    async fn security_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] Missing input validation for user-supplied tokens",
        );
        let mut agent = SecurityAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));
    }

    #[tokio::test]
    async fn security_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response(
            "The security looks fine but we should probably review it more carefully",
        );
        let mut agent = SecurityAgent::new(gateway);
        let responses = agent.handle(test_request_msg(TaskId::new())).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }
}
