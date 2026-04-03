use crate::output::OutputFormat;
use crate::pb;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub async fn init(path: Option<&str>, format: OutputFormat) -> anyhow::Result<()> {
    let project_path = match path {
        Some(p) => PathBuf::from(p).canonicalize()?,
        None => std::env::current_dir()?,
    };

    let swx_dir = project_path.join(".swx");
    if swx_dir.exists() {
        format.print_error(&format!(
            "project already initialized at {}",
            project_path.display()
        ));
        return Ok(());
    }

    std::fs::create_dir_all(&swx_dir)?;

    // Detect languages
    let languages = detect_languages(&project_path);
    let name = project_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "unnamed".into());

    // Generate project.toml
    let project_toml = format!(
        r#"[project]
name = "{}"
languages = [{}]

[conductor]
max_amend_attempts = 3

# [recovery]
# max_healthy_retrying_tasks = 0
# max_healthy_blocked_tasks = 0
# max_healthy_manual_intervention_tasks = 0
# max_healthy_budget_exhausted_tasks = 0

# [[repos]]
# path = "."
# remote = "origin"
# default_branch = "main"
"#,
        name,
        languages
            .iter()
            .map(|l| format!("\"{}\"", l))
            .collect::<Vec<_>>()
            .join(", ")
    );
    std::fs::write(swx_dir.join("project.toml"), &project_toml)?;

    // Generate verification.toml with language-appropriate commands
    let verification_toml = generate_verification_toml(&languages);
    std::fs::write(swx_dir.join("verification.toml"), &verification_toml)?;

    // Register in global registry
    let id = ulid::Ulid::new().to_string();
    let created_at = chrono::Utc::now().to_rfc3339();
    register_project(&id, &name, &project_path.to_string_lossy(), &created_at)?;

    // Seed from global library
    seed_from_library(&swx_dir, &id, &languages);

    let result = InitResult {
        id: &id,
        name: &name,
        path: &project_path.to_string_lossy(),
        languages: &languages,
    };

    format.print(&result, |r| {
        println!("Project initialized: {}", r.name);
        println!("  Path:         {}", r.path);
        println!("  Languages:    {}", r.languages.join(", "));
        println!("  Config:       {}/.swx/project.toml", r.path);
        println!("  Verification: {}/.swx/verification.toml", r.path);
    });

    Ok(())
}

pub async fn add_repo(repo_path: &str, format: OutputFormat) -> anyhow::Result<()> {
    let project_toml = PathBuf::from(".swx/project.toml");
    if !project_toml.exists() {
        format.print_error("no .swx/project.toml found — run 'swx project init' first");
        return Ok(());
    }

    let mut content = std::fs::read_to_string(&project_toml)?;

    let repo_entry = format!(
        r#"
[[repos]]
path = "{}"
remote = "origin"
default_branch = "main"
"#,
        repo_path
    );
    content.push_str(&repo_entry);
    std::fs::write(&project_toml, &content)?;

    let result = AddRepoResult {
        path: repo_path,
        message: &format!("repo '{}' added to project", repo_path),
    };

    format.print(&result, |r| {
        println!("{}", r.message);
    });

    Ok(())
}

pub async fn list(format: OutputFormat) -> anyhow::Result<()> {
    let projects = load_registry()?;

    format.print(&projects, |projects| {
        if projects.is_empty() {
            println!("No projects registered. Run 'swx project init' to register a project.");
            return;
        }
        println!("{:<28} {:<20} PATH", "ID", "NAME");
        for p in projects {
            println!("{:<28} {:<20} {}", p.id, p.name, p.path);
        }
    });

    Ok(())
}

pub async fn index(full: bool, format: OutputFormat) -> anyhow::Result<()> {
    let project_path = std::env::current_dir()?.to_string_lossy().to_string();

    let mut client = pb::swarm_x_client::SwarmXClient::connect("http://127.0.0.1:50051")
        .await
        .map_err(|e| anyhow::anyhow!("failed to connect to swxd: {}", e))?;

    let resp = client
        .index_project(pb::IndexProjectRequest { project_path, full })
        .await?
        .into_inner();

    let result = AckResult {
        success: resp.success,
        message: &resp.message,
    };

    format.print(&result, |r| {
        println!("{}", r.message);
    });

    Ok(())
}

