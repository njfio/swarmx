import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Agent, type AgentMetrics, type HistoryEvent, type RecoverySummary, type Task } from '../../api/client';
import {
  dashboardPollIntervals,
  dashboardQueryKeys,
  dashboardRetryPolicy,
} from '../../hooks/dashboardQueryConfig';
import { useAgents, useEventHistory, useRecoverySummary, useTasks } from '../../hooks/useDashboardData';
import { parseTaskState as parseTaskStateValue } from '../../utils/taskState';

export const POOL_ORDER = [
  'orchestration',
  'planning',
  'execution',
  'specialist',
  'assurance',
  'delivery',
  'evolve',
] as const;

export const POOL_META: Record<
  string,
  {
    label: string;
    description: string;
    accent: string;
    bg: string;
    border: string;
    text: string;
    ring: string;
    hoverBorder: string;
    dotColor: string;
  }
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

export const FALLBACK_POOL_META = {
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

export const STATE_COLOR: Record<string, string> = {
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

export type FilterMode = 'all' | 'busy' | 'idle';
export type SortMode = 'name' | 'tasks' | 'tokens' | 'rate';
export type ViewTab = 'grid' | 'heatmap' | 'comms';

export interface AgentGroup {
  pool: string;
  agents: Agent[];
}

export interface AgentViewData {
  agents: Agent[] | undefined;
  eventHistory: HistoryEvent[] | undefined;
  isAgentsLoading: boolean;
  agentsError: unknown;
  tasksError: unknown;
  eventHistoryError: unknown;
  recoverySummary: RecoverySummary | undefined;
  recoverySummaryError: unknown;
  metricsMap: Map<string, AgentMetrics>;
  agentTaskMap: Map<string, Task>;
  agentHistoryMap: Map<string, Task[]>;
  agentEventsMap: Map<string, HistoryEvent[]>;
  lastActiveMap: Map<string, string>;
  busyAgents: Set<string>;
  grouped: AgentGroup[];
  filteredGrouped: AgentGroup[];
  selectedTaskAgent: string | null;
  totalAgents: number;
  totalBusy: number;
}


export interface RecoveryVerdict {
  label: string;
  tone: 'healthy' | 'recovering' | 'needs_attention';
  summary: string;
}

export function deriveRecoveryVerdict(summary: RecoverySummary): RecoveryVerdict {
  if (summary.current_manual_intervention_tasks > 0) {
    return {
      label: 'Needs intervention',
      tone: 'needs_attention',
      summary: `${summary.current_manual_intervention_tasks} task(s) still require human attention.`,
    };
  }

  if (summary.current_retrying_tasks > 0 || summary.current_blocked_tasks > 0) {
    return {
      label: 'Recovering',
      tone: 'recovering',
      summary: `${summary.current_retrying_tasks} retrying / ${summary.current_blocked_tasks} blocked task(s) are still active.`,
    };
  }

  return {
    label: 'Healthy under load',
    tone: 'healthy',
    summary: `${summary.retry_resumed_count} retries resumed and ${summary.unblocked_count} tasks unblocked in the current window.`,
  };
}
export function normalizeTaskState(state: string): string {
  const parsed = parseTaskStateValue(state);
  if (parsed.normalized.startsWith('amending_')) {
    return 'amending';
  }
  return parsed.normalized;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(0)}%`;
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function relativeTimeSince(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function burnRate(task: Task): string {
  const elapsed = (Date.now() - new Date(task.created_at).getTime()) / 60_000;
  if (elapsed < 1) return '--';
  const rate = task.tokens_used / elapsed;
  if (rate >= 1000) return `${(rate / 1000).toFixed(1)}k/m`;
  return `${Math.round(rate)}/m`;
}

export function stageIndex(state: string): number {
  const normalizedState = normalizeTaskState(state);
  if (normalizedState === 'amending') return 2;
  const idx = PIPELINE_STAGES.findIndex((stage) => stage.key === normalizedState);
  return idx >= 0 ? idx : -1;
}

export function countAmendAttempts(events: HistoryEvent[]): number {
  return events.filter((event) => event.state.startsWith('amending')).length;
}

export function useAgentViewData({
  taskId,
  filter,
  sort,
}: {
  taskId?: string | null;
  filter: FilterMode;
  sort: SortMode;
}): AgentViewData {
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

  const {
    data: recoverySummary,
    error: recoverySummaryError,
  } = useRecoverySummary({ limit: 5000, refetchInterval: dashboardPollIntervals.default });

  const agentIds = useMemo(() => (agents ?? []).map((agent) => agent.agent_id), [agents]);

  const { data: allMetrics } = useQuery({
    queryKey: dashboardQueryKeys.agentMetrics(agentIds),
    queryFn: async () => {
      if (agentIds.length === 0) return [];
      const results = await Promise.allSettled(
        agentIds.map((agentId) => api.getAgentMetrics(agentId.replace(/^@/, ''))),
      );
      return results
        .filter((result): result is PromiseFulfilledResult<AgentMetrics> => result.status === 'fulfilled')
        .map((result) => result.value);
    },
    refetchInterval: dashboardPollIntervals.metrics,
    enabled: agentIds.length > 0,
    retry: dashboardRetryPolicy.metrics,
  });

  const metricsMap = useMemo(() => {
    const map = new Map<string, AgentMetrics>();
    for (const metrics of allMetrics ?? []) {
      map.set(metrics.agent_id, metrics);
    }
    return map;
  }, [allMetrics]);

  const agentTaskMap = useMemo(() => {
    const map = new Map<string, Task>();
    for (const task of tasks ?? []) {
      if (!task.agent) continue;
      const agentName = task.agent.replace(/^@/, '');
      if (ACTIVE_TASK_STATES.has(normalizeTaskState(task.state))) {
        map.set(agentName, task);
      }
    }
    return map;
  }, [tasks]);

  const agentHistoryMap = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks ?? []) {
      if (!task.agent) continue;
      const agentName = task.agent.replace(/^@/, '');
      if (!ACTIVE_TASK_STATES.has(normalizeTaskState(task.state))) {
        const list = map.get(agentName) ?? [];
        list.push(task);
        map.set(agentName, list);
      }
    }
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return map;
  }, [tasks]);

  const agentEventsMap = useMemo(() => {
    const map = new Map<string, HistoryEvent[]>();
    for (const event of eventHistory ?? []) {
      const agentId = event.agent_id?.replace(/^@/, '');
      if (!agentId) continue;
      const list = map.get(agentId) ?? [];
      list.push(event);
      map.set(agentId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }
    return map;
  }, [eventHistory]);

  const lastActiveMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const [agentId, events] of agentEventsMap) {
      if (events.length > 0) {
        map.set(agentId, events[0].timestamp);
      }
    }
    return map;
  }, [agentEventsMap]);

  const busyAgents = useMemo(() => new Set(agentTaskMap.keys()), [agentTaskMap]);

  const selectedTaskAgent = useMemo(() => {
    if (!taskId || !tasks) return null;
    const task = tasks.find((item) => item.id === taskId);
    return task?.agent?.replace(/^@/, '') ?? null;
  }, [taskId, tasks]);

  const grouped = useMemo(() => {
    const groups: AgentGroup[] = [];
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

  const filteredGrouped = useMemo(() => {
    return grouped
      .map(({ pool, agents: poolAgents }) => {
        let filteredAgents = poolAgents;

        if (filter === 'busy') {
          filteredAgents = filteredAgents.filter((agent) => busyAgents.has(agent.agent_id));
        } else if (filter === 'idle') {
          filteredAgents = filteredAgents.filter((agent) => !busyAgents.has(agent.agent_id));
        }

        filteredAgents = [...filteredAgents].sort((a, b) => {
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

        return { pool, agents: filteredAgents };
      })
      .filter(({ agents: poolAgents }) => poolAgents.length > 0);
  }, [busyAgents, filter, grouped, metricsMap, sort]);

  return {
    agents,
    eventHistory,
    isAgentsLoading,
    agentsError,
    tasksError,
    eventHistoryError,
    recoverySummary,
    recoverySummaryError,
    metricsMap,
    agentTaskMap,
    agentHistoryMap,
    agentEventsMap,
    lastActiveMap,
    busyAgents,
    grouped,
    filteredGrouped,
    selectedTaskAgent,
    totalAgents: agents?.length ?? 0,
    totalBusy: busyAgents.size,
  };
}
