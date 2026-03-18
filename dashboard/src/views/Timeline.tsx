import { useState, useCallback, useEffect, Component, type ErrorInfo, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import { useEventStore, type SseEvent } from '../stores/events';
import { api, type RichMessage } from '../api/client';

// Error boundary to prevent white-screen crashes from bad payload data
class PayloadErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('PayloadDetail crash:', error, info); }
  render() {
    if (this.state.error) {
      return <div className="text-xs text-red-400 bg-red-900/20 rounded px-2 py-1">Render error: {this.state.error}</div>;
    }
    return this.props.children;
  }
}

// ── State styles ───────────────────────────────────────────────────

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
  reviewing:              { bg: 'bg-violet-500',  label: 'Reviewing' },
  review_approved:        { bg: 'bg-emerald-400', label: 'Review OK' },
  review_error:           { bg: 'bg-red-400',     label: 'Review Err' },
  reflecting:             { bg: 'bg-rose-400',    label: 'Reflecting' },
  reflection_complete:    { bg: 'bg-rose-500',    label: 'Reflected' },
  skill_evolve_complete:  { bg: 'bg-rose-600',    label: 'Skill Evolved' },
  scaffold_evolve_complete: { bg: 'bg-rose-600',  label: 'Scaffold Evolved' },
};

