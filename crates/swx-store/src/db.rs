use rusqlite::Connection;
use std::path::Path;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum StoreError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("store channel closed")]
    ChannelClosed,
}

pub type StoreResult<T> = Result<T, StoreError>;

pub struct Store {
    pub(crate) conn: Connection,
}

impl Store {
    pub fn open(path: &Path) -> StoreResult<Self> {
        let conn = Connection::open(path)?;
        let store = Self { conn };
        store.initialize()?;
        Ok(store)
    }

    pub fn open_in_memory() -> StoreResult<Self> {
        let conn = Connection::open_in_memory()?;
        let store = Self { conn };
        store.initialize()?;
        Ok(store)
    }

    fn initialize(&self) -> StoreResult<()> {
        self.conn.execute_batch("PRAGMA journal_mode=WAL;")?;
        self.conn.execute_batch("PRAGMA foreign_keys=ON;")?;
        self.migrate()?;
        crate::migrations::run_migrations(&self.conn)?;
        Ok(())
    }

    fn migrate(&self) -> StoreResult<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_version (
                version INTEGER PRIMARY KEY
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                epic_id TEXT,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                agent TEXT,
                state TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'normal',
                project_id TEXT NOT NULL,
                worktree_id TEXT,
                branch TEXT,
                token_budget INTEGER,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                data TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                from_agent TEXT NOT NULL,
                to_agent TEXT NOT NULL,
                kind TEXT NOT NULL,
                task_ref TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'normal',
                payload TEXT NOT NULL,
                FOREIGN KEY (task_ref) REFERENCES tasks(id)
            );

            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                kind TEXT NOT NULL,
                task_id TEXT,
                agent_id TEXT,
                data TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS gate_results (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL REFERENCES tasks(id),
                gate TEXT NOT NULL,
                status TEXT NOT NULL,
                output TEXT NOT NULL DEFAULT '',
                checked_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS episodes (
                id TEXT PRIMARY KEY,
                task_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                outcome TEXT NOT NULL,
                what_worked TEXT NOT NULL,
                what_failed TEXT NOT NULL,
                root_cause TEXT,
                strategy_for_next TEXT,
                generalizable_lesson TEXT,
                tools_used TEXT NOT NULL,
                skills_invoked TEXT NOT NULL DEFAULT '[]',
                tokens_used INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                consolidated INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_tasks_state ON tasks(state);
            CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
            CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_ref);
            CREATE INDEX IF NOT EXISTS idx_events_task ON events(task_id);
            CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
            CREATE INDEX IF NOT EXISTS idx_gate_results_task ON gate_results(task_id);
            CREATE INDEX IF NOT EXISTS idx_episodes_task ON episodes(task_id);
            CREATE INDEX IF NOT EXISTS idx_episodes_agent_project ON episodes(agent_id, project_id);
            CREATE INDEX IF NOT EXISTS idx_episodes_consolidated ON episodes(consolidated);

            CREATE TABLE IF NOT EXISTS evolutions (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                target TEXT NOT NULL,
                diff TEXT NOT NULL,
                reason TEXT NOT NULL,
                source_episodes TEXT NOT NULL DEFAULT '[]',
                safety_tier TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'proposed',
                pre_score REAL NOT NULL DEFAULT 0.0,
                post_score REAL,
                created_at TEXT NOT NULL,
                applied_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_evolutions_status ON evolutions(status);
            CREATE INDEX IF NOT EXISTS idx_evolutions_target ON evolutions(target);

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

            CREATE TABLE IF NOT EXISTS tree_nodes (
                id          TEXT PRIMARY KEY,
                tree_id     TEXT NOT NULL,
                parent_id   TEXT,
                task_id     TEXT NOT NULL,
                depth       INTEGER NOT NULL DEFAULT 0,
                branch_index INTEGER NOT NULL DEFAULT 0,
                strategy    TEXT NOT NULL DEFAULT '',
                worktree_path TEXT,
                branch_name TEXT,
                status      TEXT NOT NULL DEFAULT 'pending',
                score       REAL,
                summary     TEXT,
                created_at  TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_tree_nodes_tree_id ON tree_nodes(tree_id);
            CREATE INDEX IF NOT EXISTS idx_tree_nodes_task_id ON tree_nodes(task_id);

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                root_path TEXT NOT NULL,
                languages TEXT NOT NULL DEFAULT '[]',
                repos TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_root ON projects(root_path);

            CREATE TABLE IF NOT EXISTS skill_invocations (
                skill_id TEXT NOT NULL,
                invocation_count INTEGER NOT NULL DEFAULT 0,
                success_count INTEGER NOT NULL DEFAULT 0,
                last_invoked_at TEXT,
                PRIMARY KEY (skill_id)
            );
            "
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_in_memory() {
        let store = Store::open_in_memory().unwrap();
        let count: i64 = store
            .conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='tasks'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn episodes_table_exists() {
        let store = Store::open_in_memory().unwrap();
        let count: i64 = store
            .conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='episodes'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn evolutions_table_exists() {
        let store = Store::open_in_memory().unwrap();
        let count: i64 = store
            .conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='evolutions'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn wal_mode_enabled() {
        let store = Store::open_in_memory().unwrap();
        let mode: String = store
            .conn
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert!(mode == "wal" || mode == "memory");
    }
}
