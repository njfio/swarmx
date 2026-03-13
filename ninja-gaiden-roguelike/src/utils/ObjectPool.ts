/**
 * ObjectPool - Performance optimization for frequently created/destroyed objects
 * 
 * Object pooling avoids garbage collection spikes by reusing objects instead
 * of creating new ones. Essential for projectiles, particles, and enemies.
 * 
 * @module utils/ObjectPool
 */

/**
 * Factory function type for creating new pool objects
 */
export type Factory<T> = () => T;

/**
 * Reset function type for preparing objects for reuse
 */
export type Reset<T> = (obj: T) => void;

/**
 * Pool configuration options
 */
export interface PoolConfig<T> {
  /** Factory function to create new objects */
  factory: Factory<T>;
  
  /** Reset function to prepare objects for reuse */
  reset?: Reset<T>;
  
  /** Initial number of objects to pre-allocate */
  initialSize?: number;
  
  /** Maximum pool size (0 = unlimited) */
  maxSize?: number;
  
  /** Whether to automatically grow the pool when empty */
  autoGrow?: boolean;
  
  /** Growth increment when auto-growing */
  growthStep?: number;
}

/**
 * Pooled object wrapper with metadata
 */
interface PoolEntry<T> {
  object: T;
  inUse: boolean;
  lastUsed: number;
}

/**
 * Object Pool implementation
 */
export class ObjectPool<T> {
  private entries: PoolEntry<T>[] = [];
  private factory: Factory<T>;
  private reset: Reset<T> | null;
  private maxSize: number;
  private autoGrow: boolean;
  private growthStep: number;
  
  // Statistics
  private totalCreated: number = 0;
  private totalAcquired: number = 0;
  private totalReleased: number = 0;
  private peakUsage: number = 0;
  
  constructor(config: PoolConfig<T>) {
    this.factory = config.factory;
    this.reset = config.reset || null;
    this.maxSize = config.maxSize || 0;
    this.autoGrow = config.autoGrow !== false;
    this.growthStep = config.growthStep || 10;
    
    // Pre-allocate initial objects
    const initialSize = config.initialSize || 0;
    for (let i = 0; i < initialSize; i++) {
      this.entries.push(this.createEntry());
    }
  }
  
  /**
   * Create a new pool entry
   */
  private createEntry(): PoolEntry<T> {
    this.totalCreated++;
    return {
      object: this.factory(),
      inUse: false,
      lastUsed: 0,
    };
  }
  
  /**
   * Acquire an object from the pool
   */
  acquire(): T {
    // Find an available object
    let entry = this.entries.find(e => !e.inUse);
    
    // If no available object, try to grow the pool
    if (!entry) {
      if (this.autoGrow && (this.maxSize === 0 || this.entries.length < this.maxSize)) {
        // Create new entries
        const newCount = Math.min(
          this.growthStep,
          this.maxSize > 0 ? this.maxSize - this.entries.length : this.growthStep
        );
        
        for (let i = 0; i < newCount; i++) {
          this.entries.push(this.createEntry());
        }
        
        entry = this.entries.find(e => !e.inUse);
      }
      
      if (!entry) {
        console.warn('[ObjectPool] Pool exhausted and cannot grow');
        // Return a temporary object (not pooled)
        return this.factory();
      }
    }
    
    // Mark as in use
    entry.inUse = true;
    entry.lastUsed = Date.now();
    
    // Update statistics
    this.totalAcquired++;
    const currentUsage = this.entries.filter(e => e.inUse).length;
    if (currentUsage > this.peakUsage) {
      this.peakUsage = currentUsage;
    }
    
    return entry.object;
  }
  
  /**
   * Release an object back to the pool
   */
  release(obj: T): void {
    const entry = this.entries.find(e => e.object === obj);
    
    if (!entry) {
      console.warn('[ObjectPool] Attempted to release object not from this pool');
      return;
    }
    
    if (!entry.inUse) {
      console.warn('[ObjectPool] Attempted to release object that was not in use');
      return;
    }
    
    // Reset the object if a reset function is provided
    if (this.reset) {
      this.reset(obj);
    }
    
    entry.inUse = false;
    this.totalReleased++;
  }
  
  /**
   * Release all objects back to the pool
   */
  releaseAll(): void {
    for (const entry of this.entries) {
      if (entry.inUse) {
        if (this.reset) {
          this.reset(entry.object);
        }
        entry.inUse = false;
        this.totalReleased++;
      }
    }
  }
  
