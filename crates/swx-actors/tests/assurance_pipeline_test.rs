//! Integration tests for the parallel assurance pipeline in the Conductor.
//!
//! Tests verify:
//! 1. Parallel assurance: all registered assurance agents must approve before merge
//! 2. Single reviewer backward compatibility: one agent works as before
//! 3. No assurance agents: review step is skipped and task goes directly to Merged

use std::sync::Arc;
use std::time::Duration;

use swx_actors::actor::Actor;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::config::ConductorConfig;
use swx_core::id::ProjectId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};

fn test_store() -> SharedStore {
    SharedStore::new_in_memory().unwrap()
}

fn mock_gateway() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(MockProvider::new(vec![MockResponse::text("backend")]).with_cycling(true));
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

/// A stub assurance agent that always returns `review_approved`.
struct StubApprovalAgent {
    id: AgentId,
}

#[async_trait::async_trait]
impl Actor for StubApprovalAgent {
    fn id(&self) -> AgentId {
        self.id.clone()
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        Ok(vec![Message::new(
            self.id.clone(),
            AgentId::Conductor,
            MessageKind::Status,
            msg.task_ref,
            MessagePayload::Status {
                state: "review_approved".into(),
                detail: Some("looks good".into()),
            },
        )])
    }

    fn state(&self) -> AgentState {
        AgentState::Idle
    }
}

/// A stub assurance agent that always returns Feedback (issues found).
struct StubFeedbackAgent {
    id: AgentId,
}

#[async_trait::async_trait]
impl Actor for StubFeedbackAgent {
    fn id(&self) -> AgentId {
        self.id.clone()
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        use swx_core::artifact::CodeLocation;
        use swx_core::message::{Feedback, Severity};

        Ok(vec![Message::new(
            self.id.clone(),
            AgentId::Conductor,
            MessageKind::Feedback,
            msg.task_ref,
            MessagePayload::Feedback(Feedback {
                severity: Severity::Major,
                location: CodeLocation {
                    file: "src/lib.rs".into(),
                    line: None,
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "test coverage gaps found".into(),
                evidence: "missing edge case tests".into(),
                recommendation: "add tests".into(),
            }),
        )])
    }

    fn state(&self) -> AgentState {
        AgentState::Idle
    }
}

/// A stub resolver that always defers.
struct StubDeferResolver;

#[async_trait::async_trait]
impl Actor for StubDeferResolver {
    fn id(&self) -> AgentId {
        AgentId::Resolver
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        Ok(vec![Message::new(
            AgentId::Resolver,
            AgentId::Conductor,
            MessageKind::Status,
            msg.task_ref,
            MessagePayload::Status {
                state: "defer".into(),
                detail: Some("deferring feedback".into()),
            },
        )])
    }

