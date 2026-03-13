import Phaser from 'phaser';
import { GameConfig } from '../config';
import { DQNAgent } from '../../ai/DQNAgent';
import { StateEncoder } from '../../ai/StateEncoder';
import { RewardFunction } from '../../ai/RewardFunction';

export class TrainingScene extends Phaser.Scene {
  constructor() {
    super({ key: 'TrainingScene' });
    
    this.agent = null;
    this.stateEncoder = null;
    this.rewardFunction = null;
    
    // Training metrics
    this.episode = 0;
    this.totalReward = 0;
    this.episodeReward = 0;
    this.bestScore = 0;
    this.avgReward = 0;
    this.rewardsHistory = [];
    this.lossHistory = [];
    
    // Training state
    this.isTraining = false;
    this.trainingSpeed = 1;
    this.episodesPerFrame = 1;
    
    // Bind shutdown handler for cleanup
    this.events.once('shutdown', this.onShutdown, this);
    this.events.once('destroy', this.onDestroy, this);
  }

  create() {
    const centerX = GameConfig.width / 2;
    const centerY = GameConfig.height / 2;
    
    // Background
    this.cameras.main.setBackgroundColor(GameConfig.backgroundColor);
    
    // Title
    this.add.text(centerX, 30, 'AI TRAINING CENTER', {
      fontSize: '32px',
      fontFamily: 'monospace',
      color: '#e94560'
    }).setOrigin(0.5);
    
    // Create stats display
    this.createStatsDisplay();
    
    // Create controls
    this.createControls();
    
    // Create graph area
    this.createGraph();
    
    // Initialize AI
    this.initializeAI();
    
    // Auto-start training
    this.startTraining();
  }

  createStatsDisplay() {
    const x = 50;
    let y = 80;
    const spacing = 25;
    
    // Stats container
    this.add.rectangle(x, y, 200, 250, 0x1a1a2e, 0.8).setOrigin(0, 0);
    
    this.statsTexts = {};
    
    const stats = [
      { key: 'episode', label: 'Episode' },
      { key: 'totalReward', label: 'Total Reward' },
      { key: 'episodeReward', label: 'Episode Reward' },
      { key: 'bestScore', label: 'Best Score' },
      { key: 'avgReward', label: 'Avg Reward (100)' },
      { key: 'epsilon', label: 'Epsilon' },
      { key: 'memory', label: 'Memory Size' },
      { key: 'loss', label: 'Last Loss' }
    ];
    
    this.add.text(x + 10, y + 10, 'TRAINING METRICS', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#4ecdc4'
    });
    
