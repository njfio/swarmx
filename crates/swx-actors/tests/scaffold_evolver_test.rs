use std::sync::Arc;

use swx_core::agent::AgentId;
use swx_core::config::EvolutionConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_memory::EpisodicStore;
use swx_store::db::Store;
use swx_actors::actor::Actor;
use swx_actors::evolve::ScaffoldEvolver;

type SharedStore = Arc<std::sync::Mutex<Store>>;

fn test_store() -> SharedStore {
    Arc::new(std::sync::Mutex::new(Store::open_in_memory().unwrap()))
}

fn mock_gateway_with_response(response: &str) -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(
        MockProvider::new(vec![MockResponse::text(response)]).with_cycling(true),
    );
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

fn make_scaffold_evolve_request(task_id: TaskId) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::ScaffoldEvolver,
        MessageKind::ScaffoldEvolveRequest,
        task_id,
        MessagePayload::ScaffoldEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        },
    )
}

#[tokio::test]
async fn scaffold_evolver_returns_zero_when_no_systemic_failures() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let scaffolds_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = ScaffoldEvolver::new(
        gateway,
        store,
        scaffolds_dir.path().to_path_buf(),
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_scaffold_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::ScaffoldEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 0);
        assert_eq!(*evolutions_applied, 0);
    } else {
        panic!("expected ScaffoldEvolveComplete");
    }
}

#[tokio::test]
async fn scaffold_evolver_ignores_non_scaffold_messages() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let scaffolds_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = ScaffoldEvolver::new(
        gateway,
        store,
        scaffolds_dir.path().to_path_buf(),
        config,
    )
    .unwrap();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::ScaffoldEvolver,
        MessageKind::TaskAssign,
        TaskId::new(),
        MessagePayload::TaskAssign {
            description: "unrelated".into(),
            worktree_path: None,
        },
    );

    let result = evolver.handle(msg).await.unwrap();
    assert!(result.is_empty());
}

#[tokio::test]
async fn scaffold_evolver_proposes_evolution_for_systemic_failure() {
    let store = test_store();

    // Insert 3 systemic failure episodes (no skills invoked)
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: if i < 2 { "backend".into() } else { "frontend".into() },
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "context missing".into(),
                stage: "execution".into(),
            },
            what_worked: vec![],
            what_failed: vec!["missing context".into()],
            root_cause: Some("no project context injected".into()),
            strategy_for_next: Some("add context injection".into()),
            generalizable_lesson: Some("always inject context".into()),
            tools_used: vec![],
            skills_invoked: vec![],  // NO skills = systemic failure
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    // Mock LLM returns a valid scaffold evolution response
    let llm_response = r#"```json
{
    "analysis": "agents lack project context in system prompts",
    "target_type": "prompt",
    "target_id": "prompts/system.md",
    "proposed_edit": {
        "action": "create",
        "content": "Always include project README context when starting a task."
    },
    "safety_tier": "auto_apply",
    "reason": "adds context injection instruction to prevent recurring context failures"
}
```"#;
    let gateway = mock_gateway_with_response(llm_response);

    let scaffolds_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig {
        auto_apply_enabled: true,
        ..EvolutionConfig::default()
    };

    let mut evolver = ScaffoldEvolver::new(
        gateway,
        store.clone(),
        scaffolds_dir.path().to_path_buf(),
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_scaffold_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::ScaffoldEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        // Prompt scaffolds now require ArbiterApproval, so nothing auto-applies
        assert_eq!(*evolutions_applied, 0);
    } else {
        panic!("expected ScaffoldEvolveComplete");
    }

    // Verify evolution was stored (proposed, not applied)
    let s = store.lock().unwrap();
    assert_eq!(s.count_evolutions().unwrap(), 1);
    drop(s);

    // Scaffold file should NOT be created (requires arbiter approval)
    let scaffold_file = scaffolds_dir.path().join("prompts/system.md");
    assert!(!scaffold_file.exists());
}

#[tokio::test]
async fn scaffold_evolver_stores_proposed_when_auto_apply_disabled() {
    let store = test_store();

    // Insert 3 systemic failure episodes
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "error".into(),
                stage: "execution".into(),
            },
            what_worked: vec![],
            what_failed: vec!["failed".into()],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some("lesson".into()),
            tools_used: vec![],
            skills_invoked: vec![],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    let llm_response = r#"{
        "analysis": "test",
        "target_type": "prompt",
        "target_id": "prompts/system.md",
        "proposed_edit": {
            "action": "create",
            "content": "New instruction"
        },
        "safety_tier": "auto_apply",
        "reason": "test fix"
    }"#;
    let gateway = mock_gateway_with_response(llm_response);

    let scaffolds_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig {
        auto_apply_enabled: false,
        ..EvolutionConfig::default()
    };

    let mut evolver = ScaffoldEvolver::new(
        gateway,
        store.clone(),
        scaffolds_dir.path().to_path_buf(),
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_scaffold_evolve_request(task_id)).await.unwrap();

    if let MessagePayload::ScaffoldEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        assert_eq!(*evolutions_applied, 0);  // NOT applied
    } else {
        panic!("expected ScaffoldEvolveComplete");
    }

    // Verify status is "proposed", not "applied"
    let s = store.lock().unwrap();
    let count = s.count_evolutions().unwrap();
    assert_eq!(count, 1);
    drop(s);

    // Verify scaffold file was NOT created
    let scaffold_file = scaffolds_dir.path().join("prompts/system.md");
    assert!(!scaffold_file.exists());
}
