import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { TaskGraphNode, TaskGraphEdge } from '../api/client';

const STATE_COLORS: Record<string, string> = {
  Created: 'bg-zinc-500 border-zinc-400',
  Assigned: 'bg-blue-500 border-blue-400',
  InProgress: 'bg-amber-500 border-amber-400',
  InReview: 'bg-purple-500 border-purple-400',
  Approved: 'bg-emerald-500 border-emerald-400',
  Merged: 'bg-green-600 border-green-500',
  Verified: 'bg-green-400 border-green-300',
  Closed: 'bg-zinc-600 border-zinc-500',
  Cancelled: 'bg-red-500 border-red-400',
  Blocked: 'bg-orange-500 border-orange-400',
  Amending: 'bg-yellow-500 border-yellow-400',
  ArbiterHold: 'bg-red-600 border-red-500',
};

function stateLabel(state: string): string {
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed === 'object') return Object.keys(parsed)[0];
  } catch { /* ignore */ }
  return state;
}

function getStateColor(state: string): string {
  const label = stateLabel(state);
  return STATE_COLORS[label] || 'bg-zinc-500 border-zinc-400';
}

export function TaskGraphView() {
  const { data: graph, isLoading } = useQuery({
    queryKey: ['task-graph'],
    queryFn: api.getTaskGraph,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full text-zinc-500">
        Loading task graph...
      </div>
    );
  }

  if (!graph || graph.nodes.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-zinc-500">
        No tasks to display
      </div>
    );
  }

  // Group nodes by state for a layered view
  const stateOrder = [
    'Created', 'Assigned', 'InProgress', 'Amending', 'Blocked',
    'ArbiterHold', 'InReview', 'Approved', 'Merged', 'Verified', 'Closed', 'Cancelled',
  ];

  const grouped: Record<string, TaskGraphNode[]> = {};
  for (const node of graph.nodes) {
    const label = stateLabel(node.state);
    if (!grouped[label]) grouped[label] = [];
    grouped[label].push(node);
  }

  // Build adjacency info for highlighting
  const edgeMap = new Map<string, TaskGraphEdge[]>();
  for (const edge of graph.edges) {
    if (!edgeMap.has(edge.from)) edgeMap.set(edge.from, []);
    if (!edgeMap.has(edge.to)) edgeMap.set(edge.to, []);
    edgeMap.get(edge.from)!.push(edge);
    edgeMap.get(edge.to)!.push(edge);
  }

  const activeStates = stateOrder.filter((s) => grouped[s]?.length);

  return (
    <div className="p-4 overflow-auto">
      <div className="mb-4 flex items-center gap-4">
        <h2 className="text-sm font-semibold text-zinc-300">Task Dependency Graph</h2>
        <span className="text-xs text-zinc-500">
          {graph.nodes.length} tasks, {graph.edges.length} dependencies
        </span>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 mb-6">
        {stateOrder
          .filter((s) => grouped[s]?.length)
          .map((state) => (
            <div key={state} className="flex items-center gap-1.5">
              <div className={`w-2.5 h-2.5 rounded-full ${STATE_COLORS[state]?.split(' ')[0] || 'bg-zinc-500'}`} />
              <span className="text-xs text-zinc-400">{state}</span>
            </div>
          ))}
      </div>

      {/* Layered graph visualization */}
      <div className="space-y-6">
        {activeStates.map((state) => (
          <div key={state}>
            <div className="text-xs font-semibold text-zinc-500 uppercase mb-2">{state}</div>
            <div className="flex flex-wrap gap-3">
              {grouped[state].map((node) => {
                const nodeEdges = edgeMap.get(node.id) || [];
                const depCount = nodeEdges.filter((e) => e.to === node.id).length;
                const blockCount = nodeEdges.filter((e) => e.from === node.id).length;
                const color = getStateColor(node.state);

                return (
                  <div
                    key={node.id}
                    className={`rounded-lg border p-3 min-w-[200px] max-w-[280px] ${color} bg-opacity-10`}
                    title={node.id}
                  >
                    <div className="text-sm font-medium text-zinc-200 truncate">
                      {node.title}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-zinc-500 font-mono">
                        {node.id.slice(0, 10)}
                      </span>
                      {node.agent && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                          @{node.agent}
                        </span>
                      )}
                    </div>
                    {(depCount > 0 || blockCount > 0) && (
                      <div className="flex gap-3 mt-2 text-xs text-zinc-500">
                        {depCount > 0 && (
                          <span>{depCount} dep{depCount > 1 ? 's' : ''}</span>
                        )}
                        {blockCount > 0 && (
                          <span>blocks {blockCount}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Edge list */}
      {graph.edges.length > 0 && (
        <div className="mt-8">
          <h3 className="text-xs font-semibold text-zinc-500 uppercase mb-2">Dependencies</h3>
          <div className="space-y-1">
            {graph.edges.map((edge, i) => (
              <div key={i} className="flex items-center gap-2 text-xs text-zinc-500">
                <span className="font-mono">{edge.from.slice(0, 10)}</span>
                <span className={edge.kind === 'depends_on' ? 'text-blue-400' : 'text-amber-400'}>
                  {edge.kind === 'depends_on' ? '\u2192' : '\u26d4'}
                </span>
                <span className="font-mono">{edge.to.slice(0, 10)}</span>
                <span className="text-zinc-600">({edge.kind})</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
