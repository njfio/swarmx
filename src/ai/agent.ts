/**
 * Ninja Dungeon RL - DQN Agent Implementation
 * 
 * Deep Q-Network (DQN) agent with experience replay and target network.
 * Implements the core reinforcement learning algorithm for the game AI.
 */

import * as tf from '@tensorflow/tfjs';
import { DQNNetwork } from './network';
import { ReplayBuffer } from './memory';
import {
  Experience,
  ObservationVector,
  AgentMetrics,
  DQNHyperparameters,
  DEFAULT_HYPERPARAMETERS,
  AIAction,
  actionToInput,
  ActionMapping
} from '@types/ai';
import { GameSession } from '@types/index';

/**
 * DQN Agent
 * 
 * Implements Deep Q-Network with:
 * - Experience replay buffer
 * - Target network for stable training
 * - Epsilon-greedy exploration
 * - Double DQN option
 */
export class DQNAgent {
  private network: DQNNetwork;
  private targetNetwork: DQNNetwork;
  private replayBuffer: ReplayBuffer;
  private hyperparams: DQNHyperparameters;

  // Training state
  private epsilon: number;
  private totalSteps: number = 0;
  private totalEpisodes: number = 0;
  private episodeReward: number = 0;
  private rewardHistory: number[] = [];
  private lossHistory: number[] = [];
  private isTraining: boolean = false;

  // Observation tracking
  private lastObservation: ObservationVector | null = null;
  private lastAction: number = 0;
  private stuckCounter: number = 0;
  private lastPosition: { x: number; y: number } = { x: 0, y: 0 };

  /**
   * Create a new DQN agent
   * @param hyperparams Optional hyperparameter configuration
   */
  constructor(hyperparams: Partial<DQNHyperparameters> = {}) {
    this.hyperparams = { ...DEFAULT_HYPERPARAMETERS, ...hyperparams };
    this.epsilon = this.hyperparams.epsilon;

    // Initialize networks
    this.network = new DQNNetwork();
    this.targetNetwork = new DQNNetwork();

    // Initialize replay buffer
    this.replayBuffer = new ReplayBuffer(this.hyperparams.memorySize);

    console.log('[DQN Agent] Created with config:', {
      epsilon: this.epsilon,
      gamma: this.hyperparams.gamma,
      learningRate: this.hyperparams.learningRate,
      memorySize: this.hyperparams.memorySize
    });
  }

  /**
   * Initialize the agent (must be called before use)
   */
  async initialize(): Promise<void> {
    await this.network.initialize();
    await this.targetNetwork.initialize();
    console.log('[DQN Agent] Initialized');
  }

