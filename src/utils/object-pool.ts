/**
 * Ninja Dungeon RL - Object Pooling System
 * 
 * Implements object pools for frequently created/destroyed game objects
 * to reduce garbage collection pressure and improve performance.
 * 
 * @module utils/object-pool
 * 
 * @architecture
 * ```
 * ObjectPool<T>
 *     │
 *     ├── active: Set<T>     (objects in use)
 *     ├── inactive: T[]       (objects available)
 *     ├── factory: () => T    (creates new objects)
 *     ├── reset: (T) => void  (resets object state)
 *     └── maxSize: number     (pool size limit)
 * 
 * Lifecycle:
 * 1. acquire() → Get object from pool (or create new)
 * 2. Use object
 * 3. release() → Return object to pool for reuse
 * ```
 * 
 * @performance
 * - Eliminates allocation/deallocation overhead
 * - Reduces GC pauses by reusing memory
 * - Pre-warming pool prevents frame hiccups
 * - Configurable pool sizes per object type
 * 
 * @usage
 * ```typescript
 * // Create pool for projectiles
 * const projectilePool = new ObjectPool(
 *   () => new Projectile(),
 *   (p) => p.reset(),
 *   100 // pre-warm size
 * );
 * 
 * // Acquire object
 * const bullet = projectilePool.acquire();
 * bullet.init(x, y, velocity);
 * 
 * // Release when done
 * projectilePool.release(bullet);
 * ```
 */

// ============================================
// Types
// ============================================

/**
 * Poolable interface - objects that can be pooled
 */
export interface Poolable {
  /** Reset object to initial state for reuse */
  reset(): void;
  /** Whether object is currently active */
  active: boolean;
  /** Optional ID for tracking */
  id?: string;
}

/**
 * Object pool configuration
 */
export interface PoolConfig {
  /** Initial number of objects to pre-create */
  initialSize: number;
  /** Maximum pool size (0 = unlimited) */
  maxSize: number;
  /** Whether to auto-expand pool when empty */
  autoExpand: boolean;
  /** Number of objects to add when expanding */
  expandSize: number;
  /** Whether to shrink pool when objects are unused */
  autoShrink: boolean;
  /** Time in ms before unused objects are removed */
  shrinkDelay: number;
}

/**
 * Pool statistics
 */
export interface PoolStats {
  active: number;
  inactive: number;
  total: number;
  maxSize: number;
  hits: number;
  misses: number;
  hitRate: number;
}

/**
 * Default pool configuration
 */
const DEFAULT_CONFIG: PoolConfig = {
  initialSize: 10,
  maxSize: 100,
  autoExpand: true,
  expandSize: 10,
  autoShrink: false,
  shrinkDelay: 60000
};

// ============================================
// Object Pool Implementation
// ============================================

/**
 * Generic object pool for reusable game objects
 * 
 * Manages a pool of pre-allocated objects that can be acquired,
 * used, and released for reuse. This eliminates the overhead of
 * frequent object creation and garbage collection.
 * 
 * @template T The type of objects in the pool
 */
export class ObjectPool<T extends Poolable> {
  private factory: () => T;
  private resetFn: (obj: T) => void;
  private config: PoolConfig;
  
  private active: Set<T> = new Set();
  private inactive: T[] = [];
  private lastUseTime: Map<T, number> = new Map();
  
  // Statistics
  private hits: number = 0;
  private misses: number = 0;
  
  /**
   * Create a new object pool
   * @param factory Function to create new objects
   * @param resetFn Function to reset objects for reuse
   * @param initialSize Initial number of objects to pre-create
   * @param config Pool configuration
   */
  constructor(
    factory: () => T,
    resetFn: (obj: T) => void = (obj) => obj.reset(),
    initialSize: number = DEFAULT_CONFIG.initialSize,
    config: Partial<PoolConfig> = {}
  ) {
    this.factory = factory;
    this.resetFn = resetFn;
    this.config = { ...DEFAULT_CONFIG, initialSize, ...config };
    
    // Pre-warm pool
    this.prewarm(this.config.initialSize);
  }
  
  /**
   * Pre-create objects in the pool
   * @param count Number of objects to create
   */
  prewarm(count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.config.maxSize > 0 && this.totalSize >= this.config.maxSize) {
        break;
      }
      
