import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { dashboardQueryKeys } from '../hooks/dashboardQueryConfig';
import { useTasks } from '../hooks/useDashboardData';
import { getErrorMessage } from '../utils/errors';
import type { Task } from '../api/client';

export function DiffViewer({ taskId }: { taskId?: string | null }) {
  const [selectedTask, setSelectedTask] = useState<string | null>(taskId ?? null);

  // Sync with parent-selected task
  useEffect(() => {
    if (taskId) setSelectedTask(taskId);
  }, [taskId]);

  const { data: tasks } = useTasks();

  const {
    data: diff,
    isLoading: diffLoading,
    isError: diffIsError,
    error: diffError,
  } = useQuery({
    queryKey: dashboardQueryKeys.taskDiff(selectedTask),
    queryFn: () => api.getTaskDiff(selectedTask!),
    enabled: !!selectedTask,
  });

  // Only show tasks that have branches (exclude initial/terminal states).
  // API returns lowercase snake_case states.
  const tasksWithBranch = tasks?.filter(
    (t) => !['created', 'cancelled', 'closed'].includes(t.state)
  );

  return (
    <div className="flex h-full min-h-0">
      {/* Task selector sidebar */}
      <div className="w-64 border-r border-zinc-700 overflow-y-auto min-h-0">
        <div className="p-3 border-b border-zinc-700">
          <h3 className="text-xs font-semibold text-zinc-400 uppercase">Tasks</h3>
        </div>
        {tasksWithBranch?.map((task: Task) => (
          <button
            key={task.id}
            onClick={() => setSelectedTask(task.id)}
            className={`w-full text-left px-3 py-2 text-sm border-b border-zinc-800 transition-colors ${
              selectedTask === task.id
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-300'
            }`}
          >
            <div className="truncate font-medium">{task.title}</div>
            <div className="text-xs text-zinc-500 truncate">{task.id.slice(0, 10)}</div>
          </button>
        ))}
        {(!tasksWithBranch || tasksWithBranch.length === 0) && (
          <PanelPlaceholder message="No tasks available" className="p-4" />
        )}
      </div>

      {/* Diff display */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0 min-w-0">
        {!selectedTask && (
          <PanelPlaceholder
            message="Select a task to view its diff"
            centered
            className="flex-1"
          />
        )}
        {selectedTask && diffLoading && (
          <PanelPlaceholder
            message="Loading diff..."
            centered
            animated
            className="flex-1"
          />
        )}
        {selectedTask && diffIsError && (
          <div className="p-4">
            <StatusNotice
              tone="error"
              message={`Failed to load diff: ${getErrorMessage(diffError, 'Unknown error')}`}
            />
          </div>
        )}
        {selectedTask && diff && (
          <>
            {/* Diff header */}
            <div className="p-3 border-b border-zinc-700 bg-zinc-900">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-zinc-200">
                  {diff.branch || 'No branch'}
                </span>
                <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
                  {diff.files_changed} file{diff.files_changed !== 1 ? 's' : ''} changed
                </span>
              </div>
              {diff.stat && (
                <pre className="mt-2 text-xs text-zinc-500 font-mono whitespace-pre-wrap">
                  {diff.stat}
                </pre>
              )}
            </div>

            {/* Diff content */}
            <div className="flex-1 overflow-auto min-h-0">
              {diff.diff ? (
                <pre className="p-4 text-xs font-mono leading-5 whitespace-pre overflow-x-auto">
                  {diff.diff.split('\n').map((line, i) => {
                    let cls = 'text-zinc-400';
                    if (line.startsWith('+') && !line.startsWith('+++'))
                      cls = 'text-emerald-400 bg-emerald-500/10';
                    else if (line.startsWith('-') && !line.startsWith('---'))
                      cls = 'text-red-400 bg-red-500/10';
                    else if (line.startsWith('@@'))
                      cls = 'text-blue-400 bg-blue-500/10';
                    else if (line.startsWith('diff ') || line.startsWith('index '))
                      cls = 'text-zinc-500 font-bold';
                    return (
                      <div key={i} className={`px-2 ${cls}`}>
                        {line || '\u00A0'}
                      </div>
                    );
                  })}
                </pre>
              ) : (
                <PanelPlaceholder
                  message={diff.branch ? 'No changes on this branch yet' : 'No branch assigned to this task'}
                  centered
                  className="flex-1 p-8"
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
