/**
 * @module types
 * @description TypeScript-style type definitions for the ReplayBuffer system.
 * 
 * This file documents the type interfaces and memory layout conventions
 * used by the optimized replay buffer implementation.
 * 
 * ## Memory Layout
 * 
 * ### Experience Pool (Contiguous Arrays)
 * 
 * Instead of storing individual Experience objects, we use contiguous typed arrays
 * for better cache utilization and reduced memory overhead:
 * 
 * ```
 * States:      Float32Array[capacity * stateSize]
 *              Layout: [s0_0, s0_1, ..., s0_n, s1_0, s1_1, ..., s1_n, ...]
 *              Access: states[index * stateSize + offset]
 * 
 * NextStates:  Float32Array[capacity * stateSize]
 *              Same layout as States
 * 
 * Actions:     Int8Array[capacity]
 *              Direct index access
 * 
 * Rewards:     Float32Array[capacity]
 *              Direct index access
 * 
 * Dones:       Uint8Array[capacity]
 *              0 = false, 1 = true
 * ```
 * 
 * ### Sum Tree
 * 
 * Binary tree for O(log n) priority sampling:
 * 
 * ```
 * Tree:        Float64Array[2 * capacity - 1]
 *              Indices 0 to capacity-2: internal nodes (sums)
 *              Indices capacity-1 to 2*capacity-2: leaf nodes (priorities)
 * 
 * Navigation:
 *              Parent of node i: (i - 1) >> 1
 *              Left child of node i: (i << 1) + 1
 *              Right child of node i: (i << 1) + 2
 * ```
 * 
 * @author Ninja Gaiden AI Team
 * @version 1.0.0
 */

// ============================================================================
// Core Types
// ============================================================================

/**
 * Configuration for replay buffer creation.
 * @typedef {Object} ReplayBufferConfig
 * @property {number} capacity - Maximum number of experiences to store
 * @property {number} stateSize - Size of each state vector (required for contiguous storage)
 * @property {number} [alpha=0] - Priority exponent (0 = uniform, 1 = full prioritization)
 * @property {number} [beta=0] - Importance sampling exponent (0 = no correction, 1 = full correction)
 * @property {number} [betaIncrement=0] - Per-sample increase of beta
 * @property {number} [epsilon=1e-6] - Small constant for numerical stability
 * @property {number} [maxPriority=1.0] - Priority for new experiences
 */

/**
 * Batch of sampled experiences using contiguous arrays.
 * 
 * All arrays are pre-allocated and reused across sample calls to avoid
 * memory allocation in the hot path.
 * 
 * @typedef {Object} SampledBatch
 * @property {Float32Array} states - Batched states [batchSize * stateSize]
 *                                  Layout: [s0_0, s0_1, ..., batch0_n, s1_0, ...]
 *                                  Access: states[i * stateSize + offset]
 * @property {Int8Array} actions - Batched actions [batchSize]
 * @property {Float32Array} rewards - Batched rewards [batchSize]
 * @property {Float32Array} nextStates - Batched next states [batchSize * stateSize]
 * @property {Uint8Array} dones - Batched terminal flags [batchSize]
 * @property {number[]} indices - Indices of sampled experiences in the buffer
 * @property {Float32Array} weights - Importance sampling weights [batchSize]
 */

/**
 * Buffer statistics and health information.
 * @typedef {Object} BufferStats
 * @property {number} size - Current number of experiences in buffer
 * @property {number} capacity - Maximum capacity
 * @property {number} totalAdded - Total experiences added lifetime
 * @property {boolean} isFull - Whether buffer is at capacity
 * @property {number} [avgPriority] - Average priority (PER only)
 * @property {number} [maxPriority] - Current maximum priority (PER only)
 * @property {number} [beta] - Current beta value (PER only)
 */

// ============================================================================
// Internal Types
// ============================================================================

/**
 * Experience pool with contiguous memory layout.
 * @typedef {Object} ExperiencePool
 * @property {number} capacity - Maximum capacity
 * @property {number} stateSize - State vector size
 * @property {Float32Array} states - All states [capacity * stateSize]
 * @property {Float32Array} nextStates - All next states [capacity * stateSize]
 * @property {Int8Array} actions - All actions [capacity]
 * @property {Float32Array} rewards - All rewards [capacity]
 * @property {Uint8Array} dones - All terminal flags [capacity]
 * @property {number} nextSlot - Next write position
 */

/**
 * Sum tree for priority-based sampling.
 * @typedef {Object} SumTree
 * @property {number} capacity - Number of leaf nodes
 * @property {Float64Array} tree - Tree node values [2 * capacity - 1]
 * @property {number} size - Current number of valid leaves
 * @property {number} total - Sum of all priorities (cached)
 */

// ============================================================================
// Utility Types
// ============================================================================

/**
 * Typed array view into contiguous state data.
 * Does not copy data, just provides a view.
 * @typedef {Float32Array} StateView
 */

/**
 * Index into the experience pool.
 * @typedef {number} ExperienceIndex
 */

/**
 * Priority value for prioritized sampling.
 * @typedef {number} Priority
 */

/**
 * TD-error value used for priority computation.
 * @typedef {number} TDError
 */

/**
 * Importance sampling weight.
 * @typedef {number} ISWeight
 */

// ============================================================================
// Configuration Presets
// ============================================================================

/**
 * Default configuration for basic replay buffer.
 * @constant {ReplayBufferConfig}
 */
