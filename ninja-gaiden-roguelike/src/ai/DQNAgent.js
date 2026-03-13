import * as tf from '@tensorflow/tfjs';
import { GameConfig } from '../game/config';
import { saveManager } from '../utils/SaveManager';

export class DQNAgent {
  constructor(config = GameConfig.ai) {
    this.config = config;
    
    // Model parameters
    this.stateSize = config.stateSize;
    this.actionSize = config.actionSize;
    this.learningRate = config.learningRate;
    this.gamma = config.gamma;
    
    // Exploration parameters
    this.epsilon = config.epsilon;
    this.epsilonDecay = config.epsilonDecay;
    this.epsilonMin = config.epsilonMin;
    
    // Training parameters
    this.batchSize = config.batchSize;
    this.memorySize = config.memorySize;
    this.targetUpdateFreq = config.targetUpdateFreq;
    
    // Experience replay buffer
    this.memory = [];
    this.memoryIndex = 0;
    
    // Training counters
    this.trainStep = 0;
    this.episodeCount = 0;
    
    // Memory management
    this.tensorAllocations = 0;
    this.maxTensorAllocations = 100; // Force cleanup after this many allocations
    this.lastMemoryCheck = 0;
    this.memoryCheckInterval = 1000; // Check memory every 1000ms
    
    // Create neural networks
    this.model = this.buildModel();
    this.targetModel = this.buildModel();
    this.updateTargetModel();
    
    // Loss tracking
    this.lastLoss = null;
    
    // Bind cleanup method for proper disposal
    this.cleanup = this.cleanup.bind(this);
  }

  buildModel() {
    const model = tf.sequential();
    
    // Input layer
    model.add(tf.layers.dense({
      units: 128,
      activation: 'relu',
      inputShape: [this.stateSize],
      kernelInitializer: 'heNormal'
    }));
    
    // Hidden layers
    model.add(tf.layers.dense({
      units: 128,
      activation: 'relu',
      kernelInitializer: 'heNormal'
    }));
    
    model.add(tf.layers.dense({
      units: 64,
      activation: 'relu',
      kernelInitializer: 'heNormal'
    }));
    
    // Output layer (Q-values for each action)
    model.add(tf.layers.dense({
      units: this.actionSize,
      activation: 'linear'
    }));
    
    // Compile with Adam optimizer
    model.compile({
      optimizer: tf.train.adam(this.learningRate),
      loss: 'meanSquaredError'
    });
    
    return model;
  }

  updateTargetModel() {
    // Copy weights from main model to target model
    const weights = this.model.getWeights();
    this.targetModel.setWeights(weights);
  }

  selectAction(state) {
    // Epsilon-greedy exploration
    if (Math.random() < this.epsilon) {
      // Explore: random action
      return Math.floor(Math.random() * this.actionSize);
    }
    
    // Exploit: best action according to model
    // Use tf.tidy for automatic tensor cleanup
    return tf.tidy(() => {
      const stateTensor = tf.tensor2d([state]);
      const qValues = this.model.predict(stateTensor);
      return qValues.argMax(1).dataSync()[0];
    });
  }

  /**
   * Periodic memory cleanup and monitoring
   * Called during training to prevent memory leaks
   */
  checkMemoryUsage() {
    const now = Date.now();
    if (now - this.lastMemoryCheck < this.memoryCheckInterval) {
      return;
    }
    
    this.lastMemoryCheck = now;
    this.tensorAllocations++;
    
    // Force garbage collection periodically
    if (this.tensorAllocations >= this.maxTensorAllocations) {
      this.forceMemoryCleanup();
      this.tensorAllocations = 0;
    }
    
    // Log memory usage for debugging
    if (tf.memory) {
      const memInfo = tf.memory();
      if (memInfo.numTensors > 100) {
        console.warn(`High tensor count: ${memInfo.numTensors} tensors, ${memInfo.numBytes} bytes`);
      }
    }
  }

  /**
   * Force memory cleanup and garbage collection
   */
  forceMemoryCleanup() {
    // Clear any pending tensor operations
    tf.engine().startScope();
    tf.engine().endScope();
    
    // Log final memory state
    if (tf.memory) {
      const memInfo = tf.memory();
      console.log(`Memory cleanup: ${memInfo.numTensors} tensors remaining`);
    }
  }

  /**
   * Clean up method for proper disposal
   * Call when DQNAgent is no longer needed
   */
  cleanup() {
    this.forceMemoryCleanup();
    if (this.model) {
      this.model.dispose();
    }
    if (this.targetModel) {
      this.targetModel.dispose();
    }
    this.model = null;
    this.targetModel = null;
  }

  remember(state, action, reward, nextState, done) {
    const experience = {
      state: new Float32Array(state),
      action,
      reward,
      nextState: new Float32Array(nextState),
      done
    };
    
    // Circular buffer
    if (this.memory.length < this.memorySize) {
      this.memory.push(experience);
    } else {
      this.memory[this.memoryIndex] = experience;
    }
    
    this.memoryIndex = (this.memoryIndex + 1) % this.memorySize;
  }

