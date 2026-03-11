use rusqlite::params;
use swx_core::id::{ProjectId, TaskId};
use swx_core::task::Task;

use crate::db::{Store, StoreError, StoreResult};

impl Store {
    pub fn insert_task(&self, task: &Task) -> StoreResult<()> {
        let data = serde_json::to_string(task)?;
        let state_json = serde_json::to_string(&task.state)?;
        let priority_json = serde_json::to_string(&task.priority)?;
        let agent_json = task.agent.map(|a| serde_json::to_string(&a).unwrap());

        self.conn.execute(
            "INSERT INTO tasks (id, epic_id, title, description, agent, state, priority,
             project_id, worktree_id, branch, token_budget, tokens_used, data, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                task.id.to_string(),
                task.epic.map(|e| e.to_string()),
                task.title,
                task.description,
                agent_json,
                state_json,
                priority_json,
                task.project.to_string(),
                task.worktree.map(|w| w.to_string()),
                task.branch,
                task.token_budget,
                task.tokens_used,
                data,
                task.created_at.to_rfc3339(),
                task.updated_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_task(&self, id: &TaskId) -> StoreResult<Task> {
        let data: String = self.conn.query_row(
            "SELECT data FROM tasks WHERE id = ?1",
            params![id.to_string()],
            |row| row.get(0),
        ).map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                StoreError::NotFound(format!("task {}", id))
            }
            other => StoreError::Db(other),
        })?;
        let task: Task = serde_json::from_str(&data)?;
        Ok(task)
    }

    pub fn update_task(&self, task: &Task) -> StoreResult<()> {
        let data = serde_json::to_string(task)?;
        let state_json = serde_json::to_string(&task.state)?;
        let agent_json = task.agent.map(|a| serde_json::to_string(&a).unwrap());

        let rows = self.conn.execute(
            "UPDATE tasks SET agent = ?1, state = ?2, tokens_used = ?3,
             data = ?4, updated_at = ?5 WHERE id = ?6",
            params![
                agent_json,
                state_json,
                task.tokens_used,
                data,
                task.updated_at.to_rfc3339(),
                task.id.to_string(),
            ],
        )?;
        if rows == 0 {
            return Err(StoreError::NotFound(format!("task {}", task.id)));
        }
        Ok(())
    }

    pub fn list_tasks(
        &self,
        project: Option<&ProjectId>,
        state_filter: Option<&str>,
    ) -> StoreResult<Vec<Task>> {
        let mut sql = "SELECT data FROM tasks WHERE 1=1".to_string();
        let mut param_values: Vec<Box<dyn rusqlite::types::ToSql>> = vec![];

        if let Some(pid) = project {
            sql.push_str(&format!(" AND project_id = ?{}", param_values.len() + 1));
            param_values.push(Box::new(pid.to_string()));
        }
        if let Some(state) = state_filter {
            sql.push_str(&format!(" AND state LIKE ?{}", param_values.len() + 1));
            param_values.push(Box::new(format!("%{}%", state)));
        }
        sql.push_str(" ORDER BY created_at DESC");

        let params_refs: Vec<&dyn rusqlite::types::ToSql> =
            param_values.iter().map(|b| b.as_ref()).collect();

        let mut stmt = self.conn.prepare(&sql)?;
        let tasks = stmt
            .query_map(params_refs.as_slice(), |row| {
                let data: String = row.get(0)?;
                Ok(data)
            })?
            .filter_map(|r| r.ok())
            .filter_map(|data| serde_json::from_str::<Task>(&data).ok())
            .collect();
        Ok(tasks)
    }

    /// List tasks in non-terminal states that need recovery after a crash.
    /// Terminal states: Closed, Cancelled, Verified, Merged.
    /// Returns tasks in: Created, Assigned, InProgress, InReview, Approved,
    /// Blocked, Escalated, ArbiterHold, Amending, Reverting.
    pub fn list_recoverable_tasks(&self) -> StoreResult<Vec<Task>> {
        let sql = "SELECT data FROM tasks ORDER BY created_at ASC";

        let mut stmt = self.conn.prepare(sql)?;
        let tasks: Vec<Task> = stmt
            .query_map([], |row| {
                let data: String = row.get(0)?;
                Ok(data)
            })?
            .filter_map(|r| r.ok())
            .filter_map(|data| serde_json::from_str::<Task>(&data).ok())
            .filter(|task| !task.state.is_terminal())
            .collect();
        Ok(tasks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::id::ProjectId;
    use swx_core::task::{Task, TaskState};

    fn test_store() -> Store {
        Store::open_in_memory().unwrap()
    }

    #[test]
    fn insert_and_get_task() {
        let store = test_store();
        let project = ProjectId::new();
        let task = Task::new("test task".into(), "do something".into(), project);
        store.insert_task(&task).unwrap();
        let loaded = store.get_task(&task.id).unwrap();
        assert_eq!(loaded.id, task.id);
        assert_eq!(loaded.title, "test task");
    }

    #[test]
    fn get_nonexistent_task() {
        let store = test_store();
        let result = store.get_task(&TaskId::new());
        assert!(matches!(result, Err(StoreError::NotFound(_))));
    }

    #[test]
    fn update_task_state() {
        let store = test_store();
        let project = ProjectId::new();
        let mut task = Task::new("test".into(), "desc".into(), project);
        store.insert_task(&task).unwrap();
        task.transition(TaskState::Assigned).unwrap();
        store.update_task(&task).unwrap();
        let loaded = store.get_task(&task.id).unwrap();
        assert!(matches!(loaded.state, TaskState::Assigned));
    }

    #[test]
    fn list_tasks_by_project() {
        let store = test_store();
        let p1 = ProjectId::new();
        let p2 = ProjectId::new();
        store.insert_task(&Task::new("a".into(), "d".into(), p1)).unwrap();
        store.insert_task(&Task::new("b".into(), "d".into(), p1)).unwrap();
        store.insert_task(&Task::new("c".into(), "d".into(), p2)).unwrap();

        let tasks = store.list_tasks(Some(&p1), None).unwrap();
        assert_eq!(tasks.len(), 2);
    }
}
