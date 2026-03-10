# SwarmX — Product Requirements Document

**Version:** 1.0.0
**Date:** 2026-03-09
**Status:** Approved
**Repository:** https://github.com/njfio/swarmx

---

## 1. Executive Summary

SwarmX is a self-improving AI coding agent platform that runs on a single developer workstation. It implements the Sovereign Swarm Architecture (SSA) defined in `agents.md` as a runtime system where specialized AI agents collaborate autonomously to plan, implement, test, review, and merge code changes across multiple repositories and languages.

The system consists of three surfaces — a headless daemon (`swxd`), a CLI (`swx`), and a web monitoring dashboard (`swx-dash`) — built on a Rust actor system where each agent is a supervised actor with its own lifecycle, mailbox, and execution context. Agents operate with full autonomy by default, with the human developer ("Arbiter") retaining veto authority via a kill switch.

What distinguishes SwarmX from other agent platforms is its **self-improvement engine**: agents reflect on their performance, evolve their own skills and workflows, modify their operational scaffolding, and consolidate learned patterns into shared knowledge — getting measurably better at coding tasks over time.

---

## 2. Goals and Non-Goals

### Goals

- Implement the agents.md Sovereign Swarm Architecture as a working runtime
- Full-autonomy agent pipeline: requirements → planning → implementation → testing → review → merge
- Self-improvement across four layers: session reflection, skill evolution, scaffold evolution, and multi-agent knowledge sharing
- Multi-repo, polyglot project support
- CLI-first developer experience with streaming real-time output
- Web dashboard for monitoring, review, and oversight
- MCP server for IDE integration (VS Code, Cursor, Claude Code)
- Event-sourced traceability for every agent action
- Sandboxed code execution with git worktree isolation

### Non-Goals

- Cloud deployment or multi-machine distribution (local workstation only, for now)
- Running local LLMs (future enhancement, abstraction planned)
- Mobile or tablet interface
- Team/multi-user collaboration features
- Production deployment pipeline (agents merge to develop/main, deployment is separate)

---

## 3. System Architecture

### 3.1 Three Surfaces

```
┌──────────────────────────────────────────────────────────────────┐
│                      DEVELOPER WORKSTATION                       │
│                                                                  │
│  ┌──────────┐   ┌────────────────┐   ┌────────────────────────┐ │
│  │  swx CLI  │   │  swx-dash      │   │    IDE (external)      │ │
│  │           │   │  (Tauri v2 or  │   │    via MCP server      │ │
│  │           │   │   browser)     │   │                        │ │
│  └─────┬────┘   └───────┬────────┘   └───────────┬────────────┘ │
│        │ gRPC           │ WS/SSE                  │ MCP stdio    │
│        │                │                         │              │
│  ┌─────▼─────────────────▼─────────────────────────▼────────────┐ │
│  │                       swxd (daemon)                           │ │
│  │                                                               │ │
│  │  Actor Supervisor Tree    Infrastructure Actors               │ │
│  │  ┌─────────────────┐     ┌──────────────────────────┐        │ │
│  │  │ Conductor        │     │ LlmGateway  CodeIntel    │        │ │
│  │  │ PlanningPool     │     │ SandboxMgr  MemoryStore  │        │ │
│  │  │ ExecutionPool    │     │ GitManager  GrpcServer   │        │ │
│  │  │ AssurancePool    │     │ HttpServer  McpServer    │        │ │
│  │  │ DeliveryPool     │     └──────────────────────────┘        │ │
│  │  │ EvolvePool       │                                         │ │
│  │  └─────────────────┘                                         │ │
│  │                                                               │ │
│  │  Storage: ~/.swx/ (SQLite + LanceDB + filesystem)            │ │
│  └───────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

**swxd** — Headless daemon. The brain. Axum HTTP/WS/SSE server, actor supervisor tree, all subsystems embedded. Runs as systemd user service or foreground process.

**swx** — CLI. Primary developer interface. Connects to swxd via gRPC over Unix domain socket. Natural language and structured task input, streaming output, mid-flight intervention, veto.

**swx-dash** — Web dashboard. Tauri v2 desktop app or browser-served SPA. Real-time agent monitoring, diff review, task graph visualization, memory browser, evolution timeline.

**MCP Server** — Fourth surface. swxd exposes MCP tools and resources so any MCP-compatible IDE can interact with the swarm.

### 3.2 Technology Stack

| Layer | Technology | Justification |
|-------|-----------|---------------|
| Daemon | Rust + Axum + Tokio | Lowest latency, smallest footprint, compile-time safety, async concurrency |
| CLI | Rust (clap + ratatui) | Same language as daemon, rich terminal output |
| Dashboard shell | Tauri v2 | Lightweight (~30MB RAM), Rust backend, system WebView |
| Dashboard frontend | React 19 + Vite | Largest ecosystem for Monaco, xterm.js, shadcn/ui |
| Components | shadcn/ui + Tailwind | Code ownership, accessibility, AI-focused extensions |
| Code editor | Monaco Editor + CodeMirror 6 | Monaco for primary editing/diffs, CM6 for multi-file views |
| Terminal | xterm.js (WebGL addon) | Industry standard, 900% faster than Canvas renderer |
| State DB | SQLite (WAL mode) | Zero-config, single-file, perfect for CRUD + event sourcing |
| Vector DB | LanceDB (embedded) | Serverless, near-in-memory speed, Apache Arrow format |
| IPC | tokio::mpsc + tokio::broadcast | Sub-microsecond in-process message passing |
| Sandboxing | Bubblewrap (bwrap) | Unprivileged, <5ms startup, used by Claude Code |
| Git | CLI git + worktrees | 100% feature parity, ecosystem tools (Worktrunk) |
| Code parsing | tree-sitter | Incremental AST parsing, 40+ languages |
| Cross-file intel | LSP (rust-analyzer, pyright, etc.) | Project-wide symbol resolution |
| Real-time transport | SSE (events) + WebSocket (terminals) | SSE for unidirectional agent events, WS for bidirectional terminal PTY |
| Frontend state | Zustand + XState + TanStack Query | Streaming state / workflow state machines / server state |
| LLM (initial) | Claude API (Opus 4.6) | Best coding performance, built-in tool use |
| Tool protocol | MCP | Industry standard, 500+ public servers |

---

## 4. Actor System

### 4.1 Supervisor Tree

```
SwxRoot (system supervisor)
├── Conductor (orchestration supervisor)
│   ├── TaskRouter
│   ├── GateKeeper
│   └── EventBus
├── PlanningPool (restart-one)
│   ├── SpecAgent
│   ├── ArchitectAgent
│   └── PlannerAgent
├── ExecutionPool (restart-one, dynamic scaling)
│   ├── ImplAgent[0..N]
│   ├── ApiAgent
│   ├── DataAgent
│   └── InfraAgent
├── AssurancePool (restart-one)
│   ├── TesterAgent
│   ├── ReviewerAgent
│   ├── SecurityAgent
│   └── DocsAgent
├── DeliveryPool (restart-one)
│   ├── MergerAgent
│   └── ResolverAgent
├── EvolvePool (restart-one)
│   ├── ReflectionAgent
│   ├── SkillEvolver
│   ├── ScaffoldEvolver
│   └── MemoryConsolidator
└── Infrastructure (restart-all)
    ├── LlmGateway
    ├── CodeIntel
    ├── SandboxManager
    ├── MemoryStore
    ├── GitManager
    ├── GrpcServer
    ├── HttpServer
    └── McpServer
