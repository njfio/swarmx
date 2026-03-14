# 🤖 AI Training Guide - Ninja Dungeon RL

Complete guide for training the AI agent, troubleshooting common issues, and optimizing performance.

## Table of Contents

- [Getting Started](#getting-started)
- [Training Dashboard](#training-dashboard)
- [Training Modes](#training-modes)
- [Hyperparameter Tuning](#hyperparameter-tuning)
- [Reward Shaping](#reward-shaping)
- [Troubleshooting](#troubleshooting)
- [Performance Optimization](#performance-optimization)
- [Advanced Topics](#advanced-topics)

---

## Getting Started

### Quick Start Training

1. **Launch the game** and select "AI Training" from the main menu
2. The training dashboard will open with default settings
3. Press `Space` to start training
4. Watch the agent learn in real-time!

### What to Expect

| Phase | Episodes | Behavior |
|-------|----------|----------|
| **Exploration** | 0-100 | Random actions, learns basic survival |
| **Early Learning** | 100-500 | Discovers enemies hurt, items help |
| **Skill Development** | 500-2000 | Learns to fight and navigate |
| **Mastery** | 2000+ | Efficient level completion |

### Training Time Estimates

| Device | Episodes/Second | 1000 Episodes |
|--------|-----------------|---------------|
| Desktop (GPU) | 15-30 | ~1 minute |
| Desktop (CPU) | 5-15 | ~2-3 minutes |
| Laptop (GPU) | 10-20 | ~1-2 minutes |
| Laptop (CPU) | 2-8 | ~3-8 minutes |

---

## Training Dashboard

### Dashboard Layout

```
┌─────────────────────────────────────────────────────────────┐
│                    AI TRAINING DASHBOARD                     │
├─────────────────────────────────────────────────────────────┤
│  Episode: 1250    │  Avg Reward: 45.32  │  Epsilon: 0.284   │
├───────────────────┼─────────────────────┼───────────────────┤
│                   │                     │                    │
│  REWARD CHART     │    LOSS CHART       │   EPSILON METER    │
│   ╭─────────╮    │    ╭─────────╮     │                    │
│   │📈       │    │    │📉       │     │  ██████████░░░░    │
│   │  📈     │    │    │  📉     │     │       28.4%        │
│   │    📈📈 │    │    │    📉   │     │                    │
│   ╰─────────╯    │    ╰─────────╯     │                    │
├───────────────────┴─────────────────────┴───────────────────┤
│                    TRAINING STATISTICS                       │
├───────────┬───────────┬───────────┬───────────┬─────────────┤
│ Episodes  │ Avg Reward│ Best      │ Epsilon   │ Memory      │
│    1250   │   45.32   │   89.5    │   0.284   │  45000/100k │
├───────────┴───────────┴───────────┴───────────┴─────────────┤
│ Loss │ Episodes/sec │ Success Rate                           │
│0.0234│     12.5     │     8%                                 │
└─────────────────────────────────────────────────────────────┘
```

### Key Metrics Explained

| Metric | Description | Good Value |
|--------|-------------|------------|
| **Episode** | Total training episodes completed | - |
| **Avg Reward** | Rolling 100-episode average reward | > 50 |
| **Best** | Highest single-episode reward | > 100 |
| **Epsilon** | Exploration rate (0-1) | Decreasing |
| **Memory** | Experience buffer utilization | > 50% |
| **Loss** | Neural network training loss | < 0.1 |
| **Episodes/sec** | Training speed | > 5 |
| **Success Rate** | % of episodes reaching exit | > 20% |

### Reading the Charts

**Reward Chart** (top-left):
- Upward trend = agent improving
- High variance = still exploring
- Stable high = converged behavior

**Loss Chart** (top-center):
- Should decrease over time
- Sudden spikes = rare experiences
- Stable low = well-trained

**Epsilon Meter** (top-right):
- Full bar = 100% exploration
- Empty bar = 100% exploitation
- Should decrease gradually

---

## Training Modes

### Training Mode

Default mode with epsilon-greedy exploration:

```typescript
const config: TrainingConfig = {
  mode: TrainingMode.TRAINING,
  totalEpisodes: 10000,
  maxStepsPerEpisode: 5000,
  speedMultiplier: 1
};
```

### Evaluation Mode

Test trained agent without exploration:

```typescript
const config: TrainingConfig = {
  mode: TrainingMode.EVALUATION,
  evalEpisodes: 10,
  // No exploration - uses learned policy only
};
```

### Demonstration Mode

Watch trained agent play with visualization:

```typescript
const config: TrainingConfig = {
  mode: TrainingMode.DEMONSTRATION,
  renderInterval: 1,  // Render every episode
  speedMultiplier: 1  // Real-time speed
};
```

### Speed Multipliers

| Speed | Description | Use Case |
|-------|-------------|----------|
| 1x | Real-time | Watching learning |
| 5x | 5x faster | Quick training |
| 10x | 10x faster | Extended training |
| Max | No rendering | Fastest possible |

---

## Hyperparameter Tuning

### Core Parameters

#### Learning Rate

```typescript
learningRate: 0.001  // Default
```

| Value | Effect | When to Use |
|-------|--------|-------------|
| 0.01 | Fast learning, unstable | Initial exploration |
| 0.001 | Balanced | Default choice |
| 0.0001 | Slow, stable | Fine-tuning |

#### Gamma (Discount Factor)

```typescript
gamma: 0.95  // Default
```

| Value | Effect | When to Use |
|-------|--------|-------------|
| 0.9 | Short-sighted | Simple environments |
| 0.95 | Balanced | Default choice |
| 0.99 | Long-sighted | Complex strategies |

#### Epsilon Decay

```typescript
epsilonDecay: 0.995  // Default
```

| Value | Episodes to 10% | Effect |
|-------|-----------------|--------|
| 0.99 | ~230 | Fast transition to exploitation |
| 0.995 | ~460 | Balanced |
| 0.999 | ~2300 | Extended exploration |

### Batch Size

```typescript
batchSize: 32  // Default
```

| Size | Memory | Stability | Speed |
|------|--------|-----------|-------|
| 16 | Low | Less stable | Fast |
| 32 | Medium | Good | Balanced |
| 64 | High | More stable | Slower |
| 128 | Very high | Most stable | Slowest |

### Memory Buffer

```typescript
memorySize: 100000  // Default
```

| Size | Diversity | Forgetting | Memory |
|------|-----------|------------|--------|
| 10,000 | Low | High | ~5 MB |
| 50,000 | Medium | Medium | ~25 MB |
| 100,000 | High | Low | ~50 MB |
| 500,000 | Very high | Minimal | ~250 MB |

### Target Network Update

```typescript
targetUpdateFreq: 1000  // Default
```

| Frequency | Stability | Responsiveness |
|-----------|-----------|----------------|
| 100 | Less stable | Very responsive |
| 1000 | Balanced | Good |
| 5000 | Very stable | Slow to adapt |

---

## Reward Shaping

### Default Rewards

```typescript
REWARDS = {
  STEP_ALIVE: 0.1,         // Per frame survived
  ENEMY_DEFEATED: 10,      // Per enemy killed
  ITEM_COLLECTED: 5,       // Per item picked up
  DAMAGE_TAKEN: -10,       // Per hit received
  LEVEL_COMPLETE: 100,     // Reaching exit
  DEATH: -50,              // Dying
  STUCK_PENALTY: -5,       // Stuck for 500+ frames
  EXPLORATION_BONUS: 2     // New tile visited
}
```

### Customizing Rewards

#### Emphasize Combat

```typescript
REWARDS = {
  ...DEFAULT_REWARDS,
  ENEMY_DEFEATED: 20,      // Double combat reward
  DAMAGE_TAKEN: -5,        // Reduce penalty
  STEP_ALIVE: 0.05         // Reduce survival reward
}
```

#### Emphasize Exploration

```typescript
REWARDS = {
  ...DEFAULT_REWARDS,
  EXPLORATION_BONUS: 5,    // Triple exploration reward
  LEVEL_COMPLETE: 200,     // Double completion reward
  STUCK_PENALTY: -10       // Increase stuck penalty
}
```

#### Emphasize Speed

```typescript
REWARDS = {
  ...DEFAULT_REWARDS,
  STEP_ALIVE: -0.1,        // Negative reward per step
  LEVEL_COMPLETE: 500,     // Huge completion bonus
  ENEMY_DEFEATED: 5        // Reduce combat focus
}
```

### Reward Balance Guidelines

1. **Level complete should outweigh total survival rewards**
   - If average episode is 1000 steps, `LEVEL_COMPLETE` > `STEP_ALIVE * 1000`
   
2. **Death penalty should discourage risky behavior**
   - `DEATH` should be negative enough to matter but not crushing
   
3. **Exploration bonus prevents local optima**
   - Without it, agent may learn to stand still or repeat patterns

---

## Troubleshooting

### Common Issues

#### Agent Not Learning

**Symptoms**: Reward stays near zero, no improvement after 500+ episodes

**Possible Causes**:
1. Learning rate too high/low
2. Rewards poorly scaled
3. Network too small
4. Buffer too small

**Solutions**:
```typescript
// Try these adjustments:
learningRate: 0.0005,      // Lower learning rate
batchSize: 64,             // Larger batch
memorySize: 50000,         // Check buffer size
hiddenLayers: [256, 128],  // Larger network
```

#### Agent Stuck in Local Optima

**Symptoms**: Repeats same action, ignores enemies/items

**Possible Causes**:
1. Exploration too low
2. Stuck penalty too weak
3. Exploration bonus too weak

**Solutions**:
```typescript
epsilonDecay: 0.999,       // Slower decay
STUCK_PENALTY: -20,        // Higher penalty
EXPLORATION_BONUS: 10,     // Higher bonus
```

#### High Loss / Unstable Training

**Symptoms**: Loss oscillates wildly, reward fluctuates

**Possible Causes**:
1. Learning rate too high
2. Batch size too small
3. Target update too frequent

**Solutions**:
```typescript
learningRate: 0.0001,      // Much lower
batchSize: 128,            // Larger batch
targetUpdateFreq: 5000,    // Less frequent updates
```

#### Training Too Slow

**Symptoms**: < 5 episodes per second

**Possible Causes**:
1. CPU backend active (no WebGL)
2. Large network
3. Large batch size
4. Browser throttling

**Solutions**:
```typescript
// Reduce complexity:
hiddenLayers: [64, 32],    // Smaller network
batchSize: 16,             // Smaller batch
speedMultiplier: 'max',    // No rendering

// Check WebGL:
console.log(tf.getBackend());  // Should be 'webgl'
```

#### Memory Errors

**Symptoms**: Browser crashes, "Out of memory" errors

**Possible Causes**:
1. Buffer too large
2. Memory leak (tensors not disposed)
3. Too many concurrent operations

**Solutions**:
```typescript
memorySize: 50000,         // Reduce buffer

// Manual cleanup:
agent.dispose();           // Dispose when done
tf.disposeVariables();     // Clear all tensors
```

### Debug Tools

#### Console Commands

```javascript
// Check TensorFlow backend
tf.getBackend();

// Monitor tensor count
tf.memory().numTensors;

// Force garbage collection
tf.disposeVariables();

// Export training data
agent.exportTrainingData();
```

#### Debug Overlay

Press `F3` during training to show:
- Current observation vector
- Q-values for each action
- Selected action
- Reward breakdown

### Performance Monitoring

```javascript
// Get detailed metrics
const metrics = agent.getMetrics();
console.log('Episodes:', metrics.totalEpisodes);
console.log('Steps:', metrics.totalSteps);
console.log('Epsilon:', metrics.currentEpsilon);
console.log('Avg Reward:', metrics.averageReward);
console.log('Memory:', metrics.memoryUsage);
```

---

## Performance Optimization

### Browser Optimization

1. **Close other tabs** - Reduces memory pressure
2. **Disable extensions** - Some extensions interfere with WebGL
3. **Use Chrome/Edge** - Best WebGL performance
4. **Enable hardware acceleration** - Check browser settings

### Training Optimization

#### For Speed

```typescript
const fastConfig = {
  hiddenLayers: [64, 32],      // Smaller network
  batchSize: 16,               // Smaller batches
  memorySize: 25000,           // Smaller buffer
  targetUpdateFreq: 2000,      // Less frequent
  speedMultiplier: 'max',      // No rendering
  renderInterval: 0            // Never render
};
```

#### For Quality

```typescript
const qualityConfig = {
  hiddenLayers: [256, 128, 64], // Larger network
  batchSize: 64,                // Larger batches
  memorySize: 200000,           // Larger buffer
  targetUpdateFreq: 500,        // More frequent
  warmupSteps: 5000,            // Longer warmup
  doubleDQN: true,              // Better stability
  duelingDQN: true              // Better value estimation
};
```

#### For Memory Constrained Systems

```typescript
const lowMemoryConfig = {
  hiddenLayers: [32, 16],      // Tiny network
  batchSize: 8,                // Tiny batches
  memorySize: 10000,           // Tiny buffer
  targetUpdateFreq: 5000,      // Infrequent updates
  speedMultiplier: 'max',      // No rendering
};
```

### GPU Acceleration

Check if WebGL is available:

```javascript
// Check current backend
console.log(tf.getBackend());  // 'webgl' or 'cpu'

// Force WebGL
await tf.setBackend('webgl');

// Check WebGL version
const canvas = document.createElement('canvas');
const gl = canvas.getContext('webgl2');
console.log('WebGL2:', !!gl);
```

### Memory Management

```javascript
// Monitor memory usage
function logMemory() {
  const mem = tf.memory();
  console.log(`Tensors: ${mem.numTensors}`);
  console.log(`Bytes: ${(mem.numBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Unreleased: ${mem.numTensorsDisposed}`);
}

// Periodic cleanup
setInterval(() => {
  if (tf.memory().numTensors > 1000) {
    console.warn('High tensor count, cleaning up...');
    tf.disposeVariables();
  }
}, 30000);
```

---

## Advanced Topics

### Transfer Learning

Load a pre-trained model and continue training:

```javascript
// Load existing model
await agent.load('local');

// Reduce learning rate for fine-tuning
agent.setLearningRate(0.0001);

// Continue training
startTraining();
```

### Curriculum Learning

Gradually increase difficulty:

```typescript
// Phase 1: Easy mode
config.difficulty = 'EASY';
trainForEpisodes(500);

// Phase 2: Normal mode
config.difficulty = 'NORMAL';
trainForEpisodes(1000);

// Phase 3: Hard mode
config.difficulty = 'HARD';
trainForEpisodes(2000);
```

### Multi-Environment Training

Run multiple environments in parallel (future feature):

```typescript
const envCount = 4;
const agents = Array(envCount).fill(null).map(() => new DQNAgent());

// Train in parallel
await Promise.all(agents.map(agent => trainEpisode(agent)));

// Synchronize weights
syncWeights(agents);
```

### Custom Observation Space

Extend the observation vector for more information:

```typescript
// Add nearby tile types
const nearbyTiles = getNearbyTiles(player, dungeon, 4); // 4x4 grid
observation.set(nearbyTiles, 44); // Start at index 44

// Add enemy attack cooldowns
enemies.forEach((enemy, i) => {
  observation[50 + i] = enemy.attackCooldown / enemy.maxCooldown;
});
```

### Custom Action Space

Add more complex actions:

```typescript
enum ExtendedAction {
  // ... standard actions ...
  WALL_JUMP_LEFT = 7,
  WALL_JUMP_RIGHT = 8,
  DODGE_LEFT = 9,
  DODGE_RIGHT = 10,
  USE_ITEM = 11
}

// Update network output size
outputSize: 12  // Was 7
```

### Reward Function Design

Design rewards using potential-based shaping:

```typescript
function shapedReward(prev: GameState, curr: GameState): number {
  let reward = 0;
  
  // Potential-based shaping: F(s) = -distance_to_exit
  const prevDist = distanceToExit(prev);
  const currDist = distanceToExit(curr);
  reward += (prevDist - currDist) * 0.5;  // Closer = positive
  
  // Add terminal rewards
  if (curr.levelComplete) reward += 100;
  if (curr.playerDead) reward -= 50;
  
  return reward;
}
```

---

## Keyboard Shortcuts (Training Mode)

| Key | Action |
|-----|--------|
| `Space` | Start/Pause training |
| `R` | Reset agent |
| `S` | Save model |
| `L` | Load model |
| `E` | Export training data (CSV) |
| `P` | Pause |
| `Esc` | Return to menu |
| `+` | Increase speed |
| `-` | Decrease speed |

---

## Exporting Results

### Export Training Data

```javascript
// Export as CSV
const csv = agent.exportTrainingData();
downloadFile('training_data.csv', csv);

// Export as JSON
const json = JSON.stringify({
  metrics: agent.getMetrics(),
  history: agent.rewardHistory,
  config: agent.hyperparams
});
downloadFile('training_results.json', json);
```

### Visualize Externally

Use exported CSV in tools like:
- **Excel/Sheets**: Create charts
- **Python/Matplotlib**: Custom plots
- **TensorBoard**: Advanced visualization

---

## Next Steps

1. **Experiment with hyperparameters** - Small changes can have big effects
2. **Try different reward functions** - Shape behavior through rewards
3. **Train for longer** - 10,000+ episodes for complex strategies
4. **Save checkpoints** - Don't lose progress
5. **Share models** - Export and import trained agents

---

*For configuration details, see [CONFIG.md](CONFIG.md)*
*For API documentation, see README.md*
