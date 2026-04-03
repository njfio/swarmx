import { useEffect, useRef, useState } from 'react';
import { StatusNotice } from '../components/StatusNotice';
import { useAutoClearingStatus } from '../hooks/useAutoClearingStatus';
import { useDashboardInvalidation } from '../hooks/useDashboardInvalidation';
import { useDashboardMutationStatus } from '../hooks/useDashboardMutationStatus';
import { getErrorMessage } from '../utils/errors';
import {
  buildTaskDetailViewModel,
  useTaskDetailData,
  useTaskDetailMutations,
  useTaskReasonInputs,
} from './task-detail/state';
import {
  TaskActionSection,
  TaskDetailLoadingShell,
  TaskFeedbackComposer,
  TaskHeader,
  TaskMessageHistory,
  TaskMetadataField,
  type ActionStatus,
} from './task-detail/sections';

interface TaskDetailProps {
  taskId: string;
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

  const vetoReasonSubmitRef = useRef<(reason: string) => void>(() => undefined);
  const rejectReasonSubmitRef = useRef<(reason: string) => void>(() => undefined);

  const reasonInputs = useTaskReasonInputs(
    (reason) => vetoReasonSubmitRef.current(reason),
    (reason) => rejectReasonSubmitRef.current(reason),
  );

  const taskMutations = useTaskDetailMutations({
    taskId,
    mutationStatus,
    invalidateTask,
    onRejectSuccess: reasonInputs.resetReject,
    onFeedbackSuccess: () => {
      setFeedbackText('');
    },
  });

  useEffect(() => {
    vetoReasonSubmitRef.current = (reason) => {
      taskMutations.veto.mutate(reason);
    };
    rejectReasonSubmitRef.current = (reason) => {
      taskMutations.reject.mutate(reason);
    };
  }, [taskMutations.reject, taskMutations.veto]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setActionStatus(null);
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [setActionStatus, taskId]);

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
      <TaskHeader
        title={task.title}
        stateLabel={stateLabel}
        stateColor={stateColor}
        agent={task.agent}
        stateReason={task.state_reason}
        description={task.description}
        actionStatus={actionStatus}
      />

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
