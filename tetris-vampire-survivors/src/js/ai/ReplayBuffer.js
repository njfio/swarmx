/**
 * ReplayBuffer - Experience replay buffer for DQN training
 */

export class ReplayBuffer {
  /**
   * @param {number} capacity - Maximum buffer size
   */
  constructor(capacity = 50000) {
    this.capacity = capacity;
    this.buffer = [];
    this.position = 0;
    this.size = 0;
  }

  /**
   * Store an experience
   * @param {Float32Array} state - Current state
   * @param {number} action - Action taken
   * @param {number} reward - Reward received
   * @param {Float32Array} nextState - Next state
   * @param {boolean} done - Whether episode ended
   */
  push(state, action, reward, nextState, done) {
    const experience = {
      state: new Float32Array(state),
      action,
      reward,
      nextState: new Float32Array(nextState),
      done
    };

    if (this.size < this.capacity) {
      this.buffer.push(experience);
      this.size++;
    } else {
      this.buffer[this.position] = experience;
    }

    this.position = (this.position + 1) % this.capacity;
  }

  /**
   * Sample a random batch of experiences
   * @param {number} batchSize - Number of experiences to sample
   * @returns {Object} Batch with states, actions, rewards, nextStates, dones
   */
  sample(batchSize) {
    if (this.size < batchSize) {
      return null;
    }

    const indices = [];
    const batch = {
      states: [],
      actions: [],
      rewards: [],
      nextStates: [],
      dones: []
    };

    // Sample without replacement
    while (indices.length < batchSize) {
      const idx = Math.floor(Math.random() * this.size);
      if (!indices.includes(idx)) {
        indices.push(idx);
      }
    }

    for (const idx of indices) {
      const exp = this.buffer[idx];
      batch.states.push(exp.state);
      batch.actions.push(exp.action);
      batch.rewards.push(exp.reward);
      batch.nextStates.push(exp.nextState);
      batch.dones.push(exp.done);
    }

    return batch;
  }

  /**
   * Get buffer size
   * @returns {number} Current number of experiences
   */
  getSize() {
    return this.size;
  }

  /**
   * Check if buffer has enough samples
   * @param {number} minSize - Minimum required size
   * @returns {boolean} True if buffer has enough samples
   */
  canSample(minSize) {
    return this.size >= minSize;
  }

  /**
   * Clear the buffer
   */
  clear() {
    this.buffer = [];
    this.position = 0;
    this.size = 0;
  }

  /**
   * Get buffer statistics
   * @returns {Object} Buffer stats
   */
  getStats() {
    return {
      size: this.size,
      capacity: this.capacity,
      utilization: this.size / this.capacity
    };
  }

  /**
   * Serialize buffer to JSON
   * @returns {Object} Serialized buffer
   */
  save() {
    return {
      capacity: this.capacity,
      position: this.position,
      size: this.size,
      buffer: this.buffer.map(exp => ({
        state: Array.from(exp.state),
        action: exp.action,
        reward: exp.reward,
        nextState: Array.from(exp.nextState),
        done: exp.done
      }))
    };
  }

  /**
   * Load buffer from serialized data
   * @param {Object} data - Serialized buffer data
   */
  load(data) {
    if (!data || !data.buffer) {
      throw new Error('Invalid buffer data');
    }

    this.capacity = data.capacity || this.capacity;
    this.position = data.position || 0;
    this.size = data.size || data.buffer.length;
    this.buffer = data.buffer.map(exp => ({
      state: new Float32Array(exp.state),
      action: exp.action,
      reward: exp.reward,
      nextState: new Float32Array(exp.nextState),
      done: exp.done
    }));
  }
}
