/**
 * AIAgent
 * Main AI controller that orchestrates action execution, training, and model management
 * Implements Deep Q-Learning (DQN) with experience replay
 */

import { CONFIG } from '../config.js';
import { NeuralNetwork } from './NeuralNetwork.js';
import { ReplayBuffer } from './ReplayBuffer.js';

export class AIAgent {
  constructor(gameScene) {
    this.gameScene = gameScene;
    
    // Neural networks
    this.policyNetwork = null;    // Main network for action selection
    this.targetNetwork = null;    // Target network for stable Q-learning
    
    // Experience replay
    this.replayBuffer = null;
    
    // Training parameters
    this.stateSize = CONFIG.AI.STATE_SIZE || 231;
    this.actionSize = CONFIG.AI.ACTION_SIZE || 8;
    this.learningRate = CONFIG.AI.LEARNING_RATE || 0.001;
    this.gamma = CONFIG.AI.GAMMA || 0.99;                    // Discount factor
    this.batchSize = CONFIG.AI.BATCH_SIZE || 64;
    this.targetUpdateFreq = CONFIG.AI.TARGET_UPDATE_FREQ || 1000;
    
    // Exploration parameters
    this.epsilon = CONFIG.AI.EPSILON_START || 1.0;
    this.epsilonEnd = CONFIG.AI.EPSILON_END || 0.01;
    this.epsilonDecay = CONFIG.AI.EPSILON_DECAY || 0.995;
    
    // Timing - Dynamic decision interval based on game speed
    this.baseDecisionInterval = CONFIG.AI.DECISION_INTERVAL || 100;
    this.lastDecisionTime = 0;
    this.lastInferenceTime = 0;
    this.inferenceTimeHistory = [];
    
    // Training state
    this.isTraining = false;
    this.totalSteps = 0;
    this.episodeSteps = 0;
    this.totalEpisodes = 0;
    this.lastLoss = null;
    this.trainingLosses = [];
    
    // Performance monitoring
    this.performanceStats = {
      avgInferenceTime: 0,
      maxInferenceTime: 0,
      minInferenceTime: Infinity,
      inferenceCount: 0
    };
    
    // Action mapping
    this.actionNames = [
      'NONE', 'MOVE_LEFT', 'MOVE_RIGHT', 'ROTATE_CW', 
      'ROTATE_CCW', 'SOFT_DROP', 'HARD_DROP', 'HOLD'
    ];
    
    // Statistics for UI
    this.episodeRewards = [];
    this.episodeScores = [];
    this.bestScore = 0;
    this.currentEpisodeReward = 0;
  }
  
  /**
   * Initialize the AI agent
   */
  init() {
    console.log('Initializing AI Agent...');
    console.log(`State size: ${this.stateSize}, Action size: ${this.actionSize}`);
    
    // Create neural networks
    const layerSizes = [this.stateSize, ...CONFIG.AI.HIDDEN_LAYERS, this.actionSize];
    this.policyNetwork = new NeuralNetwork(layerSizes, this.learningRate);
    this.targetNetwork = this.policyNetwork.copy();
    
    // Create replay buffer
    this.replayBuffer = new ReplayBuffer(CONFIG.AI.REPLAY_BUFFER_SIZE || 50000);
    
    // Reset state
    this.totalSteps = 0;
    this.episodeSteps = 0;
    this.epsilon = CONFIG.AI.EPSILON_START || 1.0;
    
    console.log('AI Agent initialized successfully');
    console.log('Network architecture:', layerSizes);
    console.log('Total parameters:', this.policyNetwork.getStats().totalParams);
  }
  
  /**
   * Get dynamic decision interval based on game speed
   * Ensures AI inference can complete within 100ms per action as per specification
   * @param {number} gameSpeed - Current game speed multiplier
   * @returns {number} - Decision interval in ms
   */
  getDynamicDecisionInterval(gameSpeed) {
    // Base interval adjusted by game speed
    // At higher speeds, we may need to reduce interval to keep up
    // but ensure minimum time for inference to complete
    
    const targetInferenceTime = 100; // Max 100ms per action per spec
    const avgInference = this.performanceStats.avgInferenceTime;
    
    // Calculate safe interval based on inference performance
    const safeInterval = Math.max(
      this.baseDecisionInterval / gameSpeed,
      avgInference * 1.5,  // Allow 50% buffer over average inference time
      10  // Absolute minimum interval to prevent browser freezing
    );
    
    // Cap at reasonable bounds
    return Math.min(Math.max(safeInterval, 10), this.baseDecisionInterval * 2);
  }
  
