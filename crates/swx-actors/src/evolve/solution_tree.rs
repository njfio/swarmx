use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::TreeSearchConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_store::tree_nodes::{NodeStatus, TreeNodeRow};
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

/// Tracks an active tree search session.
struct ActiveSearch {
    tree_id: String,
    _task_id: TaskId,
    task_description: String,
    current_depth: u32,
    pending_branches: u32,
}

pub struct SolutionTreeAgent {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    config: TreeSearchConfig,
    repo_path: PathBuf,
    /// Active search session (at most one at a time).
    active_search: Option<ActiveSearch>,
    /// Maps node_id -> branch info for routing.
    node_map: HashMap<String, NodeInfo>,
}

struct NodeInfo {
    _tree_id: String,
    _depth: u32,
}

impl SolutionTreeAgent {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        config: TreeSearchConfig,
        repo_path: PathBuf,
    ) -> Self {
        Self {
            state: AgentState::Idle,
            gateway,
            store,
            config,
            repo_path,
            active_search: None,
            node_map: HashMap::new(),
        }
    }

    /// Get the node IDs currently tracked by this agent (for Conductor routing).
    pub fn tracked_node_ids(&self) -> Vec<String> {
        self.node_map.keys().cloned().collect()
    }
}

#[async_trait::async_trait]
impl Actor for SolutionTreeAgent {
    fn id(&self) -> AgentId {
        AgentId::SolutionTree
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        match msg.kind {
            MessageKind::TreeSearchRequest => self.handle_search_request(msg).await,
            MessageKind::BranchComplete => self.handle_branch_complete(msg).await,
            _ => {
                self.state = AgentState::Idle;
                Ok(vec![])
            }
        }
    }
}

