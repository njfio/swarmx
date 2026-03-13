import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';

interface TaskDetailProps {
  taskId: string;
}

function parseState(state: string): string {
  // Handle both old JSON format and new clean string format
  try {
    const parsed = JSON.parse(state);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed === 'object') {
      // Old format: {"status": "arbiter_hold", ...}
      if (parsed.status) return parsed.status;
      return Object.keys(parsed)[0];
    }
  } catch { /* already a clean string */ }
  return state;
}

const STATE_COLORS: Record<string, string> = {
  created:      'bg-zinc-500',
  assigned:     'bg-blue-500',
  in_progress:  'bg-amber-500',
  in_review:    'bg-purple-500',
  approved:     'bg-emerald-500',
  merged:       'bg-green-500',
  verified:     'bg-green-400',
  closed:       'bg-zinc-600',
  cancelled:    'bg-red-500',
  blocked:      'bg-orange-500',
  amending:     'bg-yellow-500',
  arbiter_hold: 'bg-red-600',
  reverting:    'bg-orange-600',
  // Legacy PascalCase keys for backwards compatibility
  Created:     'bg-zinc-500',
  Assigned:    'bg-blue-500',
  InProgress:  'bg-amber-500',
  InReview:    'bg-purple-500',
  Approved:    'bg-emerald-500',
  Merged:      'bg-green-500',
  Verified:    'bg-green-400',
  Closed:      'bg-zinc-600',
  Cancelled:   'bg-red-500',
  Blocked:     'bg-orange-500',
  Amending:    'bg-yellow-500',
  ArbiterHold: 'bg-red-600',
};

