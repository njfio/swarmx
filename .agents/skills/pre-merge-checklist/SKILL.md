---
name: pre-merge-checklist
description: Final verification before merge - ensure all gates passed, tests green, no TODO/FIXME debt, and documentation current. Triggers when all gates pass (PR ready).
owner: any
trigger: pr_ready
version: 1
---

# Pre-Merge Checklist

Final verification before a task branch is merged.

## Workflow

1. Verify all quality gates passed (Gate 3 + Gate 5)
2. Run the full test suite one final time
3. Check for:
   - Unresolved TODO/FIXME comments in changed files
   - Console.log / debug print statements left in
   - Commented-out code that should be removed
   - Missing or outdated documentation for public APIs
4. Verify the branch is up-to-date with the merge target
5. Report: "READY TO MERGE" or list remaining items
