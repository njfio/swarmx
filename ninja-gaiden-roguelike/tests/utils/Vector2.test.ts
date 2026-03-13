/**
 * Vector2 Unit Tests
 */

import { describe, it, expect } from 'vitest';
import { Vector2 } from '../../src/utils/Vector2';

describe('Vector2', () => {
  describe('constructor and static methods', () => {
    it('should create vector with default values', () => {
      const v = new Vector2();
      expect(v.x).toBe(0);
      expect(v.y).toBe(0);
    });

    it('should create vector with given values', () => {
      const v = new Vector2(3, 4);
      expect(v.x).toBe(3);
      expect(v.y).toBe(4);
    });

    it('should have static zero vector', () => {
      const v = Vector2.zero;
      expect(v.x).toBe(0);
      expect(v.y).toBe(0);
    });

    it('should have static one vector', () => {
      const v = Vector2.one;
      expect(v.x).toBe(1);
      expect(v.y).toBe(1);
    });

    it('should have directional vectors', () => {
      expect(Vector2.up).toEqual(new Vector2(0, -1));
      expect(Vector2.down).toEqual(new Vector2(0, 1));
      expect(Vector2.left).toEqual(new Vector2(-1, 0));
      expect(Vector2.right).toEqual(new Vector2(1, 0));
    });

    it('should create vector from angle', () => {
      const v = Vector2.fromAngle(0, 5);
      expect(v.x).toBeCloseTo(5);
      expect(v.y).toBeCloseTo(0);
    });

    it('should create vector from angle with default magnitude', () => {
      const v = Vector2.fromAngle(Math.PI / 2);
      expect(v.x).toBeCloseTo(0);
      expect(v.y).toBeCloseTo(1);
    });

    it('should parse vector from string', () => {
      const v = Vector2.parse('3.5, 4.2');
      expect(v.x).toBeCloseTo(3.5);
      expect(v.y).toBeCloseTo(4.2);
    });

    it('should return zero vector for invalid parse', () => {
      const v = Vector2.parse('invalid');
      expect(v.x).toBe(0);
      expect(v.y).toBe(0);
    });

    it('should create vector from object', () => {
      const v = Vector2.fromObject({ x: 10, y: 20 });
      expect(v.x).toBe(10);
      expect(v.y).toBe(20);
    });
  });

  describe('immutable operations', () => {
    it('should add vectors', () => {
      const a = new Vector2(1, 2);
      const b = new Vector2(3, 4);
      const result = a.add(b);
      expect(result.x).toBe(4);
      expect(result.y).toBe(6);
      expect(a.x).toBe(1); // Original unchanged
    });

    it('should subtract vectors', () => {
      const a = new Vector2(5, 7);
      const b = new Vector2(2, 3);
      const result = a.subtract(b);
      expect(result.x).toBe(3);
      expect(result.y).toBe(4);
    });

    it('should scale vector', () => {
      const v = new Vector2(2, 3);
      const result = v.scale(2);
      expect(result.x).toBe(4);
      expect(result.y).toBe(6);
    });

    it('should multiply component-wise', () => {
      const a = new Vector2(2, 3);
      const b = new Vector2(4, 5);
      const result = a.multiply(b);
      expect(result.x).toBe(8);
      expect(result.y).toBe(15);
    });

    it('should divide by scalar', () => {
      const v = new Vector2(10, 20);
      const result = v.divide(2);
      expect(result.x).toBe(5);
      expect(result.y).toBe(10);
    });

    it('should handle division by zero', () => {
      const v = new Vector2(10, 20);
      const result = v.divide(0);
      expect(result.x).toBe(0);
      expect(result.y).toBe(0);
    });

    it('should negate vector', () => {
      const v = new Vector2(3, -4);
      const result = v.negate();
      expect(result.x).toBe(-3);
      expect(result.y).toBe(4);
    });

    it('should normalize vector', () => {
      const v = new Vector2(3, 4);
      const result = v.normalize();
      expect(result.length).toBeCloseTo(1);
      expect(result.x).toBeCloseTo(0.6);
      expect(result.y).toBeCloseTo(0.8);
    });

    it('should handle normalize of zero vector', () => {
      const v = Vector2.zero;
      const result = v.normalize();
      expect(result.x).toBe(0);
      expect(result.y).toBe(0);
    });

    it('should rotate vector', () => {
      const v = new Vector2(1, 0);
      const result = v.rotate(Math.PI / 2);
      expect(result.x).toBeCloseTo(0);
      expect(result.y).toBeCloseTo(1);
    });

    it('should get perpendicular vector', () => {
      const v = new Vector2(3, 4);
      const perp = v.perpendicular();
      expect(perp.x).toBe(-4);
      expect(perp.y).toBe(3);
      expect(v.dot(perp)).toBeCloseTo(0); // Perpendicular
    });

    it('should get clockwise perpendicular', () => {
      const v = new Vector2(3, 4);
      const perp = v.perpendicular(true);
      expect(perp.x).toBe(4);
      expect(perp.y).toBe(-3);
    });

    it('should lerp between vectors', () => {
      const a = new Vector2(0, 0);
      const b = new Vector2(10, 20);
      const result = a.lerp(b, 0.5);
      expect(result.x).toBe(5);
      expect(result.y).toBe(10);
    });

    it('should clamp magnitude', () => {
      const v = new Vector2(10, 0);
      const result = v.clampMagnitude(5);
      expect(result.length).toBeCloseTo(5);
    });

    it('should not change vector if magnitude already within limit', () => {
      const v = new Vector2(3, 4);
      const result = v.clampMagnitude(10);
      expect(result.x).toBeCloseTo(3);
      expect(result.y).toBeCloseTo(4);
    });
  });

  describe('mutable operations', () => {
    it('should add vectors mutably', () => {
      const v = new Vector2(1, 2);
      v.addMut({ x: 3, y: 4 });
      expect(v.x).toBe(4);
      expect(v.y).toBe(6);
    });

    it('should subtract vectors mutably', () => {
      const v = new Vector2(5, 7);
      v.subtractMut({ x: 2, y: 3 });
      expect(v.x).toBe(3);
      expect(v.y).toBe(4);
    });

    it('should scale mutably', () => {
      const v = new Vector2(2, 3);
      v.scaleMut(3);
      expect(v.x).toBe(6);
      expect(v.y).toBe(9);
    });

    it('should set components', () => {
      const v = new Vector2(0, 0);
      v.set(5, 10);
      expect(v.x).toBe(5);
      expect(v.y).toBe(10);
    });

    it('should copy from another vector', () => {
      const v = new Vector2(0, 0);
      v.copyFrom({ x: 7, y: 8 });
      expect(v.x).toBe(7);
      expect(v.y).toBe(8);
    });

    it('should support method chaining', () => {
      const v = new Vector2(1, 1)
        .scaleMut(2)
        .addMut({ x: 1, y: 1 })
        .normalizeMut();
      expect(v.length).toBeCloseTo(1);
    });
  });

  describe('query methods', () => {
    it('should calculate length', () => {
      const v = new Vector2(3, 4);
      expect(v.length).toBe(5);
    });

    it('should calculate squared length', () => {
      const v = new Vector2(3, 4);
      expect(v.lengthSquared).toBe(25);
    });

    it('should get angle', () => {
      const v = new Vector2(1, 0);
      expect(v.angle).toBeCloseTo(0);
    });

    it('should check if zero', () => {
      expect(new Vector2(0, 0).isZero()).toBe(true);
      expect(new Vector2(0.00001, 0).isZero()).toBe(true);
      expect(new Vector2(1, 0).isZero()).toBe(false);
    });

    it('should check if normalized', () => {
      const normalized = new Vector2(3, 4).normalize();
      expect(normalized.isNormalized()).toBe(true);
      expect(new Vector2(3, 4).isNormalized()).toBe(false);
    });

    it('should check approximate equality', () => {
      const a = new Vector2(1.00001, 2.00001);
      const b = new Vector2(1, 2);
      expect(a.approximately(b)).toBe(true);
      expect(a.approximately(new Vector2(3, 4))).toBe(false);
    });
  });

  describe('static math methods', () => {
    it('should calculate dot product', () => {
      const a = new Vector2(1, 2);
      const b = new Vector2(3, 4);
      expect(a.dot(b)).toBe(11); // 1*3 + 2*4
    });

    it('should calculate cross product', () => {
      const a = new Vector2(1, 2);
      const b = new Vector2(3, 4);
      expect(a.cross(b)).toBe(-2); // 1*4 - 2*3
    });

    it('should calculate distance', () => {
      const a = new Vector2(0, 0);
      const b = new Vector2(3, 4);
      expect(a.distanceTo(b)).toBe(5);
    });

    it('should calculate squared distance', () => {
      const a = new Vector2(0, 0);
      const b = new Vector2(3, 4);
      expect(a.distanceSquaredTo(b)).toBe(25);
    });

    it('should calculate manhattan distance', () => {
      const a = new Vector2(1, 1);
      const b = new Vector2(4, 5);
      expect(a.manhattanDistanceTo(b)).toBe(7); // 3 + 4
    });

    it('should calculate angle to another point', () => {
      const a = new Vector2(0, 0);
      const b = new Vector2(1, 1);
      expect(a.angleTo(b)).toBeCloseTo(Math.PI / 4);
    });

    it('should check if within radius', () => {
      const v = new Vector2(3, 4);
      expect(v.isWithinRadius({ x: 0, y: 0 }, 5)).toBe(true);
      expect(v.isWithinRadius({ x: 0, y: 0 }, 4)).toBe(false);
    });
  });

  describe('conversion methods', () => {
    it('should clone vector', () => {
      const v = new Vector2(3, 4);
      const clone = v.clone();
      expect(clone.x).toBe(3);
      expect(clone.y).toBe(4);
      expect(clone).not.toBe(v); // Different instance
    });

    it('should convert to object', () => {
      const v = new Vector2(3, 4);
      const obj = v.toObject();
      expect(obj).toEqual({ x: 3, y: 4 });
    });

    it('should convert to array', () => {
      const v = new Vector2(3, 4);
      const arr = v.toArray();
      expect(arr).toEqual([3, 4]);
    });

    it('should convert to string', () => {
      const v = new Vector2(3.5, 4.24);
      expect(v.toString()).toBe('(3.50, 4.24)');
      expect(v.toString(1)).toBe('(3.5, 4.2)');
    });

    it('should check equality', () => {
      const a = new Vector2(3, 4);
      const b = new Vector2(3, 4);
      const c = new Vector2(3, 5);
      expect(a.equals(b)).toBe(true);
      expect(a.equals(c)).toBe(false);
    });
  });

  describe('static utility functions', () => {
    it('should calculate static dot product', () => {
      expect(Vector2.dot({ x: 1, y: 2 }, { x: 3, y: 4 })).toBe(11);
    });

    it('should calculate static distance', () => {
      expect(Vector2.distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    });

    it('should calculate static lerp', () => {
      const result = Vector2.lerp({ x: 0, y: 0 }, { x: 10, y: 20 }, 0.5);
      expect(result.x).toBe(5);
      expect(result.y).toBe(10);
    });

    it('should calculate static min', () => {
      const result = Vector2.min({ x: 3, y: 5 }, { x: 2, y: 7 });
      expect(result.x).toBe(2);
      expect(result.y).toBe(5);
    });

    it('should calculate static max', () => {
      const result = Vector2.max({ x: 3, y: 5 }, { x: 2, y: 7 });
      expect(result.x).toBe(3);
      expect(result.y).toBe(7);
    });
  });
});