const KIND_COLORS: Record<string, string> = {
  TaskAssign:            'text-blue-400',
  Handoff:               'text-orange-400',
  Feedback:              'text-yellow-400',
  ReviewRequest:         'text-purple-400',
  Status:                'text-zinc-400',
  ReflectionRequest:     'text-cyan-400',
  ReflectionComplete:    'text-cyan-300',
  MergeRequest:          'text-green-400',
  SkillInvokeRequest:    'text-indigo-400',
  SkillInvokeComplete:   'text-indigo-300',
  Escalation:            'text-red-400',
  Query:                 'text-zinc-300',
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

  if (state.startsWith('task_assigned_to_')) {
    const target = state.replace('task_assigned_to_', '@');
    return detail ? `→ ${target}: ${detail}` : `→ ${target}`;
  }

  if (detail) return detail;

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

// ── Payload formatters ─────────────────────────────────────────────

function PayloadDetail({ payload }: { payload: Record<string, unknown> }) {
  const type = payload.type as string | undefined;

  switch (type) {
    case 'task_assign':
      return (
        <div className="space-y-1">
          <Collapsible label="Description" defaultOpen>
            <Pre text={payload.description as string} />
          </Collapsible>
          {!!payload.worktree_path && (
            <>
              <Label text="Worktree" />
              <span className="text-cyan-300 font-mono text-xs">{payload.worktree_path as string}</span>
            </>
          )}
        </div>
      );

    case 'handoff':
      return (
        <div className="space-y-1">
          <Collapsible label="Summary" defaultOpen>
            <Pre text={payload.summary as string} />
          </Collapsible>
          {(payload.artifacts as unknown[])?.length > 0 && (
            <Collapsible label={`Artifacts (${(payload.artifacts as unknown[]).length})`}>
              <ul className="list-disc list-inside text-xs text-zinc-300">
                {(payload.artifacts as Array<{ path?: string; description?: string }>).map((a, i) => (
                  <li key={i} className="font-mono">{a.path || a.description || JSON.stringify(a)}</li>
                ))}
              </ul>
            </Collapsible>
          )}
          {(payload.limitations as string[])?.length > 0 && (
            <Collapsible label="Limitations">
              <ul className="list-disc list-inside text-xs text-yellow-300">
                {(payload.limitations as string[]).map((l, i) => <li key={i}>{l}</li>)}
              </ul>
            </Collapsible>
          )}
          {(payload.next_focus as string[])?.length > 0 && (
            <Collapsible label="Next Focus">
              <ul className="list-disc list-inside text-xs text-zinc-300">
                {(payload.next_focus as string[]).map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </Collapsible>
          )}
          {!!payload.verification_report && (
            <Collapsible label="Verification Report">
              <Pre text={JSON.stringify(payload.verification_report, null, 2)} />
            </Collapsible>
          )}
        </div>
      );

    case 'feedback': {
      const severity = payload.severity as string;
      const severityColor = severity === 'blocker' ? 'text-red-400' : severity === 'major' ? 'text-orange-400' : severity === 'minor' ? 'text-yellow-400' : 'text-zinc-400';
      return (
        <div className="space-y-1">
          <div className="flex gap-2 items-center">
            <Label text="Severity" />
            <span className={`text-xs font-semibold ${severityColor}`}>{severity}</span>
          </div>
          <Collapsible label="Description" defaultOpen>
            <Pre text={payload.description as string} />
          </Collapsible>
          {!!payload.evidence && (
            <Collapsible label="Evidence">
              <Pre text={payload.evidence as string} />
            </Collapsible>
          )}
          {!!payload.recommendation && (
            <Collapsible label="Recommendation">
              <Pre text={payload.recommendation as string} />
            </Collapsible>
          )}
        </div>
      );
    }

    case 'review_request':
      return (
        <div className="space-y-1">
          <Collapsible label="Description">
            <Pre text={payload.description as string} />
          </Collapsible>
          <Collapsible label="Handoff Summary">
            <Pre text={payload.handoff_summary as string} />
          </Collapsible>
        </div>
      );

    case 'reflection_request':
      return (
        <div className="space-y-1">
          <Label text="Task" />
          <Pre text={payload.task_description as string} />
          <div className="flex gap-4 text-xs">
            <span className="text-zinc-500">Agent: <span className="text-emerald-400">@{payload.agent_id as string}</span></span>
            <span className="text-zinc-500">Outcome: <span className={payload.outcome === 'pass' ? 'text-green-400' : 'text-red-400'}>{payload.outcome as string}</span></span>
            {(payload.tokens_used as number) > 0 && (
              <span className="text-zinc-500">Tokens: <span className="text-zinc-300">{(payload.tokens_used as number).toLocaleString()}</span></span>
            )}
            {(payload.duration_ms as number) > 0 && (
              <span className="text-zinc-500">Duration: <span className="text-zinc-300">{((payload.duration_ms as number) / 1000).toFixed(1)}s</span></span>
            )}
          </div>
          {(payload.tools_used as string[])?.length > 0 && (
            <div className="flex gap-1 flex-wrap">
              <Label text="Tools" />
              {(payload.tools_used as string[]).map((t, i) => (
                <span key={i} className="bg-zinc-700 text-zinc-300 text-xs px-1.5 py-0.5 rounded font-mono">{t}</span>
              ))}
            </div>
          )}
        </div>
      );

    case 'status':
      return (
        <div className="space-y-1">
          <div className="flex gap-2 items-center">
            <Label text="State" />
            <span className="text-zinc-300 text-xs">{payload.state as string}</span>
          </div>
          {!!payload.detail && (
            <Collapsible label="Detail" defaultOpen>
              <Pre text={payload.detail as string} />
            </Collapsible>
          )}
        </div>
      );

    case 'escalation':
      return (
        <div className="space-y-1">
          <Label text="Reason" />
          <Pre text={payload.reason as string} />
          {!!payload.context && (
            <>
              <Label text="Context" />
              <Pre text={payload.context as string} />
            </>
          )}
        </div>
      );

    case 'merge_request':
      return (
        <div className="flex gap-4 text-xs">
          <span className="text-zinc-500">Branch: <span className="text-green-400 font-mono">{payload.branch as string}</span></span>
          <span className="text-zinc-500">Target: <span className="text-blue-400 font-mono">{payload.target as string}</span></span>
        </div>
      );

    case 'skill_invoke_request':
      return (
        <div className="space-y-1">
          <div className="flex gap-4 text-xs">
            <span className="text-zinc-500">Skill: <span className="text-indigo-400">{payload.skill_id as string}</span></span>
            <span className="text-zinc-500">Trigger: <span className="text-zinc-300">{payload.trigger as string}</span></span>
          </div>
          {(payload.changed_files as string[])?.length > 0 && (
            <>
              <Label text="Changed Files" />
              <ul className="list-disc list-inside text-xs text-zinc-300 font-mono">
                {(payload.changed_files as string[]).map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            </>
          )}
        </div>
      );

    case 'skill_invoke_complete':
      return (
        <div className="space-y-1">
          <div className="flex gap-4 text-xs">
            <span className="text-zinc-500">Skill: <span className="text-indigo-400">{payload.skill_id as string}</span></span>
            <span className="text-zinc-500">Result: <span className={payload.success ? 'text-green-400' : 'text-red-400'}>{payload.success ? 'success' : 'failed'}</span></span>
          </div>
          {!!payload.output && <Pre text={payload.output as string} />}
        </div>
      );

    case 'tree_search_complete':
      return (
        <div className="flex gap-4 text-xs">
          <span className="text-zinc-500">Branches: <span className="text-zinc-300">{payload.branches_explored as number}</span></span>
          <span className="text-zinc-500">Max Depth: <span className="text-zinc-300">{payload.max_depth_reached as number}</span></span>
          {payload.winner_score != null && (
            <span className="text-zinc-500">Winner Score: <span className="text-green-400">{(payload.winner_score as number).toFixed(2)}</span></span>
          )}
        </div>
      );

    case 'query':
      return <Pre text={payload.question as string} />;

    default:
      // Fallback: render raw JSON for unknown types
      return <Pre text={JSON.stringify(payload, null, 2)} />;
  }
}

function Label({ text }: { text: string }) {
  return <span className="text-zinc-500 text-xs font-semibold uppercase tracking-wider">{text}</span>;
}

function Pre({ text }: { text: unknown }) {
  if (!text) return null;
  // Ensure we always pass a string to Markdown
  const content = typeof text === 'string' ? text : JSON.stringify(text, null, 2);
  return (
    <div className="text-xs text-zinc-300 bg-zinc-900 rounded px-2 py-1.5 overflow-x-auto max-h-60 overflow-y-auto prose prose-invert prose-xs max-w-none
      prose-headings:text-zinc-200 prose-headings:text-xs prose-headings:font-semibold prose-headings:mt-2 prose-headings:mb-1
      prose-p:my-1 prose-p:text-zinc-300
      prose-li:my-0 prose-li:text-zinc-300
      prose-code:text-cyan-300 prose-code:bg-zinc-800 prose-code:px-1 prose-code:rounded prose-code:text-[10px]
      prose-pre:bg-zinc-950 prose-pre:rounded prose-pre:p-2 prose-pre:my-1
      prose-strong:text-zinc-100
      prose-a:text-blue-400">
      <Markdown>{content}</Markdown>
    </div>
  );
}

function Collapsible({ label, defaultOpen = false, forceOpen, children }: { label: string; defaultOpen?: boolean; forceOpen?: boolean; children: React.ReactNode }) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = forceOpen !== undefined ? forceOpen : localOpen;
  return (
    <div>
      <button
        onClick={(e) => { e.stopPropagation(); setLocalOpen(!localOpen); }}
        className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 transition-colors w-full text-left"
      >
        <span className="text-[10px]">{open ? '▾' : '▸'}</span>
        <span className="font-semibold uppercase tracking-wider text-zinc-500">{label}</span>
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

// ── API ────────────────────────────────────────────────────────────

async function fetchMessages(taskId: string): Promise<RichMessage[]> {
  try {
    return await api.getTaskMessages(taskId);
  } catch {
    return [];
  }
}

// ── Components ─────────────────────────────────────────────────────

function MessageRow({ msg, forceExpanded }: { msg: RichMessage; forceExpanded?: boolean }) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = forceExpanded !== undefined ? forceExpanded : localExpanded;
  const kindColor = KIND_COLORS[msg.kind] || 'text-zinc-400';

  return (
    <div className="border-b border-zinc-800/30">
      {/* Header line — clickable */}
      <button
        onClick={(e) => { e.stopPropagation(); setLocalExpanded(!localExpanded); }}
        className="flex items-center gap-2 text-xs py-2 px-3 w-full text-left hover:bg-zinc-800/30 transition-colors"
      >
        <span className="text-[10px] text-zinc-500">{expanded ? '▾' : '▸'}</span>
        <span className="text-zinc-600 font-mono whitespace-nowrap">
          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 } as Intl.DateTimeFormatOptions)}
        </span>
        <span className={`font-semibold ${kindColor}`}>{msg.kind}</span>
        <span className="text-emerald-400 font-mono">
          @{msg.from_agent} → @{msg.to_agent}
        </span>
      </button>
      {/* Payload detail — collapsible */}
      {expanded && (
        <div className="ml-8 pb-2 px-3">
          <PayloadErrorBoundary>
            <PayloadDetail payload={msg.payload} />
          </PayloadErrorBoundary>
        </div>
      )}
    </div>
  );
}

