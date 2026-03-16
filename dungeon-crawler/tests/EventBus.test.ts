/**
 * Unit tests for EventBus utility
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus, ScopedEventEmitter } from '../src/utils/EventBus';

describe('EventBus', () => {
  let bus: EventBus;

  beforeEach(() => {
    // Get fresh instance for each test (using private access)
    bus = EventBus.getInstance();
    bus.removeAllListeners();
    bus.clearHistory();
    bus.setEnabled(true);
  });

  describe('on', () => {
    it('should subscribe to events', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.emit('test', { data: 'hello' });
      expect(handler).toHaveBeenCalledWith({ data: 'hello' });
    });

    it('should return unsubscribe function', () => {
      const handler = vi.fn();
      const unsubscribe = bus.on('test', handler);
      unsubscribe();
      bus.emit('test');
      expect(handler).not.toHaveBeenCalled();
    });

    it('should allow multiple subscribers', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      bus.on('test', handler1);
      bus.on('test', handler2);
      bus.emit('test');
      expect(handler1).toHaveBeenCalled();
      expect(handler2).toHaveBeenCalled();
    });
  });

  describe('once', () => {
    it('should only trigger once', () => {
      const handler = vi.fn();
      bus.once('test', handler);
      bus.emit('test');
      bus.emit('test');
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('should return unsubscribe function', () => {
      const handler = vi.fn();
      const unsubscribe = bus.once('test', handler);
      unsubscribe();
      bus.emit('test');
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('off', () => {
    it('should unsubscribe from events', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.off('test', handler);
      bus.emit('test');
      expect(handler).not.toHaveBeenCalled();
    });

    it('should handle non-existent subscriptions', () => {
      const handler = vi.fn();
      // Should not throw
      expect(() => bus.off('nonexistent', handler)).not.toThrow();
    });
  });

  describe('emit', () => {
    it('should call subscribers with data', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.emit('test', { value: 42 });
      expect(handler).toHaveBeenCalledWith({ value: 42 });
    });

    it('should handle events with no data', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.emit('test');
      expect(handler).toHaveBeenCalledWith(undefined);
    });

    it('should not emit when disabled', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.setEnabled(false);
      bus.emit('test');
      expect(handler).not.toHaveBeenCalled();
    });

    it('should handle errors in callbacks gracefully', () => {
      const handler1 = vi.fn(() => { throw new Error('Test error'); });
      const handler2 = vi.fn();
      bus.on('test', handler1);
      bus.on('test', handler2);
      // Should not throw
      expect(() => bus.emit('test')).not.toThrow();
      expect(handler2).toHaveBeenCalled();
    });
  });

  describe('hasListeners', () => {
    it('should return true when listeners exist', () => {
      bus.on('test', vi.fn());
      expect(bus.hasListeners('test')).toBe(true);
    });

    it('should return false when no listeners', () => {
      expect(bus.hasListeners('test')).toBe(false);
    });
  });

  describe('listenerCount', () => {
    it('should return correct count', () => {
      expect(bus.listenerCount('test')).toBe(0);
      bus.on('test', vi.fn());
      expect(bus.listenerCount('test')).toBe(1);
      bus.on('test', vi.fn());
      expect(bus.listenerCount('test')).toBe(2);
    });
  });

  describe('getEventNames', () => {
    it('should return all event names with listeners', () => {
      bus.on('event1', vi.fn());
      bus.on('event2', vi.fn());
      const names = bus.getEventNames();
      expect(names).toContain('event1');
      expect(names).toContain('event2');
    });
  });

  describe('removeAllListeners', () => {
    it('should remove all listeners for a specific event', () => {
      bus.on('test1', vi.fn());
      bus.on('test2', vi.fn());
      bus.removeAllListeners('test1');
      expect(bus.hasListeners('test1')).toBe(false);
      expect(bus.hasListeners('test2')).toBe(true);
    });

    it('should remove all listeners when no event specified', () => {
      bus.on('test1', vi.fn());
      bus.on('test2', vi.fn());
      bus.removeAllListeners();
      expect(bus.hasListeners('test1')).toBe(false);
      expect(bus.hasListeners('test2')).toBe(false);
    });
  });

  describe('event history', () => {
    it('should record events', () => {
      // Register listener to enable event recording
      bus.on('test', vi.fn());
      bus.emit('test', { data: 1 });
      bus.emit('test', { data: 2 });
      const history = bus.getHistory();
      expect(history).toHaveLength(2);
      expect(history[0].event).toBe('test');
      expect(history[1].event).toBe('test');
    });

    it('should limit history size', () => {
      // Register listener to enable event recording
      bus.on('test', vi.fn());
      bus.setMaxHistorySize(5);
      for (let i = 0; i < 10; i++) {
        bus.emit('test', { index: i });
      }
      const history = bus.getHistory();
      expect(history).toHaveLength(5);
      expect((history[0].data as any).index).toBe(5); // Oldest should be removed
    });

    it('should clear history', () => {
      bus.on('test', vi.fn());
      bus.emit('test', { data: 1 });
      bus.clearHistory();
      expect(bus.getHistory()).toHaveLength(0);
    });
  });

  describe('waitFor', () => {
    it('should resolve when event is emitted', async () => {
      const promise = bus.waitFor('test');
      bus.emit('test', { data: 'hello' });
      const result = await promise;
      expect(result).toEqual({ data: 'hello' });
    });

    it('should reject on timeout', async () => {
      const promise = bus.waitFor('test', 100);
      await expect(promise).rejects.toThrow('Timeout waiting for event "test"');
    });
  });

  describe('scope', () => {
    it('should create scoped emitter', () => {
      const scoped = bus.scope('ai');
      expect(scoped).toBeInstanceOf(ScopedEventEmitter);
    });

    it('should prefix event names', () => {
      const handler = vi.fn();
      const scoped = bus.scope('ai');
      scoped.on('action', handler);
      scoped.emit('action', { type: 'move' });
      expect(handler).toHaveBeenCalledWith({ type: 'move' });
    });

    it('should allow unsubscribing from scoped events', () => {
      const handler = vi.fn();
      const scoped = bus.scope('ai');
      const unsubscribe = scoped.on('action', handler);
      unsubscribe();
      scoped.emit('action');
      expect(handler).not.toHaveBeenCalled();
    });
  });
});

describe('ScopedEventEmitter', () => {
  let bus: EventBus;
  let scoped: ScopedEventEmitter;

  beforeEach(() => {
    bus = EventBus.getInstance();
    bus.removeAllListeners();
    scoped = bus.scope('test');
  });

  it('should emit scoped events', () => {
    const handler = vi.fn();
    bus.on('test:event', handler);
    scoped.emit('event', { data: 'hello' });
    expect(handler).toHaveBeenCalledWith({ data: 'hello' });
  });

  it('should handle once events', () => {
    const handler = vi.fn();
    scoped.once('event', handler);
    scoped.emit('event');
    scoped.emit('event');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should check for listeners', () => {
    scoped.on('event', vi.fn());
    expect(scoped.hasListeners('event')).toBe(true);
  });

  it('should remove all listeners for scope', () => {
    scoped.on('event1', vi.fn());
    scoped.on('event2', vi.fn());
    scoped.removeAllListeners();
    expect(scoped.hasListeners('event1')).toBe(false);
    expect(scoped.hasListeners('event2')).toBe(false);
  });
});