```

Each agent from agents.md maps to a supervised actor. The new **EvolvePool** contains four actors not in the original spec that handle self-improvement. Infrastructure actors are always running; agent actors activate on demand.

### 4.2 Actor Lifecycle

| State | Description |
|-------|-------------|
| **Idle** | Actor exists, no active task. Minimal memory (mailbox only). |
| **Activated** | Conductor routes a task. Agent loads context: task spec, relevant files, skills, memory. |
| **Executing** | LLM loop: prompt → tool calls → observe → repeat. All actions sandboxed and logged. |
| **Handoff** | Agent packages artifacts + handoff doc, sends to Conductor. Handoff is immutable. |
| **Crashed** | Supervisor restarts actor with recovery flag. After 3 crashes → circuit breaker → escalate. |

### 4.3 Message System (ACE Envelopes)

All inter-actor communication uses typed message envelopes:

| Message Type | Flow | Persistence |
|-------------|------|-------------|
| TaskAssign | Conductor → Agent | Persisted |
| Handoff | Agent → Conductor → Next Agent | Persisted |
| Feedback | Assurance → Conductor → Resolver | Persisted |
| Query | Agent → Conductor (blocking or async) | Persisted |
| Escalation | Agent → Conductor → Arbiter | Persisted |
| Status | Agent → EventBus (broadcast) | Lossy (log only) |
| ToolRequest | Agent → Infrastructure Actor | Not persisted |
| ArbiterCommand | CLI/UI → Conductor | Persisted |

**Delivery guarantees:**
- In-process: tokio::mpsc bounded channels, sub-microsecond
- Persisted: Critical messages written to SQLite before delivery. Crash recovery replays unacknowledged messages.
- Broadcast: tokio::broadcast for fan-out to CLI, dashboard, logging. Lossy is acceptable.
- Event sourcing: All messages appended to event log. Full task history reconstructable.

### 4.4 Agent Execution Loop

```rust
loop {
    // 1. Assemble context (scoped by Conductor per agents.md §11)
    let context = ContextBuilder::new()
        .task_spec(&task)
        .agent_contract(&contract)
        .relevant_files(&code_intel)
        .memory(&memory_store, &task)
        .active_skills(&skill_registry)
        .feedback_history(&feedback)
        .build();

    // 2. Call LLM (streaming tokens → event bus)
    let response = llm_gateway.chat(&context, &tools).await?;

    // 3. Execute tool calls (sandboxed)
    for tool_call in response.tool_calls {
        let result = match tool_call.kind {
            ReadFile(p)     => sandbox.read(&p).await,
            WriteFile(p, c) => sandbox.write(&p, &c).await,
            RunCommand(cmd) => sandbox.run(&cmd).await,
            GitOp(op)       => git_manager.run(&op).await,
            Search(q)       => code_intel.search(&q).await,
            McpTool(t, a)   => mcp_server.invoke(&t, &a).await,
        };
        context.push_tool_result(result);
    }

    // 4. Check completion
    match response.stop_reason {
        EndTurn   => continue,
        Complete  => break,
        GateCheck => gate_keeper.check(&task).await?,
    }
}

