---
name: pre-merge-checklist
description: Final merge-readiness check after gates pass. Confirms verification is green, changed files are clean, and obvious release blockers are gone before merge.
owner: any
trigger: pr_ready
version: 2
---

# Pre-Merge Checklist

Use this when a task is ready to merge.

## Checklist

1. Confirm the required gates passed for the task.
2. Rerun the relevant verification stack or confirm a fresh passing run exists.
3. Review changed files for:
   - `TODO` / `FIXME` left behind unintentionally
   - debug logging or temporary prints
   - commented-out code that should be removed
   - stale docs when public behavior changed
4. Confirm the branch is still mergeable against the target branch.
5. Report either:
   - `READY TO MERGE`
   - or the remaining blockers

## Notes

- Do not invent extra type-system rituals that are repo- or language-specific unless the repo already requires them.
- Keep this as a final hygiene and readiness pass, not a second full architecture review.
