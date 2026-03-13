/**
 * BootScene - First scene that runs when the game starts
 * 
 * This scene is responsible for:
 * 1. Generating all game assets procedurally (sprites, tiles, etc.)
 * 2. Initializing game systems
 * 3. Setting up the loading screen
 * 
 * By generating assets programmatically, we avoid needing external image files
 * while still achieving a polished pixel art aesthetic.
 */

import Phaser from 'phaser';
import { VISUAL } from '../config/game.config';
import { SpriteGenerator } from '../graphics/SpriteGenerator';
import { TilesetGenerator } from '../graphics/TilesetGenerator';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  /**
   * Preload lifecycle - called before create
   * We don't load external assets here; we generate them instead
   */
  preload(): void {
    // Update HTML loading bar if it exists
    const loadingBar = document.getElementById('loading-bar');
    if (loadingBar) {
      loadingBar.style.width = '10%';
    }
  }

  /**
   * Create lifecycle - main setup happens here
   * Generates all game assets procedurally
   */
  create(): void {
    // Generate all game assets
    this.generateAssets();
    
    // Proceed to preload scene after a brief delay for visual feedback
    this.time.delayedCall(500, () => {
      this.scene.start('PreloadScene');
    });
  }

  /**
   * Generate all game assets procedurally using Canvas API
   * 
   * This method creates all sprites, tiles, and UI elements
   * without requiring external image files. The assets are
   * stored in Phaser's texture cache for use by other scenes.
   */
  private generateAssets(): void {
    // Update HTML loading bar
    const loadingBar = document.getElementById('loading-bar');
    if (loadingBar) {
      loadingBar.style.width = '20%';
    }
    console.log('[Boot] Generating sprites...');
    
    // Initialize generators
    const spriteGen = new SpriteGenerator(this);
    const tilesetGen = new TilesetGenerator(this);
    
    // Generate player sprites (walk, jump, attack, death animations)
    spriteGen.generatePlayerSprites();
    if (loadingBar) loadingBar.style.width = '35%';
    console.log('[Boot] Creating player sprites...');
    
    // Generate enemy sprites
    spriteGen.generateEnemySprites();
    if (loadingBar) loadingBar.style.width = '50%';
    console.log('[Boot] Creating enemy sprites...');
    
    // Generate item sprites (health, power-ups, weapons)
    spriteGen.generateItemSprites();
    if (loadingBar) loadingBar.style.width = '60%';
    console.log('[Boot] Creating item sprites...');
    
    // Generate projectile sprites
    spriteGen.generateProjectileSprites();
    if (loadingBar) loadingBar.style.width = '70%';
    console.log('[Boot] Creating projectile sprites...');
    
    // Generate tilemap tiles
    tilesetGen.generateTiles();
    if (loadingBar) loadingBar.style.width = '80%';
    console.log('[Boot] Generating dungeon tiles...');
    
    // Generate UI elements
    this.generateUIAssets();
    if (loadingBar) loadingBar.style.width = '90%';
    console.log('[Boot] Creating UI elements...');
    
    // Generate particle textures
    this.generateParticleTextures();
    if (loadingBar) loadingBar.style.width = '100%';
    console.log('[Boot] Asset generation complete!');
    
    console.log('✅ All assets generated successfully');
  }

  /**
   * Generate UI element textures
   */
  private generateUIAssets(): void {
    const { COLORS } = VISUAL;
    
    // Health bar background
    this.createSolidTexture('health_bar_bg', 100, 10, COLORS.HEALTH_BAR_BG);
    
    // Health bar foreground (green)
    this.createSolidTexture('health_bar_fg', 100, 10, COLORS.HEALTH_BAR_FG);
    
    // Health bar low (red)
    this.createSolidTexture('health_bar_low', 100, 10, COLORS.HEALTH_BAR_LOW);
    
    // Button textures
    this.createSolidTexture('button_normal', 200, 40, 0x4a4a6a);
    this.createSolidTexture('button_hover', 200, 40, 0x6a6a8a);
    this.createSolidTexture('button_pressed', 200, 40, 0x3a3a5a);
    
    // Minimap cell
    this.createSolidTexture('minimap_cell', 4, 4, 0x333333);
    this.createSolidTexture('minimap_room', 4, 4, 0x666666);
    this.createSolidTexture('minimap_player', 4, 4, 0x4a90d9);
    this.createSolidTexture('minimap_exit', 4, 4, 0x2ecc71);
  }

  /**
   * Generate particle textures for effects
   */
  private generateParticleTextures(): void {
    // White square particle
    this.createSolidTexture('particle_white', 4, 4, 0xffffff);
    
    // Red particle (damage)
    this.createSolidTexture('particle_red', 4, 4, 0xff4444);
    
    // Green particle (heal)
    this.createSolidTexture('particle_green', 4, 4, 0x44ff44);
    
    // Yellow particle (power-up)
    this.createSolidTexture('particle_yellow', 4, 4, 0xffff44);
    
    // Blue particle (special)
    this.createSolidTexture('particle_blue', 4, 4, 0x4444ff);
    
    // Orange particle (fire/explosion)
    this.createSolidTexture('particle_orange', 4, 4, 0xff8844);
    
    // Spark particle (star shape approximation)
    this.createSparkTexture('particle_spark', 8, 8, 0xffffff);
  }

  /**
   * Helper method to create a solid color texture
   */
  private createSolidTexture(key: string, width: number, height: number, color: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    graphics.fillStyle(color, 1);
    graphics.fillRect(0, 0, width, height);
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Helper method to create a spark/star particle texture
   */
  private createSparkTexture(key: string, width: number, height: number, color: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    graphics.fillStyle(color, 1);
    
    // Draw a simple 4-point star
    const cx = width / 2;
    const cy = height / 2;
    graphics.beginPath();
    graphics.moveTo(cx, 0);
    graphics.lineTo(cx + 1, cy - 1);
    graphics.lineTo(width, cy);
    graphics.lineTo(cx + 1, cy + 1);
    graphics.lineTo(cx, height);
    graphics.lineTo(cx - 1, cy + 1);
    graphics.lineTo(0, cy);
    graphics.lineTo(cx - 1, cy - 1);
    graphics.closePath();
    graphics.fillPath();
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }
}

