/**
 * @module RLAgent
 * @description Reinforcement Learning agent with Q-learning implementation.
 * 
 * This module implements a tabular Q-learning agent for controlling the player character.
 * The agent learns from experience to improve dungeon exploration and combat performance.
 * 
 * **Security Features**:
 * - Input validation for all actions (bounds checking)
 * - Safe deserialization with schema validation
 * - No prototype pollution vulnerabilities
 * 
 * @example
 * const agent = new RLAgent(config);
 * const state = agent.getState(gameManager);
 * const action = agent.getAction(state);
 * agent.learn(experience);
 */

import { AIAction, AI_CONFIG } from '../config/game.config';
import type { Player, Enemy, Item, Dungeon, Room } from '../types/entities';

/**
 * @interface QTableEntry
 * @description Entry in the Q-table mapping actions to values.
 */
interface QTableEntry {
  [action: number]: number;
}

/**
 * @interface Experience
 * @description Single experience tuple for learning.
 */
interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

/**
 * @interface RLAgentConfig
 * @description Configuration for the RL agent.
 */
interface RLAgentConfig {
  learningRate: number;
  discountFactor: number;
  epsilon: number;
  epsilonDecay: number;
  minEpsilon: number;
  observationSize: number;
  actionSize: number;
}

/**
 * @interface AgentStats
 * @description Training statistics.
 */
export interface AgentStats {
  episode: number;
  totalReward: number;
  averageReward: number;
  epsilon: number;
  stepsThisEpisode: number;
  qTableSize: number;
}

/**
 * @interface SavedModel
 * @description Serialized model data for persistence.
 */
export interface SavedModel {
  version: string;
  qTable: Record<string, Record<number, number>>;
  stats: AgentStats;
  config: RLAgentConfig;
  timestamp: number;
}

/**
 * @class RLAgent
 * @description Q-learning agent for dungeon crawler AI.
 */
export class RLAgent {
  private qTable: Map<string, QTableEntry>;
  private config: RLAgentConfig;
  private stats: AgentStats;
  private episodeSteps: number;
  private episodeReward: number;

  /**
   * @constructor
   * @param {Partial<RLAgentConfig>} config - Optional configuration overrides
   */
  constructor(config?: Partial<RLAgentConfig>) {
    this.config = {
      learningRate: config?.learningRate ?? AI_CONFIG.LEARNING_RATE,
      discountFactor: config?.discountFactor ?? AI_CONFIG.DISCOUNT_FACTOR,
      epsilon: config?.epsilon ?? AI_CONFIG.EXPLORATION_RATE,
      epsilonDecay: config?.epsilonDecay ?? AI_CONFIG.EXPLORATION_DECAY,
      minEpsilon: config?.minEpsilon ?? AI_CONFIG.MIN_EXPLORATION_RATE,
      observationSize: 10,
      actionSize: Object.keys(AIAction).length / 2, // Enum has both key->value and value->key
    };

    this.qTable = new Map();
    this.stats = {
      episode: 0,
      totalReward: 0,
      averageReward: 0,
      epsilon: this.config.epsilon,
      stepsThisEpisode: 0,
      qTableSize: 0,
    };
    this.episodeSteps = 0;
    this.episodeReward = 0;
  }

