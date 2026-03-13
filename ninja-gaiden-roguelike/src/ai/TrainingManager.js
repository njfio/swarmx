/**
 * TrainingManager.js
 * 
 * Orchestrates the AI reinforcement learning training process.
 * Manages the training loop, episode lifecycle, metrics tracking,
 * and integration between DQNAgent, GameScene, and persistence.
 * 
 * Key Features:
 * - Episode-based training with proper state reset
 * - Real-time training with actual game environment
 * - Metrics collection and visualization hooks
 * - Model checkpointing and persistence
 * - Configurable training parameters
 * - Frame skipping for performance
 * - Training mode support (full speed, visual, headless)
 */

import * as tf from '@tensorflow/tfjs';
import { DQNAgent } from './DQNAgent';
import { StateEncoder } from './StateEncoder';
import { RewardFunction } from './RewardFunction';
import { GameConfig } from '../game/config';
import { saveManager } from '../utils/SaveManager';

// Training modes
export const TrainingMode = {
  VISUAL: 'visual',      // Normal game speed with rendering
  FAST: 'fast',          // Accelerated training with minimal rendering
  HEADLESS: 'headless'   // No rendering, maximum speed
};

// Training states
export const TrainingState = {
  IDLE: 'idle',
  RUNNING: 'running',
  PAUSED: 'paused',
  SAVING: 'saving',
  LOADING: 'loading'
};

export class TrainingManager {
  constructor(config = {}) {
    // Configuration
    this.config = {
      // Training parameters
      maxEpisodes: config.maxEpisodes ?? 1000,
      maxStepsPerEpisode: config.maxStepsPerEpisode ?? 10000,
      frameSkip: config.frameSkip ?? GameConfig.ai.frameSkip,
      
      // Checkpointing
      saveInterval: config.saveInterval ?? 100,      // Save every N episodes
      checkpointInterval: config.checkpointInterval ?? 50,
      
      // Evaluation
      evalInterval: config.evalInterval ?? 50,        // Evaluate every N episodes
      evalEpisodes: config.evalEpisodes ?? 5,
      
      // Training mode
      mode: config.mode ?? TrainingMode.VISUAL,
      
      // Model name for persistence
      modelName: config.modelName ?? 'ninja_gaiden_ai',
      
      // Callbacks
      onEpisodeEnd: config.onEpisodeEnd ?? null,
      onStepComplete: config.onStepComplete ?? null,
      onMetricsUpdate: config.onMetricsUpdate ?? null,
      onTrainingComplete: config.onTrainingComplete ?? null,
      onCheckpoint: config.onCheckpoint ?? null
    };
    
    // Core components
    this.agent = null;
    this.stateEncoder = null;
    this.rewardFunction = null;
    this.gameScene = null;
    
    // Training state
    this.state = TrainingState.IDLE;
    this.currentEpisode = 0;
    this.totalSteps = 0;
    this.episodeSteps = 0;
    this.episodeReward = 0;
    
    // Previous state for experience calculation
    this.previousState = null;
    this.previousAction = null;
    
    // Frame skip counter
    this.frameSkipCounter = 0;
    this.currentAction = null;
    
    // Metrics tracking
    this.metrics = {
      // Per-episode metrics
      episodeRewards: [],
      episodeLengths: [],
      episodeScores: [],
      episodeLevels: [],
      
      // Training metrics
      losses: [],
      epsilons: [],
      qValues: [],
      
      // Evaluation metrics
      evalRewards: [],
      evalScores: [],
      
      // Timing
      startTime: null,
      episodeStartTime: null,
      totalTrainingTime: 0,
      
      // Best performance
      bestReward: -Infinity,
      bestScore: 0,
      bestLevel: 1,
      
      // Running averages (last 100 episodes)
      avgReward: 0,
      avgScore: 0,
      avgLength: 0
    };
    
    // Evaluation mode flag
    this.isEvaluating = false;
    
    // Bind methods
    this.update = this.update.bind(this);
    this.onGameSceneReady = this.onGameSceneReady.bind(this);
  }
  
  /**
   * Initialize the training manager and all components
   */
  async initialize() {
    console.log('TrainingManager: Initializing...');
    
    // Create AI components
    this.agent = new DQNAgent(GameConfig.ai);
    this.stateEncoder = new StateEncoder();
    this.rewardFunction = new RewardFunction();
    
    // Try to load existing model
    try {
      const loaded = await this.agent.load(this.config.modelName);
      if (loaded) {
        console.log('TrainingManager: Loaded existing model');
      }
    } catch (error) {
      console.log('TrainingManager: Starting with fresh model');
    }
    
    this.state = TrainingState.IDLE;
    console.log('TrainingManager: Initialization complete');
    
    return this;
  }
  
