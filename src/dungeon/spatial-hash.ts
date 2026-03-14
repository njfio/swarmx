/**
 * Ninja Dungeon RL - Spatial Hash Grid
 * 
 * Implements spatial partitioning using a hash grid for O(1) neighbor
 * lookups. Essential for performance when many entities exist in the
 * dungeon (enemies, items, projectiles).
 * 
 * ============================================================================
 * WHY SPATIAL HASHING?
 * ============================================================================
 * 
 * Without spatial partitioning:
 * - Collision detection: O(n²) for n entities
 * - Neighbor queries: O(n) for each query
 * - With 50 entities: 2,500 collision checks per frame!
 * 
 * With spatial hashing:
 * - Collision detection: O(k²) where k = entities per cell (typically 1-5)
 * - Neighbor queries: O(k) for nearby cells
 * - With 50 entities: ~100 collision checks per frame
 * 
 * ============================================================================
 * ALGORITHM
 * ============================================================================
 * 
 * 1. Divide world space into fixed-size cells (e.g., 4x4 tiles)
 * 2. Hash each entity's position to determine its cell
 * 3. Store entity reference in cell's bucket
 * 4. For queries, only check cells that overlap the query area
 * 5. Hash function: (x / cellSize) * prime + (y / cellSize)
 * 
 * @module dungeon/spatial-hash
 */

import { Point, Hitbox } from '@types/index';

/**
 * Spatial entity interface
 */
export interface SpatialEntity {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type?: string;
}

/**
 * Spatial hash grid configuration
 */
export interface SpatialHashConfig {
  /** Cell size in world units (pixels or tiles) */
  cellSize: number;
  
  /** Initial bucket capacity (to reduce resizing) */
  initialBucketCapacity: number;
  
  /** Enable automatic cleanup of empty buckets */
  autoCleanup: boolean;
  
  /** Track statistics */
  enableStats: boolean;
}

/**
 * Default spatial hash configuration
 */
export const DEFAULT_SPATIAL_HASH_CONFIG: SpatialHashConfig = {
  cellSize: 64,  // 4 tiles at 16px each
  initialBucketCapacity: 4,
  autoCleanup: true,
  enableStats: true
};

/**
 * Spatial hash statistics
 */
export interface SpatialHashStats {
  totalEntities: number;
  totalBuckets: number;
  avgEntitiesPerBucket: number;
  maxEntitiesInBucket: number;
  queriesProcessed: number;
  entitiesChecked: number;
  hitRate: number;
}

/**
 * Spatial Hash Grid implementation
 */
export class SpatialHashGrid {
  private config: SpatialHashConfig;
  private buckets: Map<number, Set<SpatialEntity>>;
  private entityCells: Map<string, Set<number>>;
  private stats: SpatialHashStats;
  
  constructor(config: Partial<SpatialHashConfig> = {}) {
    this.config = { ...DEFAULT_SPATIAL_HASH_CONFIG, ...config };
    this.buckets = new Map();
    this.entityCells = new Map();
    
    this.stats = {
      totalEntities: 0,
      totalBuckets: 0,
      avgEntitiesPerBucket: 0,
      maxEntitiesInBucket: 0,
      queriesProcessed: 0,
      entitiesChecked: 0,
      hitRate: 0
    };
  }
  
  /**
   * Hash function for 2D coordinates to 1D bucket index
   * Uses a prime number multiplier to reduce collisions
   */
  private hash(x: number, y: number): number {
    const cellX = Math.floor(x / this.config.cellSize);
    const cellY = Math.floor(y / this.config.cellSize);
    // Large prime numbers for better distribution
    return cellX * 73856093 ^ cellY * 19349663;
  }
  
