//! Non-blocking proxy to the Store.
//!
//! All operations are sent to a dedicated OS thread via a channel,
//! eliminating `Mutex` contention entirely. The Store (which owns a
//! `rusqlite::Connection` that is `!Sync`) lives on that single thread;
//! callers interact exclusively through `StoreProxy`, which is `Clone +
//! Send + Sync`.

use std::path::Path;
use tokio::sync::{mpsc, oneshot};

use swx_core::agent::AgentId;
use swx_core::gate::{GateId, GateResult};
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::Message;
use swx_core::task::Task;

use crate::artifacts::ArtifactRow;
use crate::db::{Store, StoreError, StoreResult};
use crate::episodes::EpisodeRow;
use crate::events::Event;
use crate::evolutions::EvolutionRow;
use crate::library::{LibraryAdoptionRow, LibraryEntryRow, LibraryPrincipleRow, LibraryStats};
use crate::projects::ProjectRecord;
use crate::skill_invocations::SkillStatRow;
use crate::tasks::AgentMetrics;
use crate::tree_nodes::TreeNodeRow;

/// Non-blocking proxy to the Store. All operations are sent to a dedicated
/// thread via a channel, eliminating Mutex contention entirely.
#[derive(Clone)]
pub struct StoreProxy {
    tx: mpsc::Sender<StoreOp>,
}

// ── helpers ────────────────────────────────────────────────────────────

macro_rules! proxy_async {
    ($self:ident, $variant:ident { $($field:ident),* $(,)? }) => {{
        let (reply_tx, reply_rx) = oneshot::channel();
        $self
            .tx
            .send(StoreOp::$variant { $($field,)* reply: reply_tx })
            .await
            .map_err(|_| StoreError::ChannelClosed)?;
        reply_rx.await.map_err(|_| StoreError::ChannelClosed)?
    }};
}

macro_rules! proxy_blocking {
    ($self:ident, $variant:ident { $($field:ident),* $(,)? }) => {{
        let (reply_tx, reply_rx) = oneshot::channel();
        $self
            .tx
            .blocking_send(StoreOp::$variant { $($field,)* reply: reply_tx })
            .map_err(|_| StoreError::ChannelClosed)?;
        reply_rx.blocking_recv().map_err(|_| StoreError::ChannelClosed)?
    }};
}

// ── StoreOp enum ──────────────────────────────────────────────────────

