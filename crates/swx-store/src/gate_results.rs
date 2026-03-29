use rusqlite::params;
use swx_core::gate::{GateId, GateResult, GateStatus};
use swx_core::id::TaskId;

use crate::db::{Store, StoreResult};

impl Store {
    pub fn insert_gate_result(&self, result: &GateResult) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO gate_results (id, task_id, gate, status, output, checked_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                result.id,
                result.task_id.to_string(),
                result.gate.as_str(),
                result.status.to_string(),
                result.output,
                result.checked_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_gate_results_for_task(&self, task_id: &TaskId) -> StoreResult<Vec<GateResult>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, task_id, gate, status, output, checked_at
             FROM gate_results WHERE task_id = ?1
             ORDER BY checked_at ASC",
        )?;

        let results = stmt
            .query_map(params![task_id.to_string()], |row| {
                let gate_str: String = row.get(2)?;
                let status_str: String = row.get(3)?;
                let checked_at_str: String = row.get(5)?;

                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    gate_str,
                    status_str,
                    row.get::<_, String>(4)?,
                    checked_at_str,
                ))
            })?
            .filter_map(|r| r.ok())
            .filter_map(
                |(id, task_id_str, gate_str, status_str, output, checked_at_str)| {
                    let gate: GateId = gate_str.parse().ok()?;
                    let status = match status_str.as_str() {
                        "passed" => GateStatus::Passed,
                        "failed" => GateStatus::Failed,
                        "skipped" => GateStatus::Skipped,
                        _ => return None,
                    };
                    let task_id = TaskId::from_string(&task_id_str).ok()?;
                    let checked_at = chrono::DateTime::parse_from_rfc3339(&checked_at_str)
                        .ok()?
                        .with_timezone(&chrono::Utc);

                    Some(GateResult {
                        id,
                        gate,
                        task_id,
                        status,
                        output,
                        checked_at,
                    })
                },
            )
            .collect();

        Ok(results)
    }

    /// Get the latest result for a specific gate on a task.
    pub fn get_latest_gate_result(
        &self,
        task_id: &TaskId,
        gate: GateId,
    ) -> StoreResult<Option<GateResult>> {
        let results = self.get_gate_results_for_task(task_id)?;
        Ok(results.into_iter().rev().find(|r| r.gate == gate))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_core::gate::GateResult as GR;
    use swx_core::id::{ProjectId, TaskId};
    use swx_core::task::Task;

    fn test_store() -> Store {
        let store = Store::open_in_memory().unwrap();
        store
    }

    fn insert_test_task(store: &Store) -> TaskId {
        let task = Task::new("test".into(), "desc".into(), ProjectId::new());
        let id = task.id;
        store.insert_task(&task).unwrap();
        id
    }

    #[test]
    fn insert_and_get_gate_result() {
        let store = test_store();
        let task_id = insert_test_task(&store);

        let result = GR::new(
            GateId::Gate3Implementation,
            task_id,
            GateStatus::Passed,
            "all green".into(),
        );
        store.insert_gate_result(&result).unwrap();

        let results = store.get_gate_results_for_task(&task_id).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].gate, GateId::Gate3Implementation);
        assert_eq!(results[0].status, GateStatus::Passed);
    }

    #[test]
    fn get_latest_gate_result() {
        let store = test_store();
        let task_id = insert_test_task(&store);

        let r1 = GR::new(
            GateId::Gate3Implementation,
            task_id,
            GateStatus::Failed,
            "fail".into(),
        );
        store.insert_gate_result(&r1).unwrap();

        let r2 = GR::new(
            GateId::Gate3Implementation,
            task_id,
            GateStatus::Passed,
            "pass".into(),
        );
        store.insert_gate_result(&r2).unwrap();

        let latest = store
            .get_latest_gate_result(&task_id, GateId::Gate3Implementation)
            .unwrap();
        assert!(latest.is_some());
        assert_eq!(latest.unwrap().status, GateStatus::Passed);
    }

    #[test]
    fn get_latest_gate6_result() {
        let store = test_store();
        let task_id = insert_test_task(&store);

        let result = GR::new(
            GateId::Gate6PostMerge,
            task_id,
            GateStatus::Passed,
            "post-merge ok".into(),
        );
        store.insert_gate_result(&result).unwrap();

        let latest = store
            .get_latest_gate_result(&task_id, GateId::Gate6PostMerge)
            .unwrap();
        assert!(latest.is_some());
        assert_eq!(latest.unwrap().gate, GateId::Gate6PostMerge);
    }

    #[test]
    fn get_gate_results_empty() {
        let store = test_store();
        let task_id = insert_test_task(&store);
        let results = store.get_gate_results_for_task(&task_id).unwrap();
        assert!(results.is_empty());
    }
}
