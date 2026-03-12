/**
 * DQN (Deep Q-Network)
 * Implements Deep Q-Learning with experience replay and target network
 */

import { NeuralNetwork } from './NeuralNetwork.js';
import { ReplayBuffer, PrioritizedReplayBuffer } from './ReplayBuffer.js';
import { CONFIG } from '../js/config.js';

export class DQN {
  constructor(stateSize, actionSize, config = {}) {
    this.stateSize = stateSize;
    this.actionSize = actionSize;
    
    // Configuration with defaults
    this.config = {
      hiddenLayers: config.hiddenLayers || CONFIG.AI.HIDDEN_LAYERS,
      learningRate: config.learningRate || CONFIG.AI.LEARNING_RATE,
      gamma: config.gamma || CONFIG.AI.GAMMA,
      epsilon: config.epsilon || CONFIG.AI.EPSILON_START,
      epsilonEnd: config.epsilonEnd || CONFIG.AI.EPSILON_END,
      epsilonDecay: config.epsilonDecay || CONFIG.AI.EPSILON_DECAY,
      batchSize: config.batchSize || CONFIG.AI.BATCH_SIZE,
      bufferSize: config.bufferSize || CONFIG.AI.REPLAY_BUFFER_SIZE,
      targetUpdateFreq: config.targetUpdateFreq || CONFIG.AI.TARGET_UPDATE_FREQ,
      trainFreq: config.trainFreq || CONFIG.AI.TRAIN_FREQ,
      usePrioritizedReplay: config.usePrioritizedReplay || false
    };
    
    // Build networks
    const layerSizes = [stateSize, ...this.config.hiddenLayers, actionSize];
    this.policyNet = new NeuralNetwork(layerSizes, this.config.learningRate);
    this.targetNet = new NeuralNetwork(layerSizes, this.config.learningRate);
    
    // Sync target network initially
    this.updateTargetNetwork();
    
    // Replay buffer
    if (this.config.usePrioritizedReplay) {
      this.replayBuffer = new PrioritizedReplayBuffer(this.config.bufferSize);
    } else {
      this.replayBuffer = new ReplayBuffer(this.config.bufferSize);
    }
    
    // Training state
    this.steps = 0;
    this.trainSteps = 0;
    this.lastLoss = null;
    this.episodeRewards = [];
    this.currentEpisodeReward = 0;
  }
  
  /**
   * Select action using epsilon-greedy policy
   * @param {Float32Array} state - Current state observation
   * @returns {number} - Selected action index
   */
  selectAction(state, training = true) {
    // Epsilon-greedy exploration
    if (training && Math.random() < this.config.epsilon) {
      return Math.floor(Math.random() * this.actionSize);
    }
    
    // Greedy action from policy network
    const qValues = this.policyNet.forward(state);
    return this.argmax(qValues);
  }
  
  /**
   * Get Q-values for a state (for analysis)
   */
  getQValues(state) {
    return this.policyNet.forward(state);
  }
  
  /**
   * Store transition in replay buffer
   */
  remember(state, action, reward, nextState, done) {
    this.replayBuffer.push(state, action, reward, nextState, done);
    this.currentEpisodeReward += reward;
    
    if (done) {
      this.episodeRewards.push(this.currentEpisodeReward);
      this.currentEpisodeReward = 0;
    }
  }
  
  /**
   * Train the network on a batch from replay buffer
   * @returns {number|null} - Loss value or null if not trained
   */
  train() {
    this.steps++;
    
    // Check if we should train
    if (this.steps % this.config.trainFreq !== 0) {
      return null;
    }
    
    if (!this.replayBuffer.canSample(this.config.batchSize)) {
      return null;
    }
    
    // Sample batch
    const batch = this.replayBuffer.sample(this.config.batchSize);
    
    // Compute targets and train
    const loss = this.trainOnBatch(batch);
    
    this.trainSteps++;
    this.lastLoss = loss;
    
    // Update target network periodically
    if (this.trainSteps % this.config.targetUpdateFreq === 0) {
      this.updateTargetNetwork();
    }
    
    // Decay epsilon
    this.decayEpsilon();
    
    return loss;
  }
  
