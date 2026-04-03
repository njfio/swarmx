use std::collections::HashMap;
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Query, State};
use axum::handler::HandlerWithoutStateExt;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Json};
use axum::routing::{get, post};
use axum::Router;
use futures::stream::Stream;
use serde::{Deserialize, Serialize};
use swx_actors::streaming::StreamFanOut;
use swx_core::agent::AgentId;
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::{LlmGateway, ModelTiers};
use swx_store::StoreProxy;
use tokio::sync::{broadcast, mpsc};
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;

use crate::task_control::{
    can_user_approve_review, can_user_lift_veto, can_user_pause_task, can_user_reject_review,
    can_user_resume_task, can_user_veto_task,
};

/// Strip the leading '@' from agent ID strings for consistent API output.
fn strip_at(s: &str) -> String {
    s.strip_prefix('@').unwrap_or(s).to_string()
}

type InMemorySkillRow = (String, String, String, String, u32, u32, Option<f32>);

/// Shared application state for the HTTP API.
#[allow(dead_code)]
pub struct AppState {
    pub conductor_tx: mpsc::Sender<Message>,
    pub event_tx: broadcast::Sender<Message>,
    pub store: StoreProxy,
    pub start_time: Instant,
    pub gateway: Arc<LlmGateway>,
    pub registered_agents: Arc<Vec<AgentId>>,
    pub skill_registry: Arc<std::sync::RwLock<swx_memory::skills::SkillRegistry>>,
    /// Stream fan-out for WebSocket terminal (PRD §8.2).
    pub stream_fanout: Option<StreamFanOut>,
    /// Per-task project root overrides. Shared with Conductor via SwxService.
    pub task_project_roots: crate::TaskProjectRoots,
    /// Default project root (from daemon startup).
    pub default_project_root: Option<PathBuf>,
    /// Backend-owned policy for converting recovery counts into an operator verdict.
    pub recovery_verdict_policy: Arc<std::sync::RwLock<RecoveryVerdictPolicy>>,
}

pub fn router(state: Arc<AppState>) -> Router {
    let api_router = Router::new()
        // Tasks
        .route("/api/tasks", get(list_tasks).post(create_task))
        .route("/api/tasks/{id}", get(get_task))
        .route("/api/tasks/{id}/diff", get(get_task_diff))
        .route("/api/tasks/{id}/report", get(get_task_report))
        .route("/api/tasks/{id}/messages", get(get_task_messages))
        .route("/api/tasks/{id}/veto", post(veto_task))
        .route("/api/tasks/{id}/lift-veto", post(lift_veto))
        .route("/api/tasks/{id}/approve", post(approve_task))
        .route("/api/tasks/{id}/reject", post(reject_task_review))
        .route("/api/tasks/{id}/pause", post(pause_task))
        .route("/api/tasks/{id}/resume", post(resume_task))
        .route("/api/tasks/{id}/feedback", post(send_feedback))
        .route("/api/tasks/{id}/cancel", post(cancel_task))
        // Task Graph DAG (PRD §8.2)
        .route("/api/tasks/graph", get(task_graph))
        // Agents
        .route("/api/agents", get(list_agents))
        .route("/api/agents/{id}/metrics", get(agent_metrics))
        // Memory
        .route("/api/memory/search", get(memory_search))
        .route("/api/memory/browse", get(memory_browse))
        // Skills
        .route("/api/skills", get(list_skills))
        // Projects (PRD §20.2)
        .route("/api/projects", get(list_projects))
        // Evolutions
        .route("/api/evolutions", get(list_evolutions))
        .route("/api/evolutions/{id}/approve", post(approve_evolution))
        // Library
        .route("/api/library", get(list_library))
        .route("/api/library/stats", get(library_stats))
        .route("/api/library/principles", get(list_principles))
        .route("/api/library/adoptions/{project}", get(list_adoptions))
        .route("/api/library/{id}", get(show_library_entry))
        .route("/api/library/{id}/retire", post(retire_library_entry))
        .route("/api/library/{id}/promote", post(promote_library_entry))
        .route("/api/library/{id}/reject", post(reject_library_entry))
        // SSE
        .route("/api/events", get(sse_events))
        .route("/api/events/history", get(events_history))
        .route("/api/recovery/summary", get(recovery_summary))
        .route("/api/events/task/{id}", get(sse_task_events))
        // SSE stream for live LLM events (alternative to WebSocket)
        .route("/api/stream", get(sse_stream))
        .route("/api/stream/{agent_id}", get(sse_stream_agent))
        // WebSocket terminal (PRD §8.2)
        .route("/ws/terminal", get(ws_terminal_all))
        .route("/ws/terminal/{agent_id}", get(ws_terminal_agent))
        // WebSocket structured logs (PRD §15.2)
        .route("/ws/logs", get(ws_logs))
        // Prometheus metrics (PRD §15.2)
        .route("/metrics", get(prometheus_metrics))
        // Config (hot-reload)
        .route(
            "/api/config/models",
            get(get_model_routing).post(set_model_routing),
        )
        .route(
            "/api/config/tiers",
            get(get_model_tiers).post(set_model_tiers),
        )
        // Cost tracking
        .route("/api/cost", get(get_cost))
        // Health
        .route("/api/health", get(health))
        .layer(CorsLayer::permissive())
        .with_state(state.clone());

    // Serve the dashboard SPA from dashboard/dist/ as a fallback for non-API routes.
    // Resolve the dist directory relative to the binary location.
    let dashboard_dist = {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()));
        // Try: binary_dir/../../dashboard/dist (dev layout: target/debug/../dashboard/dist)
        // Then: binary_dir/../dashboard/dist
        // Then: ./dashboard/dist (CWD fallback)
        let candidates = [
            exe_dir.as_ref().map(|d| d.join("../../dashboard/dist")),
            exe_dir.as_ref().map(|d| d.join("../dashboard/dist")),
            Some(PathBuf::from("dashboard/dist")),
        ];
        candidates
            .into_iter()
            .flatten()
            .find(|p| p.join("index.html").exists())
            .unwrap_or_else(|| PathBuf::from("dashboard/dist"))
    };

    if dashboard_dist.join("index.html").exists() {
        tracing::info!(path = %dashboard_dist.display(), "serving embedded dashboard");
        // SPA fallback: serve index.html for any path that doesn't match a file
        let index_path = dashboard_dist.join("index.html");
        let spa_fallback = axum::routing::get(move || async move {
            match tokio::fs::read(index_path).await {
                Ok(content) => axum::response::Html(content).into_response(),
                Err(_) => StatusCode::NOT_FOUND.into_response(),
            }
        });
        // Resolve dist path for ServeDir (needs 'static or owned)
        let dist_path = dashboard_dist.to_string_lossy().to_string();
        let serve_dir = ServeDir::new(&dist_path);
        api_router.fallback_service(serve_dir.fallback(spa_fallback.into_service()))
    } else {
        tracing::warn!(path = %dashboard_dist.display(), "dashboard/dist not found, dashboard not embedded");
        api_router
    }
}

// ── JSON response types ─────────────────────────────────────────────

#[derive(Serialize)]
struct TaskJson {
    id: String,
    title: String,
    description: String,
    state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    state_reason: Option<String>,
    agent: Option<String>,
    parent_id: Option<String>,
    tokens_used: u64,
    created_at: String,
    updated_at: String,
}

/// Return a simple, human-readable state label (e.g. "created", "in_progress",
/// "arbiter_hold") instead of a serialized JSON object.
fn state_label(state: &TaskState) -> String {
    match state {
        TaskState::Created => "created".into(),
        TaskState::Assigned => "assigned".into(),
        TaskState::InProgress => "in_progress".into(),
        TaskState::InReview => "in_review".into(),
        TaskState::Approved => "approved".into(),
        TaskState::Merged => "merged".into(),
        TaskState::Verified => "verified".into(),
        TaskState::Closed => "closed".into(),
        TaskState::Blocked { .. } => "blocked".into(),
        TaskState::Escalated { .. } => "escalated".into(),
        TaskState::ArbiterHold { .. } => "arbiter_hold".into(),
        TaskState::BudgetExhausted { .. } => "budget_exhausted".into(),
        TaskState::Cancelled => "cancelled".into(),
        TaskState::Amending { attempt } => format!("amending_{}", attempt),
        TaskState::Reverting => "reverting".into(),
    }
}

fn state_reason(state: &TaskState) -> Option<String> {
    match state {
        TaskState::ArbiterHold { reason } => Some(reason.clone()),
        TaskState::BudgetExhausted { reason } => Some(reason.clone()),
        TaskState::Blocked { reason } => Some(reason.clone()),
        TaskState::Escalated { reason } => Some(reason.clone()),
        _ => None,
    }
}

fn task_to_json(task: &Task) -> TaskJson {
    TaskJson {
        id: task.id.to_string(),
        title: task.title.clone(),
        description: task.description.clone(),
        state: state_label(&task.state),
        state_reason: state_reason(&task.state),
        agent: task.agent.as_ref().map(|a| strip_at(&a.to_string())),
        parent_id: task.parent_id.map(|id| id.to_string()),
        tokens_used: task.tokens_used,
        created_at: task.created_at.to_rfc3339(),
        updated_at: task.updated_at.to_rfc3339(),
    }
}

#[derive(Serialize)]
struct CreateTaskResponse {
    task_id: String,
    state: String,
}

#[derive(Deserialize)]
struct CreateTaskRequest {
    description: String,
    title: Option<String>,
    project_id: Option<String>,
    /// Filesystem path to the project repo agents should work within.
    project_path: Option<String>,
}

#[derive(Deserialize)]
struct ListTasksQuery {
    state: Option<String>,
    project_id: Option<String>,
}

#[derive(Deserialize)]
struct VetoRequest {
    reason: Option<String>,
}

#[derive(Deserialize)]
struct RejectReviewRequest {
    reason: String,
}

#[derive(Deserialize)]
struct FeedbackRequest {
    message: String,
}

#[derive(Deserialize)]
struct ReassignRequest {
    agent_id: String,
}

#[derive(Debug, Serialize)]
struct AckJson {
    success: bool,
    message: String,
}

#[derive(Serialize)]
struct AgentJson {
    agent_id: String,
    pool: String,
    #[serde(default)]
    tasks_completed: u64,
    #[serde(default)]
    tasks_in_progress: u64,
    #[serde(default)]
    tasks_failed: u64,
    #[serde(default)]
    total_tasks: u64,
    #[serde(default)]
    tokens_used: u64,
    #[serde(default)]
    avg_tokens_per_task: u64,
    #[serde(default)]
    success_rate: f64,
}

#[derive(Serialize)]
struct AgentMetricsJson {
    agent_id: String,
    tasks_completed: u64,
    tasks_in_progress: u64,
    tasks_failed: u64,
    total_tasks: u64,
    tokens_used: u64,
    avg_tokens_per_task: u64,
    success_rate: f64,
}

