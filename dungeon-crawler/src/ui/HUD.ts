/**
 * @module HUD
 * @description Heads-Up Display for game UI.
 * 
 * Displays player health, score, shurikens, and other stats.
 * Uses safe DOM manipulation (no innerHTML).
 * 
 * **Security Features**:
 * - No innerHTML usage
 * - textContent for all text updates
 * - createElement for dynamic elements
 * 
 * @example
 * const hud = new HUD(scene);
 * hud.updateHealth(75, 100);
 * hud.updateScore(1500);
 */

import Phaser from 'phaser';
import type { Player } from '../types/entities';

/**
 * @interface HUDConfig
 * @description Configuration for HUD display.
 */
interface HUDConfig {
  showHealthBar: boolean;
  showScore: boolean;
  showShurikens: boolean;
  showMinimap: boolean;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

/**
 * @class HUD
 * @description Main HUD class for displaying game information.
 */
export class HUD {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private config: HUDConfig;
  
  // UI Elements
  private healthBarBg: Phaser.GameObjects.Graphics;
  private healthBarFill: Phaser.GameObjects.Graphics;
  private healthText: Phaser.GameObjects.Text;
  private scoreText: Phaser.GameObjects.Text;
  private shurikenText: Phaser.GameObjects.Text;
  private floorText: Phaser.GameObjects.Text;
  private messageText: Phaser.GameObjects.Text;
  private messageTimer: Phaser.Time.TimerEvent | null;

  // Minimap
  private minimapContainer: Phaser.GameObjects.Container | null;
  private minimapGraphics: Phaser.GameObjects.Graphics | null;

  /**
   * @constructor
   * @param {Phaser.Scene} scene - The parent scene
   * @param {Partial<HUDConfig>} config - Optional configuration
   */
  constructor(scene: Phaser.Scene, config?: Partial<HUDConfig>) {
    this.scene = scene;
    this.config = {
      showHealthBar: true,
      showScore: true,
      showShurikens: true,
      showMinimap: true,
      position: 'top-left',
      ...config,
    };

    this.messageTimer = null;

    // Calculate position based on config
    const { x, y } = this.calculatePosition();

    // Create main container
    this.container = scene.add.container(x, y);
    this.container.setScrollFactor(0);
    this.container.setDepth(100);

    // Create HUD elements
    this.healthBarBg = scene.add.graphics();
    this.healthBarFill = scene.add.graphics();
    this.healthText = this.createText('', 0, 0);
    this.scoreText = this.createText('Score: 0', 0, 25);
    this.shurikenText = this.createText('Shurikens: 0', 0, 45);
    this.floorText = this.createText('Floor: 1', 0, 65);
    this.messageText = this.createText('', 0, 0, { fontSize: '18px', color: '#ffffff' });
    this.messageText.setVisible(false);
    this.minimapContainer = null;
    this.minimapGraphics = null;

    // Add to container
    this.container.add([
      this.healthBarBg,
      this.healthBarFill,
      this.healthText,
      this.scoreText,
      this.shurikenText,
      this.floorText,
      this.messageText,
    ]);

    // Create minimap
    if (this.config.showMinimap) {
      this.createMinimap();
    }

    // Initial render
    this.drawHealthBar(100, 100);
  }

  /**
   * @method calculatePosition
   * @private
   * @description Calculate HUD position based on config.
   * @returns {{ x: number, y: number }} Position coordinates
   */
  private calculatePosition(): { x: number; y: number } {
    const { width, height } = this.scene.cameras.main;
    const margin = 10;

    switch (this.config.position) {
      case 'top-right':
        return { x: width - 210, y: margin };
      case 'bottom-left':
        return { x: margin, y: height - 100 };
      case 'bottom-right':
        return { x: width - 210, y: height - 100 };
      case 'top-left':
      default:
        return { x: margin, y: margin };
    }
  }

  /**
   * @method createText
   * @private
   * @description Create a text game object.
   * @param {string} text - Initial text
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {object} [style] - Optional style overrides
   * @returns {Phaser.GameObjects.Text} Created text object
   */
  private createText(
    text: string,
    x: number,
    y: number,
    style?: Partial<Phaser.Types.GameObjects.Text.TextStyle>
  ): Phaser.GameObjects.Text {
    return this.scene.add.text(x, y, text, {
      fontFamily: 'monospace',
      fontSize: '16px',
      color: '#ffffff',
      ...style,
    });
  }

