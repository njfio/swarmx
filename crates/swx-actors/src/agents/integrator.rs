use std::sync::Arc;
use std::path::PathBuf;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::{Message, MessagePayload};
use swx_llm::gateway::LlmGateway;
use tracing::info;

use crate::actor::Actor;
use crate::agents::QueryContext;
use crate::tools::{build_execution_tools, build_execution_tools_with_queries, build_handoff};
use crate::tools::runner::AgentRunner;
use crate::tools::sandbox::Sandbox;

const SYSTEM_PROMPT: &str = "You are an integration implementation agent. You build third-party API integrations, webhooks, OAuth flows, external service clients, and SDK wrappers.

CRITICAL: You MUST use the write_file and edit_file tools to create and modify code files. Your work is measured by the file artifacts you produce — if you don't create or edit files, your task will fail. Do not just describe what you would do; actually implement it by writing files.

Workflow:
1. Read existing code with read_file/list_files/search_files to understand the codebase
2. Implement integrations by creating/editing files with write_file/edit_file
3. Run tests after making changes with run_command
4. You can use query_peer to ask other agents about their work on the same task";

pub struct IntegratorAgent {
    state: AgentState,
    runner: AgentRunner,
    query_ctx: Option<QueryContext>,
}

impl IntegratorAgent {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self {
            state: AgentState::Idle,
            runner: AgentRunner::new(gateway),
            query_ctx: None,
        }
    }

    pub fn with_query_context(mut self, ctx: QueryContext) -> Self {
        self.query_ctx = Some(ctx);
        self
    }
}

#[async_trait::async_trait]
impl Actor for IntegratorAgent {
    fn id(&self) -> AgentId { AgentId::Integrator }
    fn state(&self) -> AgentState { self.state }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;
        let task_id = msg.task_ref;
        let (description, worktree_path) = match &msg.payload {
            MessagePayload::TaskAssign { description, worktree_path } => {
                (description.clone(), worktree_path.clone())
            }
            _ => return Ok(vec![]),
        };

        info!(task = %task_id, "IntegratorAgent processing task");
        self.state = AgentState::Executing;

        let sandbox_root = worktree_path.unwrap_or_else(|| PathBuf::from("."));
        let sandbox = Arc::new(Sandbox::new(sandbox_root));
        let tools = if let Some(ref ctx) = self.query_ctx {
            build_execution_tools_with_queries(sandbox, self.id(), task_id, ctx.conductor_tx.clone(), ctx.pending_queries.clone())
        } else {
            build_execution_tools(sandbox)
        };
        let task_id_str = task_id.to_string();
        let result = self.runner.run(&self.id(), &task_id_str, SYSTEM_PROMPT, &description, &tools).await;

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
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text("I would implement the Stripe webhook handler with signature verification."),
        ]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn integrator_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = IntegratorAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Integrator, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Integrate Stripe webhook for payment events".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Integrator);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("Stripe"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
