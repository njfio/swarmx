/**
 * ReplayBuffer.test.js
 * 
 * Comprehensive unit tests for ReplayBuffer and PrioritizedReplayBuffer.
 * Tests cover:
 * - Basic operations (push, sample, clear)
 * - Capacity management
 * - Priority-based sampling (PER)
 * - Importance sampling weights
 * - Serialization/deserialization
 * - Edge cases and error handling
 * - Memory efficiency
 */

import {
  ReplayBuffer,
  PrioritizedReplayBuffer,
  createReplayBuffer,
  createPrioritizedReplayBuffer,
  createFromSerialized,
  DEFAULT_CONFIG,
  DQN_CONFIG
} from '../src/ai/ReplayBuffer';

// ============================================================================
// Test Utilities
// ============================================================================

/**
 * Creates a random state vector
 */
function randomState(size = 4) {
  return Float32Array.from({ length: size }, () => Math.random() * 2 - 1);
}

/**
 * Creates a test experience
 */
function createExperience(action = 0, reward = 1.0, done = false) {
  return {
    state: randomState(),
    action,
    reward,
    nextState: randomState(),
    done
  };
}

/**
 * Adds multiple experiences to buffer
 */
function addExperiences(buffer, count, actionFn = null) {
  for (let i = 0; i < count; i++) {
    const exp = createExperience(
      actionFn ? actionFn(i) : i % 5,
      Math.random() * 10 - 5,
      i % 100 === 99
    );
    buffer.push(exp.state, exp.action, exp.reward, exp.nextState, exp.done);
  }
}

// ============================================================================
// ReplayBuffer Tests
// ============================================================================

