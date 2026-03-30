import { Component, type ErrorInfo, type ReactNode, useState } from 'react';
import Markdown from 'react-markdown';
import { PanelPlaceholder } from '../../components/PanelPlaceholder';
import { StatusNotice } from '../../components/StatusNotice';
import type { RichMessage } from '../../api/client';
import { useTaskMessages } from '../../hooks/useTaskMessages';
import { type SseEvent } from '../../stores/events';
import { KIND_COLORS, describeEvent, formatAgent, getStyle } from './state';

class PayloadErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PayloadDetail crash:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="text-xs text-red-400 bg-red-900/20 rounded px-2 py-1">
          Render error: {this.state.error}
        </div>
      );
    }

    return this.props.children;
  }
}

function Label({ text }: { text: string }) {
  return <span className="text-zinc-500 text-xs font-semibold uppercase tracking-wider">{text}</span>;
}

function Pre({ text }: { text: unknown }) {
  if (!text) return null;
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

function Collapsible({
  label,
  defaultOpen = false,
  forceOpen,
  children,
}: {
  label: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  children: React.ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = forceOpen !== undefined ? forceOpen : localOpen;

  return (
    <div>
      <button
        onClick={(event) => {
          event.stopPropagation();
          setLocalOpen(!localOpen);
        }}
        className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 transition-colors w-full text-left"
      >
        <span className="text-[10px]">{open ? '▾' : '▸'}</span>
        <span className="font-semibold uppercase tracking-wider text-zinc-500">{label}</span>
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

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
                {(payload.artifacts as Array<{ path?: string; description?: string }>).map((artifact, index) => (
                  <li key={index} className="font-mono">
                    {artifact.path || artifact.description || JSON.stringify(artifact)}
                  </li>
                ))}
              </ul>
            </Collapsible>
          )}
          {(payload.limitations as string[])?.length > 0 && (
            <Collapsible label="Limitations">
              <ul className="list-disc list-inside text-xs text-yellow-300">
                {(payload.limitations as string[]).map((limitation, index) => (
                  <li key={index}>{limitation}</li>
                ))}
              </ul>
            </Collapsible>
          )}
          {(payload.next_focus as string[])?.length > 0 && (
            <Collapsible label="Next Focus">
              <ul className="list-disc list-inside text-xs text-zinc-300">
                {(payload.next_focus as string[]).map((focus, index) => (
                  <li key={index}>{focus}</li>
                ))}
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
      const severityColor =
        severity === 'blocker'
          ? 'text-red-400'
          : severity === 'major'
            ? 'text-orange-400'
            : severity === 'minor'
              ? 'text-yellow-400'
              : 'text-zinc-400';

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
            <span className="text-zinc-500">
              Agent: <span className="text-emerald-400">@{payload.agent_id as string}</span>
            </span>
            <span className="text-zinc-500">
              Outcome:{' '}
              <span className={payload.outcome === 'pass' ? 'text-green-400' : 'text-red-400'}>
                {payload.outcome as string}
              </span>
            </span>
            {(payload.tokens_used as number) > 0 && (
              <span className="text-zinc-500">
                Tokens:{' '}
                <span className="text-zinc-300">{(payload.tokens_used as number).toLocaleString()}</span>
              </span>
            )}
            {(payload.duration_ms as number) > 0 && (
              <span className="text-zinc-500">
                Duration:{' '}
                <span className="text-zinc-300">{((payload.duration_ms as number) / 1000).toFixed(1)}s</span>
              </span>
            )}
          </div>
          {(payload.tools_used as string[])?.length > 0 && (
            <div className="flex gap-1 flex-wrap">
              <Label text="Tools" />
              {(payload.tools_used as string[]).map((tool, index) => (
                <span key={index} className="bg-zinc-700 text-zinc-300 text-xs px-1.5 py-0.5 rounded font-mono">
                  {tool}
                </span>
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
          <span className="text-zinc-500">
            Branch: <span className="text-green-400 font-mono">{payload.branch as string}</span>
          </span>
          <span className="text-zinc-500">
            Target: <span className="text-blue-400 font-mono">{payload.target as string}</span>
          </span>
        </div>
      );

    case 'skill_invoke_request':
      return (
        <div className="space-y-1">
          <div className="flex gap-4 text-xs">
            <span className="text-zinc-500">
              Skill: <span className="text-indigo-400">{payload.skill_id as string}</span>
            </span>
            <span className="text-zinc-500">
              Trigger: <span className="text-zinc-300">{payload.trigger as string}</span>
            </span>
          </div>
          {(payload.changed_files as string[])?.length > 0 && (
            <>
              <Label text="Changed Files" />
              <ul className="list-disc list-inside text-xs text-zinc-300 font-mono">
                {(payload.changed_files as string[]).map((file, index) => (
                  <li key={index}>{file}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      );

    case 'skill_invoke_complete':
      return (
        <div className="space-y-1">
          <div className="flex gap-4 text-xs">
            <span className="text-zinc-500">
              Skill: <span className="text-indigo-400">{payload.skill_id as string}</span>
            </span>
            <span className="text-zinc-500">
              Result:{' '}
              <span className={payload.success ? 'text-green-400' : 'text-red-400'}>
                {payload.success ? 'success' : 'failed'}
              </span>
            </span>
          </div>
          {!!payload.output && <Pre text={payload.output as string} />}
        </div>
      );

    case 'tree_search_complete':
      return (
        <div className="flex gap-4 text-xs">
          <span className="text-zinc-500">
            Branches: <span className="text-zinc-300">{payload.branches_explored as number}</span>
          </span>
          <span className="text-zinc-500">
            Max Depth: <span className="text-zinc-300">{payload.max_depth_reached as number}</span>
          </span>
          {payload.winner_score != null && (
            <span className="text-zinc-500">
              Winner Score:{' '}
              <span className="text-green-400">{(payload.winner_score as number).toFixed(2)}</span>
            </span>
          )}
        </div>
      );

    case 'query':
      return <Pre text={payload.question as string} />;

    default:
      return <Pre text={JSON.stringify(payload, null, 2)} />;
  }
}

function MessageRow({ msg, forceExpanded }: { msg: RichMessage; forceExpanded?: boolean }) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = forceExpanded !== undefined ? forceExpanded : localExpanded;
  const kindColor = KIND_COLORS[msg.kind] || 'text-zinc-400';

  return (
    <div className="border-b border-zinc-800/30">
      <button
        onClick={(event) => {
          event.stopPropagation();
          setLocalExpanded(!localExpanded);
        }}
        className="flex items-center gap-2 text-xs py-2 px-3 w-full text-left hover:bg-zinc-800/30 transition-colors"
      >
        <span className="text-[10px] text-zinc-500">{expanded ? '▾' : '▸'}</span>
        <span className="text-zinc-600 font-mono whitespace-nowrap">
          {new Date(msg.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            fractionalSecondDigits: 3,
          } as Intl.DateTimeFormatOptions)}
        </span>
        <span className={`font-semibold ${kindColor}`}>{msg.kind}</span>
        <span className="text-emerald-400 font-mono">
          @{msg.from_agent} → @{msg.to_agent}
        </span>
      </button>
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
  const [allExpanded, setAllExpanded] = useState<boolean | undefined>(undefined);
  const { data: messages, isLoading, isError, error } = useTaskMessages(taskId);

  if (isLoading) {
    return (
      <PanelPlaceholder
        message="Loading message trace..."
        size="xs"
        animated
        className="px-4 py-3"
      />
    );
  }

  if (isError) {
    return (
      <StatusNotice
        tone="error"
        message={`Failed to load messages: ${error instanceof Error ? error.message : 'Unknown error'}`}
        className="mx-4 my-3"
      />
    );
  }

  if (!messages || messages.length === 0) {
    return (
      <PanelPlaceholder
        message="No messages recorded for this task."
        size="xs"
        className="px-4 py-3 text-zinc-600"
      />
    );
  }

  return (
    <div className="bg-zinc-900/50 border-l-2 border-blue-500/30 ml-2">
      <div className="px-3 py-1.5 text-xs text-zinc-500 border-b border-zinc-800/50 flex justify-between items-center">
        <span>{messages.length} messages</span>
        <div className="flex items-center gap-2">
          <button
            onClick={(event) => {
              event.stopPropagation();
              setAllExpanded(allExpanded === true ? undefined : true);
            }}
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
            onClick={(event) => {
              event.stopPropagation();
              setAllExpanded(allExpanded === false ? undefined : false);
            }}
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
      {messages.map((message) => (
        <MessageRow key={message.id} msg={message} forceExpanded={allExpanded} />
      ))}
    </div>
  );
}

export function TimelineRow({
  event,
  isExpanded,
  onToggle,
}: {
  event: SseEvent;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const style = getStyle(event.state);
  const description = describeEvent(event);

  return (
    <div>
      <div
        onClick={onToggle}
        className={`flex items-start gap-2 py-1.5 px-2 text-sm border-b border-zinc-800/50 cursor-pointer rounded transition-colors ${
          isExpanded ? 'bg-zinc-800/60' : 'hover:bg-zinc-800/30'
        }`}
      >
        <span className="text-zinc-600 text-xs mt-0.5 w-3 flex-shrink-0">
          {isExpanded ? '▾' : '▸'}
        </span>
        <span className="text-zinc-500 font-mono text-xs whitespace-nowrap mt-0.5">
          {new Date(event.timestamp).toLocaleTimeString()}
        </span>
        <span className={`${style.bg} text-white text-xs font-medium px-1.5 py-0.5 rounded whitespace-nowrap`}>
          {style.label}
        </span>
        <span className="text-emerald-400 font-mono text-xs whitespace-nowrap mt-0.5">
          {formatAgent(event)}
        </span>
        {description && (
          <span className="text-zinc-400 text-xs mt-0.5 truncate flex-1">
            {description}
          </span>
        )}
        <span className="text-zinc-600 font-mono text-xs whitespace-nowrap mt-0.5">
          {event.task_id.slice(-8)}
        </span>
      </div>

      {isExpanded && <ExpandedTrace taskId={event.task_id} />}
    </div>
  );
}
