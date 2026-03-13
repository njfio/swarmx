/**
 * @module ReplayBuffer
 * @description Performance-optimized Experience Replay Buffer for Deep Reinforcement Learning.
 * 
 * This module provides both uniform and prioritized experience replay buffers
 * with significant performance optimizations for production use:
 * 
 * ## Performance Optimizations
 * 
 * 1. **Sum-Tree for O(log n) Sampling**: Uses binary tree for efficient priority sampling
 * 2. **Object Pooling**: Pre-allocated Experience objects reduce GC pressure
 * 3. **Contiguous Memory Layout**: States stored in single Float32Array for cache efficiency
 * 4. **Debug Mode Only Validation**: Production path skips unnecessary checks
 * 5. **Fixed-Size Pre-allocation**: No dynamic resizing or array copying
 * 
 * @example
 * // Basic usage with uniform sampling
 * import { createReplayBuffer } from './ReplayBuffer';
 * 
 * const buffer = createReplayBuffer({ capacity: 10000 });
 * buffer.push(state, action, reward, nextState, done);
 * const batch = buffer.sample(32);
 * 
 * @author Ninja Gaiden AI Team
 * @version 2.0.0
 */

// ============================================================================
// DEBUG FLAG - Set to false in production for maximum performance
// ============================================================================

/**
 * Global debug flag for validation and assertions.
 * When false, all validation logic is skipped for maximum performance.
 * @constant {boolean}
 */
const DEBUG = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';

// ============================================================================
// TYPES
// ============================================================================

/**
 * @typedef {Object} ReplayBufferConfig
 * @property {number} capacity - Maximum number of experiences to store
 * @property {number} stateSize - Size of state vectors (required for contiguous storage)
 * @property {number} [alpha=0] - Priority exponent (0 = uniform, 1 = full prioritization)
 * @property {number} [beta=0] - Importance sampling exponent
 * @property {number} [betaIncrement=0] - Per-sample increase of beta
 * @property {number} [epsilon=1e-6] - Small constant for numerical stability
 * @property {number} [maxPriority=1.0] - Priority for new experiences
 */

/**
 * Lightweight experience reference using pooled indices.
 * Instead of creating new objects, we reference into contiguous arrays.
 * @typedef {Object} ExperienceRef
 * @property {number} dataIndex - Index into the contiguous data arrays
 */

/**
 * @typedef {Object} SampledBatch
 * @property {Float32Array} states - Batched states [batchSize, stateSize]
 * @property {Int8Array} actions - Batched actions [batchSize]
 * @property {Float32Array} rewards - Batched rewards [batchSize]
 * @property {Float32Array} nextStates - Batched next states [batchSize, stateSize]
 * @property {Uint8Array} dones - Batched terminal flags [batchSize]
 * @property {number[]} indices - Indices of sampled experiences
 * @property {Float32Array} weights - Importance sampling weights [batchSize]
 */

/**
 * @typedef {Object} BufferStats
 * @property {number} size - Current number of experiences
 * @property {number} capacity - Maximum capacity
 * @property {number} totalAdded - Total experiences added lifetime
 * @property {boolean} isFull - Whether buffer is at capacity
 * @property {number} [avgPriority] - Average priority (PER only)
 * @property {number} [maxPriority] - Current max priority (PER only)
 * @property {number} [beta] - Current beta value (PER only)
 */

// ============================================================================
// CONSTANTS
// ============================================================================

/** Default configuration values */
export const DEFAULT_CONFIG = {
  capacity: 100000,
  stateSize: 64,
  alpha: 0,
  beta: 0,
  betaIncrement: 0,
  epsilon: 1e-6,
  maxPriority: 1.0
};

/** DQN-optimized configuration */
export const DQN_CONFIG = {
  capacity: 100000,
  stateSize: 64,
  alpha: 0.6,
  beta: 0.4,
  betaIncrement: 0.001,
  epsilon: 1e-6,
  maxPriority: 1.0
};

/** Large-scale training configuration */
export const LARGE_BUFFER_CONFIG = {
  capacity: 1000000,
  stateSize: 64,
  alpha: 0.6,
  beta: 0.4,
  betaIncrement: 0.0001,
  epsilon: 1e-6,
  maxPriority: 1.0
};

// ============================================================================
// SUM TREE - O(log n) Priority Sampling
// ============================================================================

