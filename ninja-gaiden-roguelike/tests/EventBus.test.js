/**
 * EventBus.test.js
 * Unit tests for the EventBus utility
 */

import EventBus, { eventBus } from '../src/utils/EventBus';

describe('EventBus', () => {
  let bus;

  beforeEach(() => {
    bus = new EventBus();
    // Suppress console logs in tests
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    bus.removeAllListeners();
  });

  describe('subscribe and publish', () => {
    test('should subscribe and receive events', () => {
      const callback = jest.fn();
      bus.subscribe('test-event', callback);
      
      bus.publish('test-event', { data: 'test' });
      
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback).toHaveBeenCalledWith({ data: 'test' });
    });

    test('should support multiple listeners for same event', () => {
      const callback1 = jest.fn();
      const callback2 = jest.fn();
      
      bus.subscribe('test-event', callback1);
      bus.subscribe('test-event', callback2);
      
      bus.publish('test-event', 'data');
      
      expect(callback1).toHaveBeenCalledTimes(1);
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    test('should support context binding', () => {
      const context = { value: 'context-value' };
      const callback = jest.fn(function() {
        return this.value;
      });
      
      bus.subscribe('test-event', callback, context);
      bus.publish('test-event');
      
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback.mock.instances[0]).toBe(context);
    });

    test('should return unsubscribe function', () => {
      const callback = jest.fn();
      const unsubscribe = bus.subscribe('test-event', callback);
      
      unsubscribe();
      bus.publish('test-event');
      
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('subscribeOnce', () => {
    test('should only trigger once then auto-unsubscribe', () => {
      const callback = jest.fn();
      bus.subscribeOnce('test-event', callback);
      
      bus.publish('test-event');
      bus.publish('test-event');
      
      expect(callback).toHaveBeenCalledTimes(1);
    });

    test('should receive data on first trigger', () => {
      const callback = jest.fn();
      bus.subscribeOnce('test-event', callback);
      
      bus.publish('test-event', { value: 42 });
      
      expect(callback).toHaveBeenCalledWith({ value: 42 });
    });
  });

  describe('unsubscribe', () => {
    test('should unsubscribe specific callback', () => {
      const callback1 = jest.fn();
      const callback2 = jest.fn();
      
      bus.subscribe('test-event', callback1);
      bus.subscribe('test-event', callback2);
      
      bus.unsubscribe('test-event', callback1);
      bus.publish('test-event');
      
      expect(callback1).not.toHaveBeenCalled();
      expect(callback2).toHaveBeenCalledTimes(1);
    });

    test('should unsubscribe all listeners when no callback provided', () => {
      const callback1 = jest.fn();
      const callback2 = jest.fn();
      
      bus.subscribe('test-event', callback1);
      bus.subscribe('test-event', callback2);
      
      bus.unsubscribe('test-event');
      bus.publish('test-event');
      
      expect(callback1).not.toHaveBeenCalled();
      expect(callback2).not.toHaveBeenCalled();
    });
  });

  describe('hasListeners and listenerCount', () => {
    test('hasListeners should return true when listeners exist', () => {
      bus.subscribe('test-event', jest.fn());
      
      expect(bus.hasListeners('test-event')).toBe(true);
      expect(bus.hasListeners('other-event')).toBe(false);
    });

    test('listenerCount should return correct count', () => {
      bus.subscribe('test-event', jest.fn());
      bus.subscribe('test-event', jest.fn());
      bus.subscribeOnce('test-event', jest.fn());
      
      expect(bus.listenerCount('test-event')).toBe(3);
    });
  });

  describe('removeAllListeners', () => {
    test('should remove all listeners for specific event', () => {
      bus.subscribe('event1', jest.fn());
      bus.subscribe('event2', jest.fn());
      
      bus.removeAllListeners('event1');
      
      expect(bus.hasListeners('event1')).toBe(false);
      expect(bus.hasListeners('event2')).toBe(true);
    });

    test('should remove all listeners when no event specified', () => {
      bus.subscribe('event1', jest.fn());
      bus.subscribe('event2', jest.fn());
      
      bus.removeAllListeners();
      
      expect(bus.hasListeners('event1')).toBe(false);
      expect(bus.hasListeners('event2')).toBe(false);
    });
  });

  describe('getEventNames', () => {
    test('should return list of events with listeners', () => {
      bus.subscribe('event1', jest.fn());
      bus.subscribe('event2', jest.fn());
      bus.subscribeOnce('event3', jest.fn());
      
      const names = bus.getEventNames();
      
      expect(names).toContain('event1');
      expect(names).toContain('event2');
      expect(names).toContain('event3');
      expect(names.length).toBe(3);
    });
  });

  describe('getStats', () => {
    test('should track statistics correctly', () => {
      const callback = jest.fn();
      
      bus.subscribe('event1', callback);
      bus.subscribe('event2', jest.fn());
      bus.publish('event1');
      bus.unsubscribe('event1', callback);
      
      const stats = bus.getStats();
      
      expect(stats.totalEmits).toBe(1);
      expect(stats.totalSubscribes).toBe(2);
      expect(stats.totalUnsubscribes).toBe(1);
      expect(stats.activeListeners).toBe(1);
    });
  });

  describe('createNamespace', () => {
    test('should create namespaced emitter', () => {
      const ns = bus.createNamespace('game');
      const callback = jest.fn();
      
      ns.on('player-damage', callback);
      ns.emit('player-damage', 10);
      
      expect(callback).toHaveBeenCalledWith(10);
    });

    test('namespaced events should not interfere with other namespaces', () => {
      const gameNs = bus.createNamespace('game');
      const aiNs = bus.createNamespace('ai');
      
      const gameCallback = jest.fn();
      const aiCallback = jest.fn();
      
      gameNs.on('event', gameCallback);
      aiNs.on('event', aiCallback);
      
      gameNs.emit('event', 'game-data');
      
      expect(gameCallback).toHaveBeenCalledWith('game-data');
      expect(aiCallback).not.toHaveBeenCalled();
    });
  });

  describe('waitFor', () => {
    test('should resolve when event occurs', async () => {
      const promise = bus.waitFor('test-event');
      
      setTimeout(() => {
        bus.publish('test-event', 'data');
      }, 10);
      
      const result = await promise;
      expect(result).toBe('data');
    });

    test('should reject on timeout', async () => {
      const promise = bus.waitFor('test-event', 50);
      
      await expect(promise).rejects.toThrow('Timeout waiting for "test-event"');
    });
  });

  describe('pipe', () => {
    test('should forward events from source to target', () => {
      const callback = jest.fn();
      bus.pipe('source-event', 'target-event');
      bus.subscribe('target-event', callback);
      
      bus.publish('source-event', 'data');
      
      expect(callback).toHaveBeenCalledWith('data');
    });

    test('should support data transformation', () => {
      const callback = jest.fn();
      bus.pipe('source', 'target', (data) => data.toUpperCase());
      bus.subscribe('target', callback);
      
      bus.publish('source', 'hello');
      
      expect(callback).toHaveBeenCalledWith('HELLO');
    });
  });

  describe('filter', () => {
    test('should only trigger callback when filter returns true', () => {
      const callback = jest.fn();
      bus.filter('numbers', (n) => n > 5, callback);
      
      bus.publish('numbers', 3);
      bus.publish('numbers', 7);
      bus.publish('numbers', 4);
      bus.publish('numbers', 10);
      
      expect(callback).toHaveBeenCalledTimes(2);
      expect(callback).toHaveBeenCalledWith(7);
      expect(callback).toHaveBeenCalledWith(10);
    });
  });

  describe('error handling', () => {
    test('should catch errors in listeners without breaking other listeners', () => {
      const errorCallback = jest.fn(() => {
        throw new Error('Listener error');
      });
      const goodCallback = jest.fn();
      
      bus.subscribe('test-event', errorCallback);
      bus.subscribe('test-event', goodCallback);
      
      // Should not throw
      expect(() => bus.publish('test-event')).not.toThrow();
      
      // Good callback should still be called
      expect(goodCallback).toHaveBeenCalledTimes(1);
    });

    test('should warn when max listeners exceeded', () => {
      const maxListeners = 50;
      
      for (let i = 0; i < maxListeners + 5; i++) {
        bus.subscribe('test-event', jest.fn());
      }
      
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('Maximum listeners')
      );
    });
  });

  describe('singleton instance', () => {
    test('should export singleton eventBus instance', () => {
      expect(eventBus).toBeInstanceOf(EventBus);
    });

    test('singleton should persist state across imports', () => {
      const callback = jest.fn();
      eventBus.subscribe('global-event', callback);
      
      eventBus.publish('global-event', 'data');
      
      expect(callback).toHaveBeenCalledWith('data');
      
      // Cleanup
      eventBus.removeAllListeners();
    });
  });
});