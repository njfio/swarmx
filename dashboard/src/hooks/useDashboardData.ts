import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

interface SharedQueryOptions {
  refetchInterval?: number;
  enabled?: boolean;
  staleTime?: number;
}

interface TasksQueryOptions extends SharedQueryOptions {
  state?: string;
}

export function useTasks(options: TasksQueryOptions = {}) {
  const { state, refetchInterval, enabled = true, staleTime } = options;

  return useQuery({
    queryKey: state ? ['tasks', state] : ['tasks'],
    queryFn: () => api.listTasks(state),
    enabled,
    ...(refetchInterval !== undefined ? { refetchInterval } : {}),
    ...(staleTime !== undefined ? { staleTime } : {}),
  });
}

export function useAgents(options: SharedQueryOptions = {}) {
  const { refetchInterval, enabled = true, staleTime } = options;

  return useQuery({
    queryKey: ['agents'],
    queryFn: api.listAgents,
    enabled,
    ...(refetchInterval !== undefined ? { refetchInterval } : {}),
    ...(staleTime !== undefined ? { staleTime } : {}),
  });
}

interface EventHistoryQueryOptions extends SharedQueryOptions {
  limit?: number;
}

export function useEventHistory(options: EventHistoryQueryOptions = {}) {
  const {
    limit = 200,
    refetchInterval,
    enabled = true,
    staleTime,
  } = options;

  return useQuery({
    queryKey: ['event-history', limit],
    queryFn: () => api.getEventHistory(limit),
    enabled,
    ...(refetchInterval !== undefined ? { refetchInterval } : {}),
    ...(staleTime !== undefined ? { staleTime } : {}),
  });
}
