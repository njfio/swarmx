/**
 * Ninja Dungeon RL - Training Scene
 * 
 * AI training visualization scene showing real-time metrics,
 * reward charts, and training progress.
 */

import Phaser from 'phaser';
import { TrainingSceneData, AgentMetrics, EpisodeMetrics } from '@types/index';
import { DQNAgent } from '@ai/agent';

// Chart configuration
interface ChartConfig {
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  data: number[];
  maxDataPoints: number;
  color: number;
  labelColor: string;
}

// Dashboard layout constants
const DASHBOARD = {
  padding: 20,
  chartHeight: 120,
  chartWidth: 280,
  statsWidth: 200,
  colors: {
    background: 0x1a1a2e,
    panel: 0x16213e,
    border: 0x0f3460,
    accent: 0xe94560,
    text: '#e94560',
    textDim: '#a0a0a0',
    chart: 0x00ff88,
    reward: 0x00aaff,
    loss: 0xff6600,
    epsilon: 0xff00ff
  }
};

export class TrainingScene extends Phaser.Scene {
  private agent: DQNAgent | null = null;
  private isTraining: boolean = false;
  private isPaused: boolean = false;
  
  // Metrics tracking
  private episodeMetrics: EpisodeMetrics[] = [];
  private rewards: number[] = [];
  private losses: number[] = [];
  private epsilons: number[] = [];
  
  // Display elements
  private charts: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private statTexts: Map<string, Phaser.GameObjects.Text> = new Map();
  private controlButtons: Phaser.GameObjects.Text[] = [];
  private statusText!: Phaser.GameObjects.Text;
  private episodeText!: Phaser.GameObjects.Text;
  
  // Training state
  private currentEpisode: number = 0;
  private episodesPerSecond: number = 0;
  private lastEpisodeTime: number = 0;
  
  constructor() {
    super({ key: 'TrainingScene' });
  }
  
  /**
   * Initialize training scene
   */
  init(data: TrainingSceneData): void {
    if (data.agent) {
      // Resume from existing agent state
      this.agent = new DQNAgent();
      // TODO: Load agent state
    }
  }
  
  /**
   * Create training dashboard
   */
  create(): void {
    const { width, height } = this.cameras.main;
    
    // Create background
    this.createBackground();
    
    // Create title
    this.add.text(width / 2, 30, 'AI TRAINING DASHBOARD', {
      fontFamily: '"Courier New", monospace',
      fontSize: '28px',
      color: DASHBOARD.colors.text,
      fontStyle: 'bold'
    }).setOrigin(0.5);
    
    // Create charts
    this.createCharts();
    
    // Create statistics panel
    this.createStatsPanel();
    
    // Create control buttons
    this.createControls();
    
    // Create status display
    this.createStatusDisplay();
    
    // Setup keyboard shortcuts
    this.setupInput();
    
    // Initialize agent if not provided
    if (!this.agent) {
      this.initializeAgent();
    }
  }
  
  /**
   * Create background
   */
  private createBackground(): void {
    const { width, height } = this.cameras.main;
    
    // Gradient background
    const bg = this.add.graphics();
    bg.fillGradientStyle(DASHBOARD.colors.background, DASHBOARD.colors.background, 
                         0x0f0f1e, 0x0f0f1e);
    bg.fillRect(0, 0, width, height);
  }
  
  /**
   * Create metric charts
   */
  private createCharts(): void {
    const { width } = this.cameras.main;
    const startX = DASHBOARD.padding;
    const startY = 80;
    const chartSpacing = DASHBOARD.chartWidth + DASHBOARD.padding;
    
    // Reward chart
    this.createChart({
      title: 'Episode Rewards',
      x: startX,
      y: startY,
      width: DASHBOARD.chartWidth,
      height: DASHBOARD.chartHeight,
      data: this.rewards,
      maxDataPoints: 100,
      color: DASHBOARD.colors.chart,
      labelColor: DASHBOARD.colors.textDim
    });
    
    // Loss chart
    this.createChart({
      title: 'Training Loss',
      x: startX + chartSpacing,
      y: startY,
      width: DASHBOARD.chartWidth,
      height: DASHBOARD.chartHeight,
      data: this.losses,
      maxDataPoints: 100,
      color: DASHBOARD.colors.loss,
      labelColor: DASHBOARD.colors.textDim
    });
    
    // Epsilon chart
    this.createChart({
      title: 'Exploration Rate (ε)',
      x: startX + chartSpacing * 2,
      y: startY,
      width: DASHBOARD.chartWidth,
      height: DASHBOARD.chartHeight,
      data: this.epsilons,
      maxDataPoints: 100,
      color: DASHBOARD.colors.epsilon,
      labelColor: DASHBOARD.colors.textDim
    });
  }
  
