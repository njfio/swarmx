---
title: "feat: Integration Gates — Parent Build Fix Loop + Final QA + Duplicate Definition Check"
type: feat
status: active
date: 2026-03-28
---

# Integration Gates

## Problem

Sub-tasks pass Gate 3 individually but the integrated project doesn't work. 90% sub-task completion ≠ working application. Three gaps:

1. Parent consolidated build fails → straight to arbiter_hold (no fix attempt)
2. No QA agent runs on the complete integrated project
3. Agents redefine types that already exist in the shared types file

## Fix 1: Parent Build Fix Loop

**File: `crates/swx-actors/src/conductor.rs` — `try_complete_parent()` at line ~3224**

Currently: consolidated build fails → `escalate_to_arbiter_hold`. Dead end.

Change to: consolidated build fails → dispatch to an execution agent for fixing → re-verify → arbiter_hold only after 3 fix attempts.

```rust
// Line ~3230: Instead of immediate arbiter_hold on build failure:
if result.status != GateStatus::Passed {
    // Track parent build fix attempts
    let fix_attempts = parent.gate3_failure_count;
    if fix_attempts < 3 {
        parent.gate3_failure_count = parent.gate3_failure_count.saturating_add(1);
        self.update_task_in_store(&parent).await;

        // Dispatch to backend agent with the build errors
        let fix_desc = format!(
            "INTEGRATION FIX: The complete project fails to build after all sub-tasks merged.\n\
            Build errors:\n{}\n\n\
            Fix these errors in the worktree. Read .swx/docs/architecture.md for type contracts.\n\
            BEFORE WRITING CODE: search for existing type definitions before creating new ones.",
            result.output
        );
        let fix_msg = Message::new(
            AgentId::Conductor, AgentId::Backend,
            MessageKind::TaskAssign, parent_id,
            MessagePayload::TaskAssign {
                description: fix_desc,
                worktree_path: Some(wt.clone()),
            },
        );
        self.route_to_agent_nonblocking(&fix_msg);
        return; // Don't advance — wait for the fix agent to hand off
    }
    // 3 fix attempts exhausted
    self.escalate_to_arbiter_hold(parent_id, &format!("consolidated build failed after {} fix attempts: {}", fix_attempts, result.output)).await;
    return;
}
```

When the fix agent hands off, `try_complete_parent` is called again (since the parent is still "all sub-tasks done"), re-runs the build verification, and either passes or retries.

## Fix 2: Parent-Level Final QA Pass

**File: `crates/swx-actors/src/conductor.rs` — after consolidated build passes (~line 3237)**

After the build verification passes and before Gate 5, dispatch the QA agent for ONE final end-to-end check on the complete project:

```rust
// After "consolidated build verification passed":
info!(parent = %parent_id, "running final QA check on integrated project");

// Dispatch QA agent with the parent task
let qa_desc = format!(
    "FINAL INTEGRATION QA: All {} sub-tasks have been merged and the project compiles.\n\
    Run the FULL application end-to-end:\n\
    1. Start the application\n\
    2. Verify it loads completely (not stuck on loading screen)\n\
    3. Check for console errors, runtime crashes, missing functionality\n\
    4. Run browser tests if web app\n\n\
    Original task: {}",
    sibling_count, parent.description
);
let qa_msg = Message::new(
    AgentId::Conductor, AgentId::Qa,
    MessageKind::ReviewRequest, parent_id,
    MessagePayload::ReviewRequest {
        description: qa_desc,
        handoff_summary: String::new(),
        acceptance_criteria: None,
        worktree_path: self.worktree_paths.get(&parent_id).cloned(),
    },
);
self.route_to_agent_nonblocking(&qa_msg);
// Don't advance to Gate 5 yet — wait for QA response
// Set parent to InReview state and track in assurance_state
```

The QA agent's response (approved/issues) routes through the normal assurance handling. If QA reports issues, the resolver decides amend/defer. If QA approves, proceed to Gate 5.

**Key: This runs ONCE on the complete project, not per-sub-task.** The QA agent has run_command + write_file tools. It starts the dev server, runs playwright, checks for errors.

## Fix 3: Pre-Write Duplicate Definition Warning

**File: `crates/swx-actors/src/tools/write_file.rs`**

Before writing a file that contains type/interface/struct/enum/class definitions, search the worktree for existing definitions of the same names. If found, inject a warning into the tool result.

Read `write_file.rs` first. The tool's `execute()` method receives the file content. Before writing:

1. Extract definition names from the content:
   - TypeScript: `interface X`, `type X`, `enum X`, `class X`, `export interface X`
   - Rust: `struct X`, `enum X`, `trait X`
   - Python: `class X`, `def X`
   - Go: `type X struct`, `type X interface`

2. For each extracted name, search the worktree for existing definitions:
   ```rust
   let search_result = Command::new("grep")
       .args(&["-r", "--include=*.ts", "--include=*.rs", "-l", &format!("\\b{}\\b", name)])
       .arg(sandbox_root)
       .output();
   ```

3. If found in a different file, prepend a warning to the tool result:
   ```
   WARNING: 'Player' is already defined in src/types/index.ts.
   Import it instead of redefining: import { Player } from '../types';
   The file was written, but you should fix this duplicate to avoid type conflicts.
   ```

The file is still written (don't block the agent), but the warning in the tool result gives the agent a chance to fix it on the next iteration.

**Keep it simple:** Only check for exact matches of `interface/type/struct/enum/class NAME`. Don't try to parse the full AST. False positives are fine — better to warn unnecessarily than miss a real duplicate.

## Acceptance Criteria

- [ ] Parent consolidated build failure dispatches to @backend for fixing (up to 3 attempts)
- [ ] Final QA runs once on complete project after build passes (not per-sub-task)
- [ ] QA issues block Gate 5 advancement
- [ ] write_file warns when creating definitions that exist elsewhere
- [ ] All 3 fixes are generic (work for any language/framework)
- [ ] `cargo test --workspace` passes
- [ ] Existing sub-task Gate 3 pipeline unaffected

## Execution Order

Fix 1 and Fix 3 are independent. Fix 2 depends on Fix 1 (because it happens after the build check).

1. Fix 1 + Fix 3 in parallel
2. Fix 2 after Fix 1

## Sources

- `try_complete_parent()`: conductor.rs:3112
- Consolidated build check: conductor.rs:3224-3239
- Gate 5 for parent: conductor.rs:3255
- write_file tool: tools/write_file.rs
- QA agent: agents/qa.rs