      const obj = this.factory();
      obj.active = false;
      this.inactive.push(obj);
    }
  }
  
  /**
   * Acquire an object from the pool
   * @returns An object ready for use
   */
  acquire(): T {
    let obj: T;
    
    if (this.inactive.length > 0) {
      // Get from pool
      obj = this.inactive.pop()!;
      this.hits++;
    } else if (this.config.autoExpand) {
      // Create new object
      obj = this.factory();
      this.misses++;
    } else {
      throw new Error('Object pool exhausted and auto-expand is disabled');
    }
    
    obj.active = true;
    this.active.add(obj);
    this.lastUseTime.set(obj, Date.now());
    
    return obj;
  }
  
  /**
   * Acquire multiple objects at once
   * @param count Number of objects to acquire
   * @returns Array of objects
   */
  acquireBatch(count: number): T[] {
    const objects: T[] = [];
    for (let i = 0; i < count; i++) {
      objects.push(this.acquire());
    }
    return objects;
  }
  
  /**
   * Release an object back to the pool
   * @param obj The object to release
   */
  release(obj: T): void {
    if (!this.active.has(obj)) {
      console.warn('Attempting to release object not in active set');
      return;
    }
    
    this.active.delete(obj);
    this.resetFn(obj);
    obj.active = false;
    
    // Return to pool if under max size
    if (this.config.maxSize === 0 || this.inactive.length < this.config.maxSize) {
      this.inactive.push(obj);
    }
    
    this.lastUseTime.delete(obj);
  }
  
  /**
   * Release multiple objects at once
   * @param objects Array of objects to release
   */
  releaseBatch(objects: T[]): void {
    for (const obj of objects) {
      this.release(obj);
    }
  }
  
  /**
   * Release all active objects
   */
  releaseAll(): void {
    const toRelease = Array.from(this.active);
    for (const obj of toRelease) {
      this.release(obj);
    }
  }
  
  /**
   * Clear the entire pool
   */
  clear(): void {
    this.active.clear();
    this.inactive = [];
    this.lastUseTime.clear();
  }
  
  /**
   * Get all active objects
   * @returns Set of active objects
   */
  getActive(): Set<T> {
    return new Set(this.active);
  }
  
  /**
   * Get pool statistics
   */
  getStats(): PoolStats {
    return {
      active: this.active.size,
      inactive: this.inactive.length,
      total: this.totalSize,
      maxSize: this.config.maxSize,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hits + this.misses > 0 
        ? this.hits / (this.hits + this.misses) 
        : 0
    };
  }
  
  /**
   * Get total pool size (active + inactive)
   */
  get totalSize(): number {
    return this.active.size + this.inactive.length;
  }
  
  /**
   * Get number of active objects
   */
  get activeCount(): number {
    return this.active.size;
  }
  
  /**
   * Get number of available objects
   */
  get availableCount(): number {
    return this.inactive.length;
  }
}

// ============================================
// Pre-built Pools
// ============================================

/**
 * Projectile object for pooling
 */
export class Projectile implements Poolable {
  active: boolean = false;
  id: string = '';
  x: number = 0;
  y: number = 0;
  velocityX: number = 0;
  velocityY: number = 0;
  damage: number = 0;
  lifetime: number = 0;
  maxLifetime: number = 5000;
  type: string = 'default';
  
  reset(): void {
    this.x = 0;
    this.y = 0;
    this.velocityX = 0;
    this.velocityY = 0;
    this.damage = 0;
    this.lifetime = 0;
    this.type = 'default';
  }
  
  init(x: number, y: number, vx: number, vy: number, damage: number, type: string = 'default'): void {
    this.x = x;
    this.y = y;
    this.velocityX = vx;
    this.velocityY = vy;
    this.damage = damage;
    this.lifetime = 0;
    this.type = type;
    this.active = true;
  }
  
  update(dt: number): boolean {
    this.x += this.velocityX * dt;
    this.y += this.velocityY * dt;
    this.lifetime += dt * 1000;
    
    // Return false if should be destroyed
    return this.lifetime < this.maxLifetime;
  }
}

/**
 * Particle object for visual effects
 */
export class Particle implements Poolable {
  active: boolean = false;
  x: number = 0;
  y: number = 0;
  velocityX: number = 0;
  velocityY: number = 0;
  scale: number = 1;
  alpha: number = 1;
  color: number = 0xffffff;
  lifetime: number = 0;
  maxLifetime: number = 1000;
  gravity: number = 0;
  
  reset(): void {
    this.x = 0;
    this.y = 0;
    this.velocityX = 0;
    this.velocityY = 0;
    this.scale = 1;
    this.alpha = 1;
    this.color = 0xffffff;
    this.lifetime = 0;
    this.gravity = 0;
  }
  
  init(
    x: number, 
    y: number, 
    vx: number, 
    vy: number, 
    color: number = 0xffffff,
    scale: number = 1,
    lifetime: number = 1000,
    gravity: number = 0
  ): void {
    this.x = x;
    this.y = y;
    this.velocityX = vx;
    this.velocityY = vy;
    this.color = color;
    this.scale = scale;
    this.alpha = 1;
    this.lifetime = 0;
    this.maxLifetime = lifetime;
    this.gravity = gravity;
    this.active = true;
  }
  