#[allow(clippy::large_enum_variant)]
enum StoreOp {
    // -- tasks --
    InsertTask {
        task: Task,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetTask {
        id: TaskId,
        reply: oneshot::Sender<StoreResult<Task>>,
    },
    UpdateTask {
        task: Task,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    ListTasks {
        project: Option<ProjectId>,
        state_filter: Option<String>,
        reply: oneshot::Sender<StoreResult<Vec<Task>>>,
    },
    GetAgentMetrics {
        agent_id: AgentId,
        reply: oneshot::Sender<StoreResult<AgentMetrics>>,
    },
    GetAgentMessageActivity {
        agent_name: String,
        reply: oneshot::Sender<StoreResult<(u64, u64)>>,
    },
    ListRecoverableTasks {
        reply: oneshot::Sender<StoreResult<Vec<Task>>>,
    },

    // -- messages --
    InsertMessage {
        msg: Message,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetMessagesForTask {
        task_id: TaskId,
        reply: oneshot::Sender<StoreResult<Vec<Message>>>,
    },

    // -- events --
    AppendEvent {
        kind: String,
        task_id: Option<TaskId>,
        agent_id: Option<AgentId>,
        data: serde_json::Value,
        reply: oneshot::Sender<StoreResult<i64>>,
    },
    GetEventsForTask {
        task_id: TaskId,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<Event>>>,
    },
    InsertEventMessage {
        msg: Message,
        reply: oneshot::Sender<StoreResult<i64>>,
    },
    GetRecentStatusEvents {
        task_id: Option<String>,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<Event>>>,
    },

    // -- gate results --
    InsertGateResult {
        result: GateResult,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetGateResultsForTask {
        task_id: TaskId,
        reply: oneshot::Sender<StoreResult<Vec<GateResult>>>,
    },
    GetLatestGateResult {
        task_id: TaskId,
        gate: GateId,
        reply: oneshot::Sender<StoreResult<Option<GateResult>>>,
    },

    // -- episodes --
    InsertEpisode {
        row: EpisodeRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetEpisode {
        id: String,
        reply: oneshot::Sender<StoreResult<Option<EpisodeRow>>>,
    },
    RecentEpisodes {
        agent_id: String,
        project_id: String,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<EpisodeRow>>>,
    },
    UnconsolidatedEpisodes {
        reply: oneshot::Sender<StoreResult<Vec<EpisodeRow>>>,
    },
    MarkEpisodesConsolidated {
        ids: Vec<String>,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    CountEpisodes {
        reply: oneshot::Sender<StoreResult<usize>>,
    },
    BrowseEpisodes {
        agent_id: Option<String>,
        project_id: Option<String>,
        outcome_filter: Option<String>,
        after: Option<String>,
        before: Option<String>,
        limit: usize,
        offset: usize,
        reply: oneshot::Sender<StoreResult<Vec<EpisodeRow>>>,
    },
    ArchiveOldEpisodes {
        cutoff_date: String,
        reply: oneshot::Sender<StoreResult<usize>>,
    },

    // -- evolutions --
    InsertEvolution {
        row: EvolutionRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetEvolution {
        id: String,
        reply: oneshot::Sender<StoreResult<Option<EvolutionRow>>>,
    },
    UpdateEvolutionStatus {
        id: String,
        status: String,
        post_score: Option<f64>,
        applied_at: Option<String>,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    RecentEvolutions {
        target: String,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<EvolutionRow>>>,
    },
    ListEvolutionsByStatus {
        status: String,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<EvolutionRow>>>,
    },
    ListAllEvolutions {
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<EvolutionRow>>>,
    },
    CountEvolutions {
        reply: oneshot::Sender<StoreResult<usize>>,
    },

    // -- tree nodes --
    InsertTreeNode {
        row: TreeNodeRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetTreeNode {
        id: String,
        reply: oneshot::Sender<StoreResult<Option<TreeNodeRow>>>,
    },
    NodesByTree {
        tree_id: String,
        reply: oneshot::Sender<StoreResult<Vec<TreeNodeRow>>>,
    },
    UpdateTreeNodeResult {
        id: String,
        status: String,
        score: Option<f64>,
        summary: Option<String>,
        completed_at: Option<String>,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    PruneTreeLosers {
        tree_id: String,
        winner_id: String,
        reply: oneshot::Sender<StoreResult<usize>>,
    },
    CountNodesAtDepth {
        tree_id: String,
        depth: u32,
        reply: oneshot::Sender<StoreResult<usize>>,
    },

    // -- projects --
    InsertProject {
        project: ProjectRecord,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    ListProjects {
        reply: oneshot::Sender<StoreResult<Vec<ProjectRecord>>>,
    },
    GetProject {
        id: ProjectId,
        reply: oneshot::Sender<StoreResult<Option<ProjectRecord>>>,
    },
    GetProjectByPath {
        root_path: String,
        reply: oneshot::Sender<StoreResult<Option<ProjectRecord>>>,
    },

    // -- artifacts --
    InsertArtifact {
        row: ArtifactRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetArtifact {
        task_id: String,
        artifact_type: String,
        reply: oneshot::Sender<StoreResult<Option<ArtifactRow>>>,
    },
    GetArtifactsForTask {
        task_id: String,
        reply: oneshot::Sender<StoreResult<Vec<ArtifactRow>>>,
    },

    // -- library entries --
    InsertLibraryEntry {
        row: LibraryEntryRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetLibraryEntry {
        id: String,
        reply: oneshot::Sender<StoreResult<Option<LibraryEntryRow>>>,
    },
    ListLibraryEntriesByStatus {
        status: String,
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<LibraryEntryRow>>>,
    },
    ListAllLibraryEntries {
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<LibraryEntryRow>>>,
    },
    UpdateLibraryEntryStatus {
        id: String,
        status: String,
        promoted_at: Option<String>,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    UpdateLibraryEntryScores {
        id: String,
        evidence_score: f64,
        adoption_count: i64,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    UpdateLibraryEntryContextTags {
        id: String,
        context_tags: String,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    UnadoptedEntriesForProject {
        project_id: String,
        status: String,
        reply: oneshot::Sender<StoreResult<Vec<LibraryEntryRow>>>,
    },
    FindUnpromotedEvolutions {
        reply: oneshot::Sender<StoreResult<Vec<EvolutionRow>>>,
    },
    CountCrossProjectEvolutions {
        kind: String,
        target: String,
        reply: oneshot::Sender<StoreResult<i64>>,
    },
    MarkEvolutionProjectSpecific {
        id: String,
        reply: oneshot::Sender<StoreResult<()>>,
    },

    // -- library adoptions --
    InsertLibraryAdoption {
        row: LibraryAdoptionRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    ListAdoptionsForProject {
        project_id: String,
        reply: oneshot::Sender<StoreResult<Vec<LibraryAdoptionRow>>>,
    },
    CountAdoptionsForEntry {
        library_entry_id: String,
        reply: oneshot::Sender<StoreResult<i64>>,
    },
    RepointAdoptions {
        old_entry_id: String,
        new_entry_id: String,
        reply: oneshot::Sender<StoreResult<()>>,
    },

    // -- library principles --
    InsertLibraryPrinciple {
        row: LibraryPrincipleRow,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetLibraryPrinciple {
        id: String,
        reply: oneshot::Sender<StoreResult<Option<LibraryPrincipleRow>>>,
    },
    ListActivePrinciples {
        reply: oneshot::Sender<StoreResult<Vec<LibraryPrincipleRow>>>,
    },
    UpdatePrincipleStatus {
        id: String,
        status: String,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    ListAllPrinciples {
        limit: usize,
        reply: oneshot::Sender<StoreResult<Vec<LibraryPrincipleRow>>>,
    },

    // -- library stats --
    LibraryStats {
        reply: oneshot::Sender<StoreResult<LibraryStats>>,
    },

    // -- skill invocations --
    RecordSkillInvocation {
        skill_id: String,
        success: bool,
        reply: oneshot::Sender<StoreResult<()>>,
    },
    GetSkillStats {
        reply: oneshot::Sender<StoreResult<Vec<SkillStatRow>>>,
    },
}

// ── Dedicated thread loop ─────────────────────────────────────────────

impl StoreProxy {
    /// Create a new StoreProxy backed by the given Store.
    ///
    /// Spawns a dedicated OS thread that owns the Store and processes
    /// operations sequentially. The proxy is `Clone + Send + Sync`.
    pub fn new(store: Store) -> Self {
        let (tx, rx) = mpsc::channel(512);
        std::thread::spawn(move || {
            Self::run_loop(store, rx);
        });
        Self { tx }
    }

    /// Convenience for tests: open an in-memory store and wrap it.
    pub fn new_in_memory() -> StoreResult<Self> {
        let store = Store::open_in_memory()?;
        Ok(Self::new(store))
    }

    /// Open a persistent store at the given path and wrap it.
    pub fn open(path: &Path) -> StoreResult<Self> {
        let store = Store::open(path)?;
        Ok(Self::new(store))
    }

    fn run_loop(store: Store, mut rx: mpsc::Receiver<StoreOp>) {
        while let Some(op) = rx.blocking_recv() {
            match op {
                // -- tasks --
                StoreOp::InsertTask { task, reply } => {
                    let _ = reply.send(store.insert_task(&task));
                }
                StoreOp::GetTask { id, reply } => {
                    let _ = reply.send(store.get_task(&id));
                }
                StoreOp::UpdateTask { task, reply } => {
                    let _ = reply.send(store.update_task(&task));
                }
                StoreOp::ListTasks {
                    project,
                    state_filter,
                    reply,
                } => {
                    let _ = reply.send(store.list_tasks(project.as_ref(), state_filter.as_deref()));
                }
                StoreOp::GetAgentMetrics { agent_id, reply } => {
                    let _ = reply.send(store.get_agent_metrics(&agent_id));
                }
                StoreOp::GetAgentMessageActivity { agent_name, reply } => {
                    let _ = reply.send(store.get_agent_message_activity(&agent_name));
                }
                StoreOp::ListRecoverableTasks { reply } => {
                    let _ = reply.send(store.list_recoverable_tasks());
                }

                // -- messages --
                StoreOp::InsertMessage { msg, reply } => {
                    let _ = reply.send(store.insert_message(&msg));
                }
                StoreOp::GetMessagesForTask { task_id, reply } => {
                    let _ = reply.send(store.get_messages_for_task(&task_id));
                }

                // -- events --
                StoreOp::AppendEvent {
                    kind,
                    task_id,
                    agent_id,
                    data,
                    reply,
                } => {
                    let _ = reply.send(store.append_event(
                        &kind,
                        task_id.as_ref(),
                        agent_id.as_ref(),
                        &data,
                    ));
                }
                StoreOp::GetEventsForTask {
                    task_id,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.get_events_for_task(&task_id, limit));
                }
                StoreOp::InsertEventMessage { msg, reply } => {
                    let _ = reply.send(store.insert_event_message(&msg));
                }
                StoreOp::GetRecentStatusEvents {
                    task_id,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.get_recent_status_events(task_id.as_deref(), limit));
                }

                // -- gate results --
                StoreOp::InsertGateResult { result, reply } => {
                    let _ = reply.send(store.insert_gate_result(&result));
                }
                StoreOp::GetGateResultsForTask { task_id, reply } => {
                    let _ = reply.send(store.get_gate_results_for_task(&task_id));
                }
                StoreOp::GetLatestGateResult {
                    task_id,
                    gate,
                    reply,
                } => {
                    let _ = reply.send(store.get_latest_gate_result(&task_id, gate));
                }

                // -- episodes --
                StoreOp::InsertEpisode { row, reply } => {
                    let _ = reply.send(store.insert_episode(&row));
                }
                StoreOp::GetEpisode { id, reply } => {
                    let _ = reply.send(store.get_episode(&id));
                }
                StoreOp::RecentEpisodes {
                    agent_id,
                    project_id,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.recent_episodes(&agent_id, &project_id, limit));
                }
                StoreOp::UnconsolidatedEpisodes { reply } => {
                    let _ = reply.send(store.unconsolidated_episodes());
                }
                StoreOp::MarkEpisodesConsolidated { ids, reply } => {
                    let _ = reply.send(store.mark_episodes_consolidated(&ids));
                }
                StoreOp::CountEpisodes { reply } => {
                    let _ = reply.send(store.count_episodes());
                }
                StoreOp::BrowseEpisodes {
                    agent_id,
                    project_id,
                    outcome_filter,
                    after,
                    before,
                    limit,
                    offset,
                    reply,
                } => {
                    let _ = reply.send(store.browse_episodes(
                        agent_id.as_deref(),
                        project_id.as_deref(),
                        outcome_filter.as_deref(),
                        after.as_deref(),
                        before.as_deref(),
                        limit,
                        offset,
                    ));
                }
                StoreOp::ArchiveOldEpisodes { cutoff_date, reply } => {
                    let _ = reply.send(store.archive_old_episodes(&cutoff_date));
                }

                // -- evolutions --
                StoreOp::InsertEvolution { row, reply } => {
                    let _ = reply.send(store.insert_evolution(&row));
                }
                StoreOp::GetEvolution { id, reply } => {
                    let _ = reply.send(store.get_evolution(&id));
                }
                StoreOp::UpdateEvolutionStatus {
                    id,
                    status,
                    post_score,
                    applied_at,
                    reply,
                } => {
                    let _ = reply.send(store.update_evolution_status(
                        &id,
                        &status,
                        post_score,
                        applied_at.as_deref(),
                    ));
                }
                StoreOp::RecentEvolutions {
                    target,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.recent_evolutions(&target, limit));
                }
                StoreOp::ListEvolutionsByStatus {
                    status,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.list_evolutions_by_status(&status, limit));
                }
                StoreOp::ListAllEvolutions { limit, reply } => {
                    let _ = reply.send(store.list_all_evolutions(limit));
                }
                StoreOp::CountEvolutions { reply } => {
                    let _ = reply.send(store.count_evolutions());
                }

                // -- tree nodes --
                StoreOp::InsertTreeNode { row, reply } => {
                    let _ = reply.send(store.insert_tree_node(&row));
                }
                StoreOp::GetTreeNode { id, reply } => {
                    let _ = reply.send(store.get_tree_node(&id));
                }
                StoreOp::NodesByTree { tree_id, reply } => {
                    let _ = reply.send(store.nodes_by_tree(&tree_id));
                }
                StoreOp::UpdateTreeNodeResult {
                    id,
                    status,
                    score,
                    summary,
                    completed_at,
                    reply,
                } => {
                    let _ = reply.send(store.update_tree_node_result(
                        &id,
                        &status,
                        score,
                        summary.as_deref(),
                        completed_at.as_deref(),
                    ));
                }
                StoreOp::PruneTreeLosers {
                    tree_id,
                    winner_id,
                    reply,
                } => {
                    let _ = reply.send(store.prune_tree_losers(&tree_id, &winner_id));
                }
                StoreOp::CountNodesAtDepth {
                    tree_id,
                    depth,
                    reply,
                } => {
                    let _ = reply.send(store.count_nodes_at_depth(&tree_id, depth));
                }

                // -- projects --
                StoreOp::InsertProject { project, reply } => {
                    let _ = reply.send(store.insert_project(&project));
                }
                StoreOp::ListProjects { reply } => {
                    let _ = reply.send(store.list_projects());
                }
                StoreOp::GetProject { id, reply } => {
                    let _ = reply.send(store.get_project(&id));
                }
                StoreOp::GetProjectByPath { root_path, reply } => {
                    let _ = reply.send(store.get_project_by_path(&root_path));
                }

                // -- artifacts --
                StoreOp::InsertArtifact { row, reply } => {
                    let _ = reply.send(store.insert_artifact(&row));
                }
                StoreOp::GetArtifact {
                    task_id,
                    artifact_type,
                    reply,
                } => {
                    let _ = reply.send(store.get_artifact(&task_id, &artifact_type));
                }
                StoreOp::GetArtifactsForTask { task_id, reply } => {
                    let _ = reply.send(store.get_artifacts_for_task(&task_id));
                }

                // -- library entries --
                StoreOp::InsertLibraryEntry { row, reply } => {
                    let _ = reply.send(store.insert_library_entry(&row));
                }
                StoreOp::GetLibraryEntry { id, reply } => {
                    let _ = reply.send(store.get_library_entry(&id));
                }
                StoreOp::ListLibraryEntriesByStatus {
                    status,
                    limit,
                    reply,
                } => {
                    let _ = reply.send(store.list_library_entries_by_status(&status, limit));
                }
                StoreOp::ListAllLibraryEntries { limit, reply } => {
                    let _ = reply.send(store.list_all_library_entries(limit));
                }
                StoreOp::UpdateLibraryEntryStatus {
                    id,
                    status,
                    promoted_at,
                    reply,
                } => {
                    let _ = reply.send(store.update_library_entry_status(
                        &id,
                        &status,
                        promoted_at.as_deref(),
                    ));
                }
                StoreOp::UpdateLibraryEntryScores {
                    id,
                    evidence_score,
                    adoption_count,
                    reply,
                } => {
                    let _ = reply.send(store.update_library_entry_scores(
                        &id,
                        evidence_score,
                        adoption_count,
                    ));
                }
                StoreOp::UpdateLibraryEntryContextTags {
                    id,
                    context_tags,
                    reply,
                } => {
                    let _ = reply.send(store.update_library_entry_context_tags(&id, &context_tags));
                }
                StoreOp::UnadoptedEntriesForProject {
                    project_id,
                    status,
                    reply,
                } => {
                    let _ = reply.send(store.unadopted_entries_for_project(&project_id, &status));
                }
                StoreOp::FindUnpromotedEvolutions { reply } => {
                    let _ = reply.send(store.find_unpromoted_evolutions());
                }
                StoreOp::CountCrossProjectEvolutions {
                    kind,
                    target,
                    reply,
                } => {
                    let _ = reply.send(store.count_cross_project_evolutions(&kind, &target));
                }
                StoreOp::MarkEvolutionProjectSpecific { id, reply } => {
                    let _ = reply.send(store.mark_evolution_project_specific(&id));
                }

                // -- library adoptions --
                StoreOp::InsertLibraryAdoption { row, reply } => {
                    let _ = reply.send(store.insert_library_adoption(&row));
                }
                StoreOp::ListAdoptionsForProject { project_id, reply } => {
                    let _ = reply.send(store.list_adoptions_for_project(&project_id));
                }
                StoreOp::CountAdoptionsForEntry {
                    library_entry_id,
                    reply,
                } => {
                    let _ = reply.send(store.count_adoptions_for_entry(&library_entry_id));
                }
                StoreOp::RepointAdoptions {
                    old_entry_id,
                    new_entry_id,
                    reply,
                } => {
                    let _ = reply.send(store.repoint_adoptions(&old_entry_id, &new_entry_id));
                }

                // -- library principles --
                StoreOp::InsertLibraryPrinciple { row, reply } => {
                    let _ = reply.send(store.insert_library_principle(&row));
                }
                StoreOp::GetLibraryPrinciple { id, reply } => {
                    let _ = reply.send(store.get_library_principle(&id));
                }
                StoreOp::ListActivePrinciples { reply } => {
                    let _ = reply.send(store.list_active_principles());
                }
                StoreOp::UpdatePrincipleStatus { id, status, reply } => {
                    let _ = reply.send(store.update_principle_status(&id, &status));
                }
                StoreOp::ListAllPrinciples { limit, reply } => {
                    let _ = reply.send(store.list_all_principles(limit));
                }

                // -- library stats --
                StoreOp::LibraryStats { reply } => {
                    let _ = reply.send(store.library_stats());
                }

                // -- skill invocations --
                StoreOp::RecordSkillInvocation {
                    skill_id,
                    success,
                    reply,
                } => {
                    let _ = reply.send(store.record_skill_invocation(&skill_id, success));
                }
                StoreOp::GetSkillStats { reply } => {
                    let _ = reply.send(store.get_skill_stats());
                }
            }
        }
    }
}

// ── Async proxy methods ───────────────────────────────────────────────

impl StoreProxy {
    // -- tasks ---------------------------------------------------------------

    pub async fn insert_task(&self, task: &Task) -> StoreResult<()> {
        let task = task.clone();
        proxy_async!(self, InsertTask { task })
    }

    pub async fn get_task(&self, id: &TaskId) -> StoreResult<Task> {
        let id = *id;
        proxy_async!(self, GetTask { id })
    }

    pub async fn update_task(&self, task: &Task) -> StoreResult<()> {
        let task = task.clone();
        proxy_async!(self, UpdateTask { task })
    }

    pub async fn list_tasks(
        &self,
        project: Option<&ProjectId>,
        state_filter: Option<&str>,
    ) -> StoreResult<Vec<Task>> {
        let project = project.copied();
        let state_filter = state_filter.map(|s| s.to_string());
        proxy_async!(
            self,
            ListTasks {
                project,
                state_filter
            }
        )
    }

    pub async fn get_agent_metrics(&self, agent_id: &AgentId) -> StoreResult<AgentMetrics> {
        let agent_id = agent_id.clone();
        proxy_async!(self, GetAgentMetrics { agent_id })
    }

    pub async fn get_agent_message_activity(&self, agent_name: &str) -> StoreResult<(u64, u64)> {
        let agent_name = agent_name.to_string();
        proxy_async!(self, GetAgentMessageActivity { agent_name })
    }

    pub async fn list_recoverable_tasks(&self) -> StoreResult<Vec<Task>> {
        proxy_async!(self, ListRecoverableTasks {})
    }

    // -- messages ------------------------------------------------------------

    pub async fn insert_message(&self, msg: &Message) -> StoreResult<()> {
        let msg = msg.clone();
        proxy_async!(self, InsertMessage { msg })
    }

    pub async fn get_messages_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<Message>> {
        let task_id = *task_id;
        proxy_async!(self, GetMessagesForTask { task_id })
    }

    // -- events --------------------------------------------------------------

    pub async fn append_event(
        &self,
        kind: &str,
        task_id: Option<&TaskId>,
        agent_id: Option<&AgentId>,
        data: &serde_json::Value,
    ) -> StoreResult<i64> {
        let kind = kind.to_string();
        let task_id = task_id.copied();
        let agent_id = agent_id.cloned();
        let data = data.clone();
        proxy_async!(
            self,
            AppendEvent {
                kind,
                task_id,
                agent_id,
                data
            }
        )
    }

    pub async fn get_events_for_task(
        &self,
        task_id: &TaskId,
        limit: usize,
    ) -> StoreResult<Vec<Event>> {
        let task_id = *task_id;
        proxy_async!(self, GetEventsForTask { task_id, limit })
    }

    pub async fn insert_event_message(&self, msg: &Message) -> StoreResult<i64> {
        let msg = msg.clone();
        proxy_async!(self, InsertEventMessage { msg })
    }

    pub async fn get_recent_status_events(
        &self,
        task_id: Option<&str>,
        limit: usize,
    ) -> StoreResult<Vec<Event>> {
        let task_id = task_id.map(|s| s.to_string());
        proxy_async!(self, GetRecentStatusEvents { task_id, limit })
    }

    // -- gate results --------------------------------------------------------

    pub async fn insert_gate_result(&self, result: &GateResult) -> StoreResult<()> {
        let result = result.clone();
        proxy_async!(self, InsertGateResult { result })
    }

    pub async fn get_gate_results_for_task(
        &self,
        task_id: &TaskId,
    ) -> StoreResult<Vec<GateResult>> {
        let task_id = *task_id;
        proxy_async!(self, GetGateResultsForTask { task_id })
    }

    pub async fn get_latest_gate_result(
        &self,
        task_id: &TaskId,
        gate: GateId,
    ) -> StoreResult<Option<GateResult>> {
        let task_id = *task_id;
        proxy_async!(self, GetLatestGateResult { task_id, gate })
    }

    // -- episodes ------------------------------------------------------------

    pub async fn insert_episode(&self, row: &EpisodeRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertEpisode { row })
    }

    pub async fn get_episode(&self, id: &str) -> StoreResult<Option<EpisodeRow>> {
        let id = id.to_string();
        proxy_async!(self, GetEpisode { id })
    }

    pub async fn recent_episodes(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let agent_id = agent_id.to_string();
        let project_id = project_id.to_string();
        proxy_async!(
            self,
            RecentEpisodes {
                agent_id,
                project_id,
                limit
            }
        )
    }

    pub async fn unconsolidated_episodes(&self) -> StoreResult<Vec<EpisodeRow>> {
        proxy_async!(self, UnconsolidatedEpisodes {})
    }

    pub async fn mark_episodes_consolidated(&self, ids: &[String]) -> StoreResult<()> {
        let ids = ids.to_vec();
        proxy_async!(self, MarkEpisodesConsolidated { ids })
    }

    pub async fn count_episodes(&self) -> StoreResult<usize> {
        proxy_async!(self, CountEpisodes {})
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn browse_episodes(
        &self,
        agent_id: Option<&str>,
        project_id: Option<&str>,
        outcome_filter: Option<&str>,
        after: Option<&str>,
        before: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let agent_id = agent_id.map(|s| s.to_string());
        let project_id = project_id.map(|s| s.to_string());
        let outcome_filter = outcome_filter.map(|s| s.to_string());
        let after = after.map(|s| s.to_string());
        let before = before.map(|s| s.to_string());
        proxy_async!(
            self,
            BrowseEpisodes {
                agent_id,
                project_id,
                outcome_filter,
                after,
                before,
                limit,
                offset
            }
        )
    }

    pub async fn archive_old_episodes(&self, cutoff_date: &str) -> StoreResult<usize> {
        let cutoff_date = cutoff_date.to_string();
        proxy_async!(self, ArchiveOldEpisodes { cutoff_date })
    }

    // -- evolutions ----------------------------------------------------------

    pub async fn insert_evolution(&self, row: &EvolutionRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertEvolution { row })
    }

    pub async fn get_evolution(&self, id: &str) -> StoreResult<Option<EvolutionRow>> {
        let id = id.to_string();
        proxy_async!(self, GetEvolution { id })
    }

    pub async fn update_evolution_status(
        &self,
        id: &str,
        status: &str,
        post_score: Option<f64>,
        applied_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let applied_at = applied_at.map(|s| s.to_string());
        proxy_async!(
            self,
            UpdateEvolutionStatus {
                id,
                status,
                post_score,
                applied_at
            }
        )
    }

    pub async fn recent_evolutions(
        &self,
        target: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let target = target.to_string();
        proxy_async!(self, RecentEvolutions { target, limit })
    }

    pub async fn list_evolutions_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let status = status.to_string();
        proxy_async!(self, ListEvolutionsByStatus { status, limit })
    }

    pub async fn list_all_evolutions(&self, limit: usize) -> StoreResult<Vec<EvolutionRow>> {
        proxy_async!(self, ListAllEvolutions { limit })
    }

    pub async fn count_evolutions(&self) -> StoreResult<usize> {
        proxy_async!(self, CountEvolutions {})
    }

    // -- tree nodes ----------------------------------------------------------

    pub async fn insert_tree_node(&self, row: &TreeNodeRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertTreeNode { row })
    }

    pub async fn get_tree_node(&self, id: &str) -> StoreResult<Option<TreeNodeRow>> {
        let id = id.to_string();
        proxy_async!(self, GetTreeNode { id })
    }

    pub async fn nodes_by_tree(&self, tree_id: &str) -> StoreResult<Vec<TreeNodeRow>> {
        let tree_id = tree_id.to_string();
        proxy_async!(self, NodesByTree { tree_id })
    }

    pub async fn update_tree_node_result(
        &self,
        id: &str,
        status: &str,
        score: Option<f64>,
        summary: Option<&str>,
        completed_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let summary = summary.map(|s| s.to_string());
        let completed_at = completed_at.map(|s| s.to_string());
        proxy_async!(
            self,
            UpdateTreeNodeResult {
                id,
                status,
                score,
                summary,
                completed_at
            }
        )
    }

    pub async fn prune_tree_losers(&self, tree_id: &str, winner_id: &str) -> StoreResult<usize> {
        let tree_id = tree_id.to_string();
        let winner_id = winner_id.to_string();
        proxy_async!(self, PruneTreeLosers { tree_id, winner_id })
    }

    pub async fn count_nodes_at_depth(&self, tree_id: &str, depth: u32) -> StoreResult<usize> {
        let tree_id = tree_id.to_string();
        proxy_async!(self, CountNodesAtDepth { tree_id, depth })
    }

    // -- projects ------------------------------------------------------------

    pub async fn insert_project(&self, project: &ProjectRecord) -> StoreResult<()> {
        let project = project.clone();
        proxy_async!(self, InsertProject { project })
    }

    pub async fn list_projects(&self) -> StoreResult<Vec<ProjectRecord>> {
        proxy_async!(self, ListProjects {})
    }

    pub async fn get_project(&self, id: &ProjectId) -> StoreResult<Option<ProjectRecord>> {
        let id = *id;
        proxy_async!(self, GetProject { id })
    }

    pub async fn get_project_by_path(&self, root_path: &str) -> StoreResult<Option<ProjectRecord>> {
        let root_path = root_path.to_string();
        proxy_async!(self, GetProjectByPath { root_path })
    }

    // -- artifacts -----------------------------------------------------------

    pub async fn insert_artifact(&self, row: &ArtifactRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertArtifact { row })
    }

    pub async fn get_artifact(
        &self,
        task_id: &str,
        artifact_type: &str,
    ) -> StoreResult<Option<ArtifactRow>> {
        let task_id = task_id.to_string();
        let artifact_type = artifact_type.to_string();
        proxy_async!(
            self,
            GetArtifact {
                task_id,
                artifact_type
            }
        )
    }

    pub async fn get_artifacts_for_task(&self, task_id: &str) -> StoreResult<Vec<ArtifactRow>> {
        let task_id = task_id.to_string();
        proxy_async!(self, GetArtifactsForTask { task_id })
    }

    // -- library entries -----------------------------------------------------

    pub async fn insert_library_entry(&self, row: &LibraryEntryRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertLibraryEntry { row })
    }

    pub async fn get_library_entry(&self, id: &str) -> StoreResult<Option<LibraryEntryRow>> {
        let id = id.to_string();
        proxy_async!(self, GetLibraryEntry { id })
    }

    pub async fn list_library_entries_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let status = status.to_string();
        proxy_async!(self, ListLibraryEntriesByStatus { status, limit })
    }

    pub async fn list_all_library_entries(
        &self,
        limit: usize,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        proxy_async!(self, ListAllLibraryEntries { limit })
    }

    pub async fn update_library_entry_status(
        &self,
        id: &str,
        status: &str,
        promoted_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let promoted_at = promoted_at.map(|s| s.to_string());
        proxy_async!(
            self,
            UpdateLibraryEntryStatus {
                id,
                status,
                promoted_at
            }
        )
    }

    pub async fn update_library_entry_scores(
        &self,
        id: &str,
        evidence_score: f64,
        adoption_count: i64,
    ) -> StoreResult<()> {
        let id = id.to_string();
        proxy_async!(
            self,
            UpdateLibraryEntryScores {
                id,
                evidence_score,
                adoption_count
            }
        )
    }

    pub async fn update_library_entry_context_tags(
        &self,
        id: &str,
        context_tags: &str,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let context_tags = context_tags.to_string();
        proxy_async!(self, UpdateLibraryEntryContextTags { id, context_tags })
    }

    pub async fn unadopted_entries_for_project(
        &self,
        project_id: &str,
        status: &str,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let project_id = project_id.to_string();
        let status = status.to_string();
        proxy_async!(self, UnadoptedEntriesForProject { project_id, status })
    }

    pub async fn find_unpromoted_evolutions(&self) -> StoreResult<Vec<EvolutionRow>> {
        proxy_async!(self, FindUnpromotedEvolutions {})
    }

    pub async fn count_cross_project_evolutions(
        &self,
        kind: &str,
        target: &str,
    ) -> StoreResult<i64> {
        let kind = kind.to_string();
        let target = target.to_string();
        proxy_async!(self, CountCrossProjectEvolutions { kind, target })
    }

    pub async fn mark_evolution_project_specific(&self, id: &str) -> StoreResult<()> {
        let id = id.to_string();
        proxy_async!(self, MarkEvolutionProjectSpecific { id })
    }

    // -- library adoptions ---------------------------------------------------

    pub async fn insert_library_adoption(&self, row: &LibraryAdoptionRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertLibraryAdoption { row })
    }

    pub async fn list_adoptions_for_project(
        &self,
        project_id: &str,
    ) -> StoreResult<Vec<LibraryAdoptionRow>> {
        let project_id = project_id.to_string();
        proxy_async!(self, ListAdoptionsForProject { project_id })
    }

    pub async fn count_adoptions_for_entry(&self, library_entry_id: &str) -> StoreResult<i64> {
        let library_entry_id = library_entry_id.to_string();
        proxy_async!(self, CountAdoptionsForEntry { library_entry_id })
    }

    pub async fn repoint_adoptions(
        &self,
        old_entry_id: &str,
        new_entry_id: &str,
    ) -> StoreResult<()> {
        let old_entry_id = old_entry_id.to_string();
        let new_entry_id = new_entry_id.to_string();
        proxy_async!(
            self,
            RepointAdoptions {
                old_entry_id,
                new_entry_id
            }
        )
    }

    // -- library principles --------------------------------------------------

    pub async fn insert_library_principle(&self, row: &LibraryPrincipleRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_async!(self, InsertLibraryPrinciple { row })
    }

    pub async fn get_library_principle(
        &self,
        id: &str,
    ) -> StoreResult<Option<LibraryPrincipleRow>> {
        let id = id.to_string();
        proxy_async!(self, GetLibraryPrinciple { id })
    }

    pub async fn list_active_principles(&self) -> StoreResult<Vec<LibraryPrincipleRow>> {
        proxy_async!(self, ListActivePrinciples {})
    }

    pub async fn update_principle_status(&self, id: &str, status: &str) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        proxy_async!(self, UpdatePrincipleStatus { id, status })
    }

    pub async fn list_all_principles(&self, limit: usize) -> StoreResult<Vec<LibraryPrincipleRow>> {
        proxy_async!(self, ListAllPrinciples { limit })
    }

    // -- library stats -------------------------------------------------------

    pub async fn library_stats(&self) -> StoreResult<LibraryStats> {
        proxy_async!(self, LibraryStats {})
    }

    // -- skill invocations ---------------------------------------------------

    pub async fn record_skill_invocation(&self, skill_id: &str, success: bool) -> StoreResult<()> {
        let skill_id = skill_id.to_string();
        proxy_async!(self, RecordSkillInvocation { skill_id, success })
    }

    pub async fn get_skill_stats(&self) -> StoreResult<Vec<(String, u64, u64, Option<String>)>> {
        proxy_async!(self, GetSkillStats {})
    }
}

// ── Blocking proxy methods (for synchronous contexts) ─────────────────

impl StoreProxy {
    pub fn blocking_insert_task(&self, task: &Task) -> StoreResult<()> {
        let task = task.clone();
        proxy_blocking!(self, InsertTask { task })
    }

    pub fn blocking_get_task(&self, id: &TaskId) -> StoreResult<Task> {
        let id = *id;
        proxy_blocking!(self, GetTask { id })
    }

    pub fn blocking_update_task(&self, task: &Task) -> StoreResult<()> {
        let task = task.clone();
        proxy_blocking!(self, UpdateTask { task })
    }

    pub fn blocking_list_tasks(
        &self,
        project: Option<&ProjectId>,
        state_filter: Option<&str>,
    ) -> StoreResult<Vec<Task>> {
        let project = project.copied();
        let state_filter = state_filter.map(|s| s.to_string());
        proxy_blocking!(
            self,
            ListTasks {
                project,
                state_filter
            }
        )
    }

    pub fn blocking_get_agent_metrics(&self, agent_id: &AgentId) -> StoreResult<AgentMetrics> {
        let agent_id = agent_id.clone();
        proxy_blocking!(self, GetAgentMetrics { agent_id })
    }

    pub fn blocking_get_agent_message_activity(&self, agent_name: &str) -> StoreResult<(u64, u64)> {
        let agent_name = agent_name.to_string();
        proxy_blocking!(self, GetAgentMessageActivity { agent_name })
    }

    pub fn blocking_list_recoverable_tasks(&self) -> StoreResult<Vec<Task>> {
        proxy_blocking!(self, ListRecoverableTasks {})
    }

    pub fn blocking_insert_message(&self, msg: &Message) -> StoreResult<()> {
        let msg = msg.clone();
        proxy_blocking!(self, InsertMessage { msg })
    }

    pub fn blocking_get_messages_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<Message>> {
        let task_id = *task_id;
        proxy_blocking!(self, GetMessagesForTask { task_id })
    }

    pub fn blocking_insert_gate_result(&self, result: &GateResult) -> StoreResult<()> {
        let result = result.clone();
        proxy_blocking!(self, InsertGateResult { result })
    }

    pub fn blocking_get_gate_results_for_task(
        &self,
        task_id: &TaskId,
    ) -> StoreResult<Vec<GateResult>> {
        let task_id = *task_id;
        proxy_blocking!(self, GetGateResultsForTask { task_id })
    }

    pub fn blocking_get_latest_gate_result(
        &self,
        task_id: &TaskId,
        gate: GateId,
    ) -> StoreResult<Option<GateResult>> {
        let task_id = *task_id;
        proxy_blocking!(self, GetLatestGateResult { task_id, gate })
    }

    pub fn blocking_insert_episode(&self, row: &EpisodeRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertEpisode { row })
    }

    pub fn blocking_get_episode(&self, id: &str) -> StoreResult<Option<EpisodeRow>> {
        let id = id.to_string();
        proxy_blocking!(self, GetEpisode { id })
    }

    pub fn blocking_recent_episodes(
        &self,
        agent_id: &str,
        project_id: &str,
        limit: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let agent_id = agent_id.to_string();
        let project_id = project_id.to_string();
        proxy_blocking!(
            self,
            RecentEpisodes {
                agent_id,
                project_id,
                limit
            }
        )
    }

    pub fn blocking_unconsolidated_episodes(&self) -> StoreResult<Vec<EpisodeRow>> {
        proxy_blocking!(self, UnconsolidatedEpisodes {})
    }

    pub fn blocking_mark_episodes_consolidated(&self, ids: &[String]) -> StoreResult<()> {
        let ids = ids.to_vec();
        proxy_blocking!(self, MarkEpisodesConsolidated { ids })
    }

    pub fn blocking_count_episodes(&self) -> StoreResult<usize> {
        proxy_blocking!(self, CountEpisodes {})
    }

    pub fn blocking_insert_evolution(&self, row: &EvolutionRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertEvolution { row })
    }

    pub fn blocking_get_evolution(&self, id: &str) -> StoreResult<Option<EvolutionRow>> {
        let id = id.to_string();
        proxy_blocking!(self, GetEvolution { id })
    }

    pub fn blocking_list_evolutions_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let status = status.to_string();
        proxy_blocking!(self, ListEvolutionsByStatus { status, limit })
    }

    pub fn blocking_list_all_evolutions(&self, limit: usize) -> StoreResult<Vec<EvolutionRow>> {
        proxy_blocking!(self, ListAllEvolutions { limit })
    }

    pub fn blocking_append_event(
        &self,
        kind: &str,
        task_id: Option<&TaskId>,
        agent_id: Option<&AgentId>,
        data: &serde_json::Value,
    ) -> StoreResult<i64> {
        let kind = kind.to_string();
        let task_id = task_id.copied();
        let agent_id = agent_id.cloned();
        let data = data.clone();
        proxy_blocking!(
            self,
            AppendEvent {
                kind,
                task_id,
                agent_id,
                data
            }
        )
    }

    pub fn blocking_insert_event_message(&self, msg: &Message) -> StoreResult<i64> {
        let msg = msg.clone();
        proxy_blocking!(self, InsertEventMessage { msg })
    }

    pub fn blocking_get_recent_status_events(
        &self,
        task_id: Option<&str>,
        limit: usize,
    ) -> StoreResult<Vec<Event>> {
        let task_id = task_id.map(|s| s.to_string());
        proxy_blocking!(self, GetRecentStatusEvents { task_id, limit })
    }

    pub fn blocking_insert_tree_node(&self, row: &TreeNodeRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertTreeNode { row })
    }

    pub fn blocking_get_tree_node(&self, id: &str) -> StoreResult<Option<TreeNodeRow>> {
        let id = id.to_string();
        proxy_blocking!(self, GetTreeNode { id })
    }

    pub fn blocking_nodes_by_tree(&self, tree_id: &str) -> StoreResult<Vec<TreeNodeRow>> {
        let tree_id = tree_id.to_string();
        proxy_blocking!(self, NodesByTree { tree_id })
    }

    pub fn blocking_update_tree_node_result(
        &self,
        id: &str,
        status: &str,
        score: Option<f64>,
        summary: Option<&str>,
        completed_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let summary = summary.map(|s| s.to_string());
        let completed_at = completed_at.map(|s| s.to_string());
        proxy_blocking!(
            self,
            UpdateTreeNodeResult {
                id,
                status,
                score,
                summary,
                completed_at
            }
        )
    }

    pub fn blocking_prune_tree_losers(&self, tree_id: &str, winner_id: &str) -> StoreResult<usize> {
        let tree_id = tree_id.to_string();
        let winner_id = winner_id.to_string();
        proxy_blocking!(self, PruneTreeLosers { tree_id, winner_id })
    }

    pub fn blocking_count_nodes_at_depth(&self, tree_id: &str, depth: u32) -> StoreResult<usize> {
        let tree_id = tree_id.to_string();
        proxy_blocking!(self, CountNodesAtDepth { tree_id, depth })
    }

    pub fn blocking_insert_project(&self, project: &ProjectRecord) -> StoreResult<()> {
        let project = project.clone();
        proxy_blocking!(self, InsertProject { project })
    }

    pub fn blocking_list_projects(&self) -> StoreResult<Vec<ProjectRecord>> {
        proxy_blocking!(self, ListProjects {})
    }

    pub fn blocking_get_project(&self, id: &ProjectId) -> StoreResult<Option<ProjectRecord>> {
        let id = *id;
        proxy_blocking!(self, GetProject { id })
    }

    pub fn blocking_get_project_by_path(
        &self,
        root_path: &str,
    ) -> StoreResult<Option<ProjectRecord>> {
        let root_path = root_path.to_string();
        proxy_blocking!(self, GetProjectByPath { root_path })
    }

    pub fn blocking_insert_artifact(&self, row: &ArtifactRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertArtifact { row })
    }

    pub fn blocking_get_artifact(
        &self,
        task_id: &str,
        artifact_type: &str,
    ) -> StoreResult<Option<ArtifactRow>> {
        let task_id = task_id.to_string();
        let artifact_type = artifact_type.to_string();
        proxy_blocking!(
            self,
            GetArtifact {
                task_id,
                artifact_type
            }
        )
    }

    pub fn blocking_get_artifacts_for_task(&self, task_id: &str) -> StoreResult<Vec<ArtifactRow>> {
        let task_id = task_id.to_string();
        proxy_blocking!(self, GetArtifactsForTask { task_id })
    }

    pub fn blocking_record_skill_invocation(
        &self,
        skill_id: &str,
        success: bool,
    ) -> StoreResult<()> {
        let skill_id = skill_id.to_string();
        proxy_blocking!(self, RecordSkillInvocation { skill_id, success })
    }

    pub fn blocking_get_skill_stats(&self) -> StoreResult<Vec<SkillStatRow>> {
        proxy_blocking!(self, GetSkillStats {})
    }

    pub fn blocking_insert_library_entry(&self, row: &LibraryEntryRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertLibraryEntry { row })
    }

