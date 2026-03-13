/**
 * MenuScene - Main menu screen
 * 
 * Displays the game title, menu options, and allows the player
 * to start a new game, view AI dashboard, or adjust settings.
 */

import Phaser from 'phaser';
import { GAME_CONFIG, VISUAL } from '../config/game.config';

export class MenuScene extends Phaser.Scene {
  /** Whether AI control is enabled */
  private aiEnabled: boolean = false;
  
  /** Menu container */
  private menuContainer!: Phaser.GameObjects.Container;
  
  /** Title text */
  private titleText!: Phaser.GameObjects.Text;
  
  /** Menu buttons */
  private buttons: Phaser.GameObjects.Container[] = [];

  constructor() {
    super({ key: 'MenuScene' });
  }

  /**
   * Create the menu scene
   */
  create(): void {
    const { width, height } = GAME_CONFIG;
    const centerX = width / 2;
    const centerY = height / 2;

    // Background
    this.createBackground();

    // Title
    this.createTitle(centerX, 80);

    // Menu buttons
    this.createMenuButtons(centerX, centerY);

    // Controls hint
    this.createControlsHint(centerX, height - 30);

    // Version info
    this.createVersionInfo(width - 10, height - 10);

    // Fade in effect
    this.cameras.main.fadeIn(500, 0, 0, 0);
  }

  /**
   * Create animated background
   */
  private createBackground(): void {
    const { width, height } = GAME_CONFIG;

    // Gradient background
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x1a1a2e, 0x1a1a2e, 0x16213e, 0x16213e, 1);
    bg.fillRect(0, 0, width, height);

    // Animated particles (stars/dust)
    const particles = this.add.particles(0, 0, 'particle_white', {
      x: { min: 0, max: width },
      y: { min: 0, max: height },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 0.3, end: 0 },
      lifespan: 4000,
      frequency: 100,
      quantity: 1,
    });
  }

  /**
   * Create the game title
   */
  private createTitle(x: number, y: number): void {
    // Main title
    this.titleText = this.add.text(x, y, 'NINJA GAIDEN', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '32px',
      color: '#ff6b6b',
      stroke: '#000000',
      strokeThickness: 4,
      shadow: {
        offsetX: 3,
        offsetY: 3,
        color: '#000000',
        blur: 0,
        fill: true,
      },
    }).setOrigin(0.5);

    // Subtitle
    this.add.text(x, y + 45, 'ROGUELIKE DUNGEON CRAWLER', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '10px',
      color: '#ffd700',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // Animated title effect
    this.tweens.add({
      targets: this.titleText,
      y: y + 5,
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  /**
   * Create menu buttons
   */
  private createMenuButtons(x: number, y: number): void {
    const buttonData = [
      { text: 'START GAME', callback: () => this.startGame(false) },
      { text: 'AI PLAY MODE', callback: () => this.startGame(true) },
      { text: 'AI DASHBOARD', callback: () => this.showAIDashboard() },
      { text: 'SETTINGS', callback: () => this.showSettings() },
      { text: 'CONTROLS', callback: () => this.showControls() },
    ];

    buttonData.forEach((data, index) => {
      const buttonY = y + index * 50;
      const button = this.createButton(x, buttonY, data.text, data.callback);
      this.buttons.push(button);
    });
  }

  /**
   * Create a single menu button
   */
  private createButton(
    x: number,
    y: number,
    text: string,
    callback: () => void
  ): Phaser.GameObjects.Container {
    const container = this.add.container(x, y);

    // Button background
    const bg = this.add.graphics();
    bg.fillStyle(0x4a4a6a, 1);
    bg.fillRoundedRect(-100, -20, 200, 40, 8);
    bg.lineStyle(2, 0x6a6a8a, 1);
    bg.strokeRoundedRect(-100, -20, 200, 40, 8);
    container.add(bg);

    // Button text
    const label = this.add.text(0, 0, text, {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(label);

    // Make interactive
    const hitArea = this.add.rectangle(0, 0, 200, 40, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);

    // Hover effects
    hitArea.on('pointerover', () => {
      bg.clear();
      bg.fillStyle(0x6a6a8a, 1);
      bg.fillRoundedRect(-100, -20, 200, 40, 8);
      bg.lineStyle(2, 0x8a8aaa, 1);
      bg.strokeRoundedRect(-100, -20, 200, 40, 8);
      label.setColor('#ffd700');
      this.tweens.add({
        targets: container,
        scaleX: 1.05,
        scaleY: 1.05,
        duration: 100,
      });
    });

    hitArea.on('pointerout', () => {
      bg.clear();
      bg.fillStyle(0x4a4a6a, 1);
      bg.fillRoundedRect(-100, -20, 200, 40, 8);
      bg.lineStyle(2, 0x6a6a8a, 1);
      bg.strokeRoundedRect(-100, -20, 200, 40, 8);
      label.setColor('#ffffff');
      this.tweens.add({
        targets: container,
        scaleX: 1,
        scaleY: 1,
        duration: 100,
      });
    });

    hitArea.on('pointerdown', callback);

    return container;
  }

  /**
   * Create controls hint at bottom
   */
  private createControlsHint(x: number, y: number): void {
    this.add.text(x, y, 'ARROWS: Move | SPACE: Jump | Z: Attack | X: Shuriken | A: Toggle AI', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#666666',
    }).setOrigin(0.5);
  }

  /**
   * Create version info
   */
  private createVersionInfo(x: number, y: number): void {
    this.add.text(x, y, 'v1.0.0', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#444444',
    }).setOrigin(1, 1);
  }

  /**
   * Start the game
   */
  private startGame(useAI: boolean): void {
    this.aiEnabled = useAI;
    
    // Use scene manager for transition
    EventBus.emit('scene:transition', {
      to: 'GameScene',
      data: { aiEnabled: useAI },
      effect: 'fade',
      duration: 500,
    });
  }

  /**
   * Show AI dashboard
   */
  private showAIDashboard(): void {
    EventBus.emit('scene:transition', {
      to: 'AIDashboardScene',
      effect: 'fade',
      duration: 300,
    });
  }

  /**
   * Show controls overlay
   */
  private showControls(): void {
    // TODO: Implement controls overlay
    console.log('Controls overlay not yet implemented');
  }
  
  /**
   * Show settings menu
   */
  private showSettings(): void {
    EventBus.emit('scene:transition', {
      to: 'SettingsScene',
      effect: 'fade',
      duration: 300,
    });
  }
  
  /**
   * Show settings menu
   */
  private showSettings(): void {
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('SettingsScene');
    });
  }
}
