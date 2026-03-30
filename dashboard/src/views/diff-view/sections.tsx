import { type Task, type TaskDiff } from '../../api/client';
import { PanelPlaceholder } from '../../components/PanelPlaceholder';
import { StatusNotice } from '../../components/StatusNotice';
import { getErrorMessage } from '../../utils/errors';
import { getDiffLineClass } from './state';

export function DiffTaskSelector({
  tasks,
  selectedTask,
  onSelectTask,
}: {
  tasks: Task[];
  selectedTask: string | null;
  onSelectTask: (taskId: string) => void;
}) {
  return (
    <div className="w-64 border-r border-zinc-700 overflow-y-auto min-h-0">
      <div className="p-3 border-b border-zinc-700">
        <h3 className="text-xs font-semibold text-zinc-400 uppercase">Tasks</h3>
      </div>
      {tasks.map((task) => (
        <button
          key={task.id}
          onClick={() => onSelectTask(task.id)}
          className={`w-full text-left px-3 py-2 text-sm border-b border-zinc-800 transition-colors ${
            selectedTask === task.id
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-300'
          }`}
        >
          <div className="truncate font-medium">{task.title}</div>
          <div className="text-xs text-zinc-500 truncate">{task.id.slice(0, 10)}</div>
        </button>
      ))}
      {tasks.length === 0 && (
        <PanelPlaceholder message="No tasks available" className="p-4" />
      )}
    </div>
  );
}

function DiffHeader({ diff }: { diff: TaskDiff }) {
  return (
    <div className="p-3 border-b border-zinc-700 bg-zinc-900">
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium text-zinc-200">
          {diff.branch || 'No branch'}
        </span>
        <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
          {diff.files_changed} file{diff.files_changed !== 1 ? 's' : ''} changed
        </span>
      </div>
      {diff.stat && (
        <pre className="mt-2 text-xs text-zinc-500 font-mono whitespace-pre-wrap">
          {diff.stat}
        </pre>
      )}
    </div>
  );
}

function DiffContent({ diff }: { diff: TaskDiff }) {
  if (!diff.diff) {
    return (
      <PanelPlaceholder
        message={diff.branch ? 'No changes on this branch yet' : 'No branch assigned to this task'}
        centered
        className="flex-1 p-8"
      />
    );
  }

  return (
    <pre className="p-4 text-xs font-mono leading-5 whitespace-pre overflow-x-auto">
      {diff.diff.split('\n').map((line, index) => (
        <div key={index} className={`px-2 ${getDiffLineClass(line)}`}>
          {line || '\u00A0'}
        </div>
      ))}
    </pre>
  );
}

export function DiffPanel({
  selectedTask,
  diff,
  diffLoading,
  diffIsError,
  diffError,
}: {
  selectedTask: string | null;
  diff: TaskDiff | undefined;
  diffLoading: boolean;
  diffIsError: boolean;
  diffError: unknown;
}) {
  return (
    <div className="flex-1 overflow-hidden flex flex-col min-h-0 min-w-0">
      {!selectedTask && (
        <PanelPlaceholder
          message="Select a task to view its diff"
          centered
          className="flex-1"
        />
      )}
      {selectedTask && diffLoading && (
        <PanelPlaceholder
          message="Loading diff..."
          centered
          animated
          className="flex-1"
        />
      )}
      {selectedTask && diffIsError && (
        <div className="p-4">
          <StatusNotice
            tone="error"
            message={`Failed to load diff: ${getErrorMessage(diffError, 'Unknown error')}`}
          />
        </div>
      )}
      {selectedTask && diff && (
        <>
          <DiffHeader diff={diff} />
          <div className="flex-1 overflow-auto min-h-0">
            <DiffContent diff={diff} />
          </div>
        </>
      )}
    </div>
  );
}
