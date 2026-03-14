/**
 * Ninja Dungeon RL - Validation Cache Tests
 * 
 * Tests for the validation caching system with TTL and LRU eviction.
 */

import {
  ValidationCache,
  getValidationCache,
  resetValidationCache,
  validateDungeonCached,
  DEFAULT_VALIDATION_CACHE_CONFIG
} from '@dungeon/validation-cache';
import { generateDungeon } from '@dungeon/generator';
import { DungeonState } from '@types/index';

describe('Validation Cache', () => {
  let cache: ValidationCache;
  
  beforeEach(() => {
    cache = new ValidationCache({ maxSize: 10, ttlMs: 1000, enableStats: true });
  });
  
  afterEach(() => {
    cache.destroy();
    resetValidationCache();
  });
  
  describe('Basic Operations', () => {
    it('should start empty', () => {
      expect(cache.size).toBe(0);
      expect(cache.isEmpty).toBe(true);
    });
    
    it('should store and retrieve validation results', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      const result = cache.validateWithCache(dungeon);
      
      expect(result).toBeDefined();
      expect(result.valid).toBe(true);
      expect(cache.size).toBe(1);
    });
    
    it('should return cached results on subsequent calls', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // First call - cache miss
      const result1 = cache.validateWithCache(dungeon);
      const stats1 = cache.getStats();
      
      // Second call - cache hit
      const result2 = cache.validateWithCache(dungeon);
      const stats2 = cache.getStats();
      
      expect(result1.valid).toBe(result2.valid);
      expect(stats2.hits).toBe(stats1.hits + 1);
    });
    
    it('should generate consistent hashes for same dungeon', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      const hash1 = cache.generateHash(dungeon);
      const hash2 = cache.generateHash(dungeon);
      
      expect(hash1).toBe(hash2);
    });
    
    it('should generate different hashes for different dungeons', () => {
      const dungeon1 = generateDungeon({ width: 51, height: 51, seed: 42 });
      const dungeon2 = generateDungeon({ width: 51, height: 51, seed: 43 });
      
      const hash1 = cache.generateHash(dungeon1);
      const hash2 = cache.generateHash(dungeon2);
      
      expect(hash1).not.toBe(hash2);
    });
  });
  
  describe('Cache Invalidation', () => {
    it('should invalidate when dungeon changes', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Cache the result
      cache.validateWithCache(dungeon);
      expect(cache.size).toBe(1);
      
      // Modify the dungeon - change sampled tiles
      dungeon.tiles[0] = 5;  // Change a sampled tile (index 0)
      dungeon.tiles[dungeon.tiles.length - 1] = 5;  // Change another sampled tile
      dungeon.tiles[Math.floor(dungeon.tiles.length / 2)] = 5;  // Center tile
      
      // Should not find cached result for modified dungeon
      const cached = cache.get(dungeon);
      expect(cached).toBeNull();
    });
    
    it('should track dungeon changes via hasChanged', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // First call - always reports changed
      expect(cache.hasChanged('session1', dungeon)).toBe(true);
      
      // Second call - same dungeon, no change
      expect(cache.hasChanged('session1', dungeon)).toBe(false);
      
      // Modify sampled tiles
      dungeon.tiles[0] = 5;
      dungeon.tiles[dungeon.tiles.length - 1] = 5;
      dungeon.tiles[Math.floor(dungeon.tiles.length / 2)] = 5;
      
      // Should detect change
      expect(cache.hasChanged('session1', dungeon)).toBe(true);
    });
    
    it('should invalidate all cached results', () => {
      // Cache multiple dungeons
      for (let i = 0; i < 5; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        cache.validateWithCache(dungeon);
      }
      
      expect(cache.size).toBe(5);
      
      cache.invalidateAll();
      
      expect(cache.size).toBe(0);
    });
  });
  
  describe('TTL Expiration', () => {
    it('should respect TTL expiration', async () => {
      const shortCache = new ValidationCache({ ttlMs: 50, enableStats: true });
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      shortCache.validateWithCache(dungeon);
      
      // Should be cached immediately
      expect(shortCache.get(dungeon)).not.toBeNull();
      
      // Wait for TTL to expire
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Should be expired
      expect(shortCache.get(dungeon)).toBeNull();
      
      shortCache.destroy();
    });
  });
  
  describe('LRU Eviction', () => {
    it('should evict least recently used entries when full', () => {
      const smallCache = new ValidationCache({ maxSize: 2, enableStats: true });
      
      // Add 2 entries
      for (let i = 0; i < 2; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        smallCache.validateWithCache(dungeon);
      }
      
      expect(smallCache.size).toBe(2);
      
      // Access first entry to make it recently used
      const firstDungeon = generateDungeon({ width: 51, height: 51, seed: 0 });
      smallCache.get(firstDungeon);
      
      // Add a 3rd entry - should evict the second entry (LRU)
      const thirdDungeon = generateDungeon({ width: 51, height: 51, seed: 2 });
      smallCache.validateWithCache(thirdDungeon);
      
      expect(smallCache.size).toBe(2);
      
      const stats = smallCache.getStats();
      expect(stats.evictions).toBe(1);
      
      smallCache.destroy();
    });
  });
  
  describe('Statistics', () => {
    it('should track cache hits and misses', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Miss - first validation
      cache.validateWithCache(dungeon);
      const stats1 = cache.getStats();
      expect(stats1.misses).toBe(1);
      
      // Hit - second validation of same dungeon
      cache.validateWithCache(dungeon);
      const stats2 = cache.getStats();
      expect(stats2.hits).toBe(1);
      expect(stats2.misses).toBe(1);
      expect(stats2.hitRate).toBe(0.5);
    });
    
    it('should track saved validation time', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // First call - full validation
      cache.validateWithCache(dungeon);
      
      // Second call - cache hit (saves time)
      cache.validateWithCache(dungeon);
      
      const stats = cache.getStats();
      expect(stats.savedTimeMs).toBeGreaterThan(0);
    });
    
    it('should track average validation time', () => {
      // Validate multiple dungeons
      for (let i = 0; i < 5; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        cache.validateWithCache(dungeon);
      }
      
      const stats = cache.getStats();
      expect(stats.avgValidationTime).toBeGreaterThan(0);
    });
  });
  
  describe('Cleanup', () => {
    it('should clean up expired entries', async () => {
      const shortCache = new ValidationCache({ ttlMs: 50, enableStats: true });
      
      // Cache 3 dungeons
      for (let i = 0; i < 3; i++) {
        const dungeon = generateDungeon({ width: 51, height: 51, seed: i });
        shortCache.validateWithCache(dungeon);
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
      const cache1 = getValidationCache();
      const cache2 = getValidationCache();
      
      expect(cache1).toBe(cache2);
    });
    
    it('should reset global cache', () => {
      const cache1 = getValidationCache();
      resetValidationCache();
      const cache2 = getValidationCache();
      
      expect(cache1).not.toBe(cache2);
    });
    
    it('should work with validateDungeonCached function', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // First call - cache miss
      const result1 = validateDungeonCached(dungeon);
      
      // Second call - cache hit
      const result2 = validateDungeonCached(dungeon);
      
      expect(result1.valid).toBe(result2.valid);
      expect(result1.metrics.floodFillSize).toBe(result2.metrics.floodFillSize);
    });
  });
  
  describe('Performance', () => {
    it('should significantly speed up repeated validations', () => {
      const dungeon = generateDungeon({ width: 51, height: 51, seed: 42 });
      
      // Time uncached validation
      const uncachedStart = performance.now();
      for (let i = 0; i < 100; i++) {
        // Simulate cache miss by using new cache each time
        const tempCache = new ValidationCache({ enableStats: true });
        tempCache.validateWithCache(dungeon);
        tempCache.destroy();
      }
      const uncachedTime = performance.now() - uncachedStart;
      
      // Time cached validation
      const cachedStart = performance.now();
      for (let i = 0; i < 100; i++) {
        cache.validateWithCache(dungeon);
      }
      const cachedTime = performance.now() - cachedStart;
      
      // Cached should be significantly faster
      expect(cachedTime).toBeLessThan(uncachedTime * 0.5); // At least 50% faster
      
      const stats = cache.getStats();
      expect(stats.hits).toBe(99); // 99 hits (first was a miss)
    });
  });
});
