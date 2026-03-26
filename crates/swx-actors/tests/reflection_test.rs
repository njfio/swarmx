use std::sync::Arc;
use swx_actors::actor::Actor;
use swx_actors::evolve::ReflectionAgent;
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_memory::Outcome;
use swx_store::db::Store;

fn mock_gateway_with_reflection() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(
        MockProvider::new(vec![MockResponse::text(
            r#"{"what_worked":["clean implementation"],"what_failed":["slow tests"],"root_cause":"no caching","strategy_for_next_attempt":"add test cache","generalizable_lesson":"always cache test deps"}"#,
        )])
        .with_cycling(true),
    );
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

#[tokio::test]
async fn reflection_agent_processes_request() {
    let store = Arc::new(std::sync::Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store.clone()).unwrap();

    let task_id = TaskId::new();
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Add caching layer".into(),
            agent_id: "backend".into(),
            outcome: "pass".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["read_file".into()],
            skills_invoked: vec![],
            duration_ms: 3000,
            tokens_used: 500,
            is_retry: false,
        },
    );

    let responses = agent.handle(msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    assert!(matches!(responses[0].kind, MessageKind::ReflectionComplete));

    // Extract episode_id and verify storage
    if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
        assert!(!episode_id.is_empty());
        let ep = agent.episodic().get(episode_id).await.unwrap().unwrap();
        assert_eq!(ep.what_worked, vec!["clean implementation"]);
        assert_eq!(ep.what_failed, vec!["slow tests"]);
        assert_eq!(ep.root_cause.as_deref(), Some("no caching"));
        assert_eq!(
            ep.strategy_for_next.as_deref(),
            Some("add test cache")
        );
        assert_eq!(
            ep.generalizable_lesson.as_deref(),
            Some("always cache test deps")
        );
        assert_eq!(ep.tools_used, vec!["read_file"]);
        assert_eq!(ep.duration_ms, 3000);
        assert_eq!(ep.tokens_used, 500);
    } else {
        panic!("expected ReflectionComplete payload");
    }
}

#[tokio::test]
async fn reflection_agent_ignores_non_reflection_messages() {
    let store = Arc::new(std::sync::Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store).unwrap();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::Status,
        TaskId::new(),
        MessagePayload::Status {
            state: "test".into(),
            detail: None,
        },
    );

    let responses = agent.handle(msg).await.unwrap();
    assert!(responses.is_empty());
}

#[tokio::test]
async fn reflection_agent_handles_failure_outcome() {
    let store = Arc::new(std::sync::Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store).unwrap();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        TaskId::new(),
        MessagePayload::ReflectionRequest {
            task_description: "Deploy service".into(),
            agent_id: "infra".into(),
            outcome: "fail:timeout:gate3".into(),
            project_id: "proj-2".into(),
            tools_used: vec![],
            skills_invoked: vec!["code-change-verification".into()],
            duration_ms: 10000,
            tokens_used: 2000,
            is_retry: true,
        },
    );

    let responses = agent.handle(msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    assert!(matches!(responses[0].kind, MessageKind::ReflectionComplete));

    if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
        let ep = agent.episodic().get(episode_id).await.unwrap().unwrap();
        assert_eq!(ep.agent_id, "infra");
        assert_eq!(ep.project_id, "proj-2");
        assert_eq!(ep.skills_invoked, vec!["code-change-verification"]);
        assert_eq!(ep.duration_ms, 10000);
        assert_eq!(ep.tokens_used, 2000);
    } else {
        panic!("expected ReflectionComplete payload");
    }
}

#[tokio::test]
async fn reflection_full_lifecycle() {
    let store = Arc::new(std::sync::Mutex::new(Store::open_in_memory().unwrap()));
    let gateway = mock_gateway_with_reflection();
    let mut agent = ReflectionAgent::new(gateway, store.clone()).unwrap();

    let task_id = TaskId::new();

    // 1. Send reflection for a failed attempt (is_retry=true)
    let retry_msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Build user API".into(),
            agent_id: "backend".into(),
            outcome: "fail:gate3_failed:gate3".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["write_file".into()],
            skills_invoked: vec!["code-change-verification".into()],
            duration_ms: 10000,
            tokens_used: 2000,
            is_retry: true,
        },
    );
    let responses = agent.handle(retry_msg).await.unwrap();
    assert_eq!(responses.len(), 1);
    let retry_episode_id =
        if let MessagePayload::ReflectionComplete { ref episode_id } = responses[0].payload {
            episode_id.clone()
        } else {
            panic!("expected ReflectionComplete")
        };

    // 2. Send reflection for terminal state (is_retry=false)
    let terminal_msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task_id,
        MessagePayload::ReflectionRequest {
            task_description: "Build user API".into(),
            agent_id: "backend".into(),
            outcome: "pass".into(),
            project_id: "proj-1".into(),
            tools_used: vec!["write_file".into(), "run_command".into()],
            skills_invoked: vec![],
            duration_ms: 15000,
            tokens_used: 3000,
            is_retry: false,
        },
    );
    let responses = agent.handle(terminal_msg).await.unwrap();
    assert_eq!(responses.len(), 1);

    // 3. Verify both episodes stored
    let retry_ep = agent
        .episodic()
        .get(&retry_episode_id)
        .await
        .unwrap()
        .unwrap();
    assert!(matches!(retry_ep.outcome, Outcome::Fail { .. }));
    assert_eq!(retry_ep.tools_used, vec!["write_file"]);
    assert_eq!(
        retry_ep.skills_invoked,
        vec!["code-change-verification"]
    );

    // 4. Verify episode count
    assert_eq!(agent.episodic().count().await.unwrap(), 2);
}
