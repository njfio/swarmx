/**
 * Ninja Dungeon RL - Event Bus System
 * 
 * Central event bus for cross-module communication.
 * Implements the Observer/Pub-Sub pattern for decoupled messaging.
 * 
 * @module core/events
 */

import { GameEvent } from './config';

/**
 * Event listener callback type
 */
export type EventCallback = (data?: any) => void;

/**
 * Event subscription
 */
interface EventSubscription {
  id: string;
  callback: EventCallback;
  once: boolean;
}

/**
 * Central event bus for game-wide communication
 * 
 * Enables decoupled communication between modules:
 * - Game scene → UI scene (health changes, level complete)
 * - Entity system → AI system (rewards, state changes)
 * - AI agent → Training visualization (metrics updates)
 */
class EventBus {
  private listeners: Map<string, EventSubscription[]> = new Map();
  private nextId: number = 0;

  /**
   * Subscribe to an event
   * @param event Event name
   * @param callback Handler function
   * @returns Unsubscribe function
   */
  on(event: string, callback: EventCallback): () => void {
    return this.subscribe(event, callback, false);
  }

  /**
   * Subscribe to an event once
   * @param event Event name
   * @param callback Handler function
   * @returns Unsubscribe function
   */
  once(event: string, callback: EventCallback): () => void {
    return this.subscribe(event, callback, true);
  }

  /**
   * Subscribe to an event
   */
  private subscribe(event: string, callback: EventCallback, once: boolean): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }

    const subscription: EventSubscription = {
      id: `sub_${this.nextId++}`,
      callback,
      once
    };

    this.listeners.get(event)!.push(subscription);

    // Return unsubscribe function
    return () => {
      const subs = this.listeners.get(event);
      if (subs) {
        const index = subs.findIndex(s => s.id === subscription.id);
        if (index !== -1) {
          subs.splice(index, 1);
        }
      }
    };
  }

  /**
   * Emit an event
   * @param event Event name
   * @param data Event data
   */
  emit(event: string, data?: any): void {
    const subs = this.listeners.get(event);
    if (!subs) return;

    // Filter out 'once' listeners after calling them
    const toRemove: string[] = [];

    for (const sub of subs) {
      try {
        sub.callback(data);
        if (sub.once) {
          toRemove.push(sub.id);
        }
      } catch (error) {
        console.error(`[EventBus] Error in listener for ${event}:`, error);
      }
    }

    // Remove 'once' listeners
    if (toRemove.length > 0) {
      const remaining = subs.filter(s => !toRemove.includes(s.id));
      this.listeners.set(event, remaining);
    }
  }

  /**
   * Remove all listeners for an event
   * @param event Event name (optional - removes all if not provided)
   */
  off(event?: string): void {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }

  /**
   * Get listener count for an event
   * @param event Event name
   */
  listenerCount(event: string): number {
    return this.listeners.get(event)?.length || 0;
  }

  /**
   * Check if event has listeners
   * @param event Event name
   */
  hasListeners(event: string): boolean {
    return this.listenerCount(event) > 0;
  }
}

// Global event bus instance
export const eventBus = new EventBus();

// Typed event emitters for common events
export const gameEvents = {
  playerDamaged: (damage: number, health: number) => 
    eventBus.emit(GameEvent.PLAYER_DAMAGED, { damage, health }),
  
  playerHealed: (amount: number, health: number) => 
    eventBus.emit(GameEvent.PLAYER_HEALED, { amount, health }),
  
  playerDied: () => 
    eventBus.emit(GameEvent.PLAYER_DIED),
  
  enemyDied: (enemyId: string, enemyType: string) => 
    eventBus.emit(GameEvent.ENEMY_DIED, { enemyId, enemyType }),
  
  itemCollected: (itemType: string, position: { x: number; y: number }) => 
    eventBus.emit(GameEvent.ITEM_COLLECTED, { itemType, position }),
  
  levelComplete: (level: number) => 
    eventBus.emit(GameEvent.LEVEL_COMPLETE, { level }),
  
  gameOver: () => 
    eventBus.emit(GameEvent.GAME_OVER),
  
  aiEpisodeEnd: (episode: number, reward: number) => 
    eventBus.emit(GameEvent.AI_EPISODE_END, { episode, reward })
};

export default eventBus;
