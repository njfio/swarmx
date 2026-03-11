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
  agent: string | null;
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

export const api = {
  health: () => fetchJson<Health>('/health'),
  listTasks: (state?: string) => {
    const params = state ? `?state=${encodeURIComponent(state)}` : '';
    return fetchJson<Task[]>(`/tasks${params}`);
  },
  getTask: (id: string) => fetchJson<Task>(`/tasks/${id}`),
  createTask: (description: string, title?: string) =>
    fetchJson<{ task_id: string; state: string }>('/tasks', {
      method: 'POST',
      body: JSON.stringify({ description, title }),
    }),
  getTaskReport: (id: string) => fetchJson<TaskReport>(`/tasks/${id}/report`),
  vetoTask: (id: string, reason?: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/veto`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  approveTask: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/tasks/${id}/approve`, {
      method: 'POST',
    }),
  listAgents: () => fetchJson<Agent[]>('/agents'),
  listSkills: () => fetchJson<Skill[]>('/skills'),
  listEvolutions: (status?: string) => {
    const params = status ? `?status=${encodeURIComponent(status)}` : '';
    return fetchJson<Evolution[]>(`/evolutions${params}`);
  },
  approveEvolution: (id: string) =>
    fetchJson<{ success: boolean; message: string }>(`/evolutions/${id}/approve`, {
      method: 'POST',
    }),
};
