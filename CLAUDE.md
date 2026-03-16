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
cargo test -p swx-intel
cargo test -p swx-lsp
cargo test -p swx-index
cargo test -p swx-memory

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
cargo run -p swx -- task list
cargo run -p swx -- task list --state in_progress
cargo run -p swx -- task show <task-id>
cargo run -p swx -- task cancel <task-id>
cargo run -p swx -- watch <task-id>
cargo run -p swx -- gate status <task-id>
cargo run -p swx -- agent list
cargo run -p swx -- agent show backend
cargo run -p swx -- intervene pause <task-id>
cargo run -p swx -- intervene resume <task-id>
cargo run -p swx -- intervene reassign <task-id> backend
cargo run -p swx -- veto hold <task-id> --reason "needs review"
cargo run -p swx -- veto lift <task-id>
cargo run -p swx -- skill list
cargo run -p swx -- skill list --agent tester
cargo run -p swx -- skill show <skill-id>
cargo run -p swx -- memory show
cargo run -p swx -- memory show --agent backend --limit 10
cargo run -p swx -- evolve status
cargo run -p swx -- evolve show <evolution-id>
cargo run -p swx -- evolve approve <evolution-id>
cargo run -p swx -- evolve reject <evolution-id>
cargo run -p swx -- evolve rollback <evolution-id>
cargo run -p swx -- evolve history
cargo run -p swx -- evolve history --limit 100
cargo run -p swx -- review show <task-id>
cargo run -p swx -- review approve <task-id>
cargo run -p swx -- review reject <task-id> "needs more tests"
cargo run -p swx -- project init
cargo run -p swx -- project init /path/to/project
cargo run -p swx -- project add-repo ../shared-lib
cargo run -p swx -- project list
cargo run -p swx -- project index
cargo run -p swx -- project index --full

# JSON output (works with any command)
cargo run -p swx -- --json task list
cargo run -p swx -- --json agent list

# Dashboard (React SPA, connects to swxd HTTP API)
cd dashboard && npm install && npm run dev  # dev server on :5173 (proxies /api to :3000)
cd dashboard && npm run build               # production build to dashboard/dist/

# Run the MCP server (connects to swxd via gRPC, serves MCP over stdio)
cargo run -p swx-mcp

# Run with custom gRPC address
SWX_GRPC_ADDR=http://localhost:50051 cargo run -p swx-mcp

