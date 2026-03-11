# CLI Core Expansion Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add task list/cancel, agent list/show CLI commands with --json support and working gRPC implementations.

**Architecture:** Extend proto with AgentList RPC + new messages. Implement ListTasks and CancelTask server stubs. Add output module for JSON/human formatting. Add agent CLI command group.

**Tech Stack:** Rust, tonic/prost (gRPC), clap (CLI), serde_json (JSON output)

---

## Chunk 1: Proto + Server Implementation

### Task 1: Add AgentList proto messages and RPC

**Files:**
- Modify: `proto/swx.proto`

- [ ] **Step 1: Add AgentStatusEntry, AgentListResponse messages and AgentList RPC**

Add to `proto/swx.proto`:

After line 11 (GetGateStatus), add:
```protobuf
  rpc AgentList(Empty) returns (AgentListResponse);
```

After the GateStatusResponse message (end of file), add:
```protobuf
message AgentStatusEntry {
  string agent_id = 1;
  string pool = 2;
}

message AgentListResponse {
  repeated AgentStatusEntry agents = 1;
}
```

- [ ] **Step 2: Verify proto compiles**

Run: `PROTOC=/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc cargo build -p swx -p swxd`
Expected: Compiles successfully

- [ ] **Step 3: Commit**

```bash
git add proto/swx.proto
git commit -m "proto: add AgentList RPC with AgentStatusEntry messages"
```

### Task 2: Implement ListTasks server handler

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Implement list_tasks handler**

Replace the stubbed `list_tasks` method (lines 117-124) with:

```rust
async fn list_tasks(
    &self,
    request: Request<pb::ListTasksRequest>,
) -> Result<Response<Self::ListTasksStream>, Status> {
    let req = request.into_inner();
    let project_filter = if req.project_id.is_some() && !req.project_id.as_deref().unwrap_or("").is_empty() {
        req.project_id.as_deref().map(|p| ProjectId::from_string(p).ok()).flatten()
    } else {
        None
    };
    let state_filter = req.state_filter.as_deref().filter(|s| !s.is_empty());

    let tasks = {
        let store = self.store.lock().await;
        store.list_tasks(project_filter.as_ref(), state_filter)
            .map_err(|e| Status::internal(format!("store error: {}", e)))?
    };

    let (tx, rx) = mpsc::channel(64);
    tokio::spawn(async move {
        for task in tasks {
            if tx.send(Ok(task_to_proto(&task))).await.is_err() {
                break;
            }
        }
    });

    Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
}
```

- [ ] **Step 2: Build to verify**

Run: `PROTOC=... cargo build -p swxd`
Expected: Compiles

- [ ] **Step 3: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(swxd): implement ListTasks gRPC handler with state filtering"
```

### Task 3: Implement CancelTask server handler

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Implement cancel_task handler**

Replace the unimplemented `cancel_task` method (lines 170-175) with:

```rust
async fn cancel_task(
    &self,
    request: Request<pb::CancelTaskRequest>,
) -> Result<Response<pb::TaskResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

    let mut store = self.store.lock().await;
    let mut task = store.get_task(&task_id)
        .map_err(|_| Status::not_found("task not found"))?;

    task.transition(swx_core::task::TaskState::Cancelled)
        .map_err(|e| Status::failed_precondition(format!(
            "cannot cancel task in state {:?}: {}. Use `swx veto` for tasks in review.",
            task.state, e
        )))?;

    store.update_task(&task)
        .map_err(|e| Status::internal(format!("store error: {}", e)))?;

    Ok(Response::new(task_to_proto(&task)))
}
```

- [ ] **Step 2: Build to verify**

Run: `PROTOC=... cargo build -p swxd`
Expected: Compiles

- [ ] **Step 3: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(swxd): implement CancelTask gRPC handler with state validation"
```

### Task 4: Implement AgentList server handler + register agents

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Add registered_agents field to SwxService**

Add to the SwxService struct:
```rust
registered_agents: Arc<Vec<AgentId>>,
```

Add the import `use swx_core::agent::AgentPool;` if not already present.

- [ ] **Step 2: Collect agent IDs during startup**

After all `register_agent()` calls (after line 338 "info! 21 agents registered"), before the conductor.run() spawn, collect:

```rust
let registered_agents = Arc::new(vec![
    AgentId::Backend, AgentId::Frontend, AgentId::Api, AgentId::Data,
    AgentId::Reviewer, AgentId::Resolver,
    AgentId::Infra, AgentId::Integrator,
    AgentId::Refactor, AgentId::Debug, AgentId::Migrate, AgentId::A11y, AgentId::I18n,
    AgentId::Spec, AgentId::Architect, AgentId::Planner,
    AgentId::Tester, AgentId::Security, AgentId::Perf, AgentId::Docs,
    AgentId::Merger,
]);
```