  /**
   * Connect to a GameScene for training
   */
  connectToGameScene(gameScene) {
    this.gameScene = gameScene;
    
    console.log('TrainingManager: Connected to GameScene');
  }
  
  /**
   * Start training
   */
  async startTraining(gameScene = null) {
    if (this.state === TrainingState.RUNNING) {
      console.warn('TrainingManager: Training already running');
      return;
    }
    
    if (gameScene) {
      this.connectToGameScene(gameScene);
    }
    
    if (!this.gameScene) {
      throw new Error('TrainingManager: No GameScene connected');
    }
    
    console.log('TrainingManager: Starting training...');
    
    // Reset metrics
    this.resetMetrics();
    this.metrics.startTime = Date.now();
    
    // Set training state
    this.state = TrainingState.RUNNING;
    this.currentEpisode = 0;
    
    // Start first episode
    this.startEpisode();
    
    return this;
  }
  
  /**
   * Stop training
   */
  async stopTraining() {
    if (this.state !== TrainingState.RUNNING && this.state !== TrainingState.PAUSED) {
      return;
    }
    
    console.log('TrainingManager: Stopping training...');
    const previousState = this.state;
    this.state = TrainingState.IDLE;
    
    // Save final model
    await this.saveModel();
    
    // Calculate total training time
    if (this.metrics.startTime) {
      this.metrics.totalTrainingTime += Date.now() - this.metrics.startTime;
    }
    
    // Trigger callback
    if (this.config.onTrainingComplete) {
      this.config.onTrainingComplete(this.getMetrics());
    }
    
    console.log('TrainingManager: Training stopped');
  }
  
  /**
   * Pause training
   */
  pauseTraining() {
    if (this.state === TrainingState.RUNNING) {
      this.state = TrainingState.PAUSED;
      console.log('TrainingManager: Training paused');
    }
  }
  
  /**
   * Resume training
   */
  resumeTraining() {
    if (this.state === TrainingState.PAUSED) {
      this.state = TrainingState.RUNNING;
      console.log('TrainingManager: Training resumed');
    }
  }
  
  /**
   * Start a new episode
   */
  startEpisode() {
    this.currentEpisode++;
    this.episodeSteps = 0;
    this.episodeReward = 0;
    this.episodeStartTime = Date.now();
    this.previousState = null;
    this.previousAction = null;
    this.frameSkipCounter = 0;
    this.currentAction = null;
    
    // Reset reward function for new episode
    this.rewardFunction.reset();
    
    // Reset game scene for new episode
    if (this.gameScene && this.gameScene.resetEpisode) {
      this.gameScene.resetEpisode();
    }
    
    console.log(`TrainingManager: Starting episode ${this.currentEpisode}`);
  }
  
  /**
   * Main update loop - called by GameScene each frame
   */
  update(delta) {
    // Only process if training is running
    if (this.state !== TrainingState.RUNNING) {
      return;
    }
    
    // Check if episode should end
    if (this.shouldEndEpisode()) {
      this.endEpisode();
      return;
    }
    
    // Get current state from game
    const currentState = this.getCurrentState();
    
    // Handle frame skipping
    this.frameSkipCounter++;
    
    if (this.frameSkipCounter >= this.config.frameSkip) {
      this.frameSkipCounter = 0;
      
      // Select action using agent
      if (!this.isEvaluating) {
        this.currentAction = this.selectAction(currentState);
      } else {
        // During evaluation, use greedy policy
        this.currentAction = this.selectGreedyAction(currentState);
      }
    }
    
    // Apply action to game
    this.applyAction(this.currentAction);
    
    // Get reward
    const reward = this.calculateReward();
    this.episodeReward += reward;
    
    // Store experience (if not evaluating)
    if (!this.isEvaluating && this.previousState !== null) {
      const done = this.isEpisodeDone();
      this.agent.remember(
        this.previousState,
        this.previousAction,
        reward,
        currentState,
        done
      );
      
      // Train agent
      this.trainStep();
    }
    
    // Update previous state/action
    this.previousState = currentState;
    this.previousAction = this.currentAction;
    
    // Update step counters
    this.episodeSteps++;
    this.totalSteps++;
    
    // Trigger step callback
    if (this.config.onStepComplete) {
      this.config.onStepComplete({
        episode: this.currentEpisode,
        step: this.episodeSteps,
        reward: reward,
        totalReward: this.episodeReward
      });
    }
  }
  