  update(dt: number): boolean {
    this.velocityY += this.gravity * dt;
    this.x += this.velocityX * dt;
    this.y += this.velocityY * dt;
    this.lifetime += dt * 1000;
    
    // Fade out
    const progress = this.lifetime / this.maxLifetime;
    this.alpha = 1 - progress;
    this.scale = 1 - progress * 0.5;
    
    return this.lifetime < this.maxLifetime;
  }
}

/**
 * Damage number for floating text
 */
export class DamageNumber implements Poolable {
  active: boolean = false;
  x: number = 0;
  y: number = 0;
  value: number = 0;
  color: number = 0xff0000;
  scale: number = 1;
  alpha: number = 1;
  lifetime: number = 0;
  maxLifetime: number = 1000;
  velocityY: number = -50;
  
  reset(): void {
    this.x = 0;
    this.y = 0;
    this.value = 0;
    this.color = 0xff0000;
    this.scale = 1;
    this.alpha = 1;
    this.lifetime = 0;
    this.velocityY = -50;
  }
  
  init(x: number, y: number, value: number, isHeal: boolean = false): void {
    this.x = x;
    this.y = y;
    this.value = value;
    this.color = isHeal ? 0x00ff00 : 0xff0000;
    this.scale = 1.5;
    this.alpha = 1;
    this.lifetime = 0;
    this.velocityY = -50;
    this.active = true;
  }
  
  update(dt: number): boolean {
    this.y += this.velocityY * dt;
    this.lifetime += dt * 1000;
    
    const progress = this.lifetime / this.maxLifetime;
    this.alpha = 1 - progress;
    this.scale = 1.5 - progress * 0.5;
    
    return this.lifetime < this.maxLifetime;
  }
}

// ============================================
// Pool Manager
// ============================================

/**
 * Manages multiple object pools
 * 
 * Central manager for all object pools in the game.
 * Provides convenient access to typed pools and
 * handles pool statistics and cleanup.
 */
export class PoolManager {
  private pools: Map<string, ObjectPool<any>> = new Map();
  
  /**
   * Register a pool with a name
   * @param name Pool identifier
   * @param pool The object pool
   */
  register<T extends Poolable>(name: string, pool: ObjectPool<T>): void {
    this.pools.set(name, pool);
  }
  
  /**
   * Get a pool by name
   * @param name Pool identifier
   * @returns The object pool or undefined
   */
  get<T extends Poolable>(name: string): ObjectPool<T> | undefined {
    return this.pools.get(name);
  }
  
  /**
   * Acquire an object from a named pool
   * @param name Pool identifier
   * @returns An object from the pool
   */
  acquire<T extends Poolable>(name: string): T {
    const pool = this.pools.get(name);
    if (!pool) {
      throw new Error(`Pool '${name}' not found`);
    }
    return pool.acquire();
  }
  
  /**
   * Release an object to its pool
   * @param name Pool identifier
   * @param obj Object to release
   */
  release<T extends Poolable>(name: string, obj: T): void {
    const pool = this.pools.get(name);
    if (!pool) {
      throw new Error(`Pool '${name}' not found`);
    }
    pool.release(obj);
  }
  
  /**
   * Release all objects in all pools
   */
  releaseAll(): void {
    for (const pool of this.pools.values()) {
      pool.releaseAll();
    }
  }
  
  /**
   * Clear all pools
   */
  clearAll(): void {
    for (const pool of this.pools.values()) {
      pool.clear();
    }
  }
  
  /**
   * Get statistics for all pools
   */
  getAllStats(): Map<string, PoolStats> {
    const stats = new Map<string, PoolStats>();
    for (const [name, pool] of this.pools) {
      stats.set(name, pool.getStats());
    }
    return stats;
  }
  
  /**
   * Get total number of active objects across all pools
   */
  get totalActive(): number {
    let total = 0;
    for (const pool of this.pools.values()) {
      total += pool.activeCount;
    }
    return total;
  }
}

// ============================================
// Default Pool Manager Instance
// ============================================

/**
 * Global pool manager instance
 */
export const poolManager = new PoolManager();

/**
 * Initialize default game pools
 */
export function initializeDefaultPools(): void {
  // Projectile pool
  poolManager.register('projectiles', new ObjectPool(
    () => new Projectile(),
    (p) => p.reset(),
    50,
    { maxSize: 200, autoExpand: true }
  ));
  
  // Particle pool
  poolManager.register('particles', new ObjectPool(
    () => new Particle(),
    (p) => p.reset(),
    100,
    { maxSize: 500, autoExpand: true }
  ));
  
  // Damage number pool
  poolManager.register('damageNumbers', new ObjectPool(
    () => new DamageNumber(),
    (d) => d.reset(),
    20,
    { maxSize: 100, autoExpand: true }
  ));
  
  console.log('[Pool Manager] Default pools initialized');
}
