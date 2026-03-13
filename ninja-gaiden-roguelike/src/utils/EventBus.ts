/**
 * EventBus - Centralized event system with batching and performance optimizations
 * 
 * Features:
 * - Event batching to reduce overhead
 * - Event pooling to reduce GC pressure
 * - Debug logging and performance tracking
 * - Type-safe event registration
 * 
 * @module utils/EventBus
 */

type EventHandler = (...args: any[]) => void;

interface QueuedEvent {
  event: string;
  data: any;
  timestamp: number;
}

interface EventMetrics {
  totalEmitted: number;
  totalHandlers: number;
  batchesProcessed: number;
  avgBatchSize: number;
  eventCounts: Map<string, number>;
}

/**
 * Optimized event bus with batching support
 */
class EventBusImpl {
  private handlers: Map<string, Set<EventHandler>> = new Map();
  private eventQueue: QueuedEvent[] = [];
  private batchMode: boolean = false;
  private batchSize: number = 50;
  private batchInterval: number = 16; // ~60fps
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  
  // Performance tracking
  private metrics: EventMetrics = {
    totalEmitted: 0,
    totalHandlers: 0,
    batchesProcessed: 0,
    avgBatchSize: 0,
    eventCounts: new Map(),
  };
  
  // Event pool for reuse
  private eventPool: QueuedEvent[] = [];
  private maxPoolSize: number = 100;
  
  // Debug mode
  private debug: boolean = false;
  private debugEvents: Set<string> = new Set();
  
  constructor() {
    this.setupBatchProcessing();
  }
  
  /**
   * Setup batch processing timer
   */
  private setupBatchProcessing(): void {
    if (this.batchMode) {
      this.batchTimer = setInterval(() => {
        this.processBatch();
      }, this.batchInterval);
    }
  }
  
  /**
   * Enable/disable batch mode
   */
  setBatchMode(enabled: boolean, interval?: number): void {
    if (this.batchMode === enabled) return;
    
    this.batchMode = enabled;
    
    if (enabled) {
      this.batchInterval = interval || 16;
      this.batchTimer = setInterval(() => {
        this.processBatch();
      }, this.batchInterval);
    } else {
      if (this.batchTimer) {
        clearInterval(this.batchTimer);
        this.batchTimer = null;
      }
      // Process any remaining queued events
      this.processBatch();
    }
  }
  
  /**
   * Set batch size
   */
  setBatchSize(size: number): void {
    this.batchSize = Math.max(1, size);
  }
  
