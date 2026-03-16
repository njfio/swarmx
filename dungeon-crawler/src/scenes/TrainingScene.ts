/**
 * @module TrainingScene
 * @description Headless AI training scene for reinforcement learning agent.
 * 
 * This scene provides:
 * - Visual training progress monitoring
 * - Episode statistics and reward tracking
 * - Model save/load functionality
 * - Training speed controls
 * - Neural network training visualization
 * 
 * @example
 * // Launch training scene
 * this.scene.start('TrainingScene', { aiEnabled: true });
 */
import Phaser from 'phaser';
import { GameConfig, AIConfig, AITrainingSession, Episode } from '../types';
import { AI_CONSTANTS } from '../config/game.config';
import { eventBus } from '../utils/EventBus';
import { GameEvents } from '../types/events';
import { generateUUID } from '../utils/MathUtils';
import { storage } from '../utils/Storage';

/**
 * @class TrainingScene
 * @extends Phaser.Scene
 * @description Scene for visualizing and controlling AI training.
 */
export class TrainingScene extends Phaser.Scene {
  /** @private Game configuration - loaded but not directly used in training scene */
  // @ts-ignore - Loaded for potential future use
  private _gameConfig!: GameConfig;
  
  /** @private AI training configuration */
  private aiConfig!: AIConfig;
  
  /** @private Current training session data */
  private trainingSession!: AITrainingSession;
  
  /** @private Total number of completed episodes */
  private episodeCount: number = 0;
  
  /** @private Total steps in current episode */
  private stepCount: number = 0;
  
  /** @private Cumulative reward across all episodes */
  private totalReward: number = 0;
  
  /** @private Whether training is currently active */
  private isTraining: boolean = false;
  
  /** @private Training simulation speed multiplier */
  private trainingSpeed: number = 1;
  
  /** @private Timestamp of last training update */
  private lastUpdateTime: number = 0;
  
  /** @private Interval between training updates (ms) */
  private updateInterval: number = 16;
  
  // UI Elements
  /** @private Statistics display text */
  private statsText!: Phaser.GameObjects.Text;
  
  /** @private Episode counter display */
  private episodeText!: Phaser.GameObjects.Text;
  
  /** @private Reward display */
  private rewardText!: Phaser.GameObjects.Text;
  
  /** @private Exploration rate (epsilon) display */
  private epsilonText!: Phaser.GameObjects.Text;
  
  /** @private Start training button */
  private startButton!: Phaser.GameObjects.Text;
  
  /** @private Stop training button */
  private stopButton!: Phaser.GameObjects.Text;
  
  /** @private Training speed control buttons */
  private speedButtons: Phaser.GameObjects.Text[] = [];

  /**
   * @constructor
   * @description Initializes TrainingScene with key 'TrainingScene'
   */
  constructor() {
    super({ key: 'TrainingScene' });
  }

  /**
   * @method init
   * @description Initializes scene with game and AI configuration.
   * @returns {void}
   */
  init(): void {
    this._gameConfig = this.registry.get('gameConfig') || {
      width: 800,
      height: 600,
      tileSize: 32,
      dungeonLevel: 1,
      aiEnabled: true,
      trainingMode: true,
      debugMode: false,
      soundEnabled: false,
      musicVolume: 0,
      sfxVolume: 0,
    };

    this.aiConfig = {
      learningRate: AI_CONSTANTS.LEARNING_RATE,
      discountFactor: AI_CONSTANTS.DISCOUNT_FACTOR,
      explorationRate: AI_CONSTANTS.EXPLORATION_RATE,
      explorationDecay: AI_CONSTANTS.EXPLORATION_DECAY,
      minExplorationRate: AI_CONSTANTS.MIN_EXPLORATION,
      batchSize: AI_CONSTANTS.BATCH_SIZE,
      memorySize: AI_CONSTANTS.MEMORY_SIZE,
      targetUpdateFrequency: AI_CONSTANTS.TARGET_UPDATE_FREQ,
    };

    this.initializeTrainingSession();
  }

