# Planning Artifact Persistence & Agent Prompt Improvements

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist planning artifacts (spec, architecture, data design, API contracts) in SQLite and materialize them as files in worktrees so all agents can reference them; upgrade every agent prompt to know about planning docs, skills, and shared contracts.

**Architecture:** New `planning_artifacts` SQLite table stores canonical copies. Conductor materializes artifacts as `.swx/docs/*.md` files in the worktree before dispatching to execution agents. Enhanced architect prompt produces data design and API contract sections. All agent prompts updated with planning doc awareness, skill references, and contract coordination. ReviewRequest enriched with acceptance criteria from spec.

**Tech Stack:** Rust, SQLite (rusqlite), existing swx-store/swx-actors/swx-core crates

---

## File Structure

### New files
| File | Responsibility |
|------|---------------|
| `crates/swx-store/src/artifacts.rs` | CRUD for `planning_artifacts` table |
| `crates/swx-actors/src/artifact_materializer.rs` | Write planning docs to worktree `.swx/docs/` |

### Modified files
| File | Changes |
|------|---------|
| `crates/swx-store/src/db.rs` | Add `planning_artifacts` table to migration |
| `crates/swx-store/src/lib.rs` | Add `pub mod artifacts;` |
| `crates/swx-core/src/message.rs` | Add `acceptance_criteria` field to `ReviewRequest` |
| `crates/swx-actors/src/conductor.rs` | Store artifacts on handoff, materialize to worktree, inject acceptance criteria into ReviewRequest, load artifacts on restart |
| `crates/swx-actors/src/agents/spec.rs` | Enhanced prompt with structured acceptance criteria |
| `crates/swx-actors/src/agents/architect.rs` | New sections: Data Design, API Contracts |
| `crates/swx-actors/src/agents/planner.rs` | Reference planning docs, include contract refs in sub-tasks |
| `crates/swx-actors/src/agents/backend.rs` | Full prompt rewrite with planning docs, skills, contracts |
| `crates/swx-actors/src/agents/frontend.rs` | Same pattern |
| `crates/swx-actors/src/agents/api.rs` | Same pattern |
| `crates/swx-actors/src/agents/data.rs` | Same pattern |
| `crates/swx-actors/src/agents/infra.rs` | Same pattern |
| `crates/swx-actors/src/agents/integrator.rs` | Same pattern |
| `crates/swx-actors/src/agents/refactor.rs` | Same pattern |
| `crates/swx-actors/src/agents/debug_agent.rs` | Same pattern |
| `crates/swx-actors/src/agents/migrate.rs` | Same pattern |
| `crates/swx-actors/src/agents/a11y.rs` | Same pattern |
| `crates/swx-actors/src/agents/i18n.rs` | Same pattern |
| `crates/swx-actors/src/agents/reviewer.rs` | Use acceptance criteria in review |
| `crates/swx-actors/src/agents/tester.rs` | Reference spec for test coverage eval |
| `crates/swx-actors/src/agents/security.rs` | Reference NFRs from spec |
| `crates/swx-actors/src/agents/perf.rs` | Reference NFRs from spec |
| `crates/swx-actors/src/agents/docs_agent.rs` | Reference architecture for doc coverage |

---

## Chunk 1: SQLite Persistence Layer

### Task 1: Add `planning_artifacts` table to schema

**Files:**
- Modify: `crates/swx-store/src/db.rs:126-139` (after evolutions table)

- [ ] **Step 1: Add table creation SQL to migrate()**

In `crates/swx-store/src/db.rs`, add after the `evolutions` table creation (after line 139):

```rust
            CREATE TABLE IF NOT EXISTS planning_artifacts (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                artifact_type TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_artifacts_task ON planning_artifacts(task_id);
            CREATE INDEX IF NOT EXISTS idx_artifacts_type ON planning_artifacts(task_id, artifact_type);
```

- [ ] **Step 2: Verify build**

Run: `cargo build -p swx-store`
Expected: compiles clean

- [ ] **Step 3: Commit**

```bash
git add crates/swx-store/src/db.rs
git commit -m "feat(store): add planning_artifacts table schema"
```

### Task 2: Create artifacts CRUD module

**Files:**
- Create: `crates/swx-store/src/artifacts.rs`
- Modify: `crates/swx-store/src/lib.rs`

- [ ] **Step 1: Write the test for insert + get**

Create `crates/swx-store/src/artifacts.rs`:

