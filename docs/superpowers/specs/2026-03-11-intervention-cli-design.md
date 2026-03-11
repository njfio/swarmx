# Task Intervention & Arbiter Actions Design Spec

**Sub-project:** CLI & gRPC Expansion — Sub-project 2 of 6
**Dependencies:** CLI Core Expansion (complete), TaskState machine (complete)
**PRD Reference:** §7.1 (intervene, veto commands), §15.1 (Intervention + Arbiter RPCs)

## 1. Goal

Enable users to control running tasks via CLI: pause/resume tasks, reassign to different agents, veto tasks (ArbiterHold), and lift vetos. These are all state transitions on tasks, optionally followed by re-dispatch to the conductor.

## 2. Architecture

### 2.1 Proto Changes

**New RPCs:**
```protobuf
rpc PauseTask(PauseTaskRequest) returns (AckResponse);
rpc ResumeTask(ResumeTaskRequest) returns (AckResponse);
rpc ReassignTask(ReassignTaskRequest) returns (AckResponse);
rpc VetoTask(VetoTaskRequest) returns (AckResponse);
rpc LiftVeto(LiftVetoRequest) returns (AckResponse);
```

**New messages:**
```protobuf
message PauseTaskRequest { string task_id = 1; }
message ResumeTaskRequest { string task_id = 1; }
message ReassignTaskRequest { string task_id = 1; string agent_id = 2; }
message VetoTaskRequest { string task_id = 1; optional string reason = 2; }
message LiftVetoRequest { string task_id = 1; }
message AckResponse { bool success = 1; string message = 2; }
```

### 2.2 Server Implementation

Each handler follows the same pattern:
1. Parse task_id from request
2. Load task from store
3. Validate and perform state transition
4. Update store
5. Optionally send a re-dispatch message to conductor_tx

**State transitions:**

| Command | From State | To State | Re-dispatch? |
|---------|-----------|----------|-------------|
| Pause | InProgress | Blocked{paused by user} | No |
| Resume | Blocked | Assigned | Yes — send TaskAssign to conductor |
| Reassign | InProgress, Assigned, Blocked | (keep state or Assigned) | Yes — send TaskAssign with forced agent |
| Veto | InProgress, InReview, Approved | ArbiterHold{reason} | No |
| LiftVeto | ArbiterHold | InProgress | Yes — send TaskAssign to conductor |

**Re-dispatch:** Send a `TaskAssign` message to `conductor_tx` with `from: Conductor, to: Conductor`. The conductor's `route_sub_task` will classify and route. For `reassign`, set `task.agent` before sending so routing respects the assignment.

**Reassign detail:** The conductor's route_sub_task re-classifies tasks. To force assignment, we update `task.agent` in the store. For simplicity, we transition the task to `Assigned` state (from any state where reassignment is valid) and re-dispatch. The conductor will read the pre-set agent from the store.

Actually, route_sub_task always re-classifies via TaskRouter. To force the assignment, we modify route_sub_task to check if `task.agent` is already set and the message contains a "forced" hint. For simplicity in this sub-project, the reassign handler sends a `TaskAssign` message directly to the target agent (bypassing the conductor's routing), with `to: target_agent`. The conductor's `run()` loop handles this via the `route_to_agent` wildcard arm.

### 2.3 CLI Commands

```
swx intervene pause <task-id>
swx intervene resume <task-id>
swx intervene reassign <task-id> <agent-id>
swx veto <task-id> [--reason "text"]
swx veto lift <task-id>
```

All commands support `--json` via the global flag (already implemented).

### 2.4 Agent ID Validation

The `reassign` command needs to validate that the target agent_id exists. Parse the agent string (strip leading `@`) and validate against `AgentId::from_str`. Since `AgentId` uses `strum::EnumString`, we can try parsing. If it fails, return an error listing valid agents.

For the CLI, we import `std::str::FromStr` and parse the agent_id. For the server, validation happens before the state transition.

## 3. Testing Strategy

- **State transition tests:** TaskState transitions are already tested in swx-core. No new unit tests needed for the state machine itself.
- **Proto compilation:** Building workspace validates proto changes.
- **Integration:** Manual testing with `cargo run -p swx`. The server handlers are thin (load→transition→save→optional re-dispatch).

## 4. Scope Exclusions

- **Redirect (send message to running agent):** Requires modifying agent execution mid-stream. Deferred.
- **Agent cancellation on pause:** Running agents aren't interrupted. The task state just changes, preventing future routing.
- **PR-based veto (`swx veto <pr-number>`):** Requires GitHub integration. Deferred.
- **`--revert` flag on veto:** Requires git revert infrastructure. Deferred.