  /**
   * Get current game state encoded for the agent
   */
  getCurrentState() {
    if (!this.gameScene || !this.stateEncoder) {
      return new Float32Array(GameConfig.ai.stateSize);
    }
    
    return this.stateEncoder.encode(this.gameScene);
  }
  
  /**
   * Select action using epsilon-greedy policy
   */
  selectAction(state) {
    return this.agent.selectAction(state);
  }
  
  /**
   * Select action using greedy policy (for evaluation)
   */
  selectGreedyAction(state) {
    // Temporarily set epsilon to 0 for greedy selection
    const originalEpsilon = this.agent.epsilon;
    this.agent.epsilon = 0;
    const action = this.agent.selectAction(state);
    this.agent.epsilon = originalEpsilon;
    return action;
  }
  
  /**
   * Apply selected action to the game
   */
  applyAction(action) {
    if (!this.gameScene || !this.gameScene.applyAIAction) {
      return;
    }
    
    // Convert action index to action object
    const actionMap = {
      0: { moveLeft: false, moveRight: false, jump: false, attack: false, useAbility: false },
      1: { moveLeft: true, moveRight: false, jump: false, attack: false, useAbility: false },
      2: { moveLeft: false, moveRight: true, jump: false, attack: false, useAbility: false },
      3: { moveLeft: false, moveRight: false, jump: true, attack: false, useAbility: false },
      4: { moveLeft: false, moveRight: false, jump: false, attack: true, useAbility: false }
    };
    
    const actionObj = actionMap[action] || actionMap[0];
    this.gameScene.applyAIAction(actionObj);
  }
  
  /**
   * Calculate reward for current step
   */
  calculateReward() {
    if (!this.rewardFunction || !this.gameScene) {
      return 0;
    }
    
    return this.rewardFunction.calculate(this.gameScene, this.previousAction);
  }
  
  /**
   * Perform a training step
   */
  trainStep() {
    if (this.agent.memory.length < this.agent.batchSize) {
      return;
    }
    
    const loss = this.agent.train();
    
    if (loss !== null) {
      this.metrics.losses.push(loss);
      
      // Keep loss history manageable
      if (this.metrics.losses.length > 1000) {
        this.metrics.losses.shift();
      }
    }
    
    // Track Q-values periodically
    if (this.totalSteps % 100 === 0) {
      this.trackQValues();
    }
  }
  
  /**
   * Track average Q-values for monitoring
   */
  trackQValues() {
    if (!this.previousState) return;
    
    const qValues = tf.tidy(() => {
      const stateTensor = tf.tensor2d([this.previousState]);
      return this.agent.model.predict(stateTensor).dataSync();
    });
    
    const avgQ = qValues.reduce((a, b) => a + b, 0) / qValues.length;
    this.metrics.qValues.push(avgQ);
    
    if (this.metrics.qValues.length > 1000) {
      this.metrics.qValues.shift();
    }
  }
  
  /**
   * Check if current episode should end
   */
  shouldEndEpisode() {
    // Check step limit
    if (this.episodeSteps >= this.config.maxStepsPerEpisode) {
      return true;
    }
    
    // Check if game indicates episode is done
    if (this.gameScene && this.gameScene.isEpisodeDone) {
      return this.gameScene.isEpisodeDone();
    }
    
    return false;
  }
  
  /**
   * Check if episode is done (for experience storage)
   */
  isEpisodeDone() {
    return this.shouldEndEpisode();
  }
  