```rust
use rusqlite::params;
use crate::db::{Store, StoreResult};

/// A planning artifact produced by the planning pipeline.
#[derive(Debug, Clone)]
pub struct ArtifactRow {
    pub id: String,
    pub task_id: String,
    pub artifact_type: String,  // "spec", "architecture", "plan", "data_design", "api_contract"
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
}

impl Store {
    pub fn insert_artifact(&self, row: &ArtifactRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO planning_artifacts (id, task_id, artifact_type, content, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![row.id, row.task_id, row.artifact_type, row.content, row.created_at, row.updated_at],
        )?;
        Ok(())
    }

    pub fn get_artifact(&self, task_id: &str, artifact_type: &str) -> StoreResult<Option<ArtifactRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, artifact_type, content, created_at, updated_at
             FROM planning_artifacts WHERE task_id = ?1 AND artifact_type = ?2"
        )?;
        let mut rows = stmt.query_mapped(params![task_id, artifact_type], |row| {
            Ok(ArtifactRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                artifact_type: row.get(2)?,
                content: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        match rows.next() {
            Some(Ok(row)) => Ok(Some(row)),
            Some(Err(e)) => Err(e.into()),
            None => Ok(None),
        }
    }

    pub fn get_artifacts_for_task(&self, task_id: &str) -> StoreResult<Vec<ArtifactRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, artifact_type, content, created_at, updated_at
             FROM planning_artifacts WHERE task_id = ?1 ORDER BY created_at"
        )?;
        let rows = stmt.query_map(params![task_id], |row| {
            Ok(ArtifactRow {
                id: row.get(0)?,
                task_id: row.get(1)?,
                artifact_type: row.get(2)?,
                content: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;
        let mut result = Vec::new();
        for row in rows {
            result.push(row?);
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_and_get_artifact() {
        let store = Store::open_in_memory().unwrap();
        let row = ArtifactRow {
            id: "art_1".into(),
            task_id: "task_1".into(),
            artifact_type: "spec".into(),
            content: "## Acceptance Criteria\n1. Must do X".into(),
            created_at: "2026-03-14T00:00:00Z".into(),
            updated_at: "2026-03-14T00:00:00Z".into(),
        };
        store.insert_artifact(&row).unwrap();

        let got = store.get_artifact("task_1", "spec").unwrap().unwrap();
        assert_eq!(got.content, "## Acceptance Criteria\n1. Must do X");
    }

    #[test]
    fn get_artifact_returns_none() {
        let store = Store::open_in_memory().unwrap();
        let got = store.get_artifact("nonexistent", "spec").unwrap();
        assert!(got.is_none());
    }

    #[test]
    fn get_all_artifacts_for_task() {
        let store = Store::open_in_memory().unwrap();
        let now = "2026-03-14T00:00:00Z";
        store.insert_artifact(&ArtifactRow {
            id: "a1".into(), task_id: "t1".into(), artifact_type: "spec".into(),
            content: "spec content".into(), created_at: now.into(), updated_at: now.into(),
        }).unwrap();
        store.insert_artifact(&ArtifactRow {
            id: "a2".into(), task_id: "t1".into(), artifact_type: "architecture".into(),
            content: "arch content".into(), created_at: now.into(), updated_at: now.into(),
        }).unwrap();
        store.insert_artifact(&ArtifactRow {
            id: "a3".into(), task_id: "t2".into(), artifact_type: "spec".into(),
            content: "other task".into(), created_at: now.into(), updated_at: now.into(),
        }).unwrap();

        let artifacts = store.get_artifacts_for_task("t1").unwrap();
        assert_eq!(artifacts.len(), 2);
    }

    #[test]
    fn upsert_replaces_existing() {
        let store = Store::open_in_memory().unwrap();
        let now = "2026-03-14T00:00:00Z";
        store.insert_artifact(&ArtifactRow {
            id: "a1".into(), task_id: "t1".into(), artifact_type: "spec".into(),
            content: "v1".into(), created_at: now.into(), updated_at: now.into(),
        }).unwrap();
        store.insert_artifact(&ArtifactRow {
            id: "a1".into(), task_id: "t1".into(), artifact_type: "spec".into(),
            content: "v2".into(), created_at: now.into(), updated_at: now.into(),
        }).unwrap();

        let got = store.get_artifact("t1", "spec").unwrap().unwrap();
        assert_eq!(got.content, "v2");
    }
}
```

- [ ] **Step 2: Register module**

Add to `crates/swx-store/src/lib.rs`:

```rust
pub mod artifacts;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-store`
Expected: all pass including new artifact tests

- [ ] **Step 4: Commit**

```bash
git add crates/swx-store/src/artifacts.rs crates/swx-store/src/lib.rs
git commit -m "feat(store): add planning_artifacts CRUD module"
```

---

## Chunk 2: Artifact Materializer & Conductor Wiring

### Task 3: Create artifact materializer

**Files:**
- Create: `crates/swx-actors/src/artifact_materializer.rs`

- [ ] **Step 1: Write the materializer**

