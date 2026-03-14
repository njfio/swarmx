/**
 * Ninja Dungeon RL - Path Cache Module
 * 
 * Implements path caching with TTL (Time-To-Live) to avoid redundant
 * pathfinding computations. Critical for AI agents that repeatedly
 * request paths to the same destinations.
 * 
 * ============================================================================
 * PERFORMANCE IMPACT
 * ============================================================================
 * 
 * Without caching, A* pathfinding is O(w*h) per request. With caching:
 * - Cache hits: O(1) lookup
 * - Cache misses: Full A* computation + cache storage
 * - Typical hit rate: 60-80% for AI agents
 * 
 * ============================================================================
 * CACHE INVALIDATION STRATEGY
 * ============================================================================
 * 
 * Paths are invalidated when:
 * 1. TTL expires (default 5 seconds)
 * 2. Tiles in the path change (wall placed/removed)
 * 3. Cache size limit reached (LRU eviction)
 * 4. Manual invalidation
 * 
 * @module dungeon/path-cache
 */

import { Point, DungeonState } from '@types/index';
import { getTile, isWall } from './tiles';
import { PathfindingResult } from './pathfinding';

/**
 * Cached path entry
 */
interface CachedPath {
  /** Start position hash */
  startKey: string;
  
  /** End position hash */
  endKey: string;
  
  /** Computed path result */
  result: PathfindingResult;
  
  /** Timestamp when cached (ms) */
  timestamp: number;
  
  /** Tiles that make up this path (for invalidation) */
  pathTiles: string[];
  
  /** Access count for LRU */
  accessCount: number;
  
  /** Last access time */
  lastAccess: number;
}

/**
 * Path cache configuration
 */
export interface PathCacheConfig {
  /** Maximum number of cached paths */
  maxSize: number;
  
  /** Time-to-live in milliseconds */
  ttlMs: number;
  
  /** Enable automatic cleanup of expired entries */
  autoCleanup: boolean;
  
  /** Cleanup interval in milliseconds */
  cleanupIntervalMs: number;
  
  /** Track cache statistics */
  enableStats: boolean;
}

/**
 * Default path cache configuration
 */
export const DEFAULT_PATH_CACHE_CONFIG: PathCacheConfig = {
  maxSize: 1000,
  ttlMs: 5000,        // 5 seconds
  autoCleanup: true,
  cleanupIntervalMs: 10000,  // 10 seconds
  enableStats: true
};

/**
 * Cache statistics
 */
export interface CacheStats {
  hits: number;
  misses: number;
  evictions: number;
  invalidations: number;
  hitRate: number;
  currentSize: number;
  maxSize: number;
}

/**
 * Path cache implementation
 * 
 * Uses a Map for O(1) lookups and implements LRU eviction when
 * the cache exceeds maxSize.
 */
export class PathCache {
  private cache: Map<string, CachedPath>;
  private config: PathCacheConfig;
  private stats: CacheStats;
  private cleanupTimer: ReturnType<typeof setInterval> | null;
  private dungeonHash: string;
  
  constructor(config: Partial<PathCacheConfig> = {}) {
    this.config = { ...DEFAULT_PATH_CACHE_CONFIG, ...config };
    this.cache = new Map();
    this.cleanupTimer = null;
    this.dungeonHash = '';
    
    this.stats = {
      hits: 0,
      misses: 0,
      evictions: 0,
      invalidations: 0,
      hitRate: 0,
      currentSize: 0,
      maxSize: this.config.maxSize
    };
    
    if (this.config.autoCleanup) {
      this.startCleanupTimer();
    }
  }
  
  /**
   * Generate cache key from start and end positions
   */
  private generateKey(start: Point, end: Point): string {
    return `${start.x},${start.y}->${end.x},${end.y}`;
  }
  
  /**
   * Generate dungeon hash for cache invalidation
   * Uses a simple hash of dungeon dimensions and theme
   */
  generateDungeonHash(dungeon: DungeonState): string {
    // Simple hash based on dimensions and a sample of tiles
    const sampleSize = Math.min(100, dungeon.tiles.length);
    let hash = `${dungeon.width}x${dungeon.height}:${dungeon.theme}`;
    
    for (let i = 0; i < sampleSize; i++) {
      const idx = Math.floor(i * dungeon.tiles.length / sampleSize);
      hash += `:${dungeon.tiles[idx]}`;
    }
    
    return hash;
  }
  
  /**
   * Check if path tiles are still valid
   */
  private isPathStillValid(cached: CachedPath, dungeon: DungeonState): boolean {
    for (const tileKey of cached.pathTiles) {
      const [x, y] = tileKey.split(',').map(Number);
      const tile = getTile(dungeon.tiles, x, y, dungeon.width, dungeon.height);
      
      if (isWall(tile)) {
        return false;
      }
    }
    return true;
  }
  
  /**
   * Extract tile keys from a path
   */
  private extractPathTiles(path: Point[]): string[] {
    return path.map(p => `${p.x},${p.y}`);
  }
  
