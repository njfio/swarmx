use chrono::Utc;
use serde::{Deserialize, Serialize};
use swx_core::id::ProjectId;

use crate::db::{Store, StoreResult};

/// A registered project in the multi-project registry (PRD §20.2).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectRecord {
    pub id: ProjectId,
    pub name: String,
    pub root_path: String,
    pub languages: Vec<String>,
    pub repos: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl Store {
    /// Register a new project in the store.
    pub fn insert_project(&self, project: &ProjectRecord) -> StoreResult<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO projects (id, name, root_path, languages, repos, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![
                project.id.to_string(),
                project.name,
                project.root_path,
                serde_json::to_string(&project.languages).unwrap_or_default(),
                serde_json::to_string(&project.repos).unwrap_or_default(),
                project.created_at,
                project.updated_at,
            ],
        )?;
        Ok(())
    }

    /// List all registered projects.
    pub fn list_projects(&self) -> StoreResult<Vec<ProjectRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, root_path, languages, repos, created_at, updated_at FROM projects ORDER BY created_at DESC"
        )?;
        let projects = stmt
            .query_map([], |row| {
                let langs_str: String = row.get(3)?;
                let repos_str: String = row.get(4)?;
                Ok(ProjectRecord {
                    id: ProjectId::from_string(&row.get::<_, String>(0)?).unwrap_or_default(),
                    name: row.get(1)?,
                    root_path: row.get(2)?,
                    languages: serde_json::from_str(&langs_str).unwrap_or_default(),
                    repos: serde_json::from_str(&repos_str).unwrap_or_default(),
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(projects)
    }

    /// Get a project by ID.
    pub fn get_project(&self, id: &ProjectId) -> StoreResult<Option<ProjectRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, root_path, languages, repos, created_at, updated_at FROM projects WHERE id = ?1"
        )?;
        let mut rows = stmt.query(rusqlite::params![id.to_string()])?;
        match rows.next()? {
            Some(row) => {
                let langs_str: String = row.get(3)?;
                let repos_str: String = row.get(4)?;
                Ok(Some(ProjectRecord {
                    id: ProjectId::from_string(&row.get::<_, String>(0)?).unwrap_or_default(),
                    name: row.get(1)?,
                    root_path: row.get(2)?,
                    languages: serde_json::from_str(&langs_str).unwrap_or_default(),
                    repos: serde_json::from_str(&repos_str).unwrap_or_default(),
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                }))
            }
            None => Ok(None),
        }
    }

    /// Get a project by root path.
    pub fn get_project_by_path(&self, root_path: &str) -> StoreResult<Option<ProjectRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, root_path, languages, repos, created_at, updated_at FROM projects WHERE root_path = ?1"
        )?;
        let mut rows = stmt.query(rusqlite::params![root_path])?;
        match rows.next()? {
            Some(row) => {
                let langs_str: String = row.get(3)?;
                let repos_str: String = row.get(4)?;
                Ok(Some(ProjectRecord {
                    id: ProjectId::from_string(&row.get::<_, String>(0)?).unwrap_or_default(),
                    name: row.get(1)?,
                    root_path: row.get(2)?,
                    languages: serde_json::from_str(&langs_str).unwrap_or_default(),
                    repos: serde_json::from_str(&repos_str).unwrap_or_default(),
                    created_at: row.get(5)?,
                    updated_at: row.get(6)?,
                }))
            }
            None => Ok(None),
        }
    }
}

impl ProjectRecord {
    pub fn new(name: String, root_path: String) -> Self {
        let now = Utc::now().to_rfc3339();
        Self {
            id: ProjectId::new(),
            name,
            root_path,
            languages: Vec::new(),
            repos: Vec::new(),
            created_at: now.clone(),
            updated_at: now,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_and_list_projects() {
        let store = Store::open_in_memory().unwrap();
        let proj = ProjectRecord::new("my-app".into(), "/home/user/my-app".into());
        store.insert_project(&proj).unwrap();

        let projects = store.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "my-app");
        assert_eq!(projects[0].root_path, "/home/user/my-app");
    }

    #[test]
    fn get_project_by_id() {
        let store = Store::open_in_memory().unwrap();
        let proj = ProjectRecord::new("api-svc".into(), "/opt/api".into());
        let id = proj.id;
        store.insert_project(&proj).unwrap();

        let found = store.get_project(&id).unwrap().unwrap();
        assert_eq!(found.name, "api-svc");
    }

    #[test]
    fn get_project_by_path() {
        let store = Store::open_in_memory().unwrap();
        let proj = ProjectRecord::new("web-ui".into(), "/srv/web".into());
        store.insert_project(&proj).unwrap();

        let found = store.get_project_by_path("/srv/web").unwrap().unwrap();
        assert_eq!(found.name, "web-ui");

        assert!(store.get_project_by_path("/nonexistent").unwrap().is_none());
    }

    #[test]
    fn project_with_languages_and_repos() {
        let store = Store::open_in_memory().unwrap();
        let mut proj = ProjectRecord::new("monorepo".into(), "/code/mono".into());
        proj.languages = vec!["rust".into(), "typescript".into()];
        proj.repos = vec!["core".into(), "web".into()];
        store.insert_project(&proj).unwrap();

        let found = store.get_project(&proj.id).unwrap().unwrap();
        assert_eq!(found.languages, vec!["rust", "typescript"]);
        assert_eq!(found.repos, vec!["core", "web"]);
    }

    #[test]
    fn upsert_project_updates() {
        let store = Store::open_in_memory().unwrap();
        let mut proj = ProjectRecord::new("app".into(), "/code/app".into());
        store.insert_project(&proj).unwrap();

        proj.name = "app-v2".into();
        store.insert_project(&proj).unwrap();

        let projects = store.list_projects().unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].name, "app-v2");
    }
}
