use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::{CreateTaskRequest, GetTaskRequest};

pub async fn create(description: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    println!("Creating task...");

    let resp = client.create_task(CreateTaskRequest {
        description: description.to_string(),
        project_id: String::new(), // Will use default
        title: None,
    }).await?.into_inner();

    println!("Task created: {}", resp.task_id);
    println!("State: {}", resp.state);
    println!();
    println!("Watch with: swx watch {}", resp.task_id);

    Ok(())
}

pub async fn show(task_id: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.get_task(GetTaskRequest {
        task_id: task_id.to_string(),
    }).await?.into_inner();

    println!("Task: {}", resp.id);
    println!("  Title:       {}", resp.title);
    println!("  State:       {}", resp.state);
    println!("  Agent:       {}", resp.agent.unwrap_or_else(|| "unassigned".into()));
    println!("  Tokens used: {}", resp.tokens_used);
    println!("  Created:     {}", resp.created_at);
    println!("  Updated:     {}", resp.updated_at);

    Ok(())
}
