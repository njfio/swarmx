import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    listSkills: vi.fn(),
  },
}));

vi.mock('../api/client', () => ({
  api: mockApi,
}));

import { SkillsView } from './SkillsView';

function renderSkillsView() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <SkillsView />
    </QueryClientProvider>,
  );
}

describe('SkillsView', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.listSkills.mockResolvedValue([
      {
        id: 'skill-1',
        name: 'code-change-verification',
        description: 'Run the verification stack.',
        owner: 'reviewer',
        version: 1,
        invocation_count: 12,
        success_rate: 0.9,
        last_invoked_at: '2026-03-29T00:00:00Z',
      },
    ]);
  });

  it('shows a taskable error when the skills query fails', async () => {
    mockApi.listSkills.mockRejectedValue(new Error('API 500: skill index unavailable'));

    renderSkillsView();

    expect(await screen.findByText('Failed to load skills: API 500: skill index unavailable')).toBeInTheDocument();
  });

  it('shows the shared filtered empty-state copy when no skills match the search', async () => {
    renderSkillsView();

    fireEvent.change(await screen.findByPlaceholderText('Search skills by name or description...'), {
      target: { value: 'nonexistent skill' },
    });

    expect(await screen.findByText('No skills match "nonexistent skill"')).toBeInTheDocument();
    expect(screen.getByText('Try a different search term.')).toBeInTheDocument();
  });
});
