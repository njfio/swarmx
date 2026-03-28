# OpenAI Responses API -- Integration Research

> Research date: 2026-03-26
> Sources: OpenAI platform docs, Azure OpenAI docs, OpenAI Codex CLI source (github.com/openai/codex)

---

## 1. Overview: Responses API vs Chat Completions API

The Responses API (`POST /v1/responses`) is OpenAI's successor to the Chat Completions API. Key architectural differences:

| Aspect | Chat Completions | Responses API |
|--------|-----------------|---------------|
| Endpoint | `POST /v1/chat/completions` | `POST /v1/responses` |
| System prompt | `{"role": "system", "content": "..."}` in messages array | Top-level `instructions` parameter |
| Conversation history | `messages` array with role/content | `input` array with typed items |
| Tool definitions | Externally tagged: `{"type": "function", "function": {...}}` | Internally tagged: `{"type": "function", "name": "...", ...}` |
| Tool strictness | Non-strict by default | Strict by default |
| Function call output | `{"role": "tool", "tool_call_id": "...", "content": "..."}` | `{"type": "function_call_output", "call_id": "...", "output": "..."}` |
| Response shape | `choices[0].message.content` | `output[]` array of typed items |
| Statefulness | Stateless (caller manages history) | Optional server-side state via `previous_response_id` or `store: true` |
| Streaming events | `data: {"choices": [{"delta": {...}}]}` | Typed SSE events: `response.output_text.delta`, etc. |

The Codex CLI has **removed** Chat Completions support entirely. The `WireApi` enum only has `Responses`:

