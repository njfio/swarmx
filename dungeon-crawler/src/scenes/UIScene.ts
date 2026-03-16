/**
 * @module UIScene
 * @description UI overlay scene for pause menu and settings.
 * 
 * This scene provides:
 * - Pause menu with resume, settings, main menu, and quit options
 * - Settings panel with sound, volume, and debug mode controls
 * - Keyboard shortcuts for quick navigation
 * 
 * @example
 * // Launch UI scene over game scene
 * this.scene.launch('UIScene', { paused: true });
 */
import Phaser from 'phaser';

/**
 * @class UIScene
 * @extends Phaser.Scene
 * @description Overlay UI scene for game menus and settings.
 */
export class UIScene extends Phaser.Scene {
  /** @private Whether the pause menu is displayed */
  private isPaused: boolean = false;

  /**
   * @constructor
   * @description Initializes UIScene with key 'UIScene'
   */
  constructor() {
    super({ key: 'UIScene' });
  }

  /**
   * @method init
   * @description Initializes scene with pause state.
   * @param {Object} data - Scene initialization data
   * @param {boolean} data.paused - Whether to show pause menu
   * @returns {void}
   */
  init(data: { paused?: boolean }): void {
    this.isPaused = data?.paused || false;
  }

  /**
   * @method create
   * @description Creates the UI elements based on scene state.
   * @returns {void}
   */
  create(): void {
    if (this.isPaused) {
      this.createPauseMenu();
    }
  }

  /**
   * @method createPauseMenu
   * @private
   * @description Creates the pause menu overlay with buttons.
   * @returns {void}
   */
  private createPauseMenu(): void {
    const { width, height } = this.cameras.main;

    // Semi-transparent overlay
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.7);
    overlay.setInteractive();

    // Menu panel
    const panel = this.add.rectangle(width / 2, height / 2, 400, 350, 0x2a2a4a);
    panel.setStrokeStyle(2, 0x667eea);

    // Title
    const title = this.add.text(width / 2, height / 2 - 130, 'PAUSED', {
      font: 'bold 36px monospace',
      color: '#667eea',
    });
    title.setOrigin(0.5, 0.5);

    // Resume button
    this.createButton(width / 2, height / 2 - 50, 'Resume', () => {
      this.resumeGame();
    });

    // Settings button
    this.createButton(width / 2, height / 2 + 10, 'Settings', () => {
      this.showSettings();
    });

    // Menu button
    this.createButton(width / 2, height / 2 + 70, 'Main Menu', () => {
      this.returnToMenu();
    });

    // Quit button
    this.createButton(width / 2, height / 2 + 130, 'Quit Game', () => {
      this.quitGame();
    });

