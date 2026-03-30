import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listTasks: vi.fn(),
    listAgents: vi.fn(),
    listProjects: vi.fn(),
    createTask: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { Sidebar } from './Sidebar';

function renderSidebar() {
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
  const onSelectTask = vi.fn();

  const view = render(
    <QueryClientProvider client={queryClient}>
      <Sidebar selectedTask={null} onSelectTask={onSelectTask} />
    </QueryClientProvider>,
  );

  return {
    ...view,
    onSelectTask,
  };
}

describe('Sidebar', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listTasks.mockResolvedValue([]);
    mockApi.listAgents.mockResolvedValue([]);
    mockApi.listProjects.mockResolvedValue([]);
    mockApi.createTask.mockResolvedValue({
      task_id: 'task-123',
      state: 'created',
    });
  });

  it('shows an inline error when loading tasks fails', async () => {
    mockApi.listTasks.mockRejectedValue(new Error('API 500: list failed'));

    renderSidebar();

    expect(await screen.findByText('Failed to load tasks: API 500: list failed')).toBeInTheDocument();
  });

  it('shows an inline error when task creation fails', async () => {
    mockApi.createTask.mockRejectedValue(new Error('API 400: missing project'));

    renderSidebar();

    fireEvent.click(await screen.findByTitle('New task'));
    fireEvent.change(screen.getByPlaceholderText('Describe the task...'), {
      target: { value: 'Create a new task' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));

    expect(await screen.findByText('API 400: missing project')).toBeInTheDocument();
  });

  it('selects the created task and shows success feedback', async () => {
    const { onSelectTask } = renderSidebar();

    fireEvent.click(await screen.findByTitle('New task'));
    fireEvent.change(screen.getByPlaceholderText('Describe the task...'), {
      target: { value: 'Create a new task' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Task' }));

    await waitFor(() => {
      expect(mockApi.createTask).toHaveBeenCalledWith('Create a new task', undefined, undefined);
      expect(onSelectTask).toHaveBeenCalledWith('task-123');
    });

    expect(await screen.findByText('Task created successfully')).toBeInTheDocument();
  });
});
