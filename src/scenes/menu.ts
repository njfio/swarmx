/**
 * Ninja Dungeon RL - Menu Scene
 * 
 * Main menu with options for starting game, loading saves,
 * accessing settings, and starting AI training mode.
 */

import Phaser from 'phaser';
import { MenuSceneData, GameConfig, DEFAULT_GAME_CONFIG, Difficulty, DungeonTheme } from '@types/index';

// Menu options
enum MenuOption {
  NEW_GAME = 0,
  LOAD_GAME = 1,
  TRAINING = 2,
  SETTINGS = 3,
  CREDITS = 4
}

// Menu option labels
const MENU_LABELS = [
  'New Game',
  'Load Game',
  'AI Training',
  'Settings',
  'Credits'
];

export class MenuScene extends Phaser.Scene {
  private selectedOption: number = MenuOption.NEW_GAME;
  private menuItems: Phaser.GameObjects.Text[] = [];
  private cursor!: Phaser.GameObjects.Text;
  private settingsPanel!: Phaser.GameObjects.Container;
  private showSettings: boolean = false;
  
  // Settings state
  private currentDifficulty: string = 'NORMAL';
  private currentTheme: string = 'CAVE';
  private aiMode: boolean = false;
  
  constructor() {
    super({ key: 'MenuScene' });
  }
  
  /**
   * Create the menu scene
   */
  create(data: MenuSceneData): void {
    const { width, height } = this.cameras.main;
    
    // Create background
    this.createBackground();
    
    // Create title
    this.add.text(width / 2, 80, 'NINJA DUNGEON RL', {
      fontFamily: '"Courier New", monospace',
      fontSize: '48px',
      color: '#e94560',
      fontStyle: 'bold',
      stroke: '#0f3460',
      strokeThickness: 4
    }).setOrigin(0.5);
    
    // Subtitle
    this.add.text(width / 2, 130, 'A Roguelike with AI Learning', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#a0a0a0'
    }).setOrigin(0.5);
    
    // Create menu items
    this.createMenuItems();
    
    // Create cursor
    this.cursor = this.add.text(width / 2 - 120, 200, '▶', {
      fontFamily: '"Courier New", monospace',
      fontSize: '24px',
      color: '#e94560'
    }).setOrigin(0.5);
    
    // Create settings panel (hidden initially)
    this.createSettingsPanel();
    
    // Setup input
    this.setupInput();
    
    // Create ninja decoration
    this.createNinjaDecoration();
    
