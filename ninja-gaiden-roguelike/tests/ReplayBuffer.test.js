/**
 * ReplayBuffer.test.js
 * 
 * Comprehensive unit tests for optimized ReplayBuffer and PrioritizedReplayBuffer.
 * Tests cover:
 * - Basic operations (push, sample, clear)
 * - Capacity management with contiguous memory layout
 * - Priority-based sampling (PER) with SumTree
 * - Importance sampling weights
 * - Serialization/deserialization
 * - Edge cases and error handling
 * - Memory efficiency with object pooling
 * - Batch operations performance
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

/** State size for testing */
const STATE_SIZE = 8;

/**
 * Creates a random state vector
 */
function randomState(size = STATE_SIZE) {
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

/**
 * Extracts a single state from batched states array
 */
function getStateFromBatch(batchStates, index, stateSize) {
  const offset = index * stateSize;
  return batchStates.subarray(offset, offset + stateSize);
}

/**
 * Compares two Float32Arrays for equality
 */
function arraysEqual(a, b, tolerance = 1e-6) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > tolerance) return false;
  }
  return true;
}

// ============================================================================
// ReplayBuffer Tests
// ============================================================================

describe('ReplayBuffer', () => {
  let buffer;
  
  beforeEach(() => {
    buffer = new ReplayBuffer({ capacity: 1000, stateSize: STATE_SIZE });
  });
  
  afterEach(() => {
    buffer = null;
  });
  
  describe('Initialization', () => {
    test('creates buffer with default config', () => {
      const defaultBuffer = new ReplayBuffer({ stateSize: STATE_SIZE });
      expect(defaultBuffer.capacity).toBe(DEFAULT_CONFIG.capacity);
      expect(defaultBuffer.stateSize).toBe(STATE_SIZE);
      expect(defaultBuffer.size).toBe(0);
      expect(defaultBuffer.totalAdded).toBe(0);
    });
    
    test('creates buffer with custom capacity and stateSize', () => {
      expect(buffer.capacity).toBe(1000);
      expect(buffer.stateSize).toBe(STATE_SIZE);
      expect(buffer.size).toBe(0);
    });
    
    test('throws error for invalid capacity in debug mode', () => {
      // Note: Validation only happens in debug mode
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => new ReplayBuffer({ capacity: 0, stateSize: STATE_SIZE })).toThrow();
      expect(() => new ReplayBuffer({ capacity: -100, stateSize: STATE_SIZE })).toThrow();
      expect(() => new ReplayBuffer({ capacity: 1.5, stateSize: STATE_SIZE })).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
    
    test('throws error for invalid stateSize in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => new ReplayBuffer({ capacity: 100, stateSize: 0 })).toThrow();
      expect(() => new ReplayBuffer({ capacity: 100, stateSize: -5 })).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
    
    test('initializes with contiguous memory layout', () => {
      expect(buffer.pool).toBeDefined();
      expect(buffer.pool.states).toBeInstanceOf(Float32Array);
      expect(buffer.pool.nextStates).toBeInstanceOf(Float32Array);
      expect(buffer.pool.actions).toBeInstanceOf(Int8Array);
      expect(buffer.pool.rewards).toBeInstanceOf(Float32Array);
      expect(buffer.pool.dones).toBeInstanceOf(Uint8Array);
      
      // Check sizes
      expect(buffer.pool.states.length).toBe(1000 * STATE_SIZE);
      expect(buffer.pool.nextStates.length).toBe(1000 * STATE_SIZE);
      expect(buffer.pool.actions.length).toBe(1000);
      expect(buffer.pool.rewards.length).toBe(1000);
      expect(buffer.pool.dones.length).toBe(1000);
    });
  });
  
  describe('Push Operations', () => {
    test('adds single experience', () => {
      const state = randomState();
      const nextState = randomState();
      
      buffer.push(state, 2, 1.5, nextState, false);
      
      expect(buffer.size).toBe(1);
      expect(buffer.totalAdded).toBe(1);
      
      // Verify state was stored correctly
      const storedState = buffer.pool.getState(0);
      expect(arraysEqual(storedState, state)).toBe(true);
      expect(buffer.pool.getAction(0)).toBe(2);
      expect(buffer.pool.getReward(0)).toBe(1.5);
      expect(buffer.pool.getDone(0)).toBe(false);
    });
    
    test('adds multiple experiences', () => {
      addExperiences(buffer, 100);
      
      expect(buffer.size).toBe(100);
      expect(buffer.totalAdded).toBe(100);
    });
    
    test('stores done flag correctly', () => {
      buffer.push(randomState(), 0, 0, randomState(), true);
      buffer.push(randomState(), 0, 0, randomState(), false);
      
      expect(buffer.pool.getDone(0)).toBe(true);
      expect(buffer.pool.getDone(1)).toBe(false);
    });
    
    test('clamps action to Int8 range', () => {
      buffer.push(randomState(), 200, 0, randomState(), false);
      buffer.push(randomState(), -200, 0, randomState(), false);
      
      expect(buffer.pool.getAction(0)).toBe(127);
      expect(buffer.pool.getAction(1)).toBe(-128);
    });
    
    test('throws on state size mismatch in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      const wrongSizeState = new Float32Array(STATE_SIZE + 5);
      expect(() => buffer.push(wrongSizeState, 0, 0, randomState(), false)).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
  });
  
  describe('Circular Buffer Behavior', () => {
    test('overwrites oldest experiences when full', () => {
      const capacity = 10;
      const smallBuffer = new ReplayBuffer({ capacity, stateSize: STATE_SIZE });
      
      // Fill buffer
      for (let i = 0; i < capacity + 5; i++) {
        smallBuffer.push(randomState(), i, i * 0.1, randomState(), false);
      }
      
      expect(smallBuffer.size).toBe(capacity);
      expect(smallBuffer.totalAdded).toBe(capacity + 5);
      
      // Position should be 5, so indices 0-4 have newer data
      expect(smallBuffer.pool.getAction(0)).toBe(10);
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
      const batch = buffer.sample(32);
      
      // Check batch arrays have correct size
      expect(batch.states.length).toBe(32 * STATE_SIZE);
      expect(batch.actions.length).toBe(32);
      expect(batch.rewards.length).toBe(32);
      expect(batch.nextStates.length).toBe(32 * STATE_SIZE);
      expect(batch.dones.length).toBe(32);
      expect(batch.indices.length).toBe(32);
      expect(batch.weights.length).toBe(32);
    });
    
    test('returns batched arrays instead of individual experiences', () => {
      const batch = buffer.sample(1);
      
      // Should return batched arrays, not individual experience objects
      expect(batch.states).toBeInstanceOf(Float32Array);
      expect(batch.actions).toBeInstanceOf(Int8Array);
      expect(batch.rewards).toBeInstanceOf(Float32Array);
      expect(batch.nextStates).toBeInstanceOf(Float32Array);
      expect(batch.dones).toBeInstanceOf(Uint8Array);
    });
    
    test('returns uniform weights of 1.0', () => {
      const { weights } = buffer.sample(10);
      
      for (let i = 0; i < weights.length; i++) {
        expect(weights[i]).toBe(1.0);
      }
    });
    
    test('returns unique indices', () => {
      const { indices } = buffer.sample(50);
      const uniqueIndices = new Set(indices);
      
      expect(uniqueIndices.size).toBe(50);
    });
    
    test('reuses batch arrays across sample calls', () => {
      const batch1 = buffer.sample(10);
      const batch2 = buffer.sample(10);
      
      // Arrays should be reused (same reference)
      expect(batch1.states).toBe(batch2.states);
      expect(batch1.actions).toBe(batch2.actions);
    });
    
    test('throws error when sampling more than available in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => buffer.sample(101)).toThrow();
      
      process.env.NODE_ENV = originalEnv;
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
      const newBuffer = new ReplayBuffer({ capacity: 1000, stateSize: STATE_SIZE });
      newBuffer.deserialize(serialized);
      
      expect(newBuffer.size).toBe(buffer.size);
      expect(newBuffer.totalAdded).toBe(buffer.totalAdded);
      expect(newBuffer.position).toBe(buffer.position);
      
      // Verify data integrity
      for (let i = 0; i < buffer.size; i++) {
        const origState = buffer.pool.getState(i);
        const newState = newBuffer.pool.getState(i);
        expect(arraysEqual(origState, newState)).toBe(true);
        expect(newBuffer.pool.getAction(i)).toBe(buffer.pool.getAction(i));
        expect(newBuffer.pool.getReward(i)).toBe(buffer.pool.getReward(i));
        expect(newBuffer.pool.getDone(i)).toBe(buffer.pool.getDone(i));
      }
    });
    
    test('serializes with correct type marker', () => {
      const serialized = buffer.serialize();
      expect(serialized.type).toBe('uniform');
      expect(serialized.stateSize).toBe(STATE_SIZE);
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
      stateSize: STATE_SIZE,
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
      const perBuffer = new PrioritizedReplayBuffer({ stateSize: STATE_SIZE });
      expect(perBuffer.capacity).toBe(DQN_CONFIG.capacity);
      expect(perBuffer.alpha).toBe(DQN_CONFIG.alpha);
      expect(perBuffer.beta).toBe(DQN_CONFIG.beta);
    });
    
    test('validates alpha range in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => new PrioritizedReplayBuffer({ alpha: -0.1, stateSize: STATE_SIZE })).toThrow();
      expect(() => new PrioritizedReplayBuffer({ alpha: 1.1, stateSize: STATE_SIZE })).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
    
    test('validates beta range in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => new PrioritizedReplayBuffer({ beta: -0.1, stateSize: STATE_SIZE })).toThrow();
      expect(() => new PrioritizedReplayBuffer({ beta: 1.1, stateSize: STATE_SIZE })).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
    
    test('initializes sum tree', () => {
      expect(buffer.priorityTree).toBeDefined();
      expect(buffer.priorityTree.total).toBe(0);
    });
    
    test('initializes with contiguous memory layout', () => {
      expect(buffer.pool).toBeDefined();
      expect(buffer.pool.states).toBeInstanceOf(Float32Array);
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
      
      // All should have maxPriority
      for (let i = 0; i < 10; i++) {
        expect(buffer.priorityTree.get(i)).toBe(buffer.maxPriority);
      }
    });
  });
  
  describe('Prioritized Sampling', () => {
    beforeEach(() => {
      addExperiences(buffer, 100);
    });
    
    test('samples correct batch size', () => {
      const batch = buffer.sample(32);
      
      expect(batch.states.length).toBe(32 * STATE_SIZE);
      expect(batch.indices.length).toBe(32);
      expect(batch.weights.length).toBe(32);
    });
    
    test('returns non-uniform weights after priority updates', () => {
      // Update some priorities
      buffer.updatePriorities([0, 1, 2], [10.0, 5.0, 1.0]);
      
      const { weights } = buffer.sample(10);
      
      // Weights should vary (not all 1.0)
      let hasVariation = false;
      for (let i = 1; i < weights.length; i++) {
        if (Math.abs(weights[i] - weights[0]) > 0.001) {
          hasVariation = true;
          break;
        }
      }
      expect(hasVariation).toBe(true);
    });
    
    test('weights are normalized (max = 1)', () => {
      buffer.updatePriorities([0], [100.0]);
      
      const { weights } = buffer.sample(10);
      let maxWeight = 0;
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] > maxWeight) maxWeight = weights[i];
      }
      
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
        for (let j = 0; j < indices.length; j++) {
          counts[indices[j]]++;
        }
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
    
    test('throws error for mismatched array lengths in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      expect(() => buffer.updatePriorities([0, 1], [1.0])).toThrow();
      expect(() => buffer.updatePriorities([0], [1.0, 2.0])).toThrow();
      
      process.env.NODE_ENV = originalEnv;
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
      
      for (let i = 0; i < weights.length; i++) {
        expect(weights[i]).toBeGreaterThan(0);
        expect(weights[i]).toBeLessThanOrEqual(1.0);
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
      expect(serialized.stateSize).toBe(STATE_SIZE);
    });
    
    test('preserves priorities through serialization', () => {
      addExperiences(buffer, 10);
      buffer.updatePriorities([0, 1, 2], [10.0, 5.0, 1.0]);
      
      const serialized = buffer.serialize();
      const newBuffer = new PrioritizedReplayBuffer({ 
        capacity: 1000, 
        stateSize: STATE_SIZE 
      });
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
      const buffer = createReplayBuffer({ capacity: 500, stateSize: STATE_SIZE });
      
      expect(buffer).toBeInstanceOf(ReplayBuffer);
      expect(buffer.capacity).toBe(500);
      expect(buffer.stateSize).toBe(STATE_SIZE);
    });
    
    test('uses default config when not provided', () => {
      const buffer = createReplayBuffer({ stateSize: STATE_SIZE });
      
      expect(buffer.capacity).toBe(DEFAULT_CONFIG.capacity);
    });
  });
  
  describe('createPrioritizedReplayBuffer', () => {
    test('creates prioritized replay buffer', () => {
      const buffer = createPrioritizedReplayBuffer({
        capacity: 500,
        stateSize: STATE_SIZE,
        alpha: 0.7
      });
      
      expect(buffer).toBeInstanceOf(PrioritizedReplayBuffer);
      expect(buffer.capacity).toBe(500);
      expect(buffer.alpha).toBe(0.7);
    });
  });
  
  describe('createFromSerialized', () => {
    test('creates uniform buffer from serialized data', () => {
      const uniformBuffer = createReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      addExperiences(uniformBuffer, 10);
      
      const serialized = uniformBuffer.serialize();
      const restored = createFromSerialized(serialized);
      
      expect(restored).toBeInstanceOf(ReplayBuffer);
      expect(restored.size).toBe(10);
      expect(restored.stateSize).toBe(STATE_SIZE);
    });
    
    test('creates prioritized buffer from serialized data', () => {
      const perBuffer = createPrioritizedReplayBuffer({ 
        capacity: 100, 
        stateSize: STATE_SIZE 
      });
      addExperiences(perBuffer, 10);
      perBuffer.updatePriorities([0], [5.0]);
      
      const serialized = perBuffer.serialize();
      const restored = createFromSerialized(serialized);
      
      expect(restored).toBeInstanceOf(PrioritizedReplayBuffer);
      expect(restored.size).toBe(10);
    });
    
    test('throws error for unknown buffer type', () => {
      expect(() => createFromSerialized({ type: 'unknown', stateSize: STATE_SIZE })).toThrow();
    });
  });
});

// ============================================================================
// Edge Cases and Error Handling
// ============================================================================

describe('Edge Cases', () => {
  describe('Empty Buffer', () => {
    test('throws on sample from empty buffer in debug mode', () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';
      
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      expect(() => buffer.sample(1)).toThrow();
      
      process.env.NODE_ENV = originalEnv;
    });
    
    test('canSample returns false for empty buffer', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      expect(buffer.canSample(1)).toBe(false);
    });
  });
  
  describe('Single Element Buffer', () => {
    test('samples single element correctly', () => {
      const buffer = new ReplayBuffer({ capacity: 1, stateSize: STATE_SIZE });
      buffer.push(randomState(), 0, 1, randomState(), false);
      
      const batch = buffer.sample(1);
      
      expect(batch.indices.length).toBe(1);
      expect(batch.indices[0]).toBe(0);
    });
  });
  
  describe('Large Batch Sampling', () => {
    test('can sample entire buffer', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      addExperiences(buffer, 50);
      
      const batch = buffer.sample(50);
      
      expect(batch.indices.length).toBe(50);
    });
  });
  
  describe('Memory Efficiency', () => {
    test('uses contiguous Float32Array for states', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      buffer.push(randomState(), 0, 0, randomState(), false);
      
      expect(buffer.pool.states).toBeInstanceOf(Float32Array);
      expect(buffer.pool.nextStates).toBeInstanceOf(Float32Array);
    });
    
    test('uses Int8Array for actions', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      expect(buffer.pool.actions).toBeInstanceOf(Int8Array);
    });
    
    test('uses Uint8Array for dones', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      expect(buffer.pool.dones).toBeInstanceOf(Uint8Array);
    });
    
    test('reuses batch arrays to avoid allocation', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      addExperiences(buffer, 50);
      
      const batch1 = buffer.sample(10);
      const batch2 = buffer.sample(20);
      const batch3 = buffer.sample(15);
      
      // Arrays should be reused (same reference when possible)
      expect(batch1.states).toBe(batch2.states);
      expect(batch2.states).toBe(batch3.states);
    });
  });
  
  describe('Floating Point Precision', () => {
    test('maintains reward precision', () => {
      const buffer = new ReplayBuffer({ capacity: 100, stateSize: STATE_SIZE });
      const preciseReward = 1.23456789;
      
      buffer.push(randomState(), 0, preciseReward, randomState(), false);
      
      expect(buffer.pool.getReward(0)).toBeCloseTo(preciseReward, 6);
    });
  });
});

