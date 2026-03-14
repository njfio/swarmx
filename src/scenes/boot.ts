/**
 * Ninja Dungeon RL - Boot Scene
 * 
 * Handles initial loading and procedural asset generation.
 * Generates all pixel art sprites programmatically using Canvas API.
 */

import Phaser from 'phaser';
import { BootSceneData } from '@types/index';
import { generateSpriteSheet, SpriteConfig } from '@assets/sprites';

// Asset keys
const ASSET_KEYS = {
  PLAYER: 'player',
  ENEMIES: 'enemies',
  TILES: 'tiles',
  ITEMS: 'items',
  UI: 'ui'
} as const;

// Loading phases
const LOADING_PHASES = [
  { name: 'Generating player sprites...', progress: 10 },
  { name: 'Generating enemy sprites...', progress: 30 },
  { name: 'Generating tile sprites...', progress: 50 },
  { name: 'Generating item sprites...', progress: 70 },
  { name: 'Generating UI elements...', progress: 85 },
  { name: 'Initializing systems...', progress: 95 }
];

export class BootScene extends Phaser.Scene {
  private loadingText!: Phaser.GameObjects.Text;
  private progressBar!: Phaser.GameObjects.Graphics;
  private progressBox!: Phaser.GameObjects.Graphics;
  
  constructor() {
    super({ key: 'BootScene' });
  }
  
  /**
   * Preload - Generate all game assets procedurally
   */
  preload(): void {
    // Create loading UI
    this.createLoadingUI();
    
    // Generate assets phase by phase
    this.generateAssets();
  }
  
  /**
   * Create loading screen UI
   */
  private createLoadingUI(): void {
    const { width, height } = this.cameras.main;
    const barWidth = 400;
    const barHeight = 30;
    
    // Background box
    this.progressBox = this.add.graphics();
    this.progressBox.fillStyle(0x16213e, 1);
    this.progressBox.fillRect(
      (width - barWidth) / 2,
      height / 2 - barHeight / 2,
      barWidth,
      barHeight
    );
    
    // Progress bar
    this.progressBar = this.add.graphics();
    
    // Loading text
    this.loadingText = this.add.text(width / 2, height / 2 + 50, 'Loading...', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#e94560',
      align: 'center'
    }).setOrigin(0.5);
    