// 5. Post-execution: mandatory skills
if task.touches_code() {
    skill_runner.invoke("code-change-verification", &task).await?;
}

// 6. Handoff
conductor.send(Handoff { task, artifacts, report }).await;
```

### 4.5 Dynamic Scaling

The ExecutionPool dynamically spawns ImplAgent actors for parallel sub-tasks. Each gets its own git worktree. On a 16-core/64GB machine: 4-6 concurrent ImplAgents. Planning, Assurance, and Delivery pools are fixed-size (one actor per role).

---

## 5. Self-Improvement Engine

### 5.1 Architecture Overview

```
                FEEDBACK SIGNALS
  test pass/fail, lint errors, review findings,
  merge success/fail, time-to-complete, token cost
                    │
                    ▼
            ┌──────────────┐
            │  Reflection   │  Layer 2: Session Learning
            │    Agent      │  (Reflexion pattern)
            └──────┬───────┘
                   │
       verbal self-critique stored as episodic memory
                   │
       ┌───────────┼───────────┐
       │           │           │
  ┌────▼────┐ ┌───▼────┐ ┌───▼──────────┐
  │  Skill  │ │Scaffold│ │   Memory     │  Layer 3: Cross-Session
  │ Evolver │ │Evolver │ │ Consolidator │
  └────┬────┘ └───┬────┘ └───┬──────────┘
       │          │           │
       └──────────┼───────────┘
                  │
       ┌──────────┼──────────┐
       │                     │
  ┌────▼─────┐    ┌─────────▼┐
  │ Solution │    │ Knowledge │  Layer 4: Multi-Agent Evolution
  │   Tree   │    │   Graph   │
  │  (AIDE)  │    │ (shared)  │
  └──────────┘    └───────────┘
```

### 5.2 Layer 2: Session Learning (Reflexion)

**When:** After every task completion (pass or fail) and after every failed attempt within a task.

**How:** The ReflectionAgent receives the full execution trace and generates a verbal self-critique:

```rust
struct Reflection {
    task_id: TaskId,
    outcome: Outcome,                // Pass | Fail { reason, stage }
    what_worked: Vec<String>,
    what_failed: Vec<String>,
    root_cause: Option<String>,
    strategy_for_next_attempt: Option<String>,
    generalizable_lesson: Option<String>,
}
```

On retry, the reflection is injected into the agent's context. Proven to boost pass rates from ~80% to 91% (Reflexion, NeurIPS 2023).

### 5.3 Layer 3a: Skill Evolver

**When:** Periodically (after N tasks) or when ReflectionAgent identifies a recurring failure pattern.

**What it can modify:**
- SKILL.md files (instructions, checklists, trigger conditions)
- Skill scripts (verification commands, tool configurations)
- Skill trigger rules in the operational spec
- New skill creation (Voyager pattern)

**Safety boundary:** The Skill Evolver can modify skill files and memory files but **cannot touch application source code or the daemon's own Rust code**.

**Process:**
1. Analyze failure logs for the target skill
2. Self-question: "Is the root cause in the skill instructions or the code?"
3. If skill: propose a delta edit (ACE pattern, not full rewrite)
4. Run the modified skill against the last 3 failing cases (regression test)
5. If all pass: commit with git version tag
6. If any regress: rollback and log the failed evolution attempt

### 5.4 Layer 3b: Scaffold Evolver

**When:** Systemic issues identified by ReflectionAgent (not one-off failures).

**What it can modify:**
- Agent system prompts and contract definitions
- Tool definitions (add new tools, modify descriptions)
- Context assembly rules
- Workflow graphs (task routing, gate conditions)
- The agents.md spec itself

**Safety tiers:**

| Tier | Scope | Approval |
|------|-------|----------|
| Auto-apply | Prompt tweaks, context rule changes | Automatic (logged) |
| Propose + test | New tools, workflow changes, contract mods | Tested against last 3 cases, then auto-applied |
| Arbiter approval | Spec changes, gate mods, new agent roles, safety boundary changes | Requires `swx evolve approve` |

### 5.5 Layer 3c: Memory Consolidator

**When:** Background process after task batches complete.

**What it does:** Transforms episodic memory into semantic knowledge:

- **Input:** "Task-042 failed because the auth middleware checked req.user before JWT decode. Fixed by reordering."
- **Output:** Pattern: "Express middleware ordering" / Rule: "JWT decode middleware must precede any middleware that accesses req.user" / Confidence: high (seen 4 times)

Storage: LanceDB (vectorized for retrieval) + human-readable markdown in `~/.swx/memory/`. Episodic memories older than 30 days with consolidated counterparts are archived (not deleted).

### 5.6 Layer 4: Solution Tree (AIDE Pattern)

**When:** Complex tasks where linear retry is insufficient. Conductor can promote any task to tree-search mode.

**How:** Multiple ImplAgents explore different solution branches in parallel git worktrees. Each leaf runs the full verification stack. Best-scoring branch wins. Losing branches are pruned but their reflections are kept.

**Resource budget:** Max depth 3, branching factor 2, max 4 concurrent leaf agents. Produces 4x better results than linear retry (AIDE, MLE-Bench 2025).

### 5.7 Evolution Versioning

Every evolution is versioned in `~/.swx/evolution/`:

```
evolution/
  changelog.jsonl       -- append-only log of all changes
  snapshots/            -- full state snapshots at milestones
  rollbacks/            -- revert points for failed evolutions
  experiments/          -- A/B test results for competing evolutions
