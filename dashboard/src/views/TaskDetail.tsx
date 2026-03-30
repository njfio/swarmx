import { useEffect, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import type { RichMessage, Task } from '../api/client';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { useAutoClearingStatus } from '../hooks/useAutoClearingStatus';
import { dashboardPollIntervals, dashboardQueryKeys } from '../hooks/dashboardQueryConfig';
import { useDashboardInvalidation } from '../hooks/useDashboardInvalidation';
import { useDashboardMutationStatus } from '../hooks/useDashboardMutationStatus';
import { useTaskMessages } from '../hooks/useTaskMessages';
import { getErrorMessage } from '../utils/errors';
import { parseTaskState } from '../utils/taskState';

interface TaskDetailProps {
  taskId: string;
}

interface ActionStatus {
  tone: 'success' | 'error';
  message: string;
}

interface TaskActionMutationStatus {
  clearStatus: () => void;
  setSuccessStatus: (message: string) => void;
  setErrorStatus: (error: unknown, fallbackMessage: string) => void;
}

interface TaskActionMutationOptions<TVariables> {
  taskId: string;
  mutationFn: (variables: TVariables) => Promise<unknown>;
  successMessage: string;
  errorMessage: string;
  mutationStatus: TaskActionMutationStatus;
  invalidateTask: (taskId: string) => Promise<unknown>;
  onSuccess?: () => void;
}

interface TaskDetailMutationsOptions {
  taskId: string;
  mutationStatus: TaskActionMutationStatus;
  invalidateTask: (taskId: string) => Promise<unknown>;
  onRejectSuccess: () => void;
  onFeedbackSuccess: () => void;
}

interface TaskActionPolicy {
  isTerminal: boolean;
  canPause: boolean;
  canResume: boolean;
  canLiftVeto: boolean;
  canApprove: boolean;
  canReject: boolean;
  canVeto: boolean;
  canCancel: boolean;
  canSendFeedback: boolean;
}

interface InlineReasonActionProps {
  value: string;
  placeholder: string;
  disabled: boolean;
  accentClassName: string;
  confirmClassName: string;
  onChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

interface TaskMetadataFieldProps {
  label: string;
  value: string;
  valueClassName?: string;
}

interface TaskDetailViewModel {
  stateLabel: string;
  stateColor: string;
  actionPolicy: TaskActionPolicy;
  metadataFields: TaskMetadataFieldProps[];
  isTaskActionPending: boolean;
  isAnyControlPending: boolean;
}

interface TaskDetailMutations {
  veto: ReturnType<typeof useTaskActionMutation<string>>;
  approve: ReturnType<typeof useTaskActionMutation<void>>;
  reject: ReturnType<typeof useTaskActionMutation<string>>;
  pause: ReturnType<typeof useTaskActionMutation<void>>;
  liftVeto: ReturnType<typeof useTaskActionMutation<void>>;
  resume: ReturnType<typeof useTaskActionMutation<void>>;
  cancel: ReturnType<typeof useTaskActionMutation<void>>;
  feedback: ReturnType<typeof useTaskActionMutation<string>>;
}

interface TaskDetailData {
  task: Task | undefined;
  taskLoading: boolean;
  taskIsError: boolean;
  taskError: unknown;
  messages: RichMessage[] | undefined;
  messagesLoading: boolean;
  messagesIsError: boolean;
  messagesError: unknown;
}

interface TaskReasonInputs {
  vetoReason: string;
  showVetoInput: boolean;
  rejectReason: string;
  showRejectInput: boolean;
  setVetoReason: (value: string) => void;
  setShowVetoInput: (value: boolean) => void;
  setRejectReason: (value: string) => void;
  setShowRejectInput: (value: boolean) => void;
  submitVeto: () => void;
  cancelVeto: () => void;
  submitReject: () => void;
  cancelReject: () => void;
  resetReject: () => void;
}

interface TaskHeaderProps {
  title: string;
  stateLabel: string;
  stateColor: string;
  agent?: string | null;
  stateReason?: string;
  description?: string | null;
  actionStatus?: ActionStatus | null;
}

interface TaskActionSectionProps {
  actionPolicy: TaskActionPolicy;
  isAnyControlPending: boolean;
  showVetoInput: boolean;
  vetoReason: string;
  showRejectInput: boolean;
  rejectReason: string;
  approvePending: boolean;
  pausePending: boolean;
  liftVetoPending: boolean;
  resumePending: boolean;
  cancelPending: boolean;
  onApprove: () => void;
  onShowReject: () => void;
  onPause: () => void;
  onLiftVeto: () => void;
  onResume: () => void;
  onShowVeto: () => void;
  onCancelTask: () => void;
  onVetoReasonChange: (value: string) => void;
  onSubmitVeto: () => void;
  onCancelVeto: () => void;
  onRejectReasonChange: (value: string) => void;
  onSubmitReject: () => void;
  onCancelReject: () => void;
}

interface TaskMessageHistoryProps {
  messages?: RichMessage[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
}

interface TaskFeedbackComposerProps {
  canSendFeedback: boolean;
  feedbackText: string;
  isDisabled: boolean;
  isSubmitting: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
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

function TaskMetadataField({
  label,
  value,
  valueClassName,
}: TaskMetadataFieldProps) {
  return (
    <div className="bg-zinc-800/50 rounded p-2">
      <span className="text-zinc-500">{label}</span>
      <div className={`mt-0.5 text-zinc-300 ${valueClassName ?? ''}`.trim()}>{value}</div>
    </div>
  );
}

function TaskHeader({
  title,
  stateLabel,
  stateColor,
  agent,
  stateReason,
  description,
  actionStatus,
}: TaskHeaderProps) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-zinc-100">{title}</h2>
      <div className="flex items-center gap-2 mt-2">
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-1 rounded ${stateColor} text-white`}>
          {stateLabel}
        </span>
        {agent && (
          <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-emerald-400 font-mono">
            @{agent}
          </span>
        )}
      </div>
      {stateReason && (
        <div className="mt-2 p-2 rounded bg-red-950/50 border border-red-800/30">
          <span className="text-xs font-medium text-red-300">Reason: </span>
          <span className="text-xs text-red-400">{stateReason}</span>
        </div>
      )}
      {description && (
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">{description}</p>
      )}
      {actionStatus && (
        <StatusNotice
          tone={actionStatus.tone}
          message={actionStatus.message}
          className="mt-3"
        />
      )}
    </div>
  );
}

function TaskActionSection({
  actionPolicy,
  isAnyControlPending,
  showVetoInput,
  vetoReason,
  showRejectInput,
  rejectReason,
  approvePending,
  pausePending,
  liftVetoPending,
  resumePending,
  cancelPending,
  onApprove,
  onShowReject,
  onPause,
  onLiftVeto,
  onResume,
  onShowVeto,
  onCancelTask,
  onVetoReasonChange,
  onSubmitVeto,
  onCancelVeto,
  onRejectReasonChange,
  onSubmitReject,
  onCancelReject,
}: TaskActionSectionProps) {
  if (actionPolicy.isTerminal) {
    return null;
  }

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Actions</h3>
      <div className="flex flex-wrap gap-2">
        {actionPolicy.canApprove && (
          <button
            onClick={onApprove}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded transition-colors disabled:opacity-50"
          >
            {approvePending ? 'Approving...' : 'Approve'}
          </button>
        )}
        {actionPolicy.canReject && !showRejectInput && (
          <button
            onClick={onShowReject}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-rose-700 hover:bg-rose-600 text-white rounded transition-colors"
          >
            Reject
          </button>
        )}
        {actionPolicy.canPause && (
          <button
            onClick={onPause}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded transition-colors disabled:opacity-50"
          >
            {pausePending ? 'Pausing...' : 'Pause'}
          </button>
        )}
        {actionPolicy.canLiftVeto && (
          <button
            onClick={onLiftVeto}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded transition-colors disabled:opacity-50"
          >
            {liftVetoPending ? 'Lifting...' : 'Lift Veto'}
          </button>
        )}
        {actionPolicy.canResume && (
          <button
            onClick={onResume}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded transition-colors disabled:opacity-50"
          >
            {resumePending ? 'Resuming...' : 'Resume'}
          </button>
        )}
        {actionPolicy.canVeto && !showVetoInput && (
          <button
            onClick={onShowVeto}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-red-700 hover:bg-red-600 text-white rounded transition-colors"
          >
            Veto
          </button>
        )}
        {actionPolicy.canCancel && (
          <button
            onClick={onCancelTask}
            disabled={isAnyControlPending}
            className="px-3 py-1.5 text-xs font-medium bg-zinc-700 hover:bg-zinc-600 text-zinc-300 rounded transition-colors disabled:opacity-50"
          >
            {cancelPending ? 'Cancelling...' : 'Cancel'}
          </button>
        )}
      </div>

      {showVetoInput && (
        <InlineReasonAction
          value={vetoReason}
          placeholder="Reason for veto..."
          disabled={isAnyControlPending}
          accentClassName="focus:border-red-500"
          confirmClassName="bg-red-700 hover:bg-red-600"
          onChange={onVetoReasonChange}
          onConfirm={onSubmitVeto}
          onCancel={onCancelVeto}
        />
      )}

      {showRejectInput && (
        <InlineReasonAction
          value={rejectReason}
          placeholder="Reason for rejection..."
          disabled={isAnyControlPending}
          accentClassName="focus:border-rose-500"
          confirmClassName="bg-rose-700 hover:bg-rose-600"
          onChange={onRejectReasonChange}
          onConfirm={onSubmitReject}
          onCancel={onCancelReject}
        />
      )}
    </div>
  );
}

function InlineReasonAction({
  value,
  placeholder,
  disabled,
  accentClassName,
  confirmClassName,
  onChange,
  onConfirm,
  onCancel,
}: InlineReasonActionProps) {
  const canConfirm = value.trim().length > 0 && !disabled;

  return (
    <div className="flex gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={`flex-1 px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none ${accentClassName}`}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Enter' && value.trim()) {
            onConfirm();
          }
          if (e.key === 'Escape') {
            onCancel();
          }
        }}
      />
      <button
        onClick={onConfirm}
        disabled={!canConfirm}
        className={`px-3 py-1.5 text-xs font-medium text-white rounded transition-colors disabled:opacity-50 ${confirmClassName}`}
      >
        Confirm
      </button>
      <button
        onClick={onCancel}
        disabled={disabled}
        className="px-2 py-1.5 text-xs text-zinc-500 hover:text-zinc-300"
      >
        Cancel
      </button>
    </div>
  );
}

function TaskMessageHistory({
  messages,
  isLoading,
  isError,
  error,
}: TaskMessageHistoryProps) {
  if (isError) {
    return (
      <StatusNotice
        tone="error"
        message={`Failed to load message history: ${getErrorMessage(error, 'Unknown error')}`}
      />
    );
  }

  return (
    <div>
      <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
        Message History
        <span className="text-zinc-600 font-normal ml-1">({messages?.length ?? 0})</span>
      </h3>
      {isLoading ? (
        <PanelPlaceholder
          message="Loading message history..."
          size="xs"
          animated
          className="rounded border border-zinc-800 bg-zinc-900/40 px-3 py-2"
        />
      ) : !messages || messages.length === 0 ? (
        <PanelPlaceholder
          message="No message history yet."
          size="xs"
          className="rounded border border-zinc-800 bg-zinc-900/40 px-3 py-2"
        />
      ) : (
        <div className="space-y-1.5 max-h-96 overflow-y-auto">
          {messages.map((message) => (
            <div key={message.id} className="p-2 bg-zinc-800/60 rounded text-xs border border-zinc-800">
              <div className="flex justify-between text-zinc-500">
                <span className="font-mono">
                  @{message.from_agent} → @{message.to_agent}
                </span>
                <span>{new Date(message.timestamp).toLocaleTimeString()}</span>
              </div>
              <div className="text-zinc-300 mt-1">
                <span className="text-zinc-500">{message.kind}</span>
                {message.payload && (
                  <span className="text-zinc-400 ml-1">
                    {JSON.stringify(message.payload).slice(0, 200)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TaskFeedbackComposer({
  canSendFeedback,
  feedbackText,
  isDisabled,
  isSubmitting,
  onChange,
  onSubmit,
}: TaskFeedbackComposerProps) {
  if (!canSendFeedback) {
    return null;
  }

  const canSubmit = feedbackText.trim().length > 0 && !isDisabled;

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Send Feedback</h3>
      <div className="space-y-2">
        <textarea
          value={feedbackText}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Send a message to the agent working on this task..."
          rows={3}
          disabled={isDisabled}
          className="w-full px-3 py-2 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 resize-y"
        />
        <button
          onClick={onSubmit}
          disabled={!canSubmit}
          className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-600 text-white rounded transition-colors disabled:opacity-50 w-full"
        >
          {isSubmitting ? 'Sending...' : 'Send Feedback'}
        </button>
      </div>
    </div>
  );
}

function useTaskActionMutation<TVariables>({
  taskId,
  mutationFn,
  successMessage,
  errorMessage,
  mutationStatus,
  invalidateTask,
  onSuccess,
}: TaskActionMutationOptions<TVariables>) {
  return useMutation({
    mutationFn,
    onMutate: mutationStatus.clearStatus,
    onSuccess: () => {
      onSuccess?.();
      mutationStatus.setSuccessStatus(successMessage);
      void invalidateTask(taskId);
    },
    onError: (error) => mutationStatus.setErrorStatus(error, errorMessage),
  });
}

function useTaskDetailMutations({
  taskId,
  mutationStatus,
  invalidateTask,
  onRejectSuccess,
  onFeedbackSuccess,
}: TaskDetailMutationsOptions): TaskDetailMutations {
  const veto = useTaskActionMutation({
    taskId,
    mutationFn: (reason: string) => api.vetoTask(taskId, reason),
    successMessage: 'Task vetoed successfully',
    errorMessage: 'Failed to veto task',
    mutationStatus,
    invalidateTask,
  });

  const approve = useTaskActionMutation<void>({
    taskId,
    mutationFn: () => api.approveTask(taskId),
    successMessage: 'Task approved successfully',
    errorMessage: 'Failed to approve task',
    mutationStatus,
    invalidateTask,
  });

  const reject = useTaskActionMutation({
    taskId,
    mutationFn: (reason: string) => api.rejectTaskReview(taskId, reason),
    successMessage: 'Review rejected successfully',
    errorMessage: 'Failed to reject review',
    mutationStatus,
    invalidateTask,
    onSuccess: onRejectSuccess,
  });

  const pause = useTaskActionMutation<void>({
    taskId,
    mutationFn: () => api.pauseTask(taskId),
    successMessage: 'Task paused successfully',
    errorMessage: 'Failed to pause task',
    mutationStatus,
    invalidateTask,
  });

  const liftVeto = useTaskActionMutation<void>({
    taskId,
    mutationFn: () => api.liftVeto(taskId),
    successMessage: 'Veto lifted successfully',
    errorMessage: 'Failed to lift veto',
    mutationStatus,
    invalidateTask,
  });

  const resume = useTaskActionMutation<void>({
    taskId,
    mutationFn: () => api.resumeTask(taskId),
    successMessage: 'Task resumed successfully',
    errorMessage: 'Failed to resume task',
    mutationStatus,
    invalidateTask,
  });

  const cancel = useTaskActionMutation<void>({
    taskId,
    mutationFn: () => api.cancelTask(taskId),
    successMessage: 'Task cancelled successfully',
    errorMessage: 'Failed to cancel task',
    mutationStatus,
    invalidateTask,
  });

  const feedback = useTaskActionMutation({
    taskId,
    mutationFn: (message: string) => api.sendFeedback(taskId, message),
    successMessage: 'Feedback sent successfully',
    errorMessage: 'Failed to send feedback',
    mutationStatus,
    invalidateTask,
    onSuccess: onFeedbackSuccess,
  });

  return { veto, approve, reject, pause, liftVeto, resume, cancel, feedback };
}

function useTaskReasonInputs(
  onSubmitVetoReason: (reason: string) => void,
  onSubmitRejectReason: (reason: string) => void,
): TaskReasonInputs {
  const [vetoReason, setVetoReason] = useState('');
  const [showVetoInput, setShowVetoInput] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);

  const submitVeto = () => {
    const trimmed = vetoReason.trim();
    if (!trimmed) return;
    onSubmitVetoReason(trimmed);
    setShowVetoInput(false);
    setVetoReason('');
  };

  const cancelVeto = () => {
    setShowVetoInput(false);
    setVetoReason('');
  };

  const submitReject = () => {
    const trimmed = rejectReason.trim();
    if (!trimmed) return;
    onSubmitRejectReason(trimmed);
  };

  const cancelReject = () => {
    setShowRejectInput(false);
    setRejectReason('');
  };

  const resetReject = () => {
    setShowRejectInput(false);
    setRejectReason('');
  };

  return {
    vetoReason,
    showVetoInput,
    rejectReason,
    showRejectInput,
    setVetoReason,
    setShowVetoInput,
    setRejectReason,
    setShowRejectInput,
    submitVeto,
    cancelVeto,
    submitReject,
    cancelReject,
    resetReject,
  };
}

function useTaskDetailData(taskId: string): TaskDetailData {
  const {
    data: task,
    isLoading: taskLoading,
    isError: taskIsError,
    error: taskError,
  } = useQuery({
    queryKey: dashboardQueryKeys.task(taskId),
    queryFn: () => api.getTask(taskId),
    refetchInterval: dashboardPollIntervals.default,
  });

  const {
    data: messages,
    isLoading: messagesLoading,
    isError: messagesIsError,
    error: messagesError,
  } = useTaskMessages(taskId);

  return {
    task,
    taskLoading,
    taskIsError,
    taskError,
    messages,
    messagesLoading,
    messagesIsError,
    messagesError,
  };
}

function getTaskActionPolicy(stateLabel: string, stateLower: string): TaskActionPolicy {
  const isTerminal = ['closed', 'cancelled'].includes(stateLower);
  const isPaused = stateLower === 'blocked';
  const isBudgetExhausted = stateLower === 'budget_exhausted';
  const isHeld = stateLower === 'arbiter_hold' || stateLabel === 'ArbiterHold';
  const isActive =
    ['in_progress', 'assigned', 'inprogress'].includes(stateLower) ||
    stateLower.startsWith('amending');
  const isInReview = stateLower === 'in_review' || stateLabel === 'InReview';

  return {
    isTerminal,
    canPause: isActive,
    canResume: isPaused || isBudgetExhausted,
    canLiftVeto: isHeld,
    canApprove: isInReview,
    canReject: isInReview,
    canVeto: isActive || isInReview,
    canCancel: !isTerminal,
    canSendFeedback: !isTerminal,
  };
}

function formatTaskTimestamp(value: string) {
  return new Date(value).toLocaleString();
}

function buildTaskDetailViewModel(task: Task, mutationPending: {
  veto: boolean;
  approve: boolean;
  reject: boolean;
  pause: boolean;
  liftVeto: boolean;
  resume: boolean;
  cancel: boolean;
  feedback: boolean;
}): TaskDetailViewModel {
  const parsedState = parseTaskState(task.state);
  const stateLabel = parsedState.raw;
  const stateLower = parsedState.normalized;
  const isTaskActionPending =
    mutationPending.veto ||
    mutationPending.approve ||
    mutationPending.reject ||
    mutationPending.pause ||
    mutationPending.liftVeto ||
    mutationPending.resume ||
    mutationPending.cancel;

  return {
    stateLabel,
    stateColor: STATE_COLORS[stateLabel] ?? STATE_COLORS[stateLower] ?? 'bg-zinc-500',
    actionPolicy: getTaskActionPolicy(stateLabel, stateLower),
    metadataFields: [
      { label: 'ID', value: task.id, valueClassName: 'font-mono break-all' },
      { label: 'Tokens', value: task.tokens_used.toLocaleString() },
      { label: 'Created', value: formatTaskTimestamp(task.created_at) },
      { label: 'Updated', value: formatTaskTimestamp(task.updated_at) },
    ],
    isTaskActionPending,
    isAnyControlPending: isTaskActionPending || mutationPending.feedback,
  };
}

export function TaskDetail({ taskId }: TaskDetailProps) {
  const { invalidateTask } = useDashboardInvalidation();
  const [actionStatus, setActionStatus] = useAutoClearingStatus<ActionStatus>();
  const mutationStatus = useDashboardMutationStatus(setActionStatus);
  const [feedbackText, setFeedbackText] = useState('');
  const {
    task,
    taskLoading,
    taskIsError,
    taskError,
    messages,
    messagesLoading,
    messagesIsError,
    messagesError,
  } = useTaskDetailData(taskId);
  const taskMutations = useTaskDetailMutations({
    taskId,
    mutationStatus,
    invalidateTask,
    onRejectSuccess: () => reasonInputs.resetReject(),
    onFeedbackSuccess: () => {
      setFeedbackText('');
    },
  });
  const reasonInputs = useTaskReasonInputs(
    (reason) => taskMutations.veto.mutate(reason),
    (reason) => taskMutations.reject.mutate(reason),
  );

  useEffect(() => {
    setActionStatus(null);
  }, [taskId]);

  if (taskLoading) {
    return <TaskDetailLoadingShell />;
  }

  if (taskIsError) {
    return (
      <div className="p-4">
        <StatusNotice
          tone="error"
          size="sm"
          message={`Failed to load task: ${getErrorMessage(taskError, 'Unknown error')}`}
        />
      </div>
    );
  }

  if (!task) {
    return <div className="p-4 text-zinc-400">Task not found.</div>;
  }

  const {
    stateLabel,
    stateColor,
    actionPolicy,
    metadataFields,
    isAnyControlPending,
  } = buildTaskDetailViewModel(task, {
    veto: taskMutations.veto.isPending,
    approve: taskMutations.approve.isPending,
    reject: taskMutations.reject.isPending,
    pause: taskMutations.pause.isPending,
    liftVeto: taskMutations.liftVeto.isPending,
    resume: taskMutations.resume.isPending,
    cancel: taskMutations.cancel.isPending,
    feedback: taskMutations.feedback.isPending,
  });

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      {/* Title + State */}
      <TaskHeader
        title={task.title}
        stateLabel={stateLabel}
        stateColor={stateColor}
        agent={task.agent}
        stateReason={task.state_reason}
        description={task.description}
        actionStatus={actionStatus}
      />

      {/* Metadata grid */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        {metadataFields.map((field) => (
          <TaskMetadataField
            key={field.label}
            label={field.label}
            value={field.value}
            valueClassName={field.valueClassName}
          />
        ))}
      </div>

      <TaskActionSection
        actionPolicy={actionPolicy}
        isAnyControlPending={isAnyControlPending}
        showVetoInput={reasonInputs.showVetoInput}
        vetoReason={reasonInputs.vetoReason}
        showRejectInput={reasonInputs.showRejectInput}
        rejectReason={reasonInputs.rejectReason}
        approvePending={taskMutations.approve.isPending}
        pausePending={taskMutations.pause.isPending}
        liftVetoPending={taskMutations.liftVeto.isPending}
        resumePending={taskMutations.resume.isPending}
        cancelPending={taskMutations.cancel.isPending}
        onApprove={() => taskMutations.approve.mutate()}
        onShowReject={() => reasonInputs.setShowRejectInput(true)}
        onPause={() => taskMutations.pause.mutate()}
        onLiftVeto={() => taskMutations.liftVeto.mutate()}
        onResume={() => taskMutations.resume.mutate()}
        onShowVeto={() => reasonInputs.setShowVetoInput(true)}
        onCancelTask={() => {
          if (confirm('Cancel this task? This cannot be undone.')) {
            taskMutations.cancel.mutate();
          }
        }}
        onVetoReasonChange={reasonInputs.setVetoReason}
        onSubmitVeto={reasonInputs.submitVeto}
        onCancelVeto={reasonInputs.cancelVeto}
        onRejectReasonChange={reasonInputs.setRejectReason}
        onSubmitReject={reasonInputs.submitReject}
        onCancelReject={reasonInputs.cancelReject}
      />

      <TaskFeedbackComposer
        canSendFeedback={actionPolicy.canSendFeedback}
        feedbackText={feedbackText}
        isDisabled={isAnyControlPending}
        isSubmitting={taskMutations.feedback.isPending}
        onChange={setFeedbackText}
        onSubmit={() => {
          if (feedbackText.trim()) {
            taskMutations.feedback.mutate(feedbackText.trim());
          }
        }}
      />

      <TaskMessageHistory
        messages={messages}
        isLoading={messagesLoading}
        isError={messagesIsError}
        error={messagesError}
      />
    </div>
  );
}
