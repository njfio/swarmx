import type { Dispatch, SetStateAction } from 'react';
import { getErrorMessage } from '../utils/errors';

type DashboardStatus = {
  tone: 'success' | 'error';
  message: string;
};

type DashboardStatusExtras<T extends DashboardStatus> = Omit<T, keyof DashboardStatus>;

export function useDashboardMutationStatus<T extends DashboardStatus>(
  setStatus: Dispatch<SetStateAction<T | null>>,
) {
  const buildStatus = (
    tone: DashboardStatus['tone'],
    message: string,
    extras?: DashboardStatusExtras<T>,
  ) => ({
    ...extras,
    tone,
    message,
  }) as T;

  const clearStatus = () => {
    setStatus(null);
  };

  const setSuccessStatus = (message: string, extras?: DashboardStatusExtras<T>) => {
    setStatus(buildStatus('success', message, extras));
  };

  const setErrorStatus = (
    error: unknown,
    fallbackMessage: string,
    extras?: DashboardStatusExtras<T>,
  ) => {
    setStatus(buildStatus('error', getErrorMessage(error, fallbackMessage), extras));
  };

  return {
    clearStatus,
    setSuccessStatus,
    setErrorStatus,
  };
}
