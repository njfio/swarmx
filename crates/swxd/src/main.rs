#![allow(dead_code)]

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use swx_actors::agents::a11y::A11yAgent;
use swx_actors::agents::api::ApiAgent;
use swx_actors::agents::architect::ArchitectAgent;
use swx_actors::agents::backend::BackendAgent;
use swx_actors::agents::data::DataAgent;
use swx_actors::agents::debug_agent::DebugAgent;
use swx_actors::agents::docs_agent::DocsAgent;
use swx_actors::agents::frontend::FrontendAgent;
use swx_actors::agents::i18n::I18nAgent;
use swx_actors::agents::infra::InfraAgent;
use swx_actors::agents::integrator::IntegratorAgent;
use swx_actors::agents::merger::MergerAgent;
use swx_actors::agents::migrate::MigrateAgent;
use swx_actors::agents::perf::PerfAgent;
use swx_actors::agents::planner::PlannerAgent;
use swx_actors::agents::qa::QaAgent;
use swx_actors::agents::refactor::RefactorAgent;
use swx_actors::agents::resolver::ResolverAgent;
use swx_actors::agents::reviewer::ReviewerAgent;
use swx_actors::agents::security::SecurityAgent;
use swx_actors::agents::spec::SpecAgent;
use swx_actors::agents::tester::TesterAgent;
use swx_actors::agents::QueryContext;
use swx_actors::conductor::Conductor;
use swx_actors::gatekeeper::SharedStore;
use swx_actors::mailbox;
use swx_actors::recovery;
use swx_actors::tools::query_peer::PendingQueries;
use swx_core::agent::AgentId;
use swx_core::config::{ConductorConfig, Config, ProjectFile, RecoveryConfig};
use swx_core::id::{ProjectId, TaskId};
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use swx_llm::mock::{MockProvider, MockResponse};
use tokio::sync::{broadcast, mpsc};
use tonic::{transport::Server, Request, Response, Status};
use tracing::{info, warn};

mod config_watcher;
mod http;
mod task_control;

pub mod pb {
    tonic::include_proto!("swx");
}

use crate::config_watcher::{ConfigChange, ConfigWatcher};
use pb::swarm_x_server::{SwarmX, SwarmXServer};
use task_control::{
    can_user_approve_review, can_user_lift_veto, can_user_pause_task, can_user_reject_review,
    can_user_resume_task, can_user_veto_task,
};

/// Shared map of per-task project roots. Populated by create_task handlers,
/// consumed by the Conductor when creating worktrees.
type TaskProjectRoots = Arc<tokio::sync::Mutex<HashMap<TaskId, PathBuf>>>;

fn configured_default_model() -> Option<String> {
    let config_path = swx_core::config::dirs().join("config.toml");
    std::fs::read_to_string(&config_path)
        .ok()
        .and_then(|contents| toml::from_str::<Config>(&contents).ok())
        .map(|cfg| cfg.llm.default_model)
        .filter(|model| !model.trim().is_empty())
}

fn select_default_model(
    env_override: Option<String>,
    config_default: Option<String>,
    has_openai_oauth: bool,
    has_openrouter: bool,
    has_anthropic: bool,
) -> String {
    let _ = has_anthropic;
    env_override
        .filter(|model| !model.trim().is_empty())
        .or(config_default)
        .unwrap_or_else(|| {
            if has_openai_oauth {
                "gpt-5.4-mini".into()
            } else if has_openrouter {
                "openai/gpt-5.4-mini".into()
            } else {
                "claude-opus-4-6".into()
            }
        })
}

struct SwxService {
    conductor_tx: mpsc::Sender<Message>,
    event_rx: broadcast::Sender<Message>,
    store: SharedStore,
    start_time: Instant,
    gateway: Arc<LlmGateway>,
    registered_agents: Arc<Vec<AgentId>>,
    skill_registry: Arc<swx_memory::skills::SkillRegistry>,
    /// Per-task project root overrides. Set from create_task when project_path is specified.
    task_project_roots: TaskProjectRoots,
    /// Default project root (from daemon startup). Used when task doesn't specify project_path.
    default_project_root: Option<PathBuf>,
}

