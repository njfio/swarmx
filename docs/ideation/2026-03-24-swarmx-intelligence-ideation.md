---
date: 2026-03-24
topic: swarmx-intelligence-evolution
focus: smarter, more autonomous, better evolving, more resilient
---

# Ideation: SwarmX Intelligence & Autonomy

## Codebase Context

SwarmX is a Rust-based multi-agent AI system (15 crates, 50K+ SLOC) with actor-based orchestration, quality gates, skill evolution, and memory subsystems. The evolution architecture is complete but data flow is broken — memory isn't injected into prompts, skills show 0 invocations, evolution post-scores are never populated. The system works with OpenRouter for LLM access but suffers from OOM crashes, Gate 3 retry loops, and manual operational overhead.

## Ranked Ideas

### 1. The Learning Flywheel
**Description:** Close the memory-to-context loop, add skill telemetry, make triggers advisory, wire evolution post-scores. Creates a closed optimization loop where the system actually gets smarter over time.
**Rationale:** Every evolution component exists but they're disconnected. Wiring them together is the single highest-leverage change.
**Downsides:** Memory injection increases prompt token usage. Bad memories could poison behavior.
**Confidence:** 90%
**Complexity:** Medium
**Status:** Unexplored

### 2. Continuous Verification Stream
**Description:** Run typecheck/lint as background watcher during agent execution, feeding signals back after each write_file call.
**Rationale:** Eliminates Gate 3 retry loops, the #1 time waster. Uses existing swx-intel watcher and swx-lsp diagnostics.
**Downsides:** Adds latency per write. Some builds are inherently slow.
**Confidence:** 85%
**Complexity:** Medium-High
**Status:** Unexplored

### 3. Gate 3 Circuit Breaker with @debug Escalation
**Description:** After N consecutive Gate 3 failures, route through @debug agent for root-cause analysis before retrying.
**Rationale:** DebugAgent exists but is never invoked in Gate 3 path. Saves 3-5 futile retry cycles.
**Downsides:** Adds latency to failure path.
**Confidence:** 80%
**Complexity:** Low
**Status:** Unexplored

### 4. Adaptive Cost-Quality Model Routing
**Description:** Dynamic model selection based on task complexity and historical outcome data.
**Rationale:** LLM cost is dominant expense. Static routing wastes money or sacrifices quality.
**Downsides:** Cold-start problem. Risk of under-routing complex tasks.
**Confidence:** 75%
**Complexity:** Medium
**Status:** Unexplored

### 5. Self-Healing Daemon with Memory Pressure Management
**Description:** Embed dashboard in swxd, add memory pressure monitoring, hot-reload config, auto-clean worktrees.
**Rationale:** Eliminates three separate operational pain points requiring human babysitting.
**Downsides:** Memory monitoring adds overhead. Couples dashboard and daemon releases.
**Confidence:** 80%
**Complexity:** Medium-High
**Status:** Unexplored

### 6. Semantic Code Search as Agent Tool
**Description:** Add search_code tool wrapping swx-index's RepoIndex.search(). Infrastructure is 100% built.
**Rationale:** Lowest-effort, highest-impact tool addition. Cuts navigation from 5-10 turns to 1-2.
**Downsides:** Requires VOYAGE_API_KEY or local embedding model.
**Confidence:** 85%
**Complexity:** Low
**Status:** Unexplored

### 7. Adaptive Planning with Mid-Execution Replanning
**Description:** Allow Planner to revise remaining sub-tasks when execution reveals unexpected complexity. Skip planning for simple tasks.
**Rationale:** Software is discovery-driven; fixed plans become stale. Could cut median completion time 50%.
**Downsides:** Replanning is expensive. Risk of plan thrashing.
**Confidence:** 70%
**Complexity:** High
**Status:** Unexplored

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | Collaborative Multi-Agent File Editing | CRDT over-engineered; ownership model works |
| 2 | Stigmergic Self-Organization | Too radical a rewrite |
| 3 | SQLite Sharding | Premature; replace Mutex with RwLock first |
| 4 | WebSocket-Native Dashboard | SSE exists, needs wiring not replacement |
| 5 | OpenTelemetry Tracing | Heavy dependency for current scale |
| 6 | Speculative Execution | Conflict detection unsolved |
| 7 | Scoped Feedback Contracts | Already implemented via resolver |
| 8 | Per-Agent Token Quotas | Real problem is OOM not starvation |
| 9 | Rich Human-in-the-Loop | System needs autonomy not interactivity |
| 10 | Transactional Task Groups | Getting parents to close is current pain |
| 11 | Dynamic Skill Synthesis | Subsumed by Learning Flywheel |
| 12 | Cross-Project Knowledge Portability | Premature; single-project learning broken |
| 13 | Inter-Agent Collaboration | Sub-task decomposition handles this |

## Session Log
- 2026-03-24: Initial ideation — 47 candidates generated from 6 agents, 7 survived adversarial filtering
