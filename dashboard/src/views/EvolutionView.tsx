import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

const STATUS_COLORS: Record<string, string> = {
  proposed: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  testing: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  applied: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  rejected: 'bg-red-500/10 text-red-400 border-red-500/30',
  rolled_back: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/30',
};

export function EvolutionView() {
  const queryClient = useQueryClient();
  const { data: evolutions } = useQuery({
    queryKey: ['evolutions'],
    queryFn: () => api.listEvolutions(),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.approveEvolution(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['evolutions'] }),
  });

  return (
    <div className="p-4 space-y-4">
      <h2 className="text-lg font-semibold text-zinc-100">Evolutions</h2>
      {evolutions?.length === 0 && (
        <p className="text-sm text-zinc-500">No evolutions</p>
      )}
      <div className="space-y-2">
        {evolutions?.map((evo) => (
          <div key={evo.id} className="p-3 bg-zinc-800 rounded border border-zinc-700">
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-zinc-400">{evo.id.slice(0, 13)}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS_COLORS[evo.status] ?? 'text-zinc-400'}`}>
                    {evo.status}
                  </span>
                </div>
                <div className="text-sm text-zinc-200 mt-1">{evo.reason}</div>
              </div>
              <div className="text-right text-xs text-zinc-500">
                <div>{evo.kind}</div>
                <div>Target: {evo.target}</div>
                <div>Safety: {evo.safety_tier}</div>
              </div>
            </div>
            <div className="flex justify-between items-center mt-2 text-xs text-zinc-500">
              <span>Score: {evo.pre_score.toFixed(2)} → {evo.post_score?.toFixed(2) ?? '—'}</span>
              {evo.status === 'proposed' && (
                <button
                  onClick={() => approveMutation.mutate(evo.id)}
                  disabled={approveMutation.isPending}
                  className="px-2 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded disabled:opacity-50"
                >
                  Approve
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
