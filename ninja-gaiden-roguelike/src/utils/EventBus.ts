/**
 * EventBus - Pub/Sub Event System
 * 
 * A lightweight, type-safe event bus implementation for decoupled communication
 * between game systems. Supports event namespacing, once listeners, and
 * event cancellation.
 * 
 * Used for communication between major game systems (Dungeon, Combat, AI, UI)
 * without creating tight coupling between modules.
 * 
 * @example
 * ```typescript
 * // Subscribe to an event
 * EventBus.on('player:damage', (data) => {
 *   console.log(`Player took ${data.amount} damage`);
 * });
 * 
 * // Emit an event
 * EventBus.emit('player:damage', { amount: 10, source: 'enemy' });
 * 
 * // Subscribe once
 * EventBus.once('boss:defeated', () => {
 *   console.log('Boss defeated!');
 * });
 * 
 * // Unsubscribe
 * const handler = () => console.log('test');
 * EventBus.on('test', handler);
 * EventBus.off('test', handler);
 * ```
 * 
 * @module utils/EventBus
 */

/**
 * Event handler function type
 */
export type EventHandler<T = any> = (data: T) => void;

/**
 * Subscription object returned when subscribing to an event
 */
export interface EventSubscription {
  /** The event name */
  event: string;
  /** The handler function */
  handler: EventHandler;
  /** Unsubscribe function */
  unsubscribe: () => void;
}

/**
 * Event listener entry (internal)
 */
interface ListenerEntry {
  handler: EventHandler;
  once: boolean;
  priority: number;
}

/**
 * EventBus implementation
 */
class EventBusImpl {
  /** Map of event names to their listener arrays */
  private listeners: Map<string, ListenerEntry[]> = new Map();
  
  /** Events that are currently being emitted (for re-entrancy protection) */
  private emitting: Set<string> = new Set();
  
  /** Queue for events emitted during another event's emission */
  private emitQueue: Array<{ event: string; data: any }> = [];
  
  /** Whether to process the emit queue immediately or batch */
  private processQueueImmediately = true;
  
  /** Maximum listeners per event before warning (0 = no limit) */
  private maxListeners = 100;
  
  /** Enable debug logging */
  private debugMode = false;
  
  /**
   * Subscribe to an event
   * 
   * @param event - Event name (supports namespacing with ':')
   * @param handler - Handler function
   * @param priority - Handler priority (higher = called first, default: 0)
   * @returns Subscription object with unsubscribe method
   */
  on<T = any>(event: string, handler: EventHandler<T>, priority: number = 0): EventSubscription {
    this.addListener(event, handler, false, priority);
    
    return {
      event,
      handler,
      unsubscribe: () => this.off(event, handler),
    };
  }
  
  /**
   * Subscribe to an event, but only fire once
   * 
   * @param event - Event name
   * @param handler - Handler function
   * @param priority - Handler priority (default: 0)
   * @returns Subscription object with unsubscribe method
   */
  once<T = any>(event: string, handler: EventHandler<T>, priority: number = 0): EventSubscription {
    // Wrap handler to auto-unsubscribe after first call
    const wrappedHandler: EventHandler<T> = (data) => {
      this.off(event, wrappedHandler);
      handler(data);
    };
    
    this.addListener(event, wrappedHandler, true, priority);
    
    return {
      event,
      handler: wrappedHandler,
      unsubscribe: () => this.off(event, wrappedHandler),
    };
  }
  
  /**
   * Unsubscribe from an event
   * 
   * @param event - Event name
   * @param handler - Handler function to remove
   * @returns true if handler was found and removed
   */
  off(event: string, handler: EventHandler): boolean {
    const listeners = this.listeners.get(event);
    if (!listeners) return false;
    
    const index = listeners.findIndex(entry => entry.handler === handler);
    if (index === -1) return false;
    
    listeners.splice(index, 1);
    
    // Clean up empty listener arrays
    if (listeners.length === 0) {
      this.listeners.delete(event);
    }
    
    this.log(`Unsubscribed from '${event}'`);
    return true;
  }
  