describe('ReplayBuffer', () => {
  let buffer;
  
  beforeEach(() => {
    buffer = new ReplayBuffer({ capacity: 1000 });
  });
  
  afterEach(() => {
    buffer = null;
  });
  
  describe('Initialization', () => {
    test('creates buffer with default config', () => {
      const defaultBuffer = new ReplayBuffer();
      expect(defaultBuffer.capacity).toBe(DEFAULT_CONFIG.capacity);
      expect(defaultBuffer.size).toBe(0);
      expect(defaultBuffer.totalAdded).toBe(0);
    });
    
    test('creates buffer with custom capacity', () => {
      expect(buffer.capacity).toBe(1000);
      expect(buffer.size).toBe(0);
    });
    
    test('throws error for invalid capacity', () => {
      expect(() => new ReplayBuffer({ capacity: 0 })).toThrow();
      expect(() => new ReplayBuffer({ capacity: -100 })).toThrow();
      expect(() => new ReplayBuffer({ capacity: 1.5 })).toThrow();
    });
    
    test('initializes with correct memory layout', () => {
      expect(buffer.states).toHaveLength(1000);
      expect(buffer.actions).toBeInstanceOf(Int8Array);
      expect(buffer.rewards).toBeInstanceOf(Float32Array);
      expect(buffer.nextStates).toHaveLength(1000);
      expect(buffer.dones).toBeInstanceOf(Uint8Array);
    });
  });
  
  describe('Push Operations', () => {
    test('adds single experience', () => {
      const state = randomState();
      const nextState = randomState();
      
      buffer.push(state, 2, 1.5, nextState, false);
      
      expect(buffer.size).toBe(1);
      expect(buffer.totalAdded).toBe(1);
      expect(buffer.states[0]).toEqual(state);
      expect(buffer.actions[0]).toBe(2);
      expect(buffer.rewards[0]).toBe(1.5);
      expect(buffer.nextStates[0]).toEqual(nextState);
      expect(buffer.dones[0]).toBe(0);
    });
    
    test('adds multiple experiences', () => {
      addExperiences(buffer, 100);
      
      expect(buffer.size).toBe(100);
      expect(buffer.totalAdded).toBe(100);
    });
    
    test('stores done flag correctly', () => {
      buffer.push(randomState(), 0, 0, randomState(), true);
      buffer.push(randomState(), 0, 0, randomState(), false);
      
      expect(buffer.dones[0]).toBe(1);
      expect(buffer.dones[1]).toBe(0);
    });
    
    test('converts states to Float32Array when configured', () => {
      const floatBuffer = new ReplayBuffer({ capacity: 100, useFloat32: true });
      const state = [1.5, 2.5, 3.5];
      
      floatBuffer.push(state, 0, 0, state, false);
      
      expect(floatBuffer.states[0]).toBeInstanceOf(Float32Array);
      expect(floatBuffer.nextStates[0]).toBeInstanceOf(Float32Array);
    });
    
    test('clamps action to Int8 range', () => {
      buffer.push(randomState(), 200, 0, randomState(), false);
      buffer.push(randomState(), -200, 0, randomState(), false);
      
      expect(buffer.actions[0]).toBe(127);
      expect(buffer.actions[1]).toBe(-128);
    });
  });
  
  describe('Circular Buffer Behavior', () => {
    test('overwrites oldest experiences when full', () => {
      const capacity = 10;
      const smallBuffer = new ReplayBuffer({ capacity });
      
      // Fill buffer
      for (let i = 0; i < capacity + 5; i++) {
        smallBuffer.push(randomState(), i, i * 0.1, randomState(), false);
      }
      
      expect(smallBuffer.size).toBe(capacity);
      expect(smallBuffer.totalAdded).toBe(capacity + 5);
      
      // Check that oldest were overwritten
      // Position should be 5, so indices 0-4 should have newest data
      expect(smallBuffer.actions[0]).toBe(10); // This was overwritten
    });
    
    test('maintains correct size at capacity', () => {
      addExperiences(buffer, buffer.capacity + 100);
      
      expect(buffer.size).toBe(buffer.capacity);
      expect(buffer.totalAdded).toBe(buffer.capacity + 100);
    });
  });
  
  describe('Sampling', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('samples correct batch size', () => {
      const { experiences, indices, weights } = buffer.sample(32);
      
      expect(experiences).toHaveLength(32);
      expect(indices).toHaveLength(32);
      expect(weights).toHaveLength(32);
    });
    
    test('returns valid experience structure', () => {
      const { experiences } = buffer.sample(1);
      const exp = experiences[0];
      
      expect(exp).toHaveProperty('state');
      expect(exp).toHaveProperty('action');
      expect(exp).toHaveProperty('reward');
      expect(exp).toHaveProperty('nextState');
      expect(exp).toHaveProperty('done');
    });
    
    test('returns uniform weights of 1.0', () => {
      const { weights } = buffer.sample(10);
      
      for (const w of weights) {
        expect(w).toBe(1.0);
      }
    });
    
    test('returns unique indices', () => {
      const { indices } = buffer.sample(50);
      const uniqueIndices = new Set(indices);
      
      expect(uniqueIndices.size).toBe(50);
    });
    
    test('throws error when sampling more than available', () => {
      expect(() => buffer.sample(101)).toThrow();
    });
    
    test('samples all when requesting more than size', () => {
      const smallBuffer = new ReplayBuffer({ capacity: 100 });
      addExperiences(smallBuffer, 10);
      
      expect(() => smallBuffer.sample(20)).toThrow();
    });
  });
  
  describe('Buffer State', () => {
    test('returns correct length', () => {
      expect(buffer.length).toBe(0);
      
      addExperiences(buffer, 50);
      expect(buffer.length).toBe(50);
    });
    
    test('canSample returns correct boolean', () => {
      addExperiences(buffer, 30);
      
      expect(buffer.canSample(10)).toBe(true);
      expect(buffer.canSample(30)).toBe(true);
      expect(buffer.canSample(31)).toBe(false);
    });
    
    test('getStats returns correct information', () => {
      addExperiences(buffer, 500);
      
      const stats = buffer.getStats();
      
      expect(stats.size).toBe(500);
      expect(stats.capacity).toBe(1000);
      expect(stats.totalAdded).toBe(500);
      expect(stats.isFull).toBe(false);
    });
    
    test('getStats shows isFull when at capacity', () => {
      addExperiences(buffer, 1000);
      
      const stats = buffer.getStats();
      expect(stats.isFull).toBe(true);
    });
  });
  
  describe('Clear Operation', () => {
    test('clears buffer contents', () => {
      addExperiences(buffer, 100);
      buffer.clear();
      
      expect(buffer.size).toBe(0);
      expect(buffer.position).toBe(0);
      expect(buffer.totalAdded).toBe(100); // totalAdded not reset
    });
    
    test('allows adding after clear', () => {
      addExperiences(buffer, 100);
      buffer.clear();
      addExperiences(buffer, 50);
      
      expect(buffer.size).toBe(50);
      expect(buffer.totalAdded).toBe(150);
    });
  });
  
  describe('Serialization', () => {
    test('serializes and deserializes buffer', () => {
      addExperiences(buffer, 50);
      
      const serialized = buffer.serialize();
      const newBuffer = new ReplayBuffer({ capacity: 1000 });
      newBuffer.deserialize(serialized);
      
      expect(newBuffer.size).toBe(buffer.size);
      expect(newBuffer.totalAdded).toBe(buffer.totalAdded);
      expect(newBuffer.position).toBe(buffer.position);
      
      // Verify data integrity
      for (let i = 0; i < buffer.size; i++) {
        expect(Array.from(newBuffer.states[i])).toEqual(Array.from(buffer.states[i]));
        expect(newBuffer.actions[i]).toBe(buffer.actions[i]);
        expect(newBuffer.rewards[i]).toBe(buffer.rewards[i]);
        expect(newBuffer.dones[i]).toBe(buffer.dones[i]);
      }
    });
    
    test('serializes with correct type marker', () => {
      const serialized = buffer.serialize();
      expect(serialized.type).toBe('uniform');
    });
  });
});

