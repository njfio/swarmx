//! End-to-end test: create a task, have the BackendAgent process it via mock LLM,
//! verify the conductor receives the handoff.

use std::fs;
use std::path::PathBuf;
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

#[tokio::test]
async fn gate3_retry_recovers_with_preserved_context_end_to_end() {
    use std::sync::{Arc, Mutex};
    use swx_actors::actor::Actor;
    use swx_core::agent::AgentState;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;

    #[derive(Clone)]
    struct RetryBackend {
        seen_descriptions: Arc<Mutex<Vec<String>>>,
        attempts: Arc<Mutex<u8>>,
    }

    #[async_trait::async_trait]
    impl Actor for RetryBackend {
        fn id(&self) -> AgentId {
            AgentId::Backend
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            let MessagePayload::TaskAssign {
                description,
                worktree_path,
            } = msg.payload
            else {
                return Ok(vec![]);
            };

            self.seen_descriptions
                .lock()
                .unwrap()
                .push(description.clone());
            let mut attempts = self.attempts.lock().unwrap();
            let current_attempt = *attempts;
            *attempts += 1;
            drop(attempts);

            let (summary, artifacts) = if current_attempt == 0 {
                ("missing semicolon".to_string(), vec![])
            } else if description.contains("[Gate 3 BUILD VERIFICATION FAILED") {
                if let Some(worktree_path) = worktree_path {
                    let file_path = worktree_path.join("src/recovered.ts");
                    if let Some(parent) = file_path.parent() {
                        std::fs::create_dir_all(parent).unwrap();
                    }
                    std::fs::write(
                        &file_path,
                        "export const recovered = true;
",
                    )
                    .unwrap();
                }
                (
                    "retry recovered after gate 3 failure".to_string(),
                    vec![Artifact {
                        path: "src/recovered.ts".into(),
                        action: ArtifactAction::Created,
                        checksum: Sha256("retry-ok".into()),
                        description: "recovered implementation".into(),
                    }],
                )
            } else {
                ("retry missing preserved context".to_string(), vec![])
            };

            Ok(vec![Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary,
                    artifacts,
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(MockProvider::new(vec![MockResponse::text("ok")]).with_cycling(true)),
    );
    let gateway = Arc::new(gateway);

    let store = test_store();
    let worktree_dir = tempfile::tempdir().unwrap();
    let swx_dir = worktree_dir.path().join(".swx");
    fs::create_dir_all(&swx_dir).unwrap();
    fs::write(
        swx_dir.join("verification.toml"),
        r#"[verification]
commands = ["echo ok"]
"#,
    )
    .unwrap();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway,
        ConductorConfig::default(),
    );

    let seen_descriptions = Arc::new(Mutex::new(Vec::new()));
    let attempts = Arc::new(Mutex::new(0));
    conductor.register_agent(mailbox::spawn(
        Box::new(RetryBackend {
            seen_descriptions: seen_descriptions.clone(),
            attempts: attempts.clone(),
        }),
        outbox_tx,
    ));

    let mut task = Task::new(
        "Retry gate3".into(),
        "Recover from an initial Gate 3 failure".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    conductor_tx
        .send(Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: "Recover from an initial Gate 3 failure".into(),
                worktree_path: None,
            },
        ))
        .await
        .unwrap();

    let deadline = tokio::time::Instant::now() + Duration::from_secs(8);
    let mut reached_terminal = false;
    while tokio::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                swx_core::task::TaskState::Closed
                    | swx_core::task::TaskState::Verified
                    | swx_core::task::TaskState::Merged
            ) {
                reached_terminal = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_terminal,
        "expected retry path to recover and complete the task"
    );

    let descriptions = seen_descriptions.lock().unwrap().clone();
    assert_eq!(
        descriptions.len(),
        2,
        "expected initial dispatch plus retry dispatch"
    );
    assert!(descriptions
        .iter()
        .any(|d| d.contains("[Gate 3 BUILD VERIFICATION FAILED")));

    let gate_results = store.get_gate_results_for_task(&task_id).await.unwrap();
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && !r.passed()));
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate3Implementation && r.passed()));

    let mut saw_gate3_failed = false;
    let mut saw_amending = false;
    while let Ok(msg) = event_rx.try_recv() {
        if let MessagePayload::Status { state, .. } = msg.payload {
            if state == "gate3_failed" {
                saw_gate3_failed = true;
            }
            if state == "amending" {
                saw_amending = true;
            }
        }
    }
    assert!(
        saw_gate3_failed,
        "expected gate3_failed event during forced failure path"
    );
    assert!(
        saw_amending,
        "expected amending event during forced retry path"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}

