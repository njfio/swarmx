/**
 * @module ReplayBuffer
 * @description Experience Replay Buffer implementation for Deep Reinforcement Learning.
 * 
 * This module provides both uniform and prioritized experience replay buffers
 * for use with Deep Q-Networks (DQN) and other reinforcement learning algorithms.
 * 
 * ## Overview
 * 
 * Experience replay is a fundamental technique in deep reinforcement learning that:
 * - Stores agent experiences (state, action, reward, next_state, done)
 * - Breaks temporal correlations in training data
 * - Enables efficient reuse of past experiences
 * - Stabilizes training of neural networks
 * 
 * ## Prioritized Experience Replay (PER)
 * 
 * This implementation supports Prioritized Experience Replay, which:
 * - Samples important transitions more frequently
 * - Uses TD-error as a priority measure
 * - Applies importance sampling to correct bias
 * - Significantly improves learning efficiency
 * 
 * @example
 * // Basic usage with uniform sampling
 * import { createReplayBuffer } from './ReplayBuffer';
 * 
 * const buffer = createReplayBuffer({ capacity: 10000 });
 * buffer.push(state, action, reward, nextState, done);
 * const batch = buffer.sample(32);
 * 
 * @example
 * // Prioritized Experience Replay
 * import { createPrioritizedReplayBuffer } from './ReplayBuffer';
 * 
 * const buffer = createPrioritizedReplayBuffer({
 *   capacity: 50000,
 *   alpha: 0.6,
 *   beta: 0.4,
 *   betaIncrement: 0.001
 * });
 * 
 * // After computing TD-errors
 * buffer.updatePriorities(indices, tdErrors);
 * 
 * @author Ninja Gaiden AI Team
 * @version 1.0.0
 */

/**
 * @typedef {Object} ReplayBufferConfig
 * @property {number} capacity - Maximum number of experiences to store
 * @property {number} [alpha=0] - Priority exponent (0 = uniform, 1 = full prioritization)
 * @property {number} [beta=0] - Importance sampling exponent (0 = no correction, 1 = full correction)
 * @property {number} [betaIncrement=0] - Per-sample increase of beta
 * @property {number} [epsilon=1e-6] - Small constant added to priorities for numerical stability
 * @property {number} [maxPriority=1.0] - Maximum priority for new experiences
 * @property {boolean} [useFloat32=true] - Use Float32Array for states to save memory
 */

/**
 * @typedef {Object} Experience
 * @property {Float32Array|number[]} state - Current state observation
 * @property {number} action - Action taken
 * @property {number} reward - Reward received
 * @property {Float32Array|number[]} nextState - Next state observation
 * @property {boolean} done - Whether episode terminated
 */

/**
 * @typedef {Object} SampledBatch
 * @property {Experience[]} experiences - Array of sampled experiences
 * @property {number[]} indices - Indices of sampled experiences in buffer
 * @property {Float32Array} weights - Importance sampling weights
 */

/**
 * @typedef {Object} BufferStats
 * @property {number} size - Current number of experiences in buffer
 * @property {number} capacity - Maximum capacity
 * @property {number} totalAdded - Total experiences added (may exceed capacity)
 * @property {boolean} isFull - Whether buffer is at capacity
 * @property {number} [avgPriority] - Average priority (PER only)
 * @property {number} [maxPriority] - Current maximum priority (PER only)
 * @property {number} [beta] - Current beta value (PER only)
 */

// ============================================================================
// CONSTANTS
// ============================================================================

/**
 * Default configuration values for replay buffers.
 * @constant {ReplayBufferConfig}
 */
export const DEFAULT_CONFIG = {
  capacity: 100000,
  alpha: 0,
  beta: 0,
  betaIncrement: 0,
  epsilon: 1e-6,
  maxPriority: 1.0,
  useFloat32: true
};

/**
 * Configuration optimized for DQN training.
 * Uses moderate prioritization with full importance sampling correction.
 * @constant {ReplayBufferConfig}
 */
export const DQN_CONFIG = {
  capacity: 100000,
  alpha: 0.6,
  beta: 0.4,
  betaIncrement: 0.001,
  epsilon: 1e-6,
  maxPriority: 1.0,
  useFloat32: true
};

/**
 * Configuration for large-scale training with high memory efficiency.
 * @constant {ReplayBufferConfig}
 */