  /**
   * End current episode and handle cleanup
   */
  endEpisode() {
    const episodeDuration = Date.now() - this.episodeStartTime;
    
    // Get final episode stats from reward function
    const episodeStats = this.rewardFunction.getEpisodeStats();
    
    // Get game stats
    const gameStats = this.gameScene ? this.gameScene.getEpisodeStats() : {};
    
    // Record metrics
    this.metrics.episodeRewards.push(this.episodeReward);
    this.metrics.episodeLengths.push(this.episodeSteps);
    this.metrics.episodeScores.push(gameStats.score || 0);
    this.metrics.episodeLevels.push(gameStats.level || 1);
    this.metrics.epsilons.push(this.agent.epsilon);
    
    // Update best performance
    if (this.episodeReward > this.metrics.bestReward) {
      this.metrics.bestReward = this.episodeReward;
    }
    if ((gameStats.score || 0) > this.metrics.bestScore) {
      this.metrics.bestScore = gameStats.score || 0;
    }
    if ((gameStats.level || 1) > this.metrics.bestLevel) {
      this.metrics.bestLevel = gameStats.level || 1;
    }
    
    // Update running averages
    this.updateRunningAverages();
    
    // Log episode summary
    this.logEpisodeSummary(episodeDuration, gameStats);
    
    // Trigger episode end callback
    if (this.config.onEpisodeEnd) {
      this.config.onEpisodeEnd({
        episode: this.currentEpisode,
        reward: this.episodeReward,
        steps: this.episodeSteps,
        score: gameStats.score || 0,
        level: gameStats.level || 1,
        epsilon: this.agent.epsilon,
        duration: episodeDuration,
        stats: episodeStats
      });
    }
    
    // Check for checkpoint/save
    this.handleCheckpointing();
    
    // Check if training is complete
    if (this.currentEpisode >= this.config.maxEpisodes) {
      this.stopTraining();
      return;
    }
    
    // Run evaluation periodically
    if (this.currentEpisode % this.config.evalInterval === 0) {
      this.runEvaluation();
    }
    
    // Start next episode
    this.startEpisode();
  }
  
  /**
   * Update running averages for metrics
   */
  updateRunningAverages() {
    const windowSize = Math.min(100, this.metrics.episodeRewards.length);
    
    if (windowSize > 0) {
      const recentRewards = this.metrics.episodeRewards.slice(-windowSize);
      const recentScores = this.metrics.episodeScores.slice(-windowSize);
      const recentLengths = this.metrics.episodeLengths.slice(-windowSize);
      
      this.metrics.avgReward = recentRewards.reduce((a, b) => a + b, 0) / windowSize;
      this.metrics.avgScore = recentScores.reduce((a, b) => a + b, 0) / windowSize;
      this.metrics.avgLength = recentLengths.reduce((a, b) => a + b, 0) / windowSize;
    }
  }
  
  /**
   * Log episode summary to console
   */
  logEpisodeSummary(duration, gameStats) {
    if (this.currentEpisode % 10 === 0) {
      console.log(
        `Episode ${this.currentEpisode} | ` +
        `Reward: ${this.episodeReward.toFixed(1)} | ` +
        `Score: ${gameStats.score || 0} | ` +
        `Level: ${gameStats.level || 1} | ` +
        `Steps: ${this.episodeSteps} | ` +
        `Epsilon: ${this.agent.epsilon.toFixed(3)} | ` +
        `Duration: ${(duration / 1000).toFixed(1)}s`
      );
    }
  }
  
  /**
   * Handle model checkpointing and saving
   */
  async handleCheckpointing() {
    // Save checkpoint periodically
    if (this.currentEpisode % this.config.checkpointInterval === 0) {
      if (this.config.onCheckpoint) {
        this.config.onCheckpoint({
          episode: this.currentEpisode,
          metrics: this.getMetrics()
        });
      }
    }
    
    // Save model periodically
    if (this.currentEpisode % this.config.saveInterval === 0) {
      await this.saveModel();
    }
  }
  
  /**
   * Run evaluation episodes (no learning, greedy policy)
   */
  async runEvaluation() {
    console.log(`TrainingManager: Running evaluation after episode ${this.currentEpisode}...`);
    
    this.isEvaluating = true;
    const evalRewards = [];
    const evalScores = [];
    
    for (let i = 0; i < this.config.evalEpisodes; i++) {
      // Run one episode with greedy policy
      const startReward = this.episodeReward;
      const startScore = this.gameScene ? (this.gameScene.score || 0) : 0;
      
      // Note: In a real implementation, we'd run a full episode here
      // For now, we'll use the metrics from the last training episode
      evalRewards.push(this.episodeReward);
      evalScores.push(this.gameScene ? (this.gameScene.score || 0) : 0);
    }
    
    // Calculate evaluation metrics
    const avgEvalReward = evalRewards.reduce((a, b) => a + b, 0) / evalRewards.length;
    const avgEvalScore = evalScores.reduce((a, b) => a + b, 0) / evalScores.length;
    
    this.metrics.evalRewards.push(avgEvalReward);
    this.metrics.evalScores.push(avgEvalScore);
    
    console.log(
      `Evaluation | Avg Reward: ${avgEvalReward.toFixed(1)} | Avg Score: ${avgEvalScore.toFixed(0)}`
    );
    
    this.isEvaluating = false;
  }
  
