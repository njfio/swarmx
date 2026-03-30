import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    getTaskGraph: vi.fn(),
    listTasks: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { TaskGraphView } from './TaskGraphView';

function renderTaskGraphView(props?: { taskId?: string | null }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <TaskGraphView {...props} />
    </QueryClientProvider>,
  );
}

describe('TaskGraphView', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.getTaskGraph.mockResolvedValue({ nodes: [], edges: [] });
    mockApi.listTasks.mockResolvedValue([]);
  });

  it('shows a blocking error when the graph query fails', async () => {
    mockApi.getTaskGraph.mockRejectedValue(new Error('API 500: graph unavailable'));

    renderTaskGraphView();

    expect(await screen.findByText('Failed to load task graph: API 500: graph unavailable')).toBeInTheDocument();
  });

  it('shows the empty state when no graph nodes exist', async () => {
    renderTaskGraphView();

    expect(await screen.findByText('No tasks to display')).toBeInTheDocument();
    expect(screen.getByText('Tasks will appear here once created')).toBeInTheDocument();
  });

  it('renders the selected task detail panel from taskId and surfaces task query errors non-blockingly', async () => {
    mockApi.getTaskGraph.mockResolvedValue({
      nodes: [
        { id: 'task-1', title: 'Build dashboard view', state: 'in_progress', agent: 'frontend' },
        { id: 'task-2', title: 'Write tests', state: 'assigned', agent: 'tester' },
      ],
      edges: [{ from: 'task-1', to: 'task-2', kind: 'depends_on' }],
    });
    mockApi.listTasks.mockRejectedValue(new Error('API 500: tasks unavailable'));

    renderTaskGraphView({ taskId: 'task-1' });

    expect(await screen.findByText('Task Pipeline')).toBeInTheDocument();
    expect(screen.getByText('2 tasks · 1 dep')).toBeInTheDocument();
    expect(screen.getAllByText('Build dashboard view')).toHaveLength(2);
    expect(screen.getByText('Blocks')).toBeInTheDocument();
    expect(screen.getAllByText('Write tests')).toHaveLength(2);
    expect(screen.getByText('Failed to load tasks: API 500: tasks unavailable')).toBeInTheDocument();
  });
});