  /**
   * Train on a specific batch
   */
  trainOnBatch(batch) {
    const states = batch.states;
    const actions = batch.actions;
    const rewards = batch.rewards;
    const nextStates = batch.nextStates;
    const dones = batch.dones;
    const weights = batch.weights || null;
    
    let totalLoss = 0;
    const tdErrors = [];
    
    for (let i = 0; i < states.length; i++) {
      const state = states[i];
      const action = actions[i];
      const reward = rewards[i];
      const nextState = nextStates[i];
      const done = dones[i];
      
      // Current Q-values
      const currentQ = this.policyNet.forward(state);
      
      // Compute target Q-value
      let targetQ;
      if (done) {
        targetQ = reward;
      } else {
        // Double DQN: use policy net to select action, target net to evaluate
        const nextQPolicy = this.policyNet.forward(nextState);
        const bestAction = this.argmax(nextQPolicy);
        const nextQTarget = this.targetNet.forward(nextState);
        targetQ = reward + this.config.gamma * nextQTarget[bestAction];
      }
      
      // Compute TD error
      const tdError = targetQ - currentQ[action];
      tdErrors.push(tdError);
      
      // Create target vector (only update the taken action)
      const target = new Float32Array(currentQ);
      target[action] = targetQ;
      
      // Train on this example
      this.policyNet.forward(state);
      const loss = this.policyNet.backward(target, action);
      
      // Apply importance sampling weight if using prioritized replay
      if (weights) {
        totalLoss += loss * weights[i];
      } else {
        totalLoss += loss;
      }
    }
    
    // Update priorities if using prioritized replay
    if (this.replayBuffer instanceof PrioritizedReplayBuffer && batch.indices) {
      this.replayBuffer.updatePriorities(batch.indices, tdErrors);
    }
    
    return totalLoss / states.length;
  }
  
  /**
   * Update target network (hard update)
   */
  updateTargetNetwork() {
    this.targetNet = this.policyNet.copy();
  }
  
  /**
   * Soft update target network
   */
  softUpdateTargetNetwork(tau = 0.001) {
    this.targetNet.softUpdate(this.policyNet, tau);
  }
  
  /**
   * Decay epsilon for exploration
   */
  decayEpsilon() {
    if (this.config.epsilon > this.config.epsilonEnd) {
      this.config.epsilon *= this.config.epsilonDecay;
      this.config.epsilon = Math.max(this.config.epsilon, this.config.epsilonEnd);
    }
  }
  
  /**
   * Get current epsilon value
   */
  getEpsilon() {
    return this.config.epsilon;
  }
  
  /**
   * Get last training loss
   */
  getLastLoss() {
    return this.lastLoss;
  }
  
  /**
   * Get average reward over recent episodes
   */
  getAverageReward(windowSize = 100) {
    if (this.episodeRewards.length === 0) return 0;
    const recent = this.episodeRewards.slice(-windowSize);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }
  
  /**
   * Get best reward
   */
  getBestReward() {
    if (this.episodeRewards.length === 0) return 0;
    return Math.max(...this.episodeRewards);
  }
  
  /**
   * Get training statistics
   */
  getStats() {
    return {
      steps: this.steps,
      trainSteps: this.trainSteps,
      epsilon: this.config.epsilon,
      bufferSize: this.replayBuffer.size,
      avgReward: this.getAverageReward(),
      bestReward: this.getBestReward(),
      lastLoss: this.lastLoss,
      networkStats: this.policyNet.getStats()
    };
  }
  
  /**
   * Save model to JSON
   */
  save() {
    return {
      policyNet: this.policyNet.toJSON(),
      targetNet: this.targetNet.toJSON(),
      config: { ...this.config },
      steps: this.steps,
      trainSteps: this.trainSteps,
      episodeRewards: this.episodeRewards,
      replayBuffer: this.config.usePrioritizedReplay ? null : this.replayBuffer.toJSON()
    };
  }
  
  /**
   * Load model from JSON
   */
  load(json) {
    this.policyNet.fromJSON(json.policyNet);
    this.targetNet.fromJSON(json.targetNet);
    this.config = { ...this.config, ...json.config };
    this.steps = json.steps || 0;
    this.trainSteps = json.trainSteps || 0;
    this.episodeRewards = json.episodeRewards || [];
    
    if (json.replayBuffer && !this.config.usePrioritizedReplay) {
      this.replayBuffer.fromJSON(json.replayBuffer);
    }
  }
  
  /**
   * Reset training state (keep network weights)
   */
  resetTrainingState() {
    this.steps = 0;
    this.trainSteps = 0;
    this.config.epsilon = CONFIG.AI.EPSILON_START;
    this.episodeRewards = [];
    this.currentEpisodeReward = 0;
    this.replayBuffer.clear();
  }
  
  /**
   * Helper: find index of maximum value
   */
  argmax(array) {
    let maxIdx = 0;
    let maxVal = array[0];
    
    for (let i = 1; i < array.length; i++) {
      if (array[i] > maxVal) {
        maxVal = array[i];
        maxIdx = i;
      }
    }
    
    return maxIdx;
  }
}

export default DQN;
