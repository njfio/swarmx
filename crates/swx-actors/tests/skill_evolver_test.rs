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
use swx_actors::evolve::SkillEvolver;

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

fn make_evolve_request(task_id: TaskId) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SkillEvolver,
        MessageKind::SkillEvolveRequest,
        task_id,
        MessagePayload::SkillEvolveRequest {
            trigger: "periodic".into(),
            project_id: "proj-1".into(),
        },
    )
}

#[tokio::test]
async fn skill_evolver_returns_zero_when_no_failures() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let skills_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = SkillEvolver::new(
        gateway,
        store,
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 0);
        assert_eq!(*evolutions_applied, 0);
    } else {
        panic!("expected SkillEvolveComplete");
    }
}

#[tokio::test]
async fn skill_evolver_ignores_non_evolve_messages() {
    let store = test_store();
    let gateway = mock_gateway_with_response("{}");
    let skills_dir = tempfile::tempdir().unwrap();
    let config = EvolutionConfig::default();

    let mut evolver = SkillEvolver::new(
        gateway,
        store,
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::SkillEvolver,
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
async fn skill_evolver_proposes_evolution_for_failing_skill() {
    let store = test_store();

    // Insert failure episodes that reference a skill
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "type error".into(),
                stage: "compilation".into(),
            },
            what_worked: vec![],
            what_failed: vec!["build failed".into()],
            root_cause: Some("missing import".into()),
            strategy_for_next: Some("add import".into()),
            generalizable_lesson: Some("always check imports".into()),
            tools_used: vec![],
            skills_invoked: vec!["code-verify".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    // Set up a skill directory with a SKILL.md
    let skills_dir = tempfile::tempdir().unwrap();
    let skill_dir = skills_dir.path().join("code-verify");
    std::fs::create_dir_all(&skill_dir).unwrap();
    std::fs::write(
        skill_dir.join("SKILL.md"),
        "---\nname: code-change-verification\ndescription: Run lint and test\nowner: tester\n---\n\n# Steps\n- [ ] Run lint\n- [ ] Run tests",
    ).unwrap();

    // Mock LLM returns a valid evolution response
    let llm_response = r#"```json
{
    "analysis": "missing import check step",
    "proposed_edit": {
        "section": "checklist",
        "action": "insert_after",
        "target_text": "- [ ] Run lint",
        "new_text": "- [ ] Check imports"
    },
    "safety_tier": "auto_apply",
    "reason": "adds import verification step to prevent recurring failures"
}
```"#;
    let gateway = mock_gateway_with_response(llm_response);

    let config = EvolutionConfig {
        auto_apply_enabled: true,
        ..EvolutionConfig::default()
    };

    let mut evolver = SkillEvolver::new(
        gateway,
        store.clone(),
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    assert_eq!(msgs.len(), 1);
    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        assert_eq!(*evolutions_applied, 1);
    } else {
        panic!("expected SkillEvolveComplete");
    }

    // Verify evolution was stored
    let s = store.lock().unwrap();
    assert_eq!(s.count_evolutions().unwrap(), 1);
    let evos = s.recent_evolutions("code-verify", 10).unwrap();
    assert_eq!(evos.len(), 1);
    assert_eq!(evos[0].status, "applied");
    assert_eq!(evos[0].target, "code-verify");
    drop(s);

    // Verify SKILL.md was modified
    let updated = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
    assert!(updated.contains("Check imports"));
}

#[tokio::test]
async fn skill_evolver_stores_proposed_when_auto_apply_disabled() {
    let store = test_store();

    // Insert failure episodes
    let episodic = EpisodicStore::new(store.clone()).unwrap();
    for i in 0..3 {
        let ep = swx_memory::EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".into(),
            project_id: "proj-1".into(),
            outcome: swx_memory::Outcome::Fail {
                reason: "test".into(),
                stage: "test".into(),
            },
            what_worked: vec![],
            what_failed: vec!["failed".into()],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some("lesson".into()),
            tools_used: vec![],
            skills_invoked: vec!["my-skill".into()],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        episodic.record(&ep).await.unwrap();
    }

    let skills_dir = tempfile::tempdir().unwrap();
    let skill_dir = skills_dir.path().join("my-skill");
    std::fs::create_dir_all(&skill_dir).unwrap();
    std::fs::write(
        skill_dir.join("SKILL.md"),
        "---\nname: my-skill\ndescription: test\nowner: any\n---\n\n# Body\nOld text",
    ).unwrap();

    let llm_response = r#"{
        "analysis": "test",
        "proposed_edit": {
            "section": "instructions",
            "action": "replace",
            "target_text": "Old text",
            "new_text": "New text"
        },
        "safety_tier": "auto_apply",
        "reason": "test fix"
    }"#;
    let gateway = mock_gateway_with_response(llm_response);

    let config = EvolutionConfig {
        auto_apply_enabled: false,
        ..EvolutionConfig::default()
    };

    let mut evolver = SkillEvolver::new(
        gateway,
        store.clone(),
        skills_dir.path(),
        None,
        config,
    )
    .unwrap();

    let task_id = TaskId::new();
    let msgs = evolver.handle(make_evolve_request(task_id)).await.unwrap();

    if let MessagePayload::SkillEvolveComplete {
        evolutions_proposed,
        evolutions_applied,
    } = &msgs[0].payload
    {
        assert_eq!(*evolutions_proposed, 1);
        assert_eq!(*evolutions_applied, 0); // NOT applied because auto_apply disabled
    } else {
        panic!("expected SkillEvolveComplete");
    }

    // Verify status is "proposed", not "applied"
    let s = store.lock().unwrap();
    let evos = s.recent_evolutions("my-skill", 10).unwrap();
    assert_eq!(evos[0].status, "proposed");
    drop(s);

    // Verify SKILL.md was NOT modified
    let content = std::fs::read_to_string(skill_dir.join("SKILL.md")).unwrap();
    assert!(content.contains("Old text"));
    assert!(!content.contains("New text"));
}
