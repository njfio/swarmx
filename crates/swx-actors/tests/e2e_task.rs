//! End-to-end test: create a task, have the BackendAgent process it via mock LLM,
//! verify the conductor receives the handoff.

use std::sync::Arc;
use std::time::Duration;

use swx_actors::agents::backend::BackendAgent;
use swx_actors::conductor::Conductor;
use swx_actors::mailbox;
use swx_core::agent::AgentId;
use swx_core::config::ConductorConfig;
use swx_core::id::ProjectId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::Task;
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::StoreProxy;
use tokio::sync::{broadcast, mpsc};

fn test_store() -> StoreProxy {
    StoreProxy::new_in_memory().unwrap()
}

#[tokio::test]
async fn task_flows_through_backend_agent() {
    // Setup mock LLM with cycling so both the router classification call
    // and the BackendAgent LLM call can each consume a response
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(
            MockProvider::new(vec![MockResponse::text(
                "Implemented the feature with proper error handling.",
            )])
            .with_cycling(true),
        ),
    );
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor and register agent, with a temp git repo as project root
    let store = test_store();
    let tmp_dir = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_dir.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway.clone(),
        ConductorConfig::default(),
    );
    conductor.set_project_root(tmp_dir.path().to_path_buf());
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

    // Create a task and insert it into the store BEFORE sending TaskAssign,
    // because handle_task_assign calls load_task to set task.agent
    let mut task = Task::new(
        "Add rate limiting".into(),
        "Add rate limiting to /api/users endpoint".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    let task_id = task.id;

    {
        store.insert_task(&task).await.unwrap();
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Add rate limiting to /api/users endpoint".into(),
            worktree_path: None,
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

#[tokio::test]
async fn task_pipeline_with_gates() {
    use std::fs;

    // Setup mock LLM: router gets a "backend" classification response, then the
    // agent makes a write_file tool call to produce an artifact (Gate 3), then finishes.
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(
            MockProvider::new(vec![
                // Router classification response
                MockResponse::text("backend"),
                // BackendAgent turn 1: calls write_file to create an artifact
                MockResponse::text("I'll implement rate limiting.").with_tool_call(
                    "write_file",
                    serde_json::json!({
                        "path": "src/rate_limit.rs",
                        "content": "// rate limiting implementation"
                    }),
                ),
                // BackendAgent turn 2: finishes after tool result
                MockResponse::text("Implemented the feature."),
            ])
            .with_cycling(true),
        ),
    );
    let gateway = Arc::new(gateway);

    // Setup store
    let store = test_store();

    // Create a temp worktree with verification config
    let worktree_dir = tempfile::tempdir().unwrap();
    let swx_dir = worktree_dir.path().join(".swx");
    fs::create_dir_all(&swx_dir).unwrap();
    fs::write(
        swx_dir.join("verification.toml"),
        "[verification]\ncommands = [\"echo ok\"]\n",
    )
    .unwrap();

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor with store
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway.clone(),
        ConductorConfig::default(),
    );

    // Create and insert task into store BEFORE conductor starts
    let mut task = Task::new(
        "Test gates".into(),
        "Test gate pipeline".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    let task_id = task.id;

    {
        store.insert_task(&task).await.unwrap();
    }

    // Register worktree path for gate checks
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    // Spawn BackendAgent
    let backend = BackendAgent::new(gateway);
    let agent_handle = mailbox::spawn(Box::new(backend), outbox_tx);
    conductor.register_agent(agent_handle);

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Backend,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Implement rate limiting".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Wait for Handoff event, then poll store for Merged state
    let mut got_handoff = false;
    let handoff_timeout = tokio::time::sleep(Duration::from_secs(5));
    tokio::pin!(handoff_timeout);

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
            _ = &mut handoff_timeout => {
                break;
            }
        }
    }

    assert!(got_handoff, "expected handoff event from BackendAgent");

    // Poll store for Merged state (conductor processes handoff asynchronously)
    let mut reached_merged = false;
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                swx_core::task::TaskState::Closed
                    | swx_core::task::TaskState::Verified
                    | swx_core::task::TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged state via gate pipeline"
    );

    // Verify gate results in store
    let gate_results = store.get_gate_results_for_task(&task_id).await.unwrap();
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && r.passed()));
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate5MergeReady && r.passed()));

    // Cleanup
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}

#[tokio::test]
async fn multi_agent_pipeline() {
    use std::fs;
    use swx_actors::agents::frontend::FrontendAgent;
    use swx_actors::agents::resolver::ResolverAgent;
    use swx_actors::agents::reviewer::ReviewerAgent;

    // Setup mock LLM with cycling.
    // Router classifies to "frontend", then FrontendAgent calls write_file to
    // produce an artifact (satisfying Gate 3), then finishes, then Reviewer approves.
    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(
            MockProvider::new(vec![
                // Router classification response
                MockResponse::text("frontend"),
                // FrontendAgent turn 1: calls write_file to create an artifact
                MockResponse::text("I'll create the login form.").with_tool_call(
                    "write_file",
                    serde_json::json!({
                        "path": "src/login.tsx",
                        "content": "// responsive login form"
                    }),
                ),
                // FrontendAgent turn 2: finishes after tool result
                MockResponse::text("Implemented responsive login form with accessibility."),
                // ReviewerAgent review response
                MockResponse::text("APPROVED: Implementation looks correct and complete."),
            ])
            .with_cycling(true),
        ),
    );
    let gateway = Arc::new(gateway);

    // Setup store
    let store = test_store();

    // Create a temp worktree with verification config
    let worktree_dir = tempfile::tempdir().unwrap();
    let swx_dir = worktree_dir.path().join(".swx");
    fs::create_dir_all(&swx_dir).unwrap();
    fs::write(
        swx_dir.join("verification.toml"),
        "[verification]\ncommands = [\"echo ok\"]\n",
    )
    .unwrap();

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    // Create conductor with config
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway.clone(),
        ConductorConfig::default(),
    );

    // Create and insert task into store
    let mut task = Task::new(
        "Build login page".into(),
        "Build a responsive login page with form validation".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    let task_id = task.id;

    {
        store.insert_task(&task).await.unwrap();
    }

    // Register worktree path for gate checks
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    // Spawn agents
    let frontend = FrontendAgent::new(gateway.clone());
    let reviewer = ReviewerAgent::new(gateway.clone());
    let resolver = ResolverAgent::new(gateway.clone());

    conductor.register_agent(mailbox::spawn(Box::new(frontend), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(reviewer), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(resolver), outbox_tx.clone()));

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox -> conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a responsive login page with form validation".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Poll store for Merged state (all steps happen asynchronously)
    let mut reached_merged = false;
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                swx_core::task::TaskState::Closed
                    | swx_core::task::TaskState::Verified
                    | swx_core::task::TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged state via multi-agent pipeline"
    );

    // Verify the task was assigned to an agent
    let final_task = store.get_task(&task_id).await.unwrap();
    assert!(
        final_task.agent.is_some(),
        "expected task to have an assigned agent"
    );

    // Verify gate results
    let gate_results = store.get_gate_results_for_task(&task_id).await.unwrap();
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && r.passed()));
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate5MergeReady && r.passed()));

    // Cleanup
    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
