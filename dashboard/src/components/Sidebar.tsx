import { useQuery } from '@tanstack/react-query';
import { api, type Task, type Agent } from '../api/client';

const STATE_COLORS: Record<string, string> = {
  '"Created"': 'bg-zinc-500',
  '"Assigned"': 'bg-blue-500',
  '"InProgress"': 'bg-amber-500',
  '"InReview"': 'bg-purple-500',
  '"Approved"': 'bg-emerald-500',
  '"Merged"': 'bg-green-600',
  '"Verified"': 'bg-green-400',
  '"Closed"': 'bg-zinc-600',
  '"Cancelled"': 'bg-red-500',
};

const POOL_COLORS: Record<string, string> = {
  orchestration: 'text-amber-400',
  planning: 'text-blue-400',
  execution: 'text-emerald-400',
  specialist: 'text-purple-400',
  assurance: 'text-cyan-400',
  delivery: 'text-orange-400',
};

function stateColor(state: string): string {
  return STATE_COLORS[state] ?? 'bg-zinc-500';
}

function stateLabel(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed === 'object') return Object.keys(parsed)[0];
  } catch { /* ignore */ }
  return state;
}

interface SidebarProps {
  selectedTask: string | null;
  onSelectTask: (id: string) => void;
}

export function Sidebar({ selectedTask, onSelectTask }: SidebarProps) {
  const { data: tasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.listTasks(),
  });
  const { data: agents } = useQuery({
    queryKey: ['agents'],
    queryFn: api.listAgents,
  });

  return (
    <aside className="w-64 bg-zinc-900 border-r border-zinc-700 overflow-y-auto flex flex-col">
      <div className="p-3 border-b border-zinc-700">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Tasks</h2>
      </div>
      <div className="flex-1 overflow-y-auto">
        {tasks?.length === 0 && (
          <p className="p-3 text-xs text-zinc-500">No tasks</p>
        )}
        {tasks?.map((task: Task) => (
          <button
            key={task.id}
            onClick={() => onSelectTask(task.id)}
            className={`w-full text-left px-3 py-2 text-sm border-b border-zinc-800 hover:bg-zinc-800 transition-colors ${
              selectedTask === task.id ? 'bg-zinc-800 border-l-2 border-l-emerald-500' : ''
            }`}
          >
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${stateColor(task.state)}`} />
              <span className="truncate text-zinc-200">{task.title}</span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500">
              <span>{stateLabel(task.state)}</span>
              {task.agent && <span>@{task.agent}</span>}
            </div>
          </button>
        ))}
      </div>

      <div className="p-3 border-t border-zinc-700">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Agents</h2>
        <div className="space-y-1">
          {agents?.map((agent: Agent) => (
            <div key={agent.agent_id} className="flex items-center gap-2 text-xs">
              <span className={`${POOL_COLORS[agent.pool] ?? 'text-zinc-400'}`}>
                @{agent.agent_id}
              </span>
              <span className="text-zinc-600">{agent.pool}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
