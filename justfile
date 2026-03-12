# SwarmX Justfile
# Usage: just <recipe>  |  just --list

export PROTOC := env("PROTOC", "/home/n/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/protoc-bin-vendored-linux-x86_64-3.2.0/bin/protoc")

# List available recipes
default:
    @just --list

# ── Build ─────────────────────────────────────────────

# Build entire workspace
build:
    cargo build --workspace

# Build release
build-release:
    cargo build --workspace --release

# Build daemon + CLI only
build-bins:
    cargo build -p swxd -p swx

# ── Test ──────────────────────────────────────────────

# Run all tests
test:
    cargo test --workspace

# Run tests for a specific crate
test-crate crate:
    cargo test -p {{crate}}

# Run integration tests
test-e2e:
    cargo test -p swx-actors --test e2e_task

# ── Run ───────────────────────────────────────────────

# Start daemon (uses OPENROUTER_API_KEY or ANTHROPIC_API_KEY from env, else mock)
daemon:
    cargo run -p swxd

# Start daemon with OpenRouter (default model: claude-sonnet-4, override with SWX_MODEL)
daemon-openrouter key model="anthropic/claude-sonnet-4-20250514":
    OPENROUTER_API_KEY={{key}} SWX_MODEL={{model}} cargo run -p swxd

# Start daemon with direct Anthropic API
daemon-anthropic key:
    ANTHROPIC_API_KEY={{key}} cargo run -p swxd

# Start dashboard dev server (port 5173, proxies /api to :3000)
dashboard:
    cd dashboard && npm install && npm run dev

# Build dashboard for production
dashboard-build:
    cd dashboard && npm install && npx tsc -b && npx vite build

# ── CLI ───────────────────────────────────────────────

# Show daemon status
status:
    cargo run -p swx -- daemon status

# Create a new task: just task-create "description" /path/to/project
task-create desc project="":
    cargo run -p swx -- task create "{{desc}}" {{ if project != "" { "-p " + project } else { "" } }}

# List all tasks
task-list:
    cargo run -p swx -- task list

# Show task details
task-show id:
    cargo run -p swx -- task show {{id}}

# List agents
agent-list:
    cargo run -p swx -- agent list

# List skills
skill-list:
    cargo run -p swx -- skill list

# Show memory
memory:
    cargo run -p swx -- memory show

# Watch a task
watch id:
    cargo run -p swx -- watch {{id}}

# ── Validate ──────────────────────────────────────────

# Run full validation: build, test, check HTTP endpoints
validate: build test
    @echo ""
    @echo "══ Build + Tests passed ══"
    @echo ""
    @echo "To validate runtime:"
    @echo "  Terminal 1: just daemon"
    @echo "  Terminal 2: just dashboard"
    @echo "  Terminal 3: just check-api"

# Check HTTP API endpoints (daemon must be running)
check-api:
    @echo "── Health ──"
    curl -sf http://localhost:3000/api/health | jq .
    @echo "\n── Agents ──"
    curl -sf http://localhost:3000/api/agents | jq '.[0:3]'
    @echo "\n── Tasks ──"
    curl -sf http://localhost:3000/api/tasks | jq '.[0:3]'
    @echo "\n── Skills ──"
    curl -sf http://localhost:3000/api/skills | jq '.[0:3]'
    @echo "\n── Evolutions ──"
    curl -sf http://localhost:3000/api/evolutions | jq '.[0:3]'
    @echo "\n── Memory Search ──"
    curl -sf 'http://localhost:3000/api/memory/search?q=test' | jq '.[0:3]'
    @echo "\n── Memory Browse ──"
    curl -sf 'http://localhost:3000/api/memory/browse?limit=3' | jq .
    @echo "\n── Task Graph ──"
    curl -sf http://localhost:3000/api/tasks/graph | jq '.nodes[0:3]'
    @echo "\n── Metrics ──"
    curl -sf http://localhost:3000/metrics | head -5
    @echo "\n✓ All API endpoints responding"

# Create a test task and show it (daemon must be running)
smoke-test:
    @echo "── Creating test task ──"
    cargo run -p swx -- --json task create "Smoke test task from justfile"
    @echo "\n── Task list ──"
    cargo run -p swx -- --json task list

# ── Dev Shortcuts ─────────────────────────────────────

# Build + test (quick check)
check: build test

# Format code
fmt:
    cargo fmt --all

# Run clippy
clippy:
    cargo clippy --workspace -- -D warnings

# Clean build artifacts
clean:
    cargo clean
