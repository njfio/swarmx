import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { useEventStore } from '../stores/events';

export function TopBar() {
  const { data: health } = useQuery({
    queryKey: ['health'],
    queryFn: api.health,
  });
  const connected = useEventStore((s) => s.connected);

  const uptime = health?.uptime_seconds ?? 0;
  const hours = Math.floor(uptime / 3600);
  const mins = Math.floor((uptime % 3600) / 60);

  return (
    <header className="flex items-center justify-between px-4 py-2 bg-zinc-900 border-b border-zinc-700 text-sm">
      <div className="flex items-center gap-3">
        <span className="font-bold text-emerald-400">SwarmX</span>
        <span className={`inline-block w-2 h-2 rounded-full ${health?.running ? 'bg-emerald-500' : 'bg-red-500'}`} />
        <span className="text-zinc-400">
          {health?.running ? 'Running' : 'Offline'}
        </span>
      </div>
      <div className="flex items-center gap-4 text-zinc-400">
        <span>{health?.active_agents ?? 0} agents</span>
        <span>Uptime: {hours}h {mins}m</span>
        <span className={`flex items-center gap-1 ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          SSE {connected ? 'connected' : 'disconnected'}
        </span>
      </div>
    </header>
  );
}
