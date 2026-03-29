use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::GetGateStatusRequest;
use serde::Serialize;

#[derive(Serialize)]
pub struct GateEntry {
    pub gate: String,
    pub status: String,
    pub output: String,
    pub checked_at: String,
}

#[derive(Serialize)]
pub struct GateStatusOutput {
    pub task_id: String,
    pub gates: Vec<GateEntry>,
}

pub async fn status(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .get_gate_status(GetGateStatusRequest {
            task_id: task_id.to_string(),
        })
        .await?
        .into_inner();

    let output = GateStatusOutput {
        task_id: resp.task_id,
        gates: resp
            .gates
            .into_iter()
            .map(|entry| GateEntry {
                gate: entry.gate,
                status: entry.status,
                output: entry.output,
                checked_at: entry.checked_at,
            })
            .collect(),
    };

    format.print(&output, |o| {
        println!("Gate Status for Task: {}", o.task_id);
        if o.gates.is_empty() {
            println!("  No gate checks recorded yet.");
        } else {
            for entry in &o.gates {
                let icon = match entry.status.as_str() {
                    "passed" => "PASS",
                    "failed" => "FAIL",
                    "skipped" => "SKIP",
                    _ => "????",
                };
                println!("  [{}] {} ({})", icon, entry.gate, entry.checked_at);
                if entry.status == "failed" && !entry.output.is_empty() {
                    for line in entry.output.lines().take(3) {
                        println!("        {}", line);
                    }
                }
            }
        }
    });

    Ok(())
}
