# Plan 2B: Multi-Agent Foundation — Design Spec

**Goal:** Expand SwarmX from a single BackendAgent to a multi-agent system with LLM-based task routing, four execution agents, a reviewer, a resolver, and a full amend cycle.

**Architecture:** TaskRouter classifies tasks via LLM. Conductor routes to the appropriate execution agent. After Gate 3, Reviewer evaluates the handoff. Resolver triages feedback and decides amend vs. defer. Amend cycle re-sends tasks to the original agent with feedback context.

**Tech Stack:** Rust, tokio, existing Actor trait and LlmGateway, TOML for conductor config.

---

## 1. Task Router

### Location

New module `router.rs` in `swx-actors` crate.

### Design

`TaskRouter` uses the LLM to classify which agent should handle a task based on its description.

```
pub struct TaskRouter {
    gateway: Arc<LlmGateway>,
}

impl TaskRouter {
    pub async fn classify(
        &self,
        description: &str,
        available: &[AgentId],
    ) -> AgentId
}
```

### Behavior

1. Builds a prompt listing available agents and their domains
2. Calls `gateway.chat()` with `AgentId::Conductor` for token tracking, using a synthetic task ID like `"routing"`
3. Parses the LLM response: trims whitespace, takes the first word, lowercases it
4. Maps the name to an `AgentId` via a `parse_agent_name(s: &str) -> Option<AgentId>` helper function that does case-insensitive matching against the snake_case names from `AgentId`'s serde representation
5. Falls back to `AgentId::Backend` if the response is unrecognized or the LLM call fails

### `parse_agent_name` helper

New function in `router.rs`:

```rust
fn parse_agent_name(s: &str) -> Option<AgentId> {
    match s.trim().to_lowercase().as_str() {
        "frontend" => Some(AgentId::Frontend),
        "backend" => Some(AgentId::Backend),
        "api" => Some(AgentId::Api),
        "data" => Some(AgentId::Data),
        _ => None,
    }
}
```

Only execution agents are valid routing targets. The function extracts just the first whitespace-delimited token from the response before matching, to handle cases where the LLM includes extra text.

### Prompt template

```
Given this task description, which agent should handle it?
Available agents: {agent_list}
Task: "{description}"
Respond with ONLY the agent name, nothing else.
```

Where `agent_list` is built from the registered agents, e.g.:
- `frontend` — UI components, layouts, styling, CSS, React, accessibility
- `backend` — server logic, business rules, application code
- `api` — REST/GraphQL endpoints, middleware, request validation, routing
- `data` — database models, migrations, queries, schema design

### Agent domain descriptions

Stored as a static map in `router.rs`:

| AgentId | Domain description |
|---------|-------------------|
| Frontend | UI components, layouts, styling, CSS, React, accessibility |
| Backend | server logic, business rules, application code |
| Api | REST/GraphQL endpoints, middleware, request validation, routing |
| Data | database models, migrations, queries, schema design |

Reviewer and Resolver are not routing targets — they are invoked by the Conductor at specific pipeline stages.

### Token tracking

The router uses `AgentId::Conductor` as the agent ID for LLM calls, since routing is a conductor responsibility.

---

## 2. Execution Agents

### New agents

| Agent | File | AgentId | System prompt focus |
|-------|------|---------|-------------------|
| FrontendAgent | `agents/frontend.rs` | `Frontend` | UI components, layouts, styling, React/Vue, accessibility |
| ApiAgent | `agents/api.rs` | `Api` | REST/GraphQL endpoints, middleware, request validation, routing |
| DataAgent | `agents/data.rs` | `Data` | Database models, migrations, queries, schema design, ORMs |

### Structure

Each agent follows the BackendAgent pattern exactly:
- Struct with `state: AgentState` and `gateway: Arc<LlmGateway>`
- `fn id()` returns the appropriate `AgentId`
- `handle()` extracts description from `TaskAssign`, builds system+user messages, calls `gateway.chat()`, collects response, returns `Handoff`
- Includes a synthetic artifact in handoff to satisfy Gate 3
- Has one unit test with mock provider

### System prompts

Each agent has a distinct system prompt that establishes its domain expertise:

- **Frontend:** "You are a frontend implementation agent. You specialize in building UI components, layouts, styling, and client-side logic. Respond with a summary of what you would implement."
- **Api:** "You are an API implementation agent. You specialize in designing and implementing REST/GraphQL endpoints, middleware, request validation, and routing. Respond with a summary of what you would implement."
- **Data:** "You are a data layer implementation agent. You specialize in database models, migrations, queries, schema design, and ORM configuration. Respond with a summary of what you would implement."

### agents/mod.rs

Updated to export all agents:
```rust
pub mod backend;
pub mod frontend;
pub mod api;
pub mod data;
pub mod reviewer;
pub mod resolver;
```