```rust
pub enum WireApi {
    #[default]
    Responses,
}
// "chat" variant returns error: "`wire_api = \"chat\"` is no longer supported."
```

---

## 2. Request Format: POST /v1/responses

### 2.1 Full Request Body (ResponsesApiRequest)

From the Codex CLI source (`codex-api/src/common.rs`), the canonical request struct:

```json
{
  "model": "gpt-5.1",
  "instructions": "You are a helpful coding assistant.",
  "input": [
    {
      "type": "message",
      "role": "user",
      "content": [
        {"type": "input_text", "text": "Hello, how are you?"}
      ]
    }
  ],
  "tools": [],
  "tool_choice": "auto",
  "parallel_tool_calls": true,
  "reasoning": null,
  "store": false,
  "stream": true,
  "include": [],
  "service_tier": null,
  "prompt_cache_key": null,
  "text": null
}
```

### 2.2 Parameter Reference

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `model` | string | YES | -- | Model slug (e.g. `"gpt-5.1"`, `"o4-mini"`, `"gpt-5.3-codex"`) |
| `instructions` | string | no | `""` | System-level instructions (replaces `system` role message) |
| `input` | string \| array | YES | -- | A plain string OR an array of input items |
| `tools` | array | no | `[]` | Tool definitions (see section 4) |
| `tool_choice` | string | no | `"auto"` | `"auto"`, `"none"`, `"required"`, or `{"type": "function", "name": "..."}` |
| `parallel_tool_calls` | bool | no | `true` | Whether multiple tool calls can be emitted in one turn |
| `reasoning` | object\|null | no | `null` | `{"effort": "low"|"medium"|"high", "summary": "auto"|"concise"|"detailed"}` |
| `store` | bool | no | `true` | Whether to store the response server-side for later retrieval |
| `stream` | bool | no | `false` | Enable SSE streaming |
| `include` | array | no | `[]` | Additional data to include (e.g. `["reasoning.encrypted_content"]`) |
| `previous_response_id` | string | no | -- | Chain to a previous response (server-side state) |
| `service_tier` | string\|null | no | `null` | e.g. `"default"`, `"flex"` |
| `prompt_cache_key` | string\|null | no | `null` | Key for prompt caching |
| `text` | object\|null | no | `null` | Text controls: verbosity + structured output format |
| `max_output_tokens` | int\|null | no | `null` | Limit output token count |
| `temperature` | float | no | `1.0` | Sampling temperature |
| `top_p` | float | no | `1.0` | Nucleus sampling |
| `truncation` | object\|null | no | `null` | Input truncation policy |
| `metadata` | object | no | `{}` | Arbitrary key-value metadata |

### 2.3 Input Item Types

The `input` array accepts these item types (discriminated by `"type"` field):

#### User/Developer Messages
```json
{
  "type": "message",
  "role": "user",
  "content": "Simple string input"
}
```

Or with structured content:
```json
{
  "type": "message",
  "role": "user",
  "content": [
    {"type": "input_text", "text": "Describe this image"},
    {"type": "input_image", "image_url": "https://..."},
    {"type": "input_file", "file_id": "file-abc123"}
  ]
}
```

#### Function Call Output (returning tool results)
```json
{
  "type": "function_call_output",
  "call_id": "call_abc123",
  "output": "{\"temperature\": \"70 degrees\"}"
}
```

#### Custom Tool Call Output
```json
{
  "type": "custom_tool_call_output",
  "call_id": "call_xyz",
  "name": "my_tool",
  "output": "result text"
}
```

#### Tool Search Output (for deferred tool loading)
```json
{
  "type": "tool_search_output",
  "call_id": "search-1",
  "status": "completed",
  "execution": "client",
  "tools": [
    {"type": "function", "name": "...", "description": "...", "parameters": {...}}
  ]
}
```

#### Assistant Messages (passed back as history)
```json
{
  "type": "message",
  "role": "assistant",
  "content": [
    {"type": "output_text", "text": "Here is my response..."}
  ]
}
```

### 2.4 The `text` Parameter (Structured Output / Verbosity)

```json
{
  "text": {
    "verbosity": "low",
    "format": {
      "type": "json_schema",
      "strict": true,
      "name": "my_output_schema",
      "schema": {
        "type": "object",
        "properties": {
          "answer": {"type": "string"}
        },
        "required": ["answer"],
        "additionalProperties": false
      }
    }
  }
}
```

### 2.5 The `reasoning` Parameter

```json
{
  "reasoning": {
    "effort": "high",
    "summary": "auto"
  }
}
```

Effort levels: `"none"`, `"minimal"`, `"low"`, `"medium"` (default), `"high"`, `"xhigh"`
Summary levels: `"auto"`, `"concise"`, `"detailed"`

---

## 3. Response Format (non-streaming)

```json
{
  "id": "resp_67cb32528d6881909eb2859a55e18a85",
  "object": "response",
  "created_at": 1741369938.0,
  "status": "completed",
  "model": "gpt-4o-2024-08-06",
  "error": null,
  "incomplete_details": null,
  "instructions": null,
  "metadata": {},
  "output": [
    {
      "id": "msg_67cb3252cfac8190865744873aada798",
      "type": "message",
      "role": "assistant",
      "status": null,
      "content": [
        {
          "type": "output_text",
          "text": "Great! How can I help you today?",
          "annotations": []
        }
      ]
    }
  ],
  "output_text": "Great! How can I help you today?",
  "parallel_tool_calls": null,
  "temperature": 1.0,
  "tool_choice": null,
  "tools": [],
  "top_p": 1.0,
  "max_output_tokens": null,
  "previous_response_id": null,
  "reasoning": null,
  "text": null,
  "truncation": null,
  "usage": {
    "input_tokens": 20,
    "output_tokens": 11,
    "output_tokens_details": {
      "reasoning_tokens": 0
    },
    "total_tokens": 31
  },
  "user": null,
  "reasoning_effort": null
}
```

### 3.1 Output Item Types (in `output[]`)

The `output` array contains typed items (discriminated by `"type"`):

#### Text Message
```json
{
  "id": "msg_...",
  "type": "message",
  "role": "assistant",
  "status": "completed",
  "content": [
    {"type": "output_text", "text": "Hello!", "annotations": []}
  ],
  "phase": "commentary"
}
```

The `phase` field can be `"commentary"` (mid-turn text) or `"final_answer"` (terminal output).

#### Function Call
```json
{
  "id": "fc_...",
  "type": "function_call",
  "name": "get_weather",
  "call_id": "call_abc123",
  "arguments": "{\"location\": \"San Francisco\"}",
  "status": "completed"
}
```

Note: `arguments` is a **string** containing JSON, not a parsed object.

#### Custom Tool Call
```json
{
  "id": "ct_...",
  "type": "custom_tool_call",
  "name": "shell",
  "call_id": "call_xyz",
  "input": "{\"command\": \"ls -la\"}",
  "status": "completed"
}
```

#### Web Search Call
```json
{
  "id": "ws_...",
  "type": "web_search_call",
  "status": "completed",
  "action": {"type": "search", "query": "weather: San Francisco, CA"}
}
```

#### Image Generation Call
```json
{
  "id": "ig_...",
  "type": "image_generation_call",
  "status": "completed",
  "revised_prompt": "A gray tabby cat...",
  "result": "base64-or-url..."
}
```

#### Reasoning
```json
{
  "id": "rs_...",
  "type": "reasoning",
  "summary": [{"type": "summary_text", "text": "I need to think about..."}],
  "content": null,
  "encrypted_content": "..."
}
```

#### Tool Search Call (deferred tool loading)
```json
{
  "id": "ts_...",
  "type": "tool_search_call",
  "call_id": "search-1",
  "execution": "client",
  "arguments": {"query": "calendar create", "limit": 1}
}
```

#### Local Shell Call (Codex-specific)
```json
{
  "type": "local_shell_call",
  "call_id": "call_...",
  "status": "completed",
  "action": {
    "type": "exec",
    "command": ["bash", "-c", "ls -la"]
  }
}
```

#### Compaction (context window management)
```json
{
  "type": "compaction",
  "encrypted_content": "..."
}
```

---

## 4. Tool Definitions

### 4.1 Function Tool (standard)

```json
{
  "type": "function",
  "name": "get_weather",
  "description": "Get current temperature for a given location.",
  "strict": true,
  "parameters": {
    "type": "object",
    "properties": {
      "location": {
        "type": "string",
        "description": "City and country e.g. Bogota, Colombia"
      }
    },
    "required": ["location"],
    "additionalProperties": false
  }
}
```

Key difference from Chat Completions: the function definition is **internally tagged** (flat), not wrapped in `{"type": "function", "function": {...}}`.

### 4.2 How Codex Serializes Tools

From `codex-rs/tools/src/responses_api.rs`, the `ResponsesApiTool` struct serializes as:

```json
{
  "name": "shell",
  "description": "Execute a shell command...",
  "strict": false,
  "parameters": {
    "type": "object",
    "properties": { ... },
    "required": [ ... ],
    "additionalProperties": false
  }
}
```

The `"type": "function"` wrapper is added when the tool array is constructed. Each tool in the `tools` array is serialized to a `serde_json::Value` and wrapped:

```json
{
  "type": "function",
  "name": "...",
  "description": "...",
  "strict": false,
  "parameters": { ... }
}
```

Optional fields:
- `defer_loading: true` -- marks the tool as discoverable-on-demand (tool search)

### 4.3 Built-in Tool Types

Besides `"function"`, the Responses API supports:
- `"web_search_preview"` / `"web_search_preview_2025_03_11"` -- built-in web search
- `"code_interpreter"` -- built-in code execution
- `"file_search"` -- built-in file search over vector stores
- `"image_generation"` -- built-in DALL-E image generation
- `"mcp"` -- Model Context Protocol server tools
- `"computer_use_preview"` -- computer use (screen interaction)

### 4.4 Freeform Tools (Codex-specific)

Codex also uses a freeform tool format for `apply_patch`:

```json
{
  "type": "freeform",
  "name": "apply_patch",
  "description": "...",
  "format": {
    "type": "custom",
    "syntax": "udiff",
    "definition": "..."
  }
}
```

---

## 5. Tool Calling Workflow

### 5.1 Step 1: Send request with tools

```json
POST /v1/responses
{
  "model": "gpt-5",
  "instructions": "Help the user with weather queries.",
  "input": [
    {"role": "user", "content": "What's the weather in San Francisco?"}
  ],
  "tools": [
    {
      "type": "function",
      "name": "get_weather",
      "description": "Get current temperature for a given location.",
      "parameters": {
        "type": "object",
        "properties": {
          "location": {"type": "string"}
        },
        "required": ["location"],
        "additionalProperties": false
      }
    }
  ],
  "stream": true
}
```

### 5.2 Step 2: Model returns function_call in output

```json
{
  "output": [
    {
      "type": "function_call",
      "id": "fc_...",
      "call_id": "call_abc123",
      "name": "get_weather",
      "arguments": "{\"location\": \"San Francisco, CA\"}",
      "status": "completed"
    }
  ]
}
```

### 5.3 Step 3: Execute locally, send result back

```json
POST /v1/responses
{
  "model": "gpt-5",
  "instructions": "Help the user with weather queries.",
  "input": [
    {"role": "user", "content": "What's the weather in San Francisco?"},
    {
      "type": "function_call",
      "id": "fc_...",
      "call_id": "call_abc123",
      "name": "get_weather",
      "arguments": "{\"location\": \"San Francisco, CA\"}",
      "status": "completed"
    },
    {
      "type": "function_call_output",
      "call_id": "call_abc123",
      "output": "{\"temperature\": \"62F\", \"conditions\": \"foggy\"}"
    }
  ],
  "tools": [ ... same tools ... ],
  "stream": true
}
```

OR use `previous_response_id` for server-side state:

```json
POST /v1/responses
{
  "model": "gpt-5",
  "previous_response_id": "resp_...",
  "input": [
    {
      "type": "function_call_output",
      "call_id": "call_abc123",
      "output": "{\"temperature\": \"62F\", \"conditions\": \"foggy\"}"
    }
  ],
  "tools": [ ... same tools ... ],
  "stream": true
}
```

### 5.4 Step 4: Model generates final text response

```json
{
  "output": [
    {
      "type": "message",
      "role": "assistant",
      "content": [
        {
          "type": "output_text",
          "text": "The weather in San Francisco is currently 62F and foggy."
        }
      ]
    }
  ]
}
```

---

## 6. Streaming (SSE) Event Types

When `"stream": true`, the API returns Server-Sent Events. Each SSE frame has:
```
event: <event_type>
data: <json_payload>
```

### 6.1 Complete Event Type Catalog

From the Codex CLI SSE parser (`codex-api/src/sse/responses.rs`) and the OpenAI docs:

#### Response Lifecycle Events
| Event | Description |
|-------|-------------|
| `response.created` | Response object created, includes `{response: {id, status, ...}}` |
| `response.in_progress` | Response generation started |
| `response.completed` | Response finished, includes full response with `usage` |
| `response.failed` | Response failed, includes `error` object |
| `response.incomplete` | Response terminated early, includes `incomplete_details.reason` |

#### Output Item Events
| Event | Description |
|-------|-------------|
| `response.output_item.added` | New output item started (message, function_call, etc.) |
| `response.output_item.done` | Output item fully completed, includes complete `item` |

#### Text Content Events
| Event | Description |
|-------|-------------|
| `response.content_part.added` | New content part started within a message |
| `response.content_part.done` | Content part completed |
| `response.output_text.delta` | Text chunk delta: `{"delta": "partial text..."}` |
| `response.output_text.done` | Text output completed |
| `response.output_text.annotation` | Text annotation event |

#### Function Call Events
| Event | Description |
|-------|-------------|
| `response.function_call_arguments.delta` | Partial function args: `{"delta": "..."}` |
| `response.function_call_arguments.done` | Function args complete |

#### Reasoning Events
| Event | Description |
|-------|-------------|
| `response.reasoning_summary_part.added` | Reasoning summary section started |
| `response.reasoning_summary_text.delta` | Reasoning summary delta: `{"delta": "...", "summary_index": 0}` |
| `response.reasoning_summary_text.done` | Reasoning summary text completed |
| `response.reasoning_text.delta` | Raw reasoning delta: `{"delta": "...", "content_index": 0}` |
| `response.reasoning_text.done` | Raw reasoning text completed |

#### Refusal Events
| Event | Description |
|-------|-------------|
| `response.refusal.delta` | Model refusal delta |
| `response.refusal.done` | Model refusal completed |

#### Built-in Tool Events
| Event | Description |
|-------|-------------|
| `response.web_search_call.in_progress` | Web search started |
| `response.web_search_call.searching` | Web search executing |
| `response.web_search_call.completed` | Web search done |
| `response.file_search_call.in_progress` | File search started |
| `response.file_search_call.searching` | File search executing |
| `response.file_search_call.completed` | File search done |
| `response.code_interpreter_call.in_progress` | Code interpreter started |
| `response.code_interpreter_call.interpreting` | Code interpreter executing |
| `response.code_interpreter_call.completed` | Code interpreter done |
| `response.code_interpreter_call_code.delta` | Code interpreter code delta |
| `response.code_interpreter_call_code.done` | Code interpreter code done |
| `response.image_generation_call.in_progress` | Image gen started |
| `response.image_generation_call.generating` | Image gen in progress |
| `response.image_generation_call.partial_image` | Partial image available |
| `response.image_generation_call.completed` | Image gen done |
| `response.mcp_call_arguments.delta` | MCP tool call args delta |
| `response.mcp_call_arguments.done` | MCP tool call args done |
| `response.mcp_call.in_progress` | MCP call started |
| `response.mcp_call.completed` | MCP call done |
| `response.mcp_call.failed` | MCP call failed |
| `response.mcp_list_tools.in_progress` | MCP tool listing started |
| `response.mcp_list_tools.completed` | MCP tool listing done |
| `response.mcp_list_tools.failed` | MCP tool listing failed |

#### Error Event
| Event | Description |
|-------|-------------|
| `error` | Stream-level error |

### 6.2 SSE Event Payload Format

Each SSE event is a JSON object with a `type` field matching the event name, plus a `sequence_number`:

```json
event: response.created
data: {"type": "response.created", "sequence_number": 1, "response": {"id": "resp_...", "object": "response", "status": "in_progress", ...}}

