import { useState, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Task, TaskGraphNode, TaskGraphEdge } from '../api/client';

// ── Colour Palette ──────────────────────────────────────────────────────────

const STATE_COLORS: Record<string, { bg: string; border: string; dot: string; text: string }> = {
  Created:     { bg: 'bg-zinc-800',    border: 'border-zinc-600',    dot: 'bg-zinc-400',    text: 'text-zinc-400' },
  Assigned:    { bg: 'bg-blue-950',    border: 'border-blue-700',    dot: 'bg-blue-400',    text: 'text-blue-400' },
  InProgress:  { bg: 'bg-amber-950',   border: 'border-amber-700',   dot: 'bg-amber-400',   text: 'text-amber-400' },
  InReview:    { bg: 'bg-purple-950',  border: 'border-purple-700',  dot: 'bg-purple-400',  text: 'text-purple-400' },
  Approved:    { bg: 'bg-emerald-950', border: 'border-emerald-700', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  Merged:      { bg: 'bg-green-950',   border: 'border-green-700',   dot: 'bg-green-400',   text: 'text-green-400' },
  Verified:    { bg: 'bg-green-950',   border: 'border-green-500',   dot: 'bg-green-300',   text: 'text-green-300' },
  Closed:      { bg: 'bg-zinc-900',    border: 'border-zinc-700',    dot: 'bg-zinc-500',    text: 'text-zinc-500' },
  Cancelled:   { bg: 'bg-red-950',     border: 'border-red-700',     dot: 'bg-red-400',     text: 'text-red-400' },
  Blocked:     { bg: 'bg-orange-950',  border: 'border-orange-700',  dot: 'bg-orange-400',  text: 'text-orange-400' },
  Amending:    { bg: 'bg-yellow-950',  border: 'border-yellow-700',  dot: 'bg-yellow-400',  text: 'text-yellow-400' },
  ArbiterHold: { bg: 'bg-red-950',     border: 'border-red-600',     dot: 'bg-red-500',     text: 'text-red-500' },
};

const DEFAULT_COLORS = { bg: 'bg-zinc-800', border: 'border-zinc-600', dot: 'bg-zinc-400', text: 'text-zinc-400' };

// Column header backgrounds (brighter)
const STATE_HEADER_COLORS: Record<string, string> = {
  Created:     'bg-zinc-700',
  Assigned:    'bg-blue-800',
  InProgress:  'bg-amber-800',
  InReview:    'bg-purple-800',
  Approved:    'bg-emerald-800',
  Merged:      'bg-green-800',
  Verified:    'bg-green-700',
  Closed:      'bg-zinc-700',
  Cancelled:   'bg-red-800',
  Blocked:     'bg-orange-800',
  Amending:    'bg-yellow-800',
  ArbiterHold: 'bg-red-700',
};

// The canonical pipeline order, left to right
const PIPELINE_STATES = [
  'Created', 'Assigned', 'InProgress', 'InReview', 'Approved', 'Merged', 'Verified', 'Closed',
];
const SIDE_STATES = ['Amending', 'ArbiterHold', 'Blocked', 'Cancelled'];

// ── Helpers ─────────────────────────────────────────────────────────────────

function stateLabel(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed === 'object') return Object.keys(parsed)[0];
  } catch { /* ignore */ }
  return state;
}

function getColors(state: string) {
  return STATE_COLORS[stateLabel(state)] || DEFAULT_COLORS;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s;
}

// ── Stats Bar ───────────────────────────────────────────────────────────────

