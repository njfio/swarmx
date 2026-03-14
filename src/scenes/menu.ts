/**
 * Menu Scene - Main menu with settings
 */

import Phaser from 'phaser';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
  }

  create(): void {
    const width = this.cameras.main.width;
    const height = this.cameras.main.height;
    
    // Background
    this.cameras.main.setBackgroundColor('#1a1a2e');
    
    // Title
    const title = this.add.text(width / 2, height * 0.2, 'NINJA DUNGEON RL', {
      font: 'bold 48px monospace',
      color: '#e94560',
      stroke: '#000000',
      strokeThickness: 4
    });
    title.setOrigin(0.5);
    
    // Subtitle
    const subtitle = this.add.text(width / 2, height * 0.3, 'Roguelike Dungeon Crawler with AI Learning', {
      font: '16px monospace',
      color: '#aaaaaa'
    });
    subtitle.setOrigin(0.5);
    
    // Menu options
    const menuItems = [
      { text: 'Start Game', action: () => this.startGame() },
      { text: 'AI Training Mode', action: () => this.startTraining() },
      { text: 'Load Game', action: () => this.loadGame() },
      { text: 'Settings', action: () => this.openSettings() }
    ];
    
    menuItems.forEach((item, index) => {
      const y = height * 0.45 + index * 50;
      const button = this.add.text(width / 2, y, item.text, {
        font: '24px monospace',
        color: '#ffffff',
        backgroundColor: '#333344',
        padding: { x: 20, y: 10 }
      });
      button.setOrigin(0.5);
      button.setInteractive({ useHandCursor: true });
      
      button.on('pointerover', () => {
        button.setColor('#e94560');
        button.setScale(1.1);
      });
      
      button.on('pointerout', () => {
        button.setColor('#ffffff');
        button.setScale(1);
      });
      
      button.on('pointerdown', item.action);
    });
    
    // Version info
    const version = this.add.text(width - 10, height - 10, 'v1.0.0', {
      font: '12px monospace',
      color: '#666666'
    });
    version.setOrigin(1, 1);
    
    // Controls hint
    const controls = this.add.text(width / 2, height - 30, 'WASD/Arrows: Move | J/Z: Attack | K/X: Special | I/C: Item', {
      font: '12px monospace',
      color: '#888888'
    });
    controls.setOrigin(0.5);
  }

  private startGame(): void {
    console.log('[MenuScene] Starting new game...');
    this.scene.start('GameScene', { 
      config: {
        difficulty: 'NORMAL',
        theme: 'CAVE',
        aiMode: false,
        debugMode: false
      }
    });
  }

  private startTraining(): void {
    console.log('[MenuScene] Starting AI training mode...');
    this.scene.start('GameScene', { 
      config: {
        difficulty: 'NORMAL',
        theme: 'CAVE',
        aiMode: true,
        debugMode: true
      }
    });
  }

  private loadGame(): void {
    console.log('[MenuScene] Loading saved game...');
    // TODO: Implement save game loading
    this.startGame();
  }

  private openSettings(): void {
    console.log('[MenuScene] Opening settings...');
    // TODO: Implement settings menu
  }
}
