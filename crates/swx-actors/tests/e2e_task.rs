//! End-to-end test: create a task, have the BackendAgent process it via mock LLM,
//! verify the conductor receives the handoff.

use std::sync::Arc;
use std::time::Duration;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::id::ProjectId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};

fn test_store() -> SharedStore {
    Arc::new(tokio::sync::Mutex::new(
        swx_store::db::Store::open_in_memory().unwrap(),
    ))
}

#[tokio::test]
async fn task_flows_through_backend_agent() {
    // Setup mock LLM
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider("mock", Arc::new(MockProvider::new(vec![
        MockResponse::text("Implemented the feature with proper error handling."),
    ])));
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor and register agent
    let store = test_store();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store);
    let backend = BackendAgent::new(gateway);
    let agent_handle = mailbox::spawn(Box::new(backend), outbox_tx);
    conductor.register_agent(agent_handle);

    // Give conductor ownership to its run loop (avoids deadlock)
    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Create a task and send it via the conductor channel
    let task = Task::new(
        "Add rate limiting".into(),
        "Add rate limiting to /api/users endpoint".into(),
        ProjectId::new(),
    );
    let task_id = task.id;

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Add rate limiting to /api/users endpoint".into(),
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for events (with timeout)
    let mut got_handoff = false;
    let timeout = tokio::time::sleep(Duration::from_secs(5));
    tokio::pin!(timeout);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if msg.task_ref == task_id && matches!(msg.kind, MessageKind::Handoff) {
                        got_handoff = true;
                        break;
                    }
                }
            }
            _ = &mut timeout => {
                break;
            }
        }
    }

    assert!(got_handoff, "expected handoff event from BackendAgent");

    // Cleanup
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
