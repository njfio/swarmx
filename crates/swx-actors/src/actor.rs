use async_trait::async_trait;
use swx_core::agent::{AgentId, AgentState};
use swx_core::message::Message;
use tokio::sync::watch;

/// Core trait that all agents implement.
#[async_trait]
pub trait Actor: Send + Sync {
    /// The agent's identity.
    fn id(&self) -> AgentId;

    /// Handle an incoming message. Returns a list of outgoing messages.
    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>>;

    /// Current state.
    fn state(&self) -> AgentState;
}

/// Handle to a running actor. Used by the supervisor to communicate.
pub struct ActorHandle {
    pub id: AgentId,
    pub sender: tokio::sync::mpsc::Sender<Message>,
    pub state_rx: watch::Receiver<AgentState>,
    pub join_handle: tokio::task::JoinHandle<()>,
}

impl ActorHandle {
    /// Send a message to this actor (blocks until space is available).
    pub async fn send(&self, msg: Message) -> anyhow::Result<()> {
        self.sender
            .send(msg)
            .await
            .map_err(|_| anyhow::anyhow!("actor {} mailbox closed", self.id))?;
        Ok(())
    }

    /// Try to send a message without blocking. Returns false if mailbox is full.
    #[allow(clippy::result_large_err)]
    pub fn try_send(
        &self,
        msg: Message,
    ) -> Result<(), tokio::sync::mpsc::error::TrySendError<Message>> {
        self.sender.try_send(msg)
    }

    /// Get the actor's current state.
    pub fn state(&self) -> AgentState {
        *self.state_rx.borrow()
    }

    /// Check if the actor task is still running.
    pub fn is_alive(&self) -> bool {
        !self.join_handle.is_finished()
    }
}
