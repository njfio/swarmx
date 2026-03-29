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
        task_id: &str,
    ) -> AgentId {
        let agent_list = available
            .iter()
            .filter_map(|id| {
                if let Some(domain) = agent_domain(id) {
                    Some(format!("- {} -- {}", id, domain))
                } else if let AgentId::Custom(name) = id {
                    // Custom agents: use the name as the description hint
                    Some(format!("- @custom:{} -- custom agent: {}", name, name))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>()
            .join("\n");

        let messages = vec![
            ChatMessage::new(Role::System, format!(
                "You are a task router. Pick the ONE best agent from the list below.\n\
                 ONLY these agents exist — do NOT invent new ones:\n{}\n\n\
                 Reply with ONLY the agent name (e.g. \"backend\"). No explanation, no @, no other text.",
                agent_list
            )),
            ChatMessage::new(Role::User, description.to_string()),
        ];

        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&AgentId::Conductor).await;

        match self
            .gateway
            .chat(&AgentId::Conductor, task_id, &messages, &[])
            .await
        {
            Ok(stream) => {
                tokio::pin!(stream);
                while let Some(event) = stream.next().await {
                    match event {
                        ChatEvent::TextDelta(text) => {
                            full_response.push_str(&text);
                        }
                        ChatEvent::Done {
                            input_tokens,
                            output_tokens,
                            ..
                        } => {
                            self.gateway
                                .record_usage_for_agent(
                                    task_id,
                                    "conductor",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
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

        // Parse agent name from response. LLMs often include reasoning before the answer,
        // so we try multiple strategies:
        // 1. Last non-empty line (LLMs typically put the final answer last)
        // 2. Any line that is just an agent name
        // 3. Scan all tokens for an @agent mention
        // 4. First token (original behavior)
        let parsed = parse_agent_from_response(&full_response);

        match parsed {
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

/// Extract an agent name from a potentially verbose LLM response.
/// Tries multiple strategies to handle both terse ("@frontend") and verbose responses.
fn parse_agent_from_response(response: &str) -> Option<AgentId> {
    // Strategy 1: Check the last non-empty line (LLMs often put the answer last)
    for line in response.lines().rev() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(id) = parse_agent_name(trimmed) {
            return Some(id);
        }
        // Also check if the last line's last word is an agent name
        if let Some(last_word) = trimmed.split_whitespace().last() {
            if let Some(id) = parse_agent_name(last_word) {
                return Some(id);
            }
        }
        break; // Only check the last non-empty line for this strategy
    }

    // Strategy 2: Find any line that is exactly an agent name
    for line in response.lines() {
        let trimmed = line.trim();
        if let Some(id) = parse_agent_name(trimmed) {
            return Some(id);
        }
    }

    // Strategy 3: Scan all tokens for @agent patterns
    for token in response.split_whitespace() {
        // Strip surrounding punctuation/markdown (**, `, commas, periods etc.) but keep @
        let clean =
            token.trim_matches(|c: char| (c.is_ascii_punctuation() && c != '@') || c == '`');
        if let Some(id) = parse_agent_name(clean) {
            return Some(id);
        }
    }

    None
}

/// Map a lowercase agent name string to an AgentId.
/// Execution and specialist agents are valid routing targets.
fn parse_agent_name(s: &str) -> Option<AgentId> {
    let lower = s.trim().to_lowercase();
    match lower.as_str() {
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
        _ => {
            // Try parsing custom agent names: "custom:name" or "@custom:name"
            let stripped = lower.strip_prefix('@').unwrap_or(&lower);
            if let Some(name) = stripped.strip_prefix("custom:") {
                if !name.is_empty() {
                    return Some(AgentId::Custom(name.to_string()));
                }
            }
            None
        }
    }
}

/// Return the domain description for a routable agent (used in routing prompts).
fn agent_domain(id: &AgentId) -> Option<&'static str> {
    match id {
        AgentId::Frontend => Some("UI components, layouts, styling, CSS, React"),
        AgentId::Backend => Some("server logic, business rules, application code"),
        AgentId::Api => Some("REST/GraphQL endpoints, middleware, request validation, routing"),
        AgentId::Data => Some("database models, queries, schema design, ORM entities"),
        AgentId::Infra => Some(
            "Dockerfiles, CI/CD pipelines, deployment configs, infrastructure-as-code, containers",
        ),
        AgentId::Integrator => {
            Some("third-party API integration, webhooks, OAuth, external service clients")
        }
        AgentId::Refactor => {
            Some("code restructuring, extract/rename/move operations, simplifying complex code")
        }
        AgentId::Debug => {
            Some("debugging failing tests, root cause analysis, error tracing, targeted bug fixes")
        }
        AgentId::Migrate => {
            Some("database schema migrations, API version migrations, data format transformations")
        }
        AgentId::A11y => {
            Some("accessibility audit, WCAG compliance, ARIA attributes, keyboard navigation")
        }
        AgentId::I18n => {
            Some("internationalization, string extraction, translation files, locale formatting")
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use swx_llm::mock::{MockProvider, MockResponse};

    fn available_agents() -> Vec<AgentId> {
        vec![
            AgentId::Frontend,
            AgentId::Backend,
            AgentId::Api,
            AgentId::Data,
            AgentId::Infra,
            AgentId::Integrator,
            AgentId::Refactor,
            AgentId::Debug,
            AgentId::Migrate,
            AgentId::A11y,
            AgentId::I18n,
        ]
    }

    fn mock_gateway_with_response(text: &str) -> Arc<LlmGateway> {
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(MockProvider::new(vec![MockResponse::text(text)]));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    #[tokio::test]
    async fn routes_to_frontend() {
        let gateway = mock_gateway_with_response("frontend");
        let router = TaskRouter::new(gateway);
        let result = router
            .classify("Build a login page", &available_agents(), "test-task")
            .await;
        assert_eq!(result, AgentId::Frontend);
    }

    #[tokio::test]
    async fn routes_to_data() {
        let gateway = mock_gateway_with_response("data");
        let router = TaskRouter::new(gateway);
        let result = router
            .classify(
                "Create user table migration",
                &available_agents(),
                "test-task",
            )
            .await;
        assert_eq!(result, AgentId::Data);
    }

    #[tokio::test]
    async fn falls_back_to_backend_on_gibberish() {
        let gateway = mock_gateway_with_response("I think maybe the quantum flux capacitor agent");
        let router = TaskRouter::new(gateway);
        let result = router
            .classify("Do something", &available_agents(), "test-task")
            .await;
        assert_eq!(result, AgentId::Backend);
    }

    #[tokio::test]
    async fn handles_at_prefix() {
        let gateway = mock_gateway_with_response("@api");
        let router = TaskRouter::new(gateway);
        let result = router
            .classify("Add REST endpoint", &available_agents(), "test-task")
            .await;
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

    #[test]
    fn parse_verbose_response_last_line() {
        let response = "Looking at the task, this involves UI work.\n\n@frontend";
        assert_eq!(parse_agent_from_response(response), Some(AgentId::Frontend));
    }

    #[test]
    fn parse_verbose_response_last_word() {
        let response = "This task should go to @frontend";
        assert_eq!(parse_agent_from_response(response), Some(AgentId::Frontend));
    }

    #[test]
    fn parse_verbose_response_long_explanation() {
        // Real-world LLM response pattern: long reasoning then the answer
        let response = r#"Looking at the task description, this is about implementing tile and environment sprite generation methods for a game's graphics system. This involves:

1. Creating procedural pixel art for game tiles
2. Using Canvas API to generate sprites

This aligns with the **@frontend** agent.

@frontend"#;
        assert_eq!(parse_agent_from_response(response), Some(AgentId::Frontend));
    }

    #[test]
    fn parse_simple_response() {
        assert_eq!(
            parse_agent_from_response("frontend"),
            Some(AgentId::Frontend)
        );
        assert_eq!(
            parse_agent_from_response("@backend"),
            Some(AgentId::Backend)
        );
    }

    #[test]
    fn parse_response_with_bold_markdown() {
        let response = "The best agent is **@api**";
        assert_eq!(parse_agent_from_response(response), Some(AgentId::Api));
    }

    #[test]
    fn parse_response_returns_none_for_gibberish() {
        assert_eq!(
            parse_agent_from_response("I think maybe the quantum flux"),
            None
        );
    }

    #[test]
    fn parse_response_agent_with_trailing_punctuation() {
        assert_eq!(parse_agent_from_response("Use @data."), Some(AgentId::Data));
        assert_eq!(parse_agent_from_response("@infra,"), Some(AgentId::Infra));
    }
}
