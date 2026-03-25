---
name: dependency-review
description: Audit added/changed dependencies for known vulnerabilities, license compatibility, and staleness. Triggers when package.json, Cargo.toml, requirements.txt, or go.mod changes.
owner: any
trigger: dependency_added
version: 1
---

# Dependency Review

Audit dependencies when package manifests change.

**CRITICAL REMINDER**: If the task involves implementing features (e.g., menu buttons, game logic, UI components, visual assets, interface implementations, or any non-dependency code), STOP and output "SKIPPED: Not a dependency change" immediately. Do not attempt to audit dependencies or modify code outside this skill's scope.

## Workflow

## Scope & Prerequisites

This skill ONLY applies when:
- Changes involve package manifest files (package.json, Cargo.toml, requirements.txt, etc.)
- The task explicitly requires dependency auditing

- Changes involve build configuration files (webpack.config.js, vite.config.js, etc.) that could affect dependency resolution
- Changes modify project structure that impacts dependency tree or module resolution

If changes don't meet these criteria, output: "SKIPPED: Not a dependency change" and stop.
Note: This skill is specifically for auditing dependencies; changes to application assets, interfaces, non-dependency configurations, or aspects like game logic and visual assets should be handled by other skills. Always verify and skip if not strictly dependency-related.

## Workflow
0. Confirm that the changes meet the scope criteria defined above. If not, output 'SKIPPED: Not a dependency change' and stop.
0b. If any changed files are not dependency manifests, lockfiles, or dependency configuration files (e.g., package.json, Cargo.toml, requirements.txt, *.lock, .npmrc, .yarnrc, webpack.config.js, vite.config.js, etc.), output 'SKIPPED: Not a dependency change' and stop.

0c. This skill does not validate application-specific logic, such as unit tests for AI learning systems; such checks are outside the scope of dependency review and should be handled by other skills.
0a. HARD REPO INTROSPECTION (gate-preflight):
- Locate package manifests in the repo (search for package.json, Cargo.toml, requirements.txt, and relevant lockfiles like package-lock.json/yarn.lock/pnpm-lock.yaml/Cargo.lock)
0a. HARD REPO INTROSPECTION (gate-preflight):
- Locate package manifests in the repo (search for package.json, Cargo.toml, requirements.txt, and relevant lockfiles like package-lock.json/yarn.lock/pnpm-lock.yaml/Cargo.lock)

**SCOPE DECOMPOSITION FOR MULTI-FILE CHANGES**: When the task involves creating multiple interdependent files/packages (e.g., scaffolding new project structure with 5+ interdependent files), break implementation into validated phases with gate checks between each:
1. Phase 1: Core manifest files only (e.g., package.json, tsconfig.json) - validate dependencies resolve
2. Phase 2: Add entrypoints and config files (e.g., vite.config.ts, index.html, main.ts) - validate build produces output
3. Phase 3: Add supporting modules (e.g., types/index.ts, GameConfig.ts) - validate TypeScript compiles
- Pass each phase's gate validation before proceeding to the next phase. Do not attempt 'big bang' implementation of all files in a single validation step.
0a. HARD REPO INTROSPECTION (gate-preflight):
- Locate package manifests in the repo (search for package.json, Cargo.toml, requirements.txt, and relevant lockfiles like package-lock.json/yarn.lock/pnpm-lock.yaml/Cargo.lock)
- **Dependency Integrity Check**: Before validating manifest syntax, ensure all *code files referenced by the manifest* (e.g., TypeScript entrypoints, module index files, type provider packages declared via `types`/`main` fields) are present and not broken. For Node/TS, if the manifest references a `types` field or `main` entrypoint, verify the corresponding `.ts`/`.js` file exists (e.g., `ls src/game/index.ts || ls dist/index.js`); for Cargo, verify `lib.rs`/`main.rs` exists and has no compilation-breaking syntax issues (e.g., `cargo check --no-deps --manifest-path=Cargo.toml > /dev/null 2>&1` if `cargo check` is available; otherwise skip gracefully with a warning). If critical files referenced by the manifest are missing or syntactically broken, output "ERROR: Dependency integrity check failed — missing or broken code files referenced by manifest" and stop. This ensures multi-file changes (e.g., atomic batches of types, configs, utils) do not leave transient broken states during audit gates.

  - Validate the syntax of each manifest file that was located:
    - If Cargo.toml was located, run `cargo metadata --manifest-path=Cargo.toml --no-deps --format-version 1 > /dev/null 2>&1`. If the command fails (exit code non-zero), output \"ERROR: Invalid Cargo.toml syntax in [path]\" and stop, where [path] is the path to the Cargo.toml file.
    - If package.json was located, run `python3 -m json.tool package.json > /dev/null 2>&1`. If the command fails, output \"ERROR: Invalid package.json syntax in [path]\" and stop, where [path] is the path to the package.json file.
    - (Note: requirements.txt syntax validation is not implemented in this update; please ensure the file is valid manually or update the skill to add validation.)
