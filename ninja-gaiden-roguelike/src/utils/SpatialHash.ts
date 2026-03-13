/**
 * SpatialHash - Efficient spatial partitioning for collision detection
 * 
 * Divides the game world into a grid of cells for fast spatial queries.
 * Reduces collision checks from O(n²) to O(n*k) where k is average objects per cell.
 * 
 * @module utils/SpatialHash
 */

export interface SpatialEntity {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialCell {
  entities: Set<string>;
  dirty: boolean;
}

/**
 * Spatial hash grid for efficient spatial queries
 */
export class SpatialHash<T extends SpatialEntity> {
  private cellSize: number;
  private cells: Map<string, SpatialCell> = new Map();
  private entityCells: Map<string, Set<string>> = new Map();
  private entities: Map<string, T> = new Map();
  
  // Performance tracking
  private queryCount: number = 0;
  private totalChecks: number = 0;
  
  constructor(cellSize: number = 64) {
    this.cellSize = cellSize;
  }
  
  /**
   * Get cell key from world coordinates
   */
  private getCellKey(x: number, y: number): string {
    const cellX = Math.floor(x / this.cellSize);
    const cellY = Math.floor(y / this.cellSize);
    return `${cellX},${cellY}`;
  }
  
  /**
   * Get all cell keys that an entity occupies
   */
  private getEntityCellKeys(entity: SpatialEntity): Set<string> {
    const keys = new Set<string>();
    
    const minX = Math.floor(entity.x / this.cellSize);
    const maxX = Math.floor((entity.x + entity.width) / this.cellSize);
    const minY = Math.floor(entity.y / this.cellSize);
    const maxY = Math.floor((entity.y + entity.height) / this.cellSize);
    
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        keys.add(`${x},${y}`);
      }
    }
    