  /**
   * Create a single chart
   */
  private createChart(config: ChartConfig): void {
    const { x, y, width, height, title, color, labelColor } = config;
    const chartKey = title.toLowerCase().replace(/\s+/g, '_');
    
    // Panel background
    const panel = this.add.graphics();
    panel.fillStyle(DASHBOARD.colors.panel, 1);
    panel.fillRoundedRect(x, y, width, height + 30, 8);
    panel.lineStyle(1, DASHBOARD.colors.border);
    panel.strokeRoundedRect(x, y, width, height + 30, 8);
    
    // Title
    this.add.text(x + width / 2, y + 15, title, {
      fontFamily: '"Courier New", monospace',
      fontSize: '14px',
      color: labelColor
    }).setOrigin(0.5);
    
    // Chart area
    const chartGraphics = this.add.graphics();
    chartGraphics.setPosition(x + 10, y + 35);
    this.charts.set(chartKey, chartGraphics);
  }
  
  /**
   * Update a chart with new data
   */
  private updateChart(key: string, data: number[], color: number): void {
    const chart = this.charts.get(key);
    if (!chart) return;
    
    const chartWidth = DASHBOARD.chartWidth - 20;
    const chartHeight = DASHBOARD.chartHeight - 20;
    
    chart.clear();
    
    if (data.length < 2) return;
    
    // Find data range
    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;
    
    // Draw line
    chart.lineStyle(2, color, 1);
    chart.beginPath();
    
    const step = chartWidth / (data.length - 1);
    
    data.forEach((value, index) => {
      const px = index * step;
      const py = chartHeight - ((value - min) / range) * chartHeight;
      
      if (index === 0) {
        chart.moveTo(px, py);
      } else {
        chart.lineTo(px, py);
      }
    });
    
    chart.strokePath();
    
    // Draw current value label
    const currentValue = data[data.length - 1];
    const formattedValue = Math.abs(currentValue) < 100 
      ? currentValue.toFixed(2) 
      : Math.round(currentValue).toString();
    
    // Add text for current value
    const labelText = this.add.text(
      chart.x + chartWidth - 5,
      chart.y + 5,
      formattedValue,
      {
        fontFamily: '"Courier New", monospace',
        fontSize: '12px',
        color: '#ffffff'
      }
    ).setOrigin(1, 0);
    
    // Remove after next update
    this.time.delayedCall(100, () => labelText.destroy());
  }
  
