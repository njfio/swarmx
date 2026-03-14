/**
 * Ninja Dungeon RL - Health Bar Component
 * 
 * Displays player health with animated transitions and color changes.
 */

import Phaser from 'phaser';

// Health bar configuration
interface HealthBarConfig {
  x: number;
  y: number;
  width: number;
  height: number;
  borderWidth: number;
  backgroundColor: number;
  borderColor: number;
  healthyColor: number;
  warningColor: number;
  dangerColor: number;
  warningThreshold: number;
  dangerThreshold: number;
  showText: boolean;
  animateChanges: boolean;
}

const DEFAULT_CONFIG: HealthBarConfig = {
  x: 10,
  y: 10,
  width: 120,
  height: 14,
  borderWidth: 2,
  backgroundColor: 0x16213e,
  borderColor: 0x0f3460,
  healthyColor: 0xe94560,
  warningColor: 0xffaa00,
  dangerColor: 0xff0000,
  warningThreshold: 0.5,
  dangerThreshold: 0.25,
  showText: true,
  animateChanges: true
};

export class HealthBar {
  private scene: Phaser.Scene;
  private config: HealthBarConfig;
  
  private container!: Phaser.GameObjects.Container;
  private background!: Phaser.GameObjects.Graphics;
  private fill!: Phaser.GameObjects.Graphics;
  private border!: Phaser.GameObjects.Graphics;
  private text!: Phaser.GameObjects.Text;
  
  private currentHealth: number = 100;
  private maxHealth: number = 100;
  private displayedHealth: number = 100;
  private targetHealth: number = 100;
  
  /**
   * Create a new health bar
   */
  constructor(scene: Phaser.Scene, config: Partial<HealthBarConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.create();
  }
  
  /**
   * Create health bar graphics
   */
  private create(): void {
    const { x, y, width, height, borderWidth } = this.config;
    
    // Container
    this.container = this.scene.add.container(x, y);
    this.container.setScrollFactor(0); // Fixed to camera
    this.container.setDepth(100); // Always on top
    
    // Background
    this.background = this.scene.add.graphics();
    this.background.fillStyle(this.config.backgroundColor, 1);
    this.background.fillRect(0, 0, width, height);
    this.container.add(this.background);
    
    // Fill bar
    this.fill = this.scene.add.graphics();
    this.container.add(this.fill);
    
    // Border
    this.border = this.scene.add.graphics();
    this.border.lineStyle(borderWidth, this.config.borderColor, 1);
    this.border.strokeRect(0, 0, width, height);
    this.container.add(this.border);
    
    // Text
    if (this.config.showText) {
      this.text = this.scene.add.text(
        width / 2,
        height / 2,
        `${this.currentHealth}/${this.maxHealth}`,
        {
          fontFamily: '"Courier New", monospace',
          fontSize: '10px',
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 2
        }
      ).setOrigin(0.5);
      this.container.add(this.text);
    }
    
    this.updateFill();
  }
  
  /**
   * Update health values
   */
  setHealth(current: number, max?: number): void {
    this.currentHealth = Math.max(0, Math.min(current, max || this.maxHealth));
    if (max !== undefined) {
      this.maxHealth = max;
    }
    this.targetHealth = this.currentHealth;
    
    if (!this.config.animateChanges) {
      this.displayedHealth = this.currentHealth;
    }
    
    this.updateFill();
    this.updateText();
  }
  
  /**
   * Apply damage (animated)
   */
  damage(amount: number): void {
    this.setHealth(this.currentHealth - amount);
    
    // Flash effect
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0.5,
      duration: 100,
      yoyo: true,
      repeat: 2
    });
  }
  
  /**
   * Heal (animated)
   */
  heal(amount: number): void {
    this.setHealth(this.currentHealth + amount);
    
    // Green flash effect
    const originalColor = this.getFillColor();
    this.fill.clear();
    this.fill.fillStyle(0x00ff00, 1);
    this.drawFill();
    
    this.scene.time.delayedCall(200, () => {
      this.fill.clear();
      this.fill.fillStyle(originalColor, 1);
      this.drawFill();
    });
  }
  
  /**
   * Update fill bar graphics
   */
  private updateFill(): void {
    this.fill.clear();
    this.fill.fillStyle(this.getFillColor(), 1);
    this.drawFill();
  }
  
  /**
   * Draw the fill bar
   */
  private drawFill(): void {
    const { width, height, borderWidth } = this.config;
    const fillWidth = (width - borderWidth * 2) * (this.displayedHealth / this.maxHealth);
    
    this.fill.fillRect(
      borderWidth,
      borderWidth,
      fillWidth,
      height - borderWidth * 2
    );
  }
  
  /**
   * Get fill color based on health percentage
   */
  private getFillColor(): number {
    const percentage = this.currentHealth / this.maxHealth;
    
    if (percentage <= this.config.dangerThreshold) {
      return this.config.dangerColor;
    } else if (percentage <= this.config.warningThreshold) {
      return this.config.warningColor;
    }
    
    return this.config.healthyColor;
  }
  
  /**
   * Update text display
   */
  private updateText(): void {
    if (this.text) {
      this.text.setText(`${Math.round(this.currentHealth)}/${this.maxHealth}`);
    }
  }
  
  /**
   * Update loop (for animations)
   */
  update(_delta: number): void {
    if (this.config.animateChanges && this.displayedHealth !== this.targetHealth) {
      const diff = this.targetHealth - this.displayedHealth;
      const step = diff * 0.1; // Smooth interpolation
      
      if (Math.abs(diff) < 0.5) {
        this.displayedHealth = this.targetHealth;
      } else {
        this.displayedHealth += step;
      }
      
      this.updateFill();
    }
  }
  
  /**
   * Set position
   */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }
  
  /**
   * Set visibility
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
  }
  
  /**
   * Set alpha
   */
  setAlpha(alpha: number): void {
    this.container.setAlpha(alpha);
  }
  
  /**
   * Destroy the health bar
   */
  destroy(): void {
    this.container.destroy();
  }
  
  /**
   * Get current health percentage
   */
  get percentage(): number {
    return this.currentHealth / this.maxHealth;
  }
  
  /**
   * Check if health is low (danger zone)
   */
  get isLow(): boolean {
    return this.percentage <= this.config.dangerThreshold;
  }
}

export type { HealthBarConfig };
