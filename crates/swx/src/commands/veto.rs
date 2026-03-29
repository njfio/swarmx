use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use serde::Serialize;

#[derive(Serialize)]
struct AckOutput {
    success: bool,
    message: String,
}

pub async fn hold(task_id: &str, reason: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    match client
        .veto_task(crate::pb::VetoTaskRequest {
            task_id: task_id.to_string(),
            reason: reason.map(|r| r.to_string()),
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

pub async fn lift(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    match client
        .lift_veto(crate::pb::LiftVetoRequest {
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