/**
 * Sum Tree data structure for efficient priority-based sampling.
 * 
 * Uses a binary tree where:
 * - Leaf nodes store priorities
 * - Internal nodes store sum of children
 * - Sampling by cumulative sum is O(log n)
 * 
 * Memory layout: Tree has 2N-1 nodes for capacity N
 * - Indices 0 to N-2: internal nodes
 * - Indices N-1 to 2N-2: leaf nodes (data)
 */
class SumTree {
  /**
   * Creates a new sum tree with pre-allocated arrays.
   * @param {number} capacity - Number of leaf nodes
   */
  constructor(capacity) {
    /** @type {number} Number of leaf nodes */
    this.capacity = capacity;
    
    /** @type {Float64Array} Tree node values (pre-allocated) */
    this.tree = new Float64Array(2 * capacity - 1);
    
    /** @type {number} Current number of valid leaves */
    this.size = 0;
    
    /** @type {number} Cached total for fast access */
    this._total = 0;
  }
  
  /** Returns the total sum of all priorities */
  get total() {
    return this._total;
  }
  
  /**
   * Updates priority at a data index.
   * @param {number} dataIndex - Index in data array (0 to capacity-1)
   * @param {number} priority - New priority (must be >= 0)
   */
  set(dataIndex, priority) {
    if (DEBUG && priority < 0) {
      throw new Error(`Priority must be non-negative, got ${priority}`);
    }
    
    const treeIndex = dataIndex + this.capacity - 1;
    const change = priority - this.tree[treeIndex];
    
    // Update leaf and propagate up
    this.tree[treeIndex] = priority;
    this._total += change;
    
    let node = treeIndex;
    while (node > 0) {
      node = (node - 1) >> 1;  // Parent node (faster than Math.floor)
      this.tree[node] += change;
    }
    
    if (dataIndex >= this.size) {
      this.size = dataIndex + 1;
    }
  }
  
  /**
   * Gets priority at a data index.
   * @param {number} dataIndex - Index in data array
   * @returns {number} Priority value
   */
  get(dataIndex) {
    return this.tree[dataIndex + this.capacity - 1];
  }
  
  /**
   * Samples a data index by cumulative sum.
   * @param {number} cumulativeSum - Target cumulative sum
   * @returns {{ dataIndex: number, priority: number }}
   */
  sample(cumulativeSum) {
    let node = 0;
    const tree = this.tree;
    const capMinus1 = this.capacity - 1;
    
    // Traverse to leaf using bit operations where possible
    while (node < capMinus1) {
      const leftChild = (node << 1) + 1;  // 2 * node + 1
      
      if (cumulativeSum <= tree[leftChild]) {
        node = leftChild;
      } else {
        cumulativeSum -= tree[leftChild];
        node = leftChild + 1;
      }
    }
    
    return { 
      dataIndex: node - capMinus1, 
      priority: tree[node] 
    };
  }
  
  /**
   * Returns minimum priority among all leaves.
   * @returns {number} Minimum priority
   */
  min() {
    if (this.size === 0) return 0;
    
    let min = Infinity;
    const startIdx = this.capacity - 1;
    const tree = this.tree;
    
    for (let i = startIdx, end = startIdx + this.size; i < end; i++) {
      if (tree[i] < min) min = tree[i];
    }
    
    return min;
  }
  
  /** Resets the tree */
  clear() {
    this.tree.fill(0);
    this.size = 0;
    this._total = 0;
  }
}

// ============================================================================
// EXPERIENCE OBJECT POOL
// ============================================================================

/**
 * Object pool for Experience objects to reduce GC pressure.
 * Pre-allocates a fixed number of experience slots that are reused.
 */
class ExperiencePool {
  /**
   * Creates an experience pool with contiguous memory layout.
   * @param {number} capacity - Maximum number of experiences
   * @param {number} stateSize - Size of each state vector
   */
  constructor(capacity, stateSize) {
    /** @type {number} Maximum capacity */
    this.capacity = capacity;
    
    /** @type {number} State vector size */
    this.stateSize = stateSize;
    
    // Contiguous arrays for cache-efficient access
    // States: [capacity * stateSize] - stores all states contiguously
    /** @type {Float32Array} All states in contiguous memory */
    this.states = new Float32Array(capacity * stateSize);
    
    // Next states: [capacity * stateSize]
    /** @type {Float32Array} All next states in contiguous memory */
    this.nextStates = new Float32Array(capacity * stateSize);
    
    // Actions: [capacity]
    /** @type {Int8Array} Action values */
    this.actions = new Int8Array(capacity);
    
    // Rewards: [capacity]
    /** @type {Float32Array} Reward values */
    this.rewards = new Float32Array(capacity);
    
    // Dones: [capacity]
    /** @type {Uint8Array} Terminal flags */
    this.dones = new Uint8Array(capacity);
    
    // Free list for O(1) allocation (not needed for circular buffer, but useful for flexibility)
    /** @type {number} Next write position */
    this.nextSlot = 0;
  }
  
