-- =============================================================================
-- SwarmX SQLite Schema
-- =============================================================================
-- This schema defines the database tables used by swx-store.
-- Mirrors the Rust types defined in crates/swx-core/src/types.rs
-- =============================================================================

-- Enable foreign keys and WAL mode for better concurrency
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- ---- Projects Table ----
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,                    -- ProjectId (ULID)
    name TEXT NOT NULL,
    root_path TEXT NOT NULL,
    config_json TEXT NOT NULL,              -- Serialized ProjectConfig
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_projects_name ON projects(name);

-- ---- Tasks Table ----
CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,                    -- TaskId (ULID)
    epic_id TEXT,                           -- EpicId (ULID), nullable
    project_id TEXT NOT NULL REFERENCES projects(id),
    worktree_id TEXT,                       -- WorktreeId (ULID), nullable
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    assignee TEXT,                          -- AgentId string, nullable
    state TEXT NOT NULL DEFAULT 'pending'
        CHECK(state IN ('pending', 'planning', 'in_progress', 'gate3_testing',
                        'gate5_review', 'gate6_merge', 'done', 'cancelled')),
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK(priority IN ('critical', 'high', 'normal', 'low')),
    branch TEXT,
    token_budget INTEGER,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    parent_id TEXT REFERENCES tasks(id),    -- Self-referential for subtasks
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for common query patterns
CREATE INDEX idx_tasks_epic_id ON tasks(epic_id);
CREATE INDEX idx_tasks_project_id ON tasks(project_id);
CREATE INDEX idx_tasks_assignee ON tasks(assignee);
CREATE INDEX idx_tasks_state ON tasks(state);
CREATE INDEX idx_tasks_priority ON tasks(priority);
CREATE INDEX idx_tasks_parent_id ON tasks(parent_id);

-- ---- Task Dependencies (Many-to-Many) ----
CREATE TABLE IF NOT EXISTS task_dependencies (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    depends_on_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, depends_on_id),
    CHECK(task_id != depends_on_id)
);

CREATE INDEX idx_task_deps_depends_on ON task_dependencies(depends_on_id);

-- ---- Task Acceptance Criteria ----
CREATE TABLE IF NOT EXISTS task_criteria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    criterion TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_task_criteria_task_id ON task_criteria(task_id);

-- ---- Task Required Skills ----
CREATE TABLE IF NOT EXISTS task_skills (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    skill_id TEXT NOT NULL,
    PRIMARY KEY (task_id, skill_id)
);

-- ---- Epics Table ----
CREATE TABLE IF NOT EXISTS epics (
    id TEXT PRIMARY KEY,                    -- EpicId (ULID)
    project_id TEXT NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'completed', 'abandoned')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_epics_project_id ON epics(project_id);
CREATE INDEX idx_epics_status ON epics(status);

-- ---- Messages Table ----
CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,                    -- MessageId (ULID)
    timestamp TEXT NOT NULL DEFAULT (datetime('now')),
    from_agent TEXT NOT NULL,
    to_agent TEXT NOT NULL,
    kind TEXT NOT NULL
        CHECK(kind IN ('directive', 'status_update', 'question', 'answer',
                       'artifact', 'error', 'heartbeat')),
    task_id TEXT NOT NULL REFERENCES tasks(id),
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK(priority IN ('urgent', 'normal', 'bulk')),
    correlation_id TEXT,
    in_reply_to TEXT REFERENCES messages(id),
    payload_json TEXT NOT NULL DEFAULT '{}',
    ttl_ms INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for message retrieval patterns
CREATE INDEX idx_messages_task_id ON messages(task_id);
CREATE INDEX idx_messages_from_agent ON messages(from_agent);
CREATE INDEX idx_messages_to_agent ON messages(to_agent);
CREATE INDEX idx_messages_correlation_id ON messages(correlation_id);
CREATE INDEX idx_messages_timestamp ON messages(timestamp);
CREATE INDEX idx_messages_kind ON messages(kind);

-- ---- Episodes Table ----
CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,                    -- ULID
    task_id TEXT NOT NULL REFERENCES tasks(id),
    agent_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id),
    outcome TEXT NOT NULL
        CHECK(outcome IN ('success', 'failure', 'partial')),
    what_worked TEXT NOT NULL DEFAULT '',
    what_failed TEXT NOT NULL DEFAULT '',
    root_cause TEXT,
    strategy_for_next TEXT,
    generalizable_lesson TEXT,
    tools_used_json TEXT NOT NULL DEFAULT '[]',     -- JSON array
    skills_invoked_json TEXT NOT NULL DEFAULT '[]', -- JSON array
    tokens_used INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    consolidated INTEGER NOT NULL DEFAULT 0,        -- Boolean as integer
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_episodes_task_id ON episodes(task_id);
CREATE INDEX idx_episodes_agent_id ON episodes(agent_id);
CREATE INDEX idx_episodes_project_id ON episodes(project_id);
CREATE INDEX idx_episodes_outcome ON episodes(outcome);
CREATE INDEX idx_episodes_consolidated ON episodes(consolidated);

