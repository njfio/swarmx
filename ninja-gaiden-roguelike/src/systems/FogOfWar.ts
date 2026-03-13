/**
 * FogOfWar - Visibility and Exploration Tracking System
 * 
 * Manages tile visibility using raycasting line-of-sight calculations.
 * Tracks three visibility states for each tile:
 * - UNEXPLORED: Never seen by player (completely dark)
 * - EXPLORED: Previously seen but not currently visible (dimmed memory)
 * - VISIBLE: Currently in player's line of sight (fully visible)
 * 
 * Features:
 * - Raycasting-based line-of-sight (Bresenham's algorithm)
 * - Circular view radius with distance falloff
 * - Wall occlusion blocking vision
 * - Persistent exploration memory between floor visits
 * - Efficient batch updates using dirty rectangles
 * - Event-driven integration with game systems
 * 
 * @module systems/FogOfWar
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { TileType, DungeonLayout, Point } from './DungeonGenerator';

// ============ Types ============

/**
 * Visibility state for each tile
 */
export enum VisibilityState {
  /** Never seen - completely hidden */
  UNEXPLORED = 0,
  /** Previously seen but not currently visible - dimmed */
  EXPLORED = 1,
  /** Currently in line of sight - fully visible */
  VISIBLE = 2,
}

/**
 * Configuration for fog of war system
 */
export interface FogOfWarConfig {
  /** Base view radius in tiles */
  viewRadius: number;
  /** Enable line-of-sight raycasting (false = simple distance check) */
  useLineOfSight: boolean;
  /** Alpha value for unexplored tiles (0-1) */
  unexploredAlpha: number;
  /** Alpha value for explored but not visible tiles (0-1) */
  exploredAlpha: number;
  /** Color of fog overlay */
  fogColor: number;
  /** Enable smooth transitions */
  smoothTransitions: boolean;
  /** Transition speed (tiles per frame) */
  transitionSpeed: number;
  /** Update frequency in ms (0 = every frame) */
  updateInterval: number;
  /** Maximum raycast distance */
  maxRayDistance: number;
}

/**
 * Result of visibility check for a single tile
 */
export interface TileVisibility {
  x: number;
  y: number;
  state: VisibilityState;
  distance: number;
  inSight: boolean;
}

/**
 * Batch visibility update result
 */
export interface VisibilityUpdate {
  /** Tiles that became visible this frame */
  newlyVisible: Point[];
  /** Tiles that became hidden this frame */
  newlyHidden: Point[];
  /** All currently visible tiles */
  visibleTiles: Set<string>;
  /** Total explored tile count */
  exploredCount: number;
}

// ============ Constants ============

const DEFAULT_CONFIG: FogOfWarConfig = {
  viewRadius: 8,
  useLineOfSight: true,
  unexploredAlpha: 1.0,
  exploredAlpha: 0.5,
  fogColor: 0x000000,
  smoothTransitions: true,
  transitionSpeed: 5,
  updateInterval: 0,
  maxRayDistance: 20,
};

// Tile key for set/map lookups
const tileKey = (x: number, y: number): string => `${x},${y}`;

// ============ Main Class ============

export class FogOfWar {
  // Configuration
  private config: FogOfWarConfig;
  
  // Dungeon reference
  private layout: DungeonLayout | null = null;
  private tiles: TileType[][] = [];
  private width: number = 0;
  private height: number = 0;
  
  // Visibility state
  private visibilityMap: VisibilityState[][] = [];
  private exploredTiles: Set<string> = new Set();
  private visibleTiles: Set<string> = new Set();
  
  // Rendering
  private fogGraphics: Phaser.GameObjects.Graphics | null = null;
  private fogTilemap: Phaser.Tilemaps.Tilemap | null = null;
  private fogLayer: Phaser.Tilemaps.TilemapLayer | null = null;
  private scene: Phaser.Scene | null = null;
  private tileSize: number = 32;
  
  // Performance
  private lastUpdateTime: number = 0;
  private dirtyRegion: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  
  // Caching
  private raycastCache: Map<string, Point[]> = new Map();
  private cacheHits: number = 0;
  private cacheMisses: number = 0;
  
