use std::sync::Arc;

use async_trait::async_trait;

use super::sandbox::Sandbox;
use super::Tool;

pub struct EditFileTool {
    sandbox: Arc<Sandbox>,
}

impl EditFileTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for EditFileTool {
    fn name(&self) -> &str {
        "edit_file"
    }

    fn description(&self) -> &str {
        "Edit a file by replacing an exact string match. Fails if the old_string is not found or matches multiple times (unless replace_all is true)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Path to the file to edit (relative to sandbox root)"
                },
                "old_string": {
                    "type": "string",
                    "description": "Exact string to find and replace"
                },
                "new_string": {
                    "type": "string",
                    "description": "Replacement string"
                },
                "replace_all": {
                    "type": "boolean",
                    "description": "If true, replace all occurrences; if false (default), fail when multiple matches are found"
                }
            },
            "required": ["path", "old_string", "new_string"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"]
            .as_str()
            .ok_or_else(|| "missing required parameter: path".to_string())?;

        let old_string = params["old_string"]
            .as_str()
            .ok_or_else(|| "missing required parameter: old_string".to_string())?;

        let new_string = params["new_string"]
            .as_str()
            .ok_or_else(|| "missing required parameter: new_string".to_string())?;

        let replace_all = params["replace_all"].as_bool().unwrap_or(false);

        let resolved = self
            .sandbox
            .resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        // Check ownership enforcement (if configured) before the basic write check.
        self.sandbox
            .check_write(path_str)
            .map_err(|e| e.to_string())?;

        let content = tokio::fs::read_to_string(&resolved)
            .await
            .map_err(|e| format!("failed to read file '{}': {}", path_str, e))?;

        let count = content.matches(old_string).count();

        if count == 0 {
            return Err(format!("old_string not found in {}", path_str));
        }

        if count > 1 && !replace_all {
            return Err(format!(
                "old_string found {} times in {}. Use replace_all: true to replace all.",
                count, path_str
            ));
        }

        let new_content = if replace_all {
            content.replace(old_string, new_string)
        } else {
            content.replacen(old_string, new_string, 1)
        };

        tokio::fs::write(&resolved, &new_content)
            .await
            .map_err(|e| format!("failed to write file '{}': {}", path_str, e))?;

        Ok(format!("edited {} ({} replacement(s))", path_str, count))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use tokio::fs;

    #[tokio::test]
    async fn find_replace_success() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("greet.txt");
        fs::write(&file_path, "hello world").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = EditFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({
                "path": "greet.txt",
                "old_string": "hello",
                "new_string": "goodbye"
            }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let on_disk = fs::read_to_string(&file_path).await.unwrap();
        assert_eq!(on_disk, "goodbye world");
    }

    #[tokio::test]
    async fn old_string_not_found() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("data.txt");
        fs::write(&file_path, "hello world").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = EditFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({
                "path": "data.txt",
                "old_string": "nonexistent",
                "new_string": "something"
            }))
            .await;

        assert!(result.is_err(), "expected Err, got: {:?}", result);
        assert!(
            result.unwrap_err().contains("not found"),
            "error message should contain 'not found'"
        );
    }

    #[tokio::test]
    async fn replace_all() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("repeat.txt");
        fs::write(&file_path, "aaa bbb aaa").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = EditFileTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({
                "path": "repeat.txt",
                "old_string": "aaa",
                "new_string": "ccc",
                "replace_all": true
            }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let on_disk = fs::read_to_string(&file_path).await.unwrap();
        assert_eq!(on_disk, "ccc bbb ccc");
    }
}