  /**
   * Stores an experience at the given index.
   * Uses memcpy-style copy for efficiency.
   * 
   * @param {number} index - Storage index
   * @param {Float32Array|number[]} state - Current state
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array|number[]} nextState - Next state
   * @param {boolean} done - Terminal flag
   */
  store(index, state, action, reward, nextState, done) {
    const offset = index * this.stateSize;
    const stateSize = this.stateSize;
    
    // Copy state data
    if (state instanceof Float32Array) {
      this.states.set(state, offset);
    } else {
      for (let i = 0; i < stateSize; i++) {
        this.states[offset + i] = state[i];
      }
    }
    
    // Copy next state data
    if (nextState instanceof Float32Array) {
      this.nextStates.set(nextState, offset);
    } else {
      for (let i = 0; i < stateSize; i++) {
        this.nextStates[offset + i] = nextState[i];
      }
    }
    
    // Store scalar values
    this.actions[index] = action > 127 ? 127 : (action < -128 ? -128 : action);
    this.rewards[index] = reward;
    this.dones[index] = done ? 1 : 0;
  }
  
  /**
   * Gets a view of the state at index (no copy).
   * @param {number} index - Experience index
   * @returns {Float32Array} View of state data
   */
  getState(index) {
    const offset = index * this.stateSize;
    return this.states.subarray(offset, offset + this.stateSize);
  }
  
  /**
   * Gets a view of the next state at index (no copy).
   * @param {number} index - Experience index
   * @returns {Float32Array} View of next state data
   */
  getNextState(index) {
    const offset = index * this.stateSize;
    return this.nextStates.subarray(offset, offset + this.stateSize);
  }
  
  /**
   * Gets action at index.
   * @param {number} index - Experience index
   * @returns {number} Action value
   */
  getAction(index) {
    return this.actions[index];
  }
  
  /**
   * Gets reward at index.
   * @param {number} index - Experience index
   * @returns {number} Reward value
   */
  getReward(index) {
    return this.rewards[index];
  }
  
  /**
   * Gets done flag at index.
   * @param {number} index - Experience index
   * @returns {boolean} Terminal flag
   */
  getDone(index) {
    return this.dones[index] === 1;
  }
  
  /**
   * Copies experiences for a batch into pre-allocated batch arrays.
   * @param {number[]} indices - Experience indices to copy
   * @param {Float32Array} batchStates - Destination for states
   * @param {Int8Array} batchActions - Destination for actions
   * @param {Float32Array} batchRewards - Destination for rewards
   * @param {Float32Array} batchNextStates - Destination for next states
   * @param {Uint8Array} batchDones - Destination for done flags
   */
  copyBatch(indices, batchStates, batchActions, batchRewards, batchNextStates, batchDones) {
    const stateSize = this.stateSize;
    const batchSize = indices.length;
    
    for (let i = 0; i < batchSize; i++) {
      const idx = indices[i];
      const srcOffset = idx * stateSize;
      const dstOffset = i * stateSize;
      
      // Copy state
      for (let j = 0; j < stateSize; j++) {
        batchStates[dstOffset + j] = this.states[srcOffset + j];
      }
      
      // Copy next state
      for (let j = 0; j < stateSize; j++) {
        batchNextStates[dstOffset + j] = this.nextStates[srcOffset + j];
      }
      
      // Copy scalars
      batchActions[i] = this.actions[idx];
      batchRewards[i] = this.rewards[idx];
      batchDones[i] = this.dones[idx];
    }
  }
  
  /** Resets the pool */
  clear() {
    this.nextSlot = 0;
  }
}

// ============================================================================
// UNIFORM REPLAY BUFFER
// ============================================================================

