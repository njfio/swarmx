/**
 * MinimapSystem - Real-time Dungeon Minimap Display
 * 
 * Provides a comprehensive minimap that shows:
 * - Explored rooms with their types (start, exit, boss, treasure)
 * - Corridors connecting rooms
 * - Player position and facing direction
 * - Enemy positions (when in view)
 * - Fog of war integration (unexplored areas hidden)
 * 
 * Features:
 * - Dynamic updates as player explores
 * - Room type icons and colors
 * - Player marker with direction indicator
 * - Enemy markers (visible enemies only)
 * - Customizable zoom level
 * - Toggle between full and compact views
 * 
 * @module systems/MinimapSystem
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DungeonLayout, Room, RoomType, TileType, Point } from './DungeonGenerator';
import { FogOfWar, VisibilityState } from './FogOfWar';

// ============ Types ============

export interface MinimapConfig {
  /** Width of minimap in pixels */
  width: number;
  /** Height of minimap in pixels */
  height: number;
  /** Position on screen */
  position: { x: number; y: number };
  /** Background color */
  backgroundColor: number;
  /** Background alpha */
  backgroundAlpha: number;
  /** Border color */
  borderColor: number;
  /** Border width */
  borderWidth: number;
  /** Scale factor (pixels per tile) */
  scale: number;
  /** Show room labels */
  showLabels: boolean;
  /** Show enemy markers */
  showEnemies: boolean;
  /** Show player direction indicator */
  showPlayerDirection: boolean;
  /** Update interval in ms (0 = every frame) */
  updateInterval: number;
}

export interface MinimapRoomStyle {
  fill: number;
  stroke: number;
  alpha: number;
  icon?: string;
}

export interface EnemyMarker {
  id: string;
  type: string;
  position: Point;
  sprite: Phaser.GameObjects.GameObject;
}

// ============ Constants ============

const DEFAULT_CONFIG: MinimapConfig = {
  width: 150,
  height: 150,
  position: { x: 0, y: 0 }, // Will be set relative to screen
  backgroundColor: 0x0a0a0a,
  backgroundAlpha: 0.85,
  borderColor: 0x4a4a6a,
  borderWidth: 2,
  scale: 2, // 2 pixels per tile
  showLabels: true,
  showEnemies: true,
  showPlayerDirection: true,
  updateInterval: 100, // Update 10 times per second
};

const ROOM_STYLES: Record<RoomType, MinimapRoomStyle> = {
  [RoomType.NORMAL]: {
    fill: 0x4a4a6a,
    stroke: 0x6a6a8a,
    alpha: 0.8,
  },
  [RoomType.START]: {
    fill: 0x27ae60,
    stroke: 0x2ecc71,
    alpha: 1.0,
    icon: 'S',
  },
  [RoomType.EXIT]: {
    fill: 0x2980b9,
    stroke: 0x3498db,
    alpha: 1.0,
    icon: 'E',
  },
  [RoomType.TREASURE]: {
    fill: 0xf1c40f,
    stroke: 0xf39c12,
    alpha: 0.9,
    icon: 'T',
  },
  [RoomType.BOSS]: {
    fill: 0xc0392b,
    stroke: 0xe74c3c,
    alpha: 1.0,
    icon: 'B',
  },
  [RoomType.TRAP]: {
    fill: 0x8e44ad,
    stroke: 0x9b59b6,
    alpha: 0.8,
    icon: '!',
  },
};

const CORRIDOR_COLOR = 0x3a3a5a;
const CORRIDOR_ALPHA = 0.6;
const PLAYER_COLOR = 0x4a90d9;
const PLAYER_DIRECTION_COLOR = 0x5dade2;
const ENEMY_COLOR = 0xe74c3c;
const EXPLORED_DIM_ALPHA = 0.4;
const UNEXPLORED_ALPHA = 0;

// ============ Main Class ============

export class MinimapSystem {
  private scene: Phaser.Scene;
  private config: MinimapConfig;
  
  // Graphics objects
  private container!: Phaser.GameObjects.Container;
  private background!: Phaser.GameObjects.Graphics;
  private mapGraphics!: Phaser.GameObjects.Graphics;
  private entityGraphics!: Phaser.GameObjects.Graphics;
  private labelGraphics!: Phaser.GameObjects.Graphics;
  
