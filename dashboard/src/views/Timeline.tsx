import { useEventStore, type SseEvent } from '../stores/events';

const STATE_STYLES: Record<string, { bg: string; label: string }> = {
  planning_started:       { bg: 'bg-blue-500',    label: 'Planning' },
  gate1_passed:           { bg: 'bg-blue-400',    label: 'Gate 1 OK' },
  gate1_failed:           { bg: 'bg-red-500',     label: 'Gate 1 Fail' },
  gate2_passed:           { bg: 'bg-blue-400',    label: 'Gate 2 OK' },
  gate2_failed:           { bg: 'bg-red-500',     label: 'Gate 2 Fail' },
  sub_tasks_dispatched:   { bg: 'bg-indigo-500',  label: 'Dispatched' },
  in_progress:            { bg: 'bg-amber-500',   label: 'Working' },
  in_review:              { bg: 'bg-purple-500',  label: 'In Review' },
  approved:               { bg: 'bg-emerald-500', label: 'Approved' },
  merged:                 { bg: 'bg-green-600',   label: 'Merged' },
  worktree_created:       { bg: 'bg-cyan-500',    label: 'Worktree' },
  handoff:                { bg: 'bg-orange-400',  label: 'Handoff' },
  feedback:               { bg: 'bg-yellow-500',  label: 'Feedback' },
  review_dispatched:      { bg: 'bg-purple-400',  label: 'Review' },
  amending:               { bg: 'bg-yellow-600',  label: 'Amending' },
  arbiter_hold:           { bg: 'bg-red-400',     label: 'Held' },
  gate3_failed:           { bg: 'bg-red-500',     label: 'Gate 3 Fail' },
};

function getStyle(state: string): { bg: string; label: string } {
  if (STATE_STYLES[state]) return STATE_STYLES[state];
  if (state.startsWith('task_assigned_to_')) {
    return { bg: 'bg-blue-500', label: 'Assigned' };
  }
  return { bg: 'bg-zinc-500', label: state.replace(/_/g, ' ') };
}

function formatAgent(event: SseEvent): string {
  const from = `@${event.agent_id}`;
  if (event.to && event.to !== event.agent_id && event.to !== '@conductor') {
    return `${from} → @${event.to}`;
  }
  return from;
}

function describeEvent(event: SseEvent): string {
  const { state, detail, to } = event;

  // For task assignments, show who it's going to
  if (state.startsWith('task_assigned_to_')) {
    const target = state.replace('task_assigned_to_', '@');
    return detail ? `→ ${target}: ${detail}` : `→ ${target}`;
  }

  if (detail) return detail;

  // Fallback descriptions
  switch (state) {
    case 'planning_started': return 'Task entering planning pipeline';
    case 'gate1_passed': return 'Spec validated, routing to @architect';
    case 'gate2_passed': return 'Architecture approved, routing to @planner';
    case 'in_progress': return `Working${to ? ` (${to})` : ''}`;
    case 'in_review': return 'Dispatched to assurance pool';
    case 'approved': return 'All assurance agents approved';
    case 'merged': return 'Changes merged';
    case 'handoff': return 'Agent completed work';
    case 'review_dispatched': return `Sent to @${to}`;
    default: return '';
  }
}

export function Timeline({ taskId }: { taskId?: string | null }) {
  const allEvents = useEventStore((s) => s.events);
  const events = taskId ? allEvents.filter((e) => e.task_id === taskId) : allEvents;

  if (events.length === 0) {
    return (
      <div className="p-4 text-zinc-500">
        {taskId ? 'No events for this task yet.' : 'No events yet. Events will appear here when tasks are running.'}
      </div>
    );
  }

  return (
    <div className="p-4 overflow-y-auto">
      <h2 className="text-lg font-semibold text-zinc-100 mb-3">
        Event Timeline
        {taskId && <span className="text-xs text-zinc-500 font-normal ml-2">filtered by task</span>}
      </h2>
      <div className="space-y-0.5">
        {[...events].reverse().map((event: SseEvent, i: number) => {
          const style = getStyle(event.state);
          const desc = describeEvent(event);
          return (
            <div
              key={`${event.timestamp}-${event.task_id}-${event.state}-${i}`}
              className="flex items-start gap-2 py-1.5 px-2 text-sm border-b border-zinc-800/50 hover:bg-zinc-800/30 rounded"
            >
              {/* Timestamp */}
              <span className="text-zinc-500 font-mono text-xs whitespace-nowrap mt-0.5">
                {new Date(event.timestamp).toLocaleTimeString()}
              </span>

              {/* State badge */}
              <span
                className={`${style.bg} text-white text-xs font-medium px-1.5 py-0.5 rounded whitespace-nowrap`}
              >
                {style.label}
              </span>

              {/* Agent flow */}
              <span className="text-emerald-400 font-mono text-xs whitespace-nowrap mt-0.5">
                {formatAgent(event)}
              </span>

              {/* Description */}
              {desc && (
                <span className="text-zinc-400 text-xs mt-0.5 truncate flex-1">
                  {desc}
                </span>
              )}

              {/* Task ID (short) */}
              <span className="text-zinc-600 font-mono text-xs whitespace-nowrap mt-0.5">
                {event.task_id.slice(-8)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
