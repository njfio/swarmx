/**
 * EventBus Tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventBus, EventBusImpl, GameEvents } from '@/utils/EventBus';

describe('EventBus', () => {
  let bus: EventBusImpl;

  beforeEach(() => {
    bus = new EventBusImpl();
  });

  describe('on and emit', () => {
    it('should call handler when event is emitted', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.emit('test');
      
      expect(handler).toHaveBeenCalledOnce();
    });

    it('should pass data to handler', () => {
      const handler = vi.fn();
      const data = { foo: 'bar' };
      bus.on('test', handler);
      bus.emit('test', data);
      
      expect(handler).toHaveBeenCalledWith(data);
    });

    it('should call multiple handlers', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      bus.on('test', handler1);
      bus.on('test', handler2);
      bus.emit('test');
      
      expect(handler1).toHaveBeenCalledOnce();
      expect(handler2).toHaveBeenCalledOnce();
    });

    it('should return true if handlers exist', () => {
      bus.on('test', vi.fn());
      expect(bus.emit('test')).toBe(true);
    });

    it('should return false if no handlers exist', () => {
      expect(bus.emit('test')).toBe(false);
    });
  });

  describe('once', () => {
    it('should only call handler once', () => {
      const handler = vi.fn();
      bus.once('test', handler);
      
      bus.emit('test');
      bus.emit('test');
      
      expect(handler).toHaveBeenCalledOnce();
    });
  });

  describe('off', () => {
    it('should remove handler', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      bus.off('test', handler);
      bus.emit('test');
      
      expect(handler).not.toHaveBeenCalled();
    });

    it('should return true if handler was removed', () => {
      const handler = vi.fn();
      bus.on('test', handler);
      expect(bus.off('test', handler)).toBe(true);
    });

    it('should return false if handler was not found', () => {
      expect(bus.off('test', vi.fn())).toBe(false);
    });
  });

  describe('removeAllListeners', () => {
    it('should remove all listeners for an event', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      bus.on('test', handler1);
      bus.on('test', handler2);
      bus.removeAllListeners('test');
      bus.emit('test');
      
      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).not.toHaveBeenCalled();
    });

    it('should remove all listeners for all events', () => {
      const handler1 = vi.fn();
      const handler2 = vi.fn();
      bus.on('test1', handler1);
      bus.on('test2', handler2);
      bus.removeAllListeners();
      bus.emit('test1');
      bus.emit('test2');
      
      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).not.toHaveBeenCalled();
    });
  });

  describe('listenerCount', () => {
    it('should return 0 for unknown event', () => {
      expect(bus.listenerCount('unknown')).toBe(0);
    });

    it('should return correct count', () => {
      bus.on('test', vi.fn());
      bus.on('test', vi.fn());
      expect(bus.listenerCount('test')).toBe(2);
    });
  });

  describe('hasListeners', () => {
    it('should return false for unknown event', () => {
      expect(bus.hasListeners('unknown')).toBe(false);
    });

    it('should return true for known event', () => {
      bus.on('test', vi.fn());
      expect(bus.hasListeners('test')).toBe(true);
    });
  });

  describe('eventNames', () => {
    it('should return empty array when no events', () => {
      expect(bus.eventNames()).toEqual([]);
    });

    it('should return all event names', () => {
      bus.on('test1', vi.fn());
      bus.on('test2', vi.fn());
      const names = bus.eventNames();
      expect(names).toContain('test1');
      expect(names).toContain('test2');
    });
  });

  describe('priority', () => {
    it('should call higher priority handlers first', () => {
      const order: number[] = [];
      bus.on('test', () => order.push(1), 0);
      bus.on('test', () => order.push(2), 10);
      bus.on('test', () => order.push(3), 5);
      bus.emit('test');
      
      expect(order).toEqual([2, 3, 1]);
    });
  });

  describe('namespace', () => {
    it('should create namespaced events', () => {
      const ns = bus.namespace('player');
      const handler = vi.fn();
      ns.on('damage', handler);
      ns.emit('damage', { amount: 10 });
      
      expect(handler).toHaveBeenCalledWith({ amount: 10 });
    });

    it('should not affect other events', () => {
      const ns = bus.namespace('player');
      const handler = vi.fn();
      ns.on('damage', handler);
      bus.emit('player:other');
      
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('waitFor', () => {
    it('should resolve when event is emitted', async () => {
      setTimeout(() => bus.emit('test', 'data'), 10);
      const result = await bus.waitFor('test');
      expect(result).toBe('data');
    });

    it('should reject on timeout', async () => {
      await expect(bus.waitFor('test', 10)).rejects.toThrow('Timeout');
    });
  });

  describe('subscription', () => {
    it('should return subscription object', () => {
      const handler = vi.fn();
      const sub = bus.on('test', handler);
      
      expect(sub.event).toBe('test');
      expect(sub.handler).toBe(handler);
      expect(typeof sub.unsubscribe).toBe('function');
    });

    it('unsubscribe should work', () => {
      const handler = vi.fn();
      const sub = bus.on('test', handler);
      sub.unsubscribe();
      bus.emit('test');
      
      expect(handler).not.toHaveBeenCalled();
    });
  });
});

describe('GameEvents', () => {
  it('should have all expected event names', () => {
    expect(GameEvents.PLAYER_SPAWN).toBe('player:spawn');
    expect(GameEvents.PLAYER_DAMAGE).toBe('player:damage');
    expect(GameEvents.ENEMY_DEATH).toBe('enemy:death');
    expect(GameEvents.DUNGEON_GENERATED).toBe('dungeon:generated');
    expect(GameEvents.AI_ACTION).toBe('ai:action');
    expect(GameEvents.GAME_START).toBe('game:start');
  });
});