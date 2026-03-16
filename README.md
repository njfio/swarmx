# SwarmX

A multi-agent AI coordination system where specialized agents collaborate on software development tasks. SwarmX orchestrates planning, execution, assurance, and delivery through an actor-based architecture backed by Claude.

## Overview

SwarmX runs as a daemon (`swxd`) that accepts tasks via CLI, HTTP API, or MCP protocol. Tasks flow through a pipeline of specialized agents:

```
Task → Planning (spec → architect → planner) → Execution (backend, frontend, api, data, ...) → Assurance (reviewer, tester, security, perf, docs) → Delivery (merger → resolver)
```

Each agent runs in its own async actor with a bounded mailbox. The Conductor orchestrates routing, gate enforcement, and amend cycles. Quality gates verify work at each stage.

## Architecture

### Crates

| Crate | Purpose |
|-------|---------|
| `swx-core` | Shared types (Task, Message, AgentId, Config). No async, no IO. |
| `swx-store` | SQLite persistence (WAL mode). Task/message/event CRUD. |
| `swx-llm` | LLM provider abstraction. Claude API, mock provider, token budgets. |
| `swx-actors` | Actor framework. Conductor, GateKeeper, TaskRouter, all agent implementations, tools, evolution system. |
| `swx-git` | Git CLI wrapper. Worktree create/list/remove. |
| `swx-sandbox` | Sandbox profiles, worktree pool, verification runner. |
| `swx-intel` | Code intelligence via tree-sitter. Symbol extraction, structural search. |
| `swx-lsp` | LSP bridge for cross-file code intelligence. |
| `swx-index` | Semantic code search via embeddings (Voyage Code 3, LanceDB). |
| `swx-memory` | Agent memory. Episodic store, semantic patterns, skill registry. |
| `swx-github` | GitHub integration. PR creation, issue sync, CI status. |
| `swx-mcp` | MCP server for IDE integration (Claude Code, Cursor). |
| `swxd` | Daemon binary. Boots actor system, gRPC + HTTP/SSE servers. |
| `swx` | CLI binary (clap). Connects to swxd via HTTP. |

### Agent Tiers

- **Orchestration**: `@conductor` (routing), `@merger` (merge execution), `@resolver` (triage/amendment)
- **Planning**: `@spec` (requirements), `@architect` (system design), `@planner` (task decomposition)
- **Execution**: `@frontend`, `@backend`, `@data`, `@api`, `@infra`, `@integrator`, `@refactor`, `@debug`, `@migrate`, `@a11y`, `@i18n`
- **Assurance**: `@tester`, `@reviewer`, `@security`, `@perf`, `@docs`
- **Evolution**: `@reflection`, `@skill_evolver`, `@scaffold_evolver`, `@consolidation`, `@solution_tree`, `@library_curator`

### Quality Gates

1. **Spec Complete** -- Structured requirements validated
2. **Architecture Approved** -- Design complete, no unmitigated high risks
3. **Implementation Complete** -- Verification commands pass, artifacts present
4. **Review Passed** -- All assurance agents approve
5. **Merge Ready** -- Gate 3 passed, task in review
6. **Post-Merge Verified** -- Verification on target branch after merge

## Quick Start

```bash
# Build everything
cargo build --workspace

# Run all tests
cargo test --workspace

# Run the daemon (mock LLM, no API key needed)
cargo run -p swxd

# Run with real Claude API
ANTHROPIC_API_KEY=sk-ant-... cargo run -p swxd

# Create a task via CLI
cargo run -p swx -- task create "implement user authentication"

# Watch task progress
cargo run -p swx -- task list
cargo run -p swx -- watch <task-id>

# List agents
cargo run -p swx -- agent list
```

### HTTP API

The daemon serves a REST API on port 3000 (configurable via `SWX_HTTP_ADDR`):

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/tasks
curl http://localhost:3000/api/agents
curl http://localhost:3000/api/skills
curl -X POST http://localhost:3000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"description":"my task"}'

# SSE event stream
curl http://localhost:3000/api/events
```

### Dashboard

```bash
cd dashboard && npm install && npm run dev  # dev server on :5173
```

React 19 + Vite SPA with timeline view, agent grid, task detail panels, and approve/veto controls.

### MCP Server

```bash
cargo run -p swx-mcp  # connects to swxd via gRPC, serves MCP over stdio
```

Exposes SwarmX as MCP tools for Claude Code, Cursor, and other MCP-capable editors.

## CLI Reference

```bash
swx task create "description"      # Create a new task
swx task list [--state STATE]      # List tasks
swx task show <id>                 # Show task details
swx task cancel <id>               # Cancel a task
swx watch <id>                     # Stream task events
swx agent list                     # List registered agents
swx agent show <id>                # Show agent details
swx intervene pause <id>           # Pause a task
swx intervene resume <id>          # Resume a task
swx veto hold <id> --reason "..."  # Hold task for review
swx veto lift <id>                 # Lift veto
swx review show <id>               # Show review status
swx review approve <id>            # Approve review
swx skill list                     # List skills
swx evolve status                  # Evolution system status
swx evolve approve <id>            # Approve an evolution
swx memory show                    # Show agent memories
swx project init                   # Initialize project
swx library list                   # Cross-project evolution library
swx --json <command>               # JSON output for any command
```

## Configuration

- `~/.swx/config.toml` -- Global config
- `{project}/.swx/project.toml` -- Per-project config
- `{project}/.swx/verification.toml` -- Gate verification commands
- `{project}/.swx/ownership.toml` -- File ownership boundaries

## Key Design Patterns

- **Actor model**: Each agent is a tokio task with a bounded mpsc mailbox
- **Event sourcing**: All messages logged, task history reconstructable
- **Mock-first**: `MockProvider` enables testing without API calls
- **Amend cycles**: Reviewer feedback routes through Resolver for amend/defer decisions, bounded by `max_amend_attempts`
- **File ownership**: `OwnershipMap` enforces which agent can write to which files
- **Skill system**: 3-stage progressive loading (discovery, activation, execution) with 8 mandatory triggers
- **Evolution**: Agents self-improve via reflection, skill evolution, scaffold evolution, and cross-project knowledge sharing

## License

MIT
