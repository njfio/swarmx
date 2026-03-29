use std::sync::Arc;

use async_trait::async_trait;

use super::sandbox::Sandbox;
use super::Tool;

pub struct ReadFileTool {
    sandbox: Arc<Sandbox>,
}

impl ReadFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for ReadFileTool {
    fn name(&self) -> &str {
        "read_file"
    }

    fn description(&self) -> &str {
        "Read the contents of a file. Returns the file content as text."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Path to the file to read (relative to sandbox root)"
                },
                "offset": {
                    "type": "integer",
                    "description": "1-based line number to start reading from"
                },
                "limit": {
                    "type": "integer",
                    "description": "Number of lines to read"
                }
            },
            "required": ["path"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"]
            .as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;

        let offset = params["offset"].as_i64();
        let limit = params["limit"].as_i64();

        let resolved = self
            .sandbox
            .resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        if !self.sandbox.can_read(&resolved) {
            return Err(format!("permission denied: cannot read {}", path_str));
        }

        let content = tokio::fs::read_to_string(&resolved)
            .await
            .map_err(|e| format!("failed to read file '{}': {}", path_str, e))?;

        if offset.is_none() && limit.is_none() {
            return Ok(content);
        }

        let lines: Vec<&str> = content.lines().collect();
        let total = lines.len();

        // Convert 1-based offset to 0-based index
        let start = offset.map(|o| (o as usize).saturating_sub(1)).unwrap_or(0);
        let start = start.min(total);

        let end = match limit {
            Some(l) => (start + l as usize).min(total),
            None => total,
        };

        Ok(lines[start..end].join("\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use tokio::fs;

    #[tokio::test]
    async fn read_existing_file() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("hello.txt");
        fs::write(&file_path, "Hello, world!").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ReadFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "hello.txt" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        assert_eq!(result.unwrap(), "Hello, world!");
    }

    #[tokio::test]
    async fn read_nonexistent_file() {
        let dir = tempdir().unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ReadFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "nope.txt" }))
            .await;

        assert!(result.is_err(), "expected Err for nonexistent file");
    }

    #[tokio::test]
    async fn read_with_offset_and_limit() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("lines.txt");
        let content = "line1\nline2\nline3\nline4\nline5";
        fs::write(&file_path, content).await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ReadFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": "lines.txt", "offset": 2, "limit": 2 }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let text = result.unwrap();
        assert!(text.contains("line2"), "expected line2 in output: {}", text);
        assert!(text.contains("line3"), "expected line3 in output: {}", text);
        assert!(
            !text.contains("line1"),
            "did not expect line1 in output: {}",
            text
        );
        assert!(
            !text.contains("line4"),
            "did not expect line4 in output: {}",
            text
        );
    }
}
