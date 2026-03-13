/**
 * MathUtils - Mathematical Utility Functions
 * 
 * A comprehensive collection of math utilities for game development including
 * interpolation, easing, random generation, angle conversions, noise functions,
 * and common game math operations.
 * 
 * @example
 * ```typescript
 * import { lerp, clamp, randomRange, Easing } from '@/utils';
 * 
 * // Basic interpolation
 * const value = lerp(0, 100, 0.5); // 50
 * 
 * // Clamping values
 * const health = clamp(150, 0, 100); // 100
 * 
 * // Random number generation
 * const damage = randomRange(10, 20); // Random between 10-20
 * 
 * // Easing animations
 * const progress = Easing.easeInOutQuad(t);
 * ```
 * 
 * @module utils/MathUtils
 */

// ==================== Constants ====================

/**
 * Math constants commonly used in games
 */
export const MATH_CONST = {
  /** PI * 2 (full circle in radians) */
  PI2: Math.PI * 2,
  /** PI / 2 (quarter circle, 90 degrees) */
  HALF_PI: Math.PI / 2,
  /** PI / 4 (eighth circle, 45 degrees) */
  QUARTER_PI: Math.PI / 4,
  /** 180 / PI (radians to degrees conversion factor) */
  RAD_TO_DEG: 180 / Math.PI,
  /** PI / 180 (degrees to radians conversion factor) */
  DEG_TO_RAD: Math.PI / 180,
  /** Euler's number */
  E: Math.E,
  /** Golden ratio */
  PHI: 1.618033988749895,
  /** Very small number for floating point comparisons */
  EPSILON: 0.0001,
  /** Infinity */
  INFINITY: Number.POSITIVE_INFINITY,
  /** Negative infinity */
  NEG_INFINITY: Number.NEGATIVE_INFINITY,
} as const;

// ==================== Basic Operations ====================

/**
 * Clamp a value between min and max
 * @param value - Value to clamp
 * @param min - Minimum value
 * @param max - Maximum value
 * @returns Clamped value
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Clamp a value between 0 and 1
 * @param value - Value to clamp
 * @returns Clamped value between 0 and 1
 */
export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/**
 * Linear interpolation between two values
 * @param start - Start value
 * @param end - End value
 * @param t - Interpolation factor (0-1)
 * @returns Interpolated value
 */
export function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

/**
 * Inverse linear interpolation - find t for a value between start and end
 * @param start - Start value
 * @param end - End value
 * @param value - Value to find t for
 * @returns Interpolation factor (0-1 if value is between start and end)
 */
export function inverseLerp(start: number, end: number, value: number): number {
  if (Math.abs(end - start) < MATH_CONST.EPSILON) return 0;
  return (value - start) / (end - start);
}

/**
 * Remap a value from one range to another
 * @param value - Value to remap
 * @param inMin - Input range minimum
 * @param inMax - Input range maximum
 * @param outMin - Output range minimum
 * @param outMax - Output range maximum
 * @returns Remapped value
 */
export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number
): number {
  const t = inverseLerp(inMin, inMax, value);
  return lerp(outMin, outMax, t);
}

/**
 * Smooth step interpolation (Hermite interpolation)
 * @param edge0 - Lower edge
 * @param edge1 - Upper edge
 * @param x - Value to interpolate
 * @returns Smoothly interpolated value (0-1)
 */
