use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Config {
    pub daemon: DaemonConfig,
    pub llm: LlmConfig,
    pub sandbox: SandboxConfig,
    #[serde(default)]
    pub evolution: EvolutionConfig,
    #[serde(default)]
    pub indexer: IndexerConfig,
    #[serde(default)]
    pub library: LibraryConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonConfig {
    #[serde(default = "default_socket")]
    pub socket: PathBuf,
    #[serde(default = "default_http_port")]
    pub http_port: u16,
    #[serde(default = "default_log_level")]
    pub log_level: String,
}

fn default_socket() -> PathBuf {
    let uid = unsafe { libc::getuid() };
    PathBuf::from(format!("/run/user/{}/swx.sock", uid))
}

fn default_http_port() -> u16 {
    7443
}
fn default_log_level() -> String {
    "info".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlmConfig {
    pub default_provider: String,
    pub default_model: String,
    #[serde(default)]
    pub session_budget: Option<u64>,
    #[serde(default = "default_task_budget")]
    pub task_budget_default: u64,
    #[serde(default = "default_alert_threshold")]
    pub alert_threshold: f64,
    #[serde(default)]
    pub claude: Option<ClaudeConfig>,
    #[serde(default)]
    pub model_routing: HashMap<String, String>,
}

fn default_task_budget() -> u64 {
    500_000
}
fn default_alert_threshold() -> f64 {
    0.8
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClaudeConfig {
    #[serde(default = "default_api_key_env")]
    pub api_key_env: String,
    #[serde(default = "default_max_concurrent")]
    pub max_concurrent_requests: usize,
}

fn default_api_key_env() -> String {
    "ANTHROPIC_API_KEY".into()
}
fn default_max_concurrent() -> usize {
    8
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SandboxConfig {
    #[serde(default = "default_pool_size")]
    pub worktree_pool_size: usize,
    #[serde(default = "default_max_cpu")]
    pub max_cpu_per_agent: usize,
    #[serde(default = "default_max_ram")]
    pub max_ram_per_agent: String,
    #[serde(default = "default_timeout")]
    pub command_timeout: String,
}

fn default_pool_size() -> usize {
    6
}
fn default_max_cpu() -> usize {
    2
}
fn default_max_ram() -> String {
    "4GB".into()
}
fn default_timeout() -> String {
    "30m".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvolutionConfig {
    #[serde(default = "default_true")]
    pub auto_apply_enabled: bool,
    #[serde(default)]
    pub arbiter_approval_required: Vec<String>,
    #[serde(default = "default_rollback_threshold")]
    pub rollback_threshold: f64,
    #[serde(default = "default_evolution_interval")]
    pub evolution_interval: u32,
    #[serde(default = "default_scaffold_evolution_interval")]
    pub scaffold_evolution_interval: u32,
    #[serde(default = "default_consolidation_interval")]
    pub consolidation_interval: u32,
    #[serde(default = "default_archive_after_days")]
    pub archive_after_days: u32,
}

impl Default for EvolutionConfig {
    fn default() -> Self {
        Self {
            auto_apply_enabled: default_true(),
            arbiter_approval_required: vec![],
            rollback_threshold: default_rollback_threshold(),
            evolution_interval: default_evolution_interval(),
            scaffold_evolution_interval: default_scaffold_evolution_interval(),
            consolidation_interval: default_consolidation_interval(),
            archive_after_days: default_archive_after_days(),
        }
    }
}

fn default_true() -> bool {
    true
}
fn default_rollback_threshold() -> f64 {
    0.1
}
fn default_evolution_interval() -> u32 {
    3
}
fn default_scaffold_evolution_interval() -> u32 {
    5
}
fn default_consolidation_interval() -> u32 {
    5
}
fn default_archive_after_days() -> u32 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_promotion_interval")]
    pub promotion_interval: u32,
    #[serde(default = "default_min_evidence_score")]
    pub min_evidence_score: f64,
    #[serde(default = "default_min_generalizability")]
    pub min_generalizability: f64,
    #[serde(default = "default_min_projects_for_promotion")]
    pub min_projects_for_promotion: u32,
    #[serde(default = "default_principle_distill_threshold")]
    pub principle_distill_threshold: u32,
    #[serde(default = "default_merge_similarity_threshold")]
    pub merge_similarity_threshold: f64,
}

fn default_promotion_interval() -> u32 {
    10
}
fn default_min_evidence_score() -> f64 {
    0.10
}
fn default_min_generalizability() -> f64 {
    0.6
}
fn default_min_projects_for_promotion() -> u32 {
    2
}
fn default_principle_distill_threshold() -> u32 {
    3
}
fn default_merge_similarity_threshold() -> f64 {
    0.80
}

impl Default for LibraryConfig {
    fn default() -> Self {
        Self {
            enabled: default_true(),
            promotion_interval: default_promotion_interval(),
            min_evidence_score: default_min_evidence_score(),
            min_generalizability: default_min_generalizability(),
            min_projects_for_promotion: default_min_projects_for_promotion(),
            principle_distill_threshold: default_principle_distill_threshold(),
            merge_similarity_threshold: default_merge_similarity_threshold(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexerConfig {
    #[serde(default = "default_embedding_model")]
    pub embedding_model: String,
    #[serde(default = "default_chunk_max")]
    pub chunk_max_tokens: usize,
    #[serde(default = "default_true")]
    pub reindex_on_change: bool,
}

impl Default for IndexerConfig {
    fn default() -> Self {
        Self {
            embedding_model: default_embedding_model(),
            chunk_max_tokens: default_chunk_max(),
            reindex_on_change: default_true(),
        }
    }
}

fn default_embedding_model() -> String {
    "voyage-code-3".into()
}
fn default_chunk_max() -> usize {
    512
}

impl Config {
    pub fn load(path: &Path) -> anyhow::Result<Self> {
        let content = std::fs::read_to_string(path)?;
        let config: Config = toml::from_str(&content)?;
        Ok(config)
    }

    pub fn default_path() -> PathBuf {
        dirs().join("config.toml")
    }
}

/// Returns ~/.swx/ directory path
pub fn dirs() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    PathBuf::from(home).join(".swx")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConductorConfig {
    #[serde(default = "default_max_amend_attempts")]
    pub max_amend_attempts: u8,
    #[serde(default)]
    pub tree_search: TreeSearchConfig,
    #[serde(default = "default_planning_enabled")]
    pub planning_enabled: bool,
    /// Target branch for merges (e.g. "main", "master", "develop").
    /// The merger agent will verify the branch exists and fall back if not.
    #[serde(default = "default_merge_target")]
    pub merge_target: String,
    /// Maximum number of concurrent agent executions. Prevents resource exhaustion.
    #[serde(default = "default_max_concurrent_agents")]
    pub max_concurrent_agents: usize,
}

fn default_max_amend_attempts() -> u8 {
    5
}
fn default_planning_enabled() -> bool {
    true
}
fn default_merge_target() -> String {
    "master".into()
}
fn default_max_concurrent_agents() -> usize {
    8
}

impl Default for ConductorConfig {
    fn default() -> Self {
        Self {
            max_amend_attempts: default_max_amend_attempts(),
            tree_search: TreeSearchConfig::default(),
            planning_enabled: default_planning_enabled(),
            merge_target: default_merge_target(),
            max_concurrent_agents: default_max_concurrent_agents(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeSearchConfig {
    #[serde(default = "default_tree_max_depth")]
    pub max_depth: u32,
    #[serde(default = "default_tree_branching_factor")]
    pub branching_factor: u32,
    #[serde(default = "default_tree_max_concurrent")]
    pub max_concurrent: u32,
    #[serde(default)]
    pub enabled: bool,
}

fn default_tree_max_depth() -> u32 {
    3
}
fn default_tree_branching_factor() -> u32 {
    2
}
fn default_tree_max_concurrent() -> u32 {
    4
}

impl Default for TreeSearchConfig {
    fn default() -> Self {
        Self {
            max_depth: default_tree_max_depth(),
            branching_factor: default_tree_branching_factor(),
            max_concurrent: default_tree_max_concurrent(),
            enabled: false,
        }
    }
}

/// Top-level struct for parsing `.swx/project.toml`.
#[derive(Debug, Serialize, Deserialize)]
pub struct ProjectFile {
    #[serde(default)]
    pub project: ProjectMeta,
    #[serde(default)]
    pub conductor: ConductorConfig,
    #[serde(default)]
    pub evolution: EvolutionConfig,
    #[serde(default)]
    pub recovery: RecoveryConfig,
    #[serde(default)]
    pub repos: Vec<RepoEntry>,
    #[serde(default)]
    pub github: GitHubConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct RecoveryConfig {
    #[serde(default)]
    pub max_healthy_retrying_tasks: usize,
    #[serde(default)]
    pub max_healthy_blocked_tasks: usize,
    #[serde(default)]
    pub max_healthy_manual_intervention_tasks: usize,
    #[serde(default)]
    pub max_healthy_budget_exhausted_tasks: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProjectMeta {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub languages: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoEntry {
    pub path: String,
    #[serde(default = "default_remote")]
    pub remote: String,
    #[serde(default = "default_branch_name")]
    pub default_branch: String,
}

fn default_remote() -> String {
    "origin".into()
}
fn default_branch_name() -> String {
    "main".into()
}

/// GitHub integration settings (PRD §13).
/// Optional — disabled by default.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubConfig {
    /// Enable GitHub PR integration (§13.3).
    #[serde(default)]
    pub integration: bool,
    /// Enable GitHub issue sync (§13.4).
    #[serde(default)]
    pub issues: bool,
    /// GitHub repository owner (org or user).
    #[serde(default)]
    pub owner: String,
    /// GitHub repository name.
    #[serde(default)]
    pub repo: String,
    /// Base branch for PRs (default: "develop").
    #[serde(default = "default_base_branch")]
    pub base_branch: String,
    /// Environment variable name for the GitHub token.
    #[serde(default = "default_github_token_env")]
    pub token_env: String,
}

fn default_base_branch() -> String {
    "develop".into()
}
fn default_github_token_env() -> String {
    "GITHUB_TOKEN".into()
}

impl Default for GitHubConfig {
    fn default() -> Self {
        Self {
            integration: false,
            issues: false,
            owner: String::new(),
            repo: String::new(),
            base_branch: default_base_branch(),
            token_env: default_github_token_env(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_CONFIG: &str = r#"
[daemon]
http_port = 7443
log_level = "info"

[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
session_budget = 5_000_000
task_budget_default = 500_000

[llm.claude]
api_key_env = "ANTHROPIC_API_KEY"
max_concurrent_requests = 8

[llm.model_routing]
spec = "claude-opus-4-6"
tester = "claude-sonnet-4-6"

[sandbox]
worktree_pool_size = 6
max_cpu_per_agent = 2
max_ram_per_agent = "4GB"
command_timeout = "30m"

[evolution]
auto_apply_enabled = true
rollback_threshold = 0.1

[indexer]
embedding_model = "voyage-code-3"
chunk_max_tokens = 512
"#;

    #[test]
    fn parse_sample_config() {
        let config: Config = toml::from_str(SAMPLE_CONFIG).unwrap();
        assert_eq!(config.daemon.http_port, 7443);
        assert_eq!(config.llm.default_model, "claude-opus-4-6");
        assert_eq!(config.llm.session_budget, Some(5_000_000));
        assert_eq!(config.sandbox.worktree_pool_size, 6);
        assert_eq!(
            config.llm.model_routing.get("tester").unwrap(),
            "claude-sonnet-4-6"
        );
    }

    #[test]
    fn config_defaults() {
        let minimal = r#"
[daemon]
[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
[sandbox]
"#;
        let config: Config = toml::from_str(minimal).unwrap();
        assert_eq!(config.daemon.http_port, 7443);
        assert_eq!(config.sandbox.worktree_pool_size, 6);
        assert_eq!(config.llm.task_budget_default, 500_000);
    }

    #[test]
    fn conductor_config_defaults() {
        let config = ConductorConfig::default();
        assert_eq!(config.max_amend_attempts, 5);
    }

    #[test]
    fn conductor_config_from_toml() {
        let toml_str = r#"
[conductor]
max_amend_attempts = 7
"#;
        let project: ProjectFile = toml::from_str(toml_str).unwrap();
        assert_eq!(project.conductor.max_amend_attempts, 7);
    }

    #[test]
    fn conductor_config_missing_section_uses_default() {
        let toml_str = "";
        let project: ProjectFile = toml::from_str(toml_str).unwrap();
        assert_eq!(project.conductor.max_amend_attempts, 5);
    }

    #[test]
    fn evolution_config_defaults() {
        let config = EvolutionConfig::default();
        assert!(config.auto_apply_enabled);
        assert_eq!(config.evolution_interval, 3);
        assert!((config.rollback_threshold - 0.1).abs() < f64::EPSILON);
    }

    #[test]
    fn evolution_config_scaffold_interval_default() {
        let config = EvolutionConfig::default();
        assert_eq!(config.scaffold_evolution_interval, 5);
    }

    #[test]
    fn evolution_config_consolidation_defaults() {
        let config = EvolutionConfig::default();
        assert_eq!(config.consolidation_interval, 5);
        assert_eq!(config.archive_after_days, 30);
    }

    #[test]
    fn evolution_config_from_toml() {
        let toml_str = r#"
[daemon]
[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
[sandbox]
[evolution]
auto_apply_enabled = false
evolution_interval = 5
rollback_threshold = 0.2
"#;
        let config: Config = toml::from_str(toml_str).unwrap();
        assert!(!config.evolution.auto_apply_enabled);
        assert_eq!(config.evolution.evolution_interval, 5);
    }

    #[test]
    fn tree_search_config_defaults() {
        let config = TreeSearchConfig::default();
        assert_eq!(config.max_depth, 3);
        assert_eq!(config.branching_factor, 2);
        assert_eq!(config.max_concurrent, 4);
        assert!(!config.enabled);
    }

    #[test]
    fn conductor_config_planning_enabled_by_default() {
        let config = ConductorConfig::default();
        assert!(config.planning_enabled);
    }

    #[test]
    fn conductor_config_planning_from_toml() {
        let toml_str = "[conductor]\nplanning_enabled = true";
        let project: ProjectFile = toml::from_str(toml_str).unwrap();
        assert!(project.conductor.planning_enabled);
    }

    #[test]
    fn github_config_defaults() {
        let project: ProjectFile = toml::from_str("").unwrap();
        assert!(!project.github.integration);
        assert!(!project.github.issues);
        assert_eq!(project.github.base_branch, "develop");
        assert_eq!(project.github.token_env, "GITHUB_TOKEN");
    }

    #[test]
    fn test_library_config_defaults() {
        let config = LibraryConfig::default();
        assert!(config.enabled);
        assert_eq!(config.promotion_interval, 10);
        assert!((config.min_evidence_score - 0.10).abs() < f64::EPSILON);
        assert!((config.min_generalizability - 0.6).abs() < f64::EPSILON);
        assert_eq!(config.min_projects_for_promotion, 2);
        assert_eq!(config.principle_distill_threshold, 3);
        assert!((config.merge_similarity_threshold - 0.80).abs() < f64::EPSILON);
    }

    #[test]
    fn test_library_config_in_config() {
        let toml = r#"
[daemon]
[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"
[sandbox]
[evolution]
[library]
enabled = false
promotion_interval = 20
"#;
        let config: Config = toml::from_str(toml).unwrap();
        assert!(!config.library.enabled);
        assert_eq!(config.library.promotion_interval, 20);
    }

    #[test]
    fn recovery_config_defaults() {
        let project: ProjectFile = toml::from_str("").unwrap();
        assert_eq!(project.recovery, RecoveryConfig::default());
    }

    #[test]
    fn recovery_config_from_toml() {
        let toml = r#"
[recovery]
max_healthy_retrying_tasks = 1
max_healthy_blocked_tasks = 2
max_healthy_manual_intervention_tasks = 0
max_healthy_budget_exhausted_tasks = 0
"#;
        let project: ProjectFile = toml::from_str(toml).unwrap();
        assert_eq!(project.recovery.max_healthy_retrying_tasks, 1);
        assert_eq!(project.recovery.max_healthy_blocked_tasks, 2);
        assert_eq!(project.recovery.max_healthy_manual_intervention_tasks, 0);
        assert_eq!(project.recovery.max_healthy_budget_exhausted_tasks, 0);
    }

    #[test]
    fn github_config_from_toml() {
        let toml_str = r#"
[github]
integration = true
issues = true
owner = "myorg"
repo = "myrepo"
base_branch = "main"
"#;
        let project: ProjectFile = toml::from_str(toml_str).unwrap();
        assert!(project.github.integration);
        assert!(project.github.issues);
        assert_eq!(project.github.owner, "myorg");
        assert_eq!(project.github.repo, "myrepo");
        assert_eq!(project.github.base_branch, "main");
    }
}
