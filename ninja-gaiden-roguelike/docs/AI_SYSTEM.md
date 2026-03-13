# AI System Documentation

Detailed explanation of the reinforcement learning AI system that learns to play Ninja Gaiden Roguelike.

## Table of Contents

- [Overview](#overview)
- [Algorithm: Deep Q-Learning](#algorithm-deep-q-learning)
- [Architecture](#architecture)
- [State Representation](#state-representation)
- [Action Space](#action-space)
- [Reward Function](#reward-function)
- [Neural Network Architecture](#neural-network-architecture)
- [Training Process](#training-process)
- [Experience Replay](#experience-replay)
- [Exploration vs Exploitation](#exploration-vs-exploitation)
- [Model Persistence](#model-persistence)
- [Performance Metrics](#performance-metrics)
- [Implementation Details](#implementation-details)
- [Tuning Guide](#tuning-guide)

## Overview

The AI system uses **Deep Q-Learning (DQN)** to learn how to play the game through trial and error. Unlike traditional game AI that uses scripted behaviors, this system learns from experience and improves over time.

### Key Concepts

1. **State**: A snapshot of the game at a moment in time (player position, health, enemies, etc.)
2. **Action**: What the AI can do (move, jump, attack, etc.)
3. **Reward**: Feedback signal indicating how good/bad an action was
4. **Q-Value**: Predicted long-term value of taking an action in a state
5. **Policy**: The strategy mapping states to actions

## Algorithm: Deep Q-Learning

### Core Idea

Q-Learning learns a function Q(s, a) that predicts the expected future reward of taking action `a` in state `s`. The AI then picks actions with the highest Q-values.

```
Q(s, a) = expected sum of future rewards when taking action a in state s
```

### Update Rule

The Q-values are updated using the Bellman equation:

```
Q(s, a) ← Q(s, a) + α * [r + γ * max(Q(s', a')) - Q(s, a)]
```

Where:
- `s` = current state
- `a` = action taken
- `r` = reward received
- `s'` = next state
- `α` = learning rate (0.001)
- `γ` = discount factor (0.95)

### Deep Q-Network

Instead of a lookup table (impossible for continuous states), we use a neural network to approximate Q(s, a):

```
Input: State vector (18 features)
       ↓
Hidden Layer 1: 64 neurons, ReLU activation
       ↓
Hidden Layer 2: 32 neurons, ReLU activation
       ↓
Output: Q-values for each action (14 values)
```

## Architecture

The AI system is organized into modular components:

```
┌─────────────────────────────────────────────────────────────┐
│                      AIController                           │
│  (Main orchestrator - manages learning loop)                │
├─────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │StateEncoder  │  │  QNetwork    │  │  Reward      │     │
│  │(features)    │  │  (predict)   │  │  System      │     │
│  └──────────────┘  └──────────────┘  └──────────────┘     │
│  ┌──────────────┐  ┌──────────────┐                        │
│  │Experience    │  │  Model       │                        │
│  │Replay        │  │  Persistence │                        │
│  └──────────────┘  └──────────────┘                        │
└─────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Purpose |
|-----------|---------|
| **AIController** | Main orchestrator, manages training loop |
| **QNetwork** | Neural network for Q-value prediction |
| **StateEncoder** | Converts game state to feature vector |
| **RewardSystem** | Calculates rewards from game events |
| **ExperienceReplay** | Stores and samples past experiences |
| **ModelPersistence** | Saves/loads model to IndexedDB |

## State Representation

The game state is encoded as a 18-dimensional normalized feature vector:

### Player Features (8)

| Index | Feature | Range | Description |
|-------|---------|-------|-------------|
| 0 | playerX | 0-1 | Horizontal position (normalized) |
| 1 | playerY | 0-1 | Vertical position (normalized) |
| 2 | playerVelX | 0-1 | Horizontal velocity |
| 3 | playerVelY | 0-1 | Vertical velocity |
| 4 | playerHealth | 0-1 | Current health / max health |
| 5 | isGrounded | 0 or 1 | On ground flag |
| 6 | isWallSliding | 0 or 1 | Wall sliding flag |
| 7 | isAttacking | 0 or 1 | Currently attacking |

### Enemy Features (4)

| Index | Feature | Range | Description |
|-------|---------|-------|-------------|
| 8 | enemyDistance | 0-1 | Distance to nearest enemy |
| 9 | enemyHealth | 0-1 | Nearest enemy's health |
| 10 | enemyDirX | -1 to 1 | Direction to enemy (X) |
| 11 | enemyDirY | -1 to 1 | Direction to enemy (Y) |

### Item Features (2)

| Index | Feature | Range | Description |
|-------|---------|-------|-------------|
| 12 | itemDistance | 0-1 | Distance to nearest item |
| 13 | itemDirX | -1 to 1 | Direction to item (X) |

### Room/Combat Features (4)

| Index | Feature | Range | Description |
|-------|---------|-------|-------------|
| 14 | roomCleared | 0 or 1 | All enemies defeated |
| 15 | combo | 0-1 | Current combo count / max |
| 16 | shurikenCD | 0-1 | Shuriken cooldown remaining |
| 17 | dodgeCD | 0-1 | Dodge cooldown remaining |

### Why These Features?

- **Position/Velocity**: Essential for navigation and physics understanding
- **Health**: Critical for survival - AI must learn to avoid damage
- **Enemy Info**: Enables combat decisions (fight vs flight)
- **Item Info**: Encourages resource collection
- **State Flags**: Helps AI understand current capabilities

## Action Space

The AI has 14 discrete actions combining movement and combat:

### Movement Actions

| Index | Action | Description |
|-------|--------|-------------|
| 0 | IDLE | Stand still |
| 1 | MOVE_LEFT | Run left |
| 2 | MOVE_RIGHT | Run right |
| 3 | JUMP | Jump in place |
| 4 | JUMP_LEFT | Jump while moving left |
| 5 | JUMP_RIGHT | Jump while moving right |

### Combat Actions

| Index | Action | Description |
|-------|--------|-------------|
| 6 | ATTACK | Melee attack |
| 7 | ATTACK_LEFT | Attack while moving left |
| 8 | ATTACK_RIGHT | Attack while moving right |
| 9 | SPECIAL | Throw shuriken |
| 10 | SPECIAL_LEFT | Shuriken while moving left |
| 11 | SPECIAL_RIGHT | Shuriken while moving right |

### Combined Actions

| Index | Action | Description |
|-------|--------|-------------|
| 12 | JUMP_ATTACK | Aerial melee attack |
| 13 | JUMP_SPECIAL | Aerial shuriken throw |

### Why Discrete Actions?

1. **Simpler Learning**: Discrete actions are easier for Q-learning
2. **Clearer Feedback**: Each action has distinct game effects
3. **Stable Training**: Reduces action space complexity

## Reward Function

The reward function provides feedback to guide learning:

### Reward Structure

```typescript
REWARDS = {
  // Positive rewards (encourage good behavior)
  SURVIVAL: 0.1,          // Per frame alive (encourages staying alive)
  ENEMY_KILL: 100,        // Defeating an enemy
  ROOM_CLEAR: 200,        // Clearing all enemies in a room
  REACH_EXIT: 500,        // Reaching the level exit
  ITEM_COLLECT: 50,       // Picking up an item
  COMBO_HIT: 25,          // Per combo hit
  DAMAGE_DEALT: 0.1,      // Per point of damage dealt

  // Negative rewards (discourage bad behavior)
  DAMAGE_TAKEN: -20,      // Per point of damage taken
  DEATH: -500,            // Player death
  STUCK_PENALTY: -0.5,    // Not moving for too long
  TIME_PENALTY: -0.01,    // Per frame (encourages progress)
  LOW_HEALTH: -0.1,       // When health < 30%
}
```

### Reward Shaping Principles

1. **Dense Rewards**: Frequent feedback helps learning
2. **Balanced Scale**: Positive and negative rewards are comparable
3. **Progressive Difficulty**: Basic survival rewarded, advanced combat rewarded more
4. **Anti-Exploitation**: Penalties prevent farming/stalling

### Example Reward Scenarios

```
Scenario 1: AI kills enemy without taking damage
  Reward = +0.1 (survival) + 100 (kill) + 25 (combo) = +125.1

Scenario 2: AI takes damage then dies
  Reward = -20 (damage) + -500 (death) = -520

Scenario 3: AI stands still for 60 frames
  Reward = 60 * (-0.01 time penalty) + (-0.5 stuck penalty) = -1.1
```

## Neural Network Architecture

### Network Design

```
Input Layer:     18 neurons (state features)
Hidden Layer 1:  64 neurons, ReLU activation
Hidden Layer 2:  32 neurons, ReLU activation
Output Layer:    14 neurons, Linear activation (Q-values)
```

### Implementation Details

- **Weight Initialization**: Xavier/Glorot initialization
- **Activation**: ReLU for hidden layers, linear for output
- **Loss Function**: Mean Squared Error (MSE)
- **Optimizer**: Stochastic Gradient Descent (SGD)

### Target Network

A second network (target network) provides stable training targets:

```
Training step:
1. Get Q-values from main network: Q(s, a)
2. Get target Q-values: r + γ * max(Q_target(s', a'))
3. Update main network to minimize difference
4. Periodically copy main network weights to target network
```

## Training Process

### Training Loop

```python
for each frame:
  1. Observe state s
  2. Select action a (epsilon-greedy)
  3. Execute action, observe reward r and next state s'
  4. Store (s, a, r, s', done) in replay buffer
  5. Sample random batch from buffer
  6. Train network on batch
  7. Update target network periodically
```

### Training Hyperparameters

| Parameter | Value | Description |
|-----------|-------|-------------|
| Learning Rate | 0.001 | Step size for weight updates |
| Discount Factor | 0.95 | How much future rewards matter |
| Batch Size | 64 | Experiences per training step |
| Training Interval | 4 frames | How often to train |
| Target Update | 1000 steps | How often to update target network |

### Training Schedule

- **Training**: Every 4 frames when buffer has 64+ experiences
- **Target Update**: Every 1000 training steps
- **Model Save**: Every 100 episodes

## Experience Replay

### Why Experience Replay?

1. **Breaks Correlation**: Random sampling removes temporal correlation
2. **Data Efficiency**: Each experience used multiple times
3. **Stability**: Reduces variance in training

### Buffer Implementation

```typescript
class ExperienceReplay {
  buffer: Experience[];  // Circular buffer
  capacity: 10000;       // Maximum experiences
  
  add(experience): void;     // Add new experience
  sample(batchSize): [];     // Random batch
  canSample(batchSize): bool; // Enough experiences?
}
```

### Experience Structure

```typescript
interface Experience {
  state: number[];      // 18 normalized features
  action: number;       // Action index (0-13)
  reward: number;       // Reward received
  nextState: number[];  // Next state features
  done: boolean;        // Episode ended?
}
```

## Exploration vs Exploitation

### Epsilon-Greedy Strategy

The AI balances exploration (trying new things) with exploitation (using learned knowledge):

```typescript
if (random() < explorationRate) {
  // Explore: take random action
  action = randomAction();
} else {
  // Exploit: take best predicted action
  action = argmax(Q(state));
}
```

### Exploration Decay

Exploration rate decays over time:

```typescript
explorationRate = max(
  minExploration,           // Never go below 5%
  explorationRate * decay   // Decay by 0.5% each episode
);
```

### Exploration Schedule

| Episodes | Exploration Rate | Behavior |
|----------|------------------|----------|
| 1-10 | 100% → 95% | Mostly random, learning basics |
| 10-50 | 95% → 78% | Starting to exploit, still exploring |
| 50-100 | 78% → 61% | Balanced exploration/exploitation |
| 100-500 | 61% → 8% | Mostly exploiting learned policy |
| 500+ | 8% → 5% | Primarily exploiting, minimal exploration |

## Model Persistence

### Storage System

The AI model persists between sessions using IndexedDB:

```typescript
interface SavedModel {
  id: string;
  weights: NetworkWeights;      // Neural network weights
  config: ModelConfig;          // Network architecture
  trainingState: {              // Training progress
    episode: number;
    explorationRate: number;
    totalTrainingSteps: number;
  };
  metrics: {                    // Performance metrics
    bestScore: number;
    averageScore: number;
    totalEpisodes: number;
    winRate: number;
  };
  timestamp: number;
}
```

### Persistence Features

1. **Auto-Save**: Model saves every 100 episodes
2. **Experience Backup**: Recent experiences saved with model
3. **Export/Import**: Models can be exported as JSON files
4. **Backup System**: Multiple model versions can be stored

### Storage Usage

- **Model Weights**: ~500KB (depends on network size)
- **Experiences**: ~2MB (10,000 experiences)
- **Total**: ~2.5MB per model

## Performance Metrics

### Tracked Metrics

| Metric | Description |
|--------|-------------|
| Episode | Current episode number |
| Total Reward | Cumulative reward across episodes |
| Average Reward | Mean reward over last 10 episodes |
| Exploration Rate | Current epsilon value |
| Loss | Training loss (MSE) |
| Q-Value Range | Min/max Q-values in current state |
| Survival Time | Frames survived in episode |
| Score | Game score achieved |
| Rooms Cleared | Number of rooms completed |
| Enemies Killed | Total enemies defeated |

### Dashboard Visualization

The AI Dashboard displays:
1. **Score History**: Score over episodes (line chart)
2. **Exploration Rate**: Epsilon decay over time
3. **Action Distribution**: Frequency of each action
4. **Reward Breakdown**: Components of total reward
5. **Training Loss**: Network training error
6. **Q-Value Evolution**: How Q-values change over time

## Implementation Details

### StateEncoder Class

```typescript
/**
 * Converts raw game state into normalized features for the neural network.
 * 
 * Key design decisions:
 * - All features normalized to 0-1 or -1 to 1 range
 * - Distances use max distance cap for normalization
 * - Binary flags for discrete states (grounded, wall sliding, etc.)
 */
export class StateEncoder {
  private readonly MAX_HEALTH = 100;
  private readonly MAX_VELOCITY = 10;
  private readonly MAX_DISTANCE = 1000;
  
  /**
   * Encode game state to feature vector
   * @param state - Raw game state from GameScene
   * @returns Normalized 18-dimensional feature vector
   */
  encode(state: GameState): number[] {
    // Implementation in StateEncoder.ts
  }
}
```

### QNetwork Class

```typescript
/**
 * Pure JavaScript neural network for Q-Learning.
 * 
 * Architecture: Feedforward network with backpropagation
 * - Xavier weight initialization for stable training
 * - ReLU activation in hidden layers
 * - Linear output for Q-value prediction
 * 
 * Note: No TensorFlow.js dependency - runs entirely in JavaScript
 */
export class QNetwork {
  /**
   * Forward pass through network
   * @param input - State features (18 dimensions)
   * @returns Q-values for each action (14 dimensions)
   */
  predict(input: number[]): number[] {
    // Implementation in QNetwork.ts
  }
  
  /**
   * Train network on single sample using backpropagation
   * @param input - State features
   * @param targetQ - Target Q-values
   * @param actionIndex - Action taken
   * @returns Loss value
   */
  train(input: number[], targetQ: number[], actionIndex: number): number {
    // Implementation in QNetwork.ts
  }
}
```

### AIController Class

```typescript
/**
 * Main AI orchestrator that manages the learning process.
 * 
 * Responsibilities:
 * - Coordinate all AI subsystems
 * - Manage training loop timing
 * - Handle model persistence
 * - Track metrics and performance
 * 
 * @example
 * ```typescript
 * const ai = new AIController(config);
 * await ai.initialize();
 * ai.setEnabled(true);
 * 
 * // In game loop:
 * const action = ai.update(gameState, deltaTime);
 * ai.processEvents(gameEvents);
 * 
 * // On episode end:
 * await ai.endEpisode(completed, score);
 * ```
 */
export class AIController {
  // Implementation in AIController.ts
}
```

## Tuning Guide

### Common Issues and Solutions

#### AI Doesn't Learn (Score Stays Low)

**Symptoms**: Score doesn't improve after 100+ episodes

**Solutions**:
1. Increase learning rate (0.001 → 0.005)
2. Decrease exploration decay (0.995 → 0.999)
3. Check reward function - ensure positive rewards for progress
4. Verify state features are informative

#### AI Gets Stuck

**Symptoms**: AI moves back and forth or stands still

**Solutions**:
1. Increase stuck penalty (-0.5 → -2.0)
2. Add velocity to state features
3. Increase time penalty
4. Check exploration isn't too low

#### AI Dies Repeatedly

**Symptoms**: High death rate, low survival time

**Solutions**:
1. Increase death penalty (-500 → -1000)
2. Add proximity danger indicators to state
3. Increase survival reward
4. Lower exploration decay to learn survival faster

#### Training Too Slow

**Symptoms**: Loss stays high, slow improvement

**Solutions**:
1. Decrease batch size (64 → 32)
2. Increase training interval (4 → 8)
3. Simplify network (smaller hidden layers)
4. Check for numerical instability

### Hyperparameter Ranges

| Parameter | Conservative | Balanced | Aggressive |
|-----------|--------------|----------|------------|
| Learning Rate | 0.0001 | 0.001 | 0.01 |
| Discount | 0.9 | 0.95 | 0.99 |
| Exploration Start | 0.5 | 1.0 | 1.0 |
| Exploration Decay | 0.999 | 0.995 | 0.99 |
| Min Exploration | 0.1 | 0.05 | 0.01 |
| Batch Size | 32 | 64 | 128 |

### Best Practices

1. **Start Simple**: Begin with basic movement before combat
2. **Monitor Metrics**: Use dashboard to track progress
3. **Reset if Needed**: Don't hesitate to reset a poorly learned model
4. **Be Patient**: AI needs 50-100 episodes for basic competence
5. **Document Changes**: Track what hyperparameters work

---

## Further Reading

- [Deep Q-Learning Paper (Mnih et al., 2015)](https://www.nature.com/articles/nature14236)
- [Reinforcement Learning: An Introduction (Sutton & Barto)](http://incompleteideas.net/book/the-book-2nd.html)
- [OpenAI Spinning Up](https://spinningup.openai.com/)