export function smoothStep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Smoother step interpolation (Ken Perlin's improvement)
 * @param edge0 - Lower edge
 * @param edge1 - Upper edge
 * @param x - Value to interpolate
 * @returns Smoother interpolated value (0-1)
 */
export function smootherStep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// ==================== Angle Utilities ====================

/**
 * Convert degrees to radians
 * @param degrees - Angle in degrees
 * @returns Angle in radians
 */
export function degToRad(degrees: number): number {
  return degrees * MATH_CONST.DEG_TO_RAD;
}

/**
 * Convert radians to degrees
 * @param radians - Angle in radians
 * @returns Angle in degrees
 */
export function radToDeg(radians: number): number {
  return radians * MATH_CONST.RAD_TO_DEG;
}

/**
 * Normalize angle to 0 to 2*PI range
 * @param radians - Angle in radians
 * @returns Normalized angle (0 to 2*PI)
 */
export function normalizeAngle(radians: number): number {
  let angle = radians % MATH_CONST.PI2;
  if (angle < 0) angle += MATH_CONST.PI2;
  return angle;
}

/**
 * Normalize angle to -PI to PI range
 * @param radians - Angle in radians
 * @returns Normalized angle (-PI to PI)
 */
export function normalizeAngleSigned(radians: number): number {
  let angle = radians % MATH_CONST.PI2;
  if (angle > Math.PI) angle -= MATH_CONST.PI2;
  if (angle < -Math.PI) angle += MATH_CONST.PI2;
  return angle;
}

/**
 * Get the shortest difference between two angles
 * @param a - First angle in radians
 * @param b - Second angle in radians
 * @returns Shortest angle difference (-PI to PI)
 */
export function angleDifference(a: number, b: number): number {
  return normalizeAngleSigned(b - a);
}

/**
 * Rotate towards a target angle at a given speed
 * @param current - Current angle in radians
 * @param target - Target angle in radians
 * @param maxDelta - Maximum rotation in radians
 * @returns New angle
 */
export function rotateTowards(current: number, target: number, maxDelta: number): number {
  const diff = angleDifference(current, target);
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

/**
 * Get angle between two points
 * @param x1 - First point X
 * @param y1 - First point Y
 * @param x2 - Second point X
 * @param y2 - Second point Y
 * @returns Angle in radians
 */
export function angleBetweenPoints(x1: number, y1: number, x2: number, y2: number): number {
  return Math.atan2(y2 - y1, x2 - x1);
}

// ==================== Random Utilities ====================

/**
 * Generate random number in range [min, max)
 * @param min - Minimum value (inclusive)
 * @param max - Maximum value (exclusive)
 * @returns Random number
 */
export function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Generate random integer in range [min, max]
 * @param min - Minimum value (inclusive)
 * @param max - Maximum value (inclusive)
 * @returns Random integer
 */
export function randomInt(min: number, max: number): number {
  return Math.floor(randomRange(min, max + 1));
}

/**
 * Generate random number in range [-range/2, range/2]
 * @param range - Total range
 * @returns Random centered value
 */
export function randomRangeCentered(range: number): number {
  return (Math.random() - 0.5) * range;
}

/**
 * Random boolean with optional probability
 * @param probability - Probability of true (0-1, default: 0.5)
 * @returns Random boolean
 */
export function randomBool(probability: number = 0.5): boolean {
  return Math.random() < probability;
}

/**
 * Pick random element from array
 * @param array - Array to pick from
 * @returns Random element
 */
export function randomElement<T>(array: T[]): T {
  return array[randomInt(0, array.length - 1)];
}

/**
 * Shuffle array in place (Fisher-Yates)
 * @param array - Array to shuffle
 * @returns Shuffled array
 */
export function shuffleArray<T>(array: T[]): T[] {
  for (let i = array.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

/**
 * Generate random point inside a circle
 * @param radius - Circle radius (default: 1)
 * @returns Object with x and y coordinates
 */
export function randomPointInCircle(radius: number = 1): { x: number; y: number } {
  const angle = Math.random() * MATH_CONST.PI2;
  const r = Math.sqrt(Math.random()) * radius;
  return {
    x: Math.cos(angle) * r,
    y: Math.sin(angle) * r,
  };
}

/**
 * Generate random point on a circle's edge
 * @param radius - Circle radius (default: 1)
 * @returns Object with x and y coordinates
 */
export function randomPointOnCircle(radius: number = 1): { x: number; y: number } {
  const angle = Math.random() * MATH_CONST.PI2;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
}

// ==================== Comparison Utilities ====================

/**
 * Check if two numbers are approximately equal
 * @param a - First number
 * @param b - Second number
 * @param epsilon - Tolerance (default: 0.0001)
 * @returns True if approximately equal
 */
export function approxEqual(a: number, b: number, epsilon: number = MATH_CONST.EPSILON): boolean {
  return Math.abs(a - b) < epsilon;
}

/**
 * Check if a number is approximately zero
 * @param value - Value to check
 * @param epsilon - Tolerance (default: 0.0001)
 * @returns True if approximately zero
 */
export function isZero(value: number, epsilon: number = MATH_CONST.EPSILON): boolean {
  return Math.abs(value) < epsilon;
}

/**
 * Snap value to grid
 * @param value - Value to snap
 * @param gridSize - Grid size
 * @returns Snapped value
 */
export function snapToGrid(value: number, gridSize: number): number {
  return Math.round(value / gridSize) * gridSize;
}

// ==================== Easing Functions ====================

/**
 * Collection of easing functions for animations
 * All functions take a value t (0-1) and return an eased value
 */
export const Easing = {
  /** Linear (no easing) */
  linear: (t: number): number => t,
  
  /** Quadratic ease in */
  easeInQuad: (t: number): number => t * t,
  
  /** Quadratic ease out */
  easeOutQuad: (t: number): number => t * (2 - t),
  
  /** Quadratic ease in-out */
  easeInOutQuad: (t: number): number => 
    t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
  
  /** Cubic ease in */
  easeInCubic: (t: number): number => t * t * t,
  
  /** Cubic ease out */
  easeOutCubic: (t: number): number => (--t) * t * t + 1,
  
  /** Cubic ease in-out */
  easeInOutCubic: (t: number): number =>
    t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1,
  
  /** Quartic ease in */
  easeInQuart: (t: number): number => t * t * t * t,
  
  /** Quartic ease out */
  easeOutQuart: (t: number): number => 1 - (--t) * t * t * t,
  
  /** Quartic ease in-out */
  easeInOutQuart: (t: number): number =>
    t < 0.5 ? 8 * t * t * t * t : 1 - 8 * (--t) * t * t * t,
  
  /** Quintic ease in */
  easeInQuint: (t: number): number => t * t * t * t * t,
  
  /** Quintic ease out */
  easeOutQuint: (t: number): number => 1 + (--t) * t * t * t * t,
  
  /** Quintic ease in-out */
  easeInOutQuint: (t: number): number =>
    t < 0.5 ? 16 * t * t * t * t * t : 1 + 16 * (--t) * t * t * t * t,
  
  /** Sine ease in */
  easeInSine: (t: number): number => 1 - Math.cos(t * MATH_CONST.HALF_PI),
  
  /** Sine ease out */
  easeOutSine: (t: number): number => Math.sin(t * MATH_CONST.HALF_PI),
  
  /** Sine ease in-out */
  easeInOutSine: (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2,
  
  /** Exponential ease in */
  easeInExpo: (t: number): number => 
    t === 0 ? 0 : Math.pow(2, 10 * t - 10),
  
  /** Exponential ease out */
  easeOutExpo: (t: number): number =>
    t === 1 ? 1 : 1 - Math.pow(2, -10 * t),
  
  /** Exponential ease in-out */
  easeInOutExpo: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    return t < 0.5 
      ? Math.pow(2, 20 * t - 10) / 2
      : (2 - Math.pow(2, -20 * t + 10)) / 2;
  },
  
  /** Circular ease in */
  easeInCirc: (t: number): number => 1 - Math.sqrt(1 - t * t),
  
  /** Circular ease out */
  easeOutCirc: (t: number): number => Math.sqrt(1 - (--t) * t),
  
  /** Circular ease in-out */
  easeInOutCirc: (t: number): number =>
    t < 0.5
      ? (1 - Math.sqrt(1 - 4 * t * t)) / 2
      : (Math.sqrt(1 - (-2 * t + 2) * (-2 * t + 2)) + 1) / 2,
  
  /** Back ease in */
  easeInBack: (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  
  /** Back ease out */
  easeOutBack: (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  
  /** Back ease in-out */
  easeInOutBack: (t: number): number => {
    const c1 = 1.70158;
    const c2 = c1 * 1.525;
    return t < 0.5
      ? (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2
      : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
  },
  
  /** Elastic ease in */
  easeInElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * (2 * Math.PI) / 3);
  },
  
  /** Elastic ease out */
  easeOutElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1;
  },
  
  /** Elastic ease in-out */
  easeInOutElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    return t < 0.5
      ? -(Math.pow(2, 20 * t - 10) * Math.sin((20 * t - 11.125) * (2 * Math.PI) / 4.5)) / 2
      : (Math.pow(2, -20 * t + 10) * Math.sin((20 * t - 11.125) * (2 * Math.PI) / 4.5)) / 2 + 1;
  },
  
  /** Bounce ease in */
  easeInBounce: (t: number): number => 1 - Easing.easeOutBounce(1 - t),
  
  /** Bounce ease out */
  easeOutBounce: (t: number): number => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) {
      return n1 * t * t;
    } else if (t < 2 / d1) {
      return n1 * (t -= 1.5 / d1) * t + 0.75;
    } else if (t < 2.5 / d1) {
      return n1 * (t -= 2.25 / d1) * t + 0.9375;
    } else {
      return n1 * (t -= 2.625 / d1) * t + 0.984375;
    }
  },
  
  /** Bounce ease in-out */
  easeInOutBounce: (t: number): number =>
    t < 0.5
      ? (1 - Easing.easeOutBounce(1 - 2 * t)) / 2
      : (1 + Easing.easeOutBounce(2 * t - 1)) / 2,
} as const;

/**
 * Apply easing to a lerp
 * @param start - Start value
 * @param end - End value
 * @param t - Time (0-1)
 * @param easing - Easing function
 * @returns Eased interpolated value
 */
export function lerpEased(
  start: number,
  end: number,
  t: number,
  easing: (t: number) => number
): number {
  return lerp(start, end, easing(clamp01(t)));
}

// ==================== Curves ====================

/**
 * Quadratic Bezier curve
 * @param p0 - Start point
 * @param p1 - Control point
 * @param p2 - End point
 * @param t - Interpolation (0-1)
 * @returns Interpolated value
 */
export function quadraticBezier(
  p0: number,
  p1: number,
  p2: number,
  t: number
): number {
  const mt = 1 - t;
  return mt * mt * p0 + 2 * mt * t * p1 + t * t * p2;
}

/**
 * Cubic Bezier curve
 * @param p0 - Start point
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End point
 * @param t - Interpolation (0-1)
 * @returns Interpolated value
 */
export function cubicBezier(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t2 * t * p3;
}

// ==================== Smoothing ====================

/**
 * Smooth damping (Unity-style spring damping)
 * @param current - Current value
 * @param target - Target value
 * @param velocity - Current velocity (modified by reference)
 * @param smoothTime - Approximate time to reach target
 * @param deltaTime - Time since last frame
 * @param maxSpeed - Maximum speed (optional)
 * @returns New current value
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: { value: number },
  smoothTime: number,
  deltaTime: number,
  maxSpeed: number = Infinity
): number {
  smoothTime = Math.max(0.0001, smoothTime);
  const omega = 2 / smoothTime;
  const x = omega * deltaTime;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  
  let change = current - target;
  const originalTo = target;
  
  const maxChange = maxSpeed * smoothTime;
  change = clamp(change, -maxChange, maxChange);
  target = current - change;
  
  const temp = (velocity.value + omega * change) * deltaTime;
  velocity.value = (velocity.value - omega * temp) * exp;
  let output = target + (change + temp) * exp;
  
  if (originalTo - current > 0 === output > originalTo) {
    output = originalTo;
    velocity.value = (output - originalTo) / deltaTime;
  }
  
  return output;
}

// ==================== Simple Noise ====================

/**
 * Simple 1D value noise (not Perlin, but fast)
 * @param x - Input value
 * @returns Noise value (approximately -1 to 1)
 */
export function simpleNoise1D(x: number): number {
  const ix = Math.floor(x);
  const fx = x - ix;
  const t = fx * fx * (3 - 2 * fx); // Smooth step
  
  // Simple hash function
  const hash = (n: number): number => {
    n = (n << 13) ^ n;
    return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824 - 1;
  };
  
  return lerp(hash(ix), hash(ix + 1), t);
}

/**
 * Simple 2D value noise
 * @param x - X input value
 * @param y - Y input value
 * @returns Noise value (approximately -1 to 1)
 */
export function simpleNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const tx = fx * fx * (3 - 2 * fx);
  const ty = fy * fy * (3 - 2 * fy);
  
  // Simple hash function
  const hash = (x: number, y: number): number => {
    let n = x + y * 57;
    n = (n << 13) ^ n;
    return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 1073741824 - 1;
  };
  
  const v00 = hash(ix, iy);
  const v10 = hash(ix + 1, iy);
  const v01 = hash(ix, iy + 1);
  const v11 = hash(ix + 1, iy + 1);
  
  const v0 = lerp(v00, v10, tx);
  const v1 = lerp(v01, v11, tx);
  
  return lerp(v0, v1, ty);
}

