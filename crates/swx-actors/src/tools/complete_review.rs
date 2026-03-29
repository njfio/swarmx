use async_trait::async_trait;

use super::Tool;

/// A termination tool for assurance agents. When called, it signals that the
/// review is complete and provides a structured verdict (approved / request_changes).
///
/// This follows the AutoGen `FunctionCallTermination` pattern — instead of parsing
/// free-form text for "APPROVED" or "ISSUES" keywords, the agent explicitly calls
/// this tool with structured data.  The AgentRunner detects the tool call and
/// terminates the loop, returning the tool's output as the final summary.
pub struct CompleteReviewTool;

impl CompleteReviewTool {
    pub fn new() -> Self {
        Self
    }
}

impl Default for CompleteReviewTool {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl Tool for CompleteReviewTool {
    fn name(&self) -> &str {
        "complete_review"
    }

    fn description(&self) -> &str {
        "Signal that your review is complete. Call this tool when you have finished inspecting the code and are ready to deliver your verdict. Provide a structured verdict (approved or request_changes) along with a summary and optional findings."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "verdict": {
                    "type": "string",
                    "enum": ["approved", "request_changes"],
                    "description": "Your review verdict. Use 'approved' if the code meets requirements, or 'request_changes' if issues were found."
                },
                "summary": {
                    "type": "string",
                    "description": "A brief summary of your review findings (1-3 sentences)."
                },
                "findings": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "severity": {
                                "type": "string",
                                "enum": ["blocker", "major", "minor", "suggestion"],
                                "description": "Severity of the finding."
                            },
                            "file": {
                                "type": "string",
                                "description": "File path where the issue was found."
                            },
                            "line": {
                                "type": "integer",
                                "description": "Line number (optional)."
                            },
                            "description": {
                                "type": "string",
                                "description": "Description of the issue."
                            }
                        },
                        "required": ["severity", "description"]
                    },
                    "description": "List of specific findings. Required when verdict is 'request_changes', optional when 'approved'."
                }
            },
            "required": ["verdict", "summary"]
        })
    }

    async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
        let verdict = params["verdict"]
            .as_str()
            .ok_or_else(|| "missing 'verdict' field".to_string())?;

        if verdict != "approved" && verdict != "request_changes" {
            return Err(format!(
                "invalid verdict '{}': must be 'approved' or 'request_changes'",
                verdict
            ));
        }

        let summary = params["summary"]
            .as_str()
            .ok_or_else(|| "missing 'summary' field".to_string())?;

        let findings = params
            .get("findings")
            .and_then(|f| f.as_array())
            .cloned()
            .unwrap_or_default();

        if verdict == "request_changes" && findings.is_empty() {
            return Err("verdict is 'request_changes' but no findings provided. Include at least one finding.".to_string());
        }

        // Build a structured output that the agent code can parse deterministically.
        // Format: VERDICT:{verdict}\nSUMMARY:{summary}\nFINDINGS:{json}
        let output = serde_json::json!({
            "verdict": verdict,
            "summary": summary,
            "findings": findings,
        });

        Ok(output.to_string())
    }
}

/// The well-known name of the complete_review tool, used by the runner to detect
/// termination signals.
pub const COMPLETE_REVIEW_TOOL_NAME: &str = "complete_review";

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn approved_without_findings() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "verdict": "approved",
                "summary": "Code looks good, all criteria met."
            }))
            .await;
        assert!(result.is_ok());
        let output: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert_eq!(output["verdict"], "approved");
        assert_eq!(output["summary"], "Code looks good, all criteria met.");
        assert!(output["findings"].as_array().unwrap().is_empty());
    }

    #[tokio::test]
    async fn request_changes_with_findings() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "verdict": "request_changes",
                "summary": "Missing error handling.",
                "findings": [
                    {
                        "severity": "major",
                        "file": "src/auth.rs",
                        "line": 42,
                        "description": "No error handling for invalid tokens"
                    }
                ]
            }))
            .await;
        assert!(result.is_ok());
        let output: serde_json::Value = serde_json::from_str(&result.unwrap()).unwrap();
        assert_eq!(output["verdict"], "request_changes");
        assert_eq!(output["findings"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn request_changes_without_findings_errors() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "verdict": "request_changes",
                "summary": "Something is wrong."
            }))
            .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("no findings provided"));
    }

    #[tokio::test]
    async fn invalid_verdict_errors() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "verdict": "maybe",
                "summary": "I'm not sure."
            }))
            .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("invalid verdict"));
    }

    #[tokio::test]
    async fn missing_verdict_errors() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "summary": "Missing verdict field."
            }))
            .await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn missing_summary_errors() {
        let tool = CompleteReviewTool::new();
        let result = tool
            .execute(serde_json::json!({
                "verdict": "approved"
            }))
            .await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn schema_is_valid_json() {
        let tool = CompleteReviewTool::new();
        let schema = tool.parameters_schema();
        assert_eq!(schema["type"], "object");
        assert!(schema["properties"]["verdict"].is_object());
        assert!(schema["properties"]["summary"].is_object());
        assert!(schema["properties"]["findings"].is_object());
    }
}
