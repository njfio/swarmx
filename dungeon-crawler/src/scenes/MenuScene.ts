import Phaser from 'phaser';

export class MenuScene extends Phaser.Scene {
  private selectedOption: number = 0;
  private menuOptions: Phaser.GameObjects.Text[] = [];

  constructor() {
    super({ key: 'MenuScene' });
  }

  create(): void {
    const { width, height } = this.cameras.main;

    // Background
    this.add.rectangle(width / 2, height / 2, width, height, 0x1a1a2e);

    // Title
    const title = this.add.text(width / 2, 80, 'DUNGEON CRAWLER', {
      font: 'bold 48px monospace',
      color: '#667eea',
      stroke: '#000000',
      strokeThickness: 4,
    });
    title.setOrigin(0.5, 0.5);

    // Subtitle
    const subtitle = this.add.text(width / 2, 130, 'Roguelike with AI Learning', {
      font: '20px monospace',
      color: '#aaaaff',
    });
    subtitle.setOrigin(0.5, 0.5);

    // Menu options
    const menuY = 250;
    const menuSpacing = 60;

    const options = [
      { text: 'Start Game', action: () => this.startGame() },
      { text: 'AI Training Mode', action: () => this.startTraining() },
      { text: 'Controls', action: () => this.showControls() },
      { text: 'Settings', action: () => this.showSettings() },
    ];

    options.forEach((option, index) => {
      const text = this.add.text(width / 2, menuY + index * menuSpacing, option.text, {
        font: '24px monospace',
        color: '#ffffff',
        padding: { x: 20, y: 10 },
      });
      text.setOrigin(0.5, 0.5);
      text.setInteractive({ useHandCursor: true });
      
      text.on('pointerover', () => {
        text.setColor('#667eea');
        this.selectedOption = index;
        this.updateSelection();
      });
      
      text.on('pointerout', () => {
        if (this.selectedOption !== index) {
          text.setColor('#ffffff');
        }
      });
      
      text.on('pointerdown', option.action);
      
      this.menuOptions.push(text);
    });

    // Instructions
    const instructions = this.add.text(width / 2, height - 60, 'Use Arrow Keys or WASD to navigate\nPress ENTER or SPACE to select', {
      font: '16px monospace',
      color: '#888888',
      align: 'center',
    });
    instructions.setOrigin(0.5, 0.5);

    // Keyboard navigation
    this.input.keyboard?.on('keydown-UP', () => this.navigate(-1));
    this.input.keyboard?.on('keydown-DOWN', () => this.navigate(1));
    this.input.keyboard?.on('keydown-W', () => this.navigate(-1));
    this.input.keyboard?.on('keydown-S', () => this.navigate(1));
    this.input.keyboard?.on('keydown-ENTER', () => this.selectOption());
    this.input.keyboard?.on('keydown-SPACE', () => this.selectOption());

    // Initial selection
    this.updateSelection();

    // Create particle background
    this.createParticleBackground();
  }

  private navigate(direction: number): void {
    this.selectedOption = (this.selectedOption + direction + this.menuOptions.length) % this.menuOptions.length;
    this.updateSelection();
  }

  private updateSelection(): void {
    this.menuOptions.forEach((option, index) => {
      if (index === this.selectedOption) {
        option.setColor('#667eea');
        option.setScale(1.1);
      } else {
        option.setColor('#ffffff');
        option.setScale(1);
      }
    });
  }

  private selectOption(): void {
    switch (this.selectedOption) {
      case 0:
        this.startGame();
        break;
      case 1:
        this.startTraining();
        break;
      case 2:
        this.showControls();
        break;
      case 3:
        this.showSettings();
        break;
    }
  }

