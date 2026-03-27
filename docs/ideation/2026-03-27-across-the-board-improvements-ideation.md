---
date: 2026-03-27
topic: across-the-board-improvements
focus: how can we greatly improve this
---

# Ideation: Across-the-Board Improvements

## Codebase Context

SwarmX completed a 4.5-hour pipeline run at pool_size=3 (first time stable). 18/20 sub-tasks closed (90%). StoreProxy eliminated deadlocks. Skills actively firing: code-change-verification (118), test-failure-analysis (65), pre-merge-checklist (29), playwright (4). Debug agent consumed most tokens (7M). One state machine bug (Closed→InProgress). One OpenRouter parsing error. Dashboard health unclear to user.

## Ranked Ideas

### 1. Process Supervisor with Auto-Restart
**Description:** Wrap daemon in restart loop — when it exits, wait 5s and restart. Crash recovery already re-dispatches tasks.
**Rationale:** Every "daemon seems dead" required manual restart. Supervisor makes it truly autonomous.
**Downsides:** Could mask underlying bugs. Need max-restart limit.
**Confidence:** 95%
**Complexity:** Low
**Status:** Unexplored

### 2. Fix Parent Task Completion State Machine
**Description:** Guard try_complete_parent: if parent is already terminal, skip transition.
**Rationale:** Only error in entire 4.5h run. Simple 3-line fix.
**Downsides:** None.
**Confidence:** 99%
**Complexity:** Low
**Status:** Unexplored

### 3. Reduce Debug Agent Token Consumption
**Description:** Set @debug max_iterations to 10 (from 50), route to cheap model. It's diagnosis, not implementation.
**Rationale:** 7M tokens on diagnosis > backend (6.8M) on actual implementation. Debug should be fast/cheap.
**Downsides:** Less thorough diagnosis.
**Confidence:** 90%
**Complexity:** Low
**Status:** Unexplored

### 4. OpenRouter Response Error Retry
**Description:** If JSON lacks `choices` field, retry once before failing. Handle transient provider errors.
**Rationale:** "missing field choices" killed an agent run. One retry handles network glitches.
**Downsides:** Adds latency on failure.
**Confidence:** 85%
**Complexity:** Low-Medium
**Status:** Unexplored

### 5. Persist Model Routing to project.toml
**Description:** Save routing changes to .swx/project.toml, load on startup. Hot-reload API already works — just add persistence.
**Rationale:** User set model routing dozens of times across restarts. Should be set-and-forget.
**Downsides:** Config file management.
**Confidence:** 90%
**Complexity:** Low
**Status:** Unexplored

### 6. Dashboard Real-Time Health Indicator
**Description:** Green/yellow/red heartbeat dot polling /api/health every 5s. Yellow if >2s response, red if no response 10s.
**Rationale:** Most frequent user complaint: "is it dead?" Eliminates ambiguity.
**Downsides:** Minor polling overhead.
**Confidence:** 90%
**Complexity:** Low
**Status:** Unexplored

### 7. Gate 6 Failure Auto-Fix Loop
**Description:** Feed Gate 6 typecheck errors back to execution agent for one fix attempt before reverting.
**Rationale:** 2 reverting tasks had fixable typecheck errors. Reverting throws away all work.
**Downsides:** Delays merge pipeline.
**Confidence:** 80%
**Complexity:** Medium
**Status:** Unexplored

### 8. Wire Chrome DevTools Skill — CDP for All Web Agents
**Description:** Fix chrome-devtools-debugging skill: add trigger (fire on web project Gate 3 failures), change owner to any, clean up evolved bloat, add proper CDP guidance (console capture, network inspection, performance profiling, heap analysis, JS coverage).
**Rationale:** Skill exists with real CDP value but triggers:[] means it never fires. QA already uses Playwright which supports CDP. Would catch WebGL crashes, missing assets, CORS errors.
**Downsides:** Adds context tokens. Agents may not use CDP even when injected.
**Confidence:** 85%
**Complexity:** Low
**Status:** Unexplored

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | Increase assurance iterations | 10 is enough — reviews should be fast |
| 2 | Connection pooling for Store | StoreProxy already solved this |
| 3 | Adaptive iteration limits | Complex for marginal gain |
| 4 | Multi-provider load balancing | Only using OpenRouter |
| 5 | WebSocket replace SSE | SSE works, adds complexity |
| 6 | Agent-to-agent messaging | Sub-tasks handle coordination |
| 7 | Conductor decomposition | High value but separate project |

## Session Log
- 2026-03-27: Across-the-board ideation — grounded in 4.5h stable run data, 8 survivors from analysis of real errors/metrics
