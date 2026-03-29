use std::collections::HashMap;
use std::time::Duration;

use swx_core::agent::{AgentId, AgentState};
use swx_core::message::Message;
use tokio::sync::mpsc;
use tokio::time;
use tracing::{error, info, warn};

use crate::actor::{Actor, ActorHandle};
use crate::mailbox;

/// Restart strategy for a pool of actors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestartStrategy {
    /// Restart only the crashed actor.
    RestartOne,
    /// Restart all actors in the pool (used for infrastructure).
    RestartAll,
}

/// Factory trait for recreating actors after a crash.
/// Each agent type implements this to allow the supervisor to respawn it.
pub trait ActorFactory: Send + Sync {
    fn create(&self) -> Box<dyn Actor>;
    fn agent_id(&self) -> AgentId;
}

/// Tracks restart state for a single actor.
struct ActorEntry {
    handle: ActorHandle,
    factory: Box<dyn ActorFactory>,
    restart_count: u32,
    circuit_open: bool,
}

/// Configuration for the supervisor.
#[derive(Debug, Clone)]
pub struct SupervisorConfig {
    /// Maximum restarts before circuit breaker opens.
    pub max_restarts: u32,
    /// How often to check actor health.
    pub health_check_interval: Duration,
    /// Cooldown before restarting a crashed actor.
    pub restart_delay: Duration,
}

impl Default for SupervisorConfig {
    fn default() -> Self {
        Self {
            max_restarts: 3,
            health_check_interval: Duration::from_secs(5),
            restart_delay: Duration::from_millis(500),
        }
    }
}

/// Event emitted by the supervisor when an actor state changes.
#[derive(Debug, Clone)]
pub enum SupervisorEvent {
    /// Actor was restarted after a crash.
    ActorRestarted {
        agent_id: AgentId,
        restart_count: u32,
    },
    /// Actor exceeded max restarts — circuit breaker opened.
    CircuitBreakerOpened {
        agent_id: AgentId,
        total_restarts: u32,
    },
    /// Actor health check found it running normally.
    ActorHealthy { agent_id: AgentId },
}

/// Supervisor monitors and restarts crashed actors per PRD §4.1-4.2.
///
/// Each pool of actors has a restart strategy. When an actor crashes:
/// - restart-one: only the crashed actor is restarted
/// - restart-all: all actors in the pool are restarted
///
/// After `max_restarts` consecutive crashes, the circuit breaker opens
/// and the supervisor escalates to the Conductor.
pub struct Supervisor {
    actors: HashMap<AgentId, ActorEntry>,
    outbox_tx: mpsc::Sender<Message>,
    config: SupervisorConfig,
    event_tx: Option<mpsc::Sender<SupervisorEvent>>,
}

impl Supervisor {
    pub fn new(outbox_tx: mpsc::Sender<Message>, config: SupervisorConfig) -> Self {
        Self {
            actors: HashMap::new(),
            outbox_tx,
            config,
            event_tx: None,
        }
    }

    /// Set an event channel to receive supervisor events (for testing/monitoring).
    pub fn set_event_tx(&mut self, tx: mpsc::Sender<SupervisorEvent>) {
        self.event_tx = Some(tx);
    }

    /// Register an actor with its factory for potential restarts.
    pub fn register(&mut self, factory: Box<dyn ActorFactory>) -> &ActorHandle {
        let agent_id = factory.agent_id();
        let actor = factory.create();
        let handle = mailbox::spawn(actor, self.outbox_tx.clone());
        info!(agent = %agent_id, "supervisor: actor registered");

        let key = agent_id.clone();
        self.actors.insert(
            agent_id,
            ActorEntry {
                handle,
                factory,
                restart_count: 0,
                circuit_open: false,
            },
        );
        &self.actors[&key].handle
    }

    /// Get a reference to an actor's handle for sending messages.
    pub fn get_handle(&self, agent_id: &AgentId) -> Option<&ActorHandle> {
        self.actors.get(agent_id).map(|e| &e.handle)
    }

    /// Check if an actor's circuit breaker is open.
    pub fn is_circuit_open(&self, agent_id: &AgentId) -> bool {
        self.actors
            .get(agent_id)
            .map(|e| e.circuit_open)
            .unwrap_or(false)
    }