  train() {
    if (this.memory.length < this.batchSize) {
      return null;
    }
    
    // Check memory usage periodically
    this.checkMemoryUsage();
    
    // Sample random batch from memory
    const batch = this.sampleBatch();
    
    // Prepare tensors with proper cleanup using tf.tidy
    const loss = tf.tidy(() => {
      const states = tf.tensor2d(batch.map(e => e.state));
      const nextStates = tf.tensor2d(batch.map(e => e.nextState));
      
      // Get current Q-values
      const currentQ = this.model.predict(states);
      
      // Get next Q-values from target model
      const nextQ = this.targetModel.predict(nextStates);
      
      // Compute target Q-values
      const targetQ = currentQ.arraySync();
      const nextQArray = nextQ.arraySync();
      
      for (let i = 0; i < this.batchSize; i++) {
        const experience = batch[i];
        
        if (experience.done) {
          // Terminal state: target is just the reward
          targetQ[i][experience.action] = experience.reward;
        } else {
          // Non-terminal: reward + discounted max future Q
          const maxNextQ = Math.max(...nextQArray[i]);
          targetQ[i][experience.action] = experience.reward + this.gamma * maxNextQ;
        }
      }
      
      // Convert to tensor and compute loss
      const targetTensor = tf.tensor2d(targetQ);
      
      // Train the model
      this.model.fit(states, targetTensor, {
        epochs: 1,
        verbose: 0
      }).then(h => {
        this.lastLoss = h.history.loss[0];
      });
      
      // Cleanup - tf.tidy handles this automatically
      return this.lastLoss;
    });
    
    // Update target model periodically
    this.trainStep++;
    if (this.trainStep % this.targetUpdateFreq === 0) {
      this.updateTargetModel();
    }
    
    // Decay epsilon
    if (this.epsilon > this.epsilonMin) {
      this.epsilon *= this.epsilonDecay;
    }
    
    return loss;
  }

  sampleBatch() {
    const batch = [];
    const memoryLength = this.memory.length;
    
    for (let i = 0; i < this.batchSize; i++) {
      const index = Math.floor(Math.random() * memoryLength);
      batch.push(this.memory[index]);
    }
    
    return batch;
  }

  async save(name = 'ninja_gaiden_ai') {
    try {
      // Save model weights to IndexedDB via SaveManager
      const weights = this.model.getWeights().map(w => w.arraySync());
      
      await saveManager.saveModel(name, {
        weights,
        epsilon: this.epsilon,
        trainStep: this.trainStep,
        episodeCount: this.episodeCount,
        architecture: {
          stateSize: this.stateSize,
          actionSize: this.actionSize,
          learningRate: this.learningRate,
          gamma: this.gamma
        }
      });
      
      // Save experience buffer
      await saveManager.saveExperienceBuffer(`${name}_memory`, this.memory);
      
      // Update high scores if applicable
      if (this.lastEpisodeScore) {
        saveManager.addHighScore(this.lastEpisodeScore, this.lastEpisodeLevel, 'ai');
      }
      
      console.log('AI model saved successfully via SaveManager');
      return true;
    } catch (error) {
      console.error('Failed to save AI model:', error);
      return false;
    }
  }

  async load(name = 'ninja_gaiden_ai') {
    try {
      // Load model data from SaveManager
      const modelData = await saveManager.loadModel(name);
      
      if (!modelData) {
        console.log('No saved model found, starting fresh');
        return false;
      }
      
      // Restore weights
      const weightTensors = modelData.weights.map(w => tf.tensor(w));
      this.model.setWeights(weightTensors);
      
      // Clean up tensors
      weightTensors.forEach(t => t.dispose());
      
      // Restore metadata
      this.epsilon = modelData.metadata.epsilon;
      this.trainStep = modelData.metadata.trainStep;
      this.episodeCount = modelData.metadata.episodeCount;
      
      // Load experience buffer
      const savedMemory = await saveManager.loadExperienceBuffer(`${name}_memory`);
      if (savedMemory) {
        this.memory = savedMemory.map(e => ({
          state: new Float32Array(e.state),
          action: e.action,
          reward: e.reward,
          nextState: new Float32Array(e.nextState),
          done: e.done
        }));
      }
      
      // Update target model
      this.updateTargetModel();
      
      console.log('AI model loaded successfully via SaveManager');
      return true;
    } catch (error) {
      console.error('Failed to load AI model:', error);
      return false;
    }
  }

  getStats() {
    return {
      epsilon: this.epsilon,
      memorySize: this.memory.length,
      trainStep: this.trainStep,
      episodeCount: this.episodeCount,
      lastLoss: this.lastLoss
    };
  }

  reset() {
    this.epsilon = this.config.epsilon;
    this.memory = [];
    this.memoryIndex = 0;
    this.trainStep = 0;
    this.episodeCount = 0;
    this.lastLoss = null;
  }

  dispose() {
    // Clean up resources
    this.cleanup();
    
    // Clear memory
    this.memory = [];
    this.memoryIndex = 0;
    
    console.log('DQNAgent disposed');
  }
}
