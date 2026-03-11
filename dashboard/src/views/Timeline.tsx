import { useEventStore, type SseEvent } from '../stores/events';

export function Timeline() {
  const events = useEventStore((s) => s.events);

  if (events.length === 0) {
    return (
      <div className="p-4 text-zinc-500">
        No events yet. Events will appear here when tasks are running.
      </div>
    );
  }

  return (
    <div className="p-4 space-y-1 overflow-y-auto">
      <h2 className="text-lg font-semibold text-zinc-100 mb-3">Event Timeline</h2>
      {[...events].reverse().map((event: SseEvent, i: number) => (
        <div key={i} className="flex items-start gap-3 py-1.5 text-sm border-b border-zinc-800">
          <span className="text-zinc-500 font-mono text-xs whitespace-nowrap">
            {new Date(event.timestamp).toLocaleTimeString()}
          </span>
          <span className="text-emerald-400 font-mono">@{event.agent_id}</span>
          <span className="text-zinc-400">{event.state}</span>
          <span className="text-zinc-600 font-mono text-xs truncate">{event.task_id}</span>
        </div>
      ))}
    </div>
  );
}
