import { useEffect, useState } from 'react';
import { type ViewMode, useTaskGraphViewData } from './task-graph-view/state';
import {
  DagGraphView,
  DetailPanel,
  PipelineView,
  StatsBar,
  TaskGraphEmptyState,
  TaskGraphErrorState,
  TaskGraphHeader,
  TaskGraphLoadingState,
  TaskGraphQueryErrors,
} from './task-graph-view/sections';

export function TaskGraphView({ taskId }: { taskId?: string | null }) {
  const [viewMode, setViewMode] = useState<ViewMode>('pipeline');
  const [selectedId, setSelectedId] = useState<string | null>(taskId ?? null);

  useEffect(() => {
    if (!taskId) return undefined;

    const timeoutId = window.setTimeout(() => {
      setSelectedId(taskId);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [taskId]);

  const {
    graph,
    graphLoading,
    graphError,
    tasks,
    tasksError,
    selectedNode,
    selectedTask,
  } = useTaskGraphViewData(selectedId);

  if (graphLoading) {
    return <TaskGraphLoadingState />;
  }

  if (graphError) {
    return <TaskGraphErrorState error={graphError} />;
  }

  if (!graph || graph.nodes.length === 0) {
    return <TaskGraphEmptyState />;
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="p-4 pb-0 shrink-0">
        <TaskGraphHeader
          nodeCount={graph.nodes.length}
          edgeCount={graph.edges.length}
          viewMode={viewMode}
          onSetViewMode={setViewMode}
        />
        <TaskGraphQueryErrors tasksError={tasksError} />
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
