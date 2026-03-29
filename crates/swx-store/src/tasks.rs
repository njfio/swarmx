use rusqlite::params;
use swx_core::agent::AgentId;
use swx_core::id::{ProjectId, TaskId};
use swx_core::task::Task;

use crate::db::{Store, StoreError, StoreResult};

/// Computed performance metrics for an agent, derived from task data.
#[derive(Debug, Clone)]
pub struct AgentMetrics {
    pub agent_id: AgentId,
    pub tasks_completed: u64,
    pub tasks_in_progress: u64,
    pub tasks_failed: u64,
    pub total_tasks: u64,
    pub tokens_used: u64,
    pub avg_tokens_per_task: u64,
    pub success_rate: f64,
}

impl Store {
    pub fn insert_task(&self, task: &Task) -> StoreResult<()> {
        let data = serde_json::to_string(task)?;
        let state_json = serde_json::to_string(&task.state)?;
        let priority_json = serde_json::to_string(&task.priority)?;
        let agent_json = task
            .agent
            .as_ref()
            .map(|a| serde_json::to_string(a).unwrap());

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
        let data: String = self
            .conn
            .query_row(
                "SELECT data FROM tasks WHERE id = ?1",
                params![id.to_string()],
                |row| row.get(0),
            )
            .map_err(|e| match e {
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
        let agent_json = task
            .agent
            .as_ref()
            .map(|a| serde_json::to_string(a).unwrap());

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

    /// Compute performance metrics for a specific agent from task data.
    pub fn get_agent_metrics(&self, agent_id: &AgentId) -> StoreResult<AgentMetrics> {
        let agent_json = serde_json::to_string(agent_id)?;

        // Query all tasks assigned to this agent
        let mut stmt = self
            .conn
            .prepare("SELECT data FROM tasks WHERE agent = ?1")?;
        let tasks: Vec<Task> = stmt
            .query_map(params![agent_json], |row| {
                let data: String = row.get(0)?;
                Ok(data)
            })?
            .filter_map(|r| r.ok())
            .filter_map(|data| serde_json::from_str::<Task>(&data).ok())
            .collect();

        let total_tasks = tasks.len() as u64;
        let mut tasks_completed: u64 = 0;
        let mut tasks_in_progress: u64 = 0;
        let mut tasks_failed: u64 = 0;
        let mut tokens_used: u64 = 0;

        for task in &tasks {
            use swx_core::task::TaskState;
            match &task.state {
                TaskState::Closed | TaskState::Verified | TaskState::Merged => {
                    tasks_completed += 1;
                }
                TaskState::InProgress | TaskState::InReview | TaskState::Amending { .. } => {
                    tasks_in_progress += 1;
                }
                TaskState::Cancelled | TaskState::Reverting => {
                    tasks_failed += 1;
                }
                _ => {}
            }
            tokens_used += task.tokens_used;
        }

        let completed_or_failed = tasks_completed + tasks_failed;
        let success_rate = if completed_or_failed > 0 {
            tasks_completed as f64 / completed_or_failed as f64
        } else {
            0.0
        };
        let avg_tokens_per_task = if tasks_completed > 0 {
            tokens_used / tasks_completed
        } else {
            0
        };

        Ok(AgentMetrics {
            agent_id: agent_id.clone(),
            tasks_completed,
            tasks_in_progress,
            tasks_failed,
            total_tasks,
            tokens_used,
            avg_tokens_per_task,
            success_rate,
        })
    }

    /// Get message-based activity counts for an agent (from messages table).
    /// This captures work by planning/assurance/delivery agents that don't "own" tasks.
    pub fn get_agent_message_activity(&self, agent_name: &str) -> StoreResult<(u64, u64)> {
        // Count messages sent by this agent, and unique tasks touched
        let agent_json = format!("\"{}\"", agent_name);
        let mut stmt = self.conn.prepare(
            "SELECT COUNT(*) as msg_count, COUNT(DISTINCT task_ref) as task_count
             FROM messages WHERE from_agent = ?1",
        )?;
        let (msg_count, task_count): (u64, u64) = stmt
            .query_row(rusqlite::params![agent_json], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })?;
        Ok((msg_count, task_count))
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
    use swx_core::agent::AgentId;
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
        store
            .insert_task(&Task::new("a".into(), "d".into(), p1))
            .unwrap();
        store
            .insert_task(&Task::new("b".into(), "d".into(), p1))
            .unwrap();
        store
            .insert_task(&Task::new("c".into(), "d".into(), p2))
            .unwrap();

        let tasks = store.list_tasks(Some(&p1), None).unwrap();
        assert_eq!(tasks.len(), 2);
    }

    #[test]
    fn agent_metrics_empty() {
        let store = test_store();
        let metrics = store.get_agent_metrics(&AgentId::Backend).unwrap();
        assert_eq!(metrics.total_tasks, 0);
        assert_eq!(metrics.tasks_completed, 0);
        assert_eq!(metrics.tokens_used, 0);
        assert_eq!(metrics.success_rate, 0.0);
    }

    #[test]
    fn agent_metrics_counts_states() {
        let store = test_store();
        let project = ProjectId::new();

        // Task 1: completed (Closed)
        let mut t1 = Task::new("t1".into(), "d".into(), project);
        t1.agent = Some(AgentId::Backend);
        t1.tokens_used = 500;
        t1.transition(TaskState::Assigned).unwrap();
        t1.transition(TaskState::InProgress).unwrap();
        t1.transition(TaskState::InReview).unwrap();
        t1.transition(TaskState::Approved).unwrap();
        t1.transition(TaskState::Merged).unwrap();
        t1.transition(TaskState::Verified).unwrap();
        t1.transition(TaskState::Closed).unwrap();
        store.insert_task(&t1).unwrap();

        // Task 2: in progress
        let mut t2 = Task::new("t2".into(), "d".into(), project);
        t2.agent = Some(AgentId::Backend);
        t2.tokens_used = 200;
        t2.transition(TaskState::Assigned).unwrap();
        t2.transition(TaskState::InProgress).unwrap();
        store.insert_task(&t2).unwrap();

        // Task 3: cancelled (failed)
        let mut t3 = Task::new("t3".into(), "d".into(), project);
        t3.agent = Some(AgentId::Backend);
        t3.tokens_used = 100;
        t3.transition(TaskState::Assigned).unwrap();
        t3.transition(TaskState::InProgress).unwrap();
        t3.transition(TaskState::Escalated {
            reason: "stuck".into(),
        })
        .unwrap();
        t3.transition(TaskState::Cancelled).unwrap();
        store.insert_task(&t3).unwrap();

        // Task 4: different agent, should not count
        let mut t4 = Task::new("t4".into(), "d".into(), project);
        t4.agent = Some(AgentId::Frontend);
        t4.tokens_used = 999;
        store.insert_task(&t4).unwrap();

        let metrics = store.get_agent_metrics(&AgentId::Backend).unwrap();
        assert_eq!(metrics.total_tasks, 3);
        assert_eq!(metrics.tasks_completed, 1);
        assert_eq!(metrics.tasks_in_progress, 1);
        assert_eq!(metrics.tasks_failed, 1);
        assert_eq!(metrics.tokens_used, 800); // 500 + 200 + 100
        assert_eq!(metrics.avg_tokens_per_task, 800); // 800 / 1 completed
        assert!((metrics.success_rate - 0.5).abs() < 0.01); // 1 / (1+1)
    }

    #[test]
    fn agent_metrics_per_agent_isolation() {
        let store = test_store();
        let project = ProjectId::new();

        let mut t1 = Task::new("be".into(), "d".into(), project);
        t1.agent = Some(AgentId::Backend);
        t1.tokens_used = 300;
        store.insert_task(&t1).unwrap();

        let mut t2 = Task::new("fe".into(), "d".into(), project);
        t2.agent = Some(AgentId::Frontend);
        t2.tokens_used = 700;
        store.insert_task(&t2).unwrap();

        let be_metrics = store.get_agent_metrics(&AgentId::Backend).unwrap();
        assert_eq!(be_metrics.total_tasks, 1);
        assert_eq!(be_metrics.tokens_used, 300);

        let fe_metrics = store.get_agent_metrics(&AgentId::Frontend).unwrap();
        assert_eq!(fe_metrics.total_tasks, 1);
        assert_eq!(fe_metrics.tokens_used, 700);
    }
}