```

Auto-rollback if post-evolution task success rate drops below pre-evolution baseline. Manual rollback via `swx evolve rollback <version>`.

---

## 6. Data Model

### 6.1 Core Types

```rust
// === Identity (all ULIDs — monotonic, sortable, encode creation time) ===

TaskId(Ulid)
EpicId(Ulid)
AgentId(enum)           // Conductor, Spec, Architect, Planner, Impl(u8),
                        // Api, Data, Infra, Tester, Reviewer, Security,
                        // Docs, Merger, Resolver, Reflection, SkillEvolver,
                        // ScaffoldEvolver, MemoryConsolidator
MessageId(Ulid)
SkillId(String)         // "code-change-verification"
ProjectId(Ulid)
WorktreeId(Ulid)

// === Task ===

struct Task {
    id: TaskId,
    epic: Option<EpicId>,
    title: String,
    description: String,
    agent: AgentId,
    state: TaskState,
    priority: Priority,             // Critical, High, Normal, Low
    acceptance_criteria: Vec<String>,
    inputs: Vec<Artifact>,
    outputs: Vec<Artifact>,
    constraints: Vec<String>,
    context_files: Vec<PathBuf>,
    depends_on: Vec<TaskId>,
    blocks: Vec<TaskId>,
    project: ProjectId,
    worktree: Option<WorktreeId>,
    branch: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    token_budget: Option<u64>,
    tokens_used: u64,
}

enum TaskState {
    Created, Assigned, InProgress, InReview,
    Approved, Merged, Verified, Closed,
    Blocked(String), Escalated(String),
    Cancelled, Amending(u8), Reverting,
}

// === Messages ===

struct Message {
    id: MessageId,
    timestamp: DateTime<Utc>,
    from: AgentId,
    to: AgentId,
    kind: MessageKind,
    task_ref: TaskId,
    priority: Priority,
    payload: MessagePayload,        // type-safe per MessageKind
    persisted: bool,
}

enum MessageKind {
    TaskAssign, Handoff, Feedback, Query,
    Escalation, Status, ToolRequest, ArbiterCommand,
}

struct Handoff {
    summary: String,
    artifacts: Vec<Artifact>,
    limitations: Vec<String>,
    next_focus: Vec<String>,
    deviations: Vec<String>,
    verification_report: Option<VerificationReport>,
}

struct Feedback {
    severity: Severity,             // Blocker, Major, Minor, Suggestion
    location: CodeLocation,
    description: String,
    evidence: String,
    recommendation: String,
}

// === Artifacts ===

struct Artifact {
    path: PathBuf,
    action: ArtifactAction,         // Created, Modified, Reviewed, Deleted
    checksum: Sha256,
    description: String,
}

struct CodeLocation {
    file: PathBuf,
    line: Option<u32>,
    column: Option<u32>,
    function: Option<String>,
    symbol: Option<String>,
}

// === Project ===

struct Project {
    id: ProjectId,
    name: String,
    repos: Vec<RepoConfig>,        // multi-repo support
    primary_language: Language,
    languages: Vec<Language>,
    stack_type: StackType,
    settings: ProjectSettings,
}

struct RepoConfig {
    path: PathBuf,
    remote: Option<String>,
    default_branch: String,
    worktree_root: PathBuf,
}

// === Memory ===

struct EpisodicMemory {
    id: Ulid,
    task_id: TaskId,
    agent_id: AgentId,
    project_id: ProjectId,
    timestamp: DateTime<Utc>,
    outcome: Outcome,
    reflection: Reflection,
    tools_used: Vec<String>,
    skills_invoked: Vec<SkillId>,
    duration_ms: u64,
    tokens_used: u64,
    consolidated: bool,
}

