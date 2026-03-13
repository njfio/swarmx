/**
 * BootScene - First scene that runs when the game starts
 * 
 * This scene is responsible for:
 * 1. Initializing core game systems (EventBus, ServiceLocator)
 * 2. Generating all game assets procedurally (sprites, tiles, UI elements)
 * 3. Setting up global game state and configuration
 * 4. Creating visual loading feedback
 * 
 * By generating assets programmatically, we avoid needing external image files
 * while still achieving a polished pixel art aesthetic.
 * 
 * @module scenes/BootScene
 */

import Phaser from 'phaser';
import { VISUAL, DEFAULT_CONFIG, GAME_CONFIG } from '../config/game.config';
import { SpriteGenerator } from '../graphics/SpriteGenerator';
import { TilesetGenerator } from '../graphics/TilesetGenerator';

/**
 * Loading phases for progress tracking
 */
enum LoadPhase {
  INIT = 'init',
  SPRITES = 'sprites',
  ENEMIES = 'enemies',
  ITEMS = 'items',
  PROJECTILES = 'projectiles',
  TILES = 'tiles',
  UI = 'ui',
  PARTICLES = 'particles',
  AUDIO = 'audio',
  SYSTEMS = 'systems',
  COMPLETE = 'complete',
}

/**
 * Loading phase weights for progress calculation
 */
const PHASE_WEIGHTS: Record<LoadPhase, number> = {
  [LoadPhase.INIT]: 5,
  [LoadPhase.SPRITES]: 15,
  [LoadPhase.ENEMIES]: 15,
  [LoadPhase.ITEMS]: 10,
  [LoadPhase.PROJECTILES]: 5,
  [LoadPhase.TILES]: 20,
  [LoadPhase.UI]: 15,
  [LoadPhase.PARTICLES]: 5,
  [LoadPhase.AUDIO]: 5,
  [LoadPhase.SYSTEMS]: 5,
  [LoadPhase.COMPLETE]: 0,
};

/**
 * BootScene - First scene in the game lifecycle
 */
export class BootScene extends Phaser.Scene {
  /** Current loading phase */
  private currentPhase: LoadPhase = LoadPhase.INIT;
  
  /** Progress percentage (0-100) */
  private loadProgress: number = 0;
  
  /** Phase progress text display */
  private phaseText!: Phaser.GameObjects.Text;
  
  /** Loading bar graphics */
  private loadingBar!: Phaser.GameObjects.Graphics;
  
  /** Loading bar background */
  private loadingBarBg!: Phaser.GameObjects.Graphics;
  
  /** Sprite generator instance */
  private spriteGenerator!: SpriteGenerator;
  
  /** Tileset generator instance */
  private tilesetGenerator!: TilesetGenerator;
  
  /** Phase start time for performance tracking */
  private phaseStartTime: number = 0;
  
  /** Performance metrics */
  private performanceMetrics: Map<string, number> = new Map();

  constructor() {
    super({ key: 'BootScene' });
  }

  /**
   * Preload lifecycle - minimal since we generate assets
   */
  preload(): void {
    // Update HTML loading bar
    this.updateHTMLLoadingBar(10);
    
    // Initialize loading screen graphics
    this.createLoadingScreen();
    
    console.log('[Boot] BootScene preload complete');
  }

  /**
   * Create lifecycle - main setup happens here
   * Generates all game assets procedurally
   */
  async create(): Promise<void> {
    console.log('[Boot] Starting asset generation...');
    this.phaseStartTime = performance.now();
    
    try {
      // Generate all game assets in sequence
      await this.generateAllAssets();
      
      // Initialize game systems
      await this.initializeGameSystems();
      
      // Mark boot as complete
      this.setPhase(LoadPhase.COMPLETE);
      
      console.log('[Boot] All assets generated successfully');
      this.logPerformanceMetrics();
      
      // Transition to preload scene
      this.time.delayedCall(300, () => {
        this.scene.start('PreloadScene');
      });
      
    } catch (error) {
      console.error('[Boot] Error during boot:', error);
      this.handleBootError(error);
    }
  }

  /**
   * Update loop - smooth progress bar animation
   */
  update(_time: number, _delta: number): void {
    // Animate loading bar smoothly
    if (this.loadingBar) {
      const targetWidth = (this.loadProgress / 100) * 300;
      const currentWidth = this.loadingBar.width || 0;
      const newWidth = Phaser.Math.Linear(currentWidth, targetWidth, 0.1);
      
      this.loadingBar.clear();
      this.loadingBar.fillStyle(0xc0392b, 1);
      this.loadingBar.fillRect(0, 0, newWidth, 20);
    }
  }

