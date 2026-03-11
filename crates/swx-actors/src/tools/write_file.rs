use std::sync::Arc;

use async_trait::async_trait;

use super::sandbox::Sandbox;
use super::Tool;

pub struct WriteFileTool {
    sandbox: Arc<Sandbox>,
}

impl WriteFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for WriteFileTool {
    fn name(&self) -> &str {
        "write_file"
    }

    fn description(&self) -> &str {
        "Write content to a file. Creates the file and parent directories if they don't exist."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Path to the file to write (relative to sandbox root)"
                },
                "content": {
                    "type": "string",
                    "description": "Content to write to the file"
                }
            },
            "required": ["path", "content"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"]
            .as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;

        let content = params["content"]
            .as_str()
            .ok_or_else(|| "missing required parameter: content".to_string())?;

        let resolved = self
            .sandbox
            .resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        // Check ownership enforcement (if configured) before the basic write check.
        self.sandbox.check_write(path_str).map_err(|e| e.to_string())?;

        if let Some(parent) = resolved.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| format!("failed to create directories for '{}': {}", path_str, e))?;
        }

        tokio::fs::write(&resolved, content)
            .await
            .map_err(|e| format!("failed to write file '{}': {}", path_str, e))?;

        Ok(format!("wrote {} bytes to {}", content.len(), path_str))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use tokio::fs;

    #[tokio::test]
    async fn write_new_file() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = WriteFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "hello.txt", "content": "Hello, world!" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let on_disk = fs::read_to_string(dir.path().join("hello.txt")).await.unwrap();
        assert_eq!(on_disk, "Hello, world!");
    }

    #[tokio::test]
    async fn overwrite_existing_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("data.txt");
        fs::write(&file_path, "old content").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = WriteFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "data.txt", "content": "new content" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let on_disk = fs::read_to_string(&file_path).await.unwrap();
        assert_eq!(on_disk, "new content");
    }

    #[tokio::test]
    async fn create_parent_dirs() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = WriteFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "src/lib.rs", "content": "// lib" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let on_disk = fs::read_to_string(dir.path().join("src/lib.rs")).await.unwrap();
        assert_eq!(on_disk, "// lib");
    }

    #[tokio::test]
    async fn sandbox_blocks_escape() {
        let dir = tempdir().unwrap();
        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = WriteFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "../escape.txt", "content": "oops" }))
            .await;

        assert!(result.is_err(), "expected Err for path escaping sandbox");
    }
}
