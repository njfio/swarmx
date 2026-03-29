use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;

use super::sandbox::Sandbox;
use super::{path_is_ignored, Tool};

pub struct ListFilesTool {
    sandbox: Arc<Sandbox>,
}

impl ListFilesTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for ListFilesTool {
    fn name(&self) -> &str {
        "list_files"
    }

    fn description(&self) -> &str {
        "List files in a directory. Optionally filter by glob pattern."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Directory path to list (relative to sandbox root, default: \".\")"
                },
                "pattern": {
                    "type": "string",
                    "description": "Optional glob pattern to filter files (e.g. \"**/*.rs\")"
                }
            },
            "required": []
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let path_str = params["path"].as_str().unwrap_or(".");
        let pattern = params["pattern"].as_str();

        let resolved = self
            .sandbox
            .resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        let root = self.sandbox.root();

        if let Some(glob_pattern) = pattern {
            // Use glob with pattern relative to resolved dir
            let full_pattern = format!("{}/{}", resolved.display(), glob_pattern);
            let mut paths: Vec<String> = Vec::new();
            let mut seen: HashSet<String> = HashSet::new();

            let entries = glob::glob(&full_pattern)
                .map_err(|e| format!("invalid glob pattern '{}': {}", glob_pattern, e))?;

            for entry in entries {
                match entry {
                    Ok(path) => {
                        let ignore_path = path.strip_prefix(root).unwrap_or(path.as_path());
                        if path.is_file() && !path_is_ignored(ignore_path) {
                            let rel = path
                                .strip_prefix(root)
                                .map(|p| p.to_string_lossy().into_owned())
                                .unwrap_or_else(|_| path.to_string_lossy().into_owned());
                            if seen.insert(rel.clone()) {
                                paths.push(rel);
                            }
                        }
                    }
                    Err(e) => return Err(format!("glob error: {}", e)),
                }
            }

            paths.sort();
            Ok(paths.join("\n"))
        } else {
            // List immediate directory contents
            let mut read_dir = tokio::fs::read_dir(&resolved)
                .await
                .map_err(|e| format!("failed to read directory '{}': {}", path_str, e))?;

            let mut entries: Vec<String> = Vec::new();

            while let Some(entry) = read_dir
                .next_entry()
                .await
                .map_err(|e| format!("error reading directory entry: {}", e))?
            {
                let path = entry.path();
                let ignore_path = path.strip_prefix(root).unwrap_or(path.as_path());
                if path_is_ignored(ignore_path) {
                    continue;
                }
                let rel = path
                    .strip_prefix(root)
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_else(|_| path.to_string_lossy().into_owned());
                entries.push(rel);
            }

            entries.sort();
            tracing::debug!(
                path = %path_str,
                resolved = %resolved.display(),
                count = entries.len(),
                "list_files result"
            );
            Ok(entries.join("\n"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tempfile::tempdir;
    use tokio::fs;

    #[tokio::test]
    async fn list_directory() {
        let dir = tempdir().unwrap();

        fs::write(dir.path().join("a.txt"), "a").await.unwrap();
        fs::write(dir.path().join("b.txt"), "b").await.unwrap();
        fs::create_dir_all(dir.path().join("src")).await.unwrap();
        fs::write(dir.path().join("src/c.rs"), "c").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ListFilesTool::new(sandbox);

        let result = tool.execute(serde_json::json!({ "path": "." })).await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("a.txt"),
            "expected a.txt in output: {}",
            output
        );
        assert!(
            output.contains("b.txt"),
            "expected b.txt in output: {}",
            output
        );
        assert!(output.contains("src"), "expected src in output: {}", output);
    }

    #[tokio::test]
    async fn list_with_glob_filter() {
        let dir = tempdir().unwrap();

        fs::write(dir.path().join("a.txt"), "a").await.unwrap();
        fs::write(dir.path().join("b.rs"), "b").await.unwrap();
        fs::create_dir_all(dir.path().join("src")).await.unwrap();
        fs::write(dir.path().join("src/c.rs"), "c").await.unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ListFilesTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "path": ".", "pattern": "**/*.rs" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains(".rs"),
            "expected .rs files in output: {}",
            output
        );
        assert!(
            !output.contains("a.txt"),
            "did not expect a.txt in output: {}",
            output
        );
    }

    #[tokio::test]
    async fn list_empty_directory() {
        let dir = tempdir().unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = ListFilesTool::new(sandbox);

        let result = tool.execute(serde_json::json!({ "path": "." })).await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.trim().is_empty(),
            "expected empty output for empty dir, got: {}",
            output
        );
    }

    #[tokio::test]
    async fn list_directory_does_not_ignore_ancestor_named_like_build_dir() {
        let base = tempdir().unwrap();
        let repo = base.path().join("build").join("repo");
        fs::create_dir_all(&repo).await.unwrap();
        fs::write(repo.join("main.rs"), "fn main() {}\n")
            .await
            .unwrap();

        let sandbox = Arc::new(Sandbox::new(repo.clone()));
        let tool = ListFilesTool::new(sandbox);

        let result = tool.execute(serde_json::json!({ "path": "." })).await;
        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("main.rs"),
            "expected main.rs in output even with build ancestor: {}",
            output
        );
    }
}
