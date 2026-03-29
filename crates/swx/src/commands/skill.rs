use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::{GetSkillRequest, ListSkillsRequest};
use serde::Serialize;

#[derive(Serialize)]
pub struct SkillEntryOutput {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub version: u32,
    pub invocation_count: u32,
}

#[derive(Serialize)]
pub struct SkillListOutput {
    pub skills: Vec<SkillEntryOutput>,
}

#[derive(Serialize)]
pub struct SkillShowOutput {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub version: u32,
    pub body: String,
}

pub async fn list(agent: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .list_skills(ListSkillsRequest {
            agent_id: agent.map(|s| s.to_string()),
        })
        .await?
        .into_inner();

    let output = SkillListOutput {
        skills: resp
            .skills
            .into_iter()
            .map(|s| SkillEntryOutput {
                id: s.id,
                name: s.name,
                description: s.description,
                owner: s.owner,
                version: s.version,
                invocation_count: s.invocation_count,
            })
            .collect(),
    };

    format.print(&output, |o| {
        if o.skills.is_empty() {
            println!("No skills found.");
        } else {
            println!("{:<30}  {:<25}  {:<15}  DESCRIPTION", "ID", "NAME", "OWNER");
            println!("{}", "-".repeat(100));
            for s in &o.skills {
                let desc = if s.description.len() > 50 {
                    format!("{}...", &s.description[..47])
                } else {
                    s.description.clone()
                };
                println!("{:<30}  {:<25}  {:<15}  {}", s.id, s.name, s.owner, desc);
            }
        }
    });

    Ok(())
}

pub async fn show(skill_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client
        .get_skill(GetSkillRequest {
            skill_id: skill_id.to_string(),
        })
        .await?
        .into_inner();

    let output = SkillShowOutput {
        id: resp.id,
        name: resp.name,
        description: resp.description,
        owner: resp.owner,
        version: resp.version,
        body: resp.body,
    };

    format.print(&output, |o| {
        println!("Skill: {}", o.id);
        println!("  Name:        {}", o.name);
        println!("  Description: {}", o.description);
        println!("  Owner:       {}", o.owner);
        println!("  Version:     {}", o.version);
        println!();
        println!("--- Body ---");
        println!("{}", o.body);
    });

    Ok(())
}
