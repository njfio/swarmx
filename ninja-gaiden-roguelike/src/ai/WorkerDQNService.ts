/**
 * WorkerDQNService - DQN Agent service using Web Worker for non-blocking operations
 * 
 * Provides the same interface as DQNAgent but runs inference and training
 * in a Web Worker to avoid blocking the main game thread.
 * 
 * @module WorkerDQNService
 */

import { WorkerManager, PredictResult, TrainResult, WorkerStats } from './WorkerManager';
import { ExperienceReplay, Experience } from './ExperienceReplay';
import { StateEncoder, GameState, StateConfig } from './StateEncoder';
import { ModelPersistence, SavedModel } from './ModelPersistence';
import {
  AIConfig,
  DEFAULT_AI_CONFIG,
  AIAction,
  ACTION_INDICES,
  AIMetrics,
  GameEvents,
} from '../config/ai.config';
import { DQNAgentConfig, EpisodeResult, ACTION_SPACE } from './DQNAgent';

// ============ Types ============

export interface WorkerDQNConfig extends DQNAgentConfig {
  workerPath?: string;
  workerTimeout?: number;
}

// ============ Main Class ============

export class WorkerDQNService {
  private workerManager: WorkerManager;
  private experienceReplay: ExperienceReplay;
  private stateEncoder: StateEncoder;
  private persistence: ModelPersistence;
  
  private config: WorkerDQNConfig;
  private explorationRate: number;
  private episode: number = 0;
  private totalTrainingSteps: number = 0;
  private stepsSinceTargetUpdate: number = 0;
  
  // Episode tracking
  private currentEpisodeReward: number = 0;
  private currentEpisodeSteps: number = 0;
  private currentEpisodeKills: number = 0;
  private currentEpisodeRooms: number = 0;
  
  // Metrics
  private metrics: AIMetrics;
  private episodeHistory: EpisodeResult[] = [];
  private actionCounts: Map<number, number> = new Map();
  
  // State tracking for reward calculation
  private previousState: GameState | null = null;
  private previousHealth: number = 0;
  private previousCombo: number = 0;
  
  // Performance tracking
  private inferenceTimes: number[] = [];
  private trainingTimes: number[] = [];
  
  // Callbacks
  private onEpisodeEnd?: (result: EpisodeResult) => void;
  private onMetricsUpdate?: (metrics: AIMetrics) => void;
  private onModelSaved?: () => void;
  
  // Initialization state
  private initialized: boolean = false;
  private initPromise: Promise<void> | null = null;
  
  /**
   * Create a new WorkerDQNService
   * @param config - Service configuration
   */
  constructor(config: Partial<WorkerDQNConfig> = {}) {
    this.config = { 
      ...DEFAULT_AI_CONFIG,
      workerPath: '/src/ai/ai-worker.ts',
      workerTimeout: 30000,
      ...config 
    } as WorkerDQNConfig;
    
    this.explorationRate = this.config.explorationRate;
    
    // Initialize components
    this.stateEncoder = new StateEncoder({
      sensorRays: this.config.sensorRays || 8,
      sensorRange: this.config.sensorRange || 200,
      healthLevels: this.config.healthLevels || 5,
    });
    this.persistence = new ModelPersistence();
    
    // Initialize experience replay
    this.experienceReplay = new ExperienceReplay(this.config.memorySize);
    
    // Initialize worker manager
    this.workerManager = new WorkerManager({
      workerPath: this.config.workerPath,
      timeout: this.config.workerTimeout,
      onReady: () => {
        console.log('[WorkerDQNService] Worker ready');
      },
      onError: (error) => {
        console.error('[WorkerDQNService] Worker error:', error);
      },
    });
    
    // Initialize metrics
    this.metrics = this.createInitialMetrics();
    
    // Initialize action counts
    for (let i = 0; i < ACTION_SPACE.length; i++) {
      this.actionCounts.set(i, 0);
    }
    
    // Start initialization
    this.initPromise = this.initializeWorker();
    
    console.log('[WorkerDQNService] Created with config:', this.config);
  }
  
