import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, AI_CONFIG } from '../constants.js';
import { AIController } from '../ai/AIController.js';
import { AudioManager } from '../utils/AudioManager.js';

/**
 * AITrainScene - Visualizes AI training process
 * Shows Q-Learning in action with statistics and visualization
 */
export class AITrainScene extends Phaser.Scene {
  constructor() {
    super({ key: 'AITrainScene' });
  }

  init() {
    // Initialize audio manager (get from registry or create new)
    this.audioManager = this.registry.get('audioManager');
    if (!this.audioManager) {
      this.audioManager = new AudioManager(this);
      this.registry.set('audioManager', this.audioManager);
    }
  }

  create() {
    // Initialize audio
    this.input.once('pointerdown', () => {
      this.audioManager.init();
    });
    
    if (!this.audioManager.initialized) {
      this.audioManager.init();
    }

    // Background
    this.cameras.main.setBackgroundColor('#0f380f');

    // Title
    this.add.text(GAME_WIDTH / 2, 30, 'AI TRAINING MODE', {
      fontSize: '28px',
      color: '#4ecca3',
      fontFamily: 'monospace',
      fontStyle: 'bold'
    }).setOrigin(0.5);

    // Training area (mini-game visualization)
    this.createTrainingVisualization();

    // Statistics panel
    this.createStatsPanel();

    // Controls
    this.createControls();

    // Initialize AI
    this.aiController = new AIController(this);
    this.aiController.init(true);

    // Training state
    this.isTraining = false;
    this.trainingSpeed = 1; // 1x, 2x, 4x, 8x
    this.episodeCount = 0;
    this.scoreHistory = [];
    this.rewardHistory = [];

    // Mini-game state for visualization
    this.resetMiniGame();

    // Auto-start training
    this.startTraining();
  }

