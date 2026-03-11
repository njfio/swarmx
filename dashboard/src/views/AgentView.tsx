import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

const POOL_BG: Record<string, string> = {
  orchestration: 'border-amber-500/30 bg-amber-500/5',
  planning: 'border-blue-500/30 bg-blue-500/5',
  execution: 'border-emerald-500/30 bg-emerald-500/5',
  specialist: 'border-purple-500/30 bg-purple-500/5',
  assurance: 'border-cyan-500/30 bg-cyan-500/5',
  delivery: 'border-orange-500/30 bg-orange-500/5',
};

export function AgentView() {
  const { data: agents } = useQuery({
    queryKey: ['agents'],
    queryFn: api.listAgents,
  });

  const grouped = (agents ?? []).reduce(
    (acc, agent) => {
      const pool = agent.pool;
      if (!acc[pool]) acc[pool] = [];
      acc[pool].push(agent);
      return acc;
    },
    {} as Record<string, typeof agents>,
  );

  return (
    <div className="p-4 space-y-4">
      <h2 className="text-lg font-semibold text-zinc-100">Agents</h2>
      {Object.entries(grouped).map(([pool, poolAgents]) => (
        <div key={pool}>
          <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">
            {pool}
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {poolAgents!.map((agent) => (
              <div
                key={agent.agent_id}
                className={`p-3 rounded border ${POOL_BG[pool] ?? 'border-zinc-700 bg-zinc-800'}`}
              >
                <div className="font-mono text-sm text-zinc-200">@{agent.agent_id}</div>
                <div className="text-xs text-zinc-500 mt-1">{pool}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
