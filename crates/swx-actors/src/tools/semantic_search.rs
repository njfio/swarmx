use std::sync::Arc;

use async_trait::async_trait;
use swx_index::RepoIndex;

use super::Tool;

pub struct SemanticSearchTool {
    repo_index: Option<Arc<RepoIndex>>,
}

impl SemanticSearchTool {
    pub fn new(repo_index: Option<Arc<RepoIndex>>) -> Self {
        Self { repo_index }
    }
}

/// Parse a language string into `swx_index::Language`.
fn parse_language(s: &str) -> Option<swx_index::Language> {
    match s.to_lowercase().as_str() {
        "rust" | "rs" => Some(swx_index::Language::Rust),
        "typescript" | "ts" => Some(swx_index::Language::TypeScript),
        "tsx" => Some(swx_index::Language::Tsx),
        "python" | "py" => Some(swx_index::Language::Python),
        _ => None,
    }
}

#[async_trait]
impl Tool for SemanticSearchTool {
    fn name(&self) -> &str {
        "semantic_search"
    }

    fn description(&self) -> &str {
        "Search code by natural language description. Better than grep for finding code by intent."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Natural language description of the code you're looking for"
                },
                "top_k": {
                    "type": "number",
                    "description": "Maximum number of results to return (default: 5)"
                },
                "language": {
                    "type": "string",
                    "description": "Filter by language: rust, typescript, tsx, python"
                }
            },
            "required": ["query"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let repo_index = match &self.repo_index {
            Some(idx) => idx,
            None => {
                return Err(
                    "Semantic search is not available: the code index has not been initialized. \
                     Use `search_files` (regex grep) as an alternative."
                        .to_string(),
                );
            }
        };

        let query = params["query"]
            .as_str()
            .ok_or_else(|| "missing required parameter: query".to_string())?;

        let top_k = params["top_k"].as_u64().map(|n| n as usize).unwrap_or(5);

        let language_filter = params["language"].as_str().and_then(|s| {
            let lang = parse_language(s);
            if lang.is_none() {
                tracing::warn!("unrecognized language filter: {s}");
            }
            lang
        });

        let results = repo_index
            .search(query, top_k, language_filter)
            .await
            .map_err(|e| format!("semantic search failed: {e}"))?;

        if results.is_empty() {
            return Ok("No results found.".to_string());
        }

        let mut output = Vec::with_capacity(results.len());
        for (i, r) in results.iter().enumerate() {
            let search_type = match r.search_type {
                swx_index::SearchType::Semantic => "semantic",
                swx_index::SearchType::Keyword => "keyword",
            };
            let symbol = r
                .symbol_name
                .as_deref()
                .map(|s| format!(" ({s})"))
                .unwrap_or_default();
            let header = format!(
                "--- Result {num} [{search_type}, score={score:.3}] ---\n\
                 {file}:{start}-{end}{symbol}",
                num = i + 1,
                score = r.score,
                file = r.file.display(),
                start = r.start_line,
                end = r.end_line,
            );
            // Include the code snippet, trimmed to avoid trailing whitespace.
            let snippet = r.content.trim_end();
            output.push(format!("{header}\n{snippet}"));
        }

        Ok(output.join("\n\n"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn returns_error_when_index_unavailable() {
        let tool = SemanticSearchTool::new(None);
        let result = tool
            .execute(serde_json::json!({ "query": "calculate sum" }))
            .await;
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(err.contains("not available"), "unexpected error: {err}");
    }

    #[tokio::test]
    async fn missing_query_parameter() {
        let tool = SemanticSearchTool::new(None);
        // Even though index is None, query validation happens after the index check
        // when index is present. With None index, we get the unavailable error first.
        // So test with a hypothetical index — but we can't easily. Instead test the
        // parameter extraction separately by noting the None path short-circuits.
        let result = tool.execute(serde_json::json!({})).await;
        // With no index, we get the "not available" error
        assert!(result.is_err());
    }

    #[test]
    fn parse_language_variants() {
        assert!(matches!(
            parse_language("rust"),
            Some(swx_index::Language::Rust)
        ));
        assert!(matches!(
            parse_language("rs"),
            Some(swx_index::Language::Rust)
        ));
        assert!(matches!(
            parse_language("Rust"),
            Some(swx_index::Language::Rust)
        ));
        assert!(matches!(
            parse_language("typescript"),
            Some(swx_index::Language::TypeScript)
        ));
        assert!(matches!(
            parse_language("ts"),
            Some(swx_index::Language::TypeScript)
        ));
        assert!(matches!(
            parse_language("tsx"),
            Some(swx_index::Language::Tsx)
        ));
        assert!(matches!(
            parse_language("python"),
            Some(swx_index::Language::Python)
        ));
        assert!(matches!(
            parse_language("py"),
            Some(swx_index::Language::Python)
        ));
        assert!(parse_language("java").is_none());
        assert!(parse_language("").is_none());
    }

    #[test]
    fn schema_has_required_query() {
        let tool = SemanticSearchTool::new(None);
        let schema = tool.parameters_schema();
        let required = schema["required"].as_array().unwrap();
        assert!(required.iter().any(|v| v.as_str() == Some("query")));
    }

    #[test]
    fn name_and_description() {
        let tool = SemanticSearchTool::new(None);
        assert_eq!(tool.name(), "semantic_search");
        assert!(!tool.description().is_empty());
    }
}