  /**
   * Select an action based on current state
   * Uses epsilon-greedy exploration strategy
   * @param {Float32Array} state - Encoded game state
   * @param {number} gameSpeed - Current game speed for dynamic timing
   * @returns {number} - Selected action index
   */
  selectAction(state, gameSpeed = 1) {
    const currentTime = performance.now();
    const decisionInterval = this.getDynamicDecisionInterval(gameSpeed);
    
    // Check if enough time has passed since last decision
    if (currentTime - this.lastDecisionTime < decisionInterval) {
      return null; // Skip this frame
    }
    
    this.lastDecisionTime = currentTime;
    const inferenceStart = performance.now();
    
    let action;
    
    // Epsilon-greedy exploration
    if (Math.random() < this.epsilon) {
      // Random action (exploration)
      action = Math.floor(Math.random() * this.actionSize);
    } else {
      // Greedy action from policy network (exploitation)
      const qValues = this.policyNetwork.forward(state);
      action = this.argmax(qValues);
    }
    
    // Track inference time
    const inferenceTime = performance.now() - inferenceStart;
    this.updateInferenceStats(inferenceTime);
    
    // Log warning if inference takes too long
    if (inferenceTime > 100) {
      console.warn(`AI inference exceeded 100ms: ${inferenceTime.toFixed(2)}ms`);
    }
    
    this.episodeSteps++;
    this.totalSteps++;
    
    return action;
  }
  
  /**
   * Update inference performance statistics
   * @param {number} inferenceTime - Time taken for inference in ms
   */
  updateInferenceStats(inferenceTime) {
    this.performanceStats.inferenceCount++;
    this.performanceStats.maxInferenceTime = Math.max(
      this.performanceStats.maxInferenceTime, 
      inferenceTime
    );
    this.performanceStats.minInferenceTime = Math.min(
      this.performanceStats.minInferenceTime, 
      inferenceTime
    );
    
    // Track recent inference times for moving average
    this.inferenceTimeHistory.push(inferenceTime);
    if (this.inferenceTimeHistory.length > 100) {
      this.inferenceTimeHistory.shift();
    }
    
    // Calculate moving average
    this.performanceStats.avgInferenceTime = 
      this.inferenceTimeHistory.reduce((a, b) => a + b, 0) / 
      this.inferenceTimeHistory.length;
  }
  
  /**
   * Store experience in replay buffer
   * @param {Float32Array} state - Current state
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array} nextState - Next state
   * @param {boolean} done - Whether episode ended
   */
  remember(state, action, reward, nextState, done) {
    this.replayBuffer.push(state, action, reward, nextState, done);
    this.currentEpisodeReward += reward;
  }
  
  /**
   * Train the agent on a batch from replay buffer
   * @returns {number|null} - Training loss or null if not enough samples
   */
  train() {
    // Check if we have enough samples
    if (!this.replayBuffer.canSample(this.batchSize)) {
      return null;
    }
    
    // Sample batch from replay buffer
    const batch = this.replayBuffer.sample(this.batchSize);
    
    let totalLoss = 0;
    
    // Train on each sample in the batch
    for (let i = 0; i < this.batchSize; i++) {
      const state = batch.states[i];
      const action = batch.actions[i];
      const reward = batch.rewards[i];
      const nextState = batch.nextStates[i];
      const done = batch.dones[i];
      
      // Get current Q-values
      const currentQValues = this.policyNetwork.forward(state);
      
      // Calculate target Q-value
      let targetQ;
      if (done) {
        targetQ = reward;
      } else {
        // Use target network for stability
        const nextQValues = this.targetNetwork.forward(nextState);
        const maxNextQ = Math.max(...nextQValues);
        targetQ = reward + this.gamma * maxNextQ;
      }
      
      // Create target vector (only update the Q-value for the taken action)
      const target = new Float32Array(this.actionSize);
      for (let j = 0; j < this.actionSize; j++) {
        target[j] = currentQValues[j];
      }
      target[action] = targetQ;
      
      // Train network
      const loss = this.policyNetwork.backward(target, action);
      totalLoss += loss;
    }
    
    // Update target network periodically
    if (this.totalSteps % this.targetUpdateFreq === 0) {
      this.updateTargetNetwork();
    }
    
    // Decay epsilon
    this.decayEpsilon();
    
    // Track loss
    this.lastLoss = totalLoss / this.batchSize;
    this.trainingLosses.push(this.lastLoss);
    if (this.trainingLosses.length > 1000) {
      this.trainingLosses.shift();
    }
    
    return this.lastLoss;
  }
  