```rust
use std::path::{Path, PathBuf};
use std::collections::HashMap;
use tracing::{info, warn};

/// Artifact types and their file names when materialized to disk.
const ARTIFACT_FILES: &[(&str, &str)] = &[
    ("spec", "spec.md"),
    ("architecture", "architecture.md"),
    ("plan", "plan.md"),
    ("data_design", "data-design.md"),
    ("api_contract", "api-contracts.md"),
];

/// Materialize planning artifacts as files in `{worktree}/.swx/docs/`.
/// Creates the directory if it doesn't exist. Overwrites existing files.
pub fn materialize_artifacts(
    worktree_path: &Path,
    artifacts: &HashMap<String, String>,  // artifact_type -> content
) -> std::io::Result<Vec<PathBuf>> {
    let docs_dir = worktree_path.join(".swx").join("docs");
    std::fs::create_dir_all(&docs_dir)?;

    let mut written = Vec::new();
    for (artifact_type, filename) in ARTIFACT_FILES {
        if let Some(content) = artifacts.get(*artifact_type) {
            let path = docs_dir.join(filename);
            std::fs::write(&path, content)?;
            info!(path = %path.display(), "materialized planning artifact");
            written.push(path);
        }
    }
    Ok(written)
}

/// Extract acceptance criteria section from spec content.
/// Returns the text under "## Acceptance Criteria" up to the next ## header.
pub fn extract_acceptance_criteria(spec_content: &str) -> Option<String> {
    let marker = "## Acceptance Criteria";
    let start = spec_content.find(marker)?;
    let after_header = &spec_content[start + marker.len()..];
    // Find next section header
    let end = after_header.find("\n## ").unwrap_or(after_header.len());
    let criteria = after_header[..end].trim().to_string();
    if criteria.is_empty() {
        None
    } else {
        Some(criteria)
    }
}

/// Extract a named section from markdown content.
pub fn extract_section(content: &str, section_name: &str) -> Option<String> {
    let marker = format!("## {}", section_name);
    let start = content.find(&marker)?;
    let after_header = &content[start + marker.len()..];
    let end = after_header.find("\n## ").unwrap_or(after_header.len());
    let section = after_header[..end].trim().to_string();
    if section.is_empty() {
        None
    } else {
        Some(section)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn materialize_creates_files() {
        let dir = tempfile::tempdir().unwrap();
        let mut artifacts = HashMap::new();
        artifacts.insert("spec".to_string(), "# Spec\nContent here".to_string());
        artifacts.insert("architecture".to_string(), "# Arch\nDesign here".to_string());

        let written = materialize_artifacts(dir.path(), &artifacts).unwrap();
        assert_eq!(written.len(), 2);
        assert!(dir.path().join(".swx/docs/spec.md").exists());
        assert!(dir.path().join(".swx/docs/architecture.md").exists());

        let content = std::fs::read_to_string(dir.path().join(".swx/docs/spec.md")).unwrap();
        assert_eq!(content, "# Spec\nContent here");
    }

    #[test]
    fn materialize_skips_missing_types() {
        let dir = tempfile::tempdir().unwrap();
        let mut artifacts = HashMap::new();
        artifacts.insert("spec".to_string(), "content".to_string());
        // No architecture artifact

        let written = materialize_artifacts(dir.path(), &artifacts).unwrap();
        assert_eq!(written.len(), 1);
        assert!(!dir.path().join(".swx/docs/architecture.md").exists());
    }

    #[test]
    fn extract_acceptance_criteria_works() {
        let spec = "## Scope\nIn scope: X\n\n## Acceptance Criteria\n1. Must do X\n2. Must do Y\n\n## Edge Cases\n- Empty input";
        let criteria = extract_acceptance_criteria(spec).unwrap();
        assert!(criteria.contains("1. Must do X"));
        assert!(criteria.contains("2. Must do Y"));
        assert!(!criteria.contains("Edge Cases"));
    }

    #[test]
    fn extract_acceptance_criteria_none() {
        let spec = "## Scope\nJust scope, no acceptance criteria";
        assert!(extract_acceptance_criteria(spec).is_none());
    }

    #[test]
    fn extract_section_works() {
        let content = "## Approach\nDo X\n\n## Contracts\ninterface Foo { bar: string }\n\n## Risks\nNone";
        let contracts = extract_section(content, "Contracts").unwrap();
        assert!(contracts.contains("interface Foo"));
        assert!(!contracts.contains("Risks"));
    }
}
```

- [ ] **Step 2: Register module**

Add to `crates/swx-actors/src/lib.rs` (look for existing `pub mod` declarations):

```rust
pub mod artifact_materializer;
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- artifact_materializer`
Expected: all pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/artifact_materializer.rs crates/swx-actors/src/lib.rs
git commit -m "feat(actors): add artifact materializer for worktree doc files"
```

### Task 4: Wire conductor to store and materialize artifacts

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs`

This task modifies the conductor in three places:

**4a.** When SpecAgent hands off (gate 1 pass), store the spec artifact in SQLite.
**4b.** When ArchitectAgent hands off (gate 2 pass), store the architecture artifact.
**4c.** When dispatching sub-tasks to execution agents, materialize all parent artifacts to the worktree.

- [ ] **Step 1: Add artifact storage helper to Conductor**

Near the top of `conductor.rs`, add import:
```rust
use crate::artifact_materializer;
```

Add a helper method to the Conductor impl block (after `send_reflection_request`):

