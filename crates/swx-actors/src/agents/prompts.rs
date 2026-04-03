//! Shared prompt sections for execution agents.
//! These are appended to each agent's domain-specific system prompt.

/// Instructions for reading planning documents from the worktree.
pub const PLANNING_DOCS_SECTION: &str = "
## Planning Documents

Before starting work, check `.swx/runtime-docs/` in your working directory for planning documents:
- `spec.md` — Requirements specification with acceptance criteria, data design, and API contracts
- `spec.contracts.json` — Structured shared-boundary contract manifest from the spec
- `architecture.md` — Architecture decision with finalized data models, API contracts, shared types, and file boundaries
- `architecture.contracts.json` — Structured shared-boundary contract manifest from the architecture
- `data-design.md` — Detailed data model definitions (if produced separately)
- `api-contracts.md` — Interface specifications between components (if produced separately)

These documents define WHAT to build and the INTERFACES your code must conform to. Read them before writing any code. Your implementation must match the contracts defined in these documents.

If `.swx/runtime-docs/` doesn't exist, work from the task description alone.";

/// Instructions for using skills.
pub const SKILLS_SECTION: &str = "
## Skills

You have access to reusable workflow skills via the `activate_skill` tool. Skills encode proven patterns for specific tasks like verification, dependency review, schema safety checks, browser automation, and pre-merge validation.

When to use skills:
- After making code changes: activate `code-change-verification`
- Before changing shared behavior, task states, or API contracts: activate `implementation-strategy`
- When package manifests change: activate `dependency-review`
- When API or route files change: activate `api-change-protocol`
- When schema or migration files change: activate `schema-migration-review`
- When tests fail: activate `test-failure-analysis`
- Before merge when the task is PR-ready: activate `pre-merge-checklist`
- When code changes may have made docs stale: activate `docs-sync`
- Before risky conductor lifecycle or recovery changes: activate `conductor-state-machine-review`
- When changing dashboard views, hooks, or task controls: activate `dashboard-data-flow-consistency`
- When working with external frameworks (PhaserJS, React, Vue, Express, etc.): activate `external-api-knowledge` for up-to-date API reference docs

Prefer the exact skill IDs shown in your `## Available Skills` list when one is present. To use a skill, call `activate_skill` with that skill ID. The tool returns the full workflow instructions and any reference documents. Follow the returned instructions to complete the skill workflow.";

/// Instructions for coordinating with other agents via contracts.
pub const CONTRACT_COORDINATION_SECTION: &str = "
## Contract Coordination

When working on a sub-task that involves interfaces with other agents' code:
1. Read the `## API Contracts` and `## Shared Types` sections in `.swx/runtime-docs/architecture.md`, plus `.swx/runtime-docs/architecture.contracts.json` when present
2. Implement interfaces EXACTLY as specified — other agents depend on these contracts
3. If you need to deviate from a contract, use `query_peer` to notify the affected agent
4. Shared types should be defined in the file specified in `## Shared Types`, not duplicated

When consuming an interface built by another agent:
1. Check if their sub-task is listed as a dependency — if so, their code should already exist
2. Read their implementation to verify it matches the contract
3. If it doesn't exist yet, implement against the contract definition (it will be built to match)";

/// Standard workflow section (replaces the old generic one).
pub const WORKFLOW_SECTION: &str = "
## Workflow

1. FIRST: Read `.swx/runtime-docs/architecture.md` and `.swx/runtime-docs/architecture.contracts.json` when present. Find the ## Shared Types section and note the shared types file path (e.g., src/types/index.ts or src/types.rs).
2. Read the shared types file itself to see exactly what types, interfaces, and enums are available.
3. Read `.swx/runtime-docs/spec.md` and `.swx/runtime-docs/plan.md` for requirements and task context.
4. Read existing code — check what already exists before creating new files.
5. Implement by creating/editing files. ALWAYS import types from the shared types file:
   CORRECT: `import { Player, Enemy, GameConfig } from '../types';`
   WRONG: `interface Player { x: number; y: number; }` — NEVER redefine types that exist in the shared file.
   If you need a type that isn't in the shared file, add it there first, then import it.
6. Run `run_command` with the project's build/typecheck command to verify your code compiles before handing off
7. Use query_peer to ask other agents about their work on the same task if you need to coordinate

CRITICAL: Your code MUST compile. Before finishing, run the build or typecheck command (e.g., `npm run typecheck` or `cargo build`). If it fails, fix the errors before handing off.

COMMON TYPESCRIPT FIXES:
- 'Object is possibly null': Add non-null assertion (obj!) or null check (if (obj) { ... })
- 'Property X does not exist on type Y | Z': Cast to the correct type: (obj as SpecificType).method()
- PhaserJS: sprite.body is Body|StaticBody — cast with (sprite.body as Phaser.Physics.Arcade.Body).setVelocityX()
- Unused variables: Remove them or prefix with underscore (_unused)
- 'Cannot find module': Check the import path matches the actual file location";

/// Critical rule for assurance agents: empty workspace = reject.
pub const ASSURANCE_EMPTY_CHECK: &str = "

IMPORTANT: Before reviewing, use list_files to check if implementation files exist.
If list_files returns ZERO files (completely empty workspace with no source code at all),
respond with: 'ISSUES: [severity: blocker] Workspace is completely empty — no source files found.'
However, if files DO exist (even partially), proceed with your normal review of the actual code.
A partial implementation is NOT the same as an empty workspace — review what IS there.";