---

## 3. Reviewer Agent

### Location

`crates/swx-actors/src/agents/reviewer.rs`

### Design

The ReviewerAgent evaluates work done by execution agents. It receives a `ReviewRequest` payload and responds with either approval or feedback.

### New types in swx-core/src/message.rs

**New MessageKind variant:**
```rust
MessageKind::ReviewRequest,
```

**New MessagePayload variant:**
```rust
MessagePayload::ReviewRequest {
    description: String,
    handoff_summary: String,
}
```

Both are added to the existing enums.

### Behavior

1. Receives message with `kind: MessageKind::ReviewRequest` and `payload: MessagePayload::ReviewRequest` from Conductor (task is in `InReview` state)
2. Calls LLM with system prompt + task description + handoff summary
3. Parses response:
   - Starts with "APPROVED" → sends `Status { state: "review_approved", detail }` to Conductor
   - Starts with "ISSUES" → extracts severity, creates `Feedback` message to Conductor
   - Parse failure → sends `Status { state: "review_error", detail: "failed to parse review response" }` to Conductor, which escalates to `ArbiterHold` (fail-closed)

### Message addressing

All messages from the Reviewer set `to: AgentId::Conductor`. The Conductor inspects `msg.from` and `msg.kind`/payload content to determine routing:
- `MessageKind::Status` from `AgentId::Reviewer` with `state: "review_approved"` → run Gate 5
- `MessageKind::Status` from `AgentId::Reviewer` with `state: "review_error"` → ArbiterHold
- `MessageKind::Feedback` from `AgentId::Reviewer` → route to Resolver

### System prompt

"You are a code review agent. Given a task description and the implementation summary, evaluate whether the work is complete, correct, and addresses all requirements. If the work looks good, respond with 'APPROVED: [brief reason]'. If there are issues, respond with 'ISSUES: [severity: blocker|major|minor] [description of the issue]'."

### Severity parsing

Extract severity from the response text after "ISSUES:":
- Contains "blocker" → `Severity::Blocker`
- Contains "major" → `Severity::Major`
- Contains "minor" → `Severity::Minor`
- Default → `Severity::Suggestion`

### Feedback construction

When issues are found, the reviewer creates a `Feedback` message with:
- `severity`: parsed from response
- `location`: a placeholder `CodeLocation` with `file: "unknown".into()` (no real file access yet)
- `description`: the issue text from the LLM
- `evidence`: the handoff summary
- `recommendation`: "Address the identified issues"

---

## 4. Resolver Agent and Amend Cycle

### Location

`crates/swx-actors/src/agents/resolver.rs`

### Design

The ResolverAgent triages feedback and decides whether to amend (send back for retry) or defer (log and proceed).

### Behavior

1. Receives `Feedback` message from Conductor (forwarded from Reviewer)
2. Calls LLM with the feedback content
3. Parses response:
   - Starts with "AMEND" → sends `Status { state: "amend", detail: "<feedback for agent>" }`
   - Starts with "DEFER" → sends `Status { state: "defer", detail: "<reason>" }`
   - Parse failure → defaults to "amend" for blocker/major severity, "defer" for minor/suggestion

All messages set `to: AgentId::Conductor`.

### System prompt

"You are a feedback triage agent. Given review feedback about a task, decide whether the executing agent should amend their work (fix the issues) or whether the issues should be deferred (logged as known issues for later). For blocking or major issues, prefer amendment. For minor or cosmetic issues, prefer deferral. Respond with either 'AMEND: [instructions for the agent]' or 'DEFER: [reason for deferring]'."

### Amend cycle in Conductor

When Conductor receives `Status { state: "amend" }` from Resolver:

1. Load task from Store
2. Read current amend attempt count from task state: if `Amending { attempt }`, use that value; otherwise 0
3. Check against `conductor_config.max_amend_attempts` (both are `u8`)
4. If under limit:
   - Transition task from `InReview` → `Amending { attempt: N+1 }` (valid transition per discriminant-based matching in `can_transition_to`)
   - Then transition from `Amending` → `InProgress` (valid per state machine)
   - Update task in Store
   - Re-send `TaskAssign` to `task.agent` (which is already set from initial routing) with feedback prepended: `"[Amendment attempt {N+1}/{max}]: {feedback}\n\nOriginal task: {description}"`
5. If at limit:
   - Transition to `ArbiterHold { reason: "max amendment attempts ({max}) exceeded" }`
   - Update task in Store

**State transition safety:** `can_transition_to` uses `std::mem::discriminant` comparison (task.rs line 72), so the actual `attempt` value is ignored during validation. `InReview → Amending { attempt: N }` is a valid transition for any N.

### Config

