import { PanelPlaceholder } from '../../components/PanelPlaceholder';
import { StatusNotice } from '../../components/StatusNotice';
import type { RichMessage } from '../../api/client';
import { getErrorMessage } from '../../utils/errors';
import type { TaskActionPolicy, TaskMetadataFieldValue } from './state';

export interface ActionStatus {
  tone: 'success' | 'error';
  message: string;
}

interface TaskMetadataFieldProps extends TaskMetadataFieldValue {}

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

export function TaskDetailLoadingShell() {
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

export function TaskMetadataField({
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

export function TaskHeader({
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

export function TaskActionSection({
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

export function TaskMessageHistory({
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

export function TaskFeedbackComposer({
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
