/**
 * Boot Scene - Asset loading and initialization
 */

import Phaser from 'phaser';

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    console.log('[BootScene] Generating procedural assets...');
    
    // Create loading bar
    const width = this.cameras.main.width;
    const height = this.cameras.main.height;
    
    const progressBar = this.add.graphics();
    const progressBox = this.add.graphics();
    progressBox.fillStyle(0x222222, 0.8);
    progressBox.fillRect(width / 2 - 160, height / 2 - 25, 320, 50);
    
    const loadingText = this.add.text(width / 2, height / 2 - 50, 'Loading...', {
      font: '20px monospace',
      color: '#ffffff'
    });
    loadingText.setOrigin(0.5, 0.5);
    
    // Simulate asset generation progress
    let progress = 0;
    const progressInterval = setInterval(() => {
      progress += 0.1;
      progressBar.clear();
      progressBar.fillStyle(0xe94560, 1);
      progressBar.fillRect(width / 2 - 150, height / 2 - 15, 300 * progress, 30);
      
      if (progress >= 1) {
        clearInterval(progressInterval);
      }
    }, 50);
    
    // Generate placeholder textures programmatically
    this.generateTextures();
  }

  private generateTextures(): void {
    // Generate player sprite
    const playerGraphics = this.add.graphics();
    playerGraphics.fillStyle(0x3498db);
    playerGraphics.fillRect(0, 0, 16, 16);
    playerGraphics.generateTexture('player', 16, 16);
    playerGraphics.destroy();
    
    // Generate tile sprites
    const tileTypes = [
      { key: 'floor', color: 0x4a4a4a },
      { key: 'wall', color: 0x2c2c2c },
      { key: 'wall_top', color: 0x3d3d3d },
      { key: 'exit', color: 0x2ecc71 },
      { key: 'spikes', color: 0xe74c3c }
    ];
    
    tileTypes.forEach(({ key, color }) => {
      const graphics = this.add.graphics();
      graphics.fillStyle(color);
      graphics.fillRect(0, 0, 16, 16);
      graphics.generateTexture(key, 16, 16);
      graphics.destroy();
    });
    
    // Generate enemy sprites
    const enemyTypes = [
      { key: 'soldier', color: 0xe74c3c },
      { key: 'archer',  color: 0xf39c12 },
      { key: 'boss',    color: 0x9b59b6 }
    ];
    
    enemyTypes.forEach(({ key, color }) => {
      const graphics = this.add.graphics();
      graphics.fillStyle(color);
      graphics.fillRect(0, 0, 16, 16);
      graphics.generateTexture(key, 16, 16);
      graphics.destroy();
    });
    
    // Generate item sprites
    const itemTypes = [
      { key: 'health_potion', color: 0xe74c3c },
      { key: 'power_up',      color: 0xf1c40f },
      { key: 'key',           color: 0xf39c12 }
    ];
    
    itemTypes.forEach(({ key, color }) => {
      const graphics = this.add.graphics();
      graphics.fillStyle(color);
      graphics.fillCircle(8, 8, 6);
      graphics.generateTexture(key, 16, 16);
      graphics.destroy();
    });
  }

  create(): void {
    console.log('[BootScene] Assets loaded, transitioning to menu...');
    this.scene.start('MenuScene');
  }
}
