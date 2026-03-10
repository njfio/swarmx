use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::GetGateStatusRequest;

pub async fn status(task_id: &str) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.get_gate_status(GetGateStatusRequest {
        task_id: task_id.to_string(),
    }).await?.into_inner();

    println!("Gate Status for Task: {}", resp.task_id);
    if resp.gates.is_empty() {
        println!("  No gate checks recorded yet.");
    } else {
        for entry in &resp.gates {
            let icon = match entry.status.as_str() {
                "passed" => "PASS",
                "failed" => "FAIL",
                "skipped" => "SKIP",
                _ => "????",
            };
            println!("  [{}] {} ({})", icon, entry.gate, entry.checked_at);
            if entry.status == "failed" && !entry.output.is_empty() {
                // Show first 3 lines of failure output
                for line in entry.output.lines().take(3) {
                    println!("        {}", line);
                }
            }
        }
    }

    Ok(())
}