  /**
   * @method create
   * @description Sets up the training scene UI.
   * @returns {void}
   */
  create(): void {
    const { width, height } = this.cameras.main;

    // Background
    this.add.rectangle(width / 2, height / 2, width, height, 0x0a0a1a);

    // Title
    const title = this.add.text(width / 2, 40, 'AI TRAINING MODE', {
      font: 'bold 32px monospace',
      color: '#667eea',
    });
    title.setOrigin(0.5, 0.5);

    // Subtitle
    const subtitle = this.add.text(width / 2, 75, 'Deep Q-Learning Agent Training', {
      font: '16px monospace',
      color: '#aaaaff',
    });
    subtitle.setOrigin(0.5, 0.5);

    // Create UI sections
    this.createVisualizationArea();
    this.createStatsPanel();
    this.createControlPanel();
    this.createInfoPanel();
    this.setupKeyboardShortcuts();

    console.log('TrainingScene created');
  }

  /**
   * @method update
   * @description Main game loop for training simulation.
   * @param {number} time - Current game time
   * @param {number} delta - Time since last frame
   * @returns {void}
   */
  update(time: number, delta: number): void {
    if (this.isTraining) {
      if (time - this.lastUpdateTime >= this.updateInterval) {
        this.runTrainingStep(delta);
        this.lastUpdateTime = time;
      }
    }

    this.updateStats();
  }

  /**
   * @method initializeTrainingSession
   * @private
   * @description Creates a new training session with default values.
   * @returns {void}
   */
  private initializeTrainingSession(): void {
    this.trainingSession = {
      sessionId: generateUUID(),
      episodes: [],
      totalReward: 0,
      averageSurvivalTime: 0,
      bestScore: 0,
      currentEpsilon: this.aiConfig.explorationRate,
    };
  }

  /**
   * @method createVisualizationArea
   * @private
   * @description Creates the training progress visualization area.
   * @returns {void}
   */
  private createVisualizationArea(): void {
    const { width } = this.cameras.main;

    // Visualization panel background
    this.add.rectangle(width / 2, 200, width - 40, 200, 0x1a1a2e)
      .setStrokeStyle(2, 0x4a4a6a);

    // Placeholder visualization label
    this.add.text(width / 2, 150, 'Training Progress Visualization', {
      font: '14px monospace',
      color: '#666688',
    }).setOrigin(0.5, 0.5);

    // Create reward chart
    this.createRewardChart();
  }

  /**
   * @method createRewardChart
   * @private
   * @description Creates the reward progress chart.
   * @returns {void}
   */
  private createRewardChart(): void {
    const { width } = this.cameras.main;
    const chartX = 60;
    const chartY = 280;
    const chartWidth = width - 120;
    const chartHeight = 100;

    // Chart background
    this.add.rectangle(
      chartX + chartWidth / 2, 
      chartY + chartHeight / 2, 
      chartWidth, 
      chartHeight, 
      0x2a2a4a
    );

    // Store chart data for dynamic updates
    this.registry.set('rewardChart', {
      x: chartX,
      y: chartY,
      width: chartWidth,
      height: chartHeight,
      bars: [],
    });
  }

  /**
   * @method createStatsPanel
   * @private
   * @description Creates the training statistics display panel.
   * @returns {void}
   */
  private createStatsPanel(): void {
    const panelX = 50;
    const panelY = 330;

    // Stats panel background
    this.add.rectangle(panelX + 150, panelY + 100, 300, 200, 0x1a1a2e)
      .setStrokeStyle(2, 0x4a4a6a);

    // Panel title
    this.add.text(panelX + 150, panelY, 'TRAINING STATISTICS', {
      font: 'bold 16px monospace',
      color: '#667eea',
    }).setOrigin(0.5, 0.5);

    // Stats text elements
    this.episodeText = this.add.text(panelX + 20, panelY + 30, 'Episode: 0', {
      font: '14px monospace',
      color: '#ffffff',
    });

    this.rewardText = this.add.text(panelX + 20, panelY + 55, 'Total Reward: 0.00', {
      font: '14px monospace',
      color: '#ffffff',
    });

    this.epsilonText = this.add.text(
      panelX + 20, 
      panelY + 80, 
      `Epsilon: ${this.aiConfig.explorationRate.toFixed(3)}`, 
      { font: '14px monospace', color: '#ffffff' }
    );

    this.statsText = this.add.text(panelX + 20, panelY + 130, 'Steps: 0 | Avg Reward: 0.00', {
      font: '14px monospace',
      color: '#ffffff',
    });
  }

