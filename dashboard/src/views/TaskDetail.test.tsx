import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getTask: vi.fn(),
    getTaskReport: vi.fn(),
    vetoTask: vi.fn(),
    liftVeto: vi.fn(),
    approveTask: vi.fn(),
    rejectTaskReview: vi.fn(),
    pauseTask: vi.fn(),
    resumeTask: vi.fn(),
    cancelTask: vi.fn(),
    sendFeedback: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { TaskDetail } from './TaskDetail';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeTask(state: string) {
  return {
    id: 'task-1',
    title: 'Review task',
    description: 'Task description',
    state,
    state_reason: undefined,
    agent: 'backend',
    parent_id: null,
    tokens_used: 42,
    created_at: '2026-03-29T00:00:00Z',
    updated_at: '2026-03-29T00:00:00Z',
  };
}

function renderTaskDetail(taskId = 'task-1') {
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

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <TaskDetail taskId={taskId} />
    </QueryClientProvider>,
  );

  return {
    queryClient,
    ...rendered,
  };
}

describe('TaskDetail', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.resetAllMocks();

    mockApi.getTaskReport.mockResolvedValue({
      task_id: 'task-1',
      messages: [],
    });
    mockApi.vetoTask.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.liftVeto.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.approveTask.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.rejectTaskReview.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.pauseTask.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.resumeTask.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.cancelTask.mockResolvedValue({ success: true, message: 'ok' });
    mockApi.sendFeedback.mockResolvedValue({ success: true, message: 'ok' });
  });

  it('shows lift veto for arbiter-held tasks and calls the matching API', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('arbiter_hold'));

    renderTaskDetail();

    const liftButton = await screen.findByRole('button', { name: 'Lift Veto' });
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();

    fireEvent.click(liftButton);

    await waitFor(() => {
      expect(mockApi.liftVeto).toHaveBeenCalledWith('task-1');
    });

    expect(await screen.findByText('Veto lifted successfully')).toBeInTheDocument();
  });

  it('shows resume for budget exhausted tasks and reuses the resume API', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('budget_exhausted'));

    renderTaskDetail();

    const resumeButton = await screen.findByRole('button', { name: 'Resume' });
    fireEvent.click(resumeButton);

    await waitFor(() => {
      expect(mockApi.resumeTask).toHaveBeenCalledWith('task-1');
    });
  });

  it('collects a rejection reason and sends it through the review reject API', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_review'));

    renderTaskDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByPlaceholderText('Reason for rejection...'), {
      target: { value: 'needs revision' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(mockApi.rejectTaskReview).toHaveBeenCalledWith('task-1', 'needs revision');
    });
  });

  it('shows an inline error when rejecting a review fails', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_review'));
    mockApi.rejectTaskReview.mockRejectedValue(new Error('API 409: cannot reject task'));

    renderTaskDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    fireEvent.change(screen.getByPlaceholderText('Reason for rejection...'), {
      target: { value: 'needs revision' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByText('API 409: cannot reject task')).toBeInTheDocument();
  });

  it('shows a task load error when the primary task query fails', async () => {
    mockApi.getTask.mockRejectedValue(new Error('API 404: task not found'));

    renderTaskDetail();

    expect(await screen.findByText('Failed to load task: API 404: task not found')).toBeInTheDocument();
  });

  it('renders a stable loading shell while the task query is pending', async () => {
    const taskRequest = deferred<ReturnType<typeof makeTask>>();
    mockApi.getTask.mockImplementation(() => taskRequest.promise);

    renderTaskDetail();

    expect(await screen.findByLabelText('Loading task details')).toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();

    taskRequest.resolve(makeTask('in_progress'));
  });

  it('shows a report load error without blocking the task view', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_progress'));
    mockApi.getTaskReport.mockRejectedValue(new Error('API 500: report unavailable'));

    renderTaskDetail();

    expect(await screen.findByText('Review task')).toBeInTheDocument();
    expect(await screen.findByText('Failed to load message history: API 500: report unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('shows an empty message history state when the report has no messages', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_progress'));

    renderTaskDetail();

    expect(await screen.findByText('Message History')).toBeInTheDocument();
    expect(screen.getByText('No message history yet.')).toBeInTheDocument();
  });

  it('disables competing task actions while a task mutation is in flight', async () => {
    const pauseRequest = deferred<{ success: boolean; message: string }>();
    mockApi.getTask.mockResolvedValue(makeTask('in_progress'));
    mockApi.pauseTask.mockImplementation(() => pauseRequest.promise);

    renderTaskDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }));

    expect(await screen.findByRole('button', { name: 'Pausing...' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Veto' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send Feedback' })).toBeDisabled();

    pauseRequest.resolve({ success: true, message: 'ok' });

    await waitFor(() => {
      expect(screen.getByText('Task paused successfully')).toBeInTheDocument();
    });
  });

  it('auto clears success status after a short delay', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('arbiter_hold'));
    const timeoutSpy = vi.spyOn(window, 'setTimeout');

    renderTaskDetail();

    const liftButton = await screen.findByRole('button', { name: 'Lift Veto' });
    fireEvent.click(liftButton);
    expect(await screen.findByText('Veto lifted successfully')).toBeInTheDocument();

    const clearCall = [...timeoutSpy.mock.calls]
      .reverse()
      .find(([, delay]) => delay === 4000);
    const clearCallback = clearCall?.[0];
    expect(typeof clearCallback).toBe('function');
    if (typeof clearCallback === 'function') {
      clearCallback();
    }

    await waitFor(() => {
      expect(screen.queryByText('Veto lifted successfully')).not.toBeInTheDocument();
    });

    timeoutSpy.mockRestore();
  });

  it('clears stale action status when navigating to a different task', async () => {
    mockApi.getTask.mockImplementation(async (id: string) => {
      if (id === 'task-2') {
        return {
          ...makeTask('in_progress'),
          id: 'task-2',
          title: 'Second task',
        };
      }
      return makeTask('arbiter_hold');
    });

    const view = renderTaskDetail();

    fireEvent.click(await screen.findByRole('button', { name: 'Lift Veto' }));
    expect(await screen.findByText('Veto lifted successfully')).toBeInTheDocument();

    view.rerender(
      <QueryClientProvider client={view.queryClient}>
        <TaskDetail taskId="task-2" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Second task')).toBeInTheDocument();
    expect(screen.queryByText('Veto lifted successfully')).not.toBeInTheDocument();
  });

  it('routes feedback success through the shared action status banner', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_progress'));

    renderTaskDetail();

    fireEvent.change(await screen.findByPlaceholderText('Send a message to the agent working on this task...'), {
      target: { value: 'Please focus on the failing test.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Feedback' }));

    await waitFor(() => {
      expect(mockApi.sendFeedback).toHaveBeenCalledWith('task-1', 'Please focus on the failing test.');
    });

    expect(await screen.findByText('Feedback sent successfully')).toBeInTheDocument();
  });

  it('routes feedback errors through the shared action status banner', async () => {
    mockApi.getTask.mockResolvedValue(makeTask('in_progress'));
    mockApi.sendFeedback.mockRejectedValue(new Error('API 500: feedback unavailable'));

    renderTaskDetail();

    fireEvent.change(await screen.findByPlaceholderText('Send a message to the agent working on this task...'), {
      target: { value: 'Please focus on the failing test.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Feedback' }));

    expect(await screen.findByText('API 500: feedback unavailable')).toBeInTheDocument();
  });
});
