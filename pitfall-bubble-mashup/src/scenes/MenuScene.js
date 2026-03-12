import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../constants.js';

/**
 * MenuScene - Main menu with game options
 */
export class MenuScene extends Phaser.Scene {
  constructor() {
    super({ key: 'MenuScene' });
  }

  create() {
    const centerX = GAME_WIDTH / 2;
    const centerY = GAME_HEIGHT / 2;

    // Background
    this.cameras.main.setBackgroundColor('#0f380f');

    // Decorative elements
    this.createBackgroundDecor();

    // Title
    this.add.text(centerX, 80, 'PITFALL x', {
      fontSize: '32px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    this.add.text(centerX, 120, 'BUBBLE BOBBLE', {
      fontSize: '40px',
      color: '#9bbc0f',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5);

    this.add.text(centerX, 160, 'AI LEARNING EDITION', {
      fontSize: '20px',
      color: '#8bac0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Menu options
    const menuItems = [
      { text: 'PLAY GAME', scene: 'PlayScene', y: 250 },
      { text: 'AI TRAIN', scene: 'AITrainScene', y: 310 },
      { text: 'WATCH AI PLAY', scene: 'PlayScene', aiMode: true, y: 370 },
      { text: 'SETTINGS', scene: null, y: 430 }
    ];

    this.menuButtons = [];

    menuItems.forEach((item, index) => {
      const button = this.createMenuButton(centerX, item.y, item.text, () => {
        if (item.scene) {
          this.scene.start(item.scene, { aiMode: item.aiMode || false });
        } else {
          this.showSettings();
        }
      });
      this.menuButtons.push(button);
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

    // Animation
    this.tweens.add({
      targets: this.menuButtons,
      scaleX: 1.05,
      scaleY: 1.05,
      duration: 500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
      delay: this.tweens.stagger(100)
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

  createMenuButton(x, y, text, callback) {
    // Button background
    const bg = this.add.rectangle(x, y, 200, 40, 0x306230)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => {
        bg.setFillStyle(0x4ecca3);
        textObj.setColor('#0f380f');
      })
      .on('pointerout', () => {
        bg.setFillStyle(0x306230);
        textObj.setColor('#9bbc0f');
      })
      .on('pointerdown', callback);

    // Button text
    const textObj = this.add.text(x, y, text, {
      fontSize: '18px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    return bg;
  }

  showSettings() {
    // Settings overlay
    const overlay = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x000000, 0.8)
      .setInteractive();

    const panel = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, 400, 300, 0x306230);

    this.add.text(GAME_WIDTH / 2, 180, 'SETTINGS', {
      fontSize: '28px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Close button
    const closeBtn = this.add.text(GAME_WIDTH / 2 + 170, 120, 'X', {
      fontSize: '24px',
      color: '#ff6b6b',
      fontFamily: 'monospace'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        overlay.destroy();
        panel.destroy();
        closeBtn.destroy();
        // Destroy settings text (in real app, track these)
        this.children.list
          .filter(child => child.type === 'Text' && child.y > 150 && child.y < 450)
          .forEach(child => child.destroy());
      });

    // AI Settings
    this.add.text(GAME_WIDTH / 2 - 150, 250, 'AI Learning Rate:', {
      fontSize: '14px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 - 150, 290, 'AI Exploration Rate:', {
      fontSize: '14px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 - 150, 330, 'Sound Effects:', {
      fontSize: '14px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 - 150, 370, 'Music:', {
      fontSize: '14px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    });

    // Toggle values
    this.add.text(GAME_WIDTH / 2 + 100, 250, '0.1', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 + 100, 290, '1.0', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 + 100, 330, 'ON', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    });

    this.add.text(GAME_WIDTH / 2 + 100, 370, 'ON', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    });
  }
}

export default MenuScene;