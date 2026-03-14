/**
 * Game Scene - Core gameplay
 */

import Phaser from 'phaser';
import { GameSession, DungeonState, PlayerState, InputState } from '../types/index';

export class GameScene extends Phaser.Scene {
  private gameSession: GameSession | null = null;
  private player!: Phaser.GameObjects.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: { [key: string]: Phaser.Input.Keyboard.Key };
  private miniMap!: Phaser.GameObjects.Graphics;

  constructor() {
    super({ key: 'GameScene' });
  }

  create(data: { config?: any }): void {
    console.log('[GameScene] Creating game scene...', data);
    
    // Setup input
    this.setupInput();
    
    // Initialize game session with placeholder data
    this.initGameSession(data?.config);
    
    // Render dungeon
    this.renderDungeon();
    
    // Create player
    this.createPlayer();
    
    // Setup camera
    this.setupCamera();
    
    // Setup mini-map
    this.setupMiniMap();
    
    // Launch UI scene
    this.scene.launch('UIScene');
    
    // Setup pause handling
    this.input.keyboard?.on('keydown-ESC', () => {
      this.togglePause();
    });
  }

  private setupInput(): void {
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = {
      up: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      down: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      left: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      right: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      jump: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      attack: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.J),
      special: this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.K)
    };
  }

  private initGameSession(config?: any): void {
    // Create a basic dungeon state
    const dungeon: DungeonState = {
      seed: Date.now(),
      width: 60,
      height: 60,
      theme: config?.theme || 'CAVE',
      tiles: new Uint8Array(60 * 60).fill(1), // All floors for now
      explored: new Uint8Array(60 * 60),
      collisionMap: new Uint8Array(60 * 60),
      rooms: [],
      corridors: [],
      entryPosition: { x: 5, y: 5 },
      exitPosition: { x: 55, y: 55 },
      spawnPoints: [],
      lootPoints: []
    };
    
    // Create basic room layout
    for (let x = 0; x < dungeon.width; x++) {
      for (let y = 0; y < dungeon.height; y++) {
        const idx = y * dungeon.width + x;
        // Border walls
        if (x === 0 || x === dungeon.width - 1 || y === 0 || y === dungeon.height - 1) {
          dungeon.tiles[idx] = 2; // WALL_TOP
          dungeon.collisionMap[idx] = 1;
        }
      }
    }
    
    // Create player state
    const player: PlayerState = {
      id: 'player',
      x: dungeon.entryPosition.x * 16,
      y: dungeon.entryPosition.y * 16,
      tileX: dungeon.entryPosition.x,
      tileY: dungeon.entryPosition.y,
      health: 100,
      maxHealth: 100,
      attackPower: 25,
      velocityX: 0,
      velocityY: 0,
      facing: 1,
      state: 'IDLE' as any,
      comboCount: 0,
      comboTimer: 0,
      invincibleTimer: 0,
      inventory: [],
      keys: 0
    };
    
    this.gameSession = {
      id: crypto.randomUUID ? crypto.randomUUID() : `session-${Date.now()}`,
      seed: dungeon.seed,
      currentLevel: 1,
      player,
      dungeon,
      enemies: new Map(),
      items: new Map(),
      aiAgent: null,
      difficulty: config?.difficulty || 'NORMAL',
      timestamp: Date.now(),
      paused: false,
      gameOver: false
    };
  }

  private renderDungeon(): void {
    if (!this.gameSession) return;
    
    const { dungeon } = this.gameSession;
    const tileSize = 16;
    
    // Create tile graphics
    for (let x = 0; x < dungeon.width; x++) {
      for (let y = 0; y < dungeon.height; y++) {
        const tileIdx = y * dungeon.width + x;
        const tileType = dungeon.tiles[tileIdx];
        
        let textureKey = 'floor';
        if (tileType === 2 || tileType === 3) {
          textureKey = 'wall';
        } else if (tileType === 7) {
          textureKey = 'exit';
        }
        
        const tile = this.add.image(x * tileSize + tileSize / 2, y * tileSize + tileSize / 2, textureKey);
        tile.setOrigin(0.5);
        
        // Add exit marker
        if (x === dungeon.exitPosition.x && y === dungeon.exitPosition.y) {
          tile.setTint(0x2ecc71);
        }
      }
    }
  }

  private createPlayer(): void {
    if (!this.gameSession) return;
    
    const { player } = this.gameSession;
    
    this.player = this.add.sprite(player.x, player.y, 'player');
    this.player.setOrigin(0.5);
    this.player.setScale(1);
  }

  private setupCamera(): void {
    if (!this.player) return;
    
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1);
    this.cameras.main.setBounds(
      0, 
      0, 
      this.gameSession!.dungeon.width * 16, 
      this.gameSession!.dungeon.height * 16
    );
    this.cameras.main.setZoom(2);
  }

  private setupMiniMap(): void {
    const miniMapSize = 120;
    const padding = 10;
    
    this.miniMap = this.add.graphics();
    this.miniMap.setScrollFactor(0);
    this.miniMap.setDepth(1000);
    
    // Position in top-right corner
    this.miniMap.setPosition(
      this.cameras.main.width - miniMapSize - padding,
      padding
    );
  }

  update(_time: number, delta: number): void {
    if (!this.gameSession || this.gameSession.paused) return;
    
    // Handle input
    const input = this.getInput();
    
    // Update player
    this.updatePlayer(input, delta);
    
    // Update enemies
    this.updateEnemies(delta);
    
    // Check collisions
    this.checkCollisions();
    
    // Update mini-map
    this.updateMiniMap();
    
    // Check level complete
    this.checkLevelComplete();
  }

  private getInput(): InputState {
    return {
      left: (this.cursors.left?.isDown || this.wasd.left?.isDown) ?? false,
      right: (this.cursors.right?.isDown || this.wasd.right?.isDown) ?? false,
      jump: (this.cursors.up?.isDown || this.wasd.up?.isDown || this.wasd.jump?.isDown) ?? false,
      attack: this.wasd.attack?.isDown ?? false,
      special: this.wasd.special?.isDown ?? false,
      useItem: false, // TODO: Add item key
      pause: false
    };
  }

  private updatePlayer(input: InputState, delta: number): void {
    if (!this.gameSession) return;
    
    const { player } = this.gameSession;
    const speed = 150;
    const deltaSec = delta / 1000;
    
    // Horizontal movement
    if (input.left) {
      player.velocityX = -speed;
      player.facing = -1;
      player.state = 'RUN' as any;
    } else if (input.right) {
      player.velocityX = speed;
      player.facing = 1;
      player.state = 'RUN' as any;
    } else {
      player.velocityX = 0;
      if (player.velocityY === 0) {
        player.state = 'IDLE' as any;
      }
    }
    
    // Apply gravity
    player.velocityY += 800 * deltaSec;
    if (player.velocityY > 400) player.velocityY = 400;
    
    // Update position
    player.x += player.velocityX * deltaSec;
    player.y += player.velocityY * deltaSec;
    
    // Update tile position
    player.tileX = Math.floor(player.x / 16);
    player.tileY = Math.floor(player.y / 16);
    
    // Update sprite
    this.player.setPosition(player.x, player.y);
    this.player.setFlipX(player.facing < 0);
  }

  private updateEnemies(_delta: number): void {
    // TODO: Implement enemy AI updates
  }

  private checkCollisions(): void {
    if (!this.gameSession) return;
    
    const { player, dungeon } = this.gameSession;
    const tileSize = 16;
    
    // Simple bounds checking
    const tileX = Math.floor(player.x / tileSize);
    const tileY = Math.floor(player.y / tileSize);
    const tileIdx = tileY * dungeon.width + tileX;
    
    if (tileIdx >= 0 && tileIdx < dungeon.collisionMap.length) {
      if (dungeon.collisionMap[tileIdx] === 1) {
        // Collision with wall - push player back
        player.x -= player.velocityX * 0.016;
        player.velocityX = 0;
      }
    }
    
    // Floor collision (simple)
    if (player.y > (dungeon.height - 2) * tileSize) {
      player.y = (dungeon.height - 2) * tileSize;
      player.velocityY = 0;
    }
    
    // Update sprite position
    this.player.setPosition(player.x, player.y);
  }

  private updateMiniMap(): void {
    if (!this.gameSession || !this.miniMap) return;
    
    const { dungeon, player } = this.gameSession;
    const miniMapSize = 120;
    const scale = miniMapSize / Math.max(dungeon.width, dungeon.height);
    
    this.miniMap.clear();
    
    // Background
    this.miniMap.fillStyle(0x000000, 0.7);
    this.miniMap.fillRect(0, 0, miniMapSize, miniMapSize);
    
    // Draw dungeon outline
    this.miniMap.fillStyle(0x444444, 1);
    this.miniMap.fillRect(0, 0, dungeon.width * scale, dungeon.height * scale);
    
    // Draw player position
    this.miniMap.fillStyle(0x3498db, 1);
    const playerMiniX = (player.x / 16) * scale;
    const playerMiniY = (player.y / 16) * scale;
    this.miniMap.fillRect(playerMiniX - 2, playerMiniY - 2, 4, 4);
    
    // Draw exit
    this.miniMap.fillStyle(0x2ecc71, 1);
    const exitMiniX = dungeon.exitPosition.x * scale;
    const exitMiniY = dungeon.exitPosition.y * scale;
    this.miniMap.fillRect(exitMiniX - 2, exitMiniY - 2, 4, 4);
  }

  private checkLevelComplete(): void {
    if (!this.gameSession) return;
    
    const { player, dungeon } = this.gameSession;
    
    // Check if player reached exit
    if (player.tileX === dungeon.exitPosition.x && player.tileY === dungeon.exitPosition.y) {
      console.log('[GameScene] Level complete!');
      this.advanceLevel();
    }
  }

  private advanceLevel(): void {
    if (!this.gameSession) return;
    
    this.gameSession.currentLevel++;
    
    // Generate new dungeon (simplified - just reset player position)
    this.gameSession.player.x = this.gameSession.dungeon.entryPosition.x * 16;
    this.gameSession.player.y = this.gameSession.dungeon.entryPosition.y * 16;
    
    // Re-position player sprite
    this.player.setPosition(this.gameSession.player.x, this.gameSession.player.y);
  }

  private togglePause(): void {
    if (!this.gameSession) return;
    
    this.gameSession.paused = !this.gameSession.paused;
    
    if (this.gameSession.paused) {
      console.log('[GameScene] Game paused');
    } else {
      console.log('[GameScene] Game resumed');
    }
  }
}
