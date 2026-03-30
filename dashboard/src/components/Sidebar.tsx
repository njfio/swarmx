import { useState } from 'react';
import { api, type Task, type Agent } from '../api/client';
import { useAgents, useProjects, useTasks } from '../hooks/useDashboardData';
import { dashboardPollIntervals } from '../hooks/dashboardQueryConfig';
import { useDashboardInvalidation } from '../hooks/useDashboardInvalidation';
import { useDashboardMutationStatus } from '../hooks/useDashboardMutationStatus';
import { PanelPlaceholder } from './PanelPlaceholder';
import { StatusNotice } from './StatusNotice';
import { useAutoClearingStatus } from '../hooks/useAutoClearingStatus';
import { getErrorMessage } from '../utils/errors';
import { parseTaskState } from '../utils/taskState';

const STATE_COLORS: Record<string, string> = {
  created: 'bg-zinc-500',
  assigned: 'bg-blue-500',
  in_progress: 'bg-amber-500',
  in_review: 'bg-purple-500',
  approved: 'bg-emerald-500',
  merged: 'bg-green-600',
  verified: 'bg-green-400',
  closed: 'bg-zinc-600',
  cancelled: 'bg-red-500',
  blocked: 'bg-yellow-600',
};

const POOL_COLORS: Record<string, string> = {
  orchestration: 'text-amber-400',
  planning: 'text-blue-400',
  execution: 'text-emerald-400',
  specialist: 'text-purple-400',
  assurance: 'text-cyan-400',
  delivery: 'text-orange-400',
};

function stateColor(state: string): string {
  const parsed = parseTaskState(state);
  return STATE_COLORS[parsed.normalized] ?? 'bg-zinc-500';
}

function stateLabel(state: string): string {
  const parsed = parseTaskState(state);
  const label = parsed.normalized.replace(/_/g, ' ');
  if (parsed.embeddedReason) return `${label}: ${parsed.embeddedReason}`;
  return label;
}

interface SidebarProps {
  selectedTask: string | null;
  onSelectTask: (id: string) => void;
}

interface SidebarStatus {
  tone: 'success' | 'error';
  message: string;
}