function StatsBar({ nodes }: { nodes: TaskGraphNode[] }) {
  const stateCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const n of nodes) {
      const label = stateLabel(n.state);
      counts[label] = (counts[label] || 0) + 1;
    }
    return counts;
  }, [nodes]);

  const total = nodes.length;
  const completed = (stateCounts['Closed'] || 0) + (stateCounts['Verified'] || 0) + (stateCounts['Merged'] || 0);
  const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
  const inFlight = (stateCounts['InProgress'] || 0) + (stateCounts['InReview'] || 0) + (stateCounts['Amending'] || 0);
  const blocked = (stateCounts['Blocked'] || 0) + (stateCounts['ArbiterHold'] || 0);

  // Progress bar segments
  const segments = useMemo(() => {
    if (total === 0) return [];
    const order = [...PIPELINE_STATES, ...SIDE_STATES];
    return order
      .filter((s) => stateCounts[s])
      .map((s) => ({
        state: s,
        count: stateCounts[s],
        pct: (stateCounts[s] / total) * 100,
        color: (STATE_COLORS[s] || DEFAULT_COLORS).dot,
      }));
  }, [stateCounts, total]);

  return (
    <div className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-4 mb-4">
      {/* Top row: numbers */}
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

      {/* Progress bar */}
      {total > 0 && (
        <div className="flex h-2 rounded-full overflow-hidden bg-zinc-800 gap-px">
          {segments.map((seg) => (
            <div
              key={seg.state}
              className={`${seg.color} transition-all duration-500`}
              style={{ width: `${Math.max(seg.pct, 1)}%` }}
              title={`${seg.state}: ${seg.count}`}
            />
          ))}
        </div>
      )}

      {/* Per-state counts */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
        {[...PIPELINE_STATES, ...SIDE_STATES]
          .filter((s) => stateCounts[s])
          .map((s) => (
            <div key={s} className="flex items-center gap-1.5 text-xs">
              <div className={`w-2 h-2 rounded-full ${(STATE_COLORS[s] || DEFAULT_COLORS).dot}`} />
              <span className="text-zinc-500">{s}</span>
              <span className="text-zinc-300 font-medium">{stateCounts[s]}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`text-xl font-bold ${accent || 'text-zinc-100'}`}>{value}</span>
      <span className="text-xs text-zinc-500">{label}</span>
    </div>
  );
}

// ── Task Card ───────────────────────────────────────────────────────────────

interface TaskCardProps {
  node: TaskGraphNode;
  task: Task | undefined;
  isSelected: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  onClick: (id: string) => void;
  depIn: number;
  depOut: number;
}

function TaskCard({ node, task, isSelected, isHighlighted, isDimmed, onClick, depIn, depOut }: TaskCardProps) {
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
      {/* Title */}
      <div className="text-sm font-medium text-zinc-200 leading-tight mb-1.5">
        {truncate(node.title, 50)}
      </div>

      {/* Agent and time */}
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

      {/* Dependencies + ID */}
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

// ── Task Detail Panel (slide-out) ───────────────────────────────────────────

function DetailPanel({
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

  const inbound = edges.filter((e) => e.to === node.id);
  const outbound = edges.filter((e) => e.from === node.id);
  const nodeMap = useMemo(() => {
    const m = new Map<string, TaskGraphNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  return (
    <div className="bg-zinc-900 border-l border-zinc-700 w-80 shrink-0 overflow-y-auto">
      <div className="p-4 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-100 leading-tight flex-1">{node.title}</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 text-lg leading-none shrink-0">
            &times;
          </button>
        </div>

        {/* State badge */}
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

        {/* Details */}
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

        {/* Dependencies */}
        {inbound.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-zinc-500 uppercase mb-1.5">Depends On</h4>
            <div className="space-y-1">
              {inbound.map((e, i) => {
                const dep = nodeMap.get(e.from);
                return (
                  <div key={i} className="flex items-center gap-2 text-xs bg-zinc-800/50 rounded px-2 py-1.5">
                    <span className="text-blue-400">&#8592;</span>
                    <span className="text-zinc-300 truncate flex-1">{dep?.title || e.from.slice(0, 10)}</span>
                    <span className="text-zinc-600">({e.kind})</span>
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
              {outbound.map((e, i) => {
                const blocked = nodeMap.get(e.to);
                return (
                  <div key={i} className="flex items-center gap-2 text-xs bg-zinc-800/50 rounded px-2 py-1.5">
                    <span className="text-amber-400">&#8594;</span>
                    <span className="text-zinc-300 truncate flex-1">{blocked?.title || e.to.slice(0, 10)}</span>
                    <span className="text-zinc-600">({e.kind})</span>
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

// ── Pipeline View (Kanban) ──────────────────────────────────────────────────

function PipelineView({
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
    const m = new Map<string, Task>();
    if (tasks) for (const t of tasks) m.set(t.id, t);
    return m;
  }, [tasks]);

  // Compute highlighted set: selected + its direct deps
  const highlightedIds = useMemo(() => {
    if (!selectedId) return null;
    const ids = new Set<string>([selectedId]);
    for (const e of edges) {
      if (e.from === selectedId) ids.add(e.to);
      if (e.to === selectedId) ids.add(e.from);
    }
    return ids;
  }, [selectedId, edges]);

  // Group nodes by state
  const grouped = useMemo(() => {
    const g: Record<string, TaskGraphNode[]> = {};
    for (const n of nodes) {
      const label = stateLabel(n.state);
      if (!g[label]) g[label] = [];
      g[label].push(n);
    }
    return g;
  }, [nodes]);

  // Edge counts per node
  const { depInCounts, depOutCounts } = useMemo(() => {
    const inC: Record<string, number> = {};
    const outC: Record<string, number> = {};
    for (const e of edges) {
      inC[e.to] = (inC[e.to] || 0) + 1;
      outC[e.from] = (outC[e.from] || 0) + 1;
    }
    return { depInCounts: inC, depOutCounts: outC };
  }, [edges]);

  // Collect all active columns: pipeline states first, then side states that have tasks
  const columns = useMemo(() => {
    const cols = PIPELINE_STATES.filter((s) => grouped[s]?.length);
    const side = SIDE_STATES.filter((s) => grouped[s]?.length);
    return [...cols, ...side];
  }, [grouped]);

  const handleCardClick = useCallback(
    (id: string) => {
      onSelect(selectedId === id ? null : id);
    },
    [selectedId, onSelect],
  );

  if (columns.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-zinc-500">
        No tasks to display
      </div>
    );
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 min-h-0 flex-1">
      {columns.map((state) => {
        const col = grouped[state] || [];
        const headerColor = STATE_HEADER_COLORS[state] || 'bg-zinc-700';
        const stateColor = STATE_COLORS[state] || DEFAULT_COLORS;

        return (
          <div
            key={state}
            className="flex flex-col shrink-0 w-64 bg-zinc-900/50 border border-zinc-800 rounded-lg overflow-hidden"
          >
            {/* Column header */}
            <div className={`${headerColor} px-3 py-2 flex items-center justify-between`}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${stateColor.dot}`} />
                <span className="text-xs font-semibold text-zinc-100">{state}</span>
              </div>
              <span className="text-xs font-medium text-zinc-300 bg-black/20 px-1.5 py-0.5 rounded">
                {col.length}
              </span>
            </div>

            {/* Cards */}
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {col.map((node) => {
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

// ── Graph View (original grouped layout, improved) ──────────────────────────

function GraphView({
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
    const m = new Map<string, Task>();
    if (tasks) for (const t of tasks) m.set(t.id, t);
    return m;
  }, [tasks]);

  const highlightedIds = useMemo(() => {
    if (!selectedId) return null;
    const ids = new Set<string>([selectedId]);
    for (const e of edges) {
      if (e.from === selectedId) ids.add(e.to);
      if (e.to === selectedId) ids.add(e.from);
    }
    return ids;
  }, [selectedId, edges]);

  const grouped = useMemo(() => {
    const g: Record<string, TaskGraphNode[]> = {};
    for (const n of nodes) {
      const label = stateLabel(n.state);
      if (!g[label]) g[label] = [];
      g[label].push(n);
    }
    return g;
  }, [nodes]);

  const { depInCounts, depOutCounts } = useMemo(() => {
    const inC: Record<string, number> = {};
    const outC: Record<string, number> = {};
    for (const e of edges) {
      inC[e.to] = (inC[e.to] || 0) + 1;
      outC[e.from] = (outC[e.from] || 0) + 1;
    }
    return { depInCounts: inC, depOutCounts: outC };
  }, [edges]);

  const allStates = [...PIPELINE_STATES, ...SIDE_STATES];
  const activeStates = allStates.filter((s) => grouped[s]?.length);

  const handleCardClick = useCallback(
    (id: string) => {
      onSelect(selectedId === id ? null : id);
    },
    [selectedId, onSelect],
  );

  return (
    <div className="space-y-6 flex-1 overflow-y-auto">
      {activeStates.map((state) => {
        const stateColor = STATE_COLORS[state] || DEFAULT_COLORS;
        const col = grouped[state] || [];

        return (
          <div key={state}>
            <div className="flex items-center gap-2 mb-2">
              <span className={`w-2.5 h-2.5 rounded-full ${stateColor.dot}`} />
              <span className="text-xs font-semibold text-zinc-400 uppercase">{state}</span>
              <span className="text-xs text-zinc-600">({col.length})</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {col.map((node) => {
                const isSelected = selectedId === node.id;
                const isHighlighted = highlightedIds ? highlightedIds.has(node.id) : false;
                const isDimmed = highlightedIds !== null && !highlightedIds.has(node.id);

                return (
                  <div key={node.id} className="w-64">
                    <TaskCard
                      node={node}
                      task={taskMap.get(node.id)}
                      isSelected={isSelected}
                      isHighlighted={isHighlighted}
                      isDimmed={isDimmed}
                      onClick={handleCardClick}
                      depIn={depInCounts[node.id] || 0}
                      depOut={depOutCounts[node.id] || 0}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Edge list (compact) */}
      {edges.length > 0 && (
        <div className="pt-4 border-t border-zinc-800">
          <h3 className="text-xs font-semibold text-zinc-500 uppercase mb-2">
            Dependencies ({edges.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
            {edges.map((edge, i) => {
              const fromNode = nodes.find((n) => n.id === edge.from);
              const toNode = nodes.find((n) => n.id === edge.to);
              const isRelated =
                highlightedIds && (highlightedIds.has(edge.from) || highlightedIds.has(edge.to));
              return (
                <div
                  key={i}
                  className={`flex items-center gap-2 text-xs px-2 py-1 rounded ${
                    isRelated ? 'bg-blue-900/30 text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  <span className="font-mono truncate max-w-[100px]">
                    {fromNode ? truncate(fromNode.title, 18) : edge.from.slice(0, 10)}
                  </span>
                  <span className={edge.kind === 'depends_on' ? 'text-blue-400' : 'text-amber-400'}>
                    &#8594;
                  </span>
                  <span className="font-mono truncate max-w-[100px]">
                    {toNode ? truncate(toNode.title, 18) : edge.to.slice(0, 10)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Export ──────────────────────────────────────────────────────────────

export function TaskGraphView() {
  const [viewMode, setViewMode] = useState<'pipeline' | 'graph'>('pipeline');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data: graph, isLoading: graphLoading } = useQuery({
    queryKey: ['task-graph'],
    queryFn: api.getTaskGraph,
    refetchInterval: 5000,
  });

  const { data: tasks } = useQuery({
    queryKey: ['tasks-full'],
    queryFn: () => api.listTasks(),
    refetchInterval: 5000,
  });

  if (graphLoading) {
    return (
      <div className="flex items-center justify-center h-full text-zinc-500">
        <div className="flex items-center gap-3">
          <div className="w-4 h-4 border-2 border-zinc-600 border-t-zinc-300 rounded-full animate-spin" />
          Loading task graph...
        </div>
      </div>
    );
  }

  if (!graph || graph.nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-zinc-500 gap-3">
        <svg className="w-12 h-12 text-zinc-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
        </svg>
        <span>No tasks to display</span>
        <span className="text-xs text-zinc-600">Tasks will appear here once created</span>
      </div>
    );
  }

  const selectedNode = selectedId ? graph.nodes.find((n) => n.id === selectedId) || null : null;
  const selectedTask = selectedId && tasks ? tasks.find((t) => t.id === selectedId) : undefined;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="p-4 pb-0 shrink-0">
        {/* Header row */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-zinc-300">Task Pipeline</h2>
            <span className="text-xs text-zinc-500">
              {graph.nodes.length} task{graph.nodes.length !== 1 ? 's' : ''} &middot; {graph.edges.length} dep{graph.edges.length !== 1 ? 's' : ''}
            </span>
            {/* Auto-refresh indicator */}
            <span className="flex items-center gap-1 text-[10px] text-zinc-600">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
              live
            </span>
          </div>

          {/* View toggle */}
          <div className="flex bg-zinc-800 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('pipeline')}
              className={`px-3 py-1 text-xs rounded-md transition-colors ${
                viewMode === 'pipeline'
                  ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Pipeline
            </button>
            <button
              onClick={() => setViewMode('graph')}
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

        {/* Stats bar */}
        <StatsBar nodes={graph.nodes} />
      </div>

      {/* Main content area: view + optional detail panel */}
      <div className="flex flex-1 min-h-0 px-4 pb-4 gap-0">
        {/* View area */}
        <div className="flex-1 min-w-0 overflow-auto">
          {viewMode === 'pipeline' ? (
            <PipelineView
              nodes={graph.nodes}
              edges={graph.edges}
              tasks={tasks}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          ) : (
            <GraphView
              nodes={graph.nodes}
              edges={graph.edges}
              tasks={tasks}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          )}
        </div>

        {/* Detail panel */}
        {selectedNode && (
          <DetailPanel
            node={selectedNode}
            task={selectedTask}
            edges={graph.edges}
            nodes={graph.nodes}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}