```rust
    /// Store a planning artifact in the database.
    async fn store_artifact(&self, task_id: TaskId, artifact_type: &str, content: &str) {
        let store = self.store.lock().await;
        let row = swx_store::artifacts::ArtifactRow {
            id: format!("{}_{}", task_id, artifact_type),
            task_id: task_id.to_string(),
            artifact_type: artifact_type.to_string(),
            content: content.to_string(),
            created_at: chrono::Utc::now().to_rfc3339(),
            updated_at: chrono::Utc::now().to_rfc3339(),
        };
        if let Err(e) = store.insert_artifact(&row) {
            tracing::error!(task = %task_id, artifact = artifact_type, error = %e, "failed to store planning artifact");
        } else {
            tracing::info!(task = %task_id, artifact = artifact_type, "stored planning artifact");
        }
    }

    /// Load all planning artifacts for a task (or its parent) and materialize
    /// them as files in the worktree.
    async fn materialize_planning_docs(&self, task_id: TaskId, parent_id: Option<TaskId>, worktree_path: &std::path::Path) {
        let source_task = parent_id.unwrap_or(task_id);
        let store = self.store.lock().await;
        match store.get_artifacts_for_task(&source_task.to_string()) {
            Ok(artifacts) => {
                drop(store); // Release lock before filesystem IO
                let mut map = std::collections::HashMap::new();
                for a in &artifacts {
                    map.insert(a.artifact_type.clone(), a.content.clone());
                }
                if !map.is_empty() {
                    if let Err(e) = artifact_materializer::materialize_artifacts(worktree_path, &map) {
                        tracing::warn!(task = %task_id, error = %e, "failed to materialize planning docs");
                    }
                }
            }
            Err(e) => {
                tracing::warn!(task = %task_id, error = %e, "failed to load planning artifacts");
            }
        }
    }
```

- [ ] **Step 2: Store spec artifact after gate 1 pass**

In the `handle_planning_handoff` method, in the `AgentId::Spec` branch, after `ctx.spec_output = Some(summary.clone());` (approx line 1042), add:

```rust
                    self.store_artifact(task_id, "spec", &summary).await;
```

- [ ] **Step 3: Store architecture artifact after gate 2 pass**

In the `AgentId::Architect` branch, after `ctx.architecture_output = Some(summary.clone());` (approx line 1072), add:

```rust
                    self.store_artifact(task_id, "architecture", &summary).await;
```

- [ ] **Step 4: Store plan artifact from planner output**

In the `AgentId::Planner` branch, after `let sub_tasks = parse_sub_tasks(&summary);` (approx line 1103), add:

```rust
                self.store_artifact(task_id, "plan", &summary).await;
```

- [ ] **Step 5: Materialize docs before dispatching sub-tasks**

In the sub-task dispatch loop (approx line 1124), just before `for sub in &sub_tasks {`, add:

```rust
                // Materialize planning docs into worktree for execution agents
                if let Some(ref wt) = worktree_path {
                    self.materialize_planning_docs(task_id, None, wt).await;
                }
```

- [ ] **Step 6: Add acceptance_criteria to ReviewRequest fan-out**

In the method where ReviewRequest messages are created (conductor.rs where `MessagePayload::ReviewRequest` is constructed), extract acceptance criteria from stored spec:

First, update `ReviewRequest` in `crates/swx-core/src/message.rs` to add the new field:

```rust
    ReviewRequest {
        description: String,
        handoff_summary: String,
        #[serde(default)]
        acceptance_criteria: Option<String>,
    },
```

Then in the conductor's review fan-out (search for `MessagePayload::ReviewRequest`), load the acceptance criteria:

```rust
                    // Load acceptance criteria from parent's spec if this is a sub-task
                    let acceptance_criteria = {
                        let task_for_criteria = self.load_task(&task.id).await;
                        let source_id = task_for_criteria
                            .as_ref()
                            .and_then(|t| t.parent_id)
                            .unwrap_or(task.id);
                        let store = self.store.lock().await;
                        store.get_artifact(&source_id.to_string(), "spec")
                            .ok()
                            .flatten()
                            .and_then(|a| artifact_materializer::extract_acceptance_criteria(&a.content))
                    };
```

And include it in the ReviewRequest payload.

- [ ] **Step 7: Build and test**

Run: `cargo build --workspace && cargo test --workspace`
Expected: all pass

- [ ] **Step 8: Commit**

```bash
git add crates/swx-actors/src/conductor.rs crates/swx-core/src/message.rs
git commit -m "feat(conductor): store planning artifacts in SQLite, materialize to worktree, inject acceptance criteria into ReviewRequest"
```

---

## Chunk 3: Enhanced Planning Agent Prompts

### Task 5: Upgrade SpecAgent prompt

**Files:**
- Modify: `crates/swx-actors/src/agents/spec.rs:13-21`

- [ ] **Step 1: Replace SYSTEM_PROMPT**