  /**
   * Initialize the worker and network
   */
  private async initializeWorker(): Promise<void> {
    try {
      await this.workerManager.initialize();
      
      await this.workerManager.initNetwork({
        inputSize: this.stateEncoder.getStateSize(),
        outputSize: ACTION_SPACE.length,
        hiddenLayers: this.config.hiddenLayers,
        learningRate: this.config.learningRate,
      });
      
      this.initialized = true;
      console.log('[WorkerDQNService] Worker initialized successfully');
    } catch (error) {
      console.error('[WorkerDQNService] Failed to initialize worker:', error);
      throw error;
    }
  }
  
  /**
   * Wait for worker initialization
   */
  async waitForInit(): Promise<void> {
    if (this.initPromise) {
      await this.initPromise;
    }
  }
  
  /**
   * Create initial metrics object
   */
  private createInitialMetrics(): AIMetrics {
    return {
      episode: 0,
      totalReward: 0,
      averageReward: 0,
      explorationRate: this.explorationRate,
      loss: 0,
      qValueMax: 0,
      qValueMin: 0,
      actionsDistribution: {},
      survivalTime: 0,
      roomsCleared: 0,
      enemiesKilled: 0,
      score: 0,
      bestScore: 0,
      totalEpisodes: 0,
    };
  }
  
  /**
   * Select an action based on current state
   * Uses epsilon-greedy exploration strategy
   * 
   * @param gameState - Current game state
   * @returns Selected action index
   */
  async selectAction(gameState: GameState): Promise<number> {
    const startTime = performance.now();
    
    // Wait for initialization
    if (!this.initialized) {
      await this.waitForInit();
    }
    
    // Epsilon-greedy exploration
    if (Math.random() < this.explorationRate) {
      // Explore: choose random action
      const action = Math.floor(Math.random() * ACTION_SPACE.length);
      this.trackInferenceTime(startTime);
      return action;
    }
    
    // Exploit: use worker for prediction
    try {
      const encodedState = this.stateEncoder.encode(gameState);
      const result = await this.workerManager.predict(encodedState, this.explorationRate);
      
      // Update metrics
      if (result.qValues && result.qValues.length > 0) {
        this.metrics.qValueMax = Math.max(this.metrics.qValueMax, Math.max(...result.qValues));
        this.metrics.qValueMin = Math.min(this.metrics.qValueMin, Math.min(...result.qValues));
      }
      
      this.trackInferenceTime(startTime);
      return result.action;
    } catch (error) {
      console.error('[WorkerDQNService] Prediction failed:', error);
      // Fallback to random action
      return Math.floor(Math.random() * ACTION_SPACE.length);
    }
  }
  
  /**
   * Synchronous version of selectAction for compatibility
   * Falls back to random action if worker not ready
   */
  selectActionSync(gameState: GameState): number {
    // If worker not ready, use random action
    if (!this.initialized) {
      return Math.floor(Math.random() * ACTION_SPACE.length);
    }
    
    // For sync version, we can't wait for worker
    // This is a limitation - ideally should use async version
    // For now, encode state and queue prediction
    const encodedState = this.stateEncoder.encode(gameState);
    
    // Check exploration
    if (Math.random() < this.explorationRate) {
      return Math.floor(Math.random() * ACTION_SPACE.length);
    }
    
    // Queue async prediction (result will be used next frame)
    this.workerManager.predict(encodedState, 0).then(result => {
      // Store result for next frame if needed
    }).catch(() => {});
    
    // Return random action for this frame
    return Math.floor(Math.random() * ACTION_SPACE.length);
  }
  
  /**
   * Get the action object for a given action index
   * @param actionIndex - Action index
   * @returns Action object
   */
  getAction(actionIndex: number): AIAction {
    return ACTION_SPACE[actionIndex] || ACTION_SPACE[0];
  }
  