export const LARGE_BUFFER_CONFIG = {
  capacity: 1000000,
  alpha: 0.6,
  beta: 0.4,
  betaIncrement: 0.0001,
  epsilon: 1e-6,
  maxPriority: 1.0,
  useFloat32: true
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Creates a deep copy of an array or Float32Array.
 * 
 * @param {Float32Array|number[]} arr - Array to copy
 * @returns {Float32Array|number[]} Deep copy of the array
 * @private
 */
function copyArray(arr) {
  if (arr instanceof Float32Array) {
    return new Float32Array(arr);
  }
  return [...arr];
}

/**
 * Samples `n` unique random indices from the range [0, max).
 * Uses Fisher-Yates shuffle for efficient sampling.
 * 
 * @param {number} n - Number of indices to sample
 * @param {number} max - Upper bound (exclusive) for indices
 * @returns {number[]} Array of unique random indices
 * @private
 */
function sampleUniqueIndices(n, max) {
  if (n >= max) {
    // Return all indices if requesting more than available
    return Array.from({ length: max }, (_, i) => i);
  }
  
  const indices = [];
  const available = Array.from({ length: max }, (_, i) => i);
  
  for (let i = 0; i < n; i++) {
    const randomIndex = Math.floor(Math.random() * available.length);
    indices.push(available[randomIndex]);
    // Swap with last element and pop for O(1) removal
    available[randomIndex] = available[available.length - 1];
    available.pop();
  }
  
  return indices;
}

// ============================================================================
// UNIFORM REPLAY BUFFER
// ============================================================================

/**
 * Uniform Experience Replay Buffer.
 * 
 * Samples experiences uniformly at random from the buffer.
 * This is the simplest form of experience replay and works well
 * for many DQN variants.
 * 
 * ## Algorithm
 * 
 * 1. **Storage**: Experiences are stored in a circular buffer
 *    - When buffer is full, oldest experiences are overwritten
 *    - O(1) insertion time
 * 
 * 2. **Sampling**: Random uniform sampling without replacement
 *    - Each experience has equal probability of selection
 *    - O(batch_size) sampling time
 * 
 * ## Memory Management
 * 
 * - Uses Float32Array for state storage (configurable)
 * - Pre-allocates arrays to avoid dynamic resizing
 * - Circular buffer avoids memory fragmentation
 * 
 * @example
 * const buffer = new ReplayBuffer({ capacity: 50000 });
 * 
 * // Store experience
 * buffer.push(state, action, reward, nextState, done);
 * 
 * // Sample batch for training
 * if (buffer.size >= batchSize) {
 *   const { experiences, indices } = buffer.sample(batchSize);
 *   // Train network...
 * }
 */
export class ReplayBuffer {
  /**
   * Creates a new uniform replay buffer.
   * 
   * @param {ReplayBufferConfig} config - Buffer configuration
   * @param {number} config.capacity - Maximum number of experiences to store
   * @param {boolean} [config.useFloat32=true] - Use Float32Array for memory efficiency
   * 
   * @throws {Error} If capacity is not a positive integer
   */
  constructor(config = {}) {
    const finalConfig = { ...DEFAULT_CONFIG, ...config };
    
    // Validate configuration
    if (!Number.isInteger(finalConfig.capacity) || finalConfig.capacity <= 0) {
      throw new Error('capacity must be a positive integer');
    }
    
    /** @type {number} Maximum buffer capacity */
    this.capacity = finalConfig.capacity;
    
    /** @type {boolean} Use Float32Array for state storage */
    this.useFloat32 = finalConfig.useFloat32;
    
    // Pre-allocated storage arrays
    /** @type {Array<Float32Array|number[]>} State storage */
    this.states = new Array(this.capacity);
    
    /** @type {Int8Array} Action storage (supports 128 actions) */
    this.actions = new Int8Array(this.capacity);
    
    /** @type {Float32Array} Reward storage */
    this.rewards = new Float32Array(this.capacity);
    
    /** @type {Array<Float32Array|number[]>} Next state storage */
    this.nextStates = new Array(this.capacity);
    
    /** @type {Uint8Array} Terminal flag storage (boolean as 0/1) */
    this.dones = new Uint8Array(this.capacity);
    
    /** @type {number} Current write position (circular index) */
    this.position = 0;
    
    /** @type {number} Current number of valid experiences */
    this.size = 0;
    
    /** @type {number} Total experiences added (lifetime counter) */
    this.totalAdded = 0;
    
    // Bind methods for potential use as callbacks
    this.push = this.push.bind(this);
    this.sample = this.sample.bind(this);
  }
  
  /**
   * Adds a new experience to the buffer.
   * 
   * Uses circular buffer strategy: when buffer is full, the oldest
   * experience is overwritten. This ensures O(1) insertion time and
   * maintains a sliding window of recent experiences.
   * 
   * @param {Float32Array|number[]} state - Current state observation
   * @param {number} action - Action taken (will be clamped to Int8 range)
   * @param {number} reward - Reward received
   * @param {Float32Array|number[]} nextState - Next state observation
   * @param {boolean} done - Whether episode terminated
   * 
   * @example
   * // Store a transition
   * buffer.push(
   *   new Float32Array([1.0, 0.5, -0.3]),  // state
   *   2,                                    // action (e.g., JUMP)
   *   1.0,                                  // reward
   *   new Float32Array([1.1, 0.6, -0.2]),  // next state
   *   false                                 // not terminal
   * );
   */
  push(state, action, reward, nextState, done) {
    // Store state (with optional Float32 conversion)
    this.states[this.position] = this.useFloat32 
      ? new Float32Array(state) 
      : copyArray(state);
    
    // Store action (clamped to Int8 range)
    this.actions[this.position] = Math.max(-128, Math.min(127, Math.floor(action)));
    
    // Store reward
    this.rewards[this.position] = reward;
    
    // Store next state
    this.nextStates[this.position] = this.useFloat32 
      ? new Float32Array(nextState) 
      : copyArray(nextState);
    
    // Store terminal flag
    this.dones[this.position] = done ? 1 : 0;
    
    // Update position and size
    this.position = (this.position + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.totalAdded++;
  }
  
  /**
   * Samples a batch of experiences uniformly at random.
   * 
   * Sampling is done without replacement to ensure diversity in the batch.
   * Returns importance sampling weights of 1.0 for all samples (no correction needed).
   * 
   * @param {number} batchSize - Number of experiences to sample
   * @returns {SampledBatch} Sampled batch with experiences, indices, and weights
   * 
   * @throws {Error} If batchSize exceeds buffer size
   * 
   * @example
   * const { experiences, indices, weights } = buffer.sample(32);
   * 
   * experiences.forEach((exp, i) => {
   *   console.log(`Experience ${indices[i]}: reward=${exp.reward}, weight=${weights[i]}`);
   * });
   */
  sample(batchSize) {
    if (batchSize > this.size) {
      throw new Error(
        `Cannot sample ${batchSize} experiences from buffer of size ${this.size}`
      );
    }
    
    // Sample unique indices
    const indices = sampleUniqueIndices(batchSize, this.size);
    
    // Retrieve experiences
    const experiences = indices.map(idx => ({
      state: this.states[idx],
      action: this.actions[idx],
      reward: this.rewards[idx],
      nextState: this.nextStates[idx],
      done: this.dones[idx] === 1
    }));
    
    // Uniform weights (no importance sampling correction needed)
    const weights = new Float32Array(batchSize).fill(1.0);
    
    return { experiences, indices, weights };
  }
  
  /**
   * Returns the current number of valid experiences in the buffer.
   * 
   * @returns {number} Number of experiences stored
   */
  get length() {
    return this.size;
  }
  
  /**
   * Checks if the buffer has enough experiences for sampling.
   * 
   * @param {number} batchSize - Minimum number of experiences needed
   * @returns {boolean} True if buffer has at least batchSize experiences
   */
  canSample(batchSize) {
    return this.size >= batchSize;
  }
  
  /**
   * Returns buffer statistics and health information.
   * 
   * @returns {BufferStats} Buffer statistics
   * 
   * @example
   * const stats = buffer.getStats();
   * console.log(`Buffer: ${stats.size}/${stats.capacity} (${stats.isFull ? 'full' : 'filling'})`);
   */
  getStats() {
    return {
      size: this.size,
      capacity: this.capacity,
      totalAdded: this.totalAdded,
      isFull: this.size >= this.capacity
    };
  }
  
  /**
   * Clears all experiences from the buffer.
   * Resets position and size counters but maintains allocated memory.
   */
  clear() {
    this.position = 0;
    this.size = 0;
    // Note: We don't clear the arrays to avoid allocation overhead
    // Old data will be overwritten naturally
  }
  
  /**
   * Serializes the buffer to a plain object for saving.
   * 
   * @returns {Object} Serialized buffer data
   * 
   * @example
   * const data = buffer.serialize();
   * localStorage.setItem('replay_buffer', JSON.stringify(data));
   */
  serialize() {
    return {
      type: 'uniform',
      capacity: this.capacity,
      position: this.position,
      size: this.size,
      totalAdded: this.totalAdded,
      states: Array.from({ length: this.size }, (_, i) => 
        Array.from(this.states[i])
      ),
      actions: Array.from(this.actions.slice(0, this.size)),
      rewards: Array.from(this.rewards.slice(0, this.size)),
      nextStates: Array.from({ length: this.size }, (_, i) => 
        Array.from(this.nextStates[i])
      ),
      dones: Array.from(this.dones.slice(0, this.size))
    };
  }
  
  /**
   * Loads buffer state from serialized data.
   * 
   * @param {Object} data - Serialized buffer data from serialize()
   * 
   * @example
   * const data = JSON.parse(localStorage.getItem('replay_buffer'));
   * buffer.deserialize(data);
   */
  deserialize(data) {
    if (data.capacity !== this.capacity) {
      console.warn(
        `Capacity mismatch: buffer=${this.capacity}, data=${data.capacity}. ` +
        'Resizing buffer to match.'
      );
      this.capacity = data.capacity;
    }
    
    this.position = data.position;
    this.size = data.size;
    this.totalAdded = data.totalAdded;
    
    // Restore experiences
    for (let i = 0; i < this.size; i++) {
      this.states[i] = new Float32Array(data.states[i]);
      this.actions[i] = data.actions[i];
      this.rewards[i] = data.rewards[i];
      this.nextStates[i] = new Float32Array(data.nextStates[i]);
      this.dones[i] = data.dones[i];
    }
  }
}

// ============================================================================
// SUM TREE (for Prioritized Experience Replay)
// ============================================================================

/**
 * Sum Tree data structure for efficient priority-based sampling.
 * 
 * A sum tree is a binary tree where:
 * - Leaf nodes store priorities
 * - Internal nodes store the sum of their children's values
 * - Sampling by cumulative sum is O(log n)
 * 
 * This enables efficient proportional prioritization where the
 * probability of sampling index i is:
 * P(i) = priority(i) / sum(priorities)
 * 
 * ## Structure
 * 
 * For capacity N, the tree has 2N - 1 nodes:
 * - Nodes 0 to N-2 are internal nodes
 * - Nodes N-1 to 2N-2 are leaf nodes (data)
 * 
 * @private
 * @example
 * const tree = new SumTree(1000);
 * tree.set(0, 1.5);  // Set priority at index 0
 * tree.set(1, 2.3);  // Set priority at index 1
 * const { index, priority } = tree.sample(3.0);  // Sample by cumulative sum
 */
class SumTree {
  /**
   * Creates a new sum tree.
   * 
   * @param {number} capacity - Number of leaf nodes (data capacity)
   */
  constructor(capacity) {
    /** @type {number} Number of leaf nodes */
    this.capacity = capacity;
    
    // Tree has 2*capacity - 1 total nodes
    // Indices 0 to capacity-2 are internal nodes
    // Indices capacity-1 to 2*capacity-2 are leaf nodes
    /** @type {Float64Array} Tree node values */
    this.tree = new Float64Array(2 * capacity - 1);
    
    /** @type {number} Current number of valid leaves */
    this.size = 0;
  }
  
  /**
   * Returns the total sum of all priorities.
   * This is the root node value.
   * 
   * @returns {number} Sum of all priorities
   */
  get total() {
    return this.tree[0];
  }
  
  /**
   * Updates the priority at a given data index.
   * 
   * @param {number} dataIndex - Index in the data array (0 to capacity-1)
   * @param {number} priority - New priority value (must be >= 0)
   */
  set(dataIndex, priority) {
    if (priority < 0) {
      throw new Error(`Priority must be non-negative, got ${priority}`);
    }
    
    // Convert data index to tree index
    const treeIndex = dataIndex + this.capacity - 1;
    
    // Calculate the change in priority
    const change = priority - this.tree[treeIndex];
    
    // Update the leaf
    this.tree[treeIndex] = priority;
    
    // Propagate change up the tree
    let node = treeIndex;
    while (node > 0) {
      node = Math.floor((node - 1) / 2);  // Parent node
      this.tree[node] += change;
    }
    
    // Update size if this is a new leaf
    if (dataIndex >= this.size) {
      this.size = dataIndex + 1;
    }
  }
  
  /**
   * Retrieves the priority at a given data index.
   * 
   * @param {number} dataIndex - Index in the data array
   * @returns {number} Priority value at the index
   */
  get(dataIndex) {
    const treeIndex = dataIndex + this.capacity - 1;
    return this.tree[treeIndex];
  }
  
  /**
   * Samples a data index by cumulative sum.
   * 
   * Uses binary search to find the leaf node where the cumulative sum
   * first exceeds the given value.
   * 
   * @param {number} cumulativeSum - Target cumulative sum (0 <= value < total)
   * @returns {{ dataIndex: number, priority: number }} Sampled index and its priority
   */
  sample(cumulativeSum) {
    let node = 0;  // Start at root
    
    // Traverse down to find the leaf
    while (node < this.capacity - 1) {
      const leftChild = 2 * node + 1;
      const rightChild = leftChild + 1;
      
      if (cumulativeSum <= this.tree[leftChild]) {
        // Go left
        node = leftChild;
      } else {
        // Go right, adjust sum
        cumulativeSum -= this.tree[leftChild];
        node = rightChild;
      }
    }
    
    // Convert tree index to data index
    const dataIndex = node - this.capacity + 1;
    return { dataIndex, priority: this.tree[node] };
  }
  
  /**
   * Returns the minimum priority among all leaves.
   * Used for computing importance sampling weights.
   * 
   * @returns {number} Minimum priority value
   */
  min() {
    if (this.size === 0) return 0;
    
    let min = Infinity;
    const startIdx = this.capacity - 1;
    const endIdx = startIdx + this.size;
    
    for (let i = startIdx; i < endIdx; i++) {
      if (this.tree[i] < min) {
        min = this.tree[i];
      }
    }
    
    return min;
  }
}

// ============================================================================
// PRIORITIZED REPLAY BUFFER
// ============================================================================

/**
 * Prioritized Experience Replay Buffer.
 * 
 * Implements the algorithm from "Prioritized Experience Replay" (Schaul et al., 2015).
 * Transitions with higher TD-error are sampled more frequently, leading to
 * faster and more stable learning.
 * 
 * ## Priority Computation
 * 
 * Each transition i has a priority p_i, computed as:
 * ```
 * p_i = (|δ_i| + ε)^α
 * ```
 * where:
 * - δ_i is the TD-error
 * - ε (epsilon) is a small constant for numerical stability
 * - α (alpha) controls prioritization strength (0 = uniform, 1 = full)
 * 
 * ## Sampling Probability
 * 
 * The probability of sampling transition i is:
 * ```
 * P(i) = p_i / Σ_k p_k
 * ```
 * 
 * ## Importance Sampling Weights
 * 
 * To correct for the bias introduced by prioritization, we use
 * importance sampling weights:
 * ```
 * w_i = (N · P(i))^(-β)
 * ```
 * where:
 * - N is the buffer size
 * - β (beta) controls the correction strength
 * 
 * Weights are normalized by dividing by max(w_i) to keep them ≤ 1.
 * 
 * ## Beta Annealing
 * 
 * β is typically annealed from an initial value (e.g., 0.4) to 1.0
 * over training. This ensures:
 * - Early training: High exploration via prioritization
 * - Later training: Unbiased updates as β → 1
 * 
 * @example
 * const buffer = new PrioritizedReplayBuffer({
 *   capacity: 100000,
 *   alpha: 0.6,    // Prioritization exponent
 *   beta: 0.4,     // Initial importance sampling exponent
 *   betaIncrement: 0.001  // Beta annealing rate
 * });
 * 
 * // Sample batch (returns importance weights)
 * const { experiences, indices, weights } = buffer.sample(32);
 * 
 * // After computing TD-errors, update priorities
 * const tdErrors = computeTDErrors(experiences, predictions);
 * buffer.updatePriorities(indices, tdErrors);
 */
export class PrioritizedReplayBuffer {
  /**
   * Creates a new prioritized replay buffer.
   * 
   * @param {ReplayBufferConfig} config - Buffer configuration
   * @param {number} config.capacity - Maximum number of experiences
   * @param {number} [config.alpha=0.6] - Priority exponent (0-1)
   * @param {number} [config.beta=0.4] - Initial importance sampling exponent
   * @param {number} [config.betaIncrement=0.001] - Beta increase per sample
   * @param {number} [config.epsilon=1e-6] - Small constant for numerical stability
   * @param {number} [config.maxPriority=1.0] - Priority for new experiences
   * 
   * @throws {Error} If alpha or beta are outside valid range [0, 1]
   */
  constructor(config = {}) {
    const finalConfig = { ...DEFAULT_CONFIG, ...DQN_CONFIG, ...config };
    
    // Validate configuration
    if (!Number.isInteger(finalConfig.capacity) || finalConfig.capacity <= 0) {
      throw new Error('capacity must be a positive integer');
    }
    if (finalConfig.alpha < 0 || finalConfig.alpha > 1) {
      throw new Error('alpha must be in range [0, 1]');
    }
    if (finalConfig.beta < 0 || finalConfig.beta > 1) {
      throw new Error('beta must be in range [0, 1]');
    }
    
    /** @type {number} Maximum buffer capacity */
    this.capacity = finalConfig.capacity;
    
    /** @type {number} Priority exponent (α) */
    this.alpha = finalConfig.alpha;
    
    /** @type {number} Importance sampling exponent (β) */
    this.beta = finalConfig.beta;
    
    /** @type {number} Beta increase per sample */
    this.betaIncrement = finalConfig.betaIncrement;
    
    /** @type {number} Small constant for numerical stability */
    this.epsilon = finalConfig.epsilon;
    
    /** @type {number} Priority assigned to new experiences */
    this.maxPriority = finalConfig.maxPriority;
    
    /** @type {boolean} Use Float32Array for states */
    this.useFloat32 = finalConfig.useFloat32;
    
    // Data storage (same as uniform buffer)
    /** @type {Array<Float32Array|number[]>} State storage */
    this.states = new Array(this.capacity);
    
    /** @type {Int8Array} Action storage */
    this.actions = new Int8Array(this.capacity);
    
    /** @type {Float32Array} Reward storage */
    this.rewards = new Float32Array(this.capacity);
    
    /** @type {Array<Float32Array|number[]>} Next state storage */
    this.nextStates = new Array(this.capacity);
    
    /** @type {Uint8Array} Terminal flag storage */
    this.dones = new Uint8Array(this.capacity);
    
    /** @type {SumTree} Priority tree for proportional sampling */
    this.priorityTree = new SumTree(this.capacity);
    
    /** @type {number} Current write position */
    this.position = 0;
    
    /** @type {number} Current buffer size */
    this.size = 0;
    
    /** @type {number} Total experiences added */
    this.totalAdded = 0;
    
    // Bind methods
    this.push = this.push.bind(this);
    this.sample = this.sample.bind(this);
    this.updatePriorities = this.updatePriorities.bind(this);
  }
  
  /**
   * Adds a new experience with maximum priority.
   * 
   * New experiences are given maxPriority to ensure they are sampled
   * at least once before their priority is updated based on TD-error.
   * 
   * @param {Float32Array|number[]} state - Current state observation
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array|number[]} nextState - Next state observation
   * @param {boolean} done - Whether episode terminated
   * 
   * @example
   * buffer.push(state, action, reward, nextState, done);
   */
  push(state, action, reward, nextState, done) {
    // Store experience data
    this.states[this.position] = this.useFloat32 
      ? new Float32Array(state) 
      : copyArray(state);
    
    this.actions[this.position] = Math.max(-128, Math.min(127, Math.floor(action)));
    this.rewards[this.position] = reward;
    
    this.nextStates[this.position] = this.useFloat32 
      ? new Float32Array(nextState) 
      : copyArray(nextState);
    
    this.dones[this.position] = done ? 1 : 0;
    
    // Set priority (using maxPriority for new experiences)
    this.priorityTree.set(this.position, this.maxPriority);
    
    // Update position and size
    this.position = (this.position + 1) % this.capacity;
    this.size = Math.min(this.size + 1, this.capacity);
    this.totalAdded++;
  }
  
  /**
   * Samples a batch of experiences with prioritization.
   * 
   * Sampling process:
   * 1. Divide priority sum into batchSize segments
   * 2. Sample uniformly within each segment
   * 3. Look up the corresponding experience
   * 4. Compute importance sampling weights
   * 5. Anneal beta toward 1.0
   * 
   * @param {number} batchSize - Number of experiences to sample
   * @returns {SampledBatch} Sampled batch with experiences, indices, and weights
   * 
   * @throws {Error} If batchSize exceeds buffer size
   * 
   * @example
   * const { experiences, indices, weights } = buffer.sample(32);
   * 
   * // Use weights for weighted loss
   * const loss = tf.losses.softmaxCrossEntropy(targets, predictions)
   *   .mul(weights)
   *   .mean();
   */
  sample(batchSize) {
    if (batchSize > this.size) {
      throw new Error(
        `Cannot sample ${batchSize} experiences from buffer of size ${this.size}`
      );
    }
    
    const experiences = [];
    const indices = [];
    const priorities = [];
    
    const segmentLength = this.priorityTree.total / batchSize;
    
    for (let i = 0; i < batchSize; i++) {
      // Sample uniformly within segment
      const low = segmentLength * i;
      const high = segmentLength * (i + 1);
      const cumSum = low + Math.random() * (high - low);
      
      // Find corresponding experience
      const { dataIndex, priority } = this.priorityTree.sample(cumSum);
      
      indices.push(dataIndex);
      priorities.push(priority);
      
      experiences.push({
        state: this.states[dataIndex],
        action: this.actions[dataIndex],
        reward: this.rewards[dataIndex],
        nextState: this.nextStates[dataIndex],
        done: this.dones[dataIndex] === 1
      });
    }
    
    // Compute importance sampling weights
    const weights = this._computeWeights(priorities, batchSize);
    
    // Anneal beta
    this.beta = Math.min(1.0, this.beta + this.betaIncrement);
    
    return { experiences, indices, weights };
  }
  
  /**
   * Computes importance sampling weights for a batch.
   * 
   * Weight formula: w_i = (N · P(i))^(-β) / max(w)
   * 
   * This corrects for the bias introduced by non-uniform sampling.
   * Normalization by max weight ensures weights ≤ 1, which helps
   * with training stability.
   * 
   * @param {number[]} priorities - Priority values for sampled experiences
   * @param {number} batchSize - Number of samples
   * @returns {Float32Array} Importance sampling weights
   * @private
   */
  _computeWeights(priorities, batchSize) {
    const weights = new Float32Array(batchSize);
    const totalPriority = this.priorityTree.total;
    
    // Avoid division by zero
    if (totalPriority === 0) {
      weights.fill(1.0);
      return weights;
    }
    
    // Compute raw weights
    let maxWeight = 0;
    for (let i = 0; i < batchSize; i++) {
      // P(i) = priority_i / total
      const probability = priorities[i] / totalPriority;
      
      // w_i = (N * P(i))^(-beta)
      const weight = Math.pow(this.size * probability, -this.beta);
      weights[i] = weight;
      
      if (weight > maxWeight) {
        maxWeight = weight;
      }
    }
    
    // Normalize by max weight (ensures weights <= 1)
    if (maxWeight > 0) {
      for (let i = 0; i < batchSize; i++) {
        weights[i] /= maxWeight;
      }
    }
    
    return weights;
  }
  
  /**
   * Updates priorities for sampled experiences.
   * 
   * Call this after computing TD-errors for a sampled batch.
   * Priority is computed as: p = (|TD-error| + ε)^α
   * 
   * @param {number[]} indices - Indices of experiences to update
   * @param {number[]} tdErrors - TD-errors for each experience
   * 
   * @throws {Error} If indices and tdErrors have different lengths
   * 
   * @example
   * // After computing TD-errors from the network
   * const tdErrors = computeTDErrors(batch, predictions);
   * buffer.updatePriorities(indices, tdErrors);
   */
  updatePriorities(indices, tdErrors) {
    if (indices.length !== tdErrors.length) {
      throw new Error(
        `Indices length (${indices.length}) must match tdErrors length (${tdErrors.length})`
      );
    }
    
    for (let i = 0; i < indices.length; i++) {
      const index = indices[i];
      const tdError = tdErrors[i];
      
      // Compute priority: p = (|δ| + ε)^α
      const priority = Math.pow(Math.abs(tdError) + this.epsilon, this.alpha);
      
      // Update tree
      this.priorityTree.set(index, priority);
      
      // Track max priority for new experiences
      if (priority > this.maxPriority) {
        this.maxPriority = priority;
      }
    }
  }
  
  /**
   * Returns the current number of valid experiences.
   * 
   * @returns {number} Number of experiences stored
   */
  get length() {
    return this.size;
  }
  
  /**
   * Checks if buffer has enough experiences for sampling.
   * 
   * @param {number} batchSize - Minimum experiences needed
   * @returns {boolean} True if buffer has at least batchSize experiences
   */
  canSample(batchSize) {
    return this.size >= batchSize;
  }
  
  /**
   * Returns buffer statistics including priority information.
   * 
   * @returns {BufferStats} Buffer statistics
   * 
   * @example
   * const stats = buffer.getStats();
   * console.log(`Buffer: ${stats.size}/${stats.capacity}`);
   * console.log(`Beta: ${stats.beta.toFixed(3)}, Max Priority: ${stats.maxPriority.toFixed(3)}`);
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
  
  /**
   * Clears all experiences and resets priorities.
   */
  clear() {
    this.position = 0;
    this.size = 0;
    this.priorityTree = new SumTree(this.capacity);
    this.maxPriority = 1.0;
    this.beta = DQN_CONFIG.beta;
  }
  
  /**
   * Serializes the buffer to a plain object.
   * 
   * @returns {Object} Serialized buffer data including priorities
   */
  serialize() {
    const priorities = [];
    for (let i = 0; i < this.size; i++) {
      priorities.push(this.priorityTree.get(i));
    }
    
    return {
      type: 'prioritized',
      capacity: this.capacity,
      position: this.position,
      size: this.size,
      totalAdded: this.totalAdded,
      alpha: this.alpha,
      beta: this.beta,
      maxPriority: this.maxPriority,
      states: Array.from({ length: this.size }, (_, i) => 
        Array.from(this.states[i])
      ),
      actions: Array.from(this.actions.slice(0, this.size)),
      rewards: Array.from(this.rewards.slice(0, this.size)),
      nextStates: Array.from({ length: this.size }, (_, i) => 
        Array.from(this.nextStates[i])
      ),
      dones: Array.from(this.dones.slice(0, this.size)),
      priorities
    };
  }
  
  /**
   * Loads buffer state from serialized data.
   * 
   * @param {Object} data - Serialized buffer data
   */
  deserialize(data) {
    if (data.capacity !== this.capacity) {
      console.warn(
        `Capacity mismatch: buffer=${this.capacity}, data=${data.capacity}`
      );
    }
    
    this.position = data.position;
    this.size = data.size;
    this.totalAdded = data.totalAdded;
    this.alpha = data.alpha;
    this.beta = data.beta;
    this.maxPriority = data.maxPriority;
    
    // Clear and rebuild tree
    this.priorityTree = new SumTree(this.capacity);
    
    // Restore experiences and priorities
    for (let i = 0; i < this.size; i++) {
      this.states[i] = new Float32Array(data.states[i]);
      this.actions[i] = data.actions[i];
      this.rewards[i] = data.rewards[i];
      this.nextStates[i] = new Float32Array(data.nextStates[i]);
      this.dones[i] = data.dones[i];
      this.priorityTree.set(i, data.priorities[i]);
    }
  }
}

// ============================================================================
// FACTORY FUNCTIONS
// ============================================================================

/**
 * Creates a uniform replay buffer.
 * 
 * This is the simplest form of experience replay, suitable for:
 * - Basic DQN implementations
 * - When prioritization is not needed
 * - Debugging and baseline comparisons
 * 
 * @param {ReplayBufferConfig} config - Buffer configuration
 * @returns {ReplayBuffer} Uniform replay buffer instance
 * 
 * @example
 * // Create buffer for DQN
 * const buffer = createReplayBuffer({ capacity: 100000 });
 * 
 * @example
 * // Create small buffer for testing
 * const testBuffer = createReplayBuffer({ capacity: 1000 });
 */
export function createReplayBuffer(config = {}) {
  return new ReplayBuffer(config);
}

/**
 * Creates a prioritized replay buffer.
 * 
 * Prioritized replay is recommended for most DQN variants as it:
 * - Accelerates learning by focusing on important transitions
 * - Improves sample efficiency
 * - Handles sparse rewards better
 * 
 * @param {ReplayBufferConfig} config - Buffer configuration
 * @returns {PrioritizedReplayBuffer} Prioritized replay buffer instance
 * 
 * @example
 * // Create PER buffer with recommended settings
 * const buffer = createPrioritizedReplayBuffer({
 *   capacity: 100000,
 *   alpha: 0.6,
 *   beta: 0.4,
 *   betaIncrement: 0.001
 * });
 * 
 * @example
 * // Create PER buffer for fast training
 * const fastBuffer = createPrioritizedReplayBuffer({
 *   capacity: 50000,
 *   alpha: 0.7,  // Higher prioritization
 *   beta: 0.5,
 *   betaIncrement: 0.002  // Faster annealing
 * });
 */
export function createPrioritizedReplayBuffer(config = {}) {
  return new PrioritizedReplayBuffer(config);
}

/**
 * Creates a replay buffer from serialized data.
 * 
 * Automatically detects buffer type (uniform or prioritized)
 * and creates the appropriate buffer instance.
 * 
 * @param {Object} data - Serialized buffer data
 * @returns {ReplayBuffer|PrioritizedReplayBuffer} Restored buffer
 * 
 * @throws {Error} If data.type is not recognized
 * 
 * @example
 * // Load from localStorage
 * const savedData = JSON.parse(localStorage.getItem('replay_buffer'));
 * const buffer = createFromSerialized(savedData);
 * 
 * console.log(`Loaded buffer with ${buffer.size} experiences`);
 */
export function createFromSerialized(data) {
  let buffer;
  
  if (data.type === 'prioritized') {
    buffer = new PrioritizedReplayBuffer({
      capacity: data.capacity,
      alpha: data.alpha,
      beta: data.beta
    });
  } else if (data.type === 'uniform') {
    buffer = new ReplayBuffer({
      capacity: data.capacity
    });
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
  LARGE_BUFFER_CONFIG
};