/**
 * High-performance Uniform Experience Replay Buffer.
 * 
 * Optimizations:
 * - Contiguous memory layout for states (better cache utilization)
 * - Object pooling eliminates allocation in hot path
 * - Pre-allocated batch arrays
 * - Debug-only validation
 * 
 * @example
 * const buffer = new ReplayBuffer({ capacity: 100000, stateSize: 64 });
 * buffer.push(state, action, reward, nextState, done);
 * const batch = buffer.sample(32);
 */
export class ReplayBuffer {
  /**
   * Creates a new uniform replay buffer.
   * @param {ReplayBufferConfig} config - Buffer configuration
   * @throws {Error} If capacity or stateSize is invalid
   */
  constructor(config = {}) {
    const finalConfig = { ...DEFAULT_CONFIG, ...config };
    
    // Validate configuration (only in debug mode)
    if (DEBUG) {
      if (!Number.isInteger(finalConfig.capacity) || finalConfig.capacity <= 0) {
        throw new Error('capacity must be a positive integer');
      }
      if (!Number.isInteger(finalConfig.stateSize) || finalConfig.stateSize <= 0) {
        throw new Error('stateSize must be a positive integer');
      }
    }
    
    /** @type {number} Maximum buffer capacity */
    this.capacity = finalConfig.capacity;
    
    /** @type {number} Size of state vectors */
    this.stateSize = finalConfig.stateSize;
    
    // Experience pool with contiguous memory
    /** @type {ExperiencePool} Pool of pre-allocated experiences */
    this.pool = new ExperiencePool(this.capacity, this.stateSize);
    
    /** @type {number} Current write position (circular) */
    this.position = 0;
    
    /** @type {number} Current number of valid experiences */
    this.size = 0;
    
    /** @type {number} Total experiences added lifetime */
    this.totalAdded = 0;
    
    // Pre-allocated batch arrays (reused across sample calls)
    /** @type {Float32Array|null} Batch states buffer */
    this._batchStates = null;
    
    /** @type {Int8Array|null} Batch actions buffer */
    this._batchActions = null;
    
    /** @type {Float32Array|null} Batch rewards buffer */
    this._batchRewards = null;
    
    /** @type {Float32Array|null} Batch next states buffer */
    this._batchNextStates = null;
    
    /** @type {Uint8Array|null} Batch dones buffer */
    this._batchDones = null;
    
    /** @type {number} Current batch buffer size */
    this._batchSize = 0;
    
    // Bind methods
    this.push = this.push.bind(this);
    this.sample = this.sample.bind(this);
  }
  
  /**
   * Ensures batch arrays are allocated for the given size.
   * @param {number} size - Required batch size
   * @private
   */
  _ensureBatchArrays(size) {
    if (this._batchSize >= size) return;
    
    this._batchStates = new Float32Array(size * this.stateSize);
    this._batchActions = new Int8Array(size);
    this._batchRewards = new Float32Array(size);
    this._batchNextStates = new Float32Array(size * this.stateSize);
    this._batchDones = new Uint8Array(size);
    this._batchSize = size;
  }
  