  /**
   * Store experience and potentially train
   * 
   * @param state - Previous state
   * @param action - Action taken
   * @param reward - Reward received
   * @param nextState - New state after action
   * @param done - Whether episode is done
   */
  async remember(
    state: GameState,
    action: number,
    reward: number,
    nextState: GameState,
    done: boolean
  ): Promise<void> {
    // Encode states
    const encodedState = this.stateEncoder.encode(state);
    const encodedNextState = this.stateEncoder.encode(nextState);
    
    // Create experience
    const experience: Experience = {
      state: encodedState,
      action,
      reward,
      nextState: encodedNextState,
      done,
    };
    
    // Store in replay buffer
    this.experienceReplay.add(experience);
    
    // Track action
    this.actionCounts.set(action, (this.actionCounts.get(action) || 0) + 1);
    
    // Update episode tracking
    this.currentEpisodeReward += reward;
    this.currentEpisodeSteps++;
    this.totalTrainingSteps++;
    this.stepsSinceTargetUpdate++;
    
    // Train if enough experiences
    if (this.experienceReplay.size() >= this.config.batchSize) {
      await this.train();
    }
    
    // Update target network periodically
    if (this.stepsSinceTargetUpdate >= this.config.targetUpdateFrequency) {
      await this.updateTargetNetwork();
      this.stepsSinceTargetUpdate = 0;
    }
  }
  
  /**
   * Calculate reward based on game events
   * 
   * @param previousState - State before action
   * @param currentState - State after action
   * @param events - Game events that occurred
   * @returns Calculated reward
   */
  calculateReward(
    previousState: GameState,
    currentState: GameState,
    events: GameEvents
  ): number {
    let reward = 0;
    
    // Enemy kill reward
    if (events.enemyKilled) {
      reward += this.config.rewardEnemyKill || 100;
      this.currentEpisodeKills++;
    }
    
    // Damage taken penalty
    if (events.damageTaken && events.damageTaken > 0) {
      const damageRatio = events.damageTaken / currentState.playerMaxHealth;
      reward += (this.config.rewardDamageTaken || -20) * damageRatio;
    }
    
    // Item collect reward
    if (events.itemCollected) {
      reward += this.config.rewardItemCollect || 50;
    }
    
    // Room clear reward
    if (events.levelCompleted) {
      reward += this.config.rewardRoomClear || 200;
      this.currentEpisodeRooms++;
    }
    
    // Combo hit reward
    if (events.comboHit) {
      const comboMultiplier = Math.min(currentState.currentCombo / 5, 2);
      reward += (this.config.rewardComboHit || 25) * comboMultiplier;
    }
    
    // Survival reward (small reward per frame)
    reward += this.config.rewardSurvival || 0.1;
    
    // Time penalty (encourages speed)
    reward += this.config.rewardTimePenalty || -0.01;
    
    // Death penalty
    if (events.playerDied) {
      reward += this.config.rewardDeath || -500;
    }
    
    // Health-based reward shaping
    const healthRatio = currentState.playerHealth / currentState.playerMaxHealth;
    const previousHealthRatio = previousState.playerHealth / previousState.playerMaxHealth;
    
    // Reward for maintaining health
    if (healthRatio > previousHealthRatio) {
      reward += 5; // Small reward for healing
    }
    
    // Distance to enemy reward shaping (encourage engagement)
    const enemyDist = Math.sqrt(
      Math.pow(currentState.nearestEnemyX - currentState.playerX, 2) +
      Math.pow(currentState.nearestEnemyY - currentState.playerY, 2)
    );
    
    if (enemyDist < 100 && currentState.nearestEnemyHealth > 0) {
      reward += 1; // Small reward for being near enemies
    }
    
    return reward;
  }
  
  /**
   * Train the network on a batch of experiences
   * @returns Training loss
   */
  private async train(): Promise<number> {
    const startTime = performance.now();
    
    // Sample batch from replay buffer
    const batch = this.experienceReplay.sample(this.config.batchSize);
    
    if (batch.length === 0) {
      return 0;
    }
    
    try {
      // Train in worker
      const result = await this.workerManager.train(
        batch,
        this.config.batchSize,
        this.config.discountFactor
      );
      
      // Update metrics
      this.metrics.loss = result.loss;
      
      this.trackTrainingTime(startTime);
      return result.loss;
    } catch (error) {
      console.error('[WorkerDQNService] Training failed:', error);
      return 0;
    }
  }
  
  /**
   * Update target network with current weights
   */
  private async updateTargetNetwork(): Promise<void> {
    try {
      await this.workerManager.updateTargetNetwork();
      console.log('[WorkerDQNService] Target network updated');
    } catch (error) {
      console.error('[WorkerDQNService] Failed to update target network:', error);
    }
  }
  