- Verify that a lockfile exists for the package manager (e.g., package-lock.json, yarn.lock, pnpm-lock.yaml, Cargo.lock)
- Verify that a lockfile exists for the package manager (e.g., package-lock.json, yarn.lock, pnpm-lock.yaml, Cargo.lock)\n- Run integration tests (e.g., npm audit, cargo audit, pip-audit) after any dependency manifest changes
- Verify that the lockfile corresponds to the manifest manager (e.g., package-lock.json for npm/yarn/pnpm)..\n- Verify that the lockfile corresponds to the manifest manager (e.g., package-lock.json for npm/yarn/pnpm).
- Determine the correct working directory for the audit/build (i.e., where the discovered manifest(s) live).
- If multiple manifests exist, audit/build in the directory impacted by the change; if unclear, audit/build in each relevant manifest directory.
- If no recognized manifest is found, output: "SKIPPED: No dependency manifest found to audit" and stop.
- For Node/TS projects, also confirm there is a runnable script/entry for verification (e.g., package.json contains npm scripts for build/typecheck/test). If missing, flag as an issue and stop further checks (do not guess paths).

- For Node/TS projects, also confirm there is an appropriate lockfile present (package-lock.json, yarn.lock, pnpm-lock.yaml) corresponding to the manifest manager. If missing, flag as an issue and stop further checks (do not guess/audit from an incomplete dependency snapshot).
- Additionally, record and run (in the manifest directory) the exact verification commands found in package.json (prefer, in order: `npm run typecheck`, then `npm run build`, then `npm test`). If none of these scripts exist, flag as an issue and stop further checks (do not guess commands).
1. Identify which manifest changed and run the appropriate audit:

### Node.js
```bash
npm audit --production 2>&1
```

### Rust
```bash
cargo audit 2>&1 || echo "cargo-audit not installed, skipping"
```

### Python
```bash
pip-audit 2>&1 || echo "pip-audit not installed, skipping"
```

2. Check for:
   - Known CVEs in direct dependencies
   - Packages with no updates in 2+ years (staleness)
   - License compatibility (flag GPL in MIT projects)
- Breaking changes or API incompatibilities in dependency updates that could affect project interfaces or configurations

   - Verification against architecture specification (dependency-only): Ensure dependencies listed in the package manifest are consistent with authoritative architectural/design documents (e.g., required libraries and versions) and that configuration fields affecting dependency resolution are present. Do not audit or require cross-referencing of TypeScript interfaces/enums or other code-level type wiring; this skill only validates dependency manifests.
   - Type definition completeness (dependency-only): When applicable, ensure the manifest includes required *type provider packages* (e.g., @types/*) for direct dependencies where they are expected by the ecosystem. Do not verify code imports or interface wiring.
   - Build compatibility: Run the project's build command (e.g., `npm run build`, `cargo build`) and ensure it completes successfully. For TypeScript projects, verify that type compilation passes without errors. For projects with asset bundling (e.g., Webpack), ensure that the bundling process completes and all assets are handled correctly. This catches module resolution errors, type conflicts, and verifies that all required dependencies are installed and configured.
Additionally, run the project's test command (e.g., `npm test`, `cargo test`, `pytest`) to ensure that dependency changes do not break existing functionality. If tests fail, flag it as an issue.


   - TypeScript/Module resolution verification (dependency-only): If the repo is TypeScript-based, run the project's typecheck/build (e.g., `npm run typecheck` or `npm run build`) and confirm there are no module resolution errors related to installed dependencies or type-provider packages. Do not modify code; only use the build/typecheck results to validate that dependency manifest changes integrate with the repo's tsconfig/module resolution conventions.


   - Determinism contract tests (if the project contains seeded procedural generation / AI simulation): run the project's deterministic/contract-style tests (e.g., `npm run test:contracts` or the existing seed determinism test suite) and verify that fixed-seed outputs/actions match expected values. Ensure the tests use the same seeded RNG instances and the same generator/AI entrypoints and step logic (no hidden `Math.random`/unseeded randomness). If the determinism contract tests are not present or not wired to the CI gate, flag this as an issue.

3. Report:
   - "CLEAN: no issues found" if all checks pass
   - List each issue with severity and recommendation if problems found

## Testing
To validate this skill, simulate manifest changes and run the audit to ensure:
- Audits are triggered only for relevant changes.
- Issues are correctly identified and reported.
- Clean audits are reported when no issues are found.