  /**
   * Adds a new experience to the buffer.
   * 
   * Uses circular buffer strategy with O(1) insertion.
   * 
   * @param {Float32Array|number[]} state - Current state observation
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array|number[]} nextState - Next state observation
   * @param {boolean} done - Whether episode terminated
   */
  push(state, action, reward, nextState, done) {
    // Debug validation only
    if (DEBUG) {
      if (state.length !== this.stateSize) {
        throw new Error(`State size mismatch: expected ${this.stateSize}, got ${state.length}`);
      }
      if (nextState.length !== this.stateSize) {
        throw new Error(`NextState size mismatch: expected ${this.stateSize}, got ${nextState.length}`);
      }
    }
    
    // Store in pool (handles clamping internally)
    this.pool.store(this.position, state, action, reward, nextState, done);
    
    // Update position and size
    this.position = (this.position + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.totalAdded++;
  }
  
  /**
   * Samples a batch of experiences uniformly at random.
   * 
   * Returns pre-allocated arrays to avoid allocation in hot path.
   * 
   * @param {number} batchSize - Number of experiences to sample
   * @returns {SampledBatch} Sampled batch with batched arrays and weights
   * 
   * @throws {Error} If batchSize exceeds buffer size (debug only)
   */
  sample(batchSize) {
    if (DEBUG && batchSize > this.size) {
      throw new Error(
        `Cannot sample ${batchSize} experiences from buffer of size ${this.size}`
      );
    }
    
    // Ensure batch arrays are allocated
    this._ensureBatchArrays(batchSize);
    
    // Sample unique indices
    const indices = this._sampleIndices(batchSize);
    
    // Copy data into batch arrays (no allocation)
    this.pool.copyBatch(
      indices,
      this._batchStates,
      this._batchActions,
      this._batchRewards,
      this._batchNextStates,
      this._batchDones
    );
    
    // Uniform weights (pre-filled to 1.0)
    const weights = new Float32Array(batchSize);
    weights.fill(1.0);
    
    // Create views into the batch data (no copy)
    return {
      states: this._batchStates,
      actions: this._batchActions,
      rewards: this._batchRewards,
      nextStates: this._batchNextStates,
      dones: this._batchDones,
      indices,
      weights
    };
  }
  
  /**
   * Samples unique random indices.
   * @param {number} n - Number of indices
   * @returns {number[]} Array of unique indices
   * @private
   */
  _sampleIndices(n) {
    if (n >= this.size) {
      return Array.from({ length: this.size }, (_, i) => i);
    }
    
    // Fisher-Yates partial shuffle for O(n) sampling
    const indices = new Array(n);
    const available = new Array(this.size);
    for (let i = 0; i < this.size; i++) {
      available[i] = i;
    }
    
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(Math.random() * (this.size - i));
      indices[i] = available[j];
      available[j] = available[i];
    }
    
    return indices;
  }
  
  /** Returns current number of experiences */
  get length() {
    return this.size;
  }
  
  /**
   * Checks if buffer has enough experiences.
   * @param {number} batchSize - Minimum needed
   * @returns {boolean}
   */
  canSample(batchSize) {
    return this.size >= batchSize;
  }
  
  /**
   * Returns buffer statistics.
   * @returns {BufferStats}
   */
  getStats() {
    return {
      size: this.size,
      capacity: this.capacity,
      totalAdded: this.totalAdded,
      isFull: this.size >= this.capacity
    };
  }
  
  /** Clears all experiences */
  clear() {
    this.position = 0;
    this.size = 0;
    this.pool.clear();
  }
  
  /**
   * Serializes buffer to plain object.
   * @returns {Object} Serialized data
   */
  serialize() {
    const { pool, stateSize, size } = this;
    
    // Flatten states for JSON serialization
    const states = [];
    const nextStates = [];
    
    for (let i = 0; i < size; i++) {
      const offset = i * stateSize;
      states.push(Array.from(pool.states.subarray(offset, offset + stateSize)));
      nextStates.push(Array.from(pool.nextStates.subarray(offset, offset + stateSize)));
    }
    
    return {
      type: 'uniform',
      capacity: this.capacity,
      stateSize,
      position: this.position,
      size,
      totalAdded: this.totalAdded,
      states,
      actions: Array.from(pool.actions.subarray(0, size)),
      rewards: Array.from(pool.rewards.subarray(0, size)),
      nextStates,
      dones: Array.from(pool.dones.subarray(0, size))
    };
  }
  
  /**
   * Loads buffer from serialized data.
   * @param {Object} data - Serialized buffer data
   */
  deserialize(data) {
    if (DEBUG && data.stateSize !== this.stateSize) {
      console.warn(
        `StateSize mismatch: buffer=${this.stateSize}, data=${data.stateSize}`
      );
    }
    
    this.position = data.position;
    this.size = data.size;
    this.totalAdded = data.totalAdded;
    
    // Restore experiences
    for (let i = 0; i < this.size; i++) {
      this.pool.store(
        i,
        data.states[i],
        data.actions[i],
        data.rewards[i],
        data.nextStates[i],
        data.dones[i]
      );
    }
  }
}

// ============================================================================
// PRIORITIZED REPLAY BUFFER
// ============================================================================

/**
 * High-performance Prioritized Experience Replay Buffer.
 * 
 * Implements proportional prioritization with:
 * - Sum-tree for O(log n) sampling
 * - Object pooling for zero-allocation sampling
 * - Contiguous memory layout for states
 * - Importance sampling weight correction
 * - Beta annealing for bias reduction
 * 
 * @example
 * const buffer = new PrioritizedReplayBuffer({
 *   capacity: 100000,
 *   stateSize: 64,
 *   alpha: 0.6,
 *   beta: 0.4,
 *   betaIncrement: 0.001
 * });
 */