    fn state(&self) -> AgentState {
        AgentState::Idle
    }
}

/// A stub backend agent that sends a handoff with an artifact.
struct StubBackendAgent;

#[async_trait::async_trait]
impl Actor for StubBackendAgent {
    fn id(&self) -> AgentId {
        AgentId::Backend
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        Ok(vec![Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            msg.task_ref,
            MessagePayload::Handoff(Handoff {
                summary: "done".into(),
                artifacts: vec![Artifact {
                    path: "src/lib.rs".into(),
                    action: ArtifactAction::Created,
                    checksum: Sha256("abc".into()),
                    description: "implementation".into(),
                }],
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

/// Helper: build a task in InProgress state and insert into store.
async fn insert_in_progress_task(
    store: &SharedStore,
) -> (tempfile::TempDir, Task, swx_core::id::TaskId) {
    let project_dir = tempfile::tempdir().unwrap();
    let src_dir = project_dir.path().join("src");
    std::fs::create_dir_all(&src_dir).unwrap();
    std::fs::write(src_dir.join("main.rs"), "fn main() {}\n").unwrap();

    let mut task = Task::new(
        "Assurance test task".into(),
        "Implement the assurance feature".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    task.agent = Some(AgentId::Backend);
    task.project_path = Some(project_dir.path().to_path_buf());
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();
    (project_dir, task, task_id)
}

/// Helper: send a Handoff from Backend → Conductor with one artifact.
fn make_backend_handoff(task_id: swx_core::id::TaskId) -> Message {
    Message::new(
        AgentId::Backend,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: "backend work done".into(),
            artifacts: vec![Artifact {
                path: "src/main.rs".into(),
                action: ArtifactAction::Created,
                checksum: Sha256("deadbeef".into()),
                description: "main implementation".into(),
            }],
            limitations: vec![],
            next_focus: vec![],
            deviations: vec![],
            planning_manifest: None,
            verification_report: None,
            tokens_used: 0,
            tools_used: vec![],
            skills_invoked: vec![],
        }),
    )
}

/// Test 1: `parallel_assurance_all_approve`
///
/// Two assurance agents (Reviewer + Tester) both approve. Task reaches Merged.
/// We observe both review_approved Status messages on the event bus.
#[tokio::test]
async fn parallel_assurance_all_approve() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);

    // Register Backend (execution)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Register two assurance agents: Reviewer and Tester
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent {
            id: AgentId::Reviewer,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent {
            id: AgentId::Tester,
        }),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let (_project_dir, _, task_id) = insert_in_progress_task(&store).await;

    // Forward outbox -> conductor inbox (CRITICAL)
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send Handoff from Backend with an artifact
    conductor_tx
        .send(make_backend_handoff(task_id))
        .await
        .unwrap();

    // Observe event bus for both review_approved Status messages
    let mut reviewer_approved = false;
    let mut tester_approved = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Status) {
                        if let MessagePayload::Status { ref state, .. } = msg.payload {
                            if state == "review_approved" {
                                match msg.from {
                                    AgentId::Reviewer => reviewer_approved = true,
                                    AgentId::Tester => tester_approved = true,
                                    _ => {}
                                }
                            }
                        }
                    }
                    if reviewer_approved && tester_approved {
                        break;
                    }
                }
            }
            _ = tokio::time::sleep_until(deadline) => {
                break;
            }
        }
    }

    assert!(
        reviewer_approved,
        "expected Reviewer review_approved on event bus"
    );
    assert!(
        tester_approved,
        "expected Tester review_approved on event bus"
    );

    // Verify task reaches Merged state
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let mut reached_merged = false;
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                TaskState::Closed | TaskState::Verified | TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged after both assurance agents approved"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 2: `single_reviewer_backward_compatible`
///
/// Only Reviewer is registered as an assurance agent.
/// Task should still reach Merged after the single agent approves.
#[tokio::test]
async fn single_reviewer_backward_compatible() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);

    // Register Backend (execution)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Register only Reviewer as assurance agent
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent {
            id: AgentId::Reviewer,
        }),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let (_project_dir, _, task_id) = insert_in_progress_task(&store).await;

    // Forward outbox -> conductor inbox (CRITICAL)
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send Handoff from Backend with an artifact
    conductor_tx
        .send(make_backend_handoff(task_id))
        .await
        .unwrap();

    // Observe event bus for Reviewer approval
    let mut reviewer_approved = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Status) {
                        if let MessagePayload::Status { ref state, .. } = msg.payload {
                            if state == "review_approved" && msg.from == AgentId::Reviewer {
                                reviewer_approved = true;
                                break;
                            }
                        }
                    }
                }
            }
            _ = tokio::time::sleep_until(deadline) => {
                break;
            }
        }
    }

    assert!(
        reviewer_approved,
        "expected Reviewer review_approved on event bus"
    );

    // Verify task reaches Merged state
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let mut reached_merged = false;
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                TaskState::Closed | TaskState::Verified | TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged with single Reviewer"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 3: `no_assurance_agents_skips_review`
///
/// No assurance agents are registered. After Backend handoff, the conductor
/// should skip the review step and advance directly to Merged.
#[tokio::test]
async fn no_assurance_agents_skips_review() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);

    // Register ONLY Backend — no assurance agents
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let (_project_dir, _, task_id) = insert_in_progress_task(&store).await;

    // Forward outbox -> conductor inbox (CRITICAL)
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send Handoff from Backend with an artifact
    conductor_tx
        .send(make_backend_handoff(task_id))
        .await
        .unwrap();

    // Verify task reaches Merged directly (no review step)
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let mut reached_merged = false;
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                TaskState::Closed | TaskState::Verified | TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged directly when no assurance agents are registered"
    );

    // Also verify no ReviewRequest appeared on the event bus during this time
    // (drain any remaining events and check none are ReviewRequest)
    let mut found_review_request = false;
    loop {
        match event_rx.try_recv() {
            Ok(msg) => {
                if matches!(msg.kind, MessageKind::ReviewRequest) {
                    found_review_request = true;
                }
            }
            Err(_) => break,
        }
    }
    assert!(
        !found_review_request,
        "expected no ReviewRequest when no assurance agents are registered"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 4: `defer_clears_assurance_and_advances`
///
/// Two assurance agents are registered (Reviewer sends Feedback, Tester is pending).
/// Resolver responds with "defer". The Conductor should clear all pending assurance
/// state and advance Gate 5, reaching Merged despite the feedback.
#[tokio::test]
async fn defer_clears_assurance_and_advances() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig::default();

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);

    // Register Backend (execution)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Register Reviewer as a feedback agent (sends ISSUES, not approval)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubFeedbackAgent {
            id: AgentId::Reviewer,
        }),
        outbox_tx.clone(),
    ));

    // Register Tester as a normal approval agent (but defer should clear it before it matters)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubApprovalAgent {
            id: AgentId::Tester,
        }),
        outbox_tx.clone(),
    ));

    // Register Resolver that always defers
    conductor.register_agent(mailbox::spawn(
        Box::new(StubDeferResolver),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let (_project_dir, _, task_id) = insert_in_progress_task(&store).await;

    // Forward outbox -> conductor inbox (CRITICAL)
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send Handoff from Backend with an artifact
    conductor_tx
        .send(make_backend_handoff(task_id))
        .await
        .unwrap();

    // Verify task reaches Merged state (via defer path)
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let mut reached_merged = false;
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(
                t.state,
                TaskState::Closed | TaskState::Verified | TaskState::Merged
            ) {
                reached_merged = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_merged,
        "expected task to reach Merged after Resolver deferred feedback"
    );

    // Verify that a Feedback message appeared on the event bus (confirming the feedback path was exercised)
    let mut found_feedback = false;
    loop {
        match event_rx.try_recv() {
            Ok(msg) => {
                if matches!(msg.kind, MessageKind::Feedback) {
                    found_feedback = true;
                }
            }
            Err(_) => break,
        }
    }
    assert!(
        found_feedback,
        "expected Feedback message on event bus before defer"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}