// ============================================================================
// SumTree Tests
// ============================================================================

describe('SumTree Performance', () => {
  test('priority updates are O(log n)', () => {
    const buffer = new PrioritizedReplayBuffer({ 
      capacity: 100000, 
      stateSize: STATE_SIZE 
    });
    addExperiences(buffer, 100000);
    
    const indices = Array.from({ length: 64 }, (_, i) => i);
    const tdErrors = indices.map(() => Math.random() * 5);
    
    const startTime = performance.now();
    
    for (let i = 0; i < 1000; i++) {
      buffer.updatePriorities(indices, tdErrors);
    }
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Should complete in reasonable time (< 1 second)
    expect(duration).toBeLessThan(1000);
  });
  
  test('sampling is O(log n) per sample', () => {
    const buffer = new PrioritizedReplayBuffer({ 
      capacity: 100000, 
      stateSize: STATE_SIZE 
    });
    addExperiences(buffer, 100000);
    
    const startTime = performance.now();
    
    for (let i = 0; i < 1000; i++) {
      buffer.sample(64);
    }
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Should complete in reasonable time (< 2 seconds)
    expect(duration).toBeLessThan(2000);
  });
});

// ============================================================================
// Integration Tests
// ============================================================================

describe('Integration with DQN Training', () => {
  test('typical training loop with uniform buffer', () => {
    const buffer = createReplayBuffer({ capacity: 10000, stateSize: 32 });
    const batchSize = 32;
    
    // Simulate experience collection
    for (let step = 0; step < 1000; step++) {
      const state = randomState(32);
      const action = Math.floor(Math.random() * 4);
      const reward = Math.random() * 2 - 1;
      const nextState = randomState(32);
      const done = step % 100 === 99;
      
      buffer.push(state, action, reward, nextState, done);
    }
    
    // Simulate training batches
    expect(buffer.canSample(batchSize)).toBe(true);
    
    for (let batch = 0; batch < 10; batch++) {
      const sampledBatch = buffer.sample(batchSize);
      
      expect(sampledBatch.states.length).toBe(batchSize * 32);
      expect(sampledBatch.indices.length).toBe(batchSize);
      expect(sampledBatch.weights.length).toBe(batchSize);
      
      // All weights should be 1.0 for uniform buffer
      for (let i = 0; i < sampledBatch.weights.length; i++) {
        expect(sampledBatch.weights[i]).toBe(1.0);
      }
    }
  });
  
  test('typical training loop with prioritized buffer', () => {
    const buffer = createPrioritizedReplayBuffer({
      capacity: 10000,
      stateSize: 32,
      alpha: 0.6,
      beta: 0.4,
      betaIncrement: 0.001
    });
    const batchSize = 32;
    
    // Simulate experience collection
    for (let step = 0; step < 1000; step++) {
      const state = randomState(32);
      const action = Math.floor(Math.random() * 4);
      const reward = Math.random() * 2 - 1;
      const nextState = randomState(32);
      const done = step % 100 === 99;
      
      buffer.push(state, action, reward, nextState, done);
    }
    
    // Simulate training with priority updates
    for (let batch = 0; batch < 10; batch++) {
      const sampledBatch = buffer.sample(batchSize);
      
      // Simulate TD-error computation with varied errors
      const tdErrors = [];
      for (let i = 0; i < batchSize; i++) {
        tdErrors.push(Math.random() * 5 + i * 0.1);
      }
      
      // Update priorities
      buffer.updatePriorities(sampledBatch.indices, tdErrors);
    }
    
    // Beta should have increased
    expect(buffer.beta).toBeGreaterThan(0.4);
  });
});

// ============================================================================
// Configuration Presets
// ============================================================================

describe('Configuration Presets', () => {
  test('DEFAULT_CONFIG has expected values', () => {
    expect(DEFAULT_CONFIG.capacity).toBe(100000);
    expect(DEFAULT_CONFIG.stateSize).toBe(64);
    expect(DEFAULT_CONFIG.alpha).toBe(0);
    expect(DEFAULT_CONFIG.beta).toBe(0);
  });
  
  test('DQN_CONFIG enables prioritization', () => {
    expect(DQN_CONFIG.alpha).toBeGreaterThan(0);
    expect(DQN_CONFIG.beta).toBeGreaterThan(0);
    expect(DQN_CONFIG.betaIncrement).toBeGreaterThan(0);
  });
});
