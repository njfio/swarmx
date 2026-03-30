import { useMemo } from 'react';
import type { Task, TaskGraphEdge, TaskGraphNode } from '../../api/client';
import { useTaskGraph, useTasks } from '../../hooks/useDashboardData';

export type ViewMode = 'pipeline' | 'graph';

export interface DagNodePos {
  id: string;
  x: number;
  y: number;
  node: TaskGraphNode;
}

export interface TaskGraphViewData {
  graph: { nodes: TaskGraphNode[]; edges: TaskGraphEdge[] } | undefined;
  graphLoading: boolean;
  graphError: unknown;
  tasks: Task[] | undefined;
  tasksError: unknown;
  selectedNode: TaskGraphNode | null;
  selectedTask: Task | undefined;
}

export const STATE_COLORS: Record<
  string,
  { bg: string; border: string; dot: string; text: string }
> = {
  Created: { bg: 'bg-zinc-800', border: 'border-zinc-600', dot: 'bg-zinc-400', text: 'text-zinc-400' },
  Assigned: { bg: 'bg-blue-950', border: 'border-blue-700', dot: 'bg-blue-400', text: 'text-blue-400' },
  InProgress: { bg: 'bg-amber-950', border: 'border-amber-700', dot: 'bg-amber-400', text: 'text-amber-400' },
  InReview: { bg: 'bg-purple-950', border: 'border-purple-700', dot: 'bg-purple-400', text: 'text-purple-400' },
  Approved: { bg: 'bg-emerald-950', border: 'border-emerald-700', dot: 'bg-emerald-400', text: 'text-emerald-400' },
  Merged: { bg: 'bg-green-950', border: 'border-green-700', dot: 'bg-green-400', text: 'text-green-400' },
  Verified: { bg: 'bg-green-950', border: 'border-green-500', dot: 'bg-green-300', text: 'text-green-300' },
  Closed: { bg: 'bg-zinc-900', border: 'border-zinc-700', dot: 'bg-zinc-500', text: 'text-zinc-500' },
  Cancelled: { bg: 'bg-red-950', border: 'border-red-700', dot: 'bg-red-400', text: 'text-red-400' },
  Blocked: { bg: 'bg-orange-950', border: 'border-orange-700', dot: 'bg-orange-400', text: 'text-orange-400' },
  Amending: { bg: 'bg-yellow-950', border: 'border-yellow-700', dot: 'bg-yellow-400', text: 'text-yellow-400' },
  ArbiterHold: { bg: 'bg-red-950', border: 'border-red-600', dot: 'bg-red-500', text: 'text-red-500' },
};

export const DEFAULT_COLORS = {
  bg: 'bg-zinc-800',
  border: 'border-zinc-600',
  dot: 'bg-zinc-400',
  text: 'text-zinc-400',
};

export const STATE_HEADER_COLORS: Record<string, string> = {
  Created: 'bg-zinc-700',
  Assigned: 'bg-blue-800',
  InProgress: 'bg-amber-800',
  InReview: 'bg-purple-800',
  Approved: 'bg-emerald-800',
  Merged: 'bg-green-800',
  Verified: 'bg-green-700',
  Closed: 'bg-zinc-700',
  Cancelled: 'bg-red-800',
  Blocked: 'bg-orange-800',
  Amending: 'bg-yellow-800',
  ArbiterHold: 'bg-red-700',
};

export const PIPELINE_STATES = [
  'Created',
  'Assigned',
  'InProgress',
  'InReview',
  'Approved',
  'Merged',
  'Verified',
  'Closed',
];

export const SIDE_STATES = ['Amending', 'ArbiterHold', 'Blocked', 'Cancelled'];

