# Evolution CLI Design

## Goal

Add `evolve` CLI commands to inspect and manage evolution proposals — the swarm's self-improvement mechanism. Follows the established CLI pattern (proto → server handler → CLI command → OutputFormat).

## PRD Commands

```
evolve
  status                          # pending evolutions
  approve <evolution-id>          # approve arbiter-tier
  reject <evolution-id>           # reject proposal
  rollback <evolution-id>         # revert applied evolution
  history                         # evolution changelog
```

## Architecture

### Store Layer (swx-store)

Two new methods needed (existing `recent_evolutions` filters by target, not status):

- `list_evolutions_by_status(status: &str, limit: usize) -> Vec<EvolutionRow>` — for `evolve status` (filters to "proposed" and "testing")
- `list_all_evolutions(limit: usize) -> Vec<EvolutionRow>` — for `evolve history`

Existing methods already cover the rest:
- `get_evolution(id)` — for approve/reject/rollback (lookup before update)
- `update_evolution_status(id, status, post_score, applied_at)` — for approve/reject/rollback

### Proto Layer

5 new RPCs:

```protobuf
rpc ListEvolutions(ListEvolutionsRequest) returns (ListEvolutionsResponse);
rpc GetEvolution(GetEvolutionRequest) returns (EvolutionResponse);
rpc ApproveEvolution(ApproveEvolutionRequest) returns (AckResponse);
rpc RejectEvolution(RejectEvolutionRequest) returns (AckResponse);
rpc RollbackEvolution(RollbackEvolutionRequest) returns (AckResponse);
```

Messages:

```protobuf
message EvolutionEntry {
  string id = 1;
  string kind = 2;
  string target = 3;
  string reason = 4;
  string safety_tier = 5;
  string status = 6;
  double pre_score = 7;
  optional double post_score = 8;
  string created_at = 9;
  optional string applied_at = 10;
}

message EvolutionResponse {
  string id = 1;
  string kind = 2;
  string target = 3;
  string diff = 4;
  string reason = 5;
  string source_episodes = 6;
  string safety_tier = 7;
  string status = 8;
  double pre_score = 9;
  optional double post_score = 10;
  string created_at = 11;
  optional string applied_at = 12;
}

message ListEvolutionsRequest {
  optional string status_filter = 1;
  uint32 limit = 2;
}

message GetEvolutionRequest { string evolution_id = 1; }
message ApproveEvolutionRequest { string evolution_id = 1; }
message RejectEvolutionRequest { string evolution_id = 1; }
message RollbackEvolutionRequest { string evolution_id = 1; }
message ListEvolutionsResponse { repeated EvolutionEntry evolutions = 1; }
```

### Server Handlers (swxd)

- **ListEvolutions**: If `status_filter` is set, call `list_evolutions_by_status`; otherwise call `list_all_evolutions`. Map `EvolutionRow` to `EvolutionEntry`.
- **GetEvolution**: Call `get_evolution(id)`, return full `EvolutionResponse` including diff and source_episodes.
- **ApproveEvolution**: Get evolution, validate status is "proposed", update to "applied" with `applied_at = now`.
- **RejectEvolution**: Get evolution, validate status is "proposed" or "testing", update to "rejected".
- **RollbackEvolution**: Get evolution, validate status is "applied", update to "rolled_back".

### CLI Commands (swx)

```
Evolve {
    #[command(subcommand)]
    action: EvolveAction,
}

enum EvolveAction {
    Status,
    Show { evolution_id: String },
    Approve { evolution_id: String },
    Reject { evolution_id: String },
    Rollback { evolution_id: String },
    History {
        #[arg(long, default_value = "50")]
        limit: u32,
    },
}
```

Note: Added `Show` subcommand (not in PRD) to view full evolution details including diff — matches the pattern of other CLI groups having a detail view.

### Output Format

All commands use `OutputFormat::print()` pattern with `--json` support:

- **status**: Table with columns [ID, Kind, Target, Safety, Status, Score, Created]
- **show**: Full detail view with diff and source episodes
- **approve/reject/rollback**: AckResponse (success + message)
- **history**: Same table as status but showing all statuses

## Deviations from PRD

1. **`rollback <version>` → `rollback <evolution-id>`**: The PRD uses "version" but evolutions are identified by ID, not version. Using evolution ID is consistent with approve/reject.
2. **Added `show` subcommand**: Not in PRD, but needed for viewing evolution diffs. Matches established pattern.
3. **Added `--limit` to history**: Practical default of 50 for large changelogs.

## Files Modified

- `crates/swx-store/src/evolutions.rs` — Add 2 store methods
- `proto/swx.proto` — Add 5 RPCs + messages
- `crates/swxd/src/main.rs` — Add 5 handler implementations
- `crates/swx/src/main.rs` — Add Evolve command enum
- `crates/swx/src/commands/evolve.rs` — New command module
- `crates/swx/src/commands/mod.rs` — Add `pub mod evolve;`
