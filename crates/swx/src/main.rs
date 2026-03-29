use clap::{Parser, Subcommand};

mod commands;
pub mod output;

pub mod pb {
    tonic::include_proto!("swx");
}

#[derive(Parser)]
#[command(name = "swx", about = "SwarmX CLI - AI agent swarm for code")]
struct Cli {
    /// Output as JSON
    #[arg(long, global = true)]
    json: bool,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Manage the swxd daemon
    Daemon {
        #[command(subcommand)]
        action: DaemonAction,
    },
    /// Create and manage tasks
    Task {
        #[command(subcommand)]
        action: TaskAction,
    },
    /// Watch a task or agent in real-time
    Watch {
        /// Task ID or @agent-id
        target: String,
    },
    /// Check gate status for a task
    Gate {
        #[command(subcommand)]
        action: GateAction,
    },
    /// List and inspect agents
    Agent {
        #[command(subcommand)]
        action: AgentAction,
    },
    /// Intervene in a running task
    Intervene {
        #[command(subcommand)]
        action: InterveneAction,
    },
    /// Manage arbiter holds — pause/resume tasks for human review
    Veto {
        #[command(subcommand)]
        action: VetoAction,
    },
    /// Browse and inspect skills
    Skill {
        #[command(subcommand)]
        action: SkillAction,
    },
    /// Browse agent memories
    Memory {
        #[command(subcommand)]
        action: MemoryAction,
    },
    /// Manage swarm evolution proposals
    Evolve {
        #[command(subcommand)]
        action: EvolveAction,
    },
    /// Review task results, approve or reject
    Review {
        #[command(subcommand)]
        action: ReviewAction,
    },
    /// Manage SwarmX projects
    Project {
        #[command(subcommand)]
        action: ProjectAction,
    },
    /// Cross-project evolution library
    Library {
        #[command(subcommand)]
        action: LibraryAction,
    },
}

#[derive(Subcommand)]
enum DaemonAction {
    /// Show daemon status
    Status,
}

#[derive(Subcommand)]
enum GateAction {
    /// Show gate check results for a task
    Status {
        /// Task ID
        task_id: String,
    },
}

#[derive(Subcommand)]
enum TaskAction {
    /// Create a task from natural language
    Create {
        /// Task description
        description: String,
        /// Path to the project repo agents should work within.
        /// Defaults to current directory if it contains .swx/project.toml.
        #[arg(long, short = 'p')]
        project: Option<String>,
    },
    /// Show task details
    Show {
        /// Task ID
        task_id: String,
    },
    /// List all tasks
    List {
        /// Filter by state (e.g., in_progress, cancelled)
        #[arg(long)]
        state: Option<String>,
    },
    /// Cancel a running task
    Cancel {
        /// Task ID
        task_id: String,
    },
}

#[derive(Subcommand)]
enum AgentAction {
    /// List all registered agents
    List,
    /// Show agent details
    Show {
        /// Agent ID (e.g., backend, @frontend)
        agent_id: String,
    },
}

#[derive(Subcommand)]
enum InterveneAction {
    /// Pause a running task
    Pause { task_id: String },
    /// Resume a paused task
    Resume { task_id: String },
    /// Reassign task to a different agent
    Reassign {
        task_id: String,
        /// Agent ID (e.g., backend, frontend)
        agent_id: String,
    },
}

#[derive(Subcommand)]
enum VetoAction {
    /// Put a task on arbiter hold (pause for human review)
    Hold {
        task_id: String,
        /// Reason for veto
        #[arg(long)]
        reason: Option<String>,
    },
    /// Resume a task from arbiter_hold (re-dispatches to agent)
    Lift { task_id: String },
}

#[derive(Subcommand)]
enum SkillAction {
    /// List all skills
    List {
        #[arg(long)]
        agent: Option<String>,
    },
    /// Show skill details and body
    Show { skill_id: String },
}

