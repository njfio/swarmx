#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HTTP_PORT="3000"
TIMEOUT_SECS="300"
DRY_RUN=0
ALLOW_MOCK=0

usage() {
  cat <<'USAGE'
Usage: scripts/live-provider-retry-proof.sh [--dry-run] [--allow-mock] [--http-port <port>] [--timeout-seconds <n>]

Runs a deterministic live-provider retry proof against swxd by:
1. creating a temporary git repo with a verification script that fails once,
2. disabling planning in that proof repo,
3. starting swxd from inside the proof repo (using the canonical swx manifest),
4. creating a task through the HTTP API,
5. polling task state and recovery summary,
6. printing the resulting evidence.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --allow-mock)
      ALLOW_MOCK=1
      shift
      ;;
    --http-port)
      HTTP_PORT="$2"
      shift 2
      ;;
    --timeout-seconds)
      TIMEOUT_SECS="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "unknown arg: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "missing required command: $1" >&2
    exit 1
  }
}
for cmd in cargo curl git python3; do
  require_cmd "$cmd"
done

choose_provider() {
  if [[ -n "${OPENROUTER_API_KEY:-}" ]]; then
    echo "openrouter"; return
  fi
  if [[ -n "${ANTHROPIC_API_KEY:-}" ]]; then
    echo "anthropic"; return
  fi
  if [[ -f "$HOME/.codex/auth.json" ]]; then
    echo "openai_oauth"; return
  fi
  if [[ "$ALLOW_MOCK" == "1" ]]; then
    echo "mock"; return
  fi
  echo ""
}

PROVIDER="$(choose_provider)"
if [[ -z "$PROVIDER" ]]; then
  echo "no live provider credentials found (OPENROUTER_API_KEY, ANTHROPIC_API_KEY, or ~/.codex/auth.json)" >&2
  echo "rerun with --allow-mock only if you want a non-live smoke path" >&2
  exit 1
fi

port_free() {
  python3 - "$1" <<'PY'
import socket, sys
port = int(sys.argv[1])
s = socket.socket()
s.settimeout(0.2)
try:
    s.connect(("127.0.0.1", port))
    print("in_use")
except Exception:
    print("free")
finally:
    s.close()
PY
}

TMP_ROOT="$(mktemp -d)"
PROOF_REPO="$TMP_ROOT/live-provider-proof-repo"
PROOF_VERIFY_HELPER="$TMP_ROOT/proof-verify.sh"
mkdir -p "$PROOF_REPO/.swx" "$PROOF_REPO/src"

cleanup() {
  if [[ -f "$TMP_ROOT/swxd.pid" ]]; then
    kill "$(cat "$TMP_ROOT/swxd.pid")" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_ROOT"
}
trap cleanup EXIT

cat > "$PROOF_REPO/.swx/project.toml" <<'TOML'
[conductor]
planning_enabled = false

[evolution]
auto_apply_enabled = false

[library]
enabled = false
TOML

cat > "$PROOF_REPO/package.json" <<'JSON'
{
  "name": "live-provider-proof-repo",
  "private": true,
  "scripts": {
    "build": "node -e \"process.exit(0)\"",
    "dev": "node server.mjs"
  }
}
JSON

cat > "$PROOF_REPO/.gitignore" <<'GITIGNORE'
.swx/live-provider-proof-attempt
test-smoke.mjs
GITIGNORE

cat > "$PROOF_REPO/server.mjs" <<'JS'
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const root = process.cwd();
const portFlagIndex = process.argv.indexOf('--port');
const port = portFlagIndex >= 0 ? Number(process.argv[portFlagIndex + 1]) : 4444;

const contentType = (pathname) => {
  switch (extname(pathname)) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
      return 'text/javascript; charset=utf-8';
    case '.ts':
      return 'text/plain; charset=utf-8';
    default:
      return 'text/plain; charset=utf-8';
  }
};

