import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

interface TaskDetailProps {
  taskId: string;
}

export function TaskDetail({ taskId }: TaskDetailProps) {
  const queryClient = useQueryClient();
  const { data: task, isLoading } = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.getTask(taskId),
  });
  const { data: report } = useQuery({
    queryKey: ['report', taskId],
    queryFn: () => api.getTaskReport(taskId),
  });

  const vetoMutation = useMutation({
    mutationFn: (reason: string) => api.vetoTask(taskId, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
  });

  const approveMutation = useMutation({
    mutationFn: () => api.approveTask(taskId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['task', taskId] }),
  });

  if (isLoading || !task) {
    return <div className="p-4 text-zinc-400">Loading...</div>;
  }

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      <div>
        <h2 className="text-lg font-semibold text-zinc-100">{task.title}</h2>
        <p className="text-sm text-zinc-400 mt-1">{task.description}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <span className="text-zinc-500">ID:</span>{' '}
          <span className="text-zinc-300 font-mono text-xs">{task.id}</span>
        </div>
        <div>
          <span className="text-zinc-500">State:</span>{' '}
          <span className="text-zinc-300">{task.state}</span>
        </div>
        <div>
          <span className="text-zinc-500">Agent:</span>{' '}
          <span className="text-zinc-300">{task.agent ?? 'unassigned'}</span>
        </div>
        <div>
          <span className="text-zinc-500">Tokens:</span>{' '}
          <span className="text-zinc-300">{task.tokens_used.toLocaleString()}</span>
        </div>
        <div>
          <span className="text-zinc-500">Created:</span>{' '}
          <span className="text-zinc-300">{new Date(task.created_at).toLocaleString()}</span>
        </div>
        <div>
          <span className="text-zinc-500">Updated:</span>{' '}
          <span className="text-zinc-300">{new Date(task.updated_at).toLocaleString()}</span>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => approveMutation.mutate()}
          disabled={approveMutation.isPending}
          className="px-3 py-1.5 text-sm bg-emerald-700 hover:bg-emerald-600 text-white rounded disabled:opacity-50"
        >
          Approve
        </button>
        <button
          onClick={() => vetoMutation.mutate('Vetoed from dashboard')}
          disabled={vetoMutation.isPending}
          className="px-3 py-1.5 text-sm bg-red-700 hover:bg-red-600 text-white rounded disabled:opacity-50"
        >
          Veto
        </button>
      </div>

      {report && report.messages.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-zinc-400 mb-2">Message History</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {report.messages.map((msg) => (
              <div key={msg.id} className="p-2 bg-zinc-800 rounded text-xs">
                <div className="flex justify-between text-zinc-500">
                  <span>
                    @{msg.from_agent} → @{msg.to_agent}
                  </span>
                  <span>{new Date(msg.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="text-zinc-400 mt-1">{msg.kind}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
