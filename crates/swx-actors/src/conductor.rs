use std::collections::HashMap;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn, error};

use crate::actor::ActorHandle;

/// The Conductor orchestrates task routing and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, ActorHandle>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    tasks: HashMap<TaskId, Task>,
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
    ) -> Self {
        Self {
            agents: HashMap::new(),
            inbox,
            event_tx,
            tasks: HashMap::new(),
        }
    }

    pub fn register_agent(&mut self, handle: ActorHandle) {
        info!(agent = %handle.id, "registered agent");
        self.agents.insert(handle.id, handle);
    }

    /// Run the conductor's message routing loop.
    pub async fn run(&mut self) {
        info!("conductor started");

        while let Some(msg) = self.inbox.recv().await {
            // Broadcast all messages to event bus (for CLI/dashboard)
            let _ = self.event_tx.send(msg.clone());

            match msg.kind {
                MessageKind::ArbiterCommand => {
                    self.handle_arbiter_command(msg).await;
                }
                MessageKind::Handoff => {
                    self.handle_handoff(msg).await;
                }
                MessageKind::Feedback => {
                    self.handle_feedback(msg).await;
                }
                MessageKind::TaskAssign => {
                    // Track task if not already tracked (e.g., from gRPC create_task)
                    if !self.tasks.contains_key(&msg.task_ref) {
                        let task = Task::new(
                            "task".into(),
                            match &msg.payload {
                                MessagePayload::TaskAssign { description } => description.clone(),
                                _ => String::new(),
                            },
                            swx_core::id::ProjectId::new(),
                        );
                        self.tasks.insert(msg.task_ref, task);
                    }
                    self.route_to_agent(msg).await;
                }
                MessageKind::Status => {
                    // Status messages are broadcast-only, already sent above
                }
                MessageKind::Escalation => {
                    warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
                    // In Plan 1, escalations are logged. Full handling in Plan 2.
                }
                _ => {
                    self.route_to_agent(msg).await;
                }
            }
        }

        info!("conductor stopped");
    }

    async fn route_to_agent(&self, msg: Message) {
        if let Some(handle) = self.agents.get(&msg.to) {
            if let Err(e) = handle.send(msg.clone()).await {
                error!(agent = %msg.to, error = %e, "failed to route message");
            }
        } else {
            warn!(agent = %msg.to, "no agent registered for routing target");
        }
    }

    async fn handle_handoff(&mut self, msg: Message) {
        info!(from = %msg.from, task = %msg.task_ref, "handoff received");
        // For Plan 1, a handoff from an execution agent completes the task.
        // Full pipeline routing (execution → assurance → delivery) is Plan 2.
        if let Some(task) = self.tasks.get_mut(&msg.task_ref) {
            let _ = task.transition(TaskState::InReview);
        }
    }

    async fn handle_feedback(&self, msg: Message) {
        // Route feedback to Resolver. In Plan 1, just log it.
        info!(from = %msg.from, task = %msg.task_ref, "feedback received");
    }

    async fn handle_arbiter_command(&mut self, msg: Message) {
        match &msg.payload {
            MessagePayload::ArbiterCommand(cmd) => {
                info!(command = ?cmd, task = %msg.task_ref, "arbiter command");
            }
            _ => {}
        }
    }

    /// Create a new task and route it to the specified agent.
    pub async fn create_task(&mut self, mut task: Task, target_agent: AgentId) {
        task.agent = Some(target_agent);
        let _ = task.transition(TaskState::Assigned);
        let task_id = task.id;
        self.tasks.insert(task_id, task.clone());

        let msg = Message::new(
            AgentId::Conductor,
            target_agent,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: task.description.clone(),
            },
        );
        self.route_to_agent(msg).await;
    }

    pub fn get_task(&self, id: &TaskId) -> Option<&Task> {
        self.tasks.get(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mailbox;
    use swx_core::agent::AgentState;
    use swx_core::id::ProjectId;

    struct StubAgent {
        id: AgentId,
    }

    #[async_trait::async_trait]
    impl crate::actor::Actor for StubAgent {
        fn id(&self) -> AgentId { self.id }
        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            // Immediately hand off back to conductor
            Ok(vec![Message::new(
                self.id,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(swx_core::message::Handoff {
                    summary: "done".into(),
                    artifacts: vec![],
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    verification_report: None,
                }),
            )])
        }
        fn state(&self) -> AgentState { AgentState::Idle }
    }

    #[tokio::test]
    async fn conductor_routes_task_to_agent() {
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(inbox_rx, event_tx);

        let agent_handle = mailbox::spawn(
            Box::new(StubAgent { id: AgentId::Backend }),
            outbox_tx,
        );
        conductor.register_agent(agent_handle);

        let task = Task::new("test".into(), "do it".into(), ProjectId::new());
        conductor.create_task(task.clone(), AgentId::Backend).await;

        // Verify the task was created and assigned
        let stored = conductor.get_task(&task.id).unwrap();
        assert!(matches!(stored.state, TaskState::Assigned));
        assert_eq!(stored.agent, Some(AgentId::Backend));
    }
}
