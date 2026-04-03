use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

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

fn contract_sections_for_consistency(content: &str) -> String {
    let mut sections = Vec::new();
    for name in ["Shared Types", "API Contracts", "Data Design"] {
        if let Some(section) = crate::artifact_materializer::extract_section(content, name) {
            sections.push(section);
        }
    }
    if sections.is_empty() {
        content.to_string()
    } else {
        sections.join("\n\n")
    }
}

fn extract_property_signatures(content: &str) -> HashMap<String, HashSet<String>> {
    let property_re =
        Regex::new(r#"^\s*(?:[-*+]\s*)?(?:`)?([A-Za-z_][A-Za-z0-9_]*)`?(\?)?\s*:\s*([^,\n;]+)"#)
            .expect("valid property regex");
    let ignored_names = [
        "entity",
        "validation",
        "behavior",
        "requirement",
        "requirements",
        "usage",
        "invariant",
        "evidence",
    ];

    let mut result: HashMap<String, HashSet<String>> = HashMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("export interface") {
            continue;
        }
        let Some(captures) = property_re.captures(trimmed) else {
            continue;
        };
        let Some(name_match) = captures.get(1) else {
            continue;
        };
        let name = name_match.as_str().to_lowercase();
        if ignored_names.contains(&name.as_str()) {
            continue;
        }
        let optional = captures.get(2).is_some();
        let Some(type_match) = captures.get(3) else {
            continue;
        };
        let mut type_text = type_match
            .as_str()
            .trim()
            .trim_end_matches(',')
            .trim_end_matches(';')
            .trim()
            .trim_matches('`')
            .trim()
            .to_lowercase();
        for separator in [" — ", " - "] {
            if let Some((head, _)) = type_text.split_once(separator) {
                type_text = head.trim().to_string();
                break;
            }
        }
        if type_text.ends_with(')') && !type_text.contains('(') {
            type_text.pop();
        }
        type_text = type_text
            .replace(" | ", "|")
            .replace(" & ", "&")
            .replace(", ", ",");
        if type_text.is_empty() {
            continue;
        }
        let signature = format!(
            "{}:{}",
            if optional { "optional" } else { "required" },
            type_text
        );
        result.entry(name).or_default().insert(signature);
    }
    result
}

fn split_signature(signature: &str) -> Option<(&str, &str)> {
    signature.split_once(':')
}

fn is_simple_alias_type(type_text: &str) -> bool {
    !matches!(
        type_text,
        "string"
            | "number"
            | "boolean"
            | "null"
            | "undefined"
            | "unknown"
            | "any"
            | "never"
            | "object"
    ) && Regex::new(r"^[a-z_][a-z0-9_]*$")
        .expect("valid alias regex")
        .is_match(type_text)
}

fn signatures_conflict(
    spec_signatures: &HashSet<String>,
    arch_signatures: &HashSet<String>,
) -> bool {
    if spec_signatures == arch_signatures {
        return false;
    }

    for spec in spec_signatures {
        for arch in arch_signatures {
            let Some((spec_presence, spec_type)) = split_signature(spec) else {
                continue;
            };
            let Some((arch_presence, arch_type)) = split_signature(arch) else {
                continue;
            };

            if spec_presence != arch_presence {
                return true;
            }

            if spec_type == arch_type {
                return false;
            }

            if is_simple_alias_type(spec_type) || is_simple_alias_type(arch_type) {
                return false;
            }
        }
    }

    true
}

