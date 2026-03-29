import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export function useTaskMessages(taskId: string) {
  return useQuery({
    queryKey: ['task-messages', taskId],
    queryFn: () => api.getTaskMessages(taskId),
    enabled: taskId.length > 0,
    refetchInterval: 10000,
  });
}
