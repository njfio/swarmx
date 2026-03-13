/**
 * DQN Agent - Deep Q-Network Reinforcement Learning Agent
 * 
 * Implements a Deep Q-Network (DQN) agent that learns to play the game through
 * reinforcement learning. Features include:
 * - Experience replay for stable training
 * - Epsilon-greedy exploration with decay
 * - Target network for stable Q-value estimation
 * - Model persistence for saving/loading trained models
 * - Performance metrics tracking
 * 
 * @module DQNAgent
 */

import { QNetwork, NetworkConfig } from './QNetwork';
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

/**
 * Action space for the AI agent
 * Maps action indices to game actions
 */
export const ACTION_SPACE: AIAction[] = [
  // IDLE
  { moveX: 0, moveY: 0, jump: false, attack: false, special: false },
  // MOVE_LEFT
  { moveX: -1, moveY: 0, jump: false, attack: false, special: false },
  // MOVE_RIGHT
  { moveX: 1, moveY: 0, jump: false, attack: false, special: false },
  // JUMP
  { moveX: 0, moveY: 0, jump: true, attack: false, special: false },
  // JUMP_LEFT
  { moveX: -1, moveY: 0, jump: true, attack: false, special: false },
  // JUMP_RIGHT
  { moveX: 1, moveY: 0, jump: true, attack: false, special: false },
  // ATTACK
  { moveX: 0, moveY: 0, jump: false, attack: true, special: false },
  // ATTACK_LEFT
  { moveX: -1, moveY: 0, jump: false, attack: true, special: false },
  // ATTACK_RIGHT
  { moveX: 1, moveY: 0, jump: false, attack: true, special: false },
  // SPECIAL
  { moveX: 0, moveY: 0, jump: false, attack: false, special: true },
  // SPECIAL_LEFT
  { moveX: -1, moveY: 0, jump: false, attack: false, special: true },
  // SPECIAL_RIGHT
  { moveX: 1, moveY: 0, jump: false, attack: false, special: true },
  // JUMP_ATTACK
  { moveX: 0, moveY: 0, jump: true, attack: true, special: false },
  // JUMP_SPECIAL
  { moveX: 0, moveY: 0, jump: true, attack: false, special: true },
];

/**
 * Training episode result
 */
export interface EpisodeResult {
  episode: number;
  totalReward: number;
  steps: number;
  roomsCleared: number;
  enemiesKilled: number;
  score: number;
  survived: boolean;
}

/**
 * DQN Agent Configuration
 */
export interface DQNAgentConfig {
  // Network architecture
  hiddenLayers: number[];
  learningRate: number;
  
  // Training parameters
  discountFactor: number;
  explorationRate: number;
  explorationDecay: number;
  minExploration: number;
  batchSize: number;
  memorySize: number;
  targetUpdateFrequency: number;
  
  // State representation
  stateConfig: StateConfig;
  
  // Reward configuration
  rewardConfig: {
    enemyKill: number;
    damageTaken: number;
    itemCollect: number;
    roomClear: number;
    reachExit: number;
    death: number;
    survival: number;
    comboHit: number;
    timePenalty: number;
  };
  
  // Persistence
  autoSaveInterval: number;
  modelId: string;
}

/**
 * Default DQN Agent configuration
 */
const DEFAULT_DQN_CONFIG: DQNAgentConfig = {
  hiddenLayers: [64, 32],
  learningRate: 0.001,
  discountFactor: 0.95,
  explorationRate: 1.0,
  explorationDecay: 0.995,
  minExploration: 0.05,
  batchSize: 64,
  memorySize: 10000,
  targetUpdateFrequency: 100,
  stateConfig: {
    sensorRays: 8,
    sensorRange: 200,
    healthLevels: 5,
  },
  rewardConfig: {
    enemyKill: 100,
    damageTaken: -20,
    itemCollect: 50,
    roomClear: 200,
    reachExit: 500,
    death: -500,
    survival: 0.1,
    comboHit: 25,
    timePenalty: -0.01,
  },
  autoSaveInterval: 10,
  modelId: 'dqn-agent',
};

/**
 * DQN Agent - Main reinforcement learning agent
 */
