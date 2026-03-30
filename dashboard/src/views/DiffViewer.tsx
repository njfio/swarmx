import { DiffPanel, DiffTaskSelector } from './diff-view/sections';
import { useDiffViewerData } from './diff-view/state';

export function DiffViewer({ taskId }: { taskId?: string | null }) {
  const {
    selectedTask,
    setSelectedTask,
    tasksWithBranch,
    diff,
    diffLoading,
    diffIsError,
    diffError,
  } = useDiffViewerData(taskId);

  return (
    <div className="flex h-full min-h-0">
      <DiffTaskSelector
        tasks={tasksWithBranch}
        selectedTask={selectedTask}
        onSelectTask={setSelectedTask}
      />
      <DiffPanel
        selectedTask={selectedTask}
        diff={diff}
        diffLoading={diffLoading}
        diffIsError={diffIsError}
        diffError={diffError}
      />
    </div>
  );
}
