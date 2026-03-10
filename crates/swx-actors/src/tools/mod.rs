use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use swx_llm::provider::{ToolDefinition, ToolResult};

pub mod sandbox;
pub mod read_file;
pub mod write_file;
pub mod edit_file;
pub mod list_files;
pub mod search;
pub mod command;
pub mod git;
pub mod runner;

/// Trait for all agent tools. Tools return Ok(content) on success or Err(message) on failure.
#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    fn parameters_schema(&self) -> serde_json::Value;
    async fn execute(&self, params: serde_json::Value) -> Result<String, String>;
}

/// Registry of available tools.
pub struct ToolRegistry {
    tools: HashMap<String, Arc<dyn Tool>>,
}

impl ToolRegistry {
    pub fn new() -> Self {
        Self { tools: HashMap::new() }
    }

    pub fn register(&mut self, tool: Arc<dyn Tool>) {
        self.tools.insert(tool.name().to_string(), tool);
    }

    pub fn definitions(&self) -> Vec<ToolDefinition> {
        self.tools.values().map(|t| ToolDefinition {
            name: t.name().to_string(),
            description: t.description().to_string(),
            input_schema: t.parameters_schema(),
        }).collect()
    }

    pub async fn execute(&self, name: &str, call_id: &str, params: serde_json::Value) -> ToolResult {
        match self.tools.get(name) {
            Some(tool) => {
                match tool.execute(params).await {
                    Ok(content) => ToolResult {
                        tool_use_id: call_id.to_string(),
                        content,
                        is_error: false,
                    },
                    Err(error) => ToolResult {
                        tool_use_id: call_id.to_string(),
                        content: error,
                        is_error: true,
                    },
                }
            }
            None => ToolResult {
                tool_use_id: call_id.to_string(),
                content: format!("unknown tool: {}", name),
                is_error: true,
            },
        }
    }

    pub fn get(&self, name: &str) -> Option<Arc<dyn Tool>> {
        self.tools.get(name).cloned()
    }
}

/// Result of an AgentRunner execution.
pub struct AgentRunResult {
    pub summary: String,
    pub artifacts: Vec<swx_core::artifact::Artifact>,
    pub iterations: u32,
    pub total_input_tokens: u64,
    pub total_output_tokens: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EchoTool;

    #[async_trait]
    impl Tool for EchoTool {
        fn name(&self) -> &str { "echo" }
        fn description(&self) -> &str { "Echoes input back" }
        fn parameters_schema(&self) -> serde_json::Value {
            serde_json::json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string" }
                },
                "required": ["text"]
            })
        }
        async fn execute(&self, params: serde_json::Value) -> Result<String, String> {
            let text = params["text"].as_str().unwrap_or("").to_string();
            Ok(text)
        }
    }

    #[tokio::test]
    async fn registry_register_and_dispatch() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));
        let result = registry.execute("echo", "call_1", serde_json::json!({"text": "hello"})).await;
        assert_eq!(result.tool_use_id, "call_1");
        assert!(!result.is_error);
        assert_eq!(result.content, "hello");
    }

    #[tokio::test]
    async fn registry_unknown_tool_returns_error() {
        let registry = ToolRegistry::new();
        let result = registry.execute("nonexistent", "call_1", serde_json::json!({})).await;
        assert!(result.is_error);
        assert!(result.content.contains("unknown tool"));
    }

    #[test]
    fn registry_definitions_output() {
        let mut registry = ToolRegistry::new();
        registry.register(Arc::new(EchoTool));
        let defs = registry.definitions();
        assert_eq!(defs.len(), 1);
        assert_eq!(defs[0].name, "echo");
        assert_eq!(defs[0].description, "Echoes input back");
    }
}
