# Review CLI Design

## Goal

Add `review` CLI commands for arbiter to inspect task results and manually approve/reject tasks in review. Follows the established CLI pattern.

## PRD Commands

```
review
  <task-id>                       # show diff, results, report
  approve <task-id>               # manual gate approval
  reject <task-id> "reason"       # send back with feedback
```

## Architecture

### Proto Layer

3 new RPCs:

```protobuf
rpc GetTaskMessages(GetTaskMessagesRequest) returns (TaskMessagesResponse);
rpc ApproveTaskReview(ApproveTaskReviewRequest) returns (AckResponse);
rpc RejectTaskReview(RejectTaskReviewRequest) returns (AckResponse);
```

New messages:

```protobuf
message GetTaskMessagesRequest { string task_id = 1; uint32 limit = 2; }
message ApproveTaskReviewRequest { string task_id = 1; }
message RejectTaskReviewRequest { string task_id = 1; string reason = 2; }

message TaskMessageEntry {
  string id = 1;
  string from_agent = 2;
  string to_agent = 3;
  string kind = 4;
  string payload = 5;
  string timestamp = 6;
}
message TaskMessagesResponse { repeated TaskMessageEntry messages = 1; }
```

### Server Handlers

- **GetTaskMessages**: Load messages from store via `get_messages_for_task`, map to proto entries. Limit applied client-side (truncate).
- **ApproveTaskReview**: Validate task is `InReview`, transition to `Approved`, re-dispatch to conductor (triggers merger flow).
- **RejectTaskReview**: Validate task is `InReview`, transition to `Amending { attempt }` (tracks amend count), re-dispatch to conductor with feedback.

### CLI Commands

```
Review {
    #[command(subcommand)]
    action: ReviewAction,
}

enum ReviewAction {
    Show { task_id: String },
    Approve { task_id: String },
    Reject { task_id: String, reason: String },
}
```

The `show` subcommand composes GetTask + GetGateStatus + GetTaskMessages into a unified review view showing task state, gate results, and recent agent messages.

### State Transitions

- `review approve`: `InReview` → `Approved` (valid per TaskState::valid_transitions)
- `review reject`: `InReview` → `Amending { attempt: N }` (valid per TaskState::valid_transitions)

Both require the task to be in `InReview` state. Other states are rejected with `failed_precondition`.

## Files Modified

- `proto/swx.proto` — Add 3 RPCs + messages
- `crates/swxd/src/main.rs` — Add 3 handler implementations
- `crates/swx/src/main.rs` — Add Review command enum
- `crates/swx/src/commands/review.rs` — New command module
- `crates/swx/src/commands/mod.rs` — Add `pub mod review;`
