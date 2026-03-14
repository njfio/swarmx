# Evolution System Wiring Fixes

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix 3 root causes preventing the evolution system from producing proposals: empty reflection metadata, hardcoded config, and missing ConsolidationAgent registration.

**Architecture:** The evolution pipeline is architecturally complete but the conductor sends empty `tools_used`/`skills_invoked`/`tokens_used` to ReflectionAgent, the daemon ignores `[evolution]` config from project.toml, and ConsolidationAgent is never instantiated. We fix each gap at its source.

**Tech Stack:** Rust, SQLite, swx-core config, swx-actors conductor/runner

---

## Chunk 1: Track tools_used in AgentRunResult and Handoff

### Task 1: Add tools_used to AgentRunResult

**Files:**
- Modify: `crates/swx-actors/src/tools/runner.rs:135-141` (AgentRunResult struct)
- Modify: `crates/swx-actors/src/tools/runner.rs:260-530` (run loop — collect tool names)

- [ ] **Step 1: Add `tools_used` field to AgentRunResult**

In `crates/swx-actors/src/tools/runner.rs`, add a field to the struct:

```rust
pub struct AgentRunResult {
    pub summary: String,
    pub artifacts: Vec<swx_core::artifact::Artifact>,
    pub iterations: u32,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
    pub tools_used: Vec<String>,  // NEW: deduplicated tool names used during execution
}
```

- [ ] **Step 2: Collect tool names in the run loop**

In `AgentRunner::run()`, add a `HashSet` to track tool names and populate `tools_used` in the return value.

After line 258 (`let mut artifact_nudges = 0u32;`), add:

```rust
let mut tools_used_set = std::collections::HashSet::new();
```

Inside the tool execution loop (around line 432, `for tc in &turn_tool_calls {`), after `info!(tool = %tc.name, ...)`, add:

```rust
tools_used_set.insert(tc.name.clone());
```

In every `AgentRunResult` return site (there are ~4 return paths in the function), change:

```rust
// Before:
AgentRunResult {
    summary: ...,
    artifacts: ...,
    iterations,
    total_input_tokens: total_input,
    total_output_tokens: total_output,
}

// After:
AgentRunResult {
    summary: ...,
    artifacts: ...,
    iterations,
    total_input_tokens: total_input,
    total_output_tokens: total_output,
    tools_used: tools_used_set.iter().cloned().collect(),
}
```

- [ ] **Step 3: Fix compilation errors**

There are ~4 return sites for `AgentRunResult` in `runner.rs`. Each needs `tools_used` added. Search for `AgentRunResult {` in the file and update all.

- [ ] **Step 4: Build to verify**

Run: `cargo build -p swx-actors`
Expected: compiles with no errors (warnings OK)

- [ ] **Step 5: Commit**

```bash
git add crates/swx-actors/src/tools/runner.rs
git commit -m "feat(runner): track tools_used in AgentRunResult"
```

### Task 2: Add tools_used to Handoff struct and build_handoff

**Files:**
- Modify: `crates/swx-core/src/message.rs:237-248` (Handoff struct)
- Modify: `crates/swx-actors/src/tools/mod.rs:186-202` (build_handoff function)

- [ ] **Step 1: Add `tools_used` field to Handoff**

In `crates/swx-core/src/message.rs`:

```rust
pub struct Handoff {
    pub summary: String,
    pub artifacts: Vec<Artifact>,
    pub limitations: Vec<String>,
    pub next_focus: Vec<String>,
    pub deviations: Vec<String>,
    pub verification_report: Option<serde_json::Value>,
    #[serde(default)]
    pub tokens_used: u64,
    #[serde(default)]
    pub tools_used: Vec<String>,  // NEW
}
```

- [ ] **Step 2: Pass tools_used in build_handoff**

In `crates/swx-actors/src/tools/mod.rs`, update `build_handoff`:

```rust
pub fn build_handoff(agent_id: AgentId, task_id: TaskId, result: AgentRunResult) -> Message {
    Message::new(
        agent_id,
        AgentId::Conductor,
        MessageKind::Handoff,
        task_id,
        MessagePayload::Handoff(Handoff {
            summary: result.summary,
            artifacts: result.artifacts,
            limitations: vec![],
            next_focus: vec![],
            deviations: vec![],
            verification_report: None,
            tokens_used: result.total_input_tokens + result.total_output_tokens,
            tools_used: result.tools_used,  // NEW
        }),
    )
}
```