createServer((req, res) => {
  const pathname = req.url === '/' ? '/index.html' : req.url;
  const file = resolve(join(root, pathname.replace(/^\//, '')));
  if (!file.startsWith(root) || !existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }

  res.writeHead(200, { 'content-type': contentType(file) });
  res.end(readFileSync(file));
}).listen(port, '127.0.0.1', () => {
  console.log(`proof server listening on ${port}`);
});
JS

cat > "$PROOF_REPO/index.html" <<'HTML'
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Live Provider Retry Proof</title>
  </head>
  <body>
    <main>
      <h1>Live Provider Retry Proof</h1>
      <p id="proof-status">Retry Proof Ready</p>
      <button id="proof-button" type="button">Retry Proof OK</button>
    </main>
  </body>
</html>
HTML

cat > "$PROOF_REPO/src/live_provider_proof.ts" <<'TS'
export const LIVE_PROVIDER_PROOF = 'pending';
TS

cat > "$PROOF_VERIFY_HELPER" <<SH
#!/usr/bin/env bash
set -euo pipefail
branch="\$(git rev-parse --abbrev-ref HEAD)"
task_id="\${branch#task/}"
events_json="\$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/events/history?task_id=\$task_id&limit=100" || true)"
if ! printf '%s' "\$events_json" | grep -q '"state":"gate3_failed"'; then
  echo "forced Gate 3 proof failure before retry evidence exists for task \$task_id"
  exit 1
fi
test -f src/live_provider_proof.ts
grep -q "retry-ok" src/live_provider_proof.ts
echo "Gate 3 proof passed after prior gate3_failed evidence for task \$task_id"
SH
chmod +x "$PROOF_VERIFY_HELPER"

cat > "$PROOF_REPO/.swx/verification.toml" <<'TOML'
[verification]
commands = ["__PROOF_VERIFY_HELPER__"]
TOML
python3 - "$PROOF_REPO/.swx/verification.toml" "$PROOF_VERIFY_HELPER" <<'PY'
from pathlib import Path
import sys
toml_path = Path(sys.argv[1])
helper = sys.argv[2]
content = toml_path.read_text()
toml_path.write_text(content.replace("__PROOF_VERIFY_HELPER__", helper))
PY

cat > "$PROOF_REPO/README.md" <<'MD'
# Live Provider Retry Proof Repo

Acceptance notes for the retry proof task:
- keep the static proof app runnable with `npm run dev -- --port 4444`
- update `src/live_provider_proof.ts` so it exports the retry-proof marker value `retry-ok`
- do not expand scope beyond the proof fixture
MD

git -C "$PROOF_REPO" init -b main >/dev/null 2>&1
git -C "$PROOF_REPO" config user.email "proof@example.com"
git -C "$PROOF_REPO" config user.name "Retry Proof"
git -C "$PROOF_REPO" add .
git -C "$PROOF_REPO" commit -m "bootstrap proof repo" >/dev/null 2>&1

if [[ "$DRY_RUN" == "1" ]]; then
  cat <<EOF2
DRY RUN
provider=$PROVIDER
repo=$PROOF_REPO
http=http://127.0.0.1:$HTTP_PORT
grpc=127.0.0.1:50051
would run: cargo run --manifest-path "$ROOT_DIR/Cargo.toml" -p swxd
would create task against: $PROOF_REPO
expected proof: first Gate 3 failure, then retry recovery, then terminal success
EOF2
  exit 0
fi

if [[ "$(port_free "$HTTP_PORT")" != "free" ]]; then
  echo "HTTP port $HTTP_PORT is already in use" >&2
  exit 1
fi
if [[ "$(port_free "50051")" != "free" ]]; then
  echo "gRPC port 50051 is already in use" >&2
  exit 1
fi

(
  cd "$PROOF_REPO"
  SWX_HTTP_ADDR="127.0.0.1:$HTTP_PORT" cargo run --manifest-path "$ROOT_DIR/Cargo.toml" -p swxd >"$TMP_ROOT/swxd.log" 2>&1 &
  echo $! > "$TMP_ROOT/swxd.pid"
)

DEADLINE=$(( $(date +%s) + TIMEOUT_SECS ))
until curl -fsS "http://127.0.0.1:$HTTP_PORT/api/health" >/dev/null 2>&1; do
  if [[ $(date +%s) -ge $DEADLINE ]]; then
    echo "swxd failed to become healthy before timeout" >&2
    tail -n 120 "$TMP_ROOT/swxd.log" >&2 || true
    exit 1
  fi
  sleep 1
done

TASK_PAYLOAD="$(python3 - <<PY
import json
print(json.dumps({
  'description': 'This is a narrow retry-proof fixture, not a whole app build. Update src/live_provider_proof.ts so it exports the retry-proof marker value \"retry-ok\". Keep the existing static proof app runnable, do not rewrite unrelated files unless strictly necessary, and if Gate 3 fails recover on retry and finish the task.',
  'title': 'Live provider retry proof',
  'project_path': '$PROOF_REPO'
}))
PY
)"
TASK_RESPONSE="$(curl -fsS -X POST "http://127.0.0.1:$HTTP_PORT/api/tasks" -H 'Content-Type: application/json' -d "$TASK_PAYLOAD")"
TASK_ID="$(printf '%s' "$TASK_RESPONSE" | python3 -c 'import json,sys; print(json.load(sys.stdin)["task_id"])')"

FINAL_STATE=""
while [[ $(date +%s) -lt $DEADLINE ]]; do
  TASK_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/tasks/$TASK_ID")"
  FINAL_STATE="$(printf '%s' "$TASK_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["state"])')"
  case "$FINAL_STATE" in
    closed|verified|merged)
      break
      ;;
    cancelled|arbiter_hold|escalated)
      break
      ;;
  esac
  sleep 2
