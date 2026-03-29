use crate::db::StoreResult;
use rusqlite::Connection;

pub fn get_schema_version(conn: &Connection) -> StoreResult<u32> {
    let version: Option<u32> = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_version",
            [],
            |row| row.get(0),
        )
        .unwrap_or(Some(0));
    Ok(version.unwrap_or(0))
}

fn set_schema_version(conn: &Connection, version: u32) -> StoreResult<()> {
    conn.execute(
        "INSERT OR REPLACE INTO schema_version (version) VALUES (?1)",
        rusqlite::params![version],
    )?;
    Ok(())
}

pub fn run_migrations(conn: &Connection) -> StoreResult<()> {
    let current = get_schema_version(conn)?;
    let migrations: Vec<(u32, &str)> = vec![
        (1, MIGRATION_1_EVOLUTIONS_PROJECT_ID),
        (2, MIGRATION_2_LIBRARY_TABLES),
        (3, MIGRATION_3_EVOLUTIONS_PROJECT_SPECIFIC),
        (4, MIGRATION_4_SKILL_INVOCATIONS),
    ];
    for (version, sql) in migrations {
        if version > current {
            conn.execute_batch(sql)?;
            set_schema_version(conn, version)?;
            tracing::info!(version, "applied migration");
        }
    }
    Ok(())
}

const MIGRATION_1_EVOLUTIONS_PROJECT_ID: &str = "
    ALTER TABLE evolutions ADD COLUMN project_id TEXT;
";

const MIGRATION_2_LIBRARY_TABLES: &str = "
    CREATE TABLE IF NOT EXISTS library_entries (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        context_tags TEXT NOT NULL DEFAULT '{}',
        content_hash TEXT NOT NULL,
        source_project_id TEXT NOT NULL,
        source_evolution_ids TEXT NOT NULL DEFAULT '[]',
        evidence_score REAL NOT NULL DEFAULT 0.0,
        generalizability_score REAL NOT NULL DEFAULT 0.0,
        adoption_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'candidate',
        promoted_at TEXT,
        created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_entries_status ON library_entries(status);
    CREATE INDEX IF NOT EXISTS idx_library_entries_kind_target ON library_entries(kind, target);
    CREATE INDEX IF NOT EXISTS idx_library_entries_source_project ON library_entries(source_project_id);

    CREATE TABLE IF NOT EXISTS library_adoptions (
        id TEXT PRIMARY KEY,
        library_entry_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        local_evolution_id TEXT,
        UNIQUE(library_entry_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_library_adoptions_project ON library_adoptions(project_id);

    CREATE TABLE IF NOT EXISTS library_principles (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        source_entry_ids TEXT NOT NULL DEFAULT '[]',
        confidence REAL NOT NULL DEFAULT 0.0,
        status TEXT NOT NULL DEFAULT 'candidate',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_library_principles_status ON library_principles(status);
";

const MIGRATION_3_EVOLUTIONS_PROJECT_SPECIFIC: &str = "
    ALTER TABLE evolutions ADD COLUMN project_specific INTEGER NOT NULL DEFAULT 0;
";

const MIGRATION_4_SKILL_INVOCATIONS: &str = "
    CREATE TABLE IF NOT EXISTS skill_invocations (
        skill_id TEXT NOT NULL,
        invocation_count INTEGER NOT NULL DEFAULT 0,
        success_count INTEGER NOT NULL DEFAULT 0,
        last_invoked_at TEXT,
        PRIMARY KEY (skill_id)
    );
";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Store;

    #[test]
    fn test_get_schema_version_fresh_db() {
        // open_in_memory() calls initialize() which calls run_migrations(), so the
        // schema_version is already at the latest version after construction.
        // We verify that get_schema_version returns a valid u32 (not an error).
        let store = Store::open_in_memory().unwrap();
        let version = get_schema_version(&store.conn).unwrap();
        assert!(
            version >= 4,
            "expected at least 4 migrations applied, got {version}"
        );
    }

    #[test]
    fn test_run_migrations_idempotent() {
        let store = Store::open_in_memory().unwrap();
        run_migrations(&store.conn).unwrap();
        run_migrations(&store.conn).unwrap();
        let version = get_schema_version(&store.conn).unwrap();
        assert!(version > 0);
    }

    #[test]
    fn test_migration_adds_library_tables() {
        let store = Store::open_in_memory().unwrap();
        run_migrations(&store.conn).unwrap();
        let count: i64 = store
            .conn
            .query_row("SELECT COUNT(*) FROM library_entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
        let count: i64 = store
            .conn
            .query_row("SELECT COUNT(*) FROM library_adoptions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
        let count: i64 = store
            .conn
            .query_row("SELECT COUNT(*) FROM library_principles", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn test_migration_adds_evolutions_project_id() {
        let store = Store::open_in_memory().unwrap();
        run_migrations(&store.conn).unwrap();
        store.conn.execute(
            "INSERT INTO evolutions (id, kind, target, diff, reason, source_episodes, safety_tier, status, pre_score, created_at, project_id)
             VALUES ('test', 'skill_edit', 'test', '', '', '[]', 'auto_apply', 'proposed', 0.0, '2026-01-01T00:00:00Z', 'proj-1')",
            [],
        ).unwrap();
        let project_id: Option<String> = store
            .conn
            .query_row(
                "SELECT project_id FROM evolutions WHERE id = 'test'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(project_id, Some("proj-1".to_string()));
    }
}