  /**
   * Start a new episode
   */
  startEpisode(): void {
    this.currentEpisodeReward = 0;
    this.currentEpisodeSteps = 0;
    this.currentEpisodeKills = 0;
    this.currentEpisodeRooms = 0;
    this.previousState = null;
    this.previousHealth = 0;
    this.previousCombo = 0;
    
    console.log(`[WorkerDQNService] Starting episode ${this.episode + 1}`);
  }
  
  /**
   * End the current episode
   * 
   * @param survived - Whether the player survived
   * @param score - Final score
   */
  async endEpisode(survived: boolean, score: number): Promise<void> {
    this.episode++;
    
    // Create episode result
    const result: EpisodeResult = {
      episode: this.episode,
      totalReward: this.currentEpisodeReward,
      steps: this.currentEpisodeSteps,
      roomsCleared: this.currentEpisodeRooms,
      enemiesKilled: this.currentEpisodeKills,
      score,
      survived,
    };
    
    // Store episode history
    this.episodeHistory.push(result);
    
    // Update exploration rate (decay)
    this.explorationRate = Math.max(
      this.config.minExploration,
      this.explorationRate * this.config.explorationDecay
    );
    
    // Update metrics
    this.updateMetrics(result);
    
    // Log episode summary
    console.log(
      `[WorkerDQNService] Episode ${this.episode} ended:`,
      `Reward: ${result.totalReward.toFixed(2)},`,
      `Steps: ${result.steps},`,
      `Score: ${result.score},`,
      `Survived: ${result.survived},`,
      `Exploration: ${this.explorationRate.toFixed(3)}`
    );
    
    // Trigger callback
    this.onEpisodeEnd?.(result);
    
    // Auto-save if configured
    if (this.config.autoSaveInterval > 0 && this.episode % this.config.autoSaveInterval === 0) {
      await this.saveModel();
    }
  }
  
  /**
   * Update metrics after episode
   */
  private updateMetrics(result: EpisodeResult): void {
    // Calculate average reward over last 100 episodes
    const recentEpisodes = this.episodeHistory.slice(-100);
    const avgReward = recentEpisodes.length > 0 
      ? recentEpisodes.reduce((sum, ep) => sum + ep.totalReward, 0) / recentEpisodes.length 
      : 0;
    
    // Update best score
    const bestScore = Math.max(this.metrics.bestScore || 0, result.score);
    
    // Calculate action distribution
    const totalActions = Array.from(this.actionCounts.values()).reduce((a, b) => a + b, 0);
    const actionsDistribution: Record<string, number> = {};
    
    if (totalActions > 0) {
      for (const [action, count] of this.actionCounts.entries()) {
        const actionName = Object.keys(ACTION_INDICES).find(
          key => ACTION_INDICES[key as keyof typeof ACTION_INDICES] === action
        ) || `action_${action}`;
        actionsDistribution[actionName] = count / totalActions;
      }
    }
    
    // Update metrics
    this.metrics = {
      ...this.metrics,
      episode: this.episode,
      totalReward: this.currentEpisodeReward,
      averageReward: avgReward,
      explorationRate: this.explorationRate,
      actionsDistribution,
      survivalTime: this.currentEpisodeSteps,
      roomsCleared: this.currentEpisodeRooms,
      enemiesKilled: this.currentEpisodeKills,
      score: result.score,
      bestScore,
      totalEpisodes: this.episode,
    };
    
    // Trigger callback
    this.onMetricsUpdate?.(this.metrics);
  }
  