    /// Get restart count for an actor.
    pub fn restart_count(&self, agent_id: &AgentId) -> u32 {
        self.actors
            .get(agent_id)
            .map(|e| e.restart_count)
            .unwrap_or(0)
    }

    /// List all registered agent IDs.
    pub fn agent_ids(&self) -> Vec<AgentId> {
        self.actors.keys().cloned().collect()
    }

    /// Run a single health check cycle. Returns list of agents that were restarted
    /// and list of agents whose circuit breakers opened.
    pub async fn check_health(&mut self) -> (Vec<AgentId>, Vec<AgentId>) {
        let mut restarted = Vec::new();
        let mut circuit_opened = Vec::new();

        // Collect IDs of crashed actors
        let crashed: Vec<AgentId> = self
            .actors
            .iter()
            .filter(|(_, entry)| !entry.handle.is_alive() && !entry.circuit_open)
            .map(|(id, _)| id.clone())
            .collect();

        for agent_id in crashed {
            let entry = self.actors.get_mut(&agent_id).unwrap();
            entry.restart_count += 1;

            if entry.restart_count > self.config.max_restarts {
                // Circuit breaker opens
                entry.circuit_open = true;
                error!(
                    agent = %agent_id,
                    restarts = entry.restart_count,
                    "supervisor: circuit breaker opened — max restarts exceeded"
                );
                circuit_opened.push(agent_id.clone());

                if let Some(tx) = &self.event_tx {
                    let _ = tx
                        .send(SupervisorEvent::CircuitBreakerOpened {
                            agent_id,
                            total_restarts: entry.restart_count,
                        })
                        .await;
                }
            } else {
                // Restart the actor
                warn!(
                    agent = %agent_id,
                    restart = entry.restart_count,
                    max = self.config.max_restarts,
                    "supervisor: restarting crashed actor"
                );

                // Brief delay before restart
                time::sleep(self.config.restart_delay).await;

                let new_actor = entry.factory.create();
                entry.handle = mailbox::spawn(new_actor, self.outbox_tx.clone());
                restarted.push(agent_id.clone());

                if let Some(tx) = &self.event_tx {
                    let _ = tx
                        .send(SupervisorEvent::ActorRestarted {
                            agent_id: agent_id.clone(),
                            restart_count: entry.restart_count,
                        })
                        .await;
                }

                info!(
                    agent = %agent_id,
                    restart = entry.restart_count,
                    "supervisor: actor restarted successfully"
                );
            }
        }

        (restarted, circuit_opened)
    }

    /// Run the supervisor loop. Periodically checks actor health
    /// and restarts crashed actors.
    pub async fn run(&mut self) {
        let mut interval = time::interval(self.config.health_check_interval);
        loop {
            interval.tick().await;
            let (restarted, circuit_opened) = self.check_health().await;

            if !restarted.is_empty() {
                info!(count = restarted.len(), "supervisor: restarted actors");
            }
            if !circuit_opened.is_empty() {
                error!(
                    agents = ?circuit_opened,
                    "supervisor: circuit breakers opened — escalate to conductor"
                );
            }
        }
    }

    /// Reset an actor's circuit breaker and restart count (e.g., after manual intervention).
    pub async fn reset_circuit_breaker(&mut self, agent_id: &AgentId) -> bool {
        if let Some(entry) = self.actors.get_mut(agent_id) {
            entry.circuit_open = false;
            entry.restart_count = 0;

            // If actor is dead, restart it
            if !entry.handle.is_alive() {
                let new_actor = entry.factory.create();
                entry.handle = mailbox::spawn(new_actor, self.outbox_tx.clone());
                info!(agent = %agent_id, "supervisor: circuit breaker reset, actor restarted");
            }
            true
        } else {
            false
        }
    }