struct SemanticMemory {
    id: Ulid,
    pattern_name: String,
    description: String,
    rule: String,
    projects: Vec<ProjectId>,
    confidence: f32,
    observation_count: u32,
    source_episodes: Vec<Ulid>,
    embedding: Vec<f32>,
    created_at: DateTime<Utc>,
    last_confirmed: DateTime<Utc>,
}

struct Skill {
    id: SkillId,
    name: String,
    description: String,
    owner: AgentId,
    trigger: String,
    body: String,
    scripts: Vec<PathBuf>,
    references: Vec<PathBuf>,
    version: u32,
    success_rate: f32,
    invocation_count: u32,
}

// === Evolution ===

struct Evolution {
    id: Ulid,
    kind: EvolutionKind,            // SkillEdit, PromptEdit, ToolAdd, WorkflowChange, SpecChange
    target: String,
    diff: String,
    reason: String,
    source_episodes: Vec<Ulid>,
    safety_tier: SafetyTier,        // AutoApply, ProposeTest, ArbiterApproval
    status: EvolutionStatus,        // Proposed, Testing, Applied, RolledBack, Rejected
    pre_score: f32,
    post_score: Option<f32>,
    applied_at: Option<DateTime<Utc>>,
}
```

### 6.2 Storage Schema

**SQLite (swx.db):**

| Table | Purpose |
|-------|---------|
| tasks | Task records + state machine |
| epics | Epic groupings |
| messages | Persisted ACE envelopes |
| events | Append-only event log (event sourcing) |
| episodes | Episodic memory records |
| evolutions | Evolution changelog |
| projects | Registered project configs |
| worktrees | Active git worktree tracking |
| agent_metrics | Per-agent performance stats |
| gate_results | Quality gate pass/fail history |

**LanceDB (vectors/):**

| Table | Purpose |
|-------|---------|
| code_chunks | Repository code embeddings (tree-sitter-aware chunking) |
| semantic_memory | Extracted patterns and rules |
| skills | Skill descriptions vectorized for retrieval |
| reflections | Past reflections vectorized for similarity search |
| solutions | Voyager-style solution library |

Embedding model: voyage-code-3 via API. Dimensions: 1024. Index: IVF_PQ.

### 6.3 Storage Layout

```
~/.swx/                             # Global state
├── config.toml                     # Daemon + CLI config
├── swx.db                          # SQLite
├── vectors/                        # LanceDB tables
├── memory/
│   ├── global.md                   # Human-readable patterns
│   └── {project}.md                # Per-project learnings
├── skills/                         # Global skill library
├── evolution/
│   ├── changelog.jsonl             # All evolutions
│   ├── snapshots/                  # State snapshots
│   ├── rollbacks/                  # Revert points
│   └── experiments/                # A/B test results
├── logs/                           # Structured agent logs
└── cache/                          # LLM response cache

{project-root}/.swx/               # Per-project state
├── project.toml                    # Project registration
├── memory.md                       # Project-specific patterns
├── skills/                         # Project-specific skills (override global)
├── agents.md                       # Project-specific spec overrides
├── ownership.toml                  # File ownership map
└── worktrees/                      # Active worktree refs
```

---

## 7. CLI Interface

### 7.1 Command Structure

```
swx
  daemon
    start [--daemonize]             # start swxd
    stop                            # graceful shutdown
    status                          # health, uptime, active agents
    logs [-f] [--agent @tester]     # stream daemon logs

  project
    init [path]                     # register project, detect stack, create .swx/
    add-repo <path>                 # add repo to multi-repo project
    list                            # show registered projects
    index [--full]                  # rebuild code embeddings

  task
    "natural language description"  # default subcommand
    create --spec task.yaml         # structured spec file
    list [--state running]          # filter/list tasks
    show <task-id>                  # full detail + timeline
    cancel <task-id>                # cancel running task

  watch [task-id | @agent-id]       # live stream
    --raw                           # raw LLM output
    --tools-only                    # tool calls only
    --diff                          # streaming file diffs

  intervene
    redirect <task-id> "message"    # steer a running task
    pause <task-id>                 # pause, preserve state
    resume <task-id>                # resume paused
    reassign <task-id> @agent-id    # move to different agent

  veto
    <task-id | pr-number>           # halt merge, ARBITER_HOLD
    --revert                        # veto + revert
    lift <task-id>                  # remove hold

  review
    <task-id>                       # show diff, results, report
    approve <task-id>               # manual gate approval
    reject <task-id> "reason"       # send back with feedback

  memory
    show [--project X]              # browse memory
    search "query"                  # semantic search
    forget <memory-id>              # delete a pattern

  skill
    list [--project X]              # skills + stats
    show <skill-id>                 # full content
    history <skill-id>              # evolution history

  evolve
    status                          # pending evolutions
    approve <evolution-id>          # approve arbiter-tier
    reject <evolution-id>           # reject proposal
    rollback <version>              # revert to snapshot
    history                         # evolution changelog

  agent
    list                            # all agents + status
    show @agent-id                  # detail + metrics
    metrics [--period 7d]           # performance stats
