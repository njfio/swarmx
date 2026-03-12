use rmcp::handler::server::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::*;
use rmcp::service::RequestContext;
use rmcp::{ErrorData as McpError, RoleServer, ServerHandler, tool};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use tonic::transport::Channel;
use tracing::error;

use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb;

/// MCP server that proxies requests to the swxd gRPC daemon.
#[derive(Clone)]
pub struct SwxMcpServer {
    client: SwarmXClient<Channel>,
    tool_router: ToolRouter<Self>,
}

impl SwxMcpServer {
    pub fn new(client: SwarmXClient<Channel>) -> Self {
        Self {
            client,
            tool_router: Self::tool_router(),
        }
    }
}

// ── Tool parameter structs ──────────────────────────────────────────

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct TaskParams {
    /// Task description
    pub description: String,
    /// Optional spec file path
    pub spec_file: Option<String>,
    /// Optional project ID
    pub project: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct StatusParams {
    /// Optional task ID to filter by
    pub task_id: Option<String>,
    /// Optional agent ID to filter by
    pub agent_id: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct InterveneParams {
    /// Task ID to intervene on
    pub task_id: String,
    /// Action: "pause", "resume", or "reassign"
    pub action: String,
    /// Optional message or target agent for reassign
    pub message: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct ReviewParams {
    /// Task ID to review
    pub task_id: String,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct MemorySearchParams {
    /// Search query
    pub query: String,
    /// Optional project ID
    pub project: Option<String>,
    /// Maximum results to return
    pub limit: Option<u32>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
pub struct VetoParams {
    /// Task ID to veto
    pub task_id: String,
    /// If true, lift the veto instead of applying it
    pub revert: Option<bool>,
}

// ── Tool implementations ────────────────────────────────────────────

#[rmcp::tool_router]
impl SwxMcpServer {
    #[tool(description = "Create a new task in the SwarmX agent swarm")]
    async fn swx_task(
        &self,
        Parameters(params): Parameters<TaskParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let mut description = params.description;
        if let Some(ref spec) = params.spec_file {
            description = format!("{}\n\nSpec file: {}", description, spec);
        }
        let request = pb::CreateTaskRequest {
            description,
            project_id: params.project.unwrap_or_default(),
            title: None,
            project_path: String::new(),
        };
        match client.create_task(request).await {
            Ok(resp) => {
                let r = resp.into_inner();
                let result = serde_json::json!({
                    "task_id": r.task_id,
                    "state": r.state,
                });
                Ok(CallToolResult::success(vec![Content::json(result)?]))
            }
            Err(e) => {
                error!("create_task failed: {e}");
                Ok(CallToolResult::error(vec![Content::text(format!(
                    "Failed to create task: {e}"
                ))]))
            }
        }
    }

    #[tool(description = "Get SwarmX swarm status: tasks and agents")]
    async fn swx_status(
        &self,
        Parameters(params): Parameters<StatusParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let mut result = serde_json::Map::new();

        if let Some(ref task_id) = params.task_id {
            match client
                .get_task(pb::GetTaskRequest {
                    task_id: task_id.clone(),
                })
                .await
            {
                Ok(resp) => {
                    let t = resp.into_inner();
                    result.insert(
                        "tasks".into(),
                        serde_json::json!([{
                            "id": t.id,
                            "title": t.title,
                            "description": t.description,
                            "state": t.state,
                            "agent": t.agent,
                            "tokens_used": t.tokens_used,
                        }]),
                    );
                }
                Err(e) => {
                    return Ok(CallToolResult::error(vec![Content::text(format!(
                        "Failed to get task: {e}"
                    ))]));
                }
            }
        } else {
            match client
                .list_tasks(pb::ListTasksRequest {
                    project_id: None,
                    state_filter: None,
                })
                .await
            {
                Ok(resp) => {
                    let mut tasks = Vec::new();
                    let mut stream = resp.into_inner();
                    while let Ok(Some(t)) =
                        tokio_stream::StreamExt::try_next(&mut stream).await
                    {
                        tasks.push(serde_json::json!({
                            "id": t.id,
                            "title": t.title,
                            "state": t.state,
                            "agent": t.agent,
                        }));
                    }
                    result.insert("tasks".into(), serde_json::Value::Array(tasks));
                }
                Err(e) => {
                    return Ok(CallToolResult::error(vec![Content::text(format!(
                        "Failed to list tasks: {e}"
                    ))]));
                }
            }
        }

        if params.agent_id.is_some() || params.task_id.is_none() {
            match client.agent_list(pb::Empty {}).await {
                Ok(resp) => {
                    let agents: Vec<serde_json::Value> = resp
                        .into_inner()
                        .agents
                        .iter()
                        .filter(|a| {
                            params
                                .agent_id
                                .as_ref()
                                .map_or(true, |id| a.agent_id == *id)
                        })
                        .map(|a| {
                            serde_json::json!({
                                "agent_id": a.agent_id,
                                "pool": a.pool,
                            })
                        })
                        .collect();
                    result.insert("agents".into(), serde_json::Value::Array(agents));
                }
                Err(e) => {
                    result.insert(
                        "agents_error".into(),
                        serde_json::Value::String(format!("{e}")),
                    );
                }
            }
        }

        Ok(CallToolResult::success(vec![Content::json(
            serde_json::Value::Object(result),
        )?]))
    }

    #[tool(description = "Intervene in a SwarmX task: pause, resume, or reassign")]
    async fn swx_intervene(
        &self,
        Parameters(params): Parameters<InterveneParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let ack = match params.action.as_str() {
            "pause" => client
                .pause_task(pb::PauseTaskRequest {
                    task_id: params.task_id,
                })
                .await
                .map(|r| r.into_inner()),
            "resume" => client
                .resume_task(pb::ResumeTaskRequest {
                    task_id: params.task_id,
                })
                .await
                .map(|r| r.into_inner()),
            "reassign" => {
                let agent = params.message.unwrap_or_else(|| "backend".into());
                client
                    .reassign_task(pb::ReassignTaskRequest {
                        task_id: params.task_id,
                        agent_id: agent,
                    })
                    .await
                    .map(|r| r.into_inner())
            }
            other => {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Unknown action '{other}'. Use: pause, resume, reassign"
                ))]));
            }
        };
        match ack {
            Ok(a) => Ok(CallToolResult::success(vec![Content::json(
                serde_json::json!({ "ack": a.success, "message": a.message }),
            )?])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(format!(
                "Intervene failed: {e}"
            ))])),
        }
    }

    #[tool(description = "Review a SwarmX task: see messages, gates, and status")]
    async fn swx_review(
        &self,
        Parameters(params): Parameters<ReviewParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let task_id = params.task_id;
        let mut report = serde_json::Map::new();

        match client
            .get_task(pb::GetTaskRequest {
                task_id: task_id.clone(),
            })
            .await
        {
            Ok(resp) => {
                let t = resp.into_inner();
                report.insert(
                    "task".into(),
                    serde_json::json!({
                        "id": t.id,
                        "title": t.title,
                        "description": t.description,
                        "state": t.state,
                        "agent": t.agent,
                        "tokens_used": t.tokens_used,
                    }),
                );
            }
            Err(e) => {
                return Ok(CallToolResult::error(vec![Content::text(format!(
                    "Failed to get task: {e}"
                ))]));
            }
        }

        match client
            .get_gate_status(pb::GetGateStatusRequest {
                task_id: task_id.clone(),
            })
            .await
        {
            Ok(resp) => {
                let gates: Vec<serde_json::Value> = resp
                    .into_inner()
                    .gates
                    .iter()
                    .map(|g| {
                        serde_json::json!({
                            "gate": g.gate,
                            "status": g.status,
                            "checked_at": g.checked_at,
                        })
                    })
                    .collect();
                report.insert("gates".into(), serde_json::Value::Array(gates));
            }
            Err(_) => {
                report.insert("gates".into(), serde_json::json!([]));
            }
        }

        match client
            .get_task_messages(pb::GetTaskMessagesRequest {
                task_id: task_id.clone(),
                limit: 20,
            })
            .await
        {
            Ok(resp) => {
                let messages: Vec<serde_json::Value> = resp
                    .into_inner()
                    .messages
                    .iter()
                    .map(|m| {
                        serde_json::json!({
                            "from": m.from_agent,
                            "to": m.to_agent,
                            "kind": m.kind,
                            "timestamp": m.timestamp,
                        })
                    })
                    .collect();
                report.insert("messages".into(), serde_json::Value::Array(messages));
            }
            Err(_) => {
                report.insert("messages".into(), serde_json::json!([]));
            }
        }

        Ok(CallToolResult::success(vec![Content::json(
            serde_json::Value::Object(report),
        )?]))
    }

    #[tool(description = "Search SwarmX agent memory for past learnings and patterns")]
    async fn swx_memory_search(
        &self,
        Parameters(params): Parameters<MemorySearchParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let limit = params.limit.unwrap_or(10);
        match client
            .list_episodes(pb::ListEpisodesRequest {
                agent_id: None,
                project_id: params.project,
                limit,
            })
            .await
        {
            Ok(resp) => {
                let query_lower = params.query.to_lowercase();
                let episodes: Vec<serde_json::Value> = resp
                    .into_inner()
                    .episodes
                    .iter()
                    .filter(|e| {
                        e.outcome.to_lowercase().contains(&query_lower)
                            || e.generalizable_lesson
                                .to_lowercase()
                                .contains(&query_lower)
                    })
                    .map(|e| {
                        serde_json::json!({
                            "id": e.id,
                            "task_id": e.task_id,
                            "agent_id": e.agent_id,
                            "outcome": e.outcome,
                            "lesson": e.generalizable_lesson,
                            "created_at": e.created_at,
                        })
                    })
                    .collect();
                Ok(CallToolResult::success(vec![Content::json(
                    serde_json::json!({ "results": episodes }),
                )?]))
            }
            Err(e) => Ok(CallToolResult::error(vec![Content::text(format!(
                "Memory search failed: {e}"
            ))])),
        }
    }

    #[tool(description = "Veto a SwarmX task or lift an existing veto")]
    async fn swx_veto(
        &self,
        Parameters(params): Parameters<VetoParams>,
    ) -> Result<CallToolResult, McpError> {
        let mut client = self.client.clone();
        let revert = params.revert.unwrap_or(false);

        let ack = if revert {
            client
                .lift_veto(pb::LiftVetoRequest {
                    task_id: params.task_id,
                })
                .await
                .map(|r| r.into_inner())
        } else {
            client
                .veto_task(pb::VetoTaskRequest {
                    task_id: params.task_id,
                    reason: Some("Vetoed via MCP".into()),
                })
                .await
                .map(|r| r.into_inner())
        };

        match ack {
            Ok(a) => Ok(CallToolResult::success(vec![Content::json(
                serde_json::json!({
                    "ack": a.success,
                    "message": a.message,
                }),
            )?])),
            Err(e) => Ok(CallToolResult::error(vec![Content::text(format!(
                "Veto operation failed: {e}"
            ))])),
        }
    }
}

