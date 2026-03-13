/**
 * EventBus.js
 * Centralized event system for decoupled communication between game modules
 * 
 * Features:
 * - Publish/Subscribe pattern for loose coupling
 * - Event namespacing to prevent conflicts
 * - One-time event listeners with automatic cleanup
 * - Memory leak prevention with listener limits
 * - Debug mode for event tracking
 * - Integration with Phaser's event system
 */

const MAX_LISTENERS_PER_EVENT = 50;
const DEBUG_MODE = false;

class EventBus {
  constructor() {
    // Main event registry
    this.listeners = new Map();
    
    // One-time listeners (auto-removed after first trigger)
    this.onceListeners = new Map();
    
    // Event history for debugging
    this.eventHistory = [];
    this.maxHistorySize = 100;
    
    // Statistics
    this.stats = {
      totalEmits: 0,
      totalSubscribes: 0,
      totalUnsubscribes: 0,
      activeListeners: 0
    };
    
    // Bind methods for easy reference passing
    this.on = this.subscribe.bind(this);
    this.off = this.unsubscribe.bind(this);
    this.emit = this.publish.bind(this);
    this.once = this.subscribeOnce.bind(this);
  }
  
  /**
   * Subscribe to an event
   * @param {string} eventName - Event name (supports namespacing with '.')
   * @param {Function} callback - Event handler function
   * @param {Object} context - Optional context for callback binding
   * @returns {Function} Unsubscribe function
   */
  subscribe(eventName, callback, context = null) {
    if (typeof callback !== 'function') {
      console.error('EventBus: callback must be a function');
      return () => {};
    }
    
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, []);
    }
    
    const eventListeners = this.listeners.get(eventName);
    
    // Check listener limit to prevent memory leaks
    if (eventListeners.length >= MAX_LISTENERS_PER_EVENT) {
      console.warn(`EventBus: Maximum listeners (${MAX_LISTENERS_PER_EVENT}) reached for event "${eventName}"`);
      return () => {};
    }
    
    const listener = {
      callback,
      context,
      id: this.generateListenerId()
    };
    
    eventListeners.push(listener);
    this.stats.totalSubscribes++;
    this.stats.activeListeners++;
    
    if (DEBUG_MODE) {
      console.log(`EventBus: Subscribed to "${eventName}" (ID: ${listener.id})`);
    }
    
    // Return unsubscribe function
    return () => this.unsubscribe(eventName, callback);
  }
  
  /**
   * Subscribe to an event that auto-removes after first trigger
   * @param {string} eventName - Event name
   * @param {Function} callback - Event handler function
   * @param {Object} context - Optional context for callback binding
   * @returns {Function} Unsubscribe function
   */
  subscribeOnce(eventName, callback, context = null) {
    if (typeof callback !== 'function') {
      console.error('EventBus: callback must be a function');
      return () => {};
    }
    
    if (!this.onceListeners.has(eventName)) {
      this.onceListeners.set(eventName, []);
    }
    
    const onceEventListeners = this.onceListeners.get(eventName);
    
    const listener = {
      callback,
      context,
      id: this.generateListenerId()
    };
    
    onceEventListeners.push(listener);
    this.stats.totalSubscribes++;
    this.stats.activeListeners++;
    
    if (DEBUG_MODE) {
      console.log(`EventBus: Subscribed once to "${eventName}" (ID: ${listener.id})`);
    }
    
    // Return unsubscribe function
    return () => this.unsubscribeOnce(eventName, callback);
  }
  
  /**
   * Unsubscribe from an event
   * @param {string} eventName - Event name
   * @param {Function} callback - Callback to remove (if not provided, removes all)
   */
  unsubscribe(eventName, callback = null) {
    if (!this.listeners.has(eventName)) {
      return;
    }
    
    const eventListeners = this.listeners.get(eventName);
    
    if (callback) {
      // Remove specific callback
      const index = eventListeners.findIndex(l => l.callback === callback);
      if (index !== -1) {
        eventListeners.splice(index, 1);
        this.stats.totalUnsubscribes++;
        this.stats.activeListeners--;
        
        if (DEBUG_MODE) {
          console.log(`EventBus: Unsubscribed from "${eventName}"`);
        }
      }
    } else {
      // Remove all listeners for this event
      const count = eventListeners.length;
      eventListeners.length = 0;
      this.stats.totalUnsubscribes += count;
      this.stats.activeListeners -= count;
      
      if (DEBUG_MODE) {
        console.log(`EventBus: Unsubscribed all (${count}) from "${eventName}"`);
      }
    }
    
    // Clean up empty listener arrays
    if (eventListeners.length === 0) {
      this.listeners.delete(eventName);
    }
  }
  
  /**
   * Unsubscribe from a one-time event
   * @param {string} eventName - Event name
   * @param {Function} callback - Callback to remove
   */
  unsubscribeOnce(eventName, callback = null) {
    if (!this.onceListeners.has(eventName)) {
      return;
    }
    
    const onceEventListeners = this.onceListeners.get(eventName);
    
    if (callback) {
      const index = onceEventListeners.findIndex(l => l.callback === callback);
      if (index !== -1) {
        onceEventListeners.splice(index, 1);
        this.stats.totalUnsubscribes++;
        this.stats.activeListeners--;
      }
    } else {
      const count = onceEventListeners.length;
      onceEventListeners.length = 0;
      this.stats.totalUnsubscribes += count;
      this.stats.activeListeners -= count;
    }
    
    if (onceEventListeners.length === 0) {
      this.onceListeners.delete(eventName);
    }
  }
  
  /**
   * Publish an event to all subscribers
   * @param {string} eventName - Event name
   * @param {*} data - Event data (can be any type)
   * @returns {boolean} Whether the event had any listeners
   */
  publish(eventName, data = null) {
    this.stats.totalEmits++;
    
    // Add to history for debugging
    if (DEBUG_MODE || this.eventHistory.length < this.maxHistorySize) {
      this.eventHistory.push({
        event: eventName,
        data,
        timestamp: Date.now()
      });
      
      // Trim history if needed
      if (this.eventHistory.length > this.maxHistorySize) {
        this.eventHistory.shift();
      }
    }
    
    let hasListeners = false;
    
    // Trigger regular listeners
    if (this.listeners.has(eventName)) {
      const eventListeners = this.listeners.get(eventName);
      
      // Create a copy to prevent issues if listeners modify the array during iteration
      const listenersCopy = [...eventListeners];
      
      for (const listener of listenersCopy) {
        try {
          if (listener.context) {
            listener.callback.call(listener.context, data);
          } else {
            listener.callback(data);
          }
        } catch (error) {
          console.error(`EventBus: Error in listener for "${eventName}":`, error);
        }
      }
      
      hasListeners = listenersCopy.length > 0;
    }
    
    // Trigger one-time listeners and remove them
    if (this.onceListeners.has(eventName)) {
      const onceEventListeners = this.onceListeners.get(eventName);
      
      // Create a copy and clear the original
      const onceListenersCopy = [...onceEventListeners];
      onceEventListeners.length = 0;
      this.onceListeners.delete(eventName);
      
      for (const listener of onceListenersCopy) {
        try {
          if (listener.context) {
            listener.callback.call(listener.context, data);
          } else {
            listener.callback(data);
          }
        } catch (error) {
          console.error(`EventBus: Error in once listener for "${eventName}":`, error);
        }
        
        this.stats.activeListeners--;
      }
      
      hasListeners = hasListeners || onceListenersCopy.length > 0;
    }
    
    if (DEBUG_MODE) {
      console.log(`EventBus: Emitted "${eventName}" to ${hasListeners ? 'listeners' : 'no listeners'}`);
    }
    
    return hasListeners;
  }
  
  /**
   * Check if an event has any listeners
   * @param {string} eventName - Event name
   * @returns {boolean} Whether the event has listeners
   */
  hasListeners(eventName) {
    const hasRegular = this.listeners.has(eventName) && this.listeners.get(eventName).length > 0;
    const hasOnce = this.onceListeners.has(eventName) && this.onceListeners.get(eventName).length > 0;
    return hasRegular || hasOnce;
  }
  
  /**
   * Get the number of listeners for an event
   * @param {string} eventName - Event name
   * @returns {number} Number of listeners
   */
  listenerCount(eventName) {
    let count = 0;
    
    if (this.listeners.has(eventName)) {
      count += this.listeners.get(eventName).length;
    }
    
    if (this.onceListeners.has(eventName)) {
      count += this.onceListeners.get(eventName).length;
    }
    
    return count;
  }
  
  /**
   * Remove all listeners for an event or all events
   * @param {string} eventName - Optional event name (if not provided, removes all)
   */
  removeAllListeners(eventName = null) {
    if (eventName) {
      this.unsubscribe(eventName);
      this.unsubscribeOnce(eventName);
    } else {
      this.listeners.clear();
      this.onceListeners.clear();
      this.stats.activeListeners = 0;
      
      if (DEBUG_MODE) {
        console.log('EventBus: Removed all listeners');
      }
    }
  }
  
  /**
   * Get list of event names with active listeners
   * @returns {Array<string>} Array of event names
   */
  getEventNames() {
    const names = new Set();
    
    for (const eventName of this.listeners.keys()) {
      names.add(eventName);
    }
    
    for (const eventName of this.onceListeners.keys()) {
      names.add(eventName);
    }
    
    return Array.from(names);
  }
  
  /**
   * Get event history (for debugging)
   * @param {number} limit - Maximum number of events to return
   * @returns {Array} Array of event records
   */
  getHistory(limit = 20) {
    return this.eventHistory.slice(-limit);
  }
  
  /**
   * Get statistics about event bus usage
   * @returns {Object} Statistics object
   */
  getStats() {
    return {
      ...this.stats,
      activeEventTypes: this.getEventNames().length,
      historySize: this.eventHistory.length
    };
  }
  
  /**
   * Enable or disable debug mode
   * @param {boolean} enabled - Whether to enable debug mode
   */
  setDebugMode(enabled) {
    DEBUG_MODE = enabled;
    console.log(`EventBus: Debug mode ${enabled ? 'enabled' : 'disabled'}`);
  }
  
  /**
   * Generate a unique listener ID
   * @returns {string} Unique ID
   */
  generateListenerId() {
    return `listener_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
  
  /**
   * Create a namespaced event emitter
   * @param {string} namespace - Namespace prefix
   * @returns {Object} Namespaced emitter with on, off, emit methods
   */
  createNamespace(namespace) {
    return {
      on: (event, callback, context) => this.subscribe(`${namespace}.${event}`, callback, context),
      off: (event, callback) => this.unsubscribe(`${namespace}.${event}`, callback),
      emit: (event, data) => this.publish(`${namespace}.${event}`, data),
      once: (event, callback, context) => this.subscribeOnce(`${namespace}.${event}`, callback, context)
    };
  }
  
  /**
   * Wait for an event to occur (Promise-based)
   * @param {string} eventName - Event name to wait for
   * @param {number} timeout - Optional timeout in milliseconds
   * @returns {Promise} Promise that resolves with event data
   */
  waitFor(eventName, timeout = 0) {
    return new Promise((resolve, reject) => {
      let timeoutId = null;
      
      const unsubscribe = this.subscribeOnce(eventName, (data) => {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
        resolve(data);
      });
      
      if (timeout > 0) {
        timeoutId = setTimeout(() => {
          unsubscribe();
          reject(new Error(`EventBus: Timeout waiting for "${eventName}"`));
        }, timeout);
      }
    });
  }
  
  /**
   * Chain events together - when source fires, emit target
   * @param {string} sourceEvent - Source event name
   * @param {string} targetEvent - Target event name
   * @param {Function} transform - Optional data transform function
   * @returns {Function} Unsubscribe function
   */
  pipe(sourceEvent, targetEvent, transform = null) {
    return this.subscribe(sourceEvent, (data) => {
      const transformedData = transform ? transform(data) : data;
      this.publish(targetEvent, transformedData);
    });
  }
  
  /**
   * Create a filtered event listener
   * @param {string} eventName - Event name
   * @param {Function} filter - Filter function that returns true to trigger callback
   * @param {Function} callback - Event handler function
   * @param {Object} context - Optional context for callback binding
   * @returns {Function} Unsubscribe function
   */
  filter(eventName, filter, callback, context = null) {
    return this.subscribe(eventName, (data) => {
      if (filter(data)) {
        if (context) {
          callback.call(context, data);
        } else {
          callback(data);
        }
      }
    });
  }
  
  /**
   * Create a debounced event listener
   * @param {string} eventName - Event name
   * @param {Function} callback - Event handler function
   * @param {number} delay - Debounce delay in milliseconds
   * @param {Object} context - Optional context for callback binding
   * @returns {Function} Unsubscribe function
   */
  debounce(eventName, callback, delay = 100, context = null) {
    let timeoutId = null;
    
    const debouncedCallback = (data) => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      
      timeoutId = setTimeout(() => {
        if (context) {
          callback.call(context, data);
        } else {
          callback(data);
        }
      }, delay);
    };
    
    return this.subscribe(eventName, debouncedCallback);
  }
  
  /**
   * Create a throttled event listener
   * @param {string} eventName - Event name
   * @param {Function} callback - Event handler function
   * @param {number} limit - Throttle limit in milliseconds
   * @param {Object} context - Optional context for callback binding
   * @returns {Function} Unsubscribe function
   */
  throttle(eventName, callback, limit = 100, context = null) {
    let inThrottle = false;
    
    const throttledCallback = (data) => {
      if (!inThrottle) {
        if (context) {
          callback.call(context, data);
        } else {
          callback(data);
        }
        
        inThrottle = true;
        setTimeout(() => {
          inThrottle = false;
        }, limit);
      }
    };
    
    return this.subscribe(eventName, throttledCallback);
  }
}

// Export singleton instance for global use
export const eventBus = new EventBus();

// Also export the class for testing/custom instances
export default EventBus;