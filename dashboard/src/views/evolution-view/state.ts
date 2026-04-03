import { useMemo } from 'react';
import type { Evolution } from '../../api/client';
import { dashboardPollIntervals } from '../../hooks/dashboardQueryConfig';
import { useEvolutions } from '../../hooks/useDashboardData';

export const STATUS_STYLES: Record<string, { bg: string; text: string; border: string; label: string }> = {
  proposed: { bg: 'bg-amber-500/10', text: 'text-amber-400', border: 'border-amber-500/30', label: 'Proposed' },
  testing: { bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/30', label: 'Testing' },
  applied: { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/30', label: 'Applied' },
  rejected: { bg: 'bg-red-500/10', text: 'text-red-400', border: 'border-red-500/30', label: 'Rejected' },
  rolled_back: { bg: 'bg-zinc-500/10', text: 'text-zinc-400', border: 'border-zinc-500/30', label: 'Rolled Back' },
};

export const TIER_CONFIG: Record<string, { icon: string; color: string; label: string; description: string }> = {
  AutoApply: { icon: '\u26A1', color: 'text-emerald-400', label: 'Auto-Apply', description: 'Prompt tweaks, applied automatically' },
  ProposeTest: { icon: '\u2697\uFE0F', color: 'text-blue-400', label: 'Propose & Test', description: 'New tools/workflows, tested then applied' },
  ArbiterApproval: { icon: '\uD83D\uDD12', color: 'text-red-400', label: 'Arbiter Approval', description: 'Spec changes, requires human approval' },
};

export const KIND_LABELS: Record<string, { label: string; icon: string }> = {
  SkillEdit: { label: 'Skill Edit', icon: '\uD83D\uDEE0' },
  ScaffoldEdit: { label: 'Scaffold Edit', icon: '\uD83C\uDFD7' },
};

export type StatusFilter = 'all' | 'proposed' | 'testing' | 'applied' | 'rejected' | 'rolled_back';

export const FILTER_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'proposed', label: 'Proposed' },
  { key: 'testing', label: 'Testing' },
  { key: 'applied', label: 'Applied' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'rolled_back', label: 'Rolled Back' },
];

export function formatTimestamp(ts: string | null): string {
  if (!ts) return '\u2014';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
    ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function relativeTime(ts: string): string {
  const now = Date.now();
  const then = new Date(ts).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function buildCounts(evolutions: Evolution[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = {
    all: 0,
    proposed: 0,
    testing: 0,
    applied: 0,
    rejected: 0,
    rolled_back: 0,
  };

  for (const evolution of evolutions) {
    counts.all += 1;
    if (evolution.status in counts) {
      counts[evolution.status as StatusFilter] += 1;
    }
  }

  return counts;
}

function buildSortedEvolutions(evolutions: Evolution[], activeFilter: StatusFilter): Evolution[] {
  const filtered = activeFilter === 'all'
    ? evolutions
    : evolutions.filter((evolution) => evolution.status === activeFilter);

  return [...filtered].sort((a, b) => {
    if (a.status === 'proposed' && b.status !== 'proposed') return -1;
    if (b.status === 'proposed' && a.status !== 'proposed') return 1;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

export function useEvolutionViewData(activeFilter: StatusFilter) {
  const evolutionsQuery = useEvolutions({ refetchInterval: dashboardPollIntervals.detail });
  const evolutions = useMemo(() => evolutionsQuery.data ?? [], [evolutionsQuery.data]);

  const counts = useMemo(() => buildCounts(evolutions), [evolutions]);
  const sorted = useMemo(
    () => buildSortedEvolutions(evolutions, activeFilter),
    [evolutions, activeFilter],
  );

  return {
    evolutions,
    counts,
    sorted,
    isLoading: evolutionsQuery.isLoading,
    isError: evolutionsQuery.isError,
    error: evolutionsQuery.error,
  };
}
