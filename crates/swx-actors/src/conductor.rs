use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

use swx_core::agent::{AgentId, AgentPool};
use swx_core::config::{ConductorConfig, EvolutionConfig, GitHubConfig};
use swx_core::gate::GateId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload, ReviewMode, Severity};
use swx_core::skill::SkillInvocationResult;
use swx_core::task::{Task, TaskState};
use swx_llm::gateway::LlmGateway;
use tokio::sync::{broadcast, mpsc, Mutex};
use tokio::task::JoinSet;
use tracing::{error, info, warn};

use crate::router::TaskRouter;

use crate::actor::ActorHandle;
use crate::artifact_materializer;
use crate::assurance_pipeline::{
    acceptance_criteria_for_review, build_review_request_payload, build_review_snapshot,
    prepare_final_integration_qa, required_final_integration_transitions,
    review_description_for_task, review_mode_for_task,
};
use crate::assurance_policy::{
    assurance_agents_for_task, assurance_dispatch_plan, assurance_parse_error_reason,
    bundle_assurance_round, gate5_decision, mark_assurance_approved, new_assurance_state,
    remove_pending_assurance_agent, AssuranceRoundOutcome, AssuranceState, Gate5Decision,
};
use crate::delivery_policy::{
    continuation_after_approval, failure_task_maintenance_plan, successful_task_maintenance_plan,
    ApprovalContinuation,
};
use crate::dependency_policy::{
    dependent_task_blocked_reason, evaluate_dependency_status, format_failed_dependencies,
    DependencySnapshot, DependencyStatus,
};
use crate::gatekeeper::{GateKeeper, SharedStore};
use crate::planning::PlanningContractManifest;
use crate::planning_pipeline::{
    build_planned_subtasks, decide_planner_dispatch, prepare_planner_subtasks,
    validate_architecture_handoff, validate_spec_handoff, PlannerDispatchDecision,
    PlannerPreparationOutcome, PlanningDependencyState, PlanningRetryCounter,
    PlanningValidationOutcome,
};
use crate::post_merge_pipeline::{
    prepare_gate6_retry_dispatch, prepare_successful_post_merge_effect,
};
use crate::post_merge_policy::{
    outcome_for_failed_gate6, outcome_for_missing_worktree, outcome_for_passed_gate6,
    successful_plan_for_close_without_verification, successful_plan_for_verified_close,
    PostMergeOutcome, SuccessfulPostMergePlan,
};
use crate::retry_pipeline::{
    build_contextual_retry_description, gate3_failure_metadata, prepare_debug_handoff_action,
    prepare_gate3_failure_action, prepare_retry_replay_action, prepare_reviewer_amend_action,
    DebugHandoffAction, Gate3FailureAction, RetryReplayAction, ReviewerAmendAction,
};
use crate::retry_policy::budget_resume_feedback;
use crate::startup_resume_pipeline::{
    build_startup_resume_dispatch_plan, prepare_startup_continuation,
    prepare_startup_in_review_mode, StartupContinuation, StartupResumeDispatchPlan,
};
use crate::tools::query_peer::PendingQueries;

/// Accumulated context for tasks in the planning phase.
struct PlanningContext {
    original_description: String,
    worktree_path: Option<PathBuf>,
    gate1_attempts: u32,
    gate2_attempts: u32,
    spec_manifest_attempts: u32,
    architecture_manifest_attempts: u32,
    planning_consistency_attempts: u32,
    planner_retry_attempts: u32,
}

/// Tracks an applied evolution for auto-rollback monitoring.
#[allow(dead_code)]
struct EvolutionMonitor {
    kind: String,
    target: String,
    tasks_since_applied: u32,
    successes: u32,
    failures: u32,
}

/// Result from a background task dispatch pipeline.
/// The Conductor spawns classification/worktree work as background tokio tasks
/// and receives results via a channel, allowing parallel task dispatch.
enum DispatchOutcome {
    /// Task is ready to be routed to an agent.
    Ready {
        task_id: TaskId,
        target: AgentId,
        description: String,
        worktree_path: Option<PathBuf>,
        permit: tokio::sync::OwnedSemaphorePermit,
        /// New worktree that was created (path, branch) — needs caching in Conductor state.
        new_worktree: Option<(PathBuf, String)>,
    },
    /// Background dispatch failed — needs escalation.
    Failed { task_id: TaskId, reason: String },
}

/// Number of consecutive Gate 3 failures before dispatching to `@debug` for
/// root cause analysis instead of re-sending to the same agent.
const GATE3_DEBUG_THRESHOLD: u8 = 2;
const GATE3_MAX_TOTAL_FAILURES: u8 = 6; // After 6 total failures (2 normal + 2 debug cycles), give up

/// Maximum number of times a parent task can be replanned before escalating
/// to ArbiterHold.
const MAX_REPLANS: u8 = 2;
const LEGACY_USER_PAUSE_REASON: &str = "paused by user";
const SPEC_DOC_PATH: &str = ".swx/runtime-docs/spec.md";
const ARCHITECTURE_DOC_PATH: &str = ".swx/runtime-docs/architecture.md";
const EPHEMERAL_PLANNING_ARTIFACT_TYPES: &[&str] = &[
    "spec",
    "spec_manifest",
    "architecture",
    "architecture_manifest",
    "plan",
    "data_design",
    "api_contract",
];

fn is_legacy_user_paused_blocked(state: &TaskState) -> bool {
    matches!(state, TaskState::Blocked { reason } if reason == LEGACY_USER_PAUSE_REASON)
}

fn planning_doc_reference_lines() -> &'static str {
    "Read the planning documents from the worktree instead of expecting inline copies:\n- .swx/runtime-docs/spec.md\n- .swx/runtime-docs/spec.contracts.json\n- .swx/runtime-docs/architecture.md\n- .swx/runtime-docs/architecture.contracts.json"
}

fn spec_doc_reference_line() -> &'static str {
    "Read the specification from the worktree instead of expecting an inline copy:\n- .swx/runtime-docs/spec.md"
}

fn format_task_output_scope(task: &Task) -> String {
    if task.outputs.is_empty() {
        "- (no task output files were recorded; rely on the implementation summary and recent edits)"
            .into()
    } else {
        task.outputs
            .iter()
            .map(|artifact| format!("- {}", artifact.path.display()))
            .collect::<Vec<_>>()
            .join("\n")
    }
}

fn dedup_preserve_order(values: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut deduped = Vec::with_capacity(values.len());
    for value in values {
        if seen.insert(value.clone()) {
            deduped.push(value.clone());
        }
    }
    deduped
}

fn extend_unique(dest: &mut Vec<String>, values: &[String]) {
    let mut seen: HashSet<String> = dest.iter().cloned().collect();
    for value in values {
        if seen.insert(value.clone()) {
            dest.push(value.clone());
        }
    }
}

fn task_output_files(task: &Task) -> Vec<String> {
    task.outputs
        .iter()
        .map(|artifact| artifact.path.display().to_string())
        .collect()
}

fn merge_failure_requires_external_cleanup(detail: &str) -> bool {
    detail.contains("would be overwritten by merge")
        || detail.contains("Please commit your changes or stash them before you merge")
        || detail.contains("Please move or remove them before you merge")
}

fn merge_task_outputs(
    existing: &mut Vec<swx_core::artifact::Artifact>,
    updates: &[swx_core::artifact::Artifact],
) {
    for artifact in updates {
        if let Some(index) = existing
            .iter()
            .position(|current| current.path == artifact.path)
        {
            existing[index] = artifact.clone();
        } else {
            existing.push(artifact.clone());
        }
    }
}

fn format_skill_invocation_detail(
    prefix: &str,
    skill_id: &str,
    result: &SkillInvocationResult,
) -> String {
    if !result.success {
        format!("{prefix}: skill {skill_id} failed")
    } else if result.scripts_run.is_empty() {
        format!("{prefix}: skill {skill_id} loaded (advisory only; no scripts executed)")
    } else {
        format!(
            "{prefix}: skill {skill_id} passed ({} script{})",
            result.scripts_run.len(),
            if result.scripts_run.len() == 1 {
                ""
            } else {
                "s"
            }
        )
    }
}

fn ephemeral_planning_doc_paths() -> Vec<PathBuf> {
    EPHEMERAL_PLANNING_ARTIFACT_TYPES
        .iter()
        .filter_map(|artifact_type| artifact_materializer::artifact_relative_path(artifact_type))
        .collect()
}

/// Heuristic to decide whether a task description warrants the full
/// spec -> architect -> planner planning pipeline.  Short, simple tasks
/// skip planning and route directly to an execution agent.
fn needs_planning(description: &str) -> bool {
    // Only skip planning for very short, obviously single-action tasks.
    // Must be < 80 chars AND contain a "skip" keyword to be considered trivial.
    let lower = description.to_lowercase();
    let trivial_keywords = [
        "fix ",
        "update ",
        "change ",
        "rename ",
        "bump ",
        "typo",
        "style fix",
    ];
    if description.len() < 80 && trivial_keywords.iter().any(|kw| lower.contains(kw)) {
        return false;
    }
    // Everything else goes through planning
    true
}

/// The Conductor orchestrates task routing, gate enforcement, and agent coordination.
pub struct Conductor {
    agents: HashMap<AgentId, Vec<ActorHandle>>,
    /// Round-robin counters for agent pool dispatch.
    agent_rr: HashMap<AgentId, usize>,
    /// Sticky routing: maps task_id → pool instance index for consistent dispatch.
    task_affinity: HashMap<TaskId, (AgentId, usize)>,
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    store: SharedStore,
    gateway: Arc<LlmGateway>,
    gatekeeper: GateKeeper,
    router: TaskRouter,
    config: ConductorConfig,
    /// Default per-task token budget.
    task_budget_default: u64,
    /// Map of task_id -> worktree path for gate checks.
    worktree_paths: HashMap<TaskId, PathBuf>,
    /// Map of task_id -> handoff summary for reviewer context.
    handoff_summaries: HashMap<TaskId, String>,
    /// Optional memory store for injecting context into task descriptions.
    /// Wrapped in Arc to allow sharing with background dispatch tasks.
    memory: Option<Arc<swx_memory::MemoryStore>>,
    /// Counter for tasks since last skill evolution trigger.
    tasks_since_evolution: u32,
    /// Counter for tasks since last scaffold evolution trigger.
    tasks_since_scaffold_evolution: u32,
    /// Counter for tasks since last consolidation trigger.
    tasks_since_consolidation: u32,
    /// Counter for tasks since last library curation trigger.
    tasks_since_library_curation: u32,
    /// Cached active principles text (refreshed on LibraryCurateComplete).
    cached_principles: Option<String>,
    /// Library configuration (for curation interval and thresholds).
    library_config: Option<swx_core::config::LibraryConfig>,
    /// Evolution config (for interval).
    evolution_config: EvolutionConfig,
    /// Tasks currently in planning phase, with accumulated context.
    planning_state: HashMap<TaskId, PlanningContext>,
    /// Tasks currently in assurance phase, tracking pending agent responses.
    assurance_state: HashMap<TaskId, AssuranceState>,
    /// Root path for skills (for evolution apply/rollback).
    skills_root: Option<PathBuf>,
    /// Root path for scaffolds (for evolution apply/rollback).
    scaffolds_root: Option<PathBuf>,
    /// Tracks applied evolution IDs with task count for auto-rollback monitoring.
    evolution_monitor: HashMap<String, EvolutionMonitor>,
    /// Default project root (git repo root) for creating worktrees.
    /// Used as fallback when a task doesn't specify its own project_path.
    project_root: Option<PathBuf>,
    /// Shared per-task project roots, set from CreateTaskRequest.project_path.
    /// Takes precedence over self.project_root when resolving worktree location.
    /// Shared with HTTP/gRPC handlers who populate it at task creation time.
    shared_task_project_roots: Option<Arc<Mutex<HashMap<TaskId, PathBuf>>>>,
    /// Messages that couldn't be delivered because agent mailboxes were full.
    /// Retried at the start of each loop iteration.
    pending_sends: Vec<Message>,
    /// Shared pending query registry. Agents register oneshot senders here when using
    /// the query_peer tool; the Conductor resolves them when it can answer the query.
    pending_queries: Option<PendingQueries>,
    /// Tools used per task, populated from Handoff messages for reflection metadata.
    task_tools_used: HashMap<TaskId, Vec<String>>,
    /// Skills invoked per task, populated from Handoff messages for reflection metadata.
    task_skills_invoked: HashMap<TaskId, Vec<String>>,
    /// GitHub integration config. When enabled, the Conductor creates PRs after merge
    /// and syncs issue labels on state transitions.
    github_config: Option<GitHubConfig>,
    /// Semaphore limiting concurrent agent executions. Prevents resource exhaustion
    /// when many tasks are dispatched simultaneously.
    agent_semaphore: Arc<tokio::sync::Semaphore>,
    /// Owned semaphore permits for active task executions. Released on Handoff or failure.
    active_permits: HashMap<TaskId, tokio::sync::OwnedSemaphorePermit>,
    /// Channel for receiving results from background dispatch tasks (classification + worktree).
    dispatch_rx: mpsc::Receiver<DispatchOutcome>,
    /// Sender side of dispatch channel, cloned into background tasks.
    dispatch_tx: mpsc::Sender<DispatchOutcome>,
    /// Direct skill registry reference (independent of MemoryStore).
    /// Wrapped in RwLock for record_invocation() mutation.
    skill_registry_direct: Option<Arc<std::sync::RwLock<swx_memory::skills::SkillRegistry>>>,
    /// Tasks currently awaiting `@debug` diagnosis after hitting the Gate 3
    /// circuit breaker.  Maps task_id → original agent that was failing.
    gate3_debug_pending: HashMap<TaskId, AgentId>,
}

/// Resolve an agent hint to an AgentId, falling back to LLM classification.
/// This is a free function (not a method) so it can be used inside spawned tasks.
async fn resolve_agent_hint_or_classify(
    hint: Option<&str>,
    description: &str,
    available: &[AgentId],
    task_id: &TaskId,
    gateway: Arc<LlmGateway>,
) -> AgentId {
    if let Some(hint) = hint {
        let normalized = hint.trim_start_matches('@');
        match normalized {
            "frontend" => return AgentId::Frontend,
            "backend" => return AgentId::Backend,
            "api" => return AgentId::Api,
            "data" => return AgentId::Data,
            "infra" => return AgentId::Infra,
            "integrator" => return AgentId::Integrator,
            "refactor" => return AgentId::Refactor,
            "debug" => return AgentId::Debug,
            "migrate" => return AgentId::Migrate,
            "a11y" => return AgentId::A11y,
            "i18n" => return AgentId::I18n,
            _ => {} // Fall through to LLM classification
        }
    }
    if available.is_empty() {
        AgentId::Backend
    } else {
        let router = TaskRouter::new(gateway);
        router
            .classify(description, available, &task_id.to_string())
            .await
    }
}

impl Conductor {
    pub fn new(
        inbox: mpsc::Receiver<Message>,
        event_tx: broadcast::Sender<Message>,
        store: SharedStore,
        gateway: Arc<LlmGateway>,
        config: ConductorConfig,
    ) -> Self {
        let gatekeeper = GateKeeper::new(store.clone());
        let router = TaskRouter::new(gateway.clone());
        let agent_semaphore = Arc::new(tokio::sync::Semaphore::new(config.max_concurrent_agents));
        let (dispatch_tx, dispatch_rx) = mpsc::channel(64);
        Self {
            agents: HashMap::new(),
            agent_rr: HashMap::new(),
            task_affinity: HashMap::new(),
            inbox,
            event_tx,
            store,
            gateway,
            gatekeeper,
            router,
            config,
            task_budget_default: 10_000_000,
            worktree_paths: HashMap::new(),
            handoff_summaries: HashMap::new(),
            memory: None,
            tasks_since_evolution: 0,
            tasks_since_scaffold_evolution: 0,
            tasks_since_consolidation: 0,
            tasks_since_library_curation: 0,
            cached_principles: None,
            library_config: None,
            evolution_config: EvolutionConfig::default(),
            planning_state: HashMap::new(),
            assurance_state: HashMap::new(),
            skills_root: None,
            scaffolds_root: None,
            evolution_monitor: HashMap::new(),
            project_root: None,
            shared_task_project_roots: None,
            pending_sends: Vec::new(),
            pending_queries: None,
            task_tools_used: HashMap::new(),
            task_skills_invoked: HashMap::new(),
            github_config: None,
            agent_semaphore,
            active_permits: HashMap::new(),
            dispatch_rx,
            dispatch_tx,
            skill_registry_direct: None,
            gate3_debug_pending: HashMap::new(),
        }
    }

    pub fn set_library_config(&mut self, config: swx_core::config::LibraryConfig) {
        self.library_config = Some(config);
    }

    /// Enable GitHub integration. When configured, the Conductor creates PRs after merge
    /// and syncs issue labels on state transitions.
    pub fn set_github_config(&mut self, config: GitHubConfig) {
        if config.integration || config.issues {
            info!(
                integration = config.integration,
                issues = config.issues,
                owner = %config.owner,
                repo = %config.repo,
                "GitHub integration enabled"
            );
            self.github_config = Some(config);
        }
    }

    /// Set the shared pending-query registry. Agents and the Conductor share this map
    /// so the Conductor can resolve oneshot channels when answering queries.
    pub fn set_pending_queries(&mut self, pq: PendingQueries) {
        self.pending_queries = Some(pq);
    }

    /// Set the default project root for worktree isolation. Used as fallback when
    /// a task doesn't specify its own project_path.
    pub fn set_project_root(&mut self, path: PathBuf) {
        self.project_root = Some(path);
    }

    /// Set the shared per-task project roots map. Populated by HTTP/gRPC handlers
    /// at task creation time, consumed here when creating worktrees.
    pub fn set_shared_task_project_roots(&mut self, roots: Arc<Mutex<HashMap<TaskId, PathBuf>>>) {
        self.shared_task_project_roots = Some(roots);
    }

    /// Set the memory store for injecting context into task descriptions.
    pub fn set_memory_store(&mut self, memory: swx_memory::MemoryStore) {
        self.memory = Some(Arc::new(memory));
    }

    fn task_worktree_path(&self, task: &Task) -> Option<PathBuf> {
        self.worktree_paths
            .get(&task.id)
            .cloned()
            .or_else(|| task.project_path.clone())
    }

    /// Set the skill registry directly (independent of MemoryStore).
    pub fn set_skill_registry(&mut self, registry: Arc<swx_memory::skills::SkillRegistry>) {
        self.skill_registry_direct = Some(Arc::new(std::sync::RwLock::new(
            Arc::try_unwrap(registry).unwrap_or_else(|arc| (*arc).clone()),
        )));
    }

    /// Set a shared RwLock-wrapped skill registry (shared with HTTP API for live counts).
    pub fn set_shared_skill_registry(
        &mut self,
        registry: Arc<std::sync::RwLock<swx_memory::skills::SkillRegistry>>,
    ) {
        self.skill_registry_direct = Some(registry);
    }

    /// Record a skill invocation on the shared registry and persist to SQLite.
    fn record_skill_invocation(&self, skill_id: &str, success: bool) {
        if let Some(ref rw) = self.skill_registry_direct {
            if let Ok(mut reg) = rw.write() {
                reg.record_invocation(skill_id, success);
            }
        }
        // Persist to SQLite store (fire-and-forget; log on error).
        let store = self.store.clone();
        let skill_id = skill_id.to_string();
        tokio::spawn(async move {
            if let Err(e) = store.record_skill_invocation(&skill_id, success).await {
                tracing::warn!(skill_id = %skill_id, error = %e, "failed to persist skill invocation");
            }
        });
    }

    /// Return a cloned SkillRegistry wrapped in an Arc, if a memory store is configured.
    fn skill_registry(&self) -> Option<Arc<swx_memory::skills::SkillRegistry>> {
        if let Some(ref rw) = self.skill_registry_direct {
            rw.read().ok().map(|reg| Arc::new(reg.clone()))
        } else {
            self.memory.as_ref().map(|m| Arc::new(m.skills().clone()))
        }
    }

    fn apply_handoff_accounting(
        &mut self,
        task_id: TaskId,
        task: &mut Task,
        handoff: &swx_core::message::Handoff,
    ) {
        merge_task_outputs(&mut task.outputs, &handoff.artifacts);
        task.tokens_used = task.tokens_used.saturating_add(handoff.tokens_used);

        let unique_tools = dedup_preserve_order(&handoff.tools_used);
        if !unique_tools.is_empty() {
            extend_unique(
                self.task_tools_used.entry(task_id).or_default(),
                &unique_tools,
            );
        }

        let unique_skills = dedup_preserve_order(&handoff.skills_invoked);
        if !unique_skills.is_empty() {
            extend_unique(
                self.task_skills_invoked.entry(task_id).or_default(),
                &unique_skills,
            );
            for skill_id in &unique_skills {
                self.record_skill_invocation(skill_id, true);
            }
        }
    }

    /// Extract file paths from task artifacts, detect skill triggers, and return
    /// (skill_id, body) pairs to inject into agent context via `ContextBuilder::active_skill()`.
    fn auto_inject_skills(&mut self, task: &swx_core::task::Task) -> Vec<(String, String)> {
        let memory = match self.memory.as_ref() {
            Some(m) => m,
            None => return vec![],
        };

        if task.outputs.is_empty() {
            return vec![];
        }

        let file_paths: Vec<String> = task
            .outputs
            .iter()
            .map(|a| a.path.to_string_lossy().to_string())
            .collect();
        let actions: Vec<&str> = task
            .outputs
            .iter()
            .map(|a| match a.action {
                swx_core::artifact::ArtifactAction::Created => "created",
                _ => "modified",
            })
            .collect();
        let triggers = swx_core::skill::detect_triggers_with_actions(&file_paths, &actions);

        if triggers.is_empty() {
            return vec![];
        }

        let mut injected = Vec::new();
        let registry = memory.skills();

        for trigger in &triggers {
            let skill_id = trigger.default_skill_id();
            if let Some(_meta) = registry.get(skill_id) {
                if let Ok(body) = registry.load_body(skill_id) {
                    tracing::info!(
                        skill = skill_id,
                        "auto-injecting skill for trigger {:?}",
                        trigger
                    );
                    injected.push((skill_id.to_string(), body));
                    self.task_skills_invoked
                        .entry(task.id)
                        .or_default()
                        .push(skill_id.to_string());
                }
            }
        }

        injected
    }

    /// Set evolution config for periodic SkillEvolver triggering.
    pub fn set_evolution_config(&mut self, config: EvolutionConfig) {
        self.evolution_config = config;
    }

    /// Set skills root path for evolution apply/rollback.
    pub fn set_skills_root(&mut self, path: PathBuf) {
        self.skills_root = Some(path);
    }

    /// Set scaffolds root path for evolution apply/rollback.
    pub fn set_scaffolds_root(&mut self, path: PathBuf) {
        self.scaffolds_root = Some(path);
    }

    /// Load evolved scaffold prompts for an agent from `.swx/scaffolds/`.
    /// Checks for both `@agent_name` and `base_prompt` files.
    /// Also injects active library principles (cached, refreshed when invalidated).
    async fn load_scaffold_context(&mut self, agent: &AgentId) -> String {
        let mut parts = Vec::new();

        // Load active principles from library (cached, refreshed when invalidated)
        if self.cached_principles.is_none() {
            match self.store.list_active_principles().await {
                Ok(principles) if !principles.is_empty() => {
                    let text = principles
                        .iter()
                        .enumerate()
                        .map(|(i, p)| format!("{}. {} — {}", i + 1, p.title, p.body))
                        .collect::<Vec<_>>()
                        .join("\n");
                    self.cached_principles = Some(text);
                }
                _ => {
                    self.cached_principles = Some(String::new());
                }
            }
        }

        if let Some(ref principles) = self.cached_principles {
            if !principles.is_empty() {
                parts.push(format!("[Universal Principles]\n{}", principles));
            }
        }

        let Some(ref root) = self.scaffolds_root else {
            if parts.is_empty() {
                return String::new();
            }
            return format!("\n[Evolved Instructions]\n{}\n", parts.join("\n"));
        };

        // Load base prompt (applies to all agents)
        let base_path = root.join("base_prompt");
        if let Ok(content) = std::fs::read_to_string(&base_path) {
            if !content.trim().is_empty() {
                parts.push(content.trim().to_string());
            }
        }

        // Load agent-specific scaffold (e.g., @backend, @frontend)
        let agent_path = root.join(format!("@{}", agent.to_string().to_lowercase()));
        if let Ok(content) = std::fs::read_to_string(&agent_path) {
            if !content.trim().is_empty() {
                parts.push(content.trim().to_string());
            }
        }

        if parts.is_empty() {
            return String::new();
        }

        format!("\n[Evolved Instructions]\n{}\n", parts.join("\n"))
    }

    /// Set the default per-task token budget.
    pub fn set_task_budget_default(&mut self, budget: u64) {
        self.task_budget_default = budget;
    }

    pub fn register_agent(&mut self, handle: ActorHandle) {
        let id = handle.id.clone();
        let pool = self.agents.entry(id.clone()).or_default();
        let instance = pool.len();
        pool.push(handle);
        if instance > 0 {
            info!(agent = %id, instance, "registered agent (pool instance)");
        } else {
            info!(agent = %id, "registered agent");
        }
    }

    /// Set worktree path for a task (used by gate checks).
    pub fn set_worktree_path(&mut self, task_id: TaskId, path: PathBuf) {
        self.worktree_paths.insert(task_id, path);
    }

    /// Check if all three planning agents (Spec, Architect, Planner) are registered.
    fn planning_agents_registered(&self) -> bool {
        self.agents.contains_key(&AgentId::Spec)
            && self.agents.contains_key(&AgentId::Architect)
            && self.agents.contains_key(&AgentId::Planner)
    }

