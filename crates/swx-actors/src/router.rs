use std::sync::Arc;
use swx_core::agent::AgentId;
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use tokio_stream::StreamExt;
use tracing::{info, warn};

/// Routes tasks to the appropriate execution agent via LLM classification.
pub struct TaskRouter {
    gateway: Arc<LlmGateway>,
}

impl TaskRouter {
    pub fn new(gateway: Arc<LlmGateway>) -> Self {
        Self { gateway }
    }

    /// Classify a task description to determine which agent should handle it.
    pub async fn classify(
        &self,
        description: &str,
        available: &[AgentId],
    ) -> AgentId {
        let agent_list = available
            .iter()
            .filter_map(|id| agent_domain(id).map(|domain| format!("- {} -- {}", id, domain)))
            .collect::<Vec<_>>()
            .join("\n");

        let messages = vec![
            ChatMessage::new(Role::System, format!(
                "Given this task description, which agent should handle it?\nAvailable agents:\n{}\nRespond with ONLY the agent name, nothing else.",
                agent_list
            )),
            ChatMessage::new(Role::User, description.to_string()),
        ];

        let mut full_response = String::new();

        match self.gateway.chat(&AgentId::Conductor, "routing", &messages, &[]).await {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done { input_tokens, output_tokens, .. } => {
                            self.gateway.record_usage("routing", input_tokens, output_tokens).await;
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => {
                warn!(error = %e, "routing LLM call failed, falling back to Backend");
                return AgentId::Backend;
            }
        }

        // Parse: take first whitespace-delimited token, lowercase, match
        let first_token = full_response
            .split_whitespace()
            .next()
            .unwrap_or("");

        match parse_agent_name(first_token) {
            Some(id) if available.contains(&id) => {
                info!(agent = %id, "task routed");
                id
            }
            _ => {
                warn!(response = %full_response, "unrecognized agent, falling back to Backend");
                AgentId::Backend
            }
        }
    }
}

/// Map a lowercase agent name string to an AgentId.
/// Execution and specialist agents are valid routing targets.
fn parse_agent_name(s: &str) -> Option<AgentId> {
    match s.trim().to_lowercase().as_str() {
        "frontend" | "@frontend" => Some(AgentId::Frontend),
        "backend" | "@backend" => Some(AgentId::Backend),
        "api" | "@api" => Some(AgentId::Api),
        "data" | "@data" => Some(AgentId::Data),
        "infra" | "@infra" => Some(AgentId::Infra),
        "integrator" | "@integrator" => Some(AgentId::Integrator),
        "refactor" | "@refactor" => Some(AgentId::Refactor),
        "debug" | "@debug" => Some(AgentId::Debug),
        "migrate" | "@migrate" => Some(AgentId::Migrate),
        "a11y" | "@a11y" => Some(AgentId::A11y),
        "i18n" | "@i18n" => Some(AgentId::I18n),
        _ => None,
    }
}

/// Return the domain description for a routable agent (used in routing prompts).
fn agent_domain(id: &AgentId) -> Option<&'static str> {
    match id {
        AgentId::Frontend => Some("UI components, layouts, styling, CSS, React"),
        AgentId::Backend => Some("server logic, business rules, application code"),
        AgentId::Api => Some("REST/GraphQL endpoints, middleware, request validation, routing"),
        AgentId::Data => Some("database models, queries, schema design, ORM entities"),
        AgentId::Infra => Some("Dockerfiles, CI/CD pipelines, deployment configs, infrastructure-as-code, containers"),
        AgentId::Integrator => Some("third-party API integration, webhooks, OAuth, external service clients"),
        AgentId::Refactor => Some("code restructuring, extract/rename/move operations, simplifying complex code"),
        AgentId::Debug => Some("debugging failing tests, root cause analysis, error tracing, targeted bug fixes"),
        AgentId::Migrate => Some("database schema migrations, API version migrations, data format transformations"),
        AgentId::A11y => Some("accessibility audit, WCAG compliance, ARIA attributes, keyboard navigation"),
        AgentId::I18n => Some("internationalization, string extraction, translation files, locale formatting"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn available_agents() -> Vec<AgentId> {
        vec![
            AgentId::Frontend, AgentId::Backend, AgentId::Api, AgentId::Data,
            AgentId::Infra, AgentId::Integrator,
            AgentId::Refactor, AgentId::Debug, AgentId::Migrate, AgentId::A11y, AgentId::I18n,
        ]
    }

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![
            MockResponse::text(text),
        ]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn routes_to_frontend() {
        let gateway = mock_gateway_with_response("frontend");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Build a login page", &available_agents()).await;
        assert_eq!(result, AgentId::Frontend);
    }

    #[tokio::test]
    async fn routes_to_data() {
        let gateway = mock_gateway_with_response("data");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Create user table migration", &available_agents()).await;
        assert_eq!(result, AgentId::Data);
    }

    #[tokio::test]
    async fn falls_back_to_backend_on_gibberish() {
        let gateway = mock_gateway_with_response("I think maybe the quantum flux capacitor agent");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Do something", &available_agents()).await;
        assert_eq!(result, AgentId::Backend);
    }

    #[tokio::test]
    async fn handles_at_prefix() {
        let gateway = mock_gateway_with_response("@api");
        let router = TaskRouter::new(gateway);
        let result = router.classify("Add REST endpoint", &available_agents()).await;
        assert_eq!(result, AgentId::Api);
    }

    #[test]
    fn parse_agent_name_recognizes_new_agents() {
        assert_eq!(parse_agent_name("infra"), Some(AgentId::Infra));
        assert_eq!(parse_agent_name("@integrator"), Some(AgentId::Integrator));
        assert_eq!(parse_agent_name("refactor"), Some(AgentId::Refactor));
        assert_eq!(parse_agent_name("@debug"), Some(AgentId::Debug));
        assert_eq!(parse_agent_name("migrate"), Some(AgentId::Migrate));
        assert_eq!(parse_agent_name("a11y"), Some(AgentId::A11y));
        assert_eq!(parse_agent_name("@i18n"), Some(AgentId::I18n));
        assert_eq!(parse_agent_name("nonexistent"), None);
    }
}
