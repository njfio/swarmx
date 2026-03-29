import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Task } from '../api/client';
import { api } from '../api/client';

interface ArbiterBannerProps {
  onSelectTask?: (taskId: string) => void;
}

interface ActionStatus {
  taskId: string;
  tone: 'success' | 'error';
  message: string;
}

function parseState(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed === 'object' && parsed !== null) {
      if ('status' in parsed && typeof parsed.status === 'string') {
        return parsed.status;
      }
      const [firstKey] = Object.keys(parsed);
      if (firstKey) {
        return firstKey;
      }
    }
  } catch {
    // already a plain state label
  }

  return state;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function ArbiterBanner({ onSelectTask }: ArbiterBannerProps) {
  const queryClient = useQueryClient();
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<ActionStatus | null>(null);

  const { data: tasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.listTasks(),
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (actionStatus?.tone !== 'success') {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setActionStatus((current) => (current?.tone === 'success' ? null : current));
    }, 4000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [actionStatus]);

  const liftVetoMutation = useMutation({
    mutationFn: (id: string) => api.liftVeto(id),
    onMutate: (id: string) => {
      setActiveTaskId(id);
      setActionStatus(null);
    },
    onSuccess: (_result, id) => {
      setActionStatus({
        taskId: id,
        tone: 'success',
        message: 'Veto lifted successfully',
      });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', id] });
    },
    onError: (error, id) => {
      setActionStatus({
        taskId: id,
        tone: 'error',
        message: getErrorMessage(error, 'Failed to lift veto'),
      });
    },
    onSettled: () => {
      setActiveTaskId(null);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.cancelTask(id),
    onMutate: (id: string) => {
      setActiveTaskId(id);
      setActionStatus(null);
    },
    onSuccess: (_result, id) => {
      setActionStatus({
        taskId: id,
        tone: 'success',
        message: 'Task cancelled successfully',
      });
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task', id] });
    },
    onError: (error, id) => {
      setActionStatus({
        taskId: id,
        tone: 'error',
        message: getErrorMessage(error, 'Failed to cancel task'),
      });
    },
    onSettled: () => {
      setActiveTaskId(null);
    },
  });

  const heldTasks = tasks?.filter(
    (task: Task) => {
      const state = parseState(task.state).toLowerCase();
      return state === 'arbiter_hold' || state === 'arbiterhold';
    }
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
            className="bg-red-900/40 rounded px-3 py-1.5 border border-red-800/30"
          >
            <div className="flex items-center gap-3">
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
                  onClick={() => liftVetoMutation.mutate(task.id)}
                  disabled={activeTaskId !== null}
                  className="px-2.5 py-1 text-xs font-medium bg-sky-700 hover:bg-sky-600 text-white rounded transition-colors disabled:opacity-50"
                >
                  {liftVetoMutation.isPending && activeTaskId === task.id ? 'Lifting...' : 'Lift Veto'}
                </button>
                <button
                  onClick={() => {
                    if (confirm(`Cancel task "${task.title}"?`)) {
                      cancelMutation.mutate(task.id);
                    }
                  }}
                  disabled={activeTaskId !== null}
                  className="px-2.5 py-1 text-xs font-medium bg-zinc-700 hover:bg-zinc-600 text-zinc-300 rounded transition-colors disabled:opacity-50"
                >
                  {cancelMutation.isPending && activeTaskId === task.id ? 'Cancelling...' : 'Cancel'}
                </button>
              </div>
            </div>
            {actionStatus?.taskId === task.id && (
              <div
                className={`mt-2 rounded border px-2.5 py-2 text-xs ${
                  actionStatus.tone === 'success'
                    ? 'border-emerald-800/40 bg-emerald-950/30 text-emerald-300'
                    : 'border-red-800/40 bg-red-950/30 text-red-200'
                }`}
              >
                {actionStatus.message}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