```

### 7.2 CLI Design Principles

- **Default is natural language.** `swx task "..."` is the primary command. `swx "..."` as shorthand.
- **Streaming by default.** After creating a task, CLI stays attached. Ctrl+C detaches without cancelling. `--detach` to detach immediately.
- **Rich terminal output.** Syntax-highlighted diffs, colored status, progress spinners. `ratatui` for complex layouts.
- **Machine-readable.** `--json` flag on any command for scripting/CI.

---

## 8. Web Dashboard

### 8.1 Layout

- **Top bar:** Daemon status, active agent count, current task, resource usage (tokens/min, CPU, RAM)
- **Left sidebar:** Active tasks (colored by state), agent list (colored by status), evolution status
- **Center content:** Tabbed views (Timeline, Diff, Task Graph, Agent View)
- **Right panel:** Selected agent detail (status, context files, active skills, token budget, worktree, memory hits)
- **Bottom panel:** Tabbed terminal output per agent (xterm.js with WebGL)

### 8.2 Views

| View | Purpose |
|------|---------|
| **Timeline** | Chronological event stream for a task. Agent handoffs, tool calls, file changes, gate results. |
| **Diff** | Monaco DiffEditor showing all file changes. Side-by-side or inline. Review and approve. |
| **Task Graph** | DAG visualization of dependencies. Nodes colored by state. Critical path highlighted. |
| **Agent View** | Grid of all agents with status, current task, performance metrics. |
| **Memory Browser** | Search/browse semantic and episodic memory. Filter by project, agent, time. |
| **Evolution Timeline** | Visual history of evolutions. Before/after diffs. Success rate graphs. Rollback buttons. |

### 8.3 Technical Stack

- **Tauri v2** shell (optional — also served as browser app by swxd)
- **React 19 + Vite** SPA
- **shadcn/ui + Tailwind** components
- **Zustand** for streaming agent state
- **XState** for task lifecycle state machines
- **TanStack Query** for fetching history/configs
- **SSE** for task events + **WebSocket** for terminal PTY
- **Monaco Editor** for diff review
- **xterm.js** (WebGL addon) for agent terminal output

---

## 9. Code Intelligence

### 9.1 Tree-sitter Layer

File-level structural understanding. Parse source files into ASTs for symbol extraction, scope analysis, structural search. Incremental re-parsing on file change (<1ms). Language grammars loaded dynamically per project.

### 9.2 LSP Bridge

Cross-file, project-wide intelligence. Spawn language servers per project language (rust-analyzer, pyright, typescript-language-server, gopls). Expose as agent tools: find-references, go-to-definition, rename-symbol, diagnostics.

### 9.3 Repo Indexer

Semantic code search via embeddings. On `swx project init`: full index. Chunk by function/class (tree-sitter-aware splitting). Embed via voyage-code-3. Store in LanceDB. Incremental re-index on file changes via filesystem watcher.

### 9.4 Multi-Repo Context

Unified intelligence across multiple repositories. Embeddings tagged with repo ID. Cross-repo symbol resolution via LSP workspaces. Agents see a unified "project" view. Conductor scopes context to relevant repos per task.

---

## 10. Sandboxing

### 10.1 Git Worktrees (Filesystem Isolation)

Each task gets its own worktree from the shared `.git` database. Zero disk duplication. Clean merge path. Pre-warmed pool of 6 worktrees on 64GB machine. Cleanup: deleted after merge, preserved 24h for failed tasks.

### 10.2 Bubblewrap (Process Isolation)

Each agent command runs inside bwrap with:
- `--unshare-pid` — isolated PID namespace
- `--unshare-net` — network blocked by default
- `--ro-bind /usr, /lib` — read-only system dirs
- `--bind worktree` — writable only in agent's worktree
- `--tmpfs /tmp` — isolated temp
- `--die-with-parent` — auto-kill on agent crash

### 10.3 Sandbox Profiles

| Profile | Use | Permissions |
|---------|-----|-------------|
| read-only | @reviewer, @security | Read files, no write, no execute |
| standard | @impl, @tester, @data | Write to worktree, run builds/tests, no network |
| network | @integrator | Standard + allowlisted network endpoints |

### 10.4 Resource Limits

Per-agent cgroup limits: 2 CPU cores, 4GB RAM, 2GB disk, 30min per command, 256 PIDs.

---

## 11. LLM Gateway

### 11.1 Provider Abstraction

```rust
trait LlmProvider: Send + Sync {
    async fn chat(
        &self,
        messages: &[Message],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> Result<impl Stream<Item = ChatEvent>>;
}
```

Initial implementation: `ClaudeProvider` using Claude Opus 4.6. Future: OpenAI, Gemini, Ollama.

### 11.2 Gateway Features

- **Rate limiting:** Per-provider token bucket. Queue by task priority.
- **Response cache:** Content-addressed. Identical prompts return cached response.
- **Token tracking:** Per-agent, per-task, per-session accounting. Budget enforcement.
- **Streaming fan-out:** Tokens stream to agent actor, event bus (CLI/dashboard), and log simultaneously.
- **Model routing:** Config maps agent roles to models. E.g., @reviewer → opus, @tester → sonnet.
- **Retry with backoff:** 3x retry on transient errors. Respect Retry-After.

---

## 12. MCP Server

swxd exposes an MCP server for IDE integration:

**Tools:** swx_task, swx_status, swx_intervene, swx_review, swx_memory_search, swx_veto

**Resources:** swx://tasks, swx://agents, swx://memory/{project}, swx://skills, swx://evolution

**Transport:** stdio (editor subprocess) or streamable-http (remote). Config auto-generated by `swx project init`.

---

## 13. Quality Gates

Implementing agents.md §8 as runtime enforcement:

| Gate | Owner Actor | Passes When |
|------|------------|-------------|
| 1: Spec Complete | SpecAgent | Acceptance criteria, edge cases, NFRs defined |
| 2: Architecture Approved | ArchitectAgent | ADR written, contracts defined, no high risks |
| 3: Implementation Complete | Conductor | CI green, code-change-verification PASS, changeset valid |
| 4: Review Passed | ReviewerAgent | No blockers, coverage met, security clear, docs synced |
| 5: Merge Ready | MergerAgent | All checks green, no holds, rebased, conflict-free |
| 6: Post-Merge Verified | ResolverAgent | Post-merge CI passes, no regressions |

Gate overrides: Arbiter can override any gate. Resolver can override minor-severity failures (logged as deferred resolution).

---

## 14. User Flows

### 14.1 Natural Language Task (Happy Path)

1. Developer runs `swx task "Add rate limiting to /api/users. Sliding window, 100 req/min per key."`
2. Conductor creates TASK, routes to @spec
3. @spec produces acceptance criteria and edge cases
4. @architect runs implementation-strategy skill, assesses SAFE
5. @planner decomposes into parallel sub-tasks
6. ImplAgent[0] and ImplAgent[1] work in parallel worktrees
7. Both run code-change-verification: PASS
8. @reviewer reviews, @tester verifies, @security scans
9. All gates pass → @merger merges → post-merge verified → CLOSED

### 14.2 Mid-Flight Intervention

1. Developer runs `swx watch TASK-0052`
2. Sees agent implementing a custom LRU cache
3. Runs `swx intervene redirect TASK-0052 "Use moka crate instead"`
4. Agent acknowledges, reverts, re-implements with moka

### 14.3 Self-Evolution

1. SkillEvolver detects 3/5 Rust tasks failing clippy due to unused imports
2. Proposes delta edit to code-change-verification skill: add `cargo fix --allow-dirty` step
3. Tests against last 3 failures: all PASS
4. Auto-applies as evolution v42
5. ScaffoldEvolver proposes adding `cargo_fix` as a dedicated tool (arbiter-approval tier)
6. Developer runs `swx evolve approve evo-0089`

### 14.4 Veto and Revert

1. @merger merges TASK-0055
2. Developer notices the change breaks Stripe webhook signature check
3. Runs `swx veto TASK-0055 --revert`
4. @merger reverts, @resolver notified, issue reopened with context
5. Developer provides guidance or creates replacement task

---

## 15. Configuration

### 15.1 Global Config (~/.swx/config.toml)

```toml
[daemon]
socket = "/run/user/1000/swx.sock"  # gRPC Unix socket
http_port = 7443                     # dashboard + API
log_level = "info"

[llm]
default_provider = "claude"
default_model = "claude-opus-4-6"

[llm.claude]
api_key_env = "ANTHROPIC_API_KEY"   # env var name, not the key itself
max_concurrent_requests = 8

[llm.model_routing]
spec = "claude-opus-4-6"
architect = "claude-opus-4-6"
impl = "claude-opus-4-6"
tester = "claude-sonnet-4-6"        # cheaper for structured work
reviewer = "claude-opus-4-6"
reflection = "claude-opus-4-6"

[sandbox]
worktree_pool_size = 6
max_cpu_per_agent = 2
max_ram_per_agent = "4GB"
command_timeout = "30m"

[evolution]
auto_apply_enabled = true
arbiter_approval_required = ["SpecChange", "GateModification", "NewAgentRole"]
rollback_threshold = 0.1            # rollback if success rate drops >10%

[indexer]
embedding_model = "voyage-code-3"
chunk_max_tokens = 512
reindex_on_change = true
```

### 15.2 Per-Project Config ({project}/.swx/project.toml)

```toml
[project]
name = "my-api"
primary_language = "rust"
languages = ["rust", "typescript", "sql"]
stack_type = "rust-cargo"

[[repos]]
path = "."
remote = "origin"
default_branch = "main"

[[repos]]
path = "../shared-types"
remote = "origin"
default_branch = "main"

[overrides]
# Override global model routing for this project
[overrides.llm.model_routing]
impl = "claude-opus-4-6"           # complex Rust needs opus

# Override sandbox settings
[overrides.sandbox]
command_timeout = "45m"             # Rust compilation is slow
```

---

## 16. Crate Structure

```
swarmx/
├── Cargo.toml                      # workspace root
├── crates/
│   ├── swxd/                       # daemon binary
│   │   └── src/
│   │       ├── main.rs
│   │       ├── supervisor.rs       # actor supervisor tree
│   │       └── server.rs           # gRPC + HTTP + WS + MCP servers
│   │
│   ├── swx/                        # CLI binary
│   │   └── src/
│   │       ├── main.rs
│   │       └── commands/           # one module per command group
│   │
│   ├── swx-core/                   # shared types and traits
│   │   └── src/
│   │       ├── types.rs            # Task, Message, Agent, etc.
│   │       ├── config.rs           # config parsing
│   │       └── proto.rs            # gRPC protobuf definitions
│   │
│   ├── swx-actors/                 # actor implementations
│   │   └── src/
│   │       ├── conductor.rs
│   │       ├── agents/             # one module per agent type
│   │       │   ├── spec.rs
│   │       │   ├── architect.rs
│   │       │   ├── impl_agent.rs
│   │       │   ├── tester.rs
│   │       │   ├── reviewer.rs
│   │       │   └── ...
│   │       └── evolve/             # self-improvement actors
│   │           ├── reflection.rs
│   │           ├── skill_evolver.rs
│   │           ├── scaffold_evolver.rs
│   │           └── memory_consolidator.rs
│   │
│   ├── swx-llm/                    # LLM provider abstraction
│   │   └── src/
│   │       ├── gateway.rs          # rate limiting, caching, routing
│   │       ├── provider.rs         # LlmProvider trait
│   │       └── claude.rs           # Claude implementation
│   │
│   ├── swx-intel/                  # code intelligence
│   │   └── src/
│   │       ├── treesitter.rs       # AST parsing
│   │       ├── lsp.rs             # LSP bridge
│   │       └── indexer.rs          # embedding + LanceDB
│   │
│   ├── swx-sandbox/                # sandbox management
│   │   └── src/
│   │       ├── bwrap.rs            # bubblewrap wrapper
│   │       ├── worktree.rs         # git worktree pool
│   │       └── profiles.rs         # sandbox profiles
│   │
│   ├── swx-memory/                 # memory subsystem
│   │   └── src/
│   │       ├── store.rs            # SQLite + LanceDB unified interface
│   │       ├── episodic.rs
│   │       ├── semantic.rs
│   │       └── skills.rs           # skill registry + library
│   │
│   ├── swx-git/                    # git operations
│   │   └── src/
│   │       ├── ops.rs              # CLI git wrapper
│   │       ├── worktree.rs         # worktree management
│   │       └── diff.rs             # diff parsing
│   │
│   └── swx-mcp/                    # MCP server
│       └── src/
│           ├── server.rs
│           ├── tools.rs            # tool definitions
│           └── resources.rs        # resource definitions
│
├── dashboard/                      # swx-dash (Tauri + React)
│   ├── src-tauri/                  # Tauri Rust backend
│   ├── src/                        # React frontend
│   │   ├── components/
│   │   ├── views/                  # Timeline, Diff, TaskGraph, etc.
│   │   ├── stores/                 # Zustand stores
│   │   ├── machines/               # XState machines
│   │   └── hooks/                  # TanStack Query hooks
│   ├── package.json
│   └── vite.config.ts
│
├── proto/                          # protobuf definitions
│   └── swx.proto                   # gRPC service definition
│
├── docs/
│   └── prd/
│       └── 2026-03-09-swarmx-prd.md
│
└── .swx/                           # project's own SwarmX config (dogfooding)
```

---

## 17. Research Sources

This PRD is informed by research across 100+ sources. Key references:

**Agent Frameworks:** Claude Agent SDK, OpenAI Agents SDK, LangGraph 1.0, CrewAI, Google ADK v0.6

**Self-Improvement (proven):**
- Reflexion (NeurIPS 2023) — 91% HumanEval via verbal self-critique
- LATS (ICML 2024) — 94.4% HumanEval via tree search
- AIDE (Feb 2025) — 4x more medals than linear agents on MLE-Bench
- Live-SWE-agent (Nov 2025) — 79.2% SWE-bench Verified via runtime self-evolution
- SICA (ICLR 2025) — 17% → 53% SWE-bench via self-editing agent code
- ACE/MCE — +16.9% improvement via meta-level context evolution
- Voyager — skill library pattern, 3.3x improvement
- Letta benchmarks — plain filesystem memory scores 74%, beating vector stores

**Infrastructure:**
- Bubblewrap — <5ms sandbox startup, used by Claude Code in production
- LanceDB — embedded vector DB, near-in-memory speed
- tree-sitter MCP servers — AST-aware code intelligence for agents
- AG-UI protocol — emerging standard for agent-to-frontend streaming

**Benchmarks (Feb 2026):** Claude Opus 4.5 at 80.9% SWE-bench Verified. Agent scaffolds add 10-20 points over raw model scores.
