# SwarmX

A self-improving multi-agent AI system for autonomous software development, running entirely on a single developer workstation. SwarmX implements the **Sovereign Swarm Architecture (SSA)** — specialized AI agents collaborate through an actor-based message system with quality gates, planning pipelines, and self-evolution.

## How It Works

You give SwarmX a task. A **Conductor** routes it through a pipeline:

1. **Planning** (optional) — `@spec` writes requirements, `@architect` designs the system, `@planner` decomposes into sub-tasks
2. **Execution** — Specialized agents (`@backend`, `@frontend`, `@api`, `@data`, `@infra`, `@integrator`) implement in isolated git worktrees
3. **Assurance** — Five agents review in parallel: `@reviewer` (code quality), `@tester` (coverage), `@security` (vulnerabilities), `@perf` (performance), `@docs` (documentation)
4. **Delivery** — `@merger` squash-merges the branch, `@resolver` verifies post-merge
5. **Evolution** — `@reflection` critiques completed work, skill/scaffold evolvers improve the system over time

Six quality gates enforce progression. The human ("Arbiter") retains veto authority but doesn't bottleneck delivery.

## Architecture

```
CLI (swx) ──── gRPC ──┐
Dashboard ── HTTP/SSE ─┤→ swxd (daemon)
MCP Server ── gRPC ────┘       │
                          Conductor
                         ╱    │    ╲
                   Planning  Exec  Assurance
                   Pool      Pool  Pool
                        ╲     │     ╱
                         Delivery Pool
                              │
                         Evolve Pool
```

**14 Rust crates** in a Cargo workspace:

| Crate | Purpose |
|-------|---------|
| `swx-core` | Shared types, configuration, and utilities — Task, Message, AgentId, byte/duration formatting |
| `swx-store` | SQLite persistence (WAL mode) — task/message/event/gate CRUD |
| `swx-llm` | LLM abstraction — Claude API, OpenRouter, mock provider, token budgets |
| `swx-git` | Git CLI wrapper — worktree create/list/remove |
| `swx-sandbox` | Bubblewrap sandboxing — read-only/standard/network profiles, worktree pool |
| `swx-intel` | Code intelligence — tree-sitter symbol extraction (Rust, TypeScript, Python) |
| `swx-lsp` | LSP bridge — rust-analyzer, typescript-language-server, pyright |
| `swx-index` | Semantic code search — Voyage Code 3 embeddings, LanceDB vector store |
| `swx-memory` | Agent memory — episodic/semantic stores, skill registry, consolidation |
| `swx-actors` | Actor framework — all agent implementations, tool system, quality gates |
| `swx-github` | GitHub integration — PR creation, issue sync, CI status checks |
| `swx-mcp` | MCP server — IDE integration for Claude Code, Cursor, etc. |
| `swxd` | Daemon binary — Axum HTTP/SSE (port 3000), Tonic gRPC (port 50051) |
| `swx` | CLI binary — clap + ratatui, connects via gRPC |

### Agent Registry

| Tier | Agents |
|------|--------|
| **Orchestration** | `@conductor`, `@merger`, `@resolver` |
| **Planning** | `@spec`, `@architect`, `@planner` |
| **Execution** | `@frontend`, `@backend`, `@api`, `@data`, `@infra`, `@integrator` |
| **Specialist** | `@refactor`, `@debug`, `@migrate`, `@a11y`, `@i18n` |
| **Assurance** | `@reviewer`, `@tester`, `@security`, `@perf`, `@docs` |
| **Evolution** | `@reflection`, skill evolver, scaffold evolver, memory consolidator, solution tree |

### Key Design Patterns

- **Actor model** — Each agent is a Tokio task with a bounded mpsc mailbox. Supervisor monitors lifecycle.
- **Event sourcing** — All messages persisted to SQLite. Task history fully reconstructable.
- **Quality gates** — 6 gates from spec through post-merge verification, enforced by GateKeeper.
- **Crash recovery** — On restart, non-terminal tasks are reloaded from SQLite and re-dispatched.
- **File ownership** — `.swx/ownership.toml` maps file globs to owning agents; sandbox enforces boundaries.
- **Self-improvement** — Reflection (Reflexion pattern), skill evolution, scaffold evolution, memory consolidation, solution tree search (AIDE pattern).

## Quick Start

### Prerequisites

