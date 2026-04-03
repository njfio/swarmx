import { useState, useEffect, useCallback } from 'react';
import { useEventStore } from '../stores/events';
import type { Health } from '../api/client';

type HealthStatus = 'green' | 'yellow' | 'red';

function formatUptime(s: number): string {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

const statusColors: Record<HealthStatus, string> = {
  green: '#22c55e',
  yellow: '#eab308',
  red: '#ef4444',
};

const statusLabels: Record<HealthStatus, string> = {
  green: 'Healthy',
  yellow: 'Slow',
  red: 'Unreachable',
};

function HealthIndicator() {
  const [status, setStatus] = useState<HealthStatus>('red');
  const [health, setHealth] = useState<Health | null>(null);
  const [latency, setLatency] = useState<number | null>(null);

  const check = useCallback(async () => {
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('/api/health', { signal: controller.signal });
      clearTimeout(timeout);
      const elapsed = Date.now() - start;
      const data: Health = await res.json();
      setHealth(data);
      setLatency(elapsed);
      setStatus(elapsed < 2000 ? 'green' : 'yellow');
    } catch {
      setStatus('red');
      setHealth(null);
      setLatency(null);
    }
  }, []);

  useEffect(() => {
    const initialCheck = window.setTimeout(() => {
      void check();
    }, 0);
    const interval = window.setInterval(() => {
      void check();
    }, 5000);

    return () => {
      window.clearTimeout(initialCheck);
      window.clearInterval(interval);
    };
  }, [check]);

  const uptime = health?.uptime_seconds ?? 0;
  const tooltipLines = [
    `Daemon: ${statusLabels[status]}`,
    health?.running != null ? `Running: ${health.running}` : null,
    latency != null ? `Latency: ${latency}ms` : 'Latency: --',
    `Uptime: ${formatUptime(uptime)}`,
    health?.active_agents != null ? `Active agents: ${health.active_agents}` : null,
  ].filter(Boolean).join('\n');

  return (
    <div className="flex items-center gap-2" title={tooltipLines}>
      <div
        className="w-2.5 h-2.5 rounded-full flex-shrink-0"
        style={{ backgroundColor: statusColors[status] }}
      />
      <span className="text-zinc-300 font-medium">{statusLabels[status]}</span>
      {health && (
        <span className="text-zinc-500">{formatUptime(uptime)}</span>
      )}
    </div>
  );
}

export function TopBar() {
  const connected = useEventStore((s) => s.connected);

  return (
    <header className="flex items-center justify-between px-4 py-2 bg-zinc-900 border-b border-zinc-700 text-sm">
      <div className="flex items-center gap-3">
        <span className="font-bold text-emerald-400">SwarmX</span>
        <HealthIndicator />
      </div>
      <div className="flex items-center gap-4 text-zinc-400">
        <span className={`flex items-center gap-1 ${connected ? 'text-emerald-400' : 'text-amber-400'}`}>
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          SSE {connected ? 'connected' : 'disconnected'}
        </span>
      </div>
    </header>
  );
}
