import { create } from 'zustand';

export interface SseEvent {
  agent_id: string;
  state: string;
  task_id: string;
  timestamp: string;
}

interface EventStore {
  events: SseEvent[];
  connected: boolean;
  addEvent: (event: SseEvent) => void;
  setConnected: (connected: boolean) => void;
  clear: () => void;
}

export const useEventStore = create<EventStore>((set) => ({
  events: [],
  connected: false,
  addEvent: (event) =>
    set((s) => ({ events: [...s.events.slice(-499), event] })),
  setConnected: (connected) => set({ connected }),
  clear: () => set({ events: [] }),
}));

let eventSource: EventSource | null = null;

export function connectSSE() {
  if (eventSource) return;

  const store = useEventStore.getState();
  eventSource = new EventSource('/api/events');

  eventSource.onopen = () => {
    store.setConnected(true);
  };

  eventSource.addEventListener('agent_status', (e) => {
    try {
      const data = JSON.parse(e.data) as SseEvent;
      store.addEvent(data);
    } catch {
      // ignore parse errors
    }
  });

  eventSource.onerror = () => {
    store.setConnected(false);
    eventSource?.close();
    eventSource = null;
    // Reconnect with backoff
    setTimeout(connectSSE, 3000);
  };
}

export function disconnectSSE() {
  eventSource?.close();
  eventSource = null;
  useEventStore.getState().setConnected(false);
}
