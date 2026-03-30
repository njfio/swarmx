import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listAgents: vi.fn(),
    browseMemory: vi.fn(),
    searchMemory: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { MemoryBrowser } from './MemoryBrowser';

function renderMemoryBrowser() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryBrowser />
    </QueryClientProvider>,
  );
}

describe('MemoryBrowser', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listAgents.mockResolvedValue([]);
    mockApi.browseMemory.mockResolvedValue({
      episodes: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    mockApi.searchMemory.mockResolvedValue({
      episodes: [],
      total: 0,
      limit: 0,
      offset: 0,
    });
  });

  it('shows an inline error when the memory browse query fails', async () => {
    mockApi.browseMemory.mockRejectedValue(new Error('API 500: memory unavailable'));

    renderMemoryBrowser();

    expect(await screen.findByText('Failed to load memory episodes: API 500: memory unavailable')).toBeInTheDocument();
  });

  it('shows the normalized empty state when no episodes match filters', async () => {
    renderMemoryBrowser();

    expect(await screen.findByText('No memory episodes yet')).toBeInTheDocument();
    expect(screen.getByText(/Memory episodes are created when agents complete tasks\./)).toBeInTheDocument();
  });
});
