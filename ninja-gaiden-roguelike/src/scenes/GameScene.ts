/**
 * GameScene - Main gameplay scene
 * 
 * This scene handles:
 * - Dungeon level generation and display
 * - Player and enemy spawning
 * - Physics and collision setup
 * - Game loop and updates
 * - Floor transitions
 * - UI overlay management
 * 
 * @module scenes/GameScene
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, COLORS, GAMEPLAY, GAME_STATES } from '../config/game.config';
import { DungeonGenerator, DungeonLayout, TileType, Room, EnemyType, ItemType } from '../systems/DungeonGenerator';
import { CombatSystem } from '../systems/CombatSystem';
import { FogOfWar } from '../systems/FogOfWar';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';

// ============ Types ============

interface FloorData {
  level: number;
  layout: DungeonLayout;
  playerSpawn: { x: number; y: number };
}

// ============ Main Class ============

export class GameScene extends Phaser.Scene {
  // Core systems
  private dungeonGenerator!: DungeonGenerator;
  private combatSystem!: CombatSystem;
  private fogOfWar!: FogOfWar;
  
  // Game objects
  private player!: Player;
  private enemies: Enemy[] = [];
  private items: Phaser.Physics.Arcade.Group | null = null;
  private projectiles: Phaser.Physics.Arcade.Group | null = null;
  
  // Tilemap
  private map!: Phaser.Tilemaps.Tilemap;
  private tileset!: Phaser.Tilemaps.Tileset;
  private groundLayer!: Phaser.Tilemaps.TilemapLayer;
  private wallLayer!: Phaser.Tilemaps.TilemapLayer;
  
  // Current state
  private currentFloor: number = 1;
  private currentLayout: DungeonLayout | null = null;
  private score: number = 0;
  private isPaused: boolean = false;
  private isGameOver: boolean = false;
  
  // Camera
  private cameraTarget!: Phaser.GameObjects.GameObject;
  
  // Groups for collision
  private groundTiles!: Phaser.Physics.Arcade.StaticGroup;
  private wallTiles!: Phaser.Physics.Arcade.StaticGroup;
  
  // UI references (managed by UIScene)
  private uiScene: Phaser.Scene | null = null;
  
  constructor() {
    super({ key: GAME_STATES.GAME });
  }
  
  /**
   * Preload additional assets if needed
   */
  preload(): void {
    // Assets are generated in BootScene, but we could load
    // additional assets here if needed
  }
  
  /**
   * Initialize scene with data
   */
  init(data: any): void {
    this.currentFloor = data.floor || 1;
    this.score = data.score || 0;
    this.isGameOver = false;
    this.isPaused = false;
    
    // Clear existing objects
    this.enemies = [];
  }
  
  /**
   * Create scene - setup game world
   */
  create(): void {
    console.log('[GameScene] Creating game scene...');
    
    // Initialize systems
    this.initializeSystems();
    
    // Generate dungeon
    this.generateDungeon();
    
    // Create player
    this.createPlayer();
    
    // Spawn enemies
    this.spawnEnemies();
    
    // Spawn items
    this.spawnItems();
    
    // Setup collisions
    this.setupCollisions();
    
    // Setup camera
    this.setupCamera();
    
    // Setup input
    this.setupInput();
    
    // Setup event listeners
    this.setupEventListeners();
    
    // Launch UI scene
    this.launchUIScene();
    
    // Emit floor start event
    EventBus.emit('dungeon:floorStart', {
      floor: this.currentFloor,
      layout: this.currentLayout,
      spawnPoint: this.player.getPosition(),
    });
    
    console.log(`[GameScene] Floor ${this.currentFloor} ready`);
  }
  
  /**
   * Initialize game systems
   */
  private initializeSystems(): void {
    // Combat system
    this.combatSystem = new CombatSystem(this);
    
    // Dungeon generator
    this.dungeonGenerator = new DungeonGenerator({
      floorLevel: this.currentFloor,
      seed: Date.now(),
    });
    
    // Fog of War system
    this.fogOfWar = new FogOfWar(this, {
      viewRadius: DEFAULT_CONFIG.dungeon.viewRadius || 8,
      useLineOfSight: true,
      unexploredAlpha: 1.0,
      exploredAlpha: 0.5,
      fogColor: 0x000000,
    }, DEFAULT_CONFIG.dungeon.tileSize);
  }
  
  /**
   * Generate dungeon layout
   */
  private generateDungeon(): void {
    // Generate layout
    this.currentLayout = this.dungeonGenerator.generate();
    
    // Create tilemap from layout
    this.createTilemap();
    
    // Mark start room as visited
    if (this.currentLayout.startRoom) {
      this.currentLayout.startRoom.visited = true;
    }
    
    // Initialize fog of war with the new layout
    this.fogOfWar.initialize(this.currentLayout);
    
    // Emit dungeon generated event for minimap and other systems
    EventBus.emit('dungeon:generated', {
      layout: this.currentLayout,
      floor: this.currentFloor,
      rooms: this.currentLayout.rooms,
      spawnPoint: this.currentLayout.spawnPoint,
    });
  }
  
  /**
   * Create tilemap from dungeon layout
   */
  private createTilemap(): void {
    if (!this.currentLayout) return;
    
    const { tiles, width, height } = this.currentLayout;
    const tileSize = DEFAULT_CONFIG.dungeon.tileSize;
    
    // Create empty tilemap
    this.map = this.make.tilemap({
      tileWidth: tileSize,
      tileHeight: tileSize,
      width: width,
      height: height,
    });
    
    // Add tileset (generated in BootScene)
    this.tileset = this.map.addTilesetImage('dungeon_tiles', 'dungeon_tiles', tileSize, tileSize, 0, 0);
    
    // Create layers
    this.groundLayer = this.map.createBlankLayer('ground', this.tileset)!;
    this.wallLayer = this.map.createBlankLayer('walls', this.tileset)!;
    
    // Populate tiles
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tileType = tiles[y][x];
        
        switch (tileType) {
          case TileType.FLOOR:
          case TileType.CORRIDOR:
            this.groundLayer.putTileAt(1, x, y); // Floor tile
            break;
          case TileType.WALL:
            this.wallLayer.putTileAt(2, x, y); // Wall tile
            break;
          case TileType.STAIRS_DOWN:
            this.groundLayer.putTileAt(4, x, y); // Stairs down
            break;
          case TileType.STAIRS_UP:
            this.groundLayer.putTileAt(5, x, y); // Stairs up
            break;
          case TileType.CHEST:
            this.groundLayer.putTileAt(7, x, y); // Chest
            break;
          case TileType.DOOR:
            this.groundLayer.putTileAt(3, x, y); // Door
            break;
        }
      }
    }
    
    // Set collision on walls
    this.wallLayer.setCollisionByProperty({ collides: true });
    
    // Convert walls to physics bodies for collision
    this.wallTiles = this.physics.add.staticGroup();
    
    // Add collision for all wall tiles
    this.wallLayer.forEachTile((tile) => {
      if (tile.index === 2) { // Wall tile
        const worldX = tile.pixelX + tileSize / 2;
        const worldY = tile.pixelY + tileSize / 2;
        const wallTile = this.wallTiles.create(worldX, worldY, 'wall_tile');
        wallTile.setSize(tileSize, tileSize);
        wallTile.setVisible(false); // Invisible, wall layer handles visuals
      }
    });
  }
  
  /**
   * Create player at spawn point
   */
  private createPlayer(): void {
    if (!this.currentLayout) return;
    
    const { spawnPoint } = this.currentLayout;
    const tileSize = DEFAULT_CONFIG.dungeon.tileSize;
    
    // Convert tile coordinates to world coordinates
    const worldX = spawnPoint.x * tileSize + tileSize / 2;
    const worldY = spawnPoint.y * tileSize + tileSize / 2;
    
    this.player = new Player(this, worldX, worldY, this.combatSystem);
  }
  
  /**
   * Spawn enemies in rooms
   */
  private spawnEnemies(): void {
    if (!this.currentLayout) return;
    
    const tileSize = DEFAULT_CONFIG.dungeon.tileSize;
    
    for (const room of this.currentLayout.rooms) {
      for (const enemySpawn of room.enemies) {
        if (enemySpawn.spawned) continue;
        
        const worldX = enemySpawn.position.x * tileSize + tileSize / 2;
        const worldY = enemySpawn.position.y * tileSize + tileSize / 2;
        
        // Get enemy config based on type
        const config = this.getEnemyConfig(enemySpawn.type);
        
        const enemy = new Enemy(this, worldX, worldY, config, this.combatSystem);
        enemy.setTarget(this.player);
        
        // Assign unique ID for tracking
        (enemy as any).id = `enemy_${this.enemies.length}`;
        
        this.enemies.push(enemy);
        enemySpawn.spawned = true;
        
        // Emit enemy spawn event for minimap
        EventBus.emit('enemy:spawn', {
          id: (enemy as any).id,
          type: enemySpawn.type,
          position: enemySpawn.position,
        });
      }
    }
  }
  
  /**
   * Get enemy configuration by type
   */
  private getEnemyConfig(type: EnemyType): any {
    const baseConfig = {
      type,
      patrolDistance: 100,
      attackCooldown: 1500,
    };
    
    switch (type) {
      case EnemyType.GRUNT:
        return {
          ...baseConfig,
          ...DEFAULT_CONFIG.enemies.grunt,
          attackRange: DEFAULT_CONFIG.enemies.attackRange,
          detectionRange: DEFAULT_CONFIG.enemies.detectionRange,
        };
      case EnemyType.RANGED:
        return {
          ...baseConfig,
          ...DEFAULT_CONFIG.enemies.ranged,
          attackRange: DEFAULT_CONFIG.enemies.attackRange * 1.5,
          detectionRange: DEFAULT_CONFIG.enemies.detectionRange * 1.2,
        };
      case EnemyType.FLYING:
        return {
          ...baseConfig,
          ...DEFAULT_CONFIG.enemies.flying,
          attackRange: DEFAULT_CONFIG.enemies.attackRange,
          detectionRange: DEFAULT_CONFIG.enemies.detectionRange,
        };
      case EnemyType.BOSS:
        return {
          ...baseConfig,
          ...DEFAULT_CONFIG.enemies.boss,
          attackRange: DEFAULT_CONFIG.enemies.attackRange * 2,
          detectionRange: DEFAULT_CONFIG.enemies.detectionRange * 1.5,
          attackCooldown: 2000,
          patrolDistance: 200,
        };
      default:
        return {
          ...baseConfig,
          ...DEFAULT_CONFIG.enemies.grunt,
          attackRange: DEFAULT_CONFIG.enemies.attackRange,
          detectionRange: DEFAULT_CONFIG.enemies.detectionRange,
        };
    }
  }
  
  /**
   * Spawn items in rooms
   */
  private spawnItems(): void {
    if (!this.currentLayout) return;
    
    // Items would be created here
    // For now, we'll handle item pickup through events
  }
  
  /**
   * Setup collision detection
   */
  private setupCollisions(): void {
    // Player vs walls
    this.physics.add.collider(this.player, this.wallTiles);
    
    // Enemies vs walls
    for (const enemy of this.enemies) {
      this.physics.add.collider(enemy, this.wallTiles);
    }
    
    // Player vs enemies (for combat)
    this.physics.add.overlap(
      this.player,
      this.enemies,
      this.handlePlayerEnemyCollision,
      undefined,
      this
    );
    
    // Player vs stairs
    this.physics.add.overlap(
      this.player,
      this.groundLayer,
      this.handlePlayerTileOverlap,
      undefined,
      this
    );
  }
  
  /**
   * Handle player-enemy collision
   */
  private handlePlayerEnemyCollision(
    player: Phaser.GameObjects.GameObject,
    enemy: Phaser.GameObjects.GameObject
  ): void {
    // Combat is handled by CombatSystem
    // This is just for collision response
  }
  
  /**
   * Handle player-tile overlap (stairs, etc.)
   */
  private handlePlayerTileOverlap(
    player: Phaser.GameObjects.GameObject,
    tile: Phaser.GameObjects.GameObject
  ): void {
    // Check if player is on stairs
    const playerPos = this.player.getPosition();
    const tileX = Math.floor(playerPos.x / DEFAULT_CONFIG.dungeon.tileSize);
    const tileY = Math.floor(playerPos.y / DEFAULT_CONFIG.dungeon.tileSize);
    
    if (this.currentLayout) {
      const tileType = this.currentLayout.tiles[tileY]?.[tileX];
      
      if (tileType === TileType.STAIRS_DOWN) {
        // Transition to next floor
        this.transitionToNextFloor();
      }
    }
  }
  
  /**
   * Setup camera
   */
  private setupCamera(): void {
    // Follow player
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    this.cameras.main.setZoom(1.5);
    
    // Set bounds
    if (this.currentLayout) {
      const worldWidth = this.currentLayout.width * DEFAULT_CONFIG.dungeon.tileSize;
      const worldHeight = this.currentLayout.height * DEFAULT_CONFIG.dungeon.tileSize;
      this.cameras.main.setBounds(0, 0, worldWidth, worldHeight);
      this.physics.world.setBounds(0, 0, worldWidth, worldHeight);
    }
  }
  
  /**
   * Setup input handling
   */
  private setupInput(): void {
    // Pause key
    this.input.keyboard!.on('keydown-ESC', () => {
      this.togglePause();
    });
    
    this.input.keyboard!.on('keydown-P', () => {
      this.togglePause();
    });
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    // Player death
    EventBus.on('player:death', () => {
      this.handlePlayerDeath();
    });
    
    // Enemy death
    EventBus.on('enemy:death', (data) => {
      this.handleEnemyDeath(data);
    });
    
    // Stats update for UI
    EventBus.on('player:statsUpdate', (stats) => {
      // Forward to UI scene
      EventBus.emit('ui:playerStats', stats);
    });
  }
  
  /**
   * Launch UI scene overlay
   */
  private launchUIScene(): void {
    this.scene.launch('UIScene', {
      floor: this.currentFloor,
      playerStats: this.player.getStats(),
    });
    this.uiScene = this.scene.get('UIScene');
  }
  
  /**
   * Main update loop
   */
  update(time: number, delta: number): void {
    if (this.isPaused || this.isGameOver) return;
    
    // Update player
    this.player.update(time, delta);
    
    // Update fog of war with player position
    const playerPos = this.player.getPosition();
    this.fogOfWar.updatePlayerPosition(playerPos.x, playerPos.y);
    
    // Emit player move event for minimap
    EventBus.emit('player:move', {
      position: playerPos,
      facing: this.player.getState().facing,
    });
    
    // Update enemies
    for (const enemy of this.enemies) {
      if (enemy.isAlive()) {
        enemy.update(time, delta);
        
        // Emit enemy move event for minimap
        EventBus.emit('enemy:move', {
          id: (enemy as any).id || `enemy_${this.enemies.indexOf(enemy)}`,
          position: { x: enemy.x, y: enemy.y },
        });
      }
    }
    
    // Update combat system
    this.combatSystem.update(time, delta);
    
    // Clean up dead enemies
    this.cleanupDeadEnemies();
    
    // Check room discovery
    this.checkRoomDiscovery();
  }
  
  /**
   * Clean up dead enemies
   */
  private cleanupDeadEnemies(): void {
    this.enemies = this.enemies.filter(enemy => enemy.isAlive());
  }
  
  /**
   * Check if player has discovered new rooms
   */
  private checkRoomDiscovery(): void {
    if (!this.currentLayout) return;
    
    const playerPos = this.player.getPosition();
    const tileX = Math.floor(playerPos.x / DEFAULT_CONFIG.dungeon.tileSize);
    const tileY = Math.floor(playerPos.y / DEFAULT_CONFIG.dungeon.tileSize);
    
    const room = this.dungeonGenerator.findRoomAt(tileX, tileY);
    
    if (room && !room.visited) {
      room.visited = true;
      
      EventBus.emit('dungeon:roomEnter', {
        roomId: room.id,
        roomType: room.type,
      });
    }
  }
  
  /**
   * Transition to next floor
   */
  private transitionToNextFloor(): void {
    this.currentFloor++;
    
    // Emit floor complete event
    EventBus.emit('dungeon:floorComplete', {
      floor: this.currentFloor - 1,
      score: this.score,
    });
    
    // Transition scene
    this.cameras.main.fade(500, 0, 0, 0, false, (camera: any, progress: number) => {
      if (progress === 1) {
        this.scene.restart({
          floor: this.currentFloor,
          score: this.score,
        });
      }
    });
  }
  
  /**
   * Handle player death
   */
  private handlePlayerDeath(): void {
    this.isGameOver = true;
    
    // Fade to game over
    this.cameras.main.fade(1000, 0, 0, 0, false, (camera: any, progress: number) => {
      if (progress === 1) {
        this.scene.start('GameOverScene', {
          score: this.score,
          floor: this.currentFloor,
          stats: this.player.getStats(),
        });
      }
    });
  }
  
  /**
   * Handle enemy death
   */
  private handleEnemyDeath(data: any): void {
    this.score += data.scoreValue || 100;
    
    // Give player experience
    this.player.gainExperience(data.scoreValue || 10);
    
    // Update UI
    EventBus.emit('ui:scoreUpdate', { score: this.score });
  }
  
  /**
   * Toggle pause state
   */
  private togglePause(): void {
    this.isPaused = !this.isPaused;
    
    if (this.isPaused) {
      this.scene.pause();
      EventBus.emit('game:pause');
    } else {
      this.scene.resume();
      EventBus.emit('game:resume');
    }
  }
  
  /**
   * Get current game state for AI
   */
  public getGameState(): any {
    return {
      floor: this.currentFloor,
      score: this.score,
      playerPosition: this.player.getPosition(),
      playerStats: this.player.getStats(),
      playerState: this.player.getState(),
      enemies: this.enemies.map(e => ({
        type: 'grunt', // Get actual type
        position: { x: e.x, y: e.y },
        health: e.getHealthPercent(),
        state: e.getState(),
      })),
      layout: this.currentLayout ? {
        width: this.currentLayout.width,
        height: this.currentLayout.height,
        rooms: this.currentLayout.rooms.length,
      } : null,
    };
  }
  
  /**
   * Cleanup when scene shuts down
   */
  shutdown(): void {
    // Clean up systems
    this.combatSystem.clear();
    
    // Clean up fog of war
    if (this.fogOfWar) {
      this.fogOfWar.destroy();
    }
    
    // Clean up enemies
    for (const enemy of this.enemies) {
      enemy.destroy();
    }
    this.enemies = [];
    
    // Remove event listeners
    EventBus.removeAllListeners('player:death');
    EventBus.removeAllListeners('enemy:death');
    EventBus.removeAllListeners('player:statsUpdate');
  }
}
