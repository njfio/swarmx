import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { useTaskMessages } from '../hooks/useTaskMessages';

interface TaskDetailProps {
  taskId: string;
}

interface ActionStatus {
  tone: 'success' | 'error';
  message: string;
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

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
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

function TaskDetailLoadingShell() {
  return (
    <div
      aria-label="Loading task details"
      className="p-4 space-y-4 overflow-y-auto animate-pulse"
    >
      <div className="space-y-3">
        <div className="h-7 w-2/3 rounded bg-zinc-800/80" />
        <div className="flex items-center gap-2">
          <div className="h-6 w-24 rounded bg-zinc-800/70" />
          <div className="h-5 w-20 rounded bg-zinc-800/60" />
        </div>
        <div className="h-4 w-full rounded bg-zinc-900/70" />
        <div className="h-4 w-5/6 rounded bg-zinc-900/60" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="h-16 rounded bg-zinc-800/50" />
        <div className="h-16 rounded bg-zinc-800/50" />
        <div className="h-16 rounded bg-zinc-800/40" />
        <div className="h-16 rounded bg-zinc-800/40" />
      </div>

      <div className="space-y-3">
        <div className="h-4 w-20 rounded bg-zinc-800/70" />
        <div className="flex flex-wrap gap-2">
          <div className="h-8 w-24 rounded bg-zinc-800/70" />
          <div className="h-8 w-20 rounded bg-zinc-800/60" />
          <div className="h-8 w-24 rounded bg-zinc-800/50" />
        </div>
      </div>

      <div className="space-y-3">
        <div className="h-4 w-28 rounded bg-zinc-800/70" />
        <div className="h-24 rounded bg-zinc-800/50" />
        <div className="h-9 rounded bg-zinc-800/60" />
      </div>
    </div>
  );
}

export function TaskDetail({ taskId }: TaskDetailProps) {
  const queryClient = useQueryClient();
  const [actionStatus, setActionStatus] = useState<ActionStatus | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [vetoReason, setVetoReason] = useState('');
  const [showVetoInput, setShowVetoInput] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);

