# Project CLI Design

## Goal

Add `project` CLI commands for registering, configuring, and indexing SwarmX projects. Unlike previous CLI sub-projects, most project commands are local filesystem operations that don't require the daemon.

## PRD Commands

```
project
  init [path]                     # register project, detect stack, create .swx/
  add-repo <path>                 # add repo to multi-repo project
  list                            # show registered projects
  index [--full]                  # rebuild code embeddings
```

## Architecture

### Local Operations (no daemon required)

**`project init [path]`**:
1. Create `.swx/` directory at `path` (default: current dir)
2. Auto-detect language stack by scanning for `Cargo.toml`, `package.json`, `pyproject.toml`, `go.mod`
3. Generate `.swx/project.toml` with detected info
4. Register in global registry at `~/.swx/projects.json`

**`project add-repo <path>`**:
1. Validate `.swx/project.toml` exists in current directory
2. Add repo entry to project.toml `[[repos]]` section

**`project list`**:
1. Read `~/.swx/projects.json`
2. Display table of registered projects

### Global Project Registry

`~/.swx/projects.json` — JSON array of registered projects:
```json
[
  { "id": "...", "name": "my-project", "path": "/home/user/my-project", "created_at": "2026-03-11T..." }
]
```

### gRPC Operation

**`project index [--full]`** — Triggers code embedding rebuild via daemon.

One new RPC:
```protobuf
rpc IndexProject(IndexProjectRequest) returns (AckResponse);
message IndexProjectRequest {
  string project_path = 1;
  bool full = 2;
}
```

The daemon calls `RepoIndex::index_full()` or incremental depending on `full` flag.

### CLI Commands

```
Project {
    #[command(subcommand)]
    action: ProjectAction,
}

enum ProjectAction {
    Init { path: Option<String> },
    AddRepo { path: String },
    List,
    Index { #[arg(long)] full: bool },
}
```

### ProjectFile Extension

Extend `ProjectFile` in swx-core config to support repos:
```toml
[project]
name = "my-project"
languages = ["rust"]

[[repos]]
path = "."
remote = "origin"
default_branch = "main"
```

## Files Modified

- `crates/swx-core/src/config.rs` — Add `ProjectMeta`, `RepoEntry` structs to `ProjectFile`
- `proto/swx.proto` — Add `IndexProject` RPC
- `crates/swxd/src/main.rs` — Add `index_project` handler
- `crates/swx/src/main.rs` — Add Project command enum
- `crates/swx/src/commands/project.rs` — New command module (init, add-repo, list, index)
- `crates/swx/src/commands/mod.rs` — Add `pub mod project;`
