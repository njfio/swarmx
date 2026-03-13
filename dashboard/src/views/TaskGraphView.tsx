import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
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

// Column header backgrounds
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

// SVG node fill colors keyed by state label
const SVG_STATE_FILLS: Record<string, string> = {
  Created:     '#71717a', // zinc-500
  Assigned:    '#60a5fa', // blue-400
  InProgress:  '#fbbf24', // amber-400
  InReview:    '#c084fc', // purple-400
  Approved:    '#34d399', // emerald-400
  Merged:      '#4ade80', // green-400
  Verified:    '#86efac', // green-300
  Closed:      '#a1a1aa', // zinc-400
  Cancelled:   '#f87171', // red-400
  Blocked:     '#fb923c', // orange-400
  Amending:    '#facc15', // yellow-400
  ArbiterHold: '#ef4444', // red-500
};

// ── Helpers ─────────────────────────────────────────────────────────────────

// Map from API snake_case state labels to PascalCase used by UI constants.
const API_TO_UI_STATE: Record<string, string> = {
  created: 'Created',
  assigned: 'Assigned',
  in_progress: 'InProgress',
  in_review: 'InReview',
  approved: 'Approved',
  merged: 'Merged',
  verified: 'Verified',
  closed: 'Closed',
  cancelled: 'Cancelled',
  blocked: 'Blocked',
  amending: 'Amending',
  arbiter_hold: 'ArbiterHold',
  escalated: 'Blocked', // map to Blocked column
  reverting: 'InProgress', // map to InProgress column
};

function stateLabel(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return API_TO_UI_STATE[parsed] || parsed;
    if (typeof parsed === 'object') {
      const key = Object.keys(parsed)[0];
      return API_TO_UI_STATE[key] || key;
    }
  } catch { /* ignore */ }
  // Handle "amending_N" variants
  if (state.startsWith('amending_')) return 'Amending';
  return API_TO_UI_STATE[state] || state;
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

