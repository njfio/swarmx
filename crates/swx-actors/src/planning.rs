/// Normalize Unicode hyphens/dashes to ASCII hyphen-minus for reliable comparison.
fn normalize_hyphens(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '\u{2010}' | '\u{2011}' | '\u{2012}' | '\u{2013}' | '\u{2014}' | '\u{2015}'
            | '\u{FE58}' | '\u{FE63}' | '\u{FF0D}' => '-',
            _ => c,
        })
        .collect()
}

/// Check if a line matches a section header (case-insensitive, tolerates markdown heading levels).
fn has_section(summary: &str, name: &str) -> bool {
    let lower = name.to_lowercase();
    summary.lines().any(|l| {
        let trimmed = normalize_hyphens(&l.trim().to_lowercase());
        // Match "## Name", "### Name", "# Name", or just heading text
        let stripped = trimmed.trim_start_matches('#').trim();
        stripped == lower || stripped.starts_with(&format!("{} ", lower))
    })
}

/// Check Gate 1: Spec Complete.
/// Returns Ok(()) if the spec output contains all required sections,
/// or Err(reason) describing what's missing.
pub fn check_gate1(summary: &str) -> Result<(), String> {
    let mut missing = Vec::new();

    // Check Acceptance Criteria header with at least one numbered or bulleted item
    if has_section(summary, "acceptance criteria") {
        let mut in_ac = false;
        let mut has_items = false;
        for line in summary.lines() {
            let trimmed = line.trim().to_lowercase();
            let stripped = trimmed.trim_start_matches('#').trim();
            if stripped == "acceptance criteria" || stripped.starts_with("acceptance criteria ") {
                in_ac = true;
                continue;
            }
            if in_ac {
                // Only break on same-level (##) or higher (#) headers, not sub-headers (###)
                let trimmed_line = line.trim();
                if (trimmed_line.starts_with("## ") || trimmed_line.starts_with("# "))
                    && !trimmed_line.to_lowercase().contains("acceptance criteria")
                {
                    break;
                }
                let t = line.trim();
                if !t.is_empty() {
                    // Accept numbered items (1. ...), bullet items (- ... / * ...),
                    // MUST:/SHOULD: prefixed items, or any line that looks like a list entry
                    if t.starts_with("- ") || t.starts_with("* ") || t.starts_with("+ ") {
                        has_items = true;
                        break;
                    }
                    // Numbered: "1." "2)" "1:" etc.
                    let mut chars = t.chars();
                    if let Some(first) = chars.next() {
                        if first.is_ascii_digit() {
                            if let Some(second) = chars.next() {
                                if second == '.' || second == ')' || second == ':' {
                                    has_items = true;
                                    break;
                                }
                                // Multi-digit numbers: "10. ..."
                                if second.is_ascii_digit() {
                                    if let Some(third) = chars.next() {
                                        if third == '.' || third == ')' {
                                            has_items = true;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    // MUST/SHOULD/SHALL prefixed (common spec format)
                    let upper = t.to_uppercase();
                    if upper.starts_with("MUST")
                        || upper.starts_with("SHOULD")
                        || upper.starts_with("SHALL")
                    {
                        has_items = true;
                        break;
                    }
                    // Table rows: | AC1 | criterion | ... (common format from LLMs)
                    if t.starts_with('|') && t.contains('|') && !t.contains("---") {
                        // Skip the header separator row (|---|---|)
                        let cell_count = t.matches('|').count();
                        if cell_count >= 3 {
                            // At least | col1 | col2 |
                            has_items = true;
                            break;
                        }
                    }
                }
            }
        }
        if !has_items {
            missing.push("Acceptance Criteria (missing numbered/bulleted items)");
        }
    } else {
        missing.push("Acceptance Criteria");
    }

    if !has_section(summary, "edge cases")
        && !has_section(summary, "edge case")
        && !has_section(summary, "error handling")
    {
        // Edge cases is recommended but not blocking — many valid specs fold this into acceptance criteria
        tracing::debug!("spec missing dedicated Edge Cases section (not blocking)");
    }

    if !has_section(summary, "non-functional requirements")
        && !has_section(summary, "non functional requirements")
        && !has_section(summary, "nfr")
    {
        missing.push("Non-Functional Requirements");
    }

    if !has_section(summary, "scope")
        && !has_section(summary, "out of scope")
        && !has_section(summary, "in scope")
    {
        missing.push("Scope");
    }

    if !has_section(summary, "data design")
        && !has_section(summary, "data model")
        && !has_section(summary, "data structures")
    {
        missing.push("Data Design");
    }

    if !has_section(summary, "api contracts")
        && !has_section(summary, "api contract")
        && !has_section(summary, "interfaces")
    {
        missing.push("API Contracts");
    }

    if missing.is_empty() {
        Ok(())
    } else {
        Err(format!("Missing sections: {}", missing.join(", ")))
    }
}

/// Check Gate 2: Architecture Approved.
/// Returns Ok(()) if the architecture summary contains all required sections
/// and has no unmitigated high-severity risks, or Err(reason) describing what's wrong.
pub fn check_gate2(summary: &str) -> Result<(), String> {
    let mut missing = Vec::new();

    if !has_section(summary, "approach") {
        missing.push("Approach");
    }

    if !has_section(summary, "data design") {
        missing.push("Data Design");
    }

    if !has_section(summary, "api contracts")
        && !has_section(summary, "api contract")
        && !has_section(summary, "contracts")
    {
        missing.push("API Contracts");
    }

    if !has_section(summary, "shared types") {
        missing.push("Shared Types");
    }

    if !has_section(summary, "file boundaries")
        && !has_section(summary, "file changes")
        && !has_section(summary, "files")
    {
        missing.push("File Boundaries");
    }

    if !has_section(summary, "risks") && !has_section(summary, "risk") {
        missing.push("Risks");
    }

    let mut errors = Vec::new();

    if !missing.is_empty() {
        errors.push(format!("Missing sections: {}", missing.join(", ")));
    }

    // Check for unmitigated [high] severity risks (case-insensitive)
    for line in summary.lines() {
        let lower = line.to_lowercase();
        if lower.contains("[high]") && !lower.contains("mitigation") && !lower.contains("mitigated")
        {
            errors.push(format!("Unmitigated high-severity risk: {}", line.trim()));
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

/// A single sub-task parsed from a planner agent output.
#[derive(Debug, Clone, PartialEq)]
pub struct SubTaskDef {
    pub description: String,
    pub agent_hint: Option<String>,
    pub files: Vec<String>,
    /// Sub-task numbers (1-indexed) that must complete before this one starts.
    pub depends_on: Vec<usize>,
}

/// Parse sub-tasks from a planner agent summary.
///
/// Scans for `### N.` headers (where N is a digit) to delimit sub-tasks.
/// Extracts `Agent:` and `Files:` lines; skips all other lines.
/// Fallback: if no headers found and input is non-empty, returns a single
/// `SubTaskDef` with the entire summary as `description`.
pub fn parse_sub_tasks(summary: &str) -> Vec<SubTaskDef> {
    if summary.is_empty() {
        return Vec::new();
    }

    // Check whether any `### N.` header exists (supports multi-digit numbers).
    let is_numbered_header = |after: &str| -> bool {
        let digits = after.chars().take_while(|c| c.is_ascii_digit()).count();
        digits > 0 && after.chars().nth(digits) == Some('.')
    };
    let has_headers = summary.lines().any(|l| {
        l.trim_start().starts_with("### ") && {
            let after = l.trim_start().trim_start_matches("### ");
            is_numbered_header(after)
        }
    });

    if !has_headers {
        return vec![SubTaskDef {
            description: summary.to_string(),
            agent_hint: None,
            files: Vec::new(),
            depends_on: Vec::new(),
        }];
    }

    let mut tasks: Vec<SubTaskDef> = Vec::new();
    let mut current: Option<SubTaskDef> = None;

    for line in summary.lines() {
        let trimmed = line.trim_start();
        // Detect `### N.` header
        if trimmed.starts_with("### ") {
            let after = trimmed.trim_start_matches("### ");
            let is_numbered = is_numbered_header(after);
            if is_numbered {
                // Push previous task if any
                if let Some(prev) = current.take() {
                    tasks.push(prev);
                }
                // Description is everything after "N. "
                let description = if let Some(pos) = after.find(". ") {
                    after[pos + 2..].trim().to_string()
                } else {
                    after.to_string()
                };
                current = Some(SubTaskDef {
                    description,
                    agent_hint: None,
                    files: Vec::new(),
                    depends_on: Vec::new(),
                });
                continue;
            }
        }

        if let Some(ref mut task) = current {
            let trimmed_line = line.trim();
            if let Some(rest) = trimmed_line.strip_prefix("Agent:") {
                task.agent_hint = Some(rest.trim().to_lowercase());
            } else if let Some(rest) = trimmed_line.strip_prefix("Files:") {
                task.files = rest
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
            } else if let Some(rest) = trimmed_line.strip_prefix("Dependencies:") {
                let trimmed = rest.trim().to_lowercase();
                if trimmed != "none" && !trimmed.is_empty() {
                    task.depends_on = trimmed
                        .split(',')
                        .filter_map(|s| s.trim().parse::<usize>().ok())
                        .collect();
                }
            }
        }
    }

    // Push the last in-progress task
    if let Some(last) = current {
        tasks.push(last);
    }

    tasks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate1_passes_valid_spec() {
        let spec = "\
## Scope
This covers the login feature.

## Acceptance Criteria
1. User can log in with valid credentials
2. Invalid credentials show error

## Data Design
N/A — no new data structures required.

## API Contracts
POST /api/login { email: string, password: string } → 200 { token: string }

## Edge Cases
Empty password field.

## Non-Functional Requirements
Response under 200ms.
";
        assert_eq!(check_gate1(spec), Ok(()));
    }

    #[test]
    fn gate1_fails_missing_section() {
        let spec = "\
## Scope
Covers login.

## Acceptance Criteria
1. User can log in

## Data Design
N/A

## API Contracts
N/A

## Edge Cases
Empty password.
";
        let result = check_gate1(spec);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("Non-Functional Requirements"),
            "Expected 'Non-Functional Requirements' in error: {err}"
        );
    }

    #[test]
    fn gate1_passes_bullet_items() {
        let spec = "\
## Scope
Covers login.

## Acceptance Criteria
- User can log in
- Invalid credentials show error

## Data Design
N/A

## API Contracts
N/A

## Edge Cases
Empty password.

## Non-Functional Requirements
Response under 200ms.
";
        // Bullet items are now accepted alongside numbered items
        assert_eq!(check_gate1(spec), Ok(()));
    }

    #[test]
    fn gate1_passes_case_insensitive() {
        let spec = "\
## scope
Covers login.

## acceptance criteria
1. User can log in

## data design
N/A

## api contracts
N/A

## edge cases
Empty password.

## non-functional requirements
Response under 200ms.
";
        assert_eq!(check_gate1(spec), Ok(()));
    }

    #[test]
    fn gate1_passes_unicode_hyphens() {
        let spec = "\
## Scope
Covers login.

## Acceptance Criteria
1. User can log in

## Data Design
N/A

## API Contracts
N/A

## Edge Cases
Empty password.

## Non\u{2011}Functional Requirements
Response under 200ms.
";
        assert_eq!(check_gate1(spec), Ok(()));
    }

    #[test]
    fn gate1_fails_empty_input() {
        let result = check_gate1("");
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("Acceptance Criteria"),
            "Expected 'Acceptance Criteria' in error: {err}"
        );
    }

    #[test]
    fn gate2_passes_valid_architecture() {
        let arch = "\
## Approach
Use a layered architecture with separation of concerns.

## Data Design
User { id: UUID, email: String, password_hash: String }

## API Contracts
POST /api/login → { token: string }

## File Boundaries
- src/auth.rs owns authentication logic
- src/routes.rs owns HTTP handlers

## Shared Types
AuthToken defined in src/types.rs

## Risks
- [low] Minor performance overhead from middleware
";
        assert_eq!(check_gate2(arch), Ok(()));
    }

    #[test]
    fn gate2_fails_missing_section() {
        let arch = "\
## Approach
Use a layered architecture.

## Data Design
N/A

## API Contracts
POST /api/login → { token: string }

## Shared Types
N/A
";
        let result = check_gate2(arch);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("File Boundaries"),
            "Expected 'File Boundaries' in error: {err}"
        );
        assert!(err.contains("Risks"), "Expected 'Risks' in error: {err}");
    }

    #[test]
    fn gate2_fails_unmitigated_high_risk() {
        let arch = "\
## Approach
Use a layered architecture.

## Data Design
N/A

## API Contracts
POST /api/login → { token: string }

## File Boundaries
- src/auth.rs owns authentication logic

## Shared Types
N/A

## Risks
- [high] SQL injection possible
";
        let result = check_gate2(arch);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("Unmitigated high-severity risk"),
            "Expected unmitigated high risk error: {err}"
        );
    }

    #[test]
    fn gate2_passes_mitigated_high_risk() {
        let arch = "\
## Approach
Use a layered architecture.

## Data Design
N/A

## API Contracts
POST /api/login → { token: string }

## File Boundaries
- src/auth.rs owns authentication logic

## Shared Types
N/A

## Risks
- [high] SQL injection: mitigation via parameterized queries
";
        assert_eq!(check_gate2(arch), Ok(()));
    }

    #[test]
    fn parse_well_formed_sub_tasks() {
        let input = "\
### 1. Set up database schema
Agent: @data
Files: migrations/001_init.sql, src/schema.rs
Dependencies: none

### 2. Implement REST endpoints
Agent: @backend
Files: src/routes.rs, src/handlers.rs
Dependencies: 1
";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 2);

        assert_eq!(tasks[0].description, "Set up database schema");
        assert_eq!(tasks[0].agent_hint, Some("@data".to_string()));
        assert_eq!(
            tasks[0].files,
            vec!["migrations/001_init.sql", "src/schema.rs"]
        );

        assert!(tasks[0].depends_on.is_empty());

        assert_eq!(tasks[1].description, "Implement REST endpoints");
        assert_eq!(tasks[1].agent_hint, Some("@backend".to_string()));
        assert_eq!(tasks[1].files, vec!["src/routes.rs", "src/handlers.rs"]);
        assert_eq!(tasks[1].depends_on, vec![1]);
    }

    #[test]
    fn parse_sub_tasks_multiple_dependencies() {
        let input = "\
### 1. Base types
Agent: @backend
Files: src/types.rs
Dependencies: none

### 2. Database layer
Agent: @data
Files: src/db.rs
Dependencies: 1

### 3. API endpoints
Agent: @backend
Files: src/api.rs
Dependencies: 1, 2
";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 3);
        assert!(tasks[0].depends_on.is_empty());
        assert_eq!(tasks[1].depends_on, vec![1]);
        assert_eq!(tasks[2].depends_on, vec![1, 2]);
    }

    #[test]
    fn parse_sub_tasks_fallback_no_headers() {
        let input = "Build the login feature with OAuth2 support.";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].description, input);
        assert_eq!(tasks[0].agent_hint, None);
        assert!(tasks[0].files.is_empty());
    }

    #[test]
    fn parse_sub_tasks_empty_input() {
        let tasks = parse_sub_tasks("");
        assert!(tasks.is_empty());
    }

    #[test]
    fn parse_sub_tasks_multi_digit_numbers() {
        let input = "\
### 9. Ninth task
Agent: @backend
Files: src/nine.rs

### 10. Tenth task
Agent: @frontend
Files: src/ten.rs

### 11. Eleventh task
Files: src/eleven.rs
";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 3);
        assert_eq!(tasks[0].description, "Ninth task");
        assert_eq!(tasks[1].description, "Tenth task");
        assert_eq!(tasks[1].agent_hint, Some("@frontend".to_string()));
        assert_eq!(tasks[2].description, "Eleventh task");
    }

    #[test]
    fn gate2_fails_uppercase_high_risk() {
        let arch = "\
## Approach
Use a layered architecture.

## Data Design
N/A

## API Contracts
POST /api/login → { token: string }

## File Boundaries
- src/auth.rs owns authentication logic

## Shared Types
N/A

## Risks
- [High] SQL injection possible
";
        let result = check_gate2(arch);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("Unmitigated high-severity risk"),
            "Expected unmitigated high risk error for [High]: {err}"
        );
    }

    #[test]
    fn parse_sub_tasks_missing_agent_line() {
        let input = "\
### 1. Write unit tests
Files: tests/unit.rs
Dependencies: none

### 2. Write integration tests
Agent: @tester
Files: tests/integration.rs
";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].description, "Write unit tests");
        assert_eq!(tasks[0].agent_hint, None);
        assert_eq!(tasks[0].files, vec!["tests/unit.rs"]);

        assert_eq!(tasks[1].description, "Write integration tests");
        assert_eq!(tasks[1].agent_hint, Some("@tester".to_string()));
    }
}