  /**
   * Convert game state to observation vector
   * @param session Current game session state
   * @returns Normalized observation vector
   */
  observe(session: GameSession): ObservationVector {
    const obsSize = 64;
    const observation = new Float32Array(obsSize);

    // Player position (normalized)
    observation[0] = session.player.x / 1600; // Normalize by world width
    observation[1] = session.player.y / 1200; // Normalize by world height

    // Player health (normalized 0-1)
    observation[2] = session.player.health / session.player.maxHealth;

    // Player velocity (normalized)
    observation[3] = session.player.velocityX / 300;
    observation[4] = session.player.velocityY / 600;

    // Player state encoding
    const stateMap: Record<string, number> = {
      'IDLE': 0.1,
      'RUN': 0.2,
      'JUMP': 0.3,
      'FALL': 0.4,
      'ATTACK': 0.5,
      'WALL_JUMP': 0.6,
      'WALL_SLIDE': 0.7,
      'DEAD': 0.8
    };
    observation[5] = stateMap[session.player.state] || 0;

    // Player facing direction
    observation[6] = session.player.facing;

    // Combo count (normalized)
    observation[7] = session.player.comboCount / 3;

    // Enemy information (up to 5 enemies, 4 values each)
    const enemies = Array.from(session.enemies.values()).slice(0, 5);
    for (let i = 0; i < 5; i++) {
      const baseIdx = 8 + i * 4;
      if (i < enemies.length) {
        const enemy = enemies[i]!;
        // Relative position (normalized)
        observation[baseIdx] = (enemy.x - session.player.x) / 400;
        observation[baseIdx + 1] = (enemy.y - session.player.y) / 400;
        // Health (normalized)
        observation[baseIdx + 2] = enemy.health / enemy.maxHealth;
        // State encoding
        const enemyStateMap: Record<string, number> = {
          'IDLE': 0.1,
          'PATROL': 0.2,
          'CHASE': 0.3,
          'ATTACK': 0.4,
          'HURT': 0.5,
          'DEAD': 0.6
        };
        observation[baseIdx + 3] = enemyStateMap[enemy.state] || 0;
      } else {
        observation[baseIdx] = 0;
        observation[baseIdx + 1] = 0;
        observation[baseIdx + 2] = 0;
        observation[baseIdx + 3] = 0;
      }
    }

    // Item information (up to 3 items, 3 values each)
    const items = Array.from(session.items.values()).slice(0, 3);
    for (let i = 0; i < 3; i++) {
      const baseIdx = 28 + i * 3;
      if (i < items.length) {
        const item = items[i]!;
        observation[baseIdx] = (item.x - session.player.x) / 400;
        observation[baseIdx + 1] = (item.y - session.player.y) / 400;
        observation[baseIdx + 2] = item.active ? 1 : 0;
      } else {
        observation[baseIdx] = 0;
        observation[baseIdx + 1] = 0;
        observation[baseIdx + 2] = 0;
      }
    }

    // Exit direction and distance (normalized)
    if (session.dungeon?.exitPosition) {
      const exitDx = session.dungeon.exitPosition.x - session.player.tileX;
      const exitDy = session.dungeon.exitPosition.y - session.player.tileY;
      const exitDist = Math.sqrt(exitDx * exitDx + exitDy * exitDy);
      observation[37] = exitDx / session.dungeon.width;
      observation[38] = exitDy / session.dungeon.height;
      observation[39] = exitDist / 100;
    }

    // Level and difficulty
    observation[40] = session.currentLevel / 10;
    observation[41] = session.difficulty === 'EASY' ? 0 : session.difficulty === 'NORMAL' ? 0.5 : 1;

    // Inventory summary
    observation[42] = session.player.keys;
    const healthPotions = session.player.inventory.find(i => i.type === 'HEALTH_POTION');
    observation[43] = healthPotions ? healthPotions.quantity / 5 : 0;

    // Remaining slots for future features
    for (let i = 44; i < obsSize; i++) {
      observation[i] = 0;
    }

    return observation;
  }

  /**
   * Select an action based on current observation
   * Uses epsilon-greedy policy during training
   * @param observation Current observation vector
   * @returns Selected action index
   */
  act(observation: ObservationVector): number {
    let action: number;

    // Epsilon-greedy exploration
    if (this.isTraining && Math.random() < this.epsilon) {
      // Random action
      action = Math.floor(Math.random() * 7);
    } else {
      // Greedy action from network
      action = this.greedyAction(observation);
    }

    this.lastObservation = observation;
    this.lastAction = action;

    return action;
  }

  /**
   * Get the best action according to the network
   * @param observation Current observation
   * @returns Best action index
   */
  private greedyAction(observation: ObservationVector): number {
    return tf.tidy(() => {
      const stateTensor = tf.tensor2d([Array.from(observation)]);
      const qValues = this.network.predict(stateTensor);
      const actionTensor = qValues.argMax(1);
      return actionTensor.dataSync()[0]!;
    });
  }

  /**
   * Convert action index to input state
   * @param action Action index
   * @returns Input state mapping
   */
  actionToInput(action: number): ActionMapping {
    return actionToInput(action as AIAction);
  }

  /**
   * Store an experience in the replay buffer
   * @param experience The experience tuple
   */
  remember(experience: Experience): void {
    this.replayBuffer.add(experience);
  }

  /**
   * Store a complete transition
   */
  storeTransition(
    state: ObservationVector,
    action: number,
    reward: number,
    nextState: ObservationVector,
    done: boolean
  ): void {
    this.remember({
      state,
      action,
      reward,
      nextState,
      done
    });

    this.episodeReward += reward;
    this.totalSteps++;

    // Check if stuck (same position for too long)
    this.checkStuck(nextState);
  }

  /**
   * Check if agent is stuck in place
   */
  private checkStuck(observation: ObservationVector): void {
    const currentX = observation[0]!;
    const currentY = observation[1]!;

    const dx = Math.abs(currentX - this.lastPosition.x);
    const dy = Math.abs(currentY - this.lastPosition.y);

    if (dx < 0.01 && dy < 0.01) {
      this.stuckCounter++;
    } else {
      this.stuckCounter = 0;
    }

    this.lastPosition = { x: currentX, y: currentY };
  }

