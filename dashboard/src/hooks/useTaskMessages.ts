import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { dashboardPollIntervals, dashboardQueryKeys } from './dashboardQueryConfig';

export function useTaskMessages(taskId: string) {
  return useQuery({
    queryKey: dashboardQueryKeys.taskMessages(taskId),
    queryFn: () => api.getTaskMessages(taskId),
    enabled: taskId.length > 0,
    refetchInterval: dashboardPollIntervals.taskMessages,
  });
}
