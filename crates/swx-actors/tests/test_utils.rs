//! Test utilities for swx-actors tests.
//!
//! Provides helpers for working with StoreProxy in async test contexts.

use swx_core::id::ProjectId;
use swx_core::task::Task;
use swx_store::{projects::ProjectRecord, StoreProxy};

/// Create an in-memory test store
pub fn test_store() -> StoreProxy {
    StoreProxy::new_in_memory().unwrap()
}

/// Insert a project into the store (async-safe)
pub async fn insert_test_project(
    store: &StoreProxy,
    project: ProjectId,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let mut record = ProjectRecord::new("test".into(), "/tmp/test".into());
    record.id = project;
    store.insert_project(&record).await?;
    Ok(())
}

/// Insert a task into the store (async-safe)
pub async fn insert_test_task(
    store: &StoreProxy,
    task: &Task,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    store.insert_task(task).await?;
    Ok(())
}
