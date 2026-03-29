use serde::{Deserialize, Serialize};
use std::str::FromStr;

/// Mandatory skill trigger types per PRD §14.3.
///
/// Each variant maps to a condition that must fire a specific skill.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SkillTrigger {
    /// Any file write in worktree → `code-change-verification`
    CodeChanged,
    /// WriteFile creates a new path → `new-file-placement`
    NewFileCreated,
    /// Test command exits non-zero → `test-failure-analysis`
    TestFailure,
    /// package.json/Cargo.toml changed → `dependency-review`
    DependencyAdded,
    /// OpenAPI/route files changed → `api-change-protocol`
    ApiChanged,
    /// Migration files changed → `schema-migration-review`
    SchemaChanged,
    /// @security reports a blocker → `security-remediation`
    SecurityFinding,
    /// All gates pass → `pre-merge-checklist`
    PrReady,
}

impl SkillTrigger {
    /// The default skill ID that should fire for this trigger.
    pub fn default_skill_id(&self) -> &'static str {
        match self {
            Self::CodeChanged => "code-change-verification",
            Self::NewFileCreated => "new-file-placement",
            Self::TestFailure => "test-failure-analysis",
            Self::DependencyAdded => "dependency-review",
            Self::ApiChanged => "api-change-protocol",
            Self::SchemaChanged => "schema-migration-review",
            Self::SecurityFinding => "security-remediation",
            Self::PrReady => "pre-merge-checklist",
        }
    }

    /// Parse a trigger string from SKILL.md frontmatter.
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "code_changed" => Some(Self::CodeChanged),
            "new_file_created" => Some(Self::NewFileCreated),
            "test_failure" => Some(Self::TestFailure),
            "dependency_added" => Some(Self::DependencyAdded),
            "api_changed" => Some(Self::ApiChanged),
            "schema_changed" => Some(Self::SchemaChanged),
            "security_finding" => Some(Self::SecurityFinding),
            "pr_ready" => Some(Self::PrReady),
            _ => None,
        }
    }
}

impl FromStr for SkillTrigger {
    type Err = &'static str;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::parse(s).ok_or("unknown skill trigger")
    }
}

/// Evaluate which triggers fire for a set of changed file paths.
/// Also accepts artifact actions to detect new file creation.
pub fn detect_triggers(changed_files: &[String]) -> Vec<SkillTrigger> {
    detect_triggers_with_actions(changed_files, &[])
}

/// Extended trigger detection with artifact action info.
pub fn detect_triggers_with_actions(
    changed_files: &[String],
    actions: &[&str],
) -> Vec<SkillTrigger> {
    let mut triggers = Vec::new();

    if !changed_files.is_empty() {
        triggers.push(SkillTrigger::CodeChanged);
    }

    // Check if any files were newly created
    if actions.iter().any(|a| *a == "created" || *a == "Created") {
        triggers.push(SkillTrigger::NewFileCreated);
    }

    for file in changed_files {
        let lower = file.to_lowercase();

        // Dependency files
        if (lower.ends_with("package.json")
            || lower.ends_with("package-lock.json")
            || lower.ends_with("cargo.toml")
            || lower.ends_with("cargo.lock")
            || lower.ends_with("requirements.txt")
            || lower.ends_with("go.mod")
            || lower.ends_with("go.sum")
            || lower.ends_with("pyproject.toml")
            || lower.ends_with("yarn.lock")
            || lower.ends_with("pnpm-lock.yaml"))
            && !triggers.contains(&SkillTrigger::DependencyAdded)
        {
            triggers.push(SkillTrigger::DependencyAdded);
        }

        // API files
        if (lower.contains("openapi")
            || lower.contains("swagger")
            || lower.contains("routes")
            || lower.contains("router")
            || lower.contains("endpoint")
            || lower.contains("controller")
            || lower.contains("handler")
            || lower.contains("api/"))
            && !triggers.contains(&SkillTrigger::ApiChanged)
        {
            triggers.push(SkillTrigger::ApiChanged);
        }

        // Schema/migration files
        if (lower.contains("migration")
            || lower.contains("migrate")
            || lower.ends_with(".sql")
            || lower.contains("schema")
            || lower.contains("model")
            || lower.contains("entity"))
            && !triggers.contains(&SkillTrigger::SchemaChanged)
        {
            triggers.push(SkillTrigger::SchemaChanged);
        }

        // Test files
        if lower.contains("test")
            || lower.contains("spec")
            || lower.ends_with(".test.ts")
            || lower.ends_with(".test.js")
            || lower.ends_with("_test.rs")
            || lower.ends_with("_test.go")
        {
            // TestFailure trigger is for when tests fail, not when test files change
            // The actual firing happens via action-based detection below
        }
    }

    // Action-based triggers: fire when specific failure/finding actions are reported

    // TestFailure: fires when tests, verification, or build fail
    if actions
        .iter()
        .any(|a| *a == "test_failed" || *a == "verification_failed" || *a == "build_failed")
        && !triggers.contains(&SkillTrigger::TestFailure)
    {
        triggers.push(SkillTrigger::TestFailure);
    }

    // SecurityFinding: fires when security agent reports a finding or blocker
    if actions
        .iter()
        .any(|a| *a == "security_finding" || *a == "security_blocker")
        && !triggers.contains(&SkillTrigger::SecurityFinding)
    {
        triggers.push(SkillTrigger::SecurityFinding);
    }

    // PrReady: fires when all gates pass and task is ready for merge
    if actions.contains(&"pr_ready") && !triggers.contains(&SkillTrigger::PrReady) {
        triggers.push(SkillTrigger::PrReady);
    }

    triggers
}

