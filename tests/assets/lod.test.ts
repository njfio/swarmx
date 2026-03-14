/**
 * Ninja Dungeon RL - LOD System Tests
 * 
 * Tests for the Level of Detail (LOD) system including:
 * - LOD level definitions
 * - Cache statistics
 * - Basic functionality
 * 
 * @module tests/assets/lod.test
 */

import {
  LODLevel,
  getLODStats,
  clearLODCache
} from '@assets/lod';

describe('LOD System', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearLODCache();
  });

  describe('LODLevel Enum', () => {
    it('should define PREVIEW level (0)', () => {
      expect(LODLevel.PREVIEW).toBe(0);
    });

    it('should define NORMAL level (1)', () => {
      expect(LODLevel.NORMAL).toBe(1);
    });

    it('should define HIGH level (2)', () => {
      expect(LODLevel.HIGH).toBe(2);
    });
  });

  describe('LOD Cache Stats', () => {
    it('should return initial stats', () => {
      const stats = getLODStats();
      
      expect(stats).toHaveProperty('totalCached');
      expect(stats).toHaveProperty('previewLoaded');
      expect(stats).toHaveProperty('normalLoaded');
      expect(stats).toHaveProperty('highLoaded');
      expect(stats).toHaveProperty('loading');
    });

    it('should have numeric values', () => {
      const stats = getLODStats();
      
      expect(typeof stats.totalCached).toBe('number');
      expect(typeof stats.previewLoaded).toBe('number');
      expect(typeof stats.normalLoaded).toBe('number');
      expect(typeof stats.highLoaded).toBe('number');
      expect(typeof stats.loading).toBe('number');
    });

    it('should start with zero cached sprites', () => {
      const stats = getLODStats();
      expect(stats.totalCached).toBe(0);
    });

    it('should start with zero loading sprites', () => {
      const stats = getLODStats();
      expect(stats.loading).toBe(0);
    });
  });

  describe('clearLODCache', () => {
    it('should clear all cached sprites', () => {
      clearLODCache();
      
      const stats = getLODStats();
      expect(stats.totalCached).toBe(0);
    });

    it('should reset loading queue', () => {
      clearLODCache();
      
      const stats = getLODStats();
      expect(stats.loading).toBe(0);
    });
  });
});