  /**
   * Check if agent is stuck
   */
  isStuck(): boolean {
    return this.stuckCounter > 500; // 500 frames of no movement
  }

  /**
   * Perform a training step using experience replay
   * @returns Training loss value
   */
  async replay(): Promise<number> {
    if (!this.replayBuffer.canSample(this.hyperparams.batchSize)) {
      return 0;
    }

    const batch = this.replayBuffer.sample(this.hyperparams.batchSize);

    return tf.tidy(() => {
      // Prepare batch tensors
      const states = tf.tensor2d(
        batch.map(e => Array.from(e.state))
      );
      const nextStates = tf.tensor2d(
        batch.map(e => Array.from(e.nextState))
      );
      const actions = tf.tensor1d(
        batch.map(e => e.action),
        'int32'
      );
      const rewards = tf.tensor1d(
        batch.map(e => e.reward)
      );
      const dones = tf.tensor1d(
        batch.map(e => e.done ? 1 : 0)
      );

      // Current Q-values
      const currentQValues = this.network.predict(states);

      // Next Q-values from target network
      let nextQValues: tf.Tensor1D;

      if (this.hyperparams.doubleDQN) {
        // Double DQN: Use online network to select action,
        // target network to evaluate
        const nextActions = this.network.predict(nextStates).argMax(1);
        const targetQValues = this.targetNetwork.predict(nextStates);
        nextQValues = tf.tidy(() => {
          const indices = tf.stack([
            tf.range(0, batch.length),
            nextActions
          ], 1);
          return tf.gatherND(targetQValues, indices);
        });
      } else {
        // Standard DQN: Use target network for both
        nextQValues = this.targetNetwork.predict(nextStates).max(1) as tf.Tensor1D;
      }

      // Compute target Q-values: r + gamma * max(Q(s', a')) * (1 - done)
      const targetQValues = rewards.add(
        nextQValues.mul(this.hyperparams.gamma).mul(dones.neg().add(1))
      );

      // Create target tensor for training
      const targets = currentQValues.clone();
      const actionIndices = actions.arraySync() as number[];
      const targetValues = targetQValues.arraySync() as number[];

      // Update only the Q-values for taken actions
      const targetData = targets.arraySync() as number[][];
      for (let i = 0; i < batch.length; i++) {
        targetData[i]![actionIndices[i]!] = targetValues[i]!;
      }
      const updatedTargets = tf.tensor2d(targetData);

      // Train network
      const loss = this.network.train(states, updatedTargets);

      // Update target network periodically
      if (this.totalSteps % this.hyperparams.targetUpdateFreq === 0) {
        this.targetNetwork.updateTargetNetwork();
      }

      return loss;
    });
  }

  /**
   * Start a new episode
   */
  startEpisode(): void {
    this.episodeReward = 0;
    this.stuckCounter = 0;
    this.lastPosition = { x: 0, y: 0 };
  }

  /**
   * End the current episode and update epsilon
   */
  endEpisode(): void {
    this.totalEpisodes++;
    this.rewardHistory.push(this.episodeReward);

    // Decay epsilon
    this.epsilon = Math.max(
      this.hyperparams.epsilonMin,
      this.epsilon * this.hyperparams.epsilonDecay
    );

    // Log episode stats
    if (this.totalEpisodes % 10 === 0) {
      const avgReward = this.getAverageReward(100);
      console.log(
        `[DQN Agent] Episode ${this.totalEpisodes}: ` +
        `Reward=${this.episodeReward.toFixed(2)}, ` +
        `Avg(100)=${avgReward.toFixed(2)}, ` +
        `Epsilon=${this.epsilon.toFixed(4)}`
      );
    }
  }

  /**
   * Get average reward over last N episodes
   * @param n Number of episodes
   */
  getAverageReward(n: number = 100): number {
    if (this.rewardHistory.length === 0) return 0;

    const recent = this.rewardHistory.slice(-n);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }

  /**
   * Get best reward achieved
   */
  getBestReward(): number {
    if (this.rewardHistory.length === 0) return 0;
    return Math.max(...this.rewardHistory);
  }

  /**
   * Set training mode
   * @param enabled Whether training mode is active
   */
  setTrainingMode(enabled: boolean): void {
    this.isTraining = enabled;
    console.log(`[DQN Agent] Training mode: ${enabled ? 'ON' : 'OFF'}`);
  }