export class DQNAgent {
  private network: QNetwork;
  private experienceReplay: ExperienceReplay;
  private stateEncoder: StateEncoder;
  private persistence: ModelPersistence;
  
  private config: DQNAgentConfig;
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
  
  /**
   * Create a new DQN Agent
   * @param config - Agent configuration
   */
  constructor(config: Partial<DQNAgentConfig> = {}) {
    this.config = { ...DEFAULT_DQN_CONFIG, ...config };
    this.explorationRate = this.config.explorationRate;
    
    // Initialize components
    this.stateEncoder = new StateEncoder(this.config.stateConfig);
    this.persistence = new ModelPersistence();
    
    // Initialize experience replay
    this.experienceReplay = new ExperienceReplay(this.config.memorySize);
    
    // Initialize Q-network
    const networkConfig: NetworkConfig = {
      inputSize: this.stateEncoder.getStateSize(),
      outputSize: ACTION_SPACE.length,
      hiddenLayers: this.config.hiddenLayers,
      learningRate: this.config.learningRate,
    };
    this.network = new QNetwork(networkConfig);
    
    // Initialize metrics
    this.metrics = this.createInitialMetrics();
    
    // Initialize action counts
    for (let i = 0; i < ACTION_SPACE.length; i++) {
      this.actionCounts.set(i, 0);
    }
    
    console.log('[DQNAgent] Initialized with config:', this.config);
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
  selectAction(gameState: GameState): number {
    const startTime = performance.now();
    
    // Epsilon-greedy exploration
    if (Math.random() < this.explorationRate) {
      // Explore: choose random action
      const action = Math.floor(Math.random() * ACTION_SPACE.length);
      this.trackInferenceTime(startTime);
      return action;
    }
    
    // Exploit: choose best action according to Q-network
    const encodedState = this.stateEncoder.encode(gameState);
    const qValues = this.network.predict(encodedState);
    
    // Find action with highest Q-value
    let bestAction = 0;
    let bestValue = qValues[0];
    
    for (let i = 1; i < qValues.length; i++) {
      if (qValues[i] > bestValue) {
        bestValue = qValues[i];
        bestAction = i;
      }
    }
    
    // Update metrics
    this.metrics.qValueMax = Math.max(this.metrics.qValueMax, bestValue);
    this.metrics.qValueMin = Math.min(this.metrics.qValueMin, bestValue);
    
    this.trackInferenceTime(startTime);
    return bestAction;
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
  remember(
    state: GameState,
    action: number,
    reward: number,
    nextState: GameState,
    done: boolean
  ): void {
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
      this.train();
    }
    
    // Update target network periodically
    if (this.stepsSinceTargetUpdate >= this.config.targetUpdateFrequency) {
      this.updateTargetNetwork();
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
      reward += this.config.rewardConfig.enemyKill;
      this.currentEpisodeKills++;
    }
    
    // Damage taken penalty
    if (events.damageTaken && events.damageTaken > 0) {
      const damageRatio = events.damageTaken / currentState.playerMaxHealth;
      reward += this.config.rewardConfig.damageTaken * damageRatio;
    }
    
    // Item collect reward
    if (events.itemCollected) {
      reward += this.config.rewardConfig.itemCollect;
    }
    
    // Room clear reward
    if (events.levelCompleted) {
      reward += this.config.rewardConfig.roomClear;
      this.currentEpisodeRooms++;
    }
    
    // Combo hit reward
    if (events.comboHit) {
      const comboMultiplier = Math.min(currentState.currentCombo / 5, 2);
      reward += this.config.rewardConfig.comboHit * comboMultiplier;
    }
    
    // Survival reward (small reward per frame)
    reward += this.config.rewardConfig.survival;
    
    // Time penalty (encourages speed)
    reward += this.config.rewardConfig.timePenalty;
    
    // Death penalty
    if (events.playerDied) {
      reward += this.config.rewardConfig.death;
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
    
    // Prepare training data
    const states: number[][] = [];
    const targets: number[][] = [];
    
    for (const experience of batch) {
      const state = experience.state;
      const action = experience.action;
      const reward = experience.reward;
      const nextState = experience.nextState;
      const done = experience.done;
      
      // Get current Q-values
      const currentQValues = this.network.predict(state);
      
      // Calculate target Q-value
      let targetQValue: number;
      
      if (done) {
        // Terminal state: target is just the reward
        targetQValue = reward;
      } else {
        // Non-terminal: use Bellman equation
        const nextQValues = this.network.predictTarget(nextState);
        const maxNextQValue = Math.max(...nextQValues);
        targetQValue = reward + this.config.discountFactor * maxNextQValue;
      }
      
      // Update Q-value for taken action
      const target = [...currentQValues];
      target[action] = targetQValue;
      
      states.push(state);
      targets.push(target);
    }
    
    // Train network
    const loss = await this.network.train(states, targets);
    
    // Update metrics
    this.metrics.loss = loss;
    
    this.trackTrainingTime(startTime);
    return loss;
  }
  
  /**
   * Update target network with current network weights
   */
  private updateTargetNetwork(): void {
    this.network.updateTargetModel();
    console.log('[DQNAgent] Target network updated');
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
    
    console.log(`[DQNAgent] Starting episode ${this.episode + 1}`);
  }
  
  /**
   * End the current episode
   * 
   * @param survived - Whether the player survived
   * @param score - Final score
   */
  endEpisode(survived: boolean, score: number): void {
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
      `[DQNAgent] Episode ${this.episode} ended:`,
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
      this.saveModel();
    }
  }
  
  /**
   * Update metrics after episode
   */
  private updateMetrics(result: EpisodeResult): void {
    // Calculate average reward over last 100 episodes
    const recentEpisodes = this.episodeHistory.slice(-100);
    const avgReward = recentEpisodes.reduce((sum, ep) => sum + ep.totalReward, 0) / recentEpisodes.length;
    
    // Update best score
    const bestScore = Math.max(this.metrics.bestScore || 0, result.score);
    
    // Calculate action distribution
    const totalActions = Array.from(this.actionCounts.values()).reduce((a, b) => a + b, 0);
    const actionsDistribution: Record<string, number> = {};
    
    for (const [action, count] of this.actionCounts.entries()) {
      const actionName = Object.keys(ACTION_INDICES).find(
        key => ACTION_INDICES[key as keyof typeof ACTION_INDICES] === action
      ) || `action_${action}`;
      actionsDistribution[actionName] = count / totalActions;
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
      
      // Get current weights
      const weights = this.network.getWeights();
      
      // Convert TensorFlow tensors to serializable format
      const serializedWeights = weights.map(tensor => {
        const data = tensor.arraySync() as number[][];
        return {
          weights: data,
          biases: [], // Will be filled from network
          activation: 'relu',
        };
      });
      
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
        console.log('[DQNAgent] Model saved successfully');
        this.onModelSaved?.();
      }
      
      return saved;
    } catch (error) {
      console.error('[DQNAgent] Failed to save model:', error);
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
        console.log('[DQNAgent] No saved model found');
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
      
      // TODO: Restore network weights
      // This requires converting the saved weights back to TensorFlow tensors
      // For now, we'll just restore the training state
      
      console.log('[DQNAgent] Model loaded successfully:', {
        episode: this.episode,
        explorationRate: this.explorationRate,
        bestScore: this.metrics.bestScore,
      });
      
      return true;
    } catch (error) {
      console.error('[DQNAgent] Failed to load model:', error);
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
   * Reset the agent to initial state
   */
  reset(): void {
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
    
    console.log('[DQNAgent] Agent reset');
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
  getConfig(): DQNAgentConfig {
    return { ...this.config };
  }
  
  /**
   * Update configuration
   * @param config - Partial configuration to update
   */
  updateConfig(config: Partial<DQNAgentConfig>): void {
    this.config = { ...this.config, ...config };
    console.log('[DQNAgent] Configuration updated:', config);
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
  dispose(): void {
    this.network.dispose();
    this.experienceReplay.clear();
    console.log('[DQNAgent] Agent disposed');
  }
}

/**
 * Factory function to create a DQN Agent
 * @param config - Optional configuration
 * @returns New DQN Agent instance
 */
export function createDQNAgent(config?: Partial<DQNAgentConfig>): DQNAgent {
  return new DQNAgent(config);
}

export default DQNAgent;