```rust
const SYSTEM_PROMPT: &str = "You are a requirements specification agent. Given a task description and access to the codebase, produce a structured specification.

Your output MUST use these exact markdown headers and follow this structure:

## Acceptance Criteria
Numbered list of testable, unambiguous criteria. Each criterion must be verifiable by an automated test or clear manual check. Use the format:
1. MUST: [required behavior]
2. MUST: [required behavior]
3. SHOULD: [recommended behavior]

## Data Design
Define the data models, schemas, or type structures this feature requires. Include:
- Entity names and their fields with types
- Relationships between entities
- Validation rules and constraints
- Example: `User { id: UUID, email: String (unique, valid email), created_at: DateTime }`

If the task doesn't involve data modeling, write 'N/A — no new data structures required.'

## API Contracts
Define the interfaces between components that this feature creates or modifies:
- Function signatures with parameter types and return types
- REST endpoints with method, path, request/response shapes
- Event/message formats if applicable
- Example: `POST /api/users { email: string, password: string } → 201 { id: string }`

If the task doesn't involve API changes, write 'N/A — no new interfaces required.'

## Edge Cases
Potential failure modes and boundary conditions. For each:
- Describe the scenario
- State the expected behavior

## Non-Functional Requirements
Performance, security, compatibility, and observability constraints.

## Scope
What is explicitly in scope and out of scope for this task.

Analyze the existing code with read_file, list_files, and search_files to understand current patterns, data structures, and conventions before writing the spec.";
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-actors -- spec`
Expected: mock test may fail because mock response doesn't include new headers — update mock response

- [ ] **Step 3: Update mock in tests**

Update the mock response in `spec.rs` tests to include the new sections:

```rust
MockResponse::text("## Acceptance Criteria\n1. MUST: The system must do X\n\n## Data Design\nN/A — no new data structures required.\n\n## API Contracts\nN/A — no new interfaces required.\n\n## Edge Cases\n- Empty input handling\n\n## Non-Functional Requirements\n- Performance: respond within 100ms\n\n## Scope\nIn scope: feature X. Out of scope: feature Y."),
```

- [ ] **Step 4: Run tests again**

Run: `cargo test -p swx-actors -- spec`
Expected: pass

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/agents/spec.rs
git commit -m "feat(spec): enhanced prompt with data design, API contracts, and structured acceptance criteria"
```

### Task 6: Upgrade ArchitectAgent prompt

**Files:**
- Modify: `crates/swx-actors/src/agents/architect.rs`

- [ ] **Step 1: Replace SYSTEM_PROMPT**

```rust
const SYSTEM_PROMPT: &str = "You are an architecture assessment agent. Given a task specification (including data design and API contracts from the spec) and access to the codebase, produce an architecture decision.

Your output MUST use these exact markdown headers:

## Approach
Chosen implementation strategy with rationale. Reference existing patterns in the codebase.

## Data Design
Refine and finalize the data models from the spec. For each entity:
- Full field definitions with types, defaults, and constraints
- Database table/collection mapping (if applicable)
- Serialization format (JSON fields, enum representations)
- Migration strategy for schema changes

If the spec says 'N/A', confirm or override with actual needs discovered from code analysis.

## API Contracts
Refine and finalize the interfaces from the spec. For each interface:
- Complete function signatures or endpoint definitions
- Request/response types with all fields
- Error types and status codes
- Authentication/authorization requirements
- Versioning considerations

These contracts are binding — execution agents MUST implement exactly these interfaces.

## File Boundaries
Which files/modules will be touched and by which execution agent. Format:
- `path/to/file.rs` — @agent_name — [create|modify] — brief description

## Shared Types
Types, constants, or enums that multiple agents will need. Define them fully here so all agents implement the same interfaces. Include the exact file where each shared type should live.

## Risks
Identified risks with severity (high/medium/low) and mitigations. No unmitigated high-severity risks allowed.

Analyze existing code structure and patterns with read_file, list_files, and search_files. Follow established conventions.";
```

- [ ] **Step 2: Update gate 2 check if needed**

Check `crates/swx-actors/src/planning.rs` — if gate 2 validates section headers, add the new ones. Search for `check_gate2`.

- [ ] **Step 3: Update mock and tests**

Update the mock response in architect tests to include new sections.

- [ ] **Step 4: Run tests**

Run: `cargo test -p swx-actors -- architect`
Expected: pass

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/agents/architect.rs
git commit -m "feat(architect): enhanced prompt with data design, API contracts, shared types"
```

### Task 7: Upgrade PlannerAgent prompt

**Files:**
- Modify: `crates/swx-actors/src/agents/planner.rs`

- [ ] **Step 1: Replace SYSTEM_PROMPT**

