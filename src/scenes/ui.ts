/**
 * UI Scene - HUD overlay
 */

import Phaser from 'phaser';

export class UIScene extends Phaser.Scene {
  private healthBar!: Phaser.GameObjects.Graphics;
  private healthText!: Phaser.GameObjects.Text;
  private levelText!: Phaser.GameObjects.Text;
  private fpsText!: Phaser.GameObjects.Text;
  private showFPS: boolean = false;

  constructor() {
    super({ key: 'UIScene' });
  }

  create(): void {
    console.log('[UIScene] Creating UI overlay...');
    
    // Health bar
    this.createHealthBar();
    
    // Level indicator
    this.createLevelIndicator();
    
    // FPS counter (hidden by default)
    this.createFPSCounter();
    
    // Inventory display
    this.createInventoryDisplay();
    
    // Listen for game events
    this.setupEventListeners();
  }

  private createHealthBar(): void {
    const padding = 10;
    const barWidth = 150;
    const barHeight = 16;
    
    // Background
    this.add.rectangle(padding, padding, barWidth + 4, barHeight + 4, 0x000000)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(100);
    
    // Health bar fill
    this.healthBar = this.add.graphics();
    this.healthBar.setScrollFactor(0);
    this.healthBar.setDepth(101);
    
    // Health text
    this.healthText = this.add.text(padding + barWidth / 2, padding + barHeight / 2, '100/100', {
      font: '10px monospace',
      color: '#ffffff'
    });
    this.healthText.setOrigin(0.5);
    this.healthText.setScrollFactor(0);
    this.healthText.setDepth(102);
    
    // Initial render
    this.updateHealthBar(100, 100);
  }

  private createLevelIndicator(): void {
    const padding = 10;
    
    this.levelText = this.add.text(padding, 35, 'Level: 1', {
      font: '12px monospace',
      color: '#ffffff'
    });
    this.levelText.setScrollFactor(0);
    this.levelText.setDepth(100);
  }

  private createFPSCounter(): void {
    this.fpsText = this.add.text(10, this.cameras.main.height - 20, 'FPS: 60', {
      font: '10px monospace',
      color: '#00ff00'
    });
    this.fpsText.setScrollFactor(0);
    this.fpsText.setDepth(100);
    this.fpsText.setVisible(this.showFPS);
  }

  private createInventoryDisplay(): void {
    // Simple inventory slots at bottom of screen
    const slotSize = 32;
    const slotCount = 5;
    const startX = this.cameras.main.width / 2 - (slotCount * slotSize) / 2;
    const y = this.cameras.main.height - slotSize - 10;
    
    for (let i = 0; i < slotCount; i++) {
      const x = startX + i * (slotSize + 4);
      
      // Slot background
      this.add.rectangle(x, y, slotSize, slotSize, 0x333344)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(100)
        .setStrokeStyle(1, 0x666688);
      
      // Slot number
      this.add.text(x + 2, y + 2, `${i + 1}`, {
        font: '8px monospace',
        color: '#888888'
      }).setScrollFactor(0).setDepth(101);
    }
  }

  private setupEventListeners(): void {
    // Toggle FPS display
    this.input.keyboard?.on('keydown-F3', () => {
      this.showFPS = !this.showFPS;
      this.fpsText.setVisible(this.showFPS);
    });
  }

  updateHealthBar(current: number, max: number): void {
    const padding = 10;
    const barWidth = 150;
    const barHeight = 16;
    const ratio = Math.max(0, Math.min(1, current / max));
    
    // Choose color based on health
    let color = 0x2ecc71; // Green
    if (ratio < 0.3) {
      color = 0xe74c3c; // Red
    } else if (ratio < 0.6) {
      color = 0xf39c12; // Orange
    }
    
    this.healthBar.clear();
    this.healthBar.fillStyle(color, 1);
    this.healthBar.fillRect(padding + 2, padding + 2, barWidth * ratio, barHeight);
    
    this.healthText.setText(`${Math.floor(current)}/${max}`);
  }

  updateLevel(level: number): void {
    this.levelText.setText(`Level: ${level}`);
  }

  update(_time: number, _delta: number): void {
    // Update FPS counter
    if (this.showFPS) {
      const fps = Math.round(1000 / _delta);
      this.fpsText.setText(`FPS: ${fps}`);
    }
  }
}
