import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Agent, type AgentMetrics, type Task, type HistoryEvent } from '../api/client';
import {
  dashboardPollIntervals,
  dashboardQueryKeys,
  dashboardRetryPolicy,
} from '../hooks/dashboardQueryConfig';
import { useAgents, useEventHistory, useTasks } from '../hooks/useDashboardData';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';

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
  'evolve',
] as const;

const POOL_META: Record<
  string,
  { label: string; description: string; accent: string; bg: string; border: string; text: string; ring: string; hoverBorder: string; dotColor: string }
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
    dotColor: '#f59e0b',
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
    dotColor: '#60a5fa',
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
    dotColor: '#34d399',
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
    dotColor: '#c084fc',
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
    dotColor: '#22d3ee',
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
    dotColor: '#fb923c',
  },
  evolve: {
    label: 'Evolve',
    description: 'Reflection, skill evolution, scaffold evolution, and memory consolidation',
    accent: 'rose',
    bg: 'bg-rose-500/5',
    border: 'border-rose-500/30',
    text: 'text-rose-400',
    ring: 'ring-rose-500/20',
    hoverBorder: 'hover:border-rose-500/50',
    dotColor: '#fb7185',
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
  dotColor: '#71717a',
};

const ACTIVE_TASK_STATES = new Set([
  'in_progress',
  'assigned',
  'in_review',
  'amending',
  'planning_started',
]);

// Pipeline stages for progress indicator
const PIPELINE_STAGES = [
  { key: 'created', label: 'Created', short: 'CRE' },
  { key: 'assigned', label: 'Assigned', short: 'ASN' },
  { key: 'in_progress', label: 'Working', short: 'WRK' },
  { key: 'in_review', label: 'Review', short: 'REV' },
  { key: 'approved', label: 'Approved', short: 'APR' },
  { key: 'merged', label: 'Merged', short: 'MRG' },
  { key: 'verified', label: 'Verified', short: 'VER' },
  { key: 'closed', label: 'Closed', short: 'CLS' },
];

type FilterMode = 'all' | 'busy' | 'idle';
type SortMode = 'name' | 'tasks' | 'tokens' | 'rate';
type ViewTab = 'grid' | 'heatmap' | 'comms';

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
  // Handle amending_N variants
  if (state.startsWith('amending_')) return 'amending';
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