/// Result of invoking a skill (Stage 3).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillInvocationResult {
    pub skill_id: String,
    pub success: bool,
    pub body_loaded: bool,
    pub scripts_run: Vec<ScriptResult>,
    pub references_loaded: Vec<String>,
}

/// Result of running a single skill script.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScriptResult {
    pub path: String,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trigger_default_skill_ids() {
        assert_eq!(
            SkillTrigger::CodeChanged.default_skill_id(),
            "code-change-verification"
        );
        assert_eq!(
            SkillTrigger::TestFailure.default_skill_id(),
            "test-failure-analysis"
        );
        assert_eq!(
            SkillTrigger::PrReady.default_skill_id(),
            "pre-merge-checklist"
        );
    }

    #[test]
    fn trigger_from_str() {
        assert_eq!(
            SkillTrigger::parse("code_changed"),
            Some(SkillTrigger::CodeChanged)
        );
        assert_eq!(
            SkillTrigger::parse("test_failure"),
            Some(SkillTrigger::TestFailure)
        );
        assert_eq!(SkillTrigger::parse("unknown"), None);
        assert_eq!(
            "schema_changed".parse::<SkillTrigger>().unwrap(),
            SkillTrigger::SchemaChanged
        );
    }

    #[test]
    fn detect_code_changed_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers(&files);
        assert!(triggers.contains(&SkillTrigger::CodeChanged));
    }

    #[test]
    fn detect_dependency_trigger() {
        let files = vec!["Cargo.toml".to_string()];
        let triggers = detect_triggers(&files);
        assert!(triggers.contains(&SkillTrigger::CodeChanged));
        assert!(triggers.contains(&SkillTrigger::DependencyAdded));
    }

    #[test]
    fn detect_api_trigger() {
        let files = vec!["src/routes.rs".to_string()];
        let triggers = detect_triggers(&files);
        assert!(triggers.contains(&SkillTrigger::ApiChanged));
    }

    #[test]
    fn detect_schema_trigger() {
        let files = vec!["migrations/001_add_users.sql".to_string()];
        let triggers = detect_triggers(&files);
        assert!(triggers.contains(&SkillTrigger::SchemaChanged));
    }

    #[test]
    fn detect_multiple_triggers() {
        let files = vec![
            "Cargo.toml".to_string(),
            "src/routes.rs".to_string(),
            "migrations/001.sql".to_string(),
        ];
        let triggers = detect_triggers(&files);
        assert!(triggers.contains(&SkillTrigger::CodeChanged));
        assert!(triggers.contains(&SkillTrigger::DependencyAdded));
        assert!(triggers.contains(&SkillTrigger::ApiChanged));
        assert!(triggers.contains(&SkillTrigger::SchemaChanged));
    }

    #[test]
    fn empty_files_no_triggers() {
        let triggers = detect_triggers(&[]);
        assert!(triggers.is_empty());
    }

    #[test]
    fn detect_test_failure_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers_with_actions(&files, &["test_failed"]);
        assert!(triggers.contains(&SkillTrigger::TestFailure));
    }

    #[test]
    fn detect_verification_failed_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers_with_actions(&files, &["verification_failed"]);
        assert!(triggers.contains(&SkillTrigger::TestFailure));
    }

    #[test]
    fn detect_build_failed_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers_with_actions(&files, &["build_failed"]);
        assert!(triggers.contains(&SkillTrigger::TestFailure));
    }

    #[test]
    fn detect_security_finding_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers_with_actions(&files, &["security_finding"]);
        assert!(triggers.contains(&SkillTrigger::SecurityFinding));
    }

    #[test]
    fn detect_security_blocker_trigger() {
        let files = vec!["src/main.rs".to_string()];
        let triggers = detect_triggers_with_actions(&files, &["security_blocker"]);
        assert!(triggers.contains(&SkillTrigger::SecurityFinding));
    }

    #[test]
    fn invocation_result_serde() {
        let result = SkillInvocationResult {
            skill_id: "code-change-verification".into(),
            success: true,
            body_loaded: true,
            scripts_run: vec![ScriptResult {
                path: "scripts/verify.sh".into(),
                exit_code: 0,
                stdout: "ok".into(),
                stderr: String::new(),
            }],
            references_loaded: vec!["references/spec.md".into()],
        };
        let json = serde_json::to_string(&result).unwrap();
        let parsed: SkillInvocationResult = serde_json::from_str(&json).unwrap();
        assert!(parsed.success);
        assert_eq!(parsed.scripts_run.len(), 1);
    }
}
