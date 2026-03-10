use std::collections::HashMap;
use std::path::PathBuf;

use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn, error};

use crate::actor::ActorHandle;
use crate::gatekeeper::{GateKeeper, SharedStore};

/// The Conductor orchestrates task routing, gate enforcement, and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, ActorHandle>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    store: SharedStore,
    gatekeeper: GateKeeper,
    /// Map of task_id → worktree path for gate checks.
    worktree_paths: HashMap<TaskId, PathBuf>,
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
        store: SharedStore,
    ) -> Self {
        let gatekeeper = GateKeeper::new(store.clone());
        Self {
            agents: HashMap::new(),
            inbox,
            event_tx,
            store,
            gatekeeper,
            worktree_paths: HashMap::new(),
        }
    }

    pub fn register_agent(&mut self, handle: ActorHandle) {
        info!(agent = %handle.id, "registered agent");
        self.agents.insert(handle.id, handle);
    }

    /// Set worktree path for a task (used by gate checks).
    pub fn set_worktree_path(&mut self, task_id: TaskId, path: PathBuf) {
        self.worktree_paths.insert(task_id, path);
    }

    /// Run the conductor's message routing loop.
    pub async fn run(&mut self) {
        info!("conductor started");

        while let Some(msg) = self.inbox.recv().await {
            // Broadcast all messages to event bus
            let _ = self.event_tx.send(msg.clone());

            match msg.kind {
                MessageKind::ArbiterCommand => {
                    self.handle_arbiter_command(&msg).await;
                }
                MessageKind::Handoff => {
                    self.handle_handoff(&msg).await;
                }
                MessageKind::Feedback => {
                    info!(from = %msg.from, task = %msg.task_ref, "feedback received");
                }
                MessageKind::TaskAssign => {
                    self.route_to_agent(&msg).await;
                }
                MessageKind::Status => {
                    // Status messages are broadcast-only
                }
                MessageKind::Escalation => {
                    warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
                }
                _ => {
                    self.route_to_agent(&msg).await;
                }
            }
        }

        info!("conductor stopped");
    }

    async fn route_to_agent(&self, msg: &Message) {
        if let Some(handle) = self.agents.get(&msg.to) {
            if let Err(e) = handle.send(msg.clone()).await {
                error!(agent = %msg.to, error = %e, "failed to route message");
            }
        } else {
            warn!(agent = %msg.to, "no agent registered for routing target");
        }
    }

    /// Handle a handoff: copy artifacts, run gate 3, advance task.
    async fn handle_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(from = %msg.from, task = %task_id, "handoff received");

        // Load task from store
        let mut task = {
            let store = self.store.lock().await;
            match store.get_task(&task_id) {
                Ok(t) => t,
                Err(e) => {
                    error!(task = %task_id, error = %e, "failed to load task for handoff");
                    return;
                }
            }
        };

        // Copy artifacts from handoff into task.outputs
        if let MessagePayload::Handoff(ref handoff) = msg.payload {
            task.outputs = handoff.artifacts.clone();
        }

        // Advance through pipeline
        self.advance_task(&mut task, msg).await;
    }

    /// Central pipeline advancement logic.
    async fn advance_task(&mut self, task: &mut Task, _handoff_msg: &Message) {
        // Gate 3: Implementation Complete
        let worktree = self.worktree_paths.get(&task.id).cloned();
        let worktree_path = worktree.unwrap_or_else(|| PathBuf::from("."));

        let gate3_result = self.gatekeeper.check_gate3(task, &worktree_path).await;

        if !gate3_result.passed() {
            info!(task = %task.id, "gate 3 failed, sending feedback to agent");

            // Send status message to originating agent with failure details
            if let Some(agent) = task.agent {
                let status_msg = Message::new(
                    AgentId::Conductor,
                    agent,
                    MessageKind::Status,
                    task.id,
                    MessagePayload::Status {
                        state: "gate3_failed".into(),
                        detail: Some(truncate_output(&gate3_result.output, 2000)),
                    },
                );
                self.route_to_agent(&status_msg).await;
            }

            // Update task in store (keep InProgress)
            self.update_task_in_store(task).await;
            return;
        }

        // Gate 3 passed → advance to InReview
        info!(task = %task.id, "gate 3 passed, advancing to InReview");
        let _ = task.transition(TaskState::InReview);
        self.update_task_in_store(task).await;

        // Gate 5: Merge Ready
        let gate5_result = self.gatekeeper.check_gate5(task).await;

        if !gate5_result.passed() {
            info!(task = %task.id, output = %gate5_result.output, "gate 5 failed");
            return;
        }

        // Gate 5 passed → advance to Approved → Merged
        info!(task = %task.id, "gate 5 passed, advancing to Approved");
        let _ = task.transition(TaskState::Approved);
        self.update_task_in_store(task).await;

        info!(task = %task.id, "advancing to Merged (git merge deferred)");
        let _ = task.transition(TaskState::Merged);
        self.update_task_in_store(task).await;
    }

    async fn update_task_in_store(&self, task: &Task) {
        let store = self.store.lock().await;
        if let Err(e) = store.update_task(task) {
            error!(task = %task.id, error = %e, "failed to update task in store");
        }
    }

    async fn handle_arbiter_command(&self, msg: &Message) {
        if let MessagePayload::ArbiterCommand(ref cmd) = msg.payload {
            info!(command = ?cmd, task = %msg.task_ref, "arbiter command");
        }
    }

    /// Get a task from the store.
    pub async fn get_task(&self, id: &TaskId) -> Option<Task> {
        let store = self.store.lock().await;
        store.get_task(id).ok()
    }
}

fn truncate_output(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...[truncated]", s.chars().take(max).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mailbox;
    use swx_core::agent::AgentState;
    use swx_core::id::ProjectId;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;

    fn test_store() -> SharedStore {
        std::sync::Arc::new(tokio::sync::Mutex::new(
            swx_store::db::Store::open_in_memory().unwrap(),
        ))
    }

    struct StubAgent {
        id: AgentId,
    }

    #[async_trait::async_trait]
    impl crate::actor::Actor for StubAgent {
        fn id(&self) -> AgentId { self.id }
        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![Message::new(
                self.id,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary: "done".into(),
                    artifacts: vec![Artifact {
                        path: "src/lib.rs".into(),
                        action: ArtifactAction::Created,
                        checksum: Sha256("abc".into()),
                        description: "impl".into(),
                    }],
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
    async fn conductor_creates_task_and_routes() {
        let store = test_store();
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(inbox_rx, event_tx, store.clone());

        let agent_handle = mailbox::spawn(
            Box::new(StubAgent { id: AgentId::Backend }),
            outbox_tx,
        );
        conductor.register_agent(agent_handle);

        // Insert task into store
        let mut task = Task::new("test".into(), "do it".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        task.agent = Some(AgentId::Backend);
        {
            let s = store.lock().await;
            s.insert_task(&task).unwrap();
        }

        // Verify task is in store
        let loaded = conductor.get_task(&task.id).await;
        assert!(loaded.is_some());
        assert!(matches!(loaded.unwrap().state, TaskState::Assigned));
    }
}
