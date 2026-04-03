// submit_deliverable.rs — Termination tool for planning agents.
// When called, the AgentRunner captures the content and stops the loop.

use async_trait::async_trait;

use super::Tool;

/// A termination tool for planning agents. When called, it signals that the
/// agent has finished producing its deliverable (spec, architecture, or plan).
///
/// This follows the AutoGen `FunctionCallTermination` pattern — instead of
/// relying on the agent to produce a final text-only turn, the agent explicitly
/// calls this tool with the full deliverable content. The AgentRunner detects
/// the tool call and terminates the loop, returning the tool's output as the
/// final summary.
pub struct SubmitDeliverableTool;

impl SubmitDeliverableTool {
    pub fn new() -> Self {
        Self
    }
}

impl Default for SubmitDeliverableTool {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl Tool for SubmitDeliverableTool {
    fn name(&self) -> &str {
        "submit_deliverable"
    }

    fn description(&self) -> &str {
        "Submit your completed deliverable (spec, architecture, or plan). Call this tool when you have finished producing your output. Pass the FULL content of your deliverable."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "content": {
                    "type": "string",
                    "description": "The full content of your deliverable (spec, architecture document, or task plan)."
                },
                "planning_manifest": {
                    "type": "object",
                    "description": "Optional structured manifest for planning agents. Use for spec/architecture handoffs so the conductor can compare shared contracts deterministically.",
                    "properties": {
                        "schema_version": { "type": "integer" },
                        "entities": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "name": { "type": "string" },
                                    "fields": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "name": { "type": "string" },
                                                "required": { "type": "boolean" },
                                                "type": { "type": "string" }
                                            },
                                            "required": ["name", "required", "type"]
                                        }
                                    }
                                },
                                "required": ["name", "fields"]
                            }
                        },
                        "functions": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "name": { "type": "string" },
                                    "params": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "name": { "type": "string" },
                                                "required": { "type": "boolean" },
                                                "type": { "type": "string" }
                                            },
                                            "required": ["name", "required", "type"]
                                        }
                                    },
                                    "return_type": { "type": "string" }
                                },
                                "required": ["name"]
                            }
                        }
                    }
                }
            },
            "required": ["content"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let content = params["content"]
            .as_str()
            .ok_or_else(|| "missing 'content' field".to_string())?;

        if content.trim().is_empty() {
            return Err("content must not be empty".to_string());
        }

        // Return the content directly so AgentRunner captures it as last_text.
        Ok(content.to_string())
    }
}

/// The well-known name of the submit_deliverable tool, used by the runner to detect
/// termination signals.
pub const SUBMIT_DELIVERABLE_TOOL_NAME: &str = "submit_deliverable";

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn submit_content_returns_it() {
        let tool = SubmitDeliverableTool::new();
        let result = tool
            .execute(serde_json::json!({
                "content": "## Acceptance Criteria\n1. MUST: The system must do X"
            }))
            .await;
        assert!(result.is_ok());
        assert_eq!(
            result.unwrap(),
            "## Acceptance Criteria\n1. MUST: The system must do X"
        );
    }

    #[tokio::test]
    async fn empty_content_errors() {
        let tool = SubmitDeliverableTool::new();
        let result = tool
            .execute(serde_json::json!({
                "content": "   "
            }))
            .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("must not be empty"));
    }

    #[tokio::test]
    async fn missing_content_errors() {
        let tool = SubmitDeliverableTool::new();
        let result = tool.execute(serde_json::json!({})).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("missing 'content'"));
    }

    #[tokio::test]
    async fn schema_is_valid_json() {
        let tool = SubmitDeliverableTool::new();
        let schema = tool.parameters_schema();
        assert_eq!(schema["type"], "object");
        assert!(schema["properties"]["content"].is_object());
        let required = schema["required"].as_array().unwrap();
        assert_eq!(required.len(), 1);
        assert_eq!(required[0], "content");
    }
}
