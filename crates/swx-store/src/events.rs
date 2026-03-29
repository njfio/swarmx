use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use swx_core::agent::AgentId;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessagePayload};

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
             ORDER BY id DESC LIMIT ?2",
        )?;
        let events = stmt
            .query_map(params![task_id.to_string(), limit as i64], |row| {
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

    /// Persist a Status message into the events table for dashboard history.
    /// Uses the FK-free `events` table so it works even if the task hasn't been
    /// inserted into `tasks` yet.
    pub fn insert_event_message(&self, msg: &Message) -> StoreResult<i64> {
        let state_str = match &msg.payload {
            MessagePayload::Status { state, .. } => state.clone(),
            _ => format!("{:?}", msg.kind),
        };
        let detail = match &msg.payload {
            MessagePayload::Status { detail, .. } => detail.clone(),
            _ => None,
        };
        let data = serde_json::json!({
            "agent_id": msg.from.to_string(),
            "to": msg.to.to_string(),
            "state": state_str,
            "task_id": msg.task_ref.to_string(),
            "timestamp": msg.timestamp.to_rfc3339(),
            "detail": detail,
            "kind": format!("{:?}", msg.kind),
        });
        self.conn.execute(
            "INSERT INTO events (timestamp, kind, task_id, agent_id, data)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                msg.timestamp.to_rfc3339(),
                "state_change",
                msg.task_ref.to_string(),
                msg.from.to_string(),
                serde_json::to_string(&data)?,
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Load recent state_change events for the dashboard history endpoint.
    /// Returns events in chronological order (oldest first).
    /// Optionally filters by task_id.
    pub fn get_recent_status_events(
        &self,
        task_id: Option<&str>,
        limit: usize,
    ) -> StoreResult<Vec<Event>> {
        let (sql, params_vec): (&str, Vec<Box<dyn rusqlite::types::ToSql>>) =
            if let Some(tid) = task_id {
                (
                    "SELECT id, timestamp, kind, task_id, agent_id, data
                 FROM events WHERE kind = 'state_change' AND task_id = ?1
                 ORDER BY id DESC LIMIT ?2",
                    vec![Box::new(tid.to_string()), Box::new(limit as i64)],
                )
            } else {
                (
                    "SELECT id, timestamp, kind, task_id, agent_id, data
                 FROM events WHERE kind = 'state_change'
                 ORDER BY id DESC LIMIT ?1",
                    vec![Box::new(limit as i64)],
                )
            };
        let mut stmt = self.conn.prepare(sql)?;
        let params_refs: Vec<&dyn rusqlite::types::ToSql> =
            params_vec.iter().map(|p| p.as_ref()).collect();
        let events: Vec<Event> = stmt
            .query_map(params_refs.as_slice(), |row| {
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
        // Reverse so oldest is first (chronological order for the dashboard)
        let mut events = events;
        events.reverse();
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

        store
            .append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data)
            .unwrap();
        store
            .append_event("tool_call", Some(&task_id), Some(&AgentId::Backend), &data)
            .unwrap();

        let events = store.get_events_for_task(&task_id, 10).unwrap();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].kind, "tool_call");
    }
}