pub fn check_planning_contract_consistency(
    spec_content: &str,
    architecture_content: &str,
) -> Result<(), String> {
    let spec_props = extract_property_signatures(&contract_sections_for_consistency(spec_content));
    let arch_props =
        extract_property_signatures(&contract_sections_for_consistency(architecture_content));

    let mut conflicts = Vec::new();
    for (prop, spec_signatures) in &spec_props {
        let Some(arch_signatures) = arch_props.get(prop) else {
            continue;
        };
        if signatures_conflict(spec_signatures, arch_signatures) {
            conflicts.push(format!(
                "property `{}` differs between spec ({}) and architecture ({})",
                prop,
                spec_signatures
                    .iter()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(", "),
                arch_signatures
                    .iter()
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
    }

    if conflicts.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "Planning contract drift detected: {}",
            conflicts.into_iter().take(6).collect::<Vec<_>>().join("; ")
        ))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct PlanningContractManifest {
    #[serde(default = "default_manifest_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub entities: Vec<ManifestEntity>,
    #[serde(default)]
    pub functions: Vec<ManifestFunction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestEntity {
    pub name: String,
    #[serde(default)]
    pub fields: Vec<ManifestField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestField {
    pub name: String,
    #[serde(default)]
    pub required: bool,
    #[serde(rename = "type")]
    pub type_ref: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestFunction {
    pub name: String,
    #[serde(default)]
    pub params: Vec<ManifestParam>,
    #[serde(default)]
    pub return_type: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestParam {
    pub name: String,
    #[serde(default)]
    pub required: bool,
    #[serde(rename = "type")]
    pub type_ref: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ManifestComparison {
    pub hard_errors: Vec<String>,
    pub warnings: Vec<String>,
}

fn default_manifest_schema_version() -> u32 {
    1
}

fn normalize_manifest_name(value: &str) -> String {
    value.trim().to_lowercase()
}

fn normalize_manifest_type(value: &str) -> String {
    normalize_hyphens(value)
        .trim()
        .trim_matches('`')
        .split_once(" — ")
        .map(|(head, _)| head)
        .or_else(|| value.split_once(" - ").map(|(head, _)| head))
        .unwrap_or(value)
        .trim()
        .to_lowercase()
        .replace(" | ", "|")
        .replace(" & ", "&")
        .replace(", ", ",")
}

pub fn compare_planning_contract_manifests(
    spec: &PlanningContractManifest,
    architecture: &PlanningContractManifest,
) -> ManifestComparison {
    let mut comparison = ManifestComparison::default();

    let arch_entities: HashMap<String, &ManifestEntity> = architecture
        .entities
        .iter()
        .map(|entity| (normalize_manifest_name(&entity.name), entity))
        .collect();
    for spec_entity in &spec.entities {
        let entity_name = normalize_manifest_name(&spec_entity.name);
        let Some(arch_entity) = arch_entities.get(&entity_name) else {
            comparison.hard_errors.push(format!(
                "shared entity `{}` is missing from architecture manifest",
                spec_entity.name
            ));
            continue;
        };
        let arch_fields: HashMap<String, &ManifestField> = arch_entity
            .fields
            .iter()
            .map(|field| (normalize_manifest_name(&field.name), field))
            .collect();
        for spec_field in &spec_entity.fields {
            let field_name = normalize_manifest_name(&spec_field.name);
            let Some(arch_field) = arch_fields.get(&field_name) else {
                comparison.hard_errors.push(format!(
                    "shared field `{}.{}` is missing from architecture manifest",
                    spec_entity.name, spec_field.name
                ));
                continue;
            };
            if spec_field.required != arch_field.required {
                comparison.hard_errors.push(format!(
                    "shared field `{}.{}` changed requiredness between spec and architecture",
                    spec_entity.name, spec_field.name
                ));
            }
            let spec_type = normalize_manifest_type(&spec_field.type_ref);
            let arch_type = normalize_manifest_type(&arch_field.type_ref);
            if !spec_type.is_empty() && !arch_type.is_empty() && spec_type != arch_type {
                comparison.warnings.push(format!(
                    "shared field `{}.{}` uses different type text in architecture (`{}`) than spec (`{}`)",
                    spec_entity.name, spec_field.name, arch_field.type_ref, spec_field.type_ref
                ));
            }
        }
    }

    let arch_functions: HashMap<String, &ManifestFunction> = architecture
        .functions
        .iter()
        .map(|func| (normalize_manifest_name(&func.name), func))
        .collect();
    for spec_function in &spec.functions {
        let function_name = normalize_manifest_name(&spec_function.name);
        let Some(arch_function) = arch_functions.get(&function_name) else {
            comparison.hard_errors.push(format!(
                "shared function `{}` is missing from architecture manifest",
                spec_function.name
            ));
            continue;
        };
        let arch_params: HashMap<String, &ManifestParam> = arch_function
            .params
            .iter()
            .map(|param| (normalize_manifest_name(&param.name), param))
            .collect();
        for spec_param in &spec_function.params {
            let param_name = normalize_manifest_name(&spec_param.name);
            let Some(arch_param) = arch_params.get(&param_name) else {
                comparison.hard_errors.push(format!(
                    "shared function `{}` is missing parameter `{}` in architecture manifest",
                    spec_function.name, spec_param.name
                ));
                continue;
            };
            if spec_param.required != arch_param.required {
                comparison.hard_errors.push(format!(
                    "shared function `{}.{}` changed requiredness between spec and architecture",
                    spec_function.name, spec_param.name
                ));
            }
            let spec_type = normalize_manifest_type(&spec_param.type_ref);
            let arch_type = normalize_manifest_type(&arch_param.type_ref);
            if !spec_type.is_empty() && !arch_type.is_empty() && spec_type != arch_type {
                comparison.warnings.push(format!(
                    "shared function `{}.{}` uses different type text in architecture (`{}`) than spec (`{}`)",
                    spec_function.name, spec_param.name, arch_param.type_ref, spec_param.type_ref
                ));
            }
        }
        if let (Some(spec_return), Some(arch_return)) =
            (&spec_function.return_type, &arch_function.return_type)
        {
            let spec_return = normalize_manifest_type(spec_return);
            let arch_return = normalize_manifest_type(arch_return);
            if !spec_return.is_empty() && !arch_return.is_empty() && spec_return != arch_return {
                comparison.warnings.push(format!(
                    "shared function `{}` uses different return type text in architecture (`{}`) than spec (`{}`)",
                    spec_function.name,
                    arch_function.return_type.clone().unwrap_or_default(),
                    spec_function.return_type.clone().unwrap_or_default()
                ));
            }
        }
    }

    comparison
}

pub fn reconcile_architecture_manifest(
    spec: &PlanningContractManifest,
    architecture: &PlanningContractManifest,
) -> PlanningContractManifest {
    let mut reconciled = architecture.clone();

    let mut entity_index: HashMap<String, usize> = reconciled
        .entities
        .iter()
        .enumerate()
        .map(|(idx, entity)| (normalize_manifest_name(&entity.name), idx))
        .collect();

    for spec_entity in &spec.entities {
        let entity_name = normalize_manifest_name(&spec_entity.name);
        let entity_idx = if let Some(idx) = entity_index.get(&entity_name).copied() {
            idx
        } else {
            reconciled.entities.push(spec_entity.clone());
            let idx = reconciled.entities.len() - 1;
            entity_index.insert(entity_name.clone(), idx);
            idx
        };

        let arch_entity = &mut reconciled.entities[entity_idx];
        let mut field_index: HashMap<String, usize> = arch_entity
            .fields
            .iter()
            .enumerate()
            .map(|(idx, field)| (normalize_manifest_name(&field.name), idx))
            .collect();

        for spec_field in &spec_entity.fields {
            let field_name = normalize_manifest_name(&spec_field.name);
            if let Some(idx) = field_index.get(&field_name).copied() {
                arch_entity.fields[idx].required = spec_field.required;
                if arch_entity.fields[idx].type_ref.trim().is_empty() {
                    arch_entity.fields[idx].type_ref = spec_field.type_ref.clone();
                }
            } else {
                arch_entity.fields.push(spec_field.clone());
                field_index.insert(field_name, arch_entity.fields.len() - 1);
            }
        }
    }

    let mut function_index: HashMap<String, usize> = reconciled
        .functions
        .iter()
        .enumerate()
        .map(|(idx, func)| (normalize_manifest_name(&func.name), idx))
        .collect();

    for spec_function in &spec.functions {
        let function_name = normalize_manifest_name(&spec_function.name);
        let function_idx = if let Some(idx) = function_index.get(&function_name).copied() {
            idx
        } else {
            reconciled.functions.push(spec_function.clone());
            let idx = reconciled.functions.len() - 1;
            function_index.insert(function_name.clone(), idx);
            idx
        };

        let arch_function = &mut reconciled.functions[function_idx];
        if arch_function.return_type.is_none() {
            arch_function.return_type = spec_function.return_type.clone();
        }
        let mut param_index: HashMap<String, usize> = arch_function
            .params
            .iter()
            .enumerate()
            .map(|(idx, param)| (normalize_manifest_name(&param.name), idx))
            .collect();

        for spec_param in &spec_function.params {
            let param_name = normalize_manifest_name(&spec_param.name);
            if let Some(idx) = param_index.get(&param_name).copied() {
                arch_function.params[idx].required = spec_param.required;
                if arch_function.params[idx].type_ref.trim().is_empty() {
                    arch_function.params[idx].type_ref = spec_param.type_ref.clone();
                }
            } else {
                arch_function.params.push(spec_param.clone());
                param_index.insert(param_name, arch_function.params.len() - 1);
            }
        }
    }

    reconciled
}

/// A single sub-task parsed from a planner agent output.
#[derive(Debug, Clone, PartialEq)]
pub struct SubTaskDef {
    pub description: String,
    pub agent_hint: Option<String>,
    pub files: Vec<String>,
    pub contracts: Vec<String>,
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
            contracts: Vec::new(),
            depends_on: Vec::new(),
        }];
    }

    let mut tasks: Vec<SubTaskDef> = Vec::new();
    let mut current: Option<SubTaskDef> = None;
    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Section {
        Files,
        Contracts,
        Dependencies,
    }
    let mut current_section: Option<Section> = None;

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
                    contracts: Vec::new(),
                    depends_on: Vec::new(),
                });
                current_section = None;
                continue;
            }
        }

        if let Some(ref mut task) = current {
            let trimmed_line = line.trim();
            if let Some(rest) = trimmed_line.strip_prefix("Agent:") {
                task.agent_hint = Some(rest.trim().to_lowercase());
                current_section = None;
            } else if let Some(rest) = trimmed_line.strip_prefix("Files:") {
                task.files = rest
                    .split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                current_section = Some(Section::Files);
            } else if let Some(rest) = trimmed_line.strip_prefix("Contracts:") {
                let value = rest.trim();
                if !value.is_empty() {
                    task.contracts.push(value.to_string());
                }
                current_section = Some(Section::Contracts);
            } else if let Some(rest) = trimmed_line.strip_prefix("Dependencies:") {
                let trimmed = rest.trim().to_lowercase();
                if trimmed != "none" && !trimmed.is_empty() {
                    task.depends_on = trimmed
                        .split(',')
                        .filter_map(|s| s.trim().parse::<usize>().ok())
                        .collect();
                }
                current_section = Some(Section::Dependencies);
            } else if let Some(rest) = trimmed_line.strip_prefix("- ") {
                match current_section {
                    Some(Section::Contracts) => task.contracts.push(rest.trim().to_string()),
                    Some(Section::Files) => {
                        let value = rest.trim();
                        if !value.is_empty() {
                            task.files.push(value.to_string());
                        }
                    }
                    Some(Section::Dependencies) => {
                        if let Ok(dep) = rest.trim().parse::<usize>() {
                            task.depends_on.push(dep);
                        }
                    }
                    None => {}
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
        assert!(tasks[0].contracts.is_empty());
        assert!(tasks[0].depends_on.is_empty());

        assert_eq!(tasks[1].description, "Implement REST endpoints");
        assert_eq!(tasks[1].agent_hint, Some("@backend".to_string()));
        assert_eq!(tasks[1].files, vec!["src/routes.rs", "src/handlers.rs"]);
        assert!(tasks[1].contracts.is_empty());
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
        assert!(tasks[0].contracts.is_empty());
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
        assert!(tasks[0].contracts.is_empty());

        assert_eq!(tasks[1].description, "Write integration tests");
        assert_eq!(tasks[1].agent_hint, Some("@tester".to_string()));
    }

    #[test]
    fn parse_sub_tasks_extracts_contracts_lines() {
        let input = "\
### 1. Shared contracts
Agent: @backend
Files: src/shared/types.ts
Contracts:
- Implement `RunStartConfig` from ## Shared Types
- Keep `ActionState` aligned with ## API Contracts
Dependencies: none
";
        let tasks = parse_sub_tasks(input);
        assert_eq!(tasks.len(), 1);
        assert_eq!(
            tasks[0].contracts,
            vec![
                "Implement `RunStartConfig` from ## Shared Types",
                "Keep `ActionState` aligned with ## API Contracts"
            ]
        );
    }

    #[test]
    fn planning_contract_consistency_detects_optional_vs_required_drift() {
        let spec = r#"
## Shared Types
- Entity: AIAction
  - moveX: -1 | 0 | 1
  - jump: boolean
  - attack: boolean
  - special?: boolean
"#;
        let architecture = r#"
## Shared Types
```ts
export interface ActionState {
  moveX: -1 | 0 | 1;
  jump: boolean;
  attack: boolean;
  special: boolean;
}
```
"#;

        let err = check_planning_contract_consistency(spec, architecture).unwrap_err();
        assert!(err.contains("special"));
        assert!(err.contains("optional:boolean"));
        assert!(err.contains("required:boolean"));
    }

    #[test]
    fn planning_contract_consistency_allows_matching_signatures() {
        let spec = r#"
## Shared Types
- Entity: ActionState
  - moveX: -1 | 0 | 1
  - jump: boolean
  - attack: boolean
  - special: boolean
"#;
        let architecture = r#"
## Shared Types
```ts
export interface ActionState {
  moveX: -1 | 0 | 1;
  jump: boolean;
  attack: boolean;
  special: boolean;
}
```
"#;

        assert!(check_planning_contract_consistency(spec, architecture).is_ok());
    }

    #[test]
    fn planning_contract_consistency_ignores_markdown_backticks_and_spacing_noise() {
        let spec = r#"
## Shared Types
- `maxHealth: number`
- `connectionType: 'door' | 'corridor' | 'vertical-shaft'`
"#;
        let architecture = r#"
## Shared Types
```ts
export interface RuntimeRoom {
  maxHealth: number;
  connectionType: 'door'|'corridor'|'vertical-shaft';
}
```
"#;

        assert!(check_planning_contract_consistency(spec, architecture).is_ok());
    }

    #[test]
    fn planning_contract_consistency_ignores_inline_spec_descriptions() {
        let spec = r#"
## Shared Types
- width: number — dungeon grid width in tiles or cells
- height: number - dungeon grid height in tiles or cells
"#;
        let architecture = r#"
## Shared Types
```ts
export interface DungeonLayout {
  width: number;
  height: number;
}
```
"#;

        assert!(check_planning_contract_consistency(spec, architecture).is_ok());
    }

    #[test]
    fn planning_contract_consistency_allows_named_aliases_for_concrete_spec_types() {
        let spec = r#"
## Shared Types
- objectiveMode: 'exit' | 'boss' | 'collect-and-exit'
"#;
        let architecture = r#"
## Shared Types
```ts
type ObjectiveMode = 'exit' | 'boss' | 'collect-and-exit';

export interface RunConfig {
  objectiveMode: ObjectiveMode;
}
```
"#;

        assert!(check_planning_contract_consistency(spec, architecture).is_ok());
    }

    #[test]
    fn planning_manifest_comparison_blocks_missing_fields_and_optionality_drift() {
        let spec = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "PlayerState".into(),
                fields: vec![
                    ManifestField {
                        name: "health".into(),
                        required: true,
                        type_ref: "number".into(),
                    },
                    ManifestField {
                        name: "lives".into(),
                        required: false,
                        type_ref: "number".into(),
                    },
                ],
            }],
            ..PlanningContractManifest::default()
        };
        let architecture = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "PlayerState".into(),
                fields: vec![ManifestField {
                    name: "lives".into(),
                    required: true,
                    type_ref: "number".into(),
                }],
            }],
            ..PlanningContractManifest::default()
        };

        let comparison = compare_planning_contract_manifests(&spec, &architecture);
        assert!(comparison
            .hard_errors
            .iter()
            .any(|error| error.contains("PlayerState.health")));
        assert!(comparison
            .hard_errors
            .iter()
            .any(|error| error.contains("PlayerState.lives")));
    }

    #[test]
    fn planning_manifest_comparison_treats_type_text_drift_as_warning_only() {
        let spec = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "DungeonFloorState".into(),
                fields: vec![ManifestField {
                    name: "tiles".into(),
                    required: true,
                    type_ref: "number[][]".into(),
                }],
            }],
            ..PlanningContractManifest::default()
        };
        let architecture = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "DungeonFloorState".into(),
                fields: vec![ManifestField {
                    name: "tiles".into(),
                    required: true,
                    type_ref: "TileCell[]".into(),
                }],
            }],
            ..PlanningContractManifest::default()
        };

        let comparison = compare_planning_contract_manifests(&spec, &architecture);
        assert!(comparison.hard_errors.is_empty());
        assert_eq!(comparison.warnings.len(), 1);
        assert!(comparison.warnings[0].contains("DungeonFloorState.tiles"));
    }

    #[test]
    fn reconcile_architecture_manifest_restores_missing_and_required_fields() {
        let spec = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "GameSessionState".into(),
                fields: vec![
                    ManifestField {
                        name: "activePiece".into(),
                        required: true,
                        type_ref: "ActivePieceState".into(),
                    },
                    ManifestField {
                        name: "lossReason".into(),
                        required: false,
                        type_ref: "string".into(),
                    },
                ],
            }],
            functions: vec![ManifestFunction {
                name: "moveActivePiece".into(),
                params: vec![ManifestParam {
                    name: "direction".into(),
                    required: true,
                    type_ref: "'left'|'right'".into(),
                }],
                return_type: Some("GameSessionState".into()),
            }],
            ..PlanningContractManifest::default()
        };
        let architecture = PlanningContractManifest {
            entities: vec![ManifestEntity {
                name: "GameSessionState".into(),
                fields: vec![ManifestField {
                    name: "activePiece".into(),
                    required: false,
                    type_ref: "ActivePieceState".into(),
                }],
            }],
            functions: vec![ManifestFunction {
                name: "moveActivePiece".into(),
                params: vec![],
                return_type: None,
            }],
            ..PlanningContractManifest::default()
        };

        let reconciled = reconcile_architecture_manifest(&spec, &architecture);
        let comparison = compare_planning_contract_manifests(&spec, &reconciled);

        assert!(comparison.hard_errors.is_empty());
        assert!(reconciled.entities[0]
            .fields
            .iter()
            .any(|f| f.name == "lossReason"));
        assert!(reconciled.entities[0]
            .fields
            .iter()
            .any(|f| f.name == "activePiece" && f.required));
        assert!(reconciled.functions[0]
            .params
            .iter()
            .any(|p| p.name == "direction" && p.required));
    }
}