  /**
   * @method drawHealthBar
   * @private
   * @description Draw the health bar.
   * @param {number} current - Current health
   * @param {number} max - Maximum health
   */
  private drawHealthBar(current: number, max: number): void {
    const width = 200;
    const height = 20;
    const percent = Math.max(0, Math.min(1, current / max));

    // Background
    this.healthBarBg.clear();
    this.healthBarBg.fillStyle(0x333333);
    this.healthBarBg.fillRoundedRect(0, 0, width, height, 4);
    this.healthBarBg.lineStyle(1, 0x666666);
    this.healthBarBg.strokeRoundedRect(0, 0, width, height, 4);

    // Fill with color based on health
    this.healthBarFill.clear();
    let color = 0x44ff44; // Green
    if (percent < 0.25) {
      color = 0xff4444; // Red
    } else if (percent < 0.5) {
      color = 0xffff44; // Yellow
    }
    this.healthBarFill.fillStyle(color);
    this.healthBarFill.fillRoundedRect(2, 2, (width - 4) * percent, height - 4, 3);

    // Health text (safe - using setText)
    this.healthText.setText(`${Math.round(current)} / ${max}`);
  }

  /**
   * @method createMinimap
   * @private
   * @description Create the minimap display.
   */
  private createMinimap(): void {
    const { width } = this.scene.cameras.main;
    const minimapSize = 120;
    const x = width - minimapSize - 10;
    const y = 10;

    this.minimapContainer = this.scene.add.container(x, y);
    this.minimapContainer.setScrollFactor(0);
    this.minimapContainer.setDepth(100);

    // Background
    const bg = this.scene.add.graphics();
    bg.fillStyle(0x1a1a2e, 0.9);
    bg.fillRoundedRect(0, 0, minimapSize, minimapSize, 8);
    bg.lineStyle(2, 0x667eea);
    bg.strokeRoundedRect(0, 0, minimapSize, minimapSize, 8);
    this.minimapContainer.add(bg);

    // Minimap graphics
    this.minimapGraphics = this.scene.add.graphics();
    this.minimapContainer.add(this.minimapGraphics);
  }

  /**
   * @method update
   * @description Update HUD with current player state.
   * @param {Player} player - Current player state
   * @param {number} floor - Current floor number
   */
  update(player: Player, floor: number): void {
    // Update health bar
    if (this.config.showHealthBar) {
      this.drawHealthBar(player.health, player.maxHealth);
    }

    // Update score (safe - using setText)
    if (this.config.showScore) {
      this.scoreText.setText(`Score: ${player.score}`);
    }

    // Update shurikens (safe - using setText)
    if (this.config.showShurikens) {
      this.shurikenText.setText(`Shurikens: ${player.shurikenCount}`);
    }

    // Update floor (safe - using setText)
    this.floorText.setText(`Floor: ${floor}`);
  }

  /**
   * @method showMessage
   * @description Display a temporary message.
   * @param {string} text - Message text
   * @param {number} [duration=3000] - Display duration in ms
   * @param {string} [color='#ffffff'] - Text color
   */
  showMessage(text: string, duration: number = 3000, color: string = '#ffffff'): void {
    // Cancel existing timer
    if (this.messageTimer) {
      this.messageTimer.destroy();
    }

    // Set message (safe - using setText)
    this.messageText.setText(text);
    this.messageText.setColor(color);
    this.messageText.setPosition(
      this.scene.cameras.main.width / 2 - this.messageText.width / 2,
      this.scene.cameras.main.height / 2 - 100
    );
    this.messageText.setVisible(true);

    // Auto-hide after duration
    this.messageTimer = this.scene.time.delayedCall(duration, () => {
      this.messageText.setVisible(false);
    });
  }

  /**
   * @method updateMinimap
   * @description Update minimap display.
   * @param {number} playerX - Player X position
   * @param {number} playerY - Player Y position
   * @param {number} dungeonWidth - Dungeon width
   * @param {number} dungeonHeight - Dungeon height
   * @param {Array<{ x: number; y: number }>} [enemyPositions] - Enemy positions
   */
  updateMinimap(
    playerX: number,
    playerY: number,
    dungeonWidth: number,
    dungeonHeight: number,
    enemyPositions?: Array<{ x: number; y: number }>
  ): void {
    if (!this.config.showMinimap || !this.minimapGraphics) return;

    const minimapSize = 110;
    const scale = minimapSize / Math.max(dungeonWidth, dungeonHeight);

    this.minimapGraphics.clear();

    // Draw enemies
    if (enemyPositions) {
      this.minimapGraphics.fillStyle(0xff4444);
      for (const enemy of enemyPositions) {
        const x = enemy.x * scale;
        const y = enemy.y * scale;
        this.minimapGraphics.fillCircle(x, y, 3);
      }
    }

    // Draw player
    this.minimapGraphics.fillStyle(0x44ff44);
    this.minimapGraphics.fillCircle(playerX * scale, playerY * scale, 4);
  }

  /**
   * @method setVisible
   * @description Set HUD visibility.
   * @param {boolean} visible - Whether HUD should be visible
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
    if (this.minimapContainer) {
      this.minimapContainer.setVisible(visible);
    }
  }

  /**
   * @method destroy
   * @description Clean up HUD resources.
   */
  destroy(): void {
    if (this.messageTimer) {
      this.messageTimer.destroy();
    }
    this.container.destroy();
    if (this.minimapContainer) {
      this.minimapContainer.destroy();
      this.minimapContainer = null;
      this.minimapGraphics = null;
    }
  }
}