    pub fn blocking_get_library_entry(&self, id: &str) -> StoreResult<Option<LibraryEntryRow>> {
        let id = id.to_string();
        proxy_blocking!(self, GetLibraryEntry { id })
    }

    pub fn blocking_library_stats(&self) -> StoreResult<LibraryStats> {
        proxy_blocking!(self, LibraryStats {})
    }

    pub fn blocking_find_unpromoted_evolutions(&self) -> StoreResult<Vec<EvolutionRow>> {
        proxy_blocking!(self, FindUnpromotedEvolutions {})
    }

    pub fn blocking_count_cross_project_evolutions(
        &self,
        kind: &str,
        target: &str,
    ) -> StoreResult<i64> {
        let kind = kind.to_string();
        let target = target.to_string();
        proxy_blocking!(self, CountCrossProjectEvolutions { kind, target })
    }

    pub fn blocking_mark_evolution_project_specific(&self, id: &str) -> StoreResult<()> {
        let id = id.to_string();
        proxy_blocking!(self, MarkEvolutionProjectSpecific { id })
    }

    pub fn blocking_insert_library_adoption(&self, row: &LibraryAdoptionRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertLibraryAdoption { row })
    }

    pub fn blocking_list_adoptions_for_project(
        &self,
        project_id: &str,
    ) -> StoreResult<Vec<LibraryAdoptionRow>> {
        let project_id = project_id.to_string();
        proxy_blocking!(self, ListAdoptionsForProject { project_id })
    }

    pub fn blocking_count_adoptions_for_entry(&self, library_entry_id: &str) -> StoreResult<i64> {
        let library_entry_id = library_entry_id.to_string();
        proxy_blocking!(self, CountAdoptionsForEntry { library_entry_id })
    }

    pub fn blocking_repoint_adoptions(
        &self,
        old_entry_id: &str,
        new_entry_id: &str,
    ) -> StoreResult<()> {
        let old_entry_id = old_entry_id.to_string();
        let new_entry_id = new_entry_id.to_string();
        proxy_blocking!(
            self,
            RepointAdoptions {
                old_entry_id,
                new_entry_id
            }
        )
    }

    pub fn blocking_insert_library_principle(&self, row: &LibraryPrincipleRow) -> StoreResult<()> {
        let row = row.clone();
        proxy_blocking!(self, InsertLibraryPrinciple { row })
    }

    pub fn blocking_get_library_principle(
        &self,
        id: &str,
    ) -> StoreResult<Option<LibraryPrincipleRow>> {
        let id = id.to_string();
        proxy_blocking!(self, GetLibraryPrinciple { id })
    }

    pub fn blocking_list_active_principles(&self) -> StoreResult<Vec<LibraryPrincipleRow>> {
        proxy_blocking!(self, ListActivePrinciples {})
    }

    pub fn blocking_update_principle_status(&self, id: &str, status: &str) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        proxy_blocking!(self, UpdatePrincipleStatus { id, status })
    }

    pub fn blocking_list_all_principles(
        &self,
        limit: usize,
    ) -> StoreResult<Vec<LibraryPrincipleRow>> {
        proxy_blocking!(self, ListAllPrinciples { limit })
    }

    pub fn blocking_update_evolution_status(
        &self,
        id: &str,
        status: &str,
        post_score: Option<f64>,
        applied_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let applied_at = applied_at.map(|s| s.to_string());
        proxy_blocking!(
            self,
            UpdateEvolutionStatus {
                id,
                status,
                post_score,
                applied_at
            }
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn blocking_browse_episodes(
        &self,
        agent_id: Option<&str>,
        project_id: Option<&str>,
        outcome_filter: Option<&str>,
        after: Option<&str>,
        before: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> StoreResult<Vec<EpisodeRow>> {
        let agent_id = agent_id.map(|s| s.to_string());
        let project_id = project_id.map(|s| s.to_string());
        let outcome_filter = outcome_filter.map(|s| s.to_string());
        let after = after.map(|s| s.to_string());
        let before = before.map(|s| s.to_string());
        proxy_blocking!(
            self,
            BrowseEpisodes {
                agent_id,
                project_id,
                outcome_filter,
                after,
                before,
                limit,
                offset
            }
        )
    }

    pub fn blocking_archive_old_episodes(&self, cutoff_date: &str) -> StoreResult<usize> {
        let cutoff_date = cutoff_date.to_string();
        proxy_blocking!(self, ArchiveOldEpisodes { cutoff_date })
    }

    pub fn blocking_get_events_for_task(
        &self,
        task_id: &TaskId,
        limit: usize,
    ) -> StoreResult<Vec<Event>> {
        let task_id = *task_id;
        proxy_blocking!(self, GetEventsForTask { task_id, limit })
    }

    pub fn blocking_list_library_entries_by_status(
        &self,
        status: &str,
        limit: usize,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let status = status.to_string();
        proxy_blocking!(self, ListLibraryEntriesByStatus { status, limit })
    }

    pub fn blocking_list_all_library_entries(
        &self,
        limit: usize,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        proxy_blocking!(self, ListAllLibraryEntries { limit })
    }

    pub fn blocking_update_library_entry_status(
        &self,
        id: &str,
        status: &str,
        promoted_at: Option<&str>,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let status = status.to_string();
        let promoted_at = promoted_at.map(|s| s.to_string());
        proxy_blocking!(
            self,
            UpdateLibraryEntryStatus {
                id,
                status,
                promoted_at
            }
        )
    }

    pub fn blocking_update_library_entry_scores(
        &self,
        id: &str,
        evidence_score: f64,
        adoption_count: i64,
    ) -> StoreResult<()> {
        let id = id.to_string();
        proxy_blocking!(
            self,
            UpdateLibraryEntryScores {
                id,
                evidence_score,
                adoption_count
            }
        )
    }

    pub fn blocking_update_library_entry_context_tags(
        &self,
        id: &str,
        context_tags: &str,
    ) -> StoreResult<()> {
        let id = id.to_string();
        let context_tags = context_tags.to_string();
        proxy_blocking!(self, UpdateLibraryEntryContextTags { id, context_tags })
    }

    pub fn blocking_unadopted_entries_for_project(
        &self,
        project_id: &str,
        status: &str,
    ) -> StoreResult<Vec<LibraryEntryRow>> {
        let project_id = project_id.to_string();
        let status = status.to_string();
        proxy_blocking!(self, UnadoptedEntriesForProject { project_id, status })
    }

    pub fn blocking_recent_evolutions(
        &self,
        target: &str,
        limit: usize,
    ) -> StoreResult<Vec<EvolutionRow>> {
        let target = target.to_string();
        proxy_blocking!(self, RecentEvolutions { target, limit })
    }

    pub fn blocking_count_evolutions(&self) -> StoreResult<usize> {
        proxy_blocking!(self, CountEvolutions {})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;
    use swx_core::task::Task;

    #[tokio::test]
    async fn proxy_insert_and_get_task() {
        let proxy = StoreProxy::new_in_memory().unwrap();
        let project = ProjectId::new();
        let task = Task::new("test".into(), "desc".into(), project);
        proxy.insert_task(&task).await.unwrap();
        let loaded = proxy.get_task(&task.id).await.unwrap();
        assert_eq!(loaded.id, task.id);
        assert_eq!(loaded.title, "test");
    }

    #[tokio::test]
    async fn proxy_blocking_methods_work() {
        let proxy = StoreProxy::new_in_memory().unwrap();
        let project = ProjectId::new();
        let task = Task::new("blocking".into(), "desc".into(), project);

        // Use blocking methods from a spawn_blocking context
        let proxy2 = proxy.clone();
        let task2 = task.clone();
        tokio::task::spawn_blocking(move || {
            proxy2.blocking_insert_task(&task2).unwrap();
            let loaded = proxy2.blocking_get_task(&task2.id).unwrap();
            assert_eq!(loaded.title, "blocking");
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn proxy_list_tasks() {
        let proxy = StoreProxy::new_in_memory().unwrap();
        let project = ProjectId::new();
        let t1 = Task::new("a".into(), "d".into(), project);
        let t2 = Task::new("b".into(), "d".into(), project);
        proxy.insert_task(&t1).await.unwrap();
        proxy.insert_task(&t2).await.unwrap();
        let tasks = proxy.list_tasks(Some(&project), None).await.unwrap();
        assert_eq!(tasks.len(), 2);
    }
}