export const SVG_STATE_FILLS: Record<string, string> = {
  Created: '#71717a',
  Assigned: '#60a5fa',
  InProgress: '#fbbf24',
  InReview: '#c084fc',
  Approved: '#34d399',
  Merged: '#4ade80',
  Verified: '#86efac',
  Closed: '#a1a1aa',
  Cancelled: '#f87171',
  Blocked: '#fb923c',
  Amending: '#facc15',
  ArbiterHold: '#ef4444',
};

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
  escalated: 'Blocked',
  reverting: 'InProgress',
};

const NODE_W = 200;
const NODE_H = 56;
const LAYER_GAP_X = 80;
const NODE_GAP_Y = 24;
const PAD = 40;

export function stateLabel(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return API_TO_UI_STATE[parsed] || parsed;
    if (typeof parsed === 'object' && parsed !== null) {
      const key = Object.keys(parsed)[0];
      return API_TO_UI_STATE[key] || key;
    }
  } catch {
    // plain state label
  }

  if (state.startsWith('amending_')) return 'Amending';
  return API_TO_UI_STATE[state] || state;
}

export function getColors(state: string) {
  return STATE_COLORS[stateLabel(state)] || DEFAULT_COLORS;
}

export function timeAgo(dateStr: string): string {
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

export function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function computeDagLayout(nodes: TaskGraphNode[], edges: TaskGraphEdge[]): DagNodePos[] {
  if (nodes.length === 0) return [];

  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const nodeMap = new Map<string, TaskGraphNode>();

  for (const node of nodes) {
    adjacency.set(node.id, []);
    inDegree.set(node.id, 0);
    nodeMap.set(node.id, node);
  }

  for (const edge of edges) {
    if (adjacency.has(edge.from) && nodeMap.has(edge.to)) {
      adjacency.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
    }
  }

  const layers: string[][] = [];
  let current = nodes.filter((node) => (inDegree.get(node.id) || 0) === 0).map((node) => node.id);
  const placed = new Set<string>();

  while (current.length > 0) {
    layers.push(current);
    for (const id of current) placed.add(id);

    const next: string[] = [];
    for (const id of current) {
      for (const child of adjacency.get(id) || []) {
        const nextDegree = (inDegree.get(child) || 1) - 1;
        inDegree.set(child, nextDegree);
        if (nextDegree <= 0 && !placed.has(child)) {
          next.push(child);
          placed.add(child);
        }
      }
    }

    current = next;
  }

  const remaining = nodes.filter((node) => !placed.has(node.id)).map((node) => node.id);
  if (remaining.length > 0) layers.push(remaining);

  if (edges.length === 0) {
    const stateGroups = new Map<string, string[]>();
    for (const node of nodes) {
      const label = stateLabel(node.state);
      if (!stateGroups.has(label)) stateGroups.set(label, []);
      stateGroups.get(label)!.push(node.id);
    }

    layers.length = 0;
    for (const state of [...PIPELINE_STATES, ...SIDE_STATES]) {
      const group = stateGroups.get(state);
      if (group && group.length > 0) layers.push(group);
    }
  }

  const positions: DagNodePos[] = [];
  let x = PAD;
  for (const layer of layers) {
    const totalHeight = layer.length * NODE_H + (layer.length - 1) * NODE_GAP_Y;
    let y = PAD + Math.max(0, (300 - totalHeight) / 2);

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

export function useTaskGraphViewData(selectedId: string | null): TaskGraphViewData {
  const {
    data: graph,
    isLoading: graphLoading,
    error: graphError,
  } = useTaskGraph();
  const { data: tasks, error: tasksError } = useTasks();

  const selectedNode = useMemo(() => {
    if (!selectedId || !graph) return null;
    return graph.nodes.find((node) => node.id === selectedId) || null;
  }, [graph, selectedId]);

  const selectedTask = useMemo(() => {
    if (!selectedId || !tasks) return undefined;
    return tasks.find((task) => task.id === selectedId);
  }, [selectedId, tasks]);

  return {
    graph,
    graphLoading,
    graphError,
    tasks,
    tasksError,
    selectedNode,
    selectedTask,
  };
}
