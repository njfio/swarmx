/**
 * Tests for NeuralNetwork - Custom neural network implementation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { NeuralNetwork } from '../../src/js/ai/NeuralNetwork.js';

describe('NeuralNetwork', () => {
  let nn;

  describe('initialization', () => {
    it('should create network with correct layer sizes', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      
      expect(nn.layerSizes).toEqual([4, 8, 2]);
      expect(nn.weights).toHaveLength(2); // 2 weight matrices
      expect(nn.biases).toHaveLength(2); // 2 bias vectors
    });

    it('should initialize weights with correct dimensions', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      
      // First layer: 8 neurons, each with 4 inputs
      expect(nn.weights[0]).toHaveLength(8);
      expect(nn.weights[0][0]).toHaveLength(4);
      
      // Second layer: 2 neurons, each with 8 inputs
      expect(nn.weights[1]).toHaveLength(2);
      expect(nn.weights[1][0]).toHaveLength(8);
    });

    it('should initialize biases with correct dimensions', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      
      expect(nn.biases[0]).toHaveLength(8);
      expect(nn.biases[1]).toHaveLength(2);
    });

    it('should initialize biases to zero', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      
      for (const bias of nn.biases) {
        for (const b of bias) {
          expect(b).toBe(0);
        }
      }
    });

    it('should initialize weights randomly', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      
      // Check that weights are not all zero
      let hasNonZero = false;
      for (const layer of nn.weights) {
        for (const neuron of layer) {
          for (const w of neuron) {
            if (w !== 0) hasNonZero = true;
          }
        }
      }
      expect(hasNonZero).toBe(true);
    });

    it('should support multiple hidden layers', () => {
      nn = new NeuralNetwork([10, 64, 32, 16, 8]);
      
      expect(nn.weights).toHaveLength(4);
      expect(nn.biases).toHaveLength(4);
    });
  });

  describe('forward pass', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 8, 2]);
    });

    it('should produce output of correct size', () => {
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const output = nn.forward(input);
      
      expect(output).toHaveLength(2);
    });

    it('should be deterministic for same input', () => {
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      
      const output1 = nn.forward(input);
      const output2 = nn.forward(input);
      
      for (let i = 0; i < output1.length; i++) {
        expect(output1[i]).toBe(output2[i]);
      }
    });

    it('should produce different outputs for different inputs', () => {
      const input1 = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const input2 = new Float32Array([0.9, 0.8, 0.7, 0.6]);
      
      const output1 = nn.forward(input1);
      const output2 = nn.forward(input2);
      
      // Outputs should be different (with very high probability)
      let isDifferent = false;
      for (let i = 0; i < output1.length; i++) {
        if (Math.abs(output1[i] - output2[i]) > 0.001) {
          isDifferent = true;
          break;
        }
      }
      expect(isDifferent).toBe(true);
    });

    it('should handle zero input', () => {
      const input = new Float32Array([0, 0, 0, 0]);
      const output = nn.forward(input);
      
      expect(output).toHaveLength(2);
      // All outputs should be finite
      for (const o of output) {
        expect(isFinite(o)).toBe(true);
      }
    });

    it('should store activations for backprop', () => {
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      nn.forward(input);
      
      expect(nn.activations).toBeDefined();
      expect(nn.activations.length).toBeGreaterThan(0);
    });
  });

  describe('backward pass', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 8, 2]);
    });

    it('should return loss value', () => {
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      nn.forward(input);
      
      const target = new Float32Array([1, 0]);
      const loss = nn.backward(target, 0.01);
      
      expect(typeof loss).toBe('number');
      expect(loss).toBeGreaterThanOrEqual(0);
    });

    it('should update weights', () => {
      const input = new Float32Array([1.0, 1.0, 1.0, 1.0]); // Use non-zero input
      
      // Store initial weights
      const initialWeights = [];
      for (let i = 0; i < nn.weights.length; i++) {
        initialWeights.push([]);
        for (let j = 0; j < nn.weights[i].length; j++) {
          initialWeights[i].push(new Float32Array(nn.weights[i][j]));
        }
      }
      
      nn.forward(input);
      const target = new Float32Array([1, 0]);
      nn.backward(target, 0.1);
      
      // At least some weights should have changed
      let weightsChanged = false;
      for (let i = 0; i < nn.weights.length; i++) {
        for (let j = 0; j < nn.weights[i].length; j++) {
          for (let k = 0; k < nn.weights[i][j].length; k++) {
            if (Math.abs(nn.weights[i][j][k] - initialWeights[i][j][k]) > 0.0001) {
              weightsChanged = true;
              break;
            }
          }
          if (weightsChanged) break;
        }
        if (weightsChanged) break;
      }
      
      expect(weightsChanged).toBe(true);
    });

    it('should reduce loss over multiple iterations', () => {
      const input = new Float32Array([0.5, 0.5, 0.5, 0.5]);
      const target = new Float32Array([1, 0]);
      
      let losses = [];
      for (let i = 0; i < 100; i++) {
        nn.forward(input);
        const loss = nn.backward(target, 0.01);
        losses.push(loss);
      }
      
      // Loss should generally decrease (last loss < first loss)
      const avgFirst10 = losses.slice(0, 10).reduce((a, b) => a + b) / 10;
      const avgLast10 = losses.slice(-10).reduce((a, b) => a + b) / 10;
      expect(avgLast10).toBeLessThan(avgFirst10);
    });
  });

  describe('training', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 16, 8, 2]);
    });

    it('should learn simple patterns', () => {
      // Train on simple XOR-like pattern
      const trainingData = [
        { input: [0, 0, 0, 0], target: [1, 0] },
        { input: [1, 1, 1, 1], target: [0, 1] }
      ];
      
      // Train for many iterations
      for (let epoch = 0; epoch < 500; epoch++) {
        for (const data of trainingData) {
          nn.forward(new Float32Array(data.input));
          nn.backward(new Float32Array(data.target), 0.01);
        }
      }
      
      // Test predictions
      const output1 = nn.predict(new Float32Array([0, 0, 0, 0]));
      const output2 = nn.predict(new Float32Array([1, 1, 1, 1]));
      
      // Output for [0,0,0,0] should have higher value at index 0
      expect(output1[0]).toBeGreaterThan(output1[1]);
      // Output for [1,1,1,1] should have higher value at index 1
      expect(output2[1]).toBeGreaterThan(output2[0]);
    });
  });

  describe('predict', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 8, 2]);
    });

    it('should return Q-values', () => {
      const state = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const qValues = nn.predict(state);
      
      expect(qValues).toHaveLength(2);
    });
  });

  describe('getBestAction', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 8, 8]);
    });

    it('should return action index', () => {
      const state = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const action = nn.getBestAction(state);
      
      expect(action).toBeGreaterThanOrEqual(0);
      expect(action).toBeLessThan(8);
    });

    it('should return action with highest Q-value', () => {
      const state = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const qValues = nn.predict(state);
      const bestAction = nn.getBestAction(state);
      
      // Find max Q-value manually
      let maxIdx = 0;
      let maxVal = qValues[0];
      for (let i = 1; i < qValues.length; i++) {
        if (qValues[i] > maxVal) {
          maxVal = qValues[i];
          maxIdx = i;
        }
      }
      
      expect(bestAction).toBe(maxIdx);
    });
  });

  describe('copy', () => {
    it('should create independent copy', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const copy = nn.copy();
      
      expect(copy.layerSizes).toEqual(nn.layerSizes);
      expect(copy).not.toBe(nn);
      expect(copy.weights).not.toBe(nn.weights);
    });

    it('should have same weights', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const copy = nn.copy();
      
      // Check a few weights
      expect(copy.weights[0][0][0]).toBe(nn.weights[0][0][0]);
      expect(copy.biases[0][0]).toBe(nn.biases[0][0]);
    });

    it('should produce same output', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const copy = nn.copy();
      
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const output1 = nn.predict(input);
      const output2 = copy.predict(input);
      
      for (let i = 0; i < output1.length; i++) {
        expect(output1[i]).toBe(output2[i]);
      }
    });
  });

  describe('save and load', () => {
    beforeEach(() => {
      nn = new NeuralNetwork([4, 8, 2]);
    });

    it('should serialize to JSON', () => {
      const data = nn.save();
      
      expect(data.layerSizes).toEqual([4, 8, 2]);
      expect(data.weights).toBeDefined();
      expect(data.biases).toBeDefined();
    });

    it('should deserialize from JSON', () => {
      const data = nn.save();
      const nn2 = new NeuralNetwork([4, 8, 2]);
      nn2.load(data);
      
      // Check weights match
      expect(nn2.weights[0][0][0]).toBe(nn.weights[0][0][0]);
    });

    it('should throw on invalid data', () => {
      const nn2 = new NeuralNetwork([4, 8, 2]);
      
      expect(() => nn2.load(null)).toThrow();
      expect(() => nn2.load({})).toThrow();
    });

    it('should produce same output after save/load', () => {
      const data = nn.save();
      const nn2 = new NeuralNetwork([4, 8, 2]);
      nn2.load(data);
      
      const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
      const output1 = nn.predict(input);
      const output2 = nn2.predict(input);
      
      for (let i = 0; i < output1.length; i++) {
        expect(output1[i]).toBe(output2[i]);
      }
    });
  });

  describe('softUpdate', () => {
    it('should interpolate weights toward target', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const target = new NeuralNetwork([4, 8, 2]);
      
      const originalWeight = nn.weights[0][0][0];
      const targetWeight = target.weights[0][0][0];
      
      nn.softUpdate(target, 0.5);
      
      // Weight should be halfway between original and target
      const expected = 0.5 * originalWeight + 0.5 * targetWeight;
      expect(nn.weights[0][0][0]).toBeCloseTo(expected);
    });

    it('should not modify target network', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const target = new NeuralNetwork([4, 8, 2]);
      
      const originalTargetWeight = target.weights[0][0][0];
      nn.softUpdate(target, 0.1);
      
      expect(target.weights[0][0][0]).toBe(originalTargetWeight);
    });
  });

  describe('getStats', () => {
    it('should return network statistics', () => {
      nn = new NeuralNetwork([4, 8, 2]);
      const stats = nn.getStats();
      
      expect(stats.layers).toBe(3);
      expect(stats.layerSizes).toEqual([4, 8, 2]);
      expect(stats.totalParams).toBeGreaterThan(0);
      expect(stats.totalWeights).toBeGreaterThan(0);
      expect(stats.totalBiases).toBeGreaterThan(0);
    });
  });

  describe('ReLU activation', () => {
    it('should return 0 for negative inputs', () => {
      nn = new NeuralNetwork([1, 1, 1]);
      expect(nn.relu(-1)).toBe(0);
      expect(nn.relu(-0.5)).toBe(0);
    });

    it('should return input for positive inputs', () => {
      nn = new NeuralNetwork([1, 1, 1]);
      expect(nn.relu(1)).toBe(1);
      expect(nn.relu(0.5)).toBe(0.5);
    });

    it('should return 0 for zero', () => {
      nn = new NeuralNetwork([1, 1, 1]);
      expect(nn.relu(0)).toBe(0);
    });
  });
});
