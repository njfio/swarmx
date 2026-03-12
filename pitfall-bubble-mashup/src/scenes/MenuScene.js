import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';
import { AudioManager } from '../utils/AudioManager.js';

/**
 * MenuScene - Main menu with game options
 */
export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
    this.audioManager = null;
    this.settingsVisible = false;
    this.settingsElements = [];
    this.soundEnabled = true;
    this.musicEnabled = true;
  }

  create() {
    const centerX = GAME_WIDTH / 2;
    const centerY = GAME_HEIGHT / 2;

    // Initialize audio manager
    this.audioManager = new AudioManager(this);
    
    // Store in registry for other scenes
    this.registry.set('audioManager', this.audioManager);

    // Enable audio on first interaction
    this.input.once('pointerdown', () => {
      this.audioManager.init();
      if (this.musicEnabled) {
        this.audioManager.startMusic();
      }
    });

    // Background
    this.cameras.main.setBackgroundColor('#0f380f');

    // Decorative elements
    this.createBackgroundDecor();

    // Title with animation
    const titlePitfall = this.add.text(centerX, 80, 'PITFALL x', {
      fontSize: '32px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    const titleBubble = this.add.text(centerX, 120, 'BUBBLE BOBBLE', {
      fontSize: '40px',
      color: '#9bbc0f',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5);

    const titleSub = this.add.text(centerX, 160, 'AI LEARNING EDITION', {
      fontSize: '20px',
      color: '#8bac0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Title animation
    this.tweens.add({
      targets: [titlePitfall, titleBubble, titleSub],
      y: '+=5',
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    // Menu options
    const menuItems = [
      { text: 'PLAY GAME', scene: 'PlayScene', y: 250, description: 'Play the game yourself' },
      { text: 'AI TRAIN', scene: 'AITrainScene', y: 310, description: 'Train the AI to play' },
      { text: 'WATCH AI PLAY', scene: 'PlayScene', aiMode: true, y: 370, description: 'Watch AI play the game' },
      { text: 'SETTINGS', scene: null, y: 430, description: 'Adjust game settings' }
    ];

    this.menuButtons = [];
    this.menuTexts = [];

    menuItems.forEach((item, index) => {
      const buttonContainer = this.createMenuButton(centerX, item.y, item.text, item.description, () => {
        this.audioManager.playSFX('menuSelect');
        
        if (item.scene) {
          this.scene.start(item.scene, { 
            aiMode: item.aiMode || false,
            audioManager: this.audioManager
          });
        } else {
          this.toggleSettings();
        }
      });
      this.menuButtons.push(buttonContainer.bg);
      this.menuTexts.push(buttonContainer.text);
    });

    // Instructions
    this.add.text(centerX, 520, 'Arrow Keys: Move | Space: Jump | Z: Blow Bubble', {
      fontSize: '14px',
      color: '#306230',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    this.add.text(centerX, 550, 'Collect treasures, trap enemies in bubbles!', {
      fontSize: '12px',
      color: '#306230',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Version
    this.add.text(GAME_WIDTH - 10, GAME_HEIGHT - 10, 'v1.0.0', {
      fontSize: '10px',
      color: '#306230',
      fontFamily: 'monospace'
    }).setOrigin(1, 1);

    // Pulsing animation for menu buttons
    this.tweens.add({
      targets: this.menuButtons,
      scaleX: 1.02,
      scaleY: 1.02,
      duration: 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      delay: this.tweens.stagger(150)
    });
  }

  createBackgroundDecor() {
    // Animated background vines
    for (let i = 0; i < 5; i++) {
      const x = 50 + i * 180;
      const vine = this.add.image(x, -50, 'vine').setOrigin(0.5, 0).setAlpha(0.3);
      
      this.tweens.add({
        targets: vine,
        y: 20,
        duration: 2000 + i * 500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }

    // Floating bubbles
    for (let i = 0; i < 8; i++) {
      const x = Phaser.Math.Between(50, GAME_WIDTH - 50);
      const y = Phaser.Math.Between(GAME_HEIGHT - 150, GAME_HEIGHT - 50);
      const bubble = this.add.image(x, y, 'bubble').setAlpha(0.3).setScale(0.5);
      
      this.tweens.add({
        targets: bubble,
        y: y - 100,
        alpha: 0,
        duration: 3000 + i * 500,
        repeat: -1,
        delay: i * 300
      });
    }
  }

  createMenuButton(x, y, text, description, callback) {
    // Button background
    const bg = this.add.rectangle(x, y, 220, 45, 0x306230)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => {
        bg.setFillStyle(0x4ecca3);
        textObj.setColor('#0f380f');
        descText.setAlpha(1);
        this.audioManager.playSFX('button');
      })
      .on('pointerout', () => {
        bg.setFillStyle(0x306230);
        textObj.setColor('#9bbc0f');
        descText.setAlpha(0);
      })
      .on('pointerdown', callback);

    // Button text
    const textObj = this.add.text(x, y - 5, text, {
      fontSize: '18px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Description text (shows on hover)
    const descText = this.add.text(x, y + 15, description, {
      fontSize: '10px',
      color: '#0f380f',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setAlpha(0);

    return { bg, text: textObj };
  }

  toggleSettings() {
    if (this.settingsVisible) {
      this.hideSettings();
    } else {
      this.showSettings();
    }
  }

  showSettings() {
    this.settingsVisible = true;

    // Settings overlay
    const overlay = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.85)
      .setInteractive()
      .setDepth(100);
    this.settingsElements.push(overlay);

    // Panel background
    const panel = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 420, 350, 0x306230)
      .setDepth(101);
    this.settingsElements.push(panel);

    // Panel border
    const border = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 424, 354)
      .setStrokeStyle(2, 0x4ecca3)
      .setDepth(101);
    this.settingsElements.push(border);

    // Title
    const title = this.add.text(GAME_WIDTH / 2, 170, 'SETTINGS', {
      fontSize: '28px',
      color: '#4ecca3',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5).setDepth(102);
    this.settingsElements.push(title);

    // Close button
    const closeBtn = this.add.text(GAME_WIDTH / 2 + 185, 130, '✕', {
      fontSize: '24px',
      color: '#ff6b6b',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true }).setDepth(102)
      .on('pointerover', () => closeBtn.setScale(1.2))
      .on('pointerout', () => closeBtn.setScale(1))
      .on('pointerdown', () => {
        this.audioManager.playSFX('button');
        this.hideSettings();
      });
    this.settingsElements.push(closeBtn);

    // Settings options
    const settingsOptions = [
      { 
        label: 'Sound Effects', 
        y: 230, 
        getValue: () => this.soundEnabled ? 'ON' : 'OFF',
        toggle: () => {
          this.soundEnabled = this.audioManager.toggleSound();
          return this.soundEnabled;
        }
      },
      { 
        label: 'Music', 
        y: 280, 
        getValue: () => this.musicEnabled ? 'ON' : 'OFF',
        toggle: () => {
          this.musicEnabled = this.audioManager.toggleMusic();
          return this.musicEnabled;
        }
      },
      { 
        label: 'AI Learning Rate', 
        y: 330, 
        getValue: () => '0.1',
        toggle: null
      },
      { 
        label: 'AI Exploration', 
        y: 380, 
        getValue: () => '1.0',
        toggle: null
      }
    ];

    settingsOptions.forEach(option => {
      // Label
      const label = this.add.text(GAME_WIDTH / 2 - 160, option.y, option.label + ':', {
        fontSize: '16px',
        color: '#9bbc0f',
        fontFamily: 'monospace'
      }).setDepth(102);
      this.settingsElements.push(label);

      // Value / Toggle
      const valueBg = this.add.rectangle(GAME_WIDTH / 2 + 100, option.y, 80, 30, 0x0f380f)
        .setDepth(102);
      this.settingsElements.push(valueBg);

      const valueText = this.add.text(GAME_WIDTH / 2 + 100, option.y, option.getValue(), {
        fontSize: '14px',
        color: '#4ecca3',
        fontFamily: 'monospace'
      }).setOrigin(0.5).setDepth(103);
      this.settingsElements.push(valueText);

      if (option.toggle) {
        valueBg.setInteractive({ useHandCursor: true })
          .on('pointerover', () => valueBg.setFillStyle(0x306230))
          .on('pointerout', () => valueBg.setFillStyle(0x0f380f))
          .on('pointerdown', () => {
            this.audioManager.playSFX('button');
            option.toggle();
            valueText.setText(option.getValue());
          });
      }
    });

    // Reset AI button
    const resetBtn = this.add.rectangle(GAME_WIDTH / 2, 440, 180, 35, 0x8b0000)
      .setInteractive({ useHandCursor: true })
      .setDepth(102)
      .on('pointerover', () => resetBtn.setFillStyle(0xff0000))
      .on('pointerout', () => resetBtn.setFillStyle(0x8b0000))
      .on('pointerdown', () => {
        this.audioManager.playSFX('button');
        // Clear AI model from storage
        localStorage.removeItem('pitfall_bubble_ai_model');
        resetText.setText('AI Reset!');
        this.time.delayedCall(1000, () => resetText.setText('Reset AI Model'));
      });
    this.settingsElements.push(resetBtn);

    const resetText = this.add.text(GAME_WIDTH / 2, 440, 'Reset AI Model', {
      fontSize: '14px',
      color: '#ffffff',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setDepth(103);
    this.settingsElements.push(resetText);

    // Instructions text
    const instructions = this.add.text(GAME_WIDTH / 2, 480, 'Settings are saved automatically', {
      fontSize: '11px',
      color: '#306230',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setDepth(102);
    this.settingsElements.push(instructions);
  }

  hideSettings() {
    this.settingsVisible = false;
    this.settingsElements.forEach(element => {
      if (element && element.destroy) {
        element.destroy();
      }
    });
    this.settingsElements = [];
  }

  update() {
    // Any update logic
  }

  shutdown() {
    this.hideSettings();
    if (this.audioManager) {
      this.audioManager.stopMusic();
    }
  }
}

export default MenuScene;
