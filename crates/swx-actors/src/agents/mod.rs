pub mod a11y;
pub mod api;
pub mod architect;
pub mod backend;
pub mod custom;
pub mod data;
pub mod debug_agent;
pub mod docs_agent;
pub mod frontend;
pub mod i18n;
pub mod infra;
pub mod integrator;
pub mod merger;
pub mod migrate;
pub mod perf;
pub mod planner;
pub mod planning_skill;
pub mod prompts;
pub mod qa;
pub mod refactor;
pub mod resolver;
pub mod reviewer;
pub mod security;
pub mod spec;
pub mod tester;

use crate::tools::query_peer::PendingQueries;
use swx_core::message::Message;

/// Context for inter-agent query support. Passed to execution agents
/// so they can use the `query_peer` tool to communicate with peers.
#[derive(Clone)]
pub struct QueryContext {
    pub conductor_tx: tokio::sync::mpsc::Sender<Message>,
    pub pending_queries: PendingQueries,
}
