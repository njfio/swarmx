/**
 * GameOverScene - Game over screen
 * 
 * Displays when the player dies, showing final score,
 * stats, and options to restart or return to menu.
 */

import Phaser from 'phaser';
import { GAME_CONFIG } from '../config/game.config';

/** Scene data from GameScene */
interface GameOverSceneData {
  score?: number;
  level?: number;
  highScore?: number;
}

export class GameOverScene extends Phaser.Scene {
  /** Final score from gameplay */
  private finalScore: number = 0;
  
  /** Level reached */
  private finalLevel: number = 1;
  
  /** High score from local storage */
  private highScore: number = 0;
  
  /** Whether this is a new high score */
  private isNewHighScore: boolean = false;

  constructor() {
    super({ key: 'GameOverScene' });
  }

  /**
   * Initialize scene with game data
   */
  init(data: GameOverSceneData): void {
    this.finalScore = data.score || 0;
    this.finalLevel = data.level || 1;
    
    // Load high score from local storage
    const savedHighScore = localStorage.getItem('ninjaGaiden_highScore');
    this.highScore = savedHighScore ? parseInt(savedHighScore, 10) : 0;
    
    // Check for new high score
    if (this.finalScore > this.highScore) {
      this.highScore = this.finalScore;
      this.isNewHighScore = true;
      localStorage.setItem('ninjaGaiden_highScore', this.highScore.toString());
    }
  }

  /**
   * Create game over screen
   */
  create(): void {
    const { width, height } = GAME_CONFIG;
    const centerX = width / 2;
    const centerY = height / 2;

    // Background
    this.createBackground();

    // Game Over text
    this.createGameOverText(centerX, 80);

    // Stats display
    this.createStatsDisplay(centerX, centerY - 40);

    // New high score notification
    if (this.isNewHighScore) {
      this.createNewHighScoreNotification(centerX, centerY + 60);
    }

    // Buttons
    this.createButtons(centerX, height - 80);

    // Fade in
    this.cameras.main.fadeIn(500, 0, 0, 0);
  }

  /**
   * Create background
   */
  private createBackground(): void {
    const { width, height } = GAME_CONFIG;

    // Dark red gradient
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x2a1a1a, 0x2a1a1a, 0x1a1a2e, 0x1a1a2e, 1);
    bg.fillRect(0, 0, width, height);

    // Animated particles (souls fading away)
    const particles = this.add.particles(0, 0, 'particle_red', {
      x: { min: 0, max: width },
      y: height + 10,
      speedY: { min: -50, max: -100 },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 0.5, end: 0 },
      lifespan: 3000,
      frequency: 200,
      quantity: 1,
    });
  }

  /**
   * Create game over text
   */
  private createGameOverText(x: number, y: number): void {
    // Main "GAME OVER" text
    const gameOverText = this.add.text(x, y, 'GAME OVER', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '36px',
      color: '#ff4444',
      stroke: '#000000',
      strokeThickness: 6,
    }).setOrigin(0.5);

    // Pulsing effect
    this.tweens.add({
      targets: gameOverText,
      alpha: { from: 1, to: 0.7 },
      scale: { from: 1, to: 1.05 },
      duration: 1000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Subtitle
    this.add.text(x, y + 40, 'THE SHADOW FALLS...', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#888888',
    }).setOrigin(0.5);
  }

  /**
   * Create stats display
   */
  private createStatsDisplay(x: number, y: number): void {
    // Stats container background
    const statsBg = this.add.graphics();
    statsBg.fillStyle(0x000000, 0.5);
    statsBg.fillRoundedRect(x - 150, y - 60, 300, 120, 10);
    statsBg.lineStyle(2, 0x4a4a6a, 1);
    statsBg.strokeRoundedRect(x - 150, y - 60, 300, 120, 10);

    // Score
    this.add.text(x, y - 30, 'FINAL SCORE', {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#888888',
    }).setOrigin(0.5);

    this.add.text(x, y - 10, this.finalScore.toString().padStart(8, '0'), {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '24px',
      color: '#ffd700',
    }).setOrigin(0.5);

    // Level reached
    this.add.text(x, y + 25, `LEVEL REACHED: ${this.finalLevel}`, {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#aaaaaa',
    }).setOrigin(0.5);

    // High score
    this.add.text(x, y + 45, `HIGH SCORE: ${this.highScore.toString().padStart(8, '0')}`, {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#666666',
    }).setOrigin(0.5);
  }

  /**
   * Create new high score notification
   */
  private createNewHighScoreNotification(x: number, y: number): void {
    const newText = this.add.text(x, y, '★ NEW HIGH SCORE! ★', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '16px',
      color: '#ffff00',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0.5);

    // Flashing effect
    this.tweens.add({
      targets: newText,
      alpha: { from: 1, to: 0.5 },
      duration: 500,
      yoyo: true,
      repeat: -1,
    });

    // Scale pop effect
    newText.setScale(0);
    this.tweens.add({
      targets: newText,
      scale: { from: 0, to: 1 },
      duration: 500,
      ease: 'Back.easeOut',
    });
  }

  /**
   * Create menu buttons
   */
  private createButtons(x: number, y: number): void {
    // Retry button
    this.createButton(x - 110, y, 'RETRY', () => this.restartGame());
    
    // Menu button
    this.createButton(x + 110, y, 'MENU', () => this.returnToMenu());
  }

  /**
   * Create a single button
   */
  private createButton(
    x: number,
    y: number,
    text: string,
    callback: () => void
  ): void {
    const container = this.add.container(x, y);

    // Button background
    const bg = this.add.graphics();
    bg.fillStyle(0x4a4a6a, 1);
    bg.fillRoundedRect(-60, -20, 120, 40, 8);
    bg.lineStyle(2, 0x6a6a8a, 1);
    bg.strokeRoundedRect(-60, -20, 120, 40, 8);
    container.add(bg);

    // Button text
    const label = this.add.text(0, 0, text, {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '14px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(label);

    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 120, 40, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);

    // Hover effects
    hitArea.on('pointerover', () => {
      bg.clear();
      bg.fillStyle(0x6a6a8a, 1);
      bg.fillRoundedRect(-60, -20, 120, 40, 8);
      bg.lineStyle(2, 0x8a8aaa, 1);
      bg.strokeRoundedRect(-60, -20, 120, 40, 8);
      label.setColor('#ffd700');
      this.tweens.add({
        targets: container,
        scaleX: 1.1,
        scaleY: 1.1,
        duration: 100,
      });
    });

    hitArea.on('pointerout', () => {
      bg.clear();
      bg.fillStyle(0x4a4a6a, 1);
      bg.fillRoundedRect(-60, -20, 120, 40, 8);
      bg.lineStyle(2, 0x6a6a8a, 1);
      bg.strokeRoundedRect(-60, -20, 120, 40, 8);
      label.setColor('#ffffff');
      this.tweens.add({
        targets: container,
        scaleX: 1,
        scaleY: 1,
        duration: 100,
      });
    });

    hitArea.on('pointerdown', callback);

    // Keyboard shortcuts
    if (text === 'RETRY' && this.input.keyboard) {
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER).on('down', callback);
    }
    if (text === 'MENU' && this.input.keyboard) {
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', callback);
    }
  }

  /**
   * Restart the game
   */
  private restartGame(): void {
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('GameScene', { aiEnabled: false });
    });
  }

  /**
   * Return to main menu
   */
  private returnToMenu(): void {
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('MenuScene');
    });
  }
}