    /// Emit a state transition event on the event bus so SSE/timeline can track it.
    /// Also persists the event to SQLite so it survives restarts and page refreshes.
    async fn emit_state_change(
        &self,
        task_id: TaskId,
        agent: Option<AgentId>,
        new_state: &str,
        detail: Option<String>,
    ) {
        let from = agent.unwrap_or(AgentId::Conductor);
        let msg = Message::new(
            from,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: new_state.to_string(),
                detail,
            },
        );
        // Persist to SQLite store
        {
            if let Err(e) = self.store.insert_event_message(&msg).await {
                warn!(error = %e, "failed to persist state change event");
            }
        }
        let _ = self.event_tx.send(msg);
    }

    /// Returns the list of registered routable agent IDs (Execution + Specialist pools).
    fn routable_agents(&self) -> Vec<AgentId> {
        self.agents
            .keys()
            .filter(|id| {
                matches!(
                    id.pool(),
                    swx_core::agent::AgentPool::Execution | swx_core::agent::AgentPool::Specialist
                )
            })
            .cloned()
            .collect()
    }

    /// Run the conductor's message routing loop.
    ///
    /// Uses `tokio::select!` to process both incoming messages and background
    /// dispatch results concurrently. This allows multiple tasks to be classified
    /// and dispatched in parallel rather than blocking the main loop on each
    /// LLM classification call.
    pub async fn run(&mut self) {
        info!("conductor started");
        let startup_tasks = self.store.list_tasks(None, None).await.unwrap_or_default();
        let startup_plan = build_startup_resume_dispatch_plan(&startup_tasks);
        self.replay_startup_dispatch_plan(&startup_plan).await;

        loop {
            tokio::select! {
                // Prefer dispatch results — they're cheap to finalize and unblock agents
                biased;

                outcome = self.dispatch_rx.recv() => {
                    if let Some(outcome) = outcome {
                        self.finalize_dispatch(outcome).await;
                    }
                }

                msg = self.inbox.recv() => {
                let Some(msg) = msg else { break };
                // Retry any pending sends from previous iterations
                self.drain_pending_sends();

                // Persist every message to the store for timeline trace
                {
                    if let Err(e) = self.store.insert_message(&msg).await {
                        warn!(error = %e, task = %msg.task_ref, kind = ?msg.kind, "failed to persist message");
                    }
                }

                // Broadcast all messages to event bus
                let _ = self.event_tx.send(msg.clone());

                match msg.kind {
                    MessageKind::TaskAssign => {
                        self.handle_task_assign(&msg).await;
                    }
                    MessageKind::Handoff => {
                        self.handle_handoff(&msg).await;
                    }
                    MessageKind::Feedback => {
                        self.handle_feedback(&msg).await;
                    }
                    MessageKind::Status => {
                        self.handle_status(&msg).await;
                    }
                    MessageKind::ReviewRequest => {
                        // ReviewRequest only goes outbound (Conductor -> Reviewer), never inbound
                        warn!("unexpected ReviewRequest received by conductor");
                    }
                    MessageKind::ReflectionRequest => {
                        warn!("unexpected ReflectionRequest received by conductor");
                    }
                    MessageKind::ReflectionComplete => {
                        info!(from = %msg.from, task = %msg.task_ref, "reflection complete");
                        self.emit_state_change(msg.task_ref, Some(AgentId::Reflection), "reflection_complete", Some("reflection recorded".into())).await;
                    }
                    MessageKind::SkillEvolveRequest => {
                        warn!("unexpected SkillEvolveRequest received by conductor");
                    }
                    MessageKind::SkillEvolveComplete => {
                        if let MessagePayload::SkillEvolveComplete {
                            evolutions_proposed,
                            evolutions_applied,
                        } = &msg.payload
                        {
                            info!(
                                from = %msg.from,
                                proposed = evolutions_proposed,
                                applied = evolutions_applied,
                                "skill evolution complete"
                            );
                            self.emit_state_change(msg.task_ref, Some(AgentId::SkillEvolver), "skill_evolve_complete",
                                Some(format!("proposed: {}, applied: {}", evolutions_proposed, evolutions_applied))).await;
                        }
                    }
                    MessageKind::ScaffoldEvolveRequest => {
                        warn!("unexpected ScaffoldEvolveRequest received by conductor");
                    }
                    MessageKind::ScaffoldEvolveComplete => {
                        if let MessagePayload::ScaffoldEvolveComplete {
                            evolutions_proposed,
                            evolutions_applied,
                        } = &msg.payload
                        {
                            info!(
                                from = %msg.from,
                                proposed = evolutions_proposed,
                                applied = evolutions_applied,
                                "scaffold evolution complete"
                            );
                            self.emit_state_change(msg.task_ref, Some(AgentId::ScaffoldEvolver), "scaffold_evolve_complete",
                                Some(format!("proposed: {}, applied: {}", evolutions_proposed, evolutions_applied))).await;
                        }
                    }
                    MessageKind::ConsolidateRequest => {
                        warn!("unexpected ConsolidateRequest received by conductor");
                    }
                    MessageKind::ConsolidateComplete => {
                        if let MessagePayload::ConsolidateComplete {
                            patterns_created,
                            patterns_merged,
                            episodes_archived,
                        } = &msg.payload
                        {
                            info!(
                                from = %msg.from,
                                created = patterns_created,
                                merged = patterns_merged,
                                archived = episodes_archived,
                                "consolidation complete"
                            );
                        }
                    }
                    MessageKind::LibraryCurateRequest => {
                        warn!("unexpected LibraryCurateRequest received by conductor");
                    }
                    MessageKind::LibraryCurateComplete => {
                        if let MessagePayload::LibraryCurateComplete { promoted, adopted, principles_created, conflicts_resolved } = &msg.payload {
                            tracing::info!(
                                promoted, adopted, principles_created, conflicts_resolved,
                                "library curation complete"
                            );
                            if *principles_created > 0 {
                                self.cached_principles = None; // Force refresh on next load_scaffold_context
                            }
                            self.emit_state_change(
                                msg.task_ref,
                                Some(AgentId::LibraryCurator),
                                "library_curation_complete",
                                Some(format!("promoted={promoted} adopted={adopted} principles={principles_created} conflicts={conflicts_resolved}")),
                            ).await;
                        }
                    }
                    MessageKind::TreeSearchRequest => {
                        warn!("unexpected TreeSearchRequest received by conductor");
                    }
                    MessageKind::TreeSearchComplete => {
                        self.handle_tree_search_complete(&msg).await;
                    }
                    MessageKind::BranchComplete => {
                        // Route to SolutionTreeAgent
                        self.route_to_agent_nonblocking(&msg);
                    }
                    MessageKind::Query => {
                        self.handle_query(&msg).await;
                    }
                    MessageKind::QueryResponse => {
                        self.handle_query_response(&msg).await;
                    }
                    MessageKind::Escalation => {
                        warn!(from = %msg.from, task = %msg.task_ref, "escalation received");
                    }
                    MessageKind::ArbiterCommand => {
                        self.handle_arbiter_command(&msg).await;
                    }
                    MessageKind::PostMergeVerifyRequest => {
                        // Outbound only (Conductor -> Resolver)
                        warn!("unexpected PostMergeVerifyRequest received by conductor");
                    }
                    MessageKind::PostMergeVerifyComplete => {
                        if let MessagePayload::PostMergeVerifyComplete { passed, ref output } = msg.payload {
                            info!(
                                task = %msg.task_ref,
                                passed = passed,
                                "post-merge verification complete from @resolver"
                            );
                            if !passed {
                                warn!(task = %msg.task_ref, output = %output, "resolver reports post-merge verification failure");
                            }
                        }
                    }
                    MessageKind::EvolutionApprove => {
                        self.handle_evolution_approve(&msg).await;
                    }
                    MessageKind::EvolutionReject => {
                        self.handle_evolution_reject(&msg).await;
                    }
                    MessageKind::EvolutionRollback => {
                        self.handle_evolution_rollback(&msg).await;
                    }
                    MessageKind::EvolutionApplyResult => {
                        if let MessagePayload::EvolutionApplyResult { ref evolution_id, success, ref message } = msg.payload {
                            if success {
                                info!(evolution = %evolution_id, "evolution applied: {message}");
                            } else {
                                warn!(evolution = %evolution_id, "evolution apply failed: {message}");
                            }
                        }
                    }
                    _ => {
                        self.route_to_agent_nonblocking(&msg);
                    }
                }
                } // msg branch
            } // select!
        } // loop

        info!("conductor stopped");
    }

    async fn replay_startup_dispatch_plan(&mut self, startup_plan: &StartupResumeDispatchPlan) {
        self.replay_startup_blocked_parent_checks(&startup_plan.blocked_parent_ids)
            .await;
        self.replay_startup_dependency_rechecks(&startup_plan.blocked_dependency_rechecks)
            .await;
        self.replay_startup_retrying_tasks(&startup_plan.retrying_task_ids)
            .await;
        self.replay_startup_in_review_tasks(&startup_plan.in_review_task_ids)
            .await;
        self.replay_startup_approved_tasks(&startup_plan.approved_task_ids)
            .await;
        self.replay_startup_merged_tasks(&startup_plan.merged_task_ids)
            .await;
        self.replay_startup_verified_tasks(&startup_plan.verified_task_ids)
            .await;
    }

    async fn replay_startup_blocked_parent_checks(&mut self, parent_ids: &[TaskId]) {
        for parent_id in parent_ids {
            info!(parent = %parent_id, "startup: checking if blocked parent can complete");
            self.try_complete_parent(*parent_id).await;
        }
    }

    async fn replay_startup_dependency_rechecks(
        &mut self,
        dependency_rechecks: &[crate::startup_resume_policy::BlockedDependencyRecheck],
    ) {
        for candidate in dependency_rechecks {
            info!(
                task = %candidate.task_id,
                dependency = %candidate.dependency_id,
                "startup: re-evaluating blocked task dependencies"
            );
            self.try_unblock_dependents(candidate.dependency_id).await;
        }
    }

    async fn replay_startup_retrying_tasks(&mut self, task_ids: &[TaskId]) {
        for task_id in task_ids {
            if let Some(mut task) = self.load_task(task_id).await {
                info!(task = %task_id, "startup: resuming retrying task");
                self.resume_retrying_task(&mut task).await;
            }
        }
    }

    async fn replay_startup_in_review_tasks(&mut self, task_ids: &[TaskId]) {
        for task_id in task_ids {
            if let Some(mut task) = self.load_task(task_id).await {
                let has_children = self
                    .store
                    .list_tasks(None, None)
                    .await
                    .ok()
                    .map(|tasks| tasks.iter().any(|child| child.parent_id == Some(*task_id)))
                    .unwrap_or(false);
                let has_handoff_summary = self
                    .cached_or_persisted_handoff_summary(*task_id)
                    .await
                    .is_some();

                match prepare_startup_in_review_mode(&task, has_children, has_handoff_summary) {
                    Some(crate::startup_resume_policy::InReviewResumeMode::FinalIntegrationQa) => {
                        info!(task = %task_id, "startup: resuming parent final QA review");
                        self.dispatch_final_integration_qa(&mut task).await;
                    }
                    Some(crate::startup_resume_policy::InReviewResumeMode::Assurance) => {
                        info!(task = %task_id, "startup: resuming assurance review");
                        self.dispatch_assurance_review(&mut task).await;
                    }
                    None => {}
                }
            }
        }
    }

    async fn replay_startup_approved_tasks(&mut self, task_ids: &[TaskId]) {
        for task_id in task_ids {
            if let Some(mut task) = self.load_task(task_id).await {
                match prepare_startup_continuation(&task) {
                    Ok(Some(StartupContinuation::Approved)) => {
                        info!(task = %task_id, "startup: resuming approved task merge flow");
                        self.continue_after_approval(&mut task).await;
                    }
                    Ok(_) => {}
                    Err(error) => {
                        error!(task = %task_id, error = %error, "failed to prepare startup continuation");
                    }
                }
            }
        }
    }

    async fn replay_startup_merged_tasks(&mut self, task_ids: &[TaskId]) {
        for task_id in task_ids {
            if let Some(task) = self.load_task(task_id).await {
                match prepare_startup_continuation(&task) {
                    Ok(Some(StartupContinuation::Merged)) => {
                        info!(task = %task_id, "startup: resuming merged task post-merge actions");
                        self.post_merge_actions(&task, None).await;
                    }
                    Ok(_) => {}
                    Err(error) => {
                        error!(task = %task_id, error = %error, "failed to prepare startup continuation");
                    }
                }
            }
        }
    }

    async fn replay_startup_verified_tasks(&mut self, task_ids: &[TaskId]) {
        for task_id in task_ids {
            if let Some(task) = self.load_task(task_id).await {
                match prepare_startup_continuation(&task) {
                    Ok(Some(StartupContinuation::Verified { closed_task })) => {
                        info!(task = %task_id, "startup: finalizing verified task");
                        self.update_task_in_store(&closed_task).await;
                        self.finalize_successful_task(&closed_task).await;
                    }
                    Ok(_) => {}
                    Err(error) => {
                        error!(task = %task_id, error = %error, "failed to prepare startup continuation");
                    }
                }
            }
        }
    }

    /// Finalize a background dispatch result: cache state, load scaffold, route to agent.
    async fn finalize_dispatch(&mut self, outcome: DispatchOutcome) {
        match outcome {
            DispatchOutcome::Ready {
                task_id,
                target,
                description,
                worktree_path,
                permit,
                new_worktree,
            } => {
                // Store the semaphore permit
                self.active_permits.insert(task_id, permit);

                // Cache worktree path
                if let Some((ref path, ref branch)) = new_worktree {
                    self.worktree_paths.insert(task_id, path.clone());
                    if let Some(mut task) = self.load_task(&task_id).await {
                        task.branch = Some(branch.clone());
                        self.update_task_in_store(&task).await;
                    }
                    self.emit_state_change(
                        task_id,
                        None,
                        "worktree_created",
                        Some(format!("{}", path.display())),
                    )
                    .await;
                } else if let Some(ref wt) = worktree_path {
                    self.worktree_paths
                        .entry(task_id)
                        .or_insert_with(|| wt.clone());
                }

                // Inject evolved scaffold context for the target agent
                let scaffold_ctx = self.load_scaffold_context(&target).await;
                let description = if scaffold_ctx.is_empty() {
                    description
                } else {
                    format!("{}{}", description, scaffold_ctx)
                };

                self.emit_state_change(
                    task_id,
                    Some(target.clone()),
                    "in_progress",
                    Some(format!("routed to {}", target)),
                )
                .await;

                let routed_msg = Message::new(
                    AgentId::Conductor,
                    target,
                    MessageKind::TaskAssign,
                    task_id,
                    MessagePayload::TaskAssign {
                        description,
                        worktree_path,
                    },
                );
                self.route_to_agent_nonblocking(&routed_msg);
            }
            DispatchOutcome::Failed { task_id, reason } => {
                error!(task = %task_id, reason = %reason, "background dispatch failed");
                self.escalate_to_arbiter_hold(task_id, &reason).await;
            }
        }
    }

    /// Route a message to an agent without blocking. If the agent's mailbox is full,
    /// the message is queued for retry on the next loop iteration.
    /// Route a message to an agent, using round-robin selection when multiple
    /// instances exist in a pool. Prefers idle instances over busy ones.
    /// Route a message to an agent pool with sticky affinity.
    /// Once a task is assigned to a specific pool instance, all subsequent
    /// messages for that task go to the same instance (prevents race conditions
    /// when amend cycles re-dispatch to the pool).
    fn route_to_agent_nonblocking(&mut self, msg: &Message) {
        if let Some(handles) = self.agents.get(&msg.to) {
            if handles.is_empty() {
                warn!(agent = %msg.to, "agent pool is empty");
                return;
            }

            let pool_len = handles.len();
            let selected = if pool_len == 1 {
                0
            } else {
                // Sticky routing: reuse previous instance for this task
                if let Some((agent, idx)) = self.task_affinity.get(&msg.task_ref) {
                    if *agent == msg.to && *idx < pool_len {
                        *idx
                    } else {
                        // Agent type changed — pick new instance
                        pick_pool_instance(&mut self.agent_rr, msg.to.clone(), handles)
                    }
                } else {
                    pick_pool_instance(&mut self.agent_rr, msg.to.clone(), handles)
                }
            };

            // Record affinity
            self.task_affinity
                .insert(msg.task_ref, (msg.to.clone(), selected));

            match handles[selected].try_send(msg.clone()) {
                Ok(()) => {}
                Err(tokio::sync::mpsc::error::TrySendError::Full(m)) => {
                    warn!(agent = %msg.to, task = %msg.task_ref, instance = selected, "agent mailbox full, queuing for retry");
                    self.pending_sends.push(m);
                }
                Err(tokio::sync::mpsc::error::TrySendError::Closed(_)) => {
                    error!(agent = %msg.to, instance = selected, "agent mailbox closed");
                }
            }
        } else {
            warn!(agent = %msg.to, "no agent registered for routing target");
        }
    }

    /// Drain the pending_sends queue, retrying each message non-blockingly.
    fn drain_pending_sends(&mut self) {
        if self.pending_sends.is_empty() {
            return;
        }
        let pending = std::mem::take(&mut self.pending_sends);
        let count = pending.len();
        let mut still_pending = Vec::new();
        for msg in pending {
            if let Some(handles) = self.agents.get(&msg.to) {
                // Try first idle instance, then round-robin
                let idx = if handles.len() <= 1 {
                    0
                } else {
                    handles
                        .iter()
                        .position(|h| *h.state_rx.borrow() == swx_core::agent::AgentState::Idle)
                        .unwrap_or(0)
                };
                if let Some(handle) = handles.get(idx) {
                    match handle.try_send(msg.clone()) {
                        Ok(()) => {}
                        Err(tokio::sync::mpsc::error::TrySendError::Full(m)) => {
                            still_pending.push(m);
                        }
                        Err(tokio::sync::mpsc::error::TrySendError::Closed(_)) => {
                            error!(agent = %msg.to, "agent mailbox closed (dropping pending message)");
                        }
                    }
                }
            }
        }
        if !still_pending.is_empty() {
            info!(
                retried = count,
                still_pending = still_pending.len(),
                "drained pending sends"
            );
        }
        self.pending_sends = still_pending;
    }

    /// Handle incoming TaskAssign: classify via router and forward to agent.
    async fn handle_task_assign(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let description = match &msg.payload {
            MessagePayload::TaskAssign { description, .. } => description.clone(),
            _ => return,
        };

        // Resolve worktree for task isolation. Priority:
        // 1. Explicitly provided worktree_path in the message
        // 2. Previously created worktree (from in-memory map, survives re-dispatches)
        // 3. Create new worktree from project root
        let mut worktree_path = match &msg.payload {
            MessagePayload::TaskAssign { worktree_path, .. } => worktree_path.clone(),
            _ => None,
        };

        // Check if we already have a worktree for this task (re-dispatch after review/amend/resume)
        if worktree_path.is_none() {
            if let Some(existing) = self.worktree_paths.get(&task_id) {
                if existing.exists() {
                    info!(task = %task_id, path = %existing.display(), "reusing existing worktree");
                    worktree_path = Some(existing.clone());
                } else {
                    warn!(task = %task_id, path = %existing.display(), "cached worktree path no longer exists, will recreate");
                    self.worktree_paths.remove(&task_id);
                }
            }
        }

        // Legacy fallback for older sub-task runs that shared the parent's worktree.
        if worktree_path.is_none() {
            if let Some(task) = self.load_task(&task_id).await {
                if let Some(parent_id) = task.parent_id {
                    let project_root = task
                        .project_path
                        .clone()
                        .or_else(|| self.project_root.clone());
                    if let Some(root) = project_root {
                        let legacy_parent_wt = root.join(".worktrees").join(parent_id.to_string());
                        if legacy_parent_wt.exists() {
                            warn!(
                                task = %task_id,
                                parent = %parent_id,
                                path = %legacy_parent_wt.display(),
                                "falling back to legacy shared parent worktree"
                            );
                            worktree_path = Some(legacy_parent_wt.clone());
                            self.worktree_paths.insert(task_id, legacy_parent_wt);
                        }
                    }
                }
            }
        }

        if worktree_path.is_none() {
            // Resolve project root priority:
            // 1. task.project_path from DB (survives daemon restarts)
            // 2. per-task shared map (populated at task creation time)
            // 3. default project_root (daemon CWD)
            let task_stored_root = if let Some(task) = self.load_task(&task_id).await {
                task.project_path.clone()
            } else {
                None
            };
            let per_task_root = if let Some(ref shared) = self.shared_task_project_roots {
                let roots = shared.lock().await;
                roots.get(&task_id).cloned()
            } else {
                None
            };
            let project_root = task_stored_root
                .or(per_task_root)
                .or_else(|| self.project_root.clone());

            if let Some(root) = project_root {
                // Validate project root still exists on disk
                if !root.exists() {
                    error!(task = %task_id, path = %root.display(), "project_path does not exist on disk — failing task");
                    self.escalate_to_arbiter_hold(
                        task_id,
                        &format!("project_path '{}' does not exist", root.display()),
                    )
                    .await;
                    return;
                }

                let branch_name = format!("task/{}", task_id);
                let wt_dir = root.join(".worktrees").join(task_id.to_string());
                match swx_git::worktree::create(&root, &wt_dir, &branch_name).await {
                    Ok(wt) => {
                        info!(task = %task_id, path = %wt.path.display(), branch = %wt.branch, project = %root.display(), "created worktree");
                        worktree_path = Some(wt.path.clone());
                        self.worktree_paths.insert(task_id, wt.path);
                        // Update task.branch in store
                        if let Some(mut task) = self.load_task(&task_id).await {
                            task.branch = Some(branch_name);
                            self.update_task_in_store(&task).await;
                        }
                        self.emit_state_change(
                            task_id,
                            None,
                            "worktree_created",
                            Some(format!("{}", wt_dir.display())),
                        )
                        .await;
                    }
                    Err(e) => {
                        // Branch may already exist from a previous run — try reusing the worktree dir
                        if wt_dir.exists() {
                            info!(task = %task_id, path = %wt_dir.display(), "worktree already exists, reusing");
                            worktree_path = Some(wt_dir.clone());
                            self.worktree_paths.insert(task_id, wt_dir);
                        } else {
                            error!(task = %task_id, error = %e, project = %root.display(), "failed to create worktree — escalating to arbiter hold");
                            self.escalate_to_arbiter_hold(
                                task_id,
                                &format!("worktree creation failed: {}", e),
                            )
                            .await;
                            return;
                        }
                    }
                }
            } else {
                error!(task = %task_id, "no project root configured — cannot proceed. Set project_path on task or start daemon from a git repo.");
                self.escalate_to_arbiter_hold(
                    task_id,
                    "no project_path configured and no default project root",
                )
                .await;
                return;
            }
        }

        if let Some(ref wt) = worktree_path {
            self.worktree_paths.insert(task_id, wt.clone());
            if let Some(mut task) = self.load_task(&task_id).await {
                let mut updated = false;
                if task.branch.is_none() {
                    match swx_git::ops::current_branch(wt).await {
                        Ok(branch) if !branch.is_empty() && branch != "(detached)" => {
                            task.branch = Some(branch);
                            updated = true;
                        }
                        _ if task.parent_id.is_none() => {
                            let branch_name = format!("task/{}", task_id);
                            match swx_git::ops::git(wt, &["checkout", "-b", &branch_name]).await {
                                Ok(_) => {
                                    task.branch = Some(branch_name);
                                    updated = true;
                                }
                                Err(error) => {
                                    warn!(
                                        task = %task_id,
                                        path = %wt.display(),
                                        error = %error,
                                        "failed to create dedicated branch for explicit task worktree"
                                    );
                                }
                            }
                        }
                        _ => {}
                    }
                }
                if updated {
                    self.update_task_in_store(&task).await;
                }
            }
        }

        // Sub-tasks (those with a parent_id) skip the planning pipeline — they were
        // already decomposed by the planner and should go directly to execution agents.
        let is_sub_task = if let Some(task) = self.load_task(&task_id).await {
            task.parent_id.is_some()
        } else {
            false
        };

        // Planning pipeline: if enabled and all planning agents registered, route to SpecAgent
        // (but NOT for sub-tasks — they go straight to execution)
        // Simple tasks (short description, no complexity keywords) also skip planning.
        if is_sub_task && self.config.planning_enabled {
            info!(task = %task_id, "sub-task skipping planning pipeline, routing directly to execution agent");
        }
        let skip_planning_simple = !needs_planning(&description);
        if skip_planning_simple && !is_sub_task && self.config.planning_enabled {
            info!(task = %task_id, desc_len = description.len(), "simple task skipping planning pipeline (heuristic)");
        }
        if self.config.planning_enabled
            && self.planning_agents_registered()
            && !is_sub_task
            && !skip_planning_simple
        {
            info!(task = %task_id, "planning enabled, routing to SpecAgent");

            // Update task state in DB: assign to @spec and transition Created → Assigned → InProgress
            if let Some(mut task) = self.load_task(&task_id).await {
                task.agent = Some(AgentId::Spec);
                if matches!(task.state, TaskState::Created) {
                    let _ = task.transition(TaskState::Assigned);
                    let _ = task.transition(TaskState::InProgress);
                }
                self.update_task_in_store(&task).await;
            }
            // Set per-task token budget
            self.gateway
                .set_task_budget(&task_id.to_string(), self.task_budget_default)
                .await;

            self.emit_state_change(
                task_id,
                None,
                "planning_started",
                Some("routing to @spec for requirements analysis".into()),
            )
            .await;
            self.planning_state.insert(
                task_id,
                PlanningContext {
                    original_description: description.clone(),
                    worktree_path: worktree_path.clone(),
                    gate1_attempts: 0,
                    gate2_attempts: 0,
                    spec_manifest_attempts: 0,
                    architecture_manifest_attempts: 0,
                    planning_consistency_attempts: 0,
                    planner_retry_attempts: 0,
                },
            );
            let spec_msg = Message::new(
                AgentId::Conductor,
                AgentId::Spec,
                MessageKind::TaskAssign,
                task_id,
                MessagePayload::TaskAssign {
                    description,
                    worktree_path,
                },
            );
            self.route_to_agent_nonblocking(&spec_msg);
            return;
        } else if self.config.planning_enabled && !self.planning_agents_registered() {
            warn!(task = %task_id, "planning enabled but not all planning agents registered, falling through to normal routing");
        }

        // --- Execution path: spawn background task for LLM classification + context ---
        // This allows the Conductor to continue processing other messages while
        // the LLM classifies this task and memory context is assembled.
        let available = self.routable_agents();
        let semaphore = self.agent_semaphore.clone();
        let store = self.store.clone();
        let gateway = self.gateway.clone();
        let memory = self.memory.clone();
        let dispatch_tx = self.dispatch_tx.clone();
        let task_budget = self.task_budget_default;
        let has_permit = self.active_permits.contains_key(&task_id);

        tokio::spawn(async move {
            // Acquire concurrency permit if not already held
            let permit = if !has_permit {
                match semaphore.acquire_owned().await {
                    Ok(p) => p,
                    Err(_) => {
                        let _ = dispatch_tx
                            .send(DispatchOutcome::Failed {
                                task_id,
                                reason: "agent semaphore closed, cannot dispatch".into(),
                            })
                            .await;
                        return;
                    }
                }
            } else {
                // Re-dispatch path: task already holds a permit, acquire a temporary one
                // that will be dropped (the existing permit in active_permits is retained)
                match semaphore.acquire_owned().await {
                    Ok(p) => p,
                    Err(_) => {
                        let _ = dispatch_tx
                            .send(DispatchOutcome::Failed {
                                task_id,
                                reason: "agent semaphore closed".into(),
                            })
                            .await;
                        return;
                    }
                }
            };

            // Classify via router (LLM call — the main bottleneck this parallelizes)
            let router = TaskRouter::new(gateway.clone());
            let target = if available.is_empty() {
                AgentId::Backend
            } else {
                router
                    .classify(&description, &available, &task_id.to_string())
                    .await
            };

            info!(task = %task_id, agent = %target, "task routed (background)");

            // Update task.agent and transition Created → Assigned → InProgress
            {
                if let Ok(mut task) = store.get_task(&task_id).await {
                    task.agent = Some(target.clone());
                    if matches!(task.state, TaskState::Created) {
                        let _ = task.transition(TaskState::Assigned);
                        let _ = task.transition(TaskState::InProgress);
                    }
                    let _ = store.update_task(&task).await;
                }
            }

            // Set per-task token budget
            gateway
                .set_task_budget(&task_id.to_string(), task_budget)
                .await;

            // Assemble context using ContextBuilder (PRD §11.4)
            let description = {
                use crate::context_builder::ContextBuilder;

                let token_budget = 150_000;
                let mut builder = ContextBuilder::new(token_budget).task_spec(&description);

                // Inject memory context if available
                if let Some(ref memory) = memory {
                    let agent_str = target.to_string();
                    let project_str = {
                        store
                            .get_task(&task_id)
                            .await
                            .ok()
                            .map(|t| t.project.to_string())
                            .unwrap_or_default()
                    };
                    if !project_str.is_empty() {
                        match memory
                            .context_for_task(&description, &agent_str, &project_str, 5, 3)
                            .await
                        {
                            Ok(ctx) => {
                                let context_text =
                                    crate::evolve::reflection::format_memory_context(&ctx);
                                if !context_text.is_empty() {
                                    builder = builder.episodic_memories(&context_text);
                                }
                            }
                            Err(e) => {
                                warn!(error = %e, "failed to fetch memory context, continuing without it");
                            }
                        }
                    }
                }

                // Advisory skill injection: show available skills during initial dispatch
                if let Some(ref memory) = memory {
                    let registry = memory.skills();
                    let agent_str = target.to_string();
                    let skills = registry.for_agent(&agent_str);
                    if !skills.is_empty() {
                        let skill_list: Vec<String> = skills
                            .iter()
                            .take(8)
                            .map(|s| format!("- {} — {}", s.id, s.description))
                            .collect();
                        let skills_text = format!(
                            "\n## Available Skills\nYou can activate these skills using the activate_skill tool:\n{}\n",
                            skill_list.join("\n")
                        );
                        builder = builder.semantic_memories(&skills_text);
                    }
                }

                let built = builder.build();

                if !built.excluded.is_empty() {
                    info!(
                        task = %task_id,
                        excluded = built.excluded.len(),
                        tokens = built.total_estimated_tokens,
                        "context assembled with exclusions"
                    );
                }

                built.user_message
            };

            // Send result back to the Conductor main loop for finalization
            // (scaffold context injection + agent routing happen there)
            let _ = dispatch_tx
                .send(DispatchOutcome::Ready {
                    task_id,
                    target,
                    description,
                    worktree_path,
                    permit,
                    new_worktree: None, // worktree was already created inline above
                })
                .await;
        });
    }

    /// Handle inter-agent Query messages.
    /// The Conductor answers on behalf of the target agent using stored context
    /// (handoff summaries from sibling sub-tasks, task descriptions). This avoids
    /// the problem of target agents being busy in their own tool-use loops.
    async fn handle_query(&mut self, msg: &Message) {
        let question = match &msg.payload {
            MessagePayload::Query { question } => question.clone(),
            _ => return,
        };

        info!(
            from = %msg.from,
            to = %msg.to,
            task = %msg.task_ref,
            "query received: {}",
            if question.len() > 100 { &question[..100] } else { &question }
        );

        // Persist query in store
        {
            if let Err(e) = self.store.insert_message(msg).await {
                warn!(error = %e, "failed to persist query message");
            }
        }

        // If directed at Conductor, handle as a sub-task / coordination request
        if msg.to == AgentId::Conductor {
            info!(
                from = %msg.from,
                task = %msg.task_ref,
                "conductor handling query directly (sub-task request)"
            );
            return;
        }

        let target = msg.to.clone();
        let target_name = format!("{}", target).to_lowercase();
        let task_id = msg.task_ref;

        // Build answer from stored context: look for sibling sub-tasks assigned to the
        // target agent and collect their handoff summaries and descriptions.
        let answer = self.synthesize_query_answer(task_id, &target).await;

        // Resolve the pending oneshot if available (the querying agent's QueryPeerTool
        // registered a oneshot keyed by (task_id, target_agent_name))
        if let Some(ref pq) = self.pending_queries {
            let key = (task_id.to_string(), target_name.clone());
            let mut pending = pq.lock().await;
            if let Some(tx) = pending.remove(&key) {
                let _ = tx.send(answer.clone());
                info!(from = %msg.from, target = %target, task = %task_id, "resolved query via stored context");
            }
        }

        self.emit_state_change(
            task_id,
            Some(msg.from.clone()),
            "query_sent",
            Some(format!("@{} queried @{}", msg.from, msg.to)),
        )
        .await;
        self.emit_state_change(
            task_id,
            Some(target.clone()),
            "query_answered",
            Some(format!("conductor answered on behalf of @{}", target)),
        )
        .await;
    }

    /// Synthesize an answer for a query targeting a specific agent by looking up
    /// sibling sub-task handoff summaries, task descriptions, and any stored messages.
    async fn synthesize_query_answer(&self, querying_task_id: TaskId, target: &AgentId) -> String {
        // Find the parent of the querying task to locate sibling sub-tasks
        let parent_id = self
            .load_task(&querying_task_id)
            .await
            .and_then(|t| t.parent_id);

        let mut context_parts: Vec<String> = Vec::new();

        if let Some(pid) = parent_id {
            // List all tasks and filter for siblings assigned to the target agent
            if let Ok(all_tasks) = self.store.list_tasks(None, None).await {
                for sibling in &all_tasks {
                    if sibling.parent_id != Some(pid) {
                        continue;
                    }
                    if sibling.agent.as_ref() != Some(target) {
                        continue;
                    }

                    // Add the task description
                    context_parts.push(format!(
                        "## Task assigned to @{}\n{}",
                        target, sibling.title
                    ));

                    // Add handoff summary if available
                    if let Some(summary) = self.handoff_summaries.get(&sibling.id) {
                        context_parts
                            .push(format!("## Handoff summary from @{}\n{}", target, summary));
                    }
                }
            }
        }

        // Also check if the target has a handoff summary for the querying task directly
        if let Some(summary) = self.handoff_summaries.get(&querying_task_id) {
            context_parts.push(format!(
                "## Prior handoff summary for this task\n{}",
                summary
            ));
        }

        if context_parts.is_empty() {
            format!("No information currently available from @{}. They may still be working on their task.", target)
        } else {
            context_parts.join("\n\n")
        }
    }

    /// Handle QueryResponse messages — resolve the pending oneshot for the querying agent.
    async fn handle_query_response(&mut self, msg: &Message) {
        let (_question, answer, responder) = match &msg.payload {
            MessagePayload::QueryResponse {
                question,
                answer,
                responder,
            } => (question.clone(), answer.clone(), responder.clone()),
            _ => return,
        };

        info!(
            from = %msg.from,
            task = %msg.task_ref,
            responder = %responder,
            "query response received: {}",
            if answer.len() > 100 { &answer[..100] } else { &answer }
        );

        // Persist response in store
        {
            if let Err(e) = self.store.insert_message(msg).await {
                warn!(error = %e, "failed to persist query response message");
            }
        }

        // Resolve the pending oneshot for the querying agent
        let responder_name = format!("{}", responder).to_lowercase();
        if let Some(ref pq) = self.pending_queries {
            let key = (msg.task_ref.to_string(), responder_name.clone());
            let mut pending = pq.lock().await;
            if let Some(tx) = pending.remove(&key) {
                let _ = tx.send(answer.clone());
                info!(responder = %responder, task = %msg.task_ref, "resolved query response oneshot");
            }
        }

        self.emit_state_change(
            msg.task_ref,
            Some(responder.clone()),
            "query_answered",
            Some(format!("@{} answered query for @{}", responder, msg.to)),
        )
        .await;
    }

    async fn handle_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        // Release concurrency permit — this agent execution slot is now free
        self.active_permits.remove(&task_id);
        info!(from = %msg.from, task = %task_id, "handoff received");
        self.emit_state_change(
            task_id,
            Some(msg.from.clone()),
            "handoff",
            Some(format!("{} completed work", msg.from)),
        )
        .await;

        // Load task from store
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => {
                error!(task = %task_id, "failed to load task for handoff");
                return;
            }
        };

        // Copy artifacts, token usage, tools, and skills into task bookkeeping.
        if let MessagePayload::Handoff(ref handoff) = msg.payload {
            self.apply_handoff_accounting(task_id, &mut task, handoff);
        }
        self.update_task_in_store(&task).await;

        // Planning pipeline: if handoff is from a planning agent, handle in planning flow
        if msg.from.pool() == AgentPool::Planning {
            self.handle_planning_handoff(msg).await;
            return;
        }

        // Auto-commit: if the agent produced artifacts, commit them in the worktree
        // so diffs are visible and the branch consolidation merge works correctly.
        if !task.outputs.is_empty() {
            if let Some(wt) = self.worktree_paths.get(&task_id) {
                self.auto_commit_task_outputs(task_id, &task, wt).await;
            }
        }

        // Auto-resume: if the task is in ArbiterHold but the agent produced a valid
        // handoff (was working when hold was triggered), transition back to InProgress
        // so the normal Gate 3 pipeline can proceed.
        if matches!(task.state, TaskState::ArbiterHold { .. }) {
            info!(
                task = %task_id,
                from = %msg.from,
                "agent completed work while task was in ArbiterHold, auto-resuming"
            );
            if let Err(e) = task.transition(TaskState::InProgress) {
                error!(task = %task_id, error = %e, "failed to auto-resume from ArbiterHold");
                return;
            }
            self.update_task_in_store(&task).await;
            self.emit_state_change(
                task_id,
                Some(msg.from.clone()),
                "auto_resumed",
                Some("agent handoff received while in ArbiterHold, auto-resuming".into()),
            )
            .await;
        }

        // Gate 3 Circuit Breaker: intercept @debug handoff
        // When a task was dispatched to @debug for diagnosis, the handoff comes
        // back here.  Instead of running Gate 3 again, we inspect the diagnosis
        // and either escalate (UNFIXABLE/STRUCTURAL) or re-dispatch to the
        // original agent with the diagnosis appended.
        if msg.from == AgentId::Debug {
            if let Some(original_agent) = self.gate3_debug_pending.remove(&task_id) {
                let diagnosis = if let MessagePayload::Handoff(ref h) = msg.payload {
                    h.summary.clone()
                } else {
                    String::new()
                };
                self.handle_debug_handoff(task_id, &task, original_agent, &diagnosis)
                    .await;
                return;
            }
        }

        // Gate 3: Implementation Complete
        let worktree = self.task_worktree_path(&task);
        let worktree_path = worktree.unwrap_or_else(|| PathBuf::from("."));

        let gate3_result = self.gatekeeper.check_gate3(&task, &worktree_path).await;

        if !gate3_result.passed() {
            let gate3_output = gate3_result.output.clone();
            let gate3_failure = gate3_failure_metadata(&gate3_output);

            // Increment consecutive gate 3 failure counter
            task.gate3_failure_count = task.gate3_failure_count.saturating_add(1);
            info!(
                task = %task.id,
                gate3_failures = task.gate3_failure_count,
                threshold = GATE3_DEBUG_THRESHOLD,
                reason = %gate3_output,
                "gate 3 failed, re-dispatching to agent"
            );
            self.emit_state_change(
                task.id,
                task.agent.clone(),
                gate3_failure.state_event,
                Some(gate3_failure.state_detail.clone()),
            )
            .await;

            self.send_reflection_request(&task, gate3_failure.reflection_outcome, true)
                .await;
            self.invoke_triggered_skills_for_task(
                &task,
                &worktree_path,
                &gate3_failure.trigger_actions,
                gate3_failure.skill_detail_prefix,
            )
            .await;

            self.apply_failure_maintenance_plan(&task, "gate3 failure")
                .await;

            let budget_exhausted = if let MessagePayload::Handoff(ref h) = msg.payload {
                h.summary.contains("budget exhausted")
            } else {
                false
            };
            match prepare_gate3_failure_action(
                &task,
                &gate3_output,
                budget_exhausted,
                self.config.max_amend_attempts,
                GATE3_MAX_TOTAL_FAILURES,
                GATE3_DEBUG_THRESHOLD,
                &worktree_path.display().to_string(),
            ) {
                Gate3FailureAction::BudgetExhausted(plan) => {
                    warn!(task = %task.id, reason = %plan.reason);
                    if let Err(e) = task.transition(TaskState::BudgetExhausted {
                        reason: plan.reason.clone(),
                    }) {
                        error!(task = %task.id, error = %e, "failed to transition task to BudgetExhausted");
                        self.update_task_in_store(&task).await;
                        self.escalate_to_arbiter_hold(task.id, &plan.reason).await;
                        return;
                    }
                    self.update_task_in_store(&task).await;
                    self.emit_state_change(
                        task.id,
                        task.agent.clone(),
                        plan.state_event,
                        Some(plan.reason),
                    )
                    .await;
                }
                Gate3FailureAction::Escalate { reason } => {
                    warn!(task = %task.id, %reason);
                    self.update_task_in_store(&task).await;
                    self.escalate_to_arbiter_hold(task.id, &reason).await;
                }
                Gate3FailureAction::Debug(plan) => {
                    info!(
                        task = %task.id,
                        failures = task.gate3_failure_count,
                        original_agent = %plan.original_agent,
                        "gate 3 circuit breaker triggered, dispatching to @debug"
                    );
                    self.emit_state_change(
                        task.id,
                        task.agent.clone(),
                        plan.state_event,
                        Some(plan.state_detail),
                    )
                    .await;
                    self.gate3_debug_pending
                        .insert(task.id, plan.original_agent);
                    self.update_task_in_store(&task).await;
                    self.gateway
                        .set_task_budget(&task.id.to_string(), self.task_budget_default)
                        .await;
                    let debug_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Debug,
                        MessageKind::TaskAssign,
                        task.id,
                        MessagePayload::TaskAssign {
                            description: plan.description,
                            worktree_path: self.worktree_paths.get(&task.id).cloned(),
                        },
                    );
                    self.route_to_agent_nonblocking(&debug_msg);
                }
                Gate3FailureAction::Amend {
                    new_attempt,
                    state_detail,
                    active_feedback,
                } => {
                    self.apply_retry_amend_cycle(
                        &mut task,
                        new_attempt,
                        state_detail,
                        active_feedback,
                        "gate 3 amend",
                    )
                    .await;
                }
            }
            return;
        }

        // Gate 3 passed — reset consecutive failure counter
        if task.gate3_failure_count > 0 {
            info!(
                task = %task.id,
                previous_failures = task.gate3_failure_count,
                "gate 3 passed, resetting gate3_failure_count"
            );
            task.gate3_failure_count = 0;
            self.update_task_in_store(&task).await;
        }
        // Clean up any stale debug-pending entry (shouldn't exist here, but be safe)
        self.gate3_debug_pending.remove(&task.id);

        let actions: Vec<&str> = task
            .outputs
            .iter()
            .map(|a| match a.action {
                swx_core::artifact::ArtifactAction::Created => "created",
                _ => "modified",
            })
            .collect();
        self.invoke_triggered_skills_for_task(&task, &worktree_path, &actions, "gate3")
            .await;

        // Advance to InReview
        info!(task = %task.id, "gate 3 passed, advancing to InReview");
        if let Err(e) = task.transition(TaskState::InReview) {
            error!(task = %task.id, error = %e, "failed to transition task to InReview");
            return;
        }
        self.update_task_in_store(&task).await;
        self.emit_state_change(
            task.id,
            task.agent.clone(),
            "in_review",
            Some("gate 3 passed, dispatching to assurance pool".into()),
        )
        .await;

        // Store handoff summary for reviewer
        if let MessagePayload::Handoff(ref h) = msg.payload {
            self.handoff_summaries.insert(task.id, h.summary.clone());
        }

        self.dispatch_assurance_review(&mut task).await;
    }

    async fn cached_or_persisted_handoff_summary(&mut self, task_id: TaskId) -> Option<String> {
        if let Some(summary) = self.handoff_summaries.get(&task_id).cloned() {
            return Some(summary);
        }

        match self.store.get_messages_for_task(&task_id).await {
            Ok(messages) => {
                let summary =
                    messages
                        .into_iter()
                        .rev()
                        .find_map(|message| match message.payload {
                            MessagePayload::Handoff(handoff) => Some(handoff.summary),
                            _ => None,
                        })?;
                self.handoff_summaries.insert(task_id, summary.clone());
                Some(summary)
            }
            Err(e) => {
                warn!(
                    task = %task_id,
                    error = %e,
                    "failed to load persisted handoff summary"
                );
                None
            }
        }
    }

    async fn dispatch_assurance_review(&mut self, task: &mut Task) {
        let registered_agents: HashSet<AgentId> = self.agents.keys().cloned().collect();
        let assurance_agents = assurance_agents_for_task(&registered_agents, task);

        if assurance_agents.is_empty() {
            info!(task = %task.id, "no assurance agents registered, skipping review");
            self.advance_through_gate5(task).await;
            return;
        }

        info!(
            task = %task.id,
            count = assurance_agents.len(),
            "dispatching to assurance agents"
        );

        let dispatch_plan = assurance_dispatch_plan(&assurance_agents, self.task_budget_default);
        self.gateway
            .set_task_budget(&task.id.to_string(), dispatch_plan.budget)
            .await;
        self.assurance_state
            .insert(task.id, new_assurance_state(dispatch_plan.pending));

        let root_task_acceptance_criteria = if task.parent_id.is_none() {
            self.store
                .get_artifact(&task.id.to_string(), "spec")
                .await
                .ok()
                .flatten()
                .and_then(|a| artifact_materializer::extract_acceptance_criteria(&a.content))
        } else {
            None
        };
        let acceptance_criteria =
            acceptance_criteria_for_review(task, root_task_acceptance_criteria);

        // Resolve worktree path with disk fallback (handles post-recovery cache miss).
        let mut review_worktree = self.task_worktree_path(task);
        if review_worktree.is_none() {
            if let Some(parent_id) = task.parent_id {
                let project_root = task
                    .project_path
                    .as_deref()
                    .or(self.project_root.as_deref());
                if let Some(root) = project_root {
                    let task_wt = root.join(".worktrees").join(task.id.to_string());
                    if task_wt.exists() {
                        info!(
                            task = %task.id,
                            path = %task_wt.display(),
                            "resolved isolated sub-task worktree from disk for assurance review"
                        );
                        self.worktree_paths.insert(task.id, task_wt.clone());
                        review_worktree = Some(task_wt);
                    } else {
                        let legacy_parent_wt = root.join(".worktrees").join(parent_id.to_string());
                        if legacy_parent_wt.exists() {
                            warn!(
                                task = %task.id,
                                parent = %parent_id,
                                path = %legacy_parent_wt.display(),
                                "resolved legacy shared parent worktree from disk for assurance review"
                            );
                            self.worktree_paths
                                .insert(task.id, legacy_parent_wt.clone());
                            review_worktree = Some(legacy_parent_wt);
                        }
                    }
                }
            }
        }

        let handoff_summary = self
            .cached_or_persisted_handoff_summary(task.id)
            .await
            .unwrap_or_default();
        let changed_files = task_output_files(task);
        let review_mode = review_mode_for_task(task);
        let review_description = review_description_for_task(task, &format_task_output_scope(task));

        let scoped_snapshot = if task.parent_id.is_some() {
            review_worktree.as_ref().and_then(|wt| {
                let snapshot = build_review_snapshot(task, wt, &handoff_summary, &changed_files);
                if let Some(ref path) = snapshot {
                    info!(
                        task = %task.id,
                        path = %path.display(),
                        "created scoped review snapshot for sub-task assurance"
                    );
                }
                snapshot
            })
        } else {
            None
        };

        for agent_id in &assurance_agents {
            self.emit_state_change(
                task.id,
                Some(agent_id.clone()),
                "reviewing",
                Some(format!("{} started review", agent_id)),
            )
            .await;
            let review_msg = Message::new(
                AgentId::Conductor,
                agent_id.clone(),
                MessageKind::ReviewRequest,
                task.id,
                build_review_request_payload(
                    review_description.clone(),
                    handoff_summary.clone(),
                    acceptance_criteria.clone(),
                    changed_files.clone(),
                    review_mode.clone(),
                    scoped_snapshot.clone().or_else(|| review_worktree.clone()),
                ),
            );
            self.route_to_agent_nonblocking(&review_msg);
        }
    }

    async fn dispatch_final_integration_qa(&mut self, parent: &mut Task) {
        let parent_id = parent.id;
        info!(parent = %parent_id, "dispatching final integration QA check");

        let sibling_count = {
            if let Ok(all) = self.store.list_tasks(None, None).await {
                all.iter()
                    .filter(|t| t.parent_id == Some(parent_id))
                    .count()
            } else {
                0
            }
        };

        let (needs_in_progress, needs_in_review) =
            required_final_integration_transitions(&parent.state);
        if needs_in_progress {
            if let Err(e) = parent.transition(TaskState::InProgress) {
                error!(task = %parent_id, error = %e, "failed to transition parent for QA");
            }
            self.update_task_in_store(parent).await;
        }
        if needs_in_review {
            if let Err(e) = parent.transition(TaskState::InReview) {
                error!(task = %parent_id, error = %e, "failed to transition parent to InReview");
            }
            self.update_task_in_store(parent).await;
        }

        let qa_plan = prepare_final_integration_qa(
            sibling_count,
            &parent.description,
            self.worktree_paths.get(&parent_id).cloned(),
            self.task_budget_default,
        );
        self.assurance_state
            .insert(parent_id, new_assurance_state(qa_plan.pending_agents));
        let qa_msg = Message::new(
            AgentId::Conductor,
            qa_plan.target_agent,
            MessageKind::ReviewRequest,
            parent_id,
            qa_plan.payload,
        );
        self.gateway
            .set_task_budget(&parent_id.to_string(), qa_plan.budget)
            .await;
        self.route_to_agent_nonblocking(&qa_msg);
    }

    async fn latest_failed_gate_output(&self, task_id: TaskId, gate: GateId) -> Option<String> {
        self.store
            .get_latest_gate_result(&task_id, gate)
            .await
            .ok()
            .flatten()
            .filter(|result| !result.passed())
            .map(|result| result.output)
    }

    async fn latest_amend_detail(&self, task_id: TaskId) -> Option<String> {
        self.store
            .get_messages_for_task(&task_id)
            .await
            .ok()?
            .into_iter()
            .rev()
            .find_map(|message| match message.payload {
                MessagePayload::Status { state, detail } if state == "amend" => detail,
                _ => None,
            })
    }

    async fn dispatch_contextual_retry_assignment(
        &mut self,
        task: &Task,
        active_feedback: &str,
        log_context: &str,
    ) {
        if let Some(ref agent) = task.agent {
            let mut episodic_memories = None;

            if let Some(ref memory) = self.memory {
                let agent_str = agent.to_string();
                let project_str = task.project.to_string();
                match memory
                    .context_for_task(&task.description, &agent_str, &project_str, 5, 3)
                    .await
                {
                    Ok(ctx) => {
                        let context_text = crate::evolve::reflection::format_memory_context(&ctx);
                        if !context_text.is_empty() {
                            episodic_memories = Some(context_text);
                        }
                    }
                    Err(e) => {
                        warn!(
                            error = %e,
                            "failed to fetch memory context for {}, continuing without it",
                            log_context
                        );
                    }
                }
            }

            let skill_injections = self.auto_inject_skills(task);
            let scaffold_ctx = self.load_scaffold_context(agent).await;
            let enriched_desc = build_contextual_retry_description(
                &task.description,
                active_feedback,
                episodic_memories.as_deref(),
                &skill_injections,
                &scaffold_ctx,
            );

            let assign_msg = Message::new(
                AgentId::Conductor,
                agent.clone(),
                MessageKind::TaskAssign,
                task.id,
                MessagePayload::TaskAssign {
                    description: enriched_desc,
                    worktree_path: self.worktree_paths.get(&task.id).cloned(),
                },
            );
            self.gateway
                .set_task_budget(&task.id.to_string(), self.task_budget_default)
                .await;
            self.route_to_agent_nonblocking(&assign_msg);
        }
    }

    async fn dispatch_gate6_retry_assignment(&mut self, task: &Task, gate6_output: &str) {
        if let Some(plan) = prepare_gate6_retry_dispatch(
            task,
            gate6_output,
            self.worktree_paths.get(&task.id).cloned(),
        ) {
            let assign_msg = Message::new(
                AgentId::Conductor,
                plan.agent,
                MessageKind::TaskAssign,
                task.id,
                MessagePayload::TaskAssign {
                    description: plan.description,
                    worktree_path: plan.worktree_path,
                },
            );
            self.gateway
                .set_task_budget(&task.id.to_string(), self.task_budget_default)
                .await;
            self.route_to_agent_nonblocking(&assign_msg);
        }
    }

    async fn dispatch_budget_resume_assignment(&mut self, task: &Task) {
        let checkpoint_summary = self
            .cached_or_persisted_handoff_summary(task.id)
            .await
            .unwrap_or_else(|| "No persisted checkpoint summary available.".into());
        let gate3_output = self
            .latest_failed_gate_output(task.id, GateId::Gate3Implementation)
            .await;

        let active_feedback = budget_resume_feedback(&checkpoint_summary, gate3_output.as_deref());

        self.dispatch_contextual_retry_assignment(task, &active_feedback, "budget resume")
            .await;
    }

    async fn completed_siblings_for_parent(&self, parent_id: TaskId) -> Vec<String> {
        let parent_replan_count = self
            .load_task(&parent_id)
            .await
            .map(|task| task.replan_count)
            .unwrap_or(0);
        if let Ok(all_tasks) = self.store.list_tasks(None, None).await {
            all_tasks
                .iter()
                .filter(|t| {
                    t.parent_id == Some(parent_id)
                        && t.replan_count == parent_replan_count
                        && matches!(t.state, TaskState::Closed | TaskState::Verified)
                })
                .map(|t| format!("{}: {}", t.id, t.title))
                .collect()
        } else {
            Vec::new()
        }
    }

    async fn handle_debug_handoff(
        &mut self,
        task_id: TaskId,
        task: &Task,
        original_agent: AgentId,
        diagnosis: &str,
    ) {
        let parent = match task.parent_id {
            Some(parent_id) => self.load_task(&parent_id).await,
            None => None,
        };
        let completed_siblings = if let Some(parent_id) = task.parent_id {
            self.completed_siblings_for_parent(parent_id).await
        } else {
            Vec::new()
        };

        match prepare_debug_handoff_action(
            task,
            original_agent,
            diagnosis,
            parent.as_ref(),
            &completed_siblings,
            MAX_REPLANS,
        ) {
            DebugHandoffAction::EscalateTask { reason } => {
                warn!(task = %task_id, %reason);
                self.update_task_in_store(task).await;
                self.escalate_to_arbiter_hold(task_id, &reason).await;
            }
            DebugHandoffAction::EscalateParent { parent_id, reason } => {
                warn!(task = %parent_id, %reason);
                if let Some(parent) = parent {
                    self.update_task_in_store(&parent).await;
                }
                self.escalate_to_arbiter_hold(parent_id, &reason).await;
            }
            DebugHandoffAction::ReplanParent(plan) => {
                if let Some(mut parent) = parent {
                    parent.replan_count = plan.new_replan_count;
                    self.update_task_in_store(&parent).await;
                }
                info!(
                    task = %plan.parent_id,
                    sub_task = %task_id,
                    replan_count = plan.new_replan_count,
                    "triggering replan: @debug diagnosed plan as wrong"
                );

                self.emit_state_change(
                    plan.parent_id,
                    Some(AgentId::Planner),
                    plan.state_event,
                    Some(plan.state_detail),
                )
                .await;

                self.gateway
                    .set_task_budget(&plan.parent_id.to_string(), self.task_budget_default)
                    .await;

                let replan_msg = Message::new(
                    AgentId::Conductor,
                    AgentId::Planner,
                    MessageKind::TaskAssign,
                    plan.parent_id,
                    MessagePayload::TaskAssign {
                        description: plan.description,
                        worktree_path: self.worktree_paths.get(&plan.parent_id).cloned(),
                    },
                );
                self.route_to_agent_nonblocking(&replan_msg);
            }
            DebugHandoffAction::Redispatch {
                original_agent,
                plan,
            } => {
                info!(
                    task = %task_id,
                    original_agent = %original_agent,
                    "re-dispatching to original agent with @debug diagnosis"
                );
                self.emit_state_change(
                    task_id,
                    Some(original_agent.clone()),
                    plan.state_event,
                    Some(plan.state_detail),
                )
                .await;

                self.gateway
                    .set_task_budget(&task.id.to_string(), self.task_budget_default)
                    .await;

                let assign_msg = Message::new(
                    AgentId::Conductor,
                    original_agent,
                    MessageKind::TaskAssign,
                    task.id,
                    MessagePayload::TaskAssign {
                        description: plan.description,
                        worktree_path: self.task_worktree_path(task),
                    },
                );
                self.route_to_agent_nonblocking(&assign_msg);
            }
        }
    }

    async fn apply_retry_amend_cycle(
        &mut self,
        task: &mut Task,
        new_attempt: u8,
        state_detail: String,
        active_feedback: String,
        dispatch_label: &str,
    ) {
        task.amend_count = new_attempt;

        if let Err(e) = task.transition(TaskState::Amending {
            attempt: new_attempt,
        }) {
            error!(
                task = %task.id,
                error = %e,
                "failed to transition task to Amending"
            );
            self.update_task_in_store(task).await;
            return;
        }
        self.update_task_in_store(task).await;

        if let Err(e) = task.transition(TaskState::InProgress) {
            error!(
                task = %task.id,
                error = %e,
                "failed to transition task to InProgress"
            );
            self.update_task_in_store(task).await;
            return;
        }
        self.update_task_in_store(task).await;
        self.emit_state_change(task.id, task.agent.clone(), "amending", Some(state_detail))
            .await;
        self.gateway
            .set_task_budget(&task.id.to_string(), self.task_budget_default)
            .await;
        self.dispatch_contextual_retry_assignment(task, &active_feedback, dispatch_label)
            .await;
    }

    async fn resume_retrying_task(&mut self, task: &mut Task) {
        if matches!(task.state, TaskState::Amending { .. }) {
            if let Err(e) = task.transition(TaskState::InProgress) {
                error!(
                    task = %task.id,
                    error = %e,
                    "failed to transition retrying task back to InProgress on startup"
                );
                return;
            }
            self.update_task_in_store(task).await;
        }

        let gate6_output = if task.gate6_failure_count > 0 {
            self.latest_failed_gate_output(task.id, GateId::Gate6PostMerge)
                .await
        } else {
            None
        };
        let gate3_output = if task.amend_count > 0 {
            self.latest_failed_gate_output(task.id, GateId::Gate3Implementation)
                .await
        } else {
            None
        };
        let amend_detail = if task.amend_count > 0 {
            self.latest_amend_detail(task.id).await
        } else {
            None
        };

        match prepare_retry_replay_action(
            task,
            gate6_output.as_deref(),
            gate3_output.as_deref(),
            amend_detail.as_deref(),
            self.config.max_amend_attempts.into(),
        ) {
            RetryReplayAction::Gate6 {
                state_detail,
                gate6_output,
            } => {
                self.emit_state_change(
                    task.id,
                    task.agent.clone(),
                    "retry_resumed",
                    Some(state_detail),
                )
                .await;
                self.dispatch_gate6_retry_assignment(task, &gate6_output)
                    .await;
            }
            RetryReplayAction::Contextual {
                state_detail,
                active_feedback,
                dispatch_label,
            } => {
                self.emit_state_change(
                    task.id,
                    task.agent.clone(),
                    "retry_resumed",
                    Some(state_detail),
                )
                .await;
                self.dispatch_contextual_retry_assignment(task, &active_feedback, dispatch_label)
                    .await;
            }
            RetryReplayAction::Unrecoverable { reason } => {
                warn!(task = %task.id, %reason);
                self.escalate_to_arbiter_hold(task.id, &reason).await;
            }
        }
    }

    fn planning_handoff_content(
        &self,
        task_id: TaskId,
        msg: &Message,
        artifact_type: &str,
        fallback_summary: &str,
    ) -> String {
        let expected_relative = crate::artifact_materializer::artifact_relative_path(artifact_type);
        let legacy_relative =
            crate::artifact_materializer::legacy_artifact_relative_path(artifact_type);
        let handoff_path = match &msg.payload {
            MessagePayload::Handoff(h) => h
                .artifacts
                .iter()
                .find(|artifact| {
                    Some(&artifact.path) == expected_relative.as_ref()
                        || Some(&artifact.path) == legacy_relative.as_ref()
                })
                .and_then(|artifact| {
                    self.planning_state
                        .get(&task_id)
                        .and_then(|ctx| ctx.worktree_path.as_ref())
                        .map(|wt| wt.join(&artifact.path))
                }),
            _ => None,
        };

        let candidate_paths = self
            .planning_state
            .get(&task_id)
            .and_then(|ctx| ctx.worktree_path.as_ref())
            .map(|wt| {
                crate::artifact_materializer::artifact_candidate_paths_for_type(wt, artifact_type)
            })
            .unwrap_or_default();

        for path in handoff_path.into_iter().chain(candidate_paths.into_iter()) {
            if path.exists() {
                match std::fs::read_to_string(&path) {
                    Ok(content) => {
                        info!(task = %task_id, path = %path.display(), "planning deliverable found on disk");
                        return content;
                    }
                    Err(error) => {
                        warn!(task = %task_id, path = %path.display(), %error, "failed reading planning deliverable");
                    }
                }
            }
        }

        fallback_summary.to_string()
    }

    fn architect_assignment_description(&self, original_description: &str) -> String {
        format!(
            "# Original Task\n{}\n\n# Specification Handoff\n{}\nRead {} for the full specification before writing your architecture.",
            original_description,
            spec_doc_reference_line(),
            SPEC_DOC_PATH
        )
    }

    fn planner_assignment_description(&self, original_description: &str) -> String {
        format!(
            "# Original Task\n{}\n\n# Planning Inputs\n{}\nRead {} and {} for the full planning inputs before writing the task decomposition.",
            original_description,
            planning_doc_reference_lines(),
            SPEC_DOC_PATH,
            ARCHITECTURE_DOC_PATH
        )
    }

    fn parent_subtask_context(&self, original_description: &str) -> String {
        format!(
            "# Parent Task\n{}\n\n# Planning Documents\n{}\nBefore writing code, read {} and {} in the task worktree.",
            original_description,
            planning_doc_reference_lines(),
            SPEC_DOC_PATH,
            ARCHITECTURE_DOC_PATH
        )
    }

    /// Handle handoff from a planning agent (Spec, Architect, or Planner).
    async fn handle_planning_handoff(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let handoff = match &msg.payload {
            MessagePayload::Handoff(h) => h.clone(),
            _ => return,
        };
        let summary = handoff.summary.clone();

        match msg.from {
            AgentId::Spec => {
                let summary = self.planning_handoff_content(task_id, msg, "spec", &summary);
                let spec_validation = self.planning_state.get(&task_id).map(|ctx| {
                    validate_spec_handoff(
                        &summary,
                        handoff.planning_manifest.as_ref(),
                        &ctx.original_description,
                        ctx.gate1_attempts,
                        ctx.spec_manifest_attempts,
                    )
                });
                let spec_manifest = match spec_validation {
                    Some(PlanningValidationOutcome::Continue { manifest, .. }) => manifest,
                    Some(PlanningValidationOutcome::Retry {
                        event,
                        reason,
                        reflection_outcome,
                        description,
                        counter,
                    }) => {
                        warn!(task = %task_id, %reason, "spec validation failed");
                        self.emit_state_change(
                            task_id,
                            Some(AgentId::Spec),
                            event,
                            Some(reason.clone()),
                        )
                        .await;
                        if let Some(task) = self.load_task(&task_id).await {
                            self.send_reflection_request(&task, &reflection_outcome, false)
                                .await;
                        }
                        if let Some(ctx) = self.planning_state.get_mut(&task_id) {
                            match counter {
                                PlanningRetryCounter::Gate1 => ctx.gate1_attempts += 1,
                                PlanningRetryCounter::SpecManifest => {
                                    ctx.spec_manifest_attempts += 1
                                }
                                PlanningRetryCounter::Gate2
                                | PlanningRetryCounter::ArchitectureManifest
                                | PlanningRetryCounter::PlanningConsistency => {}
                            }
                            let worktree_path = ctx.worktree_path.clone();
                            let spec_msg = Message::new(
                                AgentId::Conductor,
                                AgentId::Spec,
                                MessageKind::TaskAssign,
                                task_id,
                                MessagePayload::TaskAssign {
                                    description,
                                    worktree_path,
                                },
                            );
                            self.route_to_agent_nonblocking(&spec_msg);
                        }
                        return;
                    }
                    Some(PlanningValidationOutcome::Hold {
                        event,
                        reason,
                        reflection_outcome,
                    }) => {
                        warn!(task = %task_id, %reason, "spec validation failed");
                        self.emit_state_change(
                            task_id,
                            Some(AgentId::Spec),
                            event,
                            Some(reason.clone()),
                        )
                        .await;
                        if let (Some(task), Some(outcome)) =
                            (self.load_task(&task_id).await, reflection_outcome.as_ref())
                        {
                            self.send_reflection_request(&task, outcome, false).await;
                        }
                        self.planning_state.remove(&task_id);
                        self.escalate_to_arbiter_hold(task_id, &reason).await;
                        return;
                    }
                    None => return,
                };
                info!(task = %task_id, "gate 1 passed, routing to ArchitectAgent");
                self.emit_state_change(
                    task_id,
                    Some(AgentId::Spec),
                    "gate1_passed",
                    Some("spec complete, routing to @architect".into()),
                )
                .await;
                // Update task agent to @architect
                if let Some(mut task) = self.load_task(&task_id).await {
                    task.agent = Some(AgentId::Architect);
                    self.update_task_in_store(&task).await;
                }
                self.store_artifact(task_id, "spec", &summary).await;
                self.store_planning_manifest(
                    task_id,
                    "spec_manifest",
                    &serde_json::to_value(&spec_manifest).unwrap_or(serde_json::Value::Null),
                )
                .await;
                if let Some(ctx) = self.planning_state.get(&task_id) {
                    let description =
                        self.architect_assignment_description(&ctx.original_description);
                    let worktree_path = ctx.worktree_path.clone();
                    let arch_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Architect,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign {
                            description,
                            worktree_path,
                        },
                    );
                    self.route_to_agent_nonblocking(&arch_msg);
                }
            }
            AgentId::Architect => {
                let summary = self.planning_handoff_content(task_id, msg, "architecture", &summary);
                let planning_ctx = self.planning_state.get(&task_id).map(|ctx| {
                    (
                        ctx.original_description.clone(),
                        ctx.gate2_attempts,
                        ctx.architecture_manifest_attempts,
                        ctx.planning_consistency_attempts,
                    )
                });
                let spec_manifest = self.load_planning_manifest(task_id, "spec_manifest").await;
                let architecture_validation = planning_ctx.map(
                    |(
                        original_description,
                        gate2_attempts,
                        architecture_manifest_attempts,
                        planning_consistency_attempts,
                    )| {
                        validate_architecture_handoff(
                            &summary,
                            handoff.planning_manifest.as_ref(),
                            spec_manifest.as_ref(),
                            &self.architect_assignment_description(&original_description),
                            gate2_attempts,
                            architecture_manifest_attempts,
                            planning_consistency_attempts,
                        )
                    },
                );
                let architecture_manifest = match architecture_validation {
                    Some(PlanningValidationOutcome::Continue { manifest, warnings }) => {
                        if !warnings.is_empty() {
                            self.emit_state_change(
                                task_id,
                                Some(AgentId::Architect),
                                "planning_consistency_warning",
                                Some(warnings.join("; ")),
                            )
                            .await;
                        }
                        manifest
                    }
                    Some(PlanningValidationOutcome::Retry {
                        event,
                        reason,
                        reflection_outcome,
                        description,
                        counter,
                    }) => {
                        warn!(task = %task_id, %reason, "architecture validation failed");
                        self.emit_state_change(
                            task_id,
                            Some(AgentId::Architect),
                            event,
                            Some(reason.clone()),
                        )
                        .await;
                        if let Some(task) = self.load_task(&task_id).await {
                            self.send_reflection_request(&task, &reflection_outcome, false)
                                .await;
                        }
                        if let Some(ctx) = self.planning_state.get_mut(&task_id) {
                            match counter {
                                PlanningRetryCounter::Gate2 => ctx.gate2_attempts += 1,
                                PlanningRetryCounter::ArchitectureManifest => {
                                    ctx.architecture_manifest_attempts += 1
                                }
                                PlanningRetryCounter::PlanningConsistency => {
                                    ctx.planning_consistency_attempts += 1
                                }
                                PlanningRetryCounter::Gate1
                                | PlanningRetryCounter::SpecManifest => {}
                            }
                            let worktree_path = ctx.worktree_path.clone();
                            let arch_msg = Message::new(
                                AgentId::Conductor,
                                AgentId::Architect,
                                MessageKind::TaskAssign,
                                task_id,
                                MessagePayload::TaskAssign {
                                    description,
                                    worktree_path,
                                },
                            );
                            self.route_to_agent_nonblocking(&arch_msg);
                        }
                        return;
                    }
                    Some(PlanningValidationOutcome::Hold {
                        event,
                        reason,
                        reflection_outcome,
                    }) => {
                        warn!(task = %task_id, %reason, "architecture validation failed");
                        self.emit_state_change(
                            task_id,
                            Some(AgentId::Architect),
                            event,
                            Some(reason.clone()),
                        )
                        .await;
                        if let (Some(task), Some(outcome)) =
                            (self.load_task(&task_id).await, reflection_outcome.as_ref())
                        {
                            self.send_reflection_request(&task, outcome, false).await;
                        }
                        self.planning_state.remove(&task_id);
                        self.escalate_to_arbiter_hold(task_id, &reason).await;
                        return;
                    }
                    None => return,
                };
                self.store_planning_manifest(
                    task_id,
                    "architecture_manifest",
                    &serde_json::to_value(&architecture_manifest)
                        .unwrap_or(serde_json::Value::Null),
                )
                .await;
                info!(task = %task_id, "gate 2 passed, routing to PlannerAgent");
                self.emit_state_change(
                    task_id,
                    Some(AgentId::Architect),
                    "gate2_passed",
                    Some("architecture approved, routing to @planner for decomposition".into()),
                )
                .await;
                // Update task agent to @planner
                if let Some(mut task) = self.load_task(&task_id).await {
                    task.agent = Some(AgentId::Planner);
                    self.update_task_in_store(&task).await;
                }
                self.store_artifact(task_id, "architecture", &summary).await;
                if let Some(ctx) = self.planning_state.get(&task_id) {
                    let description =
                        self.planner_assignment_description(&ctx.original_description);
                    let worktree_path = ctx.worktree_path.clone();
                    let plan_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Planner,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign {
                            description,
                            worktree_path,
                        },
                    );
                    self.route_to_agent_nonblocking(&plan_msg);
                }
            }
            AgentId::Planner => {
                let summary = self.planning_handoff_content(task_id, msg, "plan", &summary);
                info!(task = %task_id, "planning complete, parsing sub-tasks");
                let ctx = self.planning_state.get(&task_id);
                self.store_artifact(task_id, "plan", &summary).await;

                let parent_context = if let Some(ctx) = ctx {
                    self.parent_subtask_context(&ctx.original_description)
                } else {
                    String::new()
                };

                let project_id = if let Some(parent_task) = self.load_task(&task_id).await {
                    parent_task.project
                } else {
                    swx_core::id::ProjectId::new()
                };

                let worktree_path = ctx.and_then(|c| c.worktree_path.clone());

                // Materialize planning docs into worktree for execution agents
                if let Some(ref wt) = worktree_path {
                    self.materialize_planning_docs(task_id, None, wt).await;
                }

                let planner_assignment = if let Some(ctx) = ctx {
                    self.planner_assignment_description(&ctx.original_description)
                } else {
                    self.planner_assignment_description("")
                };
                let planner_retry_attempts = ctx.map(|c| c.planner_retry_attempts).unwrap_or(0);
                let subtask_drafts = match prepare_planner_subtasks(
                    &summary,
                    &parent_context,
                    &planner_assignment,
                    planner_retry_attempts,
                ) {
                    PlannerPreparationOutcome::Ready { drafts } => drafts,
                    PlannerPreparationOutcome::Retry {
                        reason,
                        description,
                    } => {
                        warn!(task = %task_id, %reason, "planner output needs decomposition retry");
                        self.emit_state_change(
                            task_id,
                            Some(AgentId::Planner),
                            "planning_decomposition_failed",
                            Some(reason.clone()),
                        )
                        .await;
                        if let Some(task) = self.load_task(&task_id).await {
                            self.send_reflection_request(
                                &task,
                                &format!("planner_decomposition_fail: {}", reason),
                                false,
                            )
                            .await;
                        }
                        if let Some(ctx) = self.planning_state.get_mut(&task_id) {
                            ctx.planner_retry_attempts += 1;
                            let plan_msg = Message::new(
                                AgentId::Conductor,
                                AgentId::Planner,
                                MessageKind::TaskAssign,
                                task_id,
                                MessagePayload::TaskAssign {
                                    description,
                                    worktree_path: ctx.worktree_path.clone(),
                                },
                            );
                            self.route_to_agent_nonblocking(&plan_msg);
                        }
                        return;
                    }
                    PlannerPreparationOutcome::Hold { reason } => {
                        error!(task = %task_id, %reason, "planner output could not be prepared for execution");
                        self.planning_state.remove(&task_id);
                        if let Some(mut task) = self.load_task(&task_id).await {
                            let _ = task.transition(TaskState::ArbiterHold {
                                reason: reason.clone(),
                            });
                            self.update_task_in_store(&task).await;
                            self.emit_state_change(
                                task.id,
                                task.agent.clone(),
                                "arbiter_hold",
                                Some(reason),
                            )
                            .await;
                        }
                        return;
                    }
                };

                self.planning_state.remove(&task_id);

                let parent_task = self.load_task(&task_id).await;
                let planned_subtasks = build_planned_subtasks(
                    task_id,
                    project_id,
                    parent_task
                        .as_ref()
                        .and_then(|parent| parent.project_path.clone()),
                    parent_task
                        .as_ref()
                        .map(|parent| parent.replan_count)
                        .unwrap_or(0),
                    subtask_drafts,
                );
                let mut sub_task_ids: Vec<TaskId> = Vec::with_capacity(planned_subtasks.len());
                let mut sub_descriptions: Vec<String> = Vec::with_capacity(planned_subtasks.len());

                for record in &planned_subtasks {
                    sub_task_ids.push(record.task.id);
                    sub_descriptions.push(record.task.description.clone());
                    if let Err(e) = self.store.insert_task(&record.task).await {
                        error!(error = %e, "failed to insert sub-task");
                    }
                }

                // Pass 2: wire dependencies (1-indexed → TaskId)
                for (i, record) in planned_subtasks.iter().enumerate() {
                    let sub_task_id = sub_task_ids[i];
                    if !record.dependency_indexes.is_empty() {
                        if let Some(mut sub_task) = self.load_task(&sub_task_id).await {
                            for &dep_idx in &record.dependency_indexes {
                                // depends_on is 1-indexed
                                if dep_idx >= 1 && dep_idx <= sub_task_ids.len() {
                                    let dep_id = sub_task_ids[dep_idx - 1];
                                    sub_task.depends_on.push(dep_id);
                                }
                            }
                            self.update_task_in_store(&sub_task).await;
                        }
                    }
                }

                // Pass 3: classify all sub-tasks in PARALLEL via JoinSet.
                // This is the key optimization — previously each sub-task's LLM
                // classification blocked the main loop for seconds, serializing
                // all sub-task dispatch.
                let available = self.routable_agents();
                let mut classify_set: JoinSet<(usize, AgentId)> = JoinSet::new();

                for (i, record) in planned_subtasks.iter().enumerate() {
                    let sub_task_id = sub_task_ids[i];
                    let description = sub_descriptions[i].clone();
                    let hint = record.agent_hint.clone();
                    let avail = available.clone();
                    let gw = self.gateway.clone();

                    classify_set.spawn(async move {
                        let target = resolve_agent_hint_or_classify(
                            hint.as_deref(),
                            &description,
                            &avail,
                            &sub_task_id,
                            gw,
                        )
                        .await;
                        (i, target)
                    });
                }

                // Collect all classification results
                let mut classifications: Vec<(usize, AgentId)> =
                    Vec::with_capacity(planned_subtasks.len());
                while let Some(result) = classify_set.join_next().await {
                    match result {
                        Ok(pair) => classifications.push(pair),
                        Err(e) => error!(error = %e, "sub-task classification panicked"),
                    }
                }
                // Sort by index to maintain order
                classifications.sort_by_key(|(i, _)| *i);

                // Pass 4: route classified sub-tasks, blocking those with unmet dependencies
                for (i, target) in classifications {
                    let sub_task_id = sub_task_ids[i];

                    // Check if this sub-task has unmet dependencies
                    let dependency_status = if let Some(task) = self.load_task(&sub_task_id).await {
                        self.dependency_status(&task).await
                    } else {
                        DependencyStatus::Ready
                    };
                    let dispatch_decision = match dependency_status {
                        DependencyStatus::Ready => {
                            decide_planner_dispatch(PlanningDependencyState::Ready)
                        }
                        DependencyStatus::Waiting => {
                            decide_planner_dispatch(PlanningDependencyState::Waiting)
                        }
                        DependencyStatus::Failed(failed) => {
                            decide_planner_dispatch(PlanningDependencyState::Failed(failed))
                        }
                    };

                    match dispatch_decision {
                        PlannerDispatchDecision::RouteNow => {
                            self.route_classified_sub_task(
                                sub_task_id,
                                &sub_descriptions[i],
                                &worktree_path,
                                target,
                            )
                            .await;
                        }
                        PlannerDispatchDecision::BlockWaiting { reason } => {
                            if let Some(mut t) = self.load_task(&sub_task_id).await {
                                let _ = t.transition(TaskState::Blocked {
                                    reason: reason.clone(),
                                });
                                t.agent = Some(target.clone());
                                self.update_task_in_store(&t).await;
                                self.task_affinity.insert(sub_task_id, (target.clone(), 0));
                                info!(task = %sub_task_id, agent = %target, "sub-task blocked on dependencies");
                            }
                        }
                        PlannerDispatchDecision::BlockFailed {
                            blocked_reason,
                            hold_reason,
                        } => {
                            if let Some(mut t) = self.load_task(&sub_task_id).await {
                                let _ = t.transition(TaskState::Blocked {
                                    reason: blocked_reason,
                                });
                                t.agent = Some(target.clone());
                                self.update_task_in_store(&t).await;
                                self.escalate_to_arbiter_hold(t.id, &hold_reason).await;
                            }
                        }
                    }
                }
                // Transition parent task to Blocked
                if let Some(mut parent) = self.load_task(&task_id).await {
                    let _ = parent.transition(TaskState::Blocked {
                        reason: "waiting for sub-tasks".to_string(),
                    });
                    self.update_task_in_store(&parent).await;
                }

                self.emit_state_change(
                    task_id,
                    Some(AgentId::Planner),
                    "sub_tasks_dispatched",
                    Some(format!(
                        "{} sub-tasks created and routed to execution agents",
                        planned_subtasks.len()
                    )),
                )
                .await;
                info!(task = %task_id, count = planned_subtasks.len(), "dispatched sub-tasks");
            }
            _ => {
                warn!(from = %msg.from, task = %task_id, "unexpected planning handoff source");
            }
        }
    }

    async fn ensure_subtask_execution_worktree(
        &mut self,
        task_id: TaskId,
    ) -> Result<PathBuf, String> {
        let task = self.load_task(&task_id).await.ok_or_else(|| {
            format!(
                "task {} not found while preparing sub-task worktree",
                task_id
            )
        })?;
        let parent_id = task
            .parent_id
            .ok_or_else(|| format!("task {} is not a sub-task", task_id))?;

        if let Some(existing) = self.worktree_paths.get(&task_id).cloned() {
            if existing.exists() {
                self.scrub_ephemeral_planning_docs_for_merge(&existing)
                    .await?;
                self.merge_dependency_branches_into_subtask_worktree(&task, &existing)
                    .await?;
                self.materialize_planning_docs(task_id, Some(parent_id), &existing)
                    .await;
                return Ok(existing);
            }
        }

        let repo_root = task
            .project_path
            .clone()
            .or_else(|| self.project_root.clone())
            .ok_or_else(|| format!("no project root configured for sub-task {}", task_id))?;
        if !repo_root.exists() {
            return Err(format!(
                "project_path '{}' does not exist for sub-task {}",
                repo_root.display(),
                task_id
            ));
        }

        let parent = self.load_task(&parent_id).await.ok_or_else(|| {
            format!(
                "parent task {} not found for sub-task {}",
                parent_id, task_id
            )
        })?;
        let base_branch = parent
            .branch
            .clone()
            .unwrap_or_else(|| format!("task/{}", parent_id));
        let branch_name = task
            .branch
            .clone()
            .unwrap_or_else(|| format!("task/{}", task_id));
        let wt_dir = repo_root.join(".worktrees").join(task_id.to_string());

        let worktree_path = match swx_git::worktree::create_from_ref(
            &repo_root,
            &wt_dir,
            &branch_name,
            Some(&base_branch),
        )
        .await
        {
            Ok(wt) => {
                info!(
                    task = %task_id,
                    parent = %parent_id,
                    path = %wt.path.display(),
                    branch = %wt.branch,
                    base = %base_branch,
                    "created isolated sub-task worktree"
                );
                self.emit_state_change(
                    task_id,
                    None,
                    "worktree_created",
                    Some(format!("{}", wt.path.display())),
                )
                .await;
                wt.path
            }
            Err(e) => {
                if wt_dir.exists() {
                    info!(
                        task = %task_id,
                        path = %wt_dir.display(),
                        base = %base_branch,
                        "sub-task worktree already exists, reusing"
                    );
                    wt_dir
                } else {
                    return Err(format!(
                        "failed to create isolated sub-task worktree from {}: {}",
                        base_branch, e
                    ));
                }
            }
        };

        self.worktree_paths.insert(task_id, worktree_path.clone());
        if task.branch.as_deref() != Some(branch_name.as_str()) {
            let mut updated = task.clone();
            updated.branch = Some(branch_name);
            self.update_task_in_store(&updated).await;
        }

        self.scrub_ephemeral_planning_docs_for_merge(&worktree_path)
            .await?;
        self.merge_dependency_branches_into_subtask_worktree(&task, &worktree_path)
            .await?;
        self.materialize_planning_docs(task_id, Some(parent_id), &worktree_path)
            .await;
        Ok(worktree_path)
    }

    async fn merge_dependency_branches_into_subtask_worktree(
        &self,
        task: &Task,
        worktree_path: &std::path::Path,
    ) -> Result<(), String> {
        if task.depends_on.is_empty() {
            return Ok(());
        }

        let branch_name = task
            .branch
            .clone()
            .unwrap_or_else(|| format!("task/{}", task.id));

        for dependency_id in &task.depends_on {
            let Some(dependency_task) = self.load_task(dependency_id).await else {
                continue;
            };
            if !matches!(
                dependency_task.state,
                TaskState::Merged | TaskState::Verified | TaskState::Closed
            ) {
                continue;
            }
            let Some(dependency_branch) = dependency_task.branch.clone() else {
                continue;
            };

            let already_merged = swx_git::ops::git(
                worktree_path,
                &["merge-base", "--is-ancestor", &dependency_branch, "HEAD"],
            )
            .await
            .is_ok();
            if already_merged {
                continue;
            }

            if let Err(error) = swx_git::ops::git(
                worktree_path,
                &[
                    "merge",
                    "--no-ff",
                    &dependency_branch,
                    "-m",
                    &format!(
                        "merge dependency {} into {}",
                        dependency_branch, branch_name
                    ),
                ],
            )
            .await
            {
                let _ = swx_git::ops::git(worktree_path, &["merge", "--abort"]).await;
                return Err(format!(
                    "failed to merge dependency branch {} into sub-task {}: {}",
                    dependency_branch, task.id, error
                ));
            }
        }

        Ok(())
    }

    /// Route a sub-task to an execution agent, optionally using the agent hint.
    async fn route_sub_task(
        &mut self,
        task_id: TaskId,
        description: &str,
        worktree_path: &Option<PathBuf>,
        agent_hint: &Option<String>,
    ) {
        let target = if let Some(hint) = agent_hint {
            // Try parsing the hint as a known agent ID (supports custom:name too)
            if let Ok(parsed) = hint.parse::<AgentId>() {
                if self.agents.contains_key(&parsed) {
                    parsed
                } else {
                    let available = self.routable_agents();
                    if available.is_empty() {
                        AgentId::Backend
                    } else {
                        self.router
                            .classify(description, &available, &task_id.to_string())
                            .await
                    }
                }
            } else {
                let available = self.routable_agents();
                if available.is_empty() {
                    AgentId::Backend
                } else {
                    self.router
                        .classify(description, &available, &task_id.to_string())
                        .await
                }
            }
        } else {
            let available = self.routable_agents();
            if available.is_empty() {
                AgentId::Backend
            } else {
                self.router
                    .classify(description, &available, &task_id.to_string())
                    .await
            }
        };
        info!(task = %task_id, agent = %target, "sub-task routed");
        let execution_worktree = match self.ensure_subtask_execution_worktree(task_id).await {
            Ok(path) => Some(path),
            Err(reason) => {
                self.set_task_arbiter_hold(task_id, &reason, false).await;
                return;
            }
        };
        // Cache worktree path so Gate 3 and assurance agents can find it later
        if let Some(ref wt) = execution_worktree {
            self.worktree_paths.insert(task_id, wt.clone());
        }
        // Update task: assign agent and transition Created → Assigned → InProgress
        if let Some(mut task) = self.load_task(&task_id).await {
            task.agent = Some(target.clone());
            if matches!(task.state, TaskState::Created) {
                let _ = task.transition(TaskState::Assigned);
                let _ = task.transition(TaskState::InProgress);
            }
            self.update_task_in_store(&task).await;
            self.emit_state_change(
                task_id,
                Some(target.clone()),
                "in_progress",
                Some(format!("sub-task assigned to @{}", target)),
            )
            .await;
        }
        // Set per-task token budget for sub-task
        self.gateway
            .set_task_budget(&task_id.to_string(), self.task_budget_default)
            .await;
        // Inject evolved scaffold context for the target agent
        let scaffold_ctx = self.load_scaffold_context(&target).await;
        let enriched_desc = if scaffold_ctx.is_empty() {
            description.to_string()
        } else {
            format!("{}{}", description, scaffold_ctx)
        };
        let routed_msg = Message::new(
            AgentId::Conductor,
            target,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: enriched_desc,
                worktree_path: execution_worktree.or_else(|| worktree_path.clone()),
            },
        );
        self.route_to_agent_nonblocking(&routed_msg);
    }

    /// Route a sub-task that has already been classified to an agent.
    /// This is the fast path — no LLM call, just state updates and message routing.
    async fn route_classified_sub_task(
        &mut self,
        task_id: TaskId,
        description: &str,
        worktree_path: &Option<PathBuf>,
        target: AgentId,
    ) {
        info!(task = %task_id, agent = %target, "sub-task routed");
        let execution_worktree = match self.ensure_subtask_execution_worktree(task_id).await {
            Ok(path) => Some(path),
            Err(reason) => {
                self.set_task_arbiter_hold(task_id, &reason, false).await;
                return;
            }
        };
        // Cache worktree path so Gate 3 and assurance agents can find it later
        if let Some(ref wt) = execution_worktree {
            self.worktree_paths.insert(task_id, wt.clone());
        }
        // Update task: assign agent and transition Created → Assigned → InProgress
        if let Some(mut task) = self.load_task(&task_id).await {
            task.agent = Some(target.clone());
            if matches!(task.state, TaskState::Created) {
                let _ = task.transition(TaskState::Assigned);
                let _ = task.transition(TaskState::InProgress);
            }
            self.update_task_in_store(&task).await;
            self.emit_state_change(
                task_id,
                Some(target.clone()),
                "in_progress",
                Some(format!("sub-task assigned to @{}", target)),
            )
            .await;
        }
        // Set per-task token budget for sub-task
        self.gateway
            .set_task_budget(&task_id.to_string(), self.task_budget_default)
            .await;
        // Inject evolved scaffold context for the target agent
        let scaffold_ctx = self.load_scaffold_context(&target).await;
        let enriched_desc = if scaffold_ctx.is_empty() {
            description.to_string()
        } else {
            format!("{}{}", description, scaffold_ctx)
        };
        let routed_msg = Message::new(
            AgentId::Conductor,
            target,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: enriched_desc,
                worktree_path: execution_worktree.or_else(|| worktree_path.clone()),
            },
        );
        self.route_to_agent_nonblocking(&routed_msg);
    }

    /// Handle Status messages — dispatch based on sender and state.
    async fn handle_status(&mut self, msg: &Message) {
        if let MessagePayload::Status {
            ref state,
            ref detail,
        } = msg.payload
        {
            match (msg.from.clone(), state.as_str()) {
                // Resolver arms — exact match, must come before assurance guard
                (AgentId::Resolver, "amend") => {
                    info!(task = %msg.task_ref, "resolver decided: amend");
                    self.handle_amend(msg).await;
                }
                (AgentId::Resolver, "defer") => {
                    info!(task = %msg.task_ref, "resolver decided: defer");
                    self.handle_defer(msg).await;
                }
                (AgentId::Merger, "merge_complete") => {
                    info!(task = %msg.task_ref, "merge completed successfully");
                    self.handle_merge_complete(msg).await;
                }
                (AgentId::Merger, "merge_conflict") | (AgentId::Merger, "merge_error") => {
                    let detail = detail
                        .clone()
                        .unwrap_or_else(|| "unknown merge failure".into());
                    error!(task = %msg.task_ref, detail = %detail, "merge failed");
                    self.handle_merge_failed(msg).await;
                }
                // Assurance agents — pool-based guard
                (agent, "review_approved") if agent.pool() == AgentPool::Assurance => {
                    info!(task = %msg.task_ref, agent = %agent, "assurance approved");
                    self.handle_assurance_approved(msg.task_ref, agent).await;
                }
                (agent, "review_error") if agent.pool() == AgentPool::Assurance => {
                    warn!(task = %msg.task_ref, agent = %agent, detail = ?detail, "assurance review parse error");
                    self.handle_assurance_error(msg.task_ref, agent).await;
                }
                _ => {}
            }
        }
    }

    /// Handle Feedback messages — accumulate in AssuranceState until all agents respond.
    /// When all assurance agents have responded (mix of approvals + feedback),
    /// bundle feedback into a single resolver request (one review cycle = one amend count).
    async fn handle_feedback(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let feedback = match &msg.payload {
            MessagePayload::Feedback(fb) => fb.clone(),
            _ => return,
        };

        // Emit event for dashboard visibility
        let detail = Some(format!(
            "{} sent feedback: {}",
            msg.from,
            truncate_output(&feedback.description, 200)
        ));
        self.emit_state_change(task_id, Some(msg.from.clone()), "feedback", detail)
            .await;

        // Accumulate feedback in AssuranceState and remove sender from pending
        let all_done = if let Some(state) = self.assurance_state.get_mut(&task_id) {
            state.collected_feedback.push((msg.from.clone(), feedback));
            state.pending.remove(&msg.from);
            state.pending.is_empty()
        } else {
            if msg.from.pool() == AgentPool::Assurance {
                warn!(
                    from = %msg.from,
                    task = %task_id,
                    "ignoring stale assurance feedback outside active review cycle"
                );
                self.emit_state_change(
                    task_id,
                    Some(msg.from.clone()),
                    "stale_feedback_ignored",
                    Some("ignored late assurance feedback from a closed review round".into()),
                )
                .await;
                return;
            }
            // No assurance state (feedback outside review cycle) — route directly
            info!(from = %msg.from, task = %task_id, "feedback received outside review cycle, routing directly to resolver");
            let resolver_msg = Message::new(
                msg.from.clone(),
                AgentId::Resolver,
                MessageKind::Feedback,
                task_id,
                msg.payload.clone(),
            );
            self.route_to_agent_nonblocking(&resolver_msg);
            return;
        };

        if all_done {
            self.finalize_assurance_round(task_id).await;
        }
    }

    /// Handle approval from an assurance agent. When all pending agents have responded,
    /// finalize the review round (advance Gate 5 or bundle feedback to resolver).
    async fn handle_assurance_approved(&mut self, task_id: TaskId, agent_id: AgentId) {
        self.emit_state_change(
            task_id,
            Some(agent_id.clone()),
            "review_approved",
            Some(format!("{} approved", agent_id)),
        )
        .await;

        let all_done = if let Some(state) = self.assurance_state.get_mut(&task_id) {
            mark_assurance_approved(state, &agent_id)
        } else {
            return;
        };

        if all_done {
            self.finalize_assurance_round(task_id).await;
        }
    }

    /// Called when all assurance agents have responded (mix of approvals + feedback).
    /// If all approved, advance Gate 5. If any sent feedback, bundle into one resolver request.
    async fn finalize_assurance_round(&mut self, task_id: TaskId) {
        let state = match self.assurance_state.remove(&task_id) {
            Some(s) => s,
            None => return,
        };

        if state.collected_feedback.is_empty() {
            // All approved — advance through Gate 5
            if let Some(mut task) = self.load_task(&task_id).await {
                self.advance_through_gate5(&mut task).await;
            }
        } else {
            let scope_context = if let Some(task) = self.load_task(&task_id).await {
                format!(
                    "Sub-task scope:\n- Review ONLY this sub-task, not the whole project.\n- Files changed by this task:\n{}\n- The review and amend flow is scoped to this sub-task's isolated outputs. Only amend for issues in these files or issues directly caused by them.",
                    format_task_output_scope(&task)
                )
            } else {
                "Sub-task scope unavailable; prefer amend only for issues tied to the implementation summary and changed files called out by reviewers.".into()
            };

            let round_outcome = bundle_assurance_round(&scope_context, &state.collected_feedback);
            let bundled_severity = match &round_outcome {
                AssuranceRoundOutcome::AllApproved => Severity::Suggestion,
                AssuranceRoundOutcome::ForceAmend(bundled) => bundled.severity.clone(),
                AssuranceRoundOutcome::SendToResolver(bundled) => bundled.severity.clone(),
            };

            info!(
                task = %task_id,
                feedback_count = state.collected_feedback.len(),
                severity = ?bundled_severity,
                "bundled assurance feedback into single resolver request"
            );

            // Invoke security-remediation skill when @security reports blocker feedback
            let has_security_blocker = state.collected_feedback.iter().any(|(agent, fb)| {
                *agent == AgentId::Security && matches!(fb.severity, Severity::Blocker)
            });
            if has_security_blocker {
                info!(task = %task_id, "security blocker detected, invoking security-finding skill triggers");
                let file_paths: Vec<String> = if let Some(task) = self.load_task(&task_id).await {
                    task.outputs
                        .iter()
                        .map(|a| a.path.to_string_lossy().to_string())
                        .collect()
                } else {
                    vec![]
                };
                let trigger_result = self
                    .gatekeeper
                    .check_triggers_with_actions(&file_paths, &["security_finding"]);
                if !trigger_result.skills_to_invoke.is_empty() {
                    if let Some(registry) = self.skill_registry() {
                        let worktree_path = self
                            .worktree_paths
                            .get(&task_id)
                            .cloned()
                            .unwrap_or_else(|| PathBuf::from("."));
                        for skill_id in &trigger_result.skills_to_invoke {
                            let result = self
                                .gatekeeper
                                .invoke_skill(skill_id, &registry, &worktree_path)
                                .await;
                            info!(task = %task_id, skill = %skill_id, success = result.success, "security-finding skill invocation complete");
                            self.record_skill_invocation(skill_id, result.success);
                            self.emit_state_change(
                                task_id,
                                None,
                                "skill_invoked",
                                Some(format_skill_invocation_detail(
                                    "security finding",
                                    skill_id,
                                    &result,
                                )),
                            )
                            .await;
                        }
                    }
                }
            }

            match round_outcome {
                AssuranceRoundOutcome::AllApproved => unreachable!("handled above"),
                AssuranceRoundOutcome::ForceAmend(bundled) => {
                    warn!(
                        task = %task_id,
                        "blocker assurance feedback detected; bypassing resolver defer path and forcing amend"
                    );
                    let amend_msg = Message::new(
                        AgentId::Resolver,
                        AgentId::Conductor,
                        MessageKind::Status,
                        task_id,
                        MessagePayload::Status {
                            state: "amend".into(),
                            detail: Some(bundled.description),
                        },
                    );
                    self.handle_amend(&amend_msg).await;
                }
                AssuranceRoundOutcome::SendToResolver(bundled) => {
                    let resolver_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Resolver,
                        MessageKind::Feedback,
                        task_id,
                        MessagePayload::Feedback(bundled.feedback),
                    );
                    self.route_to_agent_nonblocking(&resolver_msg);
                }
            }
        }
    }

    /// Handle review parse error from an assurance agent.
    async fn handle_assurance_error(&mut self, task_id: TaskId, agent_id: AgentId) {
        self.emit_state_change(
            task_id,
            Some(agent_id.clone()),
            "review_error",
            Some(format!("{} review parse error", agent_id)),
        )
        .await;

        if let Some(state) = self.assurance_state.get_mut(&task_id) {
            remove_pending_assurance_agent(state, &agent_id);
        }
        let reason = assurance_parse_error_reason(&agent_id);
        self.escalate_to_arbiter_hold(task_id, &reason).await;
    }

    /// Run Gate 5 and advance task to Approved, then route to @merger or direct Merged.
    async fn advance_through_gate5(&mut self, task: &mut Task) {
        let gate5_result = self.gatekeeper.check_gate5(task).await;

        match gate5_decision(gate5_result.passed(), &gate5_result.output) {
            Gate5Decision::Hold { reason, detail } => {
                warn!(task = %task.id, output = %gate5_result.output, "gate 5 failed");
                self.emit_state_change(task.id, task.agent.clone(), "gate5_failed", Some(detail))
                    .await;
                self.escalate_to_arbiter_hold(task.id, &reason).await;
                return;
            }
            Gate5Decision::Approve { detail } => {
                info!(task = %task.id, "gate 5 passed, advancing to Approved");
                if let Err(e) = task.transition(TaskState::Approved) {
                    error!(task = %task.id, error = %e, "failed to transition task to Approved");
                    return;
                }
                self.update_task_in_store(task).await;
                self.emit_state_change(task.id, task.agent.clone(), "approved", Some(detail))
                    .await;
            }
        }

        // Invoke PrReady skill triggers (pre-merge-checklist) now that all gates passed
        {
            let file_paths: Vec<String> = task
                .outputs
                .iter()
                .map(|a| a.path.to_string_lossy().to_string())
                .collect();
            let trigger_result = self
                .gatekeeper
                .check_triggers_with_actions(&file_paths, &["pr_ready"]);
            if !trigger_result.skills_to_invoke.is_empty() {
                info!(
                    task = %task.id,
                    skills = ?trigger_result.skills_to_invoke,
                    "gate 5 passed, invoking PrReady skill triggers"
                );
                if let Some(registry) = self.skill_registry() {
                    let worktree_path = self
                        .worktree_paths
                        .get(&task.id)
                        .cloned()
                        .unwrap_or_else(|| PathBuf::from("."));
                    for skill_id in &trigger_result.skills_to_invoke {
                        let result = self
                            .gatekeeper
                            .invoke_skill(skill_id, &registry, &worktree_path)
                            .await;
                        info!(task = %task.id, skill = %skill_id, success = result.success, "PrReady skill invocation complete");
                        self.task_skills_invoked
                            .entry(task.id)
                            .or_default()
                            .push(skill_id.clone());
                        self.record_skill_invocation(skill_id, result.success);
                        self.emit_state_change(
                            task.id,
                            task.agent.clone(),
                            "skill_invoked",
                            Some(format_skill_invocation_detail(
                                "pr_ready", skill_id, &result,
                            )),
                        )
                        .await;
                    }
                }
            }
        }

        self.continue_after_approval(task).await;
    }

    async fn continue_after_approval(&mut self, task: &mut Task) {
        let repo_path = if task.parent_id.is_none() && self.agents.contains_key(&AgentId::Merger) {
            let per_task = if let Some(ref shared) = self.shared_task_project_roots {
                let roots = shared.lock().await;
                roots.get(&task.id).cloned()
            } else {
                None
            };
            per_task.or_else(|| self.project_root.clone())
        } else {
            None
        };

        match continuation_after_approval(
            task,
            self.agents.contains_key(&AgentId::Merger),
            &self.config.merge_target,
            repo_path,
        ) {
            ApprovalContinuation::SubtaskMerged { parent_id, detail } => {
                info!(
                    task = %task.id,
                    "sub-task approved, skipping individual merge (parent branch will be merged)"
                );
                if let Err(e) = task.transition(TaskState::Merged) {
                    error!(task = %task.id, error = %e, "failed to transition sub-task to Merged");
                    return;
                }
                self.update_task_in_store(task).await;
                self.emit_state_change(task.id, task.agent.clone(), "merged", Some(detail))
                    .await;
                self.post_merge_actions(task, None).await;
                self.try_unblock_dependents(task.id).await;
                self.try_complete_parent(parent_id).await;
            }
            ApprovalContinuation::RequestMerge {
                branch,
                target,
                repo_path,
            } => {
                let merge_msg = Message::new(
                    AgentId::Conductor,
                    AgentId::Merger,
                    MessageKind::MergeRequest,
                    task.id,
                    MessagePayload::MergeRequest {
                        branch,
                        target,
                        repo_path,
                    },
                );
                info!(task = %task.id, "routing to @merger for git merge");
                self.route_to_agent_nonblocking(&merge_msg);
            }
            ApprovalContinuation::DirectMerge { detail } => {
                info!(
                    task = %task.id,
                    "advancing to Merged (no @merger registered, direct transition)"
                );
                if let Err(e) = task.transition(TaskState::Merged) {
                    error!(task = %task.id, error = %e, "failed to transition task to Merged");
                    return;
                }
                self.update_task_in_store(task).await;
                self.emit_state_change(task.id, task.agent.clone(), "merged", detail)
                    .await;
                self.post_merge_actions(task, None).await;
            }
        }
    }

    /// Post-merge verification and cleanup after a task reaches Merged.
    /// Runs Gate 6 (post-merge verification), then reflection + evolution.
    /// Called from both the direct-merge path and the merge-complete handler.
    async fn post_merge_actions(&mut self, task: &Task, merge_commit: Option<&str>) {
        // Cleanup intermediate review state. Keep the handoff summary until the
        // terminal cleanup path so post-merge side effects still have access.
        self.assurance_state.remove(&task.id);
        let success_task: Option<Task>;

        let worktree_path = self.worktree_paths.get(&task.id).cloned();
        if let Some(ref wt) = worktree_path {
            let gate6_result = self.gatekeeper.check_gate6(task, wt).await;
            let outcome = if gate6_result.passed() {
                outcome_for_passed_gate6()
            } else {
                let next_failure_count = task.gate6_failure_count.saturating_add(1);
                outcome_for_failed_gate6(&gate6_result.output, next_failure_count)
            };

            match outcome {
                PostMergeOutcome::VerifiedAndClose => {
                    let plan = successful_plan_for_verified_close(&self.config.merge_target);
                    success_task = self
                        .apply_successful_post_merge_plan(task, merge_commit, &plan)
                        .await;
                }
                PostMergeOutcome::RetryExecution { detail } => {
                    let gate6_output = gate6_result.output.clone();
                    let mut task_mut = task.clone();
                    task_mut.gate6_failure_count = task_mut.gate6_failure_count.saturating_add(1);

                    warn!(task = %task.id, output = %gate6_output, "gate 6 failed (attempt 1): re-dispatching to agent");
                    self.emit_state_change(
                        task.id,
                        task.agent.clone(),
                        "gate6_failed",
                        Some(detail),
                    )
                    .await;

                    if let Err(e) = task_mut.transition(TaskState::Amending {
                        attempt: task_mut.amend_count + 1,
                    }) {
                        error!(task = %task.id, error = %e, "failed to transition to Amending on gate 6 failure");
                        self.update_task_in_store(&task_mut).await;
                        return;
                    }
                    self.update_task_in_store(&task_mut).await;

                    if let Err(e) = task_mut.transition(TaskState::InProgress) {
                        error!(task = %task.id, error = %e, "failed to transition back to InProgress after gate 6 amend");
                        self.update_task_in_store(&task_mut).await;
                        return;
                    }
                    self.update_task_in_store(&task_mut).await;

                    self.dispatch_gate6_retry_assignment(&task_mut, &gate6_output)
                        .await;
                    return;
                }
                PostMergeOutcome::Hold { reason } => {
                    warn!(task = %task.id, %reason, "gate 6 failed (attempt 2): escalating");
                    self.escalate_to_arbiter_hold(task.id, &reason).await;
                    return;
                }
                PostMergeOutcome::CloseWithoutVerification => {
                    unreachable!("verified worktree path should not skip gate 6");
                }
            }
        } else {
            match outcome_for_missing_worktree() {
                PostMergeOutcome::CloseWithoutVerification => {
                    let plan = successful_plan_for_close_without_verification();
                    success_task = self
                        .apply_successful_post_merge_plan(task, merge_commit, &plan)
                        .await;
                }
                _ => unreachable!("missing worktree only produces close-without-verification"),
            }
        }

        if let Some(ref completed_task) = success_task {
            self.finalize_successful_task(completed_task).await;
        }
    }

    async fn apply_successful_post_merge_plan(
        &mut self,
        task: &Task,
        merge_commit: Option<&str>,
        plan: &SuccessfulPostMergePlan,
    ) -> Option<Task> {
        let effect = match prepare_successful_post_merge_effect(task, plan) {
            Ok(effect) => effect,
            Err(e) => {
                error!(task = %task.id, error = %e, "failed to prepare successful post-merge transitions");
                return None;
            }
        };

        if effect.verification_skipped {
            info!(task = %task.id, "no worktree path for gate 6, skipping verification");
        } else {
            info!(task = %task.id, "gate 6 passed: post-merge verified");
        }

        if let Some(request) = &effect.verify_request {
            if let Some(resolvers) = self.agents.get(&AgentId::Resolver) {
                if let Some(resolver) = resolvers.first() {
                    let msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Resolver,
                        MessageKind::PostMergeVerifyRequest,
                        task.id,
                        MessagePayload::PostMergeVerifyRequest {
                            branch: request.branch.clone(),
                            merge_commit: request.merge_commit.clone(),
                        },
                    );
                    let _ = resolver.send(msg).await;
                }
            }
        }

        self.update_task_in_store(&effect.verified_task).await;
        self.update_task_in_store(&effect.closed_task).await;

        if let Some(sha) = merge_commit.filter(|sha| !sha.is_empty()) {
            self.github_create_pr(task, sha).await;
        }
        if effect.verification_skipped {
            info!(task = %task.id, "task closed after skipping gate 6 verification");
        } else {
            info!(task = %task.id, "task closed after gate 6 verification");
        }
        Some(effect.closed_task)
    }

    async fn finalize_successful_task(&mut self, task: &Task) {
        let plan = successful_task_maintenance_plan(
            task,
            self.tasks_since_evolution,
            self.tasks_since_scaffold_evolution,
            self.tasks_since_consolidation,
            self.tasks_since_library_curation,
            &self.evolution_config,
            self.library_config.as_ref(),
        );

        if plan.unblock_dependents {
            self.try_unblock_dependents(task.id).await;
        }

        self.send_reflection_request(task, "pass", false).await;
        self.cleanup_task_maps(task.id);

        self.tasks_since_evolution = plan.next_tasks_since_evolution;
        tracing::debug!(
            counter = self.tasks_since_evolution,
            threshold = self.evolution_config.evolution_interval,
            "skill evolution: {}/{} tasks since last run",
            self.tasks_since_evolution,
            self.evolution_config.evolution_interval
        );
        if plan.trigger_skill_evolution {
            self.send_skill_evolve_request(task).await;
        }

        self.tasks_since_scaffold_evolution = plan.next_tasks_since_scaffold_evolution;
        tracing::debug!(
            counter = self.tasks_since_scaffold_evolution,
            threshold = self.evolution_config.scaffold_evolution_interval,
            "scaffold evolution: {}/{} tasks since last run",
            self.tasks_since_scaffold_evolution,
            self.evolution_config.scaffold_evolution_interval
        );
        if plan.trigger_scaffold_evolution {
            self.send_scaffold_evolve_request(task).await;
        }

        self.tasks_since_consolidation = plan.next_tasks_since_consolidation;
        tracing::debug!(
            counter = self.tasks_since_consolidation,
            threshold = self.evolution_config.consolidation_interval,
            "memory consolidation: {}/{} tasks since last run",
            self.tasks_since_consolidation,
            self.evolution_config.consolidation_interval
        );
        if plan.trigger_consolidation {
            self.send_consolidate_request(task).await;
        }

        self.tasks_since_library_curation = plan.next_tasks_since_library_curation;
        if plan.trigger_library_curation {
            self.send_library_curate_request(task);
        }

        self.monitor_evolutions(true).await;
        self.cleanup_worktree(&task.id).await;
    }

    async fn apply_failure_maintenance_plan(&mut self, task: &Task, reason_label: &str) {
        let plan = failure_task_maintenance_plan(
            self.tasks_since_evolution,
            self.tasks_since_scaffold_evolution,
            self.tasks_since_consolidation,
            self.tasks_since_library_curation,
            &self.evolution_config,
            self.library_config.as_ref(),
        );

        self.tasks_since_evolution = plan.next_tasks_since_evolution;
        tracing::debug!(
            counter = self.tasks_since_evolution,
            threshold = self.evolution_config.evolution_interval,
            "skill evolution ({}): {}/{} tasks since last run",
            reason_label,
            self.tasks_since_evolution,
            self.evolution_config.evolution_interval
        );
        if plan.trigger_skill_evolution {
            self.send_skill_evolve_request(task).await;
        }

        self.tasks_since_scaffold_evolution = plan.next_tasks_since_scaffold_evolution;
        tracing::debug!(
            counter = self.tasks_since_scaffold_evolution,
            threshold = self.evolution_config.scaffold_evolution_interval,
            "scaffold evolution ({}): {}/{} tasks since last run",
            reason_label,
            self.tasks_since_scaffold_evolution,
            self.evolution_config.scaffold_evolution_interval
        );
        if plan.trigger_scaffold_evolution {
            self.send_scaffold_evolve_request(task).await;
        }

        self.tasks_since_consolidation = plan.next_tasks_since_consolidation;
        tracing::debug!(
            counter = self.tasks_since_consolidation,
            threshold = self.evolution_config.consolidation_interval,
            "memory consolidation ({}): {}/{} tasks since last run",
            reason_label,
            self.tasks_since_consolidation,
            self.evolution_config.consolidation_interval
        );
        if plan.trigger_consolidation {
            self.send_consolidate_request(task).await;
        }

        self.tasks_since_library_curation = plan.next_tasks_since_library_curation;
        if plan.trigger_library_curation {
            self.send_library_curate_request(task);
        }
    }

    async fn invoke_triggered_skills_for_task(
        &mut self,
        task: &Task,
        worktree_path: &std::path::Path,
        actions: &[&str],
        skill_detail_prefix: &str,
    ) {
        let file_paths: Vec<String> = task_output_files(task);
        let trigger_result = self
            .gatekeeper
            .check_triggers_with_actions(&file_paths, actions);

        if trigger_result.skills_to_invoke.is_empty() {
            return;
        }

        if let Some(registry) = self.skill_registry() {
            for skill_id in &trigger_result.skills_to_invoke {
                let result = self
                    .gatekeeper
                    .invoke_skill(skill_id, &registry, worktree_path)
                    .await;
                info!(
                    task = %task.id,
                    skill = %skill_id,
                    success = result.success,
                    scripts = result.scripts_run.len(),
                    "skill invocation complete"
                );
                self.task_skills_invoked
                    .entry(task.id)
                    .or_default()
                    .push(skill_id.clone());
                self.record_skill_invocation(skill_id, result.success);
                self.emit_state_change(
                    task.id,
                    task.agent.clone(),
                    "skill_invoked",
                    Some(format_skill_invocation_detail(
                        skill_detail_prefix,
                        skill_id,
                        &result,
                    )),
                )
                .await;
            }
        } else {
            warn!(task = %task.id, "skill triggers detected but no skill registry configured");
        }
    }

    /// Remove the worktree for a task if one exists.
    /// Create a GitHub PR after successful merge, if GitHub integration is enabled.
    async fn github_create_pr(&self, task: &Task, _merge_commit: &str) {
        let config = match &self.github_config {
            Some(c) if c.integration && !c.owner.is_empty() && !c.repo.is_empty() => c,
            _ => return,
        };

        let client = match swx_github::GitHubClient::from_env(&config.owner, &config.repo) {
            Ok(c) => c,
            Err(e) => {
                warn!(task = %task.id, error = %e, "GitHub token not available, skipping PR creation");
                return;
            }
        };

        let description = task.description.chars().take(200).collect::<String>();
        let handoff_summary = self
            .handoff_summaries
            .get(&task.id)
            .cloned()
            .unwrap_or_default();

        let agent_chain: Vec<AgentId> = task.agent.iter().cloned().collect();
        let mut pr_builder = swx_github::PrBodyBuilder::new(&task.id, &description);
        pr_builder = pr_builder.agents(&agent_chain);
        if !handoff_summary.is_empty() {
            pr_builder = pr_builder.diff_summary(&handoff_summary);
        }
        pr_builder = pr_builder.gate_result("Gate 3", "passed");
        pr_builder = pr_builder.gate_result("Gate 5", "passed");

        let branch = format!(
            "swx/task-{}",
            &task.id.to_string()[..13.min(task.id.to_string().len())]
        );
        let pr_request = pr_builder.into_request(&branch, &config.base_branch);

        match client.create_pr(&pr_request).await {
            Ok(pr) => {
                info!(task = %task.id, pr_number = pr.number, url = %pr.html_url, "GitHub PR created");
            }
            Err(e) => {
                warn!(task = %task.id, error = %e, "failed to create GitHub PR");
            }
        }
    }

    /// Sync GitHub issue labels when task state changes, if issue sync is enabled.
    async fn github_sync_labels(&self, task_id: TaskId, new_state: &TaskState) {
        let config = match &self.github_config {
            Some(c) if c.issues && !c.owner.is_empty() && !c.repo.is_empty() => c,
            _ => return,
        };

        let client = match swx_github::GitHubClient::from_env(&config.owner, &config.repo) {
            Ok(c) => c,
            Err(_) => return,
        };

        let labels = swx_github::state_to_labels(new_state);

        // Use the task's numeric issue number if tracked — for now we just log the intent.
        // Full issue tracking requires a task-to-issue-number mapping table.
        info!(
            task = %task_id,
            labels = ?labels,
            "would sync GitHub issue labels (issue number mapping not yet implemented)"
        );
        // When issue-number mapping is available:
        // client.set_issue_labels(issue_number, &label_strs).await;
        let _ = client;
    }

    async fn cleanup_worktree(&mut self, task_id: &TaskId) {
        if let Some(worktree_path) = self.worktree_paths.remove(task_id) {
            // Don't delete the worktree if other tasks are still using it.
            // Sub-tasks share the parent's worktree — deleting it when one finishes
            // destroys all other sub-tasks' files.
            let still_in_use = self.worktree_paths.values().any(|p| p == &worktree_path);
            if still_in_use {
                info!(task = %task_id, path = %worktree_path.display(), "worktree still in use by other tasks, skipping removal");
            } else {
                let repo_root = self.resolve_project_root(task_id).await;
                if let Some(root) = repo_root {
                    info!(task = %task_id, path = %worktree_path.display(), "cleaning up worktree");
                    if let Err(e) = swx_git::worktree::remove(&root, &worktree_path).await {
                        warn!(task = %task_id, error = %e, "failed to remove worktree (may already be gone)");
                    }
                }
            }
        }
        // Clean up all in-memory state for this task
        self.cleanup_task_maps(*task_id);
    }

    /// Resolve the project root for a task.
    async fn resolve_project_root(&self, task_id: &TaskId) -> Option<std::path::PathBuf> {
        // Check per-task project root first
        if let Some(ref roots) = self.shared_task_project_roots {
            let roots = roots.lock().await;
            if let Some(root) = roots.get(task_id) {
                return Some(root.clone());
            }
        }
        // Fall back to default project root
        self.project_root.clone()
    }

    /// When a sub-task completes, check if any blocked siblings can now be unblocked.
    async fn try_unblock_dependents(&mut self, completed_task_id: TaskId) {
        let (parent_id, parent_replan_count) =
            if let Some(task) = self.load_task(&completed_task_id).await {
                (task.parent_id, task.replan_count)
            } else {
                return;
            };
        let Some(parent_id) = parent_id else { return };

        let siblings: Vec<Task> = {
            self.store
                .list_tasks(None, None)
                .await
                .ok()
                .unwrap_or_default()
                .into_iter()
                .filter(|t| {
                    t.parent_id == Some(parent_id)
                        && t.replan_count == parent_replan_count
                        && matches!(t.state, TaskState::Blocked { .. })
                        && !is_legacy_user_paused_blocked(&t.state)
                        && t.depends_on.contains(&completed_task_id)
                })
                .collect()
        };

        for sibling in siblings {
            match self.dependency_status(&sibling).await {
                DependencyStatus::Ready => {
                    info!(task = %sibling.id, "dependencies satisfied, unblocking sub-task");
                    let mut t = sibling;
                    if let Err(e) = t.transition(TaskState::InProgress) {
                        error!(task = %t.id, error = %e, "failed to unblock dependent task");
                        continue;
                    }
                    self.update_task_in_store(&t).await;
                    self.emit_state_change(
                        t.id,
                        t.agent.clone(),
                        "unblocked",
                        Some("all dependencies completed, dispatching to agent".into()),
                    )
                    .await;

                    let agent = t.agent.clone().unwrap_or(AgentId::Backend);
                    let worktree = self.worktree_paths.get(&t.id).cloned();
                    self.route_classified_sub_task(t.id, &t.description, &worktree, agent)
                        .await;
                }
                DependencyStatus::Waiting => {}
                DependencyStatus::Failed(failed) => {
                    let reason = dependent_task_blocked_reason(&failed);
                    warn!(task = %sibling.id, %reason, "cannot unblock dependent task");
                    Box::pin(self.escalate_to_arbiter_hold(sibling.id, &reason)).await;
                }
            }
        }
    }

    /// Check if all sub-tasks of a parent are terminal. If so, unblock the parent
    /// and advance it through the merge pipeline (using the parent's own branch).
    async fn try_complete_parent(&mut self, parent_id: TaskId) {
        let mut parent = match self.load_task(&parent_id).await {
            Some(t) => t,
            None => return,
        };
        let current_plan_generation = parent.replan_count;

        // Load all tasks and check siblings
        let sibling_states: Vec<(TaskId, TaskState)> =
            if let Ok(all_tasks) = self.store.list_tasks(None, None).await {
                all_tasks
                    .into_iter()
                    .filter(|t| {
                        t.parent_id == Some(parent_id) && t.replan_count == current_plan_generation
                    })
                    .map(|t| (t.id, t.state))
                    .collect()
            } else {
                return;
            };

        if sibling_states.is_empty() {
            return;
        }

        let all_done = sibling_states.iter().all(|(_, state)| {
            matches!(
                state,
                TaskState::Closed
                    | TaskState::Cancelled
                    | TaskState::ArbiterHold { .. }
                    | TaskState::Reverting
            )
        });
        if !all_done {
            return;
        }

        let failed_children: Vec<String> = sibling_states
            .iter()
            .filter_map(|(id, state)| match state {
                TaskState::Cancelled | TaskState::ArbiterHold { .. } | TaskState::Reverting => {
                    Some(format!("{id} ({state:?})"))
                }
                _ => None,
            })
            .collect();

        info!(parent = %parent_id, "all current-plan sub-tasks complete, evaluating parent task");

        // If parent is already in a terminal state, nothing to do
        if matches!(
            parent.state,
            TaskState::Closed | TaskState::Cancelled | TaskState::Verified | TaskState::Merged
        ) {
            return;
        }

        if !failed_children.is_empty() {
            let reason = format!(
                "sub-task failures block parent completion: {}",
                failed_children.join(", ")
            );
            if parent.replan_count < MAX_REPLANS {
                let new_replan_count = parent.replan_count.saturating_add(1);
                let completed_siblings = self.completed_siblings_for_parent(parent_id).await;
                let completed_list = if completed_siblings.is_empty() {
                    "none".to_string()
                } else {
                    completed_siblings.join(", ")
                };

                if !matches!(parent.state, TaskState::InProgress) {
                    if let Err(e) = parent.transition(TaskState::InProgress) {
                        error!(parent = %parent_id, error = %e, "failed to transition parent before replanning");
                        return;
                    }
                }
                parent.replan_count = new_replan_count;
                self.update_task_in_store(&parent).await;

                let description = format!(
                    "REPLAN: Current sub-task plan generation {} failed with: {}\nCompleted sub-tasks: {}\nRevise the remaining plan with fewer overlapping responsibilities and cleaner boundaries.\n\nOriginal description:\n{}",
                    current_plan_generation,
                    reason,
                    completed_list,
                    parent.description
                );
                self.emit_state_change(
                    parent_id,
                    Some(AgentId::Planner),
                    "replanning",
                    Some(format!(
                        "current child plan generation failed, replanning (attempt {})",
                        new_replan_count
                    )),
                )
                .await;
                self.gateway
                    .set_task_budget(&parent_id.to_string(), self.task_budget_default)
                    .await;
                let replan_msg = Message::new(
                    AgentId::Conductor,
                    AgentId::Planner,
                    MessageKind::TaskAssign,
                    parent_id,
                    MessagePayload::TaskAssign {
                        description,
                        worktree_path: self.worktree_paths.get(&parent_id).cloned(),
                    },
                );
                self.route_to_agent_nonblocking(&replan_msg);
                return;
            }

            warn!(parent = %parent_id, %reason, "parent completion blocked by failed child task");
            self.escalate_to_arbiter_hold(parent_id, &reason).await;
            return;
        }

        // Consolidate sub-task branches into the parent branch.
        // Each sub-task worked on its own branch (task/{sub-task-id}).
        // Before merging the parent into develop/master, we need to merge all
        // sub-task branches into the parent branch so their work is included.
        let parent_branch = parent
            .branch
            .clone()
            .unwrap_or_else(|| format!("task/{}", parent.id));
        let repo_path = {
            let per_task = if let Some(ref shared) = self.shared_task_project_roots {
                let roots = shared.lock().await;
                roots.get(&parent_id).cloned()
            } else {
                None
            };
            per_task
                .or_else(|| parent.project_path.clone())
                .or_else(|| self.project_root.clone())
        };

        if let Some(ref repo) = repo_path {
            // Collect sub-task branches
            let sub_branches: Vec<String> = {
                if let Ok(all_tasks) = self.store.list_tasks(None, None).await {
                    all_tasks
                        .iter()
                        .filter(|t| {
                            t.parent_id == Some(parent_id)
                                && t.replan_count == current_plan_generation
                                && !matches!(t.state, TaskState::Cancelled)
                        })
                        .filter_map(|t| t.branch.clone())
                        .collect()
                } else {
                    Vec::new()
                }
            };

            if !sub_branches.is_empty() {
                info!(
                    parent = %parent_id,
                    count = sub_branches.len(),
                    "consolidating sub-task branches into parent branch"
                );

                // Checkout the parent branch in the parent's worktree
                let parent_wt = self
                    .worktree_paths
                    .get(&parent_id)
                    .cloned()
                    .unwrap_or_else(|| repo.join(".worktrees").join(parent_id.to_string()));

                // Use the repo root for git operations (worktree inherits the repo)
                let git_dir = if parent_wt.exists() { &parent_wt } else { repo };

                // Ensure we're on the parent branch
                if let Err(e) = swx_git::ops::git(git_dir, &["checkout", &parent_branch]).await {
                    warn!(parent = %parent_id, error = %e, "failed to checkout parent branch, trying from repo root");
                    if let Err(e2) = swx_git::ops::git(repo, &["checkout", &parent_branch]).await {
                        error!(parent = %parent_id, error = %e2, "failed to checkout parent branch from repo root");
                    }
                }

                let mut merged_count = 0u32;
                let mut failed_branches = Vec::new();
                for sub_branch in &sub_branches {
                    match swx_git::ops::git(
                        git_dir,
                        &[
                            "merge",
                            "--no-ff",
                            sub_branch,
                            "-m",
                            &format!("merge: {} into {}", sub_branch, parent_branch),
                        ],
                    )
                    .await
                    {
                        Ok(_) => {
                            merged_count += 1;
                            info!(parent = %parent_id, branch = %sub_branch, "sub-task branch merged into parent");
                        }
                        Err(e) => {
                            warn!(parent = %parent_id, branch = %sub_branch, error = %e,
                                "failed to merge sub-task branch, attempting abort + continue");
                            let _ = swx_git::ops::git(git_dir, &["merge", "--abort"]).await;
                            failed_branches.push(sub_branch.clone());
                        }
                    }
                }

                self.emit_state_change(
                    parent_id,
                    None,
                    "branches_consolidated",
                    Some(format!(
                        "merged {}/{} sub-task branches into parent branch{}",
                        merged_count,
                        sub_branches.len(),
                        if failed_branches.is_empty() {
                            String::new()
                        } else {
                            format!(" (failed: {})", failed_branches.join(", "))
                        }
                    )),
                )
                .await;

                if !failed_branches.is_empty() {
                    let reason = format!(
                        "failed to consolidate sub-task branches into {}: {}",
                        parent_branch,
                        failed_branches.join(", ")
                    );
                    warn!(parent = %parent_id, %reason, "parent branch consolidation incomplete");

                    if !matches!(parent.state, TaskState::InProgress) {
                        if let Err(e) = parent.transition(TaskState::InProgress) {
                            error!(parent = %parent_id, error = %e,
                                "failed to transition parent before consolidation escalation");
                            return;
                        }
                        self.update_task_in_store(&parent).await;
                    }

                    self.escalate_to_arbiter_hold(parent_id, &reason).await;
                    return;
                }
            }
        }

        // Verify the consolidated project builds before advancing to merge
        if let Some(wt) = self.worktree_paths.get(&parent_id).cloned() {
            use swx_sandbox::verification;
            let config = verification::load_config(&wt);
            if let Some(cfg) = config {
                let result = verification::run_verification(&wt, &cfg).await;
                if result.status != swx_core::gate::GateStatus::Passed {
                    // Fix 1: Parent Build Fix Loop — allow up to 3 fix attempts
                    // before escalating to arbiter hold.
                    let fix_attempts = parent.gate3_failure_count;
                    if fix_attempts < 3 {
                        parent.gate3_failure_count = parent.gate3_failure_count.saturating_add(1);
                        parent.agent = Some(AgentId::Backend);
                        if let Err(e) = parent.transition(TaskState::InProgress) {
                            warn!(parent = %parent_id, error = %e,
                                "can't transition parent for fix, escalating");
                            self.escalate_to_arbiter_hold(
                                parent_id,
                                &format!(
                                    "consolidated build failed (transition error: {}): {}",
                                    e, result.output
                                ),
                            )
                            .await;
                            return;
                        }
                        self.update_task_in_store(&parent).await;

                        warn!(parent = %parent_id, attempt = fix_attempts + 1,
                            "consolidated build failed, dispatching fix agent");
                        self.emit_state_change(
                            parent_id,
                            None,
                            "integration_fix",
                            Some(format!(
                                "build failed, dispatching fix (attempt {})",
                                fix_attempts + 1
                            )),
                        )
                        .await;

                        let fix_desc = format!(
                            "INTEGRATION FIX: The complete project fails to build after \
                            all sub-tasks merged.\nBuild errors:\n{}\n\n\
                            Fix these compilation/type errors in the worktree. \
                            Read .swx/runtime-docs/architecture.md for type contracts. \
                            Search for existing type definitions before creating new ones. \
                            Import types from the shared types file — do NOT redefine them.",
                            result.output
                        );
                        let fix_msg = Message::new(
                            AgentId::Conductor,
                            AgentId::Backend,
                            MessageKind::TaskAssign,
                            parent_id,
                            MessagePayload::TaskAssign {
                                description: fix_desc,
                                worktree_path: Some(wt.clone()),
                            },
                        );
                        self.gateway
                            .set_task_budget(&parent_id.to_string(), self.task_budget_default)
                            .await;
                        self.route_to_agent_nonblocking(&fix_msg);
                        return;
                    }
                    // Max fix attempts exhausted
                    self.escalate_to_arbiter_hold(
                        parent_id,
                        &format!(
                            "consolidated build failed after {} fix attempts: {}",
                            fix_attempts, result.output
                        ),
                    )
                    .await;
                    return;
                }
                info!(parent = %parent_id, "consolidated build verification passed");
            }
        }

        // Fix 2: Final QA Pass — dispatch QA agent for integration check
        // before advancing to Gate 5. The QA response flows through the
        // existing assurance pipeline (approve → Gate 5, issues → resolver).
        self.dispatch_final_integration_qa(&mut parent).await;
        // Return here — QA response will flow through the assurance pipeline
        // which calls advance_through_gate5 on approval.
    }

    async fn handle_merge_complete(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        // Extract merge commit SHA from status detail if present
        let merge_commit = if let MessagePayload::Status { detail, .. } = &msg.payload {
            detail.clone().unwrap_or_default()
        } else {
            String::new()
        };

        if let Err(e) = task.transition(TaskState::Merged) {
            error!(task = %task_id, error = %e, "failed to transition task to Merged after merge_complete");
            return;
        }
        self.update_task_in_store(&task).await;
        self.emit_state_change(
            task_id,
            Some(AgentId::Merger),
            "merged",
            Some("merge completed".into()),
        )
        .await;

        self.post_merge_actions(&task, Some(&merge_commit)).await;
    }

    async fn handle_merge_failed(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let detail = if let MessagePayload::Status { detail, .. } = &msg.payload {
            detail.clone().unwrap_or_else(|| "merge failed".into())
        } else {
            "merge failed".into()
        };

        if merge_failure_requires_external_cleanup(&detail) {
            let reason = format!(
                "merge blocked by dirty target worktree outside the task branch: {}",
                detail
            );
            warn!(task = %task_id, %reason, "merge requires external cleanup");
            self.emit_state_change(
                task_id,
                Some(AgentId::Merger),
                "merge_blocked_dirty_target",
                Some("target repo has local changes or untracked files that would be overwritten by merge".into()),
            )
            .await;
            self.escalate_to_arbiter_hold(task_id, &reason).await;
            return;
        }

        // Route merge failures through the amend cycle so the execution agent
        // can fix the issue (resolve conflicts, push missing commits, etc.)
        // instead of dead-ending in ArbiterHold.
        let amend_msg = Message::new(
            AgentId::Merger,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: "amend".into(),
                detail: Some(format!(
                    "Merge failed: {}. Please fix the issue in your worktree — \
                     resolve any conflicts, ensure all changes are committed, \
                     and verify the branch is ready to merge.",
                    detail
                )),
            },
        );
        self.handle_amend(&amend_msg).await;
    }

    /// Handle amend: re-send task to execution agent with feedback.
    async fn handle_amend(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        let feedback_detail = match &msg.payload {
            MessagePayload::Status { detail, .. } => detail.clone().unwrap_or_default(),
            _ => String::new(),
        };

        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        let max = self.config.max_amend_attempts;

        match prepare_reviewer_amend_action(&task, &feedback_detail, max) {
            ReviewerAmendAction::Debounced => {
                info!(
                    task = %task_id,
                    "amend requested but agent is already working (InProgress), skipping to avoid burning amend count"
                );
                self.emit_state_change(
                    task_id,
                    task.agent,
                    "amend_debounced",
                    Some(
                        "feedback received while agent is working, will be addressed in next cycle"
                            .into(),
                    ),
                )
                .await;
            }
            ReviewerAmendAction::Escalate { reason } => {
                warn!(task = %task_id, %reason);
                self.escalate_to_arbiter_hold(task_id, &reason).await;
            }
            ReviewerAmendAction::Amend {
                new_attempt,
                state_detail,
                active_feedback,
            } => {
                info!(task = %task_id, attempt = new_attempt, max = max, "amending task");

                // Reflection: failed attempt (reviewer feedback triggered amend)
                self.send_reflection_request(&task, "fail:reviewer_feedback:review", true)
                    .await;

                self.apply_failure_maintenance_plan(&task, "reviewer amend")
                    .await;
                self.apply_retry_amend_cycle(
                    &mut task,
                    new_attempt,
                    state_detail,
                    active_feedback,
                    "amend",
                )
                .await;
            }
        }
    }

    /// Handle defer: log deferral, clear assurance state, run Gate 5 to advance.
    async fn handle_defer(&mut self, msg: &Message) {
        let task_id = msg.task_ref;
        info!(task = %task_id, "deferring feedback, clearing assurance and advancing to gate 5");

        // Clear all pending assurance for this task — defer means "proceed now"
        self.assurance_state.remove(&task_id);

        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        self.advance_through_gate5(&mut task).await;
    }

    /// Escalate task to ArbiterHold state.
    async fn escalate_to_arbiter_hold(&mut self, task_id: TaskId, reason: &str) {
        self.set_task_arbiter_hold(task_id, reason, true).await;
    }

    async fn set_task_arbiter_hold(
        &mut self,
        task_id: TaskId,
        reason: &str,
        try_unblock_dependents: bool,
    ) {
        let mut task = match self.load_task(&task_id).await {
            Some(t) => t,
            None => return,
        };

        // If tree search is enabled and SolutionTree agent is registered,
        // try tree search instead of escalating
        if self.config.tree_search.enabled && self.agents.contains_key(&AgentId::SolutionTree) {
            info!(task = %task_id, "promoting to tree search instead of ArbiterHold");
            self.send_tree_search_request(&task, reason).await;
            return;
        }

        if let Err(e) = task.transition(TaskState::ArbiterHold {
            reason: reason.to_string(),
        }) {
            error!(task = %task_id, error = %e, "failed to transition task to ArbiterHold");
            return;
        }
        self.update_task_in_store(&task).await;
        self.emit_state_change(
            task_id,
            task.agent.clone(),
            "arbiter_hold",
            Some(reason.to_string()),
        )
        .await;

        if try_unblock_dependents {
            // Unblock any dependents — treat ArbiterHold as terminal for dependency purposes
            // so the rest of the swarm can continue working
            Box::pin(self.try_unblock_dependents(task_id)).await;
        }

        // Reflection: terminal failure (escalated)
        self.send_reflection_request(&task, &format!("fail:{}:escalation", reason), false)
            .await;

        // Count terminal failures toward skill evolution trigger
        self.tasks_since_evolution += 1;
        tracing::debug!(
            counter = self.tasks_since_evolution,
            threshold = self.evolution_config.evolution_interval,
            "skill evolution: {}/{} tasks since last run",
            self.tasks_since_evolution,
            self.evolution_config.evolution_interval
        );
        if self.tasks_since_evolution >= self.evolution_config.evolution_interval {
            self.tasks_since_evolution = 0;
            self.send_skill_evolve_request(&task).await;
        }

        // Count terminal failures toward scaffold evolution trigger
        self.tasks_since_scaffold_evolution += 1;
        tracing::debug!(
            counter = self.tasks_since_scaffold_evolution,
            threshold = self.evolution_config.scaffold_evolution_interval,
            "scaffold evolution: {}/{} tasks since last run",
            self.tasks_since_scaffold_evolution,
            self.evolution_config.scaffold_evolution_interval
        );
        if self.tasks_since_scaffold_evolution >= self.evolution_config.scaffold_evolution_interval
        {
            self.tasks_since_scaffold_evolution = 0;
            self.send_scaffold_evolve_request(&task).await;
        }

        // Count terminal failures toward consolidation trigger
        self.tasks_since_consolidation += 1;
        tracing::debug!(
            counter = self.tasks_since_consolidation,
            threshold = self.evolution_config.consolidation_interval,
            "memory consolidation: {}/{} tasks since last run",
            self.tasks_since_consolidation,
            self.evolution_config.consolidation_interval
        );
        if self.tasks_since_consolidation >= self.evolution_config.consolidation_interval {
            self.tasks_since_consolidation = 0;
            self.send_consolidate_request(&task).await;
        }

        // Library curation trigger
        self.tasks_since_library_curation += 1;
        if let Some(ref library_config) = self.library_config {
            if library_config.enabled
                && self.tasks_since_library_curation >= library_config.promotion_interval
            {
                self.tasks_since_library_curation = 0;
                self.send_library_curate_request(&task);
            }
        }

        // Monitor applied evolutions for auto-rollback (failure path)
        self.monitor_evolutions(false).await;

        // Cleanup all in-memory state for this terminal task
        self.cleanup_task_maps(task_id);
    }

    /// Clean up all in-memory state for a task that has reached a terminal state.
    /// Prevents unbounded HashMap growth in long-running daemon.
    /// Call this after any transition to Closed, Cancelled, or other terminal states.
    fn cleanup_task_maps(&mut self, task_id: TaskId) {
        self.handoff_summaries.remove(&task_id);
        self.assurance_state.remove(&task_id);
        self.task_tools_used.remove(&task_id);
        self.task_skills_invoked.remove(&task_id);
        self.task_affinity.remove(&task_id);
        self.active_permits.remove(&task_id);
        // Note: worktree_paths NOT removed here — shared worktrees may still be needed
        // by sibling sub-tasks. Worktree cleanup happens separately via cleanup_stale_worktrees.
    }

    async fn load_task(&self, task_id: &TaskId) -> Option<Task> {
        match self.store.get_task(task_id).await {
            Ok(t) => Some(t),
            Err(e) => {
                error!(task = %task_id, error = %e, "failed to load task");
                None
            }
        }
    }

    /// Classify the state of a task's dependencies.
    async fn dependency_status(&self, task: &Task) -> DependencyStatus {
        if task.depends_on.is_empty() {
            return DependencyStatus::Ready;
        }
        let mut dependencies = Vec::with_capacity(task.depends_on.len());
        for dep_id in &task.depends_on {
            let state = self.load_task(dep_id).await.map(|dep| dep.state);
            dependencies.push(DependencySnapshot {
                id: dep_id.to_string(),
                state,
            });
        }
        evaluate_dependency_status(&dependencies)
    }

    async fn update_task_in_store(&self, task: &Task) {
        if let Err(e) = self.store.update_task(task).await {
            error!(task = %task.id, error = %e, "failed to update task in store");
        }
    }

    async fn resume_arbiter_held_task(&mut self, task_id: TaskId, event_label: &str) {
        if let Some(mut task) = self.load_task(&task_id).await {
            if !matches!(task.state, TaskState::ArbiterHold { .. }) {
                return;
            }

            if let Err(e) = task.transition(TaskState::InProgress) {
                warn!(task = %task_id, error = %e, "failed to resume arbiter-held task");
                return;
            }
            self.update_task_in_store(&task).await;
            info!(task = %task_id, event = %event_label, "arbiter hold lifted");

            if let Some(agent) = task.agent {
                let assign_msg = Message::new(
                    AgentId::Conductor,
                    agent,
                    MessageKind::TaskAssign,
                    task_id,
                    MessagePayload::TaskAssign {
                        description: task.description.clone(),
                        worktree_path: self.worktree_paths.get(&task_id).cloned(),
                    },
                );
                self.route_to_agent_nonblocking(&assign_msg);
            }
        }
    }

    async fn handle_arbiter_command(&mut self, msg: &Message) {
        use swx_core::message::ArbiterCommand;

        let task_id = msg.task_ref;
        let cmd = match &msg.payload {
            MessagePayload::ArbiterCommand(cmd) => cmd.clone(),
            _ => return,
        };

        info!(command = ?cmd, task = %task_id, "arbiter command");

        match cmd {
            ArbiterCommand::Redirect { message } => {
                // Mid-flight redirect: reassign task to a different agent (PRD §19.2)
                let target: AgentId = match message.parse() {
                    Ok(agent) => agent,
                    Err(e) => {
                        warn!(target = %message, error = %e, "unknown redirect target agent");
                        return;
                    }
                };

                // Load task and reassign
                if let Some(mut task) = self.load_task(&task_id).await {
                    let old_agent = task.agent;
                    task.agent = Some(target.clone());

                    // Transition to InProgress if not already
                    if task.state != TaskState::InProgress {
                        if let Err(e) = task.transition(TaskState::InProgress) {
                            warn!(task = %task_id, error = %e, "failed to transition for redirect");
                        }
                    }
                    self.update_task_in_store(&task).await;

                    info!(
                        task = %task_id,
                        from = ?old_agent,
                        to = %target,
                        "task redirected to new agent"
                    );

                    // Re-send task assignment to new agent
                    let assign_msg = Message::new(
                        AgentId::Conductor,
                        target,
                        MessageKind::TaskAssign,
                        task_id,
                        MessagePayload::TaskAssign {
                            description: task.description.clone(),
                            worktree_path: self.worktree_paths.get(&task_id).cloned(),
                        },
                    );
                    self.route_to_agent_nonblocking(&assign_msg);
                }
            }
            ArbiterCommand::Pause => {
                if let Some(mut task) = self.load_task(&task_id).await {
                    let reason = LEGACY_USER_PAUSE_REASON.to_string();
                    if let Err(e) = task.transition(TaskState::ArbiterHold {
                        reason: reason.clone(),
                    }) {
                        warn!(task = %task_id, error = %e, "failed to pause task");
                        return;
                    }
                    self.update_task_in_store(&task).await;
                    info!(task = %task_id, "task paused");
                }
            }
            ArbiterCommand::Resume => {
                if let Some(mut task) = self.load_task(&task_id).await {
                    match task.state {
                        TaskState::ArbiterHold { .. } => {
                            drop(task);
                            self.resume_arbiter_held_task(task_id, "resumed").await;
                        }
                        TaskState::BudgetExhausted { .. } => {
                            if let Err(e) = task.transition(TaskState::InProgress) {
                                warn!(
                                    task = %task_id,
                                    error = %e,
                                    "failed to resume budget-exhausted task"
                                );
                                return;
                            }
                            self.update_task_in_store(&task).await;
                            self.emit_state_change(
                                task_id,
                                task.agent.clone(),
                                "budget_resumed",
                                Some("resuming from budget-exhausted checkpoint".into()),
                            )
                            .await;
                            info!(task = %task_id, "budget-exhausted task resumed");
                            self.dispatch_budget_resume_assignment(&task).await;
                        }
                        TaskState::Blocked { ref reason } if reason == LEGACY_USER_PAUSE_REASON => {
                            if let Err(e) = task.transition(TaskState::Assigned) {
                                warn!(
                                    task = %task_id,
                                    error = %e,
                                    "failed to resume legacy user-paused task"
                                );
                                return;
                            }
                            self.update_task_in_store(&task).await;
                            info!(task = %task_id, "legacy user-paused task resumed");

                            let assign_msg = Message::new(
                                AgentId::Conductor,
                                AgentId::Conductor,
                                MessageKind::TaskAssign,
                                task_id,
                                MessagePayload::TaskAssign {
                                    description: task.description.clone(),
                                    worktree_path: self.worktree_paths.get(&task_id).cloned(),
                                },
                            );
                            self.handle_task_assign(&assign_msg).await;
                        }
                        _ => {}
                    }
                }
            }
            ArbiterCommand::Veto { reason, revert: _ } => {
                self.escalate_to_arbiter_hold(task_id, &reason).await;
            }
            ArbiterCommand::LiftVeto => {
                self.resume_arbiter_held_task(task_id, "veto_lifted").await;
            }
            ArbiterCommand::Approve => {
                // Approve the task at review stage and continue merge flow.
                if let Some(mut task) = self.load_task(&task_id).await {
                    if task.state == TaskState::InReview {
                        if let Err(e) = task.transition(TaskState::Approved) {
                            warn!(task = %task_id, error = %e, "failed to approve task");
                            return;
                        }
                        self.update_task_in_store(&task).await;
                        self.emit_state_change(
                            task_id,
                            task.agent.clone(),
                            "approved",
                            Some("arbiter approved review".into()),
                        )
                        .await;
                        info!(task = %task_id, "task approved by arbiter");
                        self.continue_after_approval(&mut task).await;
                    }
                }
            }
            ArbiterCommand::Reject { reason } => {
                if let Some(task) = self.load_task(&task_id).await {
                    if matches!(task.state, TaskState::InReview) {
                        let amend_msg = Message::new(
                            AgentId::Resolver,
                            AgentId::Conductor,
                            MessageKind::Status,
                            task_id,
                            MessagePayload::Status {
                                state: "amend".into(),
                                detail: Some(reason.clone()),
                            },
                        );
                        info!(task = %task_id, %reason, "arbiter rejected review, entering amend flow");
                        self.handle_amend(&amend_msg).await;
                    } else {
                        let mut task = task;
                        let hold_reason = format!("rejected by arbiter: {}", reason);
                        if let Err(e) = task.transition(TaskState::ArbiterHold {
                            reason: hold_reason,
                        }) {
                            warn!(task = %task_id, error = %e, "failed to reject task");
                            return;
                        }
                        self.update_task_in_store(&task).await;
                        info!(task = %task_id, %reason, "task rejected by arbiter");
                    }
                }
            }
        }
    }

    /// Get a task from the store.
    pub async fn get_task(&self, id: &TaskId) -> Option<Task> {
        self.load_task(id).await
    }

    /// Send a fire-and-forget ReflectionRequest to the ReflectionAgent (if registered).
    async fn send_reflection_request(&mut self, task: &Task, outcome: &str, is_retry: bool) {
        if !self.agents.contains_key(&AgentId::Reflection) {
            return; // No ReflectionAgent registered — skip silently
        }

        let tools_used = self
            .task_tools_used
            .get(&task.id)
            .cloned()
            .unwrap_or_default();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Reflection,
            MessageKind::ReflectionRequest,
            task.id,
            MessagePayload::ReflectionRequest {
                task_description: task.description.clone(),
                agent_id: task
                    .agent
                    .as_ref()
                    .map(|a| a.to_string())
                    .unwrap_or_default(),
                outcome: outcome.to_string(),
                project_id: task.project.to_string(),
                tools_used,
                skills_invoked: self
                    .task_skills_invoked
                    .get(&task.id)
                    .cloned()
                    .unwrap_or_default(),
                duration_ms: 0,
                tokens_used: task.tokens_used,
                is_retry,
            },
        );
        // Broadcast to event bus for observability
        let _ = self.event_tx.send(msg.clone());
        self.emit_state_change(
            task.id,
            Some(AgentId::Reflection),
            "reflecting",
            Some(format!("outcome: {}", outcome)),
        )
        .await;
        self.route_to_agent_nonblocking(&msg);
    }

    /// Store a planning artifact in the database.
    async fn store_artifact(&self, task_id: TaskId, artifact_type: &str, content: &str) {
        let row = swx_store::artifacts::ArtifactRow {
            id: format!("{}_{}", task_id, artifact_type),
            task_id: task_id.to_string(),
            artifact_type: artifact_type.to_string(),
            content: content.to_string(),
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        if let Err(e) = self.store.insert_artifact(&row).await {
            tracing::error!(task = %task_id, artifact = artifact_type, error = %e, "failed to store planning artifact");
        } else {
            tracing::info!(task = %task_id, artifact = artifact_type, "stored planning artifact");
        }
    }

    async fn store_planning_manifest(
        &self,
        task_id: TaskId,
        artifact_type: &str,
        manifest: &serde_json::Value,
    ) {
        match serde_json::to_string_pretty(manifest) {
            Ok(content) => self.store_artifact(task_id, artifact_type, &content).await,
            Err(error) => tracing::warn!(
                task = %task_id,
                artifact = artifact_type,
                %error,
                "failed to serialize planning manifest"
            ),
        }
    }

    async fn load_planning_manifest(
        &self,
        task_id: TaskId,
        artifact_type: &str,
    ) -> Option<PlanningContractManifest> {
        let content = self
            .store
            .get_artifact(&task_id.to_string(), artifact_type)
            .await
            .ok()
            .flatten()
            .map(|artifact| artifact.content)?;
        match serde_json::from_str::<PlanningContractManifest>(&content) {
            Ok(manifest) => Some(manifest),
            Err(error) => {
                tracing::warn!(
                    task = %task_id,
                    artifact = artifact_type,
                    %error,
                    "failed to parse stored planning manifest"
                );
                None
            }
        }
    }

    /// Load all planning artifacts for a task (or its parent) and materialize
    /// them as files in the worktree.
    async fn materialize_planning_docs(
        &self,
        task_id: TaskId,
        parent_id: Option<TaskId>,
        worktree_path: &std::path::Path,
    ) {
        let source_task = parent_id.unwrap_or(task_id);
        match self
            .store
            .get_artifacts_for_task(&source_task.to_string())
            .await
        {
            Ok(artifacts) => {
                let mut map = std::collections::HashMap::new();
                for a in &artifacts {
                    map.insert(a.artifact_type.clone(), a.content.clone());
                }
                if !map.is_empty() {
                    if let Err(e) =
                        artifact_materializer::materialize_artifacts(worktree_path, &map)
                    {
                        tracing::warn!(task = %task_id, error = %e, "failed to materialize planning docs");
                    }
                }
            }
            Err(e) => {
                tracing::warn!(task = %task_id, error = %e, "failed to load planning artifacts");
            }
        }
    }

    async fn scrub_ephemeral_planning_docs_for_merge(
        &self,
        worktree_path: &std::path::Path,
    ) -> Result<(), String> {
        for relative_path in ephemeral_planning_doc_paths() {
            let relative = relative_path.to_string_lossy().to_string();
            let absolute = worktree_path.join(&relative_path);
            if !absolute.exists() {
                continue;
            }

            let tracked = swx_git::ops::git(
                worktree_path,
                &["ls-files", "--error-unmatch", "--", &relative],
            )
            .await
            .is_ok();

            if tracked {
                continue;
            }

            std::fs::remove_file(&absolute).map_err(|error| {
                format!(
                    "failed to remove ephemeral planning doc {} before dependency merge: {}",
                    absolute.display(),
                    error
                )
            })?;

            if let Some(parent) = absolute.parent() {
                let _ = std::fs::remove_dir(parent);
            }
        }

        Ok(())
    }

    async fn unstage_ephemeral_planning_docs(
        &self,
        worktree_path: &std::path::Path,
    ) -> Result<(), String> {
        let relative_paths = ephemeral_planning_doc_paths();
        let mut reset_args = vec![
            "reset".to_string(),
            "-q".to_string(),
            "HEAD".to_string(),
            "--".to_string(),
        ];
        for relative in &relative_paths {
            reset_args.push(relative.to_string_lossy().to_string());
        }
        let reset_args_ref: Vec<&str> = reset_args.iter().map(|arg| arg.as_str()).collect();

        swx_git::ops::git(worktree_path, &reset_args_ref)
            .await
            .map(|_| ())
            .or_else(|error| {
                let error_text = error.to_string();
                // If none of the ephemeral docs are staged, git reset exits non-zero.
                // Treat that as benign so normal commits can proceed.
                if error_text.contains("did not match any file(s) known to git")
                    || error_text.contains("ambiguous argument")
                {
                    Ok(())
                } else {
                    Err(format!(
                        "failed to unstage ephemeral planning docs before commit: {}",
                        error
                    ))
                }
            })
    }

    async fn auto_commit_task_outputs(&self, task_id: TaskId, task: &Task, wt: &std::path::Path) {
        let agent_name = task
            .agent
            .as_ref()
            .map(|a| a.to_string())
            .unwrap_or_else(|| "agent".into());
        let task_title = &task.description;
        let short_title: String = task_title.chars().take(50).collect();
        let commit_msg = format!("feat({}): {}", agent_name, short_title);

        match swx_git::ops::git(wt, &["add", "-A"]).await {
            Ok(_) => {
                if let Err(error) = self.unstage_ephemeral_planning_docs(wt).await {
                    warn!(task = %task_id, %error, "failed to unstage ephemeral planning docs");
                }

                if swx_git::ops::git(wt, &["diff", "--cached", "--quiet"])
                    .await
                    .is_err()
                {
                    let _ = swx_git::ops::git(wt, &["commit", "-m", &commit_msg]).await;
                    info!(task = %task_id, "auto-committed agent work in worktree");
                }
            }
            Err(e) => {
                warn!(task = %task_id, error = %e, "failed to git add in worktree");
            }
        }
    }

    /// Send a fire-and-forget SkillEvolveRequest to the SkillEvolver (if registered).
    async fn send_skill_evolve_request(&mut self, task: &Task) {
        if !self.agents.contains_key(&AgentId::SkillEvolver) {
            tracing::warn!("SkillEvolver not registered — skipping skill evolution request");
            return;
        }

        self.emit_state_change(
            task.id,
            Some(AgentId::SkillEvolver),
            "skill_evolve_triggered",
            Some(format!(
                "periodic trigger after {} tasks",
                self.evolution_config.evolution_interval
            )),
        )
        .await;
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SkillEvolver,
            MessageKind::SkillEvolveRequest,
            task.id,
            MessagePayload::SkillEvolveRequest {
                trigger: "periodic".into(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent_nonblocking(&msg);
    }

    /// Send a fire-and-forget ConsolidateRequest to the ConsolidationAgent (if registered).
    async fn send_consolidate_request(&mut self, task: &Task) {
        if !self.agents.contains_key(&AgentId::MemoryConsolidator) {
            tracing::warn!("MemoryConsolidator not registered — skipping consolidation request");
            return;
        }

        self.emit_state_change(
            task.id,
            Some(AgentId::MemoryConsolidator),
            "consolidation_triggered",
            Some(format!(
                "periodic trigger after {} tasks",
                self.evolution_config.consolidation_interval
            )),
        )
        .await;
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::MemoryConsolidator,
            MessageKind::ConsolidateRequest,
            task.id,
            MessagePayload::ConsolidateRequest {
                trigger: "periodic".into(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent_nonblocking(&msg);
    }

    /// Send a TreeSearchRequest to the SolutionTreeAgent.
    async fn send_tree_search_request(&mut self, task: &Task, trigger: &str) {
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::SolutionTree,
            MessageKind::TreeSearchRequest,
            task.id,
            MessagePayload::TreeSearchRequest {
                task_description: task.description.clone(),
                trigger: trigger.to_string(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent_nonblocking(&msg);
    }

    /// Handle TreeSearchComplete from the SolutionTreeAgent.
    async fn handle_tree_search_complete(&mut self, msg: &Message) {
        if let MessagePayload::TreeSearchComplete {
            winner_node_id,
            branches_explored,
            max_depth_reached,
            winner_score,
        } = &msg.payload
        {
            info!(
                task = %msg.task_ref,
                winner = ?winner_node_id,
                branches = branches_explored,
                depth = max_depth_reached,
                score = ?winner_score,
                "tree search complete"
            );

            if winner_node_id.is_some() {
                // Winner found — resume normal flow: send to review
                let mut task = match self.load_task(&msg.task_ref).await {
                    Some(t) => t,
                    None => return,
                };
                // Transition to InReview and send to Reviewer (same as post-Gate-3 flow)
                if let Err(e) = task.transition(TaskState::InReview) {
                    error!(task = %msg.task_ref, error = %e, "failed to transition winner to InReview");
                    return;
                }
                self.update_task_in_store(&task).await;

                if self.agents.contains_key(&AgentId::Reviewer) {
                    let review_msg = Message::new(
                        AgentId::Conductor,
                        AgentId::Reviewer,
                        MessageKind::ReviewRequest,
                        task.id,
                        MessagePayload::ReviewRequest {
                            description: task.description.clone(),
                            handoff_summary: format!(
                                "Tree search winner (score: {:?})",
                                winner_score
                            ),
                            acceptance_criteria: None,
                            changed_files: vec![],
                            review_mode: ReviewMode::SubtaskScoped,
                            worktree_path: self.worktree_paths.get(&task.id).cloned(),
                        },
                    );
                    self.route_to_agent_nonblocking(&review_msg);
                } else {
                    // No reviewer registered: skip review, go to Gate 5
                    self.advance_through_gate5(&mut task).await;
                }
            } else {
                // No winner — transition directly to ArbiterHold
                // (don't use escalate_to_arbiter_hold which would re-trigger tree search)
                let mut task = match self.load_task(&msg.task_ref).await {
                    Some(t) => t,
                    None => return,
                };
                let reason = "tree search exhausted without finding a solution".to_string();
                if let Err(e) = task.transition(TaskState::ArbiterHold {
                    reason: reason.clone(),
                }) {
                    error!(task = %msg.task_ref, error = %e, "failed to transition to ArbiterHold after tree search");
                    return;
                }
                self.update_task_in_store(&task).await;
            }
        }
    }

    /// Send a fire-and-forget ScaffoldEvolveRequest to the ScaffoldEvolver (if registered).
    async fn send_scaffold_evolve_request(&mut self, task: &Task) {
        if !self.agents.contains_key(&AgentId::ScaffoldEvolver) {
            tracing::warn!("ScaffoldEvolver not registered — skipping scaffold evolution request");
            return;
        }

        self.emit_state_change(
            task.id,
            Some(AgentId::ScaffoldEvolver),
            "scaffold_evolve_triggered",
            Some(format!(
                "periodic trigger after {} tasks",
                self.evolution_config.scaffold_evolution_interval
            )),
        )
        .await;
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::ScaffoldEvolver,
            MessageKind::ScaffoldEvolveRequest,
            task.id,
            MessagePayload::ScaffoldEvolveRequest {
                trigger: "periodic".into(),
                project_id: task.project.to_string(),
            },
        );
        let _ = self.event_tx.send(msg.clone());
        self.route_to_agent_nonblocking(&msg);
    }

    /// Send a fire-and-forget LibraryCurateRequest to the LibraryCurator (if registered).
    fn send_library_curate_request(&mut self, task: &Task) {
        if !self.agents.contains_key(&AgentId::LibraryCurator) {
            return;
        }

        let project_id = task.project.to_string();
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::LibraryCurator,
            MessageKind::LibraryCurateRequest,
            task.id,
            MessagePayload::LibraryCurateRequest {
                trigger: "periodic".into(),
                project_id,
            },
        );

        self.route_to_agent_nonblocking(&msg);
    }

    /// Handle evolution approval: load from store, apply changes, update status.
    async fn handle_evolution_approve(&mut self, msg: &Message) {
        let evolution_id = match &msg.payload {
            MessagePayload::EvolutionApprove { evolution_id } => evolution_id.clone(),
            _ => return,
        };

        let row = match self.store.get_evolution(&evolution_id).await {
            Ok(Some(r)) => r,
            Ok(None) => {
                warn!(evolution = %evolution_id, "evolution not found for approval");
                return;
            }
            Err(e) => {
                error!(evolution = %evolution_id, error = %e, "failed to load evolution");
                return;
            }
        };

        if row.status != "proposed" && row.status != "testing" {
            warn!(
                evolution = %evolution_id,
                status = %row.status,
                "cannot approve evolution in this status (must be 'proposed' or 'testing')"
            );
            return;
        }

        // Apply the evolution
        let result = self.apply_evolution_row(&row);

        let now = chrono::Utc::now().to_rfc3339();
        if result.success {
            let _ = self
                .store
                .update_evolution_status(&evolution_id, "applied", None, Some(&now))
                .await;
            info!(evolution = %evolution_id, "evolution approved and applied");

            // Start monitoring for auto-rollback
            self.evolution_monitor.insert(
                evolution_id.clone(),
                EvolutionMonitor {
                    kind: row.kind.clone(),
                    target: row.target.clone(),
                    tasks_since_applied: 0,
                    successes: 0,
                    failures: 0,
                },
            );
        } else {
            warn!(evolution = %evolution_id, message = %result.message, "evolution apply failed");
            let _ = self
                .store
                .update_evolution_status(&evolution_id, "rejected", None, None)
                .await;
        }
    }

    /// Handle evolution rejection: update status in store.
    async fn handle_evolution_reject(&self, msg: &Message) {
        let (evolution_id, reason) = match &msg.payload {
            MessagePayload::EvolutionReject {
                evolution_id,
                reason,
            } => (evolution_id.clone(), reason.clone()),
            _ => return,
        };

        let row = match self.store.get_evolution(&evolution_id).await {
            Ok(Some(r)) => r,
            Ok(None) => {
                warn!(evolution = %evolution_id, "evolution not found for rejection");
                return;
            }
            Err(e) => {
                error!(evolution = %evolution_id, error = %e, "failed to load evolution");
                return;
            }
        };

        if row.status != "proposed" && row.status != "testing" {
            warn!(
                evolution = %evolution_id,
                status = %row.status,
                "cannot reject evolution in this status"
            );
            return;
        }

        let _ = self
            .store
            .update_evolution_status(&evolution_id, "rejected", None, None)
            .await;
        info!(evolution = %evolution_id, reason = %reason, "evolution rejected");
    }

    /// Handle evolution rollback: revert file changes and update status.
    async fn handle_evolution_rollback(&mut self, msg: &Message) {
        let evolution_id = match &msg.payload {
            MessagePayload::EvolutionRollback { evolution_id } => evolution_id.clone(),
            _ => return,
        };

        let row = match self.store.get_evolution(&evolution_id).await {
            Ok(Some(r)) => r,
            Ok(None) => {
                warn!(evolution = %evolution_id, "evolution not found for rollback");
                return;
            }
            Err(e) => {
                error!(evolution = %evolution_id, error = %e, "failed to load evolution");
                return;
            }
        };

        if row.status != "applied" {
            warn!(
                evolution = %evolution_id,
                status = %row.status,
                "cannot rollback evolution in this status (must be 'applied')"
            );
            return;
        }

        let result = self.rollback_evolution_row(&row);
        if result.success {
            let _ = self
                .store
                .update_evolution_status(&evolution_id, "rolled_back", None, None)
                .await;
            info!(evolution = %evolution_id, "evolution rolled back");
            self.evolution_monitor.remove(&evolution_id);
        } else {
            warn!(evolution = %evolution_id, message = %result.message, "evolution rollback failed");
        }
    }

    /// Apply an evolution based on its kind.
    fn apply_evolution_row(
        &self,
        row: &swx_store::evolutions::EvolutionRow,
    ) -> swx_core::evolution_applicator::ApplyResult {
        use swx_core::evolution_applicator;

        match row.kind.as_str() {
            "skill_edit" => {
                if let Some(ref root) = self.skills_root {
                    // The diff field stores the original body for rollback.
                    // For approval, we re-read the proposed content from the LLM response.
                    // Since the diff was the original content, and the skill was already
                    // modified by auto-apply, for arbiter-approval evolutions the diff
                    // IS the proposed new content to apply.
                    evolution_applicator::apply_skill_evolution(root, &row.target, &row.diff)
                } else {
                    evolution_applicator::ApplyResult {
                        success: false,
                        message: "skills_root not configured".to_string(),
                        backup_path: None,
                    }
                }
            }
            "prompt_edit" | "tool_add" | "workflow_change" => {
                if let Some(ref root) = self.scaffolds_root {
                    evolution_applicator::apply_scaffold_evolution(
                        root,
                        &row.target,
                        "replace",
                        &row.diff,
                    )
                } else {
                    evolution_applicator::ApplyResult {
                        success: false,
                        message: "scaffolds_root not configured".to_string(),
                        backup_path: None,
                    }
                }
            }
            "spec_change" => {
                // Spec changes always require arbiter approval; apply as scaffold
                if let Some(ref root) = self.scaffolds_root {
                    evolution_applicator::apply_scaffold_evolution(
                        root,
                        &row.target,
                        "replace",
                        &row.diff,
                    )
                } else {
                    evolution_applicator::ApplyResult {
                        success: false,
                        message: "scaffolds_root not configured".to_string(),
                        backup_path: None,
                    }
                }
            }
            other => evolution_applicator::ApplyResult {
                success: false,
                message: format!("unknown evolution kind: {other}"),
                backup_path: None,
            },
        }
    }

    /// Rollback an evolution based on its kind.
    fn rollback_evolution_row(
        &self,
        row: &swx_store::evolutions::EvolutionRow,
    ) -> swx_core::evolution_applicator::ApplyResult {
        use swx_core::evolution_applicator;

        match row.kind.as_str() {
            "skill_edit" => {
                if let Some(ref root) = self.skills_root {
                    evolution_applicator::rollback_skill_evolution(root, &row.target)
                } else {
                    evolution_applicator::ApplyResult {
                        success: false,
                        message: "skills_root not configured".to_string(),
                        backup_path: None,
                    }
                }
            }
            "prompt_edit" | "tool_add" | "workflow_change" | "spec_change" => {
                if let Some(ref root) = self.scaffolds_root {
                    evolution_applicator::rollback_scaffold_evolution(root, &row.target)
                } else {
                    evolution_applicator::ApplyResult {
                        success: false,
                        message: "scaffolds_root not configured".to_string(),
                        backup_path: None,
                    }
                }
            }
            other => evolution_applicator::ApplyResult {
                success: false,
                message: format!("unknown evolution kind for rollback: {other}"),
                backup_path: None,
            },
        }
    }

    /// Monitor evolution health after task completion. Called from post_merge_actions.
    /// Checks if any applied evolutions have degraded success rate beyond threshold.
    async fn monitor_evolutions(&mut self, success: bool) {
        let threshold = self.evolution_config.rollback_threshold;
        let mut to_rollback = Vec::new();

        for (evo_id, monitor) in self.evolution_monitor.iter_mut() {
            monitor.tasks_since_applied += 1;
            if success {
                monitor.successes += 1;
            } else {
                monitor.failures += 1;
            }

            // Need at least 5 tasks for meaningful statistics
            let total = monitor.successes + monitor.failures;
            if total >= 5 {
                let failure_rate = monitor.failures as f64 / total as f64;
                if failure_rate > threshold {
                    warn!(
                        evolution = %evo_id,
                        failure_rate = failure_rate,
                        threshold = threshold,
                        "evolution auto-rollback triggered"
                    );
                    to_rollback.push(evo_id.clone());
                }
            }
        }

        for evo_id in to_rollback {
            if let Ok(Some(row)) = self.store.get_evolution(&evo_id).await {
                if row.status == "applied" {
                    let result = self.rollback_evolution_row(&row);
                    if result.success {
                        let _ = self
                            .store
                            .update_evolution_status(&evo_id, "rolled_back", None, None)
                            .await;
                        info!(evolution = %evo_id, "auto-rollback applied due to degraded success rate");
                    }
                }
            }
            self.evolution_monitor.remove(&evo_id);
        }
    }
}

/// Pick a pool instance: prefer idle, fall back to round-robin.
fn pick_pool_instance(
    rr: &mut HashMap<AgentId, usize>,
    agent: AgentId,
    handles: &[ActorHandle],
) -> usize {
    if let Some(idx) = handles
        .iter()
        .position(|h| *h.state_rx.borrow() == swx_core::agent::AgentState::Idle)
    {
        return idx;
    }
    let counter = rr.entry(agent).or_insert(0);
    let idx = *counter % handles.len();
    *counter = idx + 1;
    idx
}

fn truncate_output(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...[truncated]", s.chars().take(max).collect::<String>())
    }
}

#[cfg(test)]
mod tests {
    type CapturedReviewCall = StdArc<
        StdMutex<
            Option<(
                String,
                Option<String>,
                Vec<String>,
                ReviewMode,
                Option<PathBuf>,
            )>,
        >,
    >;
    use super::*;
    use crate::assurance_policy::{docs_review_relevant, perf_review_relevant};
    use crate::mailbox;
    use serde_json::json;
    use std::sync::{Arc as StdArc, Mutex as StdMutex};
    use std::time::Duration;
    use swx_core::agent::AgentState;
    use swx_core::artifact::{Artifact, ArtifactAction, CodeLocation, Sha256};
    use swx_core::config::ConductorConfig;
    use swx_core::id::ProjectId;
    use swx_core::message::{Feedback, Handoff, Severity};
    use swx_llm::mock::{MockProvider, MockResponse};

    fn test_store() -> SharedStore {
        swx_store::StoreProxy::new_in_memory().unwrap()
    }

    fn mock_gateway() -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock =
            Arc::new(MockProvider::new(vec![MockResponse::text("backend")]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn test_spec_manifest() -> serde_json::Value {
        json!({
            "schema_version": 1,
            "entities": [
                {
                    "name": "SpecContract",
                    "fields": [
                        { "name": "value", "required": true, "type": "string" }
                    ]
                }
            ]
        })
    }

    struct StubAgent {
        id: AgentId,
    }

    #[test]
    fn merge_task_outputs_preserves_prior_artifacts_across_amends() {
        let mut existing = vec![
            Artifact {
                path: std::path::PathBuf::from("src/main.ts"),
                action: ArtifactAction::Created,
                checksum: Sha256("111".into()),
                description: "initial".into(),
            },
            Artifact {
                path: std::path::PathBuf::from("index.html"),
                action: ArtifactAction::Created,
                checksum: Sha256("222".into()),
                description: "initial".into(),
            },
        ];

        let updates = vec![
            Artifact {
                path: std::path::PathBuf::from("tests/main-entry.test.ts"),
                action: ArtifactAction::Created,
                checksum: Sha256("333".into()),
                description: "amend".into(),
            },
            Artifact {
                path: std::path::PathBuf::from("src/main.ts"),
                action: ArtifactAction::Modified,
                checksum: Sha256("444".into()),
                description: "amend".into(),
            },
        ];

        merge_task_outputs(&mut existing, &updates);

        assert_eq!(existing.len(), 3);
        assert!(existing
            .iter()
            .any(|a| a.path == std::path::Path::new("index.html")));
        assert!(existing
            .iter()
            .any(|a| a.path == std::path::Path::new("tests/main-entry.test.ts")));
        let main = existing
            .iter()
            .find(|a| a.path == std::path::Path::new("src/main.ts"))
            .unwrap();
        assert!(matches!(main.action, ArtifactAction::Modified));
        assert_eq!(main.checksum.0, "444");
    }

    #[test]
    fn dedup_preserve_order_removes_repeated_skill_ids() {
        let values = vec![
            "spec-writing-best-practices".to_string(),
            "spec-writing-best-practices".to_string(),
            "external-api-knowledge".to_string(),
            "spec-writing-best-practices".to_string(),
        ];

        assert_eq!(
            dedup_preserve_order(&values),
            vec![
                "spec-writing-best-practices".to_string(),
                "external-api-knowledge".to_string(),
            ]
        );
    }

    #[async_trait::async_trait]
    impl crate::actor::Actor for StubAgent {
        fn id(&self) -> AgentId {
            self.id.clone()
        }
        async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
            Ok(vec![Message::new(
                self.id.clone(),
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

    #[tokio::test]
    async fn conductor_creates_task_and_routes() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel(16);

        let mut conductor = Conductor::new(
            inbox_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let agent_handle = mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Backend,
            }),
            outbox_tx,
        );
        conductor.register_agent(agent_handle);

        // Insert task into store
        let mut task = Task::new("test".into(), "do it".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        task.agent = Some(AgentId::Backend);
        {
            store.insert_task(&task).await.unwrap();
        }

        // Verify task is in store
        let loaded = conductor.get_task(&task.id).await;
        assert!(loaded.is_some());
        assert!(matches!(loaded.unwrap().state, TaskState::Assigned));
    }

    #[tokio::test]
    async fn planning_handoff_records_unique_skill_invocations_and_tokens() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_inbox_tx, inbox_rx) = mpsc::channel(16);
        let (event_tx, _event_rx) = broadcast::channel(16);
        let mut conductor = Conductor::new(
            inbox_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("plan".into(), "write a spec".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Spec);
        store.insert_task(&task).await.unwrap();

        conductor.planning_state.insert(
            task.id,
            PlanningContext {
                original_description: "write a spec".into(),
                worktree_path: None,
                gate1_attempts: 0,
                gate2_attempts: 0,
                spec_manifest_attempts: 0,
                architecture_manifest_attempts: 0,
                planning_consistency_attempts: 0,
                planner_retry_attempts: 0,
            },
        );

        let msg = Message::new(
            AgentId::Spec,
            AgentId::Conductor,
            MessageKind::Handoff,
            task.id,
            MessagePayload::Handoff(Handoff {
                summary: "## Acceptance Criteria\n1. done\n\n## Edge Cases\n- none\n\n## Non-Functional Requirements\n- fast\n\n## Scope\n- only this".into(),
                artifacts: vec![Artifact {
                    path: std::path::PathBuf::from(".swx/runtime-docs/spec.md"),
                    action: ArtifactAction::Created,
                    checksum: Sha256("spec".into()),
                    description: "planning deliverable written by @spec".into(),
                }],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                planning_manifest: Some(test_spec_manifest()),
                verification_report: None,
                tokens_used: 1234,
                tools_used: vec![
                    "activate_skill".into(),
                    "submit_deliverable".into(),
                    "activate_skill".into(),
                ],
                skills_invoked: vec![
                    "spec-writing-best-practices".into(),
                    "spec-writing-best-practices".into(),
                    "external-api-knowledge".into(),
                ],
            }),
        );

        conductor.handle_handoff(&msg).await;
        tokio::time::sleep(Duration::from_millis(50)).await;

        let updated = store.get_task(&task.id).await.unwrap();
        assert_eq!(updated.tokens_used, 1234);
        assert!(updated
            .outputs
            .iter()
            .any(|artifact| artifact.path == std::path::Path::new(".swx/runtime-docs/spec.md")));

        let task_skills = conductor.task_skills_invoked.get(&task.id).unwrap();
        assert_eq!(
            task_skills,
            &vec![
                "spec-writing-best-practices".to_string(),
                "external-api-knowledge".to_string()
            ]
        );

        let task_tools = conductor.task_tools_used.get(&task.id).unwrap();
        assert_eq!(
            task_tools,
            &vec![
                "activate_skill".to_string(),
                "submit_deliverable".to_string()
            ]
        );

        let stats = store.get_skill_stats().await.unwrap();
        let mut by_id = std::collections::HashMap::new();
        for (id, count, success, _) in stats {
            by_id.insert(id, (count, success));
        }
        assert_eq!(by_id.get("spec-writing-best-practices"), Some(&(1, 1)));
        assert_eq!(by_id.get("external-api-knowledge"), Some(&(1, 1)));
    }

    /// Helper: create a conductor with channels, returning (conductor, conductor_tx, outbox_rx, store)
    async fn setup_conductor_with_agents(
        config: ConductorConfig,
    ) -> (
        tokio::task::JoinHandle<()>,
        mpsc::Sender<Message>,
        broadcast::Receiver<Message>,
        SharedStore,
    ) {
        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel(64);
        let (event_tx, event_rx) = broadcast::channel(64);
        let (outbox_tx, mut outbox_rx) = mpsc::channel(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway.clone(),
            config,
        );

        // Register stub execution agent
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Backend,
            }),
            outbox_tx.clone(),
        ));

        // Register stub reviewer that approves
        struct ApproveReviewer;
        #[async_trait::async_trait]
        impl crate::actor::Actor for ApproveReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reviewer,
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
        conductor.register_agent(mailbox::spawn(Box::new(ApproveReviewer), outbox_tx.clone()));

        // Register stub reflection agent
        struct StubReflection;
        #[async_trait::async_trait]
        impl crate::actor::Actor for StubReflection {
            fn id(&self) -> AgentId {
                AgentId::Reflection
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reflection,
                    AgentId::Conductor,
                    MessageKind::ReflectionComplete,
                    msg.task_ref,
                    MessagePayload::ReflectionComplete {
                        episode_id: "test-episode".into(),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(Box::new(StubReflection), outbox_tx.clone()));

        // Register stub resolver
        struct AmendResolver;
        #[async_trait::async_trait]
        impl crate::actor::Actor for AmendResolver {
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
                        state: "amend".into(),
                        detail: Some("fix the issues".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(Box::new(AmendResolver), outbox_tx.clone()));

        // Forward outbox -> conductor
        let conductor_tx_clone = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = conductor_tx_clone.send(msg).await;
            }
        });

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        (conductor_handle, conductor_tx, event_rx, store)
    }

    /// Helper: insert a task in InProgress state with worktree
    async fn insert_in_progress_task(store: &SharedStore) -> Task {
        let mut task = Task::new("test".into(), "do stuff".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        {
            store.insert_task(&task).await.unwrap();
        }
        task
    }

    #[tokio::test]
    async fn review_approved_advances_to_merged() {
        use std::fs;
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Create temp worktree for gate checks
        let worktree_dir = tempfile::tempdir().unwrap();
        let swx_dir = worktree_dir.path().join(".swx");
        fs::create_dir_all(&swx_dir).unwrap();
        fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"echo ok\"]\n",
        )
        .unwrap();

        // We can't call set_worktree_path after spawning conductor, so worktree will default to "."
        // Gate 3 will pass because artifacts exist and verification is skipped (no .swx in ".")

        // Send a Handoff directly (simulating agent completing work)
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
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
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll store for Closed state (Gate 6 skips when no worktree → Merged → Verified → Closed)
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_terminal = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                if matches!(
                    t.state,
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
            "expected task to reach Merged/Verified/Closed after review approval"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn review_feedback_triggers_amend_cycle() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Simulate: task is in InReview (after Gate 3 passed)
        {
            let mut t = store.get_task(&task_id).await.unwrap();
            let _ = t.transition(TaskState::InReview);
            store.update_task(&t).await.unwrap();
        }

        // Send Feedback from Reviewer -> Conductor will forward to Resolver
        // Resolver stub sends "amend" -> Conductor should transition InReview -> Amending -> InProgress
        let feedback_msg = Message::new(
            AgentId::Reviewer,
            AgentId::Conductor,
            MessageKind::Feedback,
            task_id,
            MessagePayload::Feedback(swx_core::message::Feedback {
                severity: swx_core::message::Severity::Major,
                location: swx_core::artifact::CodeLocation {
                    file: "unknown".into(),
                    line: None,
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "Missing error handling".into(),
                evidence: "summary".into(),
                recommendation: "fix it".into(),
            }),
        );
        conductor_tx.send(feedback_msg).await.unwrap();

        // Poll store: the amend cycle moves the task through InProgress -> InReview -> Merged
        // (BackendStub immediately responds, ApproveReviewer immediately approves, gates pass).
        // We accept Merged as proof the amend cycle ran successfully — starting from InReview,
        // the only path to Merged is via the amend cycle in this test configuration.
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut amend_cycle_ran = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                // Task must have advanced past InReview via the amend cycle
                if !matches!(t.state, TaskState::InReview | TaskState::InProgress) {
                    amend_cycle_ran = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            amend_cycle_ran,
            "expected task to advance past InReview after amend (amend cycle ran)"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn amend_limit_escalates_to_arbiter_hold() {
        use std::time::Duration;

        // Set max_amend_attempts = 0 so the very first amend attempt immediately escalates.
        // current_attempt (0) >= max (0) => true => ArbiterHold.
        let config = ConductorConfig {
            max_amend_attempts: 0,
            ..Default::default()
        };
        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(config).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Put task in InReview state
        {
            let mut t = store.get_task(&task_id).await.unwrap();
            let _ = t.transition(TaskState::InReview);
            store.update_task(&t).await.unwrap();
        }

        // Send amend Status from Resolver — should immediately escalate (0 >= 0)
        let amend_msg = Message::new(
            AgentId::Resolver,
            AgentId::Conductor,
            MessageKind::Status,
            task_id,
            MessagePayload::Status {
                state: "amend".into(),
                detail: Some("fix it".into()),
            },
        );
        conductor_tx.send(amend_msg).await.unwrap();

        // Poll for ArbiterHold
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_hold = false;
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
            "expected task to reach ArbiterHold after exceeding amend limit"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn dirty_target_merge_conflict_escalates_instead_of_reentering_amend() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("merge".into(), "merge proof".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let conflict = Message::new(
            AgentId::Merger,
            AgentId::Conductor,
            MessageKind::Status,
            task.id,
            MessagePayload::Status {
                state: "merge_conflict".into(),
                detail: Some(
                    "conflict merging task into main: git command failed: error: Your local changes to the following files would be overwritten by merge:\n\tsrc/live_provider_proof.ts\nPlease commit your changes or stash them before you merge.".into(),
                ),
            },
        );

        conductor.handle_merge_failed(&conflict).await;

        let loaded = store.get_task(&task.id).await.unwrap();
        match loaded.state {
            TaskState::ArbiterHold { reason } => {
                assert!(reason.contains("dirty target worktree"));
            }
            other => panic!("expected ArbiterHold, got {other:?}"),
        }
        assert_eq!(loaded.amend_count, 0);
    }

    #[tokio::test]
    async fn conductor_sends_reflection_on_merged() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, mut event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send handoff (Gate3 passes, reviewer approves, task goes to Merged)
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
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
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Check event bus for ReflectionRequest
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut found_reflection = false;
        while std::time::Instant::now() < deadline {
            match tokio::time::timeout(Duration::from_millis(100), event_rx.recv()).await {
                Ok(Ok(msg)) if matches!(msg.kind, MessageKind::ReflectionRequest) => {
                    found_reflection = true;
                    // Verify payload fields
                    if let MessagePayload::ReflectionRequest {
                        outcome, is_retry, ..
                    } = &msg.payload
                    {
                        assert_eq!(outcome, "pass");
                        assert!(!is_retry);
                    }
                    break;
                }
                Ok(Ok(_)) => continue, // other messages
                _ => continue,
            }
        }

        assert!(
            found_reflection,
            "expected ReflectionRequest on event bus after task merged"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn gate5_routes_to_merger() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel(64);
        let (event_tx, _event_rx) = broadcast::channel(64);
        let (outbox_tx, mut outbox_rx) = mpsc::channel(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig {
                max_amend_attempts: 3,
                ..ConductorConfig::default()
            },
        );

        // Register stub execution agent
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Backend,
            }),
            outbox_tx.clone(),
        ));

        // Register stub reviewer that approves
        struct ApproveReviewer2;
        #[async_trait::async_trait]
        impl crate::actor::Actor for ApproveReviewer2 {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reviewer,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: "review_approved".into(),
                        detail: Some("ok".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(
            Box::new(ApproveReviewer2),
            outbox_tx.clone(),
        ));

        // Register stub reflection
        struct StubReflection2;
        #[async_trait::async_trait]
        impl crate::actor::Actor for StubReflection2 {
            fn id(&self) -> AgentId {
                AgentId::Reflection
            }
            async fn handle(&mut self, _msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(Box::new(StubReflection2), outbox_tx.clone()));

        // Register stub resolver
        struct DeferResolver2;
        #[async_trait::async_trait]
        impl crate::actor::Actor for DeferResolver2 {
            fn id(&self) -> AgentId {
                AgentId::Resolver
            }
            async fn handle(&mut self, _msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(Box::new(DeferResolver2), outbox_tx.clone()));

        // Register stub merger that responds with merge_complete
        struct StubMerger;
        #[async_trait::async_trait]
        impl crate::actor::Actor for StubMerger {
            fn id(&self) -> AgentId {
                AgentId::Merger
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                // Verify we received a MergeRequest
                assert!(matches!(msg.kind, MessageKind::MergeRequest));
                Ok(vec![Message::new(
                    AgentId::Merger,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: "merge_complete".into(),
                        detail: Some("abc123".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }
        conductor.register_agent(mailbox::spawn(Box::new(StubMerger), outbox_tx.clone()));

        // Forward outbox -> conductor
        let conductor_tx_clone = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = conductor_tx_clone.send(msg).await;
            }
        });

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        // Insert task in InProgress
        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send Handoff to trigger Gate 3 → assurance → Gate 5 → MergeRequest → merge_complete → Merged
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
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
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll store for terminal state (Gate 6 → Verified → Closed)
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_terminal = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                if matches!(
                    t.state,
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
            "expected task to reach Merged/Verified/Closed via @merger after Gate 5"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn gate5_without_merger_falls_back() {
        use std::time::Duration;

        // Uses setup_conductor_with_agents which does NOT register a merger
        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send Handoff to trigger Gate 3 → assurance → Gate 5 → direct Merged (no merger)
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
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
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll store for terminal state (Gate 6 → Verified → Closed via direct transition)
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_terminal = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                if matches!(
                    t.state,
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
            "expected task to reach Merged/Verified/Closed via direct transition (no @merger)"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn routable_agents_includes_specialist_pool() {
        // Build a conductor with both Execution and Specialist agents registered
        let store = test_store();
        let gateway = mock_gateway();
        let config = ConductorConfig::default();
        let (_tx, rx) = tokio::sync::mpsc::channel::<Message>(1);
        let (event_tx, _) = tokio::sync::broadcast::channel::<Message>(1);
        let (outbox_tx, _outbox_rx) = tokio::sync::mpsc::channel::<Message>(1);

        let mut conductor = Conductor::new(rx, event_tx, store, gateway, config);

        // Register one Execution agent and one Specialist agent
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Backend,
            }),
            outbox_tx.clone(),
        ));
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Refactor,
            }),
            outbox_tx.clone(),
        ));

        let routable = conductor.routable_agents();
        assert!(
            routable.contains(&AgentId::Backend),
            "Execution agent should be routable"
        );
        assert!(
            routable.contains(&AgentId::Refactor),
            "Specialist agent should be routable"
        );
        assert_eq!(routable.len(), 2);
    }

    #[tokio::test]
    async fn evolution_approve_applies_scaffold_and_updates_store() {
        use swx_store::evolutions::EvolutionRow;

        let store = test_store();
        let gateway = mock_gateway();

        // Create a temp scaffolds directory
        let scaffolds_dir = tempfile::tempdir().unwrap();

        // Insert a proposed evolution into the store
        {
            store
                .insert_evolution(&EvolutionRow {
                    id: "evo-test-1".into(),
                    kind: "prompt_edit".into(),
                    target: "prompts/system.md".into(),
                    diff: "New prompt content".into(),
                    reason: "improve accuracy".into(),
                    source_episodes: "[]".into(),
                    safety_tier: "arbiter_approval".into(),
                    status: "proposed".into(),
                    pre_score: 0.5,
                    post_score: None,
                    created_at: "2026-03-11T00:00:00Z".into(),
                    applied_at: None,
                    project_id: None,
                    project_specific: false,
                })
                .await
                .unwrap();
        }

        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );
        conductor.set_scaffolds_root(scaffolds_dir.path().to_path_buf());

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        // Send EvolutionApprove message
        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::EvolutionApprove,
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionApprove {
                evolution_id: "evo-test-1".into(),
            },
        );
        conductor_tx.send(msg).await.unwrap();

        // Give conductor time to process
        tokio::time::sleep(Duration::from_millis(100)).await;

        // Verify the evolution status was updated to "applied"
        let row = store.get_evolution("evo-test-1").await.unwrap().unwrap();
        assert_eq!(
            row.status, "applied",
            "evolution should be marked as applied"
        );
        assert!(row.applied_at.is_some(), "applied_at should be set");

        // Verify the scaffold file was created
        let content =
            std::fs::read_to_string(scaffolds_dir.path().join("prompts/system.md")).unwrap();
        assert_eq!(content, "New prompt content");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn evolution_reject_updates_store() {
        use swx_store::evolutions::EvolutionRow;

        let store = test_store();
        let gateway = mock_gateway();

        {
            store
                .insert_evolution(&EvolutionRow {
                    id: "evo-test-2".into(),
                    kind: "spec_change".into(),
                    target: "spec.md".into(),
                    diff: "new spec".into(),
                    reason: "add new gate".into(),
                    source_episodes: "[]".into(),
                    safety_tier: "arbiter_approval".into(),
                    status: "proposed".into(),
                    pre_score: 0.5,
                    post_score: None,
                    created_at: "2026-03-11T00:00:00Z".into(),
                    applied_at: None,
                    project_id: None,
                    project_specific: false,
                })
                .await
                .unwrap();
        }

        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::EvolutionReject,
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionReject {
                evolution_id: "evo-test-2".into(),
                reason: "not needed".into(),
            },
        );
        conductor_tx.send(msg).await.unwrap();

        tokio::time::sleep(Duration::from_millis(100)).await;

        let row = store.get_evolution("evo-test-2").await.unwrap().unwrap();
        assert_eq!(row.status, "rejected", "evolution should be rejected");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn evolution_rollback_restores_backup() {
        use swx_store::evolutions::EvolutionRow;

        let store = test_store();
        let gateway = mock_gateway();

        let scaffolds_dir = tempfile::tempdir().unwrap();
        // Create an "applied" evolution with backup
        let target_path = scaffolds_dir.path().join("workflow.toml");
        let backup_path = scaffolds_dir.path().join("workflow.bak");
        std::fs::write(&target_path, "modified content").unwrap();
        std::fs::write(&backup_path, "original content").unwrap();

        {
            store
                .insert_evolution(&EvolutionRow {
                    id: "evo-test-3".into(),
                    kind: "workflow_change".into(),
                    target: "workflow.toml".into(),
                    diff: "modified content".into(),
                    reason: "optimize routing".into(),
                    source_episodes: "[]".into(),
                    safety_tier: "propose_test".into(),
                    status: "applied".into(),
                    pre_score: 0.5,
                    post_score: None,
                    created_at: "2026-03-11T00:00:00Z".into(),
                    applied_at: Some("2026-03-11T01:00:00Z".into()),
                    project_id: None,
                    project_specific: false,
                })
                .await
                .unwrap();
        }

        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(64);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(64);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );
        conductor.set_scaffolds_root(scaffolds_dir.path().to_path_buf());

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::EvolutionRollback,
            swx_core::id::TaskId::new(),
            MessagePayload::EvolutionRollback {
                evolution_id: "evo-test-3".into(),
            },
        );
        conductor_tx.send(msg).await.unwrap();

        tokio::time::sleep(Duration::from_millis(100)).await;

        // Verify status updated
        let row = store.get_evolution("evo-test-3").await.unwrap().unwrap();
        assert_eq!(row.status, "rolled_back", "evolution should be rolled back");

        // Verify file restored
        let content = std::fs::read_to_string(&target_path).unwrap();
        assert_eq!(
            content, "original content",
            "file should be restored from backup"
        );
        assert!(!backup_path.exists(), "backup file should be removed");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn evolution_monitor_tracks_success_failure() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _) = broadcast::channel::<Message>(1);

        let mut conductor =
            Conductor::new(rx, event_tx, store, gateway, ConductorConfig::default());

        // Simulate an applied evolution being monitored
        conductor.evolution_monitor.insert(
            "evo-mon-1".into(),
            EvolutionMonitor {
                kind: "prompt_edit".into(),
                target: "prompts/system.md".into(),
                tasks_since_applied: 0,
                successes: 0,
                failures: 0,
            },
        );

        // Record 3 successes
        for _ in 0..3 {
            conductor.monitor_evolutions(true).await;
        }

        let mon = conductor.evolution_monitor.get("evo-mon-1").unwrap();
        assert_eq!(mon.successes, 3);
        assert_eq!(mon.failures, 0);
        assert_eq!(mon.tasks_since_applied, 3);

        // Record 2 failures (not enough for rollback yet, total=5 but ratio=0.4 > 0.1)
        for _ in 0..2 {
            conductor.monitor_evolutions(false).await;
        }

        // With default threshold 0.1, 2/5 = 0.4 failure rate should trigger rollback
        // But rollback requires store lookup, so without a matching store entry it just removes from monitor
        // The key test is that the monitor was removed due to threshold breach
        assert!(
            !conductor.evolution_monitor.contains_key("evo-mon-1"),
            "evolution should be removed from monitor after threshold breach"
        );
    }

    #[tokio::test]
    async fn budget_exhaustion_transitions_to_budget_exhausted() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send a handoff with budget-exhaustion summary and NO artifacts.
        // Gate 3 will fail (no artifacts), and the budget-exhaustion bail
        // should transition directly to BudgetExhausted without entering the amend cycle.
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: "Agent stopped: task token budget exhausted (500000/500000)".into(),
                artifacts: vec![],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                planning_manifest: None,
                verification_report: None,
                tokens_used: 500_000,
                tools_used: vec![],
                skills_invoked: vec![],
            }),
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // Poll for BudgetExhausted — should reach it WITHOUT passing through Amending
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut reached_budget_exhausted = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                if matches!(t.state, TaskState::BudgetExhausted { .. }) {
                    reached_budget_exhausted = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            reached_budget_exhausted,
            "expected budget-exhausted task to reach BudgetExhausted state immediately"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn resume_budget_exhausted_task_replays_checkpoint_context() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        struct BudgetResumeBackend;

        #[async_trait::async_trait]
        impl crate::actor::Actor for BudgetResumeBackend {
            fn id(&self) -> AgentId {
                AgentId::Backend
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let summary = match msg.payload {
                    MessagePayload::TaskAssign { description, .. }
                        if description.contains("Resume from the saved checkpoint below")
                            && description.contains("checkpoint reached parser refactor")
                            && description.contains("type mismatch at src/lib.rs:10") =>
                    {
                        "budget resume replayed"
                    }
                    _ => "missing budget resume context",
                };

                Ok(vec![Message::new(
                    AgentId::Backend,
                    AgentId::Conductor,
                    MessageKind::Handoff,
                    msg.task_ref,
                    MessagePayload::Handoff(Handoff {
                        summary: summary.into(),
                        artifacts: if summary == "budget resume replayed" {
                            vec![Artifact {
                                path: "budget-resume-delete.tmp".into(),
                                action: ArtifactAction::Deleted,
                                checksum: Sha256("resume".into()),
                                description: "resumed".into(),
                            }]
                        } else {
                            vec![]
                        },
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

        conductor.register_agent(mailbox::spawn(
            Box::new(BudgetResumeBackend),
            outbox_tx.clone(),
        ));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut task = Task::new("budget resume".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::BudgetExhausted {
            reason: "token budget exhausted, checkpoint saved".into(),
        });
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let gate3 = swx_core::GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            swx_core::GateStatus::Failed,
            "type mismatch at src/lib.rs:10".into(),
        );
        store.insert_gate_result(&gate3).await.unwrap();

        store
            .insert_message(&Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                task.id,
                MessagePayload::Handoff(Handoff {
                    summary: "checkpoint reached parser refactor".into(),
                    artifacts: vec![],
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            ))
            .await
            .unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        conductor_tx
            .send(Message::new(
                AgentId::Conductor,
                AgentId::Conductor,
                MessageKind::ArbiterCommand,
                task.id,
                MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Resume),
            ))
            .await
            .unwrap();

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected resumed budget-exhausted task to preserve checkpoint context"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn failed_child_prevents_parent_completion_and_triggers_replan() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        let _ = child.transition(TaskState::Assigned);
        let _ = child.transition(TaskState::InProgress);
        let _ = child.transition(TaskState::ArbiterHold {
            reason: "needs human review".into(),
        });
        store.insert_task(&child).await.unwrap();

        conductor.try_complete_parent(parent.id).await;

        let loaded_parent = store.get_task(&parent.id).await.unwrap();
        assert!(
            matches!(loaded_parent.state, TaskState::InProgress),
            "expected parent to replan instead of escalating, got {:?}",
            loaded_parent.state
        );
        assert_eq!(loaded_parent.replan_count, 1);
    }

    #[tokio::test]
    async fn post_merge_verify_request_uses_configured_merge_target() {
        use std::time::Duration;

        struct CaptureResolver {
            seen_tx: mpsc::Sender<Message>,
        }

        #[async_trait::async_trait]
        impl crate::actor::Actor for CaptureResolver {
            fn id(&self) -> AgentId {
                AgentId::Resolver
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                self.seen_tx.send(msg).await.unwrap();
                Ok(vec![])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(8);
        let config = ConductorConfig {
            merge_target: "release/2026.03".into(),
            ..ConductorConfig::default()
        };

        let mut conductor = Conductor::new(rx, event_tx, store.clone(), gateway, config.clone());
        let (seen_tx, mut seen_rx) = mpsc::channel::<Message>(1);
        conductor.register_agent(mailbox::spawn(
            Box::new(CaptureResolver { seen_tx }),
            outbox_tx,
        ));

        let mut task = Task::new("merged".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);
        store.insert_task(&task).await.unwrap();

        let g5 = swx_core::GateResult::new(
            swx_core::GateId::Gate5MergeReady,
            task.id,
            swx_core::GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        let worktree_dir = tempfile::tempdir().unwrap();
        conductor
            .worktree_paths
            .insert(task.id, worktree_dir.path().to_path_buf());

        conductor.post_merge_actions(&task, None).await;

        let msg = tokio::time::timeout(Duration::from_secs(1), seen_rx.recv())
            .await
            .expect("resolver should receive post-merge request")
            .expect("resolver channel should stay open");
        match msg.payload {
            MessagePayload::PostMergeVerifyRequest { branch, .. } => {
                assert_eq!(branch, config.merge_target);
            }
            other => panic!("expected PostMergeVerifyRequest, got {:?}", other),
        }
    }

    #[tokio::test]
    async fn partial_branch_consolidation_failure_escalates_parent() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let repo_dir = tempfile::tempdir().unwrap();
        let repo = repo_dir.path();
        swx_git::ops::git(repo, &["init", "-b", "master"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["config", "user.email", "test@example.com"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["config", "user.name", "Test User"])
            .await
            .unwrap();
        std::fs::write(repo.join("shared.txt"), "base\n").unwrap();
        swx_git::ops::git(repo, &["add", "shared.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        let parent_branch = format!("task/{}", parent.id);
        parent.branch = Some(parent_branch.clone());
        parent.project_path = Some(repo.to_path_buf());
        store.insert_task(&parent).await.unwrap();

        swx_git::ops::git(repo, &["checkout", "-b", &parent_branch])
            .await
            .unwrap();

        let child_one_branch = format!("task/{}-one", parent.id);
        swx_git::ops::git(repo, &["checkout", "-b", &child_one_branch])
            .await
            .unwrap();
        std::fs::write(repo.join("shared.txt"), "child one\n").unwrap();
        swx_git::ops::git(repo, &["add", "shared.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "child one"])
            .await
            .unwrap();

        swx_git::ops::git(repo, &["checkout", &parent_branch])
            .await
            .unwrap();
        let child_two_branch = format!("task/{}-two", parent.id);
        swx_git::ops::git(repo, &["checkout", "-b", &child_two_branch])
            .await
            .unwrap();
        std::fs::write(repo.join("shared.txt"), "child two\n").unwrap();
        swx_git::ops::git(repo, &["add", "shared.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "child two"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["checkout", &parent_branch])
            .await
            .unwrap();

        let mut child_one = Task::new("child-one".into(), "desc".into(), parent.project);
        child_one.parent_id = Some(parent.id);
        child_one.branch = Some(child_one_branch.clone());
        let _ = child_one.transition(TaskState::Assigned);
        let _ = child_one.transition(TaskState::InProgress);
        let _ = child_one.transition(TaskState::InReview);
        let _ = child_one.transition(TaskState::Approved);
        let _ = child_one.transition(TaskState::Merged);
        let _ = child_one.transition(TaskState::Verified);
        let _ = child_one.transition(TaskState::Closed);
        store.insert_task(&child_one).await.unwrap();

        let mut child_two = Task::new("child-two".into(), "desc".into(), parent.project);
        child_two.parent_id = Some(parent.id);
        child_two.branch = Some(child_two_branch.clone());
        let _ = child_two.transition(TaskState::Assigned);
        let _ = child_two.transition(TaskState::InProgress);
        let _ = child_two.transition(TaskState::InReview);
        let _ = child_two.transition(TaskState::Approved);
        let _ = child_two.transition(TaskState::Merged);
        let _ = child_two.transition(TaskState::Verified);
        let _ = child_two.transition(TaskState::Closed);
        store.insert_task(&child_two).await.unwrap();

        conductor
            .worktree_paths
            .insert(parent.id, repo.to_path_buf());

        conductor.try_complete_parent(parent.id).await;

        let loaded_parent = store.get_task(&parent.id).await.unwrap();
        assert!(
            matches!(loaded_parent.state, TaskState::ArbiterHold { .. }),
            "expected parent to escalate after partial consolidation failure, got {:?}",
            loaded_parent.state
        );
    }

    #[tokio::test]
    async fn second_gate6_failure_escalates_instead_of_stalling_in_reverting() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("merged".into(), "desc".into(), ProjectId::new());
        task.agent = Some(AgentId::Backend);
        task.gate6_failure_count = 1;
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);
        store.insert_task(&task).await.unwrap();

        let g5 = swx_core::GateResult::new(
            swx_core::GateId::Gate5MergeReady,
            task.id,
            swx_core::GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        let worktree_dir = tempfile::tempdir().unwrap();
        let swx_dir = worktree_dir.path().join(".swx");
        std::fs::create_dir_all(&swx_dir).unwrap();
        std::fs::write(
            swx_dir.join("verification.toml"),
            "[verification]\ncommands = [\"false\"]\n",
        )
        .unwrap();
        conductor
            .worktree_paths
            .insert(task.id, worktree_dir.path().to_path_buf());

        conductor.post_merge_actions(&task, Some("deadbeef")).await;

        let loaded_task = store.get_task(&task.id).await.unwrap();
        assert!(
            matches!(loaded_task.state, TaskState::ArbiterHold { .. }),
            "expected second gate 6 failure to escalate, got {:?}",
            loaded_task.state
        );
    }

    #[tokio::test]
    async fn failed_dependency_escalates_blocked_subtask_instead_of_unblocking() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut prerequisite = Task::new(
            "prerequisite".into(),
            "prerequisite desc".into(),
            parent.project,
        );
        prerequisite.parent_id = Some(parent.id);
        let _ = prerequisite.transition(TaskState::Assigned);
        let _ = prerequisite.transition(TaskState::InProgress);
        let _ = prerequisite.transition(TaskState::Cancelled);
        store.insert_task(&prerequisite).await.unwrap();

        let mut dependent = Task::new("dependent".into(), "dependent desc".into(), parent.project);
        dependent.parent_id = Some(parent.id);
        dependent.depends_on.push(prerequisite.id);
        dependent.agent = Some(AgentId::Backend);
        let _ = dependent.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        store.insert_task(&dependent).await.unwrap();
        let dependent_worktree = tempfile::tempdir().unwrap();
        conductor
            .worktree_paths
            .insert(dependent.id, dependent_worktree.path().to_path_buf());

        conductor.try_unblock_dependents(prerequisite.id).await;

        let loaded_dependent = store.get_task(&dependent.id).await.unwrap();
        assert!(
            matches!(loaded_dependent.state, TaskState::ArbiterHold { .. }),
            "expected failed prerequisite to escalate dependent, got {:?}",
            loaded_dependent.state
        );
    }

    #[tokio::test]
    async fn successful_dependency_unblocks_blocked_subtask() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_tx, rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut prerequisite = Task::new(
            "prerequisite".into(),
            "prerequisite desc".into(),
            parent.project,
        );
        prerequisite.parent_id = Some(parent.id);
        let _ = prerequisite.transition(TaskState::Assigned);
        let _ = prerequisite.transition(TaskState::InProgress);
        let _ = prerequisite.transition(TaskState::InReview);
        let _ = prerequisite.transition(TaskState::Approved);
        let _ = prerequisite.transition(TaskState::Merged);
        let _ = prerequisite.transition(TaskState::Verified);
        let _ = prerequisite.transition(TaskState::Closed);
        store.insert_task(&prerequisite).await.unwrap();

        let mut dependent = Task::new("dependent".into(), "dependent desc".into(), parent.project);
        dependent.parent_id = Some(parent.id);
        dependent.depends_on.push(prerequisite.id);
        dependent.agent = Some(AgentId::Backend);
        let _ = dependent.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        store.insert_task(&dependent).await.unwrap();
        let dependent_worktree = tempfile::tempdir().unwrap();
        conductor
            .worktree_paths
            .insert(dependent.id, dependent_worktree.path().to_path_buf());

        conductor.try_unblock_dependents(prerequisite.id).await;

        let loaded_dependent = store.get_task(&dependent.id).await.unwrap();
        assert!(
            matches!(loaded_dependent.state, TaskState::InProgress),
            "expected successful prerequisite to unblock dependent, got {:?}",
            loaded_dependent.state
        );
    }

    #[tokio::test]
    async fn startup_rechecks_blocked_dependencies_and_unblocks_ready_task() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut prerequisite = Task::new(
            "prerequisite".into(),
            "prerequisite desc".into(),
            parent.project,
        );
        prerequisite.parent_id = Some(parent.id);
        let _ = prerequisite.transition(TaskState::Assigned);
        let _ = prerequisite.transition(TaskState::InProgress);
        let _ = prerequisite.transition(TaskState::InReview);
        let _ = prerequisite.transition(TaskState::Approved);
        let _ = prerequisite.transition(TaskState::Merged);
        let _ = prerequisite.transition(TaskState::Verified);
        let _ = prerequisite.transition(TaskState::Closed);
        store.insert_task(&prerequisite).await.unwrap();

        let mut dependent = Task::new("dependent".into(), "dependent desc".into(), parent.project);
        dependent.parent_id = Some(parent.id);
        dependent.depends_on.push(prerequisite.id);
        dependent.agent = Some(AgentId::Backend);
        let _ = dependent.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        store.insert_task(&dependent).await.unwrap();
        let dependent_worktree = tempfile::tempdir().unwrap();
        conductor
            .worktree_paths
            .insert(dependent.id, dependent_worktree.path().to_path_buf());

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut unblocked = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&dependent.id).await {
                if matches!(task.state, TaskState::InProgress) {
                    unblocked = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            unblocked,
            "expected startup recovery to unblock ready dependent task"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_rechecks_blocked_dependencies_and_escalates_failed_task() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut prerequisite = Task::new(
            "prerequisite".into(),
            "prerequisite desc".into(),
            parent.project,
        );
        prerequisite.parent_id = Some(parent.id);
        let _ = prerequisite.transition(TaskState::Assigned);
        let _ = prerequisite.transition(TaskState::InProgress);
        let _ = prerequisite.transition(TaskState::Cancelled);
        store.insert_task(&prerequisite).await.unwrap();

        let mut dependent = Task::new("dependent".into(), "dependent desc".into(), parent.project);
        dependent.parent_id = Some(parent.id);
        dependent.depends_on.push(prerequisite.id);
        dependent.agent = Some(AgentId::Backend);
        let _ = dependent.transition(TaskState::Blocked {
            reason: "waiting for dependencies".into(),
        });
        store.insert_task(&dependent).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut escalated = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&dependent.id).await {
                if matches!(task.state, TaskState::ArbiterHold { .. }) {
                    escalated = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            escalated,
            "expected startup recovery to escalate dependent task with failed prerequisite"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_ignores_legacy_user_paused_blocked_dependency_task() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting for sub-tasks".into(),
        });
        store.insert_task(&parent).await.unwrap();

        let mut prerequisite = Task::new(
            "prerequisite".into(),
            "prerequisite desc".into(),
            parent.project,
        );
        prerequisite.parent_id = Some(parent.id);
        let _ = prerequisite.transition(TaskState::Assigned);
        let _ = prerequisite.transition(TaskState::InProgress);
        let _ = prerequisite.transition(TaskState::InReview);
        let _ = prerequisite.transition(TaskState::Approved);
        let _ = prerequisite.transition(TaskState::Merged);
        let _ = prerequisite.transition(TaskState::Verified);
        let _ = prerequisite.transition(TaskState::Closed);
        store.insert_task(&prerequisite).await.unwrap();

        let mut paused = Task::new("paused".into(), "paused desc".into(), parent.project);
        paused.parent_id = Some(parent.id);
        paused.depends_on.push(prerequisite.id);
        paused.agent = Some(AgentId::Backend);
        let _ = paused.transition(TaskState::Assigned);
        let _ = paused.transition(TaskState::Blocked {
            reason: LEGACY_USER_PAUSE_REASON.into(),
        });
        store.insert_task(&paused).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        tokio::time::sleep(Duration::from_millis(300)).await;

        let loaded = store.get_task(&paused.id).await.unwrap();
        assert!(matches!(
            loaded.state,
            TaskState::Blocked { ref reason } if reason == LEGACY_USER_PAUSE_REASON
        ));

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn resume_legacy_user_paused_blocked_task_replays_assignment() {
        use std::fs;
        use std::time::Duration;

        struct ApproveReviewer;
        #[async_trait::async_trait]
        impl crate::actor::Actor for ApproveReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reviewer,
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

        struct StubReflection;
        #[async_trait::async_trait]
        impl crate::actor::Actor for StubReflection {
            fn id(&self) -> AgentId {
                AgentId::Reflection
            }
            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reflection,
                    AgentId::Conductor,
                    MessageKind::ReflectionComplete,
                    msg.task_ref,
                    MessagePayload::ReflectionComplete {
                        episode_id: "test-episode".into(),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        struct AmendResolver;
        #[async_trait::async_trait]
        impl crate::actor::Actor for AmendResolver {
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
                        state: "amend".into(),
                        detail: Some("fix the issues".into()),
                    },
                )])
            }
            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(16);

        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );
        conductor.register_agent(mailbox::spawn(
            Box::new(StubAgent {
                id: AgentId::Backend,
            }),
            outbox_tx.clone(),
        ));
        conductor.register_agent(mailbox::spawn(Box::new(ApproveReviewer), outbox_tx.clone()));
        conductor.register_agent(mailbox::spawn(Box::new(StubReflection), outbox_tx.clone()));
        conductor.register_agent(mailbox::spawn(Box::new(AmendResolver), outbox_tx.clone()));

        let worktree_dir = tempfile::tempdir().unwrap();
        let src_dir = worktree_dir.path().join("src");
        fs::create_dir_all(&src_dir).unwrap();
        fs::write(src_dir.join("lib.rs"), "pub fn resumed() {}\n").unwrap();

        let mut task = Task::new("legacy".into(), "fix resumed task".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::Blocked {
            reason: LEGACY_USER_PAUSE_REASON.into(),
        });
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();
        conductor
            .worktree_paths
            .insert(task.id, worktree_dir.path().to_path_buf());

        let conductor_tx_clone = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = conductor_tx_clone.send(msg).await;
            }
        });

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        conductor_tx
            .send(Message::new(
                AgentId::Conductor,
                AgentId::Conductor,
                MessageKind::ArbiterCommand,
                task.id,
                MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Resume),
            ))
            .await
            .unwrap();

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(closed, "expected legacy paused task to resume and complete");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_resumes_merged_task_post_merge_flow() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("merged".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);
        store.insert_task(&task).await.unwrap();

        let g5 = swx_core::GateResult::new(
            swx_core::GateId::Gate5MergeReady,
            task.id,
            swx_core::GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g5).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected startup to finish merged task post-merge flow"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_finalizes_verified_task() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("verified".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        let _ = task.transition(TaskState::Merged);
        let _ = task.transition(TaskState::Verified);
        store.insert_task(&task).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(closed, "expected startup to finalize verified task");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn subtask_assurance_review_omits_parent_acceptance_criteria_and_scopes_changed_files() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let captured = StdArc::new(StdMutex::new(
            None::<(
                String,
                Option<String>,
                Vec<String>,
                ReviewMode,
                Option<PathBuf>,
            )>,
        ));
        let qa_called = StdArc::new(StdMutex::new(false));

        struct CaptureReviewer {
            captured: CapturedReviewCall,
        }

        #[async_trait::async_trait]
        impl crate::actor::Actor for CaptureReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                if let MessagePayload::ReviewRequest {
                    description,
                    acceptance_criteria,
                    changed_files,
                    review_mode,
                    worktree_path,
                    ..
                } = msg.payload
                {
                    *self.captured.lock().unwrap() = Some((
                        description,
                        acceptance_criteria,
                        changed_files,
                        review_mode,
                        worktree_path,
                    ));
                }
                Ok(vec![])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        conductor.register_agent(mailbox::spawn(
            Box::new(CaptureReviewer {
                captured: captured.clone(),
            }),
            outbox_tx,
        ));

        struct FailQa {
            called: StdArc<StdMutex<bool>>,
        }

        #[async_trait::async_trait]
        impl crate::actor::Actor for FailQa {
            fn id(&self) -> AgentId {
                AgentId::Qa
            }

            async fn handle(&mut self, _msg: Message) -> anyhow::Result<Vec<Message>> {
                *self.called.lock().unwrap() = true;
                Ok(vec![])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        let (qa_outbox_tx, _qa_outbox_rx) = mpsc::channel::<Message>(8);
        conductor.register_agent(mailbox::spawn(
            Box::new(FailQa {
                called: qa_called.clone(),
            }),
            qa_outbox_tx,
        ));

        let parent = Task::new("parent".into(), "top level".into(), ProjectId::new());
        store.insert_task(&parent).await.unwrap();
        store
            .insert_artifact(&swx_store::artifacts::ArtifactRow {
                id: format!("{}_spec", parent.id),
                task_id: parent.id.to_string(),
                artifact_type: "spec".into(),
                content: "## Acceptance Criteria\n1. MUST: ship the whole game".into(),
                created_at: chrono::Utc::now().to_rfc3339(),
                updated_at: chrono::Utc::now().to_rfc3339(),
            })
            .await
            .unwrap();

        let mut child = Task::new(
            "HUD wiring".into(),
            "Wire the runtime HUD for the player scene".into(),
            parent.project,
        );
        child.parent_id = Some(parent.id);
        child.outputs = vec![Artifact {
            path: "src/ui/HUD.ts".into(),
            action: ArtifactAction::Modified,
            checksum: Sha256("abc".into()),
            description: "hud wiring".into(),
        }];
        store.insert_task(&child).await.unwrap();

        let worktree = tempfile::tempdir().unwrap();
        let hud_path = worktree.path().join("src/ui/HUD.ts");
        std::fs::create_dir_all(hud_path.parent().unwrap()).unwrap();
        std::fs::write(&hud_path, "export const hud = true;\n").unwrap();
        let docs_dir = worktree.path().join(".swx/runtime-docs");
        std::fs::create_dir_all(&docs_dir).unwrap();
        std::fs::write(docs_dir.join("spec.md"), "# Spec\n").unwrap();
        conductor
            .worktree_paths
            .insert(child.id, worktree.path().to_path_buf());

        conductor.dispatch_assurance_review(&mut child).await;

        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        let mut captured_request = None;
        while std::time::Instant::now() < deadline {
            if let Some(value) = captured.lock().unwrap().clone() {
                captured_request = Some(value);
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }

        let (description, acceptance_criteria, changed_files, review_mode, worktree_path) =
            captured_request.expect("expected reviewer to receive a review request");
        assert!(acceptance_criteria.is_none());
        assert_eq!(changed_files, vec!["src/ui/HUD.ts"]);
        assert_eq!(review_mode, ReviewMode::SubtaskScoped);
        assert!(description.contains("Sub-task review scope"));
        assert!(description.contains("src/ui/HUD.ts"));
        assert!(description.contains("isolated sub-task snapshot"));
        let snapshot_path = worktree_path.expect("expected scoped review snapshot");
        assert!(snapshot_path.join("src/ui/HUD.ts").exists());
        assert!(snapshot_path.join(".swx/review-scope.md").exists());
        assert!(
            !*qa_called.lock().unwrap(),
            "sub-task assurance should not dispatch final integration QA"
        );
    }

    #[tokio::test]
    async fn subtask_assurance_review_uses_task_local_contracts_when_present() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, _outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let captured = StdArc::new(StdMutex::new(None::<Option<String>>));

        struct CaptureReviewer {
            captured: StdArc<StdMutex<Option<Option<String>>>>,
        }

        #[async_trait::async_trait]
        impl crate::actor::Actor for CaptureReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                if let MessagePayload::ReviewRequest {
                    acceptance_criteria,
                    ..
                } = msg.payload
                {
                    *self.captured.lock().unwrap() = Some(acceptance_criteria);
                }
                Ok(vec![])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        conductor.register_agent(mailbox::spawn(
            Box::new(CaptureReviewer {
                captured: captured.clone(),
            }),
            outbox_tx,
        ));

        let parent = Task::new("parent".into(), "top level".into(), ProjectId::new());
        store.insert_task(&parent).await.unwrap();

        let mut child = Task::new(
            "Shared contracts".into(),
            "Implement shared runtime contracts".into(),
            parent.project,
        );
        child.parent_id = Some(parent.id);
        child.acceptance_criteria = vec![
            "Implement `RunStartConfig` from ## Shared Types".into(),
            "Keep `ActionState` aligned with ## API Contracts".into(),
        ];
        child.outputs = vec![Artifact {
            path: "src/shared/types.ts".into(),
            action: ArtifactAction::Modified,
            checksum: Sha256("def".into()),
            description: "shared contracts".into(),
        }];
        store.insert_task(&child).await.unwrap();

        let worktree = tempfile::tempdir().unwrap();
        let target = worktree.path().join("src/shared/types.ts");
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::write(&target, "export interface RunStartConfig {}\n").unwrap();
        conductor
            .worktree_paths
            .insert(child.id, worktree.path().to_path_buf());

        conductor.dispatch_assurance_review(&mut child).await;

        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        let mut got = None;
        while std::time::Instant::now() < deadline {
            if let Some(value) = captured.lock().unwrap().clone() {
                got = Some(value);
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }

        let criteria = got.expect("expected reviewer to receive review request");
        let criteria = criteria.expect("expected task-local acceptance criteria");
        assert!(criteria.contains("RunStartConfig"));
        assert!(criteria.contains("ActionState"));
    }

    #[tokio::test]
    async fn subtask_worktree_is_isolated_and_includes_dependency_branches() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let repo_dir = tempfile::tempdir().unwrap();
        let repo = repo_dir.path();
        swx_git::ops::git(repo, &["init"]).await.unwrap();
        swx_git::ops::git(repo, &["config", "user.email", "test@example.com"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["config", "user.name", "Test User"])
            .await
            .unwrap();
        std::fs::write(repo.join("base.txt"), "base\n").unwrap();
        swx_git::ops::git(repo, &["add", "base.txt"]).await.unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        parent.project_path = Some(repo.to_path_buf());
        parent.branch = Some(format!("task/{}", parent.id));
        store.insert_task(&parent).await.unwrap();

        swx_git::ops::git(repo, &["checkout", "-b", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();
        std::fs::write(repo.join("parent.txt"), "parent branch content\n").unwrap();
        swx_git::ops::git(repo, &["add", "parent.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "parent branch"])
            .await
            .unwrap();

        store
            .insert_artifact(&swx_store::artifacts::ArtifactRow {
                id: format!("{}_spec", parent.id),
                task_id: parent.id.to_string(),
                artifact_type: "spec".into(),
                content: "## Acceptance Criteria\n1. MUST: ship HUD".into(),
                created_at: chrono::Utc::now().to_rfc3339(),
                updated_at: chrono::Utc::now().to_rfc3339(),
            })
            .await
            .unwrap();

        let mut dependency = Task::new("dep".into(), "dep desc".into(), parent.project);
        dependency.parent_id = Some(parent.id);
        dependency.project_path = Some(repo.to_path_buf());
        dependency.branch = Some(format!("task/{}", dependency.id));
        let _ = dependency.transition(TaskState::Assigned);
        let _ = dependency.transition(TaskState::InProgress);
        let _ = dependency.transition(TaskState::InReview);
        let _ = dependency.transition(TaskState::Approved);
        let _ = dependency.transition(TaskState::Merged);
        let _ = dependency.transition(TaskState::Verified);
        let _ = dependency.transition(TaskState::Closed);
        store.insert_task(&dependency).await.unwrap();

        swx_git::ops::git(repo, &["checkout", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();
        swx_git::ops::git(
            repo,
            &["checkout", "-b", dependency.branch.as_ref().unwrap()],
        )
        .await
        .unwrap();
        std::fs::write(repo.join("dependency.txt"), "dependency branch content\n").unwrap();
        swx_git::ops::git(repo, &["add", "dependency.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "dependency branch"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["checkout", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();

        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        child.project_path = Some(repo.to_path_buf());
        child.depends_on.push(dependency.id);
        store.insert_task(&child).await.unwrap();

        let worktree_path = conductor
            .ensure_subtask_execution_worktree(child.id)
            .await
            .expect("expected isolated sub-task worktree");

        assert_eq!(
            swx_git::ops::current_branch(&worktree_path).await.unwrap(),
            format!("task/{}", child.id)
        );
        assert!(worktree_path.join("parent.txt").exists());
        assert!(worktree_path.join("dependency.txt").exists());
        assert!(worktree_path.join(".swx/runtime-docs/spec.md").exists());

        let stored_child = store.get_task(&child.id).await.unwrap();
        assert_eq!(stored_child.branch, Some(format!("task/{}", child.id)));
    }

    #[tokio::test]
    async fn dependency_merge_succeeds_with_existing_untracked_planning_docs() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let repo_dir = tempfile::tempdir().unwrap();
        let repo = repo_dir.path();
        swx_git::ops::git(repo, &["init"]).await.unwrap();
        swx_git::ops::git(repo, &["config", "user.email", "test@example.com"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["config", "user.name", "Test User"])
            .await
            .unwrap();
        std::fs::write(repo.join("base.txt"), "base\n").unwrap();
        swx_git::ops::git(repo, &["add", "base.txt"]).await.unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        parent.project_path = Some(repo.to_path_buf());
        parent.branch = Some(format!("task/{}", parent.id));
        store.insert_task(&parent).await.unwrap();

        swx_git::ops::git(repo, &["checkout", "-b", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();
        std::fs::write(repo.join("parent.txt"), "parent branch content\n").unwrap();
        swx_git::ops::git(repo, &["add", "parent.txt"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "parent branch"])
            .await
            .unwrap();

        store
            .insert_artifact(&swx_store::artifacts::ArtifactRow {
                id: format!("{}_spec", parent.id),
                task_id: parent.id.to_string(),
                artifact_type: "spec".into(),
                content: "## Acceptance Criteria\n1. MUST: use parent spec".into(),
                created_at: chrono::Utc::now().to_rfc3339(),
                updated_at: chrono::Utc::now().to_rfc3339(),
            })
            .await
            .unwrap();

        let mut dependency = Task::new("dep".into(), "dep desc".into(), parent.project);
        dependency.parent_id = Some(parent.id);
        dependency.project_path = Some(repo.to_path_buf());
        dependency.branch = Some(format!("task/{}", dependency.id));
        let _ = dependency.transition(TaskState::Assigned);
        let _ = dependency.transition(TaskState::InProgress);
        let _ = dependency.transition(TaskState::InReview);
        let _ = dependency.transition(TaskState::Approved);
        let _ = dependency.transition(TaskState::Merged);
        let _ = dependency.transition(TaskState::Verified);
        let _ = dependency.transition(TaskState::Closed);
        store.insert_task(&dependency).await.unwrap();

        swx_git::ops::git(repo, &["checkout", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();
        swx_git::ops::git(
            repo,
            &["checkout", "-b", dependency.branch.as_ref().unwrap()],
        )
        .await
        .unwrap();
        let dep_docs = repo.join(".swx/runtime-docs");
        std::fs::create_dir_all(&dep_docs).unwrap();
        std::fs::write(dep_docs.join("spec.md"), "tracked dependency spec\n").unwrap();
        std::fs::write(repo.join("dependency.txt"), "dependency branch content\n").unwrap();
        swx_git::ops::git(repo, &["add", "."]).await.unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "dependency branch"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["checkout", parent.branch.as_ref().unwrap()])
            .await
            .unwrap();

        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        child.project_path = Some(repo.to_path_buf());
        child.branch = Some(format!("task/{}", child.id));
        child.depends_on.push(dependency.id);
        store.insert_task(&child).await.unwrap();

        let child_worktree = swx_git::worktree::create_from_ref(
            repo,
            &repo.join(".worktrees").join(child.id.to_string()),
            child.branch.as_ref().unwrap(),
            Some(parent.branch.as_ref().unwrap()),
        )
        .await
        .unwrap();
        let child_docs = child_worktree.path.join(".swx/runtime-docs");
        std::fs::create_dir_all(&child_docs).unwrap();
        std::fs::write(child_docs.join("spec.md"), "untracked local spec\n").unwrap();
        std::fs::write(child_docs.join("architecture.md"), "untracked local arch\n").unwrap();
        std::fs::write(child_docs.join("plan.md"), "untracked local plan\n").unwrap();
        conductor
            .worktree_paths
            .insert(child.id, child_worktree.path.clone());

        let resolved = conductor
            .ensure_subtask_execution_worktree(child.id)
            .await
            .expect("expected dependency merge to succeed");

        assert_eq!(resolved, child_worktree.path);
        assert!(resolved.join("dependency.txt").exists());
        assert_eq!(
            std::fs::read_to_string(resolved.join(".swx/runtime-docs/spec.md")).unwrap(),
            "## Acceptance Criteria\n1. MUST: use parent spec"
        );
    }

    #[tokio::test]
    async fn auto_commit_excludes_ephemeral_planning_docs() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store,
            gateway,
            ConductorConfig::default(),
        );

        let repo_dir = tempfile::tempdir().unwrap();
        let repo = repo_dir.path();
        swx_git::ops::git(repo, &["init"]).await.unwrap();
        swx_git::ops::git(repo, &["config", "user.email", "test@example.com"])
            .await
            .unwrap();
        swx_git::ops::git(repo, &["config", "user.name", "Test User"])
            .await
            .unwrap();
        std::fs::write(repo.join("base.txt"), "base\n").unwrap();
        swx_git::ops::git(repo, &["add", "base.txt"]).await.unwrap();
        swx_git::ops::git(repo, &["commit", "-m", "base"])
            .await
            .unwrap();

        let mut task = Task::new("child".into(), "child desc".into(), ProjectId::new());
        task.agent = Some(AgentId::Backend);
        task.outputs = vec![Artifact {
            path: "src/lib.rs".into(),
            action: ArtifactAction::Created,
            checksum: Sha256("abc".into()),
            description: "new code".into(),
        }];

        let src_path = repo.join("src/lib.rs");
        std::fs::create_dir_all(src_path.parent().unwrap()).unwrap();
        std::fs::write(&src_path, "pub fn meaning() -> u32 { 42 }\n").unwrap();
        let docs_dir = repo.join(".swx/runtime-docs");
        std::fs::create_dir_all(&docs_dir).unwrap();
        std::fs::write(docs_dir.join("spec.md"), "ephemeral planning spec\n").unwrap();

        conductor
            .auto_commit_task_outputs(task.id, &task, repo)
            .await;

        let committed_files = swx_git::ops::git(repo, &["show", "--name-only", "--pretty="])
            .await
            .unwrap();
        assert!(committed_files.contains("src/lib.rs"));
        assert!(!committed_files.contains(".swx/runtime-docs/spec.md"));
    }

    #[tokio::test]
    async fn blocker_feedback_forces_amend_instead_of_defer_merge() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("sub-task".into(), "fix HUD types".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Frontend);
        task.outputs = vec![Artifact {
            path: "src/ui/HUD.ts".into(),
            action: ArtifactAction::Modified,
            checksum: Sha256("def".into()),
            description: "hud fix".into(),
        }];
        store.insert_task(&task).await.unwrap();

        conductor.assurance_state.insert(
            task.id,
            AssuranceState {
                pending: HashSet::new(),
                collected_feedback: vec![(
                    AgentId::Reviewer,
                    Feedback {
                        severity: Severity::Blocker,
                        location: CodeLocation {
                            file: "src/ui/HUD.ts".into(),
                            line: Some(12),
                            column: None,
                            function: None,
                            symbol: None,
                        },
                        description: "Typecheck fails in src/ui/HUD.ts for this sub-task.".into(),
                        evidence: "npm run typecheck".into(),
                        recommendation: "Fix the HUD type errors before approval.".into(),
                    },
                )],
            },
        );

        conductor.finalize_assurance_round(task.id).await;

        let loaded = store.get_task(&task.id).await.unwrap();
        assert!(matches!(loaded.state, TaskState::InProgress));
        assert_eq!(loaded.amend_count, 1);
        assert!(
            !matches!(
                loaded.state,
                TaskState::Approved | TaskState::Merged | TaskState::Verified | TaskState::Closed
            ),
            "blocker feedback should not advance straight through gate 5"
        );
    }

    #[tokio::test]
    async fn stale_assurance_feedback_outside_review_cycle_is_ignored() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("proof".into(), "retry proof".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let stale_feedback = Message::new(
            AgentId::Reviewer,
            AgentId::Conductor,
            MessageKind::Feedback,
            task.id,
            MessagePayload::Feedback(Feedback {
                severity: Severity::Major,
                location: CodeLocation {
                    file: "index.html".into(),
                    line: Some(3),
                    column: None,
                    function: None,
                    symbol: None,
                },
                description: "late review feedback".into(),
                evidence: String::new(),
                recommendation: "ignore me".into(),
            }),
        );

        conductor.handle_feedback(&stale_feedback).await;

        let loaded = store.get_task(&task.id).await.unwrap();
        assert!(matches!(loaded.state, TaskState::InReview));
        assert_eq!(loaded.amend_count, 0);
        assert!(!conductor.assurance_state.contains_key(&task.id));
    }

    #[tokio::test]
    async fn startup_resumes_in_review_task_from_persisted_handoff() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig {
                max_amend_attempts: 3,
                ..ConductorConfig::default()
            },
        );

        struct ExpectSummaryReviewer {
            expected: String,
        }

        #[async_trait::async_trait]
        impl crate::actor::Actor for ExpectSummaryReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let approved = matches!(
                    msg.payload,
                    MessagePayload::ReviewRequest {
                        ref handoff_summary,
                        ..
                    } if handoff_summary == &self.expected
                );
                let state = if approved {
                    "review_approved"
                } else {
                    "review_error"
                };

                Ok(vec![Message::new(
                    AgentId::Reviewer,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: state.into(),
                        detail: Some("startup review".into()),
                    },
                )])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        conductor.register_agent(mailbox::spawn(
            Box::new(ExpectSummaryReviewer {
                expected: "persisted summary".into(),
            }),
            outbox_tx.clone(),
        ));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut task = Task::new("review".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let g3 = swx_core::GateResult::new(
            swx_core::GateId::Gate3Implementation,
            task.id,
            swx_core::GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&g3).await.unwrap();

        store
            .insert_message(&Message::new(
                AgentId::Backend,
                AgentId::Conductor,
                MessageKind::Handoff,
                task.id,
                MessagePayload::Handoff(Handoff {
                    summary: "persisted summary".into(),
                    artifacts: vec![],
                    limitations: vec![],
                    next_focus: vec![],
                    deviations: vec![],
                    planning_manifest: None,
                    verification_report: None,
                    tokens_used: 0,
                    tools_used: vec![],
                    skills_invoked: vec![],
                }),
            ))
            .await
            .unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected startup to resume assurance review using persisted handoff summary"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_resumes_parent_in_review_as_final_qa() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        struct FailReviewer;

        #[async_trait::async_trait]
        impl crate::actor::Actor for FailReviewer {
            fn id(&self) -> AgentId {
                AgentId::Reviewer
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                Ok(vec![Message::new(
                    AgentId::Reviewer,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: "review_error".into(),
                        detail: Some("reviewer should not be used for final QA".into()),
                    },
                )])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        struct ApproveQa;

        #[async_trait::async_trait]
        impl crate::actor::Actor for ApproveQa {
            fn id(&self) -> AgentId {
                AgentId::Qa
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let approved = matches!(
                    msg.payload,
                    MessagePayload::ReviewRequest {
                        ref handoff_summary,
                        ..
                    } if handoff_summary.contains("sub-tasks completed")
                );
                let state = if approved {
                    "review_approved"
                } else {
                    "review_error"
                };
                Ok(vec![Message::new(
                    AgentId::Qa,
                    AgentId::Conductor,
                    MessageKind::Status,
                    msg.task_ref,
                    MessagePayload::Status {
                        state: state.into(),
                        detail: Some("qa startup review".into()),
                    },
                )])
            }

            fn state(&self) -> AgentState {
                AgentState::Idle
            }
        }

        conductor.register_agent(mailbox::spawn(Box::new(FailReviewer), outbox_tx.clone()));
        conductor.register_agent(mailbox::spawn(Box::new(ApproveQa), outbox_tx.clone()));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut parent = Task::new("parent".into(), "parent desc".into(), ProjectId::new());
        let _ = parent.transition(TaskState::Blocked {
            reason: "waiting".into(),
        });
        let _ = parent.transition(TaskState::InProgress);
        let _ = parent.transition(TaskState::InReview);
        store.insert_task(&parent).await.unwrap();

        let mut child = Task::new("child".into(), "child desc".into(), parent.project);
        child.parent_id = Some(parent.id);
        let _ = child.transition(TaskState::Assigned);
        let _ = child.transition(TaskState::InProgress);
        let _ = child.transition(TaskState::InReview);
        let _ = child.transition(TaskState::Approved);
        let _ = child.transition(TaskState::Merged);
        let _ = child.transition(TaskState::Verified);
        let _ = child.transition(TaskState::Closed);
        store.insert_task(&child).await.unwrap();

        let child_gate3 = swx_core::GateResult::new(
            swx_core::GateId::Gate3Implementation,
            child.id,
            swx_core::GateStatus::Passed,
            "ok".into(),
        );
        store.insert_gate_result(&child_gate3).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&parent.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
                assert!(
                    !matches!(task.state, TaskState::ArbiterHold { .. }),
                    "parent QA resume should not route through the normal reviewer pool"
                );
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(closed, "expected startup to resume parent final QA path");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_resumes_approved_task_without_rerunning_gate5() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("approved".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        let _ = task.transition(TaskState::Approved);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
                assert!(
                    !matches!(task.state, TaskState::ArbiterHold { .. }),
                    "approved task should resume merge flow without re-running gate 5"
                );
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected startup to resume approved task merge flow"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn arbiter_approve_continues_merge_flow() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("approved".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Approve),
        );
        conductor.handle_arbiter_command(&msg).await;

        let task = store.get_task(&task.id).await.unwrap();
        let advanced = matches!(
            task.state,
            TaskState::Closed | TaskState::Verified | TaskState::Merged
        );
        assert!(advanced, "expected arbiter approval to continue merge flow");
    }

    #[tokio::test]
    async fn arbiter_reject_from_review_enters_amend_flow() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("review".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::InReview);
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::Reject {
                reason: "needs tests".into(),
            }),
        );
        conductor.handle_arbiter_command(&msg).await;

        let task = store.get_task(&task.id).await.unwrap();
        assert!(
            matches!(
                task.state,
                TaskState::InProgress | TaskState::Amending { .. }
            ),
            "expected arbiter review rejection to route into amend flow, got {:?}",
            task.state
        );
        assert_eq!(
            task.amend_count, 1,
            "expected amend cycle to increment attempt count"
        );
    }

    #[tokio::test]
    async fn lift_veto_uses_same_resume_path_as_resume() {
        let store = test_store();
        let gateway = mock_gateway();
        let (_conductor_tx, conductor_rx) = mpsc::channel::<Message>(1);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        let mut task = Task::new("held".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::ArbiterHold {
            reason: "manual veto".into(),
        });
        task.agent = Some(AgentId::Backend);
        store.insert_task(&task).await.unwrap();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Conductor,
            MessageKind::ArbiterCommand,
            task.id,
            MessagePayload::ArbiterCommand(swx_core::message::ArbiterCommand::LiftVeto),
        );
        conductor.handle_arbiter_command(&msg).await;

        let task = store.get_task(&task.id).await.unwrap();
        assert!(
            matches!(task.state, TaskState::InProgress),
            "expected lift veto to follow the normal arbiter-held resume path"
        );
    }

    #[tokio::test]
    async fn startup_resumes_gate3_retry_with_persisted_failure_output() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        struct Gate3RetryBackend;

        #[async_trait::async_trait]
        impl crate::actor::Actor for Gate3RetryBackend {
            fn id(&self) -> AgentId {
                AgentId::Backend
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let summary = match msg.payload {
                    MessagePayload::TaskAssign { description, .. }
                        if description.contains("[Gate 3 BUILD VERIFICATION FAILED")
                            && description.contains("missing semicolon") =>
                    {
                        "gate3 retry resumed"
                    }
                    _ => "missing gate3 retry context",
                };

                Ok(vec![Message::new(
                    AgentId::Backend,
                    AgentId::Conductor,
                    MessageKind::Handoff,
                    msg.task_ref,
                    MessagePayload::Handoff(Handoff {
                        summary: summary.into(),
                        artifacts: if summary == "gate3 retry resumed" {
                            vec![Artifact {
                                path: "missing-after-delete.tmp".into(),
                                action: ArtifactAction::Deleted,
                                checksum: Sha256("abc".into()),
                                description: "fixed".into(),
                            }]
                        } else {
                            vec![]
                        },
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

        conductor.register_agent(mailbox::spawn(
            Box::new(Gate3RetryBackend),
            outbox_tx.clone(),
        ));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut task = Task::new("gate3 retry".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        task.amend_count = 1;
        store.insert_task(&task).await.unwrap();

        let gate3 = swx_core::GateResult::new(
            GateId::Gate3Implementation,
            task.id,
            swx_core::GateStatus::Failed,
            "missing semicolon".into(),
        );
        store.insert_gate_result(&gate3).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(closed, "expected startup to resume Gate 3 retry context");

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_resumes_reviewer_amend_with_persisted_feedback() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        struct AmendRetryBackend;

        #[async_trait::async_trait]
        impl crate::actor::Actor for AmendRetryBackend {
            fn id(&self) -> AgentId {
                AgentId::Backend
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let summary = match msg.payload {
                    MessagePayload::TaskAssign { description, .. }
                        if description.contains("fix missing validation") =>
                    {
                        "review amend resumed"
                    }
                    _ => "missing reviewer amend context",
                };

                Ok(vec![Message::new(
                    AgentId::Backend,
                    AgentId::Conductor,
                    MessageKind::Handoff,
                    msg.task_ref,
                    MessagePayload::Handoff(Handoff {
                        summary: summary.into(),
                        artifacts: if summary == "review amend resumed" {
                            vec![Artifact {
                                path: "review-amend-delete.tmp".into(),
                                action: ArtifactAction::Deleted,
                                checksum: Sha256("def".into()),
                                description: "fixed".into(),
                            }]
                        } else {
                            vec![]
                        },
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

        conductor.register_agent(mailbox::spawn(
            Box::new(AmendRetryBackend),
            outbox_tx.clone(),
        ));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut task = Task::new("review retry".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        let _ = task.transition(TaskState::Amending { attempt: 1 });
        task.agent = Some(AgentId::Backend);
        task.amend_count = 1;
        store.insert_task(&task).await.unwrap();

        store
            .insert_message(&Message::new(
                AgentId::Resolver,
                AgentId::Conductor,
                MessageKind::Status,
                task.id,
                MessagePayload::Status {
                    state: "amend".into(),
                    detail: Some("fix missing validation".into()),
                },
            ))
            .await
            .unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected startup to resume reviewer amend with persisted feedback"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn startup_resumes_gate6_retry_with_persisted_verification_output() {
        use std::time::Duration;

        let store = test_store();
        let gateway = mock_gateway();
        let (conductor_tx, conductor_rx) = mpsc::channel::<Message>(8);
        let (event_tx, _event_rx) = broadcast::channel::<Message>(16);
        let (outbox_tx, mut outbox_rx) = mpsc::channel::<Message>(8);
        let mut conductor = Conductor::new(
            conductor_rx,
            event_tx,
            store.clone(),
            gateway,
            ConductorConfig::default(),
        );

        struct Gate6RetryBackend;

        #[async_trait::async_trait]
        impl crate::actor::Actor for Gate6RetryBackend {
            fn id(&self) -> AgentId {
                AgentId::Backend
            }

            async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
                let summary = match msg.payload {
                    MessagePayload::TaskAssign { description, .. }
                        if description.contains("[GATE 6 POST-MERGE VERIFICATION FAILED")
                            && description.contains("post-merge smoke test failed") =>
                    {
                        "gate6 retry resumed"
                    }
                    _ => "missing gate6 retry context",
                };

                Ok(vec![Message::new(
                    AgentId::Backend,
                    AgentId::Conductor,
                    MessageKind::Handoff,
                    msg.task_ref,
                    MessagePayload::Handoff(Handoff {
                        summary: summary.into(),
                        artifacts: if summary == "gate6 retry resumed" {
                            vec![Artifact {
                                path: "gate6-retry-delete.tmp".into(),
                                action: ArtifactAction::Deleted,
                                checksum: Sha256("ghi".into()),
                                description: "fixed".into(),
                            }]
                        } else {
                            vec![]
                        },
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

        conductor.register_agent(mailbox::spawn(
            Box::new(Gate6RetryBackend),
            outbox_tx.clone(),
        ));

        let forward_tx = conductor_tx.clone();
        tokio::spawn(async move {
            while let Some(msg) = outbox_rx.recv().await {
                let _ = forward_tx.send(msg).await;
            }
        });

        let mut task = Task::new("gate6 retry".into(), "desc".into(), ProjectId::new());
        let _ = task.transition(TaskState::Assigned);
        let _ = task.transition(TaskState::InProgress);
        task.agent = Some(AgentId::Backend);
        task.gate6_failure_count = 1;
        store.insert_task(&task).await.unwrap();

        let gate6 = swx_core::GateResult::new(
            GateId::Gate6PostMerge,
            task.id,
            swx_core::GateStatus::Failed,
            "post-merge smoke test failed".into(),
        );
        store.insert_gate_result(&gate6).await.unwrap();

        let conductor_handle = tokio::spawn(async move {
            conductor.run().await;
        });

        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut closed = false;
        while std::time::Instant::now() < deadline {
            if let Ok(task) = store.get_task(&task.id).await {
                if matches!(task.state, TaskState::Closed) {
                    closed = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            closed,
            "expected startup to resume Gate 6 retry with persisted verification output"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[tokio::test]
    async fn non_budget_gate3_failure_enters_amend_cycle() {
        use std::time::Duration;

        let (conductor_handle, conductor_tx, _event_rx, store) =
            setup_conductor_with_agents(ConductorConfig::default()).await;

        let task = insert_in_progress_task(&store).await;
        let task_id = task.id;

        // Send a handoff with normal summary but NO artifacts → gate 3 fails.
        // Since summary does NOT contain "budget exhausted", it should enter the amend cycle.
        let handoff_msg = Message::new(
            AgentId::Backend,
            AgentId::Conductor,
            MessageKind::Handoff,
            task_id,
            MessagePayload::Handoff(Handoff {
                summary: "I tried but could not produce any files".into(),
                artifacts: vec![],
                limitations: vec![],
                next_focus: vec![],
                deviations: vec![],
                planning_manifest: None,
                verification_report: None,
                tokens_used: 100_000,
                tools_used: vec![],
                skills_invoked: vec![],
            }),
        );
        conductor_tx.send(handoff_msg).await.unwrap();

        // The amend cycle will: transition to Amending → InProgress → re-dispatch to StubAgent
        // → StubAgent responds with successful handoff → gate 3 passes → continues to review/merge.
        // We accept reaching any state past InProgress as proof the amend cycle ran.
        let deadline = std::time::Instant::now() + Duration::from_secs(5);
        let mut amend_ran = false;
        while std::time::Instant::now() < deadline {
            if let Ok(t) = store.get_task(&task_id).await {
                if matches!(
                    t.state,
                    TaskState::Closed
                        | TaskState::Verified
                        | TaskState::Merged
                        | TaskState::InReview
                ) {
                    amend_ran = true;
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        assert!(
            amend_ran,
            "expected non-budget gate 3 failure to enter amend cycle and eventually advance"
        );

        drop(conductor_tx);
        let _ = tokio::time::timeout(Duration::from_millis(100), conductor_handle).await;
    }

    #[test]
    fn docs_review_relevance_prefers_actual_docs_work() {
        let mut task = Task::new(
            "Implement gameplay bootstrap".into(),
            "wire the game".into(),
            ProjectId::new(),
        );
        task.outputs.push(swx_core::artifact::Artifact {
            path: PathBuf::from("src/main.ts"),
            action: swx_core::artifact::ArtifactAction::Modified,
            checksum: swx_core::artifact::Sha256("a".repeat(64)),
            description: "edit".into(),
        });
        assert!(!docs_review_relevant(&task));

        task.outputs.push(swx_core::artifact::Artifact {
            path: PathBuf::from("docs/gameplay.md"),
            action: swx_core::artifact::ArtifactAction::Modified,
            checksum: swx_core::artifact::Sha256("b".repeat(64)),
            description: "edit".into(),
        });
        assert!(docs_review_relevant(&task));
    }

    #[test]
    fn perf_review_relevance_skips_plain_scaffold_tasks() {
        let mut task = Task::new(
            "Create the Phaser + TypeScript project scaffold".into(),
            "bootstrap the repo".into(),
            ProjectId::new(),
        );
        task.outputs.push(swx_core::artifact::Artifact {
            path: PathBuf::from("src/shared/types.ts"),
            action: swx_core::artifact::ArtifactAction::Modified,
            checksum: swx_core::artifact::Sha256("c".repeat(64)),
            description: "edit".into(),
        });
        assert!(!perf_review_relevant(&task));

        task.description = "Optimize the render loop and frame time spikes".into();
        assert!(perf_review_relevant(&task));
    }
}