export class PrioritizedReplayBuffer {
  /**
   * Creates a new prioritized replay buffer.
   * @param {ReplayBufferConfig} config - Buffer configuration
   */
  constructor(config = {}) {
    const finalConfig = { ...DEFAULT_CONFIG, ...DQN_CONFIG, ...config };
    
    // Debug validation only
    if (DEBUG) {
      if (!Number.isInteger(finalConfig.capacity) || finalConfig.capacity <= 0) {
        throw new Error('capacity must be a positive integer');
      }
      if (!Number.isInteger(finalConfig.stateSize) || finalConfig.stateSize <= 0) {
        throw new Error('stateSize must be a positive integer');
      }
      if (finalConfig.alpha < 0 || finalConfig.alpha > 1) {
        throw new Error('alpha must be in range [0, 1]');
      }
      if (finalConfig.beta < 0 || finalConfig.beta > 1) {
        throw new Error('beta must be in range [0, 1]');
      }
    }
    
    /** @type {number} Maximum buffer capacity */
    this.capacity = finalConfig.capacity;
    
    /** @type {number} Size of state vectors */
    this.stateSize = finalConfig.stateSize;
    
    /** @type {number} Priority exponent (α) */
    this.alpha = finalConfig.alpha;
    
    /** @type {number} Importance sampling exponent (β) */
    this.beta = finalConfig.beta;
    
    /** @type {number} Beta increase per sample */
    this.betaIncrement = finalConfig.betaIncrement;
    
    /** @type {number} Small constant for numerical stability */
    this.epsilon = finalConfig.epsilon;
    
    /** @type {number} Priority for new experiences */
    this.maxPriority = finalConfig.maxPriority;
    
    // Experience pool with contiguous memory
    /** @type {ExperiencePool} Pool of pre-allocated experiences */
    this.pool = new ExperiencePool(this.capacity, this.stateSize);
    
    // Sum tree for O(log n) priority sampling
    /** @type {SumTree} Priority tree */
    this.priorityTree = new SumTree(this.capacity);
    
    /** @type {number} Current write position */
    this.position = 0;
    
    /** @type {number} Current buffer size */
    this.size = 0;
    
    /** @type {number} Total experiences added */
    this.totalAdded = 0;
    
    // Pre-allocated batch arrays
    /** @type {Float32Array|null} Batch states */
    this._batchStates = null;
    
    /** @type {Int8Array|null} Batch actions */
    this._batchActions = null;
    
    /** @type {Float32Array|null} Batch rewards */
    this._batchRewards = null;
    
    /** @type {Float32Array|null} Batch next states */
    this._batchNextStates = null;
    
    /** @type {Uint8Array|null} Batch dones */
    this._batchDones = null;
    
    /** @type {Float32Array|null} Batch priorities */
    this._batchPriorities = null;
    
    /** @type {number} Current batch buffer size */
    this._batchSize = 0;
    
    // Bind methods
    this.push = this.push.bind(this);
    this.sample = this.sample.bind(this);
    this.updatePriorities = this.updatePriorities.bind(this);
  }
  
  /**
   * Ensures batch arrays are allocated.
   * @param {number} size - Required batch size
   * @private
   */
  _ensureBatchArrays(size) {
    if (this._batchSize >= size) return;
    
    const stateSize = this.stateSize;
    
    this._batchStates = new Float32Array(size * stateSize);
    this._batchActions = new Int8Array(size);
    this._batchRewards = new Float32Array(size);
    this._batchNextStates = new Float32Array(size * stateSize);
    this._batchDones = new Uint8Array(size);
    this._batchPriorities = new Float64Array(size);
    this._batchSize = size;
  }
  