// ==================== Bit Manipulation ====================

/**
 * Check if a bit is set
 * @param value - Value to check
 * @param bit - Bit position (0-31)
 * @returns True if bit is set
 */
export function isBitSet(value: number, bit: number): boolean {
  return (value & (1 << bit)) !== 0;
}

/**
 * Set a bit
 * @param value - Original value
 * @param bit - Bit position (0-31)
 * @returns Value with bit set
 */
export function setBit(value: number, bit: number): number {
  return value | (1 << bit);
}

/**
 * Clear a bit
 * @param value - Original value
 * @param bit - Bit position (0-31)
 * @returns Value with bit cleared
 */
export function clearBit(value: number, bit: number): number {
  return value & ~(1 << bit);
}

/**
 * Toggle a bit
 * @param value - Original value
 * @param bit - Bit position (0-31)
 * @returns Value with bit toggled
 */
export function toggleBit(value: number, bit: number): number {
  return value ^ (1 << bit);
}

// ==================== Array Utilities ====================

/**
 * Find minimum value in array
 * @param array - Array of numbers
 * @returns Minimum value
 */
export function arrayMin(array: number[]): number {
  return Math.min(...array);
}

/**
 * Find maximum value in array
 * @param array - Array of numbers
 * @returns Maximum value
 */
