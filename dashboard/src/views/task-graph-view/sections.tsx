import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import type { Task, TaskGraphEdge, TaskGraphNode } from '../../api/client';
import { StatusNotice } from '../../components/StatusNotice';
import { getErrorMessage } from '../../utils/errors';
import type { ViewMode } from './state';
import {
  DEFAULT_COLORS,
  PIPELINE_STATES,
  SIDE_STATES,
  STATE_COLORS,
  STATE_HEADER_COLORS,
  SVG_STATE_FILLS,
  computeDagLayout,
  getColors,
  stateLabel,
  timeAgo,
  truncate,
} from './state';

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`text-xl font-bold ${accent || 'text-zinc-100'}`}>{value}</span>
      <span className="text-xs text-zinc-500">{label}</span>
    </div>
  );
}

export function TaskGraphLoadingState() {
  return (
    <div className="flex items-center justify-center h-full text-zinc-500">
      <div className="flex items-center gap-3">
        <div className="w-4 h-4 border-2 border-zinc-600 border-t-zinc-300 rounded-full animate-spin" />
        Loading task graph...
      </div>
    </div>
  );
}

export function TaskGraphErrorState({ error }: { error: unknown }) {
  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      <h2 className="text-sm font-semibold text-zinc-300">Task Pipeline</h2>
      <StatusNotice
        tone="error"
        size="sm"
        message={`Failed to load task graph: ${getErrorMessage(error, 'Unknown error')}`}
      />
    </div>
  );
}

export function TaskGraphEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-full text-zinc-500 gap-3">
      <svg className="w-12 h-12 text-zinc-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
        />
      </svg>
      <span>No tasks to display</span>
      <span className="text-xs text-zinc-600">Tasks will appear here once created</span>
    </div>
  );
}

