import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Task } from '../api/client';
import { api } from '../api/client';

interface ArbiterBannerProps {
  onSelectTask?: (taskId: string) => void;
}

export function ArbiterBanner({ onSelectTask }: ArbiterBannerProps) {
  const queryClient = useQueryClient();

  const { data: tasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.listTasks(),
    refetchInterval: 5000,
  });

  const resumeMutation = useMutation({
    mutationFn: (id: string) => api.resumeTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.cancelTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  const heldTasks = tasks?.filter(
    (t: Task) => t.state === 'arbiter_hold'
  ) ?? [];

  if (heldTasks.length === 0) return null;

  return (
    <div className="bg-red-950/80 border-b border-red-800/50 px-4 py-2">
      <div className="flex items-center gap-2 mb-1">
        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-600 text-white text-xs font-bold">
          {heldTasks.length}
        </span>
        <span className="text-sm font-semibold text-red-200">
          {heldTasks.length === 1 ? 'Task' : 'Tasks'} awaiting arbiter decision
        </span>
      </div>
      <div className="space-y-1.5">
        {heldTasks.map((task: Task) => (
          <div
            key={task.id}
            className="flex items-center gap-3 bg-red-900/40 rounded px-3 py-1.5 border border-red-800/30"
          >
            <button
              onClick={() => onSelectTask?.(task.id)}
              className="flex-1 text-left min-w-0"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-red-300/70 shrink-0">
                  {task.id.slice(0, 12)}
                </span>
                <span className="text-sm text-red-100 truncate">
                  {task.title}
                </span>
                {task.agent && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-red-800/50 text-red-300 font-mono shrink-0">
                    @{task.agent}
                  </span>
                )}
              </div>
              {task.state_reason && (
                <div className="text-xs text-red-400/80 mt-0.5 truncate">
                  {task.state_reason}
                </div>
              )}
            </button>
            <div className="flex gap-1.5 shrink-0">
              <button
                onClick={() => resumeMutation.mutate(task.id)}
                disabled={resumeMutation.isPending}
                className="px-2.5 py-1 text-xs font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded transition-colors disabled:opacity-50"
              >
                Resume
              </button>
              <button
                onClick={() => {
                  if (confirm(`Cancel task "${task.title}"?`)) {
                    cancelMutation.mutate(task.id);
                  }
                }}
                disabled={cancelMutation.isPending}
                className="px-2.5 py-1 text-xs font-medium bg-zinc-700 hover:bg-zinc-600 text-zinc-300 rounded transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