  /**
   * Pre-warm the pool with additional objects
   */
  prewarm(count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.maxSize > 0 && this.entries.length >= this.maxSize) {
        break;
      }
      this.entries.push(this.createEntry());
    }
  }
  
  /**
   * Trim the pool to a target size
   */
  trim(targetSize: number): number {
    const unusedEntries = this.entries.filter(e => !e.inUse);
    const toRemove = Math.max(0, this.entries.length - targetSize);
    let removed = 0;
    
    // Sort by last used (oldest first)
    unusedEntries.sort((a, b) => a.lastUsed - b.lastUsed);
    
    for (let i = 0; i < toRemove && i < unusedEntries.length; i++) {
      const entry = unusedEntries[i];
      const index = this.entries.indexOf(entry);
      if (index >= 0) {
        this.entries.splice(index, 1);
        removed++;
      }
    }
    
    return removed;
  }
  
  /**
   * Get pool statistics
   */
  getStats(): PoolStats {
    const inUse = this.entries.filter(e => e.inUse).length;
    const available = this.entries.length - inUse;
    
    return {
      total: this.entries.length,
      inUse,
      available,
      totalCreated: this.totalCreated,
      totalAcquired: this.totalAcquired,
      totalReleased: this.totalReleased,
      peakUsage: this.peakUsage,
      utilizationRate: this.entries.length > 0 ? inUse / this.entries.length : 0,
    };
  }
  
  /**
   * Clear the pool
   */
  clear(): void {
    this.entries = [];
    this.totalCreated = 0;
    this.totalAcquired = 0;
    this.totalReleased = 0;
    this.peakUsage = 0;
  }
  
  /**
   * Get the number of available objects
   */
  get availableCount(): number {
    return this.entries.filter(e => !e.inUse).length;
  }
  
  /**
   * Get the number of objects in use
   */
  get inUseCount(): number {
    return this.entries.filter(e => e.inUse).length;
  }
  
  /**
   * Get the total pool size
   */
  get size(): number {
    return this.entries.length;
  }
  
  /**
   * Check if the pool is empty (no available objects)
   */
  get isEmpty(): boolean {
    return this.availableCount === 0;
  }
  
  /**
   * Iterate over all objects in the pool
   */
  *[Symbol.iterator](): Iterator<T> {
    for (const entry of this.entries) {
      yield entry.object;
    }
  }
  
  /**
   * Iterate over all in-use objects
   */
  *inUse(): IterableIterator<T> {
    for (const entry of this.entries) {
      if (entry.inUse) {
        yield entry.object;
      }
    }
  }
  
  /**
   * Iterate over all available objects
   */
  *available(): IterableIterator<T> {
    for (const entry of this.entries) {
      if (!entry.inUse) {
        yield entry.object;
      }
    }
  }
}

/**
 * Pool statistics interface
 */
export interface PoolStats {
  total: number;
  inUse: number;
  available: number;
  totalCreated: number;
  totalAcquired: number;
  totalReleased: number;
  peakUsage: number;
  utilizationRate: number;
}

/**
 * Pool Manager - Manages multiple named pools
 */
export class PoolManager {
  private pools: Map<string, ObjectPool<any>> = new Map();
  
  /**
   * Register a new pool
   */
  register<T>(name: string, config: PoolConfig<T>): ObjectPool<T> {
    const pool = new ObjectPool<T>(config);
    this.pools.set(name, pool);
    return pool;
  }
  
  /**
   * Get a pool by name
   */
  get<T>(name: string): ObjectPool<T> | undefined {
    return this.pools.get(name);
  }
  
  /**
   * Acquire an object from a named pool
   */
  acquire<T>(name: string): T | undefined {
    const pool = this.pools.get(name);
    return pool?.acquire();
  }
  
  /**
   * Release an object to a named pool
   */
  release<T>(name: string, obj: T): void {
    const pool = this.pools.get(name);
    pool?.release(obj);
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
   * Clear all pools
   */
  clearAll(): void {
    for (const pool of this.pools.values()) {
      pool.clear();
    }
    this.pools.clear();
  }
}

// Singleton instance
export const poolManager = new PoolManager();

// Pre-configured pools for common game objects
export const GamePools = {
  PROJECTILES: 'projectiles',
  PARTICLES: 'particles',
  ENEMIES: 'enemies',
  ITEMS: 'items',
  DAMAGE_NUMBERS: 'damageNumbers',
} as const;