#[derive(Deserialize)]
struct MemorySearchQuery {
    q: String,
    project_id: Option<String>,
    limit: Option<usize>,
}

#[derive(Serialize)]
struct EpisodeJson {
    id: String,
    task_id: String,
    agent_id: String,
    outcome: String,
    created_at: String,
    generalizable_lesson: String,
}

#[derive(Deserialize)]
struct MemoryBrowseQuery {
    agent_id: Option<String>,
    project_id: Option<String>,
    outcome: Option<String>, // "pass" or "fail"
    after: Option<String>,   // RFC 3339 lower bound
    before: Option<String>,  // RFC 3339 upper bound
    limit: Option<usize>,
    offset: Option<usize>,
}

#[derive(Serialize)]
struct BrowseEpisodeJson {
    id: String,
    task_id: String,
    agent_id: String,
    project_id: String,
    outcome: String,
    what_worked: Vec<String>,
    what_failed: Vec<String>,
    root_cause: Option<String>,
    strategy_for_next: Option<String>,
    generalizable_lesson: Option<String>,
    tools_used: Vec<String>,
    skills_invoked: Vec<String>,
    tokens_used: u64,
    duration_ms: u64,
    consolidated: bool,
    created_at: String,
}

#[derive(Serialize)]
struct BrowseResponse {
    episodes: Vec<BrowseEpisodeJson>,
    total: usize,
    limit: usize,
    offset: usize,
}

#[derive(Serialize)]
struct SkillJson {
    id: String,
    name: String,
    description: String,
    owner: String,
    version: u32,
    invocation_count: u64,
    success_rate: Option<f64>,
    last_invoked_at: Option<String>,
}

#[derive(Deserialize)]
struct ListEvolutionsQuery {
    status: Option<String>,
    limit: Option<usize>,
}

#[derive(Serialize)]
struct EvolutionJson {
    id: String,
    kind: String,
    target: String,
    reason: String,
    safety_tier: String,
    status: String,
    pre_score: f64,
    post_score: Option<f64>,
    created_at: String,
    applied_at: Option<String>,
}

#[derive(Serialize)]
struct DiffJson {
    task_id: String,
    branch: Option<String>,
    diff: String,
    stat: String,
    files_changed: usize,
}

#[derive(Serialize)]
struct ReportJson {
    task_id: String,
    messages: Vec<MessageJson>,
}

#[derive(Serialize)]
struct MessageJson {
    id: String,
    from_agent: String,
    to_agent: String,
    kind: String,
    payload: String,
    timestamp: String,
}

/// Rich message JSON with parsed payload for the expandable timeline.
#[derive(Serialize)]
struct RichMessageJson {
    id: String,
    from_agent: String,
    to_agent: String,
    kind: String,
    payload: serde_json::Value,
    timestamp: String,
}

// ── Task Graph types (PRD §8.2) ─────────────────────────────────────

#[derive(Serialize)]
struct TaskGraphJson {
    nodes: Vec<TaskGraphNode>,
    edges: Vec<TaskGraphEdge>,
}

#[derive(Serialize)]
struct TaskGraphNode {
    id: String,
    title: String,
    state: String,
    agent: Option<String>,
}

#[derive(Serialize)]
struct TaskGraphEdge {
    from: String,
    to: String,
    kind: String, // "depends_on" or "blocks"
}

#[derive(Serialize)]
struct HealthJson {
    running: bool,
    uptime_seconds: u64,
    active_agents: usize,
}

// ── Error handling ──────────────────────────────────────────────────

#[derive(Debug)]
struct ApiError(StatusCode, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> axum::response::Response {
        let body = serde_json::json!({ "error": self.1 });
        (self.0, Json(body)).into_response()
    }
}

impl ApiError {
    fn bad_request(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }
    fn not_found(msg: impl Into<String>) -> Self {
        Self(StatusCode::NOT_FOUND, msg.into())
    }
    fn conflict(msg: impl Into<String>) -> Self {
        Self(StatusCode::CONFLICT, msg.into())
    }
    fn internal(msg: impl Into<String>) -> Self {
        Self(StatusCode::INTERNAL_SERVER_ERROR, msg.into())
    }
}

// ── Handlers ────────────────────────────────────────────────────────

// ── Config hot-reload ─────────────────────────────────────────────

async fn get_model_routing(State(state): State<Arc<AppState>>) -> Json<HashMap<String, String>> {
    Json(state.gateway.get_model_routing().await)
}

#[derive(Deserialize)]
struct SetModelRequest {
    agent: String,
    model: String,
}

async fn set_model_routing(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SetModelRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    // Validate agent name is not empty
    if body.agent.is_empty() || body.model.is_empty() {
        return Err(ApiError::bad_request("agent and model must be non-empty"));
    }
    tracing::info!(agent = %body.agent, model = %body.model, "hot-reloading model routing");
    state
        .gateway
        .set_agent_model(&body.agent, body.model.clone())
        .await;

    // Persist the full routing table to .swx/model_routing.toml so it survives restarts
    if let Some(ref root) = state.default_project_root {
        let routing = state.gateway.get_model_routing().await;
        if !routing.is_empty() {
            let toml_content = format!(
                "[model_routing]\n{}",
                routing
                    .iter()
                    .map(|(k, v)| format!("{} = \"{}\"", k, v))
                    .collect::<Vec<_>>()
                    .join("\n")
            );
            let path = root.join(".swx/model_routing.toml");
            if let Err(e) = std::fs::write(&path, &toml_content) {
                tracing::warn!(path = %path.display(), error = %e, "failed to persist model routing");
            }
        }
    }

    Ok(Json(
        serde_json::json!({ "ok": true, "agent": body.agent, "model": body.model }),
    ))
}

async fn get_model_tiers(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    match state.gateway.get_model_tiers().await {
        Some(tiers) => Json(serde_json::json!({
            "cheap": tiers.cheap,
            "expensive": tiers.expensive,
        })),
        None => Json(serde_json::json!(null)),
    }
}

#[derive(Deserialize)]
struct SetTiersRequest {
    cheap: String,
    expensive: String,
}

async fn set_model_tiers(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SetTiersRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if body.cheap.is_empty() || body.expensive.is_empty() {
        return Err(ApiError::bad_request(
            "cheap and expensive must be non-empty",
        ));
    }
    tracing::info!(cheap = %body.cheap, expensive = %body.expensive, "hot-reloading model tiers");
    state
        .gateway
        .set_model_tiers(ModelTiers {
            cheap: body.cheap.clone(),
            expensive: body.expensive.clone(),
        })
        .await;
    Ok(Json(
        serde_json::json!({ "ok": true, "cheap": body.cheap, "expensive": body.expensive }),
    ))
}

/// GET /api/cost — session LLM cost summary.
async fn get_cost(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let microcents = state.gateway.session_cost_microcents();
    let dollars = state.gateway.session_cost_dollars();
    let tokens = state.gateway.session_tokens_used();
    Json(serde_json::json!({
        "session_cost_dollars": dollars,
        "session_cost_microcents": microcents,
        "session_tokens_used": tokens,
    }))
}

async fn health(State(state): State<Arc<AppState>>) -> Json<HealthJson> {
    Json(HealthJson {
        running: true,
        uptime_seconds: state.start_time.elapsed().as_secs(),
        active_agents: state.registered_agents.len(),
    })
}

async fn list_tasks(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListTasksQuery>,
) -> Result<Json<Vec<TaskJson>>, ApiError> {
    let project = match params.project_id.as_deref().filter(|s| !s.is_empty()) {
        Some(pid) => Some(
            ProjectId::from_string(pid)
                .map_err(|e| ApiError::bad_request(format!("invalid project_id: {e}")))?,
        ),
        None => None,
    };

    let state_filter = params.state.as_deref().filter(|s| !s.is_empty());

    let tasks = state
        .store
        .list_tasks(project.as_ref(), state_filter)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    Ok(Json(tasks.iter().map(task_to_json).collect()))
}

async fn get_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<TaskJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = state
        .store
        .get_task(&task_id)
        .await
        .map_err(|_| ApiError::not_found("task not found"))?;

    Ok(Json(task_to_json(&task)))
}

async fn create_task(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateTaskRequest>,
) -> Result<(StatusCode, Json<CreateTaskResponse>), ApiError> {
    let project_id = match req.project_id.as_deref().filter(|s| !s.is_empty()) {
        Some(pid) => ProjectId::from_string(pid)
            .map_err(|e| ApiError::bad_request(format!("invalid project_id: {e}")))?,
        None => ProjectId::new(),
    };

    let title = req
        .title
        .unwrap_or_else(|| req.description.chars().take(60).collect());

    let mut task = Task::new(title, req.description.clone(), project_id);
    let task_id = task.id;

    // Resolve project path: explicit > default > none
    let project_path = match req.project_path.as_deref().filter(|s| !s.is_empty()) {
        Some(pp) => {
            let path = PathBuf::from(pp);
            if !path.exists() {
                return Err(ApiError::bad_request(format!(
                    "project_path '{}' does not exist",
                    pp
                )));
            }
            let canonical = path.canonicalize().unwrap_or(path);
            // Verify it's a git repository
            if !canonical.join(".git").exists() {
                // Check if it's inside a git worktree (git rev-parse --git-dir succeeds)
                let git_check = std::process::Command::new("git")
                    .args(["rev-parse", "--git-dir"])
                    .current_dir(&canonical)
                    .output();
                match git_check {
                    Ok(out) if out.status.success() => {}
                    _ => {
                        return Err(ApiError::bad_request(format!(
                            "project_path '{}' is not a git repository. Initialize with 'git init' first.",
                            pp
                        )));
                    }
                }
            }
            Some(canonical)
        }
        None => state.default_project_root.clone(),
    };

    // Store per-task project root for Conductor
    if let Some(ref pp) = project_path {
        let mut roots = state.task_project_roots.lock().await;
        roots.insert(task_id, pp.clone());
    }

    // Persist project_path on the task so it survives daemon restarts
    task.project_path = project_path;

    {
        state
            .store
            .insert_task(&task)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::TaskAssign,
        task_id,
        MessagePayload::TaskAssign {
            description: req.description,
            worktree_path: None,
        },
    );
    state
        .conductor_tx
        .send(msg)
        .await
        .map_err(|_| ApiError::internal("conductor channel closed"))?;

    Ok((
        StatusCode::CREATED,
        Json(CreateTaskResponse {
            task_id: task_id.to_string(),
            state: "created".into(),
        }),
    ))
}