// ── Task Detail Panel ───────────────────────────────────────────────────────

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

  // Always show all pipeline columns; only show side states when they have tasks
  const columns = useMemo(() => {
    const side = SIDE_STATES.filter((s) => grouped[s]?.length);
    return [...PIPELINE_STATES, ...side];
  }, [grouped]);

  const handleCardClick = useCallback(
    (id: string) => {
      onSelect(selectedId === id ? null : id);
    },
    [selectedId, onSelect],
  );

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 min-h-0 flex-1">
      {columns.map((state) => {
        const col = grouped[state] || [];
        const headerColor = STATE_HEADER_COLORS[state] || 'bg-zinc-700';
        const stateColor = STATE_COLORS[state] || DEFAULT_COLORS;
        const isEmpty = col.length === 0;

        return (
          <div
            key={state}
            className={`flex flex-col shrink-0 w-56 border rounded-lg overflow-hidden ${
              isEmpty
                ? 'bg-zinc-900/20 border-zinc-800/50'
                : 'bg-zinc-900/50 border-zinc-800'
            }`}
          >
            <div className={`${isEmpty ? 'bg-zinc-800/50' : headerColor} px-3 py-2 flex items-center justify-between`}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${isEmpty ? 'opacity-40' : ''} ${stateColor.dot}`} />
                <span className={`text-xs font-semibold ${isEmpty ? 'text-zinc-500' : 'text-zinc-100'}`}>{state}</span>
              </div>
              <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                isEmpty ? 'text-zinc-600' : 'text-zinc-300 bg-black/20'
              }`}>
                {col.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-2 min-h-[60px]">
              {isEmpty && (
                <div className="flex items-center justify-center h-full text-zinc-700 text-xs italic">
                  empty
                </div>
              )}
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

// ── DAG Graph View (SVG) ────────────────────────────────────────────────────

const NODE_W = 200;
const NODE_H = 56;
const LAYER_GAP_X = 80;
const NODE_GAP_Y = 24;
const PAD = 40;

interface DagNodePos {
  id: string;
  x: number;
  y: number;
  node: TaskGraphNode;
}

function computeDagLayout(nodes: TaskGraphNode[], edges: TaskGraphEdge[]): DagNodePos[] {
  if (nodes.length === 0) return [];

  // Build adjacency
  const adj = new Map<string, string[]>();
  const inDeg = new Map<string, number>();
  const nodeMap = new Map<string, TaskGraphNode>();
  for (const n of nodes) {
    adj.set(n.id, []);
    inDeg.set(n.id, 0);
    nodeMap.set(n.id, n);
  }
  for (const e of edges) {
    if (adj.has(e.from) && nodeMap.has(e.to)) {
      adj.get(e.from)!.push(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }
  }

  // Topological layering (Kahn's algorithm)
  const layers: string[][] = [];
  let current = nodes.filter((n) => (inDeg.get(n.id) || 0) === 0).map((n) => n.id);
  const placed = new Set<string>();

  while (current.length > 0) {
    layers.push(current);
    for (const id of current) placed.add(id);
    const next: string[] = [];
    for (const id of current) {
      for (const child of adj.get(id) || []) {
        const newDeg = (inDeg.get(child) || 1) - 1;
        inDeg.set(child, newDeg);
        if (newDeg <= 0 && !placed.has(child)) {
          next.push(child);
          placed.add(child);
        }
      }
    }
    current = next;
  }

  // Place any remaining nodes (cycles or disconnected) in an extra layer
  const remaining = nodes.filter((n) => !placed.has(n.id)).map((n) => n.id);
  if (remaining.length > 0) layers.push(remaining);

  // If no edges exist, group by state instead for a meaningful layout
  if (edges.length === 0) {
    const stateOrder = [...PIPELINE_STATES, ...SIDE_STATES];
    const stateGroups = new Map<string, string[]>();
    for (const n of nodes) {
      const s = stateLabel(n.state);
      if (!stateGroups.has(s)) stateGroups.set(s, []);
      stateGroups.get(s)!.push(n.id);
    }
    layers.length = 0;
    for (const s of stateOrder) {
      const group = stateGroups.get(s);
      if (group && group.length > 0) layers.push(group);
    }
  }

  // Assign x,y positions
  const positions: DagNodePos[] = [];
  let x = PAD;
  for (const layer of layers) {
    const totalH = layer.length * NODE_H + (layer.length - 1) * NODE_GAP_Y;
    let y = PAD + Math.max(0, (300 - totalH) / 2); // vertically center if short
    for (const id of layer) {
      const node = nodeMap.get(id);
      if (node) {
        positions.push({ id, x, y, node });
        y += NODE_H + NODE_GAP_Y;
      }
    }
    x += NODE_W + LAYER_GAP_X;
  }

  return positions;
}

function DagGraphView({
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
  const containerRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const layout = useMemo(() => computeDagLayout(nodes, edges), [nodes, edges]);

  const taskMap = useMemo(() => {
    const m = new Map<string, Task>();
    if (tasks) for (const t of tasks) m.set(t.id, t);
    return m;
  }, [tasks]);

  const posMap = useMemo(() => {
    const m = new Map<string, DagNodePos>();
    for (const p of layout) m.set(p.id, p);
    return m;
  }, [layout]);

  const highlightedIds = useMemo(() => {
    if (!selectedId) return null;
    const ids = new Set<string>([selectedId]);
    for (const e of edges) {
      if (e.from === selectedId) ids.add(e.to);
      if (e.to === selectedId) ids.add(e.from);
    }
    return ids;
  }, [selectedId, edges]);

  // SVG dimensions
  const svgW = useMemo(() => {
    if (layout.length === 0) return 600;
    return Math.max(...layout.map((p) => p.x + NODE_W)) + PAD;
  }, [layout]);
  const svgH = useMemo(() => {
    if (layout.length === 0) return 400;
    return Math.max(...layout.map((p) => p.y + NODE_H)) + PAD;
  }, [layout]);

  // Pan handling
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  }, [pan]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragging) return;
    setPan({
      x: dragStart.current.panX + (e.clientX - dragStart.current.x),
      y: dragStart.current.panY + (e.clientY - dragStart.current.y),
    });
  }, [dragging]);

  const handleMouseUp = useCallback(() => {
    setDragging(false);
  }, []);

  // Reset pan when layout changes
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [nodes.length]);

  if (layout.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-zinc-500">
        No tasks to display
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <svg
        width={svgW + 200}
        height={svgH + 100}
        className="select-none"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
      >
        <defs>
          <marker
            id="arrowhead"
            markerWidth="8"
            markerHeight="6"
            refX="8"
            refY="3"
            orient="auto"
          >
            <polygon points="0 0, 8 3, 0 6" fill="#52525b" />
          </marker>
          <marker
            id="arrowhead-highlight"
            markerWidth="8"
            markerHeight="6"
            refX="8"
            refY="3"
            orient="auto"
          >
            <polygon points="0 0, 8 3, 0 6" fill="#60a5fa" />
          </marker>
        </defs>

        {/* Edges */}
        {edges.map((edge, i) => {
          const from = posMap.get(edge.from);
          const to = posMap.get(edge.to);
          if (!from || !to) return null;

          const x1 = from.x + NODE_W;
          const y1 = from.y + NODE_H / 2;
          const x2 = to.x;
          const y2 = to.y + NODE_H / 2;
          const cx1 = x1 + (x2 - x1) * 0.4;
          const cx2 = x2 - (x2 - x1) * 0.4;

          const isRelated = highlightedIds &&
            (highlightedIds.has(edge.from) && highlightedIds.has(edge.to));
          const isDimmed = highlightedIds && !isRelated;

          return (
            <path
              key={i}
              d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke={isRelated ? '#60a5fa' : '#3f3f46'}
              strokeWidth={isRelated ? 2 : 1.5}
              strokeOpacity={isDimmed ? 0.15 : 1}
              markerEnd={isRelated ? 'url(#arrowhead-highlight)' : 'url(#arrowhead)'}
            />
          );
        })}

        {/* Nodes */}
        {layout.map((pos) => {
          const fill = SVG_STATE_FILLS[stateLabel(pos.node.state)] || '#71717a';
          const isSelected = selectedId === pos.id;
          const isHighlighted = highlightedIds ? highlightedIds.has(pos.id) : false;
          const isDimmed = highlightedIds !== null && !highlightedIds.has(pos.id);
          const task = taskMap.get(pos.id);

          return (
            <g
              key={pos.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(selectedId === pos.id ? null : pos.id);
              }}
              className="cursor-pointer"
              opacity={isDimmed ? 0.2 : 1}
            >
              {/* Node rectangle */}
              <rect
                width={NODE_W}
                height={NODE_H}
                rx={8}
                fill="#18181b"
                stroke={isSelected ? '#60a5fa' : isHighlighted ? '#3b82f6' : '#3f3f46'}
                strokeWidth={isSelected ? 2.5 : isHighlighted ? 2 : 1}
              />
              {/* State color bar on left */}
              <rect
                x={0}
                y={0}
                width={4}
                height={NODE_H}
                rx={2}
                fill={fill}
              />
              {/* Title */}
              <text
                x={14}
                y={20}
                fill="#e4e4e7"
                fontSize={12}
                fontWeight={500}
                fontFamily="system-ui, sans-serif"
              >
                {truncate(pos.node.title, 26)}
              </text>
              {/* Agent + state */}
              <text
                x={14}
                y={38}
                fill={fill}
                fontSize={10}
                fontFamily="ui-monospace, monospace"
              >
                {stateLabel(pos.node.state).toLowerCase()}
                {pos.node.agent ? `  @${pos.node.agent}` : ''}
              </text>
              {/* Time ago */}
              {task && (
                <text
                  x={NODE_W - 8}
                  y={38}
                  fill="#52525b"
                  fontSize={10}
                  textAnchor="end"
                  fontFamily="system-ui, sans-serif"
                >
                  {timeAgo(task.updated_at)}
                </text>
              )}
              {/* Selection glow */}
              {isSelected && (
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={8}
                  fill="none"
                  stroke="#60a5fa"
                  strokeWidth={1}
                  strokeOpacity={0.3}
                  filter="url(#glow)"
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ── Main Export ──────────────────────────────────────────────────────────────

export function TaskGraphView({ taskId }: { taskId?: string | null }) {
  const [viewMode, setViewMode] = useState<'pipeline' | 'graph'>('pipeline');
  const [selectedId, setSelectedId] = useState<string | null>(taskId ?? null);

  // Sync with parent-selected task
  useEffect(() => {
    if (taskId) setSelectedId(taskId);
  }, [taskId]);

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
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-zinc-300">Task Pipeline</h2>
            <span className="text-xs text-zinc-500">
              {graph.nodes.length} task{graph.nodes.length !== 1 ? 's' : ''} &middot; {graph.edges.length} dep{graph.edges.length !== 1 ? 's' : ''}
            </span>
            <span className="flex items-center gap-1 text-[10px] text-zinc-600">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
              live
            </span>
          </div>

          <div className="flex bg-zinc-800 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode('pipeline')}
              className={`px-3 py-1 text-xs rounded-md transition-colors ${
                viewMode === 'pipeline'
                  ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Kanban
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

        <StatsBar nodes={graph.nodes} />
      </div>

      <div className="flex flex-1 min-h-0 px-4 pb-4 gap-0">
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
            <DagGraphView
              nodes={graph.nodes}
              edges={graph.edges}
              tasks={tasks}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          )}
        </div>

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