New struct in `swx-core/src/config.rs`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConductorConfig {
    #[serde(default = "default_max_amend_attempts")]
    pub max_amend_attempts: u8,
}

fn default_max_amend_attempts() -> u8 { 3 }

impl Default for ConductorConfig {
    fn default() -> Self {
        Self {
            max_amend_attempts: default_max_amend_attempts(),
        }
    }
}
```

The `max_amend_attempts` field uses `u8` to match `TaskState::Amending { attempt: u8 }`.

The daemon loads `ConductorConfig` by looking for a `.swx/project.toml` file in the current working directory. If the file doesn't exist or has no `[conductor]` section, the default is used. No new `ProjectConfig` struct is needed — the daemon reads the file directly with `toml::from_str` and extracts just the `[conductor]` table.

```rust
#[derive(Debug, Deserialize)]
struct ProjectFile {
    #[serde(default)]
    conductor: ConductorConfig,
}
```

---

## 5. Conductor Pipeline Upgrade

### Updated message dispatch in `run()`

The Conductor's `run()` loop dispatches based on **both** `msg.kind` and `msg.from`:

```rust
match msg.kind {
    MessageKind::TaskAssign => self.handle_task_assign(&msg).await,
    MessageKind::Handoff => self.handle_handoff(&msg).await,
    MessageKind::ReviewRequest => {
        // ReviewRequest only goes outbound (Conductor → Reviewer), never inbound
        warn!("unexpected ReviewRequest received by conductor");
    }
    MessageKind::Feedback => {
        // Feedback from any agent → route to Resolver
        self.handle_feedback(&msg).await;
    }
    MessageKind::Status => {
        // Status messages are sender-dependent
        self.handle_status(&msg).await;
    }
    MessageKind::Escalation => { warn!(...); }
    MessageKind::ArbiterCommand => { self.handle_arbiter_command(&msg).await; }
    _ => { self.route_to_agent(&msg).await; }
}
```

### New handler: `handle_task_assign`

```rust
async fn handle_task_assign(&mut self, msg: &Message) {
    let task_id = msg.task_ref;
    let description = /* extract from payload */;

    // Classify via router
    let target = self.router.classify(&description, &self.execution_agents()).await;

    // Update task.agent in Store
    let mut task = self.load_task(&task_id).await;
    task.agent = Some(target);
    self.update_task_in_store(&task).await;

    // Forward to the classified agent
    let routed_msg = Message::new(
        AgentId::Conductor, target,
        MessageKind::TaskAssign, task_id,
        msg.payload.clone(),
    );
    self.route_to_agent(&routed_msg).await;
}
```

### New handler: `handle_status`

```rust
async fn handle_status(&mut self, msg: &Message) {
    if let MessagePayload::Status { ref state, ref detail } = msg.payload {
        match (msg.from, state.as_str()) {
            (AgentId::Reviewer, "review_approved") => {
                self.handle_review_approved(msg).await;
            }
            (AgentId::Reviewer, "review_error") => {
                // Escalate to ArbiterHold
                self.escalate_to_arbiter_hold(msg.task_ref, "review parse error").await;
            }
            (AgentId::Resolver, "amend") => {
                self.handle_amend(msg).await;
            }
            (AgentId::Resolver, "defer") => {
                self.handle_defer(msg).await;
            }
            _ => {
                // Other status messages are broadcast-only (handled above)
            }
        }
    }
}
```

### Updated `handle_handoff`

After Gate 3 passes, instead of immediately running Gate 5:

```rust
// Gate 3 passed → advance to InReview
task.transition(TaskState::InReview);
self.update_task_in_store(&task).await;

// Store handoff summary for reviewer
if let MessagePayload::Handoff(ref h) = msg.payload {
    self.handoff_summaries.insert(task.id, h.summary.clone());
}

