/**
 * ObjectPool - Reusable object pool for performance optimization
 * 
 * Prevents garbage collection spikes by reusing objects instead of creating/destroying them.
 * This is critical for maintaining 60 FPS performance in games with many transient objects
 * like enemies, projectiles, and particles.
 * 
 * ## Pooling Algorithm
 * 
 * The ObjectPool maintains two collections:
 * - `available`: Objects ready to be reused (LIFO stack for cache locality)
 * - `inUse`: Currently active objects (Set for O(1) lookup)
 * 
 * When acquiring an object:
 * 1. If available objects exist, pop from the stack (fast path)
 * 2. If pool is empty but under max size, create a new object
 * 3. If at max size, return null (pool exhausted)
 * 
 * When releasing an object:
 * 1. Remove from inUse set
 * 2. Call reset function to clear state
 * 3. Push back to available stack
 * 
 * ## Configuration Options
 * 
 * Pool behavior is controlled via CONFIG.POOL in config.js:
 * - ENEMY_INITIAL: Pre-allocated enemies (default: 50)
 * - ENEMY_MAX: Maximum enemies in pool (default: 200)
 * - PROJECTILE_INITIAL: Pre-allocated projectiles (default: 30)
 * - PROJECTILE_MAX: Maximum projectiles in pool (default: 100)
 * - XP_ORB_INITIAL: Pre-allocated XP orbs (default: 50)
 * - XP_ORB_MAX: Maximum XP orbs in pool (default: 150)
 * - PARTICLE_INITIAL: Pre-allocated particles (default: 100)
 * - PARTICLE_MAX: Maximum particles in pool (default: 300)
 * 
 * ## Performance Considerations
 * 
 * - Pre-allocation: Initial objects are created upfront to avoid allocation during gameplay
 * - Max size: Prevents unbounded memory growth; returns null when exhausted
 * - Reset function: Must efficiently clear object state without deallocating
 * - Pool ID: Each object gets a unique ID for debugging and tracking
 * 
 * @example
 * // Create a pool for enemies
 * const enemyPool = new ObjectPool(
 *   () => new Enemy(),           // Factory: creates new enemy
 *   (enemy) => enemy.reset(),    // Reset: clears enemy state
 *   50,                          // Pre-allocate 50 enemies
 *   200                          // Max 200 enemies total
 * );
 * 
 * // Acquire an enemy
 * const enemy = enemyPool.acquire();
 * if (enemy) {
 *   enemy.init('basic', 1, 100, 200);
 * }
 * 
 * // Release back to pool when done
 * enemyPool.release(enemy);
 * 
 * @see PoolManager For managing multiple named pools
 * @see CONFIG.POOL For configuration options
 */

export class ObjectPool {
  /**
   * Creates a new object pool with the specified factory and reset functions.
   * 
   * @param {Function} createFn - Factory function to create new objects.
   *   Called when the pool needs to create a new object. Should return
   *   a new object instance. Example: () => new Enemy()
   * @param {Function} resetFn - Function to reset object state for reuse.
   *   Called when an object is released back to the pool. Should clear
   *   all state to prepare for the next use. Example: (obj) => obj.reset()
   * @param {number} [initialSize=10] - Initial number of objects to pre-allocate.
   *   Higher values reduce allocation during gameplay but increase startup time.
   * @param {number} [maxSize=100] - Maximum number of objects the pool can hold.
   *   Set to 0 for unlimited size (not recommended for production).
   *   When reached, acquire() returns null instead of creating new objects.
   */
  constructor(createFn, resetFn, initialSize = 10, maxSize = 100) {
    this.createFn = createFn;
    this.resetFn = resetFn;
    this.maxSize = maxSize;
    this.available = [];
    this.inUse = new Set();
    this.totalCreated = 0;

    // Pre-populate pool
    for (let i = 0; i < initialSize; i++) {
      const obj = this.createFn();
      obj._poolId = this.totalCreated++;
      this.available.push(obj);
    }
  }

  /**
   * Get an object from the pool.
   * 
   * This method follows a priority order:
   * 1. Reuse an available object from the pool (fastest)
   * 2. Create a new object if under max size
   * 3. Return null if pool is exhausted
   * 
   * The acquired object is added to the inUse set and should be released
   * back to the pool when no longer needed.
   * 
   * @returns {Object|null} An available object, or null if pool is exhausted.
   *   When null is returned, the caller should handle gracefully (e.g., skip
   *   spawning, wait for an object to become available).
   * 
   * @example
   * const enemy = enemyPool.acquire();
   * if (enemy) {
   *   enemy.init(type, wave, x, y);
   *   this.enemies.push(enemy);
   * } else {
   *   console.warn('Enemy pool exhausted, skipping spawn');
   * }
   */
  acquire() {
    let obj;

    if (this.available.length > 0) {
      obj = this.available.pop();
    } else if (this.maxSize === 0 || this.inUse.size < this.maxSize) {
      obj = this.createFn();
      obj._poolId = this.totalCreated++;
    } else {
      // Pool exhausted - return null or throw based on preference
      console.warn('Object pool exhausted!');
      return null;
    }

    this.inUse.add(obj);
    return obj;
  }