export function StatsBar({ nodes }: { nodes: TaskGraphNode[] }) {
  const stateCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const node of nodes) {
      const label = stateLabel(node.state);
      counts[label] = (counts[label] || 0) + 1;
    }
    return counts;
  }, [nodes]);

  const total = nodes.length;
  const completed =
    (stateCounts.Closed || 0) + (stateCounts.Verified || 0) + (stateCounts.Merged || 0);
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
  const inFlight =
    (stateCounts.InProgress || 0) + (stateCounts.InReview || 0) + (stateCounts.Amending || 0);
  const blocked = (stateCounts.Blocked || 0) + (stateCounts.ArbiterHold || 0);

  const segments = useMemo(() => {
    if (total === 0) return [];
    return [...PIPELINE_STATES, ...SIDE_STATES]
      .filter((state) => stateCounts[state])
      .map((state) => ({
        state,
        count: stateCounts[state],
        pct: (stateCounts[state] / total) * 100,
        color: (STATE_COLORS[state] || DEFAULT_COLORS).dot,
      }));
  }, [stateCounts, total]);

  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-4 mb-4">
      <div className="flex items-center gap-6 mb-3">
        <Stat label="Total" value={total} />
        <Stat label="In Flight" value={inFlight} accent="text-amber-400" />
        <Stat label="Blocked" value={blocked} accent="text-red-400" />
        <Stat label="Completed" value={completed} accent="text-green-400" />
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-zinc-500">Completion</span>
          <span className="text-lg font-bold text-zinc-100">{completionRate}%</span>
        </div>
      </div>

      {total > 0 && (
        <div className="flex h-2 rounded-full overflow-hidden bg-zinc-800 gap-px">
          {segments.map((segment) => (
            <div
              key={segment.state}
              className={`${segment.color} transition-all duration-500`}
              style={{ width: `${Math.max(segment.pct, 1)}%` }}
              title={`${segment.state}: ${segment.count}`}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
        {[...PIPELINE_STATES, ...SIDE_STATES]
          .filter((state) => stateCounts[state])
          .map((state) => (
            <div key={state} className="flex items-center gap-1.5 text-xs">
              <div className={`w-2 h-2 rounded-full ${(STATE_COLORS[state] || DEFAULT_COLORS).dot}`} />
              <span className="text-zinc-500">{state}</span>
              <span className="text-zinc-300 font-medium">{stateCounts[state]}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

function TaskCard({
  node,
  task,
  isSelected,
  isHighlighted,
  isDimmed,
  onClick,
  depIn,
  depOut,
}: {
  node: TaskGraphNode;
  task: Task | undefined;
  isSelected: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onClick: (id: string) => void;
  depIn: number;
  depOut: number;
}) {
  const colors = getColors(node.state);
  const timeInState = task ? timeAgo(task.updated_at) : '';

  return (
    <button
      onClick={() => onClick(node.id)}
      className={`
        w-full text-left rounded-lg border p-3 transition-all duration-200 cursor-pointer
        ${colors.bg} ${colors.border}
        ${isSelected ? 'ring-2 ring-blue-400 border-blue-400 shadow-lg shadow-blue-500/20' : ''}
        ${isHighlighted && !isSelected ? 'ring-1 ring-blue-400/50 border-blue-500/50' : ''}
        ${isDimmed ? 'opacity-30' : 'opacity-100'}
        hover:brightness-125 hover:shadow-md
      `}
    >
      <div className="text-sm font-medium text-zinc-200 leading-tight mb-1.5">
        {truncate(node.title, 50)}
      </div>
      <div className="flex items-center justify-between gap-2">
        {node.agent ? (
          <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800/80 text-emerald-400 font-mono shrink-0">
            @{node.agent}
          </span>
        ) : (
          <span className="text-xs text-zinc-600 italic">unassigned</span>
        )}
        {timeInState && (
          <span className="text-xs text-zinc-500 shrink-0" title={`Last updated: ${task?.updated_at}`}>
            {timeInState}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between mt-2">
        <span className="text-[10px] font-mono text-zinc-600">{node.id.slice(0, 10)}</span>
        <div className="flex gap-2 text-[10px] text-zinc-500">
          {depIn > 0 && <span>{depIn} dep{depIn > 1 ? 's' : ''}</span>}
          {depOut > 0 && <span>blocks {depOut}</span>}
        </div>
      </div>
    </button>
  );
}

export function DetailPanel({
  node,
  task,
  edges,
  nodes,
  onClose,
}: {
  node: TaskGraphNode;
  task: Task | undefined;
  edges: TaskGraphEdge[];
  nodes: TaskGraphNode[];
  onClose: () => void;
}) {
  const colors = getColors(node.state);
  const label = stateLabel(node.state);
  const inbound = edges.filter((edge) => edge.to === node.id);
  const outbound = edges.filter((edge) => edge.from === node.id);
  const nodeMap = useMemo(() => {
    const map = new Map<string, TaskGraphNode>();
    for (const graphNode of nodes) {
      map.set(graphNode.id, graphNode);
    }
    return map;
  }, [nodes]);

  return (
    <div className="bg-zinc-900 border-l border-zinc-700 w-80 shrink-0 overflow-y-auto">
      <div className="p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-100 leading-tight flex-1">{node.title}</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 text-lg leading-none shrink-0">
            &times;
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded ${colors.bg} ${colors.border} border`}>
            <span className={`w-2 h-2 rounded-full ${colors.dot}`} />
            <span className={colors.text}>{label}</span>
          </span>
          {node.agent && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-emerald-400 font-mono">
              @{node.agent}
            </span>
          )}
        </div>

        {task && (
          <div className="space-y-2 text-xs">
            {task.description && (
              <div>
                <span className="text-zinc-500 block mb-0.5">Description</span>
                <p className="text-zinc-300 leading-relaxed">{task.description}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-zinc-500">Created</span>
                <div className="text-zinc-300">{new Date(task.created_at).toLocaleString()}</div>
              </div>
              <div>
                <span className="text-zinc-500">Updated</span>
                <div className="text-zinc-300">{new Date(task.updated_at).toLocaleString()}</div>
              </div>
              <div>
                <span className="text-zinc-500">Tokens</span>
                <div className="text-zinc-300">{task.tokens_used.toLocaleString()}</div>
              </div>
              <div>
                <span className="text-zinc-500">Full ID</span>
                <div className="text-zinc-300 font-mono break-all">{task.id}</div>
              </div>
            </div>
          </div>
        )}

        {inbound.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-zinc-500 uppercase mb-1.5">Depends On</h4>
            <div className="space-y-1">
              {inbound.map((edge, index) => {
                const dependency = nodeMap.get(edge.from);
                return (
                  <div key={index} className="flex items-center gap-2 text-xs bg-zinc-800/50 rounded px-2 py-1.5">
                    <span className="text-blue-400">←</span>
                    <span className="text-zinc-300 truncate flex-1">{dependency?.title || edge.from.slice(0, 10)}</span>
                    <span className="text-zinc-600">({edge.kind})</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {outbound.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-zinc-500 uppercase mb-1.5">Blocks</h4>
            <div className="space-y-1">
              {outbound.map((edge, index) => {
                const blocked = nodeMap.get(edge.to);
                return (
                  <div key={index} className="flex items-center gap-2 text-xs bg-zinc-800/50 rounded px-2 py-1.5">
                    <span className="text-amber-400">→</span>
                    <span className="text-zinc-300 truncate flex-1">{blocked?.title || edge.to.slice(0, 10)}</span>
                    <span className="text-zinc-600">({edge.kind})</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {inbound.length === 0 && outbound.length === 0 && (
          <div className="text-xs text-zinc-600 italic">No dependencies</div>
        )}
      </div>
    </div>
  );
}

export function PipelineView({
  nodes,
  edges,
  tasks,
  selectedId,
  onSelect,
}: {
  nodes: TaskGraphNode[];
  edges: TaskGraphEdge[];
  tasks: Task[] | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const taskMap = useMemo(() => {
    const map = new Map<string, Task>();
    if (tasks) {
      for (const task of tasks) {
        map.set(task.id, task);
      }
    }
    return map;
  }, [tasks]);

  const highlightedIds = useMemo(() => {
    if (!selectedId) return null;
    const ids = new Set<string>([selectedId]);
    for (const edge of edges) {
      if (edge.from === selectedId) ids.add(edge.to);
      if (edge.to === selectedId) ids.add(edge.from);
    }
    return ids;
  }, [selectedId, edges]);

  const grouped = useMemo(() => {
    const groups: Record<string, TaskGraphNode[]> = {};
    for (const node of nodes) {
      const label = stateLabel(node.state);
      if (!groups[label]) groups[label] = [];
      groups[label].push(node);
    }
    return groups;
  }, [nodes]);

  const { depInCounts, depOutCounts } = useMemo(() => {
    const depIn: Record<string, number> = {};
    const depOut: Record<string, number> = {};
    for (const edge of edges) {
      depIn[edge.to] = (depIn[edge.to] || 0) + 1;
      depOut[edge.from] = (depOut[edge.from] || 0) + 1;
    }
    return { depInCounts: depIn, depOutCounts: depOut };
  }, [edges]);

  const columns = useMemo(() => {
    const sideStates = SIDE_STATES.filter((state) => grouped[state]?.length);
    return [...PIPELINE_STATES, ...sideStates];
  }, [grouped]);

  const handleCardClick = useCallback(
    (id: string) => {
      onSelect(selectedId === id ? null : id);
    },
    [onSelect, selectedId],
  );

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 min-h-0 flex-1">
      {columns.map((state) => {
        const column = grouped[state] || [];
        const headerColor = STATE_HEADER_COLORS[state] || 'bg-zinc-700';
        const stateColor = STATE_COLORS[state] || DEFAULT_COLORS;
        const isEmpty = column.length === 0;

        return (
          <div
            key={state}
            className={`flex flex-col shrink-0 w-56 border rounded-lg overflow-hidden ${
              isEmpty ? 'bg-zinc-900/20 border-zinc-800/50' : 'bg-zinc-900/50 border-zinc-800'
            }`}
          >
            <div className={`${isEmpty ? 'bg-zinc-800/50' : headerColor} px-3 py-2 flex items-center justify-between`}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${isEmpty ? 'opacity-40' : ''} ${stateColor.dot}`} />
                <span className={`text-xs font-semibold ${isEmpty ? 'text-zinc-500' : 'text-zinc-100'}`}>{state}</span>
              </div>
              <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${isEmpty ? 'text-zinc-600' : 'text-zinc-300 bg-black/20'}`}>
                {column.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-2 min-h-[60px]">
              {isEmpty && (
                <div className="flex items-center justify-center h-full text-zinc-700 text-xs italic">
                  empty
                </div>
              )}
              {column.map((node) => {
                const isSelected = selectedId === node.id;
                const isHighlighted = highlightedIds ? highlightedIds.has(node.id) : false;
                const isDimmed = highlightedIds !== null && !highlightedIds.has(node.id);

                return (
                  <TaskCard
                    key={node.id}
                    node={node}
                    task={taskMap.get(node.id)}
                    isSelected={isSelected}
                    isHighlighted={isHighlighted}
                    isDimmed={isDimmed}
                    onClick={handleCardClick}
                    depIn={depInCounts[node.id] || 0}
                    depOut={depOutCounts[node.id] || 0}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function DagGraphView({
  nodes,
  edges,
  tasks,
  selectedId,
  onSelect,
}: {
  nodes: TaskGraphNode[];
  edges: TaskGraphEdge[];
  tasks: Task[] | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const layout = useMemo(() => computeDagLayout(nodes, edges), [nodes, edges]);

  const taskMap = useMemo(() => {
    const map = new Map<string, Task>();
    if (tasks) {
      for (const task of tasks) {
        map.set(task.id, task);
      }
    }
    return map;
  }, [tasks]);

  const posMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeDagLayout>[number]>();
    for (const position of layout) {
      map.set(position.id, position);
    }
    return map;
  }, [layout]);

  const highlightedIds = useMemo(() => {
    if (!selectedId) return null;
    const ids = new Set<string>([selectedId]);
    for (const edge of edges) {
      if (edge.from === selectedId) ids.add(edge.to);
      if (edge.to === selectedId) ids.add(edge.from);
    }
    return ids;
  }, [selectedId, edges]);

  const svgWidth = useMemo(() => {
    if (layout.length === 0) return 600;
    return Math.max(...layout.map((position) => position.x + 200)) + 40;
  }, [layout]);

  const svgHeight = useMemo(() => {
    if (layout.length === 0) return 400;
    return Math.max(...layout.map((position) => position.y + 56)) + 40;
  }, [layout]);

  const handleMouseDown = useCallback(
    (event: ReactMouseEvent) => {
      if (event.button !== 0) return;
      setDragging(true);
      dragStart.current = {
        x: event.clientX,
        y: event.clientY,
        panX: pan.x,
        panY: pan.y,
      };
    },
    [pan],
  );

  const handleMouseMove = useCallback(
    (event: ReactMouseEvent) => {
      if (!dragging) return;
      setPan({
        x: dragStart.current.panX + (event.clientX - dragStart.current.x),
        y: dragStart.current.panY + (event.clientY - dragStart.current.y),
      });
    },
    [dragging],
  );

  const handleMouseUp = useCallback(() => {
    setDragging(false);
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setPan({ x: 0, y: 0 });
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [nodes.length]);

  if (layout.length === 0) {
    return <div className="flex items-center justify-center h-64 text-zinc-500">No tasks to display</div>;
  }

  return (
    <div
      className="flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <svg
        width={svgWidth + 200}
        height={svgHeight + 100}
        className="select-none"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
      >
        <defs>
          <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="#52525b" />
          </marker>
          <marker id="arrowhead-highlight" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
            <polygon points="0 0, 8 3, 0 6" fill="#60a5fa" />
          </marker>
        </defs>

        {edges.map((edge, index) => {
          const from = posMap.get(edge.from);
          const to = posMap.get(edge.to);
          if (!from || !to) return null;

          const x1 = from.x + 200;
          const y1 = from.y + 28;
          const x2 = to.x;
          const y2 = to.y + 28;
          const cx1 = x1 + (x2 - x1) * 0.4;
          const cx2 = x2 - (x2 - x1) * 0.4;

          const isRelated = highlightedIds && highlightedIds.has(edge.from) && highlightedIds.has(edge.to);
          const isDimmed = highlightedIds && !isRelated;

          return (
            <path
              key={index}
              d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke={isRelated ? '#60a5fa' : '#3f3f46'}
              strokeWidth={isRelated ? 2 : 1.5}
              strokeOpacity={isDimmed ? 0.15 : 1}
              markerEnd={isRelated ? 'url(#arrowhead-highlight)' : 'url(#arrowhead)'}
            />
          );
        })}

        {layout.map((position) => {
          const fill = SVG_STATE_FILLS[stateLabel(position.node.state)] || '#71717a';
          const isSelected = selectedId === position.id;
          const isHighlighted = highlightedIds ? highlightedIds.has(position.id) : false;
          const isDimmed = highlightedIds !== null && !highlightedIds.has(position.id);
          const task = taskMap.get(position.id);

          return (
            <g
              key={position.id}
              transform={`translate(${position.x}, ${position.y})`}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(selectedId === position.id ? null : position.id);
              }}
              className="cursor-pointer"
              opacity={isDimmed ? 0.2 : 1}
            >
              <rect
                width={200}
                height={56}
                rx={8}
                fill="#18181b"
                stroke={isSelected ? '#60a5fa' : isHighlighted ? '#3b82f6' : '#3f3f46'}
                strokeWidth={isSelected ? 2.5 : isHighlighted ? 2 : 1}
              />
              <rect x={0} y={0} width={4} height={56} rx={2} fill={fill} />
              <text
                x={14}
                y={20}
                fill="#e4e4e7"
                fontSize={12}
                fontWeight={500}
                fontFamily="system-ui, sans-serif"
              >
                {truncate(position.node.title, 26)}
              </text>
              <text
                x={14}
                y={38}
                fill={fill}
                fontSize={10}
                fontFamily="ui-monospace, monospace"
              >
                {stateLabel(position.node.state).toLowerCase()}
                {position.node.agent ? `  @${position.node.agent}` : ''}
              </text>
              {task && (
                <text
                  x={192}
                  y={38}
                  fill="#52525b"
                  fontSize={10}
                  textAnchor="end"
                  fontFamily="system-ui, sans-serif"
                >
                  {timeAgo(task.updated_at)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function TaskGraphHeader({
  nodeCount,
  edgeCount,
  viewMode,
  onSetViewMode,
}: {
  nodeCount: number;
  edgeCount: number;
  viewMode: ViewMode;
  onSetViewMode: (mode: ViewMode) => void;
}) {
  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-4">
        <h2 className="text-sm font-semibold text-zinc-300">Task Pipeline</h2>
        <span className="text-xs text-zinc-500">
          {nodeCount} task{nodeCount !== 1 ? 's' : ''} · {edgeCount} dep{edgeCount !== 1 ? 's' : ''}
        </span>
        <span className="flex items-center gap-1 text-[10px] text-zinc-600">
          <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
          live
        </span>
      </div>

      <div className="flex bg-zinc-800 rounded-lg p-0.5">
        <button
          onClick={() => onSetViewMode('pipeline')}
          className={`px-3 py-1 text-xs rounded-md transition-colors ${
            viewMode === 'pipeline'
              ? 'bg-zinc-700 text-zinc-100 shadow-sm'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Kanban
        </button>
        <button
          onClick={() => onSetViewMode('graph')}
          className={`px-3 py-1 text-xs rounded-md transition-colors ${
            viewMode === 'graph'
              ? 'bg-zinc-700 text-zinc-100 shadow-sm'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Graph
        </button>
      </div>
    </div>
  );
}

export function TaskGraphQueryErrors({ tasksError }: { tasksError: unknown }) {
  if (!tasksError) return null;

  return (
    <StatusNotice
      tone="error"
      size="sm"
      message={`Failed to load tasks: ${getErrorMessage(tasksError, 'Unknown error')}`}
      className="mb-4"
    />
  );
}
