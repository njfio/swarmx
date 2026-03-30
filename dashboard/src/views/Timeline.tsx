import { useCallback, useState } from 'react';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { useTimelineEvents } from './timeline/state';
import { TimelineRow } from './timeline/sections';

export function Timeline({ taskId }: { taskId?: string | null }) {
  const events = useTimelineEvents(taskId);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const toggleExpand = useCallback((key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  }, []);

  if (events.length === 0) {
    return (
      <PanelPlaceholder
        message={
          taskId
            ? 'No events for this task yet.'
            : 'No events yet. Events will appear here when tasks are running.'
        }
        className="p-4"
      />
    );
  }

  return (
    <div className="p-4 overflow-y-auto">
      <h2 className="text-lg font-semibold text-zinc-100 mb-3">
        Event Timeline
        {taskId && <span className="text-xs text-zinc-500 font-normal ml-2">filtered by task</span>}
      </h2>
      <div className="space-y-0">
        {events.map((event, index) => {
          const stableKey = `${event.timestamp}-${event.task_id}-${event.state}`;
          return (
            <TimelineRow
              key={`${stableKey}-${index}`}
              event={event}
              isExpanded={expandedKey === stableKey}
              onToggle={() => toggleExpand(stableKey)}
            />
          );
        })}
      </div>
    </div>
  );
}