  createTrainingVisualization() {
    // Training game area
    const areaX = 50;
    const areaY = 70;
    const areaWidth = 400;
    const areaHeight = 300;

    // Border
    this.add.rectangle(areaX + areaWidth / 2, areaY + areaHeight / 2, areaWidth, areaHeight)
      .setStrokeStyle(2, 0x306230)
      .setFillStyle(0x0f380f);

    // Mini-platforms
    this.miniPlatforms = [
      { x: areaX + 100, y: areaY + 250, width: 80 },
      { x: areaX + 250, y: areaY + 250, width: 80 },
      { x: areaX + 350, y: areaY + 250, width: 80 },
      { x: areaX + 80, y: areaY + 180, width: 60 },
      { x: areaX + 200, y: areaY + 180, width: 60 },
      { x: areaX + 320, y: areaY + 180, width: 60 },
      { x: areaX + 150, y: areaY + 110, width: 60 },
      { x: areaX + 300, y: areaY + 110, width: 60 }
    ];

    this.miniPlatforms.forEach(p => {
      this.add.rectangle(p.x, p.y, p.width, 10, 0x306230);
    });

    // Mini-player
    this.miniPlayer = this.add.circle(areaX + 100, areaY + 230, 8, 0x9bbc0f);

    // Mini-enemy
    this.miniEnemy = this.add.circle(areaX + 300, areaY + 230, 8, 0x8bac0f);

    // Mini-item
    this.miniItem = this.add.star(areaX + 200, areaY + 100, 5, 5, 10, 0xffd700);

    // Action indicator
    this.actionText = this.add.text(areaX + areaWidth / 2, areaY + 20, 'Action: idle', {
      fontSize: '14px',
      color: '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Reward indicator
    this.rewardText = this.add.text(areaX + areaWidth / 2, areaY + areaHeight - 20, 'Reward: 0', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }

  createStatsPanel() {
    const panelX = 500;
    const panelY = 70;
    const panelWidth = 280;
    const panelHeight = 300;

    // Panel background
    this.add.rectangle(panelX + panelWidth / 2, panelY + panelHeight / 2, panelWidth, panelHeight, 0x1a1a2e);

    // Title
    this.add.text(panelX + panelWidth / 2, panelY + 20, 'TRAINING STATISTICS', {
      fontSize: '16px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    // Stats labels and values
    const stats = [
      { label: 'Episodes:', key: 'episodes', y: 60 },
      { label: 'Exploration Rate:', key: 'exploration', y: 90 },
      { label: 'Q-Table Size:', key: 'qtable', y: 120 },
      { label: 'Avg Reward:', key: 'avgReward', y: 150 },
      { label: 'Best Score:', key: 'bestScore', y: 180 },
      { label: 'Last Score:', key: 'lastScore', y: 210 },
      { label: 'Training Time:', key: 'trainingTime', y: 240 }
    ];

    this.statTexts = {};

    stats.forEach(stat => {
      this.add.text(panelX + 20, panelY + stat.y, stat.label, {
        fontSize: '14px',
        color: '#8bac0f',
        fontFamily: 'monospace'
      });

      this.statTexts[stat.key] = this.add.text(panelX + panelWidth - 20, panelY + stat.y, '0', {
        fontSize: '14px',
        color: '#9bbc0f',
        fontFamily: 'monospace'
      }).setOrigin(1, 0);
    });

    // Score history graph
    this.createScoreGraph(panelX + 20, panelY + 270, panelWidth - 40, 40);
  }

  createScoreGraph(x, y, width, height) {
    // Graph background
    this.add.rectangle(x + width / 2, y, width, height, 0x0f380f)
      .setStrokeStyle(1, 0x306230);

    // Graph line container
    this.graphLine = this.add.graphics();
    this.graphX = x;
    this.graphY = y - height / 2;
    this.graphWidth = width;
    this.graphHeight = height;
  }

  updateScoreGraph() {
    this.graphLine.clear();
    
    if (this.scoreHistory.length < 2) return;

    const maxScore = Math.max(...this.scoreHistory, 100);
    const points = this.scoreHistory.slice(-50); // Last 50 episodes

    this.graphLine.lineStyle(2, 0x4ecca3);
    this.graphLine.beginPath();

    points.forEach((score, i) => {
      const px = this.graphX + (i / (points.length - 1)) * this.graphWidth;
      const py = this.graphY + this.graphHeight - (score / maxScore) * this.graphHeight;
      
      if (i === 0) {
        this.graphLine.moveTo(px, py);
      } else {
        this.graphLine.lineTo(px, py);
      }
    });

    this.graphLine.strokePath();
  }

  createControls() {
    const y = 400;

    // Start/Stop button
    this.startStopBtn = this.createButton(150, y, 'START', () => {
      if (this.isTraining) {
        this.stopTraining();
      } else {
        this.startTraining();
      }
    });

    // Speed buttons
    const speeds = [1, 2, 4, 8];
    speeds.forEach((speed, i) => {
      this.createButton(280 + i * 70, y, `${speed}x`, () => {
        this.trainingSpeed = speed;
        this.updateSpeedButtons();
      }, speed === 1);
    });

    // Save button
    this.createButton(580, y, 'SAVE', () => {
      this.aiController.saveModel();
      this.showMessage('Model saved!');
    });

    // Load button
    this.createButton(680, y, 'LOAD', () => {
      if (this.aiController.loadModel()) {
        this.showMessage('Model loaded!');
      } else {
        this.showMessage('No saved model found');
      }
    });

    // Back button
    this.createButton(100, 550, 'BACK', () => {
      this.stopTraining();
      this.scene.start('MenuScene');
    });

    // Reset button
    this.createButton(200, 550, 'RESET AI', () => {
      this.aiController.reset();
      this.episodeCount = 0;
      this.scoreHistory = [];
      this.rewardHistory = [];
      this.showMessage('AI reset!');
    });

    // Speed indicator
    this.speedIndicator = this.add.text(280, y - 30, 'Speed: 1x', {
      fontSize: '14px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    });

    // Status message
    this.statusMessage = this.add.text(GAME_WIDTH / 2, 500, '', {
      fontSize: '16px',
      color: '#4ecca3',
      fontFamily: 'monospace'
    }).setOrigin(0.5);
  }

  createButton(x, y, text, callback, active = false) {
    const bg = this.add.rectangle(x, y, 80, 30, active ? 0x4ecca3 : 0x306230)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => {
        bg.setFillStyle(0x4ecca3);
        this.audioManager.playSFX('button');
      })
      .on('pointerout', () => bg.setFillStyle(bg.getData('active') ? 0x4ecca3 : 0x306230))
      .on('pointerdown', () => {
        this.audioManager.playSFX('menuSelect');
        callback();
      });
      .on('pointerdown', callback);

    bg.setData('active', active);

    this.add.text(x, y, text, {
      fontSize: '14px',
      color: active ? '#0f380f' : '#9bbc0f',
      fontFamily: 'monospace'
    }).setOrigin(0.5);

    return bg;
  }

  updateSpeedButtons() {
    this.speedIndicator.setText(`Speed: ${this.trainingSpeed}x`);
  }

  startTraining() {
    this.isTraining = true;
    this.aiController.enable(true);
    this.startStopBtn.setFillStyle(0xff6b6b);
    this.showMessage('Training started!');
  }

  stopTraining() {
    this.isTraining = false;
    this.aiController.disable();
    this.startStopBtn.setFillStyle(0x306230);
    this.showMessage('Training stopped');
  }

  resetMiniGame() {
    this.miniPlayerX = 100;
    this.miniPlayerY = 230;
    this.miniEnemyX = 300;
    this.miniEnemyDir = 1;
    this.miniScore = 0;
    this.miniStep = 0;
  }

  update(time, delta) {
    if (!this.isTraining) return;

    // Run multiple steps based on speed
    for (let i = 0; i < this.trainingSpeed; i++) {
      this.runTrainingStep();
    }

    // Update visualization
    this.updateVisualization();

    // Update stats
    this.updateStats();
  }

  runTrainingStep() {
    // Simulate mini-game state
    this.miniStep++;

    // Move mini-enemy
    this.miniEnemyX += this.miniEnemyDir * 2;
    if (this.miniEnemyX > 380) this.miniEnemyDir = -1;
    if (this.miniEnemyX < 220) this.miniEnemyDir = 1;

    // Create simulated state
    const state = {
      playerX: this.miniPlayerX,
      playerY: this.miniPlayerY,
      playerVelX: 0,
      playerVelY: 0,
      onGround: true,
      onVine: false,
      bubbleReady: true,
      nearestEnemyDist: Math.abs(this.miniEnemyX - this.miniPlayerX),
      nearestEnemyX: this.miniEnemyX,
      nearestEnemyY: this.miniPlayerY,
      nearestItemDist: Math.abs(200 - this.miniPlayerX),
      nearHazard: false,
      score: this.miniScore,
      lives: 3,
      isDead: false,
      enemiesDefeated: 0,
      itemsCollected: 0
    };

    // Get AI action
    const stateKey = this.aiController.stateEncoder.encodeSimple(state);
    const result = this.aiController.qLearner.step(stateKey, this.calculateMiniReward(), false);

    // Execute action in mini-game
    this.executeMiniAction(result.action);

    // Track episode
    if (this.miniStep > 100 || Math.abs(this.miniPlayerX - 200) < 20) {
      // Episode ended
      this.scoreHistory.push(this.miniScore);
      this.aiController.qLearner.endEpisode();
      this.aiController.qLearner.startEpisode();
      this.episodeCount++;
      this.resetMiniGame();
    }

    // Update action display
    this.actionText.setText(`Action: ${result.action}`);
  }

  calculateMiniReward() {
    let reward = -0.1; // Time penalty

    // Distance to item
    const distToItem = Math.abs(this.miniPlayerX - 200);
    if (distToItem < 30) {
      reward += 10;
      this.miniScore += 100;
    }

    // Avoid enemy
    const distToEnemy = Math.abs(this.miniPlayerX - this.miniEnemyX);
    if (distToEnemy < 50) {
      reward -= 5;
    } else {
      reward += 1;
    }

    return reward;
  }

  executeMiniAction(action) {
    const speed = 10;
    switch (action) {
      case 'move_left':
        this.miniPlayerX = Math.max(60, this.miniPlayerX - speed);
        break;
      case 'move_right':
        this.miniPlayerX = Math.min(390, this.miniPlayerX + speed);
        break;
      case 'jump':
        // Simplified jump in visualization
        this.miniPlayerY = Math.max(100, this.miniPlayerY - 5);
        break;
      case 'idle':
        // Gravity pulls down
        this.miniPlayerY = Math.min(230, this.miniPlayerY + 2);
        break;
    }
  }

  updateVisualization() {
    // Update mini-player position
    this.miniPlayer.setPosition(50 + this.miniPlayerX, 70 + this.miniPlayerY);

    // Update mini-enemy position
    this.miniEnemy.setPosition(50 + this.miniEnemyX, 70 + 230);

    // Update reward display
    const stats = this.aiController.getStats();
    this.rewardText.setText(`Reward: ${stats.totalReward.toFixed(1)}`);
  }

  updateStats() {
    const stats = this.aiController.getStats();

    this.statTexts.episodes.setText(stats.episodeCount.toString());
    this.statTexts.exploration.setText((stats.explorationRate * 100).toFixed(1) + '%');
    this.statTexts.qtable.setText(stats.qTableSize.toString());
    this.statTexts.avgReward.setText(stats.averageReward.toFixed(2));
    this.statTexts.bestScore.setText(stats.bestScore.toString());
    this.statTexts.lastScore.setText(this.miniScore.toString());
    
    const time = Math.floor(stats.totalTrainingTime / 1000);
    this.statTexts.trainingTime.setText(`${Math.floor(time / 60)}m ${time % 60}s`);

    // Update graph
    this.updateScoreGraph();
  }

  showMessage(text) {
    this.statusMessage.setText(text);
    this.tweens.add({
      targets: this.statusMessage,
      alpha: { from: 1, to: 0 },
      duration: 2000,
      onComplete: () => this.statusMessage.setAlpha(1)
    });
  }
}

export default AITrainScene;