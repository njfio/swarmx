# Solution Tree (AIDE Pattern) Design Spec

**Sub-project:** Self-Improvement Engine — Sub-project 5 of 5
**Dependencies:** ReflectionAgent, SkillEvolver, ScaffoldEvolver, MemoryConsolidator (all complete)
**PRD Reference:** §5.6, §6.2, §14.1

## 1. Goal

Enable parallel exploration of multiple solution approaches for complex tasks using the AIDE pattern (Adaptive Instruction Driven Exploration). When a task fails Gate 3 or the Conductor explicitly promotes it, a `SolutionTreeAgent` orchestrates branching: it uses LLM to generate diverse strategies, creates git worktrees per branch, dispatches execution agents in parallel, collects verification scores, and selects the winning branch.

## 2. Resource Budget (from PRD §5.6)

| Parameter | Value |
|---|---|
| Max tree depth | 3 |
| Branching factor | 2 |
| Max concurrent leaf agents | 4 |
| Expected improvement | 4x over linear retry |

## 3. Architecture

### 3.1 Components

1. **TreeNode data model** (`swx-core`) — Tracks each branch in the solution tree: id, parent, depth, strategy, status, score, worktree path.

2. **Tree node storage** (`swx-store`) — SQLite `tree_nodes` table for persistent branch tracking. CRUD operations.

3. **SolutionTreeAgent** (`swx-actors/evolve`) — Stateful actor that orchestrates the tree search lifecycle. Receives `TreeSearchRequest`, generates strategies via LLM, dispatches branches, collects results, selects winner.

4. **Conductor integration** (`swx-actors`) — Promotes tasks to tree-search mode after Gate 3 failure (when amend cycle exhausted), routes branch completions back to SolutionTreeAgent.

5. **Solution storage** (`swx-memory`) — Stores winning solutions with their strategies and verification scores in the existing SemanticStore for future retrieval. Reuses the existing LanceDB infrastructure rather than adding a separate `solutions` table (YAGNI — the semantic pattern store already handles vectorized knowledge).

### 3.2 Message Flow

```
Conductor (Gate 3 fail, amends exhausted)
    │
    ▼
TreeSearchRequest { task_id, description, config }
    │
    ▼
SolutionTreeAgent
    ├── LLM: generate N diverse strategies
    ├── For each strategy:
    │   ├── Create git worktree (swx-git)
    │   ├── Create tree_node entry (swx-store)
    │   └── Send TaskAssign to execution agent
    │
    ▼ (waits for branch completions)
    │
BranchComplete { node_id, task_id, passed, score, summary }
    │ (received for each branch via Conductor routing)
    │
    ▼ (all branches complete OR depth < max)
    │
    ├── If winner found: promote winner worktree, prune losers
    ├── If no winner & depth < max: expand best branch (branch again)
    └── Send TreeSearchComplete to Conductor
```

### 3.3 State Machine

```
SolutionTreeAgent states:
  Idle → Activated → Planning → Executing → Selecting → Idle

Planning:  Received TreeSearchRequest, generating strategies via LLM
Executing: Branches dispatched, waiting for BranchComplete messages
Selecting: All branches done, choosing winner or expanding
```

## 4. Data Model

### 4.1 TreeNode (swx-core)

```rust
pub struct TreeNode {
    pub id: String,           // ULID
    pub tree_id: String,      // Groups all nodes in one search session
    pub parent_id: Option<String>,
    pub task_id: String,      // Original task being solved
    pub depth: u32,
    pub branch_index: u32,    // 0-based within siblings
    pub strategy: String,     // LLM-generated approach description
    pub worktree_path: Option<String>,
    pub branch_name: Option<String>,
    pub status: NodeStatus,
    pub score: Option<f64>,   // Verification score (0.0-1.0)
    pub summary: Option<String>, // Execution summary
    pub created_at: String,   // RFC 3339
    pub completed_at: Option<String>,
}

pub enum NodeStatus {
    Pending,
    Executing,
    Passed,     // Verification passed
    Failed,     // Verification failed
    Pruned,     // Superseded by winner
    Winner,     // Selected as best solution
}
```

### 4.2 TreeSearchConfig (swx-core)

```rust
pub struct TreeSearchConfig {
    pub max_depth: u32,          // default 3
    pub branching_factor: u32,   // default 2
    pub max_concurrent: u32,     // default 4
    pub enabled: bool,           // default false (opt-in)
}
```

Added to the main `Config` or as part of `ConductorConfig`.

### 4.3 Message Types (swx-core)

```rust
// MessageKind additions:
TreeSearchRequest,
TreeSearchComplete,
BranchComplete,

// MessagePayload additions:
TreeSearchRequest {
    task_description: String,
    config: TreeSearchConfig,
    trigger: String,     // "gate3_exhausted", "explicit", etc.
},
TreeSearchComplete {
    winner_node_id: Option<String>,
    branches_explored: u32,
    max_depth_reached: u32,
    winner_score: Option<f64>,
},
BranchComplete {
    node_id: String,
    passed: bool,
    score: f64,
    summary: String,
},
```

