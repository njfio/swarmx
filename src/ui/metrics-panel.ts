/**
 * Ninja Dungeon RL - AI Metrics Panel Component
 * 
 * Displays real-time AI training metrics including episode count,
 * average reward, exploration rate, and training loss.
 */

import Phaser from 'phaser';
import { AgentMetrics } from '@types/index';

// Metrics panel configuration
interface MetricsPanelConfig {
  x: number;
  y: number;
  width: number;
  height: number;
  showCharts: boolean;
  showStats: boolean;
  showControls: boolean;
  backgroundColor: number;
  borderColor: number;
  textColor: string;
  accentColor: string;
  chartColors: {
    reward: number;
    loss: number;
    epsilon: number;
  };
}

const DEFAULT_CONFIG: MetricsPanelConfig = {
  x: 10,
  y: 10,
  width: 300,
  height: 400,
  showCharts: true,
  showStats: true,
  showControls: true,
  backgroundColor: 0x16213e,
  borderColor: 0x0f3460,
  textColor: '#a0a0a0',
  accentColor: '#e94560',
  chartColors: {
    reward: 0x00ff88,
    loss: 0xff6600,
    epsilon: 0xff00ff
  }
};

export class MetricsPanel {
  private scene: Phaser.Scene;
  private config: MetricsPanelConfig;
  
  private container!: Phaser.GameObjects.Container;
  private background!: Phaser.GameObjects.Graphics;
  private titleText!: Phaser.GameObjects.Text;
  
  // Stats display
  private statTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private statLabels: Map<string, Phaser.GameObjects.Text> = new Map();
  
  // Charts
  private rewardChart!: Phaser.GameObjects.Graphics;
  private lossChart!: Phaser.GameObjects.Graphics;
  private epsilonChart!: Phaser.GameObjects.Graphics;
  
  // Chart data
  private rewardHistory: number[] = [];
  private lossHistory: number[] = [];
  private epsilonHistory: number[] = [];
  private maxDataPoints: number = 100;
  
  // Control buttons
  private controlButtons: Phaser.GameObjects.Text[] = [];
  
  private isTraining: boolean = false;
  private onToggleTraining?: () => void;
  private onReset?: () => void;
  private onSave?: () => void;
  private onLoad?: () => void;
  
  /**
   * Create metrics panel
   */
  constructor(scene: Phaser.Scene, config: Partial<MetricsPanelConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.create();
  }
  
  /**
   * Create panel UI
   */
  private create(): void {
    const { x, y, width, height } = this.config;
    
    // Container
    this.container = this.scene.add.container(x, y);
    this.container.setScrollFactor(0);
    this.container.setDepth(150);
    
    // Background
    this.background = this.scene.add.graphics();
    this.background.fillStyle(this.config.backgroundColor, 0.95);
    this.background.fillRoundedRect(0, 0, width, height, 8);
    this.background.lineStyle(1, this.config.borderColor);
    this.background.strokeRoundedRect(0, 0, width, height, 8);
    this.container.add(this.background);
    
    // Title
    this.titleText = this.scene.add.text(width / 2, 20, 'AI TRAINING METRICS', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: this.config.accentColor,
      fontStyle: 'bold'
    }).setOrigin(0.5);
    this.container.add(this.titleText);
    
    // Create sections
    let currentY = 50;
    
    if (this.config.showCharts) {
      currentY = this.createCharts(currentY);
    }
    
    if (this.config.showStats) {
      currentY = this.createStats(currentY);
    }
    
    if (this.config.showControls) {
      this.createControls(currentY);
    }
    