  /**
   * Remove all listeners for an event, or all events if no event specified
   * 
   * @param event - Optional event name (if omitted, clears all listeners)
   */
  removeAllListeners(event?: string): void {
    if (event) {
      this.listeners.delete(event);
      this.log(`Removed all listeners for '${event}'`);
    } else {
      this.listeners.clear();
      this.log('Removed all listeners');
    }
  }
  
  /**
   * Emit an event with data
   * 
   * @param event - Event name
   * @param data - Data to pass to handlers
   * @returns true if any handlers were called
   */
  emit<T = any>(event: string, data?: T): boolean {
    // Queue events emitted during another emission to prevent infinite loops
    if (this.emitting.has(event)) {
      this.log(`Re-entrant emit detected for '${event}', queuing`);
      this.emitQueue.push({ event, data });
      return false;
    }
    
    return this.emitInternal(event, data);
  }
  
  /**
   * Internal emit implementation
   */
  private emitInternal<T = any>(event: string, data?: T): boolean {
    const listeners = this.listeners.get(event);
    if (!listeners || listeners.length === 0) {
      this.log(`No listeners for '${event}'`);
      return false;
    }
    
    this.emitting.add(event);
    this.log(`Emitting '${event}' to ${listeners.length} listeners`);
    
    // Sort by priority (higher first)
    const sortedListeners = [...listeners].sort((a, b) => b.priority - a.priority);
    
    // Call all handlers
    for (const entry of sortedListeners) {
      try {
        entry.handler(data);
      } catch (error) {
        console.error(`Error in event handler for '${event}':`, error);
      }
    }
    
    // Remove one-time listeners
    const remainingListeners = listeners.filter(entry => !entry.once);
    if (remainingListeners.length === 0) {
      this.listeners.delete(event);
    } else {
      this.listeners.set(event, remainingListeners);
    }
    
    this.emitting.delete(event);
    
    // Process queued events if enabled
    if (this.processQueueImmediately) {
      this.processQueue();
    }
    
    return true;
  }
  
  /**
   * Process the emit queue
   */
  private processQueue(): void {
    while (this.emitQueue.length > 0) {
      const queued = this.emitQueue.shift()!;
      this.emitInternal(queued.event, queued.data);
    }
  }
  
  /**
   * Add a listener entry
   */
  private addListener(
    event: string,
    handler: EventHandler,
    once: boolean,
    priority: number
  ): void {
    let listeners = this.listeners.get(event);
    
    if (!listeners) {
      listeners = [];
      this.listeners.set(event, listeners);
    }
    
    // Check for max listeners warning
    if (this.maxListeners > 0 && listeners.length >= this.maxListeners) {
      console.warn(
        `EventBus: Possible memory leak detected. ${listeners.length} listeners for '${event}'`
      );
    }
    
    listeners.push({ handler, once, priority });
    this.log(`Subscribed to '${event}' (priority: ${priority}, once: ${once})`);
  }
  
  /**
   * Get the number of listeners for an event
   * 
   * @param event - Event name
   * @returns Number of listeners
   */
  listenerCount(event: string): number {
    const listeners = this.listeners.get(event);
    return listeners ? listeners.length : 0;
  }
  
  /**
   * Check if an event has any listeners
   * 
   * @param event - Event name
   * @returns true if there are listeners
   */
  hasListeners(event: string): boolean {
    return this.listenerCount(event) > 0;
  }
  
  /**
   * Get all registered event names
   * 
   * @returns Array of event names
   */
  eventNames(): string[] {
    return Array.from(this.listeners.keys());
  }
  
  /**
   * Set the maximum number of listeners per event (0 = no limit)
   * 
   * @param max - Maximum listeners
   */
  setMaxListeners(max: number): void {
    this.maxListeners = max;
  }
  
  /**
   * Enable or disable debug logging
   * 
   * @param enabled - Whether to enable debug mode
   */
  setDebugMode(enabled: boolean): void {
    this.debugMode = enabled;
  }
  
  /**
   * Log a debug message
   */
  private log(message: string): void {
    if (this.debugMode) {
      console.log(`[EventBus] ${message}`);
    }
  }
  