event: response.output_item.added
data: {"type": "response.output_item.added", "sequence_number": 2, "item": {"type": "message", "role": "assistant", ...}}

event: response.output_text.delta
data: {"type": "response.output_text.delta", "sequence_number": 3, "delta": "Hello", "item_id": "msg_..."}

event: response.output_text.delta
data: {"type": "response.output_text.delta", "sequence_number": 4, "delta": " world!", "item_id": "msg_..."}

event: response.output_item.done
data: {"type": "response.output_item.done", "sequence_number": 5, "item": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "Hello world!"}]}}

event: response.completed
data: {"type": "response.completed", "sequence_number": 6, "response": {"id": "resp_...", "status": "completed", "usage": {"input_tokens": 20, "output_tokens": 5, "total_tokens": 25}}}
```

### 6.3 Streaming Function Call Example

```
event: response.output_item.added
data: {"type":"response.output_item.added","item":{"type":"function_call","name":"get_weather","call_id":"call_abc123"}}

event: response.function_call_arguments.delta
data: {"type":"response.function_call_arguments.delta","delta":"{\"loc","item_id":"fc_..."}

event: response.function_call_arguments.delta
data: {"type":"response.function_call_arguments.delta","delta":"ation\":\"SF\"}","item_id":"fc_..."}

