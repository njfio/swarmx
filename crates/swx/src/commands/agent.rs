use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;
use serde::Serialize;

#[derive(Serialize)]
pub struct AgentEntry {
    pub agent_id: String,
    pub pool: String,
}

#[derive(Serialize)]
pub struct AgentListOutput {
    pub agents: Vec<AgentEntry>,
}

#[derive(Serialize)]
pub struct AgentShowOutput {
    pub agent_id: String,
    pub pool: String,
}

pub async fn list(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.agent_list(Empty {}).await?.into_inner();

    let output = AgentListOutput {
        agents: resp
            .agents
            .into_iter()
            .map(|a| AgentEntry {
                agent_id: a.agent_id,
                pool: a.pool,
            })
            .collect(),
    };

    format.print(&output, |o| {
        if o.agents.is_empty() {
            println!("No agents registered.");
        } else {
            println!("{:<20}  POOL", "AGENT ID");
            println!("{}", "-".repeat(40));
            for a in &o.agents {
                println!("{:<20}  {}", a.agent_id, a.pool);
            }
        }
    });

    Ok(())
}

pub async fn show(agent_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.agent_list(Empty {}).await?.into_inner();

    // Normalize agent_id: strip leading '@' for comparison
    let normalized = agent_id.trim_start_matches('@');

    let found = resp
        .agents
        .into_iter()
        .find(|a| a.agent_id.trim_start_matches('@') == normalized);

    match found {
        Some(a) => {
            let output = AgentShowOutput {
                agent_id: a.agent_id,
                pool: a.pool,
            };
            format.print(&output, |o| {
                println!("Agent: {}", o.agent_id);
                println!("  Pool: {}", o.pool);
            });
        }
        None => {
            format.print_error(&format!("Agent '{}' not found", agent_id));
            std::process::exit(1);
        }
    }

    Ok(())
}