async fn get_task_diff(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<DiffJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    // Get task and its branch info
    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };

    // Resolve branch: task's own branch, then parent's branch
    let branch = task.branch.clone();
    // Async parent branch lookup
    let branch = if branch.is_some() {
        branch
    } else if let Some(parent_id) = task.parent_id {
        state
            .store
            .get_task(&parent_id)
            .await
            .ok()
            .and_then(|p| p.branch)
    } else {
        None
    };

    // Determine repository root
    let repo_root = {
        let per_task = {
            let roots = state.task_project_roots.lock().await;
            roots.get(&task_id).cloned()
        };
        per_task
            .or_else(|| task.project_path.clone())
            .or_else(|| state.default_project_root.clone())
            .or_else(|| std::env::current_dir().ok())
            .ok_or_else(|| ApiError::internal("cannot determine project root".to_string()))?
    };

    // Prefer the task's own worktree directory. Fall back to the parent's
    // worktree only for legacy shared-worktree runs.
    let task_worktree_dir = repo_root.join(".worktrees").join(task_id.to_string());
    let legacy_parent_worktree_dir = task
        .parent_id
        .map(|parent_id| repo_root.join(".worktrees").join(parent_id.to_string()));
    let worktree_dir = if task_worktree_dir.exists() {
        task_worktree_dir
    } else if let Some(parent_dir) = legacy_parent_worktree_dir {
        parent_dir
    } else {
        task_worktree_dir
    };

    let mut diff = String::new();
    let mut stat = String::new();

    // Strategy 1: If we have a branch name, diff branch vs merge-base
    if let Some(ref branch_name) = branch {
        diff = swx_git::ops::diff_branch(&repo_root, branch_name)
            .await
            .unwrap_or_default();
        stat = swx_git::ops::diff_branch_stat(&repo_root, branch_name)
            .await
            .unwrap_or_default();
    }

    // Strategy 2: If branch diff is empty but worktree exists, diff worktree vs HEAD
    if diff.is_empty() && worktree_dir.exists() {
        // Try the worktree's own branch diff against the repo default branch
        if let Ok(wt_branch) =
            swx_git::ops::git(&worktree_dir, &["rev-parse", "--abbrev-ref", "HEAD"]).await
        {
            let wt_branch = wt_branch.trim();
            if !wt_branch.is_empty() && wt_branch != "master" && wt_branch != "main" {
                if let Ok(default_branch) = swx_git::ops::default_branch(&repo_root).await {
                    let diff_range = format!("{default_branch}...HEAD");
                    diff = swx_git::ops::git(&worktree_dir, &["diff", &diff_range])
                        .await
                        .unwrap_or_default();
                    stat = swx_git::ops::git(&worktree_dir, &["diff", "--stat", &diff_range])
                        .await
                        .unwrap_or_default();
                }
            }
        }
    }

    // If no committed diff, check for uncommitted changes in the worktree
    if diff.is_empty() && worktree_dir.exists() {
        // Show all changes: staged + unstaged + untracked
        let uncommitted = swx_git::ops::git(&worktree_dir, &["diff", "HEAD"])
            .await
            .unwrap_or_default();
        let untracked = swx_git::ops::git(
            &worktree_dir,
            &["ls-files", "--others", "--exclude-standard"],
        )
        .await
        .unwrap_or_default();

        if !uncommitted.is_empty() || !untracked.is_empty() {
            let mut parts = Vec::new();
            if !uncommitted.is_empty() {
                parts.push(uncommitted);
            }
            // Show untracked files as pseudo-diff
            for file in untracked.lines().filter(|l| !l.is_empty()) {
                let file_path = worktree_dir.join(file);
                if let Ok(content) = std::fs::read_to_string(&file_path) {
                    let lines: Vec<String> = content.lines().map(|l| format!("+{}", l)).collect();
                    parts.push(format!(
                        "diff --git a/{f} b/{f}\nnew file mode 100644\n--- /dev/null\n+++ b/{f}\n@@ -0,0 +1,{n} @@\n{body}",
                        f = file,
                        n = lines.len(),
                        body = lines.join("\n"),
                    ));
                }
            }
            diff = parts.join("\n");
            stat = "(uncommitted changes in worktree)".to_string();
        }
    }

    // Scope diff to only files this task touched (from artifact outputs)
    if !task.outputs.is_empty() && !diff.is_empty() {
        let task_files: std::collections::HashSet<String> = task
            .outputs
            .iter()
            .map(|a| a.path.to_string_lossy().to_string())
            .collect();

        // Parse diff into per-file sections and keep only matching ones
        let mut scoped_parts = Vec::new();
        for section in diff.split("\ndiff --git ") {
            // Extract filename from "a/path b/path" line
            let first_line = section.lines().next().unwrap_or("");
            let matches = task_files.iter().any(|f| first_line.contains(f));
            if matches {
                scoped_parts.push(format!("diff --git {}", section));
            }
        }
        // Also check the very first section (no leading newline in split)
        if !scoped_parts.is_empty() {
            diff = scoped_parts.join("\n");
        } else if !task_files.is_empty() {
            // Task has artifacts but none matched the diff — show file list instead
            let file_list = task_files.into_iter().collect::<Vec<_>>().join("\n");
            diff = format!("Files modified by this task:\n{}", file_list);
        }

        // Re-generate stat to match scoped diff
        let scoped_file_count = diff.lines().filter(|l| l.starts_with("diff --git")).count();
        if scoped_file_count > 0 && stat != "(uncommitted changes in worktree)" {
            stat = format!(
                "{} files changed (scoped to task artifacts)",
                scoped_file_count
            );
        }
    }

    // Count files changed from diff output
    let files_changed = if stat.contains("uncommitted") || stat.contains("scoped to task") {
        diff.lines().filter(|l| l.starts_with("diff --git")).count()
    } else {
        stat.lines().filter(|line| line.contains('|')).count()
    };

    // Truncate large diffs to prevent browser hangs (max 500KB)
    const MAX_DIFF_BYTES: usize = 500_000;
    if diff.len() > MAX_DIFF_BYTES {
        // Find a safe cut point (don't split mid-line)
        let cut = diff[..MAX_DIFF_BYTES].rfind('\n').unwrap_or(MAX_DIFF_BYTES);
        diff = format!(
            "{}\n\n... truncated ({} files, {} total bytes — showing first {}KB) ...",
            &diff[..cut],
            files_changed,
            diff.len(),
            MAX_DIFF_BYTES / 1024
        );
    }

    Ok(Json(DiffJson {
        task_id: id,
        branch,
        diff,
        stat,
        files_changed,
    }))
}

async fn get_task_report(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<ReportJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let _task = state
        .store
        .get_task(&task_id)
        .await
        .map_err(|_| ApiError::not_found("task not found"))?;

    let messages = state
        .store
        .get_messages_for_task(&task_id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let entries: Vec<MessageJson> = messages
        .iter()
        .map(|m| MessageJson {
            id: m.id.to_string(),
            from_agent: m.from.to_string(),
            to_agent: m.to.to_string(),
            kind: format!("{:?}", m.kind),
            payload: serde_json::to_string(&m.payload).unwrap_or_default(),
            timestamp: m.timestamp.to_rfc3339(),
        })
        .collect();

    Ok(Json(ReportJson {
        task_id: id,
        messages: entries,
    }))
}

/// Returns full messages for a task with parsed (structured) payloads.
/// Used by the dashboard's expandable timeline rows.
async fn get_task_messages(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vec<RichMessageJson>>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let _task = state
        .store
        .get_task(&task_id)
        .await
        .map_err(|_| ApiError::not_found("task not found"))?;

    let messages = state
        .store
        .get_messages_for_task(&task_id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let entries: Vec<RichMessageJson> = messages
        .iter()
        .map(|m| RichMessageJson {
            id: m.id.to_string(),
            from_agent: m.from.to_string(),
            to_agent: m.to.to_string(),
            kind: format!("{:?}", m.kind),
            payload: serde_json::to_value(&m.payload).unwrap_or(serde_json::Value::Null),
            timestamp: m.timestamp.to_rfc3339(),
        })
        .collect();

    Ok(Json(entries))
}

async fn veto_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<VetoRequest>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;
    let reason = req.reason.unwrap_or_else(|| "vetoed by arbiter".into());

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_veto_task(&task) {
        return Err(ApiError::conflict(format!(
            "cannot veto task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Veto {
            reason: reason.clone(),
            revert: false,
        }),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} placed on arbiter hold: {reason}"),
    }))
}

async fn approve_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_approve_review(&task) {
        return Err(ApiError::conflict(format!(
            "cannot approve task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Approve),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} approved"),
    }))
}

async fn lift_veto(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_lift_veto(&task) {
        return Err(ApiError::conflict(format!(
            "cannot lift veto on task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::LiftVeto),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("veto lifted on task {task_id}"),
    }))
}

async fn reject_task_review(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<RejectReviewRequest>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_reject_review(&task) {
        return Err(ApiError::conflict(format!(
            "cannot reject task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Reject {
            reason: req.reason.clone(),
        }),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} rejected: {}", req.reason),
    }))
}

// ── Task Intervention Endpoints ──────────────────────────────────────

async fn pause_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_pause_task(&task) {
        return Err(ApiError::conflict(format!(
            "cannot pause task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Pause),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} paused"),
    }))
}

async fn resume_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };
    let current_state = format!("{:?}", task.state);

    if !can_user_resume_task(&task) {
        return Err(ApiError::conflict(format!(
            "cannot resume task in state {current_state}"
        )));
    }

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::ArbiterCommand,
        task.id,
        MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Resume),
    );
    let _ = state.conductor_tx.send(msg).await;

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} resumed"),
    }))
}

async fn send_feedback(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<FeedbackRequest>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let mut task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };

    // Append human feedback to task description
    task.description
        .push_str(&format!("\n\n[HUMAN FEEDBACK]: {}", req.message));
    task.updated_at = chrono::Utc::now();

    {
        state
            .store
            .update_task(&task)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    }

    // If task is in an active state, re-dispatch to conductor so the agent
    // picks up the feedback on the next iteration.
    let should_redispatch = matches!(
        &task.state,
        TaskState::InProgress | TaskState::Assigned | TaskState::Amending { .. }
    );

    if should_redispatch {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::TaskAssign,
            task.id,
            MessagePayload::TaskAssign {
                description: task.description.clone(),
                worktree_path: None,
            },
        );
        let _ = state.conductor_tx.send(msg).await;
    }

    Ok(Json(AckJson {
        success: true,
        message: format!("feedback sent to task {task_id}"),
    }))
}

async fn cancel_task(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    let task_id = TaskId::from_string(&id)
        .map_err(|e| ApiError::bad_request(format!("invalid task_id: {e}")))?;

    let mut task = {
        state
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| ApiError::not_found("task not found"))?
    };

    task.transition(TaskState::Cancelled)
        .map_err(|_| ApiError::conflict(format!("cannot cancel task in state {:?}", task.state)))?;

    {
        state
            .store
            .update_task(&task)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    }

    Ok(Json(AckJson {
        success: true,
        message: format!("task {task_id} cancelled"),
    }))
}

