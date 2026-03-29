use std::path::PathBuf;
use std::sync::Arc;

use swx_core::agent::{AgentId, AgentState};
use swx_core::config::EvolutionConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_memory::MemoryStore;

use crate::actor::Actor;

pub struct ConsolidationAgent {
    state: AgentState,
    memory: Arc<MemoryStore>,
    config: EvolutionConfig,
    export_path: PathBuf,
}

impl ConsolidationAgent {
    pub fn new(memory: Arc<MemoryStore>, config: EvolutionConfig, export_path: PathBuf) -> Self {
        Self {
            state: AgentState::Idle,
            memory,
            config,
            export_path,
        }
    }
}

#[async_trait::async_trait]
impl Actor for ConsolidationAgent {
    fn id(&self) -> AgentId {
        AgentId::MemoryConsolidator
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (_trigger, _project_id) = match msg.payload {
            MessagePayload::ConsolidateRequest {
                trigger,
                project_id,
            } => (trigger, project_id),
            _ => {
                self.state = AgentState::Idle;
                return Ok(vec![]);
            }
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, "MemoryConsolidator processing request");
        self.state = AgentState::Executing;

        // 1. Run existing consolidation (cluster → new patterns → mark episodes)
        let patterns_created = match self.memory.run_consolidation().await {
            Ok(count) => count as u32,
            Err(e) => {
                tracing::warn!(error = %e, "consolidation failed");
                0
            }
        };

        // 2. Merge similar patterns (deduplicate)
        let patterns_merged = match self.memory.merge_similar_patterns().await {
            Ok(count) => count,
            Err(e) => {
                tracing::warn!(error = %e, "pattern merge failed");
                0
            }
        };

        // 3. Archive old episodes
        let episodes_archived = match self
            .memory
            .episodic()
            .archive_old_episodes(self.config.archive_after_days)
            .await
        {
            Ok(count) => count,
            Err(e) => {
                tracing::warn!(error = %e, "episode archival failed");
                0
            }
        };

        // 4. Export patterns as markdown
        if let Err(e) = self
            .memory
            .export_patterns_markdown(&self.export_path)
            .await
        {
            tracing::warn!(error = %e, "markdown export failed");
        }

        tracing::info!(
            created = patterns_created,
            merged = patterns_merged,
            archived = episodes_archived,
            "consolidation complete"
        );

        self.state = AgentState::Idle;
        Ok(vec![complete_message(
            task_id,
            patterns_created,
            patterns_merged,
            episodes_archived,
        )])
    }
}

fn complete_message(task_id: TaskId, created: u32, merged: u32, archived: u32) -> Message {
    Message::new(
        AgentId::MemoryConsolidator,
        AgentId::Conductor,
        MessageKind::ConsolidateComplete,
        task_id,
        MessagePayload::ConsolidateComplete {
            patterns_created: created,
            patterns_merged: merged,
            episodes_archived: archived,
        },
    )
}