- [ ] **Step 3: Fix any other Handoff construction sites**

Search for `Handoff {` across the codebase and add `tools_used: vec![]` to any other construction sites (tests, etc.).

Run: `cargo build --workspace`

- [ ] **Step 4: Commit**

```bash
git add crates/swx-core/src/message.rs crates/swx-actors/src/tools/mod.rs
git commit -m "feat(handoff): propagate tools_used from agent run to conductor"
```

### Task 3: Wire tools_used and tokens into send_reflection_request

**Files:**
- Modify: `crates/swx-actors/src/conductor.rs:1958-1984` (send_reflection_request)
- Modify: `crates/swx-actors/src/conductor.rs:813-837` (handle_handoff — store tools_used per task)

- [ ] **Step 1: Add per-task tools_used tracking to Conductor**

Near the top of the Conductor struct (search for `handoff_summaries`), add a new field:

```rust
/// Tools used per task, populated from Handoff messages.
task_tools_used: HashMap<TaskId, Vec<String>>,
```

Initialize it in `Conductor::new()` with `task_tools_used: HashMap::new()`.

- [ ] **Step 2: Extract tools_used from handoff in handle_handoff**

In `handle_handoff` around line 834, extend the existing block:

```rust
if let MessagePayload::Handoff(ref handoff) = msg.payload {
    task.outputs = handoff.artifacts.clone();
    task.tokens_used = task.tokens_used.saturating_add(handoff.tokens_used);
    // Track tools used for reflection metadata
    if !handoff.tools_used.is_empty() {
        self.task_tools_used
            .entry(task_id)
            .or_default()
            .extend(handoff.tools_used.iter().cloned());
    }
}
```

- [ ] **Step 3: Update send_reflection_request to use real data**

Replace the hardcoded empty vectors in `send_reflection_request` (lines 1968-1978):

```rust
async fn send_reflection_request(&mut self, task: &Task, outcome: &str, is_retry: bool) {
    if !self.agents.contains_key(&AgentId::Reflection) {
        return;
    }

    let tools_used = self.task_tools_used
        .get(&task.id)
        .cloned()
        .unwrap_or_default();

    let msg = Message::new(
        AgentId::Conductor,
        AgentId::Reflection,
        MessageKind::ReflectionRequest,
        task.id,
        MessagePayload::ReflectionRequest {
            task_description: task.description.clone(),
            agent_id: task.agent.map(|a| a.to_string()).unwrap_or_default(),
            outcome: outcome.to_string(),
            project_id: task.project.to_string(),
            tools_used,
            skills_invoked: vec![],  // TODO: wire skill invocations when GateKeeper tracks them
            duration_ms: 0,  // TODO: track task duration
            tokens_used: task.tokens_used,
        },
    );
    let _ = self.event_tx.send(msg.clone());
    self.emit_state_change(task.id, Some(AgentId::Reflection), "reflecting", Some(format!("outcome: {}", outcome))).await;
    self.route_to_agent_nonblocking(&msg);
}
```

- [ ] **Step 4: Clean up task_tools_used on task completion**

In the cleanup sections (search for `self.handoff_summaries.remove(&task`), add alongside:

```rust
self.task_tools_used.remove(&task.id);
```

There are at least 2 cleanup sites: `escalate_to_arbiter_hold` (line ~1778) and `post_merge_actions` (line ~1386).

- [ ] **Step 5: Build and test**