  /**
   * Create a namespaced event emitter
   * Useful for components that emit multiple related events
   * 
   * @param namespace - Namespace prefix
   * @returns Object with emit/on/once/off methods scoped to namespace
   */
  namespace(namespace: string) {
    const prefix = (event: string) => `${namespace}:${event}`;
    
    return {
      emit: <T = any>(event: string, data?: T) => this.emit(prefix(event), data),
      on: <T = any>(event: string, handler: EventHandler<T>, priority?: number) =>
        this.on(prefix(event), handler, priority),
      once: <T = any>(event: string, handler: EventHandler<T>, priority?: number) =>
        this.once(prefix(event), handler, priority),
      off: (event: string, handler: EventHandler) => this.off(prefix(event), handler),
    };
  }
  
  /**
   * Wait for an event to be emitted (Promise-based)
   * Useful for async operations
   * 
   * @param event - Event name to wait for
   * @param timeout - Optional timeout in ms (0 = no timeout)
   * @returns Promise that resolves with event data
   */
  waitFor<T = any>(event: string, timeout: number = 0): Promise<T> {
    return new Promise((resolve, reject) => {
      let timeoutId: NodeJS.Timeout | undefined;
      
      const subscription = this.once<T>(event, (data) => {
        if (timeoutId) clearTimeout(timeoutId);
        resolve(data);
      });
      
      if (timeout > 0) {
        timeoutId = setTimeout(() => {
          subscription.unsubscribe();
          reject(new Error(`Timeout waiting for event '${event}'`));
        }, timeout);
      }
    });
  }
  
  /**
   * Pipe events from one name to another
   * Useful for creating event aliases
   * 
   * @param source - Source event name
   * @param target - Target event name
   * @returns Subscription object
   */
  pipe(source: string, target: string): EventSubscription {
    return this.on(source, (data) => {
      this.emit(target, data);
    });
  }
  
  /**
   * Create a filtered event emitter
   * Only emits when the filter returns true
   * 
   * @param event - Event name
   * @param filter - Filter function
   * @returns Object with on method
   */
  filter<T = any>(event: string, filter: (data: T) => boolean) {
    return {
      on: (handler: EventHandler<T>, priority?: number) => {
        return this.on<T>(event, (data) => {
          if (filter(data)) {
            handler(data);
          }
        }, priority);
      },
    };
  }
  
  /**
   * Debounce an event handler
   * Only fires after the specified delay with no new events
   * 
   * @param event - Event name
   * @param delay - Debounce delay in ms
   * @returns Object with on method
   */
  debounce(event: string, delay: number) {
    return {
      on: (handler: EventHandler, priority?: number) => {
        let timeoutId: NodeJS.Timeout | null = null;
        let lastData: any = null;
        
        return this.on(event, (data) => {
          lastData = data;
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = setTimeout(() => {
            handler(lastData);
            timeoutId = null;
          }, delay);
        }, priority);
      },
    };
  }
  
  /**
   * Throttle an event handler
   * Only fires at most once per specified interval
   * 
   * @param event - Event name
   * @param interval - Throttle interval in ms
   * @returns Object with on method
   */
  throttle(event: string, interval: number) {
    return {
      on: (handler: EventHandler, priority?: number) => {
        let lastCall = 0;
        
        return this.on(event, (data) => {
          const now = Date.now();
          if (now - lastCall >= interval) {
            lastCall = now;
            handler(data);
          }
        }, priority);
      },
    };
  }
}

/**
 * Singleton EventBus instance
 * 
 * Global event bus for game-wide communication.
 * Use namespacing to avoid event name collisions.
 */
export const EventBus = new EventBusImpl();

/**
 * Export the class for testing or creating isolated instances
 */
export { EventBusImpl };

/**
 * Common game event names
 * Provides type safety and autocomplete for common events
 */
