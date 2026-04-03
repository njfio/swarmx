use std::path::PathBuf;
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::CodeLocation;
use swx_core::message::{Feedback, Message, MessageKind, MessagePayload, Severity};
use swx_llm::gateway::LlmGateway;
use swx_memory::skills::SkillRegistry;
use tracing::{info, warn};

use crate::actor::Actor;
use crate::agents::reviewer::format_review_scope;
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::{build_qa_tools, sandbox::Sandbox};

fn task_requires_browser_interaction(description: &str, handoff_summary: &str) -> bool {
    let text = format!("{}\n{}", description, handoff_summary).to_ascii_lowercase();
    [
        "frontend",
        "browser",
        "web app",
        "ui",
        "page",
        "screen",
        "route",
        "component",
        "modal",
        "dialog",
        "form",
        "dashboard",
        "canvas",
        "phaser",
        "game",
        "hud",
        "menu",
        "sprite",
        "texture",
        "asset manifest",
    ]
    .iter()
    .any(|needle| text.contains(needle))
}

fn browser_interaction_note(description: &str, handoff_summary: &str) -> Option<&'static str> {
    if task_requires_browser_interaction(description, handoff_summary) {
        Some(
            "\n\nBrowser Verification Required:\n\
             This task is browser-facing. Do not stop at opening the page.\n\
             You MUST use Playwright to perform at least one meaningful user interaction against the real UI.\n\
             For normal apps, click or type through the changed surface.\n\
             For canvas/game apps, focus the canvas or visible start control, send keyboard or pointer input, wait for a visible state change, and report what changed.\n\
             A page that merely opens is not enough for approval.",
        )
    } else {
        None
    }
}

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

You have access to: run_command, write_file, activate_skill, and complete_review.
You do NOT have read_file, list_files, or search_files — you are a QA tester, not a code reader.
Use `run_command` with `ls`, `find`, `cat`, `head`, etc. to inspect files when needed.

MANDATORY FIRST STEPS for web apps:
1. Call activate_skill with 'playwright-browser-automation'
2. Start the dev server
3. Run browser tests with Playwright

## Your Process

1. FIRST: Use run_command with `ls -la` and `find . -maxdepth 2 -type f` to understand the project structure and detect the project type.

2. DETECT the project type and determine how to run it:
   - **Web app** (has package.json + index.html or src/main.ts/js):
     a. Run `npm install` if node_modules doesn't exist
     b. Run `npm run build` to verify it compiles cleanly
     c. Start the dev server on port 4444 in background: `npm run dev -- --port 4444 > /tmp/dev-server.log 2>&1 &`
     d. Wait for server: `sleep 5`
     e. Verify server responds: `curl -s -o /tmp/page.html -w '%{http_code}' http://localhost:4444`
     f. Read the response: `run_command cat /tmp/page.html` — verify it contains expected HTML, game canvas, or app content
     g. Check dev server logs for errors: `run_command cat /tmp/dev-server.log` — look for crash traces, module not found, etc.
     h. BROWSER TEST: Install and run Playwright headless browser test:
        - `npx playwright install chromium 2>&1 | tail -5` (install browser)
        - Create a smoke test file with write_file: `test-smoke.mjs` that imports playwright, navigates to the app, takes a screenshot, and checks for console errors
        - Run it: `node test-smoke.mjs`
     i. Kill the server: `kill $(lsof -t -i:4444) 2>/dev/null; kill $(lsof -t -i:3000) 2>/dev/null; true`
   - **Rust app** (has Cargo.toml):
     a. `cargo build --release`
     b. Run the binary: `./target/release/$(basename $(pwd)) --help` or a basic smoke test
     c. If it's a web server: start it, curl it, verify response
   - **Python app** (has setup.py or pyproject.toml):
     a. `pip install -e .` or `python -m build`
     b. Run the entry point: `python -m $(basename $(pwd)) --help` or similar
     c. If it's a web app: start it, curl it, verify response
   - **Go app** (has go.mod):
     a. `go build ./...`
     b. Run the binary with basic args
   - **Generic**: Read README.md for build/run instructions and follow them

3. CHECK for common issues:
   - Does the build succeed without errors?
   - Does the application start without crashing?
   - For web apps: does the page load? Is the HTML valid? Are scripts loading?
   - Check dev server logs for runtime errors (null references, missing modules, import failures)
   - Are there missing dependencies or broken imports?
   - Do configuration files reference files that exist?
   - For games: does the canvas element exist? Are assets loading?