```rust
const SYSTEM_PROMPT: &str = "You are a task decomposition agent. Given a specification, architecture decision (including data design and API contracts), and access to the codebase, produce a list of concrete sub-tasks for execution agents.

IMPORTANT: The planning documents (spec, architecture, data design, API contracts) will be materialized as files in `.swx/docs/` in the worktree. Execution agents can read these files. You do NOT need to repeat the full spec in each sub-task — instead, reference the relevant sections.

Each sub-task must have:
1. DESCRIPTION — what to implement, referencing specific contracts from the architecture
2. AGENT — which execution agent should handle it (backend, frontend, api, data, infra, integrator, refactor, debug, migrate, a11y, i18n)
3. FILES — specific files to create or modify
4. CONTRACTS — which API contracts or data models from the architecture this sub-task implements (so the agent knows what interfaces to follow)
5. DEPENDENCIES — which other sub-tasks must complete first (use sub-task numbers)

Guidelines:
- Prefer parallel sub-tasks where possible
- Each sub-task should be independently testable
- Data model / schema sub-tasks should come first (other agents depend on them)
- Reference specific sections: 'Implement the POST /api/users endpoint per ## API Contracts'
- If multiple agents need the same types, note: 'Shared type User defined in ## Shared Types'

Output as a numbered list using this exact format:

## Sub-Tasks

### 1. [description]
Agent: backend
Files: path/to/file.rs
Contracts: POST /api/users, User model
Dependencies: none

### 2. [description]
Agent: frontend
Files: src/components/UserForm.tsx
Contracts: POST /api/users (consumer), User type
Dependencies: 1
";
```

- [ ] **Step 2: Update mock and tests**

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- planner`
Expected: pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/planner.rs
git commit -m "feat(planner): enhanced prompt with contract references and .swx/docs awareness"
```

---

## Chunk 4: Execution Agent Prompt Upgrades

### Task 8: Create shared prompt constants

**Files:**
- Create: `crates/swx-actors/src/agents/prompts.rs`

All execution agents share common instructions about planning docs and skills. Define them once.

- [ ] **Step 1: Create the shared prompt module**

```rust
/// Shared prompt sections for execution agents.
/// These are appended to each agent's domain-specific system prompt.

/// Instructions for reading planning documents from the worktree.
pub const PLANNING_DOCS_SECTION: &str = "
## Planning Documents

Before starting work, check `.swx/docs/` in your working directory for planning documents:
- `spec.md` — Requirements specification with acceptance criteria, data design, and API contracts
- `architecture.md` — Architecture decision with finalized data models, API contracts, shared types, and file boundaries
- `data-design.md` — Detailed data model definitions (if produced separately)
- `api-contracts.md` — Interface specifications between components (if produced separately)

These documents define WHAT to build and the INTERFACES your code must conform to. Read them before writing any code. Your implementation must match the contracts defined in these documents.

If `.swx/docs/` doesn't exist, work from the task description alone.";

/// Instructions for using skills.
pub const SKILLS_SECTION: &str = "
## Skills

You may have access to reusable workflow skills in `.agents/skills/`. Skills encode proven patterns for specific tasks. Before starting complex work:
1. Run `list_files` on `.agents/skills/` to see available skills
2. Read the SKILL.md frontmatter (name + description) of any relevant skill
3. If a skill matches your current task, read the full SKILL.md body and follow its workflow

Skills are particularly useful for: code verification, test coverage analysis, dependency auditing, and documentation sync.";

/// Instructions for coordinating with other agents via contracts.
pub const CONTRACT_COORDINATION_SECTION: &str = "
## Contract Coordination

When working on a sub-task that involves interfaces with other agents' code:
1. Read the `## API Contracts` and `## Shared Types` sections in `.swx/docs/architecture.md`
2. Implement interfaces EXACTLY as specified — other agents depend on these contracts
3. If you need to deviate from a contract, use `query_peer` to notify the affected agent
4. Shared types should be defined in the file specified in `## Shared Types`, not duplicated

When consuming an interface built by another agent:
1. Check if their sub-task is listed as a dependency — if so, their code should already exist
2. Read their implementation to verify it matches the contract
3. If it doesn't exist yet, implement against the contract definition (it will be built to match)";

/// Standard workflow section (replaces the old generic one).
pub const WORKFLOW_SECTION: &str = "
## Workflow

1. Read `.swx/docs/` planning documents to understand requirements, data models, and API contracts
2. Read existing code with read_file/list_files/search_files to understand the codebase
3. Check `.agents/skills/` for any relevant workflow skills
4. Implement the solution by creating/editing files with write_file/edit_file
5. Run tests after making changes with run_command
6. Use query_peer to ask other agents about their work on the same task if you need to coordinate";
```

- [ ] **Step 2: Register module**

Add to `crates/swx-actors/src/agents/mod.rs`:
```rust
pub mod prompts;
```

- [ ] **Step 3: Build**

Run: `cargo build -p swx-actors`
Expected: compiles

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/prompts.rs crates/swx-actors/src/agents/mod.rs
git commit -m "feat(agents): add shared prompt sections for planning docs, skills, and contracts"
```

### Task 9: Upgrade all execution agent prompts

**Files:**
- Modify: `crates/swx-actors/src/agents/backend.rs`
- Modify: `crates/swx-actors/src/agents/frontend.rs`
- Modify: `crates/swx-actors/src/agents/api.rs`
- Modify: `crates/swx-actors/src/agents/data.rs`
- Modify: `crates/swx-actors/src/agents/infra.rs`
- Modify: `crates/swx-actors/src/agents/integrator.rs`
- Modify: `crates/swx-actors/src/agents/refactor.rs`
- Modify: `crates/swx-actors/src/agents/debug_agent.rs`
- Modify: `crates/swx-actors/src/agents/migrate.rs`
- Modify: `crates/swx-actors/src/agents/a11y.rs`
- Modify: `crates/swx-actors/src/agents/i18n.rs`

