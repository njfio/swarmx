use anyhow::{Context, Result};
use reqwest::header::{self, HeaderMap, HeaderValue};
use serde::de::DeserializeOwned;
use tracing::{debug, warn};

use crate::issues::{IssueComment, IssueRequest, IssueResponse};
use crate::pr::{PrRequest, PrResponse};

/// GitHub REST API client for SwarmX integration.
///
/// Handles PR creation/management, issue sync, and label operations.
/// Authentication via personal access token (from `GITHUB_TOKEN` env var
/// or `.swx/project.toml` config).
#[derive(Clone)]
pub struct GitHubClient {
    client: reqwest::Client,
    owner: String,
    repo: String,
    base_url: String,
}

impl GitHubClient {
    /// Create a new client from explicit parameters.
    pub fn new(token: &str, owner: &str, repo: &str) -> Result<Self> {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {token}"))
                .context("invalid token characters")?,
        );
        headers.insert(
            header::ACCEPT,
            HeaderValue::from_static("application/vnd.github+json"),
        );
        headers.insert(
            "X-GitHub-Api-Version",
            HeaderValue::from_static("2022-11-28"),
        );
        headers.insert(header::USER_AGENT, HeaderValue::from_static("swarmx/0.1"));

        let client = reqwest::Client::builder()
            .default_headers(headers)
            .build()
            .context("failed to build HTTP client")?;