    // Version info
    this.add.text(width - 10, height - 10, 'v1.0.0', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: '#4a4a4a'
    }).setOrigin(1, 1);
    
    // Animate cursor
    this.tweens.add({
      targets: this.cursor,
      x: '+=10',
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }
  
  /**
   * Create animated background
   */
  private createBackground(): void {
    const { width, height } = this.cameras.main;
    
    // Gradient background
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x1a1a2e, 0x1a1a2e, 0x16213e, 0x16213e);
    bg.fillRect(0, 0, width, height);
    
    // Floating particles
    for (let i = 0; i < 20; i++) {
      const x = Phaser.Math.Between(0, width);
      const y = Phaser.Math.Between(0, height);
      const particle = this.add.circle(x, y, 2, 0xe94560, 0.3);
      
      this.tweens.add({
        targets: particle,
        y: y - 100,
        alpha: 0,
        duration: Phaser.Math.Between(3000, 6000),
        repeat: -1,
        delay: Phaser.Math.Between(0, 3000),
        onRepeat: () => {
          particle.x = Phaser.Math.Between(0, width);
          particle.y = Phaser.Math.Between(height / 2, height);
          particle.alpha = 0.3;
        }
      });
    }
  }
  
  /**
   * Create menu items
   */
  private createMenuItems(): void {
    const { width } = this.cameras.main;
    const startY = 200;
    const spacing = 50;
    
    MENU_LABELS.forEach((label, index) => {
      const text = this.add.text(width / 2 - 80, startY + index * spacing, label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '24px',
        color: index === this.selectedOption ? '#e94560' : '#a0a0a0'
      }).setOrigin(0, 0.5).setInteractive();
      
      // Hover effect
      text.on('pointerover', () => {
        this.selectedOption = index;
        this.updateMenuDisplay();
      });
      
      text.on('pointerdown', () => {
        this.selectedOption = index;
        this.confirmSelection();
      });
      
      this.menuItems.push(text);
    });
  }
  
  /**
   * Create settings panel
   */
  private createSettingsPanel(): void {
    const { width, height } = this.cameras.main;
    
    this.settingsPanel = this.add.container(width / 2, height / 2);
    
    // Panel background
    const panel = this.add.graphics();
    panel.fillStyle(0x16213e, 0.95);
    panel.fillRoundedRect(-200, -150, 400, 300, 10);
    panel.lineStyle(2, 0xe94560);
    panel.strokeRoundedRect(-200, -150, 400, 300, 10);
    this.settingsPanel.add(panel);
    
    // Title
    const title = this.add.text(0, -120, 'SETTINGS', {
      fontFamily: '"Courier New", monospace',
      fontSize: '24px',
      color: '#e94560',
      fontStyle: 'bold'
    }).setOrigin(0.5);
    this.settingsPanel.add(title);
    
    // Difficulty setting
    const diffLabel = this.add.text(-180, -70, 'Difficulty:', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#a0a0a0'
    });
    this.settingsPanel.add(diffLabel);
    
    const diffValue = this.add.text(80, -70, this.currentDifficulty, {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#e94560'
    }).setInteractive();
    diffValue.on('pointerdown', () => this.cycleDifficulty());
    this.settingsPanel.add(diffValue);
    
    // Theme setting
    const themeLabel = this.add.text(-180, -30, 'Theme:', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#a0a0a0'
    });
    this.settingsPanel.add(themeLabel);
    
    const themeValue = this.add.text(80, -30, this.currentTheme, {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#e94560'
    }).setInteractive();
    themeValue.on('pointerdown', () => this.cycleTheme());
    this.settingsPanel.add(themeValue);
    
    // AI Mode toggle
    const aiLabel = this.add.text(-180, 10, 'AI Mode:', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: '#a0a0a0'
    });
    this.settingsPanel.add(aiLabel);
    
    const aiValue = this.add.text(80, 10, this.aiMode ? 'ON' : 'OFF', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: this.aiMode ? '#00ff00' : '#ff0000'
    }).setInteractive();
    aiValue.on('pointerdown', () => {
      this.aiMode = !this.aiMode;
      aiValue.setText(this.aiMode ? 'ON' : 'OFF');
      aiValue.setColor(this.aiMode ? '#00ff00' : '#ff0000');
    });
    this.settingsPanel.add(aiValue);
    
    // Instructions
    this.add.text(0, 100, 'Arrow keys to navigate\nEnter/Space to select\nEscape to go back', {
      fontFamily: '"Courier New", monospace',
      fontSize: '14px',
      color: '#4a4a4a',
      align: 'center'
    }).setOrigin(0.5);
    
    this.settingsPanel.setVisible(false);
  }
  
  /**
   * Setup keyboard input
   */
  private setupInput(): void {
    // Arrow key navigation
    this.input.keyboard!.on('keydown-UP', () => {
      if (!this.showSettings) {
        this.selectedOption = (this.selectedOption - 1 + MENU_LABELS.length) % MENU_LABELS.length;
        this.updateMenuDisplay();
      }
    });
    
    this.input.keyboard!.on('keydown-DOWN', () => {
      if (!this.showSettings) {
        this.selectedOption = (this.selectedOption + 1) % MENU_LABELS.length;
        this.updateMenuDisplay();
      }
    });
    
    // Confirm selection
    this.input.keyboard!.on('keydown-ENTER', () => this.confirmSelection());
    this.input.keyboard!.on('keydown-SPACE', () => this.confirmSelection());
    
    // Escape to go back/close settings
    this.input.keyboard!.on('keydown-ESC', () => {
      if (this.showSettings) {
        this.toggleSettings();
      }
    });
  }
  
  /**
   * Create ninja character decoration
   */
  private createNinjaDecoration(): void {
    const { width, height } = this.cameras.main;
    
    // Left ninja
    const ninja1 = this.add.sprite(80, height - 100, 'player');
    ninja1.setScale(3);
    ninja1.play('player_idle');
    
    // Right ninja (flipped)
    const ninja2 = this.add.sprite(width - 80, height - 100, 'player');
    ninja2.setScale(3);
    ninja2.setFlipX(true);
    ninja2.play('player_idle');
  }
  
  /**
   * Update menu display based on selection
   */
  private updateMenuDisplay(): void {
    const startY = 200;
    const spacing = 50;
    
    this.menuItems.forEach((item, index) => {
      item.setColor(index === this.selectedOption ? '#e94560' : '#a0a0a0');
    });
    
    this.cursor.y = startY + this.selectedOption * spacing;
  }
  
  /**
   * Confirm menu selection
   */
  private confirmSelection(): void {
    if (this.showSettings) {
      return;
    }
    
    switch (this.selectedOption) {
      case MenuOption.NEW_GAME:
        this.startNewGame();
        break;
      case MenuOption.LOAD_GAME:
        this.loadGame();
        break;
      case MenuOption.TRAINING:
        this.startTraining();
        break;
      case MenuOption.SETTINGS:
        this.toggleSettings();
        break;
      case MenuOption.CREDITS:
        this.showCredits();
        break;
    }
  }
  
  /**
   * Start a new game
   */
  private startNewGame(): void {
    const config: GameConfig = {
      ...DEFAULT_GAME_CONFIG,
      difficulty: this.currentDifficulty,
      theme: this.currentTheme,
      aiMode: this.aiMode
    };
    
    this.cameras.main.fade(500, 0, 0, 0, false, (_camera: any, progress: number) => {
      if (progress === 1) {
        this.scene.start('GameScene', { config, newGame: true });
      }
    });
  }
  
  /**
   * Load saved game
   */
  private loadGame(): void {
    // TODO: Implement save slot selection
    console.log('[Menu] Load game - not yet implemented');
  }
  
  /**
   * Start AI training mode
   */
  private startTraining(): void {
    this.cameras.main.fade(500, 0, 0, 0, false, (_camera: any, progress: number) => {
      if (progress === 1) {
        this.scene.start('TrainingScene', { resumeTraining: false });
      }
    });
  }
  
  /**
   * Toggle settings panel
   */
  private toggleSettings(): void {
    this.showSettings = !this.showSettings;
    this.settingsPanel.setVisible(this.showSettings);
  }
  
  /**
   * Cycle through difficulty options
   */
  private cycleDifficulty(): void {
    const difficulties = ['EASY', 'NORMAL', 'HARD'];
    const currentIndex = difficulties.indexOf(this.currentDifficulty);
    this.currentDifficulty = difficulties[(currentIndex + 1) % difficulties.length];
    
    // Update display
    const diffText = this.settingsPanel.getAt(2) as Phaser.GameObjects.Text;
    diffText.setText(this.currentDifficulty);
  }
  
  /**
   * Cycle through theme options
   */
  private cycleTheme(): void {
    const themes = ['CAVE', 'TEMPLE', 'FORTRESS'];
    const currentIndex = themes.indexOf(this.currentTheme);
    this.currentTheme = themes[(currentIndex + 1) % themes.length];
    
    // Update display
    const themeText = this.settingsPanel.getAt(4) as Phaser.GameObjects.Text;
    themeText.setText(this.currentTheme);
  }
  
  /**
   * Show credits
   */
  private showCredits(): void {
    const { width, height } = this.cameras.main;
    
    const creditsOverlay = this.add.container(width / 2, height / 2);
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.9);
    bg.fillRect(-width / 2, -height / 2, width, height);
    creditsOverlay.add(bg);
    
    // Credits text
    const credits = [
      'NINJA DUNGEON RL',
      '',
      'Created with Phaser.js',
      'AI powered by TensorFlow.js',
      '',
      'Procedural generation:',
      'BSP + Cellular Automata',
      '',
      'AI Algorithm: Deep Q-Network (DQN)',
      '',
      'Press any key to return'
    ].join('\n');
    
    const creditsText = this.add.text(0, 0, credits, {
      fontFamily: '"Courier New", monospace',
      fontSize: '18px',
      color: '#e94560',
      align: 'center',
      lineSpacing: 8
    }).setOrigin(0.5);
    creditsOverlay.add(creditsText);
    
    // Close on any key
    this.input.keyboard!.once('keydown', () => {
      creditsOverlay.destroy();
    });
    
    // Auto close after 5 seconds
    this.time.delayedCall(5000, () => {
      if (creditsOverlay.active) {
        creditsOverlay.destroy();
      }
    });
  }
}
