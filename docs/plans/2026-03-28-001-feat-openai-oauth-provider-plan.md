---
title: "feat: OpenAI OAuth Provider — Use ChatGPT Subscription for Agent Models"
type: feat
status: active
date: 2026-03-28
---

# OpenAI OAuth Provider

## Overview

Add a new LLM provider that uses the user's ChatGPT subscription (Plus/Pro) to access OpenAI models via the Codex OAuth endpoint. This gives SwarmX access to GPT-5.4, GPT-5.3-codex, etc. at zero marginal cost — included in the subscription.

## Problem Statement

OpenRouter credits are the primary cost driver. Sonnet burned $58 in one session. The user has a ChatGPT subscription that includes model access but SwarmX can't use it. The Codex CLI already authenticates and stores tokens at `~/.codex/auth.json`.

## Proposed Solution

Create `OpenAiOAuthProvider` implementing `LlmProvider` that:
1. Reads tokens from `~/.codex/auth.json` (created by `codex login`)
2. Sends requests to `https://chatgpt.com/backend-api/codex/responses`
3. Translates between SwarmX's Chat Completions format and OpenAI's Responses API format
4. Auto-refreshes tokens when expired
5. Auto-registers in the gateway when auth file exists

## Technical Approach

### Phase 1: Auth Token Reading + Refresh

**File: `crates/swx-llm/src/openai_oauth.rs`** (new)

```rust
const AUTH_FILE: &str = "~/.codex/auth.json";
const TOKEN_ENDPOINT: &str = "https://auth.openai.com/oauth/token";
const CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
const API_ENDPOINT: &str = "https://chatgpt.com/backend-api/codex";

struct AuthTokens {
    access_token: String,
    refresh_token: String,
    account_id: Option<String>,
    expires_at: Option<DateTime<Utc>>,
}
```

Read `~/.codex/auth.json`:
```json
{
  "auth_mode": "chatgpt",
  "tokens": {
    "id_token": "...",
    "access_token": "...",
    "refresh_token": "...",
    "account_id": "..."
  }
}
```

Token refresh when expired:
```
POST https://auth.openai.com/oauth/token
{
    "client_id": "app_EMoamEEZ73f0CkXaXp7hrann",
    "grant_type": "refresh_token",
    "refresh_token": "{REFRESH_TOKEN}"
}
```

Parse JWT `exp` claim from `access_token` to determine expiry (base64url decode the payload segment, no signature verification needed).

### Phase 2: Responses API Translation

The ChatGPT backend uses the **Responses API**, not Chat Completions. Translation:

**Chat Completions → Responses API:**
```json
// Chat Completions input:
{
    "model": "gpt-5.4",
    "messages": [
        {"role": "system", "content": "..."},
        {"role": "user", "content": "..."}
    ],
    "tools": [...]
}

// Responses API output:
{
    "model": "gpt-5.4",
    "instructions": "...(system message)...",
    "input": [
        {"role": "user", "content": "..."}
    ],
    "tools": [...],
    "stream": true
}
```

Key differences:
- `messages[0]` (system) → `instructions` field
- `messages[1..]` → `input` array
- Tool format is the same (OpenAI function calling)
- Streaming uses SSE with `event: response.output_item.delta` etc.

**Responses API → ChatEvent translation:**
- `response.output_item.delta` with `type: "text"` → `ChatEvent::TextDelta`
- `response.output_item.delta` with `type: "function_call"` → `ChatEvent::ToolUse`
- `response.completed` → `ChatEvent::Done` with usage stats
- `error` → `ChatEvent::Error`

### Phase 3: Provider Implementation