  // ==================== Loading Screen UI ====================

  /**
   * Create the loading screen UI elements
   */
  private createLoadingScreen(): void {
    const centerX = this.cameras.main.centerX;
    const centerY = this.cameras.main.centerY;
    
    // Background
    this.add.rectangle(centerX, centerY, 800, 600, 0x0a0a0a);
    
    // Title
    this.add.text(centerX, centerY - 150, 'NINJA GAIDEN', {
      fontSize: '48px',
      color: '#c0392b',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    this.add.text(centerX, centerY - 100, 'ROGUELIKE', {
      fontSize: '32px',
      color: '#ffffff',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Loading text
    this.phaseText = this.add.text(centerX, centerY + 20, 'Initializing...', {
      fontSize: '14px',
      color: '#888888',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Loading bar background
    this.loadingBarBg = this.add.graphics();
    this.loadingBarBg.fillStyle(0x333333, 1);
    this.loadingBarBg.fillRect(centerX - 150, centerY + 60, 300, 20);
    
    // Loading bar border
    const border = this.add.graphics();
    border.lineStyle(2, 0x666666, 1);
    border.strokeRect(centerX - 152, centerY + 58, 304, 24);
    
    // Loading bar fill
    this.loadingBar = this.add.graphics();
    
    // Tips text
    this.add.text(centerX, centerY + 120, this.getRandomTip(), {
      fontSize: '10px',
      color: '#666666',
      fontFamily: '"Press Start 2P", monospace',
      wordWrap: { width: 400 },
      align: 'center',
    }).setOrigin(0.5);
    
    // Version
    this.add.text(centerX, centerY + 180, `v${GAME_CONFIG.version || '1.0.0'}`, {
      fontSize: '10px',
      color: '#444444',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
  }

  /**
   * Get a random gameplay tip
   */
  private getRandomTip(): string {
    const tips = [
      'TIP: Press ATTACK rapidly for combos!',
      'TIP: Wall jump by pressing JUMP while sliding.',
      'TIP: Collect shuriken to throw at enemies.',
      'TIP: Dodge with SHIFT to avoid damage.',
      'TIP: Health potions restore 50 HP.',
      'TIP: Boss floors appear every 5 levels.',
      'TIP: Press F1 to toggle AI mode.',
      'TIP: Combo hits deal more damage!',
      'TIP: Explore rooms for treasure chests.',
      'TIP: Watch your stamina during combat.',
    ];
    return tips[Math.floor(Math.random() * tips.length)];
  }

  // ==================== Asset Generation ====================

  /**
   * Generate all game assets in sequence
   */
  private async generateAllAssets(): Promise<void> {
    // Initialize generators
    this.spriteGenerator = new SpriteGenerator(this);
    this.tilesetGenerator = new TilesetGenerator(this);
    
    // Generate player sprites
    this.setPhase(LoadPhase.SPRITES);
    this.spriteGenerator.generatePlayerSprites();
    this.updateProgress(25);
    await this.yieldToMainThread();
    
    // Generate enemy sprites
    this.setPhase(LoadPhase.ENEMIES);
    this.spriteGenerator.generateEnemySprites();
    this.updateProgress(45);
    await this.yieldToMainThread();
    
    // Generate item sprites
    this.setPhase(LoadPhase.ITEMS);
    this.spriteGenerator.generateItemSprites();
    this.updateProgress(55);
    await this.yieldToMainThread();
    
    // Generate projectile sprites
    this.setPhase(LoadPhase.PROJECTILES);
    this.spriteGenerator.generateProjectileSprites();
    this.updateProgress(60);
    await this.yieldToMainThread();
    
    // Generate all dungeon tilesets
    this.setPhase(LoadPhase.TILES);
    this.tilesetGenerator.generateAllThemes();
    this.updateProgress(80);
    await this.yieldToMainThread();
    
    // Generate UI elements
    this.setPhase(LoadPhase.UI);
    this.generateUIAssets();
    this.updateProgress(90);
    await this.yieldToMainThread();
    
    // Generate particle textures
    this.setPhase(LoadPhase.PARTICLES);
    this.generateParticleTextures();
    this.updateProgress(95);
    await this.yieldToMainThread();
    
    // Generate audio placeholders (actual audio loaded in PreloadScene)
    this.setPhase(LoadPhase.AUDIO);
    this.generateAudioPlaceholders();
    this.updateProgress(98);
    await this.yieldToMainThread();
  }

  /**
   * Generate UI element textures
   */
  private generateUIAssets(): void {
    const { COLORS } = VISUAL;
    
    // Health bar components
    this.createSolidTexture('health_bar_bg', 100, 10, COLORS.HEALTH_BAR_BG);
    this.createSolidTexture('health_bar_fg', 100, 10, COLORS.HEALTH_BAR_FG);
    this.createSolidTexture('health_bar_low', 100, 10, COLORS.HEALTH_BAR_LOW);
    
    // Stamina bar components
    this.createSolidTexture('stamina_bar_bg', 100, 8, 0x1a1a1a);
    this.createSolidTexture('stamina_bar_fg', 100, 8, 0x3498db);
    
    // Ninja power bar
    this.createSolidTexture('power_bar_bg', 100, 8, 0x1a1a1a);
    this.createSolidTexture('power_bar_fg', 100, 8, 0x9b59b6);
    
    // Button textures
    this.createSolidTexture('button_normal', 200, 40, 0x4a4a6a);
    this.createSolidTexture('button_hover', 200, 40, 0x6a6a8a);
    this.createSolidTexture('button_pressed', 200, 40, 0x3a3a5a);
    this.createSolidTexture('button_disabled', 200, 40, 0x2a2a3a);
    
    // Minimap textures
    this.createSolidTexture('minimap_cell', 4, 4, 0x333333);
    this.createSolidTexture('minimap_room', 4, 4, 0x666666);
    this.createSolidTexture('minimap_corridor', 4, 4, 0x444444);
    this.createSolidTexture('minimap_player', 4, 4, 0x4a90d9);
    this.createSolidTexture('minimap_exit', 4, 4, 0x2ecc71);
    this.createSolidTexture('minimap_enemy', 4, 4, 0xc0392b);
    this.createSolidTexture('minimap_item', 4, 4, 0xf1c40f);
    
    // Inventory grid
    this.createSolidTexture('inventory_slot', 40, 40, 0x2a2a3a);
    this.createSolidTexture('inventory_slot_hover', 40, 40, 0x4a4a6a);
    this.createSolidTexture('inventory_slot_selected', 40, 40, 0x6a6a8a);
    
    // Dialogue box
    this.createSolidTexture('dialogue_bg', 400, 100, 0x1a1a2e);
    this.createDialogueBoxTexture();
    
    // Tooltip
    this.createSolidTexture('tooltip_bg', 200, 50, 0x2a2a3a);
    
    // Menu panel
    this.createSolidTexture('panel_bg', 300, 400, 0x1a1a2e);
    this.createPanelTexture();
    
    console.log('[Boot] UI assets generated');
  }

  /**
   * Create a dialogue box with border
   */
  private createDialogueBoxTexture(): void {
    const key = 'dialogue_box';
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    
    // Background
    graphics.fillStyle(0x1a1a2e, 0.95);
    graphics.fillRect(0, 0, 400, 100);
    
    // Border
    graphics.lineStyle(2, 0x4a4a6a, 1);
    graphics.strokeRect(0, 0, 400, 100);
    
    // Inner border
    graphics.lineStyle(1, 0x3a3a5a, 0.5);
    graphics.strokeRect(4, 4, 392, 92);
    
    graphics.generateTexture(key, 400, 100);
    graphics.destroy();
  }

  /**
   * Create a panel texture with decorative border
   */
  private createPanelTexture(): void {
    const key = 'panel_decorated';
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    
    // Background
    graphics.fillStyle(0x1a1a2e, 0.9);
    graphics.fillRect(0, 0, 300, 400);
    
    // Outer border
    graphics.lineStyle(3, 0xc0392b, 1);
    graphics.strokeRect(0, 0, 300, 400);
    
    // Inner border
    graphics.lineStyle(1, 0x4a4a6a, 1);
    graphics.strokeRect(6, 6, 288, 388);
    
    // Corner decorations
    const cornerSize = 10;
    graphics.fillStyle(0xc0392b, 1);
    // Top-left
    graphics.fillRect(0, 0, cornerSize, 3);
    graphics.fillRect(0, 0, 3, cornerSize);
    // Top-right
    graphics.fillRect(290, 0, 10, 3);
    graphics.fillRect(297, 0, 3, cornerSize);
    // Bottom-left
    graphics.fillRect(0, 397, cornerSize, 3);
    graphics.fillRect(0, 390, 3, cornerSize);
    // Bottom-right
    graphics.fillRect(290, 397, 10, 3);
    graphics.fillRect(297, 390, 3, cornerSize);
    
    graphics.generateTexture(key, 300, 400);
    graphics.destroy();
  }

  /**
   * Generate particle textures for effects
   */
  private generateParticleTextures(): void {
    // Basic particles
    this.createSolidTexture('particle_white', 4, 4, 0xffffff);
    this.createSolidTexture('particle_red', 4, 4, 0xff4444);
    this.createSolidTexture('particle_green', 4, 4, 0x44ff44);
    this.createSolidTexture('particle_yellow', 4, 4, 0xffff44);
    this.createSolidTexture('particle_blue', 4, 4, 0x4444ff);
    this.createSolidTexture('particle_orange', 4, 4, 0xff8844);
    this.createSolidTexture('particle_purple', 4, 4, 0x9b59b6);
    
    // Spark particles
    this.createSparkTexture('particle_spark', 8, 8, 0xffffff);
    this.createSparkTexture('particle_spark_gold', 8, 8, 0xffd700);
    
    // Dust particles
    this.createDustTexture('particle_dust', 6, 6);
    
    // Blood particles
    this.createBloodTexture('particle_blood', 5, 5);
    
    // Smoke particles
    this.createSmokeTexture('particle_smoke', 8, 8);
    
    console.log('[Boot] Particle textures generated');
  }

  /**
   * Create a spark/star particle texture
   */
  private createSparkTexture(key: string, width: number, height: number, color: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    graphics.fillStyle(color, 1);
    
    // Draw a 4-point star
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

  /**
   * Create a dust particle texture
   */
  private createDustTexture(key: string, width: number, height: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    
    // Random dust specks
    graphics.fillStyle(0xcccccc, 0.6);
    graphics.fillCircle(2, 2, 1);
    graphics.fillCircle(4, 3, 1.5);
    graphics.fillCircle(1, 4, 1);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Create a blood particle texture
   */
  private createBloodTexture(key: string, width: number, height: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    
    // Blood droplet shape
    graphics.fillStyle(0x8b0000, 1);
    graphics.fillCircle(width / 2, height / 2 + 1, 2);
    graphics.fillTriangle(
      width / 2 - 1, height / 2,
      width / 2 + 1, height / 2,
      width / 2, 0
    );
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Create a smoke particle texture
   */
  private createSmokeTexture(key: string, width: number, height: number): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    
    // Faded circle for smoke
    graphics.fillStyle(0x888888, 0.3);
    graphics.fillCircle(width / 2, height / 2, width / 2 - 1);
    graphics.fillStyle(0x666666, 0.2);
    graphics.fillCircle(width / 2, height / 2, width / 3);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Generate audio placeholder textures (visual indicators)
   */
  private generateAudioPlaceholders(): void {
    // Audio icon textures for UI
    this.createAudioIconTexture('icon_sound_on', true);
    this.createAudioIconTexture('icon_sound_off', false);
    this.createAudioIconTexture('icon_music_on', true);
    this.createAudioIconTexture('icon_music_off', false);
    
    console.log('[Boot] Audio placeholders generated');
  }

  /**
   * Create audio icon texture
   */
  private createAudioIconTexture(key: string, enabled: boolean): void {
    if (this.textures.exists(key)) return;
    
    const graphics = this.add.graphics();
    const color = enabled ? 0x4a90d9 : 0x666666;
    
    // Speaker body
    graphics.fillStyle(color, 1);
    graphics.fillRect(2, 6, 4, 8);
    graphics.fillTriangle(6, 6, 6, 14, 12, 14);
    graphics.fillTriangle(6, 6, 12, 2, 12, 14);
    
    // Sound waves (if enabled)
    if (enabled) {
      graphics.lineStyle(2, color, 0.7);
      graphics.beginPath();
      graphics.arc(14, 10, 4, -Math.PI / 3, Math.PI / 3);
      graphics.strokePath();
      graphics.beginPath();
      graphics.arc(14, 10, 7, -Math.PI / 3, Math.PI / 3);
      graphics.strokePath();
    } else {
      // X mark for disabled
      graphics.lineStyle(2, color, 1);
      graphics.lineBetween(14, 6, 20, 14);
      graphics.lineBetween(20, 6, 14, 14);
    }
    
    graphics.generateTexture(key, 24, 20);
    graphics.destroy();
  }

  // ==================== Game Systems Initialization ====================

  /**
   * Initialize core game systems
   */
  private async initializeGameSystems(): Promise<void> {
    this.setPhase(LoadPhase.SYSTEMS);
    
    // Store game config in registry for global access
    this.registry.set('gameConfig', DEFAULT_CONFIG);
    
    // Initialize event bus (if not already done)
    if (!this.registry.get('eventBus')) {
      this.registry.set('eventBus', new Map());
    }
    
    // Initialize game state
    this.registry.set('gameState', {
      currentFloor: 1,
      playerHealth: DEFAULT_CONFIG.player.maxHealth,
      playerStamina: DEFAULT_CONFIG.player.maxHealth,
      playerPower: 0,
      score: 0,
      enemiesKilled: 0,
      itemsCollected: 0,
      timeElapsed: 0,
    });
    
    // Initialize AI state
    this.registry.set('aiState', {
      enabled: false,
      episodeCount: 0,
      totalReward: 0,
      averageReward: 0,
      explorationRate: DEFAULT_CONFIG.ai.explorationRate,
    });
    
    // Initialize save data structure
    this.registry.set('saveData', {
      version: '1.0.0',
      slots: [
        { id: 1, empty: true },
        { id: 2, empty: true },
        { id: 3, empty: true },
      ],
    });
    
    this.updateProgress(100);
    
    console.log('[Boot] Game systems initialized');
    console.log('[Boot] Registry keys:', this.registry.list());
  }

  // ==================== Helper Methods ====================

  /**
   * Set the current loading phase
   */
  private setPhase(phase: LoadPhase): void {
    // Record performance for previous phase
    if (this.currentPhase !== LoadPhase.INIT) {
      const duration = performance.now() - this.phaseStartTime;
      this.performanceMetrics.set(this.currentPhase, duration);
    }
    
    this.currentPhase = phase;
    this.phaseStartTime = performance.now();
    
    // Update phase text
    if (this.phaseText) {
      const phaseNames: Record<LoadPhase, string> = {
        [LoadPhase.INIT]: 'Initializing...',
        [LoadPhase.SPRITES]: 'Creating player sprites...',
        [LoadPhase.ENEMIES]: 'Generating enemies...',
        [LoadPhase.ITEMS]: 'Preparing items...',
        [LoadPhase.PROJECTILES]: 'Loading projectiles...',
        [LoadPhase.TILES]: 'Building dungeon tiles...',
        [LoadPhase.UI]: 'Setting up interface...',
        [LoadPhase.PARTICLES]: 'Creating effects...',
        [LoadPhase.AUDIO]: 'Loading audio...',
        [LoadPhase.SYSTEMS]: 'Initializing systems...',
        [LoadPhase.COMPLETE]: 'Ready!',
      };
      this.phaseText.setText(phaseNames[phase]);
    }
  }

  /**
   * Update the loading progress
   */
  private updateProgress(percent: number): void {
    this.loadProgress = Math.min(100, Math.max(0, percent));
    this.updateHTMLLoadingBar(percent);
  }

  /**
   * Update the HTML loading bar element
   */
  private updateHTMLLoadingBar(percent: number): void {
    const loadingBar = document.getElementById('loading-bar');
    if (loadingBar) {
      loadingBar.style.width = `${percent}%`;
    }
    
    const loadingProgress = document.getElementById('loading-progress');
    if (loadingProgress) {
      loadingProgress.style.width = `${percent}%`;
    }
  }

  /**
   * Yield to the main thread to prevent freezing
   */
  private yieldToMainThread(): Promise<void> {
    return new Promise(resolve => {
      this.time.delayedCall(0, resolve);
    });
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
   * Handle boot errors
   */
  private handleBootError(error: unknown): void {
    console.error('[Boot] Fatal error:', error);
    
    // Display error message
    const centerX = this.cameras.main.centerX;
    const centerY = this.cameras.main.centerY;
    
    // Clear existing graphics
    this.children.removeAll();
    
    // Error background
    this.add.rectangle(centerX, centerY, 800, 600, 0x1a1a1a);
    
    // Error title
    this.add.text(centerX, centerY - 50, 'BOOT ERROR', {
      fontSize: '32px',
      color: '#c0392b',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Error message
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    this.add.text(centerX, centerY + 20, errorMsg.substring(0, 50), {
      fontSize: '12px',
      color: '#888888',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5);
    
    // Reload button
    this.add.text(centerX, centerY + 100, 'Click to reload', {
      fontSize: '14px',
      color: '#4a90d9',
      fontFamily: '"Press Start 2P", monospace',
    }).setOrigin(0.5).setInteractive().on('pointerdown', () => {
      window.location.reload();
    });
  }

  /**
   * Log performance metrics
   */
  private logPerformanceMetrics(): void {
    console.log('[Boot] Performance Metrics:');
    let total = 0;
    this.performanceMetrics.forEach((duration, phase) => {
      console.log(`  ${phase}: ${duration.toFixed(2)}ms`);
      total += duration;
    });
    console.log(`  Total: ${total.toFixed(2)}ms`);
  }
}