  /**
   * Update target network with soft update (Polyak averaging)
   */
  updateTargetNetwork(tau = 0.001) {
    this.targetNetwork.softUpdate(this.policyNetwork, tau);
  }
  
  /**
   * Decay exploration rate
   */
  decayEpsilon() {
    this.epsilon = Math.max(this.epsilonEnd, this.epsilon * this.epsilonDecay);
  }
  
  /**
   * Called when an episode ends
   * @param {number} totalReward - Total reward for the episode
   */
  endEpisode(totalReward) {
    this.totalEpisodes++;
    this.episodeRewards.push(totalReward);
    this.currentEpisodeReward = 0;
    this.episodeSteps = 0;
    
    // Track score
    const score = this.gameScene.score;
    this.episodeScores.push(score);
    if (score > this.bestScore) {
      this.bestScore = score;
    }
    
    // Decay epsilon each episode
    this.epsilon = Math.max(this.epsilonEnd, this.epsilon * this.epsilonDecay);
  }
  
  /**
   * Get the action with highest Q-value
   * @param {Float32Array} qValues - Q-values for each action
   * @returns {number} - Index of action with highest Q-value
   */
  argmax(qValues) {
    let maxIndex = 0;
    let maxValue = qValues[0];
    
    for (let i = 1; i < qValues.length; i++) {
      if (qValues[i] > maxValue) {
        maxValue = qValues[i];
        maxIndex = i;
      }
    }
    
    return maxIndex;
  }
  
  /**
   * Get name of action
   * @param {number} action - Action index
   * @returns {string} - Action name
   */
  getActionName(action) {
    return this.actionNames[action] || 'UNKNOWN';
  }
  
  /**
   * Get current epsilon value
   * @returns {number}
   */
  getEpsilon() {
    return this.epsilon;
  }
  
  /**
   * Get last training loss
   * @returns {number|null}
   */
  getLastLoss() {
    return this.lastLoss;
  }
  
  /**
   * Get average loss over recent training steps
   * @param {number} count - Number of recent steps to average
   * @returns {number}
   */
  getAverageLoss(count = 100) {
    if (this.trainingLosses.length === 0) return 0;
    const recent = this.trainingLosses.slice(-count);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }
  
  /**
   * Get average reward over recent episodes
   * @param {number} count - Number of recent episodes to average
   * @returns {number}
   */
  getAverageReward(count = 100) {
    if (this.episodeRewards.length === 0) return 0;
    const recent = this.episodeRewards.slice(-count);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }
  
  /**
   * Get average score over recent episodes
   * @param {number} count - Number of recent episodes to average
   * @returns {number}
   */
  getAverageScore(count = 100) {
    if (this.episodeScores.length === 0) return 0;
    const recent = this.episodeScores.slice(-count);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }
  
  /**
   * Save model weights to localStorage
   * @returns {boolean} - Success status
   */
  save() {
    try {
      const modelData = {
        policyNetwork: this.policyNetwork.toJSON(),
        epsilon: this.epsilon,
        totalSteps: this.totalSteps,
        totalEpisodes: this.totalEpisodes,
        bestScore: this.bestScore,
        episodeScores: this.episodeScores.slice(-1000), // Keep last 1000 scores
        episodeRewards: this.episodeRewards.slice(-1000),
        timestamp: Date.now()
      };
      
      const jsonString = JSON.stringify(modelData);
      localStorage.setItem('tetris-vampire-ai-model', jsonString);
      
      console.log('Model saved successfully');
      console.log(`Model size: ${(jsonString.length / 1024).toFixed(2)} KB`);
      return true;
    } catch (error) {
      console.error('Failed to save model:', error);
      return false;
    }
  }
  
