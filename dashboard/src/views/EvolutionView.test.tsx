import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listEvolutions: vi.fn(),
    approveEvolution: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { EvolutionView } from './EvolutionView';

function renderEvolutionView() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <EvolutionView />
    </QueryClientProvider>,
  );
}

describe('EvolutionView', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listEvolutions.mockResolvedValue([
      {
        id: 'evo-1',
        kind: 'SkillEdit',
        target: 'skills/reviewer',
        reason: 'Improve review scaffolding',
        safety_tier: 'ArbiterApproval',
        status: 'proposed',
        pre_score: 0.45,
        post_score: null,
        created_at: '2026-03-29T00:00:00Z',
        applied_at: null,
      },
    ]);
    mockApi.approveEvolution.mockResolvedValue({ success: true, message: 'approved' });
  });

  it('shows a blocking error when the evolutions query fails', async () => {
    mockApi.listEvolutions.mockRejectedValue(new Error('API 500: evolution index unavailable'));

    renderEvolutionView();

    expect(await screen.findByText('Failed to load evolutions: API 500: evolution index unavailable')).toBeInTheDocument();
  });

  it('shows the filtered empty state when no evolutions match the selected status', async () => {
    renderEvolutionView();

    expect(await screen.findByText('Improve review scaffolding')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Applied/i }));

    expect(await screen.findByText('No applied evolutions')).toBeInTheDocument();
  });

  it('allows approving a proposed evolution from the expanded card', async () => {
    renderEvolutionView();

    fireEvent.click(await screen.findByText('skills/reviewer'));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(mockApi.approveEvolution).toHaveBeenCalledWith('evo-1');
    });
  });
});