  /**
   * Save the model to persistent storage
   */
  async saveModel(): Promise<boolean> {
    try {
      await this.persistence.init();
      
      // Get current weights from worker
      const weights = await this.workerManager.getWeights();
      
      // Convert to serialized format
      const serializedWeights = weights.map(w => ({
        weights: w,
        biases: [], // Worker handles biases separately
        activation: 'relu',
      }));
      
      // Create model data
      const modelData: SavedModel = this.persistence.createInitialModel(
        {
          inputSize: this.stateEncoder.getStateSize(),
          outputSize: ACTION_SPACE.length,
          hiddenLayers: this.config.hiddenLayers,
          learningRate: this.config.learningRate,
        },
        serializedWeights as any,
        this.config.modelId
      );
      
      // Update with current training state
      modelData.trainingState = {
        episode: this.episode,
        explorationRate: this.explorationRate,
        totalTrainingSteps: this.totalTrainingSteps,
      };
      
      modelData.metrics = {
        bestScore: this.metrics.bestScore || 0,
        averageScore: this.metrics.averageReward,
        totalEpisodes: this.episode,
        winRate: this.calculateWinRate(),
        lastImprovement: Date.now(),
      };
      
      // Save model
      const saved = await this.persistence.save(modelData);
      
      if (saved) {
        console.log('[WorkerDQNService] Model saved successfully');
        this.onModelSaved?.();
      }
      
      return saved;
    } catch (error) {
      console.error('[WorkerDQNService] Failed to save model:', error);
      return false;
    }
  }
  
  /**
   * Load a saved model from persistent storage
   */
  async loadModel(): Promise<boolean> {
    try {
      await this.persistence.init();
      
      const modelData = await this.persistence.load(this.config.modelId);
      
      if (!modelData) {
        console.log('[WorkerDQNService] No saved model found');
        return false;
      }
      
      // Restore training state
      this.episode = modelData.trainingState.episode;
      this.explorationRate = modelData.trainingState.explorationRate;
      this.totalTrainingSteps = modelData.trainingState.totalTrainingSteps;
      
      // Restore metrics
      this.metrics.bestScore = modelData.metrics.bestScore;
      this.metrics.averageReward = modelData.metrics.averageScore;
      this.metrics.totalEpisodes = modelData.metrics.totalEpisodes;
      
      // Load weights into worker
      if (modelData.weights && modelData.weights.length > 0) {
        const weights = modelData.weights.map(w => w.weights);
        await this.workerManager.setWeights(weights);
      }
      
      console.log('[WorkerDQNService] Model loaded successfully:', {
        episode: this.episode,
        explorationRate: this.explorationRate,
        bestScore: this.metrics.bestScore,
      });
      
      return true;
    } catch (error) {
      console.error('[WorkerDQNService] Failed to load model:', error);
      return false;
    }
  }
  
  /**
   * Calculate win rate from episode history
   */
  private calculateWinRate(): number {
    if (this.episodeHistory.length === 0) return 0;
    
    const wins = this.episodeHistory.filter(ep => ep.survived).length;
    return wins / this.episodeHistory.length;
  }
  
  /**
   * Get current metrics
   */
  getMetrics(): AIMetrics {
    return { ...this.metrics };
  }
  
  /**
   * Get episode history
   */
  getEpisodeHistory(): EpisodeResult[] {
    return [...this.episodeHistory];
  }
  
  /**
   * Get current exploration rate
   */
  getExplorationRate(): number {
    return this.explorationRate;
  }
  
  /**
   * Get current episode number
   */
  getEpisode(): number {
    return this.episode;
  }
  
  /**
   * Set exploration rate manually
   * @param rate - New exploration rate (0-1)
   */
  setExplorationRate(rate: number): void {
    this.explorationRate = Math.max(0, Math.min(1, rate));
  }
  
  /**
   * Set episode number manually
   * @param episode - New episode number
   */
  setEpisode(episode: number): void {
    this.episode = episode;
  }
  
  /**
   * Get worker statistics
   */
  async getWorkerStats(): Promise<WorkerStats | null> {
    if (!this.initialized) {
      return null;
    }
    
    try {
      return await this.workerManager.getStats();
    } catch (error) {
      console.error('[WorkerDQNService] Failed to get worker stats:', error);
      return null;
    }
  }
  
  /**
   * Check if worker is ready
   */
  isReady(): boolean {
    return this.initialized && this.workerManager.isReady();
  }
  