event: response.function_call_arguments.done
data: {"type":"response.function_call_arguments.done","arguments":"{\"location\":\"SF\"}","item_id":"fc_..."}

event: response.output_item.done
data: {"type":"response.output_item.done","item":{"type":"function_call","name":"get_weather","call_id":"call_abc123","arguments":"{\"location\":\"SF\"}","status":"completed"}}

event: response.completed
data: {"type":"response.completed","response":{"id":"resp_...","status":"completed",...}}
```

### 6.4 How Codex CLI Parses SSE Events

The `process_responses_event()` function (`codex-api/src/sse/responses.rs`) handles these event types:

```rust
match event.kind.as_str() {
    "response.created"                    => ResponseEvent::Created,
    "response.output_item.done"           => ResponseEvent::OutputItemDone(item),
    "response.output_item.added"          => ResponseEvent::OutputItemAdded(item),
    "response.output_text.delta"          => ResponseEvent::OutputTextDelta(delta),
    "response.reasoning_summary_text.delta" => ResponseEvent::ReasoningSummaryDelta { delta, summary_index },
    "response.reasoning_text.delta"       => ResponseEvent::ReasoningContentDelta { delta, content_index },
    "response.reasoning_summary_part.added" => ResponseEvent::ReasoningSummaryPartAdded { summary_index },
    "response.completed"                  => ResponseEvent::Completed { response_id, token_usage },
    "response.failed"                     => error handling (ApiError variants),
    "response.incomplete"                 => ApiError::Stream("Incomplete response..."),
    _                                     => ignored (trace logged)
}
```

The response headers also carry metadata:
- `OpenAI-Model` or `X-OpenAI-Model` -- actual model used (may differ from requested)
- `X-Reasoning-Included` -- whether server already accounted for reasoning tokens
- `X-Codex-Turn-State` -- Codex-specific turn state
- `X-Models-Etag` -- models cache ETag

### 6.5 Error Event Format (response.failed)

```json
{
  "type": "response.failed",
  "sequence_number": 3,
  "response": {
    "id": "resp_...",
    "object": "response",
    "status": "failed",
    "error": {
      "type": "server_error",
      "code": "rate_limit_exceeded",
      "message": "Rate limit reached... Please try again in 11.054s."
    }
  }
}
```

Error codes handled by Codex:
- `context_length_exceeded` -- context window exceeded (fatal)
- `insufficient_quota` -- quota exceeded (fatal)
- `usage_not_included` -- usage tracking issue (fatal)
- `invalid_prompt` -- content safety filter (fatal)
- `server_is_overloaded` / `slow_down` -- server busy (retryable)
- `rate_limit_exceeded` -- rate limited (retryable, parses retry-after from message)

---

## 7. Codex CLI URL Routing

### 7.1 Base URLs

From `model_provider_info.rs`:

```rust
// ChatGPT auth mode (browser login):
"https://chatgpt.com/backend-api/codex"
// → full URL: https://chatgpt.com/backend-api/codex/responses

