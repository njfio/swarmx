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
use crate::tools::{build_tester_tools, sandbox::Sandbox};
use crate::tools::runner::AgentRunner;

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
        let (description, handoff_summary, acceptance_criteria, worktree_path) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary, acceptance_criteria, worktree_path } => {
                (description.clone(), handoff_summary.clone(), acceptance_criteria.clone(), worktree_path.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "TesterAgent processing test coverage evaluation");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let system_prompt = "You are a test evaluation agent with access to tools: read_file, list_files, search_files, run_command, and activate_skill. Given a task description and implementation summary, evaluate the test coverage and quality.\n\nIMPORTANT: Use your tools to:\n1. FIRST: Run the build/typecheck command (e.g., `npm run typecheck`, `npm run build`, `cargo build`) to verify the code COMPILES. If it doesn't compile, that's a blocker.\n2. Run the test suite (e.g., `cargo test`, `npm test`) to verify tests pass\n3. Read the actual test files to verify they exist and are meaningful\n4. For web projects: if Playwright is installed (`npx playwright --version`), run `npx playwright test` to verify the app loads in a browser\n5. Use `activate_skill` with 'playwright-browser-automation' for browser testing guidance\n\nCheck for:\n1. Does the code compile without errors? (BLOCKER if not)\n2. Are there tests for the main functionality described in the task?\n3. Are edge cases covered (error handling, boundary conditions, empty inputs)?\n4. For web apps: does the app start and render without console errors?\n\nWhen you are done, respond with either:\n- 'APPROVED: [brief assessment]' if testing is adequate\n- 'ISSUES: [severity: blocker|major|minor] [description]' if there are problems\n\nSCOPE: You are reviewing ONE sub-task, not the whole project. Only evaluate what the task description asks for.

IMPORTANT: Use list_files to check if source files exist. If the workspace is COMPLETELY empty (zero files), respond with 'ISSUES: [severity: blocker] Workspace is completely empty.' But if files DO exist, proceed with your normal review of the actual code — a partial implementation is not an empty workspace.";
        let user_message = format!("Task: {}{}\n\nImplementation summary:\n{}", description, criteria_section, handoff_summary);

        let task_id_str = task_id.to_string();

        let full_response = if let Some(ref wt) = worktree_path {
            let sandbox = Arc::new(Sandbox::new(wt.clone()));
            let (tools, skills_tracker) = build_tester_tools(sandbox, self.skill_registry.clone(), None);
            let mut runner = AgentRunner::new(self.gateway.clone())
                .with_max_iterations(15);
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
                    recommendation: "Address the identified testing gaps".into(),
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
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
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
                handoff_summary: "Implemented JWT middleware with unit tests for happy path and token expiry".into(),
                acceptance_criteria: None,
                worktree_path: None,
            },
        )
    }

    #[tokio::test]
    async fn tester_approves() {
        let gateway = mock_gateway_with_response("APPROVED: Test coverage is adequate for main functionality and edge cases");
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