export function arrayMax(array: number[]): number {
  return Math.max(...array);
}

/**
 * Sum all values in array
 * @param array - Array of numbers
 * @returns Sum
 */
export function arraySum(array: number[]): number {
  return array.reduce((a, b) => a + b, 0);
}

/**
 * Calculate average of array
 * @param array - Array of numbers
 * @returns Average value
 */
export function arrayAverage(array: number[]): number {
  if (array.length === 0) return 0;
  return arraySum(array) / array.length;
}

/**
 * Calculate median of array
 * @param array - Array of numbers
 * @returns Median value
 */
export function arrayMedian(array: number[]): number {
  if (array.length === 0) return 0;
  const sorted = [...array].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 
    ? sorted[mid] 
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Find index of minimum value
 * @param array - Array of numbers
 * @returns Index of minimum value
 */
export function arrayMinIndex(array: number[]): number {
  if (array.length === 0) return -1;
  let minIndex = 0;
  let minValue = array[0];
  for (let i = 1; i < array.length; i++) {
    if (array[i] < minValue) {
      minValue = array[i];
      minIndex = i;
    }
  }
  return minIndex;
}

/**
 * Find index of maximum value
 * @param array - Array of numbers
 * @returns Index of maximum value
 */
export function arrayMaxIndex(array: number[]): number {
  if (array.length === 0) return -1;
  let maxIndex = 0;
  let maxValue = array[0];
  for (let i = 1; i < array.length; i++) {
    if (array[i] > maxValue) {
      maxValue = array[i];
      maxIndex = i;
    }
  }
  return maxIndex;
}