  /**
   * @method getState
   * @description Extract normalized observation vector from game state.
   * 
   * @param {object} gameState - Current game state
   * @returns {number[]} Normalized observation vector
   */
  getState(gameState: {
    player: Player;
    enemies: Enemy[];
    items: Item[];
    dungeon: Dungeon;
    currentRoom: Room | null;
  }): number[] {
    const { player, enemies, items, dungeon } = gameState;

    // Normalize player health (0-1)
    const playerHealth = player.health / player.maxHealth;

    // Normalize player position (0-1)
    const playerX = player.x / (dungeon.width * dungeon.tileSize);
    const playerY = player.y / (dungeon.height * dungeon.tileSize);

    // Find nearest enemy
    let nearestEnemyDist = 1.0;
    let nearestEnemyHealth = 0;
    if (enemies.length > 0) {
      let minDist = Infinity;
      for (const enemy of enemies) {
        const dist = Math.sqrt(
          Math.pow(player.x - enemy.x, 2) + Math.pow(player.y - enemy.y, 2)
        );
        if (dist < minDist) {
          minDist = dist;
          nearestEnemyHealth = enemy.health / enemy.maxHealth;
        }
      }
      nearestEnemyDist = Math.min(minDist / 500, 1.0); // Normalize to max 500px
    }

    // Find nearest item
    let nearestItemDist = 1.0;
    if (items.length > 0) {
      let minDist = Infinity;
      for (const item of items) {
        if (item.collected || item.x === undefined || item.y === undefined) continue;
        const dist = Math.sqrt(
          Math.pow(player.x - item.x, 2) + Math.pow(player.y - item.y, 2)
        );
        if (dist < minDist) {
          minDist = dist;
        }
      }
      nearestItemDist = Math.min(minDist / 500, 1.0);
    }

    // Current floor level (normalized)
    const currentFloor = Math.min(dungeon.level / 10, 1.0);

    // Shuriken count (normalized)
    const shurikens = Math.min(player.shurikenCount / 20, 1.0);

    // Enemies alive (normalized to max 50)
    const enemiesAlive = Math.min(enemies.filter(e => e.isAlive).length / 50, 1.0);

    // Check if stairs are in view (simplified)
    const hasStairsInView = 0; // Would need visibility check

    return [
      playerHealth,
      playerX,
      playerY,
      nearestEnemyDist,
      nearestEnemyHealth,
      nearestItemDist,
      currentFloor,
      shurikens,
      enemiesAlive,
      hasStairsInView,
    ];
  }

  /**
   * @method getAction
   * @description Select action using epsilon-greedy policy.
   * 
   * @param {number[]} state - Current observation vector
   * @param {boolean} training - Whether in training mode (enables exploration)
   * @returns {number} Selected action index
   */
  getAction(state: number[], training: boolean = true): number {
    // Validate state
    if (!this.isValidState(state)) {
      console.warn('Invalid state provided, using default action');
      return AIAction.WAIT;
    }

    // Epsilon-greedy exploration (only during training)
    if (training && Math.random() < this.config.epsilon) {
      return this.getRandomAction();
    }

    // Get Q-values for this state
    const stateKey = this.stateToKey(state);
    const qValues = this.qTable.get(stateKey);

    if (!qValues) {
      return this.getRandomAction();
    }

    // Find action with highest Q-value
    let bestAction = AIAction.WAIT;
    let bestValue = -Infinity;

    for (const [actionStr, value] of Object.entries(qValues)) {
      const action = parseInt(actionStr, 10);
      // Validate action is within bounds
      if (this.isValidAction(action) && value > bestValue) {
        bestValue = value;
        bestAction = action;
      }
    }

    return bestAction;
  }

  /**
   * @method learn
   * @description Update Q-values from a single experience.
   * 
   * @param {Experience} experience - The experience tuple
   */
  learn(experience: Experience): void {
    const { state, action, reward, nextState, done } = experience;

    // Validate inputs
    if (!this.isValidState(state) || !this.isValidAction(action) || !this.isValidState(nextState)) {
      console.warn('Invalid experience data, skipping learning');
      return;
    }

    const stateKey = this.stateToKey(state);
    const nextStateKey = this.stateToKey(nextState);

    // Initialize Q-values if not exists
    if (!this.qTable.has(stateKey)) {
      this.qTable.set(stateKey, {});
    }

    const qValues = this.qTable.get(stateKey)!;
    const currentQ = qValues[action] ?? 0;

    // Calculate target Q-value
    let maxNextQ = 0;
    if (!done) {
      const nextQValues = this.qTable.get(nextStateKey);
      if (nextQValues) {
        for (const value of Object.values(nextQValues)) {
          if (value > maxNextQ) {
            maxNextQ = value;
          }
        }
      }
    }

    const targetQ = reward + this.config.discountFactor * maxNextQ;

    // Update Q-value
    qValues[action] = currentQ + this.config.learningRate * (targetQ - currentQ);

    // Update stats
    this.episodeReward += reward;
    this.episodeSteps++;
  }

  /**
   * @method learnBatch
   * @description Update Q-values from a batch of experiences.
   * 
   * @param {Experience[]} experiences - Array of experience tuples
   */
  learnBatch(experiences: Experience[]): void {
    for (const experience of experiences) {
      this.learn(experience);
    }
  }

  /**
   * @method startEpisode
   * @description Reset episode counters.
   */
  startEpisode(): void {
    this.episodeSteps = 0;
    this.episodeReward = 0;
  }

