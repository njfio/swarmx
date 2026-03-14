/**
 * Ninja Dungeon RL - Path Cache Tests
 * 
 * Tests for the path caching system with TTL and LRU eviction.
 */

import {
  PathCache,
  getPathCache,
  resetPathCache,
  DEFAULT_PATH_CACHE_CONFIG
} from '@dungeon/path-cache';
import { generateDungeon } from '@dungeon/generator';
import { Point } from '@types/index';

describe('Path Cache', () => {
  let cache: PathCache;
  
  beforeEach(() => {
    cache = new PathCache({ maxSize: 10, ttlMs: 1000, enableStats: true });
  });
  
  afterEach(() => {
    cache.destroy();
    resetPathCache();
  });
  
  describe('Basic Operations', () => {
    it('should start empty', () => {
      expect(cache.size).toBe(0);
      expect(cache.isEmpty).toBe(true);
    });
    
    it('should store and retrieve paths', () => {
      const start: Point = { x: 10, y: 10 };
      const end: Point = { x: 20, y: 20 };
      const result = {
        path: [start, end],
        cost: 20,
        nodesExplored: 100,
        success: true
      };
      
      cache.set(start, end, result);
      
      expect(cache.size).toBe(1);
      expect(cache.isEmpty).toBe(false);
    });
    
    it('should generate consistent cache keys', () => {
      const start: Point = { x: 5, y: 5 };
      const end: Point = { x: 15, y: 15 };
      const result = {
        path: [start, end],
        cost: 20,
        nodesExplored: 50,
        success: true
      };
      
      cache.set(start, end, result);
      
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const cached = cache.get(start, end, dungeon);
      
      expect(cached).not.toBeNull();
      expect(cached?.path).toEqual(result.path);
    });
  });
  
  describe('Cache Validation', () => {
    it('should invalidate paths when tiles change', () => {
      const start: Point = { x: 10, y: 10 };
      const end: Point = { x: 20, y: 20 };
      const result = {
        path: [start, end, { x: 15, y: 15 }],
        cost: 20,
        nodesExplored: 50,
        success: true
      };
      
      cache.set(start, end, result);
      
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Make a tile in the path a wall
      dungeon.tiles[15 * dungeon.width + 15] = 2; // WALL_TOP
      
      const cached = cache.get(start, end, dungeon);
      
      expect(cached).toBeNull(); // Should be invalidated
    });
    
    it('should respect TTL expiration', async () => {
      const shortCache = new PathCache({ ttlMs: 50, enableStats: true });
      const start: Point = { x: 10, y: 10 };
      const end: Point = { x: 20, y: 20 };
      const result = {
        path: [start, { x: 15, y: 15 }, end],
        cost: 10,
        nodesExplored: 20,
        success: true
      };
      
      // Create a dungeon with those positions as walkable
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      // Make sure path tiles are walkable
      dungeon.tiles[10 * dungeon.width + 10] = 1; // FLOOR
      dungeon.tiles[15 * dungeon.width + 15] = 1; // FLOOR
      dungeon.tiles[20 * dungeon.width + 20] = 1; // FLOOR
      
      shortCache.set(start, end, result);
      
      // Should be available immediately
      expect(shortCache.get(start, end, dungeon)).not.toBeNull();
      
      // Wait for TTL to expire
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Should be expired now
      expect(shortCache.get(start, end, dungeon)).toBeNull();
      
      shortCache.destroy();
    });
  });
  
  describe('LRU Eviction', () => {
    it('should evict least recently used entries when full', () => {
      const smallCache = new PathCache({ maxSize: 3, enableStats: true });
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Set path tiles as walkable
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 40; x++) {
          dungeon.tiles[y * dungeon.width + x] = 1; // FLOOR
        }
      }
      
      // Add 3 entries
      for (let i = 0; i < 3; i++) {
        const start: Point = { x: i * 10, y: 0 };
        const end: Point = { x: i * 10 + 5, y: 5 };
        smallCache.set(start, end, {
          path: [start, end],
          cost: 10,
          nodesExplored: 20,
          success: true
        });
      }
      
      expect(smallCache.size).toBe(3);
      
      // Access the first entry to make it recently used
      smallCache.get({ x: 0, y: 0 }, { x: 5, y: 5 }, dungeon);
      
      // Add a 4th entry - should evict the second entry (LRU)
      const newStart: Point = { x: 30, y: 0 };
      const newEnd: Point = { x: 35, y: 5 };
      smallCache.set(newStart, newEnd, {
        path: [newStart, newEnd],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      expect(smallCache.size).toBe(3);
      
      const stats = smallCache.getStats();
      expect(stats.evictions).toBe(1);
      
      smallCache.destroy();
    });
  });
  
  describe('Invalidation', () => {
    it('should invalidate all paths', () => {
      for (let i = 0; i < 5; i++) {
        const start: Point = { x: i * 10, y: 0 };
        const end: Point = { x: i * 10 + 5, y: 5 };
        cache.set(start, end, {
          path: [start, end],
          cost: 10,
          nodesExplored: 20,
          success: true
        });
      }
      
      expect(cache.size).toBe(5);
      
      cache.invalidateAll();
      
      expect(cache.size).toBe(0);
    });
    
    it('should invalidate paths through a specific tile', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Add paths that go through tile (15, 15)
      cache.set({ x: 0, y: 0 }, { x: 30, y: 30 }, {
        path: [{ x: 0, y: 0 }, { x: 15, y: 15 }, { x: 30, y: 30 }],
        cost: 30,
        nodesExplored: 50,
        success: true
      });
      
      cache.set({ x: 10, y: 10 }, { x: 20, y: 20 }, {
        path: [{ x: 10, y: 10 }, { x: 15, y: 15 }, { x: 20, y: 20 }],
        cost: 10,
        nodesExplored: 30,
        success: true
      });
      
      // Add a path that doesn't go through (15, 15)
      cache.set({ x: 40, y: 40 }, { x: 45, y: 45 }, {
        path: [{ x: 40, y: 40 }, { x: 45, y: 45 }],
        cost: 5,
        nodesExplored: 10,
        success: true
      });
      
      expect(cache.size).toBe(3);
      
      cache.invalidatePathsThroughTile(15, 15);
      
      expect(cache.size).toBe(1); // Only the non-overlapping path should remain
    });
    
    it('should invalidate paths from a specific start', () => {
      cache.set({ x: 0, y: 0 }, { x: 10, y: 10 }, {
        path: [{ x: 0, y: 0 }, { x: 10, y: 10 }],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      cache.set({ x: 0, y: 0 }, { x: 20, y: 20 }, {
        path: [{ x: 0, y: 0 }, { x: 20, y: 20 }],
        cost: 20,
        nodesExplored: 40,
        success: true
      });
      
      cache.set({ x: 30, y: 30 }, { x: 40, y: 40 }, {
        path: [{ x: 30, y: 30 }, { x: 40, y: 40 }],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      expect(cache.size).toBe(3);
      
      cache.invalidatePathsFrom({ x: 0, y: 0 });
      
      expect(cache.size).toBe(1); // Only the path from (30,30) should remain
    });
    
    it('should invalidate paths to a specific end', () => {
      cache.set({ x: 0, y: 0 }, { x: 10, y: 10 }, {
        path: [{ x: 0, y: 0 }, { x: 10, y: 10 }],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      cache.set({ x: 20, y: 20 }, { x: 10, y: 10 }, {
        path: [{ x: 20, y: 20 }, { x: 10, y: 10 }],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      cache.set({ x: 30, y: 30 }, { x: 40, y: 40 }, {
        path: [{ x: 30, y: 30 }, { x: 40, y: 40 }],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      expect(cache.size).toBe(3);
      
      cache.invalidatePathsTo({ x: 10, y: 10 });
      
      expect(cache.size).toBe(1); // Only the path to (40,40) should remain
    });
  });
  
  describe('Statistics', () => {
    it('should track cache hits and misses', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const start: Point = { x: 10, y: 10 };
      const end: Point = { x: 20, y: 20 };
      
      // Make sure path tiles are walkable
      dungeon.tiles[10 * dungeon.width + 10] = 1; // FLOOR
      dungeon.tiles[15 * dungeon.width + 15] = 1; // FLOOR
      dungeon.tiles[20 * dungeon.width + 20] = 1; // FLOOR
      
      // Miss
      cache.get(start, end, dungeon);
      
      // Set
      cache.set(start, end, {
        path: [start, { x: 15, y: 15 }, end],
        cost: 10,
        nodesExplored: 20,
        success: true
      });
      
      // Hit
      cache.get(start, end, dungeon);
      
      const stats = cache.getStats();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBe(0.5);
    });
    
    it('should track evictions', () => {
      const smallCache = new PathCache({ maxSize: 2, enableStats: true });
      
      for (let i = 0; i < 5; i++) {
        smallCache.set({ x: i * 10, y: 0 }, { x: i * 10 + 5, y: 5 }, {
          path: [{ x: i * 10, y: 0 }, { x: i * 10 + 5, y: 5 }],
          cost: 5,
          nodesExplored: 10,
          success: true
        });
      }
      
      const stats = smallCache.getStats();
      expect(stats.evictions).toBe(3); // 5 added, capacity 2, so 3 evictions
      
      smallCache.destroy();
    });
  });
  
  describe('Cleanup', () => {
    it('should clean up expired entries', async () => {
      const shortCache = new PathCache({ ttlMs: 50, enableStats: true });
      
      for (let i = 0; i < 3; i++) {
        shortCache.set({ x: i * 10, y: 0 }, { x: i * 10 + 5, y: 5 }, {
          path: [{ x: i * 10, y: 0 }, { x: i * 10 + 5, y: 5 }],
          cost: 5,
          nodesExplored: 10,
          success: true
        });
      }
      
      expect(shortCache.size).toBe(3);
      
      // Wait for TTL to expire
      await new Promise(resolve => setTimeout(resolve, 100));
      
      shortCache.cleanup();
      
      expect(shortCache.size).toBe(0);
      
      shortCache.destroy();
    });
  });
  
  describe('Global Cache', () => {
    it('should provide a global singleton cache', () => {
      const cache1 = getPathCache();
      const cache2 = getPathCache();
      
      expect(cache1).toBe(cache2);
    });
    
    it('should reset global cache', () => {
      const cache1 = getPathCache();
      resetPathCache();
      const cache2 = getPathCache();
      
      expect(cache1).not.toBe(cache2);
    });
  });
});