- Rust toolchain (edition 2021)
- Node.js 18+ (for dashboard)
- [just](https://github.com/casey/just) (optional, for recipes)

### Build

```bash
cargo build --workspace

# Or with just:
just build
```

### Run the Daemon

```bash
# Mock LLM (no API key needed, for testing)
cargo run -p swxd

# Claude API (direct)
ANTHROPIC_API_KEY=sk-ant-... cargo run -p swxd

# OpenRouter (supports multiple models)
OPENROUTER_API_KEY=sk-or-... cargo run -p swxd
```

### Create a Task

```bash
# Via CLI
cargo run -p swx -- task create "Add rate limiting to the REST API" -p /path/to/project

# Via HTTP API
curl -X POST http://localhost:3000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"description": "Add rate limiting to the REST API", "project_path": "/path/to/project"}'
```

### Monitor

```bash
# Dashboard (React SPA on port 5173, proxies to daemon on 3000)
cd dashboard && npm install && npm run dev

# CLI watch
cargo run -p swx -- watch <task-id>

# CLI task list
cargo run -p swx -- task list
```

### Human Controls

```bash
# Pause / resume / cancel
cargo run -p swx -- intervene pause <task-id>
cargo run -p swx -- intervene resume <task-id>
cargo run -p swx -- task cancel <task-id>

# Veto (arbiter hold)
cargo run -p swx -- veto hold <task-id> --reason "needs review"
cargo run -p swx -- veto lift <task-id>

# Review approve / reject
cargo run -p swx -- review approve <task-id>
cargo run -p swx -- review reject <task-id> "needs more tests"
```

## Dashboard

React 19 + Vite + Tailwind CSS web UI with:

- **Timeline** — Real-time SSE event stream of all agent activity
- **Agent Grid** — Agents grouped by pool with pipeline progress, burn rate, heatmap, communication graph
- **Task Graph** — Kanban board and SVG dependency graph
- **Diff Viewer** — Per-task git diffs with syntax highlighting
- **Memory Browser** — Episodic memory search and browsing
- **Skills** — Skill registry with invocation counts
- **Evolutions** — Approve/reject/rollback evolution proposals

```bash
cd dashboard && npm install && npm run dev
# Opens at http://localhost:5173
```

## Configuration

```
~/.swx/config.toml          # Global config
<project>/.swx/project.toml # Per-project config
<project>/.swx/ownership.toml # File ownership rules
```

Example `.swx/project.toml`:

```toml
[conductor]
planning_enabled = true
max_amend_attempts = 3
merge_target = "develop"

[conductor.tree_search]
max_depth = 3
branching_factor = 3
max_concurrent = 2
```

## Skills System

Reusable workflow packages in `.agents/skills/{name}/`:

```
{skill-name}/
├── SKILL.md      # Manifest + instructions (required)
├── scripts/      # Deterministic shell work (optional)
├── references/   # Supporting docs (optional)
└── assets/       # Templates, fixtures (optional)
```

8 mandatory triggers fire automatically on qualifying changes: `code_changed`, `new_file_created`, `test_failure`, `dependency_added`, `api_changed`, `schema_changed`, `security_finding`, `pr_ready`.

## MCP Server

For IDE integration (Claude Code, Cursor, etc.):

```bash
cargo run -p swx-mcp
```

Exposes tools (`swx_task`, `swx_status`, `swx_intervene`, `swx_review`, `swx_memory_search`, `swx_veto`) and resources (`swx://tasks`, `swx://agents`, `swx://skills`, `swx://evolution`).

## HTTP API

Daemon serves 15 REST endpoints + 2 SSE streams on port 3000:

```
GET  /api/health              # Daemon health
GET  /api/tasks               # List tasks (?state=in_progress)
POST /api/tasks               # Create task
GET  /api/tasks/:id           # Task detail
GET  /api/tasks/:id/report    # Task message history
GET  /api/tasks/:id/messages  # Rich message payloads
GET  /api/tasks/:id/diff      # Git diff for task branch
POST /api/tasks/:id/approve   # Approve task
POST /api/tasks/:id/veto      # Veto (arbiter hold)
POST /api/tasks/:id/pause     # Pause task
POST /api/tasks/:id/resume    # Resume task
POST /api/tasks/:id/cancel    # Cancel task
POST /api/tasks/:id/feedback  # Send feedback to agent
GET  /api/tasks/graph          # Dependency graph (nodes + edges)
GET  /api/agents              # List agents
GET  /api/agents/:id/metrics  # Agent metrics
GET  /api/skills              # List skills
GET  /api/evolutions          # List evolutions
GET  /api/events/history      # Recent status events
GET  /api/memory/search       # Search episodic memory
GET  /api/memory/browse       # Browse memory with filters
GET  /api/events              # SSE: all events
GET  /api/events/:task_id     # SSE: events for one task
GET  /api/projects            # List projects
```

## Testing

```bash
cargo test --workspace           # All tests
cargo test -p swx-core           # Single crate
cargo test -p swx-actors --test e2e_task  # Integration tests
```

## Documentation

- **PRD** — `docs/prd/2026-03-09-swarmx-prd.md` (full product requirements)
- **Design specs** — `docs/superpowers/specs/` (per-feature architecture)
- **Implementation plans** — `docs/superpowers/plans/` (per-feature task plans)
- **Agent contract** — `agents.md` (roles, protocols, workflows)

## License

MIT