  /**
   * Subscribe to an event
   */
  on(event: string, handler: EventHandler): void {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, new Set());
    }
    this.handlers.get(event)!.add(handler);
  }
  
  /**
   * Subscribe to an event once
   */
  once(event: string, handler: EventHandler): void {
    const wrappedHandler: EventHandler = (...args) => {
      this.off(event, wrappedHandler);
      handler(...args);
    };
    this.on(event, wrappedHandler);
  }
  
  /**
   * Unsubscribe from an event
   */
  off(event: string, handler?: EventHandler): void {
    if (!handler) {
      // Remove all handlers for event
      this.handlers.delete(event);
    } else {
      const handlers = this.handlers.get(event);
      if (handlers) {
        handlers.delete(handler);
        if (handlers.size === 0) {
          this.handlers.delete(event);
        }
      }
    }
  }
  
  /**
   * Emit an event immediately
   */
  emit(event: string, ...args: any[]): void {
    if (this.batchMode) {
      // Queue event for batch processing
      this.queueEvent(event, args);
    } else {
      // Process immediately
      this.dispatchEvent(event, args);
    }
  }
  
  /**
   * Queue event for batch processing
   */
  private queueEvent(event: string, data: any): void {
    // Get or create event from pool
    let queuedEvent = this.eventPool.pop();
    if (!queuedEvent) {
      queuedEvent = {
        event: '',
        data: null,
        timestamp: 0,
      };
    }
    
    queuedEvent.event = event;
    queuedEvent.data = data;
    queuedEvent.timestamp = performance.now();
    
    this.eventQueue.push(queuedEvent);
    
    // Process batch if queue is full
    if (this.eventQueue.length >= this.batchSize) {
      this.processBatch();
    }
  }
  
  /**
   * Process queued events in batch
   */
  private processBatch(): void {
    if (this.eventQueue.length === 0) return;
    
    const batch = this.eventQueue.splice(0, this.batchSize);
    const batchSize = batch.length;
    
    for (const queuedEvent of batch) {
      this.dispatchEvent(queuedEvent.event, queuedEvent.data);
      
      // Return event to pool
      queuedEvent.event = '';
      queuedEvent.data = null;
      queuedEvent.timestamp = 0;
      if (this.eventPool.length < this.maxPoolSize) {
        this.eventPool.push(queuedEvent);
      }
    }
    
    // Update metrics
    this.metrics.batchesProcessed++;
    this.metrics.avgBatchSize = 
      (this.metrics.avgBatchSize * (this.metrics.batchesProcessed - 1) + batchSize) / 
      this.metrics.batchesProcessed;
  }
  
  /**
   * Dispatch event to handlers
   */
  private dispatchEvent(event: string, args: any[]): void {
    const handlers = this.handlers.get(event);
    if (!handlers || handlers.size === 0) return;
    
    // Update metrics
    this.metrics.totalEmitted++;
    this.metrics.totalHandlers += handlers.size;
    this.metrics.eventCounts.set(
      event,
      (this.metrics.eventCounts.get(event) || 0) + 1
    );
    
    // Debug logging
    if (this.debug && (this.debugEvents.size === 0 || this.debugEvents.has(event))) {
      console.log(`[EventBus] ${event}:`, args);
    }
    
    // Call handlers
    for (const handler of handlers) {
      try {
        handler(...args);
      } catch (error) {
        console.error(`[EventBus] Error in handler for ${event}:`, error);
      }
    }
  }
  
  /**
   * Emit event with high priority (bypass batching)
   */
  emitPriority(event: string, ...args: any[]): void {
    this.dispatchEvent(event, args);
  }
  
  /**
   * Clear all handlers
   */
  clear(): void {
    this.handlers.clear();
    this.eventQueue.length = 0;
  }
  
  /**
   * Clear handlers for specific event
   */
  clearEvent(event: string): void {
    this.handlers.delete(event);
  }
  
  /**
   * Get handler count for event
   */
  getHandlerCount(event: string): number {
    return this.handlers.get(event)?.size || 0;
  }
  
  /**
   * Get all registered events
   */
  getEvents(): string[] {
    return Array.from(this.handlers.keys());
  }
  
  /**
   * Get metrics
   */
  getMetrics(): EventMetrics {
    return { ...this.metrics };
  }
  
  /**
   * Reset metrics
   */
  resetMetrics(): void {
    this.metrics = {
      totalEmitted: 0,
      totalHandlers: 0,
      batchesProcessed: 0,
      avgBatchSize: 0,
      eventCounts: new Map(),
    };
  }
  
  /**
   * Enable debug mode
   */
  setDebug(enabled: boolean, events?: string[]): void {
    this.debug = enabled;
    this.debugEvents = new Set(events || []);
  }
  
  /**
   * Flush all queued events immediately
   */
  flush(): void {
    while (this.eventQueue.length > 0) {
      this.processBatch();
    }
  }
  
  /**
   * Get queue size
   */
  getQueueSize(): number {
    return this.eventQueue.length;
  }
  
  /**
   * Destroy the event bus
   */
  destroy(): void {
    if (this.batchTimer) {
      clearInterval(this.batchTimer);
      this.batchTimer = null;
    }
    this.clear();
    this.eventPool.length = 0;
  }
}

// Export singleton instance
export const EventBus = new EventBusImpl();

// Export class for testing
export { EventBusImpl };

export default EventBus;