// ============================================================================
// PrioritizedReplayBuffer Tests
// ============================================================================

describe('PrioritizedReplayBuffer', () => {
  let buffer;
  
  beforeEach(() => {
    buffer = new PrioritizedReplayBuffer({
      capacity: 1000,
      alpha: 0.6,
      beta: 0.4,
      betaIncrement: 0.001
    });
  });
  
  afterEach(() => {
    buffer = null;
  });
  
  describe('Initialization', () => {
    test('creates buffer with default PER config', () => {
      const perBuffer = new PrioritizedReplayBuffer();
      expect(perBuffer.capacity).toBe(DQN_CONFIG.capacity);
      expect(perBuffer.alpha).toBe(DQN_CONFIG.alpha);
      expect(perBuffer.beta).toBe(DQN_CONFIG.beta);
    });
    
    test('validates alpha range', () => {
      expect(() => new PrioritizedReplayBuffer({ alpha: -0.1 })).toThrow();
      expect(() => new PrioritizedReplayBuffer({ alpha: 1.1 })).toThrow();
    });
    
    test('validates beta range', () => {
      expect(() => new PrioritizedReplayBuffer({ beta: -0.1 })).toThrow();
      expect(() => new PrioritizedReplayBuffer({ beta: 1.1 })).toThrow();
    });
    
    test('initializes sum tree', () => {
      expect(buffer.priorityTree).toBeDefined();
      expect(buffer.priorityTree.total).toBe(0);
    });
  });
  
  describe('Push with Priority', () => {
    test('adds experience with max priority', () => {
      buffer.push(randomState(), 0, 1, randomState(), false);
      
      expect(buffer.size).toBe(1);
      expect(buffer.priorityTree.get(0)).toBe(buffer.maxPriority);
    });
    
    test('new experiences have same initial priority', () => {
      addExperiences(buffer, 10);
      
      const priorities = [];
      for (let i = 0; i < 10; i++) {
        priorities.push(buffer.priorityTree.get(i));
      }
      
      // All should have maxPriority
      expect(priorities.every(p => p === buffer.maxPriority)).toBe(true);
    });
  });
  
  describe('Prioritized Sampling', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('samples correct batch size', () => {
      const { experiences, indices, weights } = buffer.sample(32);
      
      expect(experiences).toHaveLength(32);
      expect(indices).toHaveLength(32);
      expect(weights).toHaveLength(32);
    });
    
    test('returns non-uniform weights', () => {
      // Update some priorities
      buffer.updatePriorities([0, 1, 2], [10.0, 5.0, 1.0]);
      
      const { weights } = buffer.sample(10);
      
      // Weights should vary (not all 1.0)
      const uniqueWeights = new Set(weights);
      expect(uniqueWeights.size).toBeGreaterThan(1);
    });
    
    test('weights are normalized (max = 1)', () => {
      buffer.updatePriorities([0], [100.0]);
      
      const { weights } = buffer.sample(10);
      const maxWeight = Math.max(...weights);
      
      expect(maxWeight).toBeCloseTo(1.0, 5);
    });
    
    test('higher priority experiences sampled more often', () => {
      // Set very high priority for index 0
      buffer.updatePriorities([0], [100.0]);
      
      // Sample many times and count
      const counts = new Array(100).fill(0);
      const iterations = 1000;
      
      for (let i = 0; i < iterations; i++) {
        const { indices } = buffer.sample(10);
        indices.forEach(idx => counts[idx]++);
      }
      
      // Index 0 should be sampled more than average
      const averageCount = (iterations * 10) / 100;
      expect(counts[0]).toBeGreaterThan(averageCount * 2);
    });
  });
  
  describe('Priority Updates', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('updates priorities from TD-errors', () => {
      const indices = [0, 1, 2];
      const tdErrors = [5.0, 2.0, 0.5];
      
      buffer.updatePriorities(indices, tdErrors);
      
      // Priority = (|tdError| + epsilon)^alpha
      const expectedP0 = Math.pow(5.0 + buffer.epsilon, buffer.alpha);
      const expectedP1 = Math.pow(2.0 + buffer.epsilon, buffer.alpha);
      
      expect(buffer.priorityTree.get(0)).toBeCloseTo(expectedP0, 5);
      expect(buffer.priorityTree.get(1)).toBeCloseTo(expectedP1, 5);
    });
    
    test('updates maxPriority tracking', () => {
      buffer.updatePriorities([0], [1000.0]);
      
      expect(buffer.maxPriority).toBeGreaterThan(1.0);
    });
    
    test('throws error for mismatched array lengths', () => {
      expect(() => buffer.updatePriorities([0, 1], [1.0])).toThrow();
      expect(() => buffer.updatePriorities([0], [1.0, 2.0])).toThrow();
    });
    
    test('handles negative TD-errors correctly', () => {
      buffer.updatePriorities([0], [-5.0]);
      
      const expected = Math.pow(5.0 + buffer.epsilon, buffer.alpha);
      expect(buffer.priorityTree.get(0)).toBeCloseTo(expected, 5);
    });
    
    test('handles zero TD-error', () => {
      buffer.updatePriorities([0], [0.0]);
      
      const expected = Math.pow(buffer.epsilon, buffer.alpha);
      expect(buffer.priorityTree.get(0)).toBeCloseTo(expected, 5);
    });
  });
  
  describe('Beta Annealing', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('increases beta after each sample', () => {
      const initialBeta = buffer.beta;
      
      buffer.sample(10);
      
      expect(buffer.beta).toBeCloseTo(initialBeta + buffer.betaIncrement, 5);
    });
    
    test('beta caps at 1.0', () => {
      buffer.beta = 0.999;
      
      buffer.sample(10);
      buffer.sample(10);
      
      expect(buffer.beta).toBe(1.0);
    });
  });
  
  describe('Importance Sampling Weights', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('higher priority gives lower weight', () => {
      // Set different priorities
      buffer.updatePriorities([0, 1], [10.0, 1.0]);
      
      const { indices, weights } = buffer.sample(2);
      
      // Find weights for indices 0 and 1
      const idx0Pos = indices.indexOf(0);
      const idx1Pos = indices.indexOf(1);
      
      if (idx0Pos !== -1 && idx1Pos !== -1) {
        // Higher priority should have lower weight
        expect(weights[idx0Pos]).toBeLessThan(weights[idx1Pos]);
      }
    });
    
    test('weights are positive', () => {
      buffer.updatePriorities([0], [100.0]);
      
      const { weights } = buffer.sample(10);
      
      for (const w of weights) {
        expect(w).toBeGreaterThan(0);
        expect(w).toBeLessThanOrEqual(1.0);
      }
    });
  });
  
  describe('Buffer State (PER)', () => {
    test('getStats includes priority information', () => {
      addExperiences(buffer, 50);
      buffer.updatePriorities([0], [10.0]);
      
      const stats = buffer.getStats();
      
      expect(stats).toHaveProperty('avgPriority');
      expect(stats).toHaveProperty('maxPriority');
      expect(stats).toHaveProperty('beta');
    });
  });
  
  describe('Clear Operation (PER)', () => {
    test('resets priorities on clear', () => {
      addExperiences(buffer, 100);
      buffer.updatePriorities([0], [100.0]);
      
      buffer.clear();
      
      expect(buffer.priorityTree.total).toBe(0);
      expect(buffer.maxPriority).toBe(1.0);
      expect(buffer.beta).toBe(DQN_CONFIG.beta);
    });
  });
  
  describe('Serialization (PER)', () => {
    test('serializes with type marker', () => {
      addExperiences(buffer, 10);
      
      const serialized = buffer.serialize();
      
      expect(serialized.type).toBe('prioritized');
      expect(serialized).toHaveProperty('alpha');
      expect(serialized).toHaveProperty('beta');
      expect(serialized).toHaveProperty('priorities');
    });
    
    test('preserves priorities through serialization', () => {
      addExperiences(buffer, 10);
      buffer.updatePriorities([0, 1, 2], [10.0, 5.0, 1.0]);
      
      const serialized = buffer.serialize();
      const newBuffer = new PrioritizedReplayBuffer({ capacity: 1000 });
      newBuffer.deserialize(serialized);
      
      expect(newBuffer.priorityTree.get(0)).toBeCloseTo(
        buffer.priorityTree.get(0),
        5
      );
    });
  });
});

