# Execution Completion + Specialist Pool Design Spec

**Sub-project:** Agent Roster Expansion — Sub-project 3 of 4
**Dependencies:** Actor framework, AgentRunner, ToolRegistry, Sandbox, TaskRouter (all complete)
**PRD Reference:** §4.1.1, §4.5, §12.1

## 1. Goal

Implement the 7 remaining execution-pattern agents (2 Execution + 5 Specialist), extend the TaskRouter to classify tasks for all agent types, and register all implemented agents in the daemon startup.

## 2. Architecture

### 2.1 Agent Pattern

All 7 agents follow the identical BackendAgent execution pattern (NOT the assurance pattern used by Reviewer/Tester/etc.):

```rust
pub struct XxxAgent {
    state: AgentState,
    runner: AgentRunner,
}
```

- Hold `AgentState` + `AgentRunner` (via `Arc<LlmGateway>`)
- Implement the `Actor` trait
- Receive `TaskAssign` with description + optional worktree_path
- Create per-task `Sandbox` from worktree_path (default `"."`), build `ToolRegistry` via `build_execution_tools()` (9 tools: read_file, write_file, edit_file, list_files, search_files, run_command, git_status, git_diff, git_commit)
- Call `self.runner.run()` with a role-specific system prompt constant
- Return `Handoff` with summary + artifacts to Conductor

**Specialist agents** are registered at startup like execution agents. On-demand spawn/teardown is deferred — always-registered is simpler and sufficient.

**Naming convention:** Use `_agent` suffix for files where the agent name conflicts with Rust keywords or common identifiers. Precedent: `docs_agent.rs` for @docs. Apply to: `debug_agent.rs` for @debug.

### 2.2 New Agents

#### InfraAgent (@infra) — Execution Pool

**System Prompt Focus:** Dockerfile, CI/CD pipelines, IaC (Terraform, CloudFormation), deployment configurations, container orchestration.

**Sandbox:** Standard writable (same as Backend).

#### IntegratorAgent (@integrator) — Execution Pool

**System Prompt Focus:** Third-party API integration, webhooks, OAuth flows, external service clients, SDK wrappers.

**Sandbox:** Standard writable (same as Backend). Network sandbox profile is a Sandbox concern outside this sub-project's scope.

#### RefactorAgent (@refactor) — Specialist Pool

**System Prompt Focus:** Extract/rename/restructure operations on existing code. Move functions between modules, split large files, rename symbols consistently, simplify complex logic.

#### DebugAgent (@debug) — Specialist Pool

**System Prompt Focus:** Root cause analysis for failing tests or deployments. Read error logs, trace execution paths, identify failure points, propose targeted fixes.

#### MigrateAgent (@migrate) — Specialist Pool

**System Prompt Focus:** Schema migrations (SQL, ORM), API version migrations, data format transformations, backwards-compatible migration strategies.

#### A11yAgent (@a11y) — Specialist Pool

**System Prompt Focus:** Accessibility audit and remediation. WCAG compliance, ARIA attributes, keyboard navigation, screen reader compatibility, color contrast.

#### I18nAgent (@i18n) — Specialist Pool

**System Prompt Focus:** Internationalization setup and translation. Extract hardcoded strings, set up i18n frameworks, create translation files, handle pluralization and date/number formatting.

### 2.3 Conductor Changes — Routable Agents

**Critical:** The Conductor's `execution_agents()` method filters by `AgentPool::Execution` only. Specialist agents are in `AgentPool::Specialist` and would never be routed to without this change.

**Change:** Rename `execution_agents()` to `routable_agents()` and extend the filter to include both `AgentPool::Execution` and `AgentPool::Specialist`:

```rust
fn routable_agents(&self) -> Vec<AgentId> {
    self.agents.keys()
        .filter(|id| matches!(id.pool(),
            AgentPool::Execution | AgentPool::Specialist
        ))
        .copied()
        .collect()
}
```

Update all call sites of `execution_agents()` to use `routable_agents()`.