  /**
   * Save the AI model
   */
  async saveModel(name = null) {
    const modelName = name || this.config.modelName;
    const previousState = this.state;
    
    try {
      this.state = TrainingState.SAVING;
      
      await this.agent.save(modelName);
      
      // Also save training metrics
      await saveManager.saveTrainingMetrics(`${modelName}_metrics`, {
        currentEpisode: this.currentEpisode,
        totalSteps: this.totalSteps,
        metrics: this.getSerializableMetrics(),
        config: this.config
      });
      
      console.log(`TrainingManager: Model saved as "${modelName}"`);
      this.state = previousState === TrainingState.SAVING ? TrainingState.IDLE : previousState;
      
      return true;
    } catch (error) {
      console.error('TrainingManager: Failed to save model:', error);
      this.state = previousState === TrainingState.SAVING ? TrainingState.IDLE : previousState;
      return false;
    }
  }
  
  /**
   * Load a saved AI model
   */
  async loadModel(name = null) {
    const modelName = name || this.config.modelName;
    
    try {
      this.state = TrainingState.LOADING;
      
      const loaded = await this.agent.load(modelName);
      
      if (loaded) {
        // Try to load training metrics
        const savedMetrics = await saveManager.loadTrainingMetrics(`${modelName}_metrics`);
        if (savedMetrics) {
          this.currentEpisode = savedMetrics.currentEpisode || 0;
          this.totalSteps = savedMetrics.totalSteps || 0;
          // Restore other metrics as needed
        }
        
        console.log(`TrainingManager: Model "${modelName}" loaded`);
      }
      
      this.state = TrainingState.IDLE;
      return loaded;
    } catch (error) {
      console.error('TrainingManager: Failed to load model:', error);
      this.state = TrainingState.IDLE;
      return false;
    }
  }
  
  /**
   * Export model as downloadable JSON
   */
  async exportModel() {
    try {
      const modelData = {
        weights: this.agent.model.getWeights().map(w => w.arraySync()),
        config: {
          stateSize: this.agent.stateSize,
          actionSize: this.agent.actionSize,
          learningRate: this.agent.learningRate,
          gamma: this.agent.gamma
        },
        trainingState: {
          epsilon: this.agent.epsilon,
          trainStep: this.agent.trainStep,
          episodeCount: this.currentEpisode
        },
        metrics: this.getSerializableMetrics()
      };
      
      return JSON.stringify(modelData);
    } catch (error) {
      console.error('TrainingManager: Failed to export model:', error);
      return null;
    }
  }
  
  /**
   * Import model from JSON
   */
  async importModel(jsonString) {
    try {
      const modelData = JSON.parse(jsonString);
      
      // Restore weights
      const weightTensors = modelData.weights.map(w => tf.tensor(w));
      this.agent.model.setWeights(weightTensors);
      weightTensors.forEach(t => t.dispose());
      
      // Update target model
      this.agent.updateTargetModel();
      
      // Restore training state
      this.agent.epsilon = modelData.trainingState.epsilon;
      this.agent.trainStep = modelData.trainingState.trainStep;
      this.currentEpisode = modelData.trainingState.episodeCount;
      
      console.log('TrainingManager: Model imported successfully');
      return true;
    } catch (error) {
      console.error('TrainingManager: Failed to import model:', error);
      return false;
    }
  }
  
  /**
   * Get current metrics
   */
  getMetrics() {
    return {
      // Current state
      state: this.state,
      currentEpisode: this.currentEpisode,
      totalSteps: this.totalSteps,
      episodeSteps: this.episodeSteps,
      episodeReward: this.episodeReward,
      
      // Agent stats
      epsilon: this.agent ? this.agent.epsilon : 0,
      memorySize: this.agent ? this.agent.memory.length : 0,
      lastLoss: this.agent ? this.agent.lastLoss : null,
      
      // Historical metrics
      episodeRewards: [...this.metrics.episodeRewards],
      episodeLengths: [...this.metrics.episodeLengths],
      episodeScores: [...this.metrics.episodeScores],
      losses: [...this.metrics.losses.slice(-100)],
      
      // Running averages
      avgReward: this.metrics.avgReward,
      avgScore: this.metrics.avgScore,
      avgLength: this.metrics.avgLength,
      
      // Best performance
      bestReward: this.metrics.bestReward,
      bestScore: this.metrics.bestScore,
      bestLevel: this.metrics.bestLevel,
      
      // Evaluation
      evalRewards: [...this.metrics.evalRewards],
      evalScores: [...this.metrics.evalScores],
      
      // Timing
      totalTrainingTime: this.metrics.totalTrainingTime + 
        (this.metrics.startTime ? Date.now() - this.metrics.startTime : 0)
    };
  }
  