  /**
   * Load model weights from localStorage
   * @returns {boolean} - Success status
   */
  load() {
    try {
      const jsonString = localStorage.getItem('tetris-vampire-ai-model');
      if (!jsonString) {
        console.log('No saved model found');
        return false;
      }
      
      const modelData = JSON.parse(jsonString);
      
      // Load network weights
      this.policyNetwork.fromJSON(modelData.policyNetwork);
      this.targetNetwork = this.policyNetwork.copy();
      
      // Restore training state
      this.epsilon = modelData.epsilon || this.epsilon;
      this.totalSteps = modelData.totalSteps || 0;
      this.totalEpisodes = modelData.totalEpisodes || 0;
      this.bestScore = modelData.bestScore || 0;
      this.episodeScores = modelData.episodeScores || [];
      this.episodeRewards = modelData.episodeRewards || [];
      
      console.log('Model loaded successfully');
      console.log(`Episodes: ${this.totalEpisodes}, Best score: ${this.bestScore}`);
      console.log(`Epsilon: ${this.epsilon.toFixed(4)}`);
      return true;
    } catch (error) {
      console.error('Failed to load model:', error);
      return false;
    }
  }
  
  /**
   * Export model as downloadable JSON file
   */
  exportModel() {
    const modelData = {
      policyNetwork: this.policyNetwork.toJSON(),
      epsilon: this.epsilon,
      totalSteps: this.totalSteps,
      totalEpisodes: this.totalEpisodes,
      bestScore: this.bestScore,
      timestamp: Date.now()
    };
    
    const blob = new Blob([JSON.stringify(modelData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tetris-vampire-ai-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  
  /**
   * Import model from JSON file
   * @param {File} file - JSON file containing model data
   * @returns {Promise<boolean>}
   */
  async importModel(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const modelData = JSON.parse(e.target.result);
          this.policyNetwork.fromJSON(modelData.policyNetwork);
          this.targetNetwork = this.policyNetwork.copy();
          this.epsilon = modelData.epsilon || this.epsilon;
          this.totalSteps = modelData.totalSteps || 0;
          this.totalEpisodes = modelData.totalEpisodes || 0;
          this.bestScore = modelData.bestScore || 0;
          console.log('Model imported successfully');
          resolve(true);
        } catch (error) {
          console.error('Failed to import model:', error);
          resolve(false);
        }
      };
      reader.readAsText(file);
    });
  }
  
  /**
   * Get comprehensive agent statistics
   * @returns {Object}
   */
  getStats() {
    return {
      // Training progress
      totalSteps: this.totalSteps,
      totalEpisodes: this.totalEpisodes,
      epsilon: this.epsilon,
      
      // Performance
      lastLoss: this.lastLoss,
      avgLoss: this.getAverageLoss(100),
      bestScore: this.bestScore,
      avgScore: this.getAverageScore(100),
      avgReward: this.getAverageReward(100),
      
      // Replay buffer
      bufferSize: this.replayBuffer ? this.replayBuffer.size : 0,
      bufferCapacity: this.replayBuffer ? this.replayBuffer.capacity : 0,
      
      // Inference performance
      avgInferenceTime: this.performanceStats.avgInferenceTime,
      maxInferenceTime: this.performanceStats.maxInferenceTime,
      minInferenceTime: this.performanceStats.minInferenceTime === Infinity ? 0 : this.performanceStats.minInferenceTime,
      
      // Network info
      networkParams: this.policyNetwork ? this.policyNetwork.getStats().totalParams : 0
    };
  }
  
  /**
   * Reset agent to initial state (for new training run)
   */
  reset() {
    this.epsilon = CONFIG.AI.EPSILON_START || 1.0;
    this.totalSteps = 0;
    this.episodeSteps = 0;
    this.totalEpisodes = 0;
    this.lastLoss = null;
    this.trainingLosses = [];
    this.episodeRewards = [];
    this.episodeScores = [];
    this.bestScore = 0;
    this.currentEpisodeReward = 0;
    
    // Clear replay buffer
    if (this.replayBuffer) {
      this.replayBuffer.clear();
    }
    
    // Reinitialize networks
    const layerSizes = [this.stateSize, ...CONFIG.AI.HIDDEN_LAYERS, this.actionSize];
    this.policyNetwork = new NeuralNetwork(layerSizes, this.learningRate);
    this.targetNetwork = this.policyNetwork.copy();
    
    console.log('AI Agent reset');
  }
  
  /**
   * Set exploration rate manually
   * @param {number} epsilon - New epsilon value (0-1)
   */
  setEpsilon(epsilon) {
    this.epsilon = Math.max(0, Math.min(1, epsilon));
  }
  
  /**
   * Check if agent is ready for training
   * @returns {boolean}
   */
  isReady() {
    return this.policyNetwork !== null && this.replayBuffer !== null;
  }
}

export default AIAgent;