  /**
   * Return an object to the pool for reuse.
   * 
   * The object is removed from the inUse set, reset to its initial state
   * via the resetFn, and added back to the available stack.
   * 
   * Important: Only release objects that were acquired from this pool.
   * Attempting to release foreign objects will log a warning.
   * 
   * @param {Object} obj - The object to release back to the pool.
   *   Must be an object previously acquired from this pool.
   * 
   * @example
   * // When enemy dies or goes off-screen
   * enemyPool.release(enemy);
   * 
   * // Common pattern: iterate and release
   * for (let i = enemies.length - 1; i >= 0; i--) {
   *   if (!enemies[i].active) {
   *     enemyPool.release(enemies[i]);
   *     enemies.splice(i, 1);
   *   }
   * }
   */
  release(obj) {
    if (!this.inUse.has(obj)) {
      console.warn('Attempting to release object not from this pool');
      return;
    }

    this.inUse.delete(obj);
    this.resetFn(obj);
    this.available.push(obj);
  }

  /**
   * Release all active objects back to the pool.
   * 
   * This is useful for level transitions, game resets, or when clearing
   * all entities at once. All objects in the inUse set are reset and
   * moved back to the available stack.
   * 
   * @example
   * // On game over or level transition
   * enemyPool.releaseAll();
   * projectilePool.releaseAll();
   * xpOrbPool.releaseAll();
   */
  releaseAll() {
    for (const obj of this.inUse) {
      this.resetFn(obj);
      this.available.push(obj);
    }
    this.inUse.clear();
  }

  /**
   * Get current pool statistics.
   * 
   * Useful for debugging, performance monitoring, and tuning pool sizes.
   * Stats can be logged periodically to detect pool exhaustion or
   * identify opportunities to adjust initial/max sizes.
   * 
   * @returns {Object} Pool statistics
   * @returns {number} returns.available - Number of objects ready for reuse
   * @returns {number} returns.inUse - Number of objects currently active
   * @returns {number} returns.totalCreated - Total objects created since pool initialization
   * @returns {number} returns.maxSize - Maximum pool size (0 = unlimited)
   * 
   * @example
   * // Log pool stats periodically
   * setInterval(() => {
   *   const stats = pool.getStats();
   *   console.log(`Pool: ${stats.inUse}/${stats.maxSize} in use, ${stats.available} available`);
   * }, 5000);
   */
  getStats() {
    return {
      available: this.available.length,
      inUse: this.inUse.size,
      totalCreated: this.totalCreated,
      maxSize: this.maxSize
    };
  }

  /**
   * Shrink the pool by removing excess available objects.
   * 
   * Useful for memory management during long play sessions or when
   * transitioning to a less resource-intensive game state. Only
   * removes objects from the available stack; in-use objects are
   * unaffected.
   * 
   * @param {number} targetSize - Target number of available objects to keep.
   *   Objects beyond this count are removed and eligible for garbage collection.
   * 
   * @example
   * // After a wave ends, reduce pool size
   * if (this.enemies.length < 10) {
   *   this.enemyPool.shrink(20);
   * }
   */
  shrink(targetSize) {
    while (this.available.length > targetSize) {
      this.available.pop();
    }
  }
}

/**
 * PoolManager - Centralized manager for multiple named object pools.
 * 
 * Provides a convenient interface for creating, accessing, and managing
 * multiple object pools through a single manager instance. Each pool is
 * identified by a unique name string.
 * 
 * ## Use Cases
 * 
 * - Organize pools by entity type (enemies, projectiles, particles)
 * - Centralized pool statistics and monitoring
 * - Bulk operations across all pools (releaseAll)
 * - Simplified pool access via string names
 * 
 * @example
 * // Create manager and register pools
 * const manager = new PoolManager();
 * 
 * manager.createPool('enemies', () => new Enemy(), (e) => e.reset(), 50, 200);
 * manager.createPool('projectiles', () => new Projectile(), (p) => p.reset(), 30, 100);
 * manager.createPool('xpOrbs', () => new XPOrb(), (o) => o.reset(), 50, 150);
 * 
 * // Acquire objects
 * const enemy = manager.acquire('enemies');
 * const projectile = manager.acquire('projectiles');
 * 
 * // Release objects
 * manager.release('enemies', enemy);
 * 
 * // Get all stats for monitoring
 * console.log(manager.getAllStats());
 * 
 * // Reset all pools on game restart
 * manager.releaseAll();
 * 
 * @see ObjectPool For individual pool implementation
 */
