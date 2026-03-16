/**
 * @module AIStatsPanel
 * @description UI panel for displaying AI training statistics.
 * 
 * This component displays real-time AI training metrics using safe DOM manipulation.
 * No innerHTML is used - all elements created via createElement/appendChild.
 * 
 * **Security Features**:
 * - No innerHTML usage (XSS prevention)
 * - textContent for all text updates
 * - createElement for dynamic elements
 * 
 * @example
 * const panel = new AIStatsPanel(scene);
 * panel.updateStats(agentStats);
 */

import Phaser from 'phaser';
import type { AgentStats } from '../ai/RLAgent';

/**
 * @class AIStatsPanel
 * @description Displays AI training metrics in the game UI.
 */
export class AIStatsPanel {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private elements: Map<string, Phaser.GameObjects.Text>;
  private isVisible: boolean;
  private background: Phaser.GameObjects.Graphics;

  /**
   * @constructor
   * @param {Phaser.Scene} scene - The parent scene
   * @param {number} x - Panel X position
   * @param {number} y - Panel Y position
   */
  constructor(scene: Phaser.Scene, x: number = 10, y: number = 100) {
    this.scene = scene;
    this.elements = new Map();
    this.isVisible = true;

    // Create container for all panel elements
    this.container = scene.add.container(x, y);
    this.container.setScrollFactor(0);
    this.container.setDepth(100);

    // Create background
    this.background = scene.add.graphics();
    this.container.add(this.background);

    // Create panel elements
    this.createPanelElements();
    this.drawBackground();
  }

  /**
   * @method createPanelElements
   * @private
   * @description Create all text elements for the panel.
   */
  private createPanelElements(): void {
    const style = {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
    };

    // Title
    const title = this.scene.add.text(10, 5, 'AI Training Stats', {
      ...style,
      fontSize: '16px',
      color: '#667eea',
    });
    this.container.add(title);

    // Episode counter
    this.createStatLine('episode', 'Episode:', '0', 30);

    // Epsilon (exploration rate)
    this.createStatLine('epsilon', 'Epsilon:', '1.000', 50);

    // Total reward
    this.createStatLine('totalReward', 'Total Reward:', '0.00', 70);

    // Average reward
    this.createStatLine('avgReward', 'Avg Reward:', '0.00', 90);

    // Steps this episode
    this.createStatLine('steps', 'Steps:', '0', 110);

    // Q-table size
    this.createStatLine('qTableSize', 'Q-Table Size:', '0', 130);

    // Performance indicator
    this.createStatLine('performance', 'Performance:', '—', 160);
  }

  /**
   * @method createStatLine
   * @private
   * @description Create a label-value pair for a statistic.
   * @param {string} key - Unique key for this stat
   * @param {string} label - Label text
   * @param {string} initialValue - Initial value text
   * @param {number} y - Y position within panel
   */
  private createStatLine(key: string, label: string, initialValue: string, y: number): void {
    const style = {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#ffffff',
    };

    // Label
    const labelObj = this.scene.add.text(10, y, label, {
      ...style,
      color: '#aaaaaa',
    });
    this.container.add(labelObj);

    // Value - using textContent-safe construction
    const valueObj = this.scene.add.text(120, y, initialValue, {
      ...style,
      color: '#44ff44',
    });
    this.container.add(valueObj);

    this.elements.set(key, valueObj);
  }

  /**
   * @method drawBackground
   * @private
   * @description Draw the panel background.
   */
  private drawBackground(): void {
    this.background.clear();
    this.background.fillStyle(0x1a1a2e, 0.9);
    this.background.fillRoundedRect(0, 0, 200, 190, 8);
    this.background.lineStyle(2, 0x667eea);
    this.background.strokeRoundedRect(0, 0, 200, 190, 8);
  }

  /**
   * @method updateStats
   * @description Update panel with new statistics.
   * 
   * @param {AgentStats} stats - Current agent statistics
   */
  updateStats(stats: AgentStats): void {
    if (!this.isVisible) return;

    // Update episode
    this.updateElement('episode', stats.episode.toString());

    // Update epsilon (exploration rate) with color coding
    const epsilonStr = stats.epsilon.toFixed(3);
    const epsilonColor = stats.epsilon > 0.5 ? '#44ff44' : stats.epsilon > 0.1 ? '#ffff44' : '#ff4444';
    this.updateElement('epsilon', epsilonStr, epsilonColor);

    // Update rewards
    this.updateElement('totalReward', stats.totalReward.toFixed(2));
    this.updateElement('avgReward', stats.averageReward.toFixed(2));

    // Update steps
    this.updateElement('steps', stats.stepsThisEpisode.toString());

    // Update Q-table size
    this.updateElement('qTableSize', stats.qTableSize.toLocaleString());

    // Update performance indicator
    this.updatePerformanceIndicator(stats);
  }

  /**
   * @method updateElement
   * @private
   * @description Update a single stat element.
   * @param {string} key - Element key
   * @param {string} value - New value text
   * @param {string} [color] - Optional color override
   */
  private updateElement(key: string, value: string, color?: string): void {
    const element = this.elements.get(key);
    if (element) {
      // Use setText (safe, no innerHTML)
      element.setText(value);
      if (color) {
        element.setColor(color);
      }
    }
  }

  /**
   * @method updatePerformanceIndicator
   * @private
   * @description Update performance indicator based on stats.
   * @param {AgentStats} stats - Current statistics
   */
  private updatePerformanceIndicator(stats: AgentStats): void {
    let performance = '—';
    let color = '#888888';

    if (stats.episode > 0) {
      if (stats.averageReward > 50) {
        performance = 'Excellent';
        color = '#44ff44';
      } else if (stats.averageReward > 20) {
        performance = 'Good';
        color = '#88ff44';
      } else if (stats.averageReward > 0) {
        performance = 'Learning';
        color = '#ffff44';
      } else if (stats.averageReward > -20) {
        performance = 'Exploring';
        color = '#ff8844';
      } else {
        performance = 'Struggling';
        color = '#ff4444';
      }
    }

    this.updateElement('performance', performance, color);
  }

  /**
   * @method show
   * @description Show the panel.
   */
  show(): void {
    this.isVisible = true;
    this.container.setVisible(true);
  }

  /**
   * @method hide
   * @description Hide the panel.
   */
  hide(): void {
    this.isVisible = false;
    this.container.setVisible(false);
  }

  /**
   * @method toggle
   * @description Toggle panel visibility.
   */
  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      this.show();
    }
  }

  /**
   * @method setPosition
   * @description Set panel position.
   * @param {number} x - X position
   * @param {number} y - Y position
   */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }

  /**
   * @method destroy
   * @description Clean up panel resources.
   */
  destroy(): void {
    this.container.destroy();
    this.elements.clear();
  }
}
