import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';
import { AudioManager } from '../utils/AudioManager.js';

/**
 * GameOverScene - End game screen with score and replay options
 */
export class GameOverScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameOverScene' });
  }

  init(data) {
    this.finalScore = data.score || 0;
    this.finalLevel = data.level || 1;
    
    // Initialize audio manager (get from registry or create new)
    this.audioManager = this.registry.get('audioManager');
    if (!this.audioManager) {
      this.audioManager = new AudioManager(this);
      this.registry.set('audioManager', this.audioManager);
    }
  }

  create() {
    // Initialize audio
    this.input.once('pointerdown', () => {
      this.audioManager.init();
    });
    
    if (!this.audioManager.initialized) {
      this.audioManager.init();
    }
    
    // Background
    this.cameras.main.setBackgroundColor('#0f380f');

    // Animated background
    this.createBackground();

    // Game Over text
    this.add.text(GAME_WIDTH / 2, 120, 'GAME OVER', {
      fontSize: '48px',
      color: '#ff6b6b',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5);

    // Score display
    this.add.text(GAME_WIDTH / 2, 220, 'FINAL SCORE', {
      fontSize: '24px',
      color: '#8bac0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    this.add.text(GAME_WIDTH / 2, 270, this.finalScore.toString(), {
      fontSize: '48px',
      color: '#4ecca3',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5);

    // Level reached
    this.add.text(GAME_WIDTH / 2, 340, `Level Reached: ${this.finalLevel}`, {
      fontSize: '20px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // High score check (from localStorage)
    this.checkHighScore();

    // Menu buttons
    this.createButton(GAME_WIDTH / 2 - 120, 450, 'PLAY AGAIN', () => {
      this.scene.start('PlayScene');
    });

    this.createButton(GAME_WIDTH / 2 + 120, 450, 'MAIN MENU', () => {
      this.scene.start('MenuScene');
    });

    // AI Train button
    this.createButton(GAME_WIDTH / 2, 520, 'AI TRAIN', () => {
      this.scene.start('AITrainScene');
    });

    // Animated score counter
    this.animateScore();
  }

  createBackground() {
    // Floating particles
    for (let i = 0; i < 20; i++) {
      const x = Phaser.Math.Between(0, GAME_WIDTH);
      const y = Phaser.Math.Between(0, GAME_HEIGHT);
      const particle = this.add.circle(x, y, Phaser.Math.Between(2, 5), 0x306230, 0.5);

      this.tweens.add({
        targets: particle,
        y: y - 100,
        alpha: 0,
        duration: Phaser.Math.Between(2000, 4000),
        repeat: -1,
        delay: Phaser.Math.Between(0, 2000)
      });
    }
  }

  createButton(x, y, text, callback) {
    const bg = this.add.rectangle(x, y, 180, 50, 0x306230)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => {
        bg.setFillStyle(0x4ecca3);
        textObj.setColor('#0f380f');
        this.audioManager.playSFX('button');
      })
      .on('pointerout', () => {
        bg.setFillStyle(0x306230);
        textObj.setColor('#9bbc0f');
      })
      .on('pointerdown', () => {
        this.audioManager.playSFX('menuSelect');
        callback();
      });

    const textObj = this.add.text(x, y, text, {
      fontSize: '18px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Pulse animation
    this.tweens.add({
      targets: [bg, textObj],
      scaleX: 1.05,
      scaleY: 1.05,
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    return bg;
  }

  checkHighScore() {
    const storageKey = 'pitfall_bubble_highscore';
    let highScore = parseInt(localStorage.getItem(storageKey) || '0');

    if (this.finalScore > highScore) {
      highScore = this.finalScore;
      localStorage.setItem(storageKey, highScore.toString());

      // New high score celebration
      this.add.text(GAME_WIDTH / 2, 390, '🎉 NEW HIGH SCORE! 🎉', {
        fontSize: '24px',
        color: '#ffd700',
        fontFamily: 'monospace',
        fontStyle: 'bold'
      }).setOrigin(0.5);

      // Flash effect
      this.cameras.main.flash(500, 255, 215, 0);
    } else {
      this.add.text(GAME_WIDTH / 2, 390, `High Score: ${highScore}`, {
        fontSize: '18px',
        color: '#8bac0f',
        fontFamily: 'monospace'
      }).setOrigin(0.5);
    }
  }

  animateScore() {
    // Create score display that counts up
    const scoreDisplay = this.add.text(GAME_WIDTH / 2, 270, '0', {
      fontSize: '48px',
      color: '#4ecca3',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5).setAlpha(0);

    // Fade in effect
    this.tweens.add({
      targets: scoreDisplay,
      alpha: 1,
      duration: 1000,
      ease: 'Power2'
    });
  }
}

export default GameOverScene;