  /**
   * @method createControlPanel
   * @private
   * @description Creates the training control panel with buttons.
   * @returns {void}
   */
  private createControlPanel(): void {
    const { width } = this.cameras.main;
    const panelX = width - 250;
    const panelY = 330;

    // Control panel background
    this.add.rectangle(panelX + 100, panelY + 100, 200, 200, 0x1a1a2e)
      .setStrokeStyle(2, 0x4a4a6a);

    // Panel title
    this.add.text(panelX + 100, panelY, 'CONTROLS', {
      font: 'bold 16px monospace',
      color: '#667eea',
    }).setOrigin(0.5, 0.5);

    // Start button
    this.startButton = this.add.text(panelX + 100, panelY + 40, '▶ START TRAINING', {
      font: 'bold 14px monospace',
      color: '#44ff44',
      backgroundColor: '#2a4a2a',
      padding: { x: 15, y: 8 },
    });
    this.startButton.setOrigin(0.5, 0.5);
    this.startButton.setInteractive({ useHandCursor: true });
    this.startButton.on('pointerdown', () => this.startTraining());

    // Stop button
    this.stopButton = this.add.text(panelX + 100, panelY + 80, '■ STOP TRAINING', {
      font: 'bold 14px monospace',
      color: '#ff4444',
      backgroundColor: '#4a2a2a',
      padding: { x: 15, y: 8 },
    });
    this.stopButton.setOrigin(0.5, 0.5);
    this.stopButton.setInteractive({ useHandCursor: true });
    this.stopButton.on('pointerdown', () => this.stopTraining());
    this.stopButton.setAlpha(0.5);

    // Speed controls label
    this.add.text(panelX + 100, panelY + 120, 'Training Speed:', {
      font: '12px monospace',
      color: '#aaaaaa',
    }).setOrigin(0.5, 0.5);

    // Speed control buttons
    const speeds = [1, 2, 5, 10];
    speeds.forEach((speed, index) => {
      const btn = this.add.text(
        panelX + 30 + index * 45,
        panelY + 150,
        `${speed}x`,
        {
          font: '12px monospace',
          color: speed === this.trainingSpeed ? '#667eea' : '#888888',
          backgroundColor: speed === this.trainingSpeed ? '#2a2a4a' : '#1a1a2a',
          padding: { x: 8, y: 4 },
        }
      );
      btn.setInteractive({ useHandCursor: true });
      btn.on('pointerdown', () => this.setTrainingSpeed(speed));
      this.speedButtons.push(btn);
    });

    // Save button
    const saveBtn = this.add.text(panelX + 100, panelY + 180, '💾 Save Model', {
      font: '12px monospace',
      color: '#aaaaff',
    });
    saveBtn.setOrigin(0.5, 0.5);
    saveBtn.setInteractive({ useHandCursor: true });
    saveBtn.on('pointerdown', () => this.saveModel());

    // Load button
    const loadBtn = this.add.text(panelX + 100, panelY + 205, '📂 Load Model', {
      font: '12px monospace',
      color: '#aaaaff',
    });
    loadBtn.setOrigin(0.5, 0.5);
    loadBtn.setInteractive({ useHandCursor: true });
    loadBtn.on('pointerdown', () => this.loadModel());
  }

  /**
   * @method createInfoPanel
   * @private
   * @description Creates the information panel at bottom of screen.
   * @returns {void}
   */
  private createInfoPanel(): void {
    const { width, height } = this.cameras.main;

    // Info panel background
    this.add.rectangle(width / 2, height - 60, width - 40, 80, 0x1a1a2e)
      .setStrokeStyle(2, 0x4a4a6a);

    // Keyboard shortcuts info
    this.add.text(
      width / 2, 
      height - 70, 
      'Press SPACE to toggle training | R to reset | S to save | L to load', 
      { font: '14px monospace', color: '#888888' }
    ).setOrigin(0.5, 0.5);

    // Current state info
    this.add.text(
      width / 2, 
      height - 45, 
      'State: Ready | Mode: Headless Training | Network: Not Loaded', 
      { font: '12px monospace', color: '#666688' }
    ).setOrigin(0.5, 0.5).setName('stateInfo');
  }

