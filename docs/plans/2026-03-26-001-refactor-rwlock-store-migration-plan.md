---
title: "refactor: Migrate Arc<Mutex<Store>> to Arc<RwLock<Store>>"
type: refactor
status: active
date: 2026-03-26
---

# Migrate Store from Mutex to RwLock

## Problem

The daemon deadlocks at pool_size > 1 because ALL store access (reads and writes) serializes through a single `Arc<tokio::sync::Mutex<Store>>`. With 6 concurrent assurance agents + the conductor + evolution agents, one thread holds the Mutex across an await point and everything else blocks forever.

**Observed behavior:** daemon hangs (process alive, HTTP unresponsive) after 10-20 minutes at pool_size=3. Confirmed NOT OOM — 65MB RSS with 40GB available.

**Root cause:** `tokio::sync::Mutex` provides exclusive access. Reads (get_task, list_tasks, get_artifact) vastly outnumber writes (insert_task, update_task, insert_message) but all compete for the same exclusive lock.

## Solution

Replace `Arc<tokio::sync::Mutex<Store>>` with `Arc<tokio::sync::RwLock<Store>>` across the entire codebase. This allows concurrent readers while writes get exclusive access. SQLite WAL mode (already enabled) supports this pattern.

## Scope

- **233 call sites** across **17 source files** + **7 test files**
- **7 `blocking_lock()` calls** in recovery.rs → become `blocking_read()` or `blocking_write()`
- **Type alias** `SharedStore` in gatekeeper.rs needs updating

## Implementation

### Step 1: Change the type alias and constructor

**File: `crates/swx-actors/src/gatekeeper.rs`**
```rust
// Before
pub type SharedStore = Arc<Mutex<Store>>;
// After
pub type SharedStore = Arc<tokio::sync::RwLock<Store>>;
```

**File: `crates/swxd/src/main.rs`**
```rust
// Before
let shared_store = Arc::new(tokio::sync::Mutex::new(store));
// After
let shared_store = Arc::new(tokio::sync::RwLock::new(store));
```

### Step 2: Mechanical replacement across all files

For each `store.lock().await`:
- If the next operation is a READ (`get_*`, `list_*`, `count*`, `search*`, `load*`, `find*`): → `store.read().await`
- If the next operation is a WRITE (`insert_*`, `update_*`, `delete_*`, `record_*`, `store_*`): → `store.write().await`

**Files to update (17 source + 7 test):**

| File | lock() calls | Read | Write | Notes |
|------|-------------|------|-------|-------|
| `conductor.rs` | ~100 | ~70 | ~30 | Largest file. Most reads are get_task/list_tasks. Writes are update_task/insert_message. |
| `gatekeeper.rs` | ~15 | ~12 | ~3 | Gate checks are reads. Artifact checks are reads. |
| `http.rs` | ~35 | ~35 | ~0 | ALL reads — HTTP handlers only query data. |
| `main.rs` | ~8 | ~3 | ~5 | Startup initialization, some writes. |
| `recovery.rs` | ~7 | ~5 | ~2 | Uses `blocking_lock()` → `blocking_read()`/`blocking_write()` |
| `worktree.rs` | ~5 | ~3 | ~2 | Cleanup queries + deletes. |
| `episodic.rs` | ~7 | ~4 | ~3 | Memory store queries + inserts. |
| `library_curator.rs` | ~16 | ~10 | ~6 | Library queries + principle updates. |
| `reflection.rs` | ~3 | ~1 | ~2 | Episodic store access. |
| `scaffold_evolver.rs` | ~3 | ~2 | ~1 | Read failures, write evolution. |
| `skill_evolver.rs` | ~3 | ~2 | ~1 | Same pattern. |
| `solution_tree.rs` | ~5 | ~3 | ~2 | Read task state, write scores. |
| Tests (7 files) | ~26 | ~15 | ~11 | Test setup uses writes, assertions use reads. |

### Step 3: Handle blocking_lock() in recovery.rs

`tokio::sync::RwLock` provides `blocking_read()` and `blocking_write()` for sync contexts:

```rust
// Before
let store_guard = store.blocking_lock();
let tasks = store_guard.list_recoverable_tasks();
// After
let store_guard = store.blocking_read();
let tasks = store_guard.list_recoverable_tasks();
```

### Step 4: Verify no lock-across-await

The key correctness constraint: never hold a write guard across an `.await` point. Scan for patterns like:
```rust
let mut store = self.store.write().await;
store.some_operation();
some_async_call().await;  // ← DEADLOCK: still holding write guard
store.another_operation();
```

Fix by dropping the guard before awaiting:
```rust
{
    let mut store = self.store.write().await;
    store.some_operation();
} // guard dropped
some_async_call().await;
{
    let mut store = self.store.write().await;
    store.another_operation();
}
```

### Step 5: Run tests

```bash
cargo test --workspace
```

All 340+ tests must pass. The test files use the same `Arc<Mutex<Store>>` pattern and need the same migration.

## Execution Strategy

Use a subagent per file cluster to parallelize:

1. **Cluster A** (types + main): `gatekeeper.rs` (type alias) + `main.rs` (constructor) — must go first
2. **Cluster B** (conductor): `conductor.rs` alone — largest file, ~100 changes
3. **Cluster C** (evolve): `reflection.rs` + `scaffold_evolver.rs` + `skill_evolver.rs` + `solution_tree.rs` + `library_curator.rs`
4. **Cluster D** (infra): `recovery.rs` + `worktree.rs` + `episodic.rs` + `http.rs`
5. **Cluster E** (tests): all 7 test files

Clusters B-E can run in parallel after Cluster A completes.

## Acceptance Criteria

- [ ] `SharedStore` type alias uses `RwLock`
- [ ] All `store.lock().await` replaced with `store.read().await` or `store.write().await`
- [ ] All `store.blocking_lock()` replaced with `store.blocking_read()` or `store.blocking_write()`
- [ ] No write guards held across await points
- [ ] `cargo test --workspace` passes
- [ ] Daemon runs stable at pool_size=3 for 30+ minutes without hanging

## Risk

- **Low:** This is a mechanical refactor. Each change is `lock()` → `read()` or `write()`. The logic doesn't change.
- **Medium:** Misclassifying a write as a read would cause a compile error (immutable ref can't call `&mut self` methods), so the compiler catches mistakes.
- **Medium:** Holding write guard across await could cause deadlock worse than Mutex. Must verify no cross-await holds.
