/**
 * MenuScene
 * Main menu for mode selection
 */

import Phaser from 'phaser';
import { CONFIG } from '../config.js';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
  }
  
  create() {
    const centerX = CONFIG.CANVAS_WIDTH / 2;
    const centerY = CONFIG.CANVAS_HEIGHT / 2;
    
    // Background
    this.add.rectangle(centerX, centerY, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT, 0x0a0a1a);
    
    // Title
    this.add.text(centerX, 80, 'TETRIS × VAMPIRE SURVIVORS', {
      fontSize: '32px',
      fontFamily: 'Arial',
      color: '#e94560',
      fontStyle: 'bold'
    }).setOrigin(0.5);
    
    this.add.text(centerX, 120, 'AI Learning Edition', {
      fontSize: '18px',
      fontFamily: 'Arial',
      color: '#4ecca3'
    }).setOrigin(0.5);
    
    // Menu buttons
    const buttonStyle = {
      fontSize: '24px',
      fontFamily: 'Arial',
      color: '#ffffff',
      backgroundColor: '#e94560',
      padding: { x: 30, y: 15 }
    };
    
    // Train AI button
    const trainBtn = this.add.text(centerX, 220, 'Train AI', buttonStyle)
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => trainBtn.setStyle({ backgroundColor: '#ff6b6b' }))
      .on('pointerout', () => trainBtn.setStyle({ backgroundColor: '#e94560' }))
      .on('pointerdown', () => this.startGame('train'));
    
    // Watch AI button
    const watchBtn = this.add.text(centerX, 300, 'Watch AI', buttonStyle)
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => watchBtn.setStyle({ backgroundColor: '#ff6b6b' }))
      .on('pointerout', () => watchBtn.setStyle({ backgroundColor: '#e94560' }))
      .on('pointerdown', () => this.startGame('watch'));
    
    // Play button
    const playBtn = this.add.text(centerX, 380, 'Play', buttonStyle)
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => playBtn.setStyle({ backgroundColor: '#ff6b6b' }))
      .on('pointerout', () => playBtn.setStyle({ backgroundColor: '#e94560' }))
      .on('pointerdown', () => this.startGame('play'));
    
    // Instructions
    this.add.text(centerX, 480, 'Tetrominoes fall from the top. Clear lines to damage enemies!\nEach piece type has a unique weapon effect.', {
      fontSize: '14px',
      fontFamily: 'Arial',
      color: '#888888',
      align: 'center'
    }).setOrigin(0.5);
    
    // Controls info
    this.add.text(centerX, 540, 'Controls: ←→ Move | ↑ Rotate | ↓ Soft Drop | Space Hard Drop | C Hold', {
      fontSize: '12px',
      fontFamily: 'Arial',
      color: '#666666',
      align: 'center'
    }).setOrigin(0.5);
    
    // Decorative elements
    this.drawDecorations();
  }
  
  drawDecorations() {
    const graphics = this.add.graphics();
    
    // Draw some decorative tetris pieces
    const pieces = [
      { x: 100, y: 200, color: 0x00ffff },  // I
      { x: 700, y: 250, color: 0xffff00 },  // O
      { x: 150, y: 400, color: 0xff00ff },  // T
      { x: 650, y: 350, color: 0x00ff00 },  // S
    ];
    
    pieces.forEach(p => {
      graphics.fillStyle(p.color, 0.3);
      graphics.fillRect(p.x, p.y, 20, 20);
      graphics.fillRect(p.x + 22, p.y, 20, 20);
      graphics.fillRect(p.x + 44, p.y, 20, 20);
    });
    
    // Draw enemy dots
    const enemies = [
      { x: 80, y: 300 },
      { x: 720, y: 150 },
      { x: 90, y: 500 },
      { x: 710, y: 450 },
    ];
    
    enemies.forEach(e => {
      graphics.fillStyle(0xff4444, 0.5);
      graphics.fillCircle(e.x, e.y, 15);
    });
  }
  
  startGame(mode) {
    // Update UI mode display
    document.getElementById('ai-mode').textContent = mode.toUpperCase();
    
    // Start game scene
    this.scene.start('GameScene', { mode, speed: mode === 'train' ? 10 : 1 });
  }
}