### 4.4 AgentId

Add `SolutionTree` variant to `AgentId` enum, in the `Evolve` pool.

## 5. SQLite Schema (swx-store)

```sql
CREATE TABLE IF NOT EXISTS tree_nodes (
    id          TEXT PRIMARY KEY,
    tree_id     TEXT NOT NULL,
    parent_id   TEXT,
    task_id     TEXT NOT NULL,
    depth       INTEGER NOT NULL DEFAULT 0,
    branch_index INTEGER NOT NULL DEFAULT 0,
    strategy    TEXT NOT NULL DEFAULT '',
    worktree_path TEXT,
    branch_name TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    score       REAL,
    summary     TEXT,
    created_at  TEXT NOT NULL,
    completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tree_nodes_tree_id ON tree_nodes(tree_id);
CREATE INDEX IF NOT EXISTS idx_tree_nodes_task_id ON tree_nodes(task_id);
```

## 6. SolutionTreeAgent Behavior

### 6.1 handle(TreeSearchRequest)

1. Set state to `Planning`
2. Generate `branching_factor` diverse strategies via LLM prompt:
   - System: "Generate N distinct approaches to solve this task. Each approach should explore a meaningfully different solution path."
   - Include task description, past failure context (from reflections)
3. For each strategy:
   a. Create worktree via `swx_git::worktree::create()`
   b. Insert TreeNode with status=Pending into store
   c. Update node status to Executing
   d. Send TaskAssign message to an execution agent with strategy-augmented description
4. Set state to `Executing`
5. Return the TaskAssign messages

### 6.2 handle(BranchComplete)

1. Update corresponding TreeNode with status, score, summary
2. Check if all nodes at current depth are complete
3. If not all complete: return empty (wait for more)
4. If all complete:
   a. Find best-scoring passing branch
   b. If winner found:
      - Mark winner node as `Winner`
      - Mark other nodes as `Pruned`
      - Clean up loser worktrees
      - Fire ReflectionRequest for each branch (preserve learnings)
      - Set state to `Idle`
      - Return `TreeSearchComplete` with winner info
   c. If no winner and depth < max_depth:
      - Take best-scoring branch (even if failed)
      - Generate new strategies branching from it
      - Create new child nodes and dispatch (go back to Executing)
   d. If no winner and depth >= max_depth:
      - Set state to `Idle`
      - Return `TreeSearchComplete` with winner_node_id = None

### 6.3 Scoring

Each branch runs through the normal execution → handoff → Gate 3 pipeline. The Conductor intercepts the Gate 3 result and converts it to a `BranchComplete`:
- `passed`: Gate 3 passed
- `score`: Normalized score based on verification output (0.0-1.0)
  - 1.0 = all checks pass
  - 0.5 = partial pass (some tests pass)
  - 0.0 = complete failure

## 7. Conductor Integration

### 7.1 Tree Search Promotion

The Conductor promotes a task to tree-search mode when:
- Gate 3 fails AND amend cycle is exhausted (max_amend_attempts reached)
- AND `tree_search_config.enabled == true`

Instead of escalating to ArbiterHold, the Conductor sends `TreeSearchRequest`.

### 7.2 Branch Routing

The Conductor needs to track which tasks are "tree search branches" so it can route their Gate 3 results as `BranchComplete` messages to the SolutionTreeAgent instead of following the normal review pipeline.

A `tree_search_tasks: HashMap<TaskId, String>` maps branch task IDs to their node IDs. When a Handoff arrives for a task in this map, Gate 3 runs but the result goes to SolutionTreeAgent as BranchComplete instead of to the Reviewer.

### 7.3 Winner Promotion

When `TreeSearchComplete` arrives with a winner:
- The winner's worktree becomes the task's worktree
- The task resumes normal flow (InReview → Reviewer → Gate 5)
- Loser worktrees are cleaned up

When `TreeSearchComplete` arrives with no winner:
- Escalate to ArbiterHold as before

## 8. Reflection Integration

All branches — winners and losers — generate reflections:
- Winners: normal success reflection via ReflectionAgent
- Losers: failure reflection with strategy context preserved
- This ensures the memory system learns from all exploration paths

## 9. Testing Strategy

- **Unit tests**: TreeNode CRUD in swx-store, message serde in swx-core
- **Integration tests**: SolutionTreeAgent with MockProvider — test full lifecycle: request → strategies → branch dispatch → completion → winner selection
- **Edge cases**: No winning branch, single branch, max depth reached, all branches fail

## 10. Scope Exclusions

- **Solutions LanceDB table**: Deferred. Winning strategies are captured via existing reflection/consolidation pipeline. A dedicated solutions table can be added later when retrieval of past solutions is needed.
- **Dynamic branching factor**: Always uses configured branching_factor, no adaptive expansion.
- **Cross-branch merging**: Winner takes all. No attempt to merge partial results from different branches.
- **Knowledge Graph**: Referenced in PRD §5.6 diagram but out of scope for this sub-project.