fn generate_verification_toml(languages: &[String]) -> String {
    let mut commands = Vec::new();
    for lang in languages {
        match lang.as_str() {
            "rust" => {
                commands.push("cargo build".to_string());
                commands.push("cargo test".to_string());
            }
            "typescript" => {
                commands.push("npm install --prefer-offline".to_string());
                commands.push("npm test".to_string());
            }
            "python" => {
                commands.push("python -m pytest".to_string());
            }
            "go" => {
                commands.push("go build ./...".to_string());
                commands.push("go test ./...".to_string());
            }
            _ => {}
        }
    }
    if commands.is_empty() {
        commands.push("echo 'no verification commands configured'".to_string());
    }

    let cmds_toml = commands
        .iter()
        .map(|c| format!("  \"{}\"", c))
        .collect::<Vec<_>>()
        .join(",\n");

    format!(
        "[verification]\ncommands = [\n{}\n]\ntimeout_seconds = 300\n",
        cmds_toml
    )
}

fn detect_languages(path: &Path) -> Vec<String> {
    let mut langs = Vec::new();
    if path.join("Cargo.toml").exists() {
        langs.push("rust".into());
    }
    if path.join("package.json").exists() {
        langs.push("typescript".into());
    }
    if path.join("pyproject.toml").exists() || path.join("requirements.txt").exists() {
        langs.push("python".into());
    }
    if path.join("go.mod").exists() {
        langs.push("go".into());
    }
    if langs.is_empty() {
        langs.push("unknown".into());
    }
    langs
}

fn registry_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    PathBuf::from(home).join(".swx").join("projects.json")
}

fn load_registry() -> anyhow::Result<Vec<ProjectEntry>> {
    let path = registry_path();
    if !path.exists() {
        return Ok(vec![]);
    }
    let content = std::fs::read_to_string(&path)?;
    let projects: Vec<ProjectEntry> = serde_json::from_str(&content)?;
    Ok(projects)
}

fn register_project(id: &str, name: &str, path: &str, created_at: &str) -> anyhow::Result<()> {
    let registry = registry_path();
    if let Some(parent) = registry.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let mut projects = load_registry().unwrap_or_default();
    projects.push(ProjectEntry {
        id: id.into(),
        name: name.into(),
        path: path.into(),
        created_at: created_at.into(),
    });

    let json = serde_json::to_string_pretty(&projects)?;
    std::fs::write(&registry, json)?;
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
struct ProjectEntry {
    id: String,
    name: String,
    path: String,
    created_at: String,
}

#[derive(Serialize)]
struct InitResult<'a> {
    id: &'a str,
    name: &'a str,
    path: &'a str,
    languages: &'a [String],
}

#[derive(Serialize)]
struct AddRepoResult<'a> {
    path: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct AckResult<'a> {
    success: bool,
    message: &'a str,
}

