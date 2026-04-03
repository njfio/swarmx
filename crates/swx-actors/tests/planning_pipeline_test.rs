//! Integration tests for the planning pipeline in the Conductor.
//!
//! Tests verify:
//! 1. Full planning pipeline flow: Spec -> Architect -> Planner -> Backend
//! 2. Planning disabled skips pipeline and routes directly
//! 3. Gate 1 failure escalates to ArbiterHold

use std::path::PathBuf;
use std::time::Duration;

use serde_json::{json, Value};
use swx_actors::actor::Actor;
use swx_actors::conductor::Conductor;
use swx_actors::mailbox;
use swx_core::agent::{AgentId, AgentState};
use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
use swx_core::config::ConductorConfig;
use swx_core::id::ProjectId;
use swx_core::message::{Handoff, Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::StoreProxy;
use tokio::sync::{broadcast, mpsc};

fn test_store() -> StoreProxy {
    StoreProxy::new_in_memory().unwrap()
}

fn mock_gateway() -> std::sync::Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = std::sync::Arc::new(
        MockProvider::new(vec![MockResponse::text("backend")]).with_cycling(true),
    );
    gw.add_provider("mock", mock);
    std::sync::Arc::new(gw)
}

/// Valid spec output that passes Gate 1.
fn valid_spec() -> String {
    "\
## Scope
Build the login feature.

## Acceptance Criteria
1. User can log in with valid credentials
2. Invalid credentials show error message

## Data Design
N/A — no new data structures required.

## API Contracts
POST /api/login { email: string, password: string } → 200 { token: string }

## Edge Cases
Empty password field.

## Non-Functional Requirements
Response under 200ms."
        .to_string()
}

/// Valid architecture output that passes Gate 2.
fn valid_architecture() -> String {
    "\
## Approach
Use a layered architecture with separation of concerns.

## Data Design
User { id: UUID, email: String, password_hash: String }

## API Contracts
POST /api/login -> { token: string }

## File Boundaries
- src/auth.rs owns authentication logic
- src/routes.rs owns HTTP handlers

## Shared Types
AuthToken defined in src/types.rs

## Risks
- [low] Minor performance overhead from middleware"
        .to_string()
}

fn valid_spec_manifest() -> Value {
    json!({
        "schema_version": 1,
        "entities": [
            {
                "name": "LoginRequest",
                "fields": [
                    { "name": "email", "required": true, "type": "string" },
                    { "name": "password", "required": true, "type": "string" }
                ]
            },
            {
                "name": "LoginResponse",
                "fields": [
                    { "name": "token", "required": true, "type": "string" }
                ]
            }
        ],
        "functions": [
            {
                "name": "login",
                "params": [
                    { "name": "request", "required": true, "type": "LoginRequest" }
                ],
                "returns": "LoginResponse"
            }
        ]
    })
}

fn valid_architecture_manifest() -> Value {
    json!({
        "schema_version": 1,
        "entities": [
            {
                "name": "LoginRequest",
                "fields": [
                    { "name": "email", "required": true, "type": "EmailAddress" },
                    { "name": "password", "required": true, "type": "SecretString" }
                ]
            },
            {
                "name": "LoginResponse",
                "fields": [
                    { "name": "token", "required": true, "type": "AuthToken" }
                ]
            }
        ],
        "functions": [
            {
                "name": "login",
                "params": [
                    { "name": "request", "required": true, "type": "LoginRequest" }
                ],
                "returns": "LoginResponse"
            }
        ]
    })
}

/// Planner output with sub-tasks.
fn valid_plan() -> String {
    "\
### 1. Implement authentication logic
Agent: backend
Files: src/auth.rs

### 2. Implement HTTP handlers
Agent: backend
Files: src/routes.rs"
        .to_string()
}

/// Invalid spec output that fails Gate 1 (missing required sections).
fn invalid_spec() -> String {
    "This is just some text without any required headers.".to_string()
}