  /**
   * Create statistics panel
   */
  private createStatsPanel(): void {
    const { width } = this.cameras.main;
    const startX = DASHBOARD.padding;
    const startY = DASHBOARD.chartHeight + 120;
    const panelWidth = width - DASHBOARD.padding * 2;
    
    // Panel background
    const panel = this.add.graphics();
    panel.fillStyle(DASHBOARD.colors.panel, 1);
    panel.fillRoundedRect(startX, startY, panelWidth, 180, 8);
    panel.lineStyle(1, DASHBOARD.colors.border);
    panel.strokeRoundedRect(startX, startY, panelWidth, 180, 8);
    
    // Title
    this.add.text(startX + panelWidth / 2, startY + 15, 'TRAINING STATISTICS', {
      fontFamily: '"Courier New", monospace',
      fontSize: '16px',
      color: DASHBOARD.colors.text,
      fontStyle: 'bold'
    }).setOrigin(0.5);
    
    // Stats grid
    const stats = [
      { key: 'episodes', label: 'Episodes', value: '0' },
      { key: 'avg_reward', label: 'Avg Reward (100)', value: '0.00' },
      { key: 'best_reward', label: 'Best Reward', value: '0.00' },
      { key: 'epsilon', label: 'Epsilon (ε)', value: '1.000' },
      { key: 'memory', label: 'Memory', value: '0/100000' },
      { key: 'loss', label: 'Last Loss', value: '0.0000' },
      { key: 'eps', label: 'Episodes/sec', value: '0.0' },
      { key: 'success', label: 'Success Rate', value: '0%' }
    ];
    
    const cols = 4;
    const cellWidth = (panelWidth - 40) / cols;
    const cellHeight = 50;
    
    stats.forEach((stat, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = startX + 20 + col * cellWidth;
      const y = startY + 45 + row * cellHeight;
      
      // Label
      this.add.text(x, y, stat.label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '11px',
        color: DASHBOARD.colors.textDim
      });
      
      // Value
      const valueText = this.add.text(x, y + 18, stat.value, {
        fontFamily: '"Courier New", monospace',
        fontSize: '16px',
        color: '#ffffff',
        fontStyle: 'bold'
      });
      
      this.statTexts.set(stat.key, valueText);
    });
  }
  
  /**
   * Update statistics display
   */
  private updateStats(metrics: AgentMetrics): void {
    const updateText = (key: string, value: string) => {
      const text = this.statTexts.get(key);
      if (text) text.setText(value);
    };
    
    updateText('episodes', metrics.totalEpisodes.toString());
    updateText('avg_reward', metrics.averageReward.toFixed(2));
    updateText('best_reward', metrics.bestReward.toFixed(2));
    updateText('epsilon', metrics.currentEpsilon.toFixed(4));
    updateText('memory', `${metrics.memoryUsage}/100000`);
    updateText('loss', metrics.trainingLoss.toFixed(4));
    updateText('eps', metrics.episodesPerSecond.toFixed(1));
    
    // Calculate success rate (placeholder)
    const successRate = this.episodeMetrics.length > 0
      ? (this.episodeMetrics.filter(m => m.levelsCompleted > 0).length / this.episodeMetrics.length * 100).toFixed(0)
      : '0';
    updateText('success', `${successRate}%`);
  }
  
  /**
   * Create control buttons
   */
  private createControls(): void {
    const { width, height } = this.cameras.main;
    const startY = height - 100;
    
    const buttons = [
      { label: '[SPACE] Start Training', action: () => this.toggleTraining() },
      { label: '[R] Reset Agent', action: () => this.resetAgent() },
      { label: '[S] Save Model', action: () => this.saveModel() },
      { label: '[L] Load Model', action: () => this.loadModel() },
      { label: '[ESC] Return to Menu', action: () => this.returnToMenu() }
    ];
    
    const buttonSpacing = width / buttons.length;
    
    buttons.forEach((btn, index) => {
      const x = buttonSpacing * index + buttonSpacing / 2;
      
      const text = this.add.text(x, startY, btn.label, {
        fontFamily: '"Courier New", monospace',
        fontSize: '12px',
        color: DASHBOARD.colors.textDim,
        align: 'center'
      }).setOrigin(0.5).setInteractive();
      
      text.on('pointerover', () => text.setColor(DASHBOARD.colors.text));
      text.on('pointerout', () => text.setColor(DASHBOARD.colors.textDim));
      text.on('pointerdown', btn.action);
      
      this.controlButtons.push(text);
    });
  }
  
  /**
   * Create status display
   */
  private createStatusDisplay(): void {
    const { width, height } = this.cameras.main;
    
    // Status text
    this.statusText = this.add.text(width / 2, height - 40, 'Status: Ready', {
      fontFamily: '"Courier New", monospace',
      fontSize: '14px',
      color: DASHBOARD.colors.textDim
    }).setOrigin(0.5);
    
    // Episode counter
    this.episodeText = this.add.text(width - DASHBOARD.padding, height - 40, 'Episode: 0', {
      fontFamily: '"Courier New", monospace',
      fontSize: '14px',
      color: DASHBOARD.colors.text
    }).setOrigin(1, 0.5);
  }
  
  /**
   * Setup keyboard shortcuts
   */
  private setupInput(): void {
    this.input.keyboard!.on('keydown-SPACE', () => this.toggleTraining());
    this.input.keyboard!.on('keydown-R', () => this.resetAgent());
    this.input.keyboard!.on('keydown-S', () => this.saveModel());
    this.input.keyboard!.on('keydown-L', () => this.loadModel());
    this.input.keyboard!.on('keydown-ESC', () => this.returnToMenu());
    this.input.keyboard!.on('keydown-P', () => this.togglePause());
  }
  
  /**
   * Initialize DQN agent
   */
  private initializeAgent(): void {
    this.agent = new DQNAgent();
    this.setStatus('Agent initialized');
  }
  
  /**
   * Toggle training on/off
   */
  private toggleTraining(): void {
    if (!this.agent) {
      this.initializeAgent();
    }
    
    this.isTraining = !this.isTraining;
    
    if (this.isTraining) {
      this.setStatus('Training in progress...');
      this.lastEpisodeTime = performance.now();
      this.runTrainingLoop();
    } else {
      this.setStatus('Training paused');
    }
  }
  
  /**
   * Toggle pause
   */
  private togglePause(): void {
    this.isPaused = !this.isPaused;
    this.setStatus(this.isPaused ? 'Paused' : 'Resumed');
  }
  
  /**
   * Main training loop
   */
  private async runTrainingLoop(): Promise<void> {
    while (this.isTraining && !this.isPaused) {
      const episodeStart = performance.now();
      
      // Run single episode
      const metrics = await this.runEpisode();
      
      // Update tracking
      this.episodeMetrics.push(metrics);
      this.rewards.push(metrics.totalReward);
      this.losses.push(metrics.loss);
      this.epsilons.push(this.agent?.getMetrics().currentEpsilon || 0);
      
      // Limit data points
      if (this.rewards.length > 100) this.rewards.shift();
      if (this.losses.length > 100) this.losses.shift();
      if (this.epsilons.length > 100) this.epsilons.shift();
      
      // Calculate episodes per second
      const episodeTime = performance.now() - episodeStart;
      this.episodesPerSecond = 1000 / episodeTime;
      
      // Update display
      this.currentEpisode++;
      this.episodeText.setText(`Episode: ${this.currentEpisode}`);
      
      // Update charts
      this.updateChart('episode_rewards', this.rewards, DASHBOARD.colors.chart);
      this.updateChart('training_loss', this.losses, DASHBOARD.colors.loss);
      this.updateChart('exploration_rate_(ε)', this.epsilons, DASHBOARD.colors.epsilon);
      
      // Update stats
      if (this.agent) {
        const agentMetrics = this.agent.getMetrics();
        agentMetrics.episodesPerSecond = this.episodesPerSecond;
        this.updateStats(agentMetrics);
      }
      
      // Yield to prevent blocking
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }
  
  /**
   * Run a single training episode
   */
  private async runEpisode(): Promise<EpisodeMetrics> {
    // Simulate episode metrics (placeholder - would run actual game)
    const metrics: EpisodeMetrics = {
      episode: this.currentEpisode,
      totalReward: Math.random() * 100 - 20,
      steps: Math.floor(Math.random() * 500) + 100,
      enemiesDefeated: Math.floor(Math.random() * 5),
      itemsCollected: Math.floor(Math.random() * 3),
      damageTaken: Math.floor(Math.random() * 50),
      levelsCompleted: Math.random() > 0.9 ? 1 : 0,
      died: Math.random() > 0.7,
      epsilon: this.agent?.getMetrics().currentEpsilon || 1,
      loss: Math.random() * 0.1,
      duration: 0
    };
    
    return metrics;
  }
  
  /**
   * Reset the agent
   */
  private resetAgent(): void {
    this.agent = new DQNAgent();
    this.episodeMetrics = [];
    this.rewards = [];
    this.losses = [];
    this.epsilons = [1.0];
    this.currentEpisode = 0;
    
    this.episodeText.setText('Episode: 0');
    this.setStatus('Agent reset');
    
    // Clear charts
    this.charts.forEach(chart => chart.clear());
    
    // Reset stats display
    this.updateStats({
      totalEpisodes: 0,
      totalSteps: 0,
      currentEpsilon: 1.0,
      averageReward: 0,
      bestReward: 0,
      trainingLoss: 0,
      memoryUsage: 0,
      episodesPerSecond: 0
    });
  }
  
  /**
   * Save model to localStorage
   */
  private async saveModel(): Promise<void> {
    if (!this.agent) return;
    
    try {
      await this.agent.save('local');
      this.setStatus('Model saved');
    } catch (error) {
      this.setStatus(`Save failed: ${error}`);
    }
  }
  
  /**
   * Load model from localStorage
   */
  private async loadModel(): Promise<void> {
    try {
      if (!this.agent) {
        this.agent = new DQNAgent();
      }
      await this.agent.load('local');
      this.setStatus('Model loaded');
    } catch (error) {
      this.setStatus(`Load failed: ${error}`);
    }
  }
  
  /**
   * Return to main menu
   */
  private returnToMenu(): void {
    this.isTraining = false;
    this.scene.start('MenuScene');
  }
  
  /**
   * Set status message
   */
  private setStatus(message: string): void {
    this.statusText.setText(`Status: ${message}`);
    this.statusText.setColor(DASHBOARD.colors.text);
  }
  
  /**
   * Update loop
   */
  update(_time: number, _delta: number): void {
    // Training loop runs asynchronously
  }
}