  /**
   * @method endEpisode
   * @description Complete an episode and update statistics.
   */
  endEpisode(): void {
    this.stats.episode++;
    this.stats.totalReward += this.episodeReward;
    this.stats.averageReward = this.stats.totalReward / this.stats.episode;
    this.stats.stepsThisEpisode = this.episodeSteps;
    this.stats.qTableSize = this.qTable.size;
    this.stats.epsilon = this.config.epsilon;

    // Decay epsilon
    this.config.epsilon = Math.max(
      this.config.minEpsilon,
      this.config.epsilon * this.config.epsilonDecay
    );
  }

  /**
   * @method getStats
   * @description Get current training statistics.
   * 
   * @returns {AgentStats} Current stats
   */
  getStats(): AgentStats {
    return { ...this.stats };
  }

  /**
   * @method saveModel
   * @description Save model to localStorage with validation.
   * 
   * @param {string} key - Storage key
   * @returns {boolean} Success status
   */
  saveModel(key: string): boolean {
    try {
      const model: SavedModel = {
        version: '1.0.0',
        qTable: this.serializeQTable(),
        stats: { ...this.stats },
        config: { ...this.config },
        timestamp: Date.now(),
      };

      // Validate model before saving
      if (!this.validateSavedModel(model)) {
        console.error('Model validation failed, not saving');
        return false;
      }

      const serialized = JSON.stringify(model);
      localStorage.setItem(key, serialized);
      return true;
    } catch (error) {
      console.error('Failed to save model:', error);
      return false;
    }
  }

  /**
   * @method loadModel
   * @description Load model from localStorage with validation.
   * 
   * @param {string} key - Storage key
   * @returns {boolean} Success status
   */
  loadModel(key: string): boolean {
    try {
      const serialized = localStorage.getItem(key);
      if (!serialized) {
        return false;
      }

      // Safe parsing with validation
      const model = this.safeDeserialize(serialized);
      if (!model) {
        console.error('Failed to deserialize model');
        return false;
      }

      // Validate model structure
      if (!this.validateSavedModel(model)) {
        console.error('Loaded model failed validation');
        return false;
      }

      // Restore state
      this.qTable = this.deserializeQTable(model.qTable);
      this.stats = { ...model.stats };
      this.config = { ...this.config, ...model.config };

      return true;
    } catch (error) {
      console.error('Failed to load model:', error);
      return false;
    }
  }

  /**
   * @method resetStats
   * @description Reset training statistics.
   */
  resetStats(): void {
    this.stats = {
      episode: 0,
      totalReward: 0,
      averageReward: 0,
      epsilon: this.config.epsilon,
      stepsThisEpisode: 0,
      qTableSize: 0,
    };
  }

  // ==========================================================================
  // PRIVATE METHODS
  // ==========================================================================

  /**
   * @private
   * @method getRandomAction
   * @description Get a random valid action.
   * @returns {number} Random action index
   */
  private getRandomAction(): number {
    const actions = Object.values(AIAction).filter(v => typeof v === 'number') as number[];
    return actions[Math.floor(Math.random() * actions.length)];
  }

