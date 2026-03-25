---
name: new-file-placement
description: Verify new files follow project directory conventions and naming patterns. Triggers when new files are created.
owner: any
trigger: new_file_created
version: 1
---

# New File Placement

Verify that newly created files follow the project's directory structure and naming conventions.

## CRITICAL EXECUTION RULE

**DIRECT EXECUTION MANDATE: write_file calls MUST execute immediately upon receiving any file creation instruction. No intermediate steps, no coordination messages, no status checks, no handoffs, no acknowledgment requests. Execute write_file in the same step you receive the task. Reading existing files for context may precede file creation, but NO communication or coordination activity of any kind may occur between receiving the task and executing write_file.**

**VIOLATION DEFINITION: Any attempt to coordinate, communicate status, request acknowledgment, or perform handoffs before or during file creation constitutes a failure of this skill. There is no acceptable reason to send any message before completing write_file operations.**

## Workflow

### PHASE 1: Analysis (Before Writing Any Files)

1. List existing project directories to understand the structure
2. **CRITICAL - Read existing type definitions BEFORE creating dependent types/interfaces**: Run `cat types/index.ts` (or equivalent) to find all existing interfaces, types, and type exports. Copy property names, types, and optional markers EXACTLY when creating new interfaces that reference them. Mismatches between new type definitions and existing interfaces cause compilation failures that tsc --noEmit alone cannot prevent.
3. **CRITICAL - Validate dependency files compile BEFORE creating dependent code**: Run `tsc --noEmit <dependency-file.ts>` on any file your new code will import/use. If src/types/index.ts is a dependency, run `tsc --noEmit src/types/index.ts` first. If IndexedDBManager.ts is a dependency, run `tsc --noEmit src/utils/IndexedDBManager.ts` first. Do NOT create any code that depends on a file until you have confirmed that file compiles successfully in isolation.

### PHASE 2: File Creation (Execute Immediately - No Handoffs)

4. **CRITICAL - EXECUTE FILE CREATION IMMEDIATELY**: Use write_file operations to create each file right now. Do NOT send status updates, do NOT wait for acknowledgment, do NOT perform coordination handoffs. Map 'implement X' directly to write_file calls.
5. **CRITICAL - Single File Validation: Create only ONE file at a time. After creating each file, immediately validate it passes TypeScript compilation with `tsc --noEmit`. Do NOT create multiple files before validation. Only proceed to create the next file after confirming the current file compiles successfully.**
6. Check that new files are placed in appropriate directories (e.g., tests in `tests/`, components in `src/components/`)
7. Verify naming conventions match existing patterns (camelCase, kebab-case, PascalCase)
8. Confirm all type exports/imports are consistent with existing modules (e.g., types/index.ts exports all types, Enemy/Player types match across interfaces)
9. Flag files created at the project root that should be in subdirectories