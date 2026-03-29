use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::{CancelTaskRequest, CreateTaskRequest, GetTaskRequest, ListTasksRequest};
use serde::Serialize;

fn format_tokens(tokens: u64) -> String {
    if tokens >= 1_000_000 {
        format!("{:.1}M", tokens as f64 / 1_000_000.0)
    } else if tokens >= 1_000 {
        format!("{:.1}K", tokens as f64 / 1_000.0)
    } else {
        format!("{}", tokens)
    }
}
use tokio_stream::StreamExt;

#[derive(Serialize)]
pub struct CreateOutput {
    pub task_id: String,
    pub state: String,
}

#[derive(Serialize)]
pub struct TaskShowOutput {
    pub id: String,
    pub title: String,
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state_reason: Option<String>,
    pub agent: Option<String>,
    pub tokens_used: u64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize)]
pub struct TaskListOutput {
    pub tasks: Vec<TaskShowOutput>,
}

#[derive(Serialize)]
pub struct CancelOutput {
    pub id: String,
    pub state: String,
}

pub async fn create(
    description: &str,
    project_path: &str,
    format: OutputFormat,
) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .create_task(CreateTaskRequest {
            description: description.to_string(),
            project_id: String::new(),
            title: None,
            project_path: project_path.to_string(),
        })
        .await?
        .into_inner();

    let output = CreateOutput {
        task_id: resp.task_id,
        state: resp.state,
    };

    format.print(&output, |o| {
        println!("Task created: {}", o.task_id);
        println!("State: {}", o.state);
        println!();
        println!("Watch with: swx watch {}", o.task_id);
    });

    Ok(())
}

pub async fn show(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .get_task(GetTaskRequest {
            task_id: task_id.to_string(),
        })
        .await?
        .into_inner();

    let output = TaskShowOutput {
        id: resp.id,
        title: resp.title,
        state: resp.state,
        state_reason: resp.state_reason,
        agent: resp.agent,
        tokens_used: resp.tokens_used,
        created_at: resp.created_at,
        updated_at: resp.updated_at,
    };

    format.print(&output, |o| {
        println!("Task: {}", o.id);
        println!("  Title:       {}", o.title);
        println!("  State:       {}", o.state);
        if let Some(ref reason) = o.state_reason {
            println!("  Reason:      {}", reason);
        }
        println!(
            "  Agent:       {}",
            o.agent.as_deref().unwrap_or("unassigned")
        );
        println!("  Tokens used: {}", o.tokens_used);
        println!("  Created:     {}", o.created_at);
        println!("  Updated:     {}", o.updated_at);
        // Show actionable hints for states that need attention
        match o.state.as_str() {
            "arbiter_hold" => {
                println!();
                println!("  Actions:");
                println!("    Resume:  swx veto lift {}", o.id);
                println!("    Cancel:  swx task cancel {}", o.id);
            }
            "blocked" => {
                println!();
                println!("  Actions:");
                println!("    Cancel:  swx task cancel {}", o.id);
            }
            _ => {}
        }
    });

    Ok(())
}

pub async fn list(state_filter: Option<String>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let mut stream = client
        .list_tasks(ListTasksRequest {
            project_id: None,
            state_filter,
        })
        .await?
        .into_inner();

    let mut tasks: Vec<TaskShowOutput> = Vec::new();
    while let Some(resp) = stream.next().await {
        let resp = resp?;
        tasks.push(TaskShowOutput {
            id: resp.id,
            title: resp.title,
            state: resp.state,
            state_reason: resp.state_reason,
            agent: resp.agent,
            tokens_used: resp.tokens_used,
            created_at: resp.created_at,
            updated_at: resp.updated_at,
        });
    }

    let output = TaskListOutput { tasks };

    format.print(&output, |o| {
        if o.tasks.is_empty() {
            println!("No tasks found.");
        } else {
            println!("{:<26}  {:<20}  {:<16}  AGENT", "ID", "TITLE", "STATE");
            println!("{}", "-".repeat(80));
            for t in &o.tasks {
                let title = if t.title.chars().count() > 20 {
                    format!("{}...", t.title.chars().take(17).collect::<String>())
                } else {
                    t.title.clone()
                };
                println!(
                    "{:<26}  {:<20}  {:<16}  {}",
                    t.id,
                    title,
                    t.state,
                    t.agent.as_deref().unwrap_or("-")
                );
            }

            // Summary footer with state counts
            let mut state_counts: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
            let mut total_tokens: u64 = 0;
            for t in &o.tasks {
                *state_counts.entry(t.state.clone()).or_default() += 1;
                total_tokens += t.tokens_used;
            }
            println!("{}", "-".repeat(80));
            let summary: Vec<String> = state_counts.iter()
                .map(|(state, count)| format!("{}: {}", state, count))
                .collect();
            println!("{} tasks | {} | tokens: {}",
                o.tasks.len(),
                summary.join(", "),
                format_tokens(total_tokens),
            );

            // Call out arbiter_hold tasks that need attention
            let arbiter_count = state_counts.get("arbiter_hold").copied().unwrap_or(0);
            if arbiter_count > 0 {
                println!();
                println!("  {} task(s) in arbiter_hold — use 'swx task list --state arbiter_hold' to see details", arbiter_count);
                println!("  Resume with: swx veto lift <task-id>");
                println!("  Cancel with: swx task cancel <task-id>");
            }
        }
    });

    Ok(())
}

pub async fn cancel(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .cancel_task(CancelTaskRequest {
            task_id: task_id.to_string(),
        })
        .await?
        .into_inner();

    let output = CancelOutput {
        id: resp.id,
        state: resp.state,
    };

    format.print(&output, |o| {
        println!("Task {} cancelled (state: {})", o.id, o.state);
    });

    Ok(())
}