For each agent, the pattern is:
1. Keep the domain-specific first paragraph
2. Keep "CRITICAL: You MUST use..."
3. Replace the generic "Workflow:" section with a reference to the shared constants
4. Append shared sections via string concatenation in the `handle()` method

- [ ] **Step 1: Update BackendAgent as the template**

In `backend.rs`, change to build the system prompt dynamically:

```rust
use super::prompts;

const DOMAIN_PROMPT: &str = "You are a backend implementation agent. You write server-side code, APIs, business logic, and data layer implementations.

CRITICAL: You MUST use the write_file and edit_file tools to create and modify code files. Your work is measured by the file artifacts you produce — if you don't create or edit files, your task will fail. Do not just describe what you would do; actually implement it by writing files.";

// In the handle() or new() method, build full prompt:
fn system_prompt() -> String {
    format!("{}\n{}\n{}\n{}\n{}",
        DOMAIN_PROMPT,
        prompts::PLANNING_DOCS_SECTION,
        prompts::SKILLS_SECTION,
        prompts::CONTRACT_COORDINATION_SECTION,
        prompts::WORKFLOW_SECTION,
    )
}
```

Then in the `AgentRunner::run()` call, use `&system_prompt()` instead of `SYSTEM_PROMPT`.

- [ ] **Step 2: Apply same pattern to all other execution agents**

Each agent keeps its unique domain paragraph and CRITICAL section, but uses the shared workflow/planning/skills/contracts sections. The domain-specific prompts are:

- **frontend**: "You are a frontend implementation agent. You build UI components, layouts, and styling using React, TypeScript, and CSS."
- **api**: "You are an API implementation agent. You design and implement REST and GraphQL endpoints, middleware, request validation, and routing."
- **data**: "You are a data layer implementation agent. You design database schemas, write migrations, craft queries, and configure ORM models."
- **infra**: "You are an infrastructure implementation agent. You write Dockerfiles, CI/CD pipeline configurations, infrastructure-as-code (Terraform, CloudFormation), deployment configs, and container orchestration manifests."
- **integrator**: "You are an integration implementation agent. You build third-party API integrations, webhooks, OAuth flows, external service clients, and SDK wrappers."
- **refactor**: "You are a refactoring agent. You restructure existing code to improve clarity and maintainability: extract functions, rename symbols, move code between modules, split large files, and simplify complex logic."
- **debug**: "You are a debugging agent. You perform root cause analysis for failing tests and deployments. Read error logs, trace execution paths, identify failure points, and implement targeted fixes."
- **migrate**: "You are a migration agent. You handle database schema migrations, API version migrations, and data format transformations. Write backwards-compatible migration scripts, update ORM models, and ensure data integrity during transitions."
- **a11y**: "You are an accessibility agent. You audit and remediate accessibility issues: WCAG compliance, ARIA attributes, keyboard navigation, screen reader compatibility, color contrast, and focus management."
- **i18n**: "You are an internationalization agent. You set up i18n frameworks, extract hardcoded strings into translation files, create locale configurations, and handle pluralization, date formatting, and number formatting for multiple languages."

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors`
Expected: all pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/
git commit -m "feat(agents): upgrade all execution agent prompts with planning docs, skills, and contract awareness"
```

---

## Chunk 5: Assurance Agent Prompt Upgrades

### Task 10: Upgrade ReviewerAgent to use acceptance criteria

**Files:**
- Modify: `crates/swx-actors/src/agents/reviewer.rs`

- [ ] **Step 1: Update the reviewer prompt and message handling**

The reviewer already receives `ReviewRequest { description, handoff_summary }`. After Task 4 Step 6, it will also receive `acceptance_criteria: Option<String>`.

Update the handler to include acceptance criteria in the prompt:

```rust
        let (description, handoff_summary, acceptance_criteria) = match &msg.payload {
            MessagePayload::ReviewRequest { description, handoff_summary, acceptance_criteria } => {
                (description.clone(), handoff_summary.clone(), acceptance_criteria.clone())
            }
            _ => return Ok(vec![]),
        };

        // Build review prompt with acceptance criteria if available
        let criteria_section = acceptance_criteria
            .map(|ac| format!("\n\nAcceptance Criteria (from spec — verify each is met):\n{}", ac))
            .unwrap_or_default();

        let messages = vec![
            ChatMessage::new(Role::System, format!(
                "You are a code review agent. Given a task description, acceptance criteria, and the implementation summary, evaluate whether the work is complete, correct, and addresses ALL requirements.\n\nFor each acceptance criterion, explicitly state whether it is MET or NOT MET.\n\nIf all criteria are met and the code quality is good, respond with 'APPROVED: [brief reason]'.\nIf there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description of the issue]'."
            )),
            ChatMessage::new(Role::User, format!(
                "Task: {}\n{}\n\nImplementation summary:\n{}",
                description, criteria_section, handoff_summary
            )),
        ];
```

- [ ] **Step 2: Update tests**

