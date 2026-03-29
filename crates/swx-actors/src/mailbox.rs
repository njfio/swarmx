use swx_core::agent::AgentState;
use swx_core::message::Message;
use tokio::sync::{mpsc, watch};
use tracing::{error, info};

use crate::actor::{Actor, ActorHandle};

const MAILBOX_SIZE: usize = 64;

/// Spawn an actor as a tokio task with a mailbox.
/// Returns an ActorHandle for the supervisor to use.
pub fn spawn(mut actor: Box<dyn Actor>, outbox: mpsc::Sender<Message>) -> ActorHandle {
    let id = actor.id();
    let (tx, mut rx) = mpsc::channel::<Message>(MAILBOX_SIZE);
    let (state_tx, state_rx) = watch::channel(AgentState::Idle);

    let id_inner = id.clone();
    let join_handle = tokio::spawn(async move {
        let id = id_inner;
        info!(agent = %id, "actor started");

        while let Some(msg) = rx.recv().await {
            let _ = state_tx.send(AgentState::Executing);

            match actor.handle(msg).await {
                Ok(responses) => {
                    for resp in responses {
                        if let Err(e) = outbox.send(resp).await {
                            error!(agent = %id, error = %e, "failed to send response");
                        }
                    }
                    let _ = state_tx.send(actor.state());
                }
                Err(e) => {
                    error!(agent = %id, error = %e, "actor handle error");
                    let _ = state_tx.send(AgentState::Crashed);
                    break;
                }
            }
        }

        info!(agent = %id, "actor stopped");
    });

    ActorHandle {
        id,
        sender: tx,
        state_rx,
        join_handle,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actor::Actor;
    use swx_core::agent::AgentId;
    use swx_core::id::TaskId;
    use swx_core::message::{MessageKind, MessagePayload};

    /// Minimal test actor that echoes messages.
    struct EchoActor;

    #[async_trait::async_trait]
    impl Actor for EchoActor {
        fn id(&self) -> AgentId {
            AgentId::Backend
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![Message::new(
                self.id(),
                AgentId::Conductor,
                MessageKind::Status,
                msg.task_ref,
                MessagePayload::Status {
                    state: "done".into(),
                    detail: Some("echo".into()),
                },
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    #[tokio::test]
    async fn spawn_and_send_message() {
        let (outbox_tx, mut outbox_rx) = mpsc::channel(16);
        let handle = spawn(Box::new(EchoActor), outbox_tx);

        assert!(handle.is_alive());
        assert_eq!(handle.state(), AgentState::Idle);

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            TaskId::new(),
            MessagePayload::TaskAssign {
                description: "test".into(),
                worktree_path: None,
            },
        );
        handle.send(msg).await.unwrap();

        let response = outbox_rx.recv().await.unwrap();
        assert_eq!(response.from, AgentId::Backend);
        assert_eq!(response.to, AgentId::Conductor);
    }
}
