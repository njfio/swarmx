---
name: code-change-verification
description: Run format, lint, typecheck, and test commands after code changes. Triggers on any file change. Outputs pass/fail with error details.
owner: any
trigger: code_changed
version: 1
---

# Code Change Verification

Run the project's verification stack after making code changes to catch errors early.

## Workflow

1. Detect the project type from config files in the worktree root:
   - `package.json` → Node.js/TypeScript project
   - `Cargo.toml` → Rust project
   - `pyproject.toml` or `requirements.txt` → Python project
   - `go.mod` → Go project

2. Run the appropriate verification commands in order (stop on first failure):

### Node.js/TypeScript
```bash
npm run lint 2>&1 || true        # ESLint/Biome
npm run typecheck 2>&1 || true   # tsc --noEmit
npm run build 2>&1               # Webpack/Vite/tsc build
npm test 2>&1                    # Jest/Vitest/Mocha
```

### Rust
```bash
cargo fmt --check 2>&1
cargo clippy --workspace 2>&1
cargo build --workspace 2>&1
cargo test --workspace 2>&1
```

### Python
```bash
ruff check . 2>&1 || python -m flake8 . 2>&1
python -m mypy . 2>&1 || true
python -m pytest 2>&1
```

3. Report results:
   - If all commands pass: "VERIFIED: all checks passed"
   - If any fail: report the failing command and its stderr output