  /**
   * Get cached path if valid
   */
  get(start: Point, end: Point, dungeon: DungeonState): PathfindingResult | null {
    const key = this.generateKey(start, end);
    const cached = this.cache.get(key);
    
    if (!cached) {
      if (this.config.enableStats) {
        this.stats.misses++;
        this.updateHitRate();
      }
      return null;
    }
    
    // Check TTL
    const now = Date.now();
    if (now - cached.timestamp > this.config.ttlMs) {
      this.cache.delete(key);
      if (this.config.enableStats) {
        this.stats.misses++;
        this.stats.invalidations++;
        this.updateHitRate();
      }
      return null;
    }
    
    // Check if path is still valid (tiles haven't changed)
    if (!this.isPathStillValid(cached, dungeon)) {
      this.cache.delete(key);
      if (this.config.enableStats) {
        this.stats.misses++;
        this.stats.invalidations++;
        this.updateHitRate();
      }
      return null;
    }
    
    // Cache hit - update access stats
    cached.accessCount++;
    cached.lastAccess = now;
    
    if (this.config.enableStats) {
      this.stats.hits++;
      this.updateHitRate();
    }
    
    return cached.result;
  }
  
  /**
   * Store path in cache
   */
  set(start: Point, end: Point, result: PathfindingResult): void {
    const key = this.generateKey(start, end);
    
    // Evict if at capacity (LRU)
    if (this.cache.size >= this.config.maxSize) {
      this.evictLRU();
    }
    
    const cached: CachedPath = {
      startKey: `${start.x},${start.y}`,
      endKey: `${end.x},${end.y}`,
      result,
      timestamp: Date.now(),
      pathTiles: this.extractPathTiles(result.path),
      accessCount: 1,
      lastAccess: Date.now()
    };
    
    this.cache.set(key, cached);
    this.stats.currentSize = this.cache.size;
  }
  
  /**
   * Evict least recently used entry
   */
  private evictLRU(): void {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    
    for (const [key, entry] of this.cache) {
      if (entry.lastAccess < oldestTime) {
        oldestTime = entry.lastAccess;
        oldestKey = key;
      }
    }
    
    if (oldestKey) {
      this.cache.delete(oldestKey);
      if (this.config.enableStats) {
        this.stats.evictions++;
      }
    }
  }
  
  /**
   * Invalidate all cached paths
   */
  invalidateAll(): void {
    this.cache.clear();
    this.stats.currentSize = 0;
  }
  
  /**
   * Invalidate paths that pass through a specific tile
   */
  invalidatePathsThroughTile(x: number, y: number): void {
    const tileKey = `${x},${y}`;
    let invalidated = 0;
    
    for (const [key, entry] of this.cache) {
      if (entry.pathTiles.includes(tileKey)) {
        this.cache.delete(key);
        invalidated++;
      }
    }
    
    if (this.config.enableStats) {
      this.stats.invalidations += invalidated;
    }
    this.stats.currentSize = this.cache.size;
  }
  
  /**
   * Invalidate paths from a specific start position
   */
  invalidatePathsFrom(start: Point): void {
    const startKey = `${start.x},${start.y}`;
    let invalidated = 0;
    
    for (const [key, entry] of this.cache) {
      if (entry.startKey === startKey) {
        this.cache.delete(key);
        invalidated++;
      }
    }
    
    if (this.config.enableStats) {
      this.stats.invalidations += invalidated;
    }
    this.stats.currentSize = this.cache.size;
  }
  
  /**
   * Invalidate paths to a specific end position
   */
  invalidatePathsTo(end: Point): void {
    const endKey = `${end.x},${end.y}`;
    let invalidated = 0;
    
    for (const [key, entry] of this.cache) {
      if (entry.endKey === endKey) {
        this.cache.delete(key);
        invalidated++;
      }
    }
    
    if (this.config.enableStats) {
      this.stats.invalidations += invalidated;
    }
    this.stats.currentSize = this.cache.size;
  }
  
  /**
   * Clean up expired entries
   */
  cleanup(): void {
    const now = Date.now();
    let cleaned = 0;
    
    for (const [key, entry] of this.cache) {
      if (now - entry.timestamp > this.config.ttlMs) {
        this.cache.delete(key);
        cleaned++;
      }
    }
    
    if (this.config.enableStats) {
      this.stats.invalidations += cleaned;
    }
    this.stats.currentSize = this.cache.size;
  }
  
  /**
   * Start automatic cleanup timer
   */
  private startCleanupTimer(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, this.config.cleanupIntervalMs);
  }
  
  /**
   * Stop automatic cleanup timer
   */
  stopCleanupTimer(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }
  
  /**
   * Update hit rate statistic
   */
  private updateHitRate(): void {
    const total = this.stats.hits + this.stats.misses;
    this.stats.hitRate = total > 0 ? this.stats.hits / total : 0;
  }
  
  /**
   * Get current cache statistics
   */
  getStats(): CacheStats {
    this.stats.currentSize = this.cache.size;
    return { ...this.stats };
  }
  
  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats = {
      hits: 0,
      misses: 0,
      evictions: 0,
      invalidations: 0,
      hitRate: 0,
      currentSize: this.cache.size,
      maxSize: this.config.maxSize
    };
  }
  
  /**
   * Get cache size
   */
  get size(): number {
    return this.cache.size;
  }
  
  /**
   * Check if cache is empty
   */
  get isEmpty(): boolean {
    return this.cache.size === 0;
  }
  
  /**
   * Destroy cache and cleanup resources
   */
  destroy(): void {
    this.stopCleanupTimer();
    this.cache.clear();
  }
}

/**
 * Global path cache instance (singleton)
 */
let globalPathCache: PathCache | null = null;

/**
 * Get or create global path cache instance
 */
export function getPathCache(config?: Partial<PathCacheConfig>): PathCache {
  if (!globalPathCache) {
    globalPathCache = new PathCache(config);
  }
  return globalPathCache;
}

/**
 * Reset global path cache
 */
export function resetPathCache(): void {
  if (globalPathCache) {
    globalPathCache.destroy();
    globalPathCache = null;
  }
}