// API key mode:
"https://api.openai.com/v1"
// → full URL: https://api.openai.com/v1/responses

// Local/OSS providers:
"http://localhost:{port}/v1"
// → full URL: http://localhost:{port}/v1/responses
```

### 7.2 Path Construction

The `ResponsesClient` appends `"responses"` to the base URL:

```rust
fn path() -> &'static str {
    "responses"
}
// Provider.url_for_path("responses") → "{base_url}/responses"
```

### 7.3 Request Headers

```
Content-Type: application/json
Accept: text/event-stream        (for streaming)
Authorization: Bearer {api_key}  (API key mode)
version: {cargo_pkg_version}     (Codex version header)
OpenAI-Organization: {env}       (from OPENAI_ORGANIZATION env var)
OpenAI-Project: {env}            (from OPENAI_PROJECT env var)
x-client-request-id: {conv_id}  (conversation tracking)
```

### 7.4 WebSocket Transport

Codex also supports a WebSocket transport for the Responses API. The WebSocket request wraps the same payload:

```json
{
  "type": "response.create",
  "model": "gpt-5.1",
  "instructions": "...",
  "input": [...],
  "tools": [...],
  "tool_choice": "auto",
  "parallel_tool_calls": true,
  "reasoning": null,
  "store": false,
  "stream": true,
  "include": [],
  "previous_response_id": null,
  "generate": null,
  "client_metadata": null
}
```

---

## 8. ContentItem Types (for input/output content arrays)

```rust
pub enum ContentItem {
    InputText { text: String },         // "type": "input_text"
    InputImage { image_url: String },   // "type": "input_image"
    OutputText { text: String },        // "type": "output_text"
}
```

---

## 9. ResponseItem Types (complete catalog from Codex protocol)

All items are discriminated by `"type"` field (`#[serde(tag = "type", rename_all = "snake_case")]`):