function relativeTimeSince(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function burnRate(task: Task): string {
  const elapsed = (Date.now() - new Date(task.created_at).getTime()) / 60_000; // minutes
  if (elapsed < 1) return '--';
  const rate = task.tokens_used / elapsed;
  if (rate >= 1000) return `${(rate / 1000).toFixed(1)}k/m`;
  return `${Math.round(rate)}/m`;
}

function stageIndex(state: string): number {
  const s = parseTaskState(state);
  // Map amending to in_progress equivalent
  if (s === 'amending') return 2;
  const idx = PIPELINE_STAGES.findIndex((st) => st.key === s);
  return idx >= 0 ? idx : -1;
}

function countAmendAttempts(events: HistoryEvent[]): number {
  return events.filter((ev) => ev.state.startsWith('amending')).length;
}

const STATE_COLOR: Record<string, string> = {
  in_progress: 'text-amber-400',
  in_review: 'text-purple-400',
  approved: 'text-emerald-400',
  merged: 'text-green-400',
  closed: 'text-zinc-500',
  cancelled: 'text-red-400',
  verified: 'text-green-300',
  created: 'text-zinc-400',
  assigned: 'text-blue-400',
  amending: 'text-yellow-400',
  blocked: 'text-orange-400',
};

// ---------------------------------------------------------------------------
// Activity sparkline (pure CSS/div)
// ---------------------------------------------------------------------------

function ActivitySparkline({ events, accent }: { events: HistoryEvent[]; accent: string }) {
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
// Pipeline progress indicator
// ---------------------------------------------------------------------------

function PipelineProgress({ task }: { task: Task }) {
  const idx = stageIndex(task.state);
  return (
    <div className="flex items-center gap-0.5" title={`Stage: ${parseTaskState(task.state)}`}>
      {PIPELINE_STAGES.map((stage, i) => {
        const isActive = i === idx;
        const isPast = i < idx;
        return (
          <div
            key={stage.key}
            className={`h-1.5 rounded-full transition-all ${
              i < 3 ? 'w-3' : 'w-2'
            } ${
              isActive
                ? 'bg-amber-400 animate-pulse'
                : isPast
                  ? 'bg-emerald-500'
                  : 'bg-zinc-700'
            }`}
            title={stage.label}
          />
        );
      })}
    </div>
  );
}

function AgentViewLoadingShell() {
  return (
    <div className="p-4 space-y-4 animate-pulse" aria-label="Agents loading">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-6 w-24 bg-zinc-800 rounded" />
          <div className="h-4 w-56 bg-zinc-800 rounded" />
        </div>
        <div className="h-4 w-24 bg-zinc-800 rounded" />
      </div>
      <div className="h-10 bg-zinc-800 rounded-lg" />
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-32 bg-zinc-800 rounded-lg" />
        ))}
      </div>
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
// Pool Health Heatmap
// ---------------------------------------------------------------------------

function PoolHeatmap({
  grouped,
  metricsMap,
  busyAgents,
  agentTaskMap,
  agentEventsMap,
}: {
  grouped: Array<{ pool: string; agents: Agent[] }>;
  metricsMap: Map<string, AgentMetrics>;
  busyAgents: Set<string>;
  agentTaskMap: Map<string, Task>;
  agentEventsMap: Map<string, HistoryEvent[]>;
}) {
  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-4">
      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Pool Health Overview</h3>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {grouped.map(({ pool, agents }) => {
          const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
          const busyCount = agents.filter((a) => busyAgents.has(a.agent_id)).length;
          const utilization = agents.length > 0 ? busyCount / agents.length : 0;
          const totalTokens = agents.reduce((sum, a) => sum + (metricsMap.get(a.agent_id)?.tokens_used ?? 0), 0);
          const totalTasks = agents.reduce((sum, a) => sum + (metricsMap.get(a.agent_id)?.total_tasks ?? 0), 0);
          const totalEvents = agents.reduce((sum, a) => sum + (agentEventsMap.get(a.agent_id)?.length ?? 0), 0);

          // Heat color based on utilization
          const heatBg = utilization >= 0.75
            ? 'bg-red-500/20 border-red-500/40'
            : utilization >= 0.5
              ? 'bg-amber-500/15 border-amber-500/30'
              : utilization > 0
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : 'bg-zinc-800/50 border-zinc-700/50';

          return (
            <div key={pool} className={`rounded-lg border p-3 ${heatBg}`}>
              <div className={`text-xs font-semibold ${meta.text} mb-2`}>{meta.label}</div>
              {/* Utilization bar */}
              <div className="h-2 rounded-full bg-zinc-800 mb-2">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    utilization >= 0.75 ? 'bg-red-400' : utilization >= 0.5 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.max(utilization * 100, utilization > 0 ? 8 : 0)}%` }}
                />
              </div>
              {/* Agent dots */}
              <div className="flex gap-1 mb-2">
                {agents.map((a) => {
                  const isBusy = busyAgents.has(a.agent_id);
                  const task = agentTaskMap.get(a.agent_id);
                  return (
                    <div
                      key={a.agent_id}
                      className={`w-3 h-3 rounded-full border ${
                        isBusy
                          ? 'bg-amber-400 border-amber-500 animate-pulse'
                          : 'bg-zinc-700 border-zinc-600'
                      }`}
                      title={`@${a.agent_id}${task ? `: ${task.title}` : ''}`}
                    />
                  );
                })}
              </div>
              {/* Stats */}
              <div className="space-y-0.5 text-[10px] text-zinc-500">
                <div>{busyCount}/{agents.length} busy</div>
                <div>{totalTasks} tasks</div>
                {totalTokens > 0 && <div>{formatTokens(totalTokens)} tok</div>}
                {totalEvents > 0 && <div>{totalEvents} events</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Communication Graph (SVG)
// ---------------------------------------------------------------------------

function CommunicationGraph({
  agents,
  eventHistory,
}: {
  agents: Agent[];
  eventHistory: HistoryEvent[];
}) {
  // Build edge weights from events
  const edges = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of eventHistory) {
      const from = ev.agent_id?.replace(/^@/, '');
      const to = ev.to?.replace(/^@/, '');
      if (from && to && from !== to) {
        const key = `${from}→${to}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([key, count]) => {
        const [from, to] = key.split('→');
        return { from, to, count };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 30); // Top 30 edges
  }, [eventHistory]);

  // Layout agents in a circle
  const agentList = useMemo(() => agents.map((a) => a.agent_id), [agents]);
  const agentPoolMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of agents) m.set(a.agent_id, a.pool);
    return m;
  }, [agents]);

  const cx = 300, cy = 220, radius = 180;
  const positions = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    agentList.forEach((id, i) => {
      const angle = (i / agentList.length) * 2 * Math.PI - Math.PI / 2;
      pos.set(id, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      });
    });
    return pos;
  }, [agentList]);

  const maxWeight = Math.max(...edges.map((e) => e.count), 1);

  if (agents.length === 0) {
    return (
      <PanelPlaceholder
        message="No agents to display."
        size="sm"
        centered
        className="h-64"
      />
    );
  }

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-4">
      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Agent Communication</h3>
      <div className="flex justify-center overflow-auto">
        <svg width={600} height={440} className="select-none">
          {/* Edges */}
          {edges.map((edge, i) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            if (!from || !to) return null;
            const opacity = 0.15 + (edge.count / maxWeight) * 0.65;
            const width = 0.5 + (edge.count / maxWeight) * 3;
            // Curve the line slightly to show direction
            const midX = (from.x + to.x) / 2 + (to.y - from.y) * 0.15;
            const midY = (from.y + to.y) / 2 - (to.x - from.x) * 0.15;
            return (
              <path
                key={i}
                d={`M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={width}
                opacity={opacity}
              />
            );
          })}
          {/* Nodes */}
          {agentList.map((id) => {
            const pos = positions.get(id);
            if (!pos) return null;
            const pool = agentPoolMap.get(id) ?? '';
            const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
            return (
              <g key={id}>
                <circle cx={pos.x} cy={pos.y} r={10} fill={meta.dotColor} opacity={0.9} />
                <text
                  x={pos.x}
                  y={pos.y + 22}
                  textAnchor="middle"
                  fill="#a1a1aa"
                  fontSize={9}
                  fontFamily="ui-monospace, monospace"
                >
                  @{id}
                </text>
              </g>
            );
          })}
          {/* Edge labels for top edges */}
          {edges.slice(0, 10).map((edge, i) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            if (!from || !to) return null;
            const midX = (from.x + to.x) / 2 + (to.y - from.y) * 0.15;
            const midY = (from.y + to.y) / 2 - (to.x - from.x) * 0.15;
            return (
              <text
                key={`label-${i}`}
                x={midX}
                y={midY - 5}
                textAnchor="middle"
                fill="#71717a"
                fontSize={8}
              >
                {edge.count}
              </text>
            );
          })}
        </svg>
      </div>
      {/* Legend */}
      <div className="flex flex-wrap gap-3 mt-2 justify-center">
        {POOL_ORDER.map((pool) => {
          const meta = POOL_META[pool];
          if (!meta) return null;
          return (
            <div key={pool} className="flex items-center gap-1 text-[10px]">
              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.dotColor }} />
              <span className="text-zinc-500">{meta.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Agent Log Stream
// ---------------------------------------------------------------------------

function AgentLogStream({ agentId, taskId }: { agentId: string; taskId?: string }) {
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Connect to SSE for task events
  useEffect(() => {
    if (!taskId) return;
    const es = new EventSource(`/api/events/task/${taskId}`);
    es.addEventListener('task_event', (e) => {
      try {
        const data = JSON.parse(e.data);
        setEvents((prev) => [...prev.slice(-99), data]);
      } catch { /* ignore */ }
    });
    return () => es.close();
  }, [taskId]);

  // Auto-scroll
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [events.length]);

  // Also fetch recent history for this agent
  const { data: history } = useEventHistory({
    limit: 50,
    refetchInterval: dashboardPollIntervals.detail,
  });

  const filtered = useMemo(() => {
    const hist = (history ?? []).filter((ev) => ev.agent_id === agentId || ev.to === agentId);
    // Merge with live events, deduplicate by timestamp+state
    const seen = new Set(events.map((e) => `${e.timestamp}:${e.state}`));
    const merged = [...hist.filter((h) => !seen.has(`${h.timestamp}:${h.state}`)), ...events];
    return merged.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()).slice(-50);
  }, [history, events, agentId]);

  return (
    <div className="mt-3 pt-3 border-t border-zinc-700/50">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
          Live Activity Stream
        </h4>
        {taskId && (
          <span className="flex items-center gap-1 text-[10px] text-zinc-600">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
            streaming task {taskId.slice(0, 8)}
          </span>
        )}
      </div>
      <div
        ref={scrollRef}
        className="max-h-48 overflow-y-auto space-y-0.5 font-mono text-[11px]"
      >
        {filtered.length === 0 && (
          <PanelPlaceholder
            message="No events yet."
            size="xs"
            centered
            className="py-3"
          />
        )}
        {filtered.map((ev, i) => {
          const isIncoming = ev.to === agentId;
          return (
            <div
              key={`${ev.timestamp}-${i}`}
              className={`flex items-start gap-2 px-2 py-0.5 rounded ${
                isIncoming ? 'bg-blue-500/5' : 'bg-zinc-800/30'
              }`}
            >
              <span className="text-zinc-600 whitespace-nowrap shrink-0">
                {new Date(ev.timestamp).toLocaleTimeString()}
              </span>
              <span className={isIncoming ? 'text-blue-400' : 'text-amber-400'}>
                {isIncoming ? '←' : '→'}
              </span>
              <span className={STATE_COLOR[ev.state] ?? 'text-zinc-400'}>
                {ev.state.replace(/_/g, ' ')}
              </span>
              {ev.detail && (
                <span className="text-zinc-600 truncate">{ev.detail}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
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
  const totalTasks = agents.reduce((sum, a) => sum + (metricsMap.get(a.agent_id)?.total_tasks ?? 0), 0);
  const totalCompleted = agents.reduce((sum, a) => sum + (metricsMap.get(a.agent_id)?.tasks_completed ?? 0), 0);
  const totalTokens = agents.reduce((sum, a) => sum + (metricsMap.get(a.agent_id)?.tokens_used ?? 0), 0);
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
}: {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
}) {
  const amendAttempts = useMemo(() => {
    if (!currentTask) return 0;
    return countAmendAttempts(
      recentEvents.filter((ev) => ev.task_id === currentTask.id),
    );
  }, [currentTask, recentEvents]);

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

      {/* Current task with progress */}
      {currentTask && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Current Task
          </h4>
          <div className="p-2.5 rounded bg-zinc-800/80 border border-zinc-700/50">
            <div className="text-sm text-zinc-200 truncate">{currentTask.title}</div>
            <div className="flex items-center gap-3 mt-2">
              <PipelineProgress task={currentTask} />
              <span className={`text-xs ${STATE_COLOR[parseTaskState(currentTask.state)] ?? 'text-zinc-500'}`}>
                {parseTaskState(currentTask.state).replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex items-center gap-3 mt-1.5 text-xs text-zinc-500">
              <span title="Token burn rate">{burnRate(currentTask)} tok</span>
              <span>{formatTokens(currentTask.tokens_used)} total</span>
              <span>{relativeTime(currentTask.updated_at)}</span>
              {amendAttempts > 0 && (
                <span className="text-yellow-400" title="Amend attempts">
                  {amendAttempts} amend{amendAttempts > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recent task history with mini success chart */}
      {recentTasks.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Recent Tasks
            {/* Mini success/fail indicators */}
            <span className="ml-2 inline-flex gap-0.5">
              {recentTasks.slice(0, 10).map((task, i) => {
                const s = parseTaskState(task.state);
                const color = ['merged', 'verified', 'closed'].includes(s)
                  ? 'bg-emerald-400'
                  : s === 'cancelled'
                    ? 'bg-red-400'
                    : 'bg-zinc-600';
                return <span key={i} className={`w-1.5 h-1.5 rounded-full ${color}`} title={`${task.title}: ${s}`} />;
              })}
            </span>
          </h4>
          <div className="space-y-1">
            {recentTasks.slice(0, 5).map((task) => (
              <div
                key={task.id}
                className="flex items-center gap-2 text-xs px-2 py-1.5 rounded bg-zinc-800/50"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    ['merged', 'verified', 'closed'].includes(parseTaskState(task.state))
                      ? 'bg-emerald-500'
                      : parseTaskState(task.state) === 'cancelled'
                        ? 'bg-red-500'
                        : 'bg-zinc-500'
                  }`}
                />
                <span className="text-zinc-300 truncate flex-1">{task.title}</span>
                <span className={STATE_COLOR[parseTaskState(task.state)] ?? 'text-zinc-500'}>
                  {parseTaskState(task.state).replace(/_/g, ' ')}
                </span>
                <span className="text-zinc-600 whitespace-nowrap">{relativeTime(task.updated_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Agent Log Stream */}
      <AgentLogStream
        agentId={agent.agent_id}
        taskId={currentTask?.id}
      />

      {/* Empty state */}
      {!metrics && recentTasks.length === 0 && recentEvents.length === 0 && (
        <PanelPlaceholder
          message="No activity recorded yet."
          size="xs"
          centered
          className="py-2"
        />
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
  lastActive,
  isExpanded,
  onToggle,
  isHighlighted,
}: {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
  lastActive: string | null;
  isExpanded: boolean;
  onToggle: () => void;
  isHighlighted?: boolean;
}) {
  const poolMeta = POOL_META[agent.pool] ?? FALLBACK_POOL_META;
  const isBusy = !!currentTask;

  return (
    <div
      className={`p-3 rounded-lg border transition-all duration-200 cursor-pointer ${poolMeta.bg} ${poolMeta.border} ${
        isExpanded ? 'col-span-full' : ''
      } ${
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
            {isBusy ? 'busy' : lastActive ? `idle ${relativeTimeSince(lastActive)}` : 'idle'}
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

      {/* Current task summary with progress (collapsed view) */}
      {!isExpanded && currentTask && (
        <div className="mt-1.5 pl-[18px] space-y-1">
          <div className="flex items-center gap-2">
            <PipelineProgress task={currentTask} />
            <span className="text-xs text-zinc-400 truncate">{currentTask.title}</span>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-zinc-600">
            <span>{burnRate(currentTask)} tok</span>
            <span>{formatTokens(currentTask.tokens_used)} total</span>
          </div>
        </div>
      )}

      {/* Compact metrics row (collapsed, mobile) */}
      {!isExpanded && !currentTask && metrics && metrics.total_tasks > 0 && (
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
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filter/Sort toolbar
// ---------------------------------------------------------------------------

function Toolbar({
  filter,
  setFilter,
  sort,
  setSort,
  viewTab,
  setViewTab,
  busyCount,
  totalCount,
}: {
  filter: FilterMode;
  setFilter: (f: FilterMode) => void;
  sort: SortMode;
  setSort: (s: SortMode) => void;
  viewTab: ViewTab;
  setViewTab: (t: ViewTab) => void;
  busyCount: number;
  totalCount: number;
}) {
  return (
    <div className="flex items-center justify-between flex-wrap gap-2">
      <div className="flex items-center gap-2">
        {/* View tabs */}
        <div className="flex bg-zinc-800 rounded-lg p-0.5">
          {[
            { key: 'grid' as ViewTab, label: 'Grid' },
            { key: 'heatmap' as ViewTab, label: 'Heatmap' },
            { key: 'comms' as ViewTab, label: 'Comms' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setViewTab(tab.key)}
              className={`px-3 py-1 text-xs rounded-md transition-colors ${
                viewTab === tab.key
                  ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Filter */}
        <div className="flex bg-zinc-800 rounded-lg p-0.5 ml-2">
          {[
            { key: 'all' as FilterMode, label: `All (${totalCount})` },
            { key: 'busy' as FilterMode, label: `Busy (${busyCount})` },
            { key: 'idle' as FilterMode, label: `Idle (${totalCount - busyCount})` },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                filter === f.key
                  ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sort */}
      <div className="flex items-center gap-1 text-xs text-zinc-500">
        <span>Sort:</span>
        {[
          { key: 'name' as SortMode, label: 'Name' },
          { key: 'tasks' as SortMode, label: 'Tasks' },
          { key: 'tokens' as SortMode, label: 'Tokens' },
          { key: 'rate' as SortMode, label: 'Success' },
        ].map((s) => (
          <button
            key={s.key}
            onClick={() => setSort(s.key)}
            className={`px-2 py-0.5 rounded transition-colors ${
              sort === s.key
                ? 'bg-zinc-700 text-zinc-200'
                : 'hover:text-zinc-300'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main AgentView
// ---------------------------------------------------------------------------

export function AgentView({ taskId }: { taskId?: string | null }) {
  const [expandedAgent, setExpandedAgent] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sort, setSort] = useState<SortMode>('name');
  const [viewTab, setViewTab] = useState<ViewTab>('grid');

  // Fetch agents, tasks, and event history on an auto-refresh loop
  const {
    data: agents,
    isLoading: isAgentsLoading,
    error: agentsError,
  } = useAgents({ refetchInterval: dashboardPollIntervals.default });

  const {
    data: tasks,
    error: tasksError,
  } = useTasks({ refetchInterval: dashboardPollIntervals.default });

  const {
    data: eventHistory,
    error: eventHistoryError,
  } = useEventHistory({ limit: 500, refetchInterval: dashboardPollIntervals.default });

  const agentIds = useMemo(() => (agents ?? []).map((a) => a.agent_id), [agents]);

  const { data: allMetrics } = useQuery({
    queryKey: dashboardQueryKeys.agentMetrics(agentIds),
    queryFn: async () => {
      if (agentIds.length === 0) return [];
      const results = await Promise.allSettled(
        agentIds.map((id) => api.getAgentMetrics(id.replace(/^@/, ''))),
      );
      return results
        .filter((r): r is PromiseFulfilledResult<AgentMetrics> => r.status === 'fulfilled')
        .map((r) => r.value);
    },
    refetchInterval: dashboardPollIntervals.metrics,
    enabled: agentIds.length > 0,
    retry: dashboardRetryPolicy.metrics,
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
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return map;
  }, [tasks]);

  const agentEventsMap = useMemo(() => {
    const map = new Map<string, HistoryEvent[]>();
    for (const ev of eventHistory ?? []) {
      const id = ev.agent_id?.replace(/^@/, '');
      if (!id) continue;
      const list = map.get(id) ?? [];
      list.push(ev);
      map.set(id, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }
    return map;
  }, [eventHistory]);

  // Last active timestamp per agent
  const lastActiveMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const [agentId, events] of agentEventsMap) {
      if (events.length > 0) {
        map.set(agentId, events[0].timestamp); // already sorted desc
      }
    }
    return map;
  }, [agentEventsMap]);

  const busyAgents = useMemo(() => new Set(agentTaskMap.keys()), [agentTaskMap]);

  const selectedTaskAgent = useMemo(() => {
    if (!taskId || !tasks) return null;
    const task = tasks.find((t) => t.id === taskId);
    return task?.agent?.replace(/^@/, '') ?? null;
  }, [taskId, tasks]);

  // Group agents by pool
  const grouped = useMemo(() => {
    const groups: Array<{ pool: string; agents: Agent[] }> = [];
    const poolMap = new Map<string, Agent[]>();

    for (const agent of agents ?? []) {
      const list = poolMap.get(agent.pool) ?? [];
      list.push(agent);
      poolMap.set(agent.pool, list);
    }

    for (const pool of POOL_ORDER) {
      const poolAgents = poolMap.get(pool);
      if (poolAgents) {
        groups.push({ pool, agents: poolAgents });
        poolMap.delete(pool);
      }
    }
    for (const [pool, poolAgents] of poolMap) {
      groups.push({ pool, agents: poolAgents });
    }

    return groups;
  }, [agents]);

  // Filtered and sorted grouped agents
  const filteredGrouped = useMemo(() => {
    return grouped.map(({ pool, agents: poolAgents }) => {
      let filtered_agents = poolAgents;

      // Filter
      if (filter === 'busy') {
        filtered_agents = filtered_agents.filter((a) => busyAgents.has(a.agent_id));
      } else if (filter === 'idle') {
        filtered_agents = filtered_agents.filter((a) => !busyAgents.has(a.agent_id));
      }

      // Sort
      filtered_agents = [...filtered_agents].sort((a, b) => {
        switch (sort) {
          case 'tasks':
            return (metricsMap.get(b.agent_id)?.total_tasks ?? 0) - (metricsMap.get(a.agent_id)?.total_tasks ?? 0);
          case 'tokens':
            return (metricsMap.get(b.agent_id)?.tokens_used ?? 0) - (metricsMap.get(a.agent_id)?.tokens_used ?? 0);
          case 'rate':
            return (metricsMap.get(b.agent_id)?.success_rate ?? 0) - (metricsMap.get(a.agent_id)?.success_rate ?? 0);
          default:
            return a.agent_id.localeCompare(b.agent_id);
        }
      });

      return { pool, agents: filtered_agents };
    }).filter(({ agents: a }) => a.length > 0);
  }, [grouped, filter, sort, busyAgents, metricsMap]);

  const toggleAgent = useCallback(
    (agentId: string) => {
      setExpandedAgent((prev) => (prev === agentId ? null : agentId));
    },
    [],
  );

  const totalAgents = agents?.length ?? 0;
  const totalBusy = busyAgents.size;

  if (isAgentsLoading) {
    return <AgentViewLoadingShell />;
  }

  if (agentsError) {
    return (
      <div className="p-4 space-y-4 overflow-y-auto">
        <h2 className="text-lg font-semibold text-zinc-100">Agents</h2>
        <StatusNotice
          tone="error"
          message={`Failed to load agents: ${getErrorMessage(agentsError, 'Unknown error')}`}
          size="sm"
        />
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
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

      {/* Toolbar */}
      <Toolbar
        filter={filter}
        setFilter={setFilter}
        sort={sort}
        setSort={setSort}
        viewTab={viewTab}
        setViewTab={setViewTab}
        busyCount={totalBusy}
        totalCount={totalAgents}
      />

      {tasksError && (
        <StatusNotice
          tone="error"
          message={`Failed to load tasks: ${getErrorMessage(tasksError, 'Unknown error')}`}
          size="sm"
        />
      )}

      {eventHistoryError && (
        <StatusNotice
          tone="error"
          message={`Failed to load agent history: ${getErrorMessage(eventHistoryError, 'Unknown error')}`}
          size="sm"
        />
      )}

      {/* Views */}
      {viewTab === 'heatmap' && (
        <PoolHeatmap
          grouped={grouped}
          metricsMap={metricsMap}
          busyAgents={busyAgents}
          agentTaskMap={agentTaskMap}
          agentEventsMap={agentEventsMap}
        />
      )}

      {viewTab === 'comms' && (
        <CommunicationGraph
          agents={agents ?? []}
          eventHistory={eventHistory ?? []}
        />
      )}

      {/* Grid view (default) — also shown below heatmap/comms */}
      {filteredGrouped.map(({ pool, agents: poolAgents }) => {
        const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
        return (
          <div key={pool}>
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className={`text-xs font-semibold uppercase tracking-wider ${meta.text}`}>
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

            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2">
              {poolAgents.map((agent) => (
                <AgentCard
                  key={agent.agent_id}
                  agent={agent}
                  metrics={metricsMap.get(agent.agent_id)}
                  currentTask={agentTaskMap.get(agent.agent_id)}
                  recentTasks={agentHistoryMap.get(agent.agent_id) ?? []}
                  recentEvents={agentEventsMap.get(agent.agent_id) ?? []}
                  lastActive={lastActiveMap.get(agent.agent_id) ?? null}
                  isExpanded={expandedAgent === agent.agent_id}
                  onToggle={() => toggleAgent(agent.agent_id)}
                  isHighlighted={selectedTaskAgent === agent.agent_id}
                />
              ))}
            </div>
          </div>
        );
      })}

      {/* Empty states */}
      {totalAgents === 0 && (
        <div className="py-12 text-center space-y-1">
          <PanelPlaceholder
            message="No agents registered."
            size="sm"
          />
          <PanelPlaceholder
            message="Agents will appear here once the swarm daemon is running."
            size="xs"
          />
        </div>
      )}
      {totalAgents > 0 && filteredGrouped.length === 0 && (
        <div className="py-8 text-center">
          <PanelPlaceholder
            message={`No agents match filter "${filter}".`}
            size="sm"
          />
        </div>
      )}
    </div>
  );
}
