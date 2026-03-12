import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Agent, type AgentMetrics, type Task, type HistoryEvent } from '../api/client';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const POOL_ORDER = [
  'orchestration',
  'planning',
  'execution',
  'specialist',
  'assurance',
  'delivery',
] as const;

const POOL_META: Record<
  string,
  { label: string; description: string; accent: string; bg: string; border: string; text: string; ring: string; hoverBorder: string }
> = {
  orchestration: {
    label: 'Orchestration',
    description: 'Routing, coordination, merge execution, and issue triage',
    accent: 'amber',
    bg: 'bg-amber-500/5',
    border: 'border-amber-500/30',
    text: 'text-amber-400',
    ring: 'ring-amber-500/20',
    hoverBorder: 'hover:border-amber-500/50',
  },
  planning: {
    label: 'Planning',
    description: 'Requirements, system design, and task decomposition',
    accent: 'blue',
    bg: 'bg-blue-500/5',
    border: 'border-blue-500/30',
    text: 'text-blue-400',
    ring: 'ring-blue-500/20',
    hoverBorder: 'hover:border-blue-500/50',
  },
  execution: {
    label: 'Execution',
    description: 'Frontend, backend, data, API, and infrastructure work',
    accent: 'emerald',
    bg: 'bg-emerald-500/5',
    border: 'border-emerald-500/30',
    text: 'text-emerald-400',
    ring: 'ring-emerald-500/20',
    hoverBorder: 'hover:border-emerald-500/50',
  },
  specialist: {
    label: 'Specialist',
    description: 'Refactoring, debugging, migrations, a11y, and i18n',
    accent: 'purple',
    bg: 'bg-purple-500/5',
    border: 'border-purple-500/30',
    text: 'text-purple-400',
    ring: 'ring-purple-500/20',
    hoverBorder: 'hover:border-purple-500/50',
  },
  assurance: {
    label: 'Assurance',
    description: 'Testing, review, security, performance, and documentation',
    accent: 'cyan',
    bg: 'bg-cyan-500/5',
    border: 'border-cyan-500/30',
    text: 'text-cyan-400',
    ring: 'ring-cyan-500/20',
    hoverBorder: 'hover:border-cyan-500/50',
  },
  delivery: {
    label: 'Delivery',
    description: 'Merge execution and post-merge verification',
    accent: 'orange',
    bg: 'bg-orange-500/5',
    border: 'border-orange-500/30',
    text: 'text-orange-400',
    ring: 'ring-orange-500/20',
    hoverBorder: 'hover:border-orange-500/50',
  },
};

const FALLBACK_POOL_META = {
  label: 'Other',
  description: '',
  accent: 'zinc',
  bg: 'bg-zinc-800',
  border: 'border-zinc-700',
  text: 'text-zinc-400',
  ring: 'ring-zinc-500/20',
  hoverBorder: 'hover:border-zinc-500/50',
};

const ACTIVE_TASK_STATES = new Set([
  'in_progress',
  'assigned',
  'in_review',
  'amending',
  'planning_started',
]);