impl SolutionTreeAgent {
    async fn handle_search_request(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        self.state = AgentState::Activated;

        let (task_description, _trigger, _project_id) = match msg.payload {
            MessagePayload::TreeSearchRequest {
                task_description,
                trigger,
                project_id,
            } => (task_description, trigger, project_id),
            _ => return Ok(vec![]),
        };

        let task_id = msg.task_ref;
        let tree_id = Ulid::new().to_string();
        tracing::info!(task = %task_id, tree = %tree_id, "SolutionTree starting search");

        // Generate diverse strategies via LLM
        let strategies = self.generate_strategies(&task_description).await;
        if strategies.is_empty() {
            tracing::warn!("no strategies generated, aborting tree search");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, None, 0, 0, None)]);
        }

        // Create branch nodes and dispatch
        let mut messages = Vec::new();
        let now = Utc::now().to_rfc3339();

        for (i, strategy) in strategies.iter().enumerate() {
            let node_id = Ulid::new().to_string();
            let branch_name = format!("tree-{}-branch-{}", &tree_id[..8], i);
            let worktree_dir = self.repo_path.join(".worktrees").join(&branch_name);

            // Create worktree
            match swx_git::worktree::create(&self.repo_path, &worktree_dir, &branch_name).await {
                Ok(_wt) => {
                    tracing::info!(node = %node_id, branch = %branch_name, "created worktree");
                }
                Err(e) => {
                    tracing::warn!(error = %e, "failed to create worktree for branch {i}");
                    continue;
                }
            }

            // Store node
            let row = TreeNodeRow {
                id: node_id.clone(),
                tree_id: tree_id.clone(),
                parent_id: None,
                task_id: task_id.to_string(),
                depth: 0,
                branch_index: i as u32,
                strategy: strategy.clone(),
                worktree_path: Some(worktree_dir.to_string_lossy().to_string()),
                branch_name: Some(branch_name.clone()),
                status: NodeStatus::Executing.as_str().to_string(),
                score: None,
                summary: None,
                created_at: now.clone(),
                completed_at: None,
            };
            if let Err(e) = self.store.insert_tree_node(&row).await {
                tracing::error!(error = %e, "failed to store tree node");
                continue;
            }

            self.node_map.insert(
                node_id.clone(),
                NodeInfo {
                    _tree_id: tree_id.clone(),
                    _depth: 0,
                },
            );

            // Dispatch TaskAssign with strategy-augmented description
            let augmented = format!(
                "[Solution Tree Branch {}/{}]\n\
                 Strategy: {}\n\n\
                 ---\n\n\
                 {task_description}",
                i + 1,
                strategies.len(),
                strategy
            );

            let assign_msg = Message::new(
                AgentId::SolutionTree,
                AgentId::Backend, // Conductor will re-route via TaskRouter
                MessageKind::TaskAssign,
                task_id,
                MessagePayload::TaskAssign {
                    description: augmented,
                    worktree_path: Some(worktree_dir),
                },
            );
            messages.push(assign_msg);
        }

        let branch_count = messages.len() as u32;

        if branch_count == 0 {
            tracing::warn!("all branch worktrees failed, aborting tree search");
            self.state = AgentState::Idle;
            return Ok(vec![complete_message(task_id, None, 0, 0, None)]);
        }

        self.active_search = Some(ActiveSearch {
            tree_id,
            _task_id: task_id,
            task_description,
            current_depth: 0,
            pending_branches: branch_count,
        });

        self.state = AgentState::Executing;
        tracing::info!(branches = branch_count, "dispatched tree search branches");
        Ok(messages)
    }

    async fn handle_branch_complete(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let (node_id, passed, score, summary) = match msg.payload {
            MessagePayload::BranchComplete {
                node_id,
                passed,
                score,
                summary,
            } => (node_id, passed, score, summary),
            _ => return Ok(vec![]),
        };

        // Validate node belongs to active search
        if !self.node_map.contains_key(&node_id) {
            tracing::warn!(node = %node_id, "received BranchComplete for unknown node");
            return Ok(vec![]);
        }

        let task_id = msg.task_ref;
        let now = Utc::now().to_rfc3339();

        // Update node in store
        let status = if passed {
            NodeStatus::Passed
        } else {
            NodeStatus::Failed
        };
        if let Err(e) = self
            .store
            .update_tree_node_result(
                &node_id,
                status.as_str(),
                Some(score),
                Some(&summary),
                Some(&now),
            )
            .await
        {
            tracing::error!(error = %e, "failed to update tree node result");
        }

        // Decrement pending counter
        let search = match &mut self.active_search {
            Some(s) => s,
            None => {
                tracing::warn!("received BranchComplete without active search");
                return Ok(vec![]);
            }
        };
        search.pending_branches = search.pending_branches.saturating_sub(1);

        tracing::info!(
            node = %node_id,
            passed = passed,
            score = score,
            remaining = search.pending_branches,
            "branch complete"
        );

        // Not all branches done yet
        if search.pending_branches > 0 {
            return Ok(vec![]);
        }

        // All branches complete — select winner
        let tree_id = search.tree_id.clone();
        let current_depth = search.current_depth;
        let max_depth = self.config.max_depth;

        let nodes = self.store.nodes_by_tree(&tree_id).await?;

        // Find best passing branch at current depth
        let current_nodes: Vec<&TreeNodeRow> =
            nodes.iter().filter(|n| n.depth == current_depth).collect();

        let winner = current_nodes
            .iter()
            .filter(|n| n.status == NodeStatus::Passed.as_str())
            .max_by(|a, b| {
                a.score
                    .unwrap_or(0.0)
                    .partial_cmp(&b.score.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            });

        if let Some(w) = winner {
            // We have a winner
            let winner_id = w.id.clone();
            let winner_score = w.score;
            let branches_explored = nodes.len() as u32;

            // Mark winner and prune losers
            self.store
                .update_tree_node_result(
                    &winner_id,
                    NodeStatus::Winner.as_str(),
                    winner_score,
                    None,
                    None,
                )
                .await?;
            self.store.prune_tree_losers(&tree_id, &winner_id).await?;

            // Clean up loser worktrees
            for node in &current_nodes {
                if node.id != winner_id {
                    if let Some(ref wt_path) = node.worktree_path {
                        let wt_dir = PathBuf::from(wt_path);
                        if let Err(e) = swx_git::worktree::remove(&self.repo_path, &wt_dir).await {
                            tracing::warn!(error = %e, path = %wt_path, "failed to remove loser worktree");
                        }
                    }
                }
            }

            self.active_search = None;
            self.node_map.clear();
            self.state = AgentState::Idle;

            return Ok(vec![complete_message(
                task_id,
                Some(winner_id),
                branches_explored,
                current_depth + 1,
                winner_score,
            )]);
        }

        // No winner — check if we can expand
        if current_depth + 1 < max_depth {
            tracing::info!(depth = current_depth + 1, "expanding tree to next depth");

            // Find best failed branch to expand from
            let best_failed = current_nodes
                .iter()
                .filter(|n| n.status == NodeStatus::Failed.as_str())
                .max_by(|a, b| {
                    a.score
                        .unwrap_or(0.0)
                        .partial_cmp(&b.score.unwrap_or(0.0))
                        .unwrap_or(std::cmp::Ordering::Equal)
                });

            if let Some(parent) = best_failed {
                let parent_id = parent.id.clone();
                let parent_strategy = parent.strategy.clone();

                // Generate new strategies branching from parent
                let task_desc = search.task_description.clone();
                let new_strategies = self
                    .generate_expansion_strategies(&task_desc, &parent_strategy)
                    .await;

                if new_strategies.is_empty() {
                    // Can't expand further
                    self.active_search = None;
                    self.node_map.clear();
                    self.state = AgentState::Idle;
                    return Ok(vec![complete_message(
                        task_id,
                        None,
                        nodes.len() as u32,
                        current_depth + 1,
                        None,
                    )]);
                }

                let new_depth = current_depth + 1;
                let mut messages = Vec::new();
                let now2 = Utc::now().to_rfc3339();

                for (i, strategy) in new_strategies.iter().enumerate() {
                    let node_id = Ulid::new().to_string();
                    let branch_name = format!("tree-{}-d{}-b{}", &tree_id[..8], new_depth, i);
                    let worktree_dir = self.repo_path.join(".worktrees").join(&branch_name);

                    match swx_git::worktree::create(&self.repo_path, &worktree_dir, &branch_name)
                        .await
                    {
                        Ok(_) => {}
                        Err(e) => {
                            tracing::warn!(error = %e, "failed to create worktree for expansion");
                            continue;
                        }
                    }

                    let row = TreeNodeRow {
                        id: node_id.clone(),
                        tree_id: tree_id.clone(),
                        parent_id: Some(parent_id.clone()),
                        task_id: task_id.to_string(),
                        depth: new_depth,
                        branch_index: i as u32,
                        strategy: strategy.clone(),
                        worktree_path: Some(worktree_dir.to_string_lossy().to_string()),
                        branch_name: Some(branch_name),
                        status: NodeStatus::Executing.as_str().to_string(),
                        score: None,
                        summary: None,
                        created_at: now2.clone(),
                        completed_at: None,
                    };
                    if let Err(e) = self.store.insert_tree_node(&row).await {
                        tracing::error!(error = %e, "failed to store expansion node");
                        continue;
                    }

                    self.node_map.insert(
                        node_id.clone(),
                        NodeInfo {
                            _tree_id: tree_id.clone(),
                            _depth: new_depth,
                        },
                    );

                    let augmented = format!(
                        "[Solution Tree Branch {}/{} — Depth {}]\n\
                         Strategy: {}\n\
                         Previous approach: {}\n\n\
                         ---\n\n\
                         {}",
                        i + 1,
                        new_strategies.len(),
                        new_depth,
                        strategy,
                        parent_strategy,
                        task_desc,
                    );

                    messages.push(Message::new(
                        AgentId::SolutionTree,
                        AgentId::Backend,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign {
                            description: augmented,
                            worktree_path: Some(worktree_dir),
                        },
                    ));
                }

                let branch_count = messages.len() as u32;
                if branch_count == 0 {
                    self.active_search = None;
                    self.node_map.clear();
                    self.state = AgentState::Idle;
                    return Ok(vec![complete_message(
                        task_id,
                        None,
                        nodes.len() as u32,
                        current_depth + 1,
                        None,
                    )]);
                }
                if let Some(ref mut s) = self.active_search {
                    s.current_depth = new_depth;
                    s.pending_branches = branch_count;
                }

                return Ok(messages);
            }
        }

        // Max depth reached or no branches to expand
        let branches_explored = nodes.len() as u32;
        self.active_search = None;
        self.node_map.clear();
        self.state = AgentState::Idle;

        Ok(vec![complete_message(
            task_id,
            None,
            branches_explored,
            current_depth + 1,
            None,
        )])
    }

    async fn generate_strategies(&self, task_description: &str) -> Vec<String> {
        let count = self.config.branching_factor;
        let prompt = format!(
            "Generate exactly {count} distinct solution strategies for this task. \
             Each strategy should take a meaningfully different approach.\n\n\
             Task: {task_description}\n\n\
             Output a JSON array of strings, each describing one strategy. \
             Example: [\"Strategy A: ...\", \"Strategy B: ...\"]"
        );

        let messages = vec![
            ChatMessage::new(Role::System, STRATEGY_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        self.call_llm_for_strategies(&messages).await
    }

    async fn generate_expansion_strategies(
        &self,
        task_description: &str,
        parent_strategy: &str,
    ) -> Vec<String> {
        let count = self.config.branching_factor;
        let prompt = format!(
            "The following strategy was attempted but failed:\n\
             {parent_strategy}\n\n\
             Generate {count} alternative strategies that address its weaknesses.\n\n\
             Task: {task_description}\n\n\
             Output a JSON array of strings."
        );

        let messages = vec![
            ChatMessage::new(Role::System, STRATEGY_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        self.call_llm_for_strategies(&messages).await
    }

    async fn call_llm_for_strategies(&self, messages: &[ChatMessage]) -> Vec<String> {
        let call_id = Ulid::new().to_string();
        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&self.id()).await;

        match self.gateway.chat(&self.id(), &call_id, messages, &[]).await {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => full_response.push_str(&text),
                        ChatEvent::Done {
                            input_tokens,
                            output_tokens,
                            ..
                        } => {
                            self.gateway
                                .record_usage_for_agent(
                                    &call_id,
                                    "solution_tree",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error during strategy generation");
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                tracing::warn!(error = %e, "LLM call failed for strategy generation");
                return vec![];
            }
        }

        parse_strategies(&full_response)
    }
}

const STRATEGY_SYSTEM_PROMPT: &str = "\
You are a strategy generator for a solution tree search. \
Generate diverse approaches to solve a software engineering task. \
Each strategy should be distinct and describe a specific technical approach. \
Output ONLY a JSON array of strategy description strings.";

fn parse_strategies(text: &str) -> Vec<String> {
    let trimmed = text.trim();

    // Try direct JSON parse
    if let Ok(strategies) = serde_json::from_str::<Vec<String>>(trimmed) {
        return strategies;
    }

    // Try extracting from code fence
    if let Some(start) = trimmed.find('[') {
        if let Some(end) = trimmed.rfind(']') {
            if start < end {
                if let Ok(strategies) = serde_json::from_str::<Vec<String>>(&trimmed[start..=end]) {
                    return strategies;
                }
            }
        }
    }

    vec![]
}

fn complete_message(
    task_id: TaskId,
    winner_node_id: Option<String>,
    branches_explored: u32,
    max_depth_reached: u32,
    winner_score: Option<f64>,
) -> Message {
    Message::new(
        AgentId::SolutionTree,
        AgentId::Conductor,
        MessageKind::TreeSearchComplete,
        task_id,
        MessagePayload::TreeSearchComplete {
            winner_node_id,
            branches_explored,
            max_depth_reached,
            winner_score,
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_json_strategies() {
        let input = r#"["Use pattern A", "Use pattern B"]"#;
        let result = parse_strategies(input);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0], "Use pattern A");
    }

    #[test]
    fn parse_fenced_strategies() {
        let input = "```json\n[\"Strategy 1\", \"Strategy 2\"]\n```";
        let result = parse_strategies(input);
        assert_eq!(result.len(), 2);
    }

    #[test]
    fn parse_invalid_returns_empty() {
        assert!(parse_strategies("not json").is_empty());
    }

    #[test]
    fn node_status_roundtrip() {
        for status in [
            NodeStatus::Pending,
            NodeStatus::Executing,
            NodeStatus::Passed,
            NodeStatus::Failed,
            NodeStatus::Pruned,
            NodeStatus::Winner,
        ] {
            let s = status.as_str();
            let parsed = NodeStatus::parse(s);
            assert_eq!(parsed, Some(status));
        }
    }
}
