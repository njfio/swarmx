# API Reference

## Table of Contents

1. [NeuralNetwork](#1-neuralnetwork)
2. [ExperienceReplay](#2-experiencereplay)
3. [AIMetricsTracker](#3-aimetricstracker)
4. [PitfallExcitebikeScene](#4-pitfallexcitebikescene)

---

## 1. NeuralNetwork

### Overview

The `NeuralNetwork` class implements a feedforward neural network for Q-learning. It supports training with backpropagation, momentum, and soft updates for target networks.

### Constructor

```typescript
constructor(inputSize: number, hiddenSize: number, outputSize: number)
```

| Parameter | Type | Description |
|-----------|------|-------------|
| `inputSize` | number | Number of input neurons |
| `hiddenSize` | number | Number of hidden neurons |
| `outputSize` | number | Number of output neurons |

### Methods

#### `forward(inputs: number[]): number[]`

Performs a forward pass through the network.

```typescript
const qValues = network.forward(state);
// Returns: [q0, q1, q2, q3, q4, q5, q6, q7]
```

**Parameters:**
| Name | Type | Description |
|------|------|-------------|
| `inputs` | number[] | Input state vector (padded/truncated to inputSize) |

**Returns:** `number[]` - Q-values for each action

---

#### `train(inputs: number[], targetOutputs: number[]): void`

Trains the network using backpropagation with momentum.

```typescript
network.train(state, targetQValues);
```

**Parameters:**
| Name | Type | Description |
|------|------|-------------|
| `inputs` | number[] | Input state vector |
| `targetOutputs` | number[] | Target Q-values |

---

#### `trainOnBatch(experiences: Experience[], targetNetwork: NeuralNetwork): number`

Trains on a batch of experiences using Q-learning with a target network.

```typescript
const avgLoss = network.trainOnBatch(batch, targetNetwork);
```

**Parameters:**
| Name | Type | Description |
|------|------|-------------|
| `experiences` | Experience[] | Batch of experiences |
| `targetNetwork` | NeuralNetwork | Target network for stable training |

**Returns:** `number` - Average loss for the batch

---

#### `softUpdate(source: NeuralNetwork, tau?: number): void`

Performs a soft update of weights from a source network.

```typescript
targetNetwork.softUpdate(mainNetwork, 0.005);
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `source` | NeuralNetwork | - | Source network to copy from |
| `tau` | number | 0.005 | Interpolation factor |

**Update Formula:** `θ_target = τ * θ_source + (1 - τ) * θ_target`

---

#### `copyWeightsFrom(source: NeuralNetwork): void`

Copies all weights from a source network (hard copy).

```typescript
targetNetwork.copyWeightsFrom(mainNetwork);
```

---

#### `clone(): NeuralNetwork`

Creates a deep copy of the network.

```typescript
const clonedNetwork = network.clone();
```

**Returns:** `NeuralNetwork` - New network with same weights

---

#### `mutate(rate?: number): void`

Mutates weights for genetic algorithm evolution.

```typescript
network.mutate(0.1);
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `rate` | number | 0.1 | Probability of mutating each weight |

---

#### `saveToStorage(key?: string): void`

Saves weights to localStorage.

```typescript
network.saveToStorage('my_network_weights');
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `key` | string | 'neural_network_weights' | localStorage key |

---

#### `loadFromStorage(key?: string): boolean`

Loads weights from localStorage.

```typescript
const success = network.loadFromStorage('my_network_weights');
```

**Returns:** `boolean` - Whether load was successful

---

#### `exportWeights(): string`

Exports weights as a JSON string.

```typescript
const jsonString = network.exportWeights();
```

**Returns:** `string` - JSON string containing weights and architecture

---

#### `importWeights(jsonString: string): boolean`

Imports weights from a JSON string.

```typescript
const success = network.importWeights(jsonString);
```

**Returns:** `boolean` - Whether import was successful

---

#### `getWeights(): NetworkWeights`

Returns the current weights.

```typescript
const weights = network.getWeights();
// Returns: { weightsIH, weightsHO, biasH, biasO }
```

---

#### `setWeights(weights: NetworkWeights): void`

Sets the network weights.

```typescript
network.setWeights(weights);
```

---

#### `setLearningRate(lr: number): void`

Sets the learning rate.

```typescript
network.setLearningRate(0.01);
```

---

#### `setGamma(gamma: number): void`

Sets the discount factor.

```typescript
network.setGamma(0.99);
```

---

#### `getArchitecture(): ArchitectureInfo`

Returns the network architecture information.

```typescript
const arch = network.getArchitecture();
// Returns: { inputSize: 128, hiddenSize: 64, outputSize: 8 }
```

---

## 2. ExperienceReplay

### Overview

The `ExperienceReplay` class implements a circular buffer for storing and sampling experiences for Q-learning.

### Constructor

```typescript
constructor(maxSize?: number)
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `maxSize` | number | 10000 | Maximum buffer size |

### Methods

#### `add(experience: Experience): void`

Adds an experience to the buffer.

```typescript
buffer.add({
  state: currentState,
  action: action,
  reward: reward,
  nextState: nextState,
  done: isDone
});
```

---

#### `sample(batchSize: number): Experience[]`

Samples a random batch of experiences.

```typescript
const batch = buffer.sample(32);
```

**Returns:** `Experience[]` - Random batch (or all if buffer smaller than batchSize)

---

#### `size(): number`

Returns the current buffer size.

```typescript
const size = buffer.size();
```

---

#### `clear(): void`

Clears the buffer.

```typescript
buffer.clear();
```

---

#### `getAll(): Experience[]`

Returns all experiences in the buffer.

```typescript
const allExperiences = buffer.getAll();
```

---

## 3. AIMetricsTracker

### Overview

The `AIMetricsTracker` class tracks and aggregates AI performance metrics.

### Constructor

```typescript
constructor()
```

### Methods

#### `getStats(): AIStats`

Returns current statistics.

```typescript
const stats = tracker.getStats();
```

**Returns:** `AIStats` object containing:
- `generation`: Current generation number
- `bestScore`: Highest score achieved
- `lastScore`: Most recent score
- `averageScore`: Rolling average score
- `gamesPlayed`: Total games completed
- `explorationRate`: Current epsilon value
- `totalExperiences`: Total experiences collected
- `trainingSteps`: Total training iterations
- `averageReward`: Rolling average reward
- `averageLoss`: Rolling average loss
- `survivalRate`: Games reaching threshold
- `improvementRate`: Score improvement trend
- `convergenceScore`: Training stability measure
- `actionDistribution`: Action frequency array

---

#### `addScore(score: number): void`

Records a game score.

```typescript
tracker.addScore(1500);
```

---

#### `addLoss(loss: number): void`

Records a training loss value.

```typescript
tracker.addLoss(0.045);
```

---

#### `addReward(reward: number): void`

Records a reward value.

```typescript
tracker.addReward(25.5);
```

---

#### `recordAction(action: number): void`

Records an action taken.

```typescript
tracker.recordAction(0); // accelerate
```

---

#### `incrementGamesPlayed(): void`

Increments the games played counter.

```typescript
tracker.incrementGamesPlayed();
```

---

#### `setExplorationRate(rate: number): void`

Updates the exploration rate.

```typescript
tracker.setExplorationRate(0.15);
```

---

#### `getActionEntropy(): number`

Calculates the entropy of the action distribution (0-1).

```typescript
const entropy = tracker.getActionEntropy();
// Higher = more exploratory, Lower = more deterministic
```

---

#### `getNormalizedActionDistribution(): number[]`

Returns normalized action distribution (sums to 1).

```typescript
const distribution = tracker.getNormalizedActionDistribution();
// [0.2, 0.15, 0.1, 0.1, 0.15, 0.1, 0.1, 0.1]
```

---

#### `reset(): void`

Resets all statistics to default values.

```typescript
tracker.reset();
```

---

## 4. PitfallExcitebikeScene

### Overview

The `PitfallExcitebikeScene` class is the main Phaser scene for the game. It handles all game logic, physics, rendering, and AI integration.

### Constructor

```typescript
constructor()
```

### Configuration Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `MAX_SPEED` | 15 | Maximum motorcycle speed |
| `BRAKE_FORCE` | 0.4 | Deceleration force |
| `JUMP_VELOCITY` | -500 | Jump impulse |
| `GRAVITY` | 800 | Gravity force |
| `GROUND_Y` | 500 | Ground level Y coordinate |
| `HEAT_INCREASE_RATE` | 0.5 | Heat gain rate |
| `HEAT_DECREASE_RATE` | 0.3 | Heat loss rate |
| `OVERHEAT_THRESHOLD` | 100 | Overheat limit |
| `TERRAIN_AHEAD` | 50 | Segments to generate ahead |
| `SEGMENT_WIDTH` | 200 | Width of terrain segments |

### Callbacks

```typescript
// Called when game state updates
onStateUpdate?: (state: GameState) => void;

// Called when game ends
onGameOver?: (score: number, distance: number) => void;

// Called when AI takes an action
onAIAction?: (action: number) => void;
```

### Methods

#### `getMotorcycleState(): MotorcycleState`

Returns the current motorcycle state.

```typescript
const state = scene.getMotorcycleState();
// Returns: { x, y, velocityX, velocityY, angle, angularVelocity, heat, grounded, onVine }
```

---

#### `getTerrainAhead(count?: number): TerrainSegment[]`

Returns terrain segments ahead of the motorcycle.

```typescript
const terrain = scene.getTerrainAhead(20);
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `count` | number | 20 | Number of segments to return |

**Returns:** Array of `TerrainSegment` objects

---

#### `getHazardsAhead(count?: number): Hazard[]`

Returns hazards ahead of the motorcycle, sorted by distance.

```typescript
const hazards = scene.getHazardsAhead(5);
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `count` | number | 5 | Number of hazards to return |

---

#### `getTreasuresAhead(count?: number): Treasure[]`

Returns uncollected treasures ahead of the motorcycle.

```typescript
const treasures = scene.getTreasuresAhead(2);
```

**Parameters:**
| Name | Type | Default | Description |
|------|------|---------|-------------|
| `count` | number | 2 | Number of treasures to return |

---

#### `executeAIAction(action: number): void`

Executes an AI action.

```typescript
scene.executeAIAction(0); // accelerate
```

**Action Mapping:**
| Action | ID | Description |
|--------|-----|-------------|
| `NOOP` | 5 | No operation |
| `ACCELERATE` | 0 | Increase speed |
| `BRAKE` | 1 | Decrease speed |
| `TILT_FORWARD` | 2 | Tilt nose down |
| `TILT_BACK` | 3 | Tilt nose up |
| `JUMP` | 4 | Jump (if grounded) |
| `TILT_FORWARD_JUMP` | 6 | Tilt forward + jump |
| `TILT_BACK_JUMP` | 7 | Tilt back + jump |

---

#### `setAIEnabled(enabled: boolean): void`

Enables or disables AI control.

```typescript
scene.setAIEnabled(true);
```

---

#### `isAIEnabled(): boolean`

Returns whether AI is enabled.

```typescript
const isEnabled = scene.isAIEnabled();
```

---

#### `getGameState(): GameState`

Returns the current game state.

```typescript
const state = scene.getGameState();
// Returns: { score, distance, speed, heat, grounded, gameOver, aiEnabled }
```

---

## Type Definitions

### Experience

```typescript
interface Experience {
  state: number[];       // Current state (128 values)
  action: number;        // Action taken (0-7)
  reward: number;        // Reward received
  nextState: number[];   // Resulting state
  done: boolean;         // Whether episode ended
}
```

### AIStats

```typescript
interface AIStats {
  generation: number;
  bestScore: number;
  gamesPlayed: number;
  averageScore: number;
  explorationRate: number;
  totalExperiences: number;
  trainingSteps: number;
  scoreHistory: number[];
  lossHistory: number[];
  rewardHistory: number[];
  actionDistribution: number[];
  averageReward: number;
  averageLoss: number;
  survivalRate: number;
  improvementRate: number;
  convergenceScore: number;
  lastScore: number;
  lastReward: number;
  totalReward: number;
}
```

### MotorcycleState

```typescript
interface MotorcycleState {
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  angle: number;
  angularVelocity: number;
  heat: number;
  grounded: boolean;
  onVine: boolean;
}
```

### GameState

```typescript
interface GameState {
  score: number;
  distance: number;
  speed: number;
  heat: number;
  grounded: boolean;
  gameOver: boolean;
  aiEnabled: boolean;
}
```

### TerrainSegment

```typescript
interface TerrainSegment {
  x: number;
  width: number;
  height: number;
  type: 'ground' | 'ramp' | 'gap';
  hasVine: boolean;
}
```

### Hazard

```typescript
interface Hazard {
  type: 'scorpion' | 'fire' | 'snake' | 'log';
  x: number;
  y: number;
  width: number;
  height: number;
  sprite?: Phaser.GameObjects.Sprite;
}
```

### Treasure

```typescript
interface Treasure {
  x: number;
  y: number;
  value: number;
  collected: boolean;
  sprite?: Phaser.GameObjects.Sprite;
}
```

### Vine

```typescript
interface Vine {
  x: number;
  y: number;
  length: number;
  sprite?: Phaser.GameObjects.Graphics;
}
```

---

## Example Usage

### Basic Game Setup

```typescript
import Phaser from 'phaser';
import { PitfallExcitebikeScene } from './PitfallExcitebikeScene';

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: 800,
  height: 600,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { y: 800 },
      debug: false
    }
  },
  scene: [PitfallExcitebikeScene]
};

const game = new Phaser.Game(config);
```

### AI Integration

```typescript
import { NeuralNetwork, ExperienceReplay, AIMetricsTracker } from './NeuralNetwork';

// Initialize AI components
const mainNetwork = new NeuralNetwork(128, 64, 8);
const targetNetwork = new NeuralNetwork(128, 64, 8);
const experienceReplay = new ExperienceReplay(10000);
const metricsTracker = new AIMetricsTracker();

// Copy initial weights
targetNetwork.copyWeightsFrom(mainNetwork);

// Training loop
function train() {
  if (experienceReplay.size() >= 32) {
    const batch = experienceReplay.sample(32);
    const loss = mainNetwork.trainOnBatch(batch, targetNetwork);
    metricsTracker.addLoss(loss);
    
    // Soft update target network
    targetNetwork.softUpdate(mainNetwork, 0.005);
  }
}

// Action selection with epsilon-greedy
function getAction(state: number[], explorationRate: number): number {
  if (Math.random() < explorationRate) {
    return Math.floor(Math.random() * 8);
  }
  const qValues = mainNetwork.forward(state);
  return qValues.indexOf(Math.max(...qValues));
}

// State representation
function getState(scene: PitfallExcitebikeScene): number[] {
  const motorcycle = scene.getMotorcycleState();
  const terrain = scene.getTerrainAhead(20);
  const hazards = scene.getHazardsAhead(5);
  const treasures = scene.getTreasuresAhead(2);
  
  const state: number[] = [
    // Motorcycle state (10 values)
    motorcycle.x / 1000,
    motorcycle.y / 600,
    motorcycle.velocityX / 15,
    motorcycle.velocityY / 500,
    motorcycle.angle / 30,
    motorcycle.angularVelocity / 10,
    motorcycle.heat / 100,
    motorcycle.grounded ? 1 : 0,
    motorcycle.onVine ? 1 : 0,
    Math.abs(motorcycle.velocityX) / 15,
    
    // Terrain ahead (100 values)
    ...terrain.flatMap(seg => [
      (seg.x - motorcycle.x) / 1000,
      seg.width / 200,
      seg.height / 300,
      seg.type === 'ground' ? 0 : seg.type === 'ramp' ? 1 : -1,
      seg.hasVine ? 1 : 0
    ]),
    
    // Hazards ahead (10 values)
    ...hazards.flatMap(h => [
      (h.x - motorcycle.x) / 500,
      (h.y - motorcycle.y) / 300
    ]),
    
    // Treasures ahead (4 values)
    ...treasures.flatMap(t => [
      (t.x - motorcycle.x) / 500,
      (t.y - motorcycle.y) / 300
    ])
  ];
  
  // Pad to 128 values
  while (state.length < 128) {
    state.push(0);
  }
  
  return state;
}

// Reward calculation
function calculateReward(
  currentState: GameState,
  prevState: GameState,
  action: number
): number {
  let reward = 0;
  
  // Distance reward
  reward += (currentState.distance - prevState.distance) * 0.1;
  
  // Survival reward
  reward += 0.01;
  
  // Score reward
  reward += (currentState.score - prevState.score);
  
  // Heat penalty
  if (currentState.heat > 80) {
    reward -= 0.1;
  }
  
  // Game over penalty
  if (currentState.gameOver && !prevState.gameOver) {
    reward -= 100;
  }
  
  return reward;
}
```

### React Integration

```tsx
import React, { useEffect, useRef, useState } from 'react';
import Phaser from 'phaser';
import { PitfallExcitebikeScene, GameState } from './PitfallExcitebikeScene';

export const GameComponent: React.FC = () => {
  const gameRef = useRef<HTMLDivElement>(null);
  const [gameState, setGameState] = useState<GameState | null>(null);

  useEffect(() => {
    if (!gameRef.current) return;

    const scene = new PitfallExcitebikeScene();
    
    // Set up callbacks
    scene.onStateUpdate = (state) => {
      setGameState(state);
    };
    
    scene.onGameOver = (score, distance) => {
      console.log(`Game Over! Score: ${score}, Distance: ${distance}`);
    };

    const config: Phaser.Types.Core.GameConfig = {
      type: Phaser.AUTO,
      width: 800,
      height: 600,
      parent: gameRef.current,
      physics: {
        default: 'arcade',
        arcade: {
          gravity: { y: 800 }
        }
      },
      scene: [scene]
    };

    const game = new Phaser.Game(config);

    return () => {
      game.destroy(true);
    };
  }, []);

  return (
    <div>
      <div ref={gameRef} />
      {gameState && (
        <div className="game-stats">
          <div>Score: {gameState.score}</div>
          <div>Distance: {Math.floor(gameState.distance)}</div>
          <div>Speed: {gameState.speed.toFixed(1)}</div>
          <div>Heat: {gameState.heat.toFixed(1)}%</div>
        </div>
      )}
    </div>
  );
};
```

---

*Last Updated: 2026-03-09*
*Version: 1.0.0*