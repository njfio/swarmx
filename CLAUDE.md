# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Test

```bash
# Build everything
cargo build --workspace

# Run all tests
cargo test --workspace

# Run tests for a specific crate
cargo test -p swx-core
cargo test -p swx-store
cargo test -p swx-llm
cargo test -p swx-actors
cargo test -p swx-git
cargo test -p swx-sandbox

# Run integration tests
cargo test -p swx-actors --test e2e_task

# Build daemon and CLI binaries
cargo build -p swxd -p swx

# Run the daemon (foreground, mock LLM)
cargo run -p swxd

# Run the daemon (real Claude API)
ANTHROPIC_API_KEY=sk-ant-... cargo run -p swxd

# Use the CLI
cargo run -p swx -- daemon status
cargo run -p swx -- task create "description"
cargo run -p swx -- watch <task-id>
```

## Architecture

SwarmX is a Rust workspace with these crates:

- **swx-core** — Shared types (Task, Message, AgentId, Config). No async, no IO.
- **swx-store** — SQLite persistence (rusqlite, WAL mode). Task/message/event CRUD.
- **swx-llm** — LLM provider abstraction. `LlmProvider` trait, `ClaudeProvider`, `MockProvider`, `LlmGateway` (routing, token tracking, budgets).
- **swx-git** — Git CLI wrapper. Worktree create/list/remove.
- **swx-sandbox** — Sandbox profiles (read-only, standard, network, evolve-*) and worktree pool.
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (message router), agent implementations.
- **swxd** — Daemon binary. Boots actor system, gRPC server (tonic).
- **swx** — CLI binary (clap). Connects to swxd via gRPC.

### Message Flow

```
CLI (swx) → gRPC → swxd → Conductor → Agent → LlmGateway → Claude API
                                ↑          |
                                └──────────┘ (handoff back)
```

### Key Design Patterns

- **Actor model**: Each agent is a tokio task with a bounded mpsc mailbox. Supervisor spawns/monitors.
- **Event sourcing**: All messages logged. Task history reconstructable.
- **Mock-first development**: `MockProvider` enables testing without API calls. Set `ANTHROPIC_API_KEY` for real LLM.

## Conventions

- IDs are ULIDs (monotonic, sortable, encode time)
- TaskState is a state machine with enforced transitions
- Messages use typed ACE envelopes
- Config: `~/.swx/config.toml` (global), `{project}/.swx/project.toml` (per-project)

## PRD Reference

Full spec at `docs/prd/2026-03-09-swarmx-prd.md`
