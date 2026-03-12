import { useQuery } from '@tanstack/react-query';
import { api, type Task, type Agent } from '../api/client';

const STATE_COLORS: Record<string, string> = {
  created: 'bg-zinc-500',
  assigned: 'bg-blue-500',
  in_progress: 'bg-amber-500',
  in_review: 'bg-purple-500',
  approved: 'bg-emerald-500',
  merged: 'bg-green-600',
  verified: 'bg-green-400',
  closed: 'bg-zinc-600',
  cancelled: 'bg-red-500',
  blocked: 'bg-yellow-600',
};

const POOL_COLORS: Record<string, string> = {
  orchestration: 'text-amber-400',
  planning: 'text-blue-400',
  execution: 'text-emerald-400',
  specialist: 'text-purple-400',
  assurance: 'text-cyan-400',
  delivery: 'text-orange-400',
};

function parseState(state: string): { status: string; reason?: string } {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return { status: parsed.toLowerCase() };
    if (typeof parsed === 'object') {
      const key = Object.keys(parsed)[0];
      return { status: key.toLowerCase(), reason: parsed[key]?.reason };
    }
  } catch { /* ignore */ }
  return { status: state.toLowerCase() };
}

function stateColor(state: string): string {
  const { status } = parseState(state);
  return STATE_COLORS[status] ?? 'bg-zinc-500';
}

function stateLabel(state: string): string {
  const { status, reason } = parseState(state);
  const label = status.replace(/_/g, ' ');
  if (reason) return `${label}: ${reason}`;
  return label;
}

interface SidebarProps {
  selectedTask: string | null;
  onSelectTask: (id: string) => void;
}

export function Sidebar({ selectedTask, onSelectTask }: SidebarProps) {
  const { data: tasks } = useQuery({
    queryKey: ['tasks'],
    queryFn: () => api.listTasks(),
    refetchInterval: 3000,
  });
  const { data: agents } = useQuery({
    queryKey: ['agents'],
    queryFn: api.listAgents,
    refetchInterval: 5000,
  });

  // Build map of which agents are busy on which tasks
  const agentTasks = new Map<string, string>();
  if (tasks) {
    for (const task of tasks) {
      if (task.agent) {
        const { status } = parseState(task.state);
        if (['in_progress', 'assigned', 'in_review'].includes(status)) {
          const agentName = task.agent.replace(/^@/, '');
          agentTasks.set(agentName, task.title);
        }
      }
    }
  }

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
              <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${stateColor(task.state)}`} />
              <span className="truncate text-zinc-200">{task.title}</span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500">
              <span className={`${stateColor(task.state).replace('bg-', 'text-')}`}>
                {stateLabel(task.state)}
              </span>
              {task.agent && (
                <span className="text-emerald-400/70">{task.agent}</span>
              )}
            </div>
          </button>
        ))}
      </div>

      <div className="p-3 border-t border-zinc-700">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Agents</h2>
        <div className="space-y-1.5">
          {agents?.map((agent: Agent) => {
            const busy = agentTasks.get(agent.agent_id);
            return (
              <div key={agent.agent_id} className="flex items-start gap-2 text-xs">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full mt-1 flex-shrink-0 ${
                    busy ? 'bg-amber-400 animate-pulse' : 'bg-zinc-600'
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={POOL_COLORS[agent.pool] ?? 'text-zinc-400'}>
                      @{agent.agent_id}
                    </span>
                    <span className="text-zinc-700">{agent.pool}</span>
                  </div>
                  {busy && (
                    <div className="text-zinc-500 truncate">{busy}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
