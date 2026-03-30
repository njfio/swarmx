---
name: new-file-placement
description: Verify that newly created files follow the repo's existing directory layout, naming conventions, and export patterns. Trigger when a new file is created.
owner: any
trigger: new_file_created
version: 2
---

# New File Placement

Use this when creating a new file so it lands in the right part of the repo and matches existing structure.

## Workflow

1. Inspect neighboring files before creating the new one.
2. Prefer the existing local pattern over generic conventions.
3. Keep related files together:
   tests near the feature or in the repo's established test location,
   hooks with hooks,
   shared types with shared types,
   task-view private modules under the existing view subdirectory.
4. Match existing naming style: `PascalCase`, `camelCase`, `kebab-case`, or suffix conventions already used nearby.
5. If the file needs exports, update the nearest existing barrel or module surface instead of inventing a new one.
6. Avoid adding files at the repo root unless the repo already keeps that kind of file there.
7. After creation, run the narrowest relevant check before creating the next new file.

## Repo-Specific Heuristics

- In the dashboard, prefer existing `views/<feature>/state.ts` and `sections.tsx` structure before adding a new one-off layout.
- In Rust crates, prefer existing module trees and `mod.rs`/file naming conventions already used in the crate.
- If placement is ambiguous, choose the nearest existing pattern and note the assumption.

This skill is about placement and consistency, not about forcing immediate file creation with no analysis.