  const {
    data: task,
    isLoading: taskLoading,
    isError: taskIsError,
    error: taskError,
  } = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.getTask(taskId),
    refetchInterval: 5000,
  });
  const {
    data: messages,
    isLoading: messagesLoading,
    isError: messagesIsError,
    error: messagesError,
  } = useTaskMessages(taskId);

  const invalidateTask = () => {
    queryClient.invalidateQueries({ queryKey: ['task', taskId] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const vetoMutation = useMutation({
    mutationFn: (reason: string) => api.vetoTask(taskId, reason),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Task vetoed successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to veto task'),
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => api.approveTask(taskId),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Task approved successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to approve task'),
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (reason: string) => api.rejectTaskReview(taskId, reason),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setShowRejectInput(false);
      setRejectReason('');
      setActionStatus({ tone: 'success', message: 'Review rejected successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to reject review'),
      });
    },
  });

  const pauseMutation = useMutation({
    mutationFn: () => api.pauseTask(taskId),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Task paused successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to pause task'),
      });
    },
  });

  const liftVetoMutation = useMutation({
    mutationFn: () => api.liftVeto(taskId),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Veto lifted successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to lift veto'),
      });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => api.resumeTask(taskId),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Task resumed successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to resume task'),
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelTask(taskId),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setActionStatus({ tone: 'success', message: 'Task cancelled successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to cancel task'),
      });
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: (message: string) => api.sendFeedback(taskId, message),
    onMutate: () => setActionStatus(null),
    onSuccess: () => {
      setFeedbackText('');
      setActionStatus({ tone: 'success', message: 'Feedback sent successfully' });
      invalidateTask();
    },
    onError: (error) => {
      setActionStatus({
        tone: 'error',
        message: getErrorMessage(error, 'Failed to send feedback'),
      });
    }
  });

  useEffect(() => {
    setActionStatus(null);
  }, [taskId]);

  useEffect(() => {
    if (actionStatus?.tone !== 'success') {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setActionStatus((current) => (current?.tone === 'success' ? null : current));
    }, 4000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [actionStatus]);

  if (taskLoading) {
    return <TaskDetailLoadingShell />;
  }

  if (taskIsError) {
    return (
      <div className="p-4">
        <div className="rounded border border-red-800/40 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          Failed to load task: {getErrorMessage(taskError, 'Unknown error')}
        </div>
      </div>
    );
  }

  if (!task) {
    return <div className="p-4 text-zinc-400">Task not found.</div>;
  }

  const stateLabel = parseState(task.state);
  const stateLower = stateLabel.toLowerCase();
  const stateColor = STATE_COLORS[stateLabel] ?? STATE_COLORS[stateLower] ?? 'bg-zinc-500';
  const isTerminal = ['closed', 'cancelled'].includes(stateLower);
  const isPaused = stateLower === 'blocked';
  const isBudgetExhausted = stateLower === 'budget_exhausted';
  const isHeld = stateLower === 'arbiter_hold' || stateLabel === 'ArbiterHold';
  const isActive = ['in_progress', 'assigned', 'inprogress'].includes(stateLower) || stateLower.startsWith('amending');
  const isInReview = stateLower === 'in_review' || stateLabel === 'InReview';
  const canPause = isActive;
  const canResume = isPaused || isBudgetExhausted;
  const canLiftVeto = isHeld;
  const canApprove = isInReview;
  const canReject = isInReview;
  const canVeto = isActive || isInReview;
  const canCancel = !isTerminal;
  const canSendFeedback = !isTerminal;
  const isTaskActionPending =
    vetoMutation.isPending ||
    approveMutation.isPending ||
    rejectMutation.isPending ||
    pauseMutation.isPending ||
    liftVetoMutation.isPending ||
    resumeMutation.isPending ||
    cancelMutation.isPending;
  const isAnyControlPending = isTaskActionPending || feedbackMutation.isPending;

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
        {actionStatus && (
          <div
            className={`mt-3 rounded border px-3 py-2 text-xs ${
              actionStatus.tone === 'success'
                ? 'border-emerald-800/40 bg-emerald-950/40 text-emerald-300'
                : 'border-red-800/40 bg-red-950/40 text-red-300'
            }`}
          >
            {actionStatus.message}
          </div>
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
                disabled={isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {approveMutation.isPending ? 'Approving...' : 'Approve'}
              </button>
            )}
            {canReject && !showRejectInput && (
              <button
                onClick={() => setShowRejectInput(true)}
                disabled={isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-600 text-white rounded transition-colors"
              >
                Reject
              </button>
            )}
            {canPause && (
              <button
                onClick={() => pauseMutation.mutate()}
                disabled={isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {pauseMutation.isPending ? 'Pausing...' : 'Pause'}
              </button>
            )}
            {canLiftVeto && (
              <button
                onClick={() => liftVetoMutation.mutate()}
                disabled={isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {liftVetoMutation.isPending ? 'Lifting...' : 'Lift Veto'}
              </button>
            )}
            {canResume && (
              <button
                onClick={() => resumeMutation.mutate()}
                disabled={isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded transition-colors disabled:opacity-50"
              >
                {resumeMutation.isPending ? 'Resuming...' : 'Resume'}
              </button>
            )}
            {canVeto && !showVetoInput && (
              <button
                onClick={() => setShowVetoInput(true)}
                disabled={isAnyControlPending}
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
                disabled={isAnyControlPending}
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
                disabled={isAnyControlPending}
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
                disabled={!vetoReason.trim() || isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-red-700 hover:bg-red-600 text-white rounded transition-colors disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => { setShowVetoInput(false); setVetoReason(''); }}
                disabled={isAnyControlPending}
                className="px-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            </div>
          )}

          {showRejectInput && (
            <div className="flex gap-2">
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection..."
                disabled={isAnyControlPending}
                className="flex-1 px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-rose-500"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && rejectReason.trim()) {
                    rejectMutation.mutate(rejectReason.trim());
                  }
                  if (e.key === 'Escape') {
                    setShowRejectInput(false);
                    setRejectReason('');
                  }
                }}
              />
              <button
                onClick={() => {
                  if (rejectReason.trim()) {
                    rejectMutation.mutate(rejectReason.trim());
                  }
                }}
                disabled={!rejectReason.trim() || isAnyControlPending}
                className="px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-600 text-white rounded transition-colors disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => { setShowRejectInput(false); setRejectReason(''); }}
                disabled={isAnyControlPending}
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
              disabled={isAnyControlPending}
              className="w-full px-3 py-2 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 resize-y"
            />
            <button
              onClick={() => {
                if (feedbackText.trim()) {
                  feedbackMutation.mutate(feedbackText.trim());
                }
              }}
              disabled={!feedbackText.trim() || isAnyControlPending}
              className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded transition-colors disabled:opacity-50 w-full"
            >
              {feedbackMutation.isPending ? 'Sending...' : 'Send Feedback'}
            </button>
          </div>
        </div>
      )}

      {/* Message history */}
      {messagesIsError && (
        <div className="rounded border border-red-800/40 bg-red-950/40 px-3 py-2 text-xs text-red-300">
          Failed to load message history: {getErrorMessage(messagesError, 'Unknown error')}
        </div>
      )}

      {!messagesIsError && (
        <div>
          <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
            Message History
            <span className="text-zinc-600 font-normal ml-1">({messages?.length ?? 0})</span>
          </h3>
          {messagesLoading ? (
            <div className="rounded border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-xs text-zinc-500 animate-pulse">
              Loading message history...
            </div>
          ) : !messages || messages.length === 0 ? (
            <div className="rounded border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-xs text-zinc-500">
              No message history yet.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {messages.map((msg) => (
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
                      <span className="text-zinc-400 ml-1">
                        {JSON.stringify(msg.payload).slice(0, 200)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
