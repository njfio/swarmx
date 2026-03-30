import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import {
  dashboardPollIntervals,
  dashboardQueryKeys,
  dashboardStaleTimes,
} from '../../hooks/dashboardQueryConfig';
import { useAgents } from '../../hooks/useDashboardData';

export const POOL_COLORS: Record<string, string> = {
  orchestration: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  planning: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  execution: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  specialist: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  assurance: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  delivery: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
};

export const OUTCOME_COLORS: Record<string, string> = {
  pass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
  fail: 'bg-red-500/15 text-red-400 border-red-500/40',
  unknown: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/40',
};

export type ViewMode = 'cards' | 'timeline';

export function outcomeLabel(outcome: string): 'pass' | 'fail' | 'unknown' {
  if (outcome.toLowerCase().includes('pass')) return 'pass';
  if (outcome.toLowerCase().includes('fail')) return 'fail';
  return 'unknown';
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

export function formatTokens(value: number): string {
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}k`;
  return `${(value / 1_000_000).toFixed(2)}M`;
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function useMemoryBrowserData(taskId?: string | null) {
  const [agentFilter, setAgentFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const pageSize = 20;

  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(0);
    }, 350);
    return () => clearTimeout(searchTimer.current);
  }, [searchQuery]);

  const { data: agents = [] } = useAgents({ staleTime: dashboardStaleTimes.directory });

  const agentPool = useMemo(() => {
    const poolMap = new Map<string, string>();
    for (const agent of agents) {
      poolMap.set(agent.agent_id, agent.pool);
    }
    return poolMap;
  }, [agents]);

  const isSearchMode = debouncedSearch.length > 0;

  const browseQuery = useQuery({
    queryKey: dashboardQueryKeys.memoryBrowse(
      agentFilter,
      projectFilter,
      outcomeFilter,
      page,
    ),
    queryFn: () =>
      api.browseMemory({
        agent_id: agentFilter || undefined,
        project_id: projectFilter || undefined,
        outcome: outcomeFilter || undefined,
        limit: pageSize,
        offset: page * pageSize,
      }),
    enabled: !isSearchMode,
    refetchInterval: dashboardPollIntervals.memory,
  });

  const searchQueryResult = useQuery({
    queryKey: dashboardQueryKeys.memorySearch(debouncedSearch),
    queryFn: () => api.searchMemory(debouncedSearch),
    enabled: isSearchMode,
    refetchInterval: dashboardPollIntervals.memory,
  });

  const activeQuery = isSearchMode ? searchQueryResult : browseQuery;
  const allEpisodes = activeQuery.data?.episodes ?? [];
  const episodes = taskId
    ? allEpisodes.filter((episode) => episode.task_id === taskId)
    : allEpisodes;
  const total = taskId ? episodes.length : (activeQuery.data?.total ?? 0);
  const totalPages = Math.ceil(total / pageSize);
  const hasFilters =
    !!agentFilter || !!projectFilter || !!outcomeFilter || isSearchMode;

  const handleToggle = useCallback((id: string) => {
    setExpanded((previous) => (previous === id ? null : id));
  }, []);

  const resetFilters = useCallback(() => {
    setAgentFilter('');
    setProjectFilter('');
    setOutcomeFilter('');
    setSearchQuery('');
    setDebouncedSearch('');
    setPage(0);
  }, []);

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setDebouncedSearch('');
  }, []);

  const setAgentFilterValue = useCallback((value: string) => {
    setAgentFilter(value);
    setPage(0);
  }, []);

  const setProjectFilterValue = useCallback((value: string) => {
    setProjectFilter(value);
    setPage(0);
  }, []);

  const setOutcomeFilterValue = useCallback((value: string) => {
    setOutcomeFilter(value);
    setPage(0);
  }, []);

  return {
    agentFilter,
    projectFilter,
    outcomeFilter,
    searchQuery,
    debouncedSearch,
    page,
    expanded,
    viewMode,
    agents,
    agentPool,
    episodes,
    total,
    totalPages,
    isSearchMode,
    isLoading: activeQuery.isLoading,
    error: activeQuery.error,
    hasFilters,
    setSearchQuery,
    clearSearch,
    setAgentFilterValue,
    setProjectFilterValue,
    setOutcomeFilterValue,
    setPage,
    setViewMode,
    handleToggle,
    resetFilters,
  };
}