| Type | Direction | Description |
|------|-----------|-------------|
| `message` | input/output | Text message (user, assistant, developer roles) |
| `reasoning` | output | Model reasoning with summary and optional encrypted content |
| `local_shell_call` | output | Codex-specific shell execution request |
| `function_call` | output | Standard function tool invocation |
| `function_call_output` | input | Function result (caller provides) |
| `custom_tool_call` | output | Custom/freeform tool invocation |
| `custom_tool_call_output` | input | Custom tool result |
| `tool_search_call` | output | Deferred tool discovery request |
| `tool_search_output` | input | Tool discovery result |
| `web_search_call` | output | Built-in web search |
| `image_generation_call` | output | Built-in image generation |
| `compaction` | both | Context compaction marker |
| `ghost_snapshot` | internal | Codex-specific ghost commit tracking |

---

## 10. Server-Side Compaction

The Responses API supports automatic context compaction:

```json
{
  "model": "gpt-5.3-codex",
  "input": [...],
  "store": false,
  "context_management": [
    {"type": "compaction", "compact_threshold": 200000}
  ]
}
```

There is also a dedicated compact endpoint:
```
POST /v1/responses/compact
```

---

## 11. Integration Considerations for SwarmX

### Key architectural decisions:

1. **Use `input` array, not `messages`** -- All conversation history goes through typed items in `input[]`.

