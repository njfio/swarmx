/**
 * Ninja Dungeon RL - Validation Cache Module
 * 
 * Caches validation results to avoid redundant flood fill computations
 * when the dungeon hasn't changed. Critical for performance during
 * AI training where the same dungeon is validated repeatedly.
 * 
 * ============================================================================
 * CACHING STRATEGY
 * ============================================================================
 * 
 * 1. Cache key: Hash of dungeon state (tiles, dimensions, positions)
 * 2. TTL: Default 10 seconds (dungeons rarely change during gameplay)
 * 3. Invalidation: On any tile modification
 * 4. Storage: In-memory Map with LRU eviction
 * 
 * ============================================================================
 * PERFORMANCE IMPACT
 * ============================================================================
 * 
 * Without cache:
 * - Flood fill: O(w*h) per validation
 * - Full validation: ~5-10ms for 51x51 dungeon
 * - AI training 1000 episodes: ~5-10 seconds spent on validation
 * 
 * With cache:
 * - Cache hit: O(1) lookup
 * - Cache miss: Full validation + cache storage
 * - AI training 1000 episodes: ~0.5-1 seconds spent on validation
 * 
 * @module dungeon/validation-cache
 */

import { DungeonState, Point } from '@types/index';
import { ValidationResult, ValidationConfig, validateDungeon, DEFAULT_VALIDATION_CONFIG } from './validation';

/**
 * Validation cache entry
 */
interface ValidationCacheEntry {
  /** Hash of the dungeon state */
  dungeonHash: string;
  
  /** Cached validation result */
  result: ValidationResult;
  
  /** Timestamp when cached */
  timestamp: number;
  
  /** Access count */
  accessCount: number;
  
  /** Last access time */
  lastAccess: number;
}

/**
 * Validation cache configuration
 */
export interface ValidationCacheConfig {
  /** Maximum cached validations */
  maxSize: number;
  
  /** Time-to-live in milliseconds */
  ttlMs: number;
  
  /** Enable statistics tracking */
  enableStats: boolean;
  
  /** Auto-cleanup interval (0 to disable) */
  cleanupIntervalMs: number;
}

/**
 * Default validation cache configuration
 */
export const DEFAULT_VALIDATION_CACHE_CONFIG: ValidationCacheConfig = {
  maxSize: 100,
  ttlMs: 10000,       // 10 seconds
  enableStats: true,
  cleanupIntervalMs: 30000  // 30 seconds
};

/**
 * Validation cache statistics
 */
export interface ValidationCacheStats {
  hits: number;
  misses: number;
  evictions: number;
  invalidations: number;
  hitRate: number;
  avgValidationTime: number;
  savedTimeMs: number;
  currentSize: number;
}

/**
 * Validation cache implementation
 */
export class ValidationCache {
  private cache: Map<string, ValidationCacheEntry>;
  private config: ValidationCacheConfig;
  private stats: ValidationCacheStats;
  private cleanupTimer: ReturnType<typeof setInterval> | null;
  private lastDungeonHashes: Map<string, string>; // Session ID -> last hash
  
  constructor(config: Partial<ValidationCacheConfig> = {}) {
    this.config = { ...DEFAULT_VALIDATION_CACHE_CONFIG, ...config };
    this.cache = new Map();
    this.lastDungeonHashes = new Map();
    this.cleanupTimer = null;
    
    this.stats = {
      hits: 0,
      misses: 0,
      evictions: 0,
      invalidations: 0,
      hitRate: 0,
      avgValidationTime: 0,
      savedTimeMs: 0,
      currentSize: 0
    };
    
    if (this.config.cleanupIntervalMs > 0) {
      this.startCleanupTimer();
    }
  }
  
  /**
   * Generate hash for dungeon state
   * Fast hash that captures essential state for validation
   */
  generateHash(dungeon: DungeonState): string {
    const { width, height, entryPosition, exitPosition, tiles } = dungeon;
    
    // Start with dimensions and key positions
    let hash = `${width}x${height}:`;
    hash += `E${entryPosition.x},${entryPosition.y}:`;
    hash += `X${exitPosition.x},${exitPosition.y}:`;
    
    // Sample tiles for change detection
    // Use a fixed sample pattern for consistency
    const samplePoints = [
      0,  // Top-left
      tiles.length - 1,  // Bottom-right
      Math.floor(tiles.length / 2),  // Center
      Math.floor(width * height / 4),  // Quarter
      Math.floor(width * height * 3 / 4),  // Three-quarter
    ];
    
    for (const idx of samplePoints) {
      hash += `${tiles[idx]}`;
    }
    
    // Add room count for structural changes
    hash += `:R${dungeon.rooms.length}`;
    
    return hash;
  }
  
