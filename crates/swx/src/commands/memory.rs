use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::ListEpisodesRequest;
use serde::Serialize;

#[derive(Serialize)]
pub struct EpisodeEntryOutput {
    pub id: String,
    pub task_id: String,
    pub agent_id: String,
    pub outcome: String,
    pub created_at: String,
    pub generalizable_lesson: String,
}

#[derive(Serialize)]
pub struct EpisodeListOutput {
    pub episodes: Vec<EpisodeEntryOutput>,
}

pub async fn show(
    agent: Option<&str>,
    project: Option<&str>,
    limit: u32,
    format: OutputFormat,
) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .list_episodes(ListEpisodesRequest {
            agent_id: agent.map(|s| s.to_string()),
            project_id: project.map(|s| s.to_string()),
            limit,
        })
        .await?
        .into_inner();

    let output = EpisodeListOutput {
        episodes: resp
            .episodes
            .into_iter()
            .map(|ep| EpisodeEntryOutput {
                id: ep.id,
                task_id: ep.task_id,
                agent_id: ep.agent_id,
                outcome: ep.outcome,
                created_at: ep.created_at,
                generalizable_lesson: ep.generalizable_lesson,
            })
            .collect(),
    };

    format.print(&output, |o| {
        if o.episodes.is_empty() {
            println!("No episodes found.");
        } else {
            println!(
                "{:<26}  {:<26}  {:<12}  {:<8}  LESSON",
                "ID", "TASK ID", "AGENT", "OUTCOME"
            );
            println!("{}", "-".repeat(120));
            for ep in &o.episodes {
                let outcome_short = if ep.outcome.len() > 8 {
                    format!("{}...", &ep.outcome[..5])
                } else {
                    ep.outcome.clone()
                };
                let lesson = if ep.generalizable_lesson.is_empty() {
                    "(none)".to_string()
                } else if ep.generalizable_lesson.len() > 50 {
                    format!("{}...", &ep.generalizable_lesson[..47])
                } else {
                    ep.generalizable_lesson.clone()
                };
                println!(
                    "{:<26}  {:<26}  {:<12}  {:<8}  {}",
                    ep.id, ep.task_id, ep.agent_id, outcome_short, lesson
                );
            }
        }
    });

    Ok(())
}
