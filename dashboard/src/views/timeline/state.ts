import { useMemo } from 'react';
import { useEventStore, type SseEvent } from '../../stores/events';

export const STATE_STYLES: Record<string, { bg: string; label: string }> = {
  planning_started: { bg: 'bg-blue-500', label: 'Planning' },
  gate1_passed: { bg: 'bg-blue-400', label: 'Gate 1 OK' },
  gate1_failed: { bg: 'bg-red-500', label: 'Gate 1 Fail' },
  gate2_passed: { bg: 'bg-blue-400', label: 'Gate 2 OK' },
  gate2_failed: { bg: 'bg-red-500', label: 'Gate 2 Fail' },
  sub_tasks_dispatched: { bg: 'bg-indigo-500', label: 'Dispatched' },
  in_progress: { bg: 'bg-amber-500', label: 'Working' },
  in_review: { bg: 'bg-purple-500', label: 'In Review' },
  approved: { bg: 'bg-emerald-500', label: 'Approved' },
  merged: { bg: 'bg-green-600', label: 'Merged' },
  worktree_created: { bg: 'bg-cyan-500', label: 'Worktree' },
  handoff: { bg: 'bg-orange-400', label: 'Handoff' },
  feedback: { bg: 'bg-yellow-500', label: 'Feedback' },
  review_dispatched: { bg: 'bg-purple-400', label: 'Review' },
  amending: { bg: 'bg-yellow-600', label: 'Amending' },
  arbiter_hold: { bg: 'bg-red-400', label: 'Held' },
  gate3_failed: { bg: 'bg-red-500', label: 'Gate 3 Fail' },
  reviewing: { bg: 'bg-violet-500', label: 'Reviewing' },
  review_approved: { bg: 'bg-emerald-400', label: 'Review OK' },
  review_error: { bg: 'bg-red-400', label: 'Review Err' },
  reflecting: { bg: 'bg-rose-400', label: 'Reflecting' },
  reflection_complete: { bg: 'bg-rose-500', label: 'Reflected' },
  skill_evolve_complete: { bg: 'bg-rose-600', label: 'Skill Evolved' },
  scaffold_evolve_complete: { bg: 'bg-rose-600', label: 'Scaffold Evolved' },
};

export const KIND_COLORS: Record<string, string> = {
  TaskAssign: 'text-blue-400',
  Handoff: 'text-orange-400',
  Feedback: 'text-yellow-400',
  ReviewRequest: 'text-purple-400',
  Status: 'text-zinc-400',
  ReflectionRequest: 'text-cyan-400',
  ReflectionComplete: 'text-cyan-300',
  MergeRequest: 'text-green-400',
  SkillInvokeRequest: 'text-indigo-400',
  SkillInvokeComplete: 'text-indigo-300',
  Escalation: 'text-red-400',
  Query: 'text-zinc-300',
};

export function getStyle(state: string): { bg: string; label: string } {
  if (STATE_STYLES[state]) return STATE_STYLES[state];
  if (state.startsWith('task_assigned_to_')) {
    return { bg: 'bg-blue-500', label: 'Assigned' };
  }
  return { bg: 'bg-zinc-500', label: state.replace(/_/g, ' ') };
}

export function formatAgent(event: SseEvent): string {
  const from = `@${event.agent_id}`;
  if (event.to && event.to !== event.agent_id && event.to !== '@conductor') {
    return `${from} → @${event.to}`;
  }
  return from;
}

export function describeEvent(event: SseEvent): string {
  const { state, detail, to } = event;

  if (state.startsWith('task_assigned_to_')) {
    const target = state.replace('task_assigned_to_', '@');
    return detail ? `→ ${target}: ${detail}` : `→ ${target}`;
  }

  if (detail) return detail;

  switch (state) {
    case 'planning_started':
      return 'Task entering planning pipeline';
    case 'gate1_passed':
      return 'Spec validated, routing to @architect';
    case 'gate2_passed':
      return 'Architecture approved, routing to @planner';
    case 'in_progress':
      return `Working${to ? ` (${to})` : ''}`;
    case 'in_review':
      return 'Dispatched to assurance pool';
    case 'approved':
      return 'All assurance agents approved';
    case 'merged':
      return 'Changes merged';
    case 'handoff':
      return 'Agent completed work';
    case 'review_dispatched':
      return `Sent to @${to}`;
    default:
      return '';
  }
}

export function useTimelineEvents(taskId?: string | null): SseEvent[] {
  const allEvents = useEventStore((state) => state.events);

  return useMemo(() => {
    const filtered = taskId ? allEvents.filter((event) => event.task_id === taskId) : allEvents;
    return [...filtered].reverse();
  }, [allEvents, taskId]);
}
