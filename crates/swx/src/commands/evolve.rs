use crate::output::OutputFormat;
use crate::pb;
use serde::Serialize;

pub async fn status(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;

    // Fetch proposed evolutions
    let proposed = client
        .list_evolutions(pb::ListEvolutionsRequest {
            status_filter: Some("proposed".into()),
            limit: 50,
        })
        .await?
        .into_inner();

    // Fetch testing evolutions
    let testing = client
        .list_evolutions(pb::ListEvolutionsRequest {
            status_filter: Some("testing".into()),
            limit: 50,
        })
        .await?
        .into_inner();

    let mut all: Vec<_> = proposed
        .evolutions
        .into_iter()
        .chain(testing.evolutions.into_iter())
        .collect();
    all.sort_by(|a, b| b.created_at.cmp(&a.created_at));

    let entries: Vec<EvolutionListEntry> = all
        .iter()
        .map(|e| EvolutionListEntry {
            id: &e.id,
            kind: &e.kind,
            target: &e.target,
            safety_tier: &e.safety_tier,
            status: &e.status,
            pre_score: e.pre_score,
            created_at: &e.created_at,
        })
        .collect();

    format.print(&entries, |entries| {
        if entries.is_empty() {
            println!("No pending evolutions.");
            return;
        }
        println!(
            "{:<14} {:<16} {:<20} {:<18} {:<10} {:<6} CREATED",
            "ID", "KIND", "TARGET", "SAFETY", "STATUS", "SCORE"
        );
        for e in entries {
            println!(
                "{:<14} {:<16} {:<20} {:<18} {:<10} {:<6.2} {}",
                e.id, e.kind, e.target, e.safety_tier, e.status, e.pre_score, e.created_at
            );
        }
    });

    Ok(())
}

pub async fn show(evolution_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .get_evolution(pb::GetEvolutionRequest {
            evolution_id: evolution_id.into(),
        })
        .await?
        .into_inner();

    let detail = EvolutionDetail {
        id: &resp.id,
        kind: &resp.kind,
        target: &resp.target,
        diff: &resp.diff,
        reason: &resp.reason,
        source_episodes: &resp.source_episodes,
        safety_tier: &resp.safety_tier,
        status: &resp.status,
        pre_score: resp.pre_score,
        post_score: resp.post_score,
        created_at: &resp.created_at,
        applied_at: resp.applied_at.as_deref(),
    };

    format.print(&detail, |d| {
        println!("Evolution: {}", d.id);
        println!("Kind:      {}", d.kind);
        println!("Target:    {}", d.target);
        println!("Status:    {}", d.status);
        println!("Safety:    {}", d.safety_tier);
        println!(
            "Score:     {:.2}{}",
            d.pre_score,
            d.post_score
                .map(|s| format!(" → {:.2}", s))
                .unwrap_or_default()
        );
        println!("Reason:    {}", d.reason);
        println!("Episodes:  {}", d.source_episodes);
        println!("Created:   {}", d.created_at);
        if let Some(applied) = d.applied_at {
            println!("Applied:   {}", applied);
        }
        println!("\n--- Diff ---");
        println!("{}", d.diff);
    });

    Ok(())
}

pub async fn approve(evolution_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .approve_evolution(pb::ApproveEvolutionRequest {
            evolution_id: evolution_id.into(),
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

pub async fn reject(evolution_id: &str, reason: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .reject_evolution(pb::RejectEvolutionRequest {
            evolution_id: evolution_id.into(),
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

pub async fn rollback(evolution_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .rollback_evolution(pb::RollbackEvolutionRequest {
            evolution_id: evolution_id.into(),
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

pub async fn history(limit: u32, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = connect().await?;
    let resp = client
        .list_evolutions(pb::ListEvolutionsRequest {
            status_filter: None,
            limit,
        })
        .await?
        .into_inner();

    let entries: Vec<EvolutionListEntry> = resp
        .evolutions
        .iter()
        .map(|e| EvolutionListEntry {
            id: &e.id,
            kind: &e.kind,
            target: &e.target,
            safety_tier: &e.safety_tier,
            status: &e.status,
            pre_score: e.pre_score,
            created_at: &e.created_at,
        })
        .collect();

    format.print(&entries, |entries| {
        if entries.is_empty() {
            println!("No evolutions recorded.");
            return;
        }
        println!(
            "{:<14} {:<16} {:<20} {:<18} {:<12} {:<6} CREATED",
            "ID", "KIND", "TARGET", "SAFETY", "STATUS", "SCORE"
        );
        for e in entries {
            println!(
                "{:<14} {:<16} {:<20} {:<18} {:<12} {:<6.2} {}",
                e.id, e.kind, e.target, e.safety_tier, e.status, e.pre_score, e.created_at
            );
        }
    });

    Ok(())
}

async fn connect() -> anyhow::Result<pb::swarm_x_client::SwarmXClient<tonic::transport::Channel>> {
    pb::swarm_x_client::SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|e| anyhow::anyhow!("failed to connect to swxd: {}", e))
}

#[derive(Serialize)]
struct EvolutionListEntry<'a> {
    id: &'a str,
    kind: &'a str,
    target: &'a str,
    safety_tier: &'a str,
    status: &'a str,
    pre_score: f64,
    created_at: &'a str,
}

#[derive(Serialize)]
struct EvolutionDetail<'a> {
    id: &'a str,
    kind: &'a str,
    target: &'a str,
    diff: &'a str,
    reason: &'a str,
    source_episodes: &'a str,
    safety_tier: &'a str,
    status: &'a str,
    pre_score: f64,
    post_score: Option<f64>,
    created_at: &'a str,
    applied_at: Option<&'a str>,
}

#[derive(Serialize)]
struct AckResult<'a> {
    success: bool,
    message: &'a str,
}