const REFETCH_INTERVAL = 5_000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseTaskState(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed.toLowerCase();
    if (typeof parsed === 'object') return Object.keys(parsed)[0].toLowerCase();
  } catch {
    /* ignore */
  }
  return state.toLowerCase();
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(0)}%`;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Activity sparkline (pure CSS/div, no external lib)
// ---------------------------------------------------------------------------

function ActivitySparkline({ events, accent }: { events: HistoryEvent[]; accent: string }) {
  // Bucket the last 30 minutes into 15 bins (2 min each)
  const now = Date.now();
  const bucketMs = 2 * 60 * 1000;
  const bucketCount = 15;
  const bins = new Array(bucketCount).fill(0);

  for (const ev of events) {
    const age = now - new Date(ev.timestamp).getTime();
    const idx = bucketCount - 1 - Math.floor(age / bucketMs);
    if (idx >= 0 && idx < bucketCount) bins[idx]++;
  }

  const max = Math.max(...bins, 1);

  const barColor: Record<string, string> = {
    amber: 'bg-amber-400',
    blue: 'bg-blue-400',
    emerald: 'bg-emerald-400',
    purple: 'bg-purple-400',
    cyan: 'bg-cyan-400',
    orange: 'bg-orange-400',
    zinc: 'bg-zinc-500',
  };

  return (
    <div className="flex items-end gap-px h-4" title="Activity over last 30 min">
      {bins.map((count, i) => (
        <div
          key={i}
          className={`w-1 rounded-sm transition-all duration-300 ${
            count > 0 ? (barColor[accent] ?? 'bg-zinc-500') : 'bg-zinc-700/50'
          }`}
          style={{ height: count > 0 ? `${Math.max(20, (count / max) * 100)}%` : '12%' }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status indicator
// ---------------------------------------------------------------------------

function StatusDot({ busy }: { busy: boolean }) {
  if (busy) {
    return (
      <span className="relative flex h-2.5 w-2.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-400" />
      </span>
    );
  }
  return <span className="inline-block h-2.5 w-2.5 rounded-full bg-zinc-600" />;
}

// ---------------------------------------------------------------------------
// Pool summary bar
// ---------------------------------------------------------------------------

function PoolSummary({
  agents,
  metricsMap,
  busyAgents,
}: {
  agents: Agent[];
  metricsMap: Map<string, AgentMetrics>;
  busyAgents: Set<string>;
}) {
  const totalTasks = agents.reduce((sum, a) => {
    const m = metricsMap.get(a.agent_id);
    return sum + (m?.total_tasks ?? 0);
  }, 0);
  const totalCompleted = agents.reduce((sum, a) => {
    const m = metricsMap.get(a.agent_id);
    return sum + (m?.tasks_completed ?? 0);
  }, 0);
  const totalTokens = agents.reduce((sum, a) => {
    const m = metricsMap.get(a.agent_id);
    return sum + (m?.tokens_used ?? 0);
  }, 0);
  const rates = agents
    .map((a) => metricsMap.get(a.agent_id)?.success_rate)
    .filter((r): r is number => r != null && !isNaN(r));
  const avgRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const busyCount = agents.filter((a) => busyAgents.has(a.agent_id)).length;

  return (
    <div className="flex items-center gap-4 text-xs text-zinc-500">
      <span>
        <span className="text-zinc-400 font-medium">{busyCount}</span>/{agents.length} busy
      </span>
      <span>
        <span className="text-zinc-400 font-medium">{totalCompleted}</span>/{totalTasks} tasks
      </span>
      {rates.length > 0 && (
        <span>
          <span className="text-zinc-400 font-medium">{formatRate(avgRate)}</span> avg success
        </span>
      )}
      {totalTokens > 0 && (
        <span>
          <span className="text-zinc-400 font-medium">{formatTokens(totalTokens)}</span> tokens
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Expanded agent detail
// ---------------------------------------------------------------------------

function AgentDetail({
  agent,
  metrics,
  currentTask,
  recentTasks,
  recentEvents,
  poolAccent,
}: {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
  poolAccent: string;
}) {
  void poolAccent; // reserved for future accent-colored elements
  const stateColor: Record<string, string> = {
    in_progress: 'text-amber-400',
    in_review: 'text-purple-400',
    approved: 'text-emerald-400',
    merged: 'text-green-400',
    closed: 'text-zinc-500',
    cancelled: 'text-red-400',
    verified: 'text-green-300',
    created: 'text-zinc-400',
    assigned: 'text-blue-400',
  };

  return (
    <div className="mt-3 pt-3 border-t border-zinc-700/50 space-y-4">
      {/* Metrics grid */}
      {metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <MetricCell label="Completed" value={String(metrics.tasks_completed)} />
          <MetricCell label="In Progress" value={String(metrics.tasks_in_progress)} />
          <MetricCell label="Failed" value={String(metrics.tasks_failed)} />
          <MetricCell label="Total Tasks" value={String(metrics.total_tasks)} />
          <MetricCell label="Success Rate" value={formatRate(metrics.success_rate)} />
          <MetricCell label="Tokens Used" value={formatTokens(metrics.tokens_used)} />
          <MetricCell label="Avg Tokens/Task" value={formatTokens(metrics.avg_tokens_per_task)} />
          <MetricCell label="Pool" value={agent.pool} />
        </div>
      )}

      {/* Current task */}
      {currentTask && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Current Task
          </h4>
          <div className="p-2 rounded bg-zinc-800/80 border border-zinc-700/50">
            <div className="text-sm text-zinc-200 truncate">{currentTask.title}</div>
            <div className="flex items-center gap-2 mt-1 text-xs">
              <span className={stateColor[parseTaskState(currentTask.state)] ?? 'text-zinc-500'}>
                {parseTaskState(currentTask.state).replace(/_/g, ' ')}
              </span>
              <span className="text-zinc-600">
                {formatTokens(currentTask.tokens_used)} tokens
              </span>
              <span className="text-zinc-600">{relativeTime(currentTask.updated_at)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Recent task history */}
      {recentTasks.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Recent Tasks
          </h4>
          <div className="space-y-1">
            {recentTasks.slice(0, 5).map((task) => (
              <div
                key={task.id}
                className="flex items-center gap-2 text-xs px-2 py-1.5 rounded bg-zinc-800/50"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    parseTaskState(task.state) === 'merged' || parseTaskState(task.state) === 'verified' || parseTaskState(task.state) === 'closed'
                      ? 'bg-emerald-500'
                      : parseTaskState(task.state) === 'cancelled'
                        ? 'bg-red-500'
                        : 'bg-zinc-500'
                  }`}
                />
                <span className="text-zinc-300 truncate flex-1">{task.title}</span>
                <span className={stateColor[parseTaskState(task.state)] ?? 'text-zinc-500'}>
                  {parseTaskState(task.state).replace(/_/g, ' ')}
                </span>
                <span className="text-zinc-600 whitespace-nowrap">{relativeTime(task.updated_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent events */}
      {recentEvents.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Recent Activity
          </h4>
          <div className="space-y-0.5 max-h-40 overflow-y-auto">
            {recentEvents.slice(0, 10).map((ev, i) => (
              <div
                key={`${ev.timestamp}-${ev.state}-${i}`}
                className="flex items-center gap-2 text-xs px-2 py-1 rounded hover:bg-zinc-800/30"
              >
                <span className="text-zinc-600 font-mono whitespace-nowrap">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
                <span className="text-zinc-400">
                  {ev.state.replace(/_/g, ' ')}
                </span>
                {ev.detail && (
                  <span className="text-zinc-500 truncate flex-1">{ev.detail}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!metrics && recentTasks.length === 0 && recentEvents.length === 0 && (
        <div className="text-xs text-zinc-600 text-center py-2">
          No activity recorded yet
        </div>
      )}
    </div>
  );
}

function MetricCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2 rounded bg-zinc-800/60">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-sm font-medium text-zinc-200 mt-0.5">{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Agent card
// ---------------------------------------------------------------------------

function AgentCard({
  agent,
  metrics,
  currentTask,
  recentTasks,
  recentEvents,
  isExpanded,
  onToggle,
  isHighlighted,
}: {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
  isExpanded: boolean;
  onToggle: () => void;
  isHighlighted?: boolean;
}) {
  const poolMeta = POOL_META[agent.pool] ?? FALLBACK_POOL_META;
  const isBusy = !!currentTask;

  return (
    <div
      className={`p-3 rounded-lg border transition-all duration-200 cursor-pointer ${poolMeta.bg} ${poolMeta.border} ${
        isHighlighted
          ? 'ring-2 ring-blue-400 border-blue-400 shadow-lg shadow-blue-500/20'
          : isExpanded
            ? `ring-1 ${poolMeta.ring}`
            : poolMeta.hoverBorder
      }`}
      onClick={onToggle}
    >
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <StatusDot busy={isBusy} />
          <span className={`font-mono text-sm font-medium ${poolMeta.text}`}>
            @{agent.agent_id}
          </span>
          <span
            className={`text-xs px-1.5 py-0.5 rounded ${
              isBusy
                ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                : 'bg-zinc-700/50 text-zinc-500'
            }`}
          >
            {isBusy ? 'busy' : 'idle'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {/* Mini metrics */}
          {metrics && metrics.total_tasks > 0 && (
            <div className="hidden sm:flex items-center gap-2 text-xs text-zinc-500">
              <span title="Tasks completed">
                {metrics.tasks_completed} <span className="text-zinc-600">done</span>
              </span>
              <span title="Success rate">{formatRate(metrics.success_rate)}</span>
            </div>
          )}
          <ActivitySparkline events={recentEvents} accent={poolMeta.accent} />
          <span className="text-xs text-zinc-600">{isExpanded ? '\u25B2' : '\u25BC'}</span>
        </div>
      </div>

      {/* Current task summary (collapsed view) */}
      {!isExpanded && currentTask && (
        <div className="mt-1.5 pl-[18px]">
          <div className="text-xs text-zinc-400 truncate">{currentTask.title}</div>
        </div>
      )}

      {/* Compact metrics row (collapsed view) */}
      {!isExpanded && metrics && metrics.total_tasks > 0 && (
        <div className="mt-1.5 pl-[18px] flex items-center gap-3 text-xs text-zinc-500 sm:hidden">
          <span>{metrics.tasks_completed} done</span>
          <span>{formatRate(metrics.success_rate)}</span>
          {metrics.tokens_used > 0 && <span>{formatTokens(metrics.tokens_used)} tok</span>}
        </div>
      )}

      {/* Expanded detail */}
      {isExpanded && (
        <AgentDetail
          agent={agent}
          metrics={metrics}
          currentTask={currentTask}
          recentTasks={recentTasks}
          recentEvents={recentEvents}
          poolAccent={poolMeta.accent}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main AgentView
// ---------------------------------------------------------------------------

export function AgentView({ taskId }: { taskId?: string | null }) {
  const [expandedAgent, setExpandedAgent] = useState<string | null>(null);

  // Fetch agents, tasks, and event history on an auto-refresh loop
  const { data: agents } = useQuery({
    queryKey: ['agents'],
    queryFn: api.listAgents,
    refetchInterval: REFETCH_INTERVAL,
  });

  const { data: tasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.listTasks(),
    refetchInterval: REFETCH_INTERVAL,
  });

  const { data: eventHistory } = useQuery({
    queryKey: ['event-history'],
    queryFn: () => api.getEventHistory(200),
    refetchInterval: REFETCH_INTERVAL,
  });

  // Fetch metrics for all agents. useQueries alternative: just fetch individually
  // and combine them into a map. We use a single query that fetches all in parallel.
  const agentIds = useMemo(() => (agents ?? []).map((a) => a.agent_id), [agents]);

  const { data: allMetrics } = useQuery({
    queryKey: ['agent-metrics', agentIds],
    queryFn: async () => {
      if (agentIds.length === 0) return [];
      const results = await Promise.allSettled(
        agentIds.map((id) => api.getAgentMetrics(id.replace(/^@/, ''))),
      );
      return results
        .filter((r): r is PromiseFulfilledResult<AgentMetrics> => r.status === 'fulfilled')
        .map((r) => r.value);
    },
    refetchInterval: 30_000, // less aggressive than main polling — metrics are slow-changing
    enabled: agentIds.length > 0,
    retry: false,
  });

  // Build lookup maps
  const metricsMap = useMemo(() => {
    const map = new Map<string, AgentMetrics>();
    for (const m of allMetrics ?? []) map.set(m.agent_id, m);
    return map;
  }, [allMetrics]);

  const agentTaskMap = useMemo(() => {
    const map = new Map<string, Task>();
    for (const task of tasks ?? []) {
      if (task.agent) {
        const agentName = task.agent.replace(/^@/, '');
        const status = parseTaskState(task.state);
        if (ACTIVE_TASK_STATES.has(status)) {
          map.set(agentName, task);
        }
      }
    }
    return map;
  }, [tasks]);

  const agentHistoryMap = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks ?? []) {
      if (task.agent) {
        const agentName = task.agent.replace(/^@/, '');
        const status = parseTaskState(task.state);
        if (!ACTIVE_TASK_STATES.has(status)) {
          const list = map.get(agentName) ?? [];
          list.push(task);
          map.set(agentName, list);
        }
      }
    }
    // Sort each list by updated_at descending
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return map;
  }, [tasks]);

  const agentEventsMap = useMemo(() => {
    const map = new Map<string, HistoryEvent[]>();
    for (const ev of eventHistory ?? []) {
      const list = map.get(ev.agent_id) ?? [];
      list.push(ev);
      map.set(ev.agent_id, list);
    }
    // Sort descending by timestamp
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }
    return map;
  }, [eventHistory]);

  const busyAgents = useMemo(() => new Set(agentTaskMap.keys()), [agentTaskMap]);

  // Find the agent assigned to the selected task
  const selectedTaskAgent = useMemo(() => {
    if (!taskId || !tasks) return null;
    const task = tasks.find((t) => t.id === taskId);
    return task?.agent?.replace(/^@/, '') ?? null;
  }, [taskId, tasks]);

  // Group agents by pool, preserving POOL_ORDER
  const grouped = useMemo(() => {
    const groups: Array<{ pool: string; agents: Agent[] }> = [];
    const poolMap = new Map<string, Agent[]>();

    for (const agent of agents ?? []) {
      const list = poolMap.get(agent.pool) ?? [];
      list.push(agent);
      poolMap.set(agent.pool, list);
    }

    // First add pools in defined order
    for (const pool of POOL_ORDER) {
      const poolAgents = poolMap.get(pool);
      if (poolAgents) {
        groups.push({ pool, agents: poolAgents });
        poolMap.delete(pool);
      }
    }
    // Then any remaining pools
    for (const [pool, poolAgents] of poolMap) {
      groups.push({ pool, agents: poolAgents });
    }

    return groups;
  }, [agents]);

  const toggleAgent = useCallback(
    (agentId: string) => {
      setExpandedAgent((prev) => (prev === agentId ? null : agentId));
    },
    [],
  );

  // Overall summary
  const totalAgents = agents?.length ?? 0;
  const totalBusy = busyAgents.size;

  return (
    <div className="p-4 space-y-6 overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">
            Agents
            {selectedTaskAgent && <span className="text-xs text-zinc-500 font-normal ml-2">highlighting @{selectedTaskAgent}</span>}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {totalBusy} of {totalAgents} agents active &middot; auto-refreshing every 5s
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="flex items-center gap-1.5">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400" />
            </span>
            busy
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-zinc-600" />
            idle
          </span>
        </div>
      </div>

      {/* Pool sections */}
      {grouped.map(({ pool, agents: poolAgents }) => {
        const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
        return (
          <div key={pool}>
            {/* Pool header */}
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3
                  className={`text-xs font-semibold uppercase tracking-wider ${meta.text}`}
                >
                  {meta.label}
                </h3>
                <p className="text-xs text-zinc-600 mt-0.5">{meta.description}</p>
              </div>
              <PoolSummary
                agents={poolAgents}
                metricsMap={metricsMap}
                busyAgents={busyAgents}
              />
            </div>

            {/* Agent cards grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2">
              {poolAgents.map((agent) => (
                <AgentCard
                  key={agent.agent_id}
                  agent={agent}
                  metrics={metricsMap.get(agent.agent_id)}
                  currentTask={agentTaskMap.get(agent.agent_id)}
                  recentTasks={agentHistoryMap.get(agent.agent_id) ?? []}
                  recentEvents={agentEventsMap.get(agent.agent_id) ?? []}
                  isExpanded={expandedAgent === agent.agent_id}
                  onToggle={() => toggleAgent(agent.agent_id)}
                  isHighlighted={selectedTaskAgent === agent.agent_id}
                />
              ))}
            </div>
          </div>
        );
      })}

      {/* Empty state */}
      {totalAgents === 0 && (
        <div className="text-center py-12">
          <div className="text-zinc-500 text-sm">No agents registered</div>
          <div className="text-zinc-600 text-xs mt-1">
            Agents will appear here once the swarm daemon is running
          </div>
        </div>
      )}
    </div>
  );
}
