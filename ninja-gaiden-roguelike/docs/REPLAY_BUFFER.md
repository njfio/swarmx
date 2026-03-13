# Replay Buffer Documentation

## Overview

The Replay Buffer module provides experience replay functionality for Deep Reinforcement Learning (DRL) in the Ninja Gaiden AI system. It implements both uniform and prioritized experience replay, enabling efficient training of Deep Q-Networks (DQN) and other DRL algorithms.

## Table of Contents

- [Quick Start](#quick-start)
- [Core Concepts](#core-concepts)
- [API Reference](#api-reference)
- [Usage Examples](#usage-examples)
- [Performance Considerations](#performance-considerations)
- [Integration with DQN](#integration-with-dqn)
- [Best Practices](#best-practices)
- [Troubleshooting](#troubleshooting)

---

## Quick Start

### Basic Uniform Replay Buffer

```javascript
import { createReplayBuffer } from './ai/ReplayBuffer';

// Create buffer
const buffer = createReplayBuffer({ capacity: 100000 });

// Store experiences
buffer.push(state, action, reward, nextState, done);

// Sample batch for training
if (buffer.canSample(32)) {
  const { experiences, indices, weights } = buffer.sample(32);
  // Train network...
}
```

### Prioritized Experience Replay (PER)

```javascript
import { createPrioritizedReplayBuffer } from './ai/ReplayBuffer';

// Create prioritized buffer
const buffer = createPrioritizedReplayBuffer({
  capacity: 100000,
  alpha: 0.6,      // Prioritization strength
  beta: 0.4,       // Initial IS correction
  betaIncrement: 0.001  // Annealing rate
});

// Sample and update priorities
const { experiences, indices, weights } = buffer.sample(32);
const tdErrors = computeTDErrors(experiences);  // Your TD-error computation
buffer.updatePriorities(indices, tdErrors);
```

---

## Core Concepts

### Experience Replay

Experience replay stores agent transitions `(s, a, r, s', done)` in a buffer and samples them randomly during training. This:

1. **Breaks correlations** between consecutive experiences
2. **Enables data reuse** of rare but important transitions
3. **Stabilizes training** by providing i.i.d. samples

### Uniform vs Prioritized Sampling

| Aspect | Uniform | Prioritized (PER) |
|--------|---------|-------------------|
| Sampling | Random uniform | Based on TD-error |
| Sample efficiency | Lower | Higher (2-3x) |
| Complexity | O(1) | O(log n) |
| Bias correction | None | Importance sampling |
| Best for | Simple tasks, debugging | Complex environments |

### Prioritized Experience Replay (PER)

Based on [Schaul et al., 2015](https://arxiv.org/abs/1511.05952), PER samples transitions proportionally to their TD-error:

**Priority:** `p_i = (|δ_i| + ε)^α`

**Probability:** `P(i) = p_i / Σ p_k`

**Weight:** `w_i = (N · P(i))^(-β) / max(w)`

Where:
- `δ_i` = TD-error
- `ε` = small constant for numerical stability
- `α` = prioritization exponent (0 = uniform, 1 = full prioritization)
- `β` = importance sampling exponent (anneals to 1)

### Sum Tree Data Structure

The `PrioritizedReplayBuffer` uses a sum tree for O(log n) sampling:

```
        [21]              <- Root (sum of all priorities)
       /    \
     [9]    [12]          <- Internal nodes
    /  \    /  \
  [4] [5] [7]  [5]       <- Leaf nodes (data)
```

To sample by cumulative sum, traverse from root to leaf, comparing with left/right children.

---

## API Reference

### ReplayBuffer

#### Constructor

```typescript
new ReplayBuffer(config?: ReplayBufferConfig)
```

**Config Options:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `capacity` | number | 100000 | Maximum experiences |
| `useFloat32` | boolean | true | Use Float32Array for states |

#### Methods

##### `push(state, action, reward, nextState, done): void`

Adds an experience to the buffer.

```typescript
buffer.push(
  new Float32Array([1.0, 0.5, -0.3]),  // state
  2,                                     // action
  1.5,                                   // reward
  new Float32Array([1.1, 0.6, -0.2]),  // nextState
  false                                  // done
);
```

##### `sample(batchSize): SampledBatch`

Samples a batch of experiences uniformly.

**Returns:**
```typescript
{
  experiences: Experience[],  // Sampled transitions
  indices: number[],          // Indices in buffer
  weights: Float32Array       // Always 1.0 for uniform
}
```

##### `canSample(batchSize): boolean`

Checks if buffer has enough experiences.

##### `getStats(): BufferStats`

Returns buffer statistics.

```typescript
{
  size: number,
  capacity: number,
  totalAdded: number,
  isFull: boolean
}
```

##### `clear(): void`

Clears the buffer while maintaining allocated memory.

##### `serialize(): Object`

Serializes buffer to JSON-compatible object.

##### `deserialize(data): void`

Restores buffer from serialized data.

---

### PrioritizedReplayBuffer

#### Constructor

```typescript
new PrioritizedReplayBuffer(config?: ReplayBufferConfig)
```

**Additional Config Options:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `alpha` | number | 0.6 | Priority exponent (0-1) |
| `beta` | number | 0.4 | Initial IS exponent (0-1) |
| `betaIncrement` | number | 0.001 | Beta annealing rate |
| `epsilon` | number | 1e-6 | Numerical stability constant |
| `maxPriority` | number | 1.0 | Initial priority for new experiences |

#### Methods

Inherits all `ReplayBuffer` methods, plus:

##### `updatePriorities(indices, tdErrors): void`

Updates priorities based on TD-errors.

```typescript
// After computing TD-errors from network
const tdErrors = batch.map((exp, i) => 
  Math.abs(targetQ[i] - predictedQ[i])
);
buffer.updatePriorities(indices, tdErrors);
```

**Priority Formula:** `priority = (|tdError| + epsilon)^alpha`

##### `getStats(): BufferStats`

Extended with PER-specific stats:

```typescript
{
  // ... base stats
  avgPriority: number,
  maxPriority: number,
  beta: number
}
```

---

### Factory Functions

#### `createReplayBuffer(config): ReplayBuffer`

Creates a uniform replay buffer.

#### `createPrioritizedReplayBuffer(config): PrioritizedReplayBuffer`

Creates a prioritized replay buffer.

#### `createFromSerialized(data): ReplayBuffer | PrioritizedReplayBuffer`

Restores buffer from serialized data (auto-detects type).

---

## Usage Examples

### Example 1: Basic DQN Training Loop

```javascript
import { createReplayBuffer } from './ai/ReplayBuffer';
import { DQNAgent } from './ai/DQNAgent';

// Initialize
const buffer = createReplayBuffer({ capacity: 50000 });
const agent = new DQNAgent();

// Training loop
for (let episode = 0; episode < 1000; episode++) {
  let state = env.reset();
  let done = false;
  
  while (!done) {
    // Select action
    const action = agent.selectAction(state);
    
    // Environment step
    const { nextState, reward, done } = env.step(action);
    
    // Store experience
    buffer.push(state, action, reward, nextState, done);
    
    // Train when buffer has enough samples
    if (buffer.canSample(32)) {
      const batch = buffer.sample(32);
      agent.train(batch);
    }
    
    state = nextState;
  }
}
```

### Example 2: Prioritized Replay with DQN

```javascript
import { createPrioritizedReplayBuffer, DQN_CONFIG } from './ai/ReplayBuffer';

// Create buffer with recommended DQN settings
const buffer = createPrioritizedReplayBuffer(DQN_CONFIG);

// In training loop
const { experiences, indices, weights } = buffer.sample(32);

// Compute predictions
const states = tf.tensor2d(experiences.map(e => e.state));
const nextStates = tf.tensor2d(experiences.map(e => e.nextState));
const currentQ = model.predict(states);
const nextQ = targetModel.predict(nextStates);

// Compute TD-errors
const tdErrors = [];
const targetQArray = currentQ.arraySync();
const nextQArray = nextQ.arraySync();

experiences.forEach((exp, i) => {
  const target = exp.done 
    ? exp.reward 
    : exp.reward + gamma * Math.max(...nextQArray[i]);
  
  const tdError = Math.abs(target - targetQArray[i][exp.action]);
  tdErrors.push(tdError);
  
  targetQArray[i][exp.action] = target;
});

// Update priorities
buffer.updatePriorities(indices, tdErrors);

// Weighted loss for training
const weightsTensor = tf.tensor1d(Array.from(weights));
const loss = tf.losses.softmaxCrossEntropy(
  tf.tensor2d(targetQArray),
  currentQ
).mul(weightsTensor).mean();

// Train
await model.optimizer.minimize(() => loss);
```

### Example 3: Saving and Loading

```javascript
// Save buffer
const serialized = buffer.serialize();
localStorage.setItem('replay_buffer', JSON.stringify(serialized));

// Load buffer
const savedData = JSON.parse(localStorage.getItem('replay_buffer'));
const restoredBuffer = createFromSerialized(savedData);

console.log(`Restored buffer with ${restoredBuffer.size} experiences`);
```

### Example 4: Large-Scale Training

```javascript
import { LARGE_BUFFER_CONFIG } from './ai/ReplayBuffer';

// For training on complex environments
const buffer = createPrioritizedReplayBuffer({
  ...LARGE_BUFFER_CONFIG,
  capacity: 1000000,  // 1M experiences
  alpha: 0.7,         // Strong prioritization
  betaIncrement: 0.0001  // Slower annealing
});

// Monitor buffer health
setInterval(() => {
  const stats = buffer.getStats();
  console.log(`
    Buffer: ${stats.size}/${stats.capacity}
    Beta: ${stats.beta.toFixed(3)}
    Avg Priority: ${stats.avgPriority.toFixed(3)}
  `);
}, 10000);
```

---

## Performance Considerations

### Memory Usage

| Buffer Size | Approximate Memory |
|-------------|-------------------|
| 10,000 | ~8 MB |
| 100,000 | ~80 MB |
| 1,000,000 | ~800 MB |

**Memory Optimization Tips:**

1. **Use Float32Array** (default) instead of regular arrays
2. **Limit state dimensionality** to essential features
3. **Consider state preprocessing** (e.g., downsampling images)

### Time Complexity

| Operation | Uniform | Prioritized |
|-----------|---------|-------------|
| Push | O(1) | O(log n) |
| Sample | O(batch) | O(batch · log n) |
| Update Priority | N/A | O(batch · log n) |

### Benchmarks

Based on 100,000 capacity buffer:

```
Push (100k ops):        ~50ms
Sample (1k x 64):       ~100ms  
Priority Update (1k):   ~50ms
```

---

## Integration with DQN

### Recommended Configuration

```javascript
// For most DQN variants
const config = {
  capacity: 100000,        // Large enough for diverse sampling
  alpha: 0.6,              // Moderate prioritization
  beta: 0.4,               // Start with partial correction
  betaIncrement: 0.001,    // Reach β=1 at ~600 episodes
  batchSize: 32            // Standard batch size
};
```

### Integration Checklist

- [ ] Initialize buffer before training starts
- [ ] Store every experience during exploration
- [ ] Sample only when buffer has enough experiences
- [ ] Update priorities after computing TD-errors
- [ ] Monitor buffer statistics during training
- [ ] Save buffer with model checkpoints

### Common Patterns

#### Warm-up Period

```javascript
// Don't train until buffer has minimum samples
const MIN_BUFFER_SIZE = 1000;

if (buffer.size >= MIN_BUFFER_SIZE) {
  const batch = buffer.sample(batchSize);
  agent.train(batch);
}
```

#### Prioritized + Uniform Hybrid

```javascript
// Use uniform for initial exploration
let buffer = createReplayBuffer({ capacity: 50000 });

// Switch to prioritized after warm-up
if (episode > 100) {
  const oldData = buffer.serialize();
  buffer = createPrioritizedReplayBuffer(DQN_CONFIG);
  buffer.deserialize(oldData);
}
```

---

## Best Practices

### 1. Buffer Sizing

```
Rule of thumb: capacity ≈ 100-1000 × batchSize
```

- Too small: Loss of diversity, overfitting
- Too large: Memory waste, stale experiences

### 2. Priority Updates

```javascript
// Always update priorities after training
const batch = buffer.sample(32);
const tdErrors = computeTDErrors(batch);
buffer.updatePriorities(batch.indices, tdErrors);
```

### 3. Beta Annealing

- Start: β = 0.4 (allow prioritization to guide learning)
- End: β = 1.0 (unbiased updates)
- Rate: Depends on training length

### 4. Monitoring

```javascript
// Regular monitoring
function logBufferHealth(buffer) {
  const stats = buffer.getStats();
  console.table({
    'Size': stats.size,
    'Capacity': stats.capacity,
    'Utilization': `${(stats.size/stats.capacity*100).toFixed(1)}%`,
    'Beta': stats.beta?.toFixed(3) || 'N/A',
    'Avg Priority': stats.avgPriority?.toFixed(3) || 'N/A'
  });
}
```

### 5. Error Handling

```javascript
try {
  const batch = buffer.sample(32);
  // ... training
} catch (error) {
  if (error.message.includes('Cannot sample')) {
    // Buffer not ready yet
    console.log('Waiting for buffer to fill...');
  }
}
```

---

## Troubleshooting

### Issue: NaN in TD-errors

**Symptom:** Buffer priorities become NaN

**Solution:**
```javascript
// Clip TD-errors before updating
const clippedTDErrors = tdErrors.map(td => 
  isFinite(td) ? Math.min(td, 100) : 1.0
);
buffer.updatePriorities(indices, clippedTDErrors);
```

### Issue: All priorities equal

**Symptom:** No prioritization effect

**Solution:**
- Check that `alpha > 0`
- Verify TD-errors have variance
- Ensure `updatePriorities` is called

### Issue: Memory growth

**Symptom:** Memory usage increases over time

**Solution:**
```javascript
// Monitor and limit buffer size
if (buffer.size > MAX_BUFFER_SIZE) {
  // Create new smaller buffer, keep recent experiences
  const recentExperiences = buffer.sample(MAX_BUFFER_SIZE / 2);
  buffer.clear();
  recentExperiences.experiences.forEach(exp => 
    buffer.push(exp.state, exp.action, exp.reward, exp.nextState, exp.done)
  );
}
```

### Issue: Slow training

**Symptom:** Sampling takes too long

**Solution:**
- Reduce buffer capacity
- Use uniform buffer if prioritization isn't critical
- Batch priority updates

### Issue: Model not improving

**Symptom:** Loss plateaus, no learning

**Solution:**
- Increase buffer diversity (more exploration)
- Adjust α (lower = more uniform)
- Check reward scaling
- Verify TD-error computation

---

## References

1. **Prioritized Experience Replay** (Schaul et al., 2015)
   - [Paper](https://arxiv.org/abs/1511.05952)
   - Original PER algorithm

2. **Playing Atari with Deep Reinforcement Learning** (Mnih et al., 2013)
   - [Paper](https://arxiv.org/abs/1312.5602)
   - Original DQN with experience replay

3. **Rainbow: Combining Improvements in Deep RL** (Hessel et al., 2017)
   - [Paper](https://arxiv.org/abs/1710.02298)
   - Analysis of PER in combination with other improvements

---

## License

MIT License - See LICENSE file for details.
