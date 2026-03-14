/**
 * Ninja Dungeon RL - Minimap Component
 * 
 * Displays a miniature map of the dungeon with fog of war,
 * showing explored areas, player position, enemies, and items.
 */

import Phaser from 'phaser';
import { DungeonState, Point, TileType } from '@types/index';
import { TILE_SIZE, UI_COLORS } from '@core/config';
import { isWall } from '@dungeon/tiles';

// Minimap configuration
interface MinimapConfig {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  padding: number;
  backgroundColor: number;
  borderColor: number;
  borderAlpha: number;
  fogAlpha: number;
  showPlayer: boolean;
  showEnemies: boolean;
  showItems: boolean;
  showExit: boolean;
  showRooms: boolean;
  showTitle: boolean;
  fogEnabled: boolean;
  interactive: boolean;
}

const DEFAULT_CONFIG: MinimapConfig = {
  x: 10,
  y: 40,
  width: 100,
  height: 100,
  scale: 2,
  padding: 5,
  backgroundColor: 0x0a0a1a,
  borderColor: 0x0f3460,
  borderAlpha: 0.8,
  fogAlpha: 0.6,
  showPlayer: true,
  showEnemies: true,
  showItems: true,
  showExit: true,
  showRooms: true,
  showTitle: true,
  fogEnabled: true,
  interactive: false
}

export class Minimap {
  private scene: Phaser.Scene;
  private config: MinimapConfig;
  
  private container!: Phaser.GameObjects.Container;
  private background!: Phaser.GameObjects.Graphics;
  private mapGraphics!: Phaser.GameObjects.Graphics;
  private fogGraphics!: Phaser.GameObjects.Graphics;
  private entityGraphics!: Phaser.GameObjects.Graphics;
  private titleText!: Phaser.GameObjects.Text;
  
  private dungeon: DungeonState | null = null;
  private playerPosition: Point = { x: 0, y: 0 };
  private enemyPositions: Point[] = [];
  private itemPositions: Point[] = [];
  private exitPosition: Point = { x: 0, y: 0 };
  
  private needsUpdate: boolean = true;
  private lastUpdateTime: number = 0;
  private updateInterval: number = 100; // ms between updates
  
  /**
   * Create a new minimap
   */
  constructor(scene: Phaser.Scene, config: Partial<MinimapConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.create();
  }
  
