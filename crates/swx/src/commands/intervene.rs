use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use serde::Serialize;

#[derive(Serialize)]
struct AckOutput {
    success: bool,
    message: String,
}

pub async fn pause(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    match client
        .pause_task(crate::pb::PauseTaskRequest {
            task_id: task_id.to_string(),
        })
        .await
    {
        Ok(resp) => {
            let resp = resp.into_inner();
            let output = AckOutput {
                success: resp.success,
                message: resp.message,
            };
            format.print(&output, |o| println!("{}", o.message));
        }
        Err(status) => {
            format.print_error(status.message());
            std::process::exit(1);
        }
    }
    Ok(())
}

pub async fn resume(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    match client
        .resume_task(crate::pb::ResumeTaskRequest {
            task_id: task_id.to_string(),
        })
        .await
    {
        Ok(resp) => {
            let resp = resp.into_inner();
            let output = AckOutput {
                success: resp.success,
                message: resp.message,
            };
            format.print(&output, |o| println!("{}", o.message));
        }
        Err(status) => {
            format.print_error(status.message());
            std::process::exit(1);
        }
    }
    Ok(())
}

pub async fn reassign(task_id: &str, agent_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    // Strip leading '@' from agent_id before sending
    let normalized_agent = agent_id.trim_start_matches('@').to_string();

    match client
        .reassign_task(crate::pb::ReassignTaskRequest {
            task_id: task_id.to_string(),
            agent_id: normalized_agent,
        })
        .await
    {
        Ok(resp) => {
            let resp = resp.into_inner();
            let output = AckOutput {
                success: resp.success,
                message: resp.message,
            };
            format.print(&output, |o| println!("{}", o.message));
        }
        Err(status) => {
            format.print_error(status.message());
            std::process::exit(1);
        }
    }
    Ok(())
}
