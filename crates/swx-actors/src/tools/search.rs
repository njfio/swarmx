use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use regex::Regex;

use super::sandbox::Sandbox;
use super::{path_is_ignored, Tool};

pub struct SearchFilesTool {
    sandbox: Arc<Sandbox>,
}

impl SearchFilesTool {
    pub fn new(sandbox: Arc<Sandbox>) -> Self {
        Self { sandbox }
    }
}

#[async_trait]
impl Tool for SearchFilesTool {
    fn name(&self) -> &str {
        "search_files"
    }

    fn description(&self) -> &str {
        "Search file contents using a regex pattern. Returns matching lines with file:line prefix."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "pattern": {
                    "type": "string",
                    "description": "Regex pattern to search for in file contents"
                },
                "path": {
                    "type": "string",
                    "description": "Directory to search in (relative to sandbox root, default: \".\")"
                },
                "glob": {
                    "type": "string",
                    "description": "Optional glob pattern to filter files (e.g. \"*.rs\")"
                }
            },
            "required": ["pattern"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let pattern_str = params["pattern"]
            .as_str()
            .ok_or_else(|| "missing required parameter: pattern".to_string())?;

        let path_str = params["path"].as_str().unwrap_or(".");
        let glob_filter = params["glob"].as_str();

        let regex = Regex::new(pattern_str)
            .map_err(|e| format!("invalid regex pattern '{}': {}", pattern_str, e))?;

        let resolved = self
            .sandbox
            .resolve_path(path_str)
            .map_err(|e| e.to_string())?;

        // Build glob patterns — two patterns to match both root-level and nested files
        let glob_patterns: Vec<String> = match glob_filter {
            Some(g) => vec![
                format!("{}/{}", resolved.display(), g),
                format!("{}/**/{}", resolved.display(), g),
            ],
            None => vec![
                format!("{}/*", resolved.display()),
                format!("{}/**/*", resolved.display()),
            ],
        };

        // Collect unique file paths (a file could match both glob patterns)
        let mut file_paths: Vec<PathBuf> = Vec::new();
        let mut seen: HashSet<PathBuf> = HashSet::new();

        for glob_pattern in &glob_patterns {
            let entries = glob::glob(glob_pattern)
                .map_err(|e| format!("invalid glob pattern '{}': {}", glob_pattern, e))?;

            for entry in entries {
                match entry {
                    Ok(path) => {
                        let ignore_path = path
                            .strip_prefix(self.sandbox.root())
                            .unwrap_or(path.as_path());
                        if path.is_file() && !path_is_ignored(ignore_path) {
                            // Canonicalize for deduplication
                            let canonical = path.canonicalize().unwrap_or(path.clone());
                            if seen.insert(canonical.clone()) {
                                file_paths.push(canonical);
                            }
                        }
                    }
                    Err(e) => return Err(format!("glob error: {}", e)),
                }
            }
        }

        file_paths.sort();

        let root = self.sandbox.root();
        let mut matches: Vec<String> = Vec::new();

        for file_path in &file_paths {
            let content = match tokio::fs::read_to_string(file_path).await {
                Ok(c) => c,
                Err(_) => continue, // Skip files that can't be read (binary, permission, etc.)
            };

            let rel = file_path
                .strip_prefix(root)
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|_| file_path.to_string_lossy().into_owned());

            for (line_num, line) in content.lines().enumerate() {
                if regex.is_match(line) {
                    matches.push(format!("{}:{}:{}", rel, line_num + 1, line));
                }
            }
        }

        if matches.is_empty() {
            Ok("No matches found.".to_string())
        } else {
            Ok(matches.join("\n"))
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
    async fn regex_match() {
        let dir = tempdir().unwrap();

        fs::write(
            dir.path().join("file.rs"),
            "fn main() {\n    println!(\"hello\");\n}\n",
        )
        .await
        .unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = SearchFilesTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "pattern": "fn main" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("file.rs"),
            "expected file.rs in output: {}",
            output
        );
        assert!(
            output.contains("fn main"),
            "expected 'fn main' in output: {}",
            output
        );
    }

    #[tokio::test]
    async fn no_matches() {
        let dir = tempdir().unwrap();

        fs::write(dir.path().join("file.rs"), "fn main() {}\n")
            .await
            .unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = SearchFilesTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "pattern": "nonexistent_string_xyz" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.trim().is_empty() || output.contains("No matches"),
            "expected empty or 'No matches', got: {}",
            output
        );
    }

    #[tokio::test]
    async fn glob_filter() {
        let dir = tempdir().unwrap();

        fs::write(dir.path().join("file.rs"), "fn hello() {}\n")
            .await
            .unwrap();
        fs::write(dir.path().join("file.txt"), "hello world\n")
            .await
            .unwrap();

        let sandbox = Arc::new(Sandbox::new(dir.path().to_path_buf()));
        let tool = SearchFilesTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "pattern": "hello", "glob": "*.rs" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("file.rs"),
            "expected file.rs in output: {}",
            output
        );
        assert!(
            !output.contains("file.txt"),
            "did not expect file.txt in output: {}",
            output
        );
    }

    #[tokio::test]
    async fn search_does_not_ignore_ancestor_named_like_build_dir() {
        let base = tempdir().unwrap();
        let repo = base.path().join("build").join("repo");
        fs::create_dir_all(&repo).await.unwrap();
        fs::write(repo.join("main.rs"), "fn main() { println!(\"ok\"); }\n")
            .await
            .unwrap();

        let sandbox = Arc::new(Sandbox::new(repo.clone()));
        let tool = SearchFilesTool::new(sandbox);

        let result = tool
            .execute(serde_json::json!({ "pattern": "println!" }))
            .await;

        assert!(result.is_ok(), "expected Ok, got: {:?}", result);
        let output = result.unwrap();
        assert!(
            output.contains("main.rs:1"),
            "expected main.rs hit even with build ancestor: {}",
            output
        );
    }
}