Update the SwxService construction to include `registered_agents`.

- [ ] **Step 3: Implement agent_list handler**

Add to the `SwarmX` impl block:

```rust
async fn agent_list(
    &self,
    _request: Request<pb::Empty>,
) -> Result<Response<pb::AgentListResponse>, Status> {
    let agents = self.registered_agents.iter().map(|id| {
        pb::AgentStatusEntry {
            agent_id: id.to_string(),
            pool: format!("{:?}", id.pool()).to_lowercase(),
        }
    }).collect();

    Ok(Response::new(pb::AgentListResponse { agents }))
}
```

- [ ] **Step 4: Build to verify**

Run: `PROTOC=... cargo build -p swxd`
Expected: Compiles

- [ ] **Step 5: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(swxd): implement AgentList gRPC handler with pool info"
```

## Chunk 2: CLI Output Module + --json Flag

### Task 5: Add output module and --json global flag

**Files:**
- Create: `crates/swx/src/output.rs`
- Modify: `crates/swx/src/main.rs`
- Modify: `crates/swx/Cargo.toml`

- [ ] **Step 1: Add serde dependency to swx CLI**

Add to `crates/swx/Cargo.toml` under `[dependencies]`:
```toml
serde = { version = "1", features = ["derive"] }
```

- [ ] **Step 2: Create output module**

Create `crates/swx/src/output.rs`:

```rust
use serde::Serialize;

#[derive(Clone, Copy)]
pub enum OutputFormat {
    Human,
    Json,
}

impl OutputFormat {
    pub fn from_json_flag(json: bool) -> Self {
        if json { Self::Json } else { Self::Human }
    }

    pub fn print<T: Serialize>(&self, value: &T, human_fn: impl FnOnce(&T)) {
        match self {
            Self::Human => human_fn(value),
            Self::Json => {
                println!("{}", serde_json::to_string_pretty(value).unwrap());
            }
        }
    }

    pub fn print_error(&self, msg: &str) {
        match self {
            Self::Human => eprintln!("Error: {}", msg),
            Self::Json => {
                println!("{}", serde_json::json!({"error": msg}));
            }
        }
    }
}
```

- [ ] **Step 3: Add --json flag to Cli struct and propagate**

Modify `crates/swx/src/main.rs`:

Add `pub mod output;` after `mod commands;`.

Add `--json` flag to Cli struct:
```rust
#[derive(Parser)]
#[command(name = "swx", about = "SwarmX CLI - AI agent swarm for code")]
struct Cli {
    /// Output as JSON
    #[arg(long, global = true)]
    json: bool,

    #[command(subcommand)]
    command: Commands,
}
```

Pass `OutputFormat` to all command handlers. Change the match block to pass `format`:
```rust
let format = output::OutputFormat::from_json_flag(cli.json);
```

Then each handler call passes `format` as an argument.

- [ ] **Step 4: Build to verify**

Run: `PROTOC=... cargo build -p swx`
Expected: Compiles

- [ ] **Step 5: Commit**

```bash
git add crates/swx/src/output.rs crates/swx/src/main.rs crates/swx/Cargo.toml
git commit -m "feat(cli): add output module with --json global flag"
```

### Task 6: Retrofit --json to existing commands

**Files:**
- Modify: `crates/swx/src/commands/daemon.rs`
- Modify: `crates/swx/src/commands/task.rs`
- Modify: `crates/swx/src/commands/gate.rs`
- Modify: `crates/swx/src/commands/watch.rs` (no-op, just update signature)

- [ ] **Step 1: Update daemon status with JSON support**

Modify `crates/swx/src/commands/daemon.rs`:

```rust
use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;
use serde::Serialize;

#[derive(Serialize)]
struct DaemonStatusOutput {
    running: bool,
    uptime_seconds: u64,
    active_agents: u32,
    active_tasks: u32,
    session_tokens: u64,
}

pub async fn status(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running? Start with: swxd"))?;

    let resp = client.daemon_status(Empty {}).await?.into_inner();

    let output = DaemonStatusOutput {
        running: resp.running,
        uptime_seconds: resp.uptime_seconds,
        active_agents: resp.active_agents,
        active_tasks: resp.active_tasks,
        session_tokens: resp.session_tokens,
    };

    format.print(&output, |o| {
        println!("SwarmX Daemon Status");
        println!("  Running:        {}", if o.running { "yes" } else { "no" });
        println!("  Uptime:         {}s", o.uptime_seconds);
        println!("  Active agents:  {}", o.active_agents);
        println!("  Active tasks:   {}", o.active_tasks);
        println!("  Session tokens: {}", o.session_tokens);
    });

    Ok(())
}
```

- [ ] **Step 2: Update task create and show with JSON support**

Modify `crates/swx/src/commands/task.rs` similarly — add `format: OutputFormat` param to `create()` and `show()`, add `#[derive(Serialize)]` output structs, use `format.print()`.

