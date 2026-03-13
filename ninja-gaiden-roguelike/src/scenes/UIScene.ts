/**
 * UIScene - HUD overlay scene
 * 
 * This scene displays the game's user interface elements including:
 * - Health, stamina, and ninja power bars
 * - Score display
 * - Minimap (using MinimapSystem)
 * - Floor level indicator
 * - Combo counter
 * - Inventory quick slots
 * 
 * @module scenes/UIScene
 */

import Phaser from 'phaser';
import { GAME_CONFIG, GAMEPLAY } from '../config/game.config';
import { EventBus } from '../utils/EventBus';
import { MinimapSystem, MinimapConfig } from '../systems/MinimapSystem';

/**
 * Player stats interface
 */
interface PlayerStats {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  ninjaPower: number;
  maxNinjaPower: number;
  level: number;
  experience: number;
  experienceToNext: number;
  comboCount: number;
  comboMultiplier: number;
  shurikenCount: number;
}

/**
 * UIScene - HUD overlay
 */
export class UIScene extends Phaser.Scene {
  /** Health bar background */
  private healthBarBg!: Phaser.GameObjects.Graphics;
  
  /** Health bar fill */
  private healthBarFill!: Phaser.GameObjects.Graphics;
  
  /** Health text */
  private healthText!: Phaser.GameObjects.Text;
  
  /** Stamina bar background */
  private staminaBarBg!: Phaser.GameObjects.Graphics;
  
  /** Stamina bar fill */
  private staminaBarFill!: Phaser.GameObjects.Graphics;
  
  /** Ninja power bar background */
  private powerBarBg!: Phaser.GameObjects.Graphics;
  
  /** Ninja power bar fill */
  private powerBarFill!: Phaser.GameObjects.Graphics;
  
  /** Score text */
  private scoreText!: Phaser.GameObjects.Text;
  
  /** Floor text */
  private floorText!: Phaser.GameObjects.Text;
  
  /** Combo counter container */
  private comboContainer!: Phaser.GameObjects.Container;
  
  /** Combo count text */
  private comboText!: Phaser.GameObjects.Text;
  
  /** Combo multiplier text */
  private comboMultiplierText!: Phaser.GameObjects.Text;
  
  /** Minimap system */
  private minimapSystem!: MinimapSystem;
  
  /** Shuriken count text */
  private shurikenText!: Phaser.GameObjects.Text;
  
  /** Current player stats */
  private currentStats: PlayerStats = {
    health: 100,
    maxHealth: 100,
    stamina: 100,
    maxStamina: 100,
    ninjaPower: 0,
    maxNinjaPower: 100,
    level: 1,
    experience: 0,
    experienceToNext: 100,
    comboCount: 0,
    comboMultiplier: 1,
    shurikenCount: 5,
  };
  
  /** Current score */
  private currentScore: number = 0;
  
  /** Current floor */
  private currentFloor: number = 1;

  constructor() {
    super({ key: 'UIScene' });
  }

  /**
   * Initialize with game data
   */
  init(data: { floor?: number; playerStats?: PlayerStats }): void {
    this.currentFloor = data.floor || 1;
    if (data.playerStats) {
      this.currentStats = { ...this.currentStats, ...data.playerStats };
    }
  }

  /**
   * Create the UI elements
   */
  create(): void {
    // Make this scene render on top
    this.scene.bringToTop();
    
    // Create all UI elements
    this.createHealthBar();
    this.createStaminaBar();
    this.createPowerBar();
    this.createScoreDisplay();
    this.createFloorDisplay();
    this.createComboCounter();
    this.createShurikenCounter();
    this.createMinimap();
    this.createPauseHint();
    
    // Set up event listeners
    this.setupEventListeners();
    
    // Initial update
    this.updateDisplay();
  }

  /**
   * Create health bar
   */
  private createHealthBar(): void {
    const x = 20;
    const y = 20;
    const width = 150;
    const height = 16;
    
    // Background
    this.healthBarBg = this.add.graphics();
    this.healthBarBg.fillStyle(0x1a1a1a, 0.8);
    this.healthBarBg.fillRoundedRect(x, y, width, height, 4);
    this.healthBarBg.lineStyle(2, 0x4a4a6a, 1);
    this.healthBarBg.strokeRoundedRect(x, y, width, height, 4);
    
    // Fill
    this.healthBarFill = this.add.graphics();
    
    // Label
    this.add.text(x + 5, y - 12, 'HP', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '8px',
      color: '#ff6b6b',
    });
    
