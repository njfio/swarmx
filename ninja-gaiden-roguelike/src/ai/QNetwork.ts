/**
 * QNetwork - Deep Q-Network implementation using TensorFlow.js
 * 
 * Implements the neural network for the DQN agent that learns to play the game.
 * Uses TensorFlow.js for in-browser training and inference.
 */

import * as tf from '@tensorflow/tfjs';

export interface NetworkConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
}

export class QNetwork {
  private model: tf.LayersModel;
  private targetModel: tf.LayersModel;
  private config: NetworkConfig;
  private optimizer: tf.Optimizer;

  constructor(config: NetworkConfig) {
    this.config = config;
    this.model = this.buildModel();
    this.targetModel = this.buildModel();
    this.optimizer = tf.train.adam(config.learningRate);
    this.updateTargetModel();
  }

  private buildModel(): tf.LayersModel {
    const model = tf.sequential();
    
    // Input layer
    model.add(tf.layers.dense({
      units: this.config.hiddenLayers[0],
      inputShape: [this.config.inputSize],
      activation: 'relu',
    }));
    
    // Hidden layers
    for (let i = 1; i < this.config.hiddenLayers.length; i++) {
      model.add(tf.layers.dense({
        units: this.config.hiddenLayers[i],
        activation: 'relu',
      }));
    }
    
    // Output layer
    model.add(tf.layers.dense({
      units: this.config.outputSize,
      activation: 'linear',
    }));
    
    model.compile({
      optimizer: this.optimizer,
      loss: 'meanSquaredError',
    });
    
    return model;
  }

  predict(state: number[]): number[] {
    return tf.tidy(() => {
      const input = tf.tensor2d([state]);
      const output = this.model.predict(input) as tf.Tensor;
      return Array.from(output.dataSync());
    });
  }

  predictBatch(states: number[][]): number[][] {
    return tf.tidy(() => {
      const input = tf.tensor2d(states);
      const output = this.model.predict(input) as tf.Tensor;
      return Array.from(output.arraySync() as number[][]);
    });
  }

  async train(states: number[][], targets: number[][]): Promise<number> {
    const input = tf.tensor2d(states);
    const target = tf.tensor2d(targets);
    
    const history = await this.model.fit(input, target, {
      epochs: 1,
      verbose: 0,
    });
    
    input.dispose();
    target.dispose();
    
    return history.history.loss[0] as number;
  }

  updateTargetModel(): void {
    const weights = this.model.getWeights();
    this.targetModel.setWeights(weights);
  }

  predictTarget(state: number[]): number[] {
    return tf.tidy(() => {
      const input = tf.tensor2d([state]);
      const output = this.targetModel.predict(input) as tf.Tensor;
      return Array.from(output.dataSync());
    });
  }

  getWeights(): tf.Tensor[] {
    return this.model.getWeights();
  }

  setWeights(weights: tf.Tensor[]): void {
    this.model.setWeights(weights);
  }

  async saveModel(path: string): Promise<void> {
    await this.model.save(`indexeddb://${path}`);
  }

  async loadModel(path: string): Promise<void> {
    try {
      this.model = await tf.loadLayersModel(`indexeddb://${path}`);
      this.model.compile({
        optimizer: this.optimizer,
        loss: 'meanSquaredError',
      });
      this.updateTargetModel();
    } catch (e) {
      console.warn('Could not load model:', e);
    }
  }

  dispose(): void {
    this.model.dispose();
    this.targetModel.dispose();
  }
}

export default QNetwork;
