# Live-provider retry proof runbook

## Purpose
Run a deterministic retry/recovery proof against a real provider-backed `swxd` instance instead of relying only on synthetic test doubles.

## What it proves
The smoke path creates a temporary git repo whose verification script fails once, forcing a Gate 3 retry. It then creates a task through the real HTTP API and validates that:
1. the daemon starts successfully,
2. task creation works through the real service entrypoint,
3. Gate 3 fails once on purpose,
4. the retry loop resumes,
5. the task reaches a terminal success state,
6. the recovery summary endpoint reflects the retry activity.

## Script
- `scripts/live-provider-retry-proof.sh`

## Provider selection
The script prefers, in order:
1. `OPENROUTER_API_KEY`
2. `ANTHROPIC_API_KEY`
3. `~/.codex/auth.json` via OpenAI OAuth
4. `--allow-mock` fallback for non-live smoke validation only

## Preconditions
- ports `3000` and `50051` must be free
- `cargo`, `curl`, `git`, and `python3` installed
- run from the canonical `swarmx/` repo

## Dry run
```bash
scripts/live-provider-retry-proof.sh --dry-run --allow-mock
```

## Live run
```bash
OPENROUTER_API_KEY=... scripts/live-provider-retry-proof.sh
```

or
```bash
ANTHROPIC_API_KEY=... scripts/live-provider-retry-proof.sh
```

or with Codex OAuth already present:
```bash
scripts/live-provider-retry-proof.sh
```

## Success signals
- printed `final_state` is `closed`, `verified`, or `merged`
- `retry_resumed_count` increased during the run
- task event stream includes the Gate 3 retry path
- recovery verdict is not contradictory to the observed task outcome

## Failure interpretation
- `arbiter_hold` / `escalated`: the retry path did not recover cleanly
- startup timeout: daemon failed before proof could run
- no retry evidence: provider completed without entering the deterministic forced-failure path, or the retry contract regressed

## Notes
- This is a **real-provider smoke path** once credentials are present.
- It is still a constrained proof repo, not a full production workload replay.
- Keep this runbook paired with the synthetic proof tests rather than replacing them.
