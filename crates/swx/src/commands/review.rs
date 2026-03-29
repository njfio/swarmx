use crate::output::OutputFormat;
use crate::pb;
use serde::Serialize;

pub async fn show(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;

    // Fetch task details
    let task = client
        .get_task(pb::GetTaskRequest {
            task_id: task_id.into(),
        })
        .await?
        .into_inner();

    // Fetch gate results
    let gates = client
        .get_gate_status(pb::GetGateStatusRequest {
            task_id: task_id.into(),
        })
        .await?
        .into_inner();

    // Fetch recent messages
    let messages = client
        .get_task_messages(pb::GetTaskMessagesRequest {
            task_id: task_id.into(),
            limit: 20,
        })
        .await?
        .into_inner();

    let review = ReviewView {
        task_id: &task.id,
        title: &task.title,
        description: &task.description,
        state: &task.state,
        agent: task.agent.as_deref(),
        tokens_used: task.tokens_used,
        created_at: &task.created_at,
        updated_at: &task.updated_at,
        gates: gates
            .gates
            .iter()
            .map(|g| GateEntry {
                gate: &g.gate,
                status: &g.status,
                output: &g.output,
                checked_at: &g.checked_at,
            })
            .collect(),
        messages: messages
            .messages
            .iter()
            .map(|m| MessageEntry {
                from: &m.from_agent,
                to: &m.to_agent,
                kind: &m.kind,
                payload_summary: truncate(&m.payload, 120),
                timestamp: &m.timestamp,
            })
            .collect(),
    };

    format.print(&review, |r| {
        println!("=== Task Review: {} ===", r.task_id);
        println!("Title:   {}", r.title);
        println!("State:   {}", r.state);
        if let Some(agent) = r.agent {
            println!("Agent:   {}", agent);
        }
        println!("Tokens:  {}", r.tokens_used);
        println!("Created: {}", r.created_at);
        println!("Updated: {}", r.updated_at);
        println!("\nDescription:\n  {}", r.description);

        if !r.gates.is_empty() {
            println!("\n--- Gate Results ---");
            for g in &r.gates {
                println!("  {} — {} ({})", g.gate, g.status, g.checked_at);
                if !g.output.is_empty() {
                    println!("    {}", g.output);
                }
            }
        } else {
            println!("\n--- No gate results ---");
        }

        if !r.messages.is_empty() {
            println!("\n--- Recent Messages ({}) ---", r.messages.len());
            for m in &r.messages {
                println!("  [{}] {} → {} ({})", m.timestamp, m.from, m.to, m.kind);
                println!("    {}", m.payload_summary);
            }
        } else {
            println!("\n--- No messages ---");
        }
    });

    Ok(())
}

pub async fn approve(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .approve_task_review(pb::ApproveTaskReviewRequest {
            task_id: task_id.into(),
        })
        .await?
        .into_inner();

    format.print(
        &AckResult {
            success: resp.success,
            message: &resp.message,
        },
        |r| {
            println!("{}", r.message);
        },
    );

    Ok(())
}

pub async fn reject(task_id: &str, reason: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .reject_task_review(pb::RejectTaskReviewRequest {
            task_id: task_id.into(),
            reason: reason.into(),
        })
        .await?
        .into_inner();

    format.print(
        &AckResult {
            success: resp.success,
            message: &resp.message,
        },
        |r| {
            println!("{}", r.message);
        },
    );

    Ok(())
}

async fn connect() -> anyhow::Result<pb::swarm_x_client::SwarmXClient<tonic::transport::Channel>> {
    pb::swarm_x_client::SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|e| anyhow::anyhow!("failed to connect to swxd: {}", e))
}

fn truncate(s: &str, max: usize) -> String {
    if s.len() <= max {
        s.to_string()
    } else {
        format!("{}...", &s[..max])
    }
}

#[derive(Serialize)]
struct ReviewView<'a> {
    task_id: &'a str,
    title: &'a str,
    description: &'a str,
    state: &'a str,
    agent: Option<&'a str>,
    tokens_used: u64,
    created_at: &'a str,
    updated_at: &'a str,
    gates: Vec<GateEntry<'a>>,
    messages: Vec<MessageEntry<'a>>,
}

#[derive(Serialize)]
struct GateEntry<'a> {
    gate: &'a str,
    status: &'a str,
    output: &'a str,
    checked_at: &'a str,
}

#[derive(Serialize)]
struct MessageEntry<'a> {
    from: &'a str,
    to: &'a str,
    kind: &'a str,
    payload_summary: String,
    timestamp: &'a str,
}

#[derive(Serialize)]
struct AckResult<'a> {
    success: bool,
    message: &'a str,
}