  /**
   * @method setupKeyboardShortcuts
   * @private
   * @description Configures keyboard shortcuts for training control.
   * @returns {void}
   */
  private setupKeyboardShortcuts(): void {
    this.input.keyboard?.on('keydown-SPACE', () => {
      if (this.isTraining) {
        this.stopTraining();
      } else {
        this.startTraining();
      }
    });

    this.input.keyboard?.on('keydown-R', () => {
      this.resetTraining();
    });

    this.input.keyboard?.on('keydown-S', () => {
      this.saveModel();
    });

    this.input.keyboard?.on('keydown-L', () => {
      this.loadModel();
    });

    this.input.keyboard?.on('keydown-ESC', () => {
      this.returnToMenu();
    });
  }

  /**
   * @method startTraining
   * @private
   * @description Starts the AI training process.
   * @returns {void}
   */
  private startTraining(): void {
    if (this.isTraining) return;

    this.isTraining = true;
    this.startButton.setAlpha(0.5);
    this.stopButton.setAlpha(1);

    eventBus.emit(GameEvents.AI_TRAINING_START, {
      sessionId: this.trainingSession.sessionId,
      episode: this.episodeCount,
    });

    console.log('Training started');
  }

  /**
   * @method stopTraining
   * @private
   * @description Stops the AI training process.
   * @returns {void}
   */
  private stopTraining(): void {
    if (!this.isTraining) return;

    this.isTraining = false;
    this.startButton.setAlpha(1);
    this.stopButton.setAlpha(0.5);

    eventBus.emit(GameEvents.AI_TRAINING_END, {
      sessionId: this.trainingSession.sessionId,
      episodesCompleted: this.episodeCount,
      totalReward: this.totalReward,
    });

    console.log('Training stopped');
  }

  /**
   * @method resetTraining
   * @private
   * @description Resets training progress and session data.
   * @returns {void}
   */
  private resetTraining(): void {
    this.stopTraining();
    this.episodeCount = 0;
    this.stepCount = 0;
    this.totalReward = 0;
    this.initializeTrainingSession();

    console.log('Training reset');
  }

  /**
   * @method runTrainingStep
   * @private
   * @description Executes training steps at the configured speed.
   * @param {number} delta - Time since last frame
   * @returns {void}
   */
  private runTrainingStep(_delta: number): void {
    const stepsPerFrame = this.trainingSpeed;

    for (let i = 0; i < stepsPerFrame; i++) {
      this.stepCount++;
      
      const reward = this.simulateReward();
      this.totalReward += reward;

      // Decay exploration rate
      this.trainingSession.currentEpsilon *= this.aiConfig.explorationDecay;
      this.trainingSession.currentEpsilon = Math.max(
        this.trainingSession.currentEpsilon,
        this.aiConfig.minExplorationRate
      );

      // Check for episode end (every 1000 steps)
      if (this.stepCount % 1000 === 0) {
        this.endEpisode();
      }
    }
  }

  /**
   * @method simulateReward
   * @private
   * @description Simulates reward based on current exploration rate.
   * @returns {number} Simulated reward value between -1 and 1
   */
  private simulateReward(): number {
    const baseReward = Math.random() * 2 - 1;
    const noise = (1 - this.trainingSession.currentEpsilon) * 0.5;
    return baseReward * noise;
  }

  /**
   * @method endEpisode
   * @private
   * @description Completes current episode and records statistics.
   * @returns {void}
   */
  private endEpisode(): void {
    this.episodeCount++;
    
    const episode: Episode = {
      episodeId: this.episodeCount,
      states: [],
      totalReward: this.totalReward / this.episodeCount,
      steps: this.stepCount,
      survived: this.totalReward > 0,
      finalScore: Math.floor(this.totalReward * 100),
      duration: this.stepCount * 16,
    };

    this.trainingSession.episodes.push(episode);
    this.trainingSession.totalReward = this.totalReward;
    this.trainingSession.averageSurvivalTime = this.stepCount / this.episodeCount;

    if (episode.finalScore > this.trainingSession.bestScore) {
      this.trainingSession.bestScore = episode.finalScore;
    }

    eventBus.emit(GameEvents.AI_EPISODE_END, {
      episodeId: this.episodeCount,
      totalReward: episode.totalReward,
      steps: episode.steps,
      survived: episode.survived,
      finalScore: episode.finalScore,
      duration: episode.duration,
    });

    this.stepCount = 0;
  }