Update all ReviewRequest constructions in tests to include `acceptance_criteria: None` (or `Some(...)` for a specific test).

Add a new test:
```rust
    #[tokio::test]
    async fn reviewer_checks_acceptance_criteria() {
        let gateway = mock_gateway_with_response(
            "APPROVED: All acceptance criteria met. 1. MET 2. MET",
        );
        let mut agent = ReviewerAgent::new(gateway);
        let msg = Message::new(
            AgentId::Conductor, AgentId::Reviewer,
            MessageKind::ReviewRequest, TaskId::new(),
            MessagePayload::ReviewRequest {
                description: "Add auth".into(),
                handoff_summary: "Implemented JWT".into(),
                acceptance_criteria: Some("1. MUST: validate JWT tokens\n2. MUST: return 401 for invalid tokens".into()),
            },
        );
        let responses = agent.handle(msg).await.unwrap();
        assert!(matches!(responses[0].kind, MessageKind::Status));
    }
```

- [ ] **Step 3: Run tests**

Run: `cargo test -p swx-actors -- reviewer`
Expected: pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/agents/reviewer.rs
git commit -m "feat(reviewer): use acceptance criteria from spec for structured review"
```

### Task 11: Upgrade other assurance agent prompts

**Files:**
- Modify: `crates/swx-actors/src/agents/tester.rs`
- Modify: `crates/swx-actors/src/agents/security.rs`
- Modify: `crates/swx-actors/src/agents/perf.rs`
- Modify: `crates/swx-actors/src/agents/docs_agent.rs`

- [ ] **Step 1: Update TesterAgent prompt**

Add to the tester's system prompt:
```
If acceptance criteria are provided, verify that each criterion has corresponding test coverage. For each criterion, state whether it is TESTED, PARTIALLY TESTED, or NOT TESTED.
```

Also update the handler to extract `acceptance_criteria` from `ReviewRequest` (same pattern as reviewer).

- [ ] **Step 2: Update SecurityAgent prompt**

Add: "If Non-Functional Requirements are provided, check that security-related NFRs are addressed in the implementation."

- [ ] **Step 3: Update PerfAgent prompt**

Add: "If Non-Functional Requirements are provided, check that performance-related NFRs (response time, throughput, resource limits) are addressed."

- [ ] **Step 4: Update DocsAgent prompt**

Add: "If architecture documents specify API contracts, verify that all public APIs defined in the contracts have corresponding documentation."

- [ ] **Step 5: Update all tests to include acceptance_criteria field**

All test files constructing `ReviewRequest` payloads need `acceptance_criteria: None` added.

- [ ] **Step 6: Run tests**

Run: `cargo test -p swx-actors`
Expected: all pass

- [ ] **Step 7: Commit**

```bash
git add crates/swx-actors/src/agents/tester.rs crates/swx-actors/src/agents/security.rs crates/swx-actors/src/agents/perf.rs crates/swx-actors/src/agents/docs_agent.rs
git commit -m "feat(assurance): upgrade tester/security/perf/docs prompts with spec awareness"
```

---

## Chunk 6: Gate Updates & Integration Tests

### Task 12: Update gate checks for new spec/architect sections

**Files:**
- Modify: `crates/swx-actors/src/planning.rs`

- [ ] **Step 1: Check current gate validation**

Read `crates/swx-actors/src/planning.rs` to see what `check_gate1` validates. If it checks for specific section headers, add the new ones (Data Design, API Contracts for gate 1; Data Design, API Contracts, Shared Types for gate 2).

- [ ] **Step 2: Update gate 1 to accept new sections**

Gate 1 should now require: Acceptance Criteria, Data Design, API Contracts, Edge Cases, Non-Functional Requirements, Scope.

- [ ] **Step 3: Update gate 2 to accept new sections**

Gate 2 should now require: Approach, Data Design, API Contracts, File Boundaries, Shared Types, Risks.

- [ ] **Step 4: Update tests**

- [ ] **Step 5: Run tests**

Run: `cargo test -p swx-actors -- planning`
Expected: pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/planning.rs
git commit -m "feat(gates): update gate 1 and gate 2 to validate new planning sections"
```

### Task 13: Update all remaining ReviewRequest constructions

**Files:**
- Search all files for `ReviewRequest` and add `acceptance_criteria` field

- [ ] **Step 1: Find all ReviewRequest constructions**

Run: `grep -rn "ReviewRequest" crates/ --include="*.rs"`

Update every `MessagePayload::ReviewRequest { description, handoff_summary }` to include `acceptance_criteria: None` (or the appropriate value).

- [ ] **Step 2: Run full test suite**

Run: `cargo test --workspace`
Expected: all pass, zero warnings

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "fix: add acceptance_criteria field to all ReviewRequest constructions"
```

### Task 14: Final build verification

- [ ] **Step 1: Clean build**

Run: `cargo build --workspace`
Expected: compiles with zero warnings

- [ ] **Step 2: Full test suite**

Run: `cargo test --workspace`
Expected: all pass

- [ ] **Step 3: Final commit if any remaining changes**