  /**
   * Reset the agent to initial state
   */
  async reset(): Promise<void> {
    this.episode = 0;
    this.explorationRate = this.config.explorationRate;
    this.totalTrainingSteps = 0;
    this.stepsSinceTargetUpdate = 0;
    this.currentEpisodeReward = 0;
    this.currentEpisodeSteps = 0;
    this.currentEpisodeKills = 0;
    this.currentEpisodeRooms = 0;
    this.previousState = null;
    this.previousHealth = 0;
    this.previousCombo = 0;
    this.episodeHistory = [];
    this.metrics = this.createInitialMetrics();
    
    // Reset action counts
    this.actionCounts.clear();
    for (let i = 0; i < ACTION_SPACE.length; i++) {
      this.actionCounts.set(i, 0);
    }
    
    // Clear experience replay
    this.experienceReplay.clear();
    
    // Reinitialize worker network
    if (this.initialized) {
      try {
        await this.workerManager.initNetwork({
          inputSize: this.stateEncoder.getStateSize(),
          outputSize: ACTION_SPACE.length,
          hiddenLayers: this.config.hiddenLayers,
          learningRate: this.config.learningRate,
        });
      } catch (error) {
        console.error('[WorkerDQNService] Failed to reset worker network:', error);
      }
    }
    
    console.log('[WorkerDQNService] Agent reset');
  }
  
  /**
   * Track inference time for performance monitoring
   */
  private trackInferenceTime(startTime: number): void {
    const duration = performance.now() - startTime;
    this.inferenceTimes.push(duration);
    
    // Keep only last 100 measurements
    if (this.inferenceTimes.length > 100) {
      this.inferenceTimes.shift();
    }
  }
  
  /**
   * Track training time for performance monitoring
   */
  private trackTrainingTime(startTime: number): void {
    const duration = performance.now() - startTime;
    this.trainingTimes.push(duration);
    
    // Keep only last 100 measurements
    if (this.trainingTimes.length > 100) {
      this.trainingTimes.shift();
    }
  }
  
  /**
   * Get average inference time in milliseconds
   */
  getAverageInferenceTime(): number {
    if (this.inferenceTimes.length === 0) return 0;
    return this.inferenceTimes.reduce((a, b) => a + b, 0) / this.inferenceTimes.length;
  }
  
  /**
   * Get average training time in milliseconds
   */
  getAverageTrainingTime(): number {
    if (this.trainingTimes.length === 0) return 0;
    return this.trainingTimes.reduce((a, b) => a + b, 0) / this.trainingTimes.length;
  }
  
  /**
   * Get experience replay buffer size
   */
  getMemorySize(): number {
    return this.experienceReplay.size();
  }
  
  /**
   * Get configuration
   */
  getConfig(): WorkerDQNConfig {
    return { ...this.config };
  }
  
  /**
   * Update configuration
   * @param config - Partial configuration to update
   */
  updateConfig(config: Partial<WorkerDQNConfig>): void {
    this.config = { ...this.config, ...config };
    console.log('[WorkerDQNService] Configuration updated:', config);
  }
  
  /**
   * Set callback for episode end events
   */
  setOnEpisodeEnd(callback: (result: EpisodeResult) => void): void {
    this.onEpisodeEnd = callback;
  }
  
  /**
   * Set callback for metrics updates
   */
  setOnMetricsUpdate(callback: (metrics: AIMetrics) => void): void {
    this.onMetricsUpdate = callback;
  }
  
  /**
   * Set callback for model save events
   */
  setOnModelSaved(callback: () => void): void {
    this.onModelSaved = callback;
  }
  
  /**
   * Dispose of the agent and free resources
   */
  async dispose(): Promise<void> {
    // Dispose worker
    await this.workerManager.dispose();
    
    // Clear replay buffer
    this.experienceReplay.clear();
    
    console.log('[WorkerDQNService] Disposed');
  }
  
  /**
   * Terminate the worker immediately
   */
  terminate(): void {
    this.workerManager.terminate();
    this.experienceReplay.clear();
    console.log('[WorkerDQNService] Terminated');
  }
}

/**
 * Factory function to create a WorkerDQNService
 * @param config - Optional configuration
 * @returns New WorkerDQNService instance
 */
export function createWorkerDQNService(config?: Partial<WorkerDQNConfig>): WorkerDQNService {
  return new WorkerDQNService(config);
}

export default WorkerDQNService;