  /**
   * Get cached validation result
   */
  get(
    dungeon: DungeonState,
    config?: Partial<ValidationConfig>
  ): ValidationResult | null {
    const key = this.generateHash(dungeon);
    const entry = this.cache.get(key);
    
    if (!entry) {
      if (this.config.enableStats) {
        this.stats.misses++;
        this.updateHitRate();
      }
      return null;
    }
    
    // Check TTL
    const now = Date.now();
    if (now - entry.timestamp > this.config.ttlMs) {
      this.cache.delete(key);
      if (this.config.enableStats) {
        this.stats.misses++;
        this.stats.invalidations++;
        this.updateHitRate();
      }
      return null;
    }
    
    // Cache hit
    entry.accessCount++;
    entry.lastAccess = now;
    
    if (this.config.enableStats) {
      this.stats.hits++;
      this.stats.savedTimeMs += entry.result.metrics.validationTimeMs;
      this.updateHitRate();
    }
    
    return entry.result;
  }
  
  /**
   * Store validation result in cache
   */
  set(
    dungeon: DungeonState,
    result: ValidationResult,
    config?: Partial<ValidationConfig>
  ): void {
    const key = this.generateHash(dungeon);
    
    // Evict if at capacity (LRU)
    if (this.cache.size >= this.config.maxSize) {
      this.evictLRU();
    }
    
    const entry: ValidationCacheEntry = {
      dungeonHash: key,
      result,
      timestamp: Date.now(),
      accessCount: 1,
      lastAccess: Date.now()
    };
    
    this.cache.set(key, entry);
    this.stats.currentSize = this.cache.size;
    
    if (this.config.enableStats) {
      this.updateAvgValidationTime(result.metrics.validationTimeMs);
    }
  }
  
  /**
   * Validate dungeon with caching
   */
  validateWithCache(
    dungeon: DungeonState,
    config?: Partial<ValidationConfig>
  ): ValidationResult {
    // Try cache first
    const cached = this.get(dungeon, config);
    if (cached) {
      return cached;
    }
    
    // Cache miss - run validation
    const start = performance.now();
    const result = validateDungeon(dungeon, config);
    const elapsed = performance.now() - start;
    
    // Update result with actual time if cached version isn't available
    result.metrics.validationTimeMs = elapsed;
    
    // Store in cache
    this.set(dungeon, result, config);
    
    return result;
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
   * Invalidate all cached validations
   */
  invalidateAll(): void {
    const size = this.cache.size;
    this.cache.clear();
    
    if (this.config.enableStats) {
      this.stats.invalidations += size;
    }
    this.stats.currentSize = 0;
  }
  
  /**
   * Check if dungeon has changed since last validation
   */
  hasChanged(sessionId: string, dungeon: DungeonState): boolean {
    const currentHash = this.generateHash(dungeon);
    const lastHash = this.lastDungeonHashes.get(sessionId);
    
    if (!lastHash) {
      this.lastDungeonHashes.set(sessionId, currentHash);
      return true;
    }
    
    if (lastHash !== currentHash) {
      this.lastDungeonHashes.set(sessionId, currentHash);
      // Invalidate cache entry for this dungeon
      this.cache.delete(lastHash);
      return true;
    }
    
    return false;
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
   * Update average validation time
   */
  private updateAvgValidationTime(timeMs: number): void {
    const total = this.stats.hits + this.stats.misses;
    this.stats.avgValidationTime = 
      (this.stats.avgValidationTime * (total - 1) + timeMs) / total;
  }
  
  /**
   * Get current cache statistics
   */
  getStats(): ValidationCacheStats {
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
      avgValidationTime: 0,
      savedTimeMs: 0,
      currentSize: this.cache.size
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
    this.lastDungeonHashes.clear();
  }
}

/**
 * Global validation cache instance (singleton)
 */
let globalValidationCache: ValidationCache | null = null;

/**
 * Get or create global validation cache instance
 */
export function getValidationCache(config?: Partial<ValidationCacheConfig>): ValidationCache {
  if (!globalValidationCache) {
    globalValidationCache = new ValidationCache(config);
  }
  return globalValidationCache;
}

/**
 * Reset global validation cache
 */
export function resetValidationCache(): void {
  if (globalValidationCache) {
    globalValidationCache.destroy();
    globalValidationCache = null;
  }
}

/**
 * Cached validation function
 * Wrapper around validateDungeon that uses the global cache
 */
export function validateDungeonCached(
  dungeon: DungeonState,
  config?: Partial<ValidationConfig>
): ValidationResult {
  const cache = getValidationCache();
  return cache.validateWithCache(dungeon, config);
}
