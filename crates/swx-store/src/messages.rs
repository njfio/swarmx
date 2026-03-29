use rusqlite::params;
use swx_core::id::{MessageId, TaskId};
use swx_core::message::Message;

use crate::db::{Store, StoreResult};

impl Store {
    pub fn insert_message(&self, msg: &Message) -> StoreResult<()> {
        let payload = serde_json::to_string(&msg.payload)?;
        let kind = serde_json::to_string(&msg.kind)?;
        let priority = serde_json::to_string(&msg.priority)?;

        self.conn.execute(
            "INSERT INTO messages (id, timestamp, from_agent, to_agent, kind, task_ref, priority, payload)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                msg.id.to_string(),
                msg.timestamp.to_rfc3339(),
                serde_json::to_string(&msg.from)?,
                serde_json::to_string(&msg.to)?,
                kind,
                msg.task_ref.to_string(),
                priority,
                payload,
            ],
        )?;
        Ok(())
    }

    pub fn get_messages_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<Message>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, timestamp, from_agent, to_agent, kind, task_ref, priority, payload
             FROM messages WHERE task_ref = ?1 ORDER BY timestamp ASC",
        )?;
        let messages = stmt
            .query_map(params![task_id.to_string()], |row| {
                let id: String = row.get(0)?;
                let timestamp: String = row.get(1)?;
                let from: String = row.get(2)?;
                let to: String = row.get(3)?;
                let kind: String = row.get(4)?;
                let task_ref: String = row.get(5)?;
                let priority: String = row.get(6)?;
                let payload: String = row.get(7)?;
                Ok((id, timestamp, from, to, kind, task_ref, priority, payload))
            })?
            .filter_map(|r| r.ok())
            .filter_map(|(id, ts, from, to, kind, task_ref, priority, payload)| {
                Some(Message {
                    id: MessageId::from_string(&id).ok()?,
                    timestamp: ts.parse().ok()?,
                    from: serde_json::from_str(&from).ok()?,
                    to: serde_json::from_str(&to).ok()?,
                    kind: serde_json::from_str(&kind).ok()?,
                    task_ref: TaskId::from_string(&task_ref).ok()?,
                    priority: serde_json::from_str(&priority).ok()?,
                    persisted: true,
                    payload: serde_json::from_str(&payload).ok()?,
                })
            })
            .collect();
        Ok(messages)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::agent::AgentId;
    use swx_core::message::{MessageKind, MessagePayload};

    #[test]
    fn insert_and_query_messages() {
        let store = Store::open_in_memory().unwrap();
        let task_id = TaskId::new();

        // Insert parent task first (FK constraint)
        let task =
            swx_core::task::Task::new("t".into(), "d".into(), swx_core::id::ProjectId::new());
        let mut task_with_id = task;
        task_with_id.id = task_id;
        store.insert_task(&task_with_id).unwrap();

        let msg = Message::new(
            AgentId::Conductor,
            AgentId::Backend,
            MessageKind::TaskAssign,
            task_id,
            MessagePayload::TaskAssign {
                description: "do it".into(),
                worktree_path: None,
            },
        );
        store.insert_message(&msg).unwrap();

        let loaded = store.get_messages_for_task(&task_id).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].from, AgentId::Conductor);
    }
}