  /**
   * Create minimap graphics
   */
  private create(): void {
    const { x, y, width, height, padding } = this.config;
    
    // Container
    this.container = this.scene.add.container(x, y);
    this.container.setScrollFactor(0); // Fixed to camera
    this.container.setDepth(90); // Below health bar but above game
    
    // Background panel
    this.background = this.scene.add.graphics();
    this.background.fillStyle(this.config.backgroundColor, 0.9);
    this.background.fillRoundedRect(
      -padding,
      -padding - (this.config.showTitle ? 15 : 0),
      width + padding * 2,
      height + padding * 2 + (this.config.showTitle ? 15 : 0),
      5
    );
    this.background.lineStyle(1, this.config.borderColor, this.config.borderAlpha);
    this.background.strokeRoundedRect(
      -padding,
      -padding - (this.config.showTitle ? 15 : 0),
      width + padding * 2,
      height + padding * 2 + (this.config.showTitle ? 15 : 0),
      5
    );
    this.container.add(this.background);
    
    // Title
    if (this.config.showTitle) {
      this.titleText = this.scene.add.text(width / 2, -5, 'MAP', {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: '#a0a0a0'
      }).setOrigin(0.5);
      this.container.add(this.titleText);
    }
    
    // Map graphics layer
    this.mapGraphics = this.scene.add.graphics();
    this.container.add(this.mapGraphics);
    
    // Fog of war layer
    this.fogGraphics = this.scene.add.graphics();
    this.container.add(this.fogGraphics);
    
    // Entity layer (player, enemies, items)
    this.entityGraphics = this.scene.add.graphics();
    this.container.add(this.entityGraphics);
    
    // Interactive
    if (this.config.interactive) {
      this.background.setInteractive(
        new Phaser.Geom.Rectangle(0, 0, width, height),
        Phaser.Geom.Rectangle.Contains
      );
      
      this.background.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        this.handleClick(pointer.x - x, pointer.y - y);
      });
    }
  }
  
  /**
   * Set dungeon data for rendering
   */
  setDungeon(dungeon: DungeonState): void {
    this.dungeon = dungeon;
    this.exitPosition = dungeon.exitPosition;
    this.needsUpdate = true;
  }
  
  /**
   * Update player position
   */
  setPlayerPosition(tileX: number, tileY: number): void {
    this.playerPosition = { x: tileX, y: tileY };
    this.needsUpdate = true;
  }
  
  /**
   * Update enemy positions
   */
  setEnemyPositions(positions: Point[]): void {
    this.enemyPositions = positions;
    this.needsUpdate = true;
  }
  
  /**
   * Update item positions
   */
  setItemPositions(positions: Point[]): void {
    this.itemPositions = positions;
    this.needsUpdate = true;
  }
  
  /**
   * Handle click on minimap
   */
  private handleClick(localX: number, localY: number): void {
    if (!this.dungeon) return;
    
    // Convert minimap coordinates to tile coordinates
    const tileX = Math.floor(localX / this.config.scale);
    const tileY = Math.floor(localY / this.config.scale);
    
    // Emit event for camera panning or teleport
    this.scene.events.emit('minimapClick', { tileX, tileY });
  }
  
  /**
   * Update minimap display
   */
  update(_time: number, _delta: number): void {
    const now = Date.now();
    
    if (this.needsUpdate && now - this.lastUpdateTime >= this.updateInterval) {
      this.render();
      this.needsUpdate = false;
      this.lastUpdateTime = now;
    }
  }
  
  /**
   * Render the minimap
   */
  private render(): void {
    if (!this.dungeon) return;
    
    this.mapGraphics.clear();
    this.fogGraphics.clear();
    this.entityGraphics.clear();
    
    this.renderTiles();
    
    if (this.config.fogEnabled) {
      this.renderFog();
    }
    
    this.renderEntities();
  }
  
  /**
   * Render dungeon tiles
   */
  private renderTiles(): void {
    if (!this.dungeon) return;
    
    const { width, height, tiles, rooms } = this.dungeon;
    const { scale } = this.config;
    
    // Calculate viewport (show entire dungeon scaled to minimap size)
    const scaleX = this.config.width / (width * TILE_SIZE);
    const scaleY = this.config.height / (height * TILE_SIZE);
    const viewScale = Math.min(scaleX, scaleY);
    
    // Render rooms first (if enabled)
    if (this.config.showRooms) {
      this.mapGraphics.fillStyle(UI_COLORS.minimapFloor, 0.8);
      
      rooms.forEach(room => {
        const rx = room.x * viewScale * TILE_SIZE;
        const ry = room.y * viewScale * TILE_SIZE;
        const rw = room.width * viewScale * TILE_SIZE;
        const rh = room.height * viewScale * TILE_SIZE;
        
        this.mapGraphics.fillRect(rx, ry, rw, rh);
      });
    }
    
    // Render corridors and walls
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tile = tiles[y * width + x] as TileType;
        const px = x * viewScale * TILE_SIZE;
        const py = y * viewScale * TILE_SIZE;
        const size = Math.max(1, viewScale * TILE_SIZE);
        
        if (isWall(tile)) {
          this.mapGraphics.fillStyle(UI_COLORS.minimapWall, 1);
          this.mapGraphics.fillRect(px, py, size, size);
        } else if (tile === TileType.EXIT && this.config.showExit) {
          this.mapGraphics.fillStyle(UI_COLORS.minimapExit, 1);
          this.mapGraphics.fillRect(px, py, size * 2, size * 2);
        }
      }
    }
  }
  
  /**
   * Render fog of war
   */
  private renderFog(): void {
    if (!this.dungeon) return;
    
    const { width, height, explored } = this.dungeon;
    const viewScale = this.config.width / (width * TILE_SIZE);
    
    this.fogGraphics.fillStyle(0x000000, this.config.fogAlpha);
    
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const exploredIndex = y * width + x;
        const isExplored = explored[exploredIndex] === 1;
        
        if (!isExplored) {
          const px = x * viewScale * TILE_SIZE;
          const py = y * viewScale * TILE_SIZE;
          const size = Math.max(1, viewScale * TILE_SIZE);
          
          this.fogGraphics.fillRect(px, py, size, size);
        }
      }
    }
  }
  
  /**
   * Render player, enemies, and items
   */
  private renderEntities(): void {
    if (!this.dungeon) return;
    
    const { width, height } = this.dungeon;
    const viewScale = this.config.width / (width * TILE_SIZE);
    const dotSize = Math.max(2, viewScale * TILE_SIZE * 1.5);
    
    // Player (green dot)
    if (this.config.showPlayer) {
      this.entityGraphics.fillStyle(UI_COLORS.minimapPlayer, 1);
      this.entityGraphics.fillCircle(
        this.playerPosition.x * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
        this.playerPosition.y * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
        dotSize
      );
    }
    
    // Enemies (red dots)
    if (this.config.showEnemies) {
      this.entityGraphics.fillStyle(UI_COLORS.minimapEnemy, 1);
      this.enemyPositions.forEach(pos => {
        this.entityGraphics.fillCircle(
          pos.x * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
          pos.y * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
          dotSize * 0.7
        );
      });
    }
    
    // Items (yellow dots)
    if (this.config.showItems) {
      this.entityGraphics.fillStyle(0xffff00, 1);
      this.itemPositions.forEach(pos => {
        this.entityGraphics.fillCircle(
          pos.x * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
          pos.y * viewScale * TILE_SIZE + viewScale * TILE_SIZE / 2,
          dotSize * 0.5
        );
      });
    }
    
    // Exit (yellow square)
    if (this.config.showExit) {
      this.entityGraphics.fillStyle(UI_COLORS.minimapExit, 1);
      this.entityGraphics.fillRect(
        this.exitPosition.x * viewScale * TILE_SIZE,
        this.exitPosition.y * viewScale * TILE_SIZE,
        dotSize * 2,
        dotSize * 2
      );
    }
  }
  
  /**
   * Mark a tile as explored
   */
  markExplored(tileX: number, tileY: number, radius: number = 3): void {
    if (!this.dungeon) return;
    
    const { width, height, explored } = this.dungeon;
    
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = tileX + dx;
        const y = tileY + dy;
        
        if (x >= 0 && x < width && y >= 0 && y < height) {
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= radius) {
            explored[y * width + x] = 1;
          }
        }
      }
    }
    
    this.needsUpdate = true;
  }
  
  /**
   * Set visibility
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
  }
  
  /**
   * Toggle visibility
   */
  toggle(): void {
    this.container.setVisible(!this.container.visible);
  }
  
  /**
   * Get visibility state
   */
  get visible(): boolean {
    return this.container.visible;
  }
  
  /**
   * Set position
   */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }
  
  /**
   * Set alpha
   */
  setAlpha(alpha: number): void {
    this.container.setAlpha(alpha);
  }
  
  /**
   * Destroy the minimap
   */
  destroy(): void {
    this.container.destroy();
  }
  
  /**
   * Force immediate update
   */
  forceUpdate(): void {
    this.needsUpdate = true;
    this.render();
  }
  
  /**
   * Get map bounds in world coordinates
   */
  getMapBounds(): { x: number; y: number; width: number; height: number } {
    if (!this.dungeon) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    
    return {
      x: 0,
      y: 0,
      width: this.dungeon.width * TILE_SIZE,
      height: this.dungeon.height * TILE_SIZE
    };
  }
}

export type { MinimapConfig };