// ── Task Graph DAG (PRD §8.2) ────────────────────────────────────────

async fn task_graph(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListTasksQuery>,
) -> Result<Json<TaskGraphJson>, ApiError> {
    let project = match params.project_id.as_deref().filter(|s| !s.is_empty()) {
        Some(pid) => Some(
            ProjectId::from_string(pid)
                .map_err(|e| ApiError::bad_request(format!("invalid project_id: {e}")))?,
        ),
        None => None,
    };

    let tasks = state
        .store
        .list_tasks(project.as_ref(), None)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let nodes: Vec<TaskGraphNode> = tasks
        .iter()
        .map(|t| TaskGraphNode {
            id: t.id.to_string(),
            title: t.title.clone(),
            state: state_label(&t.state),
            agent: t.agent.as_ref().map(|a| strip_at(&a.to_string())),
        })
        .collect();

    let mut edges = Vec::new();
    for task in &tasks {
        let from_id = task.id.to_string();
        // Parent → child edges
        if let Some(parent) = task.parent_id {
            edges.push(TaskGraphEdge {
                from: parent.to_string(),
                to: from_id.clone(),
                kind: "parent".to_string(),
            });
        }
        for dep in &task.depends_on {
            edges.push(TaskGraphEdge {
                from: dep.to_string(),
                to: from_id.clone(),
                kind: "depends_on".to_string(),
            });
        }
        for blocked in &task.blocks {
            edges.push(TaskGraphEdge {
                from: from_id.clone(),
                to: blocked.to_string(),
                kind: "blocks".to_string(),
            });
        }
    }

    Ok(Json(TaskGraphJson { nodes, edges }))
}

async fn list_agents(State(state): State<Arc<AppState>>) -> Json<Vec<AgentJson>> {
    // Get per-agent token usage from the gateway (tracks ALL LLM calls, not just task-owning agents)
    let agent_tokens = state.gateway.agent_token_usage().await;

    let mut agents = Vec::new();
    for id in state.registered_agents.iter() {
        let name = id.to_string();
        let name = name.strip_prefix('@').unwrap_or(&name).to_string();
        let metrics = state.store.get_agent_metrics(id).await.ok();

        let (total, completed) = match &metrics {
            Some(m) if m.total_tasks > 0 => (m.total_tasks, m.tasks_completed),
            _ => {
                let (msg_count, task_count) = state
                    .store
                    .get_agent_message_activity(&name)
                    .await
                    .unwrap_or((0, 0));
                (task_count, msg_count)
            }
        };

        let gateway_tokens = agent_tokens.get(&name).copied().unwrap_or(0);
        let task_tokens = metrics.as_ref().map(|m| m.tokens_used).unwrap_or(0);
        let tokens = if gateway_tokens > 0 {
            gateway_tokens
        } else {
            task_tokens
        };

        agents.push(AgentJson {
            agent_id: name,
            pool: format!("{:?}", id.pool()).to_lowercase(),
            tasks_completed: metrics
                .as_ref()
                .map(|m| m.tasks_completed)
                .unwrap_or(completed),
            tasks_in_progress: metrics.as_ref().map(|m| m.tasks_in_progress).unwrap_or(0),
            tasks_failed: metrics.as_ref().map(|m| m.tasks_failed).unwrap_or(0),
            total_tasks: metrics
                .as_ref()
                .filter(|m| m.total_tasks > 0)
                .map(|m| m.total_tasks)
                .unwrap_or(total),
            tokens_used: tokens,
            avg_tokens_per_task: metrics.as_ref().map(|m| m.avg_tokens_per_task).unwrap_or(0),
            success_rate: metrics
                .as_ref()
                .filter(|m| m.total_tasks > 0)
                .map(|m| m.success_rate)
                .unwrap_or(0.0),
        });
    }
    Json(agents)
}

async fn agent_metrics(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AgentMetricsJson>, ApiError> {
    let agent_id: AgentId = id
        .parse()
        .map_err(|e| ApiError::bad_request(format!("invalid agent_id: {e}")))?;

    let metrics = state
        .store
        .get_agent_metrics(&agent_id)
        .await
        .map_err(|e| ApiError::internal(format!("metrics query error: {e}")))?;

    Ok(Json(AgentMetricsJson {
        agent_id: id,
        tasks_completed: metrics.tasks_completed,
        tasks_in_progress: metrics.tasks_in_progress,
        tasks_failed: metrics.tasks_failed,
        total_tasks: metrics.total_tasks,
        tokens_used: metrics.tokens_used,
        avg_tokens_per_task: metrics.avg_tokens_per_task,
        success_rate: metrics.success_rate,
    }))
}

async fn memory_search(
    State(state): State<Arc<AppState>>,
    Query(params): Query<MemorySearchQuery>,
) -> Result<Json<Vec<EpisodeJson>>, ApiError> {
    let limit = params.limit.unwrap_or(20);
    let project_id = params
        .project_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("*");

    let episodic = swx_memory::EpisodicStore::new(state.store.clone())
        .map_err(|e| ApiError::internal(format!("episodic store error: {e}")))?;

    // Use recent episodes filtered by query terms in lesson text
    let episodes = episodic
        .recent("*", project_id, limit * 5)
        .await
        .map_err(|e| ApiError::internal(format!("episode query error: {e}")))?;

    let query_lower = params.q.to_lowercase();
    let results: Vec<EpisodeJson> = episodes
        .iter()
        .filter(|ep| {
            ep.generalizable_lesson
                .as_deref()
                .unwrap_or("")
                .to_lowercase()
                .contains(&query_lower)
                || ep.agent_id.to_lowercase().contains(&query_lower)
                || ep.task_id.to_lowercase().contains(&query_lower)
        })
        .take(limit)
        .map(|ep| {
            let outcome = match &ep.outcome {
                swx_memory::Outcome::Pass => "pass".to_string(),
                swx_memory::Outcome::Fail { reason, stage } => {
                    format!("fail:{reason}:{stage}")
                }
            };
            EpisodeJson {
                id: ep.id.clone(),
                task_id: ep.task_id.clone(),
                agent_id: ep.agent_id.clone(),
                outcome,
                created_at: ep.created_at.to_rfc3339(),
                generalizable_lesson: ep.generalizable_lesson.clone().unwrap_or_default(),
            }
        })
        .collect();

    Ok(Json(results))
}

// ── Memory Browse (PRD §8.2) ─────────────────────────────────────────

async fn memory_browse(
    State(state): State<Arc<AppState>>,
    Query(params): Query<MemoryBrowseQuery>,
) -> Result<Json<BrowseResponse>, ApiError> {
    let limit = params.limit.unwrap_or(20);
    let offset = params.offset.unwrap_or(0);

    let episodes = state
        .store
        .browse_episodes(
            params.agent_id.as_deref(),
            params.project_id.as_deref(),
            params.outcome.as_deref(),
            params.after.as_deref(),
            params.before.as_deref(),
            limit,
            offset,
        )
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let total = state
        .store
        .count_episodes()
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let json_episodes: Vec<BrowseEpisodeJson> = episodes
        .into_iter()
        .map(|ep| BrowseEpisodeJson {
            id: ep.id,
            task_id: ep.task_id,
            agent_id: ep.agent_id,
            project_id: ep.project_id,
            outcome: ep.outcome.clone(),
            what_worked: serde_json::from_str(&ep.what_worked).unwrap_or_default(),
            what_failed: serde_json::from_str(&ep.what_failed).unwrap_or_default(),
            root_cause: ep.root_cause,
            strategy_for_next: ep.strategy_for_next,
            generalizable_lesson: ep.generalizable_lesson,
            tools_used: serde_json::from_str(&ep.tools_used).unwrap_or_default(),
            skills_invoked: serde_json::from_str(&ep.skills_invoked).unwrap_or_default(),
            tokens_used: ep.tokens_used,
            duration_ms: ep.duration_ms,
            consolidated: ep.consolidated,
            created_at: ep.created_at,
        })
        .collect();

    Ok(Json(BrowseResponse {
        episodes: json_episodes,
        total,
        limit,
        offset,
    }))
}

async fn list_skills(State(state): State<Arc<AppState>>) -> Json<Vec<SkillJson>> {
    // Snapshot in-memory skill data first, then release the RwLock guard
    // before any async awaits (the std::sync guard is !Send).
    let in_memory_skills: Vec<InMemorySkillRow> = {
        let registry = state.skill_registry.read().unwrap();
        registry
            .all()
            .into_iter()
            .map(|s| {
                (
                    s.id.clone(),
                    s.name.clone(),
                    s.description.clone(),
                    s.owner.clone(),
                    s.version,
                    s.invocation_count,
                    s.success_rate,
                )
            })
            .collect()
    };

    // Load persisted stats from SQLite. Build a lookup map by skill_id.
    let persisted: HashMap<String, (u64, u64, Option<String>)> = {
        state
            .store
            .get_skill_stats()
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|(id, count, success, last)| (id, (count, success, last)))
            .collect()
    };

    let skills: Vec<SkillJson> = in_memory_skills
        .into_iter()
        .map(
            |(id, name, description, owner, version, in_mem_count_u32, in_mem_rate)| {
                // Merge: SQLite persisted counts + in-memory session counts.
                let in_mem_count = in_mem_count_u32 as u64;
                let (db_count, db_success, last_invoked) =
                    persisted.get(&id).cloned().unwrap_or((0, 0, None));
                let total_count = db_count + in_mem_count;

                // Compute merged success rate. In-memory success_rate is an exponential
                // moving average over in_mem_count invocations; db stores absolute counts.
                // total_success = db_success + (in_mem_rate * in_mem_count)
                let success_rate = if total_count > 0 {
                    let in_mem_success = in_mem_rate
                        .map(|r| (r * in_mem_count as f32).round() as u64)
                        .unwrap_or(0);
                    let total_success = db_success + in_mem_success;
                    Some(total_success as f64 / total_count as f64)
                } else {
                    None
                };

                SkillJson {
                    id,
                    name,
                    description,
                    owner,
                    version,
                    invocation_count: total_count,
                    success_rate,
                    last_invoked_at: last_invoked,
                }
            },
        )
        .collect();
    Json(skills)
}

// ── Projects ─────────────────────────────────────────────────────────

#[derive(Serialize)]
struct ProjectJson {
    id: String,
    name: String,
    root_path: String,
    languages: Vec<String>,
    repos: Vec<String>,
    created_at: String,
}

