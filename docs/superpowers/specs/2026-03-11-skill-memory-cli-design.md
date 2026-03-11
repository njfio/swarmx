# Skill & Memory CLI Design Spec

**Sub-project:** CLI & gRPC Expansion — Sub-project 3 of 6
**Dependencies:** CLI Core Expansion (complete), swx-memory SkillRegistry + EpisodicStore (complete)
**PRD Reference:** §7.1 (memory, skill commands), §15.1 (Skills + Memory RPCs)

## 1. Goal

Add CLI commands to list/view skills and browse episodic memories. These are the read-only queries that work with existing swxd infrastructure (no embedding provider needed).

## 2. Architecture

### 2.1 Proto Changes

**New RPCs:**
```protobuf
rpc ListSkills(ListSkillsRequest) returns (ListSkillsResponse);
rpc GetSkill(GetSkillRequest) returns (SkillResponse);
rpc ListEpisodes(ListEpisodesRequest) returns (ListEpisodesResponse);
```

**New messages:**
```protobuf
message ListSkillsRequest { optional string agent_id = 1; }
message GetSkillRequest { string skill_id = 1; }
message ListEpisodesRequest {
  optional string agent_id = 1;
  optional string project_id = 2;
  uint32 limit = 3;
}

message SkillEntry {
  string id = 1;
  string name = 2;
  string description = 3;
  string owner = 4;
  uint32 version = 5;
  uint32 invocation_count = 6;
}

message SkillResponse {
  string id = 1;
  string name = 2;
  string description = 3;
  string owner = 4;
  string body = 5;
  uint32 version = 6;
}

message ListSkillsResponse { repeated SkillEntry skills = 1; }

message EpisodeEntry {
  string id = 1;
  string task_id = 2;
  string agent_id = 3;
  string outcome = 4;
  string created_at = 5;
  string generalizable_lesson = 6;
}

message ListEpisodesResponse { repeated EpisodeEntry episodes = 1; }
```

Using unary responses (not streaming) — episode and skill lists are small.

### 2.2 Server Changes

**SwxService additions:**
- Add `skill_registry: Arc<swx_memory::skills::SkillRegistry>` field
- Construct SkillRegistry in main() from default paths: global=`.agents/skills/`, project=`.swx/skills/` (relative to cwd)

**Handlers:**
- `list_skills`: Call `skill_registry.all()` or `for_agent()`, map to SkillEntry protos
- `get_skill`: Call `skill_registry.get(id)` + `load_body(id)`, map to SkillResponse
- `list_episodes`: Construct `EpisodicStore` from the existing `self.store`, call `recent(agent_id, project_id, limit)`, map to EpisodeEntry protos

**Note on EpisodicStore:** It wraps SharedStore. Since swxd already has SharedStore, we just construct `EpisodicStore::new(store.clone())` in the handler. No new state needed on SwxService.

### 2.3 CLI Commands

```
swx skill list [--agent <agent-id>]
swx skill show <skill-id>
swx memory show [--agent <agent-id>] [--project <project-id>] [--limit <n>]
```

All support `--json` via global flag.

### 2.4 Dependency

Add `swx-memory` to swxd's Cargo.toml dependencies.

## 3. Testing Strategy

- Proto compilation validates proto changes.
- SkillRegistry and EpisodicStore are already tested in swx-memory.
- Manual CLI testing.

## 4. Scope Exclusions

- **`memory search`**: Requires EmbeddingProvider + LanceDB. Deferred.
- **`memory forget`**: Requires SemanticStore. Deferred.
- **`skill history`**: Requires evolution tracking data. Deferred.
- **Evolution CLI**: Separate sub-project.