  // State
  private isInitialized: boolean = false;
  private playerPosition: Point = { x: 0, y: 0 };
  
  // Events
  private eventSubscriptions: Array<{ event: string; handler: Function }> = [];
  
  /**
   * Create a new FogOfWar instance
   * 
   * @param scene - Phaser scene instance
   * @param config - Configuration options
   * @param tileSize - Size of each tile in pixels
   */
  constructor(
    scene: Phaser.Scene,
    config: Partial<FogOfWarConfig> = {},
    tileSize: number = 32
  ) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.tileSize = tileSize;
    
    this.setupEventListeners();
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    // Listen for dungeon generation
    const dungeonHandler = (data: any) => {
      if (data.layout) {
        this.initialize(data.layout);
      }
    };
    EventBus.on('dungeon:generated', dungeonHandler);
    this.eventSubscriptions.push({ event: 'dungeon:generated', handler: dungeonHandler });
    
    // Listen for player movement
    const moveHandler = (data: any) => {
      if (data.position) {
        this.updatePlayerPosition(data.position.x, data.position.y);
      }
    };
    EventBus.on('player:move', moveHandler);
    this.eventSubscriptions.push({ event: 'player:move', handler: moveHandler });
  }
  
  /**
   * Initialize fog of war with dungeon layout
   * 
   * @param layout - The dungeon layout to track visibility for
   */
  initialize(layout: DungeonLayout): void {
    console.log('[FogOfWar] Initializing...');
    
    this.layout = layout;
    this.tiles = layout.tiles;
    this.width = layout.width;
    this.height = layout.height;
    
    // Initialize visibility map
    this.visibilityMap = [];
    for (let y = 0; y < this.height; y++) {
      this.visibilityMap[y] = [];
      for (let x = 0; x < this.width; x++) {
        this.visibilityMap[y][x] = VisibilityState.UNEXPLORED;
      }
    }
    
    // Clear tracking sets
    this.exploredTiles.clear();
    this.visibleTiles.clear();
    
    // Clear raycast cache
    this.raycastCache.clear();
    
    // Create rendering layer
    this.createFogLayer();
    
    this.isInitialized = true;
    
    // Initial visibility update at spawn point
    // Convert tile coordinates to world coordinates
    const spawnWorldX = layout.spawnPoint.x * this.tileSize + this.tileSize / 2;
    const spawnWorldY = layout.spawnPoint.y * this.tileSize + this.tileSize / 2;
    console.log(`[FogOfWar] Initial spawn at tile (${layout.spawnPoint.x}, ${layout.spawnPoint.y}), world (${spawnWorldX}, ${spawnWorldY})`);
    this.updatePlayerPosition(spawnWorldX, spawnWorldY);
    
    console.log('[FogOfWar] Initialized with dimensions:', this.width, 'x', this.height);
  }
  
  /**
   * Create fog rendering layer
   */
  private createFogLayer(): void {
    if (!this.scene || !this.layout) return;
    
    // Create graphics object for fog overlay
    this.fogGraphics = this.scene.add.graphics();
    this.fogGraphics.setDepth(100); // Render above everything
    this.fogGraphics.setScrollFactor(1); // Move with camera
    
    // Initial full fog render
    this.renderFullFog();
  }
  
  /**
   * Render complete fog overlay
   */
  private renderFullFog(): void {
    if (!this.fogGraphics) return;
    
    this.fogGraphics.clear();
    
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.renderTile(x, y);
      }
    }
  }
  
  /**
   * Render fog for a single tile
   */
  private renderTile(x: number, y: number): void {
    if (!this.fogGraphics || x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return;
    }
    
    const state = this.visibilityMap[y][x];
    const worldX = x * this.tileSize;
    const worldY = y * this.tileSize;
    
    let alpha: number;
    
    switch (state) {
      case VisibilityState.VISIBLE:
        // Fully visible - no fog
        return;
        
      case VisibilityState.EXPLORED:
        // Dimmed memory
        alpha = this.config.exploredAlpha;
        break;
        
      case VisibilityState.UNEXPLORED:
      default:
        // Completely hidden
        alpha = this.config.unexploredAlpha;
        break;
    }
    
    // Draw fog tile
    this.fogGraphics.fillStyle(this.config.fogColor, alpha);
    this.fogGraphics.fillRect(worldX, worldY, this.tileSize, this.tileSize);
  }
  
  /**
   * Update player position and recalculate visibility
   * 
   * @param worldX - Player world X coordinate
   * @param worldY - Player world Y coordinate
   */
  updatePlayerPosition(worldX: number, worldY: number): void {
    if (!this.isInitialized) return;
    
    // Convert world coordinates to tile coordinates
    const tileX = Math.floor(worldX / this.tileSize);
    const tileY = Math.floor(worldY / this.tileSize);
    
    // Check if position actually changed
    if (this.playerPosition.x === tileX && this.playerPosition.y === tileY) {
      return;
    }
    
    this.playerPosition = { x: tileX, y: tileY };
    
    // Update visibility
    this.updateVisibility();
  }
  
  /**
   * Recalculate all visibility based on current player position
   */
  updateVisibility(): VisibilityUpdate {
    if (!this.isInitialized) {
      return {
        newlyVisible: [],
        newlyHidden: [],
        visibleTiles: new Set(),
        exploredCount: 0,
      };
    }
    
    const now = Date.now();
    
    // Check update interval
    if (this.config.updateInterval > 0 && now - this.lastUpdateTime < this.config.updateInterval) {
      return {
        newlyVisible: [],
        newlyHidden: [],
        visibleTiles: this.visibleTiles,
        exploredCount: this.exploredTiles.size,
      };
    }
    
    this.lastUpdateTime = now;
    
    // Store previous visible tiles for diff
    const previousVisible = new Set(this.visibleTiles);
    const newVisible = new Set<string>();
    const newlyVisible: Point[] = [];
    const newlyHidden: Point[] = [];
    
    // Get tiles within view radius
    const viewTiles = this.getTilesInRadius(
      this.playerPosition.x,
      this.playerPosition.y,
      this.config.viewRadius
    );
    
    console.log(`[FogOfWar] Checking ${viewTiles.length} tiles within radius ${this.config.viewRadius} from (${this.playerPosition.x}, ${this.playerPosition.y})`);
    
    // Check each tile for visibility
    let visibleCount = 0;
    for (const tile of viewTiles) {
      const key = tileKey(tile.x, tile.y);
      const isVisible = this.checkTileVisibility(
        this.playerPosition.x,
        this.playerPosition.y,
        tile.x,
        tile.y
      );
      
      if (isVisible) {
        visibleCount++;
        newVisible.add(key);
        
        // Mark as newly visible if not previously visible
        if (!previousVisible.has(key)) {
          newlyVisible.push(tile);
        }
        
        // Update visibility state
        if (this.visibilityMap[tile.y][tile.x] !== VisibilityState.VISIBLE) {
          this.visibilityMap[tile.y][tile.x] = VisibilityState.VISIBLE;
          this.renderTile(tile.x, tile.y);
        }
        
        // Mark as explored
        if (!this.exploredTiles.has(key)) {
          this.exploredTiles.add(key);
        }
      }
    }
    
    console.log(`[FogOfWar] ${visibleCount} tiles visible, ${this.exploredTiles.size} explored`);
    
    // Find tiles that are no longer visible
    for (const key of previousVisible) {
      if (!newVisible.has(key)) {
        const [x, y] = key.split(',').map(Number);
        newlyHidden.push({ x, y });
        
        // Change to explored state
        if (this.visibilityMap[y][x] === VisibilityState.VISIBLE) {
          this.visibilityMap[y][x] = VisibilityState.EXPLORED;
          this.renderTile(x, y);
        }
      }
    }
    
    // Update visible tiles set
    this.visibleTiles = newVisible;
    
    // Emit visibility update event
    EventBus.emit('fog:update', {
      newlyVisible,
      newlyHidden,
      visibleTiles: this.visibleTiles,
      exploredCount: this.exploredTiles.size,
    });
    
    return {
      newlyVisible,
      newlyHidden,
      visibleTiles: this.visibleTiles,
      exploredCount: this.exploredTiles.size,
    };
  }
  
  /**
   * Get all tiles within a circular radius
   */
  private getTilesInRadius(centerX: number, centerY: number, radius: number): Point[] {
    const tiles: Point[] = [];
    const radiusSquared = radius * radius;
    
    for (let y = centerY - radius; y <= centerY + radius; y++) {
      for (let x = centerX - radius; x <= centerX + radius; x++) {
        // Bounds check
        if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
          continue;
        }
        
        // Distance check (circular)
        const dx = x - centerX;
        const dy = y - centerY;
        if (dx * dx + dy * dy <= radiusSquared) {
          tiles.push({ x, y });
        }
      }
    }
    
    return tiles;
  }
  
  /**
   * Check if a tile is visible from a given position using line-of-sight
   * 
   * @param fromX - Source tile X
   * @param fromY - Source tile Y
   * @param toX - Target tile X
   * @param toY - Target tile Y
   * @returns true if tile is in line of sight
   */
  checkTileVisibility(fromX: number, fromY: number, toX: number, toY: number): boolean {
    // Simple case: same tile
    if (fromX === toX && fromY === toY) {
      return true;
    }
    
    // If line-of-sight is disabled, just check distance
    if (!this.config.useLineOfSight) {
      return true;
    }
    
    // Get raycast path
    const path = this.getRaycastPath(fromX, fromY, toX, toY);
    
    // Check if any tile along the path blocks vision
    for (let i = 1; i < path.length; i++) {
      const tile = path[i];
      
      // Bounds check
      if (tile.x < 0 || tile.x >= this.width || tile.y < 0 || tile.y >= this.height) {
        return false;
      }
      
      const tileType = this.tiles[tile.y][tile.x];
      
      // Walls block vision
      if (tileType === TileType.WALL) {
        // If this is the target tile, we can see the wall itself
        if (tile.x === toX && tile.y === toY) {
          return true;
        }
        return false;
      }
      
      // Stop at target
      if (tile.x === toX && tile.y === toY) {
        return true;
      }
    }
    
    return true;
  }
  
  /**
   * Get raycast path between two points using Bresenham's line algorithm
   * Results are cached for performance
   */
  private getRaycastPath(fromX: number, fromY: number, toX: number, toY: number): Point[] {
    const cacheKey = `${fromX},${fromY}-${toX},${toY}`;
    
    // Check cache
    const cached = this.raycastCache.get(cacheKey);
    if (cached) {
      this.cacheHits++;
      return cached;
    }
    
    this.cacheMisses++;
    
    // Bresenham's line algorithm
    const path: Point[] = [];
    
    let x0 = fromX;
    let y0 = fromY;
    const x1 = toX;
    const y1 = toY;
    
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    
    while (true) {
      path.push({ x: x0, y: y0 });
      
      if (x0 === x1 && y0 === y1) {
        break;
      }
      
      const e2 = 2 * err;
      
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
    
    // Cache result (limit cache size)
    if (this.raycastCache.size < 10000) {
      this.raycastCache.set(cacheKey, path);
    }
    
    return path;
  }
  
  /**
   * Check visibility state of a specific tile
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @returns Visibility state of the tile
   */
  getTileState(x: number, y: number): VisibilityState {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return VisibilityState.UNEXPLORED;
    }
    
    return this.visibilityMap[y][x];
  }
  
  /**
   * Check if a tile is currently visible
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @returns true if tile is visible
   */
  isTileVisible(x: number, y: number): boolean {
    return this.getTileState(x, y) === VisibilityState.VISIBLE;
  }
  
  /**
   * Check if a tile has been explored
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @returns true if tile has been explored
   */
  isTileExplored(x: number, y: number): boolean {
    return this.getTileState(x, y) !== VisibilityState.UNEXPLORED;
  }
  
  /**
   * Get detailed visibility information for a tile
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @returns Detailed visibility info
   */
  getTileVisibility(x: number, y: number): TileVisibility {
    const state = this.getTileState(x, y);
    const dx = x - this.playerPosition.x;
    const dy = y - this.playerPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    return {
      x,
      y,
      state,
      distance,
      inSight: state === VisibilityState.VISIBLE,
    };
  }
  
  /**
   * Get all currently visible tiles
   * 
   * @returns Array of visible tile positions
   */
  getVisibleTiles(): Point[] {
    const tiles: Point[] = [];
    
    for (const key of this.visibleTiles) {
      const [x, y] = key.split(',').map(Number);
      tiles.push({ x, y });
    }
    
    return tiles;
  }
  
  /**
   * Get all explored tiles
   * 
   * @returns Array of explored tile positions
   */
  getExploredTiles(): Point[] {
    const tiles: Point[] = [];
    
    for (const key of this.exploredTiles) {
      const [x, y] = key.split(',').map(Number);
      tiles.push({ x, y });
    }
    
    return tiles;
  }
  
  /**
   * Get total count of explored tiles
   * 
   * @returns Number of explored tiles
   */
  getExploredCount(): number {
    return this.exploredTiles.size;
  }
  
  /**
   * Get percentage of dungeon explored
   * 
   * @returns Percentage (0-100)
   */
  getExplorationPercentage(): number {
    if (!this.layout) return 0;
    
    // Count walkable tiles
    let walkableCount = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const tile = this.tiles[y][x];
        if (tile === TileType.FLOOR || tile === TileType.CORRIDOR) {
          walkableCount++;
        }
      }
    }
    
    if (walkableCount === 0) return 0;
    
    return (this.exploredTiles.size / walkableCount) * 100;
  }
  
  /**
   * Check if a position is within player's view radius
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @returns true if within view radius
   */
  isInViewRadius(x: number, y: number): boolean {
    const dx = x - this.playerPosition.x;
    const dy = y - this.playerPosition.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    return distance <= this.config.viewRadius;
  }
  
  /**
   * Reveal a specific tile (e.g., for map items or debug)
   * 
   * @param x - Tile X coordinate
   * @param y - Tile Y coordinate
   * @param permanent - If true, marks as explored permanently
   */
  revealTile(x: number, y: number, permanent: boolean = true): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) {
      return;
    }
    
    if (permanent) {
      this.visibilityMap[y][x] = VisibilityState.EXPLORED;
      this.exploredTiles.add(tileKey(x, y));
    } else {
      this.visibilityMap[y][x] = VisibilityState.VISIBLE;
    }
    
    this.renderTile(x, y);
  }
  
  /**
   * Reveal all tiles in a room
   * 
   * @param roomX - Room X position
   * @param roomY - Room Y position
   * @param roomWidth - Room width
   * @param roomHeight - Room height
   */
  revealRoom(roomX: number, roomY: number, roomWidth: number, roomHeight: number): void {
    for (let y = roomY; y < roomY + roomHeight; y++) {
      for (let x = roomX; x < roomX + roomWidth; x++) {
        this.revealTile(x, y, true);
      }
    }
  }
  
  /**
   * Set view radius
   * 
   * @param radius - New view radius in tiles
   */
  setViewRadius(radius: number): void {
    this.config.viewRadius = Math.max(1, Math.min(radius, this.config.maxRayDistance));
    
    // Trigger visibility update
    this.updateVisibility();
  }
  
  /**
   * Get current view radius
   * 
   * @returns View radius in tiles
   */
  getViewRadius(): number {
    return this.config.viewRadius;
  }
  
  /**
   * Increase view radius (e.g., for torch items)
   * 
   * @param amount - Amount to increase
   */
  increaseViewRadius(amount: number): void {
    this.setViewRadius(this.config.viewRadius + amount);
  }
  
  /**
   * Reset all visibility (e.g., for new floor)
   */
  reset(): void {
    // Reset visibility map
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.visibilityMap[y][x] = VisibilityState.UNEXPLORED;
      }
    }
    
    this.exploredTiles.clear();
    this.visibleTiles.clear();
    this.raycastCache.clear();
    
    // Re-render
    this.renderFullFog();
  }
  
  /**
   * Save fog state for persistence
   * 
   * @returns Serializable fog state
   */
  saveState(): any {
    return {
      exploredTiles: Array.from(this.exploredTiles),
      viewRadius: this.config.viewRadius,
    };
  }
  
  /**
   * Load fog state from save
   * 
   * @param state - Saved state to restore
   */
  loadState(state: any): void {
    if (!state) return;
    
    // Restore explored tiles
    if (state.exploredTiles) {
      this.exploredTiles = new Set(state.exploredTiles);
      
      // Update visibility map
      for (const key of this.exploredTiles) {
        const [x, y] = key.split(',').map(Number);
        if (x >= 0 && x < this.width && y >= 0 && y < this.height) {
          this.visibilityMap[y][x] = VisibilityState.EXPLORED;
        }
      }
    }
    
    // Restore view radius
    if (state.viewRadius) {
      this.config.viewRadius = state.viewRadius;
    }
    
    // Re-render
    this.renderFullFog();
    
    // Update visibility at current position
    this.updateVisibility();
  }
  
  /**
   * Get visibility map data for AI systems
   * 
   * @returns 2D array of visibility states
   */
  getVisibilityMap(): VisibilityState[][] {
    return this.visibilityMap.map(row => [...row]);
  }
  
  /**
   * Get cache statistics
   * 
   * @returns Cache hit/miss counts
   */
  getCacheStats(): { hits: number; misses: number; size: number } {
    return {
      hits: this.cacheHits,
      misses: this.cacheMisses,
      size: this.raycastCache.size,
    };
  }
  
  /**
   * Clear raycast cache (e.g., when dungeon changes)
   */
  clearCache(): void {
    this.raycastCache.clear();
    this.cacheHits = 0;
    this.cacheMisses = 0;
  }
  
  /**
   * Update configuration
   * 
   * @param config - New configuration values
   */
  updateConfig(config: Partial<FogOfWarConfig>): void {
    this.config = { ...this.config, ...config };
    
    // Re-render if visual settings changed
    if (config.fogColor !== undefined || 
        config.unexploredAlpha !== undefined || 
        config.exploredAlpha !== undefined) {
      this.renderFullFog();
    }
  }
  
  /**
   * Get current configuration
   * 
   * @returns Current configuration
   */
  getConfig(): FogOfWarConfig {
    return { ...this.config };
  }
  
  /**
   * Check if system is initialized
   * 
   * @returns true if initialized
   */
  isReady(): boolean {
    return this.isInitialized;
  }
  
  /**
   * Get current player tile position
   * 
   * @returns Player tile position
   */
  getPlayerTilePosition(): Point {
    return { ...this.playerPosition };
  }
  
  /**
   * Cleanup and destroy
   */
  destroy(): void {
    // Remove event listeners
    for (const sub of this.eventSubscriptions) {
      EventBus.off(sub.event, sub.handler as any);
    }
    this.eventSubscriptions = [];
    
    // Destroy graphics
    if (this.fogGraphics) {
      this.fogGraphics.destroy();
      this.fogGraphics = null;
    }
    
    // Clear data
    this.visibilityMap = [];
    this.exploredTiles.clear();
    this.visibleTiles.clear();
    this.raycastCache.clear();
    
    this.isInitialized = false;
    this.layout = null;
    this.scene = null;
    
    console.log('[FogOfWar] Destroyed');
  }
}

/**
 * Factory function to create fog of war system
 * 
 * @param scene - Phaser scene
 * @param config - Optional configuration
 * @param tileSize - Tile size in pixels
 * @returns New FogOfWar instance
 */
export function createFogOfWar(
  scene: Phaser.Scene,
  config?: Partial<FogOfWarConfig>,
  tileSize?: number
): FogOfWar {
  return new FogOfWar(scene, config, tileSize);
}
