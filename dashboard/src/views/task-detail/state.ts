import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { RichMessage, Task } from '../../api/client';
import { dashboardPollIntervals, dashboardQueryKeys } from '../../hooks/dashboardQueryConfig';
import { useTaskMessages } from '../../hooks/useTaskMessages';
import { parseTaskState } from '../../utils/taskState';

export interface TaskActionMutationStatus {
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

export interface TaskActionPolicy {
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

export interface TaskMetadataFieldValue {
  label: string;
  value: string;
  valueClassName?: string;
}

export interface TaskDetailViewModel {
  stateLabel: string;
  stateColor: string;
  actionPolicy: TaskActionPolicy;
  metadataFields: TaskMetadataFieldValue[];
  isTaskActionPending: boolean;
  isAnyControlPending: boolean;
}

export interface TaskDetailMutations {
  veto: ReturnType<typeof useTaskActionMutation<string>>;
  approve: ReturnType<typeof useTaskActionMutation<void>>;
  reject: ReturnType<typeof useTaskActionMutation<string>>;
  pause: ReturnType<typeof useTaskActionMutation<void>>;
  liftVeto: ReturnType<typeof useTaskActionMutation<void>>;
  resume: ReturnType<typeof useTaskActionMutation<void>>;
  cancel: ReturnType<typeof useTaskActionMutation<void>>;
  feedback: ReturnType<typeof useTaskActionMutation<string>>;
}

export interface TaskDetailData {
  task: Task | undefined;
  taskLoading: boolean;
  taskIsError: boolean;
  taskError: unknown;
  messages: RichMessage[] | undefined;
  messagesLoading: boolean;
  messagesIsError: boolean;
  messagesError: unknown;
}

export interface TaskReasonInputs {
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

const STATE_COLORS: Record<string, string> = {
  created: 'bg-zinc-500',
  assigned: 'bg-blue-500',
  in_progress: 'bg-amber-500',
  in_review: 'bg-purple-500',
  approved: 'bg-emerald-500',
  merged: 'bg-green-500',
  verified: 'bg-green-400',
  closed: 'bg-zinc-600',
  cancelled: 'bg-red-500',
  blocked: 'bg-orange-500',
  amending: 'bg-yellow-500',
  arbiter_hold: 'bg-red-600',
  reverting: 'bg-orange-600',
  Created: 'bg-zinc-500',
  Assigned: 'bg-blue-500',
  InProgress: 'bg-amber-500',
  InReview: 'bg-purple-500',
  Approved: 'bg-emerald-500',
  Merged: 'bg-green-500',
  Verified: 'bg-green-400',
  Closed: 'bg-zinc-600',
  Cancelled: 'bg-red-500',
  Blocked: 'bg-orange-500',
  Amending: 'bg-yellow-500',
  ArbiterHold: 'bg-red-600',
};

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

export function useTaskDetailMutations({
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

export function useTaskReasonInputs(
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

export function useTaskDetailData(taskId: string): TaskDetailData {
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

export function buildTaskDetailViewModel(
  task: Task,
  mutationPending: {
    veto: boolean;
    approve: boolean;
    reject: boolean;
    pause: boolean;
    liftVeto: boolean;
    resume: boolean;
    cancel: boolean;
    feedback: boolean;
  },
): TaskDetailViewModel {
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
