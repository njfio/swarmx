use clap::{Parser, Subcommand};

mod commands;

pub mod pb {
    tonic::include_proto!("swx");
}

#[derive(Parser)]
#[command(name = "swx", about = "SwarmX CLI - AI agent swarm for code")]
struct Cli {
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
    },
    /// Show task details
    Show {
        /// Task ID
        task_id: String,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter("swx=info")
        .init();

    let cli = Cli::parse();

    match cli.command {
        Commands::Daemon { action } => match action {
            DaemonAction::Status => commands::daemon::status().await?,
        },
        Commands::Task { action } => match action {
            TaskAction::Create { description } => {
                commands::task::create(&description).await?;
            }
            TaskAction::Show { task_id } => {
                commands::task::show(&task_id).await?;
            }
        },
        Commands::Watch { target } => {
            commands::watch::watch(&target).await?;
        }
        Commands::Gate { action } => match action {
            GateAction::Status { task_id } => {
                commands::gate::status(&task_id).await?;
            }
        },
    }

    Ok(())
}