// Send ReviewRequest to @reviewer (STOP here — wait for reviewer response)
let review_msg = Message::new(
    AgentId::Conductor, AgentId::Reviewer,
    MessageKind::ReviewRequest, task.id,
    MessagePayload::ReviewRequest {
        description: task.description.clone(),
        handoff_summary: self.handoff_summaries.get(&task.id).cloned().unwrap_or_default(),
    },
);
self.route_to_agent(&review_msg).await;
```

### `handle_review_approved`

Runs Gate 5, advances to Approved → Merged. Cleans up `handoff_summaries` for the task.

### `handle_feedback` (rewritten)

Routes any `Feedback` message to the Resolver:

```rust
async fn handle_feedback(&self, msg: &Message) {
    info!(from = %msg.from, task = %msg.task_ref, "feedback received, routing to resolver");
    let resolver_msg = Message::new(
        msg.from, AgentId::Resolver,
        MessageKind::Feedback, msg.task_ref,
        msg.payload.clone(),
    );
    self.route_to_agent(&resolver_msg).await;
}
```

### `handle_defer`

Logs the deferral, cleans up `handoff_summaries`, runs Gate 5 → Approved → Merged.

### Cleanup

`handoff_summaries` entries are removed when:
- Task reaches `Merged` state (in `handle_review_approved` or `handle_defer`)
- Task reaches `ArbiterHold` state

### Conductor::new signature change

```rust
pub fn new(
    inbox: mpsc::Receiver<Message>,
    event_tx: broadcast::Sender<Message>,
    store: SharedStore,
    gateway: Arc<LlmGateway>,
    config: ConductorConfig,
) -> Self
```

### Call sites that need updating

- `swxd/src/main.rs` — pass `gateway.clone()` and `ConductorConfig` to `Conductor::new()`
- `crates/swx-actors/tests/e2e_task.rs` — both existing tests need updated `Conductor::new()` calls with a mock gateway and default config
- `crates/swx-actors/src/conductor.rs` unit tests — same update

### Daemon wiring

`swxd/main.rs`:
1. Load `ConductorConfig` from `.swx/project.toml` (or default)
2. Create Conductor with `(conductor_rx, event_tx, shared_store, gateway.clone(), config)`
3. Spawn all 6 agents: BackendAgent, FrontendAgent, ApiAgent, DataAgent, ReviewerAgent, ResolverAgent
4. Register all with Conductor
5. `create_task` gRPC handler: set `task.agent = None`, send `TaskAssign` with `to: AgentId::Conductor` (router will classify)

---

## 6. Testing Strategy

### Unit tests per agent (5 new)

| Agent | Test |
|-------|------|
| FrontendAgent | Handles TaskAssign, returns Handoff with summary |
| ApiAgent | Handles TaskAssign, returns Handoff with summary |
| DataAgent | Handles TaskAssign, returns Handoff with summary |
| ReviewerAgent | Handles ReviewRequest, returns Status(review_approved) for "APPROVED:" mock response |
| ResolverAgent | Handles Feedback, returns Status(amend) for "AMEND:" mock response |

### TaskRouter tests (3)

- Mock LLM returns "frontend" → classifies as `AgentId::Frontend`
- Mock LLM returns "data" → classifies as `AgentId::Data`
- Mock LLM returns gibberish → falls back to `AgentId::Backend`

### Conductor pipeline tests (3)

- `review_approved_advances_to_merged` — Stub agents: execution sends Handoff with artifact, reviewer sends review_approved Status. Verify task reaches Merged.
- `review_feedback_triggers_amend_cycle` — Reviewer sends Feedback, Resolver sends amend Status. Verify task transitions to Amending → InProgress and gets re-assigned.
- `amend_limit_escalates_to_arbiter_hold` — Set `max_amend_attempts = 1`, run one amend cycle, then verify ArbiterHold on second feedback.

### Integration test (1)

- `multi_agent_pipeline` in `e2e_task.rs` — Full flow with cycling mock provider: task routed, processed by execution agent, reviewed and approved, Gate 5 passes, task reaches Merged.

### Config test (1)

- `ConductorConfig` defaults to `max_amend_attempts = 3`, and parses from TOML `[conductor]\nmax_amend_attempts = 5`

**Total: ~13 new tests, targeting ~79 across workspace**

---

## 7. What's NOT in this plan

- No tool execution (agents describe work, don't write real files)
- No file ownership enforcement (Plan 2C, now that agents exist)
- No real code review (reviewer evaluates summaries, not actual code)
- No parallel agent execution (tasks go to one agent at a time)
- No planning agents (@spec, @architect, @planner)
- No evolution agents (@reflection, @skillEvolver)
- No deep context assembly (ContextBuilder with file contents)

## 8. Crate impact summary

| Crate | Changes |
|-------|---------|
| `swx-core` | Add `MessageKind::ReviewRequest` variant, `MessagePayload::ReviewRequest` variant, `ConductorConfig` struct with serde derives and Default impl. |
| `swx-actors` | Add `router.rs` (TaskRouter, parse_agent_name). Add `agents/frontend.rs`, `agents/api.rs`, `agents/data.rs`, `agents/reviewer.rs`, `agents/resolver.rs`. Major Conductor refactor: add router, config, event-driven pipeline with sender-based Status dispatch, amend cycle, handoff_summaries cleanup. Update `agents/mod.rs`. |
| `swxd` | Load ConductorConfig from project.toml. Spawn all 6 agents. Pass gateway and config to Conductor. Update create_task to not hardcode agent. |
| `swx-actors` tests | Update `e2e_task.rs` and conductor unit tests for new `Conductor::new()` signature. Add `multi_agent_pipeline` integration test. |
| `swx-store` | No changes |
| `swx-sandbox` | No changes |
| `swx-llm` | No changes |
