use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;
use serde::Serialize;

#[derive(Serialize)]
pub struct DaemonStatusOutput {
    pub running: bool,
    pub uptime_seconds: u64,
    pub active_agents: u32,
    pub active_tasks: u32,
    pub session_tokens: u64,
}

pub async fn status(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| {
            anyhow::anyhow!("Cannot connect to swxd. Is the daemon running? Start with: swxd")
        })?;

    let resp = client.daemon_status(Empty {}).await?.into_inner();

    let output = DaemonStatusOutput {
        running: resp.running,
        uptime_seconds: resp.uptime_seconds,
        active_agents: resp.active_agents,
        active_tasks: resp.active_tasks,
        session_tokens: resp.session_tokens,
    };

    format.print(&output, |o| {
        println!("SwarmX Daemon Status");
        println!("  Running:        {}", if o.running { "yes" } else { "no" });
        println!("  Uptime:         {}s", o.uptime_seconds);
        println!("  Active agents:  {}", o.active_agents);
        println!("  Active tasks:   {}", o.active_tasks);
        println!("  Session tokens: {}", o.session_tokens);
    });

    Ok(())
}