        Ok(Self {
            client,
            owner: owner.to_string(),
            repo: repo.to_string(),
            base_url: "https://api.github.com".to_string(),
        })
    }

    /// Create a client from the `GITHUB_TOKEN` env var.
    pub fn from_env(owner: &str, repo: &str) -> Result<Self> {
        let token =
            std::env::var("GITHUB_TOKEN").context("GITHUB_TOKEN environment variable not set")?;
        Self::new(&token, owner, repo)
    }

    fn repo_url(&self, path: &str) -> String {
        format!(
            "{}/repos/{}/{}/{}",
            self.base_url, self.owner, self.repo, path
        )
    }

    async fn post_json<T: DeserializeOwned>(
        &self,
        url: &str,
        body: &impl serde::Serialize,
    ) -> Result<T> {
        let resp = self
            .client
            .post(url)
            .json(body)
            .send()
            .await
            .context("HTTP request failed")?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            anyhow::bail!("GitHub API error {status}: {text}");
        }

        resp.json().await.context("failed to parse response JSON")
    }

    async fn get_json<T: DeserializeOwned>(&self, url: &str) -> Result<T> {
        let resp = self
            .client
            .get(url)
            .send()
            .await
            .context("HTTP request failed")?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            anyhow::bail!("GitHub API error {status}: {text}");
        }

        resp.json().await.context("failed to parse response JSON")
    }

    async fn patch_json<T: DeserializeOwned>(
        &self,
        url: &str,
        body: &impl serde::Serialize,
    ) -> Result<T> {
        let resp = self
            .client
            .patch(url)
            .json(body)
            .send()
            .await
            .context("HTTP request failed")?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            anyhow::bail!("GitHub API error {status}: {text}");
        }

        resp.json().await.context("failed to parse response JSON")
    }

    // ── Pull Request operations ─────────────────────────────────────

    /// Create a pull request.
    pub async fn create_pr(&self, req: &PrRequest) -> Result<PrResponse> {
        let url = self.repo_url("pulls");
        debug!(head = %req.head, base = %req.base, "creating PR");

        let body = serde_json::json!({
            "title": req.title,
            "body": req.body,
            "head": req.head,
            "base": req.base,
        });

        self.post_json(&url, &body).await
    }

    /// Merge a pull request by number (squash merge).
    pub async fn merge_pr(&self, pr_number: u64, commit_title: &str) -> Result<()> {
        let url = self.repo_url(&format!("pulls/{pr_number}/merge"));
        let body = serde_json::json!({
            "merge_method": "squash",
            "commit_title": commit_title,
        });

        let resp = self
            .client
            .put(&url)
            .json(&body)
            .send()
            .await
            .context("merge request failed")?;

        let status = resp.status();
        if !status.is_success() {
            let text = resp.text().await.unwrap_or_default();
            anyhow::bail!("GitHub merge error {status}: {text}");
        }

        debug!(pr = pr_number, "PR merged");
        Ok(())
    }

    /// Add labels to a pull request or issue.
    pub async fn add_labels(&self, number: u64, labels: &[&str]) -> Result<()> {
        let url = self.repo_url(&format!("issues/{number}/labels"));
        let body = serde_json::json!({ "labels": labels });

        let _: serde_json::Value = self.post_json(&url, &body).await?;
        debug!(number, ?labels, "labels added");
        Ok(())
    }

    /// Remove a label from a pull request or issue.
    pub async fn remove_label(&self, number: u64, label: &str) -> Result<()> {
        let url = self.repo_url(&format!("issues/{number}/labels/{label}"));
        let resp = self
            .client
            .delete(&url)
            .send()
            .await
            .context("delete label request failed")?;

        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            warn!(number, label, "failed to remove label: {text}");
        }
        Ok(())
    }

    // ── Issue operations ────────────────────────────────────────────

    /// Create a GitHub issue.
    pub async fn create_issue(&self, req: &IssueRequest) -> Result<IssueResponse> {
        let url = self.repo_url("issues");
        debug!(title = %req.title, "creating issue");

        let mut body = serde_json::json!({
            "title": req.title,
            "body": req.body,
        });

        if !req.labels.is_empty() {
            body["labels"] = serde_json::json!(req.labels);
        }

        self.post_json(&url, &body).await
    }

    /// Close an issue by number.
    pub async fn close_issue(&self, number: u64) -> Result<IssueResponse> {
        let url = self.repo_url(&format!("issues/{number}"));
        let body = serde_json::json!({ "state": "closed" });
        self.patch_json(&url, &body).await
    }

    /// Add a comment to an issue or PR.
    pub async fn add_comment(&self, number: u64, body: &str) -> Result<IssueComment> {
        let url = self.repo_url(&format!("issues/{number}/comments"));
        let req_body = serde_json::json!({ "body": body });
        self.post_json(&url, &req_body).await
    }

    /// Get an issue by number.
    pub async fn get_issue(&self, number: u64) -> Result<IssueResponse> {
        let url = self.repo_url(&format!("issues/{number}"));
        self.get_json(&url).await
    }

    /// Update issue labels (replace all).
    pub async fn set_issue_labels(&self, number: u64, labels: &[&str]) -> Result<()> {
        let url = self.repo_url(&format!("issues/{number}/labels"));
        let body = serde_json::json!({ "labels": labels });

        let resp = self
            .client
            .put(&url)
            .json(&body)
            .send()
            .await
            .context("set labels request failed")?;

        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            anyhow::bail!("GitHub API error setting labels: {text}");
        }
        Ok(())
    }

    // ── Check operations ────────────────────────────────────────────

    /// Check if CI checks have passed for a PR.
    pub async fn check_ci_status(&self, pr_number: u64) -> Result<CiStatus> {
        // Get PR to find the head SHA
        let pr_url = self.repo_url(&format!("pulls/{pr_number}"));
        let pr: serde_json::Value = self.get_json(&pr_url).await?;
        let sha = pr["head"]["sha"]
            .as_str()
            .context("missing head SHA in PR response")?;

        let url = self.repo_url(&format!("commits/{sha}/check-runs"));
        let resp: serde_json::Value = self.get_json(&url).await?;

        let total = resp["total_count"].as_u64().unwrap_or(0);
        if total == 0 {
            return Ok(CiStatus::None);
        }

        let checks = resp["check_runs"]
            .as_array()
            .context("missing check_runs")?;
        let all_success = checks
            .iter()
            .all(|c| c["conclusion"].as_str() == Some("success"));
        let any_failure = checks.iter().any(|c| {
            matches!(
                c["conclusion"].as_str(),
                Some("failure") | Some("cancelled")
            )
        });
        let any_pending = checks
            .iter()
            .any(|c| c["status"].as_str() != Some("completed"));

        if any_failure {
            Ok(CiStatus::Failed)
        } else if any_pending {
            Ok(CiStatus::Pending)
        } else if all_success {
            Ok(CiStatus::Passed)
        } else {
            Ok(CiStatus::Pending)
        }
    }
}

/// CI check status for a PR.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CiStatus {
    /// No CI checks configured.
    None,
    /// All checks passed.
    Passed,
    /// Some checks still running.
    Pending,
    /// One or more checks failed.
    Failed,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ci_status_variants() {
        assert_ne!(CiStatus::Passed, CiStatus::Failed);
        assert_eq!(CiStatus::None, CiStatus::None);
    }
}
