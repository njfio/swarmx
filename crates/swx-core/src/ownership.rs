use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// File ownership map loaded from `.swx/ownership.toml`.
///
/// Maps glob patterns to owning agent IDs. Used by the Sandbox to enforce
/// that agents only write files they own (PRD §12).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OwnershipMap {
    /// Ordered list of (pattern, agent_id) rules.
    /// Later rules override earlier ones for the same path.
    rules: Vec<OwnershipRule>,
    /// Default owner for files matching no pattern.
    #[serde(default = "default_fallback")]
    pub fallback_owner: String,
}

impl Default for OwnershipMap {
    fn default() -> Self {
        Self {
            rules: Vec::new(),
            fallback_owner: default_fallback(),
        }
    }
}

fn default_fallback() -> String {
    "backend".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OwnershipRule {
    pub pattern: String,
    pub owner: String,
}

/// TOML structure: `[ownership]` section maps patterns to owners.
#[derive(Debug, Deserialize)]
struct OwnershipFile {
    #[serde(default)]
    ownership: HashMap<String, String>,
    #[serde(default)]
    fallback_owner: Option<String>,
}

impl OwnershipMap {
    /// Load ownership rules from a project's `.swx/ownership.toml`.
    /// Returns None if the file doesn't exist. Errors on parse failure.
    pub fn load(project_root: &Path) -> Option<Self> {
        let config_path = project_root.join(".swx/ownership.toml");
        if !config_path.exists() {
            return None;
        }
        let content = std::fs::read_to_string(&config_path).ok()?;
        Self::from_toml(&content).ok()
    }

    /// Parse from TOML content.
    pub fn from_toml(content: &str) -> Result<Self, String> {
        let file: OwnershipFile =
            toml::from_str(content).map_err(|e| format!("failed to parse ownership.toml: {e}"))?;

        let mut rules: Vec<OwnershipRule> = file
            .ownership
            .into_iter()
            .map(|(pattern, owner)| OwnershipRule { pattern, owner })
            .collect();

        // Sort by pattern specificity: longer patterns first (more specific).
        rules.sort_by(|a, b| b.pattern.len().cmp(&a.pattern.len()));

        Ok(Self {
            rules,
            fallback_owner: file.fallback_owner.unwrap_or_else(default_fallback),
        })
    }

    /// Create an empty ownership map (no rules, everything falls back to default).
    pub fn empty() -> Self {
        Self::default()
    }

    /// Determine which agent owns a given file path.
    /// Path should be relative to the project root.
    pub fn owner_of(&self, path: &str) -> &str {
        for rule in &self.rules {
            if glob_match(&rule.pattern, path) {
                return &rule.owner;
            }
        }
        &self.fallback_owner
    }

    /// Check if a given agent can write to a path.
    pub fn can_write(&self, agent_id: &str, path: &str) -> bool {
        let owner = self.owner_of(path);
        owner == agent_id || owner == "any"
    }

    /// Check ownership and return a structured violation if blocked.
    pub fn check_write(&self, agent_id: &str, path: &str) -> Result<(), OwnershipViolation> {
        if self.can_write(agent_id, path) {
            Ok(())
        } else {
            Err(OwnershipViolation {
                path: path.to_string(),
                agent: agent_id.to_string(),
                owner: self.owner_of(path).to_string(),
            })
        }
    }

    /// Number of rules loaded.
    pub fn rule_count(&self) -> usize {
        self.rules.len()
    }
}

/// Returned when an agent tries to write a file it doesn't own.
#[derive(Debug, Clone)]
pub struct OwnershipViolation {
    pub path: String,
    pub agent: String,
    pub owner: String,
}

impl std::fmt::Display for OwnershipViolation {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "OWNERSHIP VIOLATION: {} is owned by @{}. \
             Request a handoff or sub-task for this file.",
            self.path, self.owner
        )
    }
}

/// Simple glob matcher supporting:
/// - `**` matches any number of path segments (including zero)
/// - `*` matches any characters within a single path segment
/// - `*.ext` matches files ending with .ext
/// - Literal path components
fn glob_match(pattern: &str, path: &str) -> bool {
    let pattern_parts: Vec<&str> = pattern.split('/').collect();
    let path_parts: Vec<&str> = path.split('/').collect();
    glob_match_parts(&pattern_parts, &path_parts)
}

fn glob_match_parts(pattern: &[&str], path: &[&str]) -> bool {
    if pattern.is_empty() && path.is_empty() {
        return true;
    }
    if pattern.is_empty() {
        return false;
    }

    let pat = pattern[0];

    if pat == "**" {
        // ** can match zero or more path segments
        // Try matching rest of pattern against current and all subsequent positions
        for i in 0..=path.len() {
            if glob_match_parts(&pattern[1..], &path[i..]) {
                return true;
            }
        }
        return false;
    }

    if path.is_empty() {
        return false;
    }

    // Match single segment
    if segment_match(pat, path[0]) {
        return glob_match_parts(&pattern[1..], &path[1..]);
    }

    false
}

