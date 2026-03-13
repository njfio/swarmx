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

const SYSTEM_PROMPT: &str = "You are a refactoring agent. You restructure existing code to improve clarity and maintainability: extract functions, rename symbols, move code between modules, split large files, and simplify complex logic.

CRITICAL: You MUST use the write_file and edit_file tools to modify code files. Your work is measured by the file artifacts you produce — if you don't create or edit files, your task will fail. Do not just describe what you would do; actually implement it by editing files.

Workflow:
1. Read existing code with read_file/list_files/search_files to understand the codebase
2. Implement the refactoring by editing files with write_file/edit_file
3. Run tests after each change with run_command to ensure nothing breaks
4. You can use query_peer to ask other agents about their work on the same task";

pub struct RefactorAgent {
    state: AgentState,
    runner: AgentRunner,
    query_ctx: Option<QueryContext>,
}

impl RefactorAgent {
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
impl Actor for RefactorAgent {
    fn id(&self) -> AgentId { AgentId::Refactor }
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

        info!(task = %task_id, "RefactorAgent processing task");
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
            MockResponse::text("I would extract the validation logic into a separate module."),
        ]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn refactor_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = RefactorAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Refactor, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Extract validation logic into its own module".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Refactor);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("validation"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
