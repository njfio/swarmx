import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listTasks: vi.fn(),
    getTaskDiff: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { DiffViewer } from './DiffViewer';

function renderDiffViewer(taskId?: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <DiffViewer taskId={taskId} />
    </QueryClientProvider>,
  );
}

describe('DiffViewer', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listTasks.mockResolvedValue([
      {
        id: 'task-1',
        title: 'Review task',
        description: 'Task description',
        state: 'in_progress',
        state_reason: undefined,
        agent: 'backend',
        parent_id: null,
        tokens_used: 42,
        created_at: '2026-03-29T00:00:00Z',
        updated_at: '2026-03-29T00:00:00Z',
      },
    ]);
  });

  it('shows an inline error when loading the selected task diff fails', async () => {
    mockApi.getTaskDiff.mockRejectedValue(new Error('API 500: diff unavailable'));

    renderDiffViewer('task-1');

    expect(await screen.findByText('Failed to load diff: API 500: diff unavailable')).toBeInTheDocument();
  });
});