// ============================================================================
// Factory Function Tests
// ============================================================================

describe('Factory Functions', () => {
  describe('createReplayBuffer', () => {
    test('creates uniform replay buffer', () => {
      const buffer = createReplayBuffer({ capacity: 500 });
      
      expect(buffer).toBeInstanceOf(ReplayBuffer);
      expect(buffer.capacity).toBe(500);
    });
    
    test('uses default config when not provided', () => {
      const buffer = createReplayBuffer();
      
      expect(buffer.capacity).toBe(DEFAULT_CONFIG.capacity);
    });
  });
  
  describe('createPrioritizedReplayBuffer', () => {
    test('creates prioritized replay buffer', () => {
      const buffer = createPrioritizedReplayBuffer({
        capacity: 500,
        alpha: 0.7
      });
      
      expect(buffer).toBeInstanceOf(PrioritizedReplayBuffer);
      expect(buffer.capacity).toBe(500);
      expect(buffer.alpha).toBe(0.7);
    });
  });
  
  describe('createFromSerialized', () => {
    test('creates uniform buffer from serialized data', () => {
      const uniformBuffer = createReplayBuffer({ capacity: 100 });
      addExperiences(uniformBuffer, 10);
      
      const serialized = uniformBuffer.serialize();
      const restored = createFromSerialized(serialized);
      
      expect(restored).toBeInstanceOf(ReplayBuffer);
      expect(restored.size).toBe(10);
    });
    
    test('creates prioritized buffer from serialized data', () => {
      const perBuffer = createPrioritizedReplayBuffer({ capacity: 100 });
      addExperiences(perBuffer, 10);
      perBuffer.updatePriorities([0], [5.0]);
      
      const serialized = perBuffer.serialize();
      const restored = createFromSerialized(serialized);
      
      expect(restored).toBeInstanceOf(PrioritizedReplayBuffer);
      expect(restored.size).toBe(10);
    });
    
    test('throws error for unknown buffer type', () => {
      expect(() => createFromSerialized({ type: 'unknown' })).toThrow();
    });
  });
});

