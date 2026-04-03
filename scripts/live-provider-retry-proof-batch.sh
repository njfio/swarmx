#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNS=3
PORT_START=3920
TIMEOUT_SECS=300
ALLOW_MOCK=0

usage() {
  cat <<'USAGE'
Usage: scripts/live-provider-retry-proof-batch.sh [--runs <n>] [--port-start <port>] [--timeout-seconds <n>] [--allow-mock]

Runs the live-provider retry proof multiple times and prints a compact repeatability summary.
Each run uses an incremented HTTP port and preserves the raw proof output for parsing.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --runs)
      RUNS="$2"
      shift 2
      ;;
    --port-start)
      PORT_START="$2"
      shift 2
      ;;
    --timeout-seconds)
      TIMEOUT_SECS="$2"
      shift 2
      ;;
    --allow-mock)
      ALLOW_MOCK=1
      shift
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

for cmd in bash python3; do
  require_cmd "$cmd"
done

TMP_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

pass_count=0
retry_proven_count=0

for ((i=0; i<RUNS; i++)); do
  port=$((PORT_START + i))
  log_file="$TMP_DIR/run-$((i + 1)).log"
  cmd=(scripts/live-provider-retry-proof.sh --http-port "$port" --timeout-seconds "$TIMEOUT_SECS")
  if [[ "$ALLOW_MOCK" == "1" ]]; then
    cmd+=(--allow-mock)
  fi

  echo "=== RUN $((i + 1)) / $RUNS (port $port) ==="
  if bash "${cmd[@]}" >"$log_file" 2>&1; then
    status="PASS"
    ((pass_count+=1))
  else
    status="FAIL"
  fi

  python3 - "$log_file" "$status" <<'PY'
from pathlib import Path
import re
import sys

text = Path(sys.argv[1]).read_text()
status = sys.argv[2]

def extract(label: str):
    m = re.search(rf"^{re.escape(label)}:\s*(.+)$", text, re.MULTILINE)
    return m.group(1).strip() if m else "?"

events = extract("task_events")
retry_proven = "yes" if ("gate3_failed" in events and "amending" in events) else "no"
print(
    f"status={status} final_state={extract('final_state')} "
    f"gate3_failed_count={extract('gate3_failed_count')} "
    f"retry_resumed_count={extract('retry_resumed_count')} "
    f"retry_proven={retry_proven}"
)
PY

  if python3 - "$log_file" <<'PY'
from pathlib import Path
import re
import sys
text = Path(sys.argv[1]).read_text()
m = re.search(r"^task_events:\s*(.+)$", text, re.MULTILINE)
events = m.group(1) if m else ""
raise SystemExit(0 if ("gate3_failed" in events and "amending" in events) else 1)
PY
  then
    ((retry_proven_count+=1))
  fi

  echo
done

echo "=== BATCH SUMMARY ==="
echo "runs=$RUNS"
echo "passes=$pass_count"
echo "retry_proven_runs=$retry_proven_count"

if [[ "$pass_count" -ne "$RUNS" ]]; then
  exit 1
fi