### 2.4 TaskRouter Extension

The TaskRouter in `router.rs` currently recognizes 4 agents (Frontend, Backend, Api, Data). Changes:

1. **Extend `agent_domains()`** to include all 7 new agents with domain descriptions
2. **Extend `parse_agent_name()`** to map new agent name strings to `AgentId` variants
3. **Fix domain overlaps:** Remove "migrations" from Data's domain (keep "database models, queries, schema design, ORM entities"). Remove "accessibility" from Frontend's domain (keep "UI components, layouts, styling, CSS, React").
4. **Update test helper `available_agents()`** to include the 7 new agents
5. **Fallback remains Backend** — no change to fallback behavior

New domain descriptions:

| Agent | Domain |
|-------|--------|
| Infra | "Dockerfiles, CI/CD pipelines, deployment configs, infrastructure-as-code, containers" |
| Integrator | "third-party API integration, webhooks, OAuth, external service clients" |
| Refactor | "code restructuring, extract/rename/move operations, simplifying complex code" |
| Debug | "debugging failing tests, root cause analysis, error tracing, targeted bug fixes" |
| Migrate | "database schema migrations, API version migrations, data format transformations" |
| A11y | "accessibility audit, WCAG compliance, ARIA attributes, keyboard navigation" |
| I18n | "internationalization, string extraction, translation files, locale formatting" |

### 2.5 Daemon Registration Update

Update `swxd/main.rs` to register all implemented agents at startup:

**Currently registered (6):** Backend, Frontend, Api, Data, Reviewer, Resolver

**Add (14 more, total 20):**
- Planning: Spec, Architect, Planner (3)
- Execution: Infra, Integrator (2)
- Specialist: Refactor, Debug, Migrate, A11y, I18n (5)
- Assurance: Tester, Security, Perf, Docs (4)

**Not registered (deferred):**
- Delivery: Merger (Sub-project 4)
- Evolve: Reflection, SkillEvolver, ScaffoldEvolver, MemoryConsolidator, SolutionTree (separate lifecycle, triggered by Conductor internally)

Update `active_agents` count in `daemon_status()` from 6 to 20. Add a comment noting this should match the number of registered agents.

**Note:** Registering planning agents means the planning pipeline becomes available when `planning_enabled: true` in `ConductorConfig`. This is the intended behavior — it was previously blocked only because the agents weren't registered.

## 3. Testing Strategy

- **Unit tests per agent (7 agents × 1 test = 7 new tests):** Follow the existing BackendAgent test pattern — one `handles_task_assign` test per agent verifying it processes TaskAssign and returns a Handoff message. This matches the existing execution agent test convention (Backend, Frontend, Api, Data each have 1 test).

- **TaskRouter tests (2 new tests):**
  - `parse_agent_name_recognizes_new_agents`: Verify `parse_agent_name()` maps all new agent name strings to correct `AgentId` variants
  - `available_agents_includes_specialists`: Verify the updated `available_agents()` helper includes specialist agents

- **Conductor test (1 new test):**
  - `routable_agents_includes_specialist_pool`: Verify `routable_agents()` returns both Execution and Specialist pool agents

- **Module registration:** Add `pub mod infra;`, `pub mod integrator;`, `pub mod refactor;`, `pub mod debug_agent;`, `pub mod migrate;`, `pub mod a11y;`, `pub mod i18n;` to `agents/mod.rs`. Note: `debug_agent.rs` avoids Rust keyword conflict (precedent: `docs_agent.rs`).

## 4. Scope Exclusions

- **Network sandbox profile**: IntegratorAgent uses the standard writable sandbox. Network-specific sandbox profiles are a Sandbox crate concern, not an agent concern.
- **On-demand spawn/teardown**: Specialist agents are always-registered. Dynamic spawning is deferred.
- **MergerAgent**: Delivery agent with GitHub integration, deferred to Sub-project 4.
- **Evolve agent registration**: Evolve agents have their own lifecycle (triggered internally by Conductor), not registered as standard mailbox actors.
