use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use tokio::sync::{mpsc, oneshot, Mutex};
use tracing::warn;

use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};

use super::Tool;

/// Registry of pending query responses, keyed by (task_id, target_agent).
/// The conductor inserts a oneshot sender when routing the response back.
pub type PendingQueries = Arc<Mutex<HashMap<(String, String), oneshot::Sender<String>>>>;

/// Tool that lets an execution agent ask a peer agent a question.
/// The query is routed through the Conductor, which forwards it to the target agent.
/// The target agent's response is routed back through the Conductor.
pub struct QueryPeerTool {
    /// The agent that owns this tool instance.
    agent_id: AgentId,
    /// The task this agent is currently working on.
    task_id: TaskId,
    /// Channel to send messages to the Conductor.
    conductor_tx: mpsc::Sender<Message>,
    /// Map of pending queries awaiting responses.
    pending: PendingQueries,
}

impl QueryPeerTool {
    pub fn new(
        agent_id: AgentId,
        task_id: TaskId,
        conductor_tx: mpsc::Sender<Message>,
        pending: PendingQueries,
    ) -> Self {
        Self {
            agent_id,
            task_id,
            conductor_tx,
            pending,
        }
    }
}

#[async_trait]
impl Tool for QueryPeerTool {
    fn name(&self) -> &str {
        "query_peer"
    }

    fn description(&self) -> &str {
        "Ask another agent a question about their work on the current task. \
         Use this to coordinate with peer agents — e.g., ask @backend what API \
         endpoints they're exposing, or ask @frontend what component interface they need. \
         The query is routed through the Conductor and the response is returned."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "target_agent": {
                    "type": "string",
                    "description": "The agent to query (e.g., 'backend', 'frontend', 'api', 'data'). Do not include the @ prefix."
                },
                "question": {
                    "type": "string",
                    "description": "The question to ask the peer agent."
                }
            },
            "required": ["target_agent", "question"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let target_str = params
            .get("target_agent")
            .and_then(|v| v.as_str())
            .ok_or("missing 'target_agent' parameter")?;
        let question = params
            .get("question")
            .and_then(|v| v.as_str())
            .ok_or("missing 'question' parameter")?;

        // Parse target agent
        let target_normalized = target_str.trim_start_matches('@').to_lowercase();
        let target = match target_normalized.as_str() {
            "frontend" => AgentId::Frontend,
            "backend" => AgentId::Backend,
            "api" => AgentId::Api,
            "data" => AgentId::Data,
            "infra" => AgentId::Infra,
            "integrator" => AgentId::Integrator,
            "refactor" => AgentId::Refactor,
            "debug" => AgentId::Debug,
            "tester" => AgentId::Tester,
            "reviewer" => AgentId::Reviewer,
            "security" => AgentId::Security,
            "perf" => AgentId::Perf,
            "docs" => AgentId::Docs,
            _ => return Err(format!("unknown agent: @{}", target_normalized)),
        };

        if target == self.agent_id {
            return Err("cannot query yourself".to_string());
        }

        // Create a oneshot channel for the response
        let (tx, rx) = oneshot::channel();

        // Register the pending query
        let key = (self.task_id.to_string(), target_normalized.clone());
        {
            let mut pending = self.pending.lock().await;
            pending.insert(key, tx);
        }

        // Send the query message to the Conductor
        let msg = Message::new(
            self.agent_id.clone(),
            target.clone(),
            MessageKind::Query,
            self.task_id,
            MessagePayload::Query {
                question: question.to_string(),
            },
        );

        self.conductor_tx
            .send(msg)
            .await
            .map_err(|e| format!("failed to send query to conductor: {}", e))?;

        // Wait for response with timeout (30 seconds)
        match tokio::time::timeout(std::time::Duration::from_secs(30), rx).await {
            Ok(Ok(answer)) => Ok(format!(
                "Response from @{}:\n\n{}",
                target_normalized, answer
            )),
            Ok(Err(_)) => {
                warn!(agent = %self.agent_id, target = %target, "query response channel dropped");
                Ok(format!(
                    "@{} did not respond (channel closed). They may be busy with another task. \
                           Continue with your best judgment based on the task description.",
                    target_normalized
                ))
            }
            Err(_) => {
                // Timeout — clean up the pending entry
                {
                    let mut pending = self.pending.lock().await;
                    pending.remove(&(self.task_id.to_string(), target_normalized.clone()));
                }
                Ok(format!(
                    "@{} did not respond within 30 seconds. They may be busy with another task. \
                           Continue with your best judgment based on the task description.",
                    target_normalized
                ))
            }
        }
    }
}