// ── ServerHandler implementation ────────────────────────────────────

#[rmcp::tool_handler]
impl ServerHandler for SwxMcpServer {
    fn get_info(&self) -> ServerInfo {
        ServerInfo::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_resources()
                .build(),
        )
        .with_server_info(Implementation::new("swx-mcp", env!("CARGO_PKG_VERSION")))
        .with_instructions(
            "SwarmX MCP server. Provides tools to create/manage tasks, \
             check status, intervene, review, search memory, and veto. \
             Resources expose live swarm state.",
        )
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        let resources = vec![
            RawResource::new("swx://tasks", "Tasks")
                .with_description("List all tasks in the swarm")
                .with_mime_type("application/json")
                .no_annotation(),
            RawResource::new("swx://agents", "Agents")
                .with_description("List all registered agents")
                .with_mime_type("application/json")
                .no_annotation(),
            RawResource::new("swx://skills", "Skills")
                .with_description("List all agent skills")
                .with_mime_type("application/json")
                .no_annotation(),
            RawResource::new("swx://evolution", "Evolution")
                .with_description("List evolution proposals")
                .with_mime_type("application/json")
                .no_annotation(),
        ];
        Ok(ListResourcesResult::with_all_items(resources))
    }

    async fn list_resource_templates(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListResourceTemplatesResult, McpError> {
        let templates = vec![
            RawResourceTemplate::new("swx://memory/{project}", "Agent Memory")
                .with_description("Agent episodic memory for a project")
                .with_mime_type("application/json")
                .no_annotation(),
        ];
        Ok(ListResourceTemplatesResult::with_all_items(templates))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResult, McpError> {
        let uri = request.uri.as_str();
        match uri {
            "swx://tasks" => self.read_tasks_resource().await,
            "swx://agents" => self.read_agents_resource().await,
            "swx://skills" => self.read_skills_resource().await,
            "swx://evolution" => self.read_evolution_resource().await,
            _ if uri.starts_with("swx://memory/") => {
                let project = uri.strip_prefix("swx://memory/").unwrap_or("");
                self.read_memory_resource(project).await
            }
            _ => Err(McpError::resource_not_found(
                "unknown_resource",
                Some(serde_json::json!({ "uri": uri })),
            )),
        }
    }
}

// ── Resource readers ────────────────────────────────────────────────

impl SwxMcpServer {
    async fn read_tasks_resource(&self) -> Result<ReadResourceResult, McpError> {
        let mut client = self.client.clone();
        match client
            .list_tasks(pb::ListTasksRequest {
                project_id: None,
                state_filter: None,
            })
            .await
        {
            Ok(resp) => {
                let mut tasks = Vec::new();
                let mut stream = resp.into_inner();
                while let Ok(Some(t)) =
                    tokio_stream::StreamExt::try_next(&mut stream).await
                {
                    tasks.push(serde_json::json!({
                        "id": t.id,
                        "title": t.title,
                        "description": t.description,
                        "state": t.state,
                        "agent": t.agent,
                        "tokens_used": t.tokens_used,
                        "created_at": t.created_at,
                        "updated_at": t.updated_at,
                    }));
                }
                let text = serde_json::to_string_pretty(&tasks).unwrap_or_default();
                Ok(ReadResourceResult::new(vec![ResourceContents::text(
                    text,
                    "swx://tasks",
                )]))
            }
            Err(e) => Err(McpError::internal_error(
                format!("Failed to list tasks: {e}"),
                None,
            )),
        }
    }

    async fn read_agents_resource(&self) -> Result<ReadResourceResult, McpError> {
        let mut client = self.client.clone();
        match client.agent_list(pb::Empty {}).await {
            Ok(resp) => {
                let agents: Vec<serde_json::Value> = resp
                    .into_inner()
                    .agents
                    .iter()
                    .map(|a| {
                        serde_json::json!({
                            "agent_id": a.agent_id,
                            "pool": a.pool,
                        })
                    })
                    .collect();
                let text = serde_json::to_string_pretty(&agents).unwrap_or_default();
                Ok(ReadResourceResult::new(vec![ResourceContents::text(
                    text,
                    "swx://agents",
                )]))
            }
            Err(e) => Err(McpError::internal_error(
                format!("Failed to list agents: {e}"),
                None,
            )),
        }
    }

    async fn read_skills_resource(&self) -> Result<ReadResourceResult, McpError> {
        let mut client = self.client.clone();
        match client
            .list_skills(pb::ListSkillsRequest { agent_id: None })
            .await
        {
            Ok(resp) => {
                let skills: Vec<serde_json::Value> = resp
                    .into_inner()
                    .skills
                    .iter()
                    .map(|s| {
                        serde_json::json!({
                            "id": s.id,
                            "name": s.name,
                            "description": s.description,
                            "owner": s.owner,
                            "version": s.version,
                            "invocation_count": s.invocation_count,
                        })
                    })
                    .collect();
                let text = serde_json::to_string_pretty(&skills).unwrap_or_default();
                Ok(ReadResourceResult::new(vec![ResourceContents::text(
                    text,
                    "swx://skills",
                )]))
            }
            Err(e) => Err(McpError::internal_error(
                format!("Failed to list skills: {e}"),
                None,
            )),
        }
    }

    async fn read_evolution_resource(&self) -> Result<ReadResourceResult, McpError> {
        let mut client = self.client.clone();
        match client
            .list_evolutions(pb::ListEvolutionsRequest {
                status_filter: None,
                limit: 50,
            })
            .await
        {
            Ok(resp) => {
                let evolutions: Vec<serde_json::Value> = resp
                    .into_inner()
                    .evolutions
                    .iter()
                    .map(|e| {
                        serde_json::json!({
                            "id": e.id,
                            "kind": e.kind,
                            "target": e.target,
                            "reason": e.reason,
                            "safety_tier": e.safety_tier,
                            "status": e.status,
                            "pre_score": e.pre_score,
                            "post_score": e.post_score,
                            "created_at": e.created_at,
                        })
                    })
                    .collect();
                let text =
                    serde_json::to_string_pretty(&evolutions).unwrap_or_default();
                Ok(ReadResourceResult::new(vec![ResourceContents::text(
                    text,
                    "swx://evolution",
                )]))
            }
            Err(e) => Err(McpError::internal_error(
                format!("Failed to list evolutions: {e}"),
                None,
            )),
        }
    }

    async fn read_memory_resource(
        &self,
        project: &str,
    ) -> Result<ReadResourceResult, McpError> {
        let mut client = self.client.clone();
        let project_id = if project.is_empty() {
            None
        } else {
            Some(project.to_string())
        };
        match client
            .list_episodes(pb::ListEpisodesRequest {
                agent_id: None,
                project_id,
                limit: 50,
            })
            .await
        {
            Ok(resp) => {
                let episodes: Vec<serde_json::Value> = resp
                    .into_inner()
                    .episodes
                    .iter()
                    .map(|e| {
                        serde_json::json!({
                            "id": e.id,
                            "task_id": e.task_id,
                            "agent_id": e.agent_id,
                            "outcome": e.outcome,
                            "lesson": e.generalizable_lesson,
                            "created_at": e.created_at,
                        })
                    })
                    .collect();
                let text = serde_json::to_string_pretty(&episodes).unwrap_or_default();
                let uri = format!("swx://memory/{project}");
                Ok(ReadResourceResult::new(vec![ResourceContents::text(
                    text, uri,
                )]))
            }
            Err(e) => Err(McpError::internal_error(
                format!("Failed to list episodes: {e}"),
                None,
            )),
        }
    }
}