# HTTP API (served alongside gRPC on port 3000 by default)
# Override with SWX_HTTP_ADDR=127.0.0.1:8080
curl http://localhost:3000/api/health
curl http://localhost:3000/api/tasks
curl http://localhost:3000/api/agents
curl http://localhost:3000/api/skills
curl http://localhost:3000/api/evolutions
curl http://localhost:3000/api/memory/search?q=keyword
curl -X POST http://localhost:3000/api/tasks -H 'Content-Type: application/json' -d '{"description":"my task"}'
# SSE event stream
curl http://localhost:3000/api/events
```

## Architecture

SwarmX is a Rust workspace with these crates:

- **swx-core** — Shared types (Task, Message, AgentId, Config, SkillTrigger, OwnershipMap). No async, no IO. **Skill module**: `SkillTrigger` enum (8 mandatory trigger types per PRD §14.3), `detect_triggers()` evaluates changed file paths to determine which triggers fire, `SkillInvocationResult`/`ScriptResult` types for Stage 3 execution output. **Message types**: `SkillInvokeRequest`/`SkillInvokeComplete` payloads for skill invocation routing. **Ownership module**: `OwnershipMap` loads `.swx/ownership.toml` glob-pattern-to-agent mappings, `check_write()` enforces file boundaries per PRD §12.
- **swx-store** — SQLite persistence (rusqlite, WAL mode). Task/message/event/gate-result CRUD.
- **swx-llm** — LLM provider abstraction. `LlmProvider` trait, `ClaudeProvider`, `MockProvider`, `LlmGateway` (routing, token tracking, budgets).
- **swx-git** — Git CLI wrapper. Worktree create/list/remove.
- **swx-sandbox** — Sandbox profiles (read-only, standard, network, evolve-*), worktree pool, and verification runner.
- **swx-intel** — Code intelligence via tree-sitter. `CodeIntel` facade provides symbol extraction, structural search (S-expression queries), and scope analysis for Rust, TypeScript/Tsx, and Python. Live symbol index via `notify`-based file watcher with incremental reparse. Standalone crate — no dependency on other swx crates.
- **swx-lsp** — LSP bridge for cross-file code intelligence. `LspBridge` facade spawns and manages language servers (rust-analyzer, typescript-language-server, pyright) lazily. Provides `go_to_definition`, `find_references`, `rename` (read-only), and `diagnostics`. Custom JSON-RPC transport over stdin/stdout. Depends on `swx-intel` for `Language` enum only.
- **swx-index** — Semantic code search via embeddings. Tree-sitter-aware chunking via `swx-intel`, embedding via Voyage Code 3 API (`EmbeddingProvider` trait with `VoyageProvider` and `MockProvider`), vector storage in LanceDB. `RepoIndex` facade provides `index_full`, `index_file`, `search` (with keyword fallback). Depends on `swx-intel` for symbol extraction.
- **swx-memory** — Agent memory subsystem. `EpisodicStore` for task reflections (SQLite via swx-store), `SemanticStore` for generalized patterns (LanceDB vectors), `SkillRegistry` for filesystem-based skill loading (discovery, body loading, reference loading, script path resolution, trigger-based lookup via `for_trigger()`). `Consolidator` groups similar episodes into semantic patterns via embedding similarity. `MemoryStore` facade provides unified `context_for_task()` retrieval. Depends on `swx-store` for SQLite and `swx-index` for `EmbeddingProvider`.
- **swx-actors** — Actor framework. `Actor` trait, mailbox spawn, `Conductor` (Store-backed message router with gate pipeline, LLM-based TaskRouter, planning pipeline, reviewer/amend cycle, reflection dispatch, memory context injection), `GateKeeper` service (gate checks + mandatory trigger enforcement via `check_triggers()` + 3-stage skill invocation via `invoke_skill()`), `TaskRouter` (LLM classification), agent implementations (Backend, Frontend, Api, Data, Reviewer, Resolver). **Planning module**: `SpecAgent` (@spec — produces structured requirements spec), `ArchitectAgent` (@architect — produces system design with risk register), `PlannerAgent` (@planner — decomposes design into sub-tasks dispatched to execution agents). Pipeline is `SpecAgent → Gate 1 (spec structure) → ArchitectAgent → Gate 2 (architecture + no unmitigated high risks) → PlannerAgent → sub-task dispatch`. Enabled by `planning_enabled: bool` in `ConductorConfig` (default: `true`). Planning agents use read-only tools via `build_planning_tools()` (read_file, list_files, search_files). **Assurance module**: `TesterAgent` (@tester — test coverage evaluation), `SecurityAgent` (@security — security vulnerability review), `PerfAgent` (@perf — performance concern review), `DocsAgent` (@docs — documentation completeness review). Together with the existing `ReviewerAgent` (@reviewer), these form the Assurance Pool. After Gate 3 passes, the Conductor fans out `ReviewRequest` to all registered assurance agents in parallel and advances Gate 5 only when all approve. **Execution completion**: `InfraAgent` (@infra — Dockerfiles, CI/CD, IaC), `IntegratorAgent` (@integrator — third-party API integration, webhooks). Together with Backend, Frontend, Api, Data, these form the complete Execution Pool. **Specialist agents**: `RefactorAgent` (@refactor — code restructuring), `DebugAgent` (@debug — root cause analysis), `MigrateAgent` (@migrate — schema/API migrations), `A11yAgent` (@a11y — accessibility), `I18nAgent` (@i18n — internationalization). Specialist agents use the same execution pattern (AgentRunner + tools) and are always-registered. The Conductor's `routable_agents()` method includes both Execution and Specialist pools for TaskRouter classification. **Delivery module**: `MergerAgent` (@merger — performs deterministic squash-merge of task branch into target after Gate 5; responds with merge_complete, merge_conflict, or merge_error; registered alongside `ResolverAgent` in the Delivery pool). **Evolve module**: `ReflectionAgent` (post-task self-critique via Reflexion pattern, fires on Gate 3 failure, amend cycle, and terminal state), `SkillEvolver` (periodic skill improvement — analyzes episodic failure patterns, proposes delta edits to SKILL.md files, auto-applies safe changes), `ScaffoldEvolver` (periodic systemic improvement — analyzes non-skill failures across agents, proposes edits to agent prompts, tool definitions, and workflow configs in scaffolds/). `ConsolidationAgent` (periodic memory consolidation — clusters episodic memories into semantic patterns, merges duplicates, archives old episodes, exports markdown). `SolutionTreeAgent` (AIDE-pattern tree search — parallel multi-branch solution exploration via git worktrees, verification scoring, winner selection). **Tools module**: `Tool` trait, `ToolRegistry`, `AgentRunner` (multi-turn LLM tool-use loop), `Sandbox` (path-scoped security + file ownership enforcement via `check_write()` with `OwnershipMap` integration), 9 built-in tools (read_file, write_file, edit_file, list_files, search_files, run_command, git_status, git_diff, git_commit); `build_planning_tools()` constructs the read-only subset (read_file, list_files, search_files) used by planning agents.
- **swx-github** — GitHub integration (optional). `GitHubClient` for REST API (PR creation, issue sync, label management, CI status checks). `PrBodyBuilder` generates structured PR descriptions with task info, agent chain, diff summary, test/gate results. `IssueRequest` maps tasks to GitHub issues. `state_to_labels` maps TaskState to issue labels. Enabled via `[github] integration = true` in `.swx/project.toml`.
- **swx-mcp** — MCP server for IDE integration. Exposes SwarmX functionality as MCP tools (swx_task, swx_status, swx_intervene, swx_review, swx_memory_search, swx_veto) and resources (swx://tasks, swx://agents, swx://skills, swx://evolution, swx://memory/{project}). Connects to swxd via gRPC, serves MCP protocol over stdio using rmcp. Designed for Claude Code, Cursor, and other MCP-capable editors.
- **swxd** — Daemon binary. Boots actor system, gRPC server (tonic, port 50051), HTTP/SSE API (axum, port 3000), SQLite store at `~/.swx/swx.db`. HTTP API serves 15 REST endpoints + 2 SSE streams for dashboard integration.
- **swx** — CLI binary (clap). Connects to swxd via gRPC.
- **dashboard/** — React 19 + Vite SPA for web-based swarm monitoring. Tailwind CSS, Zustand (SSE event streaming), TanStack Query (REST polling). Views: Timeline (event stream), Agents (grid by pool), Skills, Evolutions. Sidebar with task list + agent list. Task detail panel with approve/veto. Connects to swxd HTTP API on port 3000.

### Message Flow

```
CLI (swx) / MCP (swx-mcp) → gRPC ─┐
Dashboard → HTTP/SSE ─────────────┤→ swxd → Conductor → TaskRouter → Agent → LlmGateway → Claude API
                               ↑              |
                               +→ [Gate 3 pass] Assurance Pool (Reviewer, Tester, Security, Perf, Docs) → all approve → Gate 5
                               |
                               +→ Resolver (Feedback)
                               |     |
                               +←----+ (amend/defer)
                               |
                               +→ [planning_enabled] SpecAgent → Gate 1 → ArchitectAgent → Gate 2 → PlannerAgent → sub-task dispatch
                               |
                               +→ ReflectionAgent (fire-and-forget on completion/failure)
                               +→ SkillEvolver (periodic, every N tasks)
                               +→ ScaffoldEvolver (periodic, every M tasks)
                               +→ ConsolidationAgent (periodic, every K tasks)
                               +→ SolutionTreeAgent (on-demand, amend exhaustion)