/// Match a single path segment against a pattern segment.
/// Supports `*` as wildcard within a segment.
/// Examples: `*` matches anything, `*.tsx` matches "Foo.tsx",
/// `*.test.*` matches "helper.test.ts".
fn segment_match(pattern: &str, segment: &str) -> bool {
    if pattern == "*" {
        return true;
    }
    // Split pattern on `*` and match greedily.
    let parts: Vec<&str> = pattern.split('*').collect();
    if parts.len() == 1 {
        // No wildcard — exact match.
        return pattern == segment;
    }
    // Check prefix (before first *)
    let mut pos = 0;
    if !parts[0].is_empty() {
        if !segment.starts_with(parts[0]) {
            return false;
        }
        pos = parts[0].len();
    }
    // Check suffix (after last *)
    let last = parts[parts.len() - 1];
    let end = segment.len();
    if !last.is_empty() {
        if !segment.ends_with(last) {
            return false;
        }
        // Remaining middle parts must fit between prefix and suffix.
        let suffix_start = end - last.len();
        if suffix_start < pos {
            return false;
        }
        // Check middle parts between first and last
        for &part in &parts[1..parts.len() - 1] {
            if part.is_empty() {
                continue;
            }
            if let Some(idx) = segment[pos..suffix_start].find(part) {
                pos += idx + part.len();
            } else {
                return false;
            }
        }
        return pos <= suffix_start;
    }
    // No suffix constraint — just check middle parts
    for &part in &parts[1..] {
        if part.is_empty() {
            continue;
        }
        if let Some(idx) = segment[pos..].find(part) {
            pos += idx + part.len();
        } else {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glob_match_simple_file() {
        assert!(glob_match("package.json", "package.json"));
        assert!(!glob_match("package.json", "other.json"));
    }

    #[test]
    fn glob_match_single_star() {
        assert!(glob_match("*.tsx", "App.tsx"));
        assert!(glob_match("*.tsx", "Component.tsx"));
        assert!(!glob_match("*.tsx", "file.rs"));
    }

    #[test]
    fn glob_match_double_star() {
        assert!(glob_match("src/components/**", "src/components/Button.tsx"));
        assert!(glob_match(
            "src/components/**",
            "src/components/nested/Deep.tsx"
        ));
        assert!(!glob_match("src/components/**", "src/pages/Home.tsx"));
    }

    #[test]
    fn glob_match_double_star_with_ext() {
        assert!(glob_match("**/*.test.*", "src/utils/helper.test.ts"));
        assert!(glob_match("**/*.test.*", "helper.test.js"));
        assert!(!glob_match("**/*.test.*", "src/utils/helper.ts"));
    }

    #[test]
    fn glob_match_nested_patterns() {
        assert!(glob_match("tests/**", "tests/unit/test_auth.py"));
        assert!(glob_match("tests/**", "tests/integration/test_api.py"));
        assert!(!glob_match("tests/**", "src/test_main.py"));
    }

    #[test]
    fn glob_match_specific_dir() {
        assert!(glob_match("src/api/**", "src/api/routes.ts"));
        assert!(glob_match("src/api/**", "src/api/handlers/user.ts"));
        assert!(!glob_match("src/api/**", "src/services/api.ts"));
    }

    #[test]
    fn ownership_map_basic() {
        let toml = r#"
[ownership]
"src/components/**" = "frontend"
"src/api/**" = "backend"
"tests/**" = "tester"
"*.tsx" = "frontend"
"package.json" = "architect"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        assert_eq!(map.owner_of("src/components/Button.tsx"), "frontend");
        assert_eq!(map.owner_of("src/api/routes.ts"), "backend");
        assert_eq!(map.owner_of("tests/unit/test_auth.ts"), "tester");
        assert_eq!(map.owner_of("package.json"), "architect");
        assert_eq!(map.owner_of("App.tsx"), "frontend");
    }

    #[test]
    fn ownership_map_fallback() {
        let toml = r#"
[ownership]
"src/api/**" = "backend"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        // Unknown file falls back to "backend"
        assert_eq!(map.owner_of("README.md"), "backend");
    }

    #[test]
    fn ownership_map_custom_fallback() {
        let toml = r#"
fallback_owner = "architect"
[ownership]
"src/api/**" = "backend"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        assert_eq!(map.owner_of("README.md"), "architect");
    }

    #[test]
    fn can_write_allowed() {
        let toml = r#"
[ownership]
"src/components/**" = "frontend"
"src/api/**" = "backend"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        assert!(map.can_write("frontend", "src/components/Button.tsx"));
        assert!(map.can_write("backend", "src/api/routes.ts"));
    }

    #[test]
    fn can_write_denied() {
        let toml = r#"
[ownership]
"src/components/**" = "frontend"
"src/api/**" = "backend"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        assert!(!map.can_write("backend", "src/components/Button.tsx"));
        assert!(!map.can_write("frontend", "src/api/routes.ts"));
    }

    #[test]
    fn check_write_violation_message() {
        let toml = r#"
[ownership]
"src/components/**" = "frontend"
"#;
        let map = OwnershipMap::from_toml(toml).unwrap();
        let err = map
            .check_write("backend", "src/components/Button.tsx")
            .unwrap_err();
        assert_eq!(err.agent, "backend");
        assert_eq!(err.owner, "frontend");
        assert!(err.to_string().contains("OWNERSHIP VIOLATION"));
        assert!(err.to_string().contains("@frontend"));
    }

    #[test]
    fn empty_map_allows_all_via_fallback() {
        let map = OwnershipMap::empty();
        // Everything falls back to "backend"
        assert!(map.can_write("backend", "any/file.rs"));
        assert!(!map.can_write("frontend", "any/file.rs"));
    }

    #[test]
    fn load_from_filesystem() {
        let dir = tempfile::tempdir().unwrap();
        let swx_dir = dir.path().join(".swx");
        std::fs::create_dir_all(&swx_dir).unwrap();
        std::fs::write(
            swx_dir.join("ownership.toml"),
            "[ownership]\n\"src/**\" = \"backend\"\n",
        )
        .unwrap();

        let map = OwnershipMap::load(dir.path()).unwrap();
        assert_eq!(map.owner_of("src/main.rs"), "backend");
    }

    #[test]
    fn load_missing_returns_none() {
        let dir = tempfile::tempdir().unwrap();
        assert!(OwnershipMap::load(dir.path()).is_none());
    }
}