#[tokio::test]
async fn startup_retry_resume_recovers_after_conductor_restart_end_to_end() {
    use std::sync::{Arc, Mutex};
    use swx_actors::actor::Actor;
    use swx_core::agent::AgentState;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;

    #[derive(Clone)]
    struct FailureOnlyBackend;

    #[async_trait::async_trait]
    impl Actor for FailureOnlyBackend {
        fn id(&self) -> AgentId {
            AgentId::Backend
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            let MessagePayload::TaskAssign { .. } = msg.payload else {
                return Ok(vec![]);
            };

            Ok(vec![Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary: "missing semicolon".into(),
                    artifacts: vec![],
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    #[derive(Clone)]
    struct RecoveryBackend {
        seen_descriptions: Arc<Mutex<Vec<String>>>,
    }

    #[async_trait::async_trait]
    impl Actor for RecoveryBackend {
        fn id(&self) -> AgentId {
            AgentId::Backend
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            let MessagePayload::TaskAssign {
                description,
                worktree_path,
            } = msg.payload
            else {
                return Ok(vec![]);
            };

            self.seen_descriptions
                .lock()
                .unwrap()
                .push(description.clone());

            let (summary, artifacts) = if description.contains("[Gate 3 BUILD VERIFICATION FAILED")
            {
                if let Some(worktree_path) = worktree_path {
                    let file_path = worktree_path.join("src/restarted-recovered.ts");
                    if let Some(parent) = file_path.parent() {
                        std::fs::create_dir_all(parent).unwrap();
                    }
                    std::fs::write(
                        &file_path,
                        "export const restartedRecovered = true;
",
                    )
                    .unwrap();
                }
                (
                    "retry resumed after restart".to_string(),
                    vec![Artifact {
                        path: "src/restarted-recovered.ts".into(),
                        action: ArtifactAction::Created,
                        checksum: Sha256("restart-ok".into()),
                        description: "recovered after restart".into(),
                    }],
                )
            } else {
                ("missing restart retry context".to_string(), vec![])
            };

            Ok(vec![Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary,
                    artifacts,
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(MockProvider::new(vec![MockResponse::text("ok")]).with_cycling(true)),
    );
    let gateway = Arc::new(gateway);
    let store = test_store();

    let worktree_dir = tempfile::tempdir().unwrap();
    let swx_dir = worktree_dir.path().join(".swx");
    fs::create_dir_all(&swx_dir).unwrap();
    fs::write(
        swx_dir.join("verification.toml"),
        r#"[verification]
commands = ["echo ok"]
"#,
    )
    .unwrap();

    let mut task = Task::new(
        "Restart retry".into(),
        "Resume a Gate 3 retry after conductor restart".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    // First conductor: force the initial Gate 3 failure and persist retryable state.
    let (conductor_tx1, conductor_rx1) = mpsc::channel::<Message>(64);
    let (event_tx1, _event_rx1) = broadcast::channel::<Message>(64);
    let (outbox_tx1, mut outbox_rx1) = mpsc::channel::<Message>(64);
    let mut conductor1 = Conductor::new(
        conductor_rx1,
        event_tx1,
        store.clone(),
        gateway.clone(),
        ConductorConfig::default(),
    );
    conductor1.set_worktree_path(task_id, worktree_dir.path().to_path_buf());
    conductor1.register_agent(mailbox::spawn(Box::new(FailureOnlyBackend), outbox_tx1));
    let conductor_handle1 = tokio::spawn(async move {
        conductor1.run().await;
    });
    let conductor_tx1_clone = conductor_tx1.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx1.recv().await {
            let _ = conductor_tx1_clone.send(msg).await;
        }
    });
    conductor_tx1
        .send(Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: "Resume a Gate 3 retry after conductor restart".into(),
                worktree_path: None,
            },
        ))
        .await
        .unwrap();

    let first_deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    let mut saw_retry_state = false;
    while tokio::time::Instant::now() < first_deadline {
        if let Ok(task) = store.get_task(&task_id).await {
            if task.amend_count > 0
                && matches!(
                    task.state,
                    swx_core::task::TaskState::Amending { .. }
                        | swx_core::task::TaskState::InProgress
                )
            {
                saw_retry_state = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        saw_retry_state,
        "expected first conductor to persist a retryable amend state"
    );
    drop(conductor_tx1);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle1).await;

    // Second conductor: resume the retry with preserved context and recover.
    let seen_descriptions = Arc::new(Mutex::new(Vec::new()));
    let (conductor_tx2, conductor_rx2) = mpsc::channel::<Message>(64);
    let (event_tx2, mut event_rx2) = broadcast::channel::<Message>(64);
    let (outbox_tx2, mut outbox_rx2) = mpsc::channel::<Message>(64);
    let mut conductor2 = Conductor::new(
        conductor_rx2,
        event_tx2,
        store.clone(),
        gateway,
        ConductorConfig::default(),
    );
    conductor2.set_worktree_path(task_id, worktree_dir.path().to_path_buf());
    conductor2.register_agent(mailbox::spawn(
        Box::new(RecoveryBackend {
            seen_descriptions: seen_descriptions.clone(),
        }),
        outbox_tx2,
    ));
    let conductor_handle2 = tokio::spawn(async move {
        conductor2.run().await;
    });
    let conductor_tx2_clone = conductor_tx2.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx2.recv().await {
            let _ = conductor_tx2_clone.send(msg).await;
        }
    });

    let second_deadline = tokio::time::Instant::now() + Duration::from_secs(8);
    let mut retry_advanced = false;
    while tokio::time::Instant::now() < second_deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                swx_core::task::TaskState::InReview
                    | swx_core::task::TaskState::Approved
                    | swx_core::task::TaskState::Merged
                    | swx_core::task::TaskState::Verified
                    | swx_core::task::TaskState::Closed
            ) {
                retry_advanced = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        retry_advanced,
        "expected restarted conductor to resume the retry path"
    );

    let descriptions = seen_descriptions.lock().unwrap().clone();
    assert!(descriptions
        .iter()
        .any(|d| d.contains("[Gate 3 BUILD VERIFICATION FAILED")));

    let mut saw_retry_resumed = false;
    while let Ok(msg) = event_rx2.try_recv() {
        if let MessagePayload::Status { state, .. } = msg.payload {
            if state == "retry_resumed" {
                saw_retry_resumed = true;
            }
        }
    }
    assert!(
        saw_retry_resumed,
        "expected retry_resumed event after conductor restart"
    );

    drop(conductor_tx2);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle2).await;
}

#[tokio::test]
async fn gate6_retry_recovers_after_post_merge_failure_end_to_end() {
    use std::sync::{Arc, Mutex};
    use swx_actors::actor::Actor;
    use swx_core::agent::AgentState;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;

    #[derive(Clone)]
    struct Gate6RetryBackend {
        seen_descriptions: Arc<Mutex<Vec<String>>>,
    }

    #[async_trait::async_trait]
    impl Actor for Gate6RetryBackend {
        fn id(&self) -> AgentId {
            AgentId::Backend
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            let MessagePayload::TaskAssign {
                description,
                worktree_path,
            } = msg.payload
            else {
                return Ok(vec![]);
            };

            self.seen_descriptions
                .lock()
                .unwrap()
                .push(description.clone());

            let (summary, artifacts) =
                if description.contains("[GATE 6 POST-MERGE VERIFICATION FAILED") {
                    if let Some(worktree_path) = worktree_path {
                        let marker = worktree_path.join(".swx/gate6_ok");
                        if let Some(parent) = marker.parent() {
                            std::fs::create_dir_all(parent).unwrap();
                        }
                        std::fs::write(
                            &marker, "ok
",
                        )
                        .unwrap();
                    }
                    (
                        "gate6 retry recovered".to_string(),
                        vec![Artifact {
                            path: ".swx/gate6_ok".into(),
                            action: ArtifactAction::Created,
                            checksum: Sha256("gate6-ok".into()),
                            description: "gate6 verification marker".into(),
                        }],
                    )
                } else {
                    if let Some(worktree_path) = worktree_path {
                        let file_path = worktree_path.join("src/feature.ts");
                        if let Some(parent) = file_path.parent() {
                            std::fs::create_dir_all(parent).unwrap();
                        }
                        std::fs::write(
                            &file_path,
                            "export const feature = true;
",
                        )
                        .unwrap();
                    }
                    (
                        "initial implementation complete".to_string(),
                        vec![Artifact {
                            path: "src/feature.ts".into(),
                            action: ArtifactAction::Created,
                            checksum: Sha256("feature-ok".into()),
                            description: "feature implementation".into(),
                        }],
                    )
                };

            Ok(vec![Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                msg.task_ref,
                MessagePayload::Handoff(Handoff {
                    summary,
                    artifacts,
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    struct StubMerger {
        worktree_path: PathBuf,
    }

    #[async_trait::async_trait]
    impl Actor for StubMerger {
        fn id(&self) -> AgentId {
            AgentId::Merger
        }

        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            assert!(matches!(msg.kind, MessageKind::MergeRequest));
            let swx_dir = self.worktree_path.join(".swx");
            std::fs::create_dir_all(&swx_dir).unwrap();
            std::fs::write(
                swx_dir.join("verification.toml"),
                r#"[verification]
commands = ["bash -lc 'test -f .swx/gate6_ok'"]
"#,
            )
            .unwrap();

            Ok(vec![Message::new(
                AgentId::Merger,
                AgentId::Conductor,
                MessageKind::Status,
                msg.task_ref,
                MessagePayload::Status {
                    state: "merge_complete".into(),
                    detail: Some("merge-sha".into()),
                },
            )])
        }

        fn state(&self) -> AgentState {
            AgentState::Idle
        }
    }

    let mut gateway = LlmGateway::new("mock".into(), None);
    gateway.add_provider(
        "mock",
        Arc::new(MockProvider::new(vec![MockResponse::text("ok")]).with_cycling(true)),
    );
    let gateway = Arc::new(gateway);
    let store = test_store();
    let worktree_dir = tempfile::tempdir().unwrap();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx,
        store.clone(),
        gateway,
        ConductorConfig::default(),
    );

    let seen_descriptions = Arc::new(Mutex::new(Vec::new()));
    conductor.register_agent(mailbox::spawn(
        Box::new(Gate6RetryBackend {
            seen_descriptions: seen_descriptions.clone(),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubMerger {
            worktree_path: worktree_dir.path().to_path_buf(),
        }),
        outbox_tx,
    ));

    let mut task = Task::new(
        "Gate6 retry".into(),
        "Recover from a post-merge verification failure".into(),
        ProjectId::new(),
    );
    let _ = task.transition(swx_core::task::TaskState::Assigned);
    let _ = task.transition(swx_core::task::TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();
    conductor.set_worktree_path(task_id, worktree_dir.path().to_path_buf());

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    conductor_tx
        .send(Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: "Recover from a post-merge verification failure".into(),
                worktree_path: Some(worktree_dir.path().to_path_buf()),
            },
        ))
        .await
        .unwrap();

    let deadline = tokio::time::Instant::now() + Duration::from_secs(8);
    let mut reached_terminal = false;
    while tokio::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                swx_core::task::TaskState::Closed
                    | swx_core::task::TaskState::Verified
                    | swx_core::task::TaskState::Merged
            ) {
                reached_terminal = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_terminal,
        "expected Gate 6 retry path to recover and complete the task"
    );

    let descriptions = seen_descriptions.lock().unwrap().clone();
    assert_eq!(
        descriptions.len(),
        2,
        "expected initial dispatch plus Gate 6 retry dispatch"
    );
    assert!(descriptions
        .iter()
        .any(|d| d.contains("[GATE 6 POST-MERGE VERIFICATION FAILED")));

    let gate_results = store.get_gate_results_for_task(&task_id).await.unwrap();
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate6PostMerge && !r.passed()));
    assert!(gate_results
        .iter()
        .any(|r| r.gate == swx_core::gate::GateId::Gate6PostMerge && r.passed()));

    let mut saw_gate6_failed = false;
    while let Ok(msg) = event_rx.try_recv() {
        if let MessagePayload::Status { state, .. } = msg.payload {
            if state == "gate6_failed" {
                saw_gate6_failed = true;
            }
        }
    }
    assert!(
        saw_gate6_failed,
        "expected gate6_failed event during forced Gate 6 retry path"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
}