    // ESC to resume
    this.input.keyboard?.on('keydown-ESC', () => {
      this.resumeGame();
    });
  }

  /**
   * @method createButton
   * @private
   * @description Creates a styled interactive button.
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {string} text - Button label
   * @param {Function} callback - Click handler
   * @returns {Phaser.GameObjects.Text} The created button
   */
  private createButton(
    x: number,
    y: number,
    text: string,
    callback: () => void
  ): Phaser.GameObjects.Text {
    const button = this.add.text(x, y, text, {
      font: '20px monospace',
      color: '#ffffff',
      padding: { x: 30, y: 10 },
      backgroundColor: '#4a4a6a',
    });
    button.setOrigin(0.5, 0.5);
    button.setInteractive({ useHandCursor: true });

    button.on('pointerover', () => {
      button.setBackgroundColor('#667eea');
      button.setScale(1.05);
    });

    button.on('pointerout', () => {
      button.setBackgroundColor('#4a4a6a');
      button.setScale(1);
    });

    button.on('pointerdown', callback);

    return button;
  }

  /**
   * @method resumeGame
   * @private
   * @description Resumes the game and closes the UI scene.
   * @returns {void}
   */
  private resumeGame(): void {
    this.scene.stop();
    this.scene.resume('GameScene');
  }

  /**
   * @method showSettings
   * @private
   * @description Displays the settings panel with configuration options.
   * @returns {void}
   */
  private showSettings(): void {
    const { width, height } = this.cameras.main;

    // Create settings overlay
    const settingsOverlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.9);
    settingsOverlay.setInteractive();
    settingsOverlay.setDepth(10);

    // Settings panel
    const settingsPanel = this.add.rectangle(width / 2, height / 2, 450, 400, 0x2a2a4a);
    settingsPanel.setStrokeStyle(2, 0x667eea);
    settingsPanel.setDepth(11);

    // Title
    const settingsTitle = this.add.text(width / 2, height / 2 - 160, 'SETTINGS', {
      font: 'bold 28px monospace',
      color: '#667eea',
    });
    settingsTitle.setOrigin(0.5, 0.5);
    settingsTitle.setDepth(12);

    // Get current config
    const gameConfig = this.registry.get('gameConfig');

    // Sound toggle
    const soundLabel = this.add.text(width / 2 - 120, height / 2 - 80, 'Sound:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    soundLabel.setDepth(12);

    const soundValue = this.add.text(
      width / 2 + 80,
      height / 2 - 80,
      gameConfig.soundEnabled ? 'ON' : 'OFF',
      {
        font: '18px monospace',
        color: gameConfig.soundEnabled ? '#44ff44' : '#ff4444',
      }
    );
    soundValue.setDepth(12);
    soundValue.setInteractive({ useHandCursor: true });
    soundValue.on('pointerdown', () => {
      gameConfig.soundEnabled = !gameConfig.soundEnabled;
      soundValue.setText(gameConfig.soundEnabled ? 'ON' : 'OFF');
      soundValue.setColor(gameConfig.soundEnabled ? '#44ff44' : '#ff4444');
      this.registry.set('gameConfig', gameConfig);
    });

    // Music volume label
    const musicLabel = this.add.text(width / 2 - 120, height / 2 - 20, 'Music Volume:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    musicLabel.setDepth(12);

    const musicValue = this.add.text(
      width / 2 + 80,
      height / 2 - 20,
      `${Math.round(gameConfig.musicVolume * 100)}%`,
      {
        font: '18px monospace',
        color: '#667eea',
      }
    );
    musicValue.setDepth(12);

    // SFX volume label
    const sfxLabel = this.add.text(width / 2 - 120, height / 2 + 40, 'SFX Volume:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    sfxLabel.setDepth(12);

    const sfxValue = this.add.text(
      width / 2 + 80,
      height / 2 + 40,
      `${Math.round(gameConfig.sfxVolume * 100)}%`,
      {
        font: '18px monospace',
        color: '#667eea',
      }
    );
    sfxValue.setDepth(12);

    // Debug mode toggle
    const debugLabel = this.add.text(width / 2 - 120, height / 2 + 100, 'Debug Mode:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    debugLabel.setDepth(12);

    const debugValue = this.add.text(
      width / 2 + 80,
      height / 2 + 100,
      gameConfig.debugMode ? 'ON' : 'OFF',
      {
        font: '18px monospace',
        color: gameConfig.debugMode ? '#44ff44' : '#ff4444',
      }
    );
    debugValue.setDepth(12);
    debugValue.setInteractive({ useHandCursor: true });
    debugValue.on('pointerdown', () => {
      gameConfig.debugMode = !gameConfig.debugMode;
      debugValue.setText(gameConfig.debugMode ? 'ON' : 'OFF');
      debugValue.setColor(gameConfig.debugMode ? '#44ff44' : '#ff4444');
      this.registry.set('gameConfig', gameConfig);
    });

    // Close button
    const closeBtn = this.add.text(width / 2, height / 2 + 160, 'Press ESC to close', {
      font: '16px monospace',
      color: '#aaaaaa',
    });
    closeBtn.setOrigin(0.5, 0.5);
    closeBtn.setDepth(12);

    // Collect all settings UI elements for cleanup
    const settingsElements = [
      settingsOverlay, settingsPanel, settingsTitle,
      soundLabel, soundValue, musicLabel, musicValue,
      sfxLabel, sfxValue, debugLabel, debugValue, closeBtn
    ];

    // Close settings handler
    const closeSettings = () => {
      settingsElements.forEach(element => element.destroy());
    };

    this.input.keyboard?.once('keydown-ESC', closeSettings);
    settingsOverlay.on('pointerdown', closeSettings);
  }

  /**
   * @method returnToMenu
   * @private
   * @description Returns to the main menu scene.
   * @returns {void}
   */
  private returnToMenu(): void {
    this.scene.stop('GameScene');
    this.scene.start('MenuScene');
  }

  /**
   * @method quitGame
   * @private
   * @description Quits the game (returns to menu in web environment).
   * @returns {void}
   */
  private quitGame(): void {
    // In a web environment, we can't really quit, so just go to menu
    this.returnToMenu();
  }
}