    // Health text
    this.healthText = this.add.text(x + width - 5, y + height / 2, '100/100', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ffffff',
    }).setOrigin(1, 0.5);
  }

  /**
   * Create stamina bar
   */
  private createStaminaBar(): void {
    const x = 20;
    const y = 50;
    const width = 120;
    const height = 10;
    
    // Background
    this.staminaBarBg = this.add.graphics();
    this.staminaBarBg.fillStyle(0x1a1a1a, 0.8);
    this.staminaBarBg.fillRoundedRect(x, y, width, height, 3);
    this.staminaBarBg.lineStyle(1, 0x3498db, 0.5);
    this.staminaBarBg.strokeRoundedRect(x, y, width, height, 3);
    
    // Fill
    this.staminaBarFill = this.add.graphics();
    
    // Label
    this.add.text(x + 5, y - 10, 'ST', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#3498db',
    });
  }

  /**
   * Create ninja power bar
   */
  private createPowerBar(): void {
    const x = 20;
    const y = 72;
    const width = 100;
    const height = 8;
    
    // Background
    this.powerBarBg = this.add.graphics();
    this.powerBarBg.fillStyle(0x1a1a1a, 0.8);
    this.powerBarBg.fillRoundedRect(x, y, width, height, 2);
    this.powerBarBg.lineStyle(1, 0x9b59b6, 0.5);
    this.powerBarBg.strokeRoundedRect(x, y, width, height, 2);
    
    // Fill
    this.powerBarFill = this.add.graphics();
    
    // Label
    this.add.text(x + 5, y - 10, 'NP', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#9b59b6',
    });
  }

  /**
   * Create score display
   */
  private createScoreDisplay(): void {
    const x = GAME_CONFIG.width - 20;
    const y = 20;
    
    // Score label
    this.add.text(x, y, 'SCORE', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#888888',
    }).setOrigin(1, 0);
    
    // Score value
    this.scoreText = this.add.text(x, y + 12, '00000000', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '14px',
      color: '#ffd700',
    }).setOrigin(1, 0);
  }

  /**
   * Create floor display
   */
  private createFloorDisplay(): void {
    const x = GAME_CONFIG.width - 20;
    const y = 55;
    
    // Floor label
    this.add.text(x, y, 'FLOOR', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#888888',
    }).setOrigin(1, 0);
    
    // Floor value
    this.floorText = this.add.text(x, y + 12, '01', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '16px',
      color: '#4a90d9',
    }).setOrigin(1, 0);
  }

  /**
   * Create combo counter
   */
  private createComboCounter(): void {
    const x = GAME_CONFIG.width / 2;
    const y = 100;
    
    this.comboContainer = this.add.container(x, y);
    this.comboContainer.setAlpha(0);
    
    // Combo background
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.6);
    bg.fillRoundedRect(-60, -20, 120, 40, 8);
    this.comboContainer.add(bg);
    
    // Combo count
    this.comboText = this.add.text(0, -5, '0', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '20px',
      color: '#ff6b6b',
    }).setOrigin(0.5);
    this.comboContainer.add(this.comboText);
    
    // Combo label
    const label = this.add.text(0, 12, 'COMBO', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#ffffff',
    }).setOrigin(0.5);
    this.comboContainer.add(label);
    
    // Multiplier
    this.comboMultiplierText = this.add.text(60, -5, 'x1.0', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ffd700',
    }).setOrigin(0, 0.5);
    this.comboContainer.add(this.comboMultiplierText);
  }

  /**
   * Create shuriken counter
   */
  private createShurikenCounter(): void {
    const x = 20;
    const y = GAME_CONFIG.height - 40;
    
    // Shuriken icon (simple graphic)
    const icon = this.add.graphics();
    icon.fillStyle(0xcccccc, 1);
    icon.fillStar(x + 10, y + 10, 5, 8, 4);
    
    // Count
    this.shurikenText = this.add.text(x + 25, y + 10, 'x5', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0, 0.5);
  }

  /**
   * Create minimap using MinimapSystem
   */
  private createMinimap(): void {
    // Position minimap in bottom-right corner
    const minimapX = GAME_CONFIG.width - 170;
    const minimapY = GAME_CONFIG.height - 170;
    
    // Configure minimap
    const minimapConfig: Partial<MinimapConfig> = {
      width: 150,
      height: 150,
      position: { x: minimapX, y: minimapY },
      scale: 2,
      showLabels: true,
      showEnemies: true,
      showPlayerDirection: true,
      updateInterval: 100, // 10 updates per second
    };
    
    // Create minimap system
    this.minimapSystem = new MinimapSystem(this, minimapConfig);
    
    // Listen for dungeon generated to initialize minimap
    EventBus.on('dungeon:generated', (data: any) => {
      if (data.layout) {
        this.minimapSystem.initialize(data.layout);
      }
    });
  }

  /**
   * Create pause hint
   */
  private createPauseHint(): void {
    const x = GAME_CONFIG.width / 2;
    const y = GAME_CONFIG.height - 20;
    
    this.add.text(x, y, 'ESC: Pause', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#444444',
    }).setOrigin(0.5);
  }

  /**
   * Set up event listeners
   */
  private setupEventListeners(): void {
    // Player stats update
    this.events.on('playerStats', (stats: Partial<PlayerStats>) => {
      this.currentStats = { ...this.currentStats, ...stats };
      this.updateDisplay();
    });
    
    // Score update
    this.events.on('scoreUpdate', (data: { score: number }) => {
      this.currentScore = data.score;
      this.updateScoreDisplay();
    });
    
    // Floor update
    this.events.on('floorUpdate', (data: { floor: number }) => {
      this.currentFloor = data.floor;
      this.updateFloorDisplay();
    });
    
    // Combo update
    this.events.on('comboUpdate', (data: { count: number; multiplier: number }) => {
      this.updateComboDisplay(data.count, data.multiplier);
    });
    
    // Player movement for minimap
    EventBus.on('player:move', (data: any) => {
      if (data.position && this.minimapSystem) {
        this.minimapSystem.updatePlayerPosition(
          data.position.x, 
          data.position.y, 
          data.facing
        );
      }
    });
    
    // Enemy events for minimap
    EventBus.on('enemy:spawn', (data: any) => {
      if (this.minimapSystem) {
        this.minimapSystem.addEnemyMarker(data.id, data.type, data.position);
      }
    });
    
    EventBus.on('enemy:death', (data: any) => {
      if (this.minimapSystem) {
        this.minimapSystem.removeEnemyMarker(data.enemyId);
      }
    });
    
    EventBus.on('enemy:move', (data: any) => {
      if (this.minimapSystem) {
        this.minimapSystem.updateEnemyPosition(data.id, data.position);
      }
    });
    
    // Fog of war updates for minimap
    EventBus.on('fog:update', () => {
      if (this.minimapSystem) {
        // Mark minimap as dirty to trigger redraw
        (this.minimapSystem as any).isDirty = true;
      }
    });
  }

  /**
   * Update all displays
   */
  private updateDisplay(): void {
    this.updateHealthBar();
    this.updateStaminaBar();
    this.updatePowerBar();
    this.updateScoreDisplay();
    this.updateFloorDisplay();
    this.updateShurikenDisplay();
  }

  /**
   * Update health bar
   */
  private updateHealthBar(): void {
    const x = 20;
    const y = 20;
    const width = 150;
    const height = 16;
    
    const healthPercent = this.currentStats.health / this.currentStats.maxHealth;
    const fillWidth = Math.max(0, width * healthPercent);
    
    // Determine color based on health
    let color = 0x27ae60; // Green
    if (healthPercent < 0.3) {
      color = 0xc0392b; // Red
    } else if (healthPercent < 0.6) {
      color = 0xf39c12; // Orange
    }
    
    this.healthBarFill.clear();
    this.healthBarFill.fillStyle(color, 1);
    this.healthBarFill.fillRoundedRect(x + 2, y + 2, fillWidth - 4, height - 4, 3);
    
    // Update text
    this.healthText.setText(`${Math.floor(this.currentStats.health)}/${this.currentStats.maxHealth}`);
  }

  /**
   * Update stamina bar
   */
  private updateStaminaBar(): void {
    const x = 20;
    const y = 50;
    const width = 120;
    const height = 10;
    
    const staminaPercent = this.currentStats.stamina / this.currentStats.maxStamina;
    const fillWidth = Math.max(0, width * staminaPercent);
    
    this.staminaBarFill.clear();
    this.staminaBarFill.fillStyle(0x3498db, 1);
    this.staminaBarFill.fillRoundedRect(x + 2, y + 2, fillWidth - 4, height - 4, 2);
  }

  /**
   * Update power bar
   */
  private updatePowerBar(): void {
    const x = 20;
    const y = 72;
    const width = 100;
    const height = 8;
    
    const powerPercent = this.currentStats.ninjaPower / this.currentStats.maxNinjaPower;
    const fillWidth = Math.max(0, width * powerPercent);
    
    this.powerBarFill.clear();
    this.powerBarFill.fillStyle(0x9b59b6, 1);
    this.powerBarFill.fillRoundedRect(x + 2, y + 2, fillWidth - 4, height - 4, 2);
  }

  /**
   * Update score display
   */
  private updateScoreDisplay(): void {
    this.scoreText.setText(this.currentScore.toString().padStart(8, '0'));
  }

  /**
   * Update floor display
   */
  private updateFloorDisplay(): void {
    this.floorText.setText(this.currentFloor.toString().padStart(2, '0'));
  }

  /**
   * Update combo display
   */
  private updateComboDisplay(count: number, multiplier: number): void {
    if (count > 0) {
      this.comboContainer.setAlpha(1);
      this.comboText.setText(count.toString());
      this.comboMultiplierText.setText(`x${multiplier.toFixed(1)}`);
      
      // Scale pop effect
      this.tweens.add({
        targets: this.comboText,
        scale: { from: 1.3, to: 1 },
        duration: 100,
        ease: 'Back.easeOut',
      });
    } else {
      // Fade out combo
      this.tweens.add({
        targets: this.comboContainer,
        alpha: 0,
        duration: 500,
        delay: 1000,
      });
    }
  }

  /**
   * Update shuriken display
   */
  private updateShurikenDisplay(): void {
    this.shurikenText.setText(`x${this.currentStats.shurikenCount}`);
  }

  /**
   * Update loop
   */
  update(time: number, delta: number): void {
    // Update minimap
    if (this.minimapSystem) {
      this.minimapSystem.update(time, delta);
    }
  }
}
