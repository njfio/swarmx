/**
 * Ninja Dungeon RL - UI Scene
 * 
 * HUD overlay showing health bar, minimap, inventory, and game status.
 * Runs parallel to GameScene.
 */

import Phaser from 'phaser';
import { GameEvent, UI_COLORS } from '@core/config';
import { GameScene } from './game';

// UI layout constants
const UI = {
  padding: 10,
  healthBar: {
    x: 10,
    y: 10,
    width: 120,
    height: 12,
    borderWidth: 2
  },
  minimap: {
    x: 10,
    y: 40,
    width: 100,
    height: 100,
    alpha: 0.7,
    scale: 2
  },
  inventory: {
    x: 10,
    y: 160,
    slotSize: 32,
    slots: 5
  },
  messages: {
    x: 0,
    y: 0,
    maxMessages: 5,
    fadeTime: 3000
  },
  colors: {
    health: 0xe94560,
    healthBg: 0x16213e,
    healthBorder: 0x0f3460,
    text: '#e94560',
    textDim: '#a0a0a0',
    background: 0x1a1a2e,
    panel: 0x16213e
  }
};

export class UIScene extends Phaser.Scene {
  private gameScene!: GameScene;
  
  // Health display
  private healthBar!: Phaser.GameObjects.Graphics;
  private healthText!: Phaser.GameObjects.Text;
  
  // Minimap
  private minimap!: Phaser.GameObjects.Graphics;
  private minimapFog!: Phaser.GameObjects.Graphics;
  
  // Inventory
  private inventorySlots: Phaser.GameObjects.Container[] = [];
  
  // Messages
  private messageQueue: Array<{ text: string; timestamp: number }> = [];
  private messageTexts: Phaser.GameObjects.Text[] = [];
  
  // Debug info
  private debugText!: Phaser.GameObjects.Text;
  private showDebug: boolean = false;
  
  // FPS counter
  private fpsText!: Phaser.GameObjects.Text;
  private showFPS: boolean = false;
  
  constructor() {
    super({ key: 'UIScene' });
  }
  
  /**
   * Initialize UI scene
   */
  init(data: { gameScene: GameScene }): void {
    this.gameScene = data.gameScene;
  }
  
  /**
   * Create UI elements
   */
  create(): void {
    const { width, height } = this.cameras.main;
    
    // Set depth to render above game
    this.cameras.main.setScroll(0, 0);
    
    // Create health bar
    this.createHealthBar();
    
    // Create minimap
    this.createMinimap();
    
    // Create inventory display
    this.createInventory();
    
    // Create message display area
    this.createMessageDisplay();
    
    // Create debug overlay (hidden by default)
    this.createDebugOverlay();
    
    // Create FPS counter (hidden by default)
    this.createFPSCounter();
    
    // Listen to game events
    this.setupEventListeners();
    
    // Setup input for UI toggles
    this.setupInput();
  }
  
