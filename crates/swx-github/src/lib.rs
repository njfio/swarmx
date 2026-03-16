//! GitHub integration for SwarmX — PR protocol, issue sync, label management.
//!
//! Optional feature, enabled via `github_integration = true` in `.swx/project.toml`.

#![allow(dead_code)]

mod client;
mod pr;
mod issues;

pub use client::GitHubClient;
pub use pr::{PrBodyBuilder, PrRequest, PrResponse};
pub use issues::{state_to_labels, IssueRequest, IssueResponse, IssueComment};
