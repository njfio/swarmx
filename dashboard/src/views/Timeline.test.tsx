import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEventStore } from '../stores/events';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getTaskMessages: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { Timeline } from './Timeline';

function renderTimeline(taskId?: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <Timeline taskId={taskId} />
    </QueryClientProvider>,
  );
}

describe('Timeline', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useEventStore.getState().clear();
    mockApi.getTaskMessages.mockResolvedValue([]);
  });

  it('loads expanded traces from the shared task-message query path', async () => {
    useEventStore.setState({
      events: [
        {
          agent_id: 'backend',
          state: 'in_progress',
          task_id: 'task-1',
          timestamp: '2026-03-29T00:00:00Z',
          detail: 'Working on task',
        },
      ],
      connected: true,
      historyLoaded: true,
    });

    renderTimeline('task-1');

    fireEvent.click(await screen.findByText('Working on task'));

    await waitFor(() => {
      expect(mockApi.getTaskMessages).toHaveBeenCalledWith('task-1');
    });

    expect(await screen.findByText('No messages recorded for this task.')).toBeInTheDocument();
  });
});