  /**
   * @private
   * @method isValidState
   * @description Validate state vector.
   * @param {number[]} state - State to validate
   * @returns {boolean} Whether state is valid
   */
  private isValidState(state: number[]): boolean {
    if (!Array.isArray(state)) return false;
    if (state.length !== this.config.observationSize) return false;
    for (const value of state) {
      if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
        return false;
      }
    }
    return true;
  }

  /**
   * @private
   * @method isValidAction
   * @description Validate action is within bounds.
   * @param {number} action - Action to validate
   * @returns {boolean} Whether action is valid
   */
  private isValidAction(action: number): boolean {
    return typeof action === 'number' && 
           Number.isInteger(action) && 
           action >= 0 && 
           action < this.config.actionSize;
  }

  /**
   * @private
   * @method stateToKey
   * @description Convert state array to string key for Q-table.
   * @param {number[]} state - State vector
   * @returns {string} String key
   */
  private stateToKey(state: number[]): string {
    // Discretize state to reduce Q-table size
    return state.map(v => Math.round(v * 10)).join(',');
  }

  /**
   * @private
   * @method serializeQTable
   * @description Convert Q-table to serializable object.
   * @returns {Record<string, Record<number, number>>} Serialized Q-table
   */
  private serializeQTable(): Record<string, Record<number, number>> {
    const result: Record<string, Record<number, number>> = {};
    for (const [key, value] of this.qTable.entries()) {
      result[key] = { ...value };
    }
    return result;
  }

  /**
   * @private
   * @method deserializeQTable
   * @description Restore Q-table from serialized object.
   * @param {Record<string, Record<number, number>>} data - Serialized Q-table
   * @returns {Map<string, QTableEntry>} Restored Q-table
   */
  private deserializeQTable(data: Record<string, Record<number, number>>): Map<string, QTableEntry> {
    const map = new Map<string, QTableEntry>();
    for (const [key, value] of Object.entries(data)) {
      // Validate key format (comma-separated numbers)
      if (!/^[0-9,]+$/.test(key)) {
        console.warn(`Skipping invalid Q-table key: ${key}`);
        continue;
      }
      map.set(key, value);
    }
    return map;
  }

  /**
   * @private
   * @method safeDeserialize
   * @description Safely deserialize JSON with validation.
   * @param {string} serialized - JSON string
   * @returns {SavedModel | null} Parsed model or null if invalid
   */
  private safeDeserialize(serialized: string): SavedModel | null {
    try {
      const parsed = JSON.parse(serialized);

      // Validate structure before returning
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }

      // Check required fields exist
      const requiredFields = ['version', 'qTable', 'stats', 'config', 'timestamp'];
      for (const field of requiredFields) {
        if (!(field in parsed)) {
          console.error(`Missing required field: ${field}`);
          return null;
        }
      }

      // Validate types
      if (typeof parsed.version !== 'string') return null;
      if (typeof parsed.qTable !== 'object' || parsed.qTable === null) return null;
      if (typeof parsed.stats !== 'object' || parsed.stats === null) return null;
      if (typeof parsed.config !== 'object' || parsed.config === null) return null;
      if (typeof parsed.timestamp !== 'number') return null;

      // Prevent prototype pollution by not copying __proto__ or constructor
      const sanitized: SavedModel = {
        version: parsed.version,
        qTable: {},
        stats: {
          episode: parsed.stats.episode ?? 0,
          totalReward: parsed.stats.totalReward ?? 0,
          averageReward: parsed.stats.averageReward ?? 0,
          epsilon: parsed.stats.epsilon ?? 1.0,
          stepsThisEpisode: parsed.stats.stepsThisEpisode ?? 0,
          qTableSize: parsed.stats.qTableSize ?? 0,
        },
        config: {
          learningRate: parsed.config.learningRate ?? 0.1,
          discountFactor: parsed.config.discountFactor ?? 0.95,
          epsilon: parsed.config.epsilon ?? 1.0,
          epsilonDecay: parsed.config.epsilonDecay ?? 0.995,
          minEpsilon: parsed.config.minEpsilon ?? 0.01,
          observationSize: parsed.config.observationSize ?? 10,
          actionSize: parsed.config.actionSize ?? 8,
        },
        timestamp: parsed.timestamp,
      };

      // Sanitize Q-table keys and values
      for (const [key, value] of Object.entries(parsed.qTable)) {
        // Skip dangerous keys
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          continue;
        }
        // Validate key format
        if (!/^[0-9,]+$/.test(key)) {
          continue;
        }
        // Validate value is a plain object
        if (typeof value !== 'object' || value === null) {
          continue;
        }
        sanitized.qTable[key] = value as Record<number, number>;
      }

      return sanitized;
    } catch {
      return null;
    }
  }

  /**
   * @private
   * @method validateSavedModel
   * @description Validate saved model structure.
   * @param {SavedModel} model - Model to validate
   * @returns {boolean} Whether model is valid
   */
  private validateSavedModel(model: SavedModel): boolean {
    // Version check
    if (typeof model.version !== 'string' || !model.version.match(/^\d+\.\d+\.\d+$/)) {
      return false;
    }

    // Stats validation
    if (typeof model.stats?.episode !== 'number' || model.stats.episode < 0) {
      return false;
    }

    // Config validation
    if (typeof model.config?.learningRate !== 'number' || 
        model.config.learningRate < 0 || 
        model.config.learningRate > 1) {
      return false;
    }

    // Timestamp validation
    if (typeof model.timestamp !== 'number' || model.timestamp <= 0) {
      return false;
    }

    return true;
  }
}
