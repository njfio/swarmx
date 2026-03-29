use std::path::PathBuf;
use std::sync::Arc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_memory::skills::SkillRegistry;
use tracing::info;

use crate::actor::Actor;
use crate::agents::QueryContext;
use crate::streaming::StreamFanOut;
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;
use crate::tools::{build_execution_tools, build_execution_tools_with_queries, build_handoff};

use super::prompts;

const DOMAIN_PROMPT: &str = "You are an internationalization agent. You set up i18n frameworks, extract hardcoded strings into translation files, create locale configurations, and handle pluralization, date formatting, and number formatting for multiple languages.

CRITICAL: You MUST use the write_file and edit_file tools to create translation files and modify code. Your work is measured by the file artifacts you produce — if you don't create or edit files, your task will fail. Do not just describe what you would do; actually implement it by writing files.";

fn system_prompt() -> String {
    format!(
        "{}\n{}\n{}\n{}\n{}",
        DOMAIN_PROMPT,
        prompts::PLANNING_DOCS_SECTION,
        prompts::SKILLS_SECTION,
        prompts::CONTRACT_COORDINATION_SECTION,
        prompts::WORKFLOW_SECTION,
    )
}

pub struct I18nAgent {
    state: AgentState,
    runner: AgentRunner,
    query_ctx: Option<QueryContext>,
    skill_registry: Option<Arc<SkillRegistry>>,
}

impl I18nAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
            query_ctx: None,
            skill_registry: None,
        }
    }

    pub fn with_query_context(mut self, ctx: QueryContext) -> Self {
        self.query_ctx = Some(ctx);
        self
    }

    pub fn with_stream_fanout(mut self, fanout: StreamFanOut) -> Self {
        self.runner.set_stream_fanout(fanout);
        self
    }

    pub fn with_skill_registry(mut self, registry: Arc<SkillRegistry>) -> Self {
        self.skill_registry = Some(registry);
        self
    }
}

#[async_trait::async_trait]
impl Actor for I18nAgent {
    fn id(&self) -> AgentId {
        AgentId::I18n
    }
    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;
        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign {
                description,
                worktree_path,
            } => (description.clone(), worktree_path.clone()),
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "I18nAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        self.runner.set_sandbox_root(sandbox_root.clone());
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let sr = self.skill_registry.clone();
        let (tools, skills_tracker) = if let Some(ref ctx) = self.query_ctx {
            build_execution_tools_with_queries(
                sandbox,
                self.id(),
                task_id,
                ctx.conductor_tx.clone(),
                ctx.pending_queries.clone(),
                sr,
                None,
            )
        } else {
            build_execution_tools(sandbox, sr, None)
        };
        let task_id_str = task_id.to_string();
        let result = self
            .runner
            .run(
                &self.id(),
                &task_id_str,
                &system_prompt(),
                &description,
                &tools,
                skills_tracker,
            )
            .await;

        self.state = AgentState::Handoff;
        let handoff = build_handoff(self.id(), task_id, result);
        self.state = AgentState::Idle;
        Ok(vec![handoff])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::TaskId;
    use swx_core::message::MessageKind;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text(
                "I would extract all hardcoded strings into en.json and set up i18next.",
            )])
            .with_cycling(true),
        );
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn i18n_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = I18nAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::I18n,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "Extract hardcoded strings and set up i18n".into(),
                worktree_path: None,
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::I18n);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("i18n") || h.summary.contains("strings"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