    // Title
    this.add.text(width / 2, height / 2 - 80, 'NINJA DUNGEON RL', {
      fontFamily: '"Courier New", monospace',
      fontSize: '32px',
      color: '#e94560',
      fontStyle: 'bold'
    }).setOrigin(0.5);
  }
  
  /**
   * Update progress bar
   */
  private updateProgress(progress: number, text: string): void {
    const { width, height } = this.cameras.main;
    const barWidth = 400;
    const barHeight = 30;
    
    this.progressBar.clear();
    this.progressBar.fillStyle(0xe94560, 1);
    this.progressBar.fillRect(
      (width - barWidth) / 2 + 5,
      height / 2 - barHeight / 2 + 5,
      (barWidth - 10) * (progress / 100),
      barHeight - 10
    );
    
    this.loadingText.setText(text);
  }
  
  /**
   * Generate all game assets
   */
  private generateAssets(): void {
    // Generate player sprite sheet
    this.updateProgress(LOADING_PHASES[0].progress, LOADING_PHASES[0].name);
    this.generatePlayerSprites();
    
    // Generate enemy sprite sheets
    this.updateProgress(LOADING_PHASES[1].progress, LOADING_PHASES[1].name);
    this.generateEnemySprites();
    
    // Generate tileset
    this.updateProgress(LOADING_PHASES[2].progress, LOADING_PHASES[2].name);
    this.generateTileSprites();
    
    // Generate item sprites
    this.updateProgress(LOADING_PHASES[3].progress, LOADING_PHASES[3].name);
    this.generateItemSprites();
    
    // Generate UI elements
    this.updateProgress(LOADING_PHASES[4].progress, LOADING_PHASES[4].name);
    this.generateUISprites();
    
    // Final setup
    this.updateProgress(LOADING_PHASES[5].progress, LOADING_PHASES[5].name);
  }
  
  /**
   * Generate player character sprites
   */
  private generatePlayerSprites(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const frameWidth = 16;
    const frameHeight = 24;
    const frames = 10; // Idle(2) + Run(4) + Jump(1) + Fall(1) + Attack(2)
    
    canvas.width = frameWidth * frames;
    canvas.height = frameHeight;
    
    // Draw ninja character
    const drawNinja = (offsetX: number, frame: number): void => {
      ctx.save();
      ctx.translate(offsetX, 0);
      
      // Body (dark blue/black)
      ctx.fillStyle = '#1a1a2e';
      ctx.fillRect(4, 6, 8, 12);
      
      // Head
      ctx.fillStyle = '#2a2a4e';
      ctx.fillRect(4, 0, 8, 6);
      
      // Mask (red accent)
      ctx.fillStyle = '#e94560';
      ctx.fillRect(5, 2, 6, 2);
      
      // Eyes
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(5, 2, 1, 1);
      ctx.fillRect(10, 2, 1, 1);
      
      // Legs
      ctx.fillStyle = '#1a1a2e';
      const legOffset = frame % 2 === 0 ? 0 : 2;
      ctx.fillRect(4 + legOffset, 18, 3, 6);
      ctx.fillRect(9 - legOffset, 18, 3, 6);
      
      // Belt
      ctx.fillStyle = '#e94560';
      ctx.fillRect(4, 16, 8, 2);
      
      ctx.restore();
    };
    
    // Generate frames
    for (let i = 0; i < frames; i++) {
      drawNinja(i * frameWidth, i);
    }
    
    // Create texture
    this.textures.addCanvas(ASSET_KEYS.PLAYER, canvas);
  }
  
  /**
   * Generate enemy sprites
   */
  private generateEnemySprites(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    
    canvas.width = 16 * 8; // 3 enemy types * frames
    canvas.height = 16 * 3; // 3 rows
    
    // Soldier (red)
    this.drawEnemy(ctx, 0, 0, '#8b0000', '#660000');
    
    // Archer (green)
    this.drawEnemy(ctx, 16 * 4, 0, '#006400', '#004400');
    
    // Boss (purple)
    this.drawEnemy(ctx, 0, 16, '#4b0082', '#2e0050');
    
    this.textures.addCanvas(ASSET_KEYS.ENEMIES, canvas);
  }
  
  /**
   * Draw a simple enemy sprite
   */
  private drawEnemy(ctx: CanvasRenderingContext2D, x: number, y: number, bodyColor: string, accentColor: string): void {
    // Body
    ctx.fillStyle = bodyColor;
    ctx.fillRect(x + 4, y + 4, 8, 8);
    
    // Head
    ctx.fillStyle = accentColor;
    ctx.fillRect(x + 4, y, 8, 4);
    
    // Eyes
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(x + 5, y + 1, 2, 1);
    ctx.fillRect(x + 9, y + 1, 2, 1);
  }
  
  /**
   * Generate tile sprites
   */
  private generateTileSprites(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const tileSize = 16;
    const tileCount = 10;
    
    canvas.width = tileSize * tileCount;
    canvas.height = tileSize;
    
    // Void (black)
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, tileSize, tileSize);
    
    // Floor (gray stone)
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(tileSize, 0, tileSize, tileSize);
    ctx.fillStyle = '#3a3a3a';
    ctx.fillRect(tileSize + 2, tileSize - 4, 4, 2);
    ctx.fillRect(tileSize + 10, 4, 4, 2);
    
    // Wall top
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(tileSize * 2, 0, tileSize, tileSize);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(tileSize * 2, tileSize - 4, tileSize, 4);
    
    // Wall mid
    ctx.fillStyle = '#333333';
    ctx.fillRect(tileSize * 3, 0, tileSize, tileSize);
    
    // Wall bottom
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(tileSize * 4, 0, tileSize, tileSize);
    ctx.fillStyle = '#444444';
    ctx.fillRect(tileSize * 4, 0, tileSize, 4);
    
    // Spikes
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(tileSize * 5, 0, tileSize, tileSize);
    ctx.fillStyle = '#c0c0c0';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(tileSize * 5 + i * 4, tileSize);
      ctx.lineTo(tileSize * 5 + i * 4 + 2, 4);
      ctx.lineTo(tileSize * 5 + i * 4 + 4, tileSize);
      ctx.fill();
    }
    
    // Ladder
    ctx.fillStyle = '#8b4513';
    ctx.fillRect(tileSize * 6 + 2, 0, 2, tileSize);
    ctx.fillRect(tileSize * 6 + 12, 0, 2, tileSize);
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(tileSize * 6 + 2, i * 4 + 2, 12, 2);
    }
    
    // Exit (glowing green)
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(tileSize * 7, 0, tileSize, tileSize);
    ctx.fillStyle = '#00aa00';
    ctx.fillRect(tileSize * 7 + 4, 4, 8, 8);
    
    // Locked door
    ctx.fillStyle = '#8b4513';
    ctx.fillRect(tileSize * 8, 0, tileSize, tileSize);
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(tileSize * 8 + 6, 6, 4, 4);
    
    // Open door
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(tileSize * 9, 0, tileSize, tileSize);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(tileSize * 9 + 2, 2, 12, 12);
    
    this.textures.addCanvas(ASSET_KEYS.TILES, canvas);
  }
  
  /**
   * Generate item sprites
   */
  private generateItemSprites(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    
    canvas.width = 16 * 5;
    canvas.height = 16;
    
    // Health potion (red)
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(2, 4, 12, 10);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(6, 2, 4, 2);
    
    // Power up (yellow)
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(18, 2, 12, 12);
    ctx.fillStyle = '#ff8c00';
    ctx.fillRect(22, 6, 4, 4);
    
    // Key (gold)
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(36, 4, 4, 8);
    ctx.fillRect(38, 4, 6, 4);
    ctx.fillRect(42, 4, 2, 2);
    
    // Speed boost (blue)
    ctx.fillStyle = '#00bfff';
    ctx.fillRect(52, 6, 8, 6);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(54, 8);
    ctx.lineTo(58, 12);
    ctx.lineTo(56, 12);
    ctx.lineTo(58, 8);
    ctx.fill();
    
    // Extra life (heart)
    ctx.fillStyle = '#ff1493';
    ctx.fillRect(68, 4, 4, 4);
    ctx.fillRect(76, 4, 4, 4);
    ctx.fillRect(68, 6, 12, 4);
    ctx.fillRect(70, 10, 8, 2);
    ctx.fillRect(72, 12, 4, 2);
    
    this.textures.addCanvas(ASSET_KEYS.ITEMS, canvas);
  }
  
  /**
   * Generate UI element sprites
   */
  private generateUISprites(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    
    canvas.width = 200;
    canvas.height = 50;
    
    // Health bar background
    ctx.fillStyle = '#16213e';
    ctx.fillRect(0, 0, 100, 10);
    
    // Health bar fill
    ctx.fillStyle = '#e94560';
    ctx.fillRect(2, 2, 96, 6);
    
    // Border
    ctx.strokeStyle = '#0f3460';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 100, 10);
    
    this.textures.addCanvas(ASSET_KEYS.UI, canvas);
  }
  
  /**
   * Create - Set up animations and transition to menu
   */
  create(): void {
    // Create animations from generated sprites
    this.createAnimations();
    
    // Short delay for visual effect
    this.time.delayedCall(500, () => {
      // Transition to menu scene
      this.scene.start('MenuScene');
    });
  }
  
  /**
   * Create sprite animations
   */
  private createAnimations(): void {
    // Player idle animation
    this.anims.create({
      key: 'player_idle',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 0, end: 1 }),
      frameRate: 4,
      repeat: -1
    });
    
    // Player run animation
    this.anims.create({
      key: 'player_run',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 2, end: 5 }),
      frameRate: 12,
      repeat: -1
    });
    
    // Player jump animation
    this.anims.create({
      key: 'player_jump',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 6, end: 6 }),
      frameRate: 1,
      repeat: 0
    });
    
    // Player fall animation
    this.anims.create({
      key: 'player_fall',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 7, end: 7 }),
      frameRate: 1,
      repeat: 0
    });
    
    // Player attack animations
    this.anims.create({
      key: 'player_attack_1',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 8, end: 8 }),
      frameRate: 1,
      repeat: 0
    });
    
    this.anims.create({
      key: 'player_attack_2',
      frames: this.anims.generateFrameNumbers(ASSET_KEYS.PLAYER, { start: 9, end: 9 }),
      frameRate: 1,
      repeat: 0
    });
  }
}
