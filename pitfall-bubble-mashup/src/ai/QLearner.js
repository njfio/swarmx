import { AI_CONFIG, AI_REWARDS } from '../constants.js';

/**
 * QLearner - Core Q-Learning algorithm implementation
 * Manages the Q-Table and learning process
 */
export class QLearner {
  constructor(config = {}) {
    // Learning parameters
    this.learningRate = config.learningRate || AI_CONFIG.LEARNING_RATE;
    this.discountFactor = config.discountFactor || AI_CONFIG.DISCOUNT_FACTOR;
    this.explorationRate = config.explorationRate || AI_CONFIG.EXPLORATION_RATE;
    this.explorationDecay = config.explorationDecay || AI_CONFIG.EXPLORATION_DECAY;
    this.minExplorationRate = config.minExplorationRate || AI_CONFIG.MIN_EXPLORATION_RATE;
    
    // Q-Table: Map<stateKey, Map<action, qValue>>
    this.qTable = new Map();
    
    // Tracking
    this.lastState = null;
    this.lastAction = null;
    this.episodeCount = 0;
    this.totalReward = 0;
    this.episodeRewards = [];
    
    // Actions available
    this.actions = ['idle', 'move_left', 'move_right', 'jump', 'bubble', 'climb_up', 'climb_down'];
  }

  /**
   * Get Q-Value for a state-action pair
   * @param {string} stateKey - Encoded state
   * @param {string} action - Action to evaluate
   * @returns {number} - Q-Value
   */
  getQValue(stateKey, action) {
    if (!this.qTable.has(stateKey)) {
      return 0;
    }
    const stateActions = this.qTable.get(stateKey);
    return stateActions.get(action) || 0;
  }

  /**
   * Set Q-Value for a state-action pair
   * @param {string} stateKey - Encoded state
   * @param {string} action - Action
   * @param {number} value - Q-Value to set
   */
  setQValue(stateKey, action, value) {
    if (!this.qTable.has(stateKey)) {
      this.qTable.set(stateKey, new Map());
    }
    this.qTable.get(stateKey).set(action, value);
  }

  /**
   * Get the best action for a given state (exploitation)
   * @param {string} stateKey - Encoded state
   * @returns {string} - Best action
   */
  getBestAction(stateKey) {
    let bestAction = this.actions[0];
    let bestValue = this.getQValue(stateKey, bestAction);
    
    for (const action of this.actions) {
      const value = this.getQValue(stateKey, action);
      if (value > bestValue) {
        bestValue = value;
        bestAction = action;
      }
    }
    
    return bestAction;
  }

  /**
   * Choose an action using epsilon-greedy policy
   * @param {string} stateKey - Current state
   * @returns {string} - Chosen action
   */
  chooseAction(stateKey) {
    // Exploration: choose random action
    if (Math.random() < this.explorationRate) {
      return this.actions[Math.floor(Math.random() * this.actions.length)];
    }
    
    // Exploitation: choose best known action
    return this.getBestAction(stateKey);
  }

  /**
   * Update Q-Table based on experience
   * @param {string} stateKey - Current state
   * @param {string} action - Action taken
   * @param {number} reward - Reward received
   * @param {string} nextStateKey - Resulting state
   * @param {boolean} done - Whether episode is complete
   */
  learn(stateKey, action, reward, nextStateKey, done) {
    // Get current Q-Value
    const currentQ = this.getQValue(stateKey, action);
    
    // Calculate target Q-Value
    let targetQ;
    if (done) {
      targetQ = reward;
    } else {
      // Maximum Q-Value for next state
      const maxNextQ = this.getMaxQValue(nextStateKey);
      targetQ = reward + this.discountFactor * maxNextQ;
    }
    
    // Q-Learning update rule
    const newQ = currentQ + this.learningRate * (targetQ - currentQ);
    this.setQValue(stateKey, action, newQ);
    
    // Track reward
    this.totalReward += reward;
    
    return newQ;
  }

  /**
   * Get maximum Q-Value for a state
   * @param {string} stateKey - State to evaluate
   * @returns {number} - Maximum Q-Value
   */
  getMaxQValue(stateKey) {
    let maxQ = -Infinity;
    for (const action of this.actions) {
      const qValue = this.getQValue(stateKey, action);
      if (qValue > maxQ) {
        maxQ = qValue;
      }
    }
    return maxQ === -Infinity ? 0 : maxQ;
  }

  /**
   * Start a new episode
   */
  startEpisode() {
    this.lastState = null;
    this.lastAction = null;
    this.totalReward = 0;
    this.episodeCount++;
  }

  /**
   * End the current episode
   */
  endEpisode() {
    this.episodeRewards.push(this.totalReward);
    
    // Keep only last 100 episodes for average calculation
    if (this.episodeRewards.length > 100) {
      this.episodeRewards.shift();
    }
    
    // Decay exploration rate
    this.explorationRate = Math.max(
      this.minExplorationRate,
      this.explorationRate * this.explorationDecay
    );
  }

  /**
   * Process a single step of learning
   * @param {string} stateKey - Current state
   * @param {number} reward - Reward received
   * @param {boolean} done - Whether episode is complete
   * @returns {Object} - { action, qValue }
   */
  step(stateKey, reward, done) {
    let action;
    
    // If we have a previous state-action, learn from it
    if (this.lastState !== null && this.lastAction !== null) {
      this.learn(this.lastState, this.lastAction, reward, stateKey, done);
    }
    
    // Choose next action
    action = this.chooseAction(stateKey);
    
    // Store for next learning step
    this.lastState = stateKey;
    this.lastAction = action;
    
    return {
      action,
      qValue: this.getQValue(stateKey, action),
      explorationRate: this.explorationRate
    };
  }

  /**
   * Get average reward over recent episodes
   * @returns {number}
   */
  getAverageReward() {
    if (this.episodeRewards.length === 0) return 0;
    const sum = this.episodeRewards.reduce((a, b) => a + b, 0);
    return sum / this.episodeRewards.length;
  }

  /**
   * Get training statistics
   * @returns {Object}
   */
  getStats() {
    return {
      episodeCount: this.episodeCount,
      explorationRate: this.explorationRate,
      qTableSize: this.qTable.size,
      averageReward: this.getAverageReward(),
      totalReward: this.totalReward,
      lastEpisodeReward: this.episodeRewards[this.episodeRewards.length - 1] || 0
    };
  }

  /**
   * Reset the learner to initial state
   */
  reset() {
    this.qTable.clear();
    this.explorationRate = AI_CONFIG.EXPLORATION_RATE;
    this.episodeCount = 0;
    this.totalReward = 0;
    this.episodeRewards = [];
    this.lastState = null;
    this.lastAction = null;
  }

  /**
   * Export Q-Table for serialization
   * @returns {Array} - Serializable array of [stateKey, [[action, value], ...]]
   */
  exportQTable() {
    const exported = [];
    for (const [stateKey, actions] of this.qTable.entries()) {
      const actionArray = [];
      for (const [action, value] of actions.entries()) {
        actionArray.push([action, value]);
      }
      exported.push([stateKey, actionArray]);
    }
    return exported;
  }

  /**
   * Import Q-Table from serialized data
   * @param {Array} data - Serialized Q-Table
   */
  importQTable(data) {
    this.qTable.clear();
    for (const [stateKey, actionArray] of data) {
      const actions = new Map();
      for (const [action, value] of actionArray) {
        actions.set(action, value);
      }
      this.qTable.set(stateKey, actions);
    }
  }
}

export default QLearner;