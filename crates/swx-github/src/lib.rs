//! GitHub integration for SwarmX — PR protocol, issue sync, label management.
//!
//! Optional feature, enabled via `github_integration = true` in `.swx/project.toml`.

#![allow(dead_code)]

mod client;
mod issues;
mod pr;

pub use client::GitHubClient;
pub use issues::{state_to_labels, IssueComment, IssueRequest, IssueResponse};
pub use pr::{PrBodyBuilder, PrRequest, PrResponse};
