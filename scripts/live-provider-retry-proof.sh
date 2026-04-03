#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HTTP_PORT="3000"
GRPC_PORT="50051"
TIMEOUT_SECS="90"
DRY_RUN=0
ALLOW_MOCK=0

usage() {
  cat <<'USAGE'
Usage: scripts/live-provider-retry-proof.sh [--dry-run] [--allow-mock] [--http-port <port>] [--timeout-seconds <n>]

Runs a deterministic live-provider retry proof against swxd by:
1. creating a temporary git repo with a verification script that fails once,
2. starting swxd,
3. creating a task through the HTTP API,
4. polling task state and recovery summary,
5. printing the resulting evidence.

Options:
  --dry-run           Build the temp proof repo and print the planned commands without starting swxd
  --allow-mock        Permit mock-provider execution when no live provider creds are available
  --http-port <port>  HTTP port for swxd (default: 3000)
  --timeout-seconds <n>
                      End-to-end timeout before failing (default: 90)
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
    echo "openrouter"
    return
  fi
  if [[ -n "${ANTHROPIC_API_KEY:-}" ]]; then
    echo "anthropic"
    return
  fi
  if [[ -f "$HOME/.codex/auth.json" ]]; then
    echo "openai_oauth"
    return
  fi
  if [[ "$ALLOW_MOCK" == "1" ]]; then
    echo "mock"
    return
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
mkdir -p "$PROOF_REPO/.swx" "$PROOF_REPO/src"

cleanup() {
  if [[ -f "$TMP_ROOT/swxd.pid" ]]; then
    kill "$(cat "$TMP_ROOT/swxd.pid")" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_ROOT"
}
trap cleanup EXIT

cat > "$PROOF_REPO/.swx/verification.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
state_file=".swx/live-provider-proof-attempt"
attempt=0
if [[ -f "$state_file" ]]; then
  attempt="$(cat "$state_file")"
fi
attempt=$((attempt + 1))
printf '%s\n' "$attempt" > "$state_file"
if [[ "$attempt" -lt 2 ]]; then
  echo "forced Gate 3 proof failure on attempt $attempt"
  exit 1
fi
test -f src/live_provider_proof.ts
echo "Gate 3 proof passed on attempt $attempt"
SH
chmod +x "$PROOF_REPO/.swx/verification.sh"

cat > "$PROOF_REPO/.swx/verification.toml" <<'TOML'
[verification]
commands = ["bash .swx/verification.sh"]
TOML

cat > "$PROOF_REPO/README.md" <<'MD'
# Live Provider Retry Proof Repo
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
would run: cargo run -p swxd
would create task against: $PROOF_REPO
expected proof: first Gate 3 failure, then retry recovery, then terminal success
EOF2
  exit 0
fi

if [[ "$(port_free "$HTTP_PORT")" != "free" ]]; then
  echo "HTTP port $HTTP_PORT is already in use" >&2
  exit 1
fi
if [[ "$GRPC_PORT" != "50051" ]]; then
  echo "warning: gRPC port is fixed in swxd; ignoring requested GRPC_PORT=$GRPC_PORT" >&2
fi
if [[ "$(port_free "50051")" != "free" ]]; then
  echo "gRPC port 50051 is already in use" >&2
  exit 1
fi

(
  cd "$ROOT_DIR"
  SWX_HTTP_ADDR="127.0.0.1:$HTTP_PORT" cargo run -p swxd >"$TMP_ROOT/swxd.log" 2>&1 &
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
  'description': 'Create src/live_provider_proof.ts exporting a simple constant. If Gate 3 fails, recover on retry and finish the task.',
  'title': 'Live provider retry proof',
  'project_path': '$PROOF_REPO'
}))
PY
)"
TASK_RESPONSE="$(curl -fsS -X POST "http://127.0.0.1:$HTTP_PORT/api/tasks" -H 'Content-Type: application/json' -d "$TASK_PAYLOAD")"
TASK_ID="$(python3 - <<PY
import json
print(json.loads('''$TASK_RESPONSE''')['task_id'])
PY
)"

FINAL_STATE=""
while [[ $(date +%s) -lt $DEADLINE ]]; do
  TASK_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/tasks/$TASK_ID")"
  FINAL_STATE="$(python3 - <<PY
import json
print(json.loads('''$TASK_JSON''')['state'])
PY
)"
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

RECOVERY_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/recovery/summary?limit=5000")"
EVENTS_JSON="$(curl -fsS "http://127.0.0.1:$HTTP_PORT/api/events/history?task_id=$TASK_ID&limit=200")"

python3 - <<PY
import json
recovery = json.loads('''$RECOVERY_JSON''')
events = json.loads('''$EVENTS_JSON''')
print('LIVE PROVIDER RETRY PROOF')
print('=========================')
print('provider:', '$PROVIDER')
print('task_id:', '$TASK_ID')
print('final_state:', '$FINAL_STATE')
print('retry_resumed_count:', recovery.get('retry_resumed_count'))
print('gate3_failed_count:', recovery.get('gate3_failed_count'))
print('current_retrying_tasks:', recovery.get('current_retrying_tasks'))
print('verdict:', recovery.get('verdict', {}).get('label'))
print('verdict_summary:', recovery.get('verdict', {}).get('summary'))
print('task_events:', [e.get('state') for e in events])
PY

case "$FINAL_STATE" in
  closed|verified|merged)
    exit 0
    ;;
  *)
    echo "proof did not reach terminal success state: $FINAL_STATE" >&2
    tail -n 120 "$TMP_ROOT/swxd.log" >&2 || true
    exit 1
    ;;
esac