function ExpandedTrace({ taskId }: { taskId: string }) {
  const [messages, setMessages] = useState<RichMessage[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // undefined = individual control, true/false = forced all — must be before early returns
  const [allExpanded, setAllExpanded] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchMessages(taskId)
      .then((msgs) => {
        if (!cancelled) {
          setMessages(msgs);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(String(e));
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [taskId]);

  if (loading) {
    return (
      <div className="px-4 py-3 text-xs text-zinc-500 animate-pulse">
        Loading message trace...
      </div>
    );
  }

  if (error) {
    return (
      <div className="px-4 py-3 text-xs text-red-400">
        Failed to load messages: {error}
      </div>
    );
  }

  if (!messages || messages.length === 0) {
    return (
      <div className="px-4 py-3 text-xs text-zinc-600">
        No messages recorded for this task.
      </div>
    );
  }

  return (
    <div className="bg-zinc-900/50 border-l-2 border-blue-500/30 ml-2">
      <div className="px-3 py-1.5 text-xs text-zinc-500 border-b border-zinc-800/50 flex justify-between items-center">
        <span>{messages.length} messages</span>
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => { e.stopPropagation(); setAllExpanded(allExpanded === true ? undefined : true); }}
            className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
              allExpanded === true
                ? 'bg-blue-500/20 text-blue-300'
                : 'bg-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
            title="Expand all messages"
          >
            Expand All
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); setAllExpanded(allExpanded === false ? undefined : false); }}
            className={`px-1.5 py-0.5 rounded text-[10px] transition-colors ${
              allExpanded === false
                ? 'bg-blue-500/20 text-blue-300'
                : 'bg-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
            title="Collapse all messages"
          >
            Collapse All
          </button>
          <span className="font-mono">{taskId.slice(-8)}</span>
        </div>
      </div>
      {messages.map((msg) => (
        <MessageRow key={msg.id} msg={msg} forceExpanded={allExpanded} />
      ))}
    </div>
  );
}

export function Timeline({ taskId }: { taskId?: string | null }) {
  const allEvents = useEventStore((s) => s.events);
  const events = taskId ? allEvents.filter((e) => e.task_id === taskId) : allEvents;
  // Track expanded row by stable event key (not index, which shifts as new events arrive)
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const toggleExpand = useCallback((key: string) => {
    setExpandedKey((prev) => (prev === key ? null : key));
  }, []);

  if (events.length === 0) {
    return (
      <div className="p-4 text-zinc-500">
        {taskId ? 'No events for this task yet.' : 'No events yet. Events will appear here when tasks are running.'}
      </div>
    );
  }

  // Reverse for display (newest first), but keep stable indices
  const reversed = [...events].reverse();

  return (
    <div className="p-4 overflow-y-auto">
      <h2 className="text-lg font-semibold text-zinc-100 mb-3">
        Event Timeline
        {taskId && <span className="text-xs text-zinc-500 font-normal ml-2">filtered by task</span>}
      </h2>
      <div className="space-y-0">
        {reversed.map((event: SseEvent, i: number) => {
          const style = getStyle(event.state);
          const desc = describeEvent(event);
          // Use original (non-reversed) index for stable identity across re-renders
          const stableKey = `${event.timestamp}-${event.task_id}-${event.state}`;
          const isExpanded = expandedKey === stableKey;

          return (
            <div key={stableKey + `-${i}`}>
              <div
                onClick={() => toggleExpand(stableKey)}
                className={`flex items-start gap-2 py-1.5 px-2 text-sm border-b border-zinc-800/50 cursor-pointer rounded transition-colors ${
                  isExpanded ? 'bg-zinc-800/60' : 'hover:bg-zinc-800/30'
                }`}
              >
                {/* Expand indicator */}
                <span className="text-zinc-600 text-xs mt-0.5 w-3 flex-shrink-0">
                  {isExpanded ? '▾' : '▸'}
                </span>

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

              {/* Expanded trace */}
              {isExpanded && <ExpandedTrace taskId={event.task_id} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
