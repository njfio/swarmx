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

const SYSTEM_PROMPT: &str = "You are a debugging agent. You perform root cause analysis for failing tests and deployments. Read error logs, trace execution paths, identify failure points, and implement targeted fixes.

CRITICAL: You MUST use the write_file and edit_file tools to apply your fixes to code files. Your work is measured by the file artifacts you produce — if you don't create or edit files, your task will fail. Do not just describe the fix; actually implement it by editing files.

Workflow:
1. Read error logs, search for patterns with read_file/search_files, run commands to reproduce issues
2. Identify the root cause by tracing execution paths
3. Implement the fix by editing files with write_file/edit_file
4. Run tests with run_command to verify the fix
5. You can use query_peer to ask other agents about their work on the same task";

pub struct DebugAgent {
    state: AgentState,
    runner: AgentRunner,
    query_ctx: Option<QueryContext>,
}

impl DebugAgent {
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
impl Actor for DebugAgent {
    fn id(&self) -> AgentId { AgentId::Debug }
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

        info!(task = %task_id, "DebugAgent processing task");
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
            MockResponse::text("The test failure is caused by a race condition in the connection pool."),
        ]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn debug_agent_handles_task() {
        let gateway = mock_gateway();
        let mut agent = DebugAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Debug, MessageKind::TaskAssign, TaskId::new(),
            MessagePayload::TaskAssign { description: "Debug failing connection pool test".into(), worktree_path: None },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].from, AgentId::Debug);
        assert!(matches!(responses[0].kind, MessageKind::Handoff));
        if let MessagePayload::Handoff(h) = &responses[0].payload {
            assert!(h.summary.contains("race condition"));
        } else {
            panic!("expected Handoff payload");
        }
    }
}