    stats.forEach((stat, index) => {
      const yPos = y + 40 + index * spacing;
      
      this.add.text(x + 10, yPos, `${stat.label}:`, {
        fontSize: '12px',
        fontFamily: 'monospace',
        color: '#aaa'
      });
      
      this.statsTexts[stat.key] = this.add.text(x + 130, yPos, '0', {
        fontSize: '12px',
        fontFamily: 'monospace',
        color: '#fff'
      }).setOrigin(1, 0);
    });
  }

  createControls() {
    const x = 50;
    const y = 350;
    
    // Controls container
    this.add.rectangle(x, y, 200, 180, 0x1a1a2e, 0.8).setOrigin(0, 0);
    
    this.add.text(x + 10, y + 10, 'CONTROLS', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#4ecdc4'
    });
    
    // Start/Stop button
    this.trainButton = this.createButton(x + 100, y + 50, 'STOP', () => {
      this.toggleTraining();
    });
    
    // Speed controls
    this.add.text(x + 10, y + 80, 'Speed:', {
      fontSize: '12px',
      fontFamily: 'monospace',
      color: '#aaa'
    });
    
    this.createSmallButton(x + 60, y + 90, '-', () => {
      this.trainingSpeed = Math.max(1, this.trainingSpeed - 1);
      this.updateSpeedDisplay();
    });
    
    this.speedText = this.add.text(x + 100, y + 80, '1x', {
      fontSize: '12px',
      fontFamily: 'monospace',
      color: '#fff'
    }).setOrigin(0.5, 0);
    
    this.createSmallButton(x + 140, y + 90, '+', () => {
      this.trainingSpeed = Math.min(10, this.trainingSpeed + 1);
      this.updateSpeedDisplay();
    });
    
    // Save button
    this.createButton(x + 60, y + 120, 'SAVE', () => {
      this.saveModel();
    });
    
    // Load button
    this.createButton(x + 140, y + 120, 'LOAD', () => {
      this.loadModel();
    });
    
    // Back button
    this.createButton(x + 100, y + 155, 'BACK', () => {
      this.stopTraining();
      this.scene.start('MenuScene');
    });
  }

  createButton(x, y, text, callback) {
    const button = this.add.text(x, y, text, {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#fff',
      backgroundColor: '#e94560',
      padding: { x: 10, y: 5 }
    }).setOrigin(0.5);
    
    button.setInteractive({ useHandCursor: true });
    
    button.on('pointerover', () => {
      button.setStyle({ backgroundColor: '#ff6b81' });
    });
    
    button.on('pointerout', () => {
      button.setStyle({ backgroundColor: '#e94560' });
    });
    
    button.on('pointerdown', callback);
    
    return button;
  }

  createSmallButton(x, y, text, callback) {
    const button = this.add.text(x, y, text, {
      fontSize: '16px',
      fontFamily: 'monospace',
      color: '#fff',
      backgroundColor: '#333',
      padding: { x: 5, y: 2 }
    }).setOrigin(0.5);
    
    button.setInteractive({ useHandCursor: true });
    
    button.on('pointerover', () => {
      button.setStyle({ backgroundColor: '#555' });
    });
    
    button.on('pointerout', () => {
      button.setStyle({ backgroundColor: '#333' });
    });
    
    button.on('pointerdown', callback);
    
    return button;
  }

  createGraph() {
    const x = 270;
    const y = 80;
    const width = 500;
    const height = 400;
    
    // Graph container
    this.add.rectangle(x, y, width, height, 0x1a1a2e, 0.8).setOrigin(0, 0);
    
    this.add.text(x + 10, y + 10, 'REWARD HISTORY', {
      fontSize: '14px',
      fontFamily: 'monospace',
      color: '#4ecdc4'
    });
    
    // Graph area
    this.graphArea = this.add.graphics();
    this.graphArea.setPosition(x + 20, y + 40);
    
    // Graph dimensions
    this.graphWidth = width - 40;
    this.graphHeight = height - 80;
    
    // Draw initial graph axes
    this.drawGraph();
  }

  drawGraph() {
    this.graphArea.clear();
    
    // Background
    this.graphArea.fillStyle(0x0f0f23);
    this.graphArea.fillRect(0, 0, this.graphWidth, this.graphHeight);
    
    // Grid lines
    this.graphArea.lineStyle(1, 0x333333);
    for (let i = 0; i <= 10; i++) {
      const x = (this.graphWidth / 10) * i;
      const y = (this.graphHeight / 10) * i;
      
      // Vertical lines
      this.graphArea.beginPath();
      this.graphArea.moveTo(x, 0);
      this.graphArea.lineTo(x, this.graphHeight);
      this.graphArea.strokePath();
      
      // Horizontal lines
      this.graphArea.beginPath();
      this.graphArea.moveTo(0, y);
      this.graphArea.lineTo(this.graphWidth, y);
      this.graphArea.strokePath();
    }
    
    // Draw rewards line
    if (this.rewardsHistory.length > 1) {
      this.graphArea.lineStyle(2, 0x4ecdc4);
      this.graphArea.beginPath();
      
      const maxPoints = 100;
      const points = this.rewardsHistory.slice(-maxPoints);
      const maxReward = Math.max(...points.map(Math.abs), 100);
      
      points.forEach((reward, index) => {
        const x = (index / (maxPoints - 1)) * this.graphWidth;
        const y = this.graphHeight / 2 - (reward / maxReward) * (this.graphHeight / 2 - 10);
        
        if (index === 0) {
          this.graphArea.moveTo(x, y);
        } else {
          this.graphArea.lineTo(x, y);
        }
      });
      
      this.graphArea.strokePath();
    }
    
    // Draw loss line
    if (this.lossHistory.length > 1) {
      this.graphArea.lineStyle(2, 0xe94560);
      this.graphArea.beginPath();
      
      const maxPoints = 100;
      const points = this.lossHistory.slice(-maxPoints);
      const maxLoss = Math.max(...points, 1);
      
      points.forEach((loss, index) => {
        const x = (index / (maxPoints - 1)) * this.graphWidth;
        const y = this.graphHeight - (loss / maxLoss) * (this.graphHeight - 20);
        
        if (index === 0) {
          this.graphArea.moveTo(x, y);
        } else {
          this.graphArea.lineTo(x, y);
        }
      });
      
      this.graphArea.strokePath();
    }
    
    // Legend
    this.add.text(280, 460, '■ Reward', {
      fontSize: '12px',
      fontFamily: 'monospace',
      color: '#4ecdc4'
    });
    
    this.add.text(380, 460, '■ Loss', {
      fontSize: '12px',
      fontFamily: 'monospace',
      color: '#e94560'
    });
  }

  initializeAI() {
    this.agent = new DQNAgent(GameConfig.ai);
    this.stateEncoder = new StateEncoder();
    this.rewardFunction = new RewardFunction();
    
    // Try to load saved model
    this.agent.load().catch(() => {
      console.log('Starting fresh training');
    });
  }

  startTraining() {
    this.isTraining = true;
    this.trainButton.setText('STOP');
  }

  stopTraining() {
    this.isTraining = false;
    this.trainButton.setText('START');
  }

  toggleTraining() {
    if (this.isTraining) {
      this.stopTraining();
    } else {
      this.startTraining();
    }
  }

  updateSpeedDisplay() {
    this.speedText.setText(`${this.trainingSpeed}x`);
  }

  update() {
    if (!this.isTraining) return;
    
    // Run multiple episodes per frame based on speed
    for (let i = 0; i < this.trainingSpeed; i++) {
      this.runTrainingStep();
    }
  }

  runTrainingStep() {
    // Simulate a game state for training
    const state = this.generateSimulatedState();
    
    // Agent selects action
    const action = this.agent.selectAction(state);
    
    // Simulate next state and reward
    const { nextState, reward, done } = this.simulateStep(state, action);
    
    // Store experience
    this.agent.remember(state, action, reward, nextState, done);
    
    // Update episode reward
    this.episodeReward += reward;
    
    // Train agent
    if (this.agent.memory.length > GameConfig.ai.batchSize) {
      const loss = this.agent.train();
      if (loss !== null) {
        this.lossHistory.push(loss);
        if (this.lossHistory.length > 100) {
          this.lossHistory.shift();
        }
      }
    }
    
    // Episode ended
    if (done) {
      this.endEpisode();
    }
  }

  generateSimulatedState() {
    // Generate a simple simulated state for training
    // In a real scenario, this would come from the actual game
    return new Float32Array(GameConfig.ai.stateSize).fill(0).map(() => Math.random());
  }

  simulateStep(state, action) {
    // Simulate environment response
    // This is a simplified simulation - real training uses the actual game
    
    const nextState = new Float32Array(state.length);
    for (let i = 0; i < state.length; i++) {
      nextState[i] = state[i] + (Math.random() - 0.5) * 0.1;
    }
    
    // Random reward based on action quality
    let reward = (Math.random() - 0.5) * 2;
    
    // Small chance of episode ending
    const done = Math.random() < 0.01;
    
    if (done) {
      reward = Math.random() > 0.5 ? 10 : -10;
    }
    
    return { nextState, reward, done };
  }

  endEpisode() {
    this.episode++;
    this.totalReward += this.episodeReward;
    this.rewardsHistory.push(this.episodeReward);
    
    if (this.rewardsHistory.length > 100) {
      this.rewardsHistory.shift();
    }
    
    // Update best score
    if (this.episodeReward > this.bestScore) {
      this.bestScore = this.episodeReward;
    }
    
    // Calculate average reward
    const recentRewards = this.rewardsHistory.slice(-100);
    this.avgReward = recentRewards.reduce((a, b) => a + b, 0) / recentRewards.length;
    
    // Reset episode reward
    this.episodeReward = 0;
    
    // Update stats display
    this.updateStatsDisplay();
    
    // Update graph periodically
    if (this.episode % 10 === 0) {
      this.drawGraph();
    }
    
    // Save model periodically
    if (this.episode % 100 === 0) {
      this.saveModel();
    }
  }

  updateStatsDisplay() {
    this.statsTexts.episode.setText(this.episode.toString());
    this.statsTexts.totalReward.setText(this.totalReward.toFixed(0));
    this.statsTexts.episodeReward.setText(this.episodeReward.toFixed(1));
    this.statsTexts.bestScore.setText(this.bestScore.toFixed(1));
    this.statsTexts.avgReward.setText(this.avgReward.toFixed(1));
    this.statsTexts.epsilon.setText(this.agent.epsilon.toFixed(3));
    this.statsTexts.memory.setText(this.agent.memory.length.toString());
    this.statsTexts.loss.setText(this.lossHistory.length > 0 ? 
      this.lossHistory[this.lossHistory.length - 1].toFixed(4) : 'N/A');
  }

  updateSpeedDisplay() {
    this.speedText.setText(`${this.trainingSpeed}x`);
  }

  async saveModel() {
    try {
      await this.agent.save();
      this.showNotification('Model saved!', '#4ecdc4');
    } catch (error) {
      this.showNotification('Save failed!', '#e94560');
    }
  }

  async loadModel() {
    try {
      await this.agent.load();
      this.showNotification('Model loaded!', '#4ecdc4');
    } catch (error) {
      this.showNotification('Load failed!', '#e94560');
    }
  }

  showNotification(text, color) {
    const notification = this.add.text(GameConfig.width / 2, GameConfig.height - 30, text, {
      fontSize: '16px',
      fontFamily: 'monospace',
      color: color
    }).setOrigin(0.5);
    
    this.tweens.add({
      targets: notification,
      alpha: 0,
      y: GameConfig.height - 50,
      duration: 1500,
      onComplete: () => notification.destroy()
    });
  }

  /**
   * Handle scene shutdown - cleanup resources
   */
  onShutdown() {
    console.log('TrainingScene: Shutdown - cleaning up resources');
    
    // Stop training
    this.isTraining = false;
    
    // Save model before leaving
    if (this.agent) {
      this.agent.save().catch(err => console.error('Failed to save model:', err));
    }
  }

  /**
   * Handle scene destroy - full cleanup
   */
  onDestroy() {
    console.log('TrainingScene: Destroy - full cleanup');
    
    // Stop training
    this.isTraining = false;
    
    // Clear agent reference
    this.agent = null;
    this.stateEncoder = null;
    this.rewardFunction = null;
    
    // Clear history arrays
    this.rewardsHistory = [];
    this.lossHistory = [];
  }
}
