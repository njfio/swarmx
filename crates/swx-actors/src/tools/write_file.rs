use std::process::Command;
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

/// Extract type/interface/struct/enum/class/trait definition names from source content.
fn extract_definition_names(content: &str) -> Vec<String> {
    let mut names = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        // TypeScript/JavaScript
        for prefix in &[
            "export interface ",
            "export type ",
            "export enum ",
            "export class ",
            "interface ",
            "type ",
            "enum ",
            "class ",
        ] {
            if trimmed.starts_with(prefix) {
                if let Some(name) = trimmed
                    .strip_prefix(prefix)
                    .and_then(|rest| rest.split_whitespace().next())
                    .map(|n| {
                        n.trim_end_matches(|c: char| !c.is_alphanumeric() && c != '_')
                    })
                {
                    if name.len() > 1
                        && name
                            .chars()
                            .next()
                            .map_or(false, |c| c.is_uppercase())
                    {
                        names.push(name.to_string());
                    }
                }
            }
        }
        // Rust
        for prefix in &[
            "pub struct ",
            "pub enum ",
            "pub trait ",
            "struct ",
            "enum ",
            "trait ",
        ] {
            if trimmed.starts_with(prefix) {
                if let Some(name) = trimmed.strip_prefix(prefix).and_then(|rest| {
                    rest.split(|c: char| !c.is_alphanumeric() && c != '_')
                        .next()
                }) {
                    if name.len() > 1 {
                        names.push(name.to_string());
                    }
                }
            }
        }
        // Python
        if trimmed.starts_with("class ") {
            if let Some(name) = trimmed.strip_prefix("class ").and_then(|rest| {
                rest.split(|c: char| !c.is_alphanumeric() && c != '_')
                    .next()
            }) {
                if name.len() > 1
                    && name
                        .chars()
                        .next()
                        .map_or(false, |c| c.is_uppercase())
                {
                    names.push(name.to_string());
                }
            }
        }
        // Go
        if trimmed.starts_with("type ") {
            let rest = &trimmed["type ".len()..];
            let parts: Vec<&str> = rest.split_whitespace().collect();
            if parts.len() >= 2 && (parts[1] == "struct" || parts[1] == "interface") {
                let name = parts[0]
                    .trim_end_matches(|c: char| !c.is_alphanumeric() && c != '_');
                if name.len() > 1
                    && name
                        .chars()
                        .next()
                        .map_or(false, |c| c.is_uppercase())
                {
                    names.push(name.to_string());
                }
            }
        }
    }
    names.sort();
    names.dedup();
    names
}

/// Search the worktree for existing definitions of the given names in files other than `written_file`.
/// Returns warning strings for any duplicates found. Limited to 5 warnings max.
fn check_duplicate_definitions(
    sandbox_root: &std::path::Path,
    written_file: &std::path::Path,
    names: &[String],
) -> Vec<String> {
    let mut warnings = Vec::new();
    for name in names {
        if warnings.len() >= 5 {
            break;
        }
        let pattern = format!(
            r"\b(interface|type|enum|class|struct|trait)\s+{}\b",
            name
        );
        let result = Command::new("timeout")
            .args([
                "2",
                "grep",
                "-r",
                "-l",
                "--include=*.ts",
                "--include=*.tsx",
                "--include=*.js",
                "--include=*.rs",
                "--include=*.py",
                "--include=*.go",
                "-E",
                &pattern,
            ])
            .arg(sandbox_root)
            .output();
        if let Ok(output) = result {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                for line in stdout.lines() {
                    if warnings.len() >= 5 {
                        break;
                    }
                    let found_path = std::path::Path::new(line.trim());
                    // Skip the file we just wrote
                    if found_path == written_file {
                        continue;
                    }
                    // Also compare via canonicalize in case of different representations
                    if let (Ok(a), Ok(b)) = (found_path.canonicalize(), written_file.canonicalize())
                    {
                        if a == b {
                            continue;
                        }
                    }
                    // Make path relative to sandbox root for cleaner output
                    let display_path = found_path
                        .strip_prefix(sandbox_root)
                        .unwrap_or(found_path);
                    warnings.push(format!(
                        "WARNING: '{}' is already defined in {}. Import it instead of redefining.",
                        name,
                        display_path.display()
                    ));
                }
            }
        }
        // If grep fails or times out, silently skip
    }
    warnings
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

        let success_msg = format!("wrote {} bytes to {}", content.len(), path_str);

        // Check for duplicate definitions in the worktree
        let def_names = extract_definition_names(content);
        if !def_names.is_empty() {
            let sandbox_root = self.sandbox.root().to_path_buf();
            let resolved_clone = resolved.clone();
            // Run the grep check on a blocking thread to avoid blocking the async runtime
            let warnings = tokio::task::spawn_blocking(move || {
                check_duplicate_definitions(&sandbox_root, &resolved_clone, &def_names)
            })
            .await
            .unwrap_or_default();

            if !warnings.is_empty() {
                let mut result = warnings.join("\n");
                result.push('\n');
                result.push_str(&success_msg);
                return Ok(result);
            }
        }

        Ok(success_msg)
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
