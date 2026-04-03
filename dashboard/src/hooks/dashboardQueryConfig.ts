export const dashboardPollIntervals = {
  default: 5_000,
  fast: 3_000,
  detail: 10_000,
  taskMessages: 10_000,
  memory: 15_000,
  metrics: 30_000,
} as const;

export const dashboardStaleTimes = {
  directory: 60_000,
} as const;

export const dashboardRetryPolicy = {
  default: 2,
  metrics: false,
} as const;

export const dashboardQueryKeys = {
  agents: () => ['agents'] as const,
  tasks: (state?: string) => {
    if (state) {
      return ['tasks', state] as const;
    }
    return ['tasks'] as const;
  },
  task: (taskId: string) => ['task', taskId] as const,
  taskDiff: (taskId: string | null) => ['task-diff', taskId] as const,
  taskMessages: (taskId: string) => ['task-messages', taskId] as const,
  taskGraph: () => ['task-graph'] as const,
  projects: () => ['projects'] as const,
  skills: () => ['skills'] as const,
  eventHistory: (limit: number) => ['event-history', limit] as const,
  recoverySummary: (limit: number) => ['recovery-summary', limit] as const,
  evolutions: (status?: string) => {
    if (status) {
      return ['evolutions', status] as const;
    }
    return ['evolutions'] as const;
  },
  agentMetrics: (agentIds: string[]) => ['agent-metrics', agentIds] as const,
  memoryBrowse: (
    agentFilter: string,
    projectFilter: string,
    outcomeFilter: string,
    page: number,
  ) => ['memory-browse', agentFilter, projectFilter, outcomeFilter, page] as const,
  memorySearch: (query: string) => ['memory-search', query] as const,
} as const;