    /// Get the state of all actors.
    pub fn actor_states(&self) -> Vec<(AgentId, AgentState, bool, u32)> {
        self.actors
            .iter()
            .map(|(id, entry)| {
                let state = if entry.circuit_open {
                    AgentState::Crashed
                } else if entry.handle.is_alive() {
                    entry.handle.state()
                } else {
                    AgentState::Crashed
                };
                (id.clone(), state, entry.circuit_open, entry.restart_count)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actor::Actor;
    use async_trait::async_trait;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;
    use swx_core::agent::AgentId;

    /// Actor that crashes on the first N messages.
    struct CrashingActor {
        id: AgentId,
        crash_count: Arc<AtomicU32>,
        crash_after: u32,
        msgs_handled: u32,
    }

    #[async_trait]
    impl Actor for CrashingActor {
        fn id(&self) -> AgentId {
            self.id.clone()
        }

        async fn handle(&mut self, _msg: Message) -> anyhow::Result<Vec<Message>> {
            self.msgs_handled += 1;
            if self.msgs_handled <= self.crash_after {
                self.crash_count.fetch_add(1, Ordering::SeqCst);
                anyhow::bail!("intentional crash #{}", self.msgs_handled);
            }
            Ok(vec![])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    /// Factory that creates CrashingActor instances.
    struct CrashingFactory {
        id: AgentId,
        crash_count: Arc<AtomicU32>,
        crash_after: u32,
    }

    impl ActorFactory for CrashingFactory {
        fn create(&self) -> Box<dyn Actor> {
            Box::new(CrashingActor {
                id: self.id.clone(),
                crash_count: self.crash_count.clone(),
                crash_after: self.crash_after,
                msgs_handled: 0,
            })
        }

        fn agent_id(&self) -> AgentId {
            self.id.clone()
        }
    }

    /// Simple healthy actor for testing.
    struct HealthyActor {
        id: AgentId,
    }

    #[async_trait]
    impl Actor for HealthyActor {
        fn id(&self) -> AgentId {
            self.id.clone()
        }

        async fn handle(&mut self, _msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    struct HealthyFactory {
        id: AgentId,
    }

    impl ActorFactory for HealthyFactory {
        fn create(&self) -> Box<dyn Actor> {
            Box::new(HealthyActor {
                id: self.id.clone(),
            })
        }
        fn agent_id(&self) -> AgentId {
            self.id.clone()
        }
    }

    fn test_config() -> SupervisorConfig {
        SupervisorConfig {
            max_restarts: 3,
            health_check_interval: Duration::from_millis(50),
            restart_delay: Duration::from_millis(10),
        }
    }

    #[tokio::test]
    async fn supervisor_registers_actor() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let mut sup = Supervisor::new(outbox_tx, test_config());

        sup.register(Box::new(HealthyFactory {
            id: AgentId::Backend,
        }));

        assert_eq!(sup.agent_ids().len(), 1);
        assert!(sup.get_handle(&AgentId::Backend).is_some());
        assert!(!sup.is_circuit_open(&AgentId::Backend));
    }

    #[tokio::test]
    async fn supervisor_detects_crash_and_restarts() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let (event_tx, mut event_rx) = mpsc::channel(16);
        let mut sup = Supervisor::new(outbox_tx, test_config());
        sup.set_event_tx(event_tx);

        let crash_count = Arc::new(AtomicU32::new(0));
        sup.register(Box::new(CrashingFactory {
            id: AgentId::Backend,
            crash_count: crash_count.clone(),
            crash_after: 1, // crash on first message
        }));

        // Send a message to trigger the crash
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            swx_core::message::MessageKind::TaskAssign,
            swx_core::id::TaskId::new(),
            swx_core::message::MessagePayload::TaskAssign {
                description: "crash me".into(),
                worktree_path: None,
            },
        );
        sup.get_handle(&AgentId::Backend)
            .unwrap()
            .send(msg)
            .await
            .unwrap();

        // Wait for actor to process and crash
        tokio::time::sleep(Duration::from_millis(50)).await;

        // Health check should detect crash and restart
        let (restarted, circuit_opened) = sup.check_health().await;
        assert_eq!(restarted, vec![AgentId::Backend]);
        assert!(circuit_opened.is_empty());
        assert_eq!(sup.restart_count(&AgentId::Backend), 1);

        // Verify event was emitted
        let event = event_rx.recv().await.unwrap();
        assert!(matches!(
            event,
            SupervisorEvent::ActorRestarted {
                agent_id: AgentId::Backend,
                restart_count: 1,
            }
        ));

        // Actor should be alive again
        assert!(sup.get_handle(&AgentId::Backend).unwrap().is_alive());
    }

    #[tokio::test]
    async fn supervisor_circuit_breaker_opens_after_max_restarts() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let (event_tx, mut event_rx) = mpsc::channel(16);

        let mut config = test_config();
        config.max_restarts = 2; // Lower threshold for faster test
        let mut sup = Supervisor::new(outbox_tx, config);
        sup.set_event_tx(event_tx);

        let crash_count = Arc::new(AtomicU32::new(0));
        sup.register(Box::new(CrashingFactory {
            id: AgentId::Backend,
            crash_count: crash_count.clone(),
            crash_after: 100, // always crash
        }));

        let msg = || {
            Message::new(
                AgentId::Conductor,
                AgentId::Backend,
                swx_core::message::MessageKind::TaskAssign,
                swx_core::id::TaskId::new(),
                swx_core::message::MessagePayload::TaskAssign {
                    description: "crash".into(),
                    worktree_path: None,
                },
            )
        };

        // Crash 1: send message, wait, check
        sup.get_handle(&AgentId::Backend)
            .unwrap()
            .send(msg())
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (restarted, _) = sup.check_health().await;
        assert_eq!(restarted.len(), 1);

        // Crash 2: send message, wait, check
        sup.get_handle(&AgentId::Backend)
            .unwrap()
            .send(msg())
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (restarted, _) = sup.check_health().await;
        assert_eq!(restarted.len(), 1);

        // Crash 3: should trigger circuit breaker (> max_restarts=2)
        sup.get_handle(&AgentId::Backend)
            .unwrap()
            .send(msg())
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (restarted, circuit_opened) = sup.check_health().await;
        assert!(restarted.is_empty());
        assert_eq!(circuit_opened, vec![AgentId::Backend]);
        assert!(sup.is_circuit_open(&AgentId::Backend));

        // Drain events
        let mut events = Vec::new();
        while let Ok(e) = event_rx.try_recv() {
            events.push(e);
        }
        assert!(events
            .iter()
            .any(|e| matches!(e, SupervisorEvent::CircuitBreakerOpened { .. })));
    }

    #[tokio::test]
    async fn supervisor_reset_circuit_breaker() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let mut config = test_config();
        config.max_restarts = 0; // Immediately open circuit
        let mut sup = Supervisor::new(outbox_tx, config);

        let crash_count = Arc::new(AtomicU32::new(0));
        sup.register(Box::new(CrashingFactory {
            id: AgentId::Backend,
            crash_count: crash_count.clone(),
            crash_after: 100,
        }));

        // Trigger crash → circuit opens immediately
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            swx_core::message::MessageKind::TaskAssign,
            swx_core::id::TaskId::new(),
            swx_core::message::MessagePayload::TaskAssign {
                description: "crash".into(),
                worktree_path: None,
            },
        );
        sup.get_handle(&AgentId::Backend)
            .unwrap()
            .send(msg)
            .await
            .unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        sup.check_health().await;
        assert!(sup.is_circuit_open(&AgentId::Backend));

        // Reset circuit breaker
        assert!(sup.reset_circuit_breaker(&AgentId::Backend).await);
        assert!(!sup.is_circuit_open(&AgentId::Backend));
        assert_eq!(sup.restart_count(&AgentId::Backend), 0);
        assert!(sup.get_handle(&AgentId::Backend).unwrap().is_alive());
    }

    #[tokio::test]
    async fn supervisor_healthy_actors_not_restarted() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let mut sup = Supervisor::new(outbox_tx, test_config());

        sup.register(Box::new(HealthyFactory {
            id: AgentId::Backend,
        }));
        sup.register(Box::new(HealthyFactory {
            id: AgentId::Frontend,
        }));

        // Health check should find nothing to restart
        let (restarted, circuit_opened) = sup.check_health().await;
        assert!(restarted.is_empty());
        assert!(circuit_opened.is_empty());
        assert_eq!(sup.restart_count(&AgentId::Backend), 0);
    }

    #[tokio::test]
    async fn supervisor_actor_states() {
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);
        let mut sup = Supervisor::new(outbox_tx, test_config());

        sup.register(Box::new(HealthyFactory {
            id: AgentId::Backend,
        }));
        sup.register(Box::new(HealthyFactory {
            id: AgentId::Frontend,
        }));

        let states = sup.actor_states();
        assert_eq!(states.len(), 2);
        for (_, state, circuit_open, restart_count) in &states {
            assert_eq!(*state, AgentState::Idle);
            assert!(!circuit_open);
            assert_eq!(*restart_count, 0);
        }
    }
}