async fn list_projects(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<ProjectJson>>, ApiError> {
    let projects = state
        .store
        .list_projects()
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let json: Vec<ProjectJson> = projects
        .into_iter()
        .map(|p| ProjectJson {
            id: p.id.to_string(),
            name: p.name,
            root_path: p.root_path,
            languages: p.languages,
            repos: p.repos,
            created_at: p.created_at,
        })
        .collect();

    Ok(Json(json))
}

async fn list_evolutions(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListEvolutionsQuery>,
) -> Result<Json<Vec<EvolutionJson>>, ApiError> {
    let limit = params.limit.unwrap_or(50);

    let rows = match params.status.as_deref().filter(|s| !s.is_empty()) {
        Some(status) => state.store.list_evolutions_by_status(status, limit).await,
        None => state.store.list_all_evolutions(limit).await,
    }
    .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let evolutions: Vec<EvolutionJson> = rows
        .iter()
        .map(|r| EvolutionJson {
            id: r.id.clone(),
            kind: r.kind.clone(),
            target: r.target.clone(),
            reason: r.reason.clone(),
            safety_tier: r.safety_tier.clone(),
            status: r.status.clone(),
            pre_score: r.pre_score,
            post_score: r.post_score,
            created_at: r.created_at.clone(),
            applied_at: r.applied_at.clone(),
        })
        .collect();

    Ok(Json(evolutions))
}

async fn approve_evolution(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    // Validate status
    {
        let row = state
            .store
            .get_evolution(&id)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?
            .ok_or_else(|| ApiError::not_found(format!("evolution '{id}' not found")))?;

        if row.status != "proposed" && row.status != "testing" {
            return Err(ApiError::conflict(format!(
                "cannot approve evolution in status '{}' (must be 'proposed' or 'testing')",
                row.status
            )));
        }
    }

    // Route through conductor for actual file application
    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Conductor,
        MessageKind::EvolutionApprove,
        TaskId::new(),
        MessagePayload::EvolutionApprove {
            evolution_id: id.clone(),
        },
    );
    state
        .conductor_tx
        .send(msg)
        .await
        .map_err(|_| ApiError::internal("conductor channel closed".to_string()))?;

    Ok(Json(AckJson {
        success: true,
        message: format!("evolution {id} approved (applying via conductor)"),
    }))
}

// ── Event history endpoint ───────────────────────────────────────────

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecoveryVerdictTone {
    Healthy,
    Recovering,
    NeedsIntervention,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct RecoveryVerdict {
    pub tone: RecoveryVerdictTone,
    pub label: String,
    pub summary: String,
    pub reasons: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Default)]
pub struct RecoveryVerdictPolicy {
    pub max_healthy_retrying_tasks: usize,
    pub max_healthy_blocked_tasks: usize,
    pub max_healthy_manual_intervention_tasks: usize,
    pub max_healthy_budget_exhausted_tasks: usize,
}