```rust
pub struct OpenAiOAuthProvider {
    client: reqwest::Client,
    tokens: Arc<RwLock<AuthTokens>>,
    auth_file_path: PathBuf,
}

impl OpenAiOAuthProvider {
    /// Load from ~/.codex/auth.json. Returns None if file doesn't exist.
    pub fn from_codex_auth() -> Option<Self> { ... }

    /// Refresh tokens if expired.
    async fn ensure_fresh_token(&self) -> Result<String> { ... }
}

#[async_trait]
impl LlmProvider for OpenAiOAuthProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        config: &ModelConfig,
    ) -> anyhow::Result<ChatStream> {
        let token = self.ensure_fresh_token().await?;
        let body = translate_to_responses_api(messages, tools, config);

        let response = self.client
            .post(format!("{}/responses", API_ENDPOINT))
            .bearer_auth(&token)
            .header("ChatGPT-Account-ID", &self.tokens.read().await.account_id)
            .json(&body)
            .send()
            .await?;

        // Parse SSE stream and translate to ChatEvent stream
        Ok(Box::pin(parse_responses_stream(response)))
    }
}
```

### Phase 4: Gateway Integration

**File: `crates/swxd/src/main.rs`**

After existing provider registration:
```rust
// Auto-register OpenAI OAuth provider if codex auth exists
if let Some(oauth_provider) = swx_llm::openai_oauth::OpenAiOAuthProvider::from_codex_auth() {
    info!("OpenAI OAuth provider loaded from ~/.codex/auth.json");
    gateway.add_provider("openai_oauth", Arc::new(oauth_provider));
}
```

**File: `crates/swx-llm/src/gateway.rs`**

Update provider routing to prefer `openai_oauth` for `gpt-*` model names:
```rust
let provider = if model.starts_with("gpt-") && self.providers.contains_key("openai_oauth") {
    self.providers.get("openai_oauth").cloned()
} else if self.providers.contains_key("openrouter") {
    self.providers.get("openrouter").cloned()
} else {
    self.providers.values().next().cloned()
};
```

### Phase 5: CLI Login Command

**File: `crates/swxd/src/http.rs`**

Add `POST /api/auth/openai/status` endpoint that returns whether OAuth is configured:
```json
{"authenticated": true, "plan": "Plus", "email": "user@example.com"}
```

For initial login, tell users to run `codex login` (we read their existing tokens rather than implementing our own OAuth flow).

## Acceptance Criteria

- [ ] `OpenAiOAuthProvider` reads tokens from `~/.codex/auth.json`
- [ ] Token refresh works when access_token is expired
- [ ] Chat Completions → Responses API translation handles system messages, user messages, tool calls
- [ ] Streaming response parsed correctly into `ChatEvent` types
- [ ] Provider auto-registers when auth file exists, skipped when it doesn't
- [ ] GPT model names route to OAuth provider automatically
- [ ] Agent can make successful tool-use calls through the provider
- [ ] Existing OpenRouter/Claude providers unaffected
- [ ] `cargo test --workspace` passes

## Dependencies

- User must have Codex CLI installed and `codex login` completed
- `reqwest` (already a dependency)
- `base64` crate for JWT payload decoding (likely already available)
- `chrono` for token expiry checking (already a dependency)

## Risk

- **ToS gray area** — using OAuth tokens outside Codex CLI may violate OpenAI ToS. Mitigated by reading existing auth (not implementing our own OAuth flow).
- **Responses API format changes** — OpenAI may change the backend API without notice. Mitigated by defensive parsing.
- **Rate limits** — subscription-based, not documented. May hit limits with pool_size=3.
- **System prompt validation** — the endpoint may require a specific system prompt format. Need to test.

## Sources

- OpenAI Codex CLI auth: https://developers.openai.com/codex/auth
- Codex CLI source: https://github.com/openai/codex/tree/main/codex-rs/login/src
- Auth file: `~/.codex/auth.json`
- API endpoint: `https://chatgpt.com/backend-api/codex/responses`
- Client ID: `app_EMoamEEZ73f0CkXaXp7hrann`
- Token refresh: `https://auth.openai.com/oauth/token`