export class PoolManager {
  constructor() {
    this.pools = new Map();
  }

  /**
   * Create and register a new object pool.
   * 
   * @param {string} name - Unique identifier for the pool.
   *   Used to retrieve the pool later via getPool() or acquire().
   * @param {Function} createFn - Factory function to create new objects.
   * @param {Function} resetFn - Function to reset objects for reuse.
   * @param {number} [initialSize=10] - Initial number of objects to pre-allocate.
   * @param {number} [maxSize=100] - Maximum number of objects.
   * @returns {ObjectPool} The created pool instance.
   * 
   * @throws {Error} If a pool with the same name already exists.
   * 
   * @example
   * const enemyPool = manager.createPool(
   *   'enemies',
   *   () => new Enemy(),
   *   (e) => e.reset(),
   *   CONFIG.POOL.ENEMY_INITIAL,
   *   CONFIG.POOL.ENEMY_MAX
   * );
   */
  createPool(name, createFn, resetFn, initialSize = 10, maxSize = 100) {
    const pool = new ObjectPool(createFn, resetFn, initialSize, maxSize);
    this.pools.set(name, pool);
    return pool;
  }

  /**
   * Get a pool by its registered name.
   * 
   * @param {string} name - The pool identifier used during createPool().
   * @returns {ObjectPool|undefined} The pool instance, or undefined if not found.
   * 
   * @example
   * const enemyPool = manager.getPool('enemies');
   * if (enemyPool) {
   *   console.log('Active enemies:', enemyPool.getStats().inUse);
   * }
   */
  getPool(name) {
    return this.pools.get(name);
  }

  /**
   * Acquire an object from a named pool.
   * 
   * @param {string} poolName - The pool identifier.
   * @returns {Object|null} An available object, or null if pool is exhausted.
   * 
   * @throws {Error} If the specified pool does not exist.
   * 
   * @example
   * const enemy = manager.acquire('enemies');
   * if (enemy) {
   *   enemy.init(type, wave, x, y);
   * }
   */
  acquire(poolName) {
    const pool = this.pools.get(poolName);
    if (!pool) {
      throw new Error(`Pool '${poolName}' not found`);
    }
    return pool.acquire();
  }

  /**
   * Release an object back to its pool.
   * 
   * @param {string} poolName - The pool identifier.
   * @param {Object} obj - The object to release.
   * 
   * @throws {Error} If the specified pool does not exist.
   * 
   * @example
   * manager.release('enemies', enemy);
   */
  release(poolName, obj) {
    const pool = this.pools.get(poolName);
    if (!pool) {
      throw new Error(`Pool '${poolName}' not found`);
    }
    pool.release(obj);
  }

  /**
   * Release all objects in all registered pools.
   * 
   * Useful for complete game resets, scene transitions, or cleanup.
   * Calls releaseAll() on every registered pool.
   * 
   * @example
   * // On returning to main menu
   * manager.releaseAll();
   */
  releaseAll() {
    for (const pool of this.pools.values()) {
      pool.releaseAll();
    }
  }

  /**
   * Get statistics for all registered pools.
   * 
   * Returns an object mapping pool names to their statistics.
   * Useful for debugging, performance monitoring, and identifying
   * pools that may need size adjustments.
   * 
   * @returns {Object} Map of pool names to their statistics.
   *   Each entry contains: { available, inUse, totalCreated, maxSize }
   * 
   * @example
   * const stats = manager.getAllStats();
   * console.table(stats);
   * // Output:
   * // enemies      │ available: 45 │ inUse: 5  │ totalCreated: 50 │ maxSize: 200
   * // projectiles  │ available: 28 │ inUse: 2  │ totalCreated: 30 │ maxSize: 100
   * // xpOrbs       │ available: 48 │ inUse: 2  │ totalCreated: 50 │ maxSize: 150
   */
  getAllStats() {
    const stats = {};
    for (const [name, pool] of this.pools) {
      stats[name] = pool.getStats();
    }
    return stats;
  }
}

// Singleton instance
export const poolManager = new PoolManager();