impl From<swx_core::config::RecoveryConfig> for RecoveryVerdictPolicy {
    fn from(value: swx_core::config::RecoveryConfig) -> Self {
        Self {
            max_healthy_retrying_tasks: value.max_healthy_retrying_tasks,
            max_healthy_blocked_tasks: value.max_healthy_blocked_tasks,
            max_healthy_manual_intervention_tasks: value.max_healthy_manual_intervention_tasks,
            max_healthy_budget_exhausted_tasks: value.max_healthy_budget_exhausted_tasks,
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct RecoverySummary {
    pub generated_at: String,
    pub window_events: usize,
    pub retry_resumed_count: usize,
    pub budget_exhausted_count: usize,
    pub gate3_failed_count: usize,
    pub gate6_failed_count: usize,
    pub unblocked_count: usize,
    pub replanning_count: usize,
    pub auto_resumed_count: usize,
    pub current_retrying_tasks: usize,
    pub current_manual_intervention_tasks: usize,
    pub current_blocked_tasks: usize,
    pub current_budget_exhausted_tasks: usize,
    pub policy: RecoveryVerdictPolicy,
    pub verdict: RecoveryVerdict,
}

fn derive_recovery_verdict(
    summary: &RecoverySummary,
    policy: &RecoveryVerdictPolicy,
) -> RecoveryVerdict {
    let mut reasons = Vec::new();

    if summary.current_manual_intervention_tasks > policy.max_healthy_manual_intervention_tasks {
        reasons.push(format!(
            "{} task(s) currently require human intervention (healthy max: {})",
            summary.current_manual_intervention_tasks, policy.max_healthy_manual_intervention_tasks
        ));
    }
    if summary.current_budget_exhausted_tasks > policy.max_healthy_budget_exhausted_tasks {
        reasons.push(format!(
            "{} task(s) are budget-exhausted right now (healthy max: {})",
            summary.current_budget_exhausted_tasks, policy.max_healthy_budget_exhausted_tasks
        ));
    }
    if summary.current_retrying_tasks > policy.max_healthy_retrying_tasks {
        reasons.push(format!(
            "{} task(s) are actively retrying (healthy max: {})",
            summary.current_retrying_tasks, policy.max_healthy_retrying_tasks
        ));
    }
    if summary.current_blocked_tasks > policy.max_healthy_blocked_tasks {
        reasons.push(format!(
            "{} task(s) remain blocked (healthy max: {})",
            summary.current_blocked_tasks, policy.max_healthy_blocked_tasks
        ));
    }

    if summary.current_manual_intervention_tasks > policy.max_healthy_manual_intervention_tasks {
        return RecoveryVerdict {
            tone: RecoveryVerdictTone::NeedsIntervention,
            label: "Needs intervention".into(),
            summary: format!(
                "{} task(s) still require human attention.",
                summary.current_manual_intervention_tasks
            ),
            reasons,
        };
    }

    if summary.current_retrying_tasks > policy.max_healthy_retrying_tasks
        || summary.current_blocked_tasks > policy.max_healthy_blocked_tasks
        || summary.current_budget_exhausted_tasks > policy.max_healthy_budget_exhausted_tasks
    {
        return RecoveryVerdict {
            tone: RecoveryVerdictTone::Recovering,
            label: "Recovering".into(),
            summary: format!(
                "{} retrying / {} blocked task(s) are still active.",
                summary.current_retrying_tasks, summary.current_blocked_tasks
            ),
            reasons,
        };
    }

    RecoveryVerdict {
        tone: RecoveryVerdictTone::Healthy,
        label: "Healthy under load".into(),
        summary: format!(
            "{} retries resumed and {} tasks unblocked in the current window.",
            summary.retry_resumed_count, summary.unblocked_count
        ),
        reasons,
    }
}

#[derive(Deserialize)]
struct RecoverySummaryQuery {
    limit: Option<usize>,
    task_id: Option<String>,
}

fn is_user_paused_blocked(state: &TaskState) -> bool {
    matches!(state, TaskState::Blocked { reason } if reason == "paused by user")
}

async fn recovery_summary(
    State(state): State<Arc<AppState>>,
    Query(params): Query<RecoverySummaryQuery>,
) -> Result<Json<RecoverySummary>, ApiError> {
    let limit = params.limit.unwrap_or(5000);
    let task_id_filter = params.task_id.as_deref();
    let events = state
        .store
        .get_recent_status_events(task_id_filter, limit)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    let tasks = if let Some(task_id) = task_id_filter {
        let parsed = swx_core::id::TaskId::from_string(task_id)
            .map_err(|_| ApiError::bad_request(format!("invalid task_id '{}'", task_id)))?;
        vec![state
            .store
            .get_task(&parsed)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?]
    } else {
        state
            .store
            .list_tasks(None, None)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?
    };

    let mut summary = RecoverySummary {
        generated_at: chrono::Utc::now().to_rfc3339(),
        window_events: events.len(),
        retry_resumed_count: 0,
        budget_exhausted_count: 0,
        gate3_failed_count: 0,
        gate6_failed_count: 0,
        unblocked_count: 0,
        replanning_count: 0,
        auto_resumed_count: 0,
        current_retrying_tasks: 0,
        current_manual_intervention_tasks: 0,
        current_blocked_tasks: 0,
        current_budget_exhausted_tasks: 0,
        policy: state
            .recovery_verdict_policy
            .read()
            .map(|policy| policy.clone())
            .unwrap_or_default(),
        verdict: RecoveryVerdict {
            tone: RecoveryVerdictTone::Healthy,
            label: String::new(),
            summary: String::new(),
            reasons: vec![],
        },
    };

    for event in events {
        let Some(state_value) = event.data.get("state").and_then(|value| value.as_str()) else {
            continue;
        };
        match state_value {
            "retry_resumed" => summary.retry_resumed_count += 1,
            "budget_exhausted" => summary.budget_exhausted_count += 1,
            "gate3_failed" => summary.gate3_failed_count += 1,
            "gate6_failed" => summary.gate6_failed_count += 1,
            "unblocked" => summary.unblocked_count += 1,
            "replanning" => summary.replanning_count += 1,
            "auto_resumed" => summary.auto_resumed_count += 1,
            _ => {}
        }
    }

    for task in tasks {
        if (task.amend_count > 0 || task.gate6_failure_count > 0)
            && !matches!(task.state, TaskState::Closed | TaskState::Cancelled)
        {
            summary.current_retrying_tasks += 1;
        }

        match &task.state {
            TaskState::Blocked { .. } if !is_user_paused_blocked(&task.state) => {
                summary.current_blocked_tasks += 1;
            }
            TaskState::BudgetExhausted { .. } => {
                summary.current_blocked_tasks += 1;
                summary.current_budget_exhausted_tasks += 1;
            }
            TaskState::ArbiterHold { .. } | TaskState::Escalated { .. } => {
                summary.current_manual_intervention_tasks += 1;
            }
            _ => {}
        }
    }

    summary.verdict = derive_recovery_verdict(&summary, &summary.policy);

    Ok(Json(summary))
}

#[derive(Deserialize)]
struct EventHistoryQuery {
    task_id: Option<String>,
    limit: Option<usize>,
}

async fn events_history(
    State(state): State<Arc<AppState>>,
    Query(params): Query<EventHistoryQuery>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let limit = params.limit.unwrap_or(200);
    let events = state
        .store
        .get_recent_status_events(params.task_id.as_deref(), limit)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let json_events: Vec<serde_json::Value> = events
        .into_iter()
        .map(|ev| {
            let mut data = ev.data;
            // Normalize agent IDs: strip '@' prefix for consistency with /api/agents
            if let Some(obj) = data.as_object_mut() {
                for key in &["agent_id", "to"] {
                    if let Some(serde_json::Value::String(val)) = obj.get_mut(*key) {
                        if let Some(stripped) = val.strip_prefix('@') {
                            *val = stripped.to_string();
                        }
                    }
                }
            }
            data
        })
        .collect();

    Ok(Json(json_events))
}

// ── SSE endpoints ───────────────────────────────────────────────────

async fn sse_events(
    State(state): State<Arc<AppState>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let mut rx = state.event_tx.subscribe();

    let stream = async_stream::stream! {
        while let Ok(msg) = rx.recv().await {
            // Build a rich event with state, detail, from, and to fields
            let (state_str, detail) = match &msg.payload {
                MessagePayload::Status { state, detail } => (state.clone(), detail.clone()),
                MessagePayload::TaskAssign { description, .. } => {
                    let summary: String = description.chars().take(80).collect();
                    (format!("task_assigned_to_{}", msg.to), Some(summary))
                }
                MessagePayload::Handoff(h) => {
                    let summary: String = h.summary.chars().take(120).collect();
                    ("handoff".to_string(), Some(summary))
                }
                MessagePayload::Feedback(f) => {
                    let summary: String = f.description.chars().take(120).collect();
                    ("feedback".to_string(), Some(summary))
                }
                MessagePayload::ReviewRequest { .. } => {
                    ("review_dispatched".to_string(), Some(format!("sent to @{}", msg.to)))
                }
                _ => (format!("{:?}", msg.kind), None),
            };
            let data = serde_json::json!({
                "agent_id": strip_at(&msg.from.to_string()),
                "to": strip_at(&msg.to.to_string()),
                "state": state_str,
                "detail": detail,
                "task_id": msg.task_ref.to_string(),
                "timestamp": msg.timestamp.to_rfc3339(),
                "message_id": msg.id.to_string(),
                "kind": format!("{:?}", msg.kind),
            });
            if let Ok(json) = serde_json::to_string(&data) {
                yield Ok(Event::default().event("agent_status").data(json));
            }
        }
    };

    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(std::time::Duration::from_secs(5))
            .text("ping"),
    )
}

async fn sse_task_events(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let mut rx = state.event_tx.subscribe();
    let task_id = id;

    let stream = async_stream::stream! {
        while let Ok(msg) = rx.recv().await {
            if msg.task_ref.to_string() == task_id {
                let state_str = match &msg.payload {
                    MessagePayload::Status { state, .. } => state.clone(),
                    _ => format!("{:?}", msg.kind),
                };
                let data = serde_json::json!({
                    "agent_id": strip_at(&msg.from.to_string()),
                    "state": state_str,
                    "task_id": msg.task_ref.to_string(),
                    "timestamp": msg.timestamp.to_rfc3339(),
                });
                if let Ok(json) = serde_json::to_string(&data) {
                    yield Ok(Event::default().event("task_event").data(json));
                }
            }
        }
    };

    Sse::new(stream).keep_alive(KeepAlive::default())
}

// ── SSE stream for live LLM events (StreamFanOut) ─────────────────

/// SSE endpoint for all streaming LLM events from all agents.
async fn sse_stream(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    sse_stream_inner(state, None)
}

/// SSE endpoint for streaming LLM events filtered to a specific agent.
async fn sse_stream_agent(
    State(state): State<Arc<AppState>>,
    Path(agent_id): Path<String>,
) -> impl IntoResponse {
    sse_stream_inner(state, Some(agent_id))
}

fn sse_stream_inner(
    state: Arc<AppState>,
    agent_filter: Option<String>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let fanout = state.stream_fanout.clone();

    let stream = async_stream::stream! {
        let mut rx = match fanout {
            Some(ref f) => f.subscribe(),
            None => {
                yield Ok(Event::default().event("error").data("{\"error\":\"stream fan-out not configured\"}"));
                return;
            }
        };

        loop {
            match rx.recv().await {
                Ok(stream_event) => {
                    if let Some(ref filter) = agent_filter {
                        let event_agent = match &stream_event {
                            swx_actors::streaming::StreamEvent::TextDelta { agent_id, .. } => agent_id,
                            swx_actors::streaming::StreamEvent::ToolCall { agent_id, .. } => agent_id,
                            swx_actors::streaming::StreamEvent::ToolResult { agent_id, .. } => agent_id,
                            swx_actors::streaming::StreamEvent::TurnComplete { agent_id, .. } => agent_id,
                            swx_actors::streaming::StreamEvent::RunComplete { agent_id, .. } => agent_id,
                            swx_actors::streaming::StreamEvent::Error { agent_id, .. } => agent_id,
                        };
                        if event_agent != filter {
                            continue;
                        }
                    }

                    let event_type = match &stream_event {
                        swx_actors::streaming::StreamEvent::TextDelta { .. } => "text_delta",
                        swx_actors::streaming::StreamEvent::ToolCall { .. } => "tool_call",
                        swx_actors::streaming::StreamEvent::ToolResult { .. } => "tool_result",
                        swx_actors::streaming::StreamEvent::TurnComplete { .. } => "turn_complete",
                        swx_actors::streaming::StreamEvent::RunComplete { .. } => "run_complete",
                        swx_actors::streaming::StreamEvent::Error { .. } => "error",
                    };

                    if let Ok(json) = serde_json::to_string(&stream_event) {
                        yield Ok(Event::default().event(event_type).data(json));
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                    let msg = serde_json::json!({"warning": format!("lagged {n} events")});
                    if let Ok(json) = serde_json::to_string(&msg) {
                        yield Ok(Event::default().event("warning").data(json));
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                    break;
                }
            }
        }
    };

    Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(std::time::Duration::from_secs(5))
            .text("ping"),
    )
}

// ── WebSocket terminal endpoints ────────────────────────────────────

/// WebSocket endpoint for streaming all agent events (PRD §8.2).
/// Clients connect to `/ws/terminal` and receive all StreamEvents as JSON.
async fn ws_terminal_all(
    State(state): State<Arc<AppState>>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_terminal(socket, state, None))
}

/// WebSocket endpoint for streaming events from a specific agent.
/// Clients connect to `/ws/terminal/{agent_id}` and receive only that agent's events.
async fn ws_terminal_agent(
    State(state): State<Arc<AppState>>,
    Path(agent_id): Path<String>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_terminal(socket, state, Some(agent_id)))
}

/// Handles a WebSocket connection by subscribing to StreamFanOut and forwarding events.
async fn handle_ws_terminal(
    mut socket: WebSocket,
    state: Arc<AppState>,
    agent_filter: Option<String>,
) {
    let fanout = match &state.stream_fanout {
        Some(f) => f,
        None => {
            // No fan-out configured; close with a reason
            let _ = socket
                .send(WsMessage::Text(
                    serde_json::json!({"error": "stream fan-out not configured"})
                        .to_string()
                        .into(),
                ))
                .await;
            return;
        }
    };

    let mut rx = fanout.subscribe();

    loop {
        tokio::select! {
            event = rx.recv() => {
                match event {
                    Ok(stream_event) => {
                        // Filter by agent_id if specified
                        if let Some(ref filter) = agent_filter {
                            let event_agent = match &stream_event {
                                swx_actors::streaming::StreamEvent::TextDelta { agent_id, .. } => agent_id,
                                swx_actors::streaming::StreamEvent::ToolCall { agent_id, .. } => agent_id,
                                swx_actors::streaming::StreamEvent::ToolResult { agent_id, .. } => agent_id,
                                swx_actors::streaming::StreamEvent::TurnComplete { agent_id, .. } => agent_id,
                                swx_actors::streaming::StreamEvent::RunComplete { agent_id, .. } => agent_id,
                                swx_actors::streaming::StreamEvent::Error { agent_id, .. } => agent_id,
                            };
                            if event_agent != filter {
                                continue;
                            }
                        }

                        if let Ok(json) = serde_json::to_string(&stream_event) {
                            if socket.send(WsMessage::Text(json.into())).await.is_err() {
                                break; // Client disconnected
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                        // Notify client about missed events
                        let msg = serde_json::json!({"warning": format!("lagged {n} events")});
                        if let Ok(json) = serde_json::to_string(&msg) {
                            let _ = socket.send(WsMessage::Text(json.into())).await;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                        break; // Channel closed
                    }
                }
            }
            // Handle incoming client messages (ping/pong, close)
            msg = socket.recv() => {
                match msg {
                    Some(Ok(WsMessage::Close(_))) | None => break,
                    Some(Ok(WsMessage::Ping(data))) => {
                        let _ = socket.send(WsMessage::Pong(data)).await;
                    }
                    _ => {} // Ignore text/binary from client
                }
            }
        }
    }
}

// ── WebSocket structured logs (PRD §15.2) ───────────────────────────

/// WebSocket endpoint for streaming structured logs from the event bus.
/// Forwards all conductor messages as structured JSON log entries.
async fn ws_logs(State(state): State<Arc<AppState>>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_logs(socket, state))
}

async fn handle_ws_logs(mut socket: WebSocket, state: Arc<AppState>) {
    let mut rx = state.event_tx.subscribe();

    loop {
        tokio::select! {
            event = rx.recv() => {
                match event {
                    Ok(msg) => {
                        let log_entry = serde_json::json!({
                            "timestamp": msg.timestamp.to_rfc3339(),
                            "from": msg.from.to_string(),
                            "to": msg.to.to_string(),
                            "kind": format!("{:?}", msg.kind),
                            "task_id": msg.task_ref.to_string(),
                            "message_id": msg.id.to_string(),
                        });
                        if let Ok(json) = serde_json::to_string(&log_entry) {
                            if socket.send(WsMessage::Text(json.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                        let msg = serde_json::json!({"warning": format!("lagged {n} log entries")});
                        if let Ok(json) = serde_json::to_string(&msg) {
                            let _ = socket.send(WsMessage::Text(json.into())).await;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
            msg = socket.recv() => {
                match msg {
                    Some(Ok(WsMessage::Close(_))) | None => break,
                    Some(Ok(WsMessage::Ping(data))) => {
                        let _ = socket.send(WsMessage::Pong(data)).await;
                    }
                    _ => {}
                }
            }
        }
    }
}

// ── Prometheus metrics endpoint (PRD §15.2) ─────────────────────────

/// Prometheus text format metrics endpoint.
/// Exports task counts, token usage, and agent health counters.
async fn prometheus_metrics(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    // Gather task counts by state (lock scope limited to sync work)
    let (by_state, total_tasks) = {
        let mut by_state: std::collections::HashMap<String, u64> = std::collections::HashMap::new();
        if let Ok(tasks) = state.store.list_tasks(None, None).await {
            for task in &tasks {
                *by_state.entry(state_label(&task.state)).or_default() += 1;
            }
        }
        let total_tasks: u64 = by_state.values().sum();
        (by_state, total_tasks)
    };
    // store guard dropped here — safe to .await below

    // Token usage from gateway
    let session_tokens = state.gateway.session_tokens_used();

    // Agent count
    let agent_count = state.registered_agents.len();

    // Cache stats (async)
    let cache_stats = state.gateway.cache_stats().await;

    // Build Prometheus text format
    let mut out = String::new();

    out.push_str("# HELP swx_tasks_total Total number of tasks.\n");
    out.push_str("# TYPE swx_tasks_total gauge\n");
    out.push_str(&format!("swx_tasks_total {total_tasks}\n"));

    out.push_str("# HELP swx_tasks_by_state Number of tasks by state.\n");
    out.push_str("# TYPE swx_tasks_by_state gauge\n");
    for (state_name, count) in &by_state {
        out.push_str(&format!(
            "swx_tasks_by_state{{state=\"{state_name}\"}} {count}\n"
        ));
    }

    out.push_str("# HELP swx_tokens_used_total Total tokens consumed in this session.\n");
    out.push_str("# TYPE swx_tokens_used_total counter\n");
    out.push_str(&format!("swx_tokens_used_total {session_tokens}\n"));

    out.push_str("# HELP swx_agents_registered Number of registered agents.\n");
    out.push_str("# TYPE swx_agents_registered gauge\n");
    out.push_str(&format!("swx_agents_registered {agent_count}\n"));

    out.push_str("# HELP swx_cache_hits_total LLM response cache hits.\n");
    out.push_str("# TYPE swx_cache_hits_total counter\n");
    out.push_str(&format!("swx_cache_hits_total {}\n", cache_stats.hits));
    out.push_str("# HELP swx_cache_misses_total LLM response cache misses.\n");
    out.push_str("# TYPE swx_cache_misses_total counter\n");
    out.push_str(&format!("swx_cache_misses_total {}\n", cache_stats.misses));

    (
        StatusCode::OK,
        [("content-type", "text/plain; version=0.0.4; charset=utf-8")],
        out,
    )
}

// ── Library endpoints ────────────────────────────────────────────────

#[derive(Deserialize)]
struct ListLibraryQuery {
    kind: Option<String>,
    status: Option<String>,
    limit: Option<usize>,
}

async fn list_library(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListLibraryQuery>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let limit = params.limit.unwrap_or(50);

    let mut rows = match params.status.as_deref().filter(|s| !s.is_empty()) {
        Some(status) => state
            .store
            .list_library_entries_by_status(status, limit)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?,
        None => state
            .store
            .list_all_library_entries(limit)
            .await
            .map_err(|e| ApiError::internal(format!("store error: {e}")))?,
    };

    if let Some(kind) = params.kind.as_deref().filter(|s| !s.is_empty()) {
        rows.retain(|r| r.kind == kind);
    }

    let json: Vec<serde_json::Value> = rows
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "kind": r.kind,
                "target": r.target,
                "context_tags": r.context_tags,
                "content_hash": r.content_hash,
                "source_project_id": r.source_project_id,
                "source_evolution_ids": r.source_evolution_ids,
                "evidence_score": r.evidence_score,
                "generalizability_score": r.generalizability_score,
                "adoption_count": r.adoption_count,
                "status": r.status,
                "promoted_at": r.promoted_at,
                "created_at": r.created_at,
            })
        })
        .collect();

    Ok(Json(json))
}

async fn show_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let row = state
        .store
        .get_library_entry(&id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?
        .ok_or_else(|| ApiError::not_found(format!("library entry '{id}' not found")))?;

    Ok(Json(serde_json::json!({
        "id": row.id,
        "kind": row.kind,
        "target": row.target,
        "context_tags": row.context_tags,
        "content_hash": row.content_hash,
        "source_project_id": row.source_project_id,
        "source_evolution_ids": row.source_evolution_ids,
        "evidence_score": row.evidence_score,
        "generalizability_score": row.generalizability_score,
        "adoption_count": row.adoption_count,
        "status": row.status,
        "promoted_at": row.promoted_at,
        "created_at": row.created_at,
    })))
}

async fn library_stats(
    State(state): State<Arc<AppState>>,
) -> Result<Json<swx_store::library::LibraryStats>, ApiError> {
    let stats = state
        .store
        .library_stats()
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;
    Ok(Json(stats))
}

async fn list_principles(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let rows = state
        .store
        .list_active_principles()
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let json: Vec<serde_json::Value> = rows
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "title": r.title,
                "body": r.body,
                "source_entry_ids": r.source_entry_ids,
                "confidence": r.confidence,
                "status": r.status,
                "created_at": r.created_at,
                "updated_at": r.updated_at,
            })
        })
        .collect();

    Ok(Json(json))
}

async fn list_adoptions(
    State(state): State<Arc<AppState>>,
    Path(project): Path<String>,
) -> Result<Json<Vec<serde_json::Value>>, ApiError> {
    let rows = state
        .store
        .list_adoptions_for_project(&project)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    let json: Vec<serde_json::Value> = rows
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "library_entry_id": r.library_entry_id,
                "project_id": r.project_id,
                "applied_at": r.applied_at,
                "local_evolution_id": r.local_evolution_id,
            })
        })
        .collect();

    Ok(Json(json))
}

