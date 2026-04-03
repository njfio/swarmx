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
use crate::tools::{build_tester_tools, sandbox::Sandbox};

/// The TesterAgent evaluates test coverage and quality for implementation handoffs.
/// Uses read-only tools plus run_command to inspect code and run tests.
pub struct TesterAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    stream_fanout: Option<StreamFanOut>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl TesterAgent {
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
impl Actor for TesterAgent {
    fn id(&self) -> AgentId {
        AgentId::Tester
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

        info!(task = %task_id, "TesterAgent processing test coverage evaluation");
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

        let system_prompt = "You are a test evaluation agent with access to tools: read_file, list_files, search_files, run_command, activate_skill, and complete_review. Given a task description and implementation summary, evaluate the test coverage and quality.

WORKFLOW:
1. Use list_files to check if source files exist. If the workspace is COMPLETELY empty, call complete_review with verdict 'request_changes' and a blocker finding.
2. Run the build/typecheck command (e.g., `cargo build`, `npm run build`) to verify the code COMPILES. If it doesn't compile, that's a blocker.
3. Run the test suite (e.g., `cargo test`, `npm test`) to verify tests pass.
4. Read the actual test files to verify they exist and are meaningful.
5. For web projects: if Playwright is installed, run `npx playwright test`.
6. Use `activate_skill` with 'playwright-browser-automation' for browser testing guidance.

Check for:
1. Does the code compile without errors? (BLOCKER if not)
2. Are there tests for the main functionality described in the task?
3. Are edge cases covered (error handling, boundary conditions, empty inputs)?
4. For web apps: does the app start and render without console errors?

Cite specific file:line references in your findings.

SCOPE: You are reviewing ONE sub-task, not the whole project. Only evaluate what the task description asks for.

When done, you MUST call the complete_review tool with your structured verdict:
- verdict: 'approved' if testing is adequate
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
                build_tester_tools(sandbox, self.skill_registry.clone(), None);
            let mut runner = AgentRunner::new(self.gateway.clone()).with_max_iterations(15);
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
            "Address the identified testing gaps",
        );

        self.state = AgentState::Idle;
        Ok(vec![response_msg])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_core::message::Severity;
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
            AgentId::Tester,
            MessageKind::ReviewRequest,
            task_id,
            MessagePayload::ReviewRequest {
                description: "Add JWT auth middleware with token validation".into(),
                handoff_summary:
                    "Implemented JWT middleware with unit tests for happy path and token expiry"
                        .into(),
                acceptance_criteria: None,
                changed_files: vec![],
                review_mode: swx_core::message::ReviewMode::SubtaskScoped,
                worktree_path: None,
            },
        )
    }

    #[tokio::test]
    async fn tester_approves() {
        let gateway = mock_gateway_with_response(
            "APPROVED: Test coverage is adequate for main functionality and edge cases",
        );
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, detail } = &responses[0].payload {
            assert_eq!(state, "review_approved");
            assert!(detail.as_deref().unwrap_or("").contains("adequate"));
        } else {
            panic!("expected Status payload");
        }
    }

    #[tokio::test]
    async fn tester_finds_issues() {
        let gateway = mock_gateway_with_response(
            "ISSUES: [severity: major] No tests for invalid token scenarios or empty input handling",
        );
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Feedback));

        if let MessagePayload::Feedback(fb) = &responses[0].payload {
            assert_eq!(fb.severity, Severity::Major);
            assert!(fb.description.contains("invalid token"));
        } else {
            panic!("expected Feedback payload");
        }
    }

    #[tokio::test]
    async fn tester_ambiguous_defaults_to_approved() {
        let gateway = mock_gateway_with_response(
            "The tests look okay but could use some more coverage maybe",
        );
        let mut agent = TesterAgent::new(gateway);

        let msg = test_request_msg(TaskId::new());
        let responses = agent.handle(msg).await.unwrap();

        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Tester);
        assert!(matches!(responses[0].kind, MessageKind::Status));

        if let MessagePayload::Status { state, .. } = &responses[0].payload {
            assert_eq!(state, "review_approved");
        } else {
            panic!("expected Status payload");
        }
    }
}