  /**
   * Get current agent metrics
   */
  getMetrics(): AgentMetrics {
    return {
      totalEpisodes: this.totalEpisodes,
      totalSteps: this.totalSteps,
      currentEpsilon: this.epsilon,
      averageReward: this.getAverageReward(100),
      bestReward: this.getBestReward(),
      trainingLoss: this.lossHistory.length > 0 
        ? this.lossHistory[this.lossHistory.length - 1]! 
        : 0,
      memoryUsage: this.replayBuffer.length,
      episodesPerSecond: 0 // Updated by training loop
    };
  }

  /**
   * Save model to storage
   * @param location Storage location ('local' or filename)
   */
  async save(location: string = 'local'): Promise<void> {
    try {
      const data = {
        version: 1,
        hyperparams: this.hyperparams,
        epsilon: this.epsilon,
        totalSteps: this.totalSteps,
        totalEpisodes: this.totalEpisodes,
        rewardHistory: this.rewardHistory.slice(-1000), // Keep last 1000
        weights: this.network.getWeights().map(w => Array.from(w)),
        targetWeights: this.targetNetwork.getWeights().map(w => Array.from(w)),
        replayBuffer: this.replayBuffer.serialize()
      };

      if (location === 'local') {
        localStorage.setItem('ninja_dungeon_agent', JSON.stringify(data));
      }

      console.log('[DQN Agent] Model saved');
    } catch (error) {
      console.error('[DQN Agent] Save failed:', error);
      throw error;
    }
  }

  /**
   * Load model from storage
   * @param location Storage location
   */
  async load(location: string = 'local'): Promise<void> {
    try {
      let dataStr: string | null;

      if (location === 'local') {
        dataStr = localStorage.getItem('ninja_dungeon_agent');
      } else {
        throw new Error('File loading not implemented');
      }

      if (!dataStr) {
        console.warn('[DQN Agent] No saved model found');
        return;
      }

      const data = JSON.parse(dataStr);

      // Restore hyperparameters
      this.hyperparams = data.hyperparams;
      this.epsilon = data.epsilon;
      this.totalSteps = data.totalSteps;
      this.totalEpisodes = data.totalEpisodes;
      this.rewardHistory = data.rewardHistory;

      // Restore network weights
      const weights = data.weights.map((w: number[]) => new Float32Array(w));
      this.network.setWeights(weights);

      const targetWeights = data.targetWeights.map((w: number[]) => new Float32Array(w));
      this.targetNetwork.setWeights(targetWeights);

      // Restore replay buffer
      if (data.replayBuffer) {
        this.replayBuffer.deserialize(data.replayBuffer);
      }

      console.log(`[DQN Agent] Model loaded (Episode ${this.totalEpisodes})`);
    } catch (error) {
      console.error('[DQN Agent] Load failed:', error);
      throw error;
    }
  }

  /**
   * Reset the agent to initial state
   */
  reset(): void {
    this.epsilon = this.hyperparams.epsilon;
    this.totalSteps = 0;
    this.totalEpisodes = 0;
    this.episodeReward = 0;
    this.rewardHistory = [];
    this.lossHistory = [];
    this.replayBuffer.clear();
    this.stuckCounter = 0;

    console.log('[DQN Agent] Reset to initial state');
  }

  /**
   * Export training data as CSV
   */
  exportTrainingData(): string {
    let csv = 'episode,reward,avg_reward_100,epsilon\n';

    for (let i = 0; i < this.rewardHistory.length; i++) {
      const reward = this.rewardHistory[i]!;
      const avgReward = this.getAverageRewardAt(i, 100);
      const epsilon = this.getEpsilonAt(i);
      csv += `${i + 1},${reward.toFixed(4)},${avgReward.toFixed(4)},${epsilon.toFixed(4)}\n`;
    }

    return csv;
  }

  private getAverageRewardAt(index: number, n: number): number {
    const start = Math.max(0, index - n + 1);
    const slice = this.rewardHistory.slice(start, index + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  }

  private getEpsilonAt(index: number): number {
    return Math.max(
      this.hyperparams.epsilonMin,
      this.hyperparams.epsilon * Math.pow(this.hyperparams.epsilonDecay, index)
    );
  }

  /**
   * Dispose of all resources
   */
  dispose(): void {
    this.network.dispose();
    this.targetNetwork.dispose();
    console.log('[DQN Agent] Disposed');
  }
}

export { DQNHyperparameters, Experience, AgentMetrics } from '@types/ai';