export function TaskDetail({ taskId }: TaskDetailProps) {
  const queryClient = useQueryClient();
  const [feedbackText, setFeedbackText] = useState('');
  const [vetoReason, setVetoReason] = useState('');
  const [showVetoInput, setShowVetoInput] = useState(false);

  const { data: task, isLoading } = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.getTask(taskId),
    refetchInterval: 5000,
  });
  const { data: report } = useQuery({
    queryKey: ['report', taskId],
    queryFn: () => api.getTaskReport(taskId),
    refetchInterval: 10000,
  });

  const invalidateTask = () => {
    queryClient.invalidateQueries({ queryKey: ['task', taskId] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const vetoMutation = useMutation({
    mutationFn: (reason: string) => api.vetoTask(taskId, reason),
    onSuccess: invalidateTask,
  });

  const approveMutation = useMutation({
    mutationFn: () => api.approveTask(taskId),
    onSuccess: invalidateTask,
  });

  const pauseMutation = useMutation({
    mutationFn: () => api.pauseTask(taskId),
    onSuccess: invalidateTask,
  });

  const resumeMutation = useMutation({
    mutationFn: () => api.resumeTask(taskId),
    onSuccess: invalidateTask,
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelTask(taskId),
    onSuccess: invalidateTask,
  });

  const feedbackMutation = useMutation({
    mutationFn: (message: string) => api.sendFeedback(taskId, message),
    onSuccess: () => {
      setFeedbackText('');
      invalidateTask();
    },
  });

  if (isLoading || !task) {
    return <div className="p-4 text-zinc-400">Loading...</div>;
  }

  const stateLabel = parseState(task.state);
  const stateLower = stateLabel.toLowerCase();
  const stateColor = STATE_COLORS[stateLabel] ?? STATE_COLORS[stateLower] ?? 'bg-zinc-500';
  const isTerminal = ['closed', 'cancelled'].includes(stateLower);
  const isPaused = stateLower === 'blocked';
  const isHeld = stateLower === 'arbiter_hold' || stateLabel === 'ArbiterHold';
  const isActive = ['in_progress', 'assigned', 'inprogress'].includes(stateLower) || stateLower.startsWith('amending');
  const isInReview = stateLower === 'in_review' || stateLabel === 'InReview';
  const canPause = isActive;
  const canResume = isPaused || isHeld;
  const canApprove = isInReview;
  const canVeto = isActive || isInReview;
  const canCancel = !isTerminal;
  const canSendFeedback = !isTerminal;

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      {/* Title + State */}
      <div>
        <h2 className="text-lg font-semibold text-zinc-100">{task.title}</h2>
        <div className="flex items-center gap-2 mt-2">
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded ${stateColor} text-white`}>
            {stateLabel}
          </span>
          {task.agent && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-emerald-400 font-mono">
              @{task.agent}
            </span>
          )}
        </div>
        {task.state_reason && (
          <div className="mt-2 p-2 rounded bg-red-950/50 border border-red-800/30">
            <span className="text-xs font-medium text-red-300">Reason: </span>
            <span className="text-xs text-red-400">{task.state_reason}</span>
          </div>
        )}
        {task.description && (
          <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{task.description}</p>
        )}
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="bg-zinc-800/50 rounded p-2">
          <span className="text-zinc-500">ID</span>
          <div className="text-zinc-300 font-mono mt-0.5 break-all">{task.id}</div>
        </div>
        <div className="bg-zinc-800/50 rounded p-2">
          <span className="text-zinc-500">Tokens</span>
          <div className="text-zinc-300 mt-0.5">{task.tokens_used.toLocaleString()}</div>
        </div>
        <div className="bg-zinc-800/50 rounded p-2">
          <span className="text-zinc-500">Created</span>
          <div className="text-zinc-300 mt-0.5">{new Date(task.created_at).toLocaleString()}</div>
        </div>
        <div className="bg-zinc-800/50 rounded p-2">
          <span className="text-zinc-500">Updated</span>
          <div className="text-zinc-300 mt-0.5">{new Date(task.updated_at).toLocaleString()}</div>
        </div>
      </div>

      {/* Action buttons */}
      {!isTerminal && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Actions</h3>
          <div className="flex flex-wrap gap-2">
            {canApprove && (
              <button
                onClick={() => approveMutation.mutate()}
                disabled={approveMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {approveMutation.isPending ? 'Approving...' : 'Approve'}
              </button>
            )}
            {canPause && (
              <button
                onClick={() => pauseMutation.mutate()}
                disabled={pauseMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {pauseMutation.isPending ? 'Pausing...' : 'Pause'}
              </button>
            )}
            {canResume && (
              <button
                onClick={() => resumeMutation.mutate()}
                disabled={resumeMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {resumeMutation.isPending ? 'Resuming...' : 'Resume'}
              </button>
            )}
            {canVeto && !showVetoInput && (
              <button
                onClick={() => setShowVetoInput(true)}
                className="px-3 py-1.5 text-xs font-medium bg-red-700 hover:bg-red-600 text-white rounded transition-colors"
              >
                Veto
              </button>
            )}
            {canCancel && (
              <button
                onClick={() => {
                  if (confirm('Cancel this task? This cannot be undone.')) {
                    cancelMutation.mutate();
                  }
                }}
                disabled={cancelMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium bg-zinc-700 hover:bg-zinc-600 text-zinc-300 rounded transition-colors disabled:opacity-50"
              >
                {cancelMutation.isPending ? 'Cancelling...' : 'Cancel'}
              </button>
            )}
          </div>

          {/* Veto reason input */}
          {showVetoInput && (
            <div className="flex gap-2">
              <input
                type="text"
                value={vetoReason}
                onChange={(e) => setVetoReason(e.target.value)}
                placeholder="Reason for veto..."
                className="flex-1 px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-red-500"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && vetoReason.trim()) {
                    vetoMutation.mutate(vetoReason.trim());
                    setShowVetoInput(false);
                    setVetoReason('');
                  }
                  if (e.key === 'Escape') {
                    setShowVetoInput(false);
                    setVetoReason('');
                  }
                }}
              />
              <button
                onClick={() => {
                  if (vetoReason.trim()) {
                    vetoMutation.mutate(vetoReason.trim());
                    setShowVetoInput(false);
                    setVetoReason('');
                  }
                }}
                disabled={!vetoReason.trim() || vetoMutation.isPending}
                className="px-3 py-1.5 text-xs font-medium bg-red-700 hover:bg-red-600 text-white rounded transition-colors disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => { setShowVetoInput(false); setVetoReason(''); }}
                className="px-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {/* Feedback input */}
      {canSendFeedback && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Send Feedback</h3>
          <div className="space-y-2">
            <textarea
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
              placeholder="Send a message to the agent working on this task..."
              rows={3}
              className="w-full px-3 py-2 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 resize-y"
            />
            <button
              onClick={() => {
                if (feedbackText.trim()) {
                  feedbackMutation.mutate(feedbackText.trim());
                }
              }}
              disabled={!feedbackText.trim() || feedbackMutation.isPending}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded transition-colors disabled:opacity-50 w-full"
            >
              {feedbackMutation.isPending ? 'Sending...' : 'Send Feedback'}
            </button>
            {feedbackMutation.isSuccess && (
              <div className="text-xs text-emerald-400">Feedback sent successfully</div>
            )}
            {feedbackMutation.isError && (
              <div className="text-xs text-red-400">Failed to send feedback</div>
            )}
          </div>
        </div>
      )}

      {/* Message history */}
      {report && report.messages.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
            Message History
            <span className="text-zinc-600 font-normal ml-1">({report.messages.length})</span>
          </h3>
          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {report.messages.map((msg) => (
              <div key={msg.id} className="p-2 bg-zinc-800/60 rounded text-xs border border-zinc-800">
                <div className="flex justify-between text-zinc-500">
                  <span className="font-mono">
                    @{msg.from_agent} → @{msg.to_agent}
                  </span>
                  <span>{new Date(msg.timestamp).toLocaleTimeString()}</span>
                </div>
                <div className="text-zinc-300 mt-1">
                  <span className="text-zinc-500">{msg.kind}</span>
                  {msg.payload && (
                    <span className="text-zinc-400 ml-1">{msg.payload.slice(0, 200)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