  private startGame(): void {
    this.cameras.main.fadeOut(500, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('GameScene');
    });
  }

  private startTraining(): void {
    this.cameras.main.fadeOut(500, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('TrainingScene');
    });
  }

  private showControls(): void {
    const { width, height } = this.cameras.main;
    
    // Create overlay
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.8);
    overlay.setInteractive();
    
    // Controls panel
    const panel = this.add.rectangle(width / 2, height / 2, 500, 400, 0x2a2a4a);
    panel.setStrokeStyle(2, 0x667eea);
    
    // Title
    const title = this.add.text(width / 2, height / 2 - 160, 'CONTROLS', {
      font: 'bold 28px monospace',
      color: '#667eea',
    });
    title.setOrigin(0.5, 0.5);
    
    // Control mappings
    const controls = [
      'WASD / Arrow Keys - Move',
      'SPACE / J - Melee Attack',
      'K - Ranged Attack (Shuriken)',
      'I - Open Inventory',
      'E - Interact / Pick up items',
      '1-4 - Use inventory item',
      'ESC - Pause Menu',
      'M - Toggle Minimap',
    ];
    
    controls.forEach((control, index) => {
      this.add.text(width / 2, height / 2 - 100 + index * 40, control, {
        font: '18px monospace',
        color: '#ffffff',
      }).setOrigin(0.5, 0.5);
    });
    
    // Close button
    const closeBtn = this.add.text(width / 2, height / 2 + 160, 'Press ESC or ENTER to close', {
      font: '16px monospace',
      color: '#aaaaaa',
    });
    closeBtn.setOrigin(0.5, 0.5);
    
    // Close handlers
    const closePanel = () => {
      overlay.destroy();
      panel.destroy();
      title.destroy();
      closeBtn.destroy();
    };
    
    this.input.keyboard?.once('keydown-ESC', closePanel);
    this.input.keyboard?.once('keydown-ENTER', closePanel);
    overlay.on('pointerdown', closePanel);
  }

  private showSettings(): void {
    const { width, height } = this.cameras.main;
    
    // Create overlay
    const overlay = this.add.rectangle(width / 2, height / 2, width, height, 0x000000, 0.8);
    overlay.setInteractive();
    
    // Settings panel
    const panel = this.add.rectangle(width / 2, height / 2, 500, 450, 0x2a2a4a);
    panel.setStrokeStyle(2, 0x667eea);
    
    // Title
    const title = this.add.text(width / 2, height / 2 - 180, 'SETTINGS', {
      font: 'bold 28px monospace',
      color: '#667eea',
    });
    title.setOrigin(0.5, 0.5);
    
    // Settings options
    const gameConfig = this.registry.get('gameConfig');
    
    // Sound toggle
    const soundText = this.add.text(width / 2 - 150, height / 2 - 100, 'Sound:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    const soundValue = this.add.text(width / 2 + 100, height / 2 - 100, gameConfig.soundEnabled ? 'ON' : 'OFF', {
      font: '18px monospace',
      color: gameConfig.soundEnabled ? '#44ff44' : '#ff4444',
    });
    soundValue.setInteractive({ useHandCursor: true });
    soundValue.on('pointerdown', () => {
      gameConfig.soundEnabled = !gameConfig.soundEnabled;
      soundValue.setText(gameConfig.soundEnabled ? 'ON' : 'OFF');
      soundValue.setColor(gameConfig.soundEnabled ? '#44ff44' : '#ff4444');
      this.registry.set('gameConfig', gameConfig);
    });
    
    // Debug mode toggle
    const debugText = this.add.text(width / 2 - 150, height / 2 - 40, 'Debug Mode:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    const debugValue = this.add.text(width / 2 + 100, height / 2 - 40, gameConfig.debugMode ? 'ON' : 'OFF', {
      font: '18px monospace',
      color: gameConfig.debugMode ? '#44ff44' : '#ff4444',
    });
    debugValue.setInteractive({ useHandCursor: true });
    debugValue.on('pointerdown', () => {
      gameConfig.debugMode = !gameConfig.debugMode;
      debugValue.setText(gameConfig.debugMode ? 'ON' : 'OFF');
      debugValue.setColor(gameConfig.debugMode ? '#44ff44' : '#ff4444');
      this.registry.set('gameConfig', gameConfig);
    });
    
    // Music volume
    const musicText = this.add.text(width / 2 - 150, height / 2 + 20, 'Music Volume:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    const musicValue = this.add.text(width / 2 + 100, height / 2 + 20, `${Math.round(gameConfig.musicVolume * 100)}%`, {
      font: '18px monospace',
      color: '#667eea',
    });
    
    // SFX volume
    const sfxText = this.add.text(width / 2 - 150, height / 2 + 80, 'SFX Volume:', {
      font: '18px monospace',
      color: '#ffffff',
    });
    const sfxValue = this.add.text(width / 2 + 100, height / 2 + 80, `${Math.round(gameConfig.sfxVolume * 100)}%`, {
      font: '18px monospace',
      color: '#667eea',
    });
    
    // Close button
    const closeBtn = this.add.text(width / 2, height / 2 + 180, 'Press ESC or ENTER to close', {
      font: '16px monospace',
      color: '#aaaaaa',
    });
    closeBtn.setOrigin(0.5, 0.5);
    
    // Close handlers
    const closePanel = () => {
      overlay.destroy();
      panel.destroy();
      title.destroy();
      soundText.destroy();
      soundValue.destroy();
      debugText.destroy();
      debugValue.destroy();
      musicText.destroy();
      musicValue.destroy();
      sfxText.destroy();
      sfxValue.destroy();
      closeBtn.destroy();
    };
    
    this.input.keyboard?.once('keydown-ESC', closePanel);
    this.input.keyboard?.once('keydown-ENTER', closePanel);
    overlay.on('pointerdown', closePanel);
  }

  private createParticleBackground(): void {
    // Create floating particles in background
    const { width, height } = this.cameras.main;
    
    for (let i = 0; i < 50; i++) {
      const x = Phaser.Math.Between(0, width);
      const y = Phaser.Math.Between(0, height);
      const size = Phaser.Math.Between(1, 3);
      const alpha = Phaser.Math.FloatBetween(0.1, 0.4);
      
      const particle = this.add.circle(x, y, size, 0x667eea, alpha);
      
      // Animate particles
      this.tweens.add({
        targets: particle,
        y: y - 100,
        alpha: 0,
        duration: Phaser.Math.Between(3000, 6000),
        ease: 'Power1',
        repeat: -1,
        onRepeat: () => {
          particle.x = Phaser.Math.Between(0, width);
          particle.y = height + 10;
          particle.alpha = Phaser.Math.FloatBetween(0.1, 0.4);
        },
      });
    }
  }
}