```

### Key Design Patterns

- **Actor model**: Each agent is a tokio task with a bounded mpsc mailbox. Supervisor spawns/monitors.
- **Event sourcing**: All messages logged. Task history reconstructable.
- **Mock-first development**: `MockProvider` (with `with_cycling(true)` for unlimited responses) enables testing without API calls. Set `ANTHROPIC_API_KEY` for real LLM.
- **Quality gates**: Gate 3 (Implementation Complete) checks verification commands + artifacts, then invokes mandatory skill triggers via `GateKeeper.check_triggers()` and `invoke_skill()` for all changed files before advancing to InReview. Gate 5 (Merge Ready) checks gate 3 passed + InReview state. Gate 6 (Post-Merge Verified) runs verification on target branch after merge, transitions to Verified → Closed on pass or Reverting on fail; @resolver is notified for final verification. All enforced by `GateKeeper` service in the Conductor pipeline. After Gate 3, Conductor fans out `ReviewRequest` in parallel to all Assurance Pool agents (Reviewer, Tester, Security, Perf, Docs); Gate 5 advances only when all approve. Feedback from any agent routes through Resolver for amend/defer decisions. After Gate 5, the Conductor routes to `@merger` (if registered) via a `MergeRequest` message for git squash-merge into `develop`; if no merger is registered, it falls back to a direct `Merged` transition for backward compatibility. After merge, the Conductor auto-creates a GitHub PR if `[github] integration = true` in `.swx/project.toml`.
- **Task routing**: `TaskRouter` uses LLM to classify incoming tasks and route to the appropriate execution agent (Frontend, Backend, Api, Data). Falls back to Backend on unrecognized responses.
- **Amend cycle**: Reviewer feedback → Resolver triage → amend (re-send to agent) or defer (proceed). Bounded by `ConductorConfig.max_amend_attempts` (default 3, configurable in `.swx/project.toml`).
- **SharedStore**: `Arc<Mutex<Store>>` is the single source of truth for task state, replacing in-memory HashMaps.
- **Agent tool execution**: `AgentRunner` drives a multi-turn LLM→tool→LLM loop. Tools implement a `Tool` trait; `ToolRegistry` provides named dispatch. All file tools go through a path-scoped `Sandbox` that rejects absolute paths and `..` escapes. Execution agents (Backend, Frontend, Api, Data) are thin wrappers that delegate to `AgentRunner` with a per-task `Sandbox`. Planning agents receive a read-only subset via `build_planning_tools()` (read_file, list_files, search_files).
- **Planning pipeline**: When `ConductorConfig.planning_enabled` is `true` (default: `true`), new tasks first flow through `SpecAgent → Gate 1 → ArchitectAgent → Gate 2 → PlannerAgent` before execution. Gate 1 validates spec structure; Gate 2 validates architecture completeness and requires no unmitigated high risks. `PlannerAgent` output is parsed into sub-tasks that are dispatched to execution agents.
- **File ownership enforcement** (PRD §12): `OwnershipMap` loaded from `.swx/ownership.toml` maps glob patterns (e.g., `src/components/**`) to owning agent IDs. `Sandbox.with_ownership()` creates an ownership-enforced sandbox that intercepts `WriteFile`/`EditFile` tool calls and blocks writes to files the agent doesn't own, returning "OWNERSHIP VIOLATION: {path} is owned by @{owner}. Request a handoff or sub-task for this file." Fallback owner is `backend` for unmatched paths. Cross-boundary protocol: blocked agent sends `Query` message to Conductor for sub-task creation.
- **Skill system runtime** (PRD §14): 3-stage progressive loading — Stage 1 (Discovery): `SkillRegistry` loads name/description/trigger from SKILL.md frontmatter. Stage 2 (Activation): full SKILL.md body loaded into agent context. Stage 3 (Execution): scripts run in worktree sandbox, references loaded. 8 mandatory triggers (`code_changed`, `new_file_created`, `test_failure`, `dependency_added`, `api_changed`, `schema_changed`, `security_finding`, `pr_ready`) enforced by `GateKeeper.check_triggers()` which evaluates changed file paths and returns skill IDs to invoke. `GateKeeper.invoke_skill()` performs the full 3-stage invocation. Skills live in `.agents/skills/{name}/` with `SKILL.md` (required), `scripts/` (optional), `references/` (optional).
- **Evolution approval workflow** (PRD §5.4): Three safety tiers for evolution changes — AutoApply (prompt tweaks, logged), ProposeTest (new tools/workflows, tested then auto-applied), ArbiterApproval (spec changes, requires `swx evolve approve`). `EvolutionApplicator` module handles actual file apply/rollback for both skill edits and scaffold edits. CLI approve/reject/rollback route through Conductor via `EvolutionApprove`/`EvolutionReject`/`EvolutionRollback` messages for atomic file operations with backup. Auto-rollback monitoring tracks post-evolution success rate; triggers automatic rollback if failure rate exceeds `rollback_threshold` (default 10%) over 5+ tasks.

## Conventions

- IDs are ULIDs (monotonic, sortable, encode time)
- TaskState is a state machine with enforced transitions
- Messages use typed ACE envelopes
- Config: `~/.swx/config.toml` (global), `{project}/.swx/project.toml` (per-project)

## PRD Reference

Full spec at `docs/prd/2026-03-09-swarmx-prd.md`