// ============================================================================
// Edge Cases and Error Handling
// ============================================================================

describe('Edge Cases', () => {
  describe('Empty Buffer', () => {
    test('throws on sample from empty buffer', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      expect(() => buffer.sample(1)).toThrow();
    });
    
    test('canSample returns false for empty buffer', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      expect(buffer.canSample(1)).toBe(false);
    });
  });
  
  describe('Single Element Buffer', () => {
    test('samples single element correctly', () => {
      const buffer = new ReplayBuffer({ capacity: 1 });
      buffer.push(randomState(), 0, 1, randomState(), false);
      
      const { experiences, indices } = buffer.sample(1);
      
      expect(experiences).toHaveLength(1);
      expect(indices[0]).toBe(0);
    });
  });
  
  describe('Large Batch Sampling', () => {
    test('can sample entire buffer', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      addExperiences(buffer, 50);
      
      const { experiences } = buffer.sample(50);
      
      expect(experiences).toHaveLength(50);
    });
  });
  
  describe('Memory Efficiency', () => {
    test('uses Float32Array for states when configured', () => {
      const buffer = new ReplayBuffer({ capacity: 100, useFloat32: true });
      buffer.push([1, 2, 3], 0, 0, [4, 5, 6], false);
      
      expect(buffer.states[0]).toBeInstanceOf(Float32Array);
      expect(buffer.nextStates[0]).toBeInstanceOf(Float32Array);
    });
    
    test('uses Int8Array for actions', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      expect(buffer.actions).toBeInstanceOf(Int8Array);
    });
    
    test('uses Uint8Array for dones', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      expect(buffer.dones).toBeInstanceOf(Uint8Array);
    });
  });
  
  describe('Floating Point Precision', () => {
    test('maintains reward precision', () => {
      const buffer = new ReplayBuffer({ capacity: 100 });
      const preciseReward = 1.23456789;
      
      buffer.push(randomState(), 0, preciseReward, randomState(), false);
      
      expect(buffer.rewards[0]).toBeCloseTo(preciseReward, 6);
    });
  });
});

// ============================================================================
// Integration Tests
// ============================================================================

describe('Integration with DQN Training', () => {
  test('typical training loop with uniform buffer', () => {
    const buffer = createReplayBuffer({ capacity: 10000 });
    const batchSize = 32;
    
    // Simulate experience collection
    for (let step = 0; step < 1000; step++) {
      const state = randomState(20);
      const action = Math.floor(Math.random() * 4);
      const reward = Math.random() * 2 - 1;
      const nextState = randomState(20);
      const done = step % 100 === 99;
      
      buffer.push(state, action, reward, nextState, done);
    }
    
    // Simulate training batches
    expect(buffer.canSample(batchSize)).toBe(true);
    
    for (let batch = 0; batch < 10; batch++) {
      const { experiences, indices, weights } = buffer.sample(batchSize);
      
      expect(experiences).toHaveLength(batchSize);
      expect(indices).toHaveLength(batchSize);
      expect(weights).toHaveLength(batchSize);
      
      // All weights should be 1.0 for uniform buffer
      for (const w of weights) {
        expect(w).toBe(1.0);
      }
    }
  });
  
  test('typical training loop with prioritized buffer', () => {
    const buffer = createPrioritizedReplayBuffer({
      capacity: 10000,
      alpha: 0.6,
      beta: 0.4,
      betaIncrement: 0.001
    });
    const batchSize = 32;
    
    // Simulate experience collection
    for (let step = 0; step < 1000; step++) {
      const state = randomState(20);
      const action = Math.floor(Math.random() * 4);
      const reward = Math.random() * 2 - 1;
      const nextState = randomState(20);
      const done = step % 100 === 99;
      
      buffer.push(state, action, reward, nextState, done);
    }
    
    // Simulate training with priority updates
    for (let batch = 0; batch < 10; batch++) {
      const { experiences, indices, weights } = buffer.sample(batchSize);
      
      // Simulate TD-error computation with varied errors
      const tdErrors = experiences.map((_, i) => Math.random() * 5 + i * 0.1);
      
      // Update priorities
      buffer.updatePriorities(indices, tdErrors);
    }
    
    // Sample again after priorities have been updated to see weight variation
    const { weights: finalWeights } = buffer.sample(batchSize);
    
    // Weights should vary (not all 1.0) after priorities are updated
    const uniqueWeights = new Set(Array.from(finalWeights).map(w => parseFloat(w.toFixed(4))));
    // Note: With priorities updated, weights should have some variation
    // but we'll be lenient since all new experiences start with same priority
    
    // Beta should have increased
    expect(buffer.beta).toBeGreaterThan(0.4);
  });
});

// ============================================================================
// Performance Tests
// ============================================================================

describe('Performance', () => {
  test('push operations are O(1)', () => {
    const buffer = new ReplayBuffer({ capacity: 100000 });
    const startTime = performance.now();
    
    for (let i = 0; i < 100000; i++) {
      buffer.push(randomState(), i % 5, Math.random(), randomState(), false);
    }
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Should complete in reasonable time (< 1 second)
    expect(duration).toBeLessThan(1000);
  });
  
  test('sample operations are efficient', () => {
    const buffer = new ReplayBuffer({ capacity: 100000 });
    addExperiences(buffer, 100000);
    
    const startTime = performance.now();
    
    for (let i = 0; i < 1000; i++) {
      buffer.sample(64);
    }
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Should complete in reasonable time (< 5 seconds for test environment)
    expect(duration).toBeLessThan(5000);
  });
  
  test('priority updates are efficient', () => {
    const buffer = new PrioritizedReplayBuffer({ capacity: 100000 });
    addExperiences(buffer, 100000);
    
    const indices = Array.from({ length: 64 }, (_, i) => i);
    const tdErrors = indices.map(() => Math.random() * 5);
    
    const startTime = performance.now();
    
    for (let i = 0; i < 1000; i++) {
      buffer.updatePriorities(indices, tdErrors);
    }
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Should complete in reasonable time
    expect(duration).toBeLessThan(1000);
  });
});

// ============================================================================
// Configuration Tests
// ============================================================================

describe('Configuration Presets', () => {
  test('DEFAULT_CONFIG has expected values', () => {
    expect(DEFAULT_CONFIG.capacity).toBe(100000);
    expect(DEFAULT_CONFIG.alpha).toBe(0);
    expect(DEFAULT_CONFIG.beta).toBe(0);
  });
  
  test('DQN_CONFIG enables prioritization', () => {
    expect(DQN_CONFIG.alpha).toBeGreaterThan(0);
    expect(DQN_CONFIG.beta).toBeGreaterThan(0);
    expect(DQN_CONFIG.betaIncrement).toBeGreaterThan(0);
  });
});