#[derive(Subcommand)]
enum MemoryAction {
    /// Show recent episodic memories
    Show {
        #[arg(long)]
        agent: Option<String>,
        #[arg(long)]
        project: Option<String>,
        #[arg(long, default_value = "20")]
        limit: u32,
    },
}

#[derive(Subcommand)]
enum EvolveAction {
    /// Show pending evolutions (proposed/testing)
    Status,
    /// Show full evolution details including diff
    Show {
        /// Evolution ID
        evolution_id: String,
    },
    /// Approve a proposed evolution
    Approve {
        /// Evolution ID
        evolution_id: String,
    },
    /// Reject a proposed or testing evolution
    Reject {
        /// Evolution ID
        evolution_id: String,
        /// Rejection reason
        #[arg(default_value = "rejected by arbiter")]
        reason: String,
    },
    /// Rollback an applied evolution
    Rollback {
        /// Evolution ID
        evolution_id: String,
    },
    /// Show evolution history (changelog)
    History {
        /// Maximum entries to show
        #[arg(long, default_value = "50")]
        limit: u32,
    },
}

#[derive(Subcommand)]
enum ReviewAction {
    /// Show task review (details + gates + messages)
    Show {
        /// Task ID
        task_id: String,
    },
    /// Approve a task in review
    Approve {
        /// Task ID
        task_id: String,
    },
    /// Reject a task in review with feedback
    Reject {
        /// Task ID
        task_id: String,
        /// Rejection reason
        reason: String,
    },
}

#[derive(Subcommand)]
enum ProjectAction {
    /// Initialize a SwarmX project
    Init {
        /// Path to project root (default: current dir)
        path: Option<String>,
    },
    /// Add a repo to the current project
    AddRepo {
        /// Path to repo
        path: String,
    },
    /// List registered projects
    List,
    /// Rebuild code embeddings
    Index {
        /// Full reindex (default: incremental)
        #[arg(long)]
        full: bool,
    },
}