export function Sidebar({ selectedTask, onSelectTask }: SidebarProps) {
  const { invalidateTasks } = useDashboardInvalidation();
  const [showCreate, setShowCreate] = useState(false);
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [selectedProject, setSelectedProject] = useState('');
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useAutoClearingStatus<SidebarStatus>();
  const mutationStatus = useDashboardMutationStatus(setStatus);

  const {
    data: tasks,
    error: tasksError,
    isLoading: isTasksLoading,
  } = useTasks({ refetchInterval: dashboardPollIntervals.fast });
  const { data: agents } = useAgents();
  const { data: projects } = useProjects();

  const handleCreateTask = async () => {
    if (!newTaskDesc.trim()) return;
    setCreating(true);
    mutationStatus.clearStatus();
    try {
      const created = await api.createTask(newTaskDesc, undefined, selectedProject || undefined);
      setNewTaskDesc('');
      setShowCreate(false);
      mutationStatus.setSuccessStatus('Task created successfully');
      void invalidateTasks();
      onSelectTask(created.task_id);
    } catch (e) {
      mutationStatus.setErrorStatus(e, 'Failed to create task');
    } finally {
      setCreating(false);
    }
  };

  // Build map of which agents are busy on which tasks
  const agentTasks = new Map<string, string>();
  if (tasks) {
    for (const task of tasks) {
      if (task.agent) {
        const parsed = parseTaskState(task.state);
        if (['in_progress', 'assigned', 'in_review'].includes(parsed.normalized)) {
          const agentName = task.agent.replace(/^@/, '');
          agentTasks.set(agentName, task.title);
        }
      }
    }
  }

  return (
    <aside className="w-64 bg-zinc-900 border-r border-zinc-700 overflow-y-auto flex flex-col">
      <div className="p-3 border-b border-zinc-700 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Tasks</h2>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="text-emerald-400 hover:text-emerald-300 text-lg leading-none"
          title="New task"
        >
          +
        </button>
      </div>

      {status && (
        <div className="p-3 border-b border-zinc-700">
          <StatusNotice
            tone={status.tone}
            message={status.message}
            size="sm"
          />
        </div>
      )}

      {showCreate && (
        <div className="p-3 border-b border-zinc-700 space-y-2">
          <textarea
            value={newTaskDesc}
            onChange={(e) => setNewTaskDesc(e.target.value)}
            placeholder="Describe the task..."
            className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1.5 text-sm text-zinc-200 placeholder-zinc-500 resize-none focus:outline-none focus:border-emerald-500"
            rows={3}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleCreateTask();
            }}
          />
          {projects && projects.length > 0 && (
            <select
              value={selectedProject}
              onChange={(e) => setSelectedProject(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-sm text-zinc-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="">Select a project...</option>
              {projects.map((p) => (
                <option key={p.id} value={p.root_path}>
                  {p.name} — {p.root_path}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
            placeholder="/path/to/project (required for diffs & worktrees)"
            className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <div className="flex gap-2">
            <button
              onClick={handleCreateTask}
              disabled={!newTaskDesc.trim() || creating}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-700 disabled:text-zinc-500 text-white text-xs py-1.5 rounded transition-colors"
            >
              {creating ? 'Creating...' : 'Create Task'}
            </button>
            <button
              onClick={() => {
                setShowCreate(false);
                setNewTaskDesc('');
                setStatus(null);
              }}
              className="px-2 text-zinc-500 hover:text-zinc-300 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {isTasksLoading ? (
          <PanelPlaceholder
            message="Loading tasks..."
            className="p-3 min-h-20"
            size="xs"
          />
        ) : tasksError ? (
          <div className="p-3">
            <StatusNotice
              tone="error"
              message={`Failed to load tasks: ${getErrorMessage(tasksError, 'Unknown error')}`}
              size="sm"
            />
          </div>
        ) : tasks?.length === 0 ? (
          <PanelPlaceholder
            message="No tasks yet."
            className="p-3 min-h-20"
            size="xs"
          />
        ) : (() => {
          if (!tasks) return null;
          // Group: parent tasks (no parent_id) at top, sub-tasks nested underneath
          const parentTasks = tasks.filter((t) => !t.parent_id);
          const childrenByParent = new Map<string, Task[]>();
          for (const t of tasks) {
            if (t.parent_id) {
              const children = childrenByParent.get(t.parent_id) ?? [];
              children.push(t);
              childrenByParent.set(t.parent_id, children);
            }
          }
          // Fallback: tasks whose parent_id doesn't match any known task (orphans)
          const parentIds = new Set(parentTasks.map((t) => t.id));
          const orphans = tasks.filter((t) => t.parent_id && !parentIds.has(t.parent_id));

          return (
            <>
              {parentTasks.map((parent) => {
                const children = childrenByParent.get(parent.id) ?? [];
                const isExpanded = selectedTask === parent.id || children.some((c) => c.id === selectedTask);
                const hasChildren = children.length > 0;
                return (
                  <div key={parent.id}>
                    <button
                      onClick={() => onSelectTask(parent.id)}
                      className={`w-full text-left px-3 py-2 text-sm border-b border-zinc-800 hover:bg-zinc-800 transition-colors ${
                        selectedTask === parent.id ? 'bg-zinc-800 border-l-2 border-l-emerald-500' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {hasChildren && (
                          <span className="text-zinc-500 text-xs flex-shrink-0">{isExpanded ? '\u25BC' : '\u25B6'}</span>
                        )}
                        <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${stateColor(parent.state)}`} />
                        <span className="truncate text-zinc-200">{parent.title}</span>
                      </div>
                      <div className={`flex items-center gap-2 mt-0.5 text-xs text-zinc-500 ${hasChildren ? 'ml-5' : ''}`}>
                        <span className={`${stateColor(parent.state).replace('bg-', 'text-')}`}>
                          {stateLabel(parent.state)}
                        </span>
                        {hasChildren && (
                          <span className="text-zinc-600">{children.length} sub-tasks</span>
                        )}
                        {parent.agent && (
                          <span className="text-emerald-400/70">{parent.agent}</span>
                        )}
                      </div>
                    </button>
                    {isExpanded && children.map((child) => (
                      <button
                        key={child.id}
                        onClick={() => onSelectTask(child.id)}
                        className={`w-full text-left pl-8 pr-3 py-1.5 text-sm border-b border-zinc-800/50 hover:bg-zinc-800/50 transition-colors ${
                          selectedTask === child.id ? 'bg-zinc-800 border-l-2 border-l-emerald-500' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${stateColor(child.state)}`} />
                          <span className="truncate text-zinc-300 text-xs">{child.title}</span>
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-600">
                          <span className={`${stateColor(child.state).replace('bg-', 'text-')}`}>
                            {stateLabel(child.state)}
                          </span>
                          {child.agent && (
                            <span className="text-emerald-400/60">{child.agent}</span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                );
              })}
              {orphans.map((task) => (
                <button
                  key={task.id}
                  onClick={() => onSelectTask(task.id)}
                  className={`w-full text-left px-3 py-2 text-sm border-b border-zinc-800 hover:bg-zinc-800 transition-colors ${
                    selectedTask === task.id ? 'bg-zinc-800 border-l-2 border-l-emerald-500' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`inline-block w-2 h-2 rounded-full flex-shrink-0 ${stateColor(task.state)}`} />
                    <span className="truncate text-zinc-200">{task.title}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500">
                    <span className={`${stateColor(task.state).replace('bg-', 'text-')}`}>
                      {stateLabel(task.state)}
                    </span>
                    {task.agent && (
                      <span className="text-emerald-400/70">{task.agent}</span>
                    )}
                  </div>
                </button>
              ))}
            </>
          );
        })()}
      </div>

      <div className="p-3 border-t border-zinc-700">
        <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2">Agents</h2>
        <div className="space-y-1.5">
          {agents?.map((agent: Agent) => {
            const busy = agentTasks.get(agent.agent_id);
            return (
              <div key={agent.agent_id} className="flex items-start gap-2 text-xs">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full mt-1 flex-shrink-0 ${
                    busy ? 'bg-amber-400 animate-pulse' : 'bg-zinc-600'
                  }`}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={POOL_COLORS[agent.pool] ?? 'text-zinc-400'}>
                      @{agent.agent_id}
                    </span>
                    <span className="text-zinc-700">{agent.pool}</span>
                  </div>
                  {busy && (
                    <div className="text-zinc-500 truncate">{busy}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