export const GameEvents = {
  // Player events
  PLAYER_SPAWN: 'player:spawn',
  PLAYER_DAMAGE: 'player:damage',
  PLAYER_HEAL: 'player:heal',
  PLAYER_DEATH: 'player:death',
  PLAYER_LEVEL_UP: 'player:levelUp',
  PLAYER_MOVE: 'player:move',
  PLAYER_ATTACK: 'player:attack',
  PLAYER_DODGE: 'player:dodge',
  PLAYER_ITEM_PICKUP: 'player:itemPickup',
  PLAYER_ITEM_USE: 'player:itemUse',
  
  // Enemy events
  ENEMY_SPAWN: 'enemy:spawn',
  ENEMY_DAMAGE: 'enemy:damage',
  ENEMY_DEATH: 'enemy:death',
  ENEMY_ALERT: 'enemy:alert',
  ENEMY_ATTACK: 'enemy:attack',
  
  // Dungeon events
  DUNGEON_GENERATED: 'dungeon:generated',
  DUNGEON_FLOOR_START: 'dungeon:floorStart',
  DUNGEON_FLOOR_COMPLETE: 'dungeon:floorComplete',
  DUNGEON_ROOM_ENTER: 'dungeon:roomEnter',
  DUNGEON_ROOM_EXIT: 'dungeon:roomExit',
  DUNGEON_STAIRS_USE: 'dungeon:stairsUse',
  
  // Combat events
  COMBAT_HIT: 'combat:hit',
  COMBAT_MISS: 'combat:miss',
  COMBAT_COMBO_START: 'combat:comboStart',
  COMBAT_COMBO_END: 'combat:comboEnd',
  COMBAT_CRITICAL: 'combat:critical',
  
  // AI events
  AI_ACTION: 'ai:action',
  AI_REWARD: 'ai:reward',
  AI_EPISODE_START: 'ai:episodeStart',
  AI_EPISODE_END: 'ai:episodeEnd',
  AI_TRAINING_STEP: 'ai:trainingStep',
  AI_MODEL_SAVE: 'ai:modelSave',
  AI_MODEL_LOAD: 'ai:modelLoad',
  
  // UI events
  UI_MENU_OPEN: 'ui:menuOpen',
  UI_MENU_CLOSE: 'ui:menuClose',
  UI_INVENTORY_OPEN: 'ui:inventoryOpen',
  UI_INVENTORY_CLOSE: 'ui:inventoryClose',
  UI_DIALOG_OPEN: 'ui:dialogOpen',
  UI_DIALOG_CLOSE: 'ui:dialogClose',
  UI_NOTIFICATION: 'ui:notification',
  
  // Game state events
  GAME_START: 'game:start',
  GAME_PAUSE: 'game:pause',
  GAME_RESUME: 'game:resume',
  GAME_OVER: 'game:over',
  GAME_SAVE: 'game:save',
  GAME_LOAD: 'game:load',
  GAME_QUIT: 'game:quit',
  
  // Audio events
  AUDIO_PLAY_MUSIC: 'audio:playMusic',
  AUDIO_STOP_MUSIC: 'audio:stopMusic',
  AUDIO_PLAY_SFX: 'audio:playSfx',
  AUDIO_VOLUME_CHANGE: 'audio:volumeChange',
  
  // Input events
  INPUT_KEY_DOWN: 'input:keyDown',
  INPUT_KEY_UP: 'input:keyUp',
  INPUT_ACTION: 'input:action',
} as const;

/**
 * Type for game event names
 */
export type GameEventName = typeof GameEvents[keyof typeof GameEvents];

/**
 * Event data interfaces for type safety
 */
export namespace EventData {
  export interface PlayerDamage {
    amount: number;
    source: string;
    position: { x: number; y: number };
    knockback?: { x: number; y: number };
  }
  
  export interface EnemyDeath {
    enemyId: string;
    enemyType: string;
    position: { x: number; y: number };
    reward: number;
  }
  
  export interface DungeonFloorStart {
    floor: number;
    layout: any;
    spawnPoint: { x: number; y: number };
  }
  
  export interface CombatHit {
    attacker: string;
    target: string;
    damage: number;
    position: { x: number; y: number };
    attackType: string;
    isCritical: boolean;
  }
  
  export interface AIReward {
    reward: number;
    reason: string;
    state: number[];
    action: number;
    nextState: number[];
  }
  
  export interface UINotification {
    message: string;
    type: 'info' | 'warning' | 'error' | 'success';
    duration?: number;
  }
}