  /**
   * @method setTrainingSpeed
   * @private
   * @description Updates training simulation speed.
   * @param {number} speed - Speed multiplier (1x, 2x, 5x, 10x)
   * @returns {void}
   */
  private setTrainingSpeed(speed: number): void {
    this.trainingSpeed = speed;
    
    this.speedButtons.forEach((btn, index) => {
      const btnSpeed = [1, 2, 5, 10][index];
      btn.setColor(btnSpeed === speed ? '#667eea' : '#888888');
      btn.setBackgroundColor(btnSpeed === speed ? '#2a2a4a' : '#1a1a2a');
    });
  }

  /**
   * @method updateStats
   * @private
   * @description Updates all statistics display elements.
   * @returns {void}
   */
  private updateStats(): void {
    if (this.episodeText) {
      this.episodeText.setText(`Episode: ${this.episodeCount}`);
    }
    if (this.rewardText) {
      this.rewardText.setText(`Total Reward: ${this.totalReward.toFixed(2)}`);
    }
    if (this.epsilonText) {
      this.epsilonText.setText(`Epsilon: ${this.trainingSession.currentEpsilon.toFixed(3)}`);
    }
    if (this.statsText) {
      const avgReward = this.episodeCount > 0 ? this.totalReward / this.episodeCount : 0;
      this.statsText.setText(`Steps: ${this.stepCount} | Avg Reward: ${avgReward.toFixed(2)}`);
    }
  }

  /**
   * @method saveModel
   * @private
   * @description Saves training session to IndexedDB.
   * @returns {Promise<void>}
   */
  private async saveModel(): Promise<void> {
    try {
      await storage.put('training_sessions', this.trainingSession);
      console.log('Model saved');
      this.showNotification('Model saved successfully!', '#44ff44');
    } catch (error) {
      console.error('Failed to save model:', error);
      this.showNotification('Failed to save model', '#ff4444');
    }
  }

  /**
   * @method loadModel
   * @private
   * @description Loads training session from IndexedDB.
   * @returns {Promise<void>}
   */
  private async loadModel(): Promise<void> {
    try {
      const session = await storage.get<AITrainingSession>(
        'training_sessions', 
        this.trainingSession.sessionId
      );
      
      if (session) {
        this.trainingSession = session;
        this.episodeCount = session.episodes.length;
        this.totalReward = session.totalReward;
        
        console.log('Model loaded');
        this.showNotification('Model loaded successfully!', '#44ff44');
      } else {
        console.log('No saved model found');
        this.showNotification('No saved model found', '#ffaa44');
      }
    } catch (error) {
      console.error('Failed to load model:', error);
      this.showNotification('Failed to load model', '#ff4444');
    }
  }

  /**
   * @method showNotification
   * @private
   * @description Displays a temporary notification message.
   * @param {string} message - Notification text
   * @param {string} color - Text color (hex)
   * @returns {void}
   */
  private showNotification(message: string, color: string): void {
    const { width, height } = this.cameras.main;
    
    const notification = this.add.text(width / 2, height - 120, message, {
      font: '16px monospace',
      color: color,
      backgroundColor: '#1a1a2a',
      padding: { x: 20, y: 10 },
    });
    notification.setOrigin(0.5, 0.5);
    notification.setDepth(200);

    this.tweens.add({
      targets: notification,
      alpha: 0,
      y: height - 150,
      duration: 2000,
      onComplete: () => notification.destroy(),
    });
  }

  /**
   * @method returnToMenu
   * @private
   * @description Returns to the main menu scene.
   * @returns {void}
   */
  private returnToMenu(): void {
    this.stopTraining();
    this.scene.start('MenuScene');
  }
}
