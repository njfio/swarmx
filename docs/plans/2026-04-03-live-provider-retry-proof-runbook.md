# Live-provider retry proof runbook

## Purpose
Run a deterministic retry/recovery proof against a real provider-backed `swxd` instance instead of relying only on synthetic test doubles. The script launches `swxd` from inside the temporary proof repo (while still using the canonical `swarmx` manifest) so the proof repo's `.swx/project.toml` settings actually govern the daemon.

## What it proves
The smoke path creates a temporary git repo whose verification script fails once, forcing a Gate 3 retry. The temporary repo also writes `.swx/project.toml` with `planning_enabled = false` and disables auto-applied evolution/library side effects so the proof reaches execution directly instead of getting trapped in planning-contract validation or local self-modification noise. The proof repo starts as an already-runnable static app; the task only needs to update the tracked retry marker file instead of rebuilding the app shell. It then creates a task through the real HTTP API and validates that:
1. the daemon starts successfully,
2. task creation works through the real service entrypoint,
3. Gate 3 fails once on purpose,
4. the retry loop resumes,
5. the task reaches a terminal success state,
6. the task-scoped recovery summary endpoint reflects the retry activity for that proof task.

## Script
- `scripts/live-provider-retry-proof.sh`
- `scripts/live-provider-retry-proof-batch.sh`

## Provider selection
The script prefers, in order:
1. `OPENROUTER_API_KEY`
2. `ANTHROPIC_API_KEY`
3. `~/.codex/auth.json` via OpenAI OAuth
4. `--allow-mock` fallback for non-live smoke validation only

## Proof-repo settings
- `.swx/project.toml` is written with `planning_enabled = false`, `evolution.auto_apply_enabled = false`, and `library.enabled = false` so the smoke path targets execution/retry directly and stays deterministic.
- `.swx/verification.toml` points at an external helper that refuses to pass until the daemon event history for that task already contains `gate3_failed`, then passes once `src/live_provider_proof.ts` exports the marker value `retry-ok`.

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

The default timeout is now **300 seconds** because live assurance + QA can take materially longer than 90–180 seconds even when the retry path is healthy.

## Small repeatability batch
```bash
scripts/live-provider-retry-proof-batch.sh --runs 3 --port-start 3920
```

The batch runner exits non-zero if any run fails and prints one compact line per run with:
- terminal status
- final task state
- task-scoped `gate3_failed_count`
- task-scoped `retry_resumed_count`
- whether the task event stream proved a real forced failure + amend/retry path

For live-provider repeatability, prefer the 300-second default timeout unless you are intentionally probing timeout sensitivity.

## Success signals
- printed `final_state` is `closed`, `verified`, or `merged`
- the task-scoped summary or event stream shows an actual amend/retry path (`retry_resumed` and/or `amending`)
- task event stream includes the Gate 3 retry path
- task-scoped recovery verdict is not contradictory to the observed task outcome

## Failure interpretation
- `arbiter_hold` / `escalated`: the retry path did not recover cleanly
- startup timeout: daemon failed before proof could run
- no retry evidence: provider completed without entering the deterministic forced-failure path, or the retry contract regressed

## Notes
- This is a **real-provider smoke path** once credentials are present.
- It is still a constrained proof repo, not a full production workload replay.
- Keep this runbook paired with the synthetic proof tests rather than replacing them.
