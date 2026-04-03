import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, AgentMetrics, HistoryEvent, Task } from '../../api/client';
import { PanelPlaceholder } from '../../components/PanelPlaceholder';
import { StatusNotice } from '../../components/StatusNotice';
import { dashboardPollIntervals } from '../../hooks/dashboardQueryConfig';
import { useEventHistory } from '../../hooks/useDashboardData';
import { getErrorMessage } from '../../utils/errors';
import type { AgentGroup, FilterMode, SortMode, ViewTab } from './state';
import {
  FALLBACK_POOL_META,
  POOL_META,
  POOL_ORDER,
  STATE_COLOR,
  burnRate,
  countAmendAttempts,
  formatRate,
  formatTokens,
  normalizeTaskState,
  relativeTime,
  relativeTimeSince,
  stageIndex,
} from './state';

interface PoolHeatmapProps {
  grouped: AgentGroup[];
  metricsMap: Map<string, AgentMetrics>;
  busyAgents: Set<string>;
  agentTaskMap: Map<string, Task>;
  agentEventsMap: Map<string, HistoryEvent[]>;
}

interface CommunicationGraphProps {
  agents: Agent[];
  eventHistory: HistoryEvent[];
}

interface PoolSummaryProps {
  agents: Agent[];
  metricsMap: Map<string, AgentMetrics>;
  busyAgents: Set<string>;
}

interface AgentDetailProps {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
}

interface AgentCardProps {
  agent: Agent;
  metrics: AgentMetrics | undefined;
  currentTask: Task | undefined;
  recentTasks: Task[];
  recentEvents: HistoryEvent[];
  lastActive: string | null;
  isExpanded: boolean;
  onToggle: () => void;
  isHighlighted?: boolean;
}

interface ToolbarProps {
  filter: FilterMode;
  setFilter: (filter: FilterMode) => void;
  sort: SortMode;
  setSort: (sort: SortMode) => void;
  viewTab: ViewTab;
  setViewTab: (tab: ViewTab) => void;
  busyCount: number;
  totalCount: number;
}

interface AgentViewHeaderProps {
  totalBusy: number;
  totalAgents: number;
  selectedTaskAgent: string | null;
}

