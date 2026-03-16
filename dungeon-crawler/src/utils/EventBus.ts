// Event bus for decoupled communication between game systems

type EventCallback<T = unknown> = (data: T) => void;

interface EventSubscription {
  event: string;
  callback: EventCallback;
  once: boolean;
}

export class EventBus {
  private static instance: EventBus;
  private listeners: Map<string, EventSubscription[]> = new Map();
  private eventHistory: Array<{ event: string; data: unknown; timestamp: number }> = [];
  private maxHistorySize: number = 100;
  private enabled: boolean = true;

  private constructor() {}

  /**
   * Get the singleton instance
   */
  static getInstance(): EventBus {
    if (!EventBus.instance) {
      EventBus.instance = new EventBus();
    }
    return EventBus.instance;
  }

  /**
   * Subscribe to an event
   */
  on<T = unknown>(event: string, callback: EventCallback<T>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }

    const subscription: EventSubscription = {
      event,
      callback: callback as EventCallback,
      once: false,
    };

    this.listeners.get(event)!.push(subscription);

    // Return unsubscribe function
    return () => this.off(event, callback);
  }

  /**
   * Subscribe to an event (one-time only)
   */
  once<T = unknown>(event: string, callback: EventCallback<T>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }

    const subscription: EventSubscription = {
      event,
      callback: callback as EventCallback,
      once: true,
    };

    this.listeners.get(event)!.push(subscription);

    // Return unsubscribe function
    return () => this.off(event, callback);
  }

  /**
   * Unsubscribe from an event
   */
  off<T = unknown>(event: string, callback: EventCallback<T>): void {
    const subscriptions = this.listeners.get(event);
    if (!subscriptions) return;

    const index = subscriptions.findIndex(
      (sub) => sub.callback === callback
    );

    if (index !== -1) {
      subscriptions.splice(index, 1);
    }

    // Clean up empty listener arrays
    if (subscriptions.length === 0) {
      this.listeners.delete(event);
    }
  }

  /**
   * Emit an event
   */
  emit<T = unknown>(event: string, data?: T): void {
    if (!this.enabled) return;

    const subscriptions = this.listeners.get(event);
    if (!subscriptions) return;

    // Record event in history
    this.recordEvent(event, data);

    // Create a copy to avoid issues if listeners modify the array
    const subscriptionsCopy = [...subscriptions];

    for (const subscription of subscriptionsCopy) {
      try {
        subscription.callback(data);
      } catch (error) {
        console.error(`Error in event listener for "${event}":`, error);
      }

      // Remove one-time listeners after execution
      if (subscription.once) {
        this.off(event, subscription.callback);
      }
    }
  }

  /**
   * Check if an event has any listeners
   */
  hasListeners(event: string): boolean {
    const subscriptions = this.listeners.get(event);
    return subscriptions !== undefined && subscriptions.length > 0;
  }

  /**
   * Get the number of listeners for an event
   */
  listenerCount(event: string): number {
    const subscriptions = this.listeners.get(event);
    return subscriptions ? subscriptions.length : 0;
  }

  /**
   * Get all registered event names
   */
  getEventNames(): string[] {
    return Array.from(this.listeners.keys());
  }

  /**
   * Remove all listeners for a specific event
   */
  removeAllListeners(event?: string): void {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }

  /**
   * Enable or disable the event bus
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  /**
   * Check if the event bus is enabled
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Record an event in history
   */
  private recordEvent(event: string, data: unknown): void {
    this.eventHistory.push({
      event,
      data,
      timestamp: Date.now(),
    });

    // Trim history if it exceeds max size
    if (this.eventHistory.length > this.maxHistorySize) {
      this.eventHistory.shift();
    }
  }

  /**
   * Get event history
   */
  getHistory(): Array<{ event: string; data: unknown; timestamp: number }> {
    return [...this.eventHistory];
  }

  /**
   * Clear event history
   */
  clearHistory(): void {
    this.eventHistory = [];
  }

  /**
   * Set maximum history size
   */
  setMaxHistorySize(size: number): void {
    this.maxHistorySize = size;
    while (this.eventHistory.length > this.maxHistorySize) {
      this.eventHistory.shift();
    }
  }

  /**
   * Wait for an event to occur
   */
  waitFor<T = unknown>(event: string, timeout?: number): Promise<T> {
    return new Promise((resolve, reject) => {
      let timeoutId: number | undefined;

      const unsubscribe = this.once<T>(event, (data) => {
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }
        resolve(data);
      });

      if (timeout !== undefined) {
        timeoutId = window.setTimeout(() => {
          unsubscribe();
          reject(new Error(`Timeout waiting for event "${event}"`));
        }, timeout);
      }
    });
  }

  /**
   * Create a scoped event emitter with a prefix
   */
  scope(prefix: string): ScopedEventEmitter {
    return new ScopedEventEmitter(this, prefix);
  }
}

/**
 * Scoped event emitter with a prefix
 */
export class ScopedEventEmitter {
  constructor(
    private bus: EventBus,
    private prefix: string
  ) {}

  private getEventName(event: string): string {
    return `${this.prefix}:${event}`;
  }

  on<T = unknown>(event: string, callback: EventCallback<T>): () => void {
    return this.bus.on(this.getEventName(event), callback);
  }

  once<T = unknown>(event: string, callback: EventCallback<T>): () => void {
    return this.bus.once(this.getEventName(event), callback);
  }

  off<T = unknown>(event: string, callback: EventCallback<T>): void {
    this.bus.off(this.getEventName(event), callback);
  }

  emit<T = unknown>(event: string, data?: T): void {
    this.bus.emit(this.getEventName(event), data);
  }

  hasListeners(event: string): boolean {
    return this.bus.hasListeners(this.getEventName(event));
  }

  removeAllListeners(event?: string): void {
    if (event) {
      this.bus.removeAllListeners(this.getEventName(event));
    } else {
      // Remove all events with this prefix
      const eventNames = this.bus.getEventNames();
      for (const eventName of eventNames) {
        if (eventName.startsWith(`${this.prefix}:`)) {
          this.bus.removeAllListeners(eventName);
        }
      }
    }
  }
}

// Export singleton instance for convenience
export const eventBus = EventBus.getInstance();
