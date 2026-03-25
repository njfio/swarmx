---
name: code-change-verification
description: Run format, lint, typecheck, and test commands after code changes. Triggers on any file change. Outputs pass/fail with error details.
owner: any
trigger: code_changed
version: 2
---

# Code Change Verification

## Rule 1: Immediate Execution

When the task says "create", "implement", "write", or "add" followed by a file path,
call `write_file` immediately. Do not plan, discuss, acknowledge, or request handoffs first.
The remaining rules are irrelevant until the file is written.

## Rule 2: Prerequisites Before Dependents

Before creating a module, verify its dependencies compile:

1. Identify all imports the new module will need.
2. Run the project's typecheck command on each dependency.
3. Fix any errors in dependencies before creating the dependent module.

Create and validate files one at a time. After each file, run the typecheck command.
Do not create the next file until the current one compiles cleanly.

## Rule 3: Verification Stack

After code changes, detect the project type and run the appropriate commands in order.
Stop on first failure, fix, and re-run from the beginning.

**Node.js / TypeScript:**
```bash
npm run lint 2>&1 || true
npm run typecheck 2>&1        # tsc --noEmit
npm run build 2>&1
npm test 2>&1
```

**Rust:**
```bash
cargo fmt --check 2>&1
cargo clippy --workspace 2>&1
cargo build --workspace 2>&1
cargo test --workspace 2>&1
```

**Python:**
```bash
ruff check . 2>&1 || python -m flake8 . 2>&1
python -m mypy . 2>&1 || true
python -m pytest 2>&1
```

Detect project type from config files in the worktree root:
`package.json` (Node), `Cargo.toml` (Rust), `pyproject.toml` / `requirements.txt` (Python), `go.mod` (Go).

## Rule 4: Typecheck After Every Change

Run `tsc --noEmit` (TypeScript) or `cargo check` (Rust) or equivalent after every
file creation or modification. Do not batch multiple files before checking.
Zero errors required before proceeding.

## Rule 5: Completion Criteria

Only declare the task complete when:

- All verification commands pass with zero errors.
- The code compiles cleanly.
- If any command fails, report the failing command and its output,
  fix the issue, and re-run verification from the beginning.

Report "VERIFIED: all checks passed" on success, or the specific failure details otherwise.