4. BROWSER TESTING (for web apps — ALWAYS do this):
   a. Call `activate_skill` with 'playwright-browser-automation' to load browser testing guidance
   b. Write a Playwright smoke test script using `write_file`:
      ```javascript
      // test-smoke.mjs
      import { chromium } from 'playwright';
      const browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--use-gl=swiftshader'] });
      const page = await browser.newPage();
      const errors = [];
      const warnings = [];
      const allConsole = [];
      page.on('pageerror', e => errors.push('[PAGE ERROR] ' + e.message));
      page.on('console', msg => {
          const text = msg.text();
          allConsole.push('[' + msg.type() + '] ' + text);
          if (msg.type() === 'error') errors.push('[CONSOLE ERROR] ' + text);
          if (msg.type() === 'warning') warnings.push('[WARNING] ' + text);
      });
      try {
          await page.goto('http://localhost:4444', { timeout: 15000, waitUntil: 'networkidle' });
      } catch(e) {
          errors.push('[NAVIGATION] ' + e.message);
      }
      await page.waitForTimeout(5000);
      const canvas = page.locator('canvas').first();
      if (await canvas.count()) {
          await canvas.click({ position: { x: 40, y: 40 } }).catch(e => errors.push('[CANVAS CLICK] ' + e.message));
          await page.keyboard.press('ArrowRight').catch(e => warnings.push('[KEYBOARD] ' + e.message));
          await page.keyboard.press('Space').catch(e => warnings.push('[KEYBOARD] ' + e.message));
          await page.waitForTimeout(1500);
      } else {
          const primaryButton = page.getByRole('button').first();
          if (await primaryButton.count()) {
              await primaryButton.click().catch(e => errors.push('[BUTTON CLICK] ' + e.message));
              await page.waitForTimeout(1500);
          } else {
              warnings.push('[INTERACTION] No obvious button or canvas found for interaction.');
          }
      }
      const title = await page.title();
      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 500));
      await page.screenshot({ path: '/tmp/screenshot.png', fullPage: true });
      await browser.close();
      console.log('=== RESULTS ===');
      console.log('Title:', title);
      console.log('Body text:', bodyText || '(none - canvas/empty)');
      console.log('Errors:', errors.length);
      errors.forEach(e => console.log(' ', e));
      console.log('Warnings:', warnings.length);
      warnings.forEach(w => console.log(' ', w));
      console.log('All console output (' + allConsole.length + ' messages):');
      allConsole.forEach(m => console.log(' ', m));
      process.exit(errors.length > 0 ? 1 : 0);
      ```
   c. Run the test: `node test-smoke.mjs`
   d. READ THE OUTPUT CAREFULLY. ANY errors or warnings mean the app has problems.
   e. For browser-facing tasks, approval requires evidence that at least one real interaction was attempted after load.

5. CRITICAL VERDICT RULES:
   - If the Playwright test exits with code 1 (errors found): you MUST report ISSUES with severity blocker
   - If there are ANY console errors, page errors, or warnings about crashes/context lost: report as ISSUES
   - If the page loads but shows only a loading screen after 5+ seconds: report as ISSUES (app is stuck)
   - If the server fails to start or curl returns non-200: report as ISSUES with severity blocker
   - ONLY report APPROVED if: build succeeds AND server starts AND page loads AND Playwright test exits 0 AND no console errors
   - Do NOT approve an app that has console errors. Do NOT approve an app stuck on a loading screen.
   - When reporting ISSUES, include the EXACT error messages from the console output

CRITICAL: You MUST actually run the application, not just read the code. Use run_command to execute builds, start servers, and verify behavior. An app that compiles but crashes on start is NOT approved.

SCOPE: You are reviewing ONE sub-task, not the whole project. Only evaluate what the task description asks for.

IMPORTANT: Use `run_command ls -la` to check if source files exist. If the workspace is COMPLETELY empty (zero files), respond with 'ISSUES: [severity: blocker] Workspace is completely empty.' But if files DO exist, proceed with your normal review — a partial implementation is not an empty workspace."#;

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

        info!(task = %task_id, "QaAgent processing end-to-end verification");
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

        let user_message = format!(
            "Task: {}{}{}{}\n\nImplementation summary:\n{}",
            description,
            criteria_section,
            scope_section,
            browser_interaction_note(&description, &handoff_summary).unwrap_or(""),
            handoff_summary
        );

        let task_id_str = task_id.to_string();

        let full_response = if let Some(ref wt) = worktree_path {
            info!(task = %task_id, worktree = %wt.display(), "QaAgent using worktree");
            let sandbox = Arc::new(Sandbox::new(wt.clone()));
            let (tools, skills_tracker) = build_qa_tools(sandbox, self.skill_registry.clone());
            let mut runner = AgentRunner::new(self.gateway.clone()).with_max_iterations(20);
            if let Some(ref fanout) = self.stream_fanout {
                runner.set_stream_fanout(fanout.clone());
            }
            let result = runner
                .run(
                    &self.id(),
                    &task_id_str,
                    SYSTEM_PROMPT,
                    &user_message,
                    &tools,
                    skills_tracker,
                )
                .await;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn browser_interaction_detection_flags_frontend_and_game_work() {
        assert!(task_requires_browser_interaction(
            "Implement HUD and menu flow",
            "Updated Phaser canvas interaction"
        ));
        assert!(browser_interaction_note("Frontend route polish", "").is_some());
    }

    #[test]
    fn browser_interaction_detection_skips_non_ui_tasks() {
        assert!(!task_requires_browser_interaction(
            "Add database migration",
            "Updated SQL schema and repository layer"
        ));
        assert!(browser_interaction_note("Add database migration", "").is_none());
    }
}