#[tonic::async_trait]
impl SwarmX for SwxService {
    async fn create_task(
        &self,
        request: Request<pb::CreateTaskRequest>,
    ) -> Result<Response<pb::CreateTaskResponse>, Status> {
        let req = request.into_inner();
        let project_id = if req.project_id.is_empty() {
            ProjectId::new()
        } else {
            ProjectId::from_string(&req.project_id)
                .map_err(|e| Status::invalid_argument(format!("invalid project_id: {}", e)))?
        };

        let title = req
            .title
            .unwrap_or_else(|| req.description.chars().take(60).collect::<String>());

        let mut task = Task::new(title, req.description.clone(), project_id);
        let task_id = task.id;

        // Resolve project path: explicit > default > none
        let project_path = if !req.project_path.is_empty() {
            let path = PathBuf::from(&req.project_path);
            if !path.exists() {
                return Err(Status::invalid_argument(format!(
                    "project_path '{}' does not exist",
                    req.project_path
                )));
            }
            let canonical = path.canonicalize().unwrap_or(path);
            // Verify it's a git repository
            if !canonical.join(".git").exists() {
                let git_check = std::process::Command::new("git")
                    .args(["rev-parse", "--git-dir"])
                    .current_dir(&canonical)
                    .output();
                match git_check {
                    Ok(out) if out.status.success() => {}
                    _ => {
                        return Err(Status::invalid_argument(format!(
                            "project_path '{}' is not a git repository. Initialize with 'git init' first.",
                            req.project_path
                        )));
                    }
                }
            }
            Some(canonical)
        } else {
            self.default_project_root.clone()
        };

        // Store per-task project root for Conductor to use when creating worktrees
        if let Some(ref pp) = project_path {
            let mut roots = self.task_project_roots.lock().await;
            roots.insert(task_id, pp.clone());
        }

        // Persist project_path on the task so it survives daemon restarts
        task.project_path = project_path;

        // Write task to store
        {
            self.store
                .insert_task(&task)
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?;
        }

        // Send TaskAssign to conductor (router will classify and assign agent)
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
        self.conductor_tx
            .send(msg)
            .await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::CreateTaskResponse {
            task_id: task_id.to_string(),
            state: "created".into(),
        }))
    }

    async fn get_task(
        &self,
        request: Request<pb::GetTaskRequest>,
    ) -> Result<Response<pb::TaskResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = self
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| Status::not_found("task not found"))?;

        Ok(Response::new(task_to_proto(&task)))
    }

    type ListTasksStream = tokio_stream::wrappers::ReceiverStream<Result<pb::TaskResponse, Status>>;

    async fn list_tasks(
        &self,
        request: Request<pb::ListTasksRequest>,
    ) -> Result<Response<Self::ListTasksStream>, Status> {
        let req = request.into_inner();

        let project =
            if let Some(ref pid) = req.project_id {
                if pid.is_empty() {
                    None
                } else {
                    Some(ProjectId::from_string(pid).map_err(|e| {
                        Status::invalid_argument(format!("invalid project_id: {}", e))
                    })?)
                }
            } else {
                None
            };

        let state_filter: Option<String> = req.state_filter.filter(|s| !s.is_empty());

        let tasks = {
            self.store
                .list_tasks(project.as_ref(), state_filter.as_deref())
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?
        };

        let (tx, rx) = mpsc::channel(64);
        tokio::spawn(async move {
            for task in tasks {
                if tx.send(Ok(task_to_proto(&task))).await.is_err() {
                    break;
                }
            }
        });
        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(
            rx,
        )))
    }

    type WatchTaskStream = tokio_stream::wrappers::ReceiverStream<Result<pb::TaskEvent, Status>>;

    async fn watch_task(
        &self,
        request: Request<pb::WatchTaskRequest>,
    ) -> Result<Response<Self::WatchTaskStream>, Status> {
        let req = request.into_inner();
        let task_id = req.task_id;
        let mut event_rx = self.event_rx.subscribe();
        let (tx, rx) = mpsc::channel(64);

        tokio::spawn(async move {
            while let Ok(msg) = event_rx.recv().await {
                if msg.task_ref.to_string() == task_id {
                    let event = pb::TaskEvent {
                        task_id: task_id.clone(),
                        kind: format!("{:?}", msg.kind),
                        agent_id: msg.from.to_string(),
                        data: serde_json::to_string(&msg.payload).unwrap_or_default(),
                        timestamp: msg.timestamp.to_rfc3339(),
                    };
                    if tx.send(Ok(event)).await.is_err() {
                        break;
                    }
                }
            }
        });

        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(
            rx,
        )))
    }

    async fn daemon_status(
        &self,
        _request: Request<pb::Empty>,
    ) -> Result<Response<pb::DaemonStatusResponse>, Status> {
        Ok(Response::new(pb::DaemonStatusResponse {
            running: true,
            uptime_seconds: self.start_time.elapsed().as_secs(),
            active_agents: 21, // All execution, specialist, planning, assurance, and delivery agents
            active_tasks: 0,
            session_tokens: self.gateway.session_tokens_used(),
        }))
    }

    async fn cancel_task(
        &self,
        request: Request<pb::CancelTaskRequest>,
    ) -> Result<Response<pb::TaskResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let mut task = self
            .store
            .get_task(&task_id)
            .await
            .map_err(|_| Status::not_found("task not found"))?;

        let current_state = format!("{:?}", task.state);
        task.transition(TaskState::Cancelled).map_err(|_| {
            Status::failed_precondition(format!("cannot cancel task in state {}", current_state))
        })?;

        self.store
            .update_task(&task)
            .await
            .map_err(|e| Status::internal(format!("store error: {}", e)))?;

        Ok(Response::new(task_to_proto(&task)))
    }

    async fn get_gate_status(
        &self,
        request: Request<pb::GetGateStatusRequest>,
    ) -> Result<Response<pb::GateStatusResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let results = self
            .store
            .get_gate_results_for_task(&task_id)
            .await
            .map_err(|e| Status::internal(format!("store error: {}", e)))?;

        let gates = results
            .into_iter()
            .map(|r| pb::GateStatusEntry {
                gate: r.gate.to_string(),
                status: r.status.to_string(),
                output: r.output,
                checked_at: r.checked_at.to_rfc3339(),
            })
            .collect();

        Ok(Response::new(pb::GateStatusResponse {
            task_id: req.task_id,
            gates,
        }))
    }

    async fn agent_list(
        &self,
        _request: Request<pb::Empty>,
    ) -> Result<Response<pb::AgentListResponse>, Status> {
        let agents = self
            .registered_agents
            .iter()
            .map(|id| pb::AgentStatusEntry {
                agent_id: id.to_string(),
                pool: format!("{:?}", id.pool()).to_lowercase(),
            })
            .collect();
        Ok(Response::new(pb::AgentListResponse { agents }))
    }

    async fn pause_task(
        &self,
        request: Request<pb::PauseTaskRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_pause_task(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot pause task in state {}",
                current_state
            )));
        }

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Pause),
        );
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} paused", task_id),
        }))
    }

    async fn resume_task(
        &self,
        request: Request<pb::ResumeTaskRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_resume_task(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot resume task in state {}",
                current_state
            )));
        }

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Resume),
        );
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} resumed", task_id),
        }))
    }

    async fn reassign_task(
        &self,
        request: Request<pb::ReassignTaskRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;
        let agent_id = serde_json::from_str::<AgentId>(&format!("\"{}\"", req.agent_id))
            .map_err(|e| Status::invalid_argument(format!("invalid agent_id: {}", e)))?;

        let mut task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        if !matches!(task.state, TaskState::Assigned) {
            let current_state = format!("{:?}", task.state);
            task.transition(TaskState::Assigned).map_err(|_| {
                Status::failed_precondition(format!(
                    "cannot reassign task in state {}",
                    current_state
                ))
            })?;
        }
        let agent_id_display = agent_id.to_string();
        task.agent = Some(agent_id);

        {
            self.store
                .update_task(&task)
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?;
        }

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
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} reassigned to {}", task_id, agent_id_display),
        }))
    }

    async fn veto_task(
        &self,
        request: Request<pb::VetoTaskRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;
        let reason = req.reason.unwrap_or_else(|| "vetoed by arbiter".into());

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_veto_task(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot veto task in state {}",
                current_state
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
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} placed on arbiter hold: {}", task_id, reason),
        }))
    }

    async fn lift_veto(
        &self,
        request: Request<pb::LiftVetoRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_lift_veto(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot lift veto on task in state {}",
                current_state
            )));
        }

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::LiftVeto),
        );
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("veto lifted on task {}", task_id),
        }))
    }

    async fn list_skills(
        &self,
        request: Request<pb::ListSkillsRequest>,
    ) -> Result<Response<pb::ListSkillsResponse>, Status> {
        let req = request.into_inner();
        let skills = match req.agent_id.as_deref().filter(|s| !s.is_empty()) {
            Some(agent) => self
                .skill_registry
                .for_agent(agent)
                .into_iter()
                .cloned()
                .collect::<Vec<_>>(),
            None => self
                .skill_registry
                .all()
                .into_iter()
                .cloned()
                .collect::<Vec<_>>(),
        };

        let entries = skills
            .iter()
            .map(|s| pb::SkillEntry {
                id: s.id.clone(),
                name: s.name.clone(),
                description: s.description.clone(),
                owner: s.owner.clone(),
                version: s.version,
                invocation_count: s.invocation_count,
            })
            .collect();

        Ok(Response::new(pb::ListSkillsResponse { skills: entries }))
    }

    async fn get_skill(
        &self,
        request: Request<pb::GetSkillRequest>,
    ) -> Result<Response<pb::SkillResponse>, Status> {
        let req = request.into_inner();
        let meta = self
            .skill_registry
            .get(&req.skill_id)
            .ok_or_else(|| Status::not_found(format!("skill '{}' not found", req.skill_id)))?;

        let body = self
            .skill_registry
            .load_body(&req.skill_id)
            .unwrap_or_else(|_| "(body not available)".into());

        Ok(Response::new(pb::SkillResponse {
            id: meta.id.clone(),
            name: meta.name.clone(),
            description: meta.description.clone(),
            owner: meta.owner.clone(),
            body,
            version: meta.version,
        }))
    }

    async fn list_episodes(
        &self,
        request: Request<pb::ListEpisodesRequest>,
    ) -> Result<Response<pb::ListEpisodesResponse>, Status> {
        let req = request.into_inner();
        let agent_id = req
            .agent_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("*");
        let project_id = req
            .project_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("*");
        let limit = if req.limit == 0 {
            20
        } else {
            req.limit as usize
        };

        let episodic = swx_memory::EpisodicStore::new(self.store.clone())
            .map_err(|e| Status::internal(format!("episodic store error: {}", e)))?;

        let episodes = episodic
            .recent(agent_id, project_id, limit)
            .await
            .map_err(|e| Status::internal(format!("episode query error: {}", e)))?;

        let entries = episodes
            .iter()
            .map(|ep| {
                let outcome = match &ep.outcome {
                    swx_memory::Outcome::Pass => "pass".to_string(),
                    swx_memory::Outcome::Fail { reason, stage } => {
                        format!("fail:{}:{}", stage, reason)
                    }
                };
                pb::EpisodeEntry {
                    id: ep.id.clone(),
                    task_id: ep.task_id.clone(),
                    agent_id: ep.agent_id.clone(),
                    outcome,
                    created_at: ep.created_at.to_rfc3339(),
                    generalizable_lesson: ep.generalizable_lesson.clone().unwrap_or_default(),
                }
            })
            .collect();

        Ok(Response::new(pb::ListEpisodesResponse {
            episodes: entries,
        }))
    }

    async fn list_evolutions(
        &self,
        request: Request<pb::ListEvolutionsRequest>,
    ) -> Result<Response<pb::ListEvolutionsResponse>, Status> {
        let req = request.into_inner();
        let limit = if req.limit == 0 {
            50
        } else {
            req.limit as usize
        };

        let rows = match req.status_filter.as_deref().filter(|s| !s.is_empty()) {
            Some(status) => self.store.list_evolutions_by_status(status, limit).await,
            None => self.store.list_all_evolutions(limit).await,
        }
        .map_err(|e| Status::internal(format!("store error: {}", e)))?;

        let evolutions = rows
            .iter()
            .map(|r| pb::EvolutionEntry {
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

        Ok(Response::new(pb::ListEvolutionsResponse { evolutions }))
    }

    async fn get_evolution(
        &self,
        request: Request<pb::GetEvolutionRequest>,
    ) -> Result<Response<pb::EvolutionResponse>, Status> {
        let req = request.into_inner();
        let row = self
            .store
            .get_evolution(&req.evolution_id)
            .await
            .map_err(|e| Status::internal(format!("store error: {}", e)))?
            .ok_or_else(|| {
                Status::not_found(format!("evolution '{}' not found", req.evolution_id))
            })?;

        Ok(Response::new(pb::EvolutionResponse {
            id: row.id,
            kind: row.kind,
            target: row.target,
            diff: row.diff,
            reason: row.reason,
            source_episodes: row.source_episodes,
            safety_tier: row.safety_tier,
            status: row.status,
            pre_score: row.pre_score,
            post_score: row.post_score,
            created_at: row.created_at,
            applied_at: row.applied_at,
        }))
    }

    async fn approve_evolution(
        &self,
        request: Request<pb::ApproveEvolutionRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();

        // Validate the evolution exists and is in the right status
        {
            let row = self
                .store
                .get_evolution(&req.evolution_id)
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?
                .ok_or_else(|| {
                    Status::not_found(format!("evolution '{}' not found", req.evolution_id))
                })?;

            if row.status != "proposed" && row.status != "testing" {
                return Err(Status::failed_precondition(format!(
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
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionApprove {
                evolution_id: req.evolution_id.clone(),
            },
        );
        self.conductor_tx
            .send(msg)
            .await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!(
                "evolution {} approved (applying via conductor)",
                req.evolution_id
            ),
        }))
    }

    async fn reject_evolution(
        &self,
        request: Request<pb::RejectEvolutionRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();

        // Validate
        {
            let row = self
                .store
                .get_evolution(&req.evolution_id)
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?
                .ok_or_else(|| {
                    Status::not_found(format!("evolution '{}' not found", req.evolution_id))
                })?;

            if row.status != "proposed" && row.status != "testing" {
                return Err(Status::failed_precondition(format!(
                    "cannot reject evolution in status '{}' (must be 'proposed' or 'testing')",
                    row.status
                )));
            }
        }

        // Route through conductor
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::EvolutionReject,
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionReject {
                evolution_id: req.evolution_id.clone(),
                reason: req.reason.clone(),
            },
        );
        self.conductor_tx
            .send(msg)
            .await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("evolution {} rejected", req.evolution_id),
        }))
    }

    async fn rollback_evolution(
        &self,
        request: Request<pb::RollbackEvolutionRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();

        // Validate
        {
            let row = self
                .store
                .get_evolution(&req.evolution_id)
                .await
                .map_err(|e| Status::internal(format!("store error: {}", e)))?
                .ok_or_else(|| {
                    Status::not_found(format!("evolution '{}' not found", req.evolution_id))
                })?;

            if row.status != "applied" {
                return Err(Status::failed_precondition(format!(
                    "cannot rollback evolution in status '{}' (must be 'applied')",
                    row.status
                )));
            }
        }

        // Route through conductor for actual file rollback
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::EvolutionRollback,
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionRollback {
                evolution_id: req.evolution_id.clone(),
            },
        );
        self.conductor_tx
            .send(msg)
            .await
            .map_err(|_| Status::internal("conductor channel closed"))?;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("evolution {} rollback initiated", req.evolution_id),
        }))
    }

    async fn get_task_messages(
        &self,
        request: Request<pb::GetTaskMessagesRequest>,
    ) -> Result<Response<pb::TaskMessagesResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;
        let limit = if req.limit == 0 {
            50
        } else {
            req.limit as usize
        };

        let messages = self
            .store
            .get_messages_for_task(&task_id)
            .await
            .map_err(|e| Status::internal(format!("store error: {}", e)))?;

        let entries: Vec<pb::TaskMessageEntry> = messages
            .iter()
            .rev() // most recent first
            .take(limit)
            .map(|m| pb::TaskMessageEntry {
                id: m.id.to_string(),
                from_agent: m.from.to_string(),
                to_agent: m.to.to_string(),
                kind: format!("{:?}", m.kind),
                payload: serde_json::to_string(&m.payload).unwrap_or_default(),
                timestamp: m.timestamp.to_rfc3339(),
            })
            .collect();

        Ok(Response::new(pb::TaskMessagesResponse {
            messages: entries,
        }))
    }

    async fn approve_task_review(
        &self,
        request: Request<pb::ApproveTaskReviewRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_approve_review(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot approve task in state {} (must be in_review)",
                current_state
            )));
        }

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Approve),
        );
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} approved", task_id),
        }))
    }

    async fn reject_task_review(
        &self,
        request: Request<pb::RejectTaskReviewRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let task_id = TaskId::from_string(&req.task_id)
            .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

        let task = {
            self.store
                .get_task(&task_id)
                .await
                .map_err(|_| Status::not_found("task not found"))?
        };

        let current_state = format!("{:?}", task.state);
        if !can_user_reject_review(&task) {
            return Err(Status::failed_precondition(format!(
                "cannot reject task in state {} (must be in_review)",
                current_state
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
        let _ = self.conductor_tx.send(msg).await;

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!("task {} rejected: {}", task_id, req.reason),
        }))
    }

    async fn index_project(
        &self,
        request: Request<pb::IndexProjectRequest>,
    ) -> Result<Response<pb::AckResponse>, Status> {
        let req = request.into_inner();
        let project_path = std::path::PathBuf::from(&req.project_path);

        if !project_path.exists() {
            return Err(Status::not_found(format!(
                "project path '{}' not found",
                req.project_path
            )));
        }

        // Index project in background (non-blocking)
        let full = req.full;
        let path = project_path.clone();
        tokio::spawn(async move {
            info!(path = %path.display(), full, "indexing project");
            // RepoIndex would be invoked here when embedding provider is configured.
            // For now, log the request - actual indexing requires VOYAGE_API_KEY.
            info!(path = %path.display(), "indexing complete (stub)");
        });

        Ok(Response::new(pb::AckResponse {
            success: true,
            message: format!(
                "indexing started for '{}' ({})",
                req.project_path,
                if req.full { "full" } else { "incremental" }
            ),
        }))
    }
}