    return keys;
  }
  
  /**
   * Insert or update an entity in the spatial hash
   */
  insert(entity: T): void {
    const entityId = entity.id;
    
    // Get new cell keys
    const newCellKeys = this.getEntityCellKeys(entity);
    
    // Get old cell keys
    const oldCellKeys = this.entityCells.get(entityId);
    
    // Remove from old cells if entity already exists
    if (oldCellKeys) {
      for (const key of oldCellKeys) {
        if (!newCellKeys.has(key)) {
          // Entity no longer in this cell
          const cell = this.cells.get(key);
          if (cell) {
            cell.entities.delete(entityId);
            cell.dirty = true;
          }
        }
      }
    }
    
    // Add to new cells
    for (const key of newCellKeys) {
      let cell = this.cells.get(key);
      if (!cell) {
        cell = { entities: new Set(), dirty: true };
        this.cells.set(key, cell);
      }
      cell.entities.add(entityId);
      cell.dirty = true;
    }
    
    // Update entity tracking
    this.entityCells.set(entityId, newCellKeys);
    this.entities.set(entityId, entity);
  }
  
  /**
   * Remove an entity from the spatial hash
   */
  remove(entityId: string): void {
    const cellKeys = this.entityCells.get(entityId);
    if (cellKeys) {
      for (const key of cellKeys) {
        const cell = this.cells.get(key);
        if (cell) {
          cell.entities.delete(entityId);
          cell.dirty = true;
        }
      }
    }
    
    this.entityCells.delete(entityId);
    this.entities.delete(entityId);
  }
  
  /**
   * Update an entity's position
   */
  update(entity: T): void {
    this.insert(entity);
  }
  
  /**
   * Query all entities within a rectangular region
   */
  queryRect(x: number, y: number, width: number, height: number): T[] {
    this.queryCount++;
    
    const result: T[] = [];
    const seen = new Set<string>();
    
    const minX = Math.floor(x / this.cellSize);
    const maxX = Math.floor((x + width) / this.cellSize);
    const minY = Math.floor(y / this.cellSize);
    const maxY = Math.floor((y + height) / this.cellSize);
    
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const cell = this.cells.get(`${cx},${cy}`);
        if (cell) {
          for (const entityId of cell.entities) {
            if (!seen.has(entityId)) {
              seen.add(entityId);
              const entity = this.entities.get(entityId);
              if (entity) {
                // Precise AABB check
                if (this.intersects(entity, x, y, width, height)) {
                  result.push(entity);
                }
              }
            }
          }
        }
      }
    }
    
    this.totalChecks += seen.size;
    return result;
  }
  
  /**
   * Query all entities within a circular region
   */
  queryCircle(centerX: number, centerY: number, radius: number): T[] {
    this.queryCount++;
    
    const result: T[] = [];
    const seen = new Set<string>();
    
    const radiusSquared = radius * radius;
    
    // Get bounding box of circle
    const minX = Math.floor((centerX - radius) / this.cellSize);
    const maxX = Math.floor((centerX + radius) / this.cellSize);
    const minY = Math.floor((centerY - radius) / this.cellSize);
    const maxY = Math.floor((centerY + radius) / this.cellSize);
    
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const cell = this.cells.get(`${cx},${cy}`);
        if (cell) {
          for (const entityId of cell.entities) {
            if (!seen.has(entityId)) {
              seen.add(entityId);
              const entity = this.entities.get(entityId);
              if (entity) {
                // Distance check
                const entityCenterX = entity.x + entity.width / 2;
                const entityCenterY = entity.y + entity.height / 2;
                const dx = entityCenterX - centerX;
                const dy = entityCenterY - centerY;
                if (dx * dx + dy * dy <= radiusSquared) {
                  result.push(entity);
                }
              }
            }
          }
        }
      }
    }
    
    this.totalChecks += seen.size;
    return result;
  }
  
  /**
   * Get all entities in the same cell as a point
   */
  queryPoint(x: number, y: number): T[] {
    this.queryCount++;
    
    const result: T[] = [];
    const cellKey = this.getCellKey(x, y);
    const cell = this.cells.get(cellKey);
    
    if (cell) {
      for (const entityId of cell.entities) {
        const entity = this.entities.get(entityId);
        if (entity) {
          // Precise point-in-rect check
          if (x >= entity.x && x <= entity.x + entity.width &&
              y >= entity.y && y <= entity.y + entity.height) {
            result.push(entity);
          }
        }
      }
      this.totalChecks += cell.entities.size;
    }
    
    return result;
  }
  
  /**
   * Check if two entities' bounding boxes intersect
   */
  private intersects(
    entity: SpatialEntity,
    x: number,
    y: number,
    width: number,
    height: number
  ): boolean {
    return !(entity.x + entity.width < x ||
             entity.x > x + width ||
             entity.y + entity.height < y ||
             entity.y > y + height);
  }
  
  /**
   * Get all entities
   */
  getAll(): T[] {
    return Array.from(this.entities.values());
  }
  
  /**
   * Get entity by ID
   */
  get(entityId: string): T | undefined {
    return this.entities.get(entityId);
  }
  
  /**
   * Clear all entities
   */
  clear(): void {
    this.cells.clear();
    this.entityCells.clear();
    this.entities.clear();
  }
  
  /**
   * Get statistics
   */
  getStats(): {
    entityCount: number;
    cellCount: number;
    avgEntitiesPerCell: number;
    queryCount: number;
    avgChecksPerQuery: number;
  } {
    let totalEntities = 0;
    for (const cell of this.cells.values()) {
      totalEntities += cell.entities.size;
    }
    
    return {
      entityCount: this.entities.size,
      cellCount: this.cells.size,
      avgEntitiesPerCell: this.cells.size > 0 ? totalEntities / this.cells.size : 0,
      queryCount: this.queryCount,
      avgChecksPerQuery: this.queryCount > 0 ? this.totalChecks / this.queryCount : 0,
    };
  }
  
  /**
   * Reset performance counters
   */
  resetStats(): void {
    this.queryCount = 0;
    this.totalChecks = 0;
  }
  
  /**
   * Get cell size
   */
  getCellSize(): number {
    return this.cellSize;
  }
  
  /**
   * Set cell size (requires rebuild)
   */
  setCellSize(size: number): void {
    if (size !== this.cellSize) {
      this.cellSize = size;
      this.rebuild();
    }
  }
  
  /**
   * Rebuild the spatial hash (useful after cell size change)
   */
  private rebuild(): void {
    const entities = Array.from(this.entities.values());
    this.clear();
    for (const entity of entities) {
      this.insert(entity);
    }
  }
}

export default SpatialHash;
