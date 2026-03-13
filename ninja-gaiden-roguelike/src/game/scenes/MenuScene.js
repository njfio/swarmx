import Phaser from 'phaser';
import { GameConfig } from '../config';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
    this.selectedMode = GameConfig.modes.MANUAL;
    
    // Bind shutdown handler for cleanup
    this.events.once('shutdown', this.onShutdown, this);
    this.events.once('destroy', this.onDestroy, this);
  }

  create() {
    const centerX = GameConfig.width / 2;
    const centerY = GameConfig.height / 2;

    // Background
    this.cameras.main.setBackgroundColor(GameConfig.backgroundColor);
    
    // Animated background effect
    this.createBackgroundEffect();

    // Title
    this.add.text(centerX, 80, 'NINJA GAIDEN', {
      fontSize: '56px',
      fontFamily: 'monospace',
      color: '#e94560',
      stroke: '#000',
      strokeThickness: 6
    }).setOrigin(0.5);

    this.add.text(centerX, 130, 'ROGUELIKE', {
      fontSize: '32px',
      fontFamily: 'monospace',
      color: '#4ecdc4',
      stroke: '#000',
      strokeThickness: 4
    }).setOrigin(0.5);

    // Subtitle
    this.add.text(centerX, 180, 'AI Edition', {
      fontSize: '20px',
      fontFamily: 'monospace',
      color: '#ffd93d'
    }).setOrigin(0.5);

    // Menu buttons
    this.createButton(centerX, 280, 'PLAY (Manual)', () => {
      this.startGame(GameConfig.modes.MANUAL);
    });

    this.createButton(centerX, 340, 'AI PLAY', () => {
      this.startGame(GameConfig.modes.AI_PLAY);
    });

    this.createButton(centerX, 400, 'AI TRAIN', () => {
      this.scene.start('TrainingScene');
    });

    // Controls info
    this.add.text(centerX, 480, 'CONTROLS', {
      fontSize: '16px',
      fontFamily: 'monospace',
      color: '#fff'
    }).setOrigin(0.5);

    const controls = [
      'Arrow Keys / WASD - Move',
      'Space - Jump (Double Jump available)',
      'X - Attack',
      'Z - Special Ability',
      'M - Toggle AI Mode',
      'P - Pause',
      'R - Reset (when dead)'
    ];

    controls.forEach((text, index) => {
      this.add.text(centerX, 510 + index * 18, text, {
        fontSize: '12px',
        fontFamily: 'monospace',
        color: '#aaa'
      }).setOrigin(0.5);
    });

    // Version info
    this.add.text(GameConfig.width - 10, GameConfig.height - 10, 'v1.0.0', {
      fontSize: '10px',
      fontFamily: 'monospace',
      color: '#666'
    }).setOrigin(1, 1);

    // Check for saved AI model
    this.checkSavedModel(centerX);
  }

  createBackgroundEffect() {
    // Create animated ninja stars in background
    this.backgroundParticles = this.add.particles(0, 0, 'ninja_star', {
      x: { min: 0, max: GameConfig.width },
      y: { min: 0, max: GameConfig.height },
      scale: { start: 0.3, end: 0.1 },
      alpha: { start: 0.3, end: 0 },
      rotate: { start: 0, end: 360 },
      lifespan: 5000,
      frequency: 200,
      blendMode: 'ADD'
    });
  }

  createButton(x, y, text, callback) {
    const button = this.add.text(x, y, text, {
      fontSize: '24px',
      fontFamily: 'monospace',
      color: '#fff',
      backgroundColor: '#e94560',
      padding: { x: 20, y: 10 }
    }).setOrigin(0.5);

    button.setInteractive({ useHandCursor: true });

    button.on('pointerover', () => {
      button.setStyle({ backgroundColor: '#ff6b81' });
      button.setScale(1.05);
    });

    button.on('pointerout', () => {
      button.setStyle({ backgroundColor: '#e94560' });
      button.setScale(1);
    });

    button.on('pointerdown', () => {
      button.setStyle({ backgroundColor: '#c73e54' });
      callback();
    });

    return button;
  }

  startGame(mode) {
    this.scene.start('GameScene', { mode: mode });
  }

  async checkSavedModel(x) {
    try {
      const savedModel = localStorage.getItem('ninja_gaiden_ai_model');
      if (savedModel) {
        this.add.text(x, 450, 'AI Model: Loaded', {
          fontSize: '14px',
          fontFamily: 'monospace',
          color: '#4ecdc4'
        }).setOrigin(0.5);
      }
    } catch (error) {
      console.log('No saved AI model found');
    }
  }

  /**
   * Handle scene shutdown - cleanup resources
   */
  onShutdown() {
    console.log('MenuScene: Shutdown - cleaning up resources');
    
    // Stop background particle effect
    if (this.backgroundParticles) {
      this.backgroundParticles.stop();
      this.backgroundParticles.destroy();
      this.backgroundParticles = null;
    }
  }

  /**
   * Handle scene destroy - full cleanup
   */
  onDestroy() {
    console.log('MenuScene: Destroy - full cleanup');
    
    // Ensure particles are cleaned up
    if (this.backgroundParticles) {
      this.backgroundParticles.destroy();
      this.backgroundParticles = null;
    }
  }
}
