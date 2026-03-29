import { useEffect, useState } from 'react';

export interface TimedStatus {
  tone: 'success' | 'error';
}

export function useAutoClearingStatus<T extends TimedStatus>(clearDelayMs = 4000) {
  const [status, setStatus] = useState<T | null>(null);

  useEffect(() => {
    if (status?.tone !== 'success') {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setStatus((current) => (current?.tone === 'success' ? null : current));
    }, clearDelayMs);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [clearDelayMs, status]);

  return [status, setStatus] as const;
}