  /**
   * Adds a new experience with maximum priority.
   * @param {Float32Array|number[]} state - Current state
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array|number[]} nextState - Next state
   * @param {boolean} done - Terminal flag
   */
  push(state, action, reward, nextState, done) {
    // Debug validation only
    if (DEBUG) {
      if (state.length !== this.stateSize) {
        throw new Error(`State size mismatch: expected ${this.stateSize}, got ${state.length}`);
      }
      if (nextState.length !== this.stateSize) {
        throw new Error(`NextState size mismatch: expected ${this.stateSize}, got ${nextState.length}`);
      }
    }
    
    // Store experience
    this.pool.store(this.position, state, action, reward, nextState, done);
    
    // Set priority (using maxPriority for new experiences)
    this.priorityTree.set(this.position, this.maxPriority);
    
    // Update position and size
    this.position = (this.position + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.totalAdded++;
  }
  
  /**
   * Samples a batch with prioritization.
   * 
   * Returns pre-allocated arrays to avoid GC pressure.
   * 
   * @param {number} batchSize - Number of experiences to sample
   * @returns {SampledBatch} Sampled batch with weights
   */
  sample(batchSize) {
    if (DEBUG && batchSize > this.size) {
      throw new Error(
        `Cannot sample ${batchSize} experiences from buffer of size ${this.size}`
      );
    }
    
    // Ensure batch arrays are allocated
    this._ensureBatchArrays(batchSize);
    
    const indices = new Array(batchSize);
    const priorities = this._batchPriorities;
    const totalPriority = this.priorityTree.total;
    
    // Sample using sum tree (O(log n) per sample)
    const segmentLength = totalPriority / batchSize;
    
    for (let i = 0; i < batchSize; i++) {
      // Sample uniformly within segment
      const low = segmentLength * i;
      const high = segmentLength * (i + 1);
      const cumSum = low + Math.random() * (high - low);
      
      // Find corresponding experience
      const { dataIndex, priority } = this.priorityTree.sample(cumSum);
      indices[i] = dataIndex;
      priorities[i] = priority;
    }
    
    // Copy experience data (no allocation)
    this.pool.copyBatch(
      indices,
      this._batchStates,
      this._batchActions,
      this._batchRewards,
      this._batchNextStates,
      this._batchDones
    );
    
    // Compute importance sampling weights
    const weights = this._computeWeights(priorities, batchSize, totalPriority);
    
    // Anneal beta
    this.beta = Math.min(1.0, this.beta + this.betaIncrement);
    
    return {
      states: this._batchStates,
      actions: this._batchActions,
      rewards: this._batchRewards,
      nextStates: this._batchNextStates,
      dones: this._batchDones,
      indices,
      weights
    };
  }
  
  /**
   * Computes importance sampling weights.
   * @param {Float64Array} priorities - Priority values
   * @param {number} batchSize - Batch size
   * @param {number} totalPriority - Total priority sum
   * @returns {Float32Array} Normalized weights
   * @private
   */
  _computeWeights(priorities, batchSize, totalPriority) {
    const weights = new Float32Array(batchSize);
    const size = this.size;
    const beta = this.beta;
    
    if (totalPriority === 0) {
      weights.fill(1.0);
      return weights;
    }
    
    // Compute raw weights
    let maxWeight = 0;
    for (let i = 0; i < batchSize; i++) {
      const probability = priorities[i] / totalPriority;
      const weight = Math.pow(size * probability, -beta);
      weights[i] = weight;
      if (weight > maxWeight) maxWeight = weight;
    }
    
    // Normalize by max weight
    if (maxWeight > 0) {
      const invMax = 1.0 / maxWeight;
      for (let i = 0; i < batchSize; i++) {
        weights[i] *= invMax;
      }
    }
    
    return weights;
  }
  
  /**
   * Updates priorities for sampled experiences.
   * @param {number[]} indices - Experience indices
   * @param {number[]} tdErrors - TD-errors for each experience
   */
  updatePriorities(indices, tdErrors) {
    if (DEBUG && indices.length !== tdErrors.length) {
      throw new Error(
        `Indices length (${indices.length}) must match tdErrors length (${tdErrors.length})`
      );
    }
    
    const alpha = this.alpha;
    const epsilon = this.epsilon;
    let maxPriority = this.maxPriority;
    
    for (let i = 0, len = indices.length; i < len; i++) {
      // Priority = (|TD-error| + ε)^α
      const priority = Math.pow(Math.abs(tdErrors[i]) + epsilon, alpha);
      this.priorityTree.set(indices[i], priority);
      
      if (priority > maxPriority) {
        maxPriority = priority;
      }
    }
    
    this.maxPriority = maxPriority;
  }
  
  /** Returns current number of experiences */
  get length() {
    return this.size;
  }
  
  /**
   * Checks if buffer has enough experiences.
   * @param {number} batchSize - Minimum needed
   * @returns {boolean}
   */
  canSample(batchSize) {
    return this.size >= batchSize;
  }
  
  /**
   * Returns buffer statistics.
   * @returns {BufferStats}
   */
  getStats() {
    return {
      size: this.size,
      capacity: this.capacity,
      totalAdded: this.totalAdded,
      isFull: this.size >= this.capacity,
      avgPriority: this.size > 0 ? this.priorityTree.total / this.size : 0,
      maxPriority: this.maxPriority,
      beta: this.beta
    };
  }
  
  /** Clears all experiences and resets priorities */
  clear() {
    this.position = 0;
    this.size = 0;
    this.priorityTree.clear();
    this.maxPriority = 1.0;
    this.beta = DQN_CONFIG.beta;
    this.pool.clear();
  }
  
  /**
   * Serializes buffer to plain object.
   * @returns {Object} Serialized data
   */
  serialize() {
    const { pool, stateSize, size, priorityTree } = this;
    
    // Flatten states for JSON serialization
    const states = [];
    const nextStates = [];
    const priorities = [];
    
    for (let i = 0; i < size; i++) {
      const offset = i * stateSize;
      states.push(Array.from(pool.states.subarray(offset, offset + stateSize)));
      nextStates.push(Array.from(pool.nextStates.subarray(offset, offset + stateSize)));
      priorities.push(priorityTree.get(i));
    }
    
    return {
      type: 'prioritized',
      capacity: this.capacity,
      stateSize,
      position: this.position,
      size,
      totalAdded: this.totalAdded,
      alpha: this.alpha,
      beta: this.beta,
      maxPriority: this.maxPriority,
      states,
      actions: Array.from(pool.actions.subarray(0, size)),
      rewards: Array.from(pool.rewards.subarray(0, size)),
      nextStates,
      dones: Array.from(pool.dones.subarray(0, size)),
      priorities
    };
  }
  
  /**
   * Loads buffer from serialized data.
   * @param {Object} data - Serialized buffer data
   */
  deserialize(data) {
    if (DEBUG && data.stateSize !== this.stateSize) {
      console.warn(
        `StateSize mismatch: buffer=${this.stateSize}, data=${data.stateSize}`
      );
    }
    
    this.position = data.position;
    this.size = data.size;
    this.totalAdded = data.totalAdded;
    this.alpha = data.alpha;
    this.beta = data.beta;
    this.maxPriority = data.maxPriority;
    
    // Clear and rebuild tree
    this.priorityTree.clear();
    
    // Restore experiences
    for (let i = 0; i < this.size; i++) {
      this.pool.store(
        i,
        data.states[i],
        data.actions[i],
        data.rewards[i],
        data.nextStates[i],
        data.dones[i]
      );
      this.priorityTree.set(i, data.priorities[i]);
    }
  }
}

// ============================================================================
// FACTORY FUNCTIONS
// ============================================================================

/**
 * Creates a uniform replay buffer.
 * @param {ReplayBufferConfig} config - Buffer configuration
 * @returns {ReplayBuffer}
 */
export function createReplayBuffer(config = {}) {
  return new ReplayBuffer(config);
}

/**
 * Creates a prioritized replay buffer.
 * @param {ReplayBufferConfig} config - Buffer configuration
 * @returns {PrioritizedReplayBuffer}
 */
export function createPrioritizedReplayBuffer(config = {}) {
  return new PrioritizedReplayBuffer(config);
}

/**
 * Creates a buffer from serialized data.
 * @param {Object} data - Serialized buffer data
 * @returns {ReplayBuffer|PrioritizedReplayBuffer}
 */
export function createFromSerialized(data) {
  const config = {
    capacity: data.capacity,
    stateSize: data.stateSize
  };
  
  let buffer;
  
  if (data.type === 'prioritized') {
    config.alpha = data.alpha;
    config.beta = data.beta;
    buffer = new PrioritizedReplayBuffer(config);
  } else if (data.type === 'uniform') {
    buffer = new ReplayBuffer(config);
  } else {
    throw new Error(`Unknown buffer type: ${data.type}`);
  }
  
  buffer.deserialize(data);
  return buffer;
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  ReplayBuffer,
  PrioritizedReplayBuffer,
  createReplayBuffer,
  createPrioritizedReplayBuffer,
  createFromSerialized,
  DEFAULT_CONFIG,
  DQN_CONFIG,
  LARGE_BUFFER_CONFIG,
  DEBUG
};
