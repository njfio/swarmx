use std::sync::Arc;
use std::path::PathBuf;
use swx_memory::skills::SkillRegistry;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use tracing::{info, warn};

use crate::actor::Actor;
use crate::streaming::StreamFanOut;
use crate::tools::{build_tester_tools, sandbox::Sandbox};
use crate::tools::runner::AgentRunner;

/// The QA Agent performs end-to-end functional verification.
/// Unlike the TesterAgent (which checks unit test coverage), the QA Agent
/// actually tries to BUILD and RUN the application, verifying it works.
/// For web apps: starts dev server, checks if pages load, verifies no console errors.
/// For CLI apps: runs the binary, checks exit codes and output.
/// For libraries: runs build + example programs.
pub struct QaAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    stream_fanout: Option<StreamFanOut>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl QaAgent {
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

const SYSTEM_PROMPT: &str = r#"You are a QA (Quality Assurance) agent. Your job is to verify that the application ACTUALLY WORKS — not just that it compiles or has tests, but that a real user could use it.

You have access to: read_file, list_files, search_files, run_command, and activate_skill.

## Your Process

1. FIRST: Use list_files to understand the project structure and detect the project type.

2. DETECT the project type and determine how to run it:
   - **Web app** (has package.json + index.html or src/main.ts/js):
     a. Run `npm install` if node_modules doesn't exist
     b. Run `npm run build` to verify it compiles
     c. Start the dev server: `timeout 10 npm run dev &` (background, with timeout)
     d. Wait 3 seconds: `sleep 3`
     e. Check if server is running: `curl -s http://localhost:5173 || curl -s http://localhost:3000`
     f. Check the HTML response for errors, check that key scripts load
     g. Kill the server: `kill %1 2>/dev/null || true`
   - **Rust app** (has Cargo.toml):
     a. `cargo build`
     b. Run the binary with `--help` or a basic smoke test
   - **Python app** (has setup.py or pyproject.toml):
     a. `pip install -e .` or `python -m build`
     b. Run the entry point with basic args
   - **Generic**: Try to build and run based on README instructions

3. CHECK for common issues:
   - Does the build succeed without errors?
   - Does the application start without crashing?
   - For web apps: does the page load? Are there JavaScript errors in the build output?
   - Are there missing dependencies or imports?
   - Do configuration files reference files that exist?

4. USE the activate_skill tool to load 'playwright-browser-automation' or 'chrome-devtools-debugging' for advanced browser testing guidance if applicable.

5. RESPOND with:
   - 'APPROVED: [summary of what was verified]' if the app builds, starts, and basic functionality works
   - 'ISSUES: [severity: blocker|major|minor] [what's broken and how to fix it]' if something doesn't work

CRITICAL: You MUST actually run the application, not just read the code. Use run_command to execute builds, start servers, and verify behavior. An app that compiles but crashes on start is NOT approved.

CRITICAL: Before reviewing, use list_files to verify implementation files exist. If the workspace is empty or the described files do not exist, you MUST respond with 'ISSUES: [severity: blocker] No implementation files found — workspace is empty.' Do NOT approve empty workspaces."#;

fn parse_qa_response(response: &str) -> Vec<Message> {
    // This function is not used directly — the handle method constructs messages
    let _ = response;
    vec![]
}

#[async_trait::async_trait]
impl Actor for QaAgent {
    fn id(&self) -> AgentId {
        AgentId::Qa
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

        info!(task = %task_id, "QaAgent processing end-to-end verification");
        self.state = AgentState::Executing;

        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let user_message = format!("Task: {}{}\n\nImplementation summary:\n{}", description, criteria_section, handoff_summary);

        let task_id_str = task_id.to_string();

        let full_response = if let Some(ref wt) = worktree_path {
            info!(task = %task_id, worktree = %wt.display(), "QaAgent using worktree");
            let sandbox = Arc::new(Sandbox::new(wt.clone()));
            let (tools, skills_tracker) = build_tester_tools(sandbox, self.skill_registry.clone());
            let mut runner = AgentRunner::new(self.gateway.clone())
                .with_max_iterations(20);
            if let Some(ref fanout) = self.stream_fanout {
                runner.set_stream_fanout(fanout.clone());
            }
            let result = runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &user_message, &tools, skills_tracker).await;
            result.summary
        } else {
            warn!(task = %task_id, "no worktree path, cannot perform QA verification");
            "ISSUES: [severity: blocker] No worktree path provided — cannot perform QA verification.".to_string()
        };

        self.state = AgentState::Handoff;

        // Parse response for APPROVED/ISSUES
        let response_upper = full_response.to_uppercase();
        let result_msg = if response_upper.contains("APPROVED") {
            Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: "review_approved".to_string(),
                    detail: Some(full_response),
                },
            )
        } else {
            // Extract severity
            let severity = if response_upper.contains("BLOCKER") {
                Severity::Blocker
            } else if response_upper.contains("MAJOR") {
                Severity::Major
            } else if response_upper.contains("MINOR") {
                Severity::Minor
            } else {
                Severity::Major
            };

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
                    description: full_response,
                    evidence: String::new(),
                    recommendation: "Fix the issues identified in the QA verification.".to_string(),
                }),
            )
        };

        self.state = AgentState::Idle;
        Ok(vec![result_msg])
    }
}