done

RECOVERY_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/recovery/summary?limit=5000&task_id=$TASK_ID")"
EVENTS_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/events/history?task_id=$TASK_ID&limit=200")"
RECOVERY_JSON="$RECOVERY_JSON" EVENTS_JSON="$EVENTS_JSON" PROVIDER="$PROVIDER" TASK_ID="$TASK_ID" FINAL_STATE="$FINAL_STATE" python3 - <<'PY'
import json, os
recovery = json.loads(os.environ['RECOVERY_JSON'])
events = json.loads(os.environ['EVENTS_JSON'])
print('LIVE PROVIDER RETRY PROOF')
print('=========================')
print('provider:', os.environ['PROVIDER'])
print('task_id:', os.environ['TASK_ID'])
print('final_state:', os.environ['FINAL_STATE'])
print('retry_resumed_count:', recovery.get('retry_resumed_count'))
print('gate3_failed_count:', recovery.get('gate3_failed_count'))
print('current_retrying_tasks:', recovery.get('current_retrying_tasks'))
print('verdict:', recovery.get('verdict', {}).get('label'))
print('verdict_summary:', recovery.get('verdict', {}).get('summary'))
print('task_events:', [e.get('state') for e in events])
PY

RETRY_PROOF_OBSERVED="$(
RECOVERY_JSON="$RECOVERY_JSON" EVENTS_JSON="$EVENTS_JSON" python3 - <<'PY'
import json, os
recovery = json.loads(os.environ['RECOVERY_JSON'])
events = json.loads(os.environ['EVENTS_JSON'])
states = [e.get('state') for e in events]
observed = (
    recovery.get('retry_resumed_count', 0) > 0
    or 'retry_resumed' in states
    or 'amending' in states
)
print('yes' if observed else 'no')
PY
)"

case "$FINAL_STATE" in
  closed|verified|merged)
    if [[ "$RETRY_PROOF_OBSERVED" != "yes" ]]; then
      echo "proof reached terminal success without observing an amend/retry path" >&2
      exit 1
    fi
    exit 0
    ;;
  *)
    echo "proof did not reach terminal success state: $FINAL_STATE" >&2
    tail -n 120 "$TMP_ROOT/swxd.log" >&2 || true
    exit 1
    ;;
esac
