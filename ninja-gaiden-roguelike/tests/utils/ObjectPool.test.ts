/**
 * ObjectPool Tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ObjectPool, PoolManager, PoolStats, Factory, Reset, PoolConfig } from '@/utils/ObjectPool';

describe('ObjectPool', () => {
  let pool: ObjectPool<{ x: number; y: number }>;
  let createdCount: number;

  beforeEach(() => {
    createdCount = 0;
    pool = new ObjectPool({
      factory: () => {
        createdCount++;
        return { x: 0, y: 0 };
      },
      reset: (obj) => {
        obj.x = 0;
        obj.y = 0;
      },
      initialSize: 5,
      maxSize: 20,
      autoGrow: true,
      growthStep: 5
    });
  });

  describe('initialization', () => {
    it('should pre-allocate initial objects', () => {
      expect(createdCount).toBe(5);
      expect(pool.availableCount).toBe(5);
      expect(pool.inUseCount).toBe(0);
    });
  });

  describe('acquire', () => {
    it('should return an object from the pool', () => {
      const obj = pool.acquire();
      expect(obj).toBeDefined();
      expect(obj.x).toBe(0);
      expect(obj.y).toBe(0);
    });

    it('should reduce available count', () => {
      pool.acquire();
      expect(pool.availableCount).toBe(4);
      expect(pool.inUseCount).toBe(1);
    });

    it('should create new object when pool is empty and autoGrow is true', () => {
      const initialCount = createdCount;
      for (let i = 0; i < 6; i++) {
        pool.acquire();
      }
      expect(createdCount).toBeGreaterThan(initialCount);
    });

    it('should reset object before returning', () => {
      const obj = pool.acquire();
      obj.x = 100;
      obj.y = 200;
      pool.release(obj);
      
      const obj2 = pool.acquire();
      expect(obj2.x).toBe(0);
      expect(obj2.y).toBe(0);
    });
  });

  describe('release', () => {
    it('should return object to pool', () => {
      const obj = pool.acquire();
      pool.release(obj);
      expect(pool.availableCount).toBe(5);
      expect(pool.inUseCount).toBe(0);
    });

    it('should warn if object not from pool', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const obj = { x: 0, y: 0 };
      pool.release(obj);
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('should warn if object not in use', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const obj = pool.acquire();
      pool.release(obj);
      pool.release(obj); // Release again
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  describe('releaseAll', () => {
    it('should release all in-use objects', () => {
      pool.acquire();
      pool.acquire();
      pool.acquire();
      pool.releaseAll();
      expect(pool.inUseCount).toBe(0);
    });
  });

  describe('prewarm', () => {
    it('should add more objects to pool', () => {
      const initialSize = pool.size;
      pool.prewarm(10);
      expect(pool.size).toBeGreaterThan(initialSize);
    });

    it('should respect maxSize', () => {
      const smallPool = new ObjectPool({
        factory: () => ({ id: 1 }),
        maxSize: 10
      });
      smallPool.prewarm(20);
      expect(smallPool.size).toBeLessThanOrEqual(10);
    });
  });

  describe('trim', () => {
    it('should remove unused objects', () => {
      pool.prewarm(10);
      const initialSize = pool.size;
      const removed = pool.trim(initialSize - 3);
      expect(removed).toBeGreaterThan(0);
      expect(pool.size).toBe(initialSize - removed);
    });

    it('should not remove in-use objects', () => {
      const obj = pool.acquire();
      const initialSize = pool.size;
      pool.trim(1);
      expect(pool.size).toBeGreaterThanOrEqual(1);
      expect(pool.inUseCount).toBe(1);
    });
  });

  describe('stats', () => {
    it('should track statistics', () => {
      pool.acquire();
      pool.acquire();
      pool.releaseAll();
      
      const stats = pool.getStats();
      expect(stats.totalAcquired).toBe(2);
      expect(stats.totalReleased).toBe(2);
    });

    it('should track peak usage', () => {
      pool.acquire();
      pool.acquire();
      pool.acquire();
      pool.releaseAll();
      pool.acquire();
      
      const stats = pool.getStats();
      expect(stats.peakUsage).toBe(3);
    });

    it('should calculate utilization rate', () => {
      pool.acquire();
      pool.acquire();
      
      const stats = pool.getStats();
      expect(stats.utilizationRate).toBeGreaterThan(0);
      expect(stats.utilizationRate).toBeLessThanOrEqual(1);
    });
  });

  describe('clear', () => {
    it('should remove all objects', () => {
      pool.acquire();
      pool.clear();
      expect(pool.size).toBe(0);
      expect(pool.availableCount).toBe(0);
      expect(pool.inUseCount).toBe(0);
    });
  });

  describe('properties', () => {
    it('should return correct size', () => {
      expect(pool.size).toBe(5);
    });

    it('should return isEmpty status', () => {
      expect(pool.isEmpty).toBe(false);
      for (let i = 0; i < 5; i++) {
        pool.acquire();
      }
      expect(pool.isEmpty).toBe(true);
    });
  });

  describe('iterators', () => {
    it('should iterate over all objects', () => {
      const objects = [...pool];
      expect(objects.length).toBe(5);
    });

    it('should iterate over in-use objects', () => {
      pool.acquire();
      pool.acquire();
      const inUse = [...pool.inUse()];
      expect(inUse.length).toBe(2);
    });

    it('should iterate over available objects', () => {
      pool.acquire();
      const available = [...pool.available()];
      expect(available.length).toBe(4);
    });
  });
});

describe('PoolManager', () => {
  let manager: PoolManager;

  beforeEach(() => {
    manager = new PoolManager();
  });

  it('should register pools', () => {
    const pool = manager.register('test', {
      factory: () => ({ id: 1 }),
      initialSize: 5
    });
    
    expect(manager.get('test')).toBe(pool);
    expect(pool.size).toBe(5);
  });

  it('should acquire from named pool', () => {
    manager.register('test', {
      factory: () => ({ id: 1 }),
      initialSize: 5
    });
    
    const obj = manager.acquire('test');
    expect(obj).toBeDefined();
    expect(obj?.id).toBe(1);
  });

  it('should release to named pool', () => {
    manager.register('test', {
      factory: () => ({ id: 1 }),
      initialSize: 5
    });
    
    const obj = manager.acquire('test');
    if (obj) {
      manager.release('test', obj);
      const stats = manager.get('test')?.getStats();
      expect(stats?.inUse).toBe(0);
    }
  });

  it('should get all stats', () => {
    manager.register('pool1', { factory: () => ({ id: 1 }), initialSize: 5 });
    manager.register('pool2', { factory: () => ({ id: 2 }), initialSize: 3 });
    
    const stats = manager.getAllStats();
    expect(stats.size).toBe(2);
    expect(stats.has('pool1')).toBe(true);
    expect(stats.has('pool2')).toBe(true);
  });

  it('should release all', () => {
    manager.register('pool1', { factory: () => ({ id: 1 }), initialSize: 5 });
    manager.register('pool2', { factory: () => ({ id: 2 }), initialSize: 3 });
    
    manager.acquire('pool1');
    manager.acquire('pool2');
    manager.releaseAll();
    
    const stats1 = manager.get('pool1')?.getStats();
    const stats2 = manager.get('pool2')?.getStats();
    expect(stats1?.inUse).toBe(0);
    expect(stats2?.inUse).toBe(0);
  });

  it('should clear all', () => {
    manager.register('pool1', { factory: () => ({ id: 1 }), initialSize: 5 });
    manager.register('pool2', { factory: () => ({ id: 2 }), initialSize: 3 });
    
    manager.clearAll();
    expect(manager.get('pool1')).toBeUndefined();
    expect(manager.get('pool2')).toBeUndefined();
  });
});

describe('GamePools', () => {
  it('should have expected pool names', async () => {
    const { GamePools } = await import('@/utils/ObjectPool');
    expect(GamePools.PROJECTILES).toBe('projectiles');
    expect(GamePools.PARTICLES).toBe('particles');
    expect(GamePools.ENEMIES).toBe('enemies');
    expect(GamePools.ITEMS).toBe('items');
    expect(GamePools.DAMAGE_NUMBERS).toBe('damageNumbers');
  });
});