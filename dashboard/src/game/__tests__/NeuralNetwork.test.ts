import { describe, it, expect, beforeEach } from 'vitest';
import { 
  NeuralNetwork, 
  ExperienceReplay, 
  AIMetricsTracker,
  createDefaultAIStats,
  type Experience 
} from '../NeuralNetwork';

describe('NeuralNetwork', () => {
  let network: NeuralNetwork;

  beforeEach(() => {
    network = new NeuralNetwork(128, 64, 8);
  });

  describe('constructor', () => {
    it('should create a network with correct architecture', () => {
      const arch = network.getArchitecture();
      expect(arch.inputSize).toBe(128);
      expect(arch.hiddenSize).toBe(64);
      expect(arch.outputSize).toBe(8);
    });

    it('should initialize weights with non-zero values', () => {
      const weights = network.getWeights();
      const hasNonZeroWeights = weights.weightsIH.some(row => 
        row.some(w => w !== 0)
      );
      expect(hasNonZeroWeights).toBe(true);
    });
  });

  describe('forward', () => {
    it('should return correct number of outputs', () => {
      const input = new Array(128).fill(0);
      const output = network.forward(input);
      expect(output.length).toBe(8);
    });

    it('should handle input size mismatch by padding', () => {
      const shortInput = new Array(50).fill(0.5);
      const output = network.forward(shortInput);
      expect(output.length).toBe(8);
    });

    it('should handle oversized input by truncating', () => {
      const longInput = new Array(200).fill(0.5);
      const output = network.forward(longInput);
      expect(output.length).toBe(8);
    });

    it('should not return NaN values', () => {
      const input = new Array(128).fill(0).map(() => Math.random() * 2 - 1);
      const output = network.forward(input);
      output.forEach(val => {
        expect(isNaN(val)).toBe(false);
        expect(isFinite(val)).toBe(true);
      });
    });

    it('should produce different outputs for different inputs', () => {
      const input1 = new Array(128).fill(0);
      const input2 = new Array(128).fill(1);
      const output1 = network.forward(input1);
      const output2 = network.forward(input2);
      expect(output1).not.toEqual(output2);
    });
  });

  describe('train', () => {
    it('should update weights after training', () => {
      const input = new Array(128).fill(0).map(() => Math.random());
      const target = new Array(8).fill(0).map(() => Math.random());
      
      const weightsBefore = network.getWeights();
      network.train(input, target);
      const weightsAfter = network.getWeights();
      
      // Weights should have changed
      const weightsChanged = weightsBefore.weightsIH.some((row, i) =>
        row.some((w, j) => w !== weightsAfter.weightsIH[i][j])
      );
      expect(weightsChanged).toBe(true);
    });

    it('should not produce NaN weights after training', () => {
      const input = new Array(128).fill(0.5);
      const target = new Array(8).fill(0.5);
      
      for (let i = 0; i < 100; i++) {
        network.train(input, target);
      }
      
      const weights = network.getWeights();
      weights.weightsIH.forEach(row => {
        row.forEach(w => {
          expect(isNaN(w)).toBe(false);
        });
      });
    });
  });

  describe('trainOnBatch', () => {
    it('should return average loss', () => {
      const targetNetwork = new NeuralNetwork(128, 64, 8);
      targetNetwork.copyWeightsFrom(network);
      
      const experiences: Experience[] = [
        {
          state: new Array(128).fill(0).map(() => Math.random()),
          action: 0,
          reward: 1,
          nextState: new Array(128).fill(0).map(() => Math.random()),
          done: false
        },
        {
          state: new Array(128).fill(0).map(() => Math.random()),
          action: 1,
          reward: -1,
          nextState: new Array(128).fill(0).map(() => Math.random()),
          done: true
        }
      ];
      
      const loss = network.trainOnBatch(experiences, targetNetwork);
      expect(typeof loss).toBe('number');
      expect(loss).toBeGreaterThanOrEqual(0);
    });

    it('should handle empty batch', () => {
      const targetNetwork = new NeuralNetwork(128, 64, 8);
      const loss = network.trainOnBatch([], targetNetwork);
      expect(loss).toBe(0);
    });
  });

  describe('softUpdate', () => {
    it('should update weights toward source network', () => {
      const source = new NeuralNetwork(128, 64, 8);
      const originalWeights = network.getWeights();
      const sourceWeights = source.getWeights();
      
      network.softUpdate(source, 0.5);
      const updatedWeights = network.getWeights();
      
      // Check that weights moved toward source
      const expected = 0.5 * sourceWeights.weightsIH[0][0] + 
                      0.5 * originalWeights.weightsIH[0][0];
      expect(updatedWeights.weightsIH[0][0]).toBeCloseTo(expected, 5);
    });
  });

  describe('copyWeightsFrom', () => {
    it('should copy all weights from source', () => {
      const source = new NeuralNetwork(128, 64, 8);
      network.copyWeightsFrom(source);
      
      const networkWeights = network.getWeights();
      const sourceWeights = source.getWeights();
      
      expect(networkWeights.weightsIH).toEqual(sourceWeights.weightsIH);
      expect(networkWeights.weightsHO).toEqual(sourceWeights.weightsHO);
      expect(networkWeights.biasH).toEqual(sourceWeights.biasH);
      expect(networkWeights.biasO).toEqual(sourceWeights.biasO);
    });
  });

  describe('clone', () => {
    it('should create an independent copy', () => {
      const clone = network.clone();
      
      // Modify original
      const input = new Array(128).fill(0.5);
      const target = new Array(8).fill(0.5);
      network.train(input, target);
      
      // Clone should be unchanged
      const originalOutput = network.forward(input);
      const cloneOutput = clone.forward(input);
      
      expect(originalOutput).not.toEqual(cloneOutput);
    });
  });

  describe('mutate', () => {
    it('should modify some weights', () => {
      const originalWeights = network.getWeights();
      network.mutate(0.5); // High mutation rate for testing
      const mutatedWeights = network.getWeights();
      
      const hasChanges = originalWeights.weightsIH.some((row, i) =>
        row.some((w, j) => w !== mutatedWeights.weightsIH[i][j])
      );
      expect(hasChanges).toBe(true);
    });
  });

  describe('serialization', () => {
    it('should export and import weights correctly', () => {
      const exported = network.exportWeights();
      const newNetwork = new NeuralNetwork(128, 64, 8);
      const success = newNetwork.importWeights(exported);
      
      expect(success).toBe(true);
      
      const input = new Array(128).fill(0.5);
      const originalOutput = network.forward(input);
      const importedOutput = newNetwork.forward(input);
      
      expect(importedOutput).toEqual(originalOutput);
    });

    it('should reject mismatched architecture on import', () => {
      const exported = network.exportWeights();
      const smallerNetwork = new NeuralNetwork(64, 32, 4);
      const success = smallerNetwork.importWeights(exported);
      
      expect(success).toBe(false);
    });
  });

  describe('hyperparameters', () => {
    it('should allow setting learning rate', () => {
      network.setLearningRate(0.01);
      // No error should be thrown
    });

    it('should allow setting gamma', () => {
      network.setGamma(0.99);
      expect(network.getGamma()).toBe(0.99);
    });

    it('should clamp gamma to valid range', () => {
      network.setGamma(1.5);
      expect(network.getGamma()).toBeLessThanOrEqual(1);
      
      network.setGamma(-0.5);
      expect(network.getGamma()).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('ExperienceReplay', () => {
  let buffer: ExperienceReplay;

  beforeEach(() => {
    buffer = new ExperienceReplay(100);
  });

  describe('add', () => {
    it('should add experience to buffer', () => {
      const exp: Experience = {
        state: [1, 2, 3],
        action: 0,
        reward: 1,
        nextState: [4, 5, 6],
        done: false
      };
      
      buffer.add(exp);
      expect(buffer.size()).toBe(1);
    });

    it('should respect max size', () => {
      for (let i = 0; i < 150; i++) {
        buffer.add({
          state: [i],
          action: 0,
          reward: 0,
          nextState: [i + 1],
          done: false
        });
      }
      
      expect(buffer.size()).toBe(100);
    });
  });

  describe('sample', () => {
    it('should return requested number of samples', () => {
      for (let i = 0; i < 50; i++) {
        buffer.add({
          state: [i],
          action: 0,
          reward: 0,
          nextState: [i + 1],
          done: false
        });
      }
      
      const samples = buffer.sample(10);
      expect(samples.length).toBe(10);
    });

    it('should return all items if batch size exceeds buffer', () => {
      for (let i = 0; i < 5; i++) {
        buffer.add({
          state: [i],
          action: 0,
          reward: 0,
          nextState: [i + 1],
          done: false
        });
      }
      
      const samples = buffer.sample(10);
      expect(samples.length).toBe(5);
    });

    it('should return empty array for empty buffer', () => {
      const samples = buffer.sample(10);
      expect(samples.length).toBe(0);
    });
  });

  describe('clear', () => {
    it('should remove all experiences', () => {
      buffer.add({
        state: [1],
        action: 0,
        reward: 0,
        nextState: [2],
        done: false
      });
      
      buffer.clear();
      expect(buffer.size()).toBe(0);
    });
  });

  describe('getAll', () => {
    it('should return copy of all experiences', () => {
      const exp: Experience = {
        state: [1, 2, 3],
        action: 0,
        reward: 1,
        nextState: [4, 5, 6],
        done: false
      };
      
      buffer.add(exp);
      const all = buffer.getAll();
      
      expect(all.length).toBe(1);
      expect(all[0]).toEqual(exp);
      
      // Verify it's a copy of the array (not same reference)
      expect(all).not.toBe(buffer.getAll());
      
      // Note: Experience objects inside are still references (shallow copy)
      // This is expected behavior for performance
    });
  });
});

describe('AIMetricsTracker', () => {
  let tracker: AIMetricsTracker;

  beforeEach(() => {
    tracker = new AIMetricsTracker();
  });

  describe('initialization', () => {
    it('should have default stats', () => {
      const stats = tracker.getStats();
      expect(stats.generation).toBe(1);
      expect(stats.bestScore).toBe(0);
      expect(stats.gamesPlayed).toBe(0);
      expect(stats.explorationRate).toBe(0.3);
    });
  });

  describe('addScore', () => {
    it('should update best score', () => {
      tracker.addScore(100);
      tracker.addScore(200);
      tracker.addScore(150);
      
      const stats = tracker.getStats();
      expect(stats.bestScore).toBe(200);
      expect(stats.lastScore).toBe(150);
    });

    it('should calculate average score', () => {
      tracker.addScore(100);
      tracker.addScore(200);
      tracker.addScore(300);
      
      const stats = tracker.getStats();
      expect(stats.averageScore).toBe(200);
    });

    it('should maintain score history', () => {
      for (let i = 0; i < 150; i++) {
        tracker.addScore(i);
      }
      
      const stats = tracker.getStats();
      expect(stats.scoreHistory.length).toBeLessThanOrEqual(100);
    });
  });

  describe('addLoss', () => {
    it('should track loss history', () => {
      tracker.addLoss(0.5);
      tracker.addLoss(0.3);
      tracker.addLoss(0.1);
      
      const stats = tracker.getStats();
      expect(stats.averageLoss).toBeCloseTo(0.3, 2);
    });
  });

  describe('addReward', () => {
    it('should accumulate total reward', () => {
      tracker.addReward(10);
      tracker.addReward(20);
      tracker.addReward(30);
      
      const stats = tracker.getStats();
      expect(stats.totalReward).toBe(60);
      expect(stats.lastReward).toBe(30);
    });
  });

  describe('recordAction', () => {
    it('should track action distribution', () => {
      tracker.recordAction(0);
      tracker.recordAction(0);
      tracker.recordAction(1);
      
      const stats = tracker.getStats();
      expect(stats.actionDistribution[0]).toBe(2);
      expect(stats.actionDistribution[1]).toBe(1);
    });

    it('should handle invalid action indices', () => {
      tracker.recordAction(-1);
      tracker.recordAction(10);
      // Should not throw
    });
  });

  describe('getActionEntropy', () => {
    it('should return 0 for single action', () => {
      tracker.recordAction(0);
      tracker.recordAction(0);
      tracker.recordAction(0);
      
      const entropy = tracker.getActionEntropy();
      expect(entropy).toBe(0);
    });

    it('should return 1 for uniform distribution', () => {
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 10; j++) {
          tracker.recordAction(i);
        }
      }
      
      const entropy = tracker.getActionEntropy();
      expect(entropy).toBeCloseTo(1, 1);
    });
  });

  describe('getNormalizedActionDistribution', () => {
    it('should return normalized distribution', () => {
      tracker.recordAction(0);
      tracker.recordAction(0);
      tracker.recordAction(1);
      
      const dist = tracker.getNormalizedActionDistribution();
      const sum = dist.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 5);
    });

    it('should return zeros for no actions', () => {
      const dist = tracker.getNormalizedActionDistribution();
      expect(dist.every(d => d === 0)).toBe(true);
    });
  });

  describe('incrementGamesPlayed', () => {
    it('should increment games and generation', () => {
      tracker.incrementGamesPlayed();
      tracker.incrementGamesPlayed();
      
      const stats = tracker.getStats();
      expect(stats.gamesPlayed).toBe(2);
      expect(stats.generation).toBe(3); // Started at 1
    });
  });

  describe('setExplorationRate', () => {
    it('should update exploration rate', () => {
      tracker.setExplorationRate(0.15);
      const stats = tracker.getStats();
      expect(stats.explorationRate).toBe(0.15);
    });
  });

  describe('reset', () => {
    it('should reset all stats to defaults', () => {
      tracker.addScore(100);
      tracker.incrementGamesPlayed();
      tracker.setExplorationRate(0.1);
      
      tracker.reset();
      
      const stats = tracker.getStats();
      expect(stats.bestScore).toBe(0);
      expect(stats.gamesPlayed).toBe(0);
      expect(stats.explorationRate).toBe(0.3);
    });
  });

  describe('improvement rate', () => {
    it('should calculate improvement rate', () => {
      // Add enough scores for calculation
      for (let i = 0; i < 25; i++) {
        tracker.addScore(i * 10);
      }
      
      const stats = tracker.getStats();
      expect(stats.improvementRate).toBeGreaterThan(0);
    });
  });

  describe('convergence score', () => {
    it('should calculate convergence score', () => {
      // Add consistent scores (low variance)
      for (let i = 0; i < 25; i++) {
        tracker.addScore(100);
      }
      
      const stats = tracker.getStats();
      expect(stats.convergenceScore).toBeGreaterThan(0.5);
    });
  });
});

describe('createDefaultAIStats', () => {
  it('should create stats with default values', () => {
    const stats = createDefaultAIStats();
    
    expect(stats.generation).toBe(1);
    expect(stats.bestScore).toBe(0);
    expect(stats.gamesPlayed).toBe(0);
    expect(stats.explorationRate).toBe(0.3);
    expect(stats.actionDistribution.length).toBe(8);
    expect(stats.scoreHistory).toEqual([]);
    expect(stats.lossHistory).toEqual([]);
    expect(stats.rewardHistory).toEqual([]);
  });
});
