use crate::output::OutputFormat;
use serde::{Deserialize, Serialize};

fn base_url() -> String {
    std::env::var("SWX_HTTP_ADDR").unwrap_or_else(|_| "http://127.0.0.1:3000".into())
}

// ── Response types (match what the HTTP API returns) ─────────────────────────

#[derive(Deserialize, Serialize, Debug)]
pub struct LibraryEntry {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub summary: String,
    pub status: String,
    pub source_evolution_id: Option<String>,
    pub source_project_id: Option<String>,
    pub adoption_count: u32,
    pub created_at: String,
    pub promoted_at: Option<String>,
    pub retired_at: Option<String>,
}

#[derive(Deserialize, Serialize, Debug)]
pub struct LibraryStats {
    pub total: u32,
    pub active: u32,
    pub retired: u32,
    pub rejected: u32,
    pub total_adoptions: u32,
}

#[derive(Deserialize, Serialize, Debug)]
pub struct Principle {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub summary: String,
    pub adoption_count: u32,
    pub created_at: String,
}

#[derive(Deserialize, Serialize, Debug)]
pub struct AdoptionRecord {
    pub project_id: String,
    pub entry_id: String,
    pub adopted_at: String,
}

#[derive(Deserialize, Serialize, Debug)]
struct AckResult {
    success: bool,
    message: String,
}

// ── Commands ─────────────────────────────────────────────────────────────────

pub async fn list(
    kind: Option<&str>,
    status: Option<&str>,
    format: OutputFormat,
) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let mut url = format!("{}/api/library", base_url());

    let mut params: Vec<(&str, &str)> = Vec::new();
    if let Some(k) = kind {
        params.push(("kind", k));
    }
    if let Some(s) = status {
        params.push(("status", s));
    }
    if !params.is_empty() {
        url.push('?');
        let qs: Vec<String> = params.iter().map(|(k, v)| format!("{}={}", k, v)).collect();
        url.push_str(&qs.join("&"));
    }

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let entries: Vec<LibraryEntry> = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&entries, |entries| {
        if entries.is_empty() {
            println!("No library entries found.");
            return;
        }
        println!(
            "{:<14} {:<16} {:<10} {:<6} {}",
            "ID", "KIND", "STATUS", "ADOPT", "TITLE"
        );
        for e in entries {
            println!(
                "{:<14} {:<16} {:<10} {:<6} {}",
                e.id, e.kind, e.status, e.adoption_count, e.title
            );
        }
    });

    Ok(())
}

pub async fn show(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let url = format!("{}/api/library/{}", base_url(), entry_id);

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let entry: LibraryEntry = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&entry, |e| {
        println!("ID:         {}", e.id);
        println!("Kind:       {}", e.kind);
        println!("Title:      {}", e.title);
        println!("Status:     {}", e.status);
        println!("Adoptions:  {}", e.adoption_count);
        println!("Summary:    {}", e.summary);
        if let Some(ref eid) = e.source_evolution_id {
            println!("Evolution:  {}", eid);
        }
        if let Some(ref pid) = e.source_project_id {
            println!("Project:    {}", pid);
        }
        println!("Created:    {}", e.created_at);
        if let Some(ref promoted) = e.promoted_at {
            println!("Promoted:   {}", promoted);
        }
        if let Some(ref retired) = e.retired_at {
            println!("Retired:    {}", retired);
        }
    });

    Ok(())
}

pub async fn stats(format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let url = format!("{}/api/library/stats", base_url());

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let stats: LibraryStats = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&stats, |s| {
        println!("Total entries:    {}", s.total);
        println!("Active:           {}", s.active);
        println!("Retired:          {}", s.retired);
        println!("Rejected:         {}", s.rejected);
        println!("Total adoptions:  {}", s.total_adoptions);
    });

    Ok(())
}

pub async fn principles(all: bool, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let mut url = format!("{}/api/library/principles", base_url());
    if all {
        url.push_str("?all=true");
    }

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let principles: Vec<Principle> = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&principles, |principles| {
        if principles.is_empty() {
            println!("No principles found.");
            return;
        }
        println!(
            "{:<14} {:<16} {:<6} {}",
            "ID", "KIND", "ADOPT", "TITLE"
        );
        for p in principles {
            println!(
                "{:<14} {:<16} {:<6} {}",
                p.id, p.kind, p.adoption_count, p.title
            );
        }
    });

    Ok(())
}

pub async fn retire(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let url = format!("{}/api/library/{}/retire", base_url(), entry_id);

    let resp = client
        .post(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let ack: AckResult = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&ack, |r| {
        println!("{}", r.message);
    });

    Ok(())
}

pub async fn promote(evolution_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let url = format!("{}/api/library/{}/promote", base_url(), evolution_id);

    let resp = client
        .post(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let ack: AckResult = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&ack, |r| {
        println!("{}", r.message);
    });

    Ok(())
}

pub async fn reject(entry_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let url = format!("{}/api/library/{}/reject", base_url(), entry_id);

    let resp = client
        .post(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let ack: AckResult = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&ack, |r| {
        println!("{}", r.message);
    });

    Ok(())
}

pub async fn adoptions(project: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    let project_segment = project.unwrap_or("_all");
    let url = format!("{}/api/library/adoptions/{}", base_url(), project_segment);

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("failed to reach swxd: {}", e))?;

    if !resp.status().is_success() {
        let status_code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        anyhow::bail!("HTTP {}: {}", status_code, body);
    }

    let records: Vec<AdoptionRecord> = resp
        .json()
        .await
        .map_err(|e| anyhow::anyhow!("failed to parse response: {}", e))?;

    format.print(&records, |records| {
        if records.is_empty() {
            println!("No adoption records found.");
            return;
        }
        println!("{:<26} {:<14} {}", "PROJECT", "ENTRY", "ADOPTED AT");
        for r in records {
            println!("{:<26} {:<14} {}", r.project_id, r.entry_id, r.adopted_at);
        }
    });

    Ok(())
}
