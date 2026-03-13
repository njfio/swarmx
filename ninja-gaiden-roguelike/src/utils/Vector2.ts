/**
 * Vector2 - 2D Vector Mathematics
 * 
 * A comprehensive 2D vector class for game mathematics including
 * movement, physics, and geometric calculations. Optimized for
 * game loop performance with mutable and immutable operations.
 * 
 * @example
 * ```typescript
 * // Create vectors
 * const pos = new Vector2(100, 200);
 * const vel = new Vector2(5, 0);
 * 
 * // Immutable operations (returns new vector)
 * const newPos = pos.add(vel);
 * const direction = target.subtract(pos).normalize();
 * 
 * // Mutable operations (modifies in place for performance)
 * pos.addMut(vel);
 * pos.scaleMut(2);
 * 
 * // Utility methods
 * const dist = pos.distanceTo(target);
 * const dot = forward.dot(direction);
 * ```
 * 
 * @module utils/Vector2
 */

/**
 * Vector2 interface for type compatibility
 */
export interface IVector2 {
  x: number;
  y: number;
}

/**
 * Vector2 class for 2D vector operations
 */
export class Vector2 implements IVector2 {
  x: number;
  y: number;

  /**
   * Create a new Vector2
   * @param x - X component (default: 0)
   * @param y - Y component (default: 0)
   */
  constructor(x: number = 0, y: number = 0) {
    this.x = x;
    this.y = y;
  }

  // ==================== Static Factory Methods ====================

  /** Zero vector (0, 0) */
  static get zero(): Vector2 {
    return new Vector2(0, 0);
  }

  /** One vector (1, 1) */
  static get one(): Vector2 {
    return new Vector2(1, 1);
  }

  /** Up vector (0, -1) for screen coordinates */
  static get up(): Vector2 {
    return new Vector2(0, -1);
  }

  /** Down vector (0, 1) for screen coordinates */
  static get down(): Vector2 {
    return new Vector2(0, 1);
  }

  /** Left vector (-1, 0) */
  static get left(): Vector2 {
    return new Vector2(-1, 0);
  }

  /** Right vector (1, 0) */
  static get right(): Vector2 {
    return new Vector2(1, 0);
  }

  /**
   * Create a vector from an angle (in radians)
   * @param angle - Angle in radians
   * @param magnitude - Vector length (default: 1)
   * @returns New vector pointing in the given direction
   */
  static fromAngle(angle: number, magnitude: number = 1): Vector2 {
    return new Vector2(
      Math.cos(angle) * magnitude,
      Math.sin(angle) * magnitude
    );
  }

  /**
   * Create a random unit vector
   * @returns Random direction vector with length 1
   */
  static random(): Vector2 {
    const angle = Math.random() * Math.PI * 2;
    return Vector2.fromAngle(angle);
  }

  /**
   * Create a random vector within a circle
   * @param radius - Maximum radius (default: 1)
   * @returns Random vector within circle
   */
  static randomInCircle(radius: number = 1): Vector2 {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    return Vector2.fromAngle(angle, r);
  }