Run: `cargo build --workspace && cargo test --workspace`
Expected: all tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swx-actors/src/conductor.rs
git commit -m "feat(conductor): pass real tools_used and tokens to reflection requests"
```

## Chunk 2: Load EvolutionConfig from project.toml

### Task 4: Add evolution field to ProjectFile

**Files:**
- Modify: `crates/swx-core/src/config.rs:218-228` (ProjectFile struct)

- [ ] **Step 1: Add evolution field**

```rust
#[derive(Debug, Serialize, Deserialize)]
pub struct ProjectFile {
    #[serde(default)]
    pub project: ProjectMeta,
    #[serde(default)]
    pub conductor: ConductorConfig,
    #[serde(default)]
    pub evolution: EvolutionConfig,  // NEW
    #[serde(default)]
    pub repos: Vec<RepoEntry>,
    #[serde(default)]
    pub github: GitHubConfig,
}
```

- [ ] **Step 2: Build to verify**

Run: `cargo build -p swx-core`
Expected: compiles (EvolutionConfig already derives Default + Deserialize with serde defaults)

- [ ] **Step 3: Commit**

```bash
git add crates/swx-core/src/config.rs
git commit -m "feat(config): add evolution section to ProjectFile for project.toml"
```

### Task 5: Load EvolutionConfig from project.toml in daemon

**Files:**
- Modify: `crates/swxd/src/main.rs:970-988` (config loading) and `1143-1145` (evolution config)

- [ ] **Step 1: Extract evolution config alongside conductor config**

Replace the config loading block (lines 970-988) to extract both:

```rust
// Load config from .swx/project.toml (or defaults)
let (conductor_config, evolution_config) = match std::fs::read_to_string(".swx/project.toml") {
    Ok(contents) => {
        match toml::from_str::<ProjectFile>(&contents) {
            Ok(pf) => {
                info!(
                    max_amend = pf.conductor.max_amend_attempts,
                    evolution_interval = pf.evolution.evolution_interval,
                    scaffold_interval = pf.evolution.scaffold_evolution_interval,
                    "loaded project config"
                );
                (pf.conductor, pf.evolution)
            }
            Err(e) => {
                info!(error = %e, "failed to parse project.toml, using defaults");
                (ConductorConfig::default(), swx_core::config::EvolutionConfig::default())
            }
        }
    }
    Err(_) => {
        info!("no .swx/project.toml found, using default config");
        (ConductorConfig::default(), swx_core::config::EvolutionConfig::default())
    }
};
```

- [ ] **Step 2: Remove the hardcoded EvolutionConfig::default()**

Delete line 1144 (`let evolution_config = swx_core::config::EvolutionConfig::default();`) since `evolution_config` is now defined earlier.

- [ ] **Step 3: Build and test**

Run: `cargo build -p swxd && cargo test -p swx-core`
Expected: compiles and tests pass

- [ ] **Step 4: Commit**

```bash
git add crates/swxd/src/main.rs
git commit -m "feat(daemon): load evolution config from .swx/project.toml"
```

## Chunk 3: Register ConsolidationAgent in daemon

### Task 6: Instantiate and register ConsolidationAgent

**Files:**
- Modify: `crates/swxd/src/main.rs:1143-1183` (evolution agent registration)
- Modify: `crates/swxd/Cargo.toml` (add swx-memory and swx-index deps if not present)

- [ ] **Step 1: Check swxd dependencies**

Verify `crates/swxd/Cargo.toml` has `swx-memory` and `swx-index` as dependencies. Add if missing:

```toml
swx-memory = { path = "../swx-memory" }
swx-index = { path = "../swx-index" }
```

- [ ] **Step 2: Add imports to main.rs**

Add near the top of `crates/swxd/src/main.rs`:

```rust
use swx_index::embed::MockProvider as MockEmbeddingProvider;
```

- [ ] **Step 3: Create MemoryStore and register ConsolidationAgent**

After the ScaffoldEvolver registration block (after line ~1183), add:

```rust
// ConsolidationAgent: requires MemoryStore with embedding provider
{
    let embedder: Arc<dyn swx_index::embed::EmbeddingProvider> =
        Arc::new(MockEmbeddingProvider::new(128));
    let memory_db_path = std::path::PathBuf::from(
        std::env::var("SWX_MEMORY_DB").unwrap_or_else(|_| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
            format!("{}/.swx/memory_vectors", home)
        }),
    );
    let export_path = std::path::PathBuf::from(".swx/patterns");
    match swx_memory::MemoryStore::new(
        shared_store.clone(),
        embedder,
        &memory_db_path,
        global_skills_path,
        if project_skills_path.exists() { Some(project_skills_path) } else { None },
    ).await {
        Ok(memory_store) => {
            let memory_arc = Arc::new(memory_store);
            let consolidator = swx_actors::evolve::ConsolidationAgent::new(
                memory_arc,
                evolution_config.clone(),
                export_path,
            );
            conductor.register_agent(mailbox::spawn(Box::new(consolidator), outbox_tx.clone()));
            info!("ConsolidationAgent registered");
        }
        Err(e) => warn!(error = %e, "failed to create MemoryStore — consolidation disabled"),
    }
}
```

Note: Uses `MockEmbeddingProvider` for now. When `VOYAGE_API_KEY` is available, this should switch to `VoyageProvider`. This matches the existing pattern where the LLM provider falls back to mock.

- [ ] **Step 4: Ensure evolution_config is still available after ConsolidationAgent**

The `evolution_config` is consumed by `ScaffoldEvolver::new()` at line 1176. We need to clone it one more time before that. Change line 1176 from `evolution_config,` to `evolution_config.clone(),` so the consolidation agent block can use it.

Wait — check if this is already cloned. The existing code at line 1162 uses `evolution_config.clone()` for SkillEvolver, and line 1176 moves it for ScaffoldEvolver. We need to clone on 1176 too:

```rust
// Line 1176 change:
evolution_config.clone(),  // was: evolution_config,
```

- [ ] **Step 5: Build and test**

Run: `cargo build --workspace && cargo test --workspace`
Expected: compiles and all tests pass

- [ ] **Step 6: Commit**

```bash
git add crates/swxd/src/main.rs crates/swxd/Cargo.toml
git commit -m "feat(daemon): register ConsolidationAgent with MemoryStore"
```

## Chunk 4: Verification

### Task 7: Add integration test for evolution data flow

**Files:**
- Modify: `crates/swx-actors/src/tools/runner.rs` (existing test)

- [ ] **Step 1: Add test for tools_used tracking in AgentRunResult**

Add to the existing test module in `runner.rs`:

```rust
#[tokio::test]
async fn agent_run_result_tracks_tools_used() {
    use swx_llm::mock::{MockProvider, MockResponse};
    use swx_llm::gateway::LlmGateway;
    use swx_core::agent::AgentId;
    use std::sync::Arc;

    let provider = MockProvider::new(vec![
        MockResponse::text("Done implementing the feature."),
    ]);
    let gateway = Arc::new(LlmGateway::new(Arc::new(provider)));
    let runner = AgentRunner::new(gateway);
    let sandbox = Arc::new(crate::tools::sandbox::Sandbox::new(
        std::path::PathBuf::from("/tmp"),
    ));
    let tools = crate::tools::build_tools(sandbox);

    let result = runner.run(
        &AgentId::Backend,
        "test-task",
        "You are a test agent.",
        "Say hello.",
        &tools,
    ).await;

    // When no tools are called, tools_used should be empty
    assert!(result.tools_used.is_empty());
}
```

- [ ] **Step 2: Run tests**

Run: `cargo test -p swx-actors -- agent_run_result_tracks_tools_used`
Expected: PASS

- [ ] **Step 3: Run full workspace tests**

Run: `cargo test --workspace`
Expected: all pass

- [ ] **Step 4: Commit**

```bash
git add crates/swx-actors/src/tools/runner.rs
git commit -m "test(runner): verify tools_used tracking in AgentRunResult"
```

### Task 8: Live validation

- [ ] **Step 1: Create `.swx/project.toml` with lower evolution intervals**

```toml
[evolution]
evolution_interval = 3
scaffold_evolution_interval = 5
consolidation_interval = 2
```

- [ ] **Step 2: Wipe DB and start daemon**

```bash
rm -f ~/.swx/swx.db
OPENROUTER_API_KEY="..." SWX_LLM_PROVIDER=openrouter SWX_MODEL=anthropic/claude-sonnet-4 SWX_PLANNING=true cargo run -p swxd
```

Verify log output shows:
- `loaded project config` with `evolution_interval=3`
- `ConsolidationAgent registered`

- [ ] **Step 3: Create and watch a test task**

```bash
cargo run -p swx -- task create "Add a greet(name: &str) -> String function to crates/swx-core/src/utils.rs"
cargo run -p swx -- watch <task-id>
```

- [ ] **Step 4: After task completes, verify episodes have tools_used populated**

```bash
sqlite3 ~/.swx/swx.db "SELECT id, tools_used, tokens_used FROM episodes ORDER BY id DESC LIMIT 5;"
```

Expected: `tools_used` is a JSON array with tool names like `["read_file","write_file","list_files"]`, not `[]`.

- [ ] **Step 5: Check evolution proposals**

```bash
sqlite3 ~/.swx/swx.db "SELECT COUNT(*) FROM evolutions;"
cargo run -p swx -- evolve status
```

After enough tasks complete, evolution proposals should appear.
