/**
 * Utils Index
 * 
 * Central export point for all utility modules.
 * Import utilities from this file for cleaner imports.
 * 
 * @example
 * ```typescript
 * import { EventBus, ObjectPool, Vector2, clamp, lerp } from '@/utils';
 * ```
 * 
 * @module utils
 */

// EventBus
export {
  EventBus,
  EventBusImpl,
  GameEvents,
  type EventHandler,
  type EventSubscription,
  type GameEventName,
  type EventData,
} from './EventBus';

// ObjectPool
export {
  ObjectPool,
  PoolManager,
  poolManager,
  GamePools,
  type Factory,
  type Reset,
  type PoolConfig,
  type PoolStats,
} from './ObjectPool';

// Vector2
export {
  Vector2,
  type IVector2,
} from './Vector2';

// MathUtils - Re-export all functions and constants
export {
  MATH_CONST,
  // Basic operations
  clamp,
  clamp01,
  lerp,
  inverseLerp,
  remap,
  smoothStep,
  smootherStep,
  // Angle utilities
  degToRad,
  radToDeg,
  normalizeAngle,
  normalizeAngleSigned,
  angleDifference,
  rotateTowards,
  angleBetweenPoints,
  // Random utilities
  randomRange,
  randomInt,
  randomRangeCentered,
  randomBool,
  randomElement,
  shuffleArray,
  randomPointInCircle,
  randomPointOnCircle,
  // Comparison utilities
  approxEqual,
  isZero,
  snapToGrid,
  // Easing functions
  Easing,
  // Interpolation
  lerpEased,
  // Curves
  quadraticBezier,
  cubicBezier,
  // Smoothing
  smoothDamp,
  // Noise
  simpleNoise1D,
  simpleNoise2D,
  // Bit manipulation
  isBitSet,
  setBit,
  clearBit,
  toggleBit,
  // Array utilities
  arrayMin,
  arrayMax,
  arraySum,
  arrayAverage,
  arrayMedian,
  arrayMinIndex,
  arrayMaxIndex,
} from './MathUtils';