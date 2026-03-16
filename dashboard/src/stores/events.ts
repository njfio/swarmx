import { create } from 'zustand';

export interface SseEvent {
  agent_id: string;
  to?: string;
  state: string;
  detail?: string;
  task_id: string;
  timestamp: string;
  message_id?: string;
  kind?: string;
}

interface EventStore {
  events: SseEvent[];
  connected: boolean;
  historyLoaded: boolean;
  addEvent: (event: SseEvent) => void;
  prependHistory: (events: SseEvent[]) => void;
  setConnected: (connected: boolean) => void;
  setHistoryLoaded: (loaded: boolean) => void;
  clear: () => void;
}

function eventKey(e: SseEvent): string {
  return `${e.timestamp}:${e.task_id}:${e.state}:${e.agent_id}`;
}

export const useEventStore = create<EventStore>((set) => ({
  events: [],
  connected: false,
  historyLoaded: false,
  addEvent: (event) =>
    set((s) => {
      const key = eventKey(event);
      if (s.events.some((e) => eventKey(e) === key)) return s;
      return { events: [...s.events.slice(-499), event] };
    }),
  prependHistory: (history) =>
    set((s) => {
      const existing = new Set(s.events.map(eventKey));
      const fresh = history.filter((e) => !existing.has(eventKey(e)));
      return { events: [...fresh, ...s.events].slice(-500) };
    }),
  setConnected: (connected) => set({ connected }),
  setHistoryLoaded: (loaded) => set({ historyLoaded: loaded }),
  clear: () => set({ events: [], historyLoaded: false }),
}));

let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_DELAY_MS = 30_000;

/** Fetch persisted event history from the backend. */
async function loadHistory(): Promise<void> {
  const store = useEventStore.getState();
  if (store.historyLoaded) return;
  try {
    const res = await fetch('/api/events/history?limit=200');
    if (res.ok) {
      const history: SseEvent[] = await res.json();
      store.prependHistory(history);
    }
  } catch {
    // History load is best-effort; SSE will still work.
  }
  store.setHistoryLoaded(true);
}

/** Resolve the SSE URL — bypass Vite proxy to avoid buffering issues. */
function sseUrl(): string {
  if (window.location.port === '5173') {
    return 'http://localhost:3000/api/events';
  }
  return '/api/events';
}

export async function connectSSE() {
  if (eventSource) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  // Load persisted history before opening the live stream
  await loadHistory();

  const url = sseUrl();
  console.log('[SSE] connecting to', url);

  const es = new EventSource(url);
  eventSource = es;

  es.onopen = () => {
    console.log('[SSE] connected');
    reconnectAttempts = 0; // reset backoff on successful connection
    useEventStore.getState().setConnected(true);
  };

  es.addEventListener('agent_status', (e) => {
    try {
      const data = JSON.parse(e.data) as SseEvent;
      useEventStore.getState().addEvent(data);
    } catch {
      // ignore parse errors
    }
  });

  es.onerror = () => {
    // EventSource auto-reconnects on its own for transient errors.
    // Only clean up if the connection is truly closed (readyState === CLOSED).
    if (es.readyState === EventSource.CLOSED) {
      reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, reconnectAttempts - 1), MAX_RECONNECT_DELAY_MS);
      console.log(`[SSE] connection closed, will reconnect in ${delay}ms (attempt ${reconnectAttempts})`);
      useEventStore.getState().setConnected(false);
      es.close();
      eventSource = null;
      reconnectTimer = setTimeout(connectSSE, delay);
    } else {
      // CONNECTING state — EventSource is auto-reconnecting, leave it alone
      console.log('[SSE] reconnecting...');
      useEventStore.getState().setConnected(false);
    }
  };
}

export function disconnectSSE() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  eventSource?.close();
  eventSource = null;
  useEventStore.getState().setConnected(false);
}