  // Data references
  private dungeonLayout: DungeonLayout | null = null;
  private fogOfWar: FogOfWar | null = null;
  
  // State tracking
  private playerPosition: Point = { x: 0, y: 0 };
  private playerFacing: number = 1;
  private enemyMarkers: Map<string, EnemyMarker> = new Map();
  
  // Calculated offsets for centering the map view
  private offsetX: number = 0;
  private offsetY: number = 0;
  private mapCenterX: number = 0;
  private mapCenterY: number = 0;
  
  // Performance
  private lastUpdateTime: number = 0;
  private isDirty: boolean = true;
  
  // Visibility
  private isVisible: boolean = true;
  
  // Event subscriptions
  private eventSubscriptions: Array<{ event: string; handler: Function }> = [];
  
  constructor(scene: Phaser.Scene, config: Partial<MinimapConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.createGraphics();
    this.setupEventListeners();
  }
  
  /**
   * Create graphics objects
   */
  private createGraphics(): void {
    // Container for all minimap elements
    this.container = this.scene.add.container(
      this.config.position.x,
      this.config.position.y
    );
    this.container.setScrollFactor(0); // Fixed to screen
    this.container.setDepth(200); // Above most UI elements
    
    // Background
    this.background = this.scene.add.graphics();
    this.drawBackground();
    this.container.add(this.background);
    
    // Map graphics (rooms, corridors)
    this.mapGraphics = this.scene.add.graphics();
    this.container.add(this.mapGraphics);
    
    // Entity graphics (player, enemies)
    this.entityGraphics = this.scene.add.graphics();
    this.container.add(this.entityGraphics);
    
    // Label graphics (room icons)
    this.labelGraphics = this.scene.add.graphics();
    this.container.add(this.labelGraphics);
    
    // Title
    const title = this.scene.add.text(this.config.width / 2, -14, 'MAP', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#888888',
    }).setOrigin(0.5, 0.5);
    this.container.add(title);
  }
  
  /**
   * Draw the minimap background
   */
  private drawBackground(): void {
    this.background.clear();
    
    // Fill background
    this.background.fillStyle(this.config.backgroundColor, this.config.backgroundAlpha);
    this.background.fillRect(0, 0, this.config.width, this.config.height);
    
    // Draw border
    this.background.lineStyle(this.config.borderWidth, this.config.borderColor, 1);
    this.background.strokeRect(0, 0, this.config.width, this.config.height);
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    // Dungeon generated - initialize minimap
    const dungeonHandler = (data: any) => {
      if (data.layout) {
        this.initialize(data.layout);
      }
    };
    EventBus.on('dungeon:generated', dungeonHandler);
    this.eventSubscriptions.push({ event: 'dungeon:generated', handler: dungeonHandler });
    
    // Player movement
    const playerMoveHandler = (data: any) => {
      if (data.position) {
        this.updatePlayerPosition(data.position.x, data.position.y, data.facing);
      }
    };
    EventBus.on('player:move', playerMoveHandler);
    this.eventSubscriptions.push({ event: 'player:move', handler: playerMoveHandler });
    
    // Fog of war update
    const fogHandler = (data: any) => {
      this.isDirty = true;
    };
    EventBus.on('fog:update', fogHandler);
    this.eventSubscriptions.push({ event: 'fog:update', handler: fogHandler });
    
    // Enemy events
    const enemySpawnHandler = (data: any) => {
      this.addEnemyMarker(data.id, data.type, data.position);
    };
    EventBus.on('enemy:spawn', enemySpawnHandler);
    this.eventSubscriptions.push({ event: 'enemy:spawn', handler: enemySpawnHandler });
    
    const enemyDeathHandler = (data: any) => {
      this.removeEnemyMarker(data.enemyId);
    };
    EventBus.on('enemy:death', enemyDeathHandler);
    this.eventSubscriptions.push({ event: 'enemy:death', handler: enemyDeathHandler });
    
    const enemyMoveHandler = (data: any) => {
      this.updateEnemyPosition(data.id, data.position);
    };
    EventBus.on('enemy:move', enemyMoveHandler);
    this.eventSubscriptions.push({ event: 'enemy:move', handler: enemyMoveHandler });
  }
  
  /**
   * Initialize minimap with dungeon layout
   */
  initialize(layout: DungeonLayout, fogOfWar?: FogOfWar): void {
    this.dungeonLayout = layout;
    this.fogOfWar = fogOfWar || null;
    
    // Calculate offsets to center the dungeon on the minimap
    this.calculateOffsets();
    
    // Clear existing markers
    this.enemyMarkers.clear();
    
    // Force redraw
    this.isDirty = true;
    this.update();
    
    console.log('[MinimapSystem] Initialized with dungeon layout');
  }
  
  /**
   * Set the fog of war reference
   */
  setFogOfWar(fogOfWar: FogOfWar): void {
    this.fogOfWar = fogOfWar;
    this.isDirty = true;
  }
  
  /**
   * Calculate offsets for centering the dungeon view
   */
  private calculateOffsets(): void {
    if (!this.dungeonLayout) return;
    
    const { width, height, rooms } = this.dungeonLayout;
    
    // Find the bounds of all rooms
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    
    for (const room of rooms) {
      minX = Math.min(minX, room.x);
      maxX = Math.max(maxX, room.x + room.width);
      minY = Math.min(minY, room.y);
      maxY = Math.max(maxY, room.y + room.height);
    }
    
    // Calculate map dimensions
    const mapWidth = (maxX - minX) * this.config.scale;
    const mapHeight = (maxY - minY) * this.config.scale;
    
    // Center point of the dungeon
    this.mapCenterX = (minX + maxX) / 2;
    this.mapCenterY = (minY + maxY) / 2;
    
    // Calculate offset to center on minimap
    this.offsetX = this.config.width / 2 - this.mapCenterX * this.config.scale;
    this.offsetY = this.config.height / 2 - this.mapCenterY * this.config.scale;
  }
  
  /**
   * Convert tile coordinates to minimap coordinates
   */
  private tileToMinimap(tileX: number, tileY: number): { x: number; y: number } {
    return {
      x: tileX * this.config.scale + this.offsetX,
      y: tileY * this.config.scale + this.offsetY,
    };
  }
  
  /**
   * Update player position on minimap
   */
  updatePlayerPosition(worldX: number, worldY: number, facing?: number): void {
    if (!this.dungeonLayout) return;
    
    const tileSize = 32; // From config
    const tileX = Math.floor(worldX / tileSize);
    const tileY = Math.floor(worldY / tileSize);
    
    // Check if position actually changed
    if (this.playerPosition.x === tileX && this.playerPosition.y === tileY) {
      if (facing !== undefined && this.playerFacing !== facing) {
        this.playerFacing = facing;
        this.isDirty = true;
      }
      return;
    }
    
    this.playerPosition = { x: tileX, y: tileY };
    if (facing !== undefined) {
      this.playerFacing = facing;
    }
    
    this.isDirty = true;
  }
  
  /**
   * Add an enemy marker
   */
  addEnemyMarker(id: string, type: string, position: Point): void {
    this.enemyMarkers.set(id, {
      id,
      type,
      position: { ...position },
      sprite: null as any, // We'll draw directly
    });
    this.isDirty = true;
  }
  
  /**
   * Remove an enemy marker
   */
  removeEnemyMarker(id: string): void {
    this.enemyMarkers.delete(id);
    this.isDirty = true;
  }
  
  /**
   * Update enemy position
   */
  updateEnemyPosition(id: string, position: Point): void {
    const marker = this.enemyMarkers.get(id);
    if (marker) {
      marker.position = { ...position };
      this.isDirty = true;
    }
  }
  
  /**
   * Main update loop
   */
  update(time?: number, delta?: number): void {
    if (!this.isVisible || !this.dungeonLayout) return;
    
    const now = Date.now();
    
    // Check update interval
    if (this.config.updateInterval > 0 && now - this.lastUpdateTime < this.config.updateInterval) {
      return;
    }
    
    if (!this.isDirty) return;
    
    this.lastUpdateTime = now;
    this.isDirty = false;
    
    // Clear graphics
    this.mapGraphics.clear();
    this.entityGraphics.clear();
    this.labelGraphics.clear();
    
    // Draw explored areas
    this.drawExploredAreas();
    
    // Draw player
    this.drawPlayer();
    
    // Draw enemies
    if (this.config.showEnemies) {
      this.drawEnemies();
    }
  }
  
  /**
   * Draw explored rooms and corridors
   */
  private drawExploredAreas(): void {
    if (!this.dungeonLayout) return;
    
    const { rooms, corridors, tiles, width, height } = this.dungeonLayout;
    
    // Draw corridors first (behind rooms)
    this.drawCorridors(corridors);
    
    // Draw rooms
    for (const room of rooms) {
      this.drawRoom(room);
    }
  }
  
  /**
   * Draw a single room
   */
  private drawRoom(room: Room): void {
    // Check if room is explored
    const isExplored = this.isRoomExplored(room);
    const isVisible = this.isRoomVisible(room);
    
    if (!isExplored) return; // Don't draw unexplored rooms
    
    const style = ROOM_STYLES[room.type];
    const pos = this.tileToMinimap(room.x, room.y);
    const roomWidth = room.width * this.config.scale;
    const roomHeight = room.height * this.config.scale;
    
    // Determine alpha based on visibility
    let alpha = isVisible ? style.alpha : style.alpha * EXPLORED_DIM_ALPHA;
    
    // Draw room fill
    this.mapGraphics.fillStyle(style.fill, alpha);
    this.mapGraphics.fillRect(pos.x, pos.y, roomWidth, roomHeight);
    
    // Draw room border
    this.mapGraphics.lineStyle(1, style.stroke, alpha);
    this.mapGraphics.strokeRect(pos.x, pos.y, roomWidth, roomHeight);
    
    // Draw room icon/label
    if (this.config.showLabels && style.icon) {
      this.drawRoomIcon(room, style, pos, roomWidth, roomHeight, alpha);
    }
  }
  
  /**
   * Draw room type icon
   */
  private drawRoomIcon(
    room: Room,
    style: MinimapRoomStyle,
    pos: { x: number; y: number },
    roomWidth: number,
    roomHeight: number,
    alpha: number
  ): void {
    const centerX = pos.x + roomWidth / 2;
    const centerY = pos.y + roomHeight / 2;
    
    // Draw icon background circle
    this.labelGraphics.fillStyle(0x000000, alpha * 0.7);
    this.labelGraphics.fillCircle(centerX, centerY, 5);
    
    // Draw icon border
    this.labelGraphics.lineStyle(1, style.stroke, alpha);
    this.labelGraphics.strokeCircle(centerX, centerY, 5);
  }
  
  /**
   * Draw corridors
   */
  private drawCorridors(corridors: any[]): void {
    if (!this.dungeonLayout) return;
    
    for (const corridor of corridors) {
      // Check if any point in the corridor is explored
      const isExplored = corridor.points.some((p: Point) => 
        this.isTileExplored(p.x, p.y)
      );
      
      if (!isExplored) continue;
      
      // Draw corridor segments
      this.mapGraphics.fillStyle(CORRIDOR_COLOR, CORRIDOR_ALPHA);
      
      for (const point of corridor.points) {
        if (!this.isTileExplored(point.x, point.y)) continue;
        
        const pos = this.tileToMinimap(point.x, point.y);
        const alpha = this.isTileVisible(point.x, point.y) ? CORRIDOR_ALPHA : CORRIDOR_ALPHA * EXPLORED_DIM_ALPHA;
        
        this.mapGraphics.fillStyle(CORRIDOR_COLOR, alpha);
        this.mapGraphics.fillRect(
          pos.x - this.config.scale / 2,
          pos.y - this.config.scale / 2,
          this.config.scale,
          this.config.scale
        );
      }
    }
  }
  
  /**
   * Draw player marker
   */
  private drawPlayer(): void {
    const pos = this.tileToMinimap(this.playerPosition.x, this.playerPosition.y);
    
    // Draw player dot
    this.entityGraphics.fillStyle(PLAYER_COLOR, 1);
    this.entityGraphics.fillCircle(pos.x, pos.y, 4);
    
    // Draw player direction indicator
    if (this.config.showPlayerDirection) {
      const dirLength = 6;
      const dirX = pos.x + (this.playerFacing * dirLength);
      
      this.entityGraphics.lineStyle(2, PLAYER_DIRECTION_COLOR, 1);
      this.entityGraphics.lineBetween(pos.x, pos.y, dirX, pos.y);
    }
    
    // Draw player highlight ring
    this.entityGraphics.lineStyle(1, PLAYER_DIRECTION_COLOR, 0.5);
    this.entityGraphics.strokeCircle(pos.x, pos.y, 6);
  }
  
  /**
   * Draw enemy markers
   */
  private drawEnemies(): void {
    if (!this.dungeonLayout) return;
    
    for (const [id, marker] of this.enemyMarkers) {
      // Only show enemies in visible tiles
      if (!this.isTileVisible(marker.position.x, marker.position.y)) {
        continue;
      }
      
      const pos = this.tileToMinimap(marker.position.x, marker.position.y);
      
      // Draw enemy dot
      this.entityGraphics.fillStyle(ENEMY_COLOR, 0.9);
      this.entityGraphics.fillCircle(pos.x, pos.y, 3);
      
      // Draw enemy highlight for bosses
      if (marker.type === 'boss') {
        this.entityGraphics.lineStyle(1, 0xff6b6b, 0.8);
        this.entityGraphics.strokeCircle(pos.x, pos.y, 5);
      }
    }
  }
  
  /**
   * Check if a room is explored
   */
  private isRoomExplored(room: Room): boolean {
    if (!this.fogOfWar) return true; // Show all if no fog
    
    // Check if any tile in the room is explored
    for (let y = room.y; y < room.y + room.height; y++) {
      for (let x = room.x; x < room.x + room.width; x++) {
        if (this.fogOfWar.isTileExplored(x, y)) {
          return true;
        }
      }
    }
    
    return false;
  }
  
  /**
   * Check if a room is currently visible
   */
  private isRoomVisible(room: Room): boolean {
    if (!this.fogOfWar) return true;
    
    // Check if any tile in the room is visible
    for (let y = room.y; y < room.y + room.height; y++) {
      for (let x = room.x; x < room.x + room.width; x++) {
        if (this.fogOfWar.isTileVisible(x, y)) {
          return true;
        }
      }
    }
    
    return false;
  }
  
  /**
   * Check if a tile is explored
   */
  private isTileExplored(x: number, y: number): boolean {
    if (!this.fogOfWar) return true;
    return this.fogOfWar.isTileExplored(x, y);
  }
  
  /**
   * Check if a tile is visible
   */
  private isTileVisible(x: number, y: number): boolean {
    if (!this.fogOfWar) return true;
    return this.fogOfWar.isTileVisible(x, y);
  }
  
  /**
   * Set minimap position
   */
  setPosition(x: number, y: number): void {
    this.config.position = { x, y };
    this.container.setPosition(x, y);
  }
  
  /**
   * Set minimap size
   */
  setSize(width: number, height: number): void {
    this.config.width = width;
    this.config.height = height;
    this.calculateOffsets();
    this.drawBackground();
    this.isDirty = true;
  }
  
  /**
   * Set minimap scale (zoom)
   */
  setScale(scale: number): void {
    this.config.scale = Math.max(1, Math.min(5, scale));
    this.calculateOffsets();
    this.isDirty = true;
  }
  
  /**
   * Toggle visibility
   */
  setVisible(visible: boolean): void {
    this.isVisible = visible;
    this.container.setVisible(visible);
  }
  
  /**
   * Toggle minimap on/off
   */
  toggle(): void {
    this.setVisible(!this.isVisible);
  }
  
  /**
   * Show minimap
   */
  show(): void {
    this.setVisible(true);
  }
  
  /**
   * Hide minimap
   */
  hide(): void {
    this.setVisible(false);
  }
  
  /**
   * Check if minimap is visible
   */
  isShowing(): boolean {
    return this.isVisible;
  }
  
  /**
   * Set alpha (transparency)
   */
  setAlpha(alpha: number): void {
    this.alpha = Math.max(0, Math.min(1, alpha));
    this.container.setAlpha(this.alpha);
  }
  
  /**
   * Set show enemies flag
   */
  setShowEnemies(show: boolean): void {
    this.config.showEnemies = show;
    this.isDirty = true;
  }
  
  /**
   * Set show items flag
   */
  setShowItems(show: boolean): void {
    this.config.showItems = show;
    this.isDirty = true;
  }
  
  /**
   * Set view radius (0 = use fog of war)
   */
  setViewRadius(radius: number): void {
    this.config.viewRadius = Math.max(0, radius);
    this.isDirty = true;
  }
  
  /**
   * Force a refresh/redraw
   */
  forceRefresh(): void {
    this.isDirty = true;
    this.calculateOffsets();
    this.update();
  }
  
  /**
   * Get exploration percentage
   */
  getExplorationPercentage(): number {
    if (!this.dungeonLayout) return 0;
    
    const totalRooms = this.dungeonLayout.rooms.length;
    if (totalRooms === 0) return 0;
    
    return (this.exploredRooms.size / totalRooms) * 100;
  }
  
  /**
   * Get number of rooms discovered
   */
  getRoomsDiscovered(): number {
    return this.exploredRooms.size;
  }
  
  /**
   * Get total number of rooms
   */
  getTotalRooms(): number {
    return this.dungeonLayout?.rooms.length ?? 0;
  }
  
  /**
   * Check if a room is explored by ID
   */
  isRoomExploredById(roomId: string): boolean {
    return this.exploredRooms.has(roomId);
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<MinimapConfig>): void {
    this.config = { ...this.config, ...config };
    
    if (config.backgroundColor !== undefined || 
        config.backgroundAlpha !== undefined ||
        config.borderColor !== undefined ||
        config.borderWidth !== undefined) {
      this.drawBackground();
    }
    
    if (config.position) {
      this.setPosition(config.position.x, config.position.y);
    }
    
    if (config.width !== undefined || config.height !== undefined) {
      this.setSize(
        config.width ?? this.config.width,
        config.height ?? this.config.height
      );
    }
    
    if (config.scale !== undefined) {
      this.setScale(config.scale);
    }
    
    this.isDirty = true;
  }
  
  /**
   * Get current configuration
   */
  getConfig(): MinimapConfig {
    return { ...this.config };
  }
  
  /**
   * Focus minimap on a specific room
   */
  focusOnRoom(roomId: string): void {
    if (!this.dungeonLayout) return;
    
    const room = this.dungeonLayout.rooms.find(r => r.id === roomId);
    if (!room) return;
    
    // Calculate offset to center on this room
    const roomCenterX = room.x + room.width / 2;
    const roomCenterY = room.y + room.height / 2;
    
    this.offsetX = this.config.width / 2 - roomCenterX * this.config.scale;
    this.offsetY = this.config.height / 2 - roomCenterY * this.config.scale;
    
    this.isDirty = true;
  }
  
  /**
   * Reset view to player position
   */
  resetView(): void {
    this.calculateOffsets();
    this.isDirty = true;
  }
  
  /**
   * Get exploration statistics
   */
  getExplorationStats(): {
    roomsExplored: number;
    totalRooms: number;
    percentage: number;
  } {
    if (!this.dungeonLayout) {
      return { roomsExplored: 0, totalRooms: 0, percentage: 0 };
    }
    
    const totalRooms = this.dungeonLayout.rooms.length;
    const roomsExplored = this.dungeonLayout.rooms.filter(r => 
      this.isRoomExplored(r)
    ).length;
    
    return {
      roomsExplored,
      totalRooms,
      percentage: totalRooms > 0 ? (roomsExplored / totalRooms) * 100 : 0,
    };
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
    
    // Destroy graphics objects
    this.container.destroy();
    
    // Clear data
    this.enemyMarkers.clear();
    this.dungeonLayout = null;
    this.fogOfWar = null;
    
    console.log('[MinimapSystem] Destroyed');
  }
}

/**
 * Factory function to create minimap system
 */
export function createMinimapSystem(
  scene: Phaser.Scene,
  config?: Partial<MinimapConfig>
): MinimapSystem {
  return new MinimapSystem(scene, config);
}
