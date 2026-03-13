/**
 * MathUtils Unit Tests
 */

import { describe, it, expect } from 'vitest';
import {
  MATH_CONST,
  clamp,
  clamp01,
  lerp,
  inverseLerp,
  remap,
  smoothStep,
  smootherStep,
  degToRad,
  radToDeg,
  normalizeAngle,
  normalizeAngleSigned,
  angleDifference,
  rotateTowards,
  angleBetweenPoints,
  randomRange,
  randomInt,
  randomBool,
  randomElement,
  shuffleArray,
  approxEqual,
  isZero,
  snapToGrid,
  Easing,
  lerpEased,
  quadraticBezier,
  cubicBezier,
  simpleNoise1D,
  simpleNoise2D,
  isBitSet,
  setBit,
  clearBit,
  toggleBit,
  arrayMin,
  arrayMax,
  arraySum,
  arrayAverage,
  arrayMedian,
  arrayMinIndex,
  arrayMaxIndex,
} from '../../src/utils/MathUtils';

describe('MathUtils', () => {
  describe('MATH_CONST', () => {
    it('should have correct PI2 constant', () => {
      expect(MATH_CONST.PI2).toBeCloseTo(Math.PI * 2);
    });

    it('should have correct HALF_PI constant', () => {
      expect(MATH_CONST.HALF_PI).toBeCloseTo(Math.PI / 2);
    });

    it('should have correct DEG_TO_RAD constant', () => {
      expect(MATH_CONST.DEG_TO_RAD).toBeCloseTo(Math.PI / 180);
    });

    it('should have correct RAD_TO_DEG constant', () => {
      expect(MATH_CONST.RAD_TO_DEG).toBeCloseTo(180 / Math.PI);
    });
  });

  describe('Basic Operations', () => {
    it('should clamp value between min and max', () => {
      expect(clamp(5, 0, 10)).toBe(5);
      expect(clamp(-5, 0, 10)).toBe(0);
      expect(clamp(15, 0, 10)).toBe(10);
    });

    it('should clamp value between 0 and 1', () => {
      expect(clamp01(0.5)).toBe(0.5);
      expect(clamp01(-0.5)).toBe(0);
      expect(clamp01(1.5)).toBe(1);
    });

    it('should interpolate between values', () => {
      expect(lerp(0, 10, 0)).toBe(0);
      expect(lerp(0, 10, 1)).toBe(10);
      expect(lerp(0, 10, 0.5)).toBe(5);
      expect(lerp(10, 20, 0.25)).toBe(12.5);
    });

    it('should calculate inverse lerp', () => {
      expect(inverseLerp(0, 10, 5)).toBe(0.5);
      expect(inverseLerp(0, 10, 0)).toBe(0);
      expect(inverseLerp(0, 10, 10)).toBe(1);
    });

    it('should handle inverse lerp with equal start and end', () => {
      expect(inverseLerp(5, 5, 5)).toBe(0);
    });

    it('should remap values between ranges', () => {
      expect(remap(5, 0, 10, 0, 100)).toBe(50);
      expect(remap(0, 0, 10, 20, 40)).toBe(20);
      expect(remap(10, 0, 10, 20, 40)).toBe(40);
    });

    it('should smooth step', () => {
      expect(smoothStep(0, 1, 0)).toBe(0);
      expect(smoothStep(0, 1, 1)).toBe(1);
      expect(smoothStep(0, 1, 0.5)).toBeCloseTo(0.5);
    });

    it('should smoother step', () => {
      expect(smootherStep(0, 1, 0)).toBe(0);
      expect(smootherStep(0, 1, 1)).toBe(1);
      expect(smootherStep(0, 1, 0.5)).toBeCloseTo(0.5);
    });
  });

  describe('Angle Utilities', () => {
    it('should convert degrees to radians', () => {
      expect(degToRad(0)).toBe(0);
      expect(degToRad(90)).toBeCloseTo(Math.PI / 2);
      expect(degToRad(180)).toBeCloseTo(Math.PI);
      expect(degToRad(360)).toBeCloseTo(Math.PI * 2);
    });

    it('should convert radians to degrees', () => {
      expect(radToDeg(0)).toBe(0);
      expect(radToDeg(Math.PI / 2)).toBeCloseTo(90);
      expect(radToDeg(Math.PI)).toBeCloseTo(180);
    });

    it('should normalize angle to 0 to 2*PI', () => {
      expect(normalizeAngle(0)).toBeCloseTo(0);
      expect(normalizeAngle(Math.PI * 2)).toBeCloseTo(0);
      expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
      expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI);
    });

    it('should normalize signed angle to -PI to PI', () => {
      expect(normalizeAngleSigned(0)).toBeCloseTo(0);
      expect(normalizeAngleSigned(Math.PI)).toBeCloseTo(Math.PI);
      expect(normalizeAngleSigned(-Math.PI)).toBeCloseTo(-Math.PI);
      expect(normalizeAngleSigned(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
    });

    it('should calculate angle difference', () => {
      expect(angleDifference(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2);
      expect(angleDifference(Math.PI / 2, 0)).toBeCloseTo(-Math.PI / 2);
    });

    it('should rotate towards target angle', () => {
      expect(rotateTowards(0, Math.PI / 2, Math.PI / 4)).toBeCloseTo(Math.PI / 4);
      expect(rotateTowards(0, Math.PI / 2, Math.PI)).toBeCloseTo(Math.PI / 2);
    });

    it('should calculate angle between points', () => {
      expect(angleBetweenPoints(0, 0, 1, 0)).toBeCloseTo(0);
      expect(angleBetweenPoints(0, 0, 0, 1)).toBeCloseTo(Math.PI / 2);
      expect(angleBetweenPoints(0, 0, 1, 1)).toBeCloseTo(Math.PI / 4);
    });
  });

  describe('Random Utilities', () => {
    it('should generate random number in range', () => {
      for (let i = 0; i < 100; i++) {
        const value = randomRange(5, 10);
        expect(value).toBeGreaterThanOrEqual(5);
        expect(value).toBeLessThan(10);
      }
    });

    it('should generate random integer in range', () => {
      for (let i = 0; i < 100; i++) {
        const value = randomInt(1, 6);
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(6);
      }
    });

    it('should generate random boolean', () => {
      let trueCount = 0;
      for (let i = 0; i < 100; i++) {
        if (randomBool()) trueCount++;
      }
      // Should be roughly 50% true (allow some variance)
      expect(trueCount).toBeGreaterThan(30);
      expect(trueCount).toBeLessThan(70);
    });

    it('should generate random boolean with probability', () => {
      let trueCount = 0;
      for (let i = 0; i < 100; i++) {
        if (randomBool(0.8)) trueCount++;
      }
      // Should be roughly 80% true (allow some variance)
      expect(trueCount).toBeGreaterThan(65);
      expect(trueCount).toBeLessThan(95);
    });

    it('should pick random element from array', () => {
      const arr = [1, 2, 3, 4, 5];
      const results = new Set<number>();
      for (let i = 0; i < 50; i++) {
        results.add(randomElement(arr));
      }
      // Should eventually pick most/all elements
      expect(results.size).toBeGreaterThan(3);
      expect(arr).toContain([...results][0]);
    });

    it('should shuffle array', () => {
      const original = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const shuffled = shuffleArray([...original]);
      
      // Same length
      expect(shuffled.length).toBe(original.length);
      
      // Same elements (sorted comparison)
      expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
    });
  });

  describe('Comparison Utilities', () => {
    it('should check approximate equality', () => {
      expect(approxEqual(1.00001, 1.00002)).toBe(true);
      expect(approxEqual(1, 1.1)).toBe(false);
      expect(approxEqual(1, 1.05, 0.1)).toBe(true);
    });

    it('should check if value is zero', () => {
      expect(isZero(0)).toBe(true);
      expect(isZero(0.00001)).toBe(true);
      expect(isZero(0.001)).toBe(false);
    });

    it('should snap value to grid', () => {
      expect(snapToGrid(7, 10)).toBe(10);
      expect(snapToGrid(12, 10)).toBe(10);
      expect(snapToGrid(15, 10)).toBe(20);
      expect(snapToGrid(23, 5)).toBe(25);
    });
  });

  describe('Easing Functions', () => {
    it('should have linear easing', () => {
      expect(Easing.linear(0)).toBe(0);
      expect(Easing.linear(0.5)).toBe(0.5);
      expect(Easing.linear(1)).toBe(1);
    });

    it('should have easeInQuad', () => {
      expect(Easing.easeInQuad(0)).toBe(0);
      expect(Easing.easeInQuad(1)).toBe(1);
      expect(Easing.easeInQuad(0.5)).toBe(0.25);
    });

    it('should have easeOutQuad', () => {
      expect(Easing.easeOutQuad(0)).toBe(0);
      expect(Easing.easeOutQuad(1)).toBe(1);
      expect(Easing.easeOutQuad(0.5)).toBe(0.75);
    });

    it('should have easeInOutQuad', () => {
      expect(Easing.easeInOutQuad(0)).toBe(0);
      expect(Easing.easeInOutQuad(1)).toBe(1);
      expect(Easing.easeInOutQuad(0.5)).toBe(0.5);
    });

    it('should have bounce easing', () => {
      expect(Easing.easeOutBounce(0)).toBe(0);
      expect(Easing.easeOutBounce(1)).toBe(1);
    });

    it('should apply easing to lerp', () => {
      const result = lerpEased(0, 100, 0.5, Easing.easeInQuad);
      expect(result).toBeCloseTo(25); // easeInQuad(0.5) = 0.25, lerp(0, 100, 0.25) = 25
    });
  });

  describe('Bezier Curves', () => {
    it('should calculate quadratic bezier', () => {
      expect(quadraticBezier(0, 5, 10, 0)).toBe(0);
      expect(quadraticBezier(0, 5, 10, 1)).toBe(10);
      expect(quadraticBezier(0, 5, 10, 0.5)).toBe(5);
    });

    it('should calculate cubic bezier', () => {
      expect(cubicBezier(0, 5, 5, 10, 0)).toBe(0);
      expect(cubicBezier(0, 5, 5, 10, 1)).toBe(10);
      expect(cubicBezier(0, 5, 5, 10, 0.5)).toBe(5);
    });
  });

  describe('Simple Noise', () => {
    it('should generate 1D noise values', () => {
      const v1 = simpleNoise1D(0);
      const v2 = simpleNoise1D(1);
      const v3 = simpleNoise1D(0.5);
      
      // Values should be between -1 and 1
      expect(v1).toBeGreaterThanOrEqual(-1);
      expect(v1).toBeLessThanOrEqual(1);
      expect(v2).toBeGreaterThanOrEqual(-1);
      expect(v2).toBeLessThanOrEqual(1);
    });

    it('should generate consistent 1D noise', () => {
      // Same input should give same output
      expect(simpleNoise1D(5)).toBe(simpleNoise1D(5));
    });

    it('should generate 2D noise values', () => {
      const v = simpleNoise2D(0, 0);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    });

    it('should generate consistent 2D noise', () => {
      expect(simpleNoise2D(3, 4)).toBe(simpleNoise2D(3, 4));
    });
  });

  describe('Bit Manipulation', () => {
    it('should check if bit is set', () => {
      expect(isBitSet(0b1010, 1)).toBe(true);  // bit 1 is set
      expect(isBitSet(0b1010, 0)).toBe(false); // bit 0 is not set
      expect(isBitSet(0b1010, 3)).toBe(true);  // bit 3 is set
    });

    it('should set a bit', () => {
      expect(setBit(0b1000, 0)).toBe(0b1001);
      expect(setBit(0b0000, 2)).toBe(0b0100);
    });

    it('should clear a bit', () => {
      expect(clearBit(0b1111, 0)).toBe(0b1110);
      expect(clearBit(0b1111, 2)).toBe(0b1011);
    });

    it('should toggle a bit', () => {
      expect(toggleBit(0b1010, 0)).toBe(0b1011); // 0->1
      expect(toggleBit(0b1010, 1)).toBe(0b1000); // 1->0
    });
  });

  describe('Array Utilities', () => {
    it('should find minimum value', () => {
      expect(arrayMin([5, 2, 8, 1, 9])).toBe(1);
      expect(arrayMin([-5, -2, -8])).toBe(-8);
    });

    it('should find maximum value', () => {
      expect(arrayMax([5, 2, 8, 1, 9])).toBe(9);
      expect(arrayMax([-5, -2, -8])).toBe(-2);
    });

    it('should sum array', () => {
      expect(arraySum([1, 2, 3, 4, 5])).toBe(15);
      expect(arraySum([])).toBe(0);
    });

    it('should calculate average', () => {
      expect(arrayAverage([2, 4, 6, 8])).toBe(5);
      expect(arrayAverage([])).toBe(0);
    });

    it('should calculate median', () => {
      expect(arrayMedian([1, 2, 3, 4, 5])).toBe(3);
      expect(arrayMedian([1, 2, 3, 4])).toBe(2.5);
      expect(arrayMedian([])).toBe(0);
    });

    it('should find index of minimum value', () => {
      expect(arrayMinIndex([5, 2, 8, 1, 9])).toBe(3);
      expect(arrayMinIndex([])).toBe(-1);
    });

    it('should find index of maximum value', () => {
      expect(arrayMaxIndex([5, 2, 8, 1, 9])).toBe(4);
      expect(arrayMaxIndex([])).toBe(-1);
    });
  });
});
