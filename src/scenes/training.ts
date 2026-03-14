/**
 * Training Scene - AI training visualization
 */

import Phaser from 'phaser';
import { TrainingMetric } from '../types/index';

export class TrainingScene extends Phaser.Scene {
  private metricsHistory: TrainingMetric[] = [];
  private episodeText!: Phaser.GameObjects.Text;
  private rewardText!: Phaser.GameObjects.Text;
  private epsilonText!: Phaser.GameObjects.Text;
  private lossText!: Phaser.GameObjects.Text;
  private rewardChart!: Phaser.GameObjects.Graphics;
  private lossChart!: Phaser.GameObjects.Graphics;
  
  private chartWidth: number = 300;
  private chartHeight: number = 100;
  private maxDataPoints: number = 100;

  constructor() {
    super({ key: 'TrainingScene' });
  }

  create(): void {
    console.log('[TrainingScene] Creating training visualization...');
    
    // Background
    this.cameras.main.setBackgroundColor('#0a0a1a');
    
    // Title
    this.add.text(this.cameras.main.width / 2, 20, 'AI TRAINING DASHBOARD', {
      font: 'bold 24px monospace',
      color: '#e94560'
    }).setOrigin(0.5);
    
    // Stats panel
    this.createStatsPanel();
    
    // Charts
    this.createCharts();
    
    // Controls
    this.createControls();
    
    // Start simulated training loop
    this.startTrainingSimulation();
  }

  private createStatsPanel(): void {
    const panelX = 20;
    const panelY = 60;
    const lineHeight = 25;
    
    // Panel background
    this.add.rectangle(panelX, panelY, 200, 150, 0x1a1a2e)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xe94560);
    
    // Stats labels and values
    this.episodeText = this.add.text(panelX + 10, panelY + 10, 'Episode: 0', {
      font: '14px monospace',
      color: '#ffffff'
    });
    
    this.rewardText = this.add.text(panelX + 10, panelY + 10 + lineHeight, 'Avg Reward: 0.00', {
      font: '14px monospace',
      color: '#2ecc71'
    });
    
    this.epsilonText = this.add.text(panelX + 10, panelY + 10 + lineHeight * 2, 'Epsilon: 1.000', {
      font: '14px monospace',
      color: '#f39c12'
    });
    
    this.lossText = this.add.text(panelX + 10, panelY + 10 + lineHeight * 3, 'Loss: 0.0000', {
      font: '14px monospace',
      color: '#e74c3c'
    });
    
