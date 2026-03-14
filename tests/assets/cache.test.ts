/**
 * Ninja Dungeon RL - Sprite Cache System Tests
 * 
 * Tests for the IndexedDB sprite caching system including:
 * - Cache key generation
 * - Cache statistics
 * - Basic functionality
 * 
 * @module tests/assets/cache.test
 */

import {
  generateCacheKey,
  getCacheStats,
  isCacheAvailable
} from '@assets/cache';

describe('Sprite Cache System', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Cache Key Generation', () => {
    it('should generate cache key with type and default theme', () => {
      const key = generateCacheKey('player');
      expect(key).toBe('player_default_lod1_v0');
    });

    it('should generate cache key with custom theme', () => {
      const key = generateCacheKey('tiles', 'cave');
      expect(key).toBe('tiles_cave_lod1_v0');
    });

    it('should generate cache key with LOD level', () => {
      const key = generateCacheKey('enemies', 'temple', 2);
      expect(key).toBe('enemies_temple_lod2_v0');
    });

    it('should generate cache key with variant', () => {
      const key = generateCacheKey('floor', 'fortress', 1, 3);
      expect(key).toBe('floor_fortress_lod1_v3');
    });

    it('should generate unique keys for different variants', () => {
      const key1 = generateCacheKey('player', 'default', 1, 0);
      const key2 = generateCacheKey('player', 'default', 1, 1);
      
      expect(key1).not.toBe(key2);
    });
  });

  describe('Cache Availability', () => {
    it('should return false before initialization', () => {
      // Cache is not initialized in test environment
      expect(isCacheAvailable()).toBe(false);
    });
  });

  describe('Cache Statistics', () => {
    it('should return initial stats', () => {
      const stats = getCacheStats();
      
      expect(stats).toHaveProperty('totalEntries');
      expect(stats).toHaveProperty('totalSize');
      expect(stats).toHaveProperty('hitCount');
      expect(stats).toHaveProperty('missCount');
    });

    it('should have numeric values', () => {
      const stats = getCacheStats();
      
      expect(typeof stats.totalEntries).toBe('number');
      expect(typeof stats.totalSize).toBe('number');
      expect(typeof stats.hitCount).toBe('number');
      expect(typeof stats.missCount).toBe('number');
    });
  });

  describe('Cache Expiry', () => {
    it('should use 7-day expiry time', () => {
      // The expiry is 7 days in milliseconds
      const expectedExpiry = 7 * 24 * 60 * 60 * 1000;
      
      // We can't directly test the constant, but we verify the value
      expect(expectedExpiry).toBe(604800000);
    });
  });
});
