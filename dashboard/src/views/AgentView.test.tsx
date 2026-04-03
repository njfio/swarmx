import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listAgents: vi.fn(),
    listTasks: vi.fn(),
    getEventHistory: vi.fn(),
    getAgentMetrics: vi.fn(),
    getRecoverySummary: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { AgentView } from './AgentView';

function renderAgentView() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AgentView />
    </QueryClientProvider>,
  );
}

describe('AgentView', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listAgents.mockResolvedValue([]);
    mockApi.listTasks.mockResolvedValue([]);
    mockApi.getEventHistory.mockResolvedValue([]);
    mockApi.getRecoverySummary.mockResolvedValue({
      generated_at: '2026-04-03T00:00:00Z',
      window_events: 10,
      retry_resumed_count: 3,
      budget_exhausted_count: 1,
      gate3_failed_count: 2,
      gate6_failed_count: 1,
      unblocked_count: 4,
      replanning_count: 1,
      auto_resumed_count: 1,
      current_retrying_tasks: 2,
      current_manual_intervention_tasks: 1,
      current_blocked_tasks: 3,
      current_budget_exhausted_tasks: 1,
      policy: {
        max_healthy_retrying_tasks: 0,
        max_healthy_blocked_tasks: 0,
        max_healthy_manual_intervention_tasks: 0,
        max_healthy_budget_exhausted_tasks: 0,
      },
      verdict: {
        tone: "needs_intervention",
        label: "Needs intervention",
        summary: "1 task(s) still require human attention.",
        reasons: ["1 task(s) currently require human intervention"],
      },
    });
    mockApi.getAgentMetrics.mockResolvedValue({
      agent_id: 'agent-1',
      tasks_completed: 3,
      tasks_in_progress: 0,
      tasks_failed: 1,
      total_tasks: 4,
      tokens_used: 1200,
      avg_tokens_per_task: 300,
      success_rate: 0.75,
    });
  });

  it('shows a blocking error when the agents query fails', async () => {
    mockApi.listAgents.mockRejectedValue(new Error('API 500: agents unavailable'));

    renderAgentView();

    expect(await screen.findByText('Failed to load agents: API 500: agents unavailable')).toBeInTheDocument();
  });

  it('shows the empty state when no agents are registered', async () => {
    renderAgentView();

    expect(await screen.findByText('No agents registered.')).toBeInTheDocument();
    expect(screen.getByText('Agents will appear here once the swarm daemon is running.')).toBeInTheDocument();
  });



  it('shows an autonomy verdict derived from recovery pressure', async () => {
    mockApi.listAgents.mockResolvedValue([
      { agent_id: 'agent-1', pool: 'execution' },
    ]);

    renderAgentView();

    expect(await screen.findByText('Autonomy summary')).toBeInTheDocument();
    expect(screen.getByText('Needs intervention')).toBeInTheDocument();
    expect(screen.getByText('1 task(s) still require human attention.')).toBeInTheDocument();
    expect(screen.getByText('healthy max retrying: 0')).toBeInTheDocument();
  });

  it('shows recovery summary counts when the query succeeds', async () => {
    mockApi.listAgents.mockResolvedValue([
      { agent_id: 'agent-1', pool: 'execution' },
    ]);

    renderAgentView();

    expect(await screen.findByText('Retry resumed')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('current retrying: 2')).toBeInTheDocument();
    expect(screen.getByText('Gate3 failed: 2')).toBeInTheDocument();
    expect(screen.getByText('Arbiter/escalated: 1')).toBeInTheDocument();
  });

  it('shows a non-blocking task error when agents load but tasks fail', async () => {
    mockApi.listAgents.mockResolvedValue([
      {
        agent_id: 'agent-1',
        pool: 'execution',
      },
    ]);
    mockApi.listTasks.mockRejectedValue(new Error('API 500: tasks unavailable'));

    renderAgentView();

    expect(await screen.findByText('Failed to load tasks: API 500: tasks unavailable')).toBeInTheDocument();
    expect(screen.getByText('Execution')).toBeInTheDocument();
  });
});