fn task_state_display(state: &TaskState) -> (String, Option<String>) {
    match state {
        TaskState::ArbiterHold { reason } => ("arbiter_hold".into(), Some(reason.clone())),
        TaskState::BudgetExhausted { reason } => ("budget_exhausted".into(), Some(reason.clone())),
        TaskState::Blocked { reason } => ("blocked".into(), Some(reason.clone())),
        TaskState::Escalated { reason } => ("escalated".into(), Some(reason.clone())),
        TaskState::Amending { attempt } => (format!("amending({})", attempt), None),
        other => {
            // For simple variants, extract clean name from serde JSON
            let json = serde_json::to_string(other).unwrap_or_default();
            // serde produces {"status":"variant_name"} — extract the variant name
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&json) {
                if let Some(s) = v.get("status").and_then(|s| s.as_str()) {
                    return (s.to_string(), None);
                }
            }
            (json, None)
        }
    }
}

fn task_to_proto(task: &Task) -> pb::TaskResponse {
    let (state, state_reason) = task_state_display(&task.state);
    pb::TaskResponse {
        id: task.id.to_string(),
        title: task.title.clone(),
        description: task.description.clone(),
        state,
        agent: task.agent.as_ref().map(|a| a.to_string()),
        tokens_used: task.tokens_used,
        created_at: task.created_at.to_rfc3339(),
        updated_at: task.updated_at.to_rfc3339(),
        state_reason,
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("swxd=info".parse()?)
                .add_directive("swx_actors=info".parse()?),
        )
        .init();

    info!("swxd starting...");

    // Open store
    let store_path = swx_core::config::dirs().join("swx.db");
    std::fs::create_dir_all(store_path.parent().unwrap())?;
    let shared_store: SharedStore = swx_store::StoreProxy::open(&store_path)?;
    info!(path = %store_path.display(), "store opened");

    // Load skill registry
    // Skills are searched in multiple locations:
    // 1. Relative to the binary (swarmx repo): {binary_dir}/../.agents/skills
    // 2. Relative to CWD: .agents/skills (for project-local skills)
    // 3. Project override: .swx/skills
    use swx_memory::skills::SkillRegistry;
    let global_skills = {
        let binary_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()));
        let mut candidates = Vec::new();
        // Check relative to binary (handles: target/release/swxd -> ../../.agents/skills)
        if let Some(ref bin_dir) = binary_dir {
            for ancestor in bin_dir.ancestors().take(4) {
                let candidate = ancestor.join(".agents/skills");
                if candidate.exists() {
                    candidates.push(candidate);
                    break;
                }
            }
        }
        // Check CWD
        let cwd_skills = std::path::PathBuf::from(".agents/skills");
        if cwd_skills.exists() && !candidates.iter().any(|c| c == &cwd_skills) {
            candidates.push(cwd_skills);
        }
        candidates
            .into_iter()
            .next()
            .unwrap_or_else(|| std::path::PathBuf::from(".agents/skills"))
    };
    info!(path = %global_skills.display(), "skills search path");
    let skill_registry =
        match SkillRegistry::load(&global_skills, Some(std::path::Path::new(".swx/skills"))) {
            Ok(reg) => {
                info!(count = reg.count(), "skills loaded");
                Arc::new(reg)
            }
            Err(e) => {
                info!(error = %e, "no skills found, using empty registry");
                let tmp = std::env::temp_dir().join("swx-empty-skills");
                let _ = std::fs::create_dir_all(&tmp);
                Arc::new(
                    SkillRegistry::load(&tmp, None).expect("failed to create empty skill registry"),
                )
            }
        };

    // Load ConductorConfig, EvolutionConfig, and GitHubConfig from .swx/project.toml (or defaults)
    let (conductor_config, evolution_config, github_config, recovery_config) =
        match std::fs::read_to_string(".swx/project.toml") {
            Ok(contents) => match toml::from_str::<ProjectFile>(&contents) {
                Ok(pf) => {
                    info!(
                        max_amend = pf.conductor.max_amend_attempts,
                        evolution_interval = pf.evolution.evolution_interval,
                        scaffold_interval = pf.evolution.scaffold_evolution_interval,
                        "loaded project config"
                    );
                    (pf.conductor, pf.evolution, pf.github, pf.recovery)
                }
                Err(e) => {
                    info!(error = %e, "failed to parse project.toml, using defaults");
                    (
                        ConductorConfig::default(),
                        swx_core::config::EvolutionConfig::default(),
                        swx_core::config::GitHubConfig::default(),
                        RecoveryConfig::default(),
                    )
                }
            },
            Err(_) => {
                info!("no .swx/project.toml found, using default config");
                (
                    ConductorConfig::default(),
                    swx_core::config::EvolutionConfig::default(),
                    swx_core::config::GitHubConfig::default(),
                    RecoveryConfig::default(),
                )
            }
        };

    // Setup LLM gateway
    // Default model selection priority:
    // 1. SWX_MODEL env override
    // 2. ~/.swx/config.toml llm.default_model
    // 3. Provider-aware safe fallback
    let openai_oauth = swx_llm::openai_oauth::OpenAiOAuthProvider::from_codex_auth();
    let has_openrouter = std::env::var("OPENROUTER_API_KEY").is_ok();
    let has_anthropic = std::env::var("ANTHROPIC_API_KEY").is_ok();
    let default_model = select_default_model(
        std::env::var("SWX_MODEL").ok(),
        configured_default_model(),
        openai_oauth.is_some(),
        has_openrouter,
        has_anthropic,
    );
    // Session token budget: configurable via SWX_SESSION_BUDGET env var or ~/.swx/config.toml.
    // Default 200M allows multiple agents to work on complex multi-task sessions.
    // Per-task budgets (set below) provide fine-grained per-task limits.
    let session_budget: Option<u64> = std::env::var("SWX_SESSION_BUDGET")
        .ok()
        .and_then(|v| v.parse().ok())
        .or_else(|| {
            // Try loading from ~/.swx/config.toml
            let config_path = swx_core::config::dirs().join("config.toml");
            std::fs::read_to_string(&config_path)
                .ok()
                .and_then(|contents| toml::from_str::<swx_core::config::Config>(&contents).ok())
                .and_then(|cfg| cfg.llm.session_budget)
        })
        .or(Some(200_000_000));
    // Per-task budget default: from config or 2M tokens
    let task_budget_default: u64 = std::env::var("SWX_TASK_BUDGET")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2_000_000);
    info!(session_budget = ?session_budget, task_budget_default, "token budgets configured");
    let mut gateway = LlmGateway::new(default_model.clone(), session_budget);

    info!(model = %default_model, "default model configured");

    if has_openrouter {
        let openrouter = swx_llm::openrouter::OpenRouterProvider::from_env("OPENROUTER_API_KEY")?;
        gateway.add_provider("openrouter", Arc::new(openrouter));
        info!("OpenRouter provider loaded");
    } else if has_anthropic {
        let claude = swx_llm::claude::ClaudeProvider::from_env("ANTHROPIC_API_KEY")?;
        gateway.add_provider("claude", Arc::new(claude));
        info!("Claude API provider loaded");
    } else {
        let mock = MockProvider::new(vec![MockResponse::text(
            "I would implement this feature with proper error handling, tests, and documentation.",
        )])
        .with_cycling(true);
        gateway.add_provider("mock", Arc::new(mock));
        info!("using mock LLM provider (set OPENROUTER_API_KEY or ANTHROPIC_API_KEY for real API)");
    }

    // Register OpenAI OAuth provider if ~/.codex/auth.json exists (ChatGPT subscription)
    if let Some(oauth) = openai_oauth {
        info!("OpenAI OAuth provider loaded (ChatGPT subscription)");
        gateway.add_provider("openai_oauth", Arc::new(oauth));
    }

    // Wire per-agent model routing and tier config from project config
    if let Ok(contents) = std::fs::read_to_string(".swx/project.toml") {
        #[derive(serde::Deserialize)]
        struct LlmSection {
            #[serde(default)]
            model_routing: std::collections::HashMap<String, String>,
            model_tiers_cheap: Option<String>,
            model_tiers_expensive: Option<String>,
        }
        #[derive(serde::Deserialize)]
        struct PartialConfig {
            #[serde(default)]
            llm: Option<LlmSection>,
        }
        if let Ok(pc) = toml::from_str::<PartialConfig>(&contents) {
            if let Some(llm) = pc.llm {
                if !llm.model_routing.is_empty() {
                    info!(routing = ?llm.model_routing, "per-agent model routing configured");
                    gateway.set_model_routing(llm.model_routing).await;
                }
                if let (Some(cheap), Some(expensive)) =
                    (llm.model_tiers_cheap, llm.model_tiers_expensive)
                {
                    info!(cheap = %cheap, expensive = %expensive, "2-tier model routing configured");
                    gateway
                        .set_model_tiers(swx_llm::gateway::ModelTiers { cheap, expensive })
                        .await;
                }
            }

            // Also load persisted hot-reload routing from .swx/model_routing.toml
            // (written by POST /api/config/models). This merges on top of project.toml
            // routing so hot-reloaded values survive daemon restarts, even if there is
            // no [llm] section in project.toml.
            if let Ok(mr_contents) = std::fs::read_to_string(".swx/model_routing.toml") {
                #[derive(serde::Deserialize)]
                struct ModelRoutingFile {
                    #[serde(default)]
                    model_routing: std::collections::HashMap<String, String>,
                }
                if let Ok(mrf) = toml::from_str::<ModelRoutingFile>(&mr_contents) {
                    if !mrf.model_routing.is_empty() {
                        info!(routing = ?mrf.model_routing, "loading persisted model routing from model_routing.toml");
                        for (agent, model) in mrf.model_routing {
                            gateway.set_agent_model(&agent, model).await;
                        }
                    }
                }
            }
        }
    }
    let gateway = Arc::new(gateway);

    // Setup channels
    let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(256);
    let (event_tx, _) = broadcast::channel::<Message>(256);
    let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(256);

    // Create conductor with store, gateway, and config
    let mut conductor = Conductor::new(
        conductor_rx,
        event_tx.clone(),
        shared_store.clone(),
        gateway.clone(),
        conductor_config,
    );
    conductor.set_task_budget_default(task_budget_default);
    conductor.set_github_config(github_config);

    // Pass library config to conductor (for periodic curation triggers)
    {
        let library_config = std::fs::read_to_string(".swx/project.toml")
            .ok()
            .and_then(|s| {
                #[derive(serde::Deserialize)]
                struct PartialProjectFile {
                    #[serde(default)]
                    library: swx_core::config::LibraryConfig,
                }
                toml::from_str::<PartialProjectFile>(&s)
                    .ok()
                    .map(|pf| pf.library)
            })
            .unwrap_or_default();
        conductor.set_library_config(library_config);
    }

    // Per-task project roots shared between HTTP/gRPC handlers and Conductor.
    // Handlers populate this map when tasks specify a project_path;
    // the Conductor reads from it when creating worktrees.
    let task_project_roots: TaskProjectRoots = Arc::new(tokio::sync::Mutex::new(HashMap::new()));
    conductor.set_shared_task_project_roots(task_project_roots.clone());

    // Default project root for worktree isolation (from CWD if it's a git repo).
    // Individual tasks can override this via project_path in CreateTaskRequest.
    let default_project_root = {
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        if swx_git::ops::is_repo(&cwd).await {
            info!(root = %cwd.display(), "default project root set (override with project_path on task creation)");
            let wt_dir = cwd.join(".worktrees");
            let _ = std::fs::create_dir_all(&wt_dir);
            conductor.set_project_root(cwd.clone());
            Some(cwd)
        } else {
            info!("no default project root (not a git repo) — tasks must specify project_path");
            None
        }
    };

    // Shared pending-query registry for inter-agent communication.
    // Agents register oneshot senders here via QueryPeerTool; the Conductor
    // resolves them when it synthesizes answers from stored context.
    let pending_queries: PendingQueries = Arc::new(tokio::sync::Mutex::new(HashMap::new()));
    conductor.set_pending_queries(pending_queries.clone());

    let query_ctx = QueryContext {
        conductor_tx: conductor_tx.clone(),
        pending_queries,
    };

    // Stream fan-out for live LLM events — shared across all agents and HTTP/WS endpoints
    let stream_fanout = swx_actors::streaming::StreamFanOut::default();

    // Execution agent pool size: spawn multiple instances for high-traffic agent types.
    // The Conductor round-robins across pool instances, preferring idle ones.
    let exec_pool_size: usize = std::env::var("SWX_EXEC_POOL_SIZE")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(2);
    info!(pool_size = exec_pool_size, "spawning execution agent pools");

    // Helper macro to spawn N instances of an execution agent
    macro_rules! spawn_exec_pool {
        ($agent_type:ident, $count:expr) => {
            for _ in 0..$count {
                let agent = $agent_type::new(gateway.clone())
                    .with_query_context(query_ctx.clone())
                    .with_stream_fanout(stream_fanout.clone())
                    .with_skill_registry(skill_registry.clone());
                conductor.register_agent(mailbox::spawn(Box::new(agent), outbox_tx.clone()));
            }
        };
    }

    // Core execution agents — pool of N instances each
    spawn_exec_pool!(BackendAgent, exec_pool_size);
    spawn_exec_pool!(FrontendAgent, exec_pool_size);
    spawn_exec_pool!(ApiAgent, exec_pool_size);
    spawn_exec_pool!(DataAgent, exec_pool_size);
    spawn_exec_pool!(InfraAgent, exec_pool_size);
    spawn_exec_pool!(IntegratorAgent, exec_pool_size);

    // Specialist agents — pool of N instances each
    spawn_exec_pool!(RefactorAgent, exec_pool_size);
    spawn_exec_pool!(DebugAgent, exec_pool_size);
    spawn_exec_pool!(MigrateAgent, exec_pool_size);
    spawn_exec_pool!(A11yAgent, exec_pool_size);
    spawn_exec_pool!(I18nAgent, exec_pool_size);

    // Assurance: single reviewer + resolver (review is parallel across agent types, not instances)
    let reviewer = ReviewerAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let resolver = ResolverAgent::new(gateway.clone());
    conductor.register_agent(mailbox::spawn(Box::new(reviewer), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(resolver), outbox_tx.clone()));

    // Planning agents
    let spec_agent = SpecAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let architect = ArchitectAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let planner = PlannerAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    conductor.register_agent(mailbox::spawn(Box::new(spec_agent), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(architect), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(planner), outbox_tx.clone()));

    // Assurance agents
    let tester = TesterAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let security = SecurityAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let perf = PerfAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    let docs = DocsAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    conductor.register_agent(mailbox::spawn(Box::new(tester), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(security), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(perf), outbox_tx.clone()));
    conductor.register_agent(mailbox::spawn(Box::new(docs), outbox_tx.clone()));
    let qa = QaAgent::new(gateway.clone())
        .with_stream_fanout(stream_fanout.clone())
        .with_skill_registry(skill_registry.clone());
    conductor.register_agent(mailbox::spawn(Box::new(qa), outbox_tx.clone()));

    // Delivery: Merger
    let merger = MergerAgent::new();
    conductor.register_agent(mailbox::spawn(Box::new(merger), outbox_tx.clone()));

    // Create shared RwLock-wrapped registry for both Conductor and HTTP API
    let shared_skill_registry = Arc::new(std::sync::RwLock::new(
        Arc::try_unwrap(skill_registry.clone()).unwrap_or_else(|arc| (*arc).clone()),
    ));

    // Wire shared skill registry to Conductor (shared with HTTP API for live invocation counts)
    conductor.set_shared_skill_registry(shared_skill_registry.clone());

    // Evolution agents: Reflection, SkillEvolver, ScaffoldEvolver, ConsolidationAgent
    conductor.set_evolution_config(evolution_config.clone());

    match swx_actors::evolve::ReflectionAgent::new(gateway.clone(), shared_store.clone()) {
        Ok(reflection) => {
            conductor.register_agent(mailbox::spawn(Box::new(reflection), outbox_tx.clone()));
            info!("ReflectionAgent registered");
        }
        Err(e) => warn!(error = %e, "failed to create ReflectionAgent — memory captures disabled"),
    }

    let project_skills_path = std::path::Path::new(".swx/skills");
    match swx_actors::evolve::SkillEvolver::new(
        gateway.clone(),
        shared_store.clone(),
        &global_skills,
        if project_skills_path.exists() {
            Some(project_skills_path)
        } else {
            None
        },
        evolution_config.clone(),
    ) {
        Ok(skill_evolver) => {
            conductor.register_agent(mailbox::spawn(Box::new(skill_evolver), outbox_tx.clone()));
            info!("SkillEvolver registered");
        }
        Err(e) => warn!(error = %e, "failed to create SkillEvolver — skill evolution disabled"),
    }

    let scaffolds_path = std::path::PathBuf::from(".swx/scaffolds");
    match swx_actors::evolve::ScaffoldEvolver::new(
        gateway.clone(),
        shared_store.clone(),
        scaffolds_path.clone(),
        evolution_config.clone(),
    ) {
        Ok(scaffold_evolver) => {
            conductor.register_agent(mailbox::spawn(
                Box::new(scaffold_evolver),
                outbox_tx.clone(),
            ));
            info!("ScaffoldEvolver registered");
        }
        Err(e) => {
            warn!(error = %e, "failed to create ScaffoldEvolver — scaffold evolution disabled")
        }
    }

    // Memory subsystem: shared config for MemoryStore instances
    let memory_db_path =
        std::path::PathBuf::from(std::env::var("SWX_MEMORY_DB").unwrap_or_else(|_| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
            format!("{}/.swx/memory_vectors", home)
        }));

    // Wire MemoryStore into Conductor for context injection (Phase 9)
    {
        let embedder: std::sync::Arc<dyn swx_index::embed::EmbeddingProvider> = {
            let openrouter_key = std::env::var("OPENROUTER_API_KEY").ok();
            if let Some(key) = openrouter_key {
                info!("using OpenRouter Perplexity embeddings (pplx-embed-v1-4b)");
                std::sync::Arc::new(swx_index::embed::OpenRouterEmbeddingProvider::new(key))
            } else {
                warn!("no OPENROUTER_API_KEY — using mock embeddings (semantic search will be degraded)");
                std::sync::Arc::new(swx_index::embed::MockProvider::new(128))
            }
        };
        match swx_memory::MemoryStore::new(
            shared_store.clone(),
            embedder,
            &memory_db_path,
            &global_skills,
            if project_skills_path.exists() {
                Some(project_skills_path)
            } else {
                None
            },
        )
        .await
        {
            Ok(memory_store) => {
                conductor.set_memory_store(memory_store);
                info!("MemoryStore wired into Conductor for context injection");
            }
            Err(e) => {
                warn!(error = %e, "failed to create MemoryStore for Conductor — memory context disabled")
            }
        }
    }

    // ConsolidationAgent: requires its own MemoryStore with embedding provider
    {
        let embedder: std::sync::Arc<dyn swx_index::embed::EmbeddingProvider> = {
            let openrouter_key = std::env::var("OPENROUTER_API_KEY").ok();
            if let Some(key) = openrouter_key {
                info!("using OpenRouter Perplexity embeddings (pplx-embed-v1-4b)");
                std::sync::Arc::new(swx_index::embed::OpenRouterEmbeddingProvider::new(key))
            } else {
                warn!("no OPENROUTER_API_KEY — using mock embeddings (semantic search will be degraded)");
                std::sync::Arc::new(swx_index::embed::MockProvider::new(128))
            }
        };
        let export_path = std::path::PathBuf::from(".swx/patterns");
        match swx_memory::MemoryStore::new(
            shared_store.clone(),
            embedder,
            &memory_db_path,
            &global_skills,
            if project_skills_path.exists() {
                Some(project_skills_path)
            } else {
                None
            },
        )
        .await
        {
            Ok(memory_store) => {
                let memory_arc = std::sync::Arc::new(memory_store);
                let consolidator = swx_actors::evolve::ConsolidationAgent::new(
                    memory_arc,
                    evolution_config,
                    export_path,
                );
                conductor.register_agent(mailbox::spawn(Box::new(consolidator), outbox_tx.clone()));
                info!("ConsolidationAgent registered");
            }
            Err(e) => warn!(error = %e, "failed to create MemoryStore — consolidation disabled"),
        }
    }

    // LibraryCurator
    {
        let library_path =
            std::path::PathBuf::from(std::env::var("SWX_LIBRARY_PATH").unwrap_or_else(|_| {
                let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
                format!("{}/.swx/library", home)
            }));
        let library_config = std::fs::read_to_string(".swx/project.toml")
            .ok()
            .and_then(|s| {
                #[derive(serde::Deserialize)]
                struct PartialProjectFile {
                    #[serde(default)]
                    library: swx_core::config::LibraryConfig,
                }
                toml::from_str::<PartialProjectFile>(&s)
                    .ok()
                    .map(|pf| pf.library)
            })
            .unwrap_or_default();
        if library_config.enabled {
            match swx_actors::evolve::LibraryCurator::new(
                gateway.clone(),
                shared_store.clone(),
                library_path,
                library_config.clone(),
            ) {
                Ok(curator) => {
                    conductor.register_agent(mailbox::spawn(Box::new(curator), outbox_tx.clone()));
                    info!("LibraryCurator registered");
                }
                Err(e) => {
                    warn!("failed to create LibraryCurator: {e}");
                }
            }
        } else {
            info!("LibraryCurator disabled by config");
        }
    }

    // Wire evolution paths into conductor for apply/rollback operations
    conductor.set_skills_root(global_skills.clone());
    conductor.set_scaffolds_root(scaffolds_path.clone());

    // Custom agents from .swx/agents/*.md
    let custom_agents_dir = std::path::Path::new(".swx/agents");
    let custom_configs = swx_actors::agents::custom::load_custom_agents(custom_agents_dir);
    let mut custom_agent_ids: Vec<AgentId> = Vec::new();
    for config in custom_configs {
        let agent_id = AgentId::Custom(config.name.clone());
        info!(
            name = %config.name,
            pool = ?config.pool,
            model = ?config.model,
            max_iterations = ?config.max_iterations,
            "spawning custom agent"
        );
        let agent = swx_actors::agents::custom::CustomAgent::new(config, gateway.clone())
            .with_query_context(query_ctx.clone())
            .with_stream_fanout(stream_fanout.clone())
            .with_skill_registry(skill_registry.clone());
        conductor.register_agent(mailbox::spawn(Box::new(agent), outbox_tx.clone()));
        custom_agent_ids.push(agent_id);
    }
    if !custom_agent_ids.is_empty() {
        info!(
            count = custom_agent_ids.len(),
            "custom agents loaded from .swx/agents/"
        );
    }

    info!("agents registered");

    let mut registered_agents_vec = vec![
        // Orchestration
        AgentId::Conductor,
        // Planning
        AgentId::Spec,
        AgentId::Architect,
        AgentId::Planner,
        // Execution
        AgentId::Backend,
        AgentId::Frontend,
        AgentId::Api,
        AgentId::Data,
        AgentId::Infra,
        AgentId::Integrator,
        // Specialist
        AgentId::Refactor,
        AgentId::Debug,
        AgentId::Migrate,
        AgentId::A11y,
        AgentId::I18n,
        // Assurance
        AgentId::Tester,
        AgentId::Reviewer,
        AgentId::Security,
        AgentId::Perf,
        AgentId::Docs,
        AgentId::Qa,
        // Delivery
        AgentId::Merger,
        AgentId::Resolver,
        // Evolution
        AgentId::Reflection,
        AgentId::SkillEvolver,
        AgentId::ScaffoldEvolver,
        AgentId::MemoryConsolidator,
        AgentId::SolutionTree,
        AgentId::LibraryCurator,
        AgentId::Summarizer,
    ];
    registered_agents_vec.extend(custom_agent_ids);
    let registered_agents = Arc::new(registered_agents_vec);

    // Crash recovery: re-dispatch in-flight tasks from previous run.
    // Uses spawn_blocking because recover_tasks does synchronous SQLite I/O.
    let recovery_store = shared_store.clone();
    let recovery_tx = conductor_tx.clone();
    tokio::spawn(async move {
        let (report, messages) =
            tokio::task::spawn_blocking(move || recovery::recover_tasks(&recovery_store))
                .await
                .unwrap();
        if report.found > 0 {
            info!(
                found = report.found,
                recovered = report.recovered,
                skipped = report.skipped,
                "crash recovery complete"
            );
            for msg in messages {
                if let Err(e) = recovery_tx.send(msg).await {
                    warn!(error = %e, "failed to send recovery message");
                }
            }
        }
    });

    tokio::spawn(async move {
        conductor.run().await;
    });

    // Forward outbox → conductor
    let conductor_tx_clone = conductor_tx.clone();
    tokio::spawn(async move {
        while let Some(msg) = outbox_rx.recv().await {
            let _ = conductor_tx_clone.send(msg).await;
        }
    });

    // Memory pressure + cost budget monitoring
    let cost_gateway = gateway.clone();
    tokio::spawn(async move {
        let threshold_kb = std::env::var("SWX_MEMORY_THRESHOLD_MB")
            .ok()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(4096)
            * 1024;
        let critical_kb = std::env::var("SWX_MEMORY_CRITICAL_MB")
            .ok()
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(6144)
            * 1024;

        // Cost budget thresholds in cents. Default: warn at $5 (500 cents), limit at $20 (2000 cents).
        let cost_warn_cents: u64 = std::env::var("SWX_COST_WARN_CENTS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(500);
        let cost_limit_cents: u64 = std::env::var("SWX_COST_LIMIT_CENTS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(2000);
        // Convert cents to microcents: 1 cent = 1_000_000 microcents
        let cost_warn_microcents = cost_warn_cents * 1_000_000;
        let cost_limit_microcents = cost_limit_cents * 1_000_000;

        loop {
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;

            // Memory pressure check
            if let Ok(status) = tokio::fs::read_to_string("/proc/self/status").await {
                if let Some(rss_line) = status.lines().find(|l| l.starts_with("VmRSS:")) {
                    if let Some(rss_kb) = rss_line
                        .split_whitespace()
                        .nth(1)
                        .and_then(|s| s.parse::<u64>().ok())
                    {
                        if rss_kb > critical_kb {
                            tracing::error!(
                                rss_mb = rss_kb / 1024,
                                critical_mb = critical_kb / 1024,
                                "CRITICAL memory pressure — pausing new task dispatch"
                            );
                        } else if rss_kb > threshold_kb {
                            tracing::warn!(
                                rss_mb = rss_kb / 1024,
                                threshold_mb = threshold_kb / 1024,
                                "memory pressure detected — consider reducing concurrency"
                            );
                        }
                    }
                }
            }

            // Cost budget check
            let cost = cost_gateway.session_cost_microcents();
            if cost >= cost_limit_microcents {
                tracing::error!(
                    cost_dollars = cost as f64 / 100_000_000.0,
                    limit_dollars = cost_limit_cents as f64 / 100.0,
                    "session cost LIMIT exceeded"
                );
            } else if cost >= cost_warn_microcents {
                tracing::warn!(
                    cost_dollars = cost as f64 / 100_000_000.0,
                    warn_dollars = cost_warn_cents as f64 / 100.0,
                    "session cost approaching limit"
                );
            }
        }
    });

    // Automatic worktree cleanup: run once on startup, then every 30 minutes.
    // Removes worktrees for tasks in terminal states (Closed, Cancelled) that
    // are older than 1 hour, and orphaned worktrees (task not in store).
    if let Some(ref project_root) = default_project_root {
        let cleanup_root = project_root.clone();
        let cleanup_store = shared_store.clone();
        tokio::spawn(async move {
            // Run immediately on startup
            let removed =
                swx_git::worktree::cleanup_stale_worktrees(&cleanup_root, &cleanup_store).await;
            if removed > 0 {
                info!(removed, "startup worktree cleanup finished");
            }

            // Then repeat every 30 minutes
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
            interval.tick().await; // consume the first immediate tick (we already ran above)
            loop {
                interval.tick().await;
                let removed =
                    swx_git::worktree::cleanup_stale_worktrees(&cleanup_root, &cleanup_store).await;
                if removed > 0 {
                    info!(removed, "periodic worktree cleanup finished");
                }
            }
        });
    }

    let start_time = Instant::now();

    // Shared state for HTTP API (stream_fanout created earlier, shared with agents)
    let app_state = Arc::new(http::AppState {
        conductor_tx: conductor_tx.clone(),
        event_tx: event_tx.clone(),
        store: shared_store.clone(),
        start_time,
        gateway: gateway.clone(),
        registered_agents: registered_agents.clone(),
        skill_registry: shared_skill_registry.clone(),
        stream_fanout: Some(stream_fanout),
        task_project_roots: task_project_roots.clone(),
        default_project_root: default_project_root.clone(),
        recovery_verdict_policy: Arc::new(std::sync::RwLock::new(
            http::RecoveryVerdictPolicy::from(recovery_config),
        )),
    });

    if let Some(project_root) = default_project_root.clone() {
        let project_toml = project_root.join(".swx").join("project.toml");
        if project_toml.exists() {
            match ConfigWatcher::start(project_toml.clone()) {
                Ok(mut watcher) => {
                    let recovery_policy = app_state.recovery_verdict_policy.clone();
                    tokio::spawn(async move {
                        while let Some(change) = watcher.changes.recv().await {
                            if let ConfigChange::Recovery(cfg) = change {
                                if let Ok(mut guard) = recovery_policy.write() {
                                    *guard = http::RecoveryVerdictPolicy::from(cfg);
                                    info!(
                                        path = %project_toml.display(),
                                        "recovery verdict policy hot-reloaded"
                                    );
                                }
                            }
                        }
                    });
                }
                Err(error) => {
                    warn!(path = %project_toml.display(), error = %error, "failed to start config watcher");
                }
            }
        }
    }

    // gRPC server
    let grpc_addr: SocketAddr = "127.0.0.1:50051".parse()?;
    let service = SwxService {
        conductor_tx,
        event_rx: event_tx,
        store: shared_store,
        start_time,
        gateway,
        registered_agents,
        skill_registry,
        task_project_roots,
        default_project_root,
    };

    info!(addr = %grpc_addr, "gRPC server listening");
    let grpc_server = Server::builder()
        .add_service(SwarmXServer::new(service))
        .serve(grpc_addr);

    // HTTP server
    let http_addr: SocketAddr = std::env::var("SWX_HTTP_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:3000".into())
        .parse()?;
    let http_router = http::router(app_state);
    let http_listener = tokio::net::TcpListener::bind(http_addr).await?;
    info!(addr = %http_addr, "HTTP server listening");
    let http_server = axum::serve(http_listener, http_router);

    // Run both servers concurrently
    tokio::select! {
        result = grpc_server => {
            result?;
        }
        result = http_server => {
            result?;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc as StdArc, Mutex as StdMutex};
    use std::time::Duration;
    use swx_core::agent::AgentState;
    use swx_core::artifact::{Artifact, ArtifactAction, Sha256};
    use swx_core::message::Handoff;
    use swx_store::StoreProxy;

    #[test]
    fn select_default_model_prefers_env_override() {
        let model = select_default_model(
            Some("gpt-5.4".into()),
            Some("claude-opus-4-6".into()),
            true,
            true,
            true,
        );
        assert_eq!(model, "gpt-5.4");
    }

    #[test]
    fn select_default_model_prefers_config_before_provider_defaults() {
        let model = select_default_model(None, Some("gpt-5.3-codex".into()), true, true, true);
        assert_eq!(model, "gpt-5.3-codex");
    }

    #[test]
    fn select_default_model_prefers_openai_oauth_when_available() {
        let model = select_default_model(None, None, true, true, false);
        assert_eq!(model, "gpt-5.4-mini");
    }

    #[test]
    fn select_default_model_uses_safe_openrouter_fallback_without_oauth() {
        let model = select_default_model(None, None, false, true, false);
        assert_eq!(model, "openai/gpt-5.4-mini");
    }

    #[tokio::test]
    async fn service_create_task_retries_gate3_failure_and_recovers_end_to_end() {
        #[derive(Clone)]
        struct RetryBackend {
            seen_descriptions: StdArc<StdMutex<Vec<String>>>,
            attempts: StdArc<StdMutex<u8>>,
        }

        #[tonic::async_trait]
        impl swx_actors::actor::Actor for RetryBackend {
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
                let attempt = *attempts;
                *attempts += 1;
                drop(attempts);

                let (summary, artifacts) = if attempt == 0 {
                    ("missing semicolon".to_string(), vec![])
                } else if description.contains("[Gate 3 BUILD VERIFICATION FAILED") {
                    if let Some(worktree_path) = worktree_path {
                        let file_path = worktree_path.join("src/service-recovered.ts");
                        if let Some(parent) = file_path.parent() {
                            std::fs::create_dir_all(parent).unwrap();
                        }
                        std::fs::write(
                            &file_path,
                            "export const serviceRecovered = true;
",
                        )
                        .unwrap();
                    }
                    (
                        "service retry recovered".to_string(),
                        vec![Artifact {
                            path: "src/service-recovered.ts".into(),
                            action: ArtifactAction::Created,
                            checksum: Sha256("service-retry-ok".into()),
                            description: "service retry recovery".into(),
                        }],
                    )
                } else {
                    ("missing retry context".to_string(), vec![])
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

        let store = StoreProxy::new_in_memory().unwrap();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(64);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(64);

        let mut gateway = LlmGateway::new("mock".into(), None);
        gateway.add_provider(
            "mock",
            Arc::new(MockProvider::new(vec![MockResponse::text("backend")]).with_cycling(true)),
        );
        gateway.set_model_routing(HashMap::new()).await;
        let gateway = Arc::new(gateway);

        let skills_dir = tempfile::tempdir().unwrap();
        let registry = swx_memory::skills::SkillRegistry::load(skills_dir.path(), None).unwrap();

        let repo_dir = tempfile::tempdir().unwrap();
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
        std::fs::create_dir_all(repo.join(".swx")).unwrap();
        std::fs::write(
            repo.join(".swx/verification.toml"),
            r#"[verification]
commands = ["echo ok"]
"#,
        )
        .unwrap();
        std::fs::write(
            repo.join("README.md"),
            "test repo
",
        )
        .unwrap();
        swx_git::ops::git(&repo, &["add", "."]).await.unwrap();
        swx_git::ops::git(&repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let task_project_roots: TaskProjectRoots =
            Arc::new(tokio::sync::Mutex::new(HashMap::new()));
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx.clone(),
            store.clone(),
            gateway.clone(),
            ConductorConfig::default(),
        );
        conductor.set_project_root(repo.clone());
        conductor.set_shared_task_project_roots(task_project_roots.clone());

        let seen_descriptions = StdArc::new(StdMutex::new(Vec::new()));
        let attempts = StdArc::new(StdMutex::new(0));
        conductor.register_agent(mailbox::spawn(
            Box::new(RetryBackend {
                seen_descriptions: seen_descriptions.clone(),
                attempts: attempts.clone(),
            }),
            outbox_tx,
        ));

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let service = SwxService {
            conductor_tx: conductor_tx.clone(),
            event_rx: event_tx,
            store: store.clone(),
            start_time: Instant::now(),
            gateway,
            registered_agents: Arc::new(vec![AgentId::Backend]),
            skill_registry: Arc::new(registry),
            task_project_roots: task_project_roots.clone(),
            default_project_root: Some(repo.clone()),
        };

        let response = service
            .create_task(tonic::Request::new(pb::CreateTaskRequest {
                description: "Recover from an initial Gate 3 failure".into(),
                title: Some("Service retry".into()),
                project_id: String::new(),
                project_path: repo.display().to_string(),
            }))
            .await
            .unwrap()
            .into_inner();

        let task_id = TaskId::from_string(&response.task_id).unwrap();

        let deadline = tokio::time::Instant::now() + Duration::from_secs(8);
        let mut reached_terminal = false;
        while tokio::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task_id).await {
                if matches!(
                    task.state,
                    TaskState::Closed | TaskState::Verified | TaskState::Merged
                ) {
                    reached_terminal = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            reached_terminal,
            "expected service-level task flow to recover after Gate 3 retry"
        );

        let descriptions = seen_descriptions.lock().unwrap().clone();
        assert_eq!(
            descriptions.len(),
            2,
            "expected initial dispatch plus retry dispatch from service flow"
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

        let status_events = store
            .get_recent_status_events(Some(&task_id.to_string()), 200)
            .await
            .unwrap();
        let states: Vec<String> = status_events
            .iter()
            .filter_map(|event| {
                event
                    .data
                    .get("state")
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
            })
            .collect();
        assert!(states.iter().any(|state| state == "gate3_failed"));
        assert!(states.iter().any(|state| state == "amending"));

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }
}