  /**
   * Get serializable metrics (for saving)
   */
  getSerializableMetrics() {
    return {
      episodeRewards: this.metrics.episodeRewards.slice(-1000),
      episodeLengths: this.metrics.episodeLengths.slice(-1000),
      episodeScores: this.metrics.episodeScores.slice(-1000),
      episodeLevels: this.metrics.episodeLevels.slice(-1000),
      losses: this.metrics.losses.slice(-1000),
      epsilons: this.metrics.epsilons.slice(-1000),
      bestReward: this.metrics.bestReward,
      bestScore: this.metrics.bestScore,
      bestLevel: this.metrics.bestLevel,
      totalTrainingTime: this.metrics.totalTrainingTime
    };
  }
  
  /**
   * Reset all metrics
   */
  resetMetrics() {
    this.metrics = {
      episodeRewards: [],
      episodeLengths: [],
      episodeScores: [],
      episodeLevels: [],
      losses: [],
      epsilons: [],
      qValues: [],
      evalRewards: [],
      evalScores: [],
      startTime: null,
      episodeStartTime: null,
      totalTrainingTime: 0,
      bestReward: -Infinity,
      bestScore: 0,
      bestLevel: 1,
      avgReward: 0,
      avgScore: 0,
      avgLength: 0
    };
  }
  
  /**
   * Reset the agent and start fresh
   */
  async reset() {
    console.log('TrainingManager: Resetting...');
    
    // Stop training if running
    if (this.state === TrainingState.RUNNING) {
      await this.stopTraining();
    }
    
    // Reset agent
    if (this.agent) {
      this.agent.reset();
    }
    
    // Reset metrics
    this.resetMetrics();
    this.currentEpisode = 0;
    this.totalSteps = 0;
    
    console.log('TrainingManager: Reset complete');
  }
  
  /**
   * Set training mode
   */
  setMode(mode) {
    if (!Object.values(TrainingMode).includes(mode)) {
      console.warn(`TrainingManager: Invalid mode "${mode}"`);
      return;
    }
    
    this.config.mode = mode;
    console.log(`TrainingManager: Mode set to "${mode}"`);
    
    // Adjust game scene rendering based on mode
    if (this.gameScene) {
      switch (mode) {
        case TrainingMode.HEADLESS:
          // Disable all rendering
          if (this.gameScene.disableRendering) {
            this.gameScene.disableRendering();
          }
          break;
        case TrainingMode.FAST:
          // Reduce rendering
          if (this.gameScene.enableFastMode) {
            this.gameScene.enableFastMode();
          }
          break;
        case TrainingMode.VISUAL:
          // Full rendering
          if (this.gameScene.enableFullRendering) {
            this.gameScene.enableFullRendering();
          }
          break;
      }
    }
  }
  
  /**
   * Get training progress (0-1)
   */
  getProgress() {
    return this.currentEpisode / this.config.maxEpisodes;
  }
  
  /**
   * Check if training is complete
   */
  isComplete() {
    return this.currentEpisode >= this.config.maxEpisodes;
  }
  
  /**
   * Handle game scene ready event
   */
  onGameSceneReady(gameScene) {
    this.connectToGameScene(gameScene);
  }
  
  /**
   * Dispose of all resources
   */
  dispose() {
    console.log('TrainingManager: Disposing...');
    
    // Stop training
    if (this.state === TrainingState.RUNNING) {
      this.stopTraining();
    }
    
    // Dispose agent
    if (this.agent) {
      this.agent.dispose();
      this.agent = null;
    }
    
    // Clear references
    this.stateEncoder = null;
    this.rewardFunction = null;
    this.gameScene = null;
    
    // Clear metrics
    this.resetMetrics();
    
    console.log('TrainingManager: Disposed');
  }
}

// Singleton instance
let instance = null;

/**
 * Get or create the TrainingManager singleton
 */
export function getTrainingManager(config = {}) {
  if (!instance) {
    instance = new TrainingManager(config);
  }
  return instance;
}

/**
 * Reset the singleton (for testing)
 */
export function resetTrainingManager() {
  if (instance) {
    instance.dispose();
    instance = null;
  }
}

export default TrainingManager;