2. **`instructions` is the system prompt** -- Separate from conversation history. This maps cleanly to SwarmX agent instructions.

3. **Tools are internally tagged** -- `{"type": "function", "name": "...", "parameters": {...}}` not the nested Chat Completions format.

4. **Function args are strings** -- `arguments` field is a JSON string, not a parsed object. Must parse on the client side.

5. **Streaming uses typed SSE events** -- Not the generic `choices[].delta` format. Each event has a specific type. The essential events for an agentic loop are:
   - `response.output_item.done` -- complete items (messages, function calls)
   - `response.output_text.delta` -- text streaming
   - `response.function_call_arguments.delta` -- function call arg streaming
   - `response.completed` -- turn done with usage stats
   - `response.failed` -- error handling

6. **State management options**:
   - Stateless: pass full `input[]` each turn (Codex CLI approach)
   - Stateful: use `previous_response_id` to chain (simpler but vendor-locked)

7. **No `max_tokens`** -- Use `max_output_tokens` instead.

8. **Parallel tool calls** -- Default `true`, can be disabled per-request.

9. **Retry semantics** -- Codex uses exponential backoff with specific error code handling. Rate limit messages contain "try again in Xs" that can be parsed.

10. **`store: false`** for privacy -- Codex defaults to `store: false` for local CLI usage.