async fn retire_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    state
        .store
        .get_library_entry(&id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?
        .ok_or_else(|| ApiError::not_found(format!("library entry '{id}' not found")))?;

    state
        .store
        .update_library_entry_status(&id, "retired", None)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    Ok(Json(AckJson {
        success: true,
        message: format!("library entry {id} retired"),
    }))
}

async fn promote_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    state
        .store
        .get_library_entry(&id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?
        .ok_or_else(|| ApiError::not_found(format!("library entry '{id}' not found")))?;

    let promoted_at = chrono::Utc::now().to_rfc3339();
    state
        .store
        .update_library_entry_status(&id, "promoted", Some(&promoted_at))
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    Ok(Json(AckJson {
        success: true,
        message: format!("library entry {id} promoted"),
    }))
}

async fn reject_library_entry(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<AckJson>, ApiError> {
    state
        .store
        .get_library_entry(&id)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?
        .ok_or_else(|| ApiError::not_found(format!("library entry '{id}' not found")))?;

    state
        .store
        .update_library_entry_status(&id, "rejected", None)
        .await
        .map_err(|e| ApiError::internal(format!("store error: {e}")))?;

    Ok(Json(AckJson {
        success: true,
        message: format!("library entry {id} rejected"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    use swx_core::id::ProjectId;
    use swx_llm::mock::{MockProvider, MockResponse};
    use tempfile::tempdir;

    async fn test_app_state() -> (Arc<AppState>, mpsc::Receiver<Message>) {
        let store = StoreProxy::new_in_memory().unwrap();
        let (conductor_tx, conductor_rx) = mpsc::channel(8);
        let (event_tx, _event_rx) = broadcast::channel(8);
        let mut gateway = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text("ok")]).with_cycling(true));
        gateway.add_provider("mock", mock);
        gateway.set_model_routing(HashMap::new()).await;
        let skills_dir = tempdir().unwrap();
        let registry = swx_memory::skills::SkillRegistry::load(skills_dir.path(), None).unwrap();

        let state = Arc::new(AppState {
            conductor_tx,
            event_tx,
            store,
            start_time: Instant::now(),
            gateway: Arc::new(gateway),
            registered_agents: Arc::new(vec![AgentId::Backend]),
            skill_registry: Arc::new(std::sync::RwLock::new(registry)),
            stream_fanout: None,
            task_project_roots: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
            default_project_root: None,
            recovery_verdict_policy: Arc::new(std::sync::RwLock::new(
                RecoveryVerdictPolicy::default(),
            )),
        });

        (state, conductor_rx)
    }

    async fn insert_task(state: &Arc<AppState>, task: &Task) {
        state.store.insert_task(task).await.unwrap();
    }

    #[tokio::test]
    async fn get_task_diff_fallback_uses_main_default_branch() {
        let store = StoreProxy::new_in_memory().unwrap();
        let (conductor_tx, _conductor_rx) = mpsc::channel(8);
        let (event_tx, _event_rx) = broadcast::channel(8);
        let mut gateway = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text("ok")]).with_cycling(true));
        gateway.add_provider("mock", mock);
        gateway.set_model_routing(HashMap::new()).await;
        let skills_dir = tempdir().unwrap();
        let registry = swx_memory::skills::SkillRegistry::load(skills_dir.path(), None).unwrap();

        let repo_dir = tempdir().unwrap();
        let repo = repo_dir.path().to_path_buf();
        swx_git::ops::git(&repo, &["init", "-b", "main"])
            .await
            .unwrap();
        swx_git::ops::git(&repo, &["config", "user.email", "test@example.com"])
            .await
            .unwrap();
        swx_git::ops::git(&repo, &["config", "user.name", "Test User"])
            .await
            .unwrap();
        std::fs::write(repo.join("app.ts"), "export const value = 1;\n").unwrap();
        swx_git::ops::git(&repo, &["add", "app.ts"]).await.unwrap();
        swx_git::ops::git(&repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let mut task = Task::new("diff".into(), "diff desc".into(), ProjectId::new());
        task.project_path = Some(repo.clone());
        store.insert_task(&task).await.unwrap();

        let worktree_dir = repo.join(".worktrees").join(task.id.to_string());
        swx_git::worktree::create(&repo, &worktree_dir, "task/test-diff")
            .await
            .unwrap();
        std::fs::write(worktree_dir.join("app.ts"), "export const value = 2;\n").unwrap();
        swx_git::ops::git(&worktree_dir, &["add", "app.ts"])
            .await
            .unwrap();
        swx_git::ops::git(&worktree_dir, &["commit", "-m", "change"])
            .await
            .unwrap();

        let state = Arc::new(AppState {
            conductor_tx,
            event_tx,
            store,
            start_time: Instant::now(),
            gateway: Arc::new(gateway),
            registered_agents: Arc::new(vec![AgentId::Backend]),
            skill_registry: Arc::new(std::sync::RwLock::new(registry)),
            stream_fanout: None,
            task_project_roots: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
            default_project_root: Some(repo.clone()),
            recovery_verdict_policy: Arc::new(std::sync::RwLock::new(
                RecoveryVerdictPolicy::default(),
            )),
        });

        let Json(diff) = get_task_diff(State(state), Path(task.id.to_string()))
            .await
            .unwrap();
        assert_eq!(diff.branch, None);
        assert!(diff.diff.contains("app.ts"));
        assert!(diff.files_changed >= 1);
    }

    #[tokio::test]
    async fn pause_task_sends_arbiter_pause_without_local_state_mutation() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new("pause".into(), "pause desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = pause_task(State(state.clone()), Path(task.id.to_string()))
            .await
            .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Pause)
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::InProgress));
    }

    #[tokio::test]
    async fn resume_task_sends_arbiter_resume_for_legacy_user_pause() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new("resume".into(), "resume desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::Blocked {
            reason: "paused by user".into(),
        });
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = resume_task(State(state.clone()), Path(task.id.to_string()))
            .await
            .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Resume)
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::Blocked { .. }));
    }

    #[tokio::test]
    async fn resume_task_rejects_dependency_blocked_task() {
        let (state, _conductor_rx) = test_app_state().await;
        let mut task = Task::new("blocked".into(), "blocked desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        insert_task(&state, &task).await;

        let err = resume_task(State(state), Path(task.id.to_string()))
            .await
            .unwrap_err();
        let response = err.into_response();
        assert_eq!(response.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn veto_task_sends_arbiter_veto_without_local_state_mutation() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new("veto".into(), "veto desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = veto_task(
            State(state.clone()),
            Path(task.id.to_string()),
            Json(VetoRequest {
                reason: Some("needs human review".into()),
            }),
        )
        .await
        .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Veto {
                reason,
                revert: false
            }) if reason == "needs human review"
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::InProgress));
    }

    #[tokio::test]
    async fn approve_task_sends_arbiter_approve_without_local_state_mutation() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new("approve".into(), "approve desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = approve_task(State(state.clone()), Path(task.id.to_string()))
            .await
            .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Approve)
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::InReview));
    }

    #[tokio::test]
    async fn lift_veto_sends_arbiter_command_without_local_state_mutation() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new(
            "lift veto".into(),
            "lift veto desc".into(),
            ProjectId::new(),
        );
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::ArbiterHold {
            reason: "needs review".into(),
        });
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = lift_veto(State(state.clone()), Path(task.id.to_string()))
            .await
            .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::LiftVeto)
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::ArbiterHold { .. }));
    }

    #[tokio::test]
    async fn reject_task_review_sends_arbiter_reject_without_local_state_mutation() {
        let (state, mut conductor_rx) = test_app_state().await;
        let mut task = Task::new("reject".into(), "reject desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        insert_task(&state, &task).await;

        let Json(ack) = reject_task_review(
            State(state.clone()),
            Path(task.id.to_string()),
            Json(RejectReviewRequest {
                reason: "needs revision".into(),
            }),
        )
        .await
        .unwrap();
        assert!(ack.success);

        let msg = tokio::time::timeout(std::time::Duration::from_secs(1), conductor_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(msg.kind, MessageKind::ArbiterCommand);
        assert!(matches!(
            msg.payload,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Reject {
                reason
            }) if reason == "needs revision"
        ));

        let persisted = state.store.get_task(&task.id).await.unwrap();
        assert!(matches!(persisted.state, TaskState::InReview));
    }

    #[tokio::test]
    async fn reject_task_review_rejects_non_review_state() {
        let (state, _conductor_rx) = test_app_state().await;
        let mut task = Task::new(
            "reject blocked".into(),
            "reject blocked desc".into(),
            ProjectId::new(),
        );
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        insert_task(&state, &task).await;

        let err = reject_task_review(
            State(state),
            Path(task.id.to_string()),
            Json(RejectReviewRequest {
                reason: "needs revision".into(),
            }),
        )
        .await
        .unwrap_err();
        let response = err.into_response();
        assert_eq!(response.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn recovery_summary_counts_retry_signals_and_current_intervention_load() {
        let (state, _conductor_rx) = test_app_state().await;

        let mut retrying = Task::new("retrying".into(), "retrying desc".into(), ProjectId::new());
        let _ = retrying.transition(TaskState::Assigned);
        let _ = retrying.transition(TaskState::InProgress);
        retrying.amend_count = 1;
        insert_task(&state, &retrying).await;

        let mut blocked = Task::new("blocked".into(), "blocked desc".into(), ProjectId::new());
        let _ = blocked.transition(TaskState::Assigned);
        let _ = blocked.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        insert_task(&state, &blocked).await;

        let mut paused = Task::new("paused".into(), "paused desc".into(), ProjectId::new());
        let _ = paused.transition(TaskState::Assigned);
        let _ = paused.transition(TaskState::Blocked {
            reason: "paused by user".into(),
        });
        insert_task(&state, &paused).await;

        let mut budget = Task::new("budget".into(), "budget desc".into(), ProjectId::new());
        let _ = budget.transition(TaskState::Assigned);
        let _ = budget.transition(TaskState::InProgress);
        let _ = budget.transition(TaskState::BudgetExhausted {
            reason: "out of tokens".into(),
        });
        budget.amend_count = 2;
        insert_task(&state, &budget).await;

        let mut held = Task::new("held".into(), "held desc".into(), ProjectId::new());
        let _ = held.transition(TaskState::Assigned);
        let _ = held.transition(TaskState::ArbiterHold {
            reason: "needs human".into(),
        });
        insert_task(&state, &held).await;

        let event_task = retrying.id;
        for state_name in [
            "retry_resumed",
            "budget_exhausted",
            "gate3_failed",
            "gate6_failed",
            "unblocked",
            "replanning",
            "auto_resumed",
        ] {
            let msg = Message::new(
                AgentId::Conductor,
                AgentId::Backend,
                MessageKind::Status,
                event_task,
                MessagePayload::Status {
                    state: state_name.into(),
                    detail: None,
                },
            );
            state.store.insert_event_message(&msg).await.unwrap();
        }

        let Json(summary) = recovery_summary(
            State(state),
            Query(RecoverySummaryQuery {
                limit: Some(100),
                task_id: None,
            }),
        )
        .await
        .unwrap();

        assert_eq!(summary.retry_resumed_count, 1);
        assert_eq!(summary.budget_exhausted_count, 1);
        assert_eq!(summary.gate3_failed_count, 1);
        assert_eq!(summary.gate6_failed_count, 1);
        assert_eq!(summary.unblocked_count, 1);
        assert_eq!(summary.replanning_count, 1);
        assert_eq!(summary.auto_resumed_count, 1);
        assert_eq!(summary.current_retrying_tasks, 2);
        assert_eq!(summary.current_blocked_tasks, 2);
        assert_eq!(summary.current_budget_exhausted_tasks, 1);
        assert_eq!(summary.current_manual_intervention_tasks, 1);
        assert_eq!(summary.policy, RecoveryVerdictPolicy::default());
        assert_eq!(summary.verdict.tone, RecoveryVerdictTone::NeedsIntervention);
        assert_eq!(summary.verdict.label, "Needs intervention");
        assert!(summary.verdict.summary.contains("require human attention"));
        assert!(summary
            .verdict
            .reasons
            .iter()
            .any(|reason| reason.contains("human intervention")));
    }

    #[test]
    fn derive_recovery_verdict_reports_healthy_when_no_intervention_pressure_exists() {
        let summary = RecoverySummary {
            generated_at: String::new(),
            window_events: 5,
            retry_resumed_count: 4,
            budget_exhausted_count: 0,
            gate3_failed_count: 1,
            gate6_failed_count: 0,
            unblocked_count: 2,
            replanning_count: 0,
            auto_resumed_count: 1,
            current_retrying_tasks: 0,
            current_manual_intervention_tasks: 0,
            current_blocked_tasks: 0,
            current_budget_exhausted_tasks: 0,
            policy: RecoveryVerdictPolicy::default(),
            verdict: RecoveryVerdict {
                tone: RecoveryVerdictTone::Healthy,
                label: String::new(),
                summary: String::new(),
                reasons: vec![],
            },
        };

        let verdict = derive_recovery_verdict(&summary, &summary.policy);
        assert_eq!(verdict.tone, RecoveryVerdictTone::Healthy);
        assert_eq!(verdict.label, "Healthy under load");
        assert!(verdict.summary.contains("retries resumed"));
        assert!(verdict.reasons.is_empty());
    }

    #[tokio::test]
    async fn recovery_summary_can_scope_to_single_task() {
        let (state, _conductor_rx) = test_app_state().await;
        let store = state.store.clone();

        let project_id = swx_core::id::ProjectId::new();
        let target_id = swx_core::id::TaskId::new();
        let mut target = Task::new("target".into(), "retry target".into(), project_id);
        target.id = target_id;
        let _ = target.transition(TaskState::Assigned);
        let _ = target.transition(TaskState::InProgress);
        target.amend_count = 1;
        store.insert_task(&target).await.unwrap();

        let mut unrelated = Task::new(
            "other".into(),
            "noise".into(),
            swx_core::id::ProjectId::new(),
        );
        let _ = unrelated.transition(TaskState::Assigned);
        let _ = unrelated.transition(TaskState::InProgress);
        let _ = unrelated.transition(TaskState::ArbiterHold {
            reason: "manual".into(),
        });
        unrelated.amend_count = 3;
        store.insert_task(&unrelated).await.unwrap();

        for (task_id, state_name) in [
            (target_id, "retry_resumed"),
            (target_id, "gate3_failed"),
            (unrelated.id, "gate6_failed"),
        ] {
            let msg = Message::new(
                AgentId::Conductor,
                AgentId::Backend,
                MessageKind::Status,
                task_id,
                MessagePayload::Status {
                    state: state_name.into(),
                    detail: None,
                },
            );
            state.store.insert_event_message(&msg).await.unwrap();
        }

        let Json(summary) = recovery_summary(
            State(state),
            Query(RecoverySummaryQuery {
                limit: Some(100),
                task_id: Some(target_id.to_string()),
            }),
        )
        .await
        .unwrap();

        assert_eq!(summary.window_events, 2);
        assert_eq!(summary.retry_resumed_count, 1);
        assert_eq!(summary.gate3_failed_count, 1);
        assert_eq!(summary.gate6_failed_count, 0);
        assert_eq!(summary.current_retrying_tasks, 1);
        assert_eq!(summary.current_manual_intervention_tasks, 0);
        assert_eq!(summary.current_blocked_tasks, 0);
        assert_eq!(summary.verdict.tone, RecoveryVerdictTone::Recovering);
    }

    #[test]
    fn derive_recovery_verdict_uses_explicit_policy_thresholds() {
        let summary = RecoverySummary {
            generated_at: String::new(),
            window_events: 2,
            retry_resumed_count: 1,
            budget_exhausted_count: 0,
            gate3_failed_count: 1,
            gate6_failed_count: 0,
            unblocked_count: 0,
            replanning_count: 0,
            auto_resumed_count: 0,
            current_retrying_tasks: 1,
            current_manual_intervention_tasks: 0,
            current_blocked_tasks: 0,
            current_budget_exhausted_tasks: 0,
            policy: RecoveryVerdictPolicy {
                max_healthy_retrying_tasks: 1,
                max_healthy_blocked_tasks: 0,
                max_healthy_manual_intervention_tasks: 0,
                max_healthy_budget_exhausted_tasks: 0,
            },
            verdict: RecoveryVerdict {
                tone: RecoveryVerdictTone::Healthy,
                label: String::new(),
                summary: String::new(),
                reasons: vec![],
            },
        };

        let verdict = derive_recovery_verdict(&summary, &summary.policy);
        assert_eq!(verdict.tone, RecoveryVerdictTone::Healthy);
        assert_eq!(verdict.label, "Healthy under load");
    }
}