  /**
   * Get all cells that an entity overlaps
   */
  private getEntityCells(entity: SpatialEntity): number[] {
    const cells: number[] = [];
    const cellSize = this.config.cellSize;
    
    const minX = Math.floor(entity.x / cellSize);
    const maxX = Math.floor((entity.x + entity.width) / cellSize);
    const minY = Math.floor(entity.y / cellSize);
    const maxY = Math.floor((entity.y + entity.height) / cellSize);
    
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        cells.push(x * 73856093 ^ y * 19349663);
      }
    }
    
    return cells;
  }
  
  /**
   * Get cells that overlap with a query area
   */
  private getQueryCells(x: number, y: number, width: number, height: number): number[] {
    const cells: number[] = [];
    const cellSize = this.config.cellSize;
    
    const minX = Math.floor(x / cellSize);
    const maxX = Math.floor((x + width) / cellSize);
    const minY = Math.floor(y / cellSize);
    const maxY = Math.floor((y + height) / cellSize);
    
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        cells.push(cx * 73856093 ^ cy * 19349663);
      }
    }
    
    return cells;
  }
  
  /**
   * Insert an entity into the grid
   */
  insert(entity: SpatialEntity): void {
    const cells = this.getEntityCells(entity);
    const cellSet = new Set(cells);
    
    this.entityCells.set(entity.id, cellSet);
    
    for (const cell of cells) {
      if (!this.buckets.has(cell)) {
        this.buckets.set(cell, new Set());
      }
      this.buckets.get(cell)!.add(entity);
    }
    
    this.stats.totalEntities++;
    this.updateStats();
  }
  
  /**
   * Remove an entity from the grid
   */
  remove(entity: SpatialEntity): void {
    const cells = this.entityCells.get(entity.id);
    
    if (cells) {
      for (const cell of cells) {
        const bucket = this.buckets.get(cell);
        if (bucket) {
          bucket.delete(entity);
          
          // Clean up empty buckets
          if (this.config.autoCleanup && bucket.size === 0) {
            this.buckets.delete(cell);
          }
        }
      }
      this.entityCells.delete(entity.id);
    }
    
    this.stats.totalEntities--;
    this.updateStats();
  }
  
  /**
   * Update an entity's position in the grid
   */
  update(entity: SpatialEntity, newX: number, newY: number): void {
    const oldCells = this.entityCells.get(entity.id) || new Set();
    const oldX = entity.x;
    const oldY = entity.y;
    
    // Temporarily update position to calculate new cells
    entity.x = newX;
    entity.y = newY;
    const newCells = new Set(this.getEntityCells(entity));
    
    // Only update if cells changed
    if (!this.areSetsEqual(oldCells, newCells)) {
      // Remove from old cells
      for (const cell of oldCells) {
        if (!newCells.has(cell)) {
          const bucket = this.buckets.get(cell);
          if (bucket) {
            bucket.delete(entity);
            if (this.config.autoCleanup && bucket.size === 0) {
              this.buckets.delete(cell);
            }
          }
        }
      }
      
      // Add to new cells
      for (const cell of newCells) {
        if (!oldCells.has(cell)) {
          if (!this.buckets.has(cell)) {
            this.buckets.set(cell, new Set());
          }
          this.buckets.get(cell)!.add(entity);
        }
      }
      
      this.entityCells.set(entity.id, newCells);
    } else {
      // Position changed but same cells, just update position
      entity.x = newX;
      entity.y = newY;
    }
    
    this.updateStats();
  }
  
  /**
   * Check if two sets are equal
   */
  private areSetsEqual<T>(a: Set<T>, b: Set<T>): boolean {
    if (a.size !== b.size) return false;
    for (const item of a) {
      if (!b.has(item)) return false;
    }
    return true;
  }
  
  /**
   * Query entities in an area
   */
  query(x: number, y: number, width: number, height: number): SpatialEntity[] {
    const cells = this.getQueryCells(x, y, width, height);
    const result = new Set<SpatialEntity>();
    
    if (this.config.enableStats) {
      this.stats.queriesProcessed++;
    }
    
    for (const cell of cells) {
      const bucket = this.buckets.get(cell);
      if (bucket) {
        for (const entity of bucket) {
          // Check actual overlap
          if (this.checkOverlap(
            x, y, width, height,
            entity.x, entity.y, entity.width, entity.height
          )) {
            result.add(entity);
            if (this.config.enableStats) {
              this.stats.entitiesChecked++;
            }
          }
        }
      }
    }
    
    return Array.from(result);
  }
  
  /**
   * Query entities near a point within a radius
   */
  queryRadius(px: number, py: number, radius: number): SpatialEntity[] {
    return this.query(px - radius, py - radius, radius * 2, radius * 2)
      .filter(entity => {
        const dx = (entity.x + entity.width / 2) - px;
        const dy = (entity.y + entity.height / 2) - py;
        return Math.sqrt(dx * dx + dy * dy) <= radius;
      });
  }
  
  /**
   * Check AABB overlap
   */
  private checkOverlap(
    ax: number, ay: number, aw: number, ah: number,
    bx: number, by: number, bw: number, bh: number
  ): boolean {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }
  
  /**
   * Get all entities in the grid
   */
  getAll(): SpatialEntity[] {
    const result = new Set<SpatialEntity>();
    for (const bucket of this.buckets.values()) {
      for (const entity of bucket) {
        result.add(entity);
      }
    }
    return Array.from(result);
  }
  
  /**
   * Clear all entities from the grid
   */
  clear(): void {
    this.buckets.clear();
    this.entityCells.clear();
    this.stats.totalEntities = 0;
    this.stats.totalBuckets = 0;
  }
  
  /**
   * Get entity by ID
   */
  getEntity(id: string): SpatialEntity | undefined {
    for (const bucket of this.buckets.values()) {
      for (const entity of bucket) {
        if (entity.id === id) {
          return entity;
        }
      }
    }
    return undefined;
  }
  
  /**
   * Update statistics
   */
  private updateStats(): void {
    if (!this.config.enableStats) return;
    
    this.stats.totalBuckets = this.buckets.size;
    
    let maxInBucket = 0;
    let totalInBuckets = 0;
    
    for (const bucket of this.buckets.values()) {
      const size = bucket.size;
      totalInBuckets += size;
      maxInBucket = Math.max(maxInBucket, size);
    }
    
    this.stats.avgEntitiesPerBucket = this.stats.totalBuckets > 0 
      ? totalInBuckets / this.stats.totalBuckets 
      : 0;
    this.stats.maxEntitiesInBucket = maxInBucket;
    
    const totalChecks = this.stats.queriesProcessed;
    this.stats.hitRate = totalChecks > 0 
      ? this.stats.entitiesChecked / totalChecks 
      : 0;
  }
  
  /**
   * Get current statistics
   */
  getStats(): SpatialHashStats {
    this.updateStats();
    return { ...this.stats };
  }
  
  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats.queriesProcessed = 0;
    this.stats.entitiesChecked = 0;
    this.updateStats();
  }
  
  /**
   * Get the number of entities in the grid
   */
  get size(): number {
    return this.stats.totalEntities;
  }
  
  /**
   * Check if grid is empty
   */
  get isEmpty(): boolean {
    return this.stats.totalEntities === 0;
  }
}