- [ ] **Step 3: Update gate status with JSON support**

Modify `crates/swx/src/commands/gate.rs` similarly.

- [ ] **Step 4: Update watch signature (no-op for JSON)**

Modify `crates/swx/src/commands/watch.rs` to accept `format: OutputFormat` but ignore it (watch doesn't support JSON output yet). This just keeps the interface consistent.

- [ ] **Step 5: Update main.rs to pass format to all handlers**

Update all command handler calls in `main.rs` to pass `format`.

- [ ] **Step 6: Build to verify**

Run: `PROTOC=... cargo build -p swx`
Expected: Compiles

- [ ] **Step 7: Commit**

```bash
git add crates/swx/src/commands/ crates/swx/src/main.rs
git commit -m "feat(cli): retrofit --json support to daemon, task, and gate commands"
```

## Chunk 3: New CLI Commands

### Task 7: Add task list and task cancel CLI commands

**Files:**
- Modify: `crates/swx/src/commands/task.rs`
- Modify: `crates/swx/src/main.rs`

- [ ] **Step 1: Add List and Cancel to TaskAction enum**

In `crates/swx/src/main.rs`, add to `TaskAction`:

```rust
/// List all tasks
List {
    /// Filter by state (e.g. InProgress, Cancelled)
    #[arg(long)]
    state: Option<String>,
},
/// Cancel a running task
Cancel {
    /// Task ID
    task_id: String,
},
```

- [ ] **Step 2: Implement list command**

In `crates/swx/src/commands/task.rs`, add:

```rust
use crate::pb::ListTasksRequest;

#[derive(Serialize)]
struct TaskListOutput {
    tasks: Vec<TaskSummary>,
}

#[derive(Serialize)]
struct TaskSummary {
    id: String,
    title: String,
    state: String,
    agent: Option<String>,
}

pub async fn list(state: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let state_filter = state.map(|s| s.to_lowercase().replace("inprogress", "in_progress")
        .replace("inreview", "in_review")
        .replace("arbiterholdnothold", "arbiter_hold"));

    let mut stream = client.list_tasks(ListTasksRequest {
        project_id: None,
        state_filter,
    }).await?.into_inner();

    let mut tasks = Vec::new();
    while let Some(resp) = stream.message().await? {
        tasks.push(TaskSummary {
            id: resp.id,
            title: resp.title,
            state: resp.state,
            agent: resp.agent,
        });
    }

    let output = TaskListOutput { tasks };

    format.print(&output, |o| {
        if o.tasks.is_empty() {
            println!("No tasks found.");
        } else {
            println!("{:<28} {:<14} {:<12} {}", "ID", "STATE", "AGENT", "TITLE");
            println!("{}", "-".repeat(70));
            for t in &o.tasks {
                println!("{:<28} {:<14} {:<12} {}",
                    t.id,
                    t.state,
                    t.agent.as_deref().unwrap_or("-"),
                    truncate(&t.title, 30),
                );
            }
            println!("\n{} task(s)", o.tasks.len());
        }
    });

    Ok(())
}

fn truncate(s: &str, max: usize) -> &str {
    if s.len() > max { &s[..max] } else { s }
}
```

- [ ] **Step 3: Implement cancel command**

In `crates/swx/src/commands/task.rs`, add:

```rust
use crate::pb::CancelTaskRequest;

#[derive(Serialize)]
struct CancelOutput {
    task_id: String,
    state: String,
}

pub async fn cancel(task_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    match client.cancel_task(CancelTaskRequest {
        task_id: task_id.to_string(),
    }).await {
        Ok(resp) => {
            let resp = resp.into_inner();
            let output = CancelOutput {
                task_id: resp.id,
                state: resp.state,
            };
            format.print(&output, |o| {
                println!("Task {} cancelled.", o.task_id);
            });
        }
        Err(status) => {
            format.print_error(&status.message().to_string());
            std::process::exit(1);
        }
    }

    Ok(())
}
```

- [ ] **Step 4: Wire up in main.rs**

Add match arms for `TaskAction::List` and `TaskAction::Cancel` in the main match.

- [ ] **Step 5: Build to verify**

Run: `PROTOC=... cargo build -p swx`
Expected: Compiles

- [ ] **Step 6: Commit**

```bash
git add crates/swx/src/commands/task.rs crates/swx/src/main.rs
git commit -m "feat(cli): add task list and task cancel commands"
```

### Task 8: Add agent list and agent show CLI commands

**Files:**
- Create: `crates/swx/src/commands/agent.rs`
- Modify: `crates/swx/src/commands/mod.rs`
- Modify: `crates/swx/src/main.rs`

- [ ] **Step 1: Add Agent command group to main.rs**

Add to `Commands` enum:
```rust
/// List and inspect agents
Agent {
    #[command(subcommand)]
    action: AgentAction,
},
```

Add `AgentAction` enum:
```rust
#[derive(Subcommand)]
enum AgentAction {
    /// List all registered agents
    List,
    /// Show agent details
    Show {
        /// Agent ID (e.g., backend, frontend, @backend)
        agent_id: String,
    },
}
```

Add match arm:
```rust
Commands::Agent { action } => match action {
    AgentAction::List => commands::agent::list(format).await?,
    AgentAction::Show { agent_id } => commands::agent::show(&agent_id, format).await?,
},
```

- [ ] **Step 2: Create agent.rs command module**

Create `crates/swx/src/commands/agent.rs`:

```rust
use crate::output::OutputFormat;
use crate::pb::swarm_x_client::SwarmXClient;
use crate::pb::Empty;
use serde::Serialize;

#[derive(Serialize)]
struct AgentListOutput {
    agents: Vec<AgentEntry>,
}

#[derive(Serialize)]
struct AgentEntry {
    agent_id: String,
    pool: String,
}

pub async fn list(format: OutputFormat) -> anyhow::Result<()> {
    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.agent_list(Empty {}).await?.into_inner();

    let output = AgentListOutput {
        agents: resp.agents.into_iter().map(|a| AgentEntry {
            agent_id: a.agent_id,
            pool: a.pool,
        }).collect(),
    };

    format.print(&output, |o| {
        println!("{:<16} {}", "AGENT", "POOL");
        println!("{}", "-".repeat(30));
        for a in &o.agents {
            println!("{:<16} {}", a.agent_id, a.pool);
        }
        println!("\n{} agent(s)", o.agents.len());
    });

    Ok(())
}

pub async fn show(agent_id: &str, format: OutputFormat) -> anyhow::Result<()> {
    let agent_id = agent_id.trim_start_matches('@');

    let mut client = SwarmXClient::connect("http://127.0.0.1:50051").await
        .map_err(|_| anyhow::anyhow!("Cannot connect to swxd. Is the daemon running?"))?;

    let resp = client.agent_list(Empty {}).await?.into_inner();

    let agent = resp.agents.into_iter().find(|a| a.agent_id == agent_id);

    match agent {
        Some(a) => {
            let output = AgentEntry {
                agent_id: a.agent_id,
                pool: a.pool,
            };
            format.print(&output, |o| {
                println!("Agent: @{}", o.agent_id);
                println!("  Pool: {}", o.pool);
            });
        }
        None => {
            format.print_error(&format!("agent '{}' not found", agent_id));
            std::process::exit(1);
        }
    }

    Ok(())
}
```

- [ ] **Step 3: Register module**

Add `pub mod agent;` to `crates/swx/src/commands/mod.rs`.

- [ ] **Step 4: Build to verify**

Run: `PROTOC=... cargo build -p swx`
Expected: Compiles

- [ ] **Step 5: Commit**

```bash
git add crates/swx/src/commands/agent.rs crates/swx/src/commands/mod.rs crates/swx/src/main.rs
git commit -m "feat(cli): add agent list and agent show commands"
```

## Chunk 4: Server Tests + Workspace Verification

### Task 9: Add server-side cancel tests

**Files:**
- Modify: `crates/swxd/src/main.rs` (add tests module, or add to existing tests)

Note: swxd doesn't currently have unit tests. Since the cancel logic is simple (transition + store update), we test it indirectly via the store + task transition. Add tests directly to swx-core or as integration tests.

Actually, the cancel logic lives entirely in the server handler which is hard to unit test (requires running gRPC). The transition behavior is already tested in swx-core. So we verify via:

- [ ] **Step 1: Run full workspace tests**

Run: `PROTOC=... cargo test --workspace`
Expected: All tests pass

- [ ] **Step 2: Verify build for both binaries**

Run: `PROTOC=... cargo build -p swx -p swxd`
Expected: Both compile

- [ ] **Step 3: Commit any fixes if needed**

### Task 10: Update CLAUDE.md with CLI expansion documentation

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add new CLI commands to CLAUDE.md**

In the Build and Test section, after existing CLI commands, add:

```markdown
# New CLI commands
cargo run -p swx -- task list
cargo run -p swx -- task list --state in_progress
cargo run -p swx -- task cancel <task-id>
cargo run -p swx -- agent list
cargo run -p swx -- agent show backend
cargo run -p swx -- --json daemon status
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude-md): document new CLI commands and --json flag"
```