-- ---- Gate Results Table ----
CREATE TABLE IF NOT EXISTS gate_results (
    id TEXT PRIMARY KEY,                    -- ULID
    task_id TEXT NOT NULL REFERENCES tasks(id),
    gate TEXT NOT NULL
        CHECK(gate IN ('gate3_implementation', 'gate5_merge_ready', 'gate6_post_merge')),
    status TEXT NOT NULL
        CHECK(status IN ('pending', 'passed', 'failed', 'skipped')),
    output TEXT NOT NULL DEFAULT '',
    checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_gate_results_task_id ON gate_results(task_id);
CREATE INDEX idx_gate_results_gate ON gate_results(gate);
CREATE INDEX idx_gate_results_status ON gate_results(status);

-- ---- Evolutions Table ----
CREATE TABLE IF NOT EXISTS evolutions (
    id TEXT PRIMARY KEY,                    -- ULID
    kind TEXT NOT NULL
        CHECK(kind IN ('skill_edit', 'prompt_edit', 'tool_add',
                       'workflow_change', 'spec_change', 'scaffold_edit')),
    target TEXT NOT NULL,
    diff TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    source_episodes_json TEXT NOT NULL DEFAULT '[]', -- JSON array of episode IDs
    safety_tier TEXT NOT NULL
        CHECK(safety_tier IN ('auto_apply', 'propose_test', 'arbiter_approval')),
    status TEXT NOT NULL DEFAULT 'proposed'
        CHECK(status IN ('proposed', 'testing', 'applied', 'rejected', 'rolled_back')),
    pre_score REAL NOT NULL DEFAULT 0.0,
    post_score REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    applied_at TEXT
);

CREATE INDEX idx_evolutions_kind ON evolutions(kind);
CREATE INDEX idx_evolutions_status ON evolutions(status);
CREATE INDEX idx_evolutions_safety_tier ON evolutions(safety_tier);

-- ---- Library Table ----
CREATE TABLE IF NOT EXISTS library (
    id TEXT PRIMARY KEY,                    -- ULID
    kind TEXT NOT NULL
        CHECK(kind IN ('scaffold', 'skill_edit', 'pattern')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',   -- JSON array
    usage_count INTEGER NOT NULL DEFAULT 0,
    avg_improvement REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT
);

CREATE INDEX idx_library_kind ON library(kind);
CREATE INDEX idx_library_usage_count ON library(usage_count);

-- ---- Artifacts Table ----
CREATE TABLE IF NOT EXISTS artifacts (
    id TEXT PRIMARY KEY,                    -- ULID
    task_id TEXT NOT NULL REFERENCES tasks(id),
    path TEXT NOT NULL,
    action TEXT NOT NULL
        CHECK(action IN ('created', 'modified', 'reviewed', 'deleted')),
    checksum TEXT NOT NULL,                 -- SHA-256 hex
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_artifacts_task_id ON artifacts(task_id);
CREATE INDEX idx_artifacts_path ON artifacts(path);
CREATE INDEX idx_artifacts_action ON artifacts(action);

-- ---- Tree Nodes Table (for parallel planning) ----
CREATE TABLE IF NOT EXISTS tree_nodes (
    id TEXT PRIMARY KEY,                    -- ULID
    tree_id TEXT NOT NULL,
    parent_id TEXT REFERENCES tree_nodes(id),
    task_id TEXT NOT NULL REFERENCES tasks(id),
    depth INTEGER NOT NULL DEFAULT 0,
    branch_index INTEGER NOT NULL DEFAULT 0,
    strategy TEXT NOT NULL DEFAULT '',
    worktree_path TEXT,
    branch_name TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'running', 'completed', 'failed', 'pruned')),
    score REAL,
    summary TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT
);

CREATE INDEX idx_tree_nodes_tree_id ON tree_nodes(tree_id);
CREATE INDEX idx_tree_nodes_parent_id ON tree_nodes(parent_id);
CREATE INDEX idx_tree_nodes_task_id ON tree_nodes(task_id);
CREATE INDEX idx_tree_nodes_status ON tree_nodes(status);

-- ---- Skill Invocations Table ----
CREATE TABLE IF NOT EXISTS skill_invocations (
    id TEXT PRIMARY KEY,                    -- ULID
    skill_id TEXT NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    agent_id TEXT NOT NULL,
    success INTEGER NOT NULL,              -- Boolean as integer
    scripts_run_json TEXT NOT NULL DEFAULT '[]', -- JSON array
    output TEXT NOT NULL DEFAULT '',
    exit_code INTEGER,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_skill_invocations_skill_id ON skill_invocations(skill_id);
CREATE INDEX idx_skill_invocations_task_id ON skill_invocations(task_id);
CREATE INDEX idx_skill_invocations_success ON skill_invocations(success);

-- ---- Skill Invocation Stats (Materialized-ish view) ----
CREATE TABLE IF NOT EXISTS skill_invocation_stats (
    skill_id TEXT PRIMARY KEY,
    invocation_count INTEGER NOT NULL DEFAULT 0,
    success_count INTEGER NOT NULL DEFAULT 0,
    last_invoked_at TEXT
);

-- ---- Events Table (for event sourcing / audit trail) ----
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    aggregate_type TEXT NOT NULL,           -- 'task', 'episode', 'evolution', etc.
    aggregate_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_events_aggregate ON events(aggregate_type, aggregate_id);
CREATE INDEX idx_events_type ON events(event_type);
CREATE INDEX idx_events_created_at ON events(created_at);

-- ---- Ownership Rules Table ----
CREATE TABLE IF NOT EXISTS ownership_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pattern TEXT NOT NULL,                  -- Glob pattern
    agent_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(pattern, project_id)
);

CREATE INDEX idx_ownership_rules_project ON ownership_rules(project_id);
CREATE INDEX idx_ownership_rules_agent ON ownership_rules(agent_id);

-- =============================================================================
-- Views
-- =============================================================================

-- View: Tasks with epic titles
CREATE VIEW IF NOT EXISTS v_tasks_with_epics AS
SELECT
    t.*,
    e.title AS epic_title,
    e.status AS epic_status
FROM tasks t
LEFT JOIN epics e ON t.epic_id = e.id;

-- View: Message thread (for conversation reconstruction)
CREATE VIEW IF NOT EXISTS v_message_threads AS
SELECT
    m.*,
    reply.in_reply_to AS root_message_id,
    (SELECT COUNT(*) FROM messages WHERE correlation_id = m.correlation_id) AS thread_length
FROM messages m
LEFT JOIN messages reply ON m.in_reply_to = reply.id
WHERE m.correlation_id IS NOT NULL;

-- View: Task completion stats by agent
CREATE VIEW IF NOT EXISTS v_agent_task_stats AS
SELECT
    assignee AS agent_id,
    COUNT(*) AS total_tasks,
    SUM(CASE WHEN state = 'done' THEN 1 ELSE 0 END) AS completed_tasks,
    SUM(CASE WHEN state = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_tasks,
    AVG(tokens_used) AS avg_tokens_used
FROM tasks
WHERE assignee IS NOT NULL
GROUP BY assignee;

-- View: Episode insights by project
CREATE VIEW IF NOT EXISTS v_episode_insights AS
SELECT
    project_id,
    outcome,
    COUNT(*) AS episode_count,
    AVG(tokens_used) AS avg_tokens,
    AVG(duration_ms) AS avg_duration_ms,
    SUM(CASE WHEN consolidated = 1 THEN 1 ELSE 0 END) AS consolidated_count
FROM episodes
GROUP BY project_id, outcome;

-- =============================================================================
-- Triggers
-- =============================================================================

-- Auto-update updated_at timestamp on tasks
CREATE TRIGGER IF NOT EXISTS trg_tasks_updated_at
AFTER UPDATE ON tasks
BEGIN
    UPDATE tasks SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- Auto-update updated_at timestamp on projects
CREATE TRIGGER IF NOT EXISTS trg_projects_updated_at
AFTER UPDATE ON projects
BEGIN
    UPDATE projects SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- Auto-update updated_at timestamp on epics
CREATE TRIGGER IF NOT EXISTS trg_epics_updated_at
AFTER UPDATE ON epics
BEGIN
    UPDATE epics SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- Update skill invocation stats on new invocation
CREATE TRIGGER IF NOT EXISTS trg_skill_invocation_stats
AFTER INSERT ON skill_invocations
BEGIN
    INSERT INTO skill_invocation_stats (skill_id, invocation_count, success_count, last_invoked_at)
    VALUES (
        NEW.skill_id,
        1,
        CASE WHEN NEW.success = 1 THEN 1 ELSE 0 END,
        NEW.created_at
    )
    ON CONFLICT(skill_id) DO UPDATE SET
        invocation_count = invocation_count + 1,
        success_count = success_count + CASE WHEN NEW.success = 1 THEN 1 ELSE 0 END,
        last_invoked_at = NEW.created_at;
END;

-- Update epic task counts on task insert/update
CREATE TRIGGER IF NOT EXISTS trg_epic_task_count_insert
AFTER INSERT ON tasks
WHEN NEW.epic_id IS NOT NULL
BEGIN
    UPDATE epics SET
        task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = NEW.epic_id),
        completed_task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = NEW.epic_id AND state = 'done'),
        updated_at = datetime('now')
    WHERE id = NEW.epic_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_epic_task_count_update
AFTER UPDATE OF state, epic_id ON tasks
BEGIN
    -- Update old epic if epic_id changed
    UPDATE epics SET
        task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = OLD.epic_id),
        completed_task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = OLD.epic_id AND state = 'done'),
        updated_at = datetime('now')
    WHERE id = OLD.epic_id AND OLD.epic_id IS NOT NULL;

    -- Update new epic
    UPDATE epics SET
        task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = NEW.epic_id),
        completed_task_count = (SELECT COUNT(*) FROM tasks WHERE epic_id = NEW.epic_id AND state = 'done'),
        updated_at = datetime('now')
    WHERE id = NEW.epic_id AND NEW.epic_id IS NOT NULL;
END;