/**
 * Tile-based spatial grid for dungeon tiles
 * Optimized for tile lookups rather than free-moving entities
 */
export class TileSpatialGrid {
  private width: number;
  private height: number;
  private tileSize: number;
  private grid: Map<string, Set<string>>; // cellKey -> set of entity IDs
  private entityPositions: Map<string, string>; // entity ID -> cellKey
  
  constructor(width: number, height: number, tileSize: number = 16) {
    this.width = width;
    this.height = height;
    this.tileSize = tileSize;
    this.grid = new Map();
    this.entityPositions = new Map();
  }
  
  /**
   * Get cell key from tile coordinates
   */
  private getCellKey(tileX: number, tileY: number): string {
    return `${tileX},${tileY}`;
  }
  
  /**
   * Insert entity at tile position
   */
  insert(entityId: string, tileX: number, tileY: number): void {
    const key = this.getCellKey(tileX, tileY);
    
    if (!this.grid.has(key)) {
      this.grid.set(key, new Set());
    }
    
    // Remove from previous position if exists
    const oldKey = this.entityPositions.get(entityId);
    if (oldKey && oldKey !== key) {
      this.grid.get(oldKey)?.delete(entityId);
      if (this.grid.get(oldKey)?.size === 0) {
        this.grid.delete(oldKey);
      }
    }
    
    this.grid.get(key)!.add(entityId);
    this.entityPositions.set(entityId, key);
  }
  
  /**
   * Remove entity from grid
   */
  remove(entityId: string): void {
    const key = this.entityPositions.get(entityId);
    if (key) {
      this.grid.get(key)?.delete(entityId);
      if (this.grid.get(key)?.size === 0) {
        this.grid.delete(key);
      }
      this.entityPositions.delete(entityId);
    }
  }
  
  /**
   * Get entities at a specific tile
   */
  getAt(tileX: number, tileY: number): string[] {
    const key = this.getCellKey(tileX, tileY);
    const entities = this.grid.get(key);
    return entities ? Array.from(entities) : [];
  }
  
  /**
   * Get entities in a rectangular area
   */
  getInArea(startX: number, startY: number, endX: number, endY: number): string[] {
    const result = new Set<string>();
    
    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const key = this.getCellKey(x, y);
        const entities = this.grid.get(key);
        if (entities) {
          for (const id of entities) {
            result.add(id);
          }
        }
      }
    }
    
    return Array.from(result);
  }
  
  /**
   * Get entities within radius (Manhattan distance)
   */
  getInRadius(tileX: number, tileY: number, radius: number): string[] {
    return this.getInArea(
      tileX - radius,
      tileY - radius,
      tileX + radius,
      tileY + radius
    );
  }
  
  /**
   * Clear all entities
   */
  clear(): void {
    this.grid.clear();
    this.entityPositions.clear();
  }
  
  /**
   * Get total number of entities
   */
  get size(): number {
    return this.entityPositions.size;
  }
}

/**
 * Global spatial hash grid instance for entities
 */
let globalSpatialGrid: SpatialHashGrid | null = null;

/**
 * Get or create global spatial hash grid
 */
export function getSpatialGrid(config?: Partial<SpatialHashConfig>): SpatialHashGrid {
  if (!globalSpatialGrid) {
    globalSpatialGrid = new SpatialHashGrid(config);
  }
  return globalSpatialGrid;
}

/**
 * Reset global spatial hash grid
 */
export function resetSpatialGrid(): void {
  if (globalSpatialGrid) {
    globalSpatialGrid.clear();
    globalSpatialGrid = null;
  }
}
