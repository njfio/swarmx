import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Task } from '../../api/client';
import { dashboardQueryKeys } from '../../hooks/dashboardQueryConfig';
import { useTasks } from '../../hooks/useDashboardData';

const TERMINAL_TASK_STATES = new Set(['created', 'cancelled', 'closed']);

export function getDiffLineClass(line: string): string {
  if (line.startsWith('+') && !line.startsWith('+++')) {
    return 'text-emerald-400 bg-emerald-500/10';
  }
  if (line.startsWith('-') && !line.startsWith('---')) {
    return 'text-red-400 bg-red-500/10';
  }
  if (line.startsWith('@@')) {
    return 'text-blue-400 bg-blue-500/10';
  }
  if (line.startsWith('diff ') || line.startsWith('index ')) {
    return 'text-zinc-500 font-bold';
  }
  return 'text-zinc-400';
}

function filterTasksWithBranches(tasks: Task[] | undefined): Task[] {
  return (tasks ?? []).filter((task) => !TERMINAL_TASK_STATES.has(task.state));
}

export function useDiffViewerData(taskId?: string | null) {
  const [selectedTask, setSelectedTask] = useState<string | null>(taskId ?? null);

  useEffect(() => {
    if (!taskId) return undefined;

    const timeoutId = window.setTimeout(() => {
      setSelectedTask(taskId);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [taskId]);

  const { data: tasks } = useTasks();
  const tasksWithBranch = useMemo(() => filterTasksWithBranches(tasks), [tasks]);

  const diffQuery = useQuery({
    queryKey: dashboardQueryKeys.taskDiff(selectedTask),
    queryFn: () => api.getTaskDiff(selectedTask!),
    enabled: !!selectedTask,
  });

  return {
    selectedTask,
    setSelectedTask,
    tasksWithBranch,
    diff: diffQuery.data,
    diffLoading: diffQuery.isLoading,
    diffIsError: diffQuery.isError,
    diffError: diffQuery.error,
  };
}