export function AgentViewLoadingShell() {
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

function ActivitySparkline({ events, accent }: { events: HistoryEvent[]; accent: string }) {
  const now = useMemo(() => {
    if (events.length === 0) return 0;
    return Math.max(...events.map((event) => new Date(event.timestamp).getTime()));
  }, [events]);
  const bucketMs = 2 * 60 * 1000;
  const bucketCount = 15;
  const bins = new Array(bucketCount).fill(0);

  for (const event of events) {
    const age = now === 0 ? Number.POSITIVE_INFINITY : now - new Date(event.timestamp).getTime();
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
      {bins.map((count, index) => (
        <div
          key={index}
          className={`w-1 rounded-sm transition-all duration-300 ${
            count > 0 ? (barColor[accent] ?? 'bg-zinc-500') : 'bg-zinc-700/50'
          }`}
          style={{ height: count > 0 ? `${Math.max(20, (count / max) * 100)}%` : '12%' }}
        />
      ))}
    </div>
  );
}

function PipelineProgress({ task }: { task: Task }) {
  const idx = stageIndex(task.state);

  return (
    <div className="flex items-center gap-0.5" title={`Stage: ${normalizeTaskState(task.state)}`}>
      {[
        { key: 'created', label: 'Created' },
        { key: 'assigned', label: 'Assigned' },
        { key: 'in_progress', label: 'Working' },
        { key: 'in_review', label: 'Review' },
        { key: 'approved', label: 'Approved' },
        { key: 'merged', label: 'Merged' },
        { key: 'verified', label: 'Verified' },
        { key: 'closed', label: 'Closed' },
      ].map((stage, index) => {
        const isActive = index === idx;
        const isPast = index < idx;
        return (
          <div
            key={stage.key}
            className={`h-1.5 rounded-full transition-all ${
              index < 3 ? 'w-3' : 'w-2'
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

export function PoolHeatmap({
  grouped,
  metricsMap,
  busyAgents,
  agentTaskMap,
  agentEventsMap,
}: PoolHeatmapProps) {
  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-4">
      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Pool Health Overview</h3>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {grouped.map(({ pool, agents }) => {
          const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
          const busyCount = agents.filter((agent) => busyAgents.has(agent.agent_id)).length;
          const utilization = agents.length > 0 ? busyCount / agents.length : 0;
          const totalTokens = agents.reduce((sum, agent) => sum + (metricsMap.get(agent.agent_id)?.tokens_used ?? 0), 0);
          const totalTasks = agents.reduce((sum, agent) => sum + (metricsMap.get(agent.agent_id)?.total_tasks ?? 0), 0);
          const totalEvents = agents.reduce((sum, agent) => sum + (agentEventsMap.get(agent.agent_id)?.length ?? 0), 0);

          const heatBg =
            utilization >= 0.75
              ? 'bg-red-500/20 border-red-500/40'
              : utilization >= 0.5
                ? 'bg-amber-500/15 border-amber-500/30'
                : utilization > 0
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-zinc-800/50 border-zinc-700/50';

          return (
            <div key={pool} className={`rounded-lg border p-3 ${heatBg}`}>
              <div className={`text-xs font-semibold ${meta.text} mb-2`}>{meta.label}</div>
              <div className="h-2 rounded-full bg-zinc-800 mb-2">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    utilization >= 0.75 ? 'bg-red-400' : utilization >= 0.5 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.max(utilization * 100, utilization > 0 ? 8 : 0)}%` }}
                />
              </div>
              <div className="flex gap-1 mb-2">
                {agents.map((agent) => {
                  const isBusy = busyAgents.has(agent.agent_id);
                  const task = agentTaskMap.get(agent.agent_id);
                  return (
                    <div
                      key={agent.agent_id}
                      className={`w-3 h-3 rounded-full border ${
                        isBusy
                          ? 'bg-amber-400 border-amber-500 animate-pulse'
                          : 'bg-zinc-700 border-zinc-600'
                      }`}
                      title={`@${agent.agent_id}${task ? `: ${task.title}` : ''}`}
                    />
                  );
                })}
              </div>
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

export function CommunicationGraph({ agents, eventHistory }: CommunicationGraphProps) {
  const edges = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of eventHistory) {
      const from = event.agent_id?.replace(/^@/, '');
      const to = event.to?.replace(/^@/, '');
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
      .slice(0, 30);
  }, [eventHistory]);

  const agentList = useMemo(() => agents.map((agent) => agent.agent_id), [agents]);
  const agentPoolMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const agent of agents) {
      map.set(agent.agent_id, agent.pool);
    }
    return map;
  }, [agents]);

  const cx = 300;
  const cy = 220;
  const radius = 180;

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    agentList.forEach((id, index) => {
      const angle = (index / agentList.length) * 2 * Math.PI - Math.PI / 2;
      map.set(id, {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
      });
    });
    return map;
  }, [agentList]);

  const maxWeight = Math.max(...edges.map((edge) => edge.count), 1);

  if (agents.length === 0) {
    return <PanelPlaceholder message="No agents to display." size="sm" centered className="h-64" />;
  }

  return (
    <div className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-4">
      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3">Agent Communication</h3>
      <div className="flex justify-center overflow-auto">
        <svg width={600} height={440} className="select-none">
          {edges.map((edge, index) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            if (!from || !to) return null;
            const opacity = 0.15 + (edge.count / maxWeight) * 0.65;
            const width = 0.5 + (edge.count / maxWeight) * 3;
            const midX = (from.x + to.x) / 2 + (to.y - from.y) * 0.15;
            const midY = (from.y + to.y) / 2 - (to.x - from.x) * 0.15;
            return (
              <path
                key={index}
                d={`M ${from.x} ${from.y} Q ${midX} ${midY} ${to.x} ${to.y}`}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={width}
                opacity={opacity}
              />
            );
          })}

          {agentList.map((id) => {
            const position = positions.get(id);
            if (!position) return null;
            const pool = agentPoolMap.get(id) ?? '';
            const meta = POOL_META[pool] ?? FALLBACK_POOL_META;
            return (
              <g key={id}>
                <circle cx={position.x} cy={position.y} r={10} fill={meta.dotColor} opacity={0.9} />
                <text
                  x={position.x}
                  y={position.y + 22}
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

          {edges.slice(0, 10).map((edge, index) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            if (!from || !to) return null;
            const midX = (from.x + to.x) / 2 + (to.y - from.y) * 0.15;
            const midY = (from.y + to.y) / 2 - (to.x - from.x) * 0.15;
            return (
              <text
                key={`label-${index}`}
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

function AgentLogStream({ agentId, taskId }: { agentId: string; taskId?: string }) {
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!taskId) return;
    const eventSource = new EventSource(`/api/events/task/${taskId}`);
    eventSource.addEventListener('task_event', (event) => {
      try {
        const data = JSON.parse(event.data);
        setEvents((prev) => [...prev.slice(-99), data]);
      } catch {
        // ignore malformed events
      }
    });
    return () => eventSource.close();
  }, [taskId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [events.length]);

  const { data: history } = useEventHistory({
    limit: 50,
    refetchInterval: dashboardPollIntervals.detail,
  });

  const filtered = useMemo(() => {
    const historical = (history ?? []).filter((event) => event.agent_id === agentId || event.to === agentId);
    const seen = new Set(events.map((event) => `${event.timestamp}:${event.state}`));
    const merged = [...historical.filter((event) => !seen.has(`${event.timestamp}:${event.state}`)), ...events];
    return merged
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      .slice(-50);
  }, [agentId, events, history]);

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
      <div ref={scrollRef} className="max-h-48 overflow-y-auto space-y-0.5 font-mono text-[11px]">
        {filtered.length === 0 && (
          <PanelPlaceholder message="No events yet." size="xs" centered className="py-3" />
        )}
        {filtered.map((event, index) => {
          const isIncoming = event.to === agentId;
          return (
            <div
              key={`${event.timestamp}-${index}`}
              className={`flex items-start gap-2 px-2 py-0.5 rounded ${
                isIncoming ? 'bg-blue-500/5' : 'bg-zinc-800/30'
              }`}
            >
              <span className="text-zinc-600 whitespace-nowrap shrink-0">
                {new Date(event.timestamp).toLocaleTimeString()}
              </span>
              <span className={isIncoming ? 'text-blue-400' : 'text-amber-400'}>
                {isIncoming ? '←' : '→'}
              </span>
              <span className={STATE_COLOR[event.state] ?? 'text-zinc-400'}>
                {event.state.replace(/_/g, ' ')}
              </span>
              {event.detail && <span className="text-zinc-600 truncate">{event.detail}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PoolSummary({ agents, metricsMap, busyAgents }: PoolSummaryProps) {
  const totalTasks = agents.reduce((sum, agent) => sum + (metricsMap.get(agent.agent_id)?.total_tasks ?? 0), 0);
  const totalCompleted = agents.reduce((sum, agent) => sum + (metricsMap.get(agent.agent_id)?.tasks_completed ?? 0), 0);
  const totalTokens = agents.reduce((sum, agent) => sum + (metricsMap.get(agent.agent_id)?.tokens_used ?? 0), 0);
  const rates = agents
    .map((agent) => metricsMap.get(agent.agent_id)?.success_rate)
    .filter((rate): rate is number => rate != null && !Number.isNaN(rate));
  const avgRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const busyCount = agents.filter((agent) => busyAgents.has(agent.agent_id)).length;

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

function MetricCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2 rounded bg-zinc-800/60">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-sm font-medium text-zinc-200 mt-0.5">{value}</div>
    </div>
  );
}

function AgentDetail({
  agent,
  metrics,
  currentTask,
  recentTasks,
  recentEvents,
}: AgentDetailProps) {
  const amendAttempts = useMemo(() => {
    if (!currentTask) return 0;
    return countAmendAttempts(recentEvents.filter((event) => event.task_id === currentTask.id));
  }, [currentTask, recentEvents]);

  return (
    <div className="mt-3 pt-3 border-t border-zinc-700/50 space-y-4">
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

      {currentTask && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Current Task
          </h4>
          <div className="p-2.5 rounded bg-zinc-800/80 border border-zinc-700/50">
            <div className="text-sm text-zinc-200 truncate">{currentTask.title}</div>
            <div className="flex items-center gap-3 mt-2">
              <PipelineProgress task={currentTask} />
              <span className={STATE_COLOR[normalizeTaskState(currentTask.state)] ?? 'text-zinc-500'}>
                {normalizeTaskState(currentTask.state).replace(/_/g, ' ')}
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

      {recentTasks.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-1.5">
            Recent Tasks
            <span className="ml-2 inline-flex gap-0.5">
              {recentTasks.slice(0, 10).map((task, index) => {
                const state = normalizeTaskState(task.state);
                const color = ['merged', 'verified', 'closed'].includes(state)
                  ? 'bg-emerald-400'
                  : state === 'cancelled'
                    ? 'bg-red-400'
                    : 'bg-zinc-600';
                return (
                  <span
                    key={index}
                    className={`w-1.5 h-1.5 rounded-full ${color}`}
                    title={`${task.title}: ${state}`}
                  />
                );
              })}
            </span>
          </h4>
          <div className="space-y-1">
            {recentTasks.slice(0, 5).map((task) => {
              const state = normalizeTaskState(task.state);
              return (
                <div
                  key={task.id}
                  className="flex items-center gap-2 text-xs px-2 py-1.5 rounded bg-zinc-800/50"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                      ['merged', 'verified', 'closed'].includes(state)
                        ? 'bg-emerald-500'
                        : state === 'cancelled'
                          ? 'bg-red-500'
                          : 'bg-zinc-500'
                    }`}
                  />
                  <span className="text-zinc-300 truncate flex-1">{task.title}</span>
                  <span className={STATE_COLOR[state] ?? 'text-zinc-500'}>
                    {state.replace(/_/g, ' ')}
                  </span>
                  <span className="text-zinc-600 whitespace-nowrap">{relativeTime(task.updated_at)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <AgentLogStream agentId={agent.agent_id} taskId={currentTask?.id} />

      {!metrics && recentTasks.length === 0 && recentEvents.length === 0 && (
        <PanelPlaceholder message="No activity recorded yet." size="xs" centered className="py-2" />
      )}
    </div>
  );
}

export function AgentCard({
  agent,
  metrics,
  currentTask,
  recentTasks,
  recentEvents,
  lastActive,
  isExpanded,
  onToggle,
  isHighlighted,
}: AgentCardProps) {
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

      {!isExpanded && !currentTask && metrics && metrics.total_tasks > 0 && (
        <div className="mt-1.5 pl-[18px] flex items-center gap-3 text-xs text-zinc-500 sm:hidden">
          <span>{metrics.tasks_completed} done</span>
          <span>{formatRate(metrics.success_rate)}</span>
          {metrics.tokens_used > 0 && <span>{formatTokens(metrics.tokens_used)} tok</span>}
        </div>
      )}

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

export function Toolbar({
  filter,
  setFilter,
  sort,
  setSort,
  viewTab,
  setViewTab,
  busyCount,
  totalCount,
}: ToolbarProps) {
  return (
    <div className="flex items-center justify-between flex-wrap gap-2">
      <div className="flex items-center gap-2">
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

        <div className="flex bg-zinc-800 rounded-lg p-0.5 ml-2">
          {[
            { key: 'all' as FilterMode, label: `All (${totalCount})` },
            { key: 'busy' as FilterMode, label: `Busy (${busyCount})` },
            { key: 'idle' as FilterMode, label: `Idle (${totalCount - busyCount})` },
          ].map((mode) => (
            <button
              key={mode.key}
              onClick={() => setFilter(mode.key)}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                filter === mode.key
                  ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1 text-xs text-zinc-500">
        <span>Sort:</span>
        {[
          { key: 'name' as SortMode, label: 'Name' },
          { key: 'tasks' as SortMode, label: 'Tasks' },
          { key: 'tokens' as SortMode, label: 'Tokens' },
          { key: 'rate' as SortMode, label: 'Success' },
        ].map((mode) => (
          <button
            key={mode.key}
            onClick={() => setSort(mode.key)}
            className={`px-2 py-0.5 rounded transition-colors ${
              sort === mode.key
                ? 'bg-zinc-700 text-zinc-200'
                : 'hover:text-zinc-300'
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AgentViewHeader({
  totalBusy,
  totalAgents,
  selectedTaskAgent,
}: AgentViewHeaderProps) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <h2 className="text-lg font-semibold text-zinc-100">
          Agents
          {selectedTaskAgent && (
            <span className="text-xs text-zinc-500 font-normal ml-2">
              highlighting @{selectedTaskAgent}
            </span>
          )}
        </h2>
        <p className="text-xs text-zinc-500 mt-0.5">
          {totalBusy} of {totalAgents} agents active · auto-refreshing every 5s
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
  );
}

export function AgentViewQueryErrors({
  tasksError,
  eventHistoryError,
}: {
  tasksError: unknown;
  eventHistoryError: unknown;
}) {
  return (
    <>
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
    </>
  );
}