/// A stub planning agent that returns a fixed handoff summary.
struct StubPlanningAgent {
    id: AgentId,
    summary: String,
    artifact_type: Option<&'static str>,
    deliverable_content: Option<String>,
    planning_manifest: Option<Value>,
}

#[async_trait::async_trait]
impl Actor for StubPlanningAgent {
    fn id(&self) -> AgentId {
        self.id.clone()
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let mut artifacts = Vec::new();
        if let (Some(artifact_type), Some(content)) =
            (self.artifact_type, self.deliverable_content.as_ref())
        {
            let worktree_path = match &msg.payload {
                MessagePayload::TaskAssign { worktree_path, .. } => {
                    worktree_path.clone().unwrap_or_else(|| PathBuf::from("."))
                }
                _ => PathBuf::from("."),
            };
            let relative_path =
                swx_actors::artifact_materializer::artifact_relative_path(artifact_type).unwrap();
            let full_path = worktree_path.join(&relative_path);
            if let Some(parent) = full_path.parent() {
                std::fs::create_dir_all(parent).unwrap();
            }
            std::fs::write(&full_path, content).unwrap();
            artifacts.push(Artifact {
                path: relative_path,
                action: ArtifactAction::Created,
                checksum: Sha256("abc".into()),
                description: format!("{} deliverable", artifact_type),
            });
        }

        Ok(vec![Message::new(
            self.id.clone(),
            AgentId::Conductor,
            MessageKind::Handoff,
            msg.task_ref,
            MessagePayload::Handoff(Handoff {
                summary: self.summary.clone(),
                artifacts,
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                planning_manifest: self.planning_manifest.clone(),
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

/// A stub execution agent that returns a handoff with an artifact.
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
                    description: "impl".into(),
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

/// Test 1: Full planning pipeline flow.
///
/// With planning_enabled=true and all planning agents registered:
/// TaskAssign -> Spec -> Gate1 -> Architect -> Gate2 -> Planner -> sub-tasks -> Backend
///
/// We verify Spec Handoff, Architect Handoff, Planner Handoff, and Backend Handoff
/// events appear on the event bus.
#[tokio::test]
async fn full_planning_pipeline_flow() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    // Register planning agents with their fixed responses
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: valid_spec(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_spec_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: valid_architecture(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: valid_plan(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let mut task = Task::new(
        "Build login feature".into(),
        "Build a login feature with OAuth2".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    // Forward outbox -> conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send TaskAssign to conductor
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a login feature with OAuth2".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Collect Handoff events from the event bus
    let mut spec_handoff = false;
    let mut architect_handoff = false;
    let mut planner_handoff = false;
    let mut backend_handoff = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Handoff) {
                        match msg.from {
                            AgentId::Spec => spec_handoff = true,
                            AgentId::Architect => architect_handoff = true,
                            AgentId::Planner => planner_handoff = true,
                            AgentId::Backend => backend_handoff = true,
                            _ => {}
                        }
                    }
                    // Once we've seen all four handoffs, we can stop
                    if spec_handoff && architect_handoff && planner_handoff && backend_handoff {
                        break;
                    }
                }
            }
            _ = tokio::time::sleep_until(deadline) => {
                break;
            }
        }
    }

    assert!(spec_handoff, "expected Spec handoff on event bus");
    assert!(architect_handoff, "expected Architect handoff on event bus");
    assert!(planner_handoff, "expected Planner handoff on event bus");
    assert!(backend_handoff, "expected Backend handoff on event bus");

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 1b: Compact planning handoffs still work when the full deliverables are file-backed.
#[tokio::test]
async fn file_backed_planning_handoffs_flow() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: "Spec saved to .swx/runtime-docs/spec.md".into(),
            artifact_type: Some("spec"),
            deliverable_content: Some(valid_spec()),
            planning_manifest: Some(valid_spec_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: "Architecture saved to .swx/runtime-docs/architecture.md".into(),
            artifact_type: Some("architecture"),
            deliverable_content: Some(valid_architecture()),
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: "Plan saved to .swx/runtime-docs/plan.md".into(),
            artifact_type: Some("plan"),
            deliverable_content: Some(valid_plan()),
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    let mut task = Task::new(
        "Build login feature".into(),
        "Build a login feature with OAuth2".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a login feature with OAuth2".into(),
            worktree_path: Some(tmp_repo.path().to_path_buf()),
        },
    );
    conductor_tx.send(msg).await.unwrap();

    let mut backend_handoff = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(10);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Handoff) && matches!(msg.from, AgentId::Backend) {
                        backend_handoff = true;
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
        backend_handoff,
        "expected backend handoff after file-backed planning flow"
    );
    assert!(tmp_repo.path().join(".swx/runtime-docs/spec.md").exists());
    assert!(tmp_repo
        .path()
        .join(".swx/runtime-docs/architecture.md")
        .exists());
    assert!(tmp_repo.path().join(".swx/runtime-docs/plan.md").exists());

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 2: Planning disabled skips the pipeline.
///
/// With planning_enabled=false, even with planning agents registered,
/// tasks should route directly to execution agents (Backend).
#[tokio::test]
async fn planning_disabled_skips_pipeline() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: false,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    // Register all agents (planning + execution)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: valid_spec(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_spec_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: valid_architecture(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: valid_plan(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let mut task = Task::new(
        "Build login feature".into(),
        "Build a login feature".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    // Forward outbox -> conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a login feature".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // We should see a Backend Handoff but NOT a Spec Handoff
    let mut spec_handoff = false;
    let mut backend_handoff = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Handoff) {
                        match msg.from {
                            AgentId::Spec => spec_handoff = true,
                            AgentId::Backend => backend_handoff = true,
                            _ => {}
                        }
                    }
                    if backend_handoff {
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
        backend_handoff,
        "expected Backend handoff on event bus (direct routing)"
    );
    assert!(
        !spec_handoff,
        "did NOT expect Spec handoff when planning is disabled"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 3: Sub-tasks skip the planning pipeline.
///
/// When a task has a parent_id (i.e., it was created by the Planner as a sub-task),
/// it should bypass the planning pipeline (Spec -> Architect -> Planner) and route
/// directly to an execution agent, even when planning_enabled=true.
/// This prevents the recursive explosion bug where sub-tasks re-enter planning.
#[tokio::test]
async fn sub_tasks_skip_planning_pipeline() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, mut event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    // Register all agents (planning + execution)
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: valid_spec(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_spec_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: valid_architecture(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: valid_plan(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Insert a parent task first
    let parent_task = Task::new(
        "Parent task".into(),
        "Build the login feature".into(),
        ProjectId::new(),
    );
    let parent_id = parent_task.id;
    store.insert_task(&parent_task).await.unwrap();

    // Insert a sub-task with parent_id set (simulating what the Planner creates)
    let mut sub_task = Task::new(
        "Implement auth logic".into(),
        "Implement authentication logic in src/auth.rs".into(),
        parent_task.project,
    );
    sub_task.parent_id = Some(parent_id);
    let _ = sub_task.transition(TaskState::Assigned);
    let _ = sub_task.transition(TaskState::InProgress);
    let sub_task_id = sub_task.id;
    store.insert_task(&sub_task).await.unwrap();

    // Forward outbox -> conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send TaskAssign for the sub-task
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        sub_task_id,
        MessagePayload::TaskAssign {
            description: "Implement authentication logic in src/auth.rs".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Collect events — we should see Backend handoff but NOT Spec/Architect/Planner
    let mut spec_handoff = false;
    let mut architect_handoff = false;
    let mut planner_handoff = false;
    let mut backend_handoff = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);

    loop {
        tokio::select! {
            event = event_rx.recv() => {
                if let Ok(msg) = event {
                    if matches!(msg.kind, MessageKind::Handoff) {
                        match msg.from {
                            AgentId::Spec => spec_handoff = true,
                            AgentId::Architect => architect_handoff = true,
                            AgentId::Planner => planner_handoff = true,
                            AgentId::Backend => backend_handoff = true,
                            _ => {}
                        }
                    }
                    if backend_handoff {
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
        backend_handoff,
        "expected Backend handoff — sub-task should route to execution agent"
    );
    assert!(
        !spec_handoff,
        "sub-task must NOT enter planning pipeline (Spec)"
    );
    assert!(
        !architect_handoff,
        "sub-task must NOT enter planning pipeline (Architect)"
    );
    assert!(
        !planner_handoff,
        "sub-task must NOT enter planning pipeline (Planner)"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 3b: Gate 1 failure escalates to ArbiterHold.
///
/// When the Spec agent returns an invalid spec (missing required sections),
/// the conductor should fail Gate 1 and escalate to ArbiterHold.
#[tokio::test]
async fn gate1_failure_escalates() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    // Register planning agents — Spec returns invalid output
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: invalid_spec(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: valid_architecture(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: valid_plan(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    // Insert task into store
    let mut task = Task::new(
        "Build login feature".into(),
        "Build a login feature".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    // Forward outbox -> conductor inbox
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    // Send TaskAssign
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a login feature".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    // Poll store for ArbiterHold state
    let mut reached_hold = false;
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(t.state, TaskState::ArbiterHold { .. }) {
                reached_hold = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_hold,
        "expected task to reach ArbiterHold after Gate 1 failure"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}

/// Test 3c: Missing spec manifest retries once, then escalates deterministically.
#[tokio::test]
async fn missing_spec_manifest_retries_once_then_holds() {
    let store = test_store();
    let gateway = mock_gateway();
    let config = ConductorConfig {
        planning_enabled: true,
        ..Default::default()
    };

    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
    let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

    let tmp_repo = tempfile::tempdir().unwrap();
    std::process::Command::new("git")
        .args(["init"])
        .current_dir(tmp_repo.path())
        .output()
        .unwrap();
    let mut conductor = Conductor::new(conductor_rx, event_tx, store.clone(), gateway, config);
    conductor.set_project_root(tmp_repo.path().to_path_buf());

    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Spec,
            summary: valid_spec(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Architect,
            summary: valid_architecture(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: Some(valid_architecture_manifest()),
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubPlanningAgent {
            id: AgentId::Planner,
            summary: valid_plan(),
            artifact_type: None,
            deliverable_content: None,
            planning_manifest: None,
        }),
        outbox_tx.clone(),
    ));
    conductor.register_agent(mailbox::spawn(
        Box::new(StubBackendAgent),
        outbox_tx.clone(),
    ));

    let mut task = Task::new(
        "Build login feature".into(),
        "Build a login feature".into(),
        ProjectId::new(),
    );
    let _ = task.transition(TaskState::Assigned);
    let _ = task.transition(TaskState::InProgress);
    let task_id = task.id;
    store.insert_task(&task).await.unwrap();

    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    let conductor_handle = tokio::spawn(async move {
        conductor.run().await;
    });

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: "Build a login feature".into(),
            worktree_path: None,
        },
    );
    conductor_tx.send(msg).await.unwrap();

    let mut reached_hold = false;
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while std::time::Instant::now() < deadline {
        if let Ok(t) = store.get_task(&task_id).await {
            if matches!(t.state, TaskState::ArbiterHold { .. }) {
                reached_hold = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    assert!(
        reached_hold,
        "expected task to reach ArbiterHold after spec omitted planning_manifest twice"
    );

    drop(conductor_tx);
    let _ = tokio::time::timeout(Duration::from_millis(200), conductor_handle).await;
}