    this.add.text(panelX + 10, panelY + 10 + lineHeight * 4, 'Buffer: 0/100000', {
      font: '14px monospace',
      color: '#9b59b6'
    });
  }

  private createCharts(): void {
    const chartY = 230;
    const padding = 20;
    
    // Reward chart
    this.add.text(padding, chartY, 'Reward History', {
      font: '12px monospace',
      color: '#2ecc71'
    });
    
    this.add.rectangle(padding, chartY + 20, this.chartWidth, this.chartHeight, 0x1a1a2e)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0x2ecc71);
    
    this.rewardChart = this.add.graphics();
    this.rewardChart.setPosition(padding, chartY + 20);
    
    // Loss chart
    const lossChartX = padding + this.chartWidth + 40;
    
    this.add.text(lossChartX, chartY, 'Training Loss', {
      font: '12px monospace',
      color: '#e74c3c'
    });
    
    this.add.rectangle(lossChartX, chartY + 20, this.chartWidth, this.chartHeight, 0x1a1a2e)
      .setOrigin(0, 0)
      .setStrokeStyle(1, 0xe74c3c);
    
    this.lossChart = this.add.graphics();
    this.lossChart.setPosition(lossChartX, chartY + 20);
  }

  private createControls(): void {
    const y = this.cameras.main.height - 50;
    const centerX = this.cameras.main.width / 2;
    
    // Speed controls
    const speeds = ['1x', '5x', '10x', 'MAX'];
    const buttonWidth = 60;
    const startX = centerX - (speeds.length * buttonWidth) / 2;
    
    speeds.forEach((speed, index) => {
      const x = startX + index * (buttonWidth + 10) + buttonWidth / 2;
      
      const button = this.add.text(x, y, speed, {
        font: '14px monospace',
        color: '#ffffff',
        backgroundColor: '#333344',
        padding: { x: 10, y: 5 }
      }).setOrigin(0.5);
      
      button.setInteractive({ useHandCursor: true });
      
      button.on('pointerover', () => button.setColor('#e94560'));
      button.on('pointerout', () => button.setColor('#ffffff'));
      button.on('pointerdown', () => {
        console.log(`[TrainingScene] Training speed set to ${speed}`);
      });
    });
    
    // Back button
    const backButton = this.add.text(20, y, '< Back to Menu', {
      font: '14px monospace',
      color: '#888888'
    });
    
    backButton.setInteractive({ useHandCursor: true });
    backButton.on('pointerover', () => backButton.setColor('#e94560'));
    backButton.on('pointerout', () => backButton.setColor('#888888'));
    backButton.on('pointerdown', () => {
      this.scene.start('MenuScene');
    });
  }

  private startTrainingSimulation(): void {
    // Simulate training metrics
    let episode = 0;
    let epsilon = 1.0;
    let avgReward = -100;
    
    // Update every 500ms
    this.time.addEvent({
      delay: 500,
      loop: true,
      callback: () => {
        episode++;
        
        // Simulate reward improvement
        const episodeReward = avgReward + (Math.random() - 0.3) * 50;
        avgReward = avgReward * 0.95 + episodeReward * 0.05;
        
        // Decay epsilon
        epsilon = Math.max(0.01, epsilon * 0.998);
        
        // Simulate loss
        const loss = Math.max(0.001, 1.0 / (episode * 0.1) + Math.random() * 0.1);
        
        // Update displays
        this.episodeText.setText(`Episode: ${episode}`);
        this.rewardText.setText(`Avg Reward: ${avgReward.toFixed(2)}`);
        this.epsilonText.setText(`Epsilon: ${epsilon.toFixed(3)}`);
        this.lossText.setText(`Loss: ${loss.toFixed(4)}`);
        
        // Add to history and update charts
        this.metricsHistory.push({
          episode,
          totalReward: episodeReward,
          stepsSurvived: Math.floor(Math.random() * 500) + 100,
          enemiesDefeated: Math.floor(Math.random() * 5),
          levelCompleted: Math.random() > 0.8,
          timestamp: Date.now()
        });
        
        // Keep history bounded
        if (this.metricsHistory.length > this.maxDataPoints) {
          this.metricsHistory.shift();
        }
        
        this.updateCharts();
      }
    });
  }

  private updateCharts(): void {
    if (this.metricsHistory.length < 2) return;
    
    // Clear charts
    this.rewardChart.clear();
    this.lossChart.clear();
    
    // Calculate chart scales
    const rewards = this.metricsHistory.map(m => m.totalReward);
    const minReward = Math.min(...rewards);
    const maxReward = Math.max(...rewards);
    const rewardRange = maxReward - minReward || 1;
    
    // Draw reward line
    this.rewardChart.lineStyle(2, 0x2ecc71);
    this.rewardChart.beginPath();
    
    this.metricsHistory.forEach((metric, index) => {
      const x = (index / (this.maxDataPoints - 1)) * this.chartWidth;
      const normalizedY = (metric.totalReward - minReward) / rewardRange;
      const y = this.chartHeight - (normalizedY * (this.chartHeight - 10)) - 5;
      
      if (index === 0) {
        this.rewardChart.moveTo(x, y);
      } else {
        this.rewardChart.lineTo(x, y);
      }
    });
    
    this.rewardChart.strokePath();
    
    // Draw loss line (simulated)
    this.lossChart.lineStyle(2, 0xe74c3c);
    this.lossChart.beginPath();
    
    const lossValues = this.metricsHistory.map((_, i) => 1.0 / ((i + 1) * 0.1) + Math.random() * 0.05);
    const maxLoss = Math.max(...lossValues);
    
    this.metricsHistory.forEach((_, index) => {
      const x = (index / (this.maxDataPoints - 1)) * this.chartWidth;
      const lossValue = lossValues[index] ?? 0.1;
      const y = this.chartHeight - (lossValue / maxLoss * (this.chartHeight - 10)) - 5;
      
      if (index === 0) {
        this.lossChart.moveTo(x, y);
      } else {
        this.lossChart.lineTo(x, y);
      }
    });
    
    this.lossChart.strokePath();
  }
}
