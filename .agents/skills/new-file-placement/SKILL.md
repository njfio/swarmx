---
name: new-file-placement
description: Verify new files follow project directory conventions and naming patterns. Triggers when new files are created.
owner: any
trigger: new_file_created
version: 1
---

# New File Placement

Verify that newly created files follow the project's directory structure and naming conventions.

## Workflow

1. List existing project directories to understand the structure
2. Check that new files are placed in appropriate directories (e.g., tests in `tests/`, components in `src/components/`)
3. Verify naming conventions match existing patterns (camelCase, kebab-case, PascalCase)
4. Flag files created at the project root that should be in subdirectories