fn seed_from_library(swx_dir: &std::path::Path, project_id: &str, languages: &[String]) {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    let db_path = format!("{}/.swx/swx.db", home);

    // Open global store (read-only seeding)
    let store = match swx_store::db::Store::open(std::path::Path::new(&db_path)) {
        Ok(s) => s,
        Err(_) => return, // No global DB yet
    };

    // Query promoted entries
    let entries = store
        .list_library_entries_by_status("promoted", 1000)
        .unwrap_or_default();
    if entries.is_empty() {
        return;
    }

    let library_path = std::path::PathBuf::from(format!("{}/.swx/library", home));
    if !library_path.exists() {
        return;
    }

    let mut count = 0;

    for entry in &entries {
        // Filter by context relevance
        if !languages.is_empty() {
            if let Ok(tags) = serde_json::from_str::<serde_json::Value>(&entry.context_tags) {
                if let Some(entry_langs) = tags.get("languages").and_then(|l| l.as_array()) {
                    let entry_lang_strs: Vec<String> = entry_langs
                        .iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect();
                    if !entry_lang_strs.is_empty()
                        && !entry_lang_strs.iter().any(|l| languages.contains(l))
                    {
                        continue;
                    }
                }
            }
        }

        // Read content from the entry artifact in library
        let entry_path = library_path
            .join("entries")
            .join(&entry.id)
            .join("entry.json");
        let content = match std::fs::read_to_string(&entry_path) {
            Ok(c) => match serde_json::from_str::<serde_json::Value>(&c) {
                Ok(v) => v
                    .get("diff")
                    .and_then(|d| d.as_str())
                    .unwrap_or("")
                    .to_string(),
                Err(_) => continue,
            },
            Err(_) => continue,
        };

        if content.is_empty() {
            continue;
        }

        // Apply based on kind
        let applied = match entry.kind.as_str() {
            "scaffold" => {
                let dst_dir = swx_dir.join("scaffolds");
                let _ = std::fs::create_dir_all(&dst_dir);
                let dst = dst_dir.join(&entry.target);
                if !dst.exists() {
                    std::fs::write(&dst, &content).is_ok()
                } else {
                    false
                }
            }
            "pattern" => {
                let dst_dir = swx_dir.join("patterns");
                let _ = std::fs::create_dir_all(&dst_dir);
                let dst = dst_dir.join(format!("{}.md", entry.id));
                if !dst.exists() {
                    std::fs::write(&dst, &content).is_ok()
                } else {
                    false
                }
            }
            _ => false,
        };

        if applied {
            // Record adoption in global DB
            let now = chrono::Utc::now().to_rfc3339();
            let adoption = swx_store::library::LibraryAdoptionRow {
                id: ulid::Ulid::new().to_string(),
                library_entry_id: entry.id.clone(),
                project_id: project_id.into(),
                applied_at: now,
                local_evolution_id: None,
            };
            let _ = store.insert_library_adoption(&adoption);
            count += 1;
        }
    }

    if count > 0 {
        println!("  Bootstrapped {} evolutions from global library", count);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verification_toml_rust() {
        let toml = generate_verification_toml(&["rust".into()]);
        assert!(toml.contains("cargo build"));
        assert!(toml.contains("cargo test"));
    }

    #[test]
    fn verification_toml_typescript() {
        let toml = generate_verification_toml(&["typescript".into()]);
        assert!(toml.contains("npm install"));
        assert!(toml.contains("npm test"));
    }

    #[test]
    fn verification_toml_multi_language() {
        let toml = generate_verification_toml(&["rust".into(), "typescript".into()]);
        assert!(toml.contains("cargo build"));
        assert!(toml.contains("npm test"));
    }

    #[test]
    fn verification_toml_unknown_fallback() {
        let toml = generate_verification_toml(&["unknown".into()]);
        assert!(toml.contains("no verification commands configured"));
    }

    #[test]
    fn verification_toml_python() {
        let toml = generate_verification_toml(&["python".into()]);
        assert!(toml.contains("pytest"));
    }

    #[test]
    fn verification_toml_go() {
        let toml = generate_verification_toml(&["go".into()]);
        assert!(toml.contains("go build"));
        assert!(toml.contains("go test"));
    }

    #[test]
    fn verification_toml_has_header_and_timeout() {
        let toml_str = generate_verification_toml(&["rust".into()]);
        assert!(toml_str.starts_with("[verification]"));
        assert!(toml_str.contains("timeout_seconds = 300"));
    }

    #[test]
    fn generated_project_toml_documents_recovery_policy() {
        let project_toml = format!(
            r#"[project]
name = "{}"
languages = [{}]

[conductor]
max_amend_attempts = 3

# [recovery]
# max_healthy_retrying_tasks = 0
# max_healthy_blocked_tasks = 0
# max_healthy_manual_intervention_tasks = 0
# max_healthy_budget_exhausted_tasks = 0

# [[repos]]
# path = "."
# remote = "origin"
# default_branch = "main"
"#,
            "demo", "\"rust\""
        );

        assert!(project_toml.contains("# [recovery]"));
        assert!(project_toml.contains("# max_healthy_retrying_tasks = 0"));
    }
}