  /**
   * Create health bar
   */
  private createHealthBar(): void {
    const { x, y, width, height, borderWidth } = UI.healthBar;
    
    // Background
    const bg = this.add.graphics();
    bg.fillStyle(UI.colors.healthBg, 1);
    bg.fillRect(x, y, width, height);
    
    // Border
    bg.lineStyle(borderWidth, UI.colors.healthBorder);
    bg.strokeRect(x, y, width, height);
    
    // Health fill (will be updated)
    this.healthBar = this.add.graphics();
    this.updateHealthBar(100, 100);
    
    // Health text
    this.healthText = this.add.text(x + width + 10, y + height / 2, '100/100', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: UI.colors.text
    }).setOrigin(0, 0.5);
  }
  
  /**
   * Update health bar display
   */
  private updateHealthBar(current: number, max: number): void {
    const { x, y, width, height, borderWidth } = UI.healthBar;
    const fillWidth = (width - borderWidth * 2) * (current / max);
    
    this.healthBar.clear();
    
    // Determine color based on health percentage
    let color = UI.colors.health;
    const percentage = current / max;
    
    if (percentage < 0.3) {
      color = 0xff0000; // Red when low
    } else if (percentage < 0.6) {
      color = 0xffaa00; // Orange when medium
    }
    
    // Fill
    this.healthBar.fillStyle(color, 1);
    this.healthBar.fillRect(
      x + borderWidth,
      y + borderWidth,
      fillWidth,
      height - borderWidth * 2
    );
    
    // Update text
    if (this.healthText) {
      this.healthText.setText(`${Math.round(current)}/${max}`);
    }
  }
  
  /**
   * Create minimap
   */
  private createMinimap(): void {
    const { x, y, width, height } = UI.minimap;
    
    // Background panel
    const panel = this.add.graphics();
    panel.fillStyle(UI.colors.background, 0.9);
    panel.fillRoundedRect(x - 5, y - 5, width + 10, height + 10, 5);
    panel.lineStyle(1, UI.colors.healthBorder);
    panel.strokeRoundedRect(x - 5, y - 5, width + 10, height + 10, 5);
    
    // Title
    this.add.text(x + width / 2, y - 15, 'MAP', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: UI.colors.textDim
    }).setOrigin(0.5);
    
    // Minimap graphics
    this.minimap = this.add.graphics();
    this.minimap.setPosition(x, y);
    
    // Fog overlay
    this.minimapFog = this.add.graphics();
    this.minimapFog.setPosition(x, y);
    
    // Initial render
    this.updateMinimap();
  }
  
  /**
   * Update minimap display
   */
  private updateMinimap(): void {
    const { width, height, scale } = UI.minimap;
    
    this.minimap.clear();
    
    // Draw placeholder dungeon outline
    this.minimap.fillStyle(0x4a4a4a, 1);
    
    // Simple room representation
    const rooms = [
      { x: 10, y: 10, w: 20, h: 20 },
      { x: 40, y: 15, w: 25, h: 15 },
      { x: 20, y: 50, w: 30, h: 20 },
      { x: 60, y: 40, w: 25, h: 25 }
    ];
    
    rooms.forEach(room => {
      this.minimap.fillRect(
        room.x * scale,
        room.y * scale,
        room.w * scale,
        room.h * scale
      );
    });
    
    // Draw connections
    this.minimap.lineStyle(2, 0x4a4a4a);
    this.minimap.beginPath();
    this.minimap.moveTo(30 * scale, 20 * scale);
    this.minimap.lineTo(40 * scale, 22 * scale);
    this.minimap.moveTo(35 * scale, 30 * scale);
    this.minimap.lineTo(35 * scale, 50 * scale);
    this.minimap.moveTo(50 * scale, 55 * scale);
    this.minimap.lineTo(60 * scale, 52 * scale);
    this.minimap.strokePath();
    
    // Draw player position
    this.minimap.fillStyle(UI_COLORS.minimapPlayer, 1);
    this.minimap.fillCircle(15 * scale, 15 * scale, 3);
    
    // Draw exit
    this.minimap.fillStyle(UI_COLORS.minimapExit, 1);
    this.minimap.fillCircle(75 * scale, 55 * scale, 3);
    
    // Draw enemies
    this.minimap.fillStyle(UI_COLORS.minimapEnemy, 1);
    this.minimap.fillCircle(50 * scale, 20 * scale, 2);
    this.minimap.fillCircle(30 * scale, 60 * scale, 2);
    this.minimap.fillCircle(70 * scale, 45 * scale, 2);
  }
  
  /**
   * Create inventory display
   */
  private createInventory(): void {
    const { x, y, slotSize, slots } = UI.inventory;
    
    // Title
    this.add.text(x, y - 15, 'INVENTORY', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: UI.colors.textDim
    });
    
    // Create slots
    for (let i = 0; i < slots; i++) {
      const slotX = x + i * (slotSize + 5);
      
      const slot = this.add.container(slotX, y);
      
      // Slot background
      const bg = this.add.graphics();
      bg.fillStyle(UI.colors.panel, 1);
      bg.fillRect(0, 0, slotSize, slotSize);
      bg.lineStyle(1, UI.colors.healthBorder);
      bg.strokeRect(0, 0, slotSize, slotSize);
      slot.add(bg);
      
      // Slot number
      const numText = this.add.text(2, 2, `${i + 1}`, {
        fontFamily: '"Courier New", monospace',
        fontSize: '8px',
        color: UI.colors.textDim
      });
      slot.add(numText);
      
      this.inventorySlots.push(slot);
    }
  }
  
  /**
   * Create message display area
   */
  private createMessageDisplay(): void {
    const { width } = this.cameras.main;
    
    // Message texts (positioned at top center)
    for (let i = 0; i < UI.messages.maxMessages; i++) {
      const text = this.add.text(width / 2, 80 + i * 20, '', {
        fontFamily: '"Courier New", monospace',
        fontSize: '12px',
        color: '#ffffff',
        stroke: '#000000',
        strokeThickness: 2
      }).setOrigin(0.5).setAlpha(0);
      
      this.messageTexts.push(text);
    }
  }
  
  /**
   * Create debug overlay
   */
  private createDebugOverlay(): void {
    const { width, height } = this.cameras.main;
    
    this.debugText = this.add.text(width - 10, 10, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#00ff00',
      align: 'right'
    }).setOrigin(1, 0).setAlpha(0);
  }
  
  /**
   * Create FPS counter
   */
  private createFPSCounter(): void {
    this.fpsText = this.add.text(10, this.cameras.main.height - 20, 'FPS: 60', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#ffff00'
    }).setAlpha(0);
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    if (!this.gameScene) return;
    
    // Player health changes
    this.gameScene.events.on('playerDamaged', (data: { amount: number; health: number }) => {
      this.updateHealthBar(data.health, 100);
      this.showMessage(`-${data.amount} HP`, '#ff0000');
    });
    
    this.gameScene.events.on('playerHealed', (data: { amount: number; health: number }) => {
      this.updateHealthBar(data.health, 100);
      this.showMessage(`+${data.amount} HP`, '#00ff00');
    });
    
    // Enemy defeated
    this.gameScene.events.on('enemyDied', (data: { type: string }) => {
      this.showMessage(`${data.type} defeated!`, '#ffff00');
    });
    
    // Item collected
    this.gameScene.events.on('itemCollected', (data: { type: string }) => {
      this.showMessage(`Collected ${data.type}`, '#00ffff');
    });
    
    // Level complete
    this.gameScene.events.on('levelComplete', () => {
      this.showMessage('LEVEL COMPLETE!', '#00ff00');
    });
    
    // Game over
    this.gameScene.events.on('gameOver', () => {
      this.showMessage('GAME OVER', '#ff0000');
    });
    
    // Pause/resume
    this.gameScene.events.on('gamePaused', () => {
      this.showMessage('PAUSED', '#ffffff');
    });
  }
  
  /**
   * Setup keyboard input
   */
  private setupInput(): void {
    // Toggle minimap
    this.input.keyboard!.on('keydown-M', () => {
      this.minimap.setVisible(!this.minimap.visible);
      this.minimapFog.setVisible(!this.minimapFog.visible);
    });
    
    // Toggle debug
    this.input.keyboard!.on('keydown-F3', () => {
      this.showDebug = !this.showDebug;
      this.debugText.setAlpha(this.showDebug ? 1 : 0);
    });
    
    // Toggle FPS
    this.input.keyboard!.on('keydown-F4', () => {
      this.showFPS = !this.showFPS;
      this.fpsText.setAlpha(this.showFPS ? 1 : 0);
    });
  }
  
  /**
   * Show a temporary message
   */
  private showMessage(text: string, color: string = '#ffffff'): void {
    this.messageQueue.push({ text, timestamp: Date.now() });
    
    // Limit queue size
    if (this.messageQueue.length > UI.messages.maxMessages) {
      this.messageQueue.shift();
    }
    
    // Update display
    this.updateMessages(color);
  }
  
  /**
   * Update message display
   */
  private updateMessages(color: string): void {
    const now = Date.now();
    
    // Remove old messages
    this.messageQueue = this.messageQueue.filter(
      msg => now - msg.timestamp < UI.messages.fadeTime
    );
    
    // Update text objects
    this.messageTexts.forEach((textObj, i) => {
      if (i < this.messageQueue.length) {
        const msg = this.messageQueue[i];
        textObj.setText(msg.text);
        textObj.setColor(color);
        
        // Fade out
        const age = now - msg.timestamp;
        const alpha = Math.max(0, 1 - age / UI.messages.fadeTime);
        textObj.setAlpha(alpha);
      } else {
        textObj.setAlpha(0);
      }
    });
  }
  
  /**
   * Update debug info
   */
  private updateDebugInfo(): void {
    if (!this.showDebug || !this.gameScene) return;
    
    const player = (this.gameScene as any).player;
    if (!player) return;
    
    const debugInfo = [
      `Player: (${Math.round(player.x)}, ${Math.round(player.y)})`,
      `Velocity: (${Math.round(player.body?.velocity.x || 0)}, ${Math.round(player.body?.velocity.y || 0)})`,
      `State: ${player.getData('state')}`,
      `Health: ${player.getData('health')}/${player.getData('maxHealth')}`,
      '',
      'Keys: F3=Debug F4=FPS M=Map'
    ].join('\n');
    
    this.debugText.setText(debugInfo);
  }
  
  /**
   * Update FPS counter
   */
  private updateFPS(): void {
    if (!this.showFPS) return;
    
    const fps = Math.round(this.game.loop.actualFps);
    this.fpsText.setText(`FPS: ${fps}`);
    
    // Color based on performance
    if (fps >= 55) {
      this.fpsText.setColor('#00ff00');
    } else if (fps >= 30) {
      this.fpsText.setColor('#ffff00');
    } else {
      this.fpsText.setColor('#ff0000');
    }
  }
  
  /**
   * Update loop
   */
  update(_time: number, _delta: number): void {
    // Update minimap (could be optimized to not update every frame)
    // this.updateMinimap();
    
    // Update debug info
    this.updateDebugInfo();
    
    // Update FPS
    this.updateFPS();
    
    // Update message fade
    this.updateMessages('#ffffff');
  }
}
