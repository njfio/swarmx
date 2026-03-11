# Task Intervention & Arbiter Actions Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add pause/resume/reassign/veto/lift-veto CLI commands with gRPC implementations.

**Architecture:** Add 5 new proto RPCs with AckResponse. Each server handler does load→validate→transition→save→optional re-dispatch. CLI commands use existing OutputFormat.

**Tech Stack:** Rust, tonic/prost (gRPC), clap (CLI), swx-core TaskState

---

### Task 1: Add proto messages and RPCs

**Files:**
- Modify: `proto/swx.proto`

- [ ] **Step 1: Add messages and RPCs**

Add to the SwarmX service block:
```protobuf
  rpc PauseTask(PauseTaskRequest) returns (AckResponse);
  rpc ResumeTask(ResumeTaskRequest) returns (AckResponse);
  rpc ReassignTask(ReassignTaskRequest) returns (AckResponse);
  rpc VetoTask(VetoTaskRequest) returns (AckResponse);
  rpc LiftVeto(LiftVetoRequest) returns (AckResponse);
```

Add messages at end of file:
```protobuf
message PauseTaskRequest { string task_id = 1; }
message ResumeTaskRequest { string task_id = 1; }
message ReassignTaskRequest {
  string task_id = 1;
  string agent_id = 2;
}
message VetoTaskRequest {
  string task_id = 1;
  optional string reason = 2;
}
message LiftVetoRequest { string task_id = 1; }
message AckResponse {
  bool success = 1;
  string message = 2;
}
```

- [ ] **Step 2: Add stubs to swxd for compilation**

Add stub implementations for all 5 RPCs in `crates/swxd/src/main.rs` that return `Status::unimplemented`.

- [ ] **Step 3: Build and commit**

Run: `PROTOC=... cargo build -p swx -p swxd`

```bash
git add proto/swx.proto crates/swxd/src/main.rs
git commit -m "proto: add intervention and arbiter action RPCs"
```

### Task 2: Implement server handlers

**Files:**
- Modify: `crates/swxd/src/main.rs`

- [ ] **Step 1: Implement pause_task**

```rust
async fn pause_task(&self, request: Request<pb::PauseTaskRequest>) -> Result<Response<pb::AckResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

    let mut store = self.store.lock().await;
    let mut task = store.get_task(&task_id)
        .map_err(|_| Status::not_found("task not found"))?;

    task.transition(TaskState::Blocked { reason: "paused by user".into() })
        .map_err(|e| Status::failed_precondition(format!("cannot pause task in state {:?}: {}", task.state, e)))?;

    store.update_task(&task).map_err(|e| Status::internal(e.to_string()))?;

    Ok(Response::new(pb::AckResponse { success: true, message: format!("Task {} paused", task_id) }))
}
```

- [ ] **Step 2: Implement resume_task**

```rust
async fn resume_task(&self, request: Request<pb::ResumeTaskRequest>) -> Result<Response<pb::AckResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

    let mut task = {
        let store = self.store.lock().await;
        store.get_task(&task_id).map_err(|_| Status::not_found("task not found"))?
    };

    task.transition(TaskState::Assigned)
        .map_err(|e| Status::failed_precondition(format!("cannot resume task in state {:?}: {}", task.state, e)))?;

    {
        let store = self.store.lock().await;
        store.update_task(&task).map_err(|e| Status::internal(e.to_string()))?;
    }

    // Re-dispatch to conductor
    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor,
        MessageKind::TaskAssign, task.id,
        MessagePayload::TaskAssign { description: task.description.clone(), worktree_path: None },
    );
    let _ = self.conductor_tx.send(msg).await;

    Ok(Response::new(pb::AckResponse { success: true, message: format!("Task {} resumed", task_id) }))
}
```

- [ ] **Step 3: Implement reassign_task**

Parse agent_id via serde, update task.agent, transition to Assigned, re-dispatch.

```rust
async fn reassign_task(&self, request: Request<pb::ReassignTaskRequest>) -> Result<Response<pb::AckResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;
    let agent_id: AgentId = serde_json::from_str(&format!("\"{}\"", req.agent_id))
        .map_err(|_| Status::invalid_argument(format!("unknown agent: {}", req.agent_id)))?;

    let mut task = {
        let store = self.store.lock().await;
        store.get_task(&task_id).map_err(|_| Status::not_found("task not found"))?
    };

    // Transition to Assigned if not already (may fail if in terminal state)
    if !matches!(task.state, TaskState::Assigned) {
        task.transition(TaskState::Assigned)
            .map_err(|e| Status::failed_precondition(format!("cannot reassign task in state {:?}: {}", task.state, e)))?;
    }
    task.agent = Some(agent_id);

    {
        let store = self.store.lock().await;
        store.update_task(&task).map_err(|e| Status::internal(e.to_string()))?;
    }

    // Re-dispatch
    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor,
        MessageKind::TaskAssign, task.id,
        MessagePayload::TaskAssign { description: task.description.clone(), worktree_path: None },
    );
    let _ = self.conductor_tx.send(msg).await;

    Ok(Response::new(pb::AckResponse { success: true, message: format!("Task {} reassigned to @{}", task_id, req.agent_id) }))
}
```

