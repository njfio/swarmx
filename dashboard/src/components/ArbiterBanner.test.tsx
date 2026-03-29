import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listTasks: vi.fn(),
    liftVeto: vi.fn(),
    cancelTask: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { ArbiterBanner } from './ArbiterBanner';

function makeHeldTask(state = 'arbiter_hold') {
  return {
    id: 'task-1',
    title: 'Needs arbiter decision',
    description: 'Task description',
    state,
    state_reason: 'Waiting for human input',
    agent: 'reviewer',
    parent_id: null,
    tokens_used: 13,
    created_at: '2026-03-29T00:00:00Z',
    updated_at: '2026-03-29T00:00:00Z',
  };
}

function renderBanner() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
      mutations: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ArbiterBanner />
    </QueryClientProvider>,
  );
}

describe('ArbiterBanner', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listTasks.mockResolvedValue([makeHeldTask()]);
    mockApi.liftVeto.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.cancelTask.mockResolvedValue({ success: true, message: 'ok' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows lift veto for held tasks and calls the matching API', async () => {
    renderBanner();

    fireEvent.click(await screen.findByRole('button', { name: 'Lift Veto' }));

    await waitFor(() => {
      expect(mockApi.liftVeto).toHaveBeenCalledWith('task-1');
    });

    expect(await screen.findByText('Veto lifted successfully')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
  });

  it('includes legacy ArbiterHold tasks in the banner', async () => {
    mockApi.listTasks.mockResolvedValue([makeHeldTask('ArbiterHold')]);

    renderBanner();

    expect(await screen.findByText('Needs arbiter decision')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lift Veto' })).toBeInTheDocument();
  });

  it('shows inline API errors for failed lift-veto actions', async () => {
    mockApi.liftVeto.mockRejectedValue(new Error('API 409: cannot lift veto'));

    renderBanner();

    fireEvent.click(await screen.findByRole('button', { name: 'Lift Veto' }));

    expect(await screen.findByText('API 409: cannot lift veto')).toBeInTheDocument();
  });
});