export const DEFAULT_CONFIG = {
  capacity: 100000,
  stateSize: 64,
  alpha: 0,
  beta: 0,
  betaIncrement: 0,
  epsilon: 1e-6,
  maxPriority: 1.0
};

/**
 * Configuration optimized for DQN training.
 * @constant {ReplayBufferConfig}
 */
export const DQN_CONFIG = {
  capacity: 100000,
  stateSize: 64,
  alpha: 0.6,
  beta: 0.4,
  betaIncrement: 0.001,
  epsilon: 1e-6,
  maxPriority: 1.0
};

/**
 * Configuration for large-scale training.
 * @constant {ReplayBufferConfig}
 */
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
// Memory Layout Documentation
// ============================================================================

/**
 * Memory usage comparison (approximate):
 * 
 * Old Implementation (individual objects):
 * - Each Experience: ~200 bytes (object overhead + array allocations)
 * - 100k experiences: ~20 MB
 * - Sampling overhead: GC pressure from temporary arrays
 * 
 * New Implementation (contiguous arrays):
 * - States: capacity * stateSize * 4 bytes (Float32)
 * - NextStates: capacity * stateSize * 4 bytes
 * - Actions: capacity * 1 byte (Int8)
 * - Rewards: capacity * 4 bytes (Float32)
 * - Dones: capacity * 1 byte (Uint8)
 * - Total: capacity * (stateSize * 8 + 6) bytes
 * - 100k experiences, stateSize=64: ~51.2 MB (but cache-friendly)
 * - Sampling: Zero allocation, views only
 * 
 * Benefits of contiguous layout:
 * 1. Better cache locality when accessing sequential experiences
 * 2. Efficient batch operations (memcpy-style copies)
 * 3. No GC pressure from individual object allocation
 * 4. Can use SIMD operations on typed arrays
 * 5. Easier to serialize/deserialize
 */

/**
 * Example memory calculation for common configurations:
 * 
 * Small buffer (10k experiences, 32-dim state):
 *   10000 * (32 * 8 + 6) = 2.62 MB
 * 
 * Medium buffer (100k experiences, 64-dim state):
 *   100000 * (64 * 8 + 6) = 51.2 MB
 * 
 * Large buffer (1M experiences, 128-dim state):
 *   1000000 * (128 * 8 + 6) = 1.02 GB
 */

// ============================================================================
// Performance Characteristics
// ============================================================================

/**
 * Time Complexity:
 * 
 * Operation              | Old Implementation | New Implementation
 * -----------------------|-------------------|-------------------
 * push()                 | O(1) amortized    | O(1)
 * sample() (uniform)     | O(batchSize)      | O(batchSize)
 * sample() (PER)         | O(n)              | O(batchSize * log n)
 * updatePriorities()     | O(batchSize)      | O(batchSize * log n)
 * clear()                | O(n)              | O(1)
 * serialize()            | O(n * stateSize)  | O(n * stateSize)
 * deserialize()          | O(n * stateSize)  | O(n * stateSize)
 * 
 * Space Complexity:
 * 
 * Component              | Old Implementation | New Implementation
 * -----------------------|-------------------|-------------------
 * Experience storage     | O(n * stateSize)  | O(n * stateSize)
 * Priority tree          | N/A               | O(n)
 * Object overhead        | O(n * 100 bytes)  | 0 (no objects)
 * Sampling buffers       | O(batchSize) alloc| O(max_batch) pre-alloc
 */

// ============================================================================
// Usage Examples
// ============================================================================

/**
 * Example: Uniform Buffer with Batch Sampling
 * 
 * ```javascript
 * import { createReplayBuffer } from './ReplayBuffer';
 * 
 * const buffer = createReplayBuffer({
 *   capacity: 100000,
 *   stateSize: 64  // Required for contiguous storage
 * });
 * 
 * // Add experiences
 * for (let i = 0; i < 1000; i++) {
 *   const state = new Float32Array(64);
 *   const action = Math.floor(Math.random() * 4);
 *   const reward = Math.random();
 *   const nextState = new Float32Array(64);
 *   const done = i % 100 === 99;
 *   
 *   buffer.push(state, action, reward, nextState, done);
 * }
 * 
 * // Sample batch (zero allocation)
 * const batch = buffer.sample(32);
 * 
 * // Access batched data
 * for (let i = 0; i < 32; i++) {
 *   const stateOffset = i * 64;
 *   const state = batch.states.subarray(stateOffset, stateOffset + 64);
 *   const action = batch.actions[i];
 *   const reward = batch.rewards[i];
 *   // ... use for training
 * }
 * ```
 * 
 * Example: Prioritized Buffer with TD-Error Updates
 * 
 * ```javascript
 * import { createPrioritizedReplayBuffer } from './ReplayBuffer';
 * 
 * const buffer = createPrioritizedReplayBuffer({
 *   capacity: 100000,
 *   stateSize: 64,
 *   alpha: 0.6,
 *   beta: 0.4,
 *   betaIncrement: 0.001
 * });
 * 
 * // Sample and update priorities
 * const { states, actions, rewards, nextStates, dones, indices, weights } = 
 *   buffer.sample(32);
 * 
 * // Compute TD-errors (example)
 * const tdErrors = computeTDErrors(states, actions, rewards, nextStates, dones);
 * 
 * // Update priorities
 * buffer.updatePriorities(indices, tdErrors);
 * ```
 */

export default {
  DEFAULT_CONFIG,
  DQN_CONFIG,
  LARGE_BUFFER_CONFIG
};
