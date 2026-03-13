/**
 * Tests for ObjectPool - Reusable object pool for performance optimization
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ObjectPool, PoolManager } from '../../src/js/game/ObjectPool.js';

describe('ObjectPool', () => {
  let createFn, resetFn;
  let pool;

  beforeEach(() => {
    createFn = vi.fn(() => ({ id: Math.random(), value: 0 }));
    resetFn = vi.fn((obj) => { obj.value = 0; });
  });

  describe('initialization', () => {
    it('should create pool with initial objects', () => {
      pool = new ObjectPool(createFn, resetFn, 5, 10);
      
      expect(createFn).toHaveBeenCalledTimes(5);
      expect(pool.getStats().available).toBe(5);
      expect(pool.getStats().inUse).toBe(0);
    });

    it('should set max size correctly', () => {
      pool = new ObjectPool(createFn, resetFn, 0, 100);
      expect(pool.getStats().maxSize).toBe(100);
    });

    it('should allow unlimited pool size with maxSize 0', () => {
      pool = new ObjectPool(createFn, resetFn, 0, 0);
      expect(pool.getStats().maxSize).toBe(0);
    });
  });

  describe('acquire', () => {
    beforeEach(() => {
      pool = new ObjectPool(createFn, resetFn, 3, 5);
      createFn.mockClear();
    });

    it('should return object from available pool', () => {
      const obj = pool.acquire();
      
      expect(obj).toBeDefined();
      expect(pool.getStats().available).toBe(2);
      expect(pool.getStats().inUse).toBe(1);
    });

    it('should create new object when pool empty but under max', () => {
      pool.acquire(); // 2 available
      pool.acquire(); // 1 available
      pool.acquire(); // 0 available
      createFn.mockClear();
      
      const obj = pool.acquire();
      
      expect(createFn).toHaveBeenCalledTimes(1);
      expect(obj).toBeDefined();
      expect(pool.getStats().inUse).toBe(4);
    });

    it('should return null when pool exhausted at max size', () => {
      // Acquire all 5 (3 initial + 2 max new)
      pool.acquire();
      pool.acquire();
      pool.acquire();
      pool.acquire();
      pool.acquire();
      
      const obj = pool.acquire();
      expect(obj).toBeNull();
    });

    it('should assign pool ID to objects', () => {
      const obj = pool.acquire();
      expect(obj._poolId).toBeDefined();
    });
  });

  describe('release', () => {
    beforeEach(() => {
      pool = new ObjectPool(createFn, resetFn, 3, 5);
    });

    it('should return object to available pool', () => {
      const obj = pool.acquire();
      pool.release(obj);
      
      expect(pool.getStats().available).toBe(3);
      expect(pool.getStats().inUse).toBe(0);
    });

    it('should reset object on release', () => {
      const obj = pool.acquire();
      obj.value = 100;
      
      pool.release(obj);
      expect(resetFn).toHaveBeenCalledWith(obj);
    });

    it('should warn when releasing object not from pool', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const foreignObj = { id: 999 };
      
      pool.release(foreignObj);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should allow re-acquiring released objects', () => {
      const obj1 = pool.acquire();
      pool.release(obj1);
      
      const obj2 = pool.acquire();
      expect(obj2._poolId).toBe(obj1._poolId);
    });
  });

  describe('releaseAll', () => {
    it('should release all active objects', () => {
      pool = new ObjectPool(createFn, resetFn, 5, 10);
      
      pool.acquire();
      pool.acquire();
      pool.acquire();
      
      pool.releaseAll();
      
      expect(pool.getStats().available).toBe(5);
      expect(pool.getStats().inUse).toBe(0);
    });
  });

  describe('getStats', () => {
    it('should return accurate pool statistics', () => {
      pool = new ObjectPool(createFn, resetFn, 10, 20);
      
      pool.acquire();
      pool.acquire();
      pool.acquire();
      
      const stats = pool.getStats();
      
      expect(stats.available).toBe(7);
      expect(stats.inUse).toBe(3);
      expect(stats.totalCreated).toBe(10);
      expect(stats.maxSize).toBe(20);
    });
  });

  describe('shrink', () => {
    it('should remove excess available objects', () => {
      pool = new ObjectPool(createFn, resetFn, 10, 20);
      
      pool.shrink(5);
      expect(pool.getStats().available).toBe(5);
    });

    it('should not affect in-use objects', () => {
      pool = new ObjectPool(createFn, resetFn, 10, 20);
      const obj = pool.acquire();
      
      pool.shrink(3);
      expect(pool.getStats().inUse).toBe(1);
    });
  });
});

describe('PoolManager', () => {
  let manager;

  beforeEach(() => {
    manager = new PoolManager();
  });

  describe('createPool', () => {
    it('should create and register a new pool', () => {
      const pool = manager.createPool(
        'test',
        () => ({}),
        () => {},
        5,
        10
      );
      
      expect(pool).toBeDefined();
      expect(manager.getPool('test')).toBe(pool);
    });
  });

  describe('acquire and release', () => {
    beforeEach(() => {
      manager.createPool('bullets', () => ({ x: 0 }), (b) => { b.x = 0; }, 5, 10);
    });

    it('should acquire from named pool', () => {
      const obj = manager.acquire('bullets');
      expect(obj).toBeDefined();
    });

    it('should release to named pool', () => {
      const obj = manager.acquire('bullets');
      manager.release('bullets', obj);
      
      const stats = manager.getAllStats();
      expect(stats.bullets.inUse).toBe(0);
    });

    it('should throw for unknown pool', () => {
      expect(() => manager.acquire('unknown')).toThrow('Pool \'unknown\' not found');
    });
  });

  describe('releaseAll', () => {
    it('should release all objects in all pools', () => {
      manager.createPool('pool1', () => ({}), () => {}, 5, 10);
      manager.createPool('pool2', () => ({}), () => {}, 5, 10);
      
      manager.acquire('pool1');
      manager.acquire('pool2');
      
      manager.releaseAll();
      
      const stats = manager.getAllStats();
      expect(stats.pool1.inUse).toBe(0);
      expect(stats.pool2.inUse).toBe(0);
    });
  });

  describe('getAllStats', () => {
    it('should return stats for all pools', () => {
      manager.createPool('enemies', () => ({}), () => {}, 10, 50);
      manager.createPool('projectiles', () => ({}), () => {}, 20, 100);
      
      const stats = manager.getAllStats();
      
      expect(stats.enemies).toBeDefined();
      expect(stats.projectiles).toBeDefined();
    });
  });
});