    // Initially hidden
    this.container.setVisible(false);
  }
  
  /**
   * Create chart section
   */
  private createCharts(startY: number): number {
    const { width } = this.config;
    const chartWidth = width - 40;
    const chartHeight = 60;
    const chartSpacing = 10;
    
    // Reward chart
    this.scene.add.text(20, startY, 'Episode Rewards', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: this.config.textColor
    });
    this.container.add(this.scene.children.getByName('rewardLabel') || 
      this.scene.add.text(20, startY, 'Episode Rewards', {
        fontFamily: '"Courier New", monospace',
        fontSize: '12px',
        color: this.config.textColor
      })
    );
    
    this.rewardChart = this.scene.add.graphics();
    this.rewardChart.setPosition(20, startY + 20);
    this.container.add(this.rewardChart);
    
    // Loss chart
    this.scene.add.text(20, startY + chartHeight + chartSpacing + 20, 'Training Loss', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: this.config.textColor
    });
    
    this.lossChart = this.scene.add.graphics();
    this.lossChart.setPosition(20, startY + chartHeight + chartSpacing + 40);
    this.container.add(this.lossChart);
    
    // Epsilon chart
    this.scene.add.text(20, startY + (chartHeight + chartSpacing) * 2 + 20, 'Exploration Rate (ε)', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: this.config.textColor
    });
    
    this.epsilonChart = this.scene.add.graphics();
    this.epsilonChart.setPosition(20, startY + (chartHeight + chartSpacing) * 2 + 40);
    this.container.add(this.epsilonChart);
    
    return startY + (chartHeight + chartSpacing) * 3 + 20;
  }
  
  /**
   * Create stats section
   */
  private createStats(startY: number): number {
    const stats = [
      { key: 'episodes', label: 'Episodes', value: '0' },
      { key: 'avg_reward', label: 'Avg Reward (100)', value: '0.00' },
      { key: 'best_reward', label: 'Best Reward', value: '0.00' },
      { key: 'epsilon', label: 'Epsilon (ε)', value: '1.0000' },
      { key: 'loss', label: 'Training Loss', value: '0.0000' },
      { key: 'memory', label: 'Memory Buffer', value: '0/100000' },
      { key: 'steps', label: 'Total Steps', value: '0' }
    ];
    
    const cols = 2;
    const cellWidth = (this.config.width - 40) / cols;
    
    stats.forEach((stat, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = 20 + col * cellWidth;
      const y = startY + row * 40;
      
      // Label
      const label = this.scene.add.text(x, y, stat.label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '11px',
        color: this.config.textColor
      });
      this.container.add(label);
      this.statLabels.set(stat.key, label);
      
      // Value
      const value = this.scene.add.text(x, y + 15, stat.value, {
        fontFamily: '"Courier New", monospace',
        fontSize: '16px',
        color: '#ffffff',
        fontStyle: 'bold'
      });
      this.container.add(value);
      this.statTexts.set(stat.key, value);
    });
    
    return startY + Math.ceil(stats.length / cols) * 40 + 10;
  }
  
  /**
   * Create control buttons
   */
  private createControls(startY: number): void {
    const buttons = [
      { label: '[SPACE] Start/Stop', action: 'toggle' },
      { label: '[R] Reset', action: 'reset' },
      { label: '[S] Save Model', action: 'save' },
      { label: '[L] Load Model', action: 'load' }
    ];
    
    const buttonSpacing = this.config.width / buttons.length;
    
    buttons.forEach((btn, index) => {
      const x = buttonSpacing * index + buttonSpacing / 2;
      const text = this.scene.add.text(x, startY, btn.label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '10px',
        color: this.config.textColor,
        align: 'center'
      }).setOrigin(0.5).setInteractive();
      
      text.on('pointerover', () => text.setColor(this.config.accentColor));
      text.on('pointerout', () => text.setColor(this.config.textColor));
      text.on('pointerdown', () => this.handleControlAction(btn.action));
      
      this.container.add(text);
      this.controlButtons.push(text);
    });
  }
  
  /**
   * Handle control button action
   */
  private handleControlAction(action: string): void {
    switch (action) {
      case 'toggle':
        this.isTraining = !this.isTraining;
        if (this.onToggleTraining) this.onToggleTraining();
        break;
      case 'reset':
        this.resetData();
        if (this.onReset) this.onReset();
        break;
      case 'save':
        if (this.onSave) this.onSave();
        break;
      case 'load':
        if (this.onLoad) this.onLoad();
        break;
    }
  }
  
  /**
   * Update metrics display
   */
  updateMetrics(metrics: AgentMetrics): void {
    this.updateStat('episodes', metrics.totalEpisodes.toString());
    this.updateStat('avg_reward', metrics.averageReward.toFixed(2));
    this.updateStat('best_reward', metrics.bestReward.toFixed(2));
    this.updateStat('epsilon', metrics.currentEpsilon.toFixed(4));
    this.updateStat('loss', metrics.trainingLoss.toFixed(4));
    this.updateStat('memory', `${metrics.memoryUsage}/100000`);
    this.updateStat('steps', metrics.totalSteps.toString());
  }
  
  /**
   * Update a single stat value
   */
  private updateStat(key: string, value: string): void {
    const text = this.statTexts.get(key);
    if (text) text.setText(value);
  }
  
  /**
   * Add data point to charts
   */
  addDataPoint(reward: number, loss: number, epsilon: number): void {
    this.rewardHistory.push(reward);
    this.lossHistory.push(loss);
    this.epsilonHistory.push(epsilon);
    
    // Limit data points
    if (this.rewardHistory.length > this.maxDataPoints) {
      this.rewardHistory.shift();
      this.lossHistory.shift();
      this.epsilonHistory.shift();
    }
    
    this.updateCharts();
  }
  
  /**
   * Update chart displays
   */
  private updateCharts(): void {
    const chartWidth = this.config.width - 40;
    const chartHeight = 60;
    
    // Reward chart
    this.drawChart(this.rewardChart, this.rewardHistory, chartWidth, chartHeight, this.config.chartColors.reward);
    
    // Loss chart
    this.drawChart(this.lossChart, this.lossHistory, chartWidth, chartHeight, this.config.chartColors.loss);
    
    // Epsilon chart
    this.drawChart(this.epsilonChart, this.epsilonHistory, chartWidth, chartHeight, this.config.chartColors.epsilon);
  }
  
  /**
   * Draw a line chart
   */
  private drawChart(
    graphics: Phaser.GameObjects.Graphics,
    data: number[],
    width: number,
    height: number,
    color: number
  ): void {
    graphics.clear();
    
    if (data.length < 2) return;
    
    // Find data range
    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;
    
    // Draw line
    graphics.lineStyle(2, color, 1);
    graphics.beginPath();
    
    const step = width / (data.length - 1);
    
    data.forEach((value, index) => {
      const px = index * step;
      const py = height - ((value - min) / range) * height;
      
      if (index === 0) {
        graphics.moveTo(px, py);
      } else {
        graphics.lineTo(px, py);
      }
    });
    
    graphics.strokePath();
    
    // Draw current value
    const currentValue = data[data.length - 1];
    const formattedValue = Math.abs(currentValue) < 100 
      ? currentValue.toFixed(2) 
      : Math.round(currentValue).toString();
    
    graphics.fillStyle(0xffffff, 1);
    graphics.fillCircle(width - 5, height - ((currentValue - min) / range) * height, 3);
  }
  
  /**
   * Reset all data
   */
  resetData(): void {
    this.rewardHistory = [];
    this.lossHistory = [];
    this.epsilonHistory = [1.0];
    this.isTraining = false;
    
    this.updateCharts();
    
    // Reset stats
    this.statTexts.forEach(text => text.setText('0'));
    this.updateStat('epsilon', '1.0000');
  }
  
  /**
   * Set training state
   */
  setTrainingState(training: boolean): void {
    this.isTraining = training;
  }
  
  /**
   * Set callback for training toggle
   */
  setOnToggleTraining(callback: () => void): void {
    this.onToggleTraining = callback;
  }
  
  /**
   * Set callback for reset
   */
  setOnReset(callback: () => void): void {
    this.onReset = callback;
  }
  
  /**
   * Set callback for save
   */
  setOnSave(callback: () => void): void {
    this.onSave = callback;
  }
  
  /**
   * Set callback for load
   */
  setOnLoad(callback: () => void): void {
    this.onLoad = callback;
  }
  
  /**
   * Toggle visibility
   */
  toggle(): void {
    this.container.setVisible(!this.container.visible);
  }
  
  /**
   * Set visibility
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
  }
  
  /**
   * Set position
   */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }
  
  /**
   * Destroy the panel
   */
  destroy(): void {
    this.container.destroy();
  }
  
  /**
   * Export data as CSV
   */
  exportCSV(): string {
    let csv = 'episode,reward,loss,epsilon\n';
    
    for (let i = 0; i < this.rewardHistory.length; i++) {
      csv += `${i + 1},${this.rewardHistory[i]},${this.lossHistory[i]},${this.epsilonHistory[i]}\n`;
    }
    
    return csv;
  }
}

export type { MetricsPanelConfig };
