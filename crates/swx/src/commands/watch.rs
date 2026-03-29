use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::WatchTaskRequest;
use tokio_stream::StreamExt;

pub async fn watch(target: &str, _format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    println!("Watching task {}...", target);
    println!("(Ctrl+C to detach)\n");

    let mut stream = client
        .watch_task(WatchTaskRequest {
            task_id: target.to_string(),
        })
        .await?
        .into_inner();

    while let Some(event) = stream.next().await {
        match event {
            Ok(ev) => {
                println!(
                    "[{}] {} | {} | {}",
                    ev.timestamp.chars().take(19).collect::<String>(),
                    ev.agent_id,
                    ev.kind,
                    truncate(&ev.data, 120),
                );
            }
            Err(e) => {
                eprintln!("Stream error: {}", e);
                break;
            }
        }
    }

    println!("\nStream ended.");
    Ok(())
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}...", s.chars().take(max).collect::<String>())
    }
}
