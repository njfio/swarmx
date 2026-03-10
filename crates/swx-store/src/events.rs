use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use swx_core::agent::AgentId;
use swx_core::id::TaskId;

use crate::db::{Store, StoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Event {
    pub id: i64,
    pub timestamp: String,
    pub kind: String,
    pub task_id: Option<String>,
    pub agent_id: Option<String>,
    pub data: serde_json::Value,
}

impl Store {
    pub fn append_event(
        &self,
        kind: &str,
        task_id: Option<&TaskId>,
        agent_id: Option<&AgentId>,
        data: &serde_json::Value,
    ) -> StoreResult<i64> {
        self.conn.execute(
            "INSERT INTO events (timestamp, kind, task_id, agent_id, data)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Utc::now().to_rfc3339(),
                kind,
                task_id.map(|t| t.to_string()),
                agent_id.map(|a| serde_json::to_string(a).unwrap()),
                serde_json::to_string(data)?,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_events_for_task(&self, task_id: &TaskId, limit: usize) -> StoreResult<Vec<Event>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, timestamp, kind, task_id, agent_id, data
             FROM events WHERE task_id = ?1
             ORDER BY id DESC LIMIT ?2"
        )?;
        let events = stmt.query_map(params![task_id.to_string(), limit as i64], |row| {
            Ok(Event {
                id: row.get(0)?,
                timestamp: row.get(1)?,
                kind: row.get(2)?,
                task_id: row.get(3)?,
                agent_id: row.get(4)?,
                data: serde_json::from_str(&row.get::<_, String>(5)?).unwrap_or_default(),
            })
        })?
        .filter_map(|r| r.ok())
        .collect();
        Ok(events)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn append_and_query_events() {
        let store = Store::open_in_memory().unwrap();
        let task_id = TaskId::new();
        let data = serde_json::json!({"action": "file_write", "path": "src/main.rs"});

        store.append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data).unwrap();
        store.append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data).unwrap();

        let events = store.get_events_for_task(&task_id, 10).unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].kind, "tool_call");
    }
}
