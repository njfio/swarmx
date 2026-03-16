---
name: dependency-review
description: Audit added/changed dependencies for known vulnerabilities, license compatibility, and staleness. Triggers when package.json, Cargo.toml, requirements.txt, or go.mod changes.
owner: any
trigger: dependency_added
version: 1
---

# Dependency Review

Audit dependencies when package manifests change.

## Workflow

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

3. Report:
   - "CLEAN: no issues found" if all checks pass
   - List each issue with severity and recommendation if problems found