- [ ] **Step 4: Implement veto_task**

```rust
async fn veto_task(&self, request: Request<pb::VetoTaskRequest>) -> Result<Response<pb::AckResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

    let mut store = self.store.lock().await;
    let mut task = store.get_task(&task_id)
        .map_err(|_| Status::not_found("task not found"))?;

    let reason = req.reason.unwrap_or_else(|| "vetoed by arbiter".into());
    task.transition(TaskState::ArbiterHold { reason: reason.clone() })
        .map_err(|e| Status::failed_precondition(format!("cannot veto task in state {:?}: {}", task.state, e)))?;

    store.update_task(&task).map_err(|e| Status::internal(e.to_string()))?;

    Ok(Response::new(pb::AckResponse { success: true, message: format!("Task {} vetoed: {}", task_id, reason) }))
}
```

- [ ] **Step 5: Implement lift_veto**

```rust
async fn lift_veto(&self, request: Request<pb::LiftVetoRequest>) -> Result<Response<pb::AckResponse>, Status> {
    let req = request.into_inner();
    let task_id = TaskId::from_string(&req.task_id)
        .map_err(|e| Status::invalid_argument(format!("invalid task_id: {}", e)))?;

    let mut task = {
        let store = self.store.lock().await;
        store.get_task(&task_id).map_err(|_| Status::not_found("task not found"))?
    };

    task.transition(TaskState::InProgress)
        .map_err(|e| Status::failed_precondition(format!("cannot lift veto on task in state {:?}: {}", task.state, e)))?;

    {
        let store = self.store.lock().await;
        store.update_task(&task).map_err(|e| Status::internal(e.to_string()))?;
    }

    // Re-dispatch
    let msg = Message::new(
        AgentId::Conductor, AgentId::Conductor,
        MessageKind::TaskAssign, task.id,
        MessagePayload::TaskAssign { description: task.description.clone(), worktree_path: None },
    );
    let _ = self.conductor_tx.send(msg).await;

    Ok(Response::new(pb::AckResponse { success: true, message: format!("Veto lifted on task {}", task_id) }))
}
```

- [ ] **Step 6: Build and test**

Run: `PROTOC=... cargo build -p swxd && PROTOC=... cargo test --workspace`

- [ ] **Step 7: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(swxd): implement pause, resume, reassign, veto, lift-veto handlers"
```

### Task 3: Add CLI commands

**Files:**
- Create: `crates/swx/src/commands/intervene.rs`
- Create: `crates/swx/src/commands/veto.rs`
- Modify: `crates/swx/src/commands/mod.rs`
- Modify: `crates/swx/src/main.rs`

- [ ] **Step 1: Add Intervene and Veto to Commands enum in main.rs**

```rust
/// Intervene in a running task
Intervene {
    #[command(subcommand)]
    action: InterveneAction,
},
/// Veto or lift veto on a task
Veto {
    #[command(subcommand)]
    action: VetoAction,
},
```

Add action enums:
```rust
#[derive(Subcommand)]
enum InterveneAction {
    /// Pause a running task
    Pause { task_id: String },
    /// Resume a paused task
    Resume { task_id: String },
    /// Reassign task to a different agent
    Reassign {
        task_id: String,
        /// Agent ID (e.g., backend, @frontend)
        agent_id: String,
    },
}

#[derive(Subcommand)]
enum VetoAction {
    /// Halt a task (ArbiterHold)
    Hold {
        task_id: String,
        /// Reason for veto
        #[arg(long)]
        reason: Option<String>,
    },
    /// Lift a veto
    Lift { task_id: String },
}
```

Wire up match arms.

- [ ] **Step 2: Create intervene.rs**

Three functions: `pause()`, `resume()`, `reassign()`. Each connects to gRPC, calls the RPC, displays result.

- [ ] **Step 3: Create veto.rs**

Two functions: `hold()` (calls VetoTask), `lift()` (calls LiftVeto). Each connects to gRPC, calls the RPC, displays result.

- [ ] **Step 4: Register modules in mod.rs**

Add `pub mod intervene;` and `pub mod veto;`.

- [ ] **Step 5: Build and test**

Run: `PROTOC=... cargo build -p swx && PROTOC=... cargo test --workspace`

- [ ] **Step 6: Commit**

```bash
git add crates/swx/src/commands/intervene.rs crates/swx/src/commands/veto.rs crates/swx/src/commands/mod.rs crates/swx/src/main.rs
git commit -m "feat(cli): add intervene (pause/resume/reassign) and veto (hold/lift) commands"
```

### Task 4: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add new commands to CLAUDE.md**

Add after existing CLI commands:
```
cargo run -p swx -- intervene pause <task-id>
cargo run -p swx -- intervene resume <task-id>
cargo run -p swx -- intervene reassign <task-id> backend
cargo run -p swx -- veto hold <task-id> --reason "needs review"
cargo run -p swx -- veto lift <task-id>
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs(claude-md): document intervention and veto CLI commands"
```
