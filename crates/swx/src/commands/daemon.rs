use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;

pub async fn status() -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running? Start with: swxd"))?;

    let resp = client.daemon_status(Empty {}).await?.into_inner();

    println!("SwarmX Daemon Status");
    println!("  Running:        {}", if resp.running { "yes" } else { "no" });
    println!("  Uptime:         {}s", resp.uptime_seconds);
    println!("  Active agents:  {}", resp.active_agents);
    println!("  Active tasks:   {}", resp.active_tasks);
    println!("  Session tokens: {}", resp.session_tokens);

    Ok(())
}
