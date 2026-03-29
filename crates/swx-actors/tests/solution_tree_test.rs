use std::sync::Arc;

use swx_actors::actor::Actor;
use swx_actors::evolve::SolutionTreeAgent;
use swx_core::agent::AgentId;
use swx_core::config::TreeSearchConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use swx_store::StoreProxy;

type SharedStore = StoreProxy;

fn test_store() -> SharedStore {
    StoreProxy::new_in_memory().unwrap()
}

fn mock_gateway_with_strategies() -> Arc<LlmGateway> {
    let mut gw = LlmGateway::new("mock".into(), None);
    let mock = Arc::new(
        MockProvider::new(vec![MockResponse::text(
            r#"["Strategy A: use pattern matching", "Strategy B: use iterators"]"#,
        )])
        .with_cycling(true),
    );
    gw.add_provider("mock", mock);
    Arc::new(gw)
}

fn tree_search_request(task_id: TaskId) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::TreeSearchRequest,
        task_id,
        MessagePayload::TreeSearchRequest {
            task_description: "implement sorting algorithm".into(),
            trigger: "gate3_exhausted".into(),
            project_id: "proj-1".into(),
        },
    )
}

fn branch_complete(task_id: TaskId, node_id: &str, passed: bool, score: f64) -> Message {
    Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::BranchComplete,
        task_id,
        MessagePayload::BranchComplete {
            node_id: node_id.to_string(),
            passed,
            score,
            summary: "test summary".into(),
        },
    )
}

#[tokio::test]
async fn solution_tree_ignores_non_tree_messages() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig::default();
    let repo = tempfile::tempdir().unwrap();

    let mut agent = SolutionTreeAgent::new(gateway, store, config, repo.path().to_path_buf());

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::SolutionTree,
        MessageKind::TaskAssign,
        TaskId::new(),
        MessagePayload::TaskAssign {
            description: "unrelated".into(),
            worktree_path: None,
        },
    );

    let result = agent.handle(msg).await.unwrap();
    assert!(result.is_empty());
}

// NOTE: The remaining 3 tests require a real git repo for worktree operations.
// They initialize a git repo in a tempdir first.

async fn init_git_repo(dir: &std::path::Path) {
    tokio::process::Command::new("git")
        .args(["init", "--initial-branch=main"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
    tokio::process::Command::new("git")
        .args(["config", "user.email", "test@test.com"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
    tokio::process::Command::new("git")
        .args(["config", "user.name", "Test"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
    tokio::process::Command::new("git")
        .args(["commit", "--allow-empty", "-m", "init"])
        .current_dir(dir)
        .output()
        .await
        .unwrap();
}

/// Retrieve node IDs sorted by branch_index using the store's public API.
async fn sorted_node_ids(store: &SharedStore, node_ids: &[String]) -> Vec<String> {
    let mut nodes_with_index: Vec<(String, u32)> = Vec::new();
    for id in node_ids {
        if let Ok(Some(node)) = store.get_tree_node(id).await {
            nodes_with_index.push((node.id, node.branch_index));
        }
    }
    nodes_with_index.sort_by_key(|(_, idx)| *idx);
    nodes_with_index.into_iter().map(|(id, _)| id).collect()
}

#[tokio::test]
async fn solution_tree_generates_branches() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent =
        SolutionTreeAgent::new(gateway, store.clone(), config, repo.path().to_path_buf());

    let task_id = TaskId::new();
    let msgs = agent.handle(tree_search_request(task_id)).await.unwrap();

    // Should dispatch 2 TaskAssign messages (one per strategy)
    assert_eq!(msgs.len(), 2, "should dispatch 2 branch tasks");
    for m in &msgs {
        assert_eq!(m.kind, MessageKind::TaskAssign);
        if let MessagePayload::TaskAssign {
            ref description,
            ref worktree_path,
        } = m.payload
        {
            assert!(description.contains("Solution Tree Branch"));
            assert!(worktree_path.is_some());
        } else {
            panic!("expected TaskAssign payload");
        }
    }

    // Verify nodes stored via the agent's tracked node IDs
    let tracked = agent.tracked_node_ids();
    assert_eq!(tracked.len(), 2);
}

#[tokio::test]
async fn solution_tree_selects_winner() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent =
        SolutionTreeAgent::new(gateway, store.clone(), config, repo.path().to_path_buf());

    // Phase 1: start search
    let task_id = TaskId::new();
    let branch_msgs = agent.handle(tree_search_request(task_id)).await.unwrap();
    assert_eq!(branch_msgs.len(), 2);

    // Get node IDs sorted by branch_index using public API
    let raw_ids = agent.tracked_node_ids();
    let node_ids = sorted_node_ids(&store, &raw_ids).await;
    assert_eq!(node_ids.len(), 2);

    // Phase 2: report branch results
    // First branch fails
    let result1 = agent
        .handle(branch_complete(task_id, &node_ids[0], false, 0.3))
        .await
        .unwrap();
    assert!(result1.is_empty(), "should wait for remaining branches");

    // Second branch passes
    let result2 = agent
        .handle(branch_complete(task_id, &node_ids[1], true, 0.9))
        .await
        .unwrap();

    // Should return TreeSearchComplete with winner
    assert_eq!(result2.len(), 1);
    if let MessagePayload::TreeSearchComplete {
        winner_node_id,
        branches_explored,
        winner_score,
        ..
    } = &result2[0].payload
    {
        assert_eq!(winner_node_id.as_deref(), Some(node_ids[1].as_str()));
        assert_eq!(*branches_explored, 2);
        assert!((winner_score.unwrap() - 0.9).abs() < f64::EPSILON);
    } else {
        panic!("expected TreeSearchComplete payload");
    }
}

#[tokio::test]
async fn solution_tree_no_winner_completes() {
    let store = test_store();
    let gateway = mock_gateway_with_strategies();
    let config = TreeSearchConfig {
        branching_factor: 2,
        max_depth: 1, // Only depth 0, no expansion
        ..TreeSearchConfig::default()
    };
    let repo = tempfile::tempdir().unwrap();
    init_git_repo(repo.path()).await;
    std::fs::create_dir_all(repo.path().join(".worktrees")).unwrap();

    let mut agent =
        SolutionTreeAgent::new(gateway, store.clone(), config, repo.path().to_path_buf());

    let task_id = TaskId::new();
    let branch_msgs = agent.handle(tree_search_request(task_id)).await.unwrap();
    assert_eq!(branch_msgs.len(), 2);

    let raw_ids = agent.tracked_node_ids();
    let node_ids = sorted_node_ids(&store, &raw_ids).await;

    // Both branches fail
    agent
        .handle(branch_complete(task_id, &node_ids[0], false, 0.2))
        .await
        .unwrap();
    let result = agent
        .handle(branch_complete(task_id, &node_ids[1], false, 0.1))
        .await
        .unwrap();

    // Should return TreeSearchComplete with no winner
    assert_eq!(result.len(), 1);
    if let MessagePayload::TreeSearchComplete { winner_node_id, .. } = &result[0].payload {
        assert!(
            winner_node_id.is_none(),
            "no winner when all branches fail at max depth"
        );
    } else {
        panic!("expected TreeSearchComplete payload");
    }
}
