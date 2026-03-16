/**
 * Unit tests for MathUtils utility functions
 */
import { describe, it, expect } from 'vitest';
import {
  generateUUID,
  clamp,
  lerp,
  inverseLerp,
  remap,
  distance,
  manhattanDistance,
  angleBetween,
  radiansToDegrees,
  degreesToRadians,
  normalizeAngle,
  randomInt,
  randomFloat,
  randomBoolean,
  randomElement,
  shuffleArray,
  weightedRandom,
  pointInRect,
  rectsOverlap,
  SeededRandom,
  smoothStep,
  smootherStep,
  snapToGrid,
  worldToGrid,
  gridToWorld,
} from '../src/utils/MathUtils';

describe('MathUtils', () => {
  describe('generateUUID', () => {
    it('should generate a valid UUID v4 format', () => {
      const uuid = generateUUID();
      expect(uuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
    });

    it('should generate unique UUIDs', () => {
      const uuid1 = generateUUID();
      const uuid2 = generateUUID();
      expect(uuid1).not.toBe(uuid2);
    });
  });

  describe('clamp', () => {
    it('should return value when within range', () => {
      expect(clamp(50, 0, 100)).toBe(50);
    });

    it('should return min when value is below range', () => {
      expect(clamp(-10, 0, 100)).toBe(0);
    });

    it('should return max when value is above range', () => {
      expect(clamp(150, 0, 100)).toBe(100);
    });

    it('should handle edge cases', () => {
      expect(clamp(0, 0, 100)).toBe(0);
      expect(clamp(100, 0, 100)).toBe(100);
    });
  });

  describe('lerp', () => {
    it('should interpolate between values', () => {
      expect(lerp(0, 100, 0.5)).toBe(50);
      expect(lerp(10, 20, 0.25)).toBe(12.5);
    });

    it('should return start when t=0', () => {
      expect(lerp(10, 20, 0)).toBe(10);
    });

    it('should return end when t=1', () => {
      expect(lerp(10, 20, 1)).toBe(20);
    });

    it('should clamp t value', () => {
      expect(lerp(0, 100, -0.5)).toBe(0);
      expect(lerp(0, 100, 1.5)).toBe(100);
    });
  });

  describe('inverseLerp', () => {
    it('should calculate interpolation factor', () => {
      expect(inverseLerp(0, 100, 50)).toBe(0.5);
      expect(inverseLerp(10, 20, 15)).toBe(0.5);
    });

    it('should return 0 when start equals end', () => {
      expect(inverseLerp(10, 10, 15)).toBe(0);
    });

    it('should clamp result to 0-1 range', () => {
      expect(inverseLerp(0, 100, -50)).toBe(0);
      expect(inverseLerp(0, 100, 150)).toBe(1);
    });
  });

  describe('remap', () => {
    it('should remap value from one range to another', () => {
      expect(remap(50, 0, 100, 0, 1)).toBe(0.5);
      expect(remap(0.5, 0, 1, 0, 255)).toBeCloseTo(127.5);
    });

    it('should handle different range directions', () => {
      expect(remap(75, 0, 100, -1, 1)).toBeCloseTo(0.5);
    });
  });

  describe('distance', () => {
    it('should calculate Euclidean distance', () => {
      expect(distance(0, 0, 3, 4)).toBe(5);
      expect(distance(0, 0, 0, 0)).toBe(0);
    });

    it('should be symmetric', () => {
      expect(distance(1, 2, 4, 6)).toBe(distance(4, 6, 1, 2));
    });
  });

  describe('manhattanDistance', () => {
    it('should calculate Manhattan distance', () => {
      expect(manhattanDistance(0, 0, 3, 4)).toBe(7);
      expect(manhattanDistance(0, 0, 0, 0)).toBe(0);
    });
  });

  describe('angleBetween', () => {
    it('should calculate angle between points', () => {
      expect(angleBetween(0, 0, 1, 0)).toBe(0);
      expect(angleBetween(0, 0, 0, 1)).toBe(Math.PI / 2);
      expect(angleBetween(0, 0, -1, 0)).toBe(Math.PI);
      expect(angleBetween(0, 0, 0, -1)).toBe(-Math.PI / 2);
    });
  });

  describe('angle conversion', () => {
    it('should convert radians to degrees', () => {
      expect(radiansToDegrees(Math.PI)).toBeCloseTo(180);
      expect(radiansToDegrees(Math.PI / 2)).toBeCloseTo(90);
    });

    it('should convert degrees to radians', () => {
      expect(degreesToRadians(180)).toBeCloseTo(Math.PI);
      expect(degreesToRadians(90)).toBeCloseTo(Math.PI / 2);
    });
  });

  describe('normalizeAngle', () => {
    it('should normalize angle to [0, 2*PI)', () => {
      expect(normalizeAngle(0)).toBe(0);
      expect(normalizeAngle(Math.PI)).toBeCloseTo(Math.PI);
      expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
      expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI);
    });
  });

  describe('randomInt', () => {
    it('should return integer within range', () => {
      for (let i = 0; i < 100; i++) {
        const result = randomInt(5, 10);
        expect(result).toBeGreaterThanOrEqual(5);
        expect(result).toBeLessThan(10);
        expect(Number.isInteger(result)).toBe(true);
      }
    });
  });

  describe('randomFloat', () => {
    it('should return float within range', () => {
      for (let i = 0; i < 100; i++) {
        const result = randomFloat(0, 1);
        expect(result).toBeGreaterThanOrEqual(0);
        expect(result).toBeLessThan(1);
      }
    });
  });

  describe('randomBoolean', () => {
    it('should return boolean', () => {
      const result = randomBoolean();
      expect(typeof result).toBe('boolean');
    });

    it('should respect probability', () => {
      // With probability 0, should always return false
      for (let i = 0; i < 10; i++) {
        expect(randomBoolean(0)).toBe(false);
      }
      // With probability 1, should always return true
      for (let i = 0; i < 10; i++) {
        expect(randomBoolean(1)).toBe(true);
      }
    });
  });

  describe('randomElement', () => {
    it('should return element from array', () => {
      const arr = [1, 2, 3, 4, 5];
      const result = randomElement(arr);
      expect(arr).toContain(result);
    });

    it('should return undefined for empty array', () => {
      expect(randomElement([])).toBeUndefined();
    });
  });

  describe('shuffleArray', () => {
    it('should shuffle array in place', () => {
      const arr = [1, 2, 3, 4, 5];
      const original = [...arr];
      shuffleArray(arr);
      expect(arr).toHaveLength(original.length);
      expect(arr.sort()).toEqual(original.sort());
    });
  });

  describe('weightedRandom', () => {
    it('should select item based on weights', () => {
      const items = ['rare', 'common'];
      const weights = [0, 100]; // Always select 'common'
      expect(weightedRandom(items, weights)).toBe('common');
    });

    it('should return undefined for empty arrays', () => {
      expect(weightedRandom([], [])).toBeUndefined();
    });

    it('should return undefined for mismatched arrays', () => {
      expect(weightedRandom([1, 2], [1])).toBeUndefined();
    });
  });

  describe('pointInRect', () => {
    it('should detect point inside rectangle', () => {
      expect(pointInRect(5, 5, 0, 0, 10, 10)).toBe(true);
    });

    it('should detect point outside rectangle', () => {
      expect(pointInRect(15, 15, 0, 0, 10, 10)).toBe(false);
    });

    it('should handle edge points', () => {
      expect(pointInRect(0, 0, 0, 0, 10, 10)).toBe(true);
      expect(pointInRect(10, 10, 0, 0, 10, 10)).toBe(true);
    });
  });

  describe('rectsOverlap', () => {
    it('should detect overlapping rectangles', () => {
      expect(rectsOverlap(0, 0, 10, 10, 5, 5, 10, 10)).toBe(true);
    });

    it('should detect non-overlapping rectangles', () => {
      expect(rectsOverlap(0, 0, 10, 10, 20, 20, 10, 10)).toBe(false);
    });

    it('should handle adjacent rectangles', () => {
      expect(rectsOverlap(0, 0, 10, 10, 10, 10, 10, 10)).toBe(false);
    });
  });

  describe('SeededRandom', () => {
    it('should produce deterministic results with same seed', () => {
      const rng1 = new SeededRandom(12345);
      const rng2 = new SeededRandom(12345);
      
      expect(rng1.next()).toBe(rng2.next());
      expect(rng1.nextInt(0, 100)).toBe(rng2.nextInt(0, 100));
    });

    it('should produce different results with different seeds', () => {
      const rng1 = new SeededRandom(12345);
      const rng2 = new SeededRandom(54321);
      
      expect(rng1.next()).not.toBe(rng2.next());
    });

    it('should allow seed reset', () => {
      const rng = new SeededRandom(12345);
      const val1 = rng.next();
      rng.setSeed(12345);
      const val2 = rng.next();
      expect(val1).toBe(val2);
    });
  });

  describe('smoothStep', () => {
    it('should return 0 at edge0', () => {
      expect(smoothStep(0, 1, 0)).toBe(0);
    });

    it('should return 1 at edge1', () => {
      expect(smoothStep(0, 1, 1)).toBe(1);
    });

    it('should return ~0.5 at midpoint', () => {
      expect(smoothStep(0, 1, 0.5)).toBeCloseTo(0.5);
    });
  });

  describe('snapToGrid', () => {
    it('should snap value to nearest grid point', () => {
      expect(snapToGrid(37, 32)).toBe(32);
      expect(snapToGrid(50, 32)).toBe(64);
      expect(snapToGrid(32, 32)).toBe(32);
    });
  });

  describe('worldToGrid', () => {
    it('should convert world to grid coordinates', () => {
      const result = worldToGrid(100, 150, 32);
      expect(result.gridX).toBe(3);
      expect(result.gridY).toBe(4);
    });
  });

  describe('gridToWorld', () => {
    it('should convert grid to world coordinates (tile center)', () => {
      const result = gridToWorld(3, 4, 32);
      expect(result.worldX).toBe(112); // 3*32 + 16
      expect(result.worldY).toBe(144); // 4*32 + 16
    });
  });
});