  /**
   * Parse a vector from a string "x,y"
   * @param str - String in format "x,y"
   * @returns Parsed vector or zero vector if invalid
   */
  static parse(str: string): Vector2 {
    const parts = str.split(',').map(s => parseFloat(s.trim()));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return new Vector2(parts[0], parts[1]);
    }
    return Vector2.zero;
  }

  /**
   * Create a vector from a plain object
   * @param obj - Object with x and y properties
   * @returns New Vector2
   */
  static fromObject(obj: IVector2): Vector2 {
    return new Vector2(obj.x, obj.y);
  }

  // ==================== Immutable Operations ====================

  /**
   * Add another vector (immutable)
   * @param other - Vector to add
   * @returns New vector with result
   */
  add(other: IVector2): Vector2 {
    return new Vector2(this.x + other.x, this.y + other.y);
  }

  /**
   * Subtract another vector (immutable)
   * @param other - Vector to subtract
   * @returns New vector with result
   */
  subtract(other: IVector2): Vector2 {
    return new Vector2(this.x - other.x, this.y - other.y);
  }

  /**
   * Multiply by a scalar (immutable)
   * @param scalar - Scale factor
   * @returns New scaled vector
   */
  scale(scalar: number): Vector2 {
    return new Vector2(this.x * scalar, this.y * scalar);
  }

  /**
   * Component-wise multiplication (immutable)
   * @param other - Vector to multiply by
   * @returns New vector with result
   */
  multiply(other: IVector2): Vector2 {
    return new Vector2(this.x * other.x, this.y * other.y);
  }

  /**
   * Divide by a scalar (immutable)
   * @param scalar - Divisor
   * @returns New vector with result
   */
  divide(scalar: number): Vector2 {
    if (scalar === 0) {
      console.warn('[Vector2] Division by zero');
      return Vector2.zero;
    }
    return new Vector2(this.x / scalar, this.y / scalar);
  }

  /**
   * Negate the vector (immutable)
   * @returns New negated vector
   */
  negate(): Vector2 {
    return new Vector2(-this.x, -this.y);
  }

  /**
   * Get a normalized (unit length) copy (immutable)
   * @returns New normalized vector
   */
  normalize(): Vector2 {
    const len = this.length;
    if (len === 0) return Vector2.zero;
    return this.divide(len);
  }

  /**
   * Rotate by angle in radians (immutable)
   * @param angle - Rotation angle in radians
   * @returns New rotated vector
   */
  rotate(angle: number): Vector2 {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return new Vector2(
      this.x * cos - this.y * sin,
      this.x * sin + this.y * cos
    );
  }

  /**
   * Get perpendicular vector (immutable)
   * @param clockwise - If true, rotate clockwise (default: false)
   * @returns New perpendicular vector
   */
  perpendicular(clockwise: boolean = false): Vector2 {
    return clockwise 
      ? new Vector2(this.y, -this.x)
      : new Vector2(-this.y, this.x);
  }

  /**
   * Linear interpolation towards target (immutable)
   * @param target - Target vector
   * @param t - Interpolation factor (0-1)
   * @returns New interpolated vector
   */
  lerp(target: IVector2, t: number): Vector2 {
    return new Vector2(
      this.x + (target.x - this.x) * t,
      this.y + (target.y - this.y) * t
    );
  }

  /**
   * Reflect off a normal (immutable)
   * @param normal - Surface normal (should be normalized)
   * @returns New reflected vector
   */
  reflect(normal: IVector2): Vector2 {
    const dot = this.dot(normal);
    return new Vector2(
      this.x - 2 * dot * normal.x,
      this.y - 2 * dot * normal.y
    );
  }

  /**
   * Project onto another vector (immutable)
   * @param other - Vector to project onto
   * @returns New projected vector
   */
  project(other: IVector2): Vector2 {
    const dot = this.dot(other);
    const lenSq = other.x * other.x + other.y * other.y;
    if (lenSq === 0) return Vector2.zero;
    const scale = dot / lenSq;
    return new Vector2(other.x * scale, other.y * scale);
  }

  /**
   * Clamp magnitude to max length (immutable)
   * @param maxLength - Maximum length
   * @returns New clamped vector
   */
  clampMagnitude(maxLength: number): Vector2 {
    const len = this.length;
    if (len > maxLength) {
      return this.scale(maxLength / len);
    }
    return this.clone();
  }

  // ==================== Mutable Operations ====================

  /**
   * Add another vector (mutable)
   * @param other - Vector to add
   * @returns This vector for chaining
   */
  addMut(other: IVector2): Vector2 {
    this.x += other.x;
    this.y += other.y;
    return this;
  }

  /**
   * Subtract another vector (mutable)
   * @param other - Vector to subtract
   * @returns This vector for chaining
   */
  subtractMut(other: IVector2): Vector2 {
    this.x -= other.x;
    this.y -= other.y;
    return this;
  }

  /**
   * Scale by scalar (mutable)
   * @param scalar - Scale factor
   * @returns This vector for chaining
   */
  scaleMut(scalar: number): Vector2 {
    this.x *= scalar;
    this.y *= scalar;
    return this;
  }

  /**
   * Component-wise multiply (mutable)
   * @param other - Vector to multiply by
   * @returns This vector for chaining
   */
  multiplyMut(other: IVector2): Vector2 {
    this.x *= other.x;
    this.y *= other.y;
    return this;
  }

  /**
   * Divide by scalar (mutable)
   * @param scalar - Divisor
   * @returns This vector for chaining
   */
  divideMut(scalar: number): Vector2 {
    if (scalar === 0) {
      console.warn('[Vector2] Division by zero');
      return this;
    }
    this.x /= scalar;
    this.y /= scalar;
    return this;
  }

  /**
   * Negate (mutable)
   * @returns This vector for chaining
   */
  negateMut(): Vector2 {
    this.x = -this.x;
    this.y = -this.y;
    return this;
  }

  /**
   * Normalize (mutable)
   * @returns This vector for chaining
   */
  normalizeMut(): Vector2 {
    const len = this.length;
    if (len === 0) return this;
    return this.divideMut(len);
  }

  /**
   * Rotate by angle (mutable)
   * @param angle - Rotation angle in radians
   * @returns This vector for chaining
   */
  rotateMut(angle: number): Vector2 {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const x = this.x * cos - this.y * sin;
    const y = this.x * sin + this.y * cos;
    this.x = x;
    this.y = y;
    return this;
  }

  /**
   * Set components (mutable)
   * @param x - New x value
   * @param y - New y value
   * @returns This vector for chaining
   */
  set(x: number, y: number): Vector2 {
    this.x = x;
    this.y = y;
    return this;
  }

  /**
   * Copy from another vector (mutable)
   * @param other - Source vector
   * @returns This vector for chaining
   */
  copyFrom(other: IVector2): Vector2 {
    this.x = other.x;
    this.y = other.y;
    return this;
  }

  // ==================== Query Methods ====================

  /**
   * Get the length (magnitude) of the vector
   */
  get length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }

  /**
   * Get the squared length (avoids sqrt, faster for comparisons)
   */
  get lengthSquared(): number {
    return this.x * this.x + this.y * this.y;
  }

  /**
   * Get the angle of the vector in radians
   */
  get angle(): number {
    return Math.atan2(this.y, this.x);
  }

  /**
   * Check if vector is approximately zero
   * @param epsilon - Tolerance (default: 0.0001)
   */
  isZero(epsilon: number = 0.0001): boolean {
    return Math.abs(this.x) < epsilon && Math.abs(this.y) < epsilon;
  }

  /**
   * Check if vector is normalized (unit length)
   * @param epsilon - Tolerance (default: 0.0001)
   */
  isNormalized(epsilon: number = 0.0001): boolean {
    return Math.abs(this.lengthSquared - 1) < epsilon;
  }

  /**
   * Check if approximately equal to another vector
   * @param other - Vector to compare
   * @param epsilon - Tolerance (default: 0.0001)
   */
  approximately(other: IVector2, epsilon: number = 0.0001): boolean {
    return Math.abs(this.x - other.x) < epsilon && 
           Math.abs(this.y - other.y) < epsilon;
  }

  // ==================== Static Math Methods ====================

  /**
   * Dot product of two vectors
   * @param a - First vector
   * @param b - Second vector
   * @returns Dot product
   */
  dot(other: IVector2): number {
    return this.x * other.x + this.y * other.y;
  }

  /**
   * 2D cross product (returns scalar)
   * @param other - Other vector
   * @returns Cross product scalar
   */
  cross(other: IVector2): number {
    return this.x * other.y - this.y * other.x;
  }

  /**
   * Distance to another vector
   * @param other - Target vector
   * @returns Distance
   */
  distanceTo(other: IVector2): number {
    const dx = other.x - this.x;
    const dy = other.y - this.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Squared distance to another vector (faster)
   * @param other - Target vector
   * @returns Squared distance
   */
  distanceSquaredTo(other: IVector2): number {
    const dx = other.x - this.x;
    const dy = other.y - this.y;
    return dx * dx + dy * dy;
  }

  /**
   * Manhattan distance to another vector
   * @param other - Target vector
   * @returns Manhattan distance
   */
  manhattanDistanceTo(other: IVector2): number {
    return Math.abs(other.x - this.x) + Math.abs(other.y - this.y);
  }

  /**
   * Angle to another vector in radians
   * @param other - Target vector
   * @returns Angle in radians
   */
  angleTo(other: IVector2): number {
    return Math.atan2(other.y - this.y, other.x - this.x);
  }

  /**
   * Check if vector is within a radius of a point
   * @param point - Center point
   * @param radius - Radius to check
   * @returns True if within radius
   */
  isWithinRadius(point: IVector2, radius: number): boolean {
    return this.distanceSquaredTo(point) <= radius * radius;
  }

  // ==================== Conversion Methods ====================

  /**
   * Create a clone of this vector
   * @returns New vector with same components
   */
  clone(): Vector2 {
    return new Vector2(this.x, this.y);
  }

  /**
   * Convert to plain object
   * @returns Object with x and y properties
   */
  toObject(): IVector2 {
    return { x: this.x, y: this.y };
  }

  /**
   * Convert to array
   * @returns [x, y] array
   */
  toArray(): [number, number] {
    return [this.x, this.y];
  }

  /**
   * Convert to string
   * @param precision - Decimal places (default: 2)
   * @returns String representation
   */
  toString(precision: number = 2): string {
    return `(${this.x.toFixed(precision)}, ${this.y.toFixed(precision)})`;
  }

  /**
   * Convert to Phaser-compatible point
   * @returns Object compatible with Phaser
   */
  toPhaser(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  // ==================== Comparison ====================

  /**
   * Check equality with another vector
   * @param other - Vector to compare
   * @returns True if exactly equal
   */
  equals(other: IVector2): boolean {
    return this.x === other.x && this.y === other.y;
  }

  // ==================== Static Utility Functions ====================

  /**
   * Static dot product
   */
  static dot(a: IVector2, b: IVector2): number {
    return a.x * b.x + a.y * b.y;
  }

  /**
   * Static cross product
   */
  static cross(a: IVector2, b: IVector2): number {
    return a.x * b.y - a.y * b.x;
  }

  /**
   * Static distance
   */
  static distance(a: IVector2, b: IVector2): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Static squared distance
   */
  static distanceSquared(a: IVector2, b: IVector2): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return dx * dx + dy * dy;
  }

  /**
   * Static linear interpolation
   */
  static lerp(a: IVector2, b: IVector2, t: number): Vector2 {
    return new Vector2(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t
    );
  }

  /**
   * Static min (component-wise)
   */
  static min(a: IVector2, b: IVector2): Vector2 {
    return new Vector2(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y)
    );
  }

  /**
   * Static max (component-wise)
   */
  static max(a: IVector2, b: IVector2): Vector2 {
    return new Vector2(
      Math.max(a.x, b.x),
      Math.max(a.y, b.y)
    );
  }
}
