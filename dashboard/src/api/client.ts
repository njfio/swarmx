const BASE = '/api';

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json();
}

export interface Task {
  id: string;
  title: string;
  description: string;
  state: string;
  state_reason?: string;
  agent: string | null;
  parent_id: string | null;
  tokens_used: number;
  created_at: string;
  updated_at: string;
}

export interface Agent {
  agent_id: string;
  pool: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  owner: string;
  version: number;
  invocation_count: number;
  success_rate: number | null;
  last_invoked_at: string | null;
}

export interface Evolution {
  id: string;
  kind: string;
  target: string;
  reason: string;
  safety_tier: string;
  status: string;
  pre_score: number;
  post_score: number | null;
  created_at: string;
  applied_at: string | null;
}

export interface Health {
  running: boolean;
  uptime_seconds: number;
  active_agents: number;
}

export interface TaskReport {
  task_id: string;
  messages: Array<{
    id: string;
    from_agent: string;
    to_agent: string;
    kind: string;
    payload: string;
    timestamp: string;
  }>;
}

export interface RichMessage {
  id: string;
  from_agent: string;
  to_agent: string;
  kind: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export interface TaskDiff {
  task_id: string;
  branch: string | null;
  diff: string;
  stat: string;
  files_changed: number;
}

export interface TaskGraphNode {
  id: string;
  title: string;
  state: string;
  agent: string | null;
}

export interface TaskGraphEdge {
  from: string;
  to: string;
  kind: string;
}

export interface TaskGraph {
  nodes: TaskGraphNode[];
  edges: TaskGraphEdge[];
}

export interface BrowseEpisode {
  id: string;
  task_id: string;
  agent_id: string;
  project_id: string;
  outcome: string;
  what_worked: string[];
  what_failed: string[];
  root_cause: string | null;
  strategy_for_next: string | null;
  generalizable_lesson: string | null;
  tools_used: string[];
  skills_invoked: string[];
  tokens_used: number;
  duration_ms: number;
  consolidated: boolean;
  created_at: string;
}

export interface BrowseResponse {
  episodes: BrowseEpisode[];
  total: number;
  limit: number;
  offset: number;
}

export interface AgentMetrics {
  agent_id: string;
  tasks_completed: number;
  tasks_in_progress: number;
  tasks_failed: number;
  total_tasks: number;
  tokens_used: number;
  avg_tokens_per_task: number;
  success_rate: number;
}

export interface HistoryEvent {
  agent_id: string;
  to?: string;
  state: string;
  detail?: string;
  task_id: string;
  timestamp: string;
  kind?: string;
}

export type RecoveryVerdictTone = 'healthy' | 'recovering' | 'needs_intervention';

export interface RecoveryVerdict {
  tone: RecoveryVerdictTone;
  label: string;
  summary: string;
  reasons: string[];
}

export interface RecoveryVerdictPolicy {
  max_healthy_retrying_tasks: number;
  max_healthy_blocked_tasks: number;
  max_healthy_manual_intervention_tasks: number;
  max_healthy_budget_exhausted_tasks: number;
}

export interface RecoverySummary {
  generated_at: string;
  window_events: number;
  retry_resumed_count: number;
  budget_exhausted_count: number;
  gate3_failed_count: number;
  gate6_failed_count: number;
  unblocked_count: number;
  replanning_count: number;
  auto_resumed_count: number;
  current_retrying_tasks: number;
  current_manual_intervention_tasks: number;
  current_blocked_tasks: number;
  current_budget_exhausted_tasks: number;
  policy: RecoveryVerdictPolicy;
  verdict: RecoveryVerdict;
}

export interface Project {
  id: string;
  name: string;
  root_path: string;
  languages: string[];
  created_at: string;
}

export const api = {
  health: () => fetchJson<Health>('/health'),
  listProjects: () => fetchJson<Project[]>('/projects'),
  listTasks: (state?: string) => {
    const params = state ? `?state=${encodeURIComponent(state)}` : '';
    return fetchJson<Task[]>(`/tasks${params}`);
  },
  getTask: (id: string) => fetchJson<Task>(`/tasks/${id}`),
  createTask: (description: string, title?: string, projectPath?: string) =>
    fetchJson<{ task_id: string; state: string }>('/tasks', {
      method: 'POST',
      body: JSON.stringify({ description, title, project_path: projectPath }),
    }),
  getTaskReport: (id: string) => fetchJson<TaskReport>(`/tasks/${id}/report`),
  getTaskMessages: (id: string) => fetchJson<RichMessage[]>(`/tasks/${id}/messages`),
  vetoTask: (id: string, reason?: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/veto`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  liftVeto: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/lift-veto`, {
      method: 'POST',
    }),
  approveTask: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/approve`, {
      method: 'POST',
    }),
  rejectTaskReview: (id: string, reason: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  pauseTask: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/pause`, {
      method: 'POST',
    }),
  resumeTask: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/resume`, {
      method: 'POST',
    }),
  cancelTask: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/cancel`, {
      method: 'POST',
    }),
  sendFeedback: (id: string, message: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  listAgents: () => fetchJson<Agent[]>('/agents'),
  getAgentMetrics: (id: string) => fetchJson<AgentMetrics>(`/agents/${id}/metrics`),
  getEventHistory: (limit = 200) =>
    fetchJson<HistoryEvent[]>(`/events/history?limit=${limit}`),
  getRecoverySummary: (limit = 5000, taskId?: string) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (taskId) params.set('task_id', taskId);
    return fetchJson<RecoverySummary>(`/recovery/summary?${params.toString()}`);
  },
  listSkills: () => fetchJson<Skill[]>('/skills'),
  listEvolutions: (status?: string) => {
    const params = status ? `?status=${encodeURIComponent(status)}` : '';
    return fetchJson<Evolution[]>(`/evolutions${params}`);
  },
  approveEvolution: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/evolutions/${id}/approve`, {
      method: 'POST',
    }),
  rejectEvolution: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/evolutions/${id}/reject`, {
      method: 'POST',
    }),
  rollbackEvolution: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/evolutions/${id}/rollback`, {
      method: 'POST',
    }),
  getTaskDiff: (id: string) => fetchJson<TaskDiff>(`/tasks/${id}/diff`),
  getTaskGraph: () => fetchJson<TaskGraph>('/tasks/graph'),
  searchMemory: async (q: string): Promise<BrowseResponse> => {
    // Search endpoint returns a flat array; normalize to BrowseResponse shape
    const results = await fetchJson<Array<{ id: string; task_id: string; agent_id: string; outcome: string; created_at: string; generalizable_lesson: string }>>(`/memory/search?q=${encodeURIComponent(q)}`);
    const episodes: BrowseEpisode[] = results.map((r) => ({
      ...r,
      project_id: '',
      what_worked: [],
      what_failed: [],
      root_cause: null,
      strategy_for_next: null,
      generalizable_lesson: r.generalizable_lesson || null,
      tools_used: [],
      skills_invoked: [],
      tokens_used: 0,
      duration_ms: 0,
      consolidated: false,
    }));
    return { episodes, total: episodes.length, limit: episodes.length, offset: 0 };
  },
  browseMemory: (params?: {
    agent_id?: string;
    project_id?: string;
    outcome?: string;
    after?: string;
    before?: string;
    limit?: number;
    offset?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.agent_id) query.set('agent_id', params.agent_id);
    if (params?.project_id) query.set('project_id', params.project_id);
    if (params?.outcome) query.set('outcome', params.outcome);
    if (params?.after) query.set('after', params.after);
    if (params?.before) query.set('before', params.before);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const qs = query.toString();
    return fetchJson<BrowseResponse>(`/memory/browse${qs ? `?${qs}` : ''}`);
  },
};
