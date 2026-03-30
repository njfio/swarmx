import { useQueryClient } from '@tanstack/react-query';
import { dashboardQueryKeys } from './dashboardQueryConfig';

export function useDashboardInvalidation() {
  const queryClient = useQueryClient();

  const invalidateTasks = () =>
    queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.tasks() });

  const invalidateTask = (taskId: string) =>
    Promise.all([
      invalidateTasks(),
      queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.task(taskId) }),
    ]);

  const invalidateEvolutions = () =>
    queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.evolutions() });

  return {
    invalidateTasks,
    invalidateTask,
    invalidateEvolutions,
  };
}