#[derive(Subcommand)]
enum LibraryAction {
    /// List library entries
    List {
        #[arg(long)]
        kind: Option<String>,
        #[arg(long)]
        status: Option<String>,
    },
    /// Show library entry details
    Show {
        /// Library entry ID
        entry_id: String,
    },
    /// List active principles
    Principles {
        /// Include all statuses, not just active
        #[arg(long)]
        all: bool,
    },
    /// Show library statistics
    Stats,
    /// Manually retire a library entry
    Retire {
        /// Library entry ID
        entry_id: String,
    },
    /// Force-promote a local evolution to the library
    Promote {
        /// Evolution ID
        evolution_id: String,
    },
    /// Permanently reject a library entry
    Reject {
        /// Library entry ID
        entry_id: String,
    },
    /// Show adoption history
    Adoptions {
        /// Filter by project ID
        #[arg(long)]
        project: Option<String>,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_env_filter("swx=info").init();

    let cli = Cli::parse();
    let format = output::OutputFormat::from_json_flag(cli.json);

    match cli.command {
        Commands::Daemon { action } => match action {
            DaemonAction::Status => commands::daemon::status(format).await?,
        },
        Commands::Task { action } => match action {
            TaskAction::Create {
                description,
                project,
            } => {
                // Resolve project path: explicit > CWD with .swx/project.toml > empty
                let project_path = match project {
                    Some(p) => p,
                    None => {
                        let cwd = std::env::current_dir().unwrap_or_default();
                        if cwd.join(".swx/project.toml").exists() {
                            cwd.to_string_lossy().to_string()
                        } else {
                            String::new()
                        }
                    }
                };
                commands::task::create(&description, &project_path, format).await?;
            }
            TaskAction::Show { task_id } => {
                commands::task::show(&task_id, format).await?;
            }
            TaskAction::List { state } => {
                commands::task::list(state, format).await?;
            }
            TaskAction::Cancel { task_id } => {
                commands::task::cancel(&task_id, format).await?;
            }
        },
        Commands::Watch { target } => {
            commands::watch::watch(&target, format).await?;
        }
        Commands::Gate { action } => match action {
            GateAction::Status { task_id } => {
                commands::gate::status(&task_id, format).await?;
            }
        },
        Commands::Agent { action } => match action {
            AgentAction::List => {
                commands::agent::list(format).await?;
            }
            AgentAction::Show { agent_id } => {
                commands::agent::show(&agent_id, format).await?;
            }
        },
        Commands::Intervene { action } => match action {
            InterveneAction::Pause { task_id } => {
                commands::intervene::pause(&task_id, format).await?
            }
            InterveneAction::Resume { task_id } => {
                commands::intervene::resume(&task_id, format).await?
            }
            InterveneAction::Reassign { task_id, agent_id } => {
                commands::intervene::reassign(&task_id, &agent_id, format).await?
            }
        },
        Commands::Veto { action } => match action {
            VetoAction::Hold { task_id, reason } => {
                commands::veto::hold(&task_id, reason.as_deref(), format).await?
            }
            VetoAction::Lift { task_id } => commands::veto::lift(&task_id, format).await?,
        },
        Commands::Skill { action } => match action {
            SkillAction::List { agent } => {
                commands::skill::list(agent.as_deref(), format).await?;
            }
            SkillAction::Show { skill_id } => {
                commands::skill::show(&skill_id, format).await?;
            }
        },
        Commands::Memory { action } => match action {
            MemoryAction::Show {
                agent,
                project,
                limit,
            } => {
                commands::memory::show(agent.as_deref(), project.as_deref(), limit, format).await?;
            }
        },
        Commands::Evolve { action } => match action {
            EvolveAction::Status => commands::evolve::status(format).await?,
            EvolveAction::Show { evolution_id } => {
                commands::evolve::show(&evolution_id, format).await?
            }
            EvolveAction::Approve { evolution_id } => {
                commands::evolve::approve(&evolution_id, format).await?
            }
            EvolveAction::Reject {
                evolution_id,
                reason,
            } => commands::evolve::reject(&evolution_id, &reason, format).await?,
            EvolveAction::Rollback { evolution_id } => {
                commands::evolve::rollback(&evolution_id, format).await?
            }
            EvolveAction::History { limit } => commands::evolve::history(limit, format).await?,
        },
        Commands::Review { action } => match action {
            ReviewAction::Show { task_id } => commands::review::show(&task_id, format).await?,
            ReviewAction::Approve { task_id } => {
                commands::review::approve(&task_id, format).await?
            }
            ReviewAction::Reject { task_id, reason } => {
                commands::review::reject(&task_id, &reason, format).await?
            }
        },
        Commands::Project { action } => match action {
            ProjectAction::Init { path } => {
                commands::project::init(path.as_deref(), format).await?
            }
            ProjectAction::AddRepo { path } => commands::project::add_repo(&path, format).await?,
            ProjectAction::List => commands::project::list(format).await?,
            ProjectAction::Index { full } => commands::project::index(full, format).await?,
        },
        Commands::Library { action } => match action {
            LibraryAction::List { kind, status } => {
                commands::library::list(kind.as_deref(), status.as_deref(), format).await?
            }
            LibraryAction::Show { entry_id } => commands::library::show(&entry_id, format).await?,
            LibraryAction::Principles { all } => commands::library::principles(all, format).await?,
            LibraryAction::Stats => commands::library::stats(format).await?,
            LibraryAction::Retire { entry_id } => {
                commands::library::retire(&entry_id, format).await?
            }
            LibraryAction::Promote { evolution_id } => {
                commands::library::promote(&evolution_id, format).await?
            }
            LibraryAction::Reject { entry_id } => {
                commands::library::reject(&entry_id, format).await?
            }
            LibraryAction::Adoptions { project } => {
                commands::library::adoptions(project.as_deref(), format).await?
            }
        },
    }

    Ok(())
}
