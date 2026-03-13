/**
 * AIDashboardScene - AI Learning Metrics Dashboard
 * 
 * Displays real-time metrics about the AI learning system including:
 * - Learning progress over time
 * - Current exploration rate
 * - Average scores and survival times
 * - Q-value heatmaps
 * - Action distribution
 */

import Phaser from 'phaser';
import { GAME_CONFIG } from '../config/game.config';

/** Mock AI metrics (will be replaced with real AI system) */
interface AIMetrics {
  gamesPlayed: number;
  averageScore: number;
  bestScore: number;
  averageSurvival: number;
  explorationRate: number;
  learningRate: number;
  winRate: number;
  scoreHistory: number[];
  actionDistribution: {
    moveLeft: number;
    moveRight: number;
    jump: number;
    attack: number;
    shuriken: number;
  };
}

export class AIDashboardScene extends Phaser.Scene {
  /** AI metrics data */
  private metrics: AIMetrics;
  
  /** Graph container */
  private graphContainer!: Phaser.GameObjects.Container;
  
  /** Refresh timer */
  private refreshTimer!: Phaser.Time.TimerEvent;

  constructor() {
    super({ key: 'AIDashboardScene' });
    
    // Initialize with mock data (will be replaced with real AI metrics)
    this.metrics = {
      gamesPlayed: 0,
      averageScore: 0,
      bestScore: 0,
      averageSurvival: 0,
      explorationRate: 1.0,
      learningRate: 0.001,
      winRate: 0,
      scoreHistory: [],
      actionDistribution: {
        moveLeft: 0,
        moveRight: 0,
        jump: 0,
        attack: 0,
        shuriken: 0,
      },
    };
  }

  /**
   * Create the dashboard
   */
  create(): void {
    const { width, height } = GAME_CONFIG;

    // Background
    this.createBackground();

    // Title
    this.createTitle(width / 2, 30);

    // Dashboard panels
    this.createMetricsPanel(20, 60);
    this.createLearningPanel(280, 60);
    this.createGraphPanel(20, 200);
    this.createActionPanel(420, 200);

    // Controls
    this.createControls(width / 2, height - 30);

    // Auto-refresh metrics
    this.refreshTimer = this.time.addEvent({
      delay: 1000,
      callback: this.refreshMetrics,
      callbackScope: this,
      loop: true,
    });

    // Initial metrics load
    this.loadMetrics();

    // Fade in
    this.cameras.main.fadeIn(300, 0, 0, 0);
  }

  /**
   * Create background
   */
  private createBackground(): void {
    const { width, height } = GAME_CONFIG;

    // Dark tech background
    const bg = this.add.graphics();
    bg.fillStyle(0x0a0a1a, 1);
    bg.fillRect(0, 0, width, height);

    // Grid pattern
    bg.lineStyle(1, 0x1a1a3a, 0.5);
    for (let x = 0; x < width; x += 40) {
      bg.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y < height; y += 40) {
      bg.lineBetween(0, y, width, y);
    }

    // Scanline effect (subtle)
    for (let y = 0; y < height; y += 4) {
      bg.fillStyle(0x000000, 0.1);
      bg.fillRect(0, y, width, 2);
    }
  }

  /**
   * Create title
   */
  private createTitle(x: number, y: number): void {
    this.add.text(x, y, 'AI LEARNING DASHBOARD', {
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '16px',
      color: '#00ff88',
      stroke: '#000000',
      strokeThickness: 2,
    }).setOrigin(0.5);

    // Status indicator
    const statusDot = this.add.circle(x + 180, y, 5, 0x00ff00);
    this.tweens.add({
      targets: statusDot,
      alpha: { from: 1, to: 0.3 },
      duration: 1000,
      yoyo: true,
      repeat: -1,
    });
    
    this.add.text(x + 190, y, 'LEARNING', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#00ff88',
    }).setOrigin(0, 0.5);
  }

  /**
   * Create metrics panel
   */
  private createMetricsPanel(x: number, y: number): void {
    const panelWidth = 240;
    const panelHeight = 120;

    // Panel background
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2a, 0.8);
    bg.fillRoundedRect(x, y, panelWidth, panelHeight, 8);
    bg.lineStyle(2, 0x00ff88, 0.5);
    bg.strokeRoundedRect(x, y, panelWidth, panelHeight, 8);

    // Panel title
    this.add.text(x + 10, y + 10, 'PERFORMANCE METRICS', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#00ff88',
    });

    // Metrics labels and values
    const metricsData = [
      { label: 'Games Played:', key: 'gamesPlayed', format: (v: number) => v.toString() },
      { label: 'Avg Score:', key: 'averageScore', format: (v: number) => Math.round(v).toString() },
      { label: 'Best Score:', key: 'bestScore', format: (v: number) => v.toString() },
      { label: 'Win Rate:', key: 'winRate', format: (v: number) => `${(v * 100).toFixed(1)}%` },
    ];

    metricsData.forEach((data, index) => {
      const labelY = y + 30 + index * 20;
      
      this.add.text(x + 10, labelY, data.label, {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#888888',
      });

      const valueText = this.add.text(x + panelWidth - 10, labelY, '0', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#ffffff',
      }).setOrigin(1, 0);
      
      valueText.setData('metricKey', data.key);
      valueText.setData('formatFn', data.format);
    });
  }

  /**
   * Create learning parameters panel
   */
  private createLearningPanel(x: number, y: number): void {
    const panelWidth = 240;
    const panelHeight = 120;

    // Panel background
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2a, 0.8);
    bg.fillRoundedRect(x, y, panelWidth, panelHeight, 8);
    bg.lineStyle(2, 0x4488ff, 0.5);
    bg.strokeRoundedRect(x, y, panelWidth, panelHeight, 8);

    // Panel title
    this.add.text(x + 10, y + 10, 'LEARNING PARAMETERS', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#4488ff',
    });

    // Parameters
    const params = [
      { label: 'Exploration Rate:', key: 'explorationRate', format: (v: number) => v.toFixed(3) },
      { label: 'Learning Rate:', key: 'learningRate', format: (v: number) => v.toFixed(4) },
      { label: 'Avg Survival:', key: 'averageSurvival', format: (v: number) => `${v.toFixed(1)}s` },
    ];

    params.forEach((param, index) => {
      const labelY = y + 30 + index * 25;
      
      this.add.text(x + 10, labelY, param.label, {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#888888',
      });

      const valueText = this.add.text(x + panelWidth - 10, labelY, '0', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#ffffff',
      }).setOrigin(1, 0);
      
      valueText.setData('metricKey', param.key);
      valueText.setData('formatFn', param.format);

      // Progress bar for exploration rate
      if (param.key === 'explorationRate') {
        const barBg = this.add.graphics();
        barBg.fillStyle(0x333333, 1);
        barBg.fillRect(x + 10, labelY + 15, panelWidth - 20, 4);
        
        const barFill = this.add.graphics();
        barFill.setData('type', 'explorationBar');
      }
    });
  }

  /**
   * Create score history graph panel
   */
  private createGraphPanel(x: number, y: number): void {
    const panelWidth = 380;
    const panelHeight = 180;

    // Panel background
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2a, 0.8);
    bg.fillRoundedRect(x, y, panelWidth, panelHeight, 8);
    bg.lineStyle(2, 0xffaa00, 0.5);
    bg.strokeRoundedRect(x, y, panelWidth, panelHeight, 8);

    // Panel title
    this.add.text(x + 10, y + 10, 'SCORE HISTORY', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ffaa00',
    });

    // Graph area
    this.graphContainer = this.add.container(x + 20, y + 30);
    
    // Draw axes
    const axes = this.add.graphics();
    axes.lineStyle(1, 0x444444, 1);
    axes.lineBetween(0, 0, 0, 120); // Y axis
    axes.lineBetween(0, 120, 340, 120); // X axis
    this.graphContainer.add(axes);

    // Axis labels
    const yLabel = this.add.text(-15, 60, 'Score', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#666666',
    }).setOrigin(0.5).setAngle(-90);
    this.graphContainer.add(yLabel);

    const xLabel = this.add.text(170, 135, 'Games', {
      fontFamily: 'monospace',
      fontSize: '8px',
      color: '#666666',
    }).setOrigin(0.5);
    this.graphContainer.add(xLabel);

    // Graph line (will be updated)
    const graphLine = this.add.graphics();
    graphLine.setData('type', 'scoreGraph');
    this.graphContainer.add(graphLine);
  }

  /**
   * Create action distribution panel
   */
  private createActionPanel(x: number, y: number): void {
    const panelWidth = 160;
    const panelHeight = 180;

    // Panel background
    const bg = this.add.graphics();
    bg.fillStyle(0x1a1a2a, 0.8);
    bg.fillRoundedRect(x, y, panelWidth, panelHeight, 8);
    bg.lineStyle(2, 0xff44aa, 0.5);
    bg.strokeRoundedRect(x, y, panelWidth, panelHeight, 8);

    // Panel title
    this.add.text(x + 10, y + 10, 'ACTION USE', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#ff44aa',
    });

    // Action bars
    const actions = [
      { label: 'Move Left', key: 'moveLeft', color: 0x4488ff },
      { label: 'Move Right', key: 'moveRight', color: 0x4488ff },
      { label: 'Jump', key: 'jump', color: 0x44ff88 },
      { label: 'Attack', key: 'attack', color: 0xff4444 },
      { label: 'Shuriken', key: 'shuriken', color: 0xffaa44 },
    ];

    actions.forEach((action, index) => {
      const barY = y + 30 + index * 28;
      
      // Label
      this.add.text(x + 10, barY, action.label, {
        fontFamily: 'monospace',
        fontSize: '9px',
        color: '#888888',
      });

      // Bar background
      const barBg = this.add.graphics();
      barBg.fillStyle(0x333333, 1);
      barBg.fillRect(x + 10, barY + 12, 140, 8);

      // Bar fill
      const barFill = this.add.graphics();
      barFill.setData('type', 'actionBar');
      barFill.setData('actionKey', action.key);
      barFill.setData('color', action.color);
    });
  }

  /**
   * Create controls
   */
  private createControls(x: number, y: number): void {
    // Back button
    this.createButton(x, y, 'BACK TO MENU', () => this.returnToMenu());

    // Keyboard shortcut
    this.add.text(x, y + 25, 'Press ESC or ENTER to return', {
      fontFamily: 'monospace',
      fontSize: '10px',
      color: '#444444',
    }).setOrigin(0.5);

    // Keyboard handlers
    if (this.input.keyboard) {
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC).on('down', () => this.returnToMenu());
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER).on('down', () => this.returnToMenu());
    }
  }

  /**
   * Create a button
   */
  private createButton(x: number, y: number, text: string, callback: () => void): void {
    const container = this.add.container(x, y);

    const bg = this.add.graphics();
    bg.fillStyle(0x4a4a6a, 1);
    bg.fillRoundedRect(-80, -15, 160, 30, 6);
    container.add(bg);

    const label = this.add.text(0, 0, text, {
      fontFamily: 'monospace',
      fontSize: '12px',
      color: '#ffffff',
    }).setOrigin(0.5);
    container.add(label);

    const hitArea = this.add.rectangle(0, 0, 160, 30, 0xffffff, 0);
    hitArea.setInteractive({ useHandCursor: true });
    container.add(hitArea);

    hitArea.on('pointerover', () => {
      bg.clear();
      bg.fillStyle(0x6a6a8a, 1);
      bg.fillRoundedRect(-80, -15, 160, 30, 6);
      label.setColor('#ffd700');
    });

    hitArea.on('pointerout', () => {
      bg.clear();
      bg.fillStyle(0x4a4a6a, 1);
      bg.fillRoundedRect(-80, -15, 160, 30, 6);
      label.setColor('#ffffff');
    });

    hitArea.on('pointerdown', callback);
  }

  /**
   * Load AI metrics from storage
   */
  private loadMetrics(): void {
    // Load from localStorage (will be replaced with AI system integration)
    const savedMetrics = localStorage.getItem('ninjaGaiden_aiMetrics');
    if (savedMetrics) {
      try {
        const parsed = JSON.parse(savedMetrics);
        this.metrics = { ...this.metrics, ...parsed };
      } catch (e) {
        console.warn('Failed to parse AI metrics:', e);
      }
    }

    // Generate some mock data if empty
    if (this.metrics.scoreHistory.length === 0) {
      this.generateMockData();
    }

    this.updateDisplay();
  }

  /**
   * Generate mock data for demonstration
   */
  private generateMockData(): void {
    // Generate random score history
    for (let i = 0; i < 50; i++) {
      const baseScore = 500 + i * 50;
      const variance = Math.random() * 400 - 200;
      this.metrics.scoreHistory.push(Math.max(0, Math.round(baseScore + variance)));
    }

    this.metrics.gamesPlayed = 50;
    this.metrics.averageScore = this.metrics.scoreHistory.reduce((a, b) => a + b, 0) / 50;
    this.metrics.bestScore = Math.max(...this.metrics.scoreHistory);
    this.metrics.averageSurvival = 45.5;
    this.metrics.explorationRate = 0.35;
    this.metrics.winRate = 0.12;

    // Action distribution (percentages)
    this.metrics.actionDistribution = {
      moveLeft: 25,
      moveRight: 30,
      jump: 15,
      attack: 20,
      shuriken: 10,
    };
  }

  /**
   * Refresh metrics (called on timer)
   */
  private refreshMetrics(): void {
    // Simulate learning progress
    this.metrics.explorationRate = Math.max(0.01, this.metrics.explorationRate * 0.995);
    
    // Add slight improvement to scores
    if (this.metrics.scoreHistory.length > 0) {
      const lastScore = this.metrics.scoreHistory[this.metrics.scoreHistory.length - 1];
      const improvement = Math.random() * 20 - 5;
      this.metrics.scoreHistory.push(Math.max(0, Math.round(lastScore + improvement)));
      
      // Keep history manageable
      if (this.metrics.scoreHistory.length > 100) {
        this.metrics.scoreHistory.shift();
      }
    }

    this.updateDisplay();
  }

  /**
   * Update the dashboard display
   */
  private updateDisplay(): void {
    // Update metric values
    this.children.list.forEach((child) => {
      if (child instanceof Phaser.GameObjects.Text) {
        const key = child.getData('metricKey');
        const formatFn = child.getData('formatFn');
        
        if (key && formatFn) {
          const value = (this.metrics as any)[key];
          child.setText(formatFn(value));
        }
      }
    });

    // Update score graph
    this.updateScoreGraph();

    // Update action bars
    this.updateActionBars();

    // Update exploration bar
    this.updateExplorationBar();
  }

  /**
   * Update the score history graph
   */
  private updateScoreGraph(): void {
    const graphLine = this.graphContainer.getByName('scoreGraph') as Phaser.GameObjects.Graphics ||
      this.graphContainer.list.find((c) => c.getData('type') === 'scoreGraph') as Phaser.GameObjects.Graphics;
    
    if (!graphLine) return;

    graphLine.clear();

    const history = this.metrics.scoreHistory;
    if (history.length < 2) return;

    const maxScore = Math.max(...history, 1000);
    const graphWidth = 340;
    const graphHeight = 120;
    const stepX = graphWidth / Math.min(history.length - 1, 50);

    // Draw line
    graphLine.lineStyle(2, 0xffaa00, 1);
    graphLine.beginPath();

    const startIdx = Math.max(0, history.length - 50);
    for (let i = startIdx; i < history.length; i++) {
      const x = (i - startIdx) * stepX;
      const y = graphHeight - (history[i] / maxScore) * graphHeight;
      
      if (i === startIdx) {
        graphLine.moveTo(x, y);
      } else {
        graphLine.lineTo(x, y);
      }
    }
    graphLine.strokePath();

    // Draw points
    for (let i = startIdx; i < history.length; i++) {
      const x = (i - startIdx) * stepX;
      const y = graphHeight - (history[i] / maxScore) * graphHeight;
      graphLine.fillStyle(0xffaa00, 1);
      graphLine.fillCircle(x, y, 2);
    }
  }

  /**
   * Update action distribution bars
   */
  private updateActionBars(): void {
    const actions = this.metrics.actionDistribution;
    const total = Object.values(actions).reduce((a, b) => a + b, 0) || 1;

    this.children.list.forEach((child) => {
      if (child instanceof Phaser.GameObjects.Graphics && child.getData('type') === 'actionBar') {
        child.clear();
        
        const key = child.getData('actionKey') as keyof typeof actions;
        const color = child.getData('color');
        const percentage = actions[key] / total;
        
        // Get position from sibling text (hacky but works for this simple case)
        const barWidth = 140 * percentage;
        child.fillStyle(color, 1);
        child.fillRect(30, child.y - 468, barWidth, 8); // Approximate positioning
      }
    });
  }

  /**
   * Update exploration rate bar
   */
  private updateExplorationBar(): void {
    this.children.list.forEach((child) => {
      if (child instanceof Phaser.GameObjects.Graphics && child.getData('type') === 'explorationBar') {
        child.clear();
        child.fillStyle(0x00ff88, 1);
        child.fillRect(30, child.y - 175, 200 * this.metrics.explorationRate, 4);
      }
    });
  }

  /**
   * Return to main menu
   */
  private returnToMenu(): void {
    this.refreshTimer.remove();
    
    this.cameras.main.fadeOut(300, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => {
      this.scene.start('MenuScene');
    });
  }
}
