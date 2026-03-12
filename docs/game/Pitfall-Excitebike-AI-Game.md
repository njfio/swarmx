# Pitfall+Excitebike AI Game Documentation

## Table of Contents

1. [Game Overview](#1-game-overview)
2. [Architecture](#2-architecture)
3. [Game Mechanics](#3-game-mechanics)
4. [AI Learning System](#4-ai-learning-system)
5. [Controls & Input](#5-controls--input)
6. [Technical Implementation](#6-technical-implementation)
7. [Configuration](#7-configuration)
8. [Performance & Optimization](#8-performance--optimization)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Game Overview

### 1.1 Concept

The Pitfall+Excitebike AI Game is a mashup that combines elements from two classic Atari games:

- **Pitfall**: Procedurally generated terrain with hazards (scorpions, fire, snakes, logs), treasures, and vine-swinging mechanics
- **Excitebike**: Motorcycle physics with acceleration, braking, tilting, jumping, and a heat management system

The game features an AI agent that learns to play using Deep Q-Network (DQN) reinforcement learning, improving its performance over time through experience.

### 1.2 Key Features

| Feature | Description |
|---------|-------------|
| **Procedural Terrain** | Randomly generated ground, ramps, and gaps |
| **Hazard System** | Scorpions, fire, snakes, and logs that cause game over |
| **Treasure Collection** | Gold, diamonds, and money bags worth varying points |
| **Vine Mechanics** | Swing over gaps using hanging vines |
| **Motorcycle Physics** | Realistic acceleration, braking, tilting, and jumping |
| **Heat System** | Overheating at high speeds causes game over |
| **AI Learning** | Neural network learns optimal gameplay through Q-learning |

### 1.3 Game Resolution & Display

- **Canvas Size**: 800 × 600 pixels
- **Frame Rate**: Target 60 FPS
- **Rendering**: WebGL with Canvas fallback

---

## 2. Architecture

### 2.1 Component Overview

```
┌─────────────────────────────────────────────────────────────┐
│                      React Dashboard                         │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │ GameCanvas  │  │ AIStatsPanel│  │   ControlPanel      │ │
│  │   (Phaser)  │  │             │  │                     │ │
│  └──────┬──────┘  └──────┬──────┘  └──────────┬──────────┘ │
│         │                │                     │            │
│  ┌──────▼────────────────▼─────────────────────▼──────────┐ │
│  │              Game State Manager                         │ │
│  └──────────────────────┬─────────────────────────────────┘ │
└─────────────────────────┼───────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────┐
│                     Phaser.js Game                           │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │   Physics   │  │   Terrain   │  │    Game Objects     │ │
│  │   Engine    │  │  Generator  │  │  (Hazards, Treasures│ │
│  └─────────────┘  └─────────────┘  └─────────────────────┘ │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────────────────────────────────────────────────┐ │
│  │                  AI Controller                          │ │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │ │
│  │  │Neural Network│  │Experience    │  │  State       │  │ │
│  │  │   (DQN)      │  │Replay Buffer │  │  Manager     │  │ │
│  │  └──────────────┘  └──────────────┘  └──────────────┘  │ │
│  └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 File Structure

```
dashboard/src/
├── game/
│   ├── types/
│   │   └── index.ts              # Core type definitions
│   ├── NeuralNetwork.ts          # AI neural network implementation
│   ├── core/                     # Game core (planned)
│   │   ├── GameScene.ts         # Main Phaser scene
│   │   ├── GameState.ts         # State management
│   │   └── GameConfig.ts        # Configuration constants
│   ├── physics/                  # Physics system (planned)
│   │   ├── PhysicsEngine.ts
│   │   ├── CollisionSystem.ts
│   │   └── MotorcycleBody.ts
│   ├── world/                    # World generation (planned)
│   │   ├── TerrainGenerator.ts
│   │   ├── HazardSpawner.ts
│   │   └── TreasureManager.ts
│   ├── ai/                       # AI system (planned)
│   │   ├── AIController.ts
│   │   ├── RewardSystem.ts
│   │   └── StateManager.ts
│   └── rendering/                # Rendering (planned)
│       ├── TerrainRenderer.ts
│       └── MotorcycleRenderer.ts
├── components/
│   ├── GameDashboard.tsx         # Main dashboard component
│   ├── GameUI.tsx               # Game overlay UI
│   ├── AIStatsPanel.tsx         # AI statistics display
│   └── ControlPanel.tsx         # Control buttons
└── stores/
    └── gameStore.ts             # Zustand state store
```

---

## 3. Game Mechanics

### 3.1 Motorcycle Physics

#### Constants

| Property | Value | Description |
|----------|-------|-------------|
| `MAX_SPEED` | 15 | Maximum horizontal velocity |
| `BRAKE_FORCE` | 0.4 | Deceleration when braking |
| `JUMP_VELOCITY` | -500 | Upward velocity on jump |
| `GRAVITY` | { x: 0, y: 980 } | Downward acceleration |
| `TILT_SPEED` | 3 | Angular velocity for tilting |
| `MAX_TILT_ANGLE` | ±30° | Maximum tilt angle in degrees |
| `AIR_RESISTANCE` | 0.01 | Velocity dampening in air |
| `GROUND_FRICTION` | 0.05 | Velocity dampening on ground |

#### Physics Updates

```typescript
// Velocity update
velocity.x += acceleration.x * delta;
velocity.y += (acceleration.y + gravity.y) * delta;

// Air resistance
if (!grounded) {
  velocity.x *= (1 - AIR_RESISTANCE);
  velocity.y *= (1 - AIR_RESISTANCE);
}

// Ground friction
if (grounded) {
  velocity.x *= (1 - GROUND_FRICTION);
}

// Speed clamping
speed = Math.max(0, Math.min(MAX_SPEED, velocity.x));
```

### 3.2 Heat System

The heat system simulates motorcycle engine overheating at high speeds.

| Property | Value | Description |
|----------|-------|-------------|
| `HEAT_INCREASE_RATE` | 0.5 | Heat gained per frame at max speed |
| `HEAT_DECREASE_RATE` | 0.2 | Heat lost per frame when not accelerating |
| `OVERHEAT_THRESHOLD` | 100 | Heat level causing overheat |
| `OVERHEAT_COOLDOWN` | 3000 | Cooldown period in ms after overheat |

**Heat Calculation:**
```typescript
// Heat increases with speed
if (speed > 0 && grounded) {
  heat += (speed / MAX_SPEED) * HEAT_INCREASE_RATE * delta;
}

// Heat decreases when not accelerating
if (!accelerating || !grounded) {
  heat = Math.max(0, heat - HEAT_DECREASE_RATE * delta);
}

// Overheat check
if (heat >= OVERHEAT_THRESHOLD && grounded) {
  triggerGameOver('overheat');
}
```

### 3.3 Terrain Generation

#### Terrain Types

| Type | Description | Physics Effect |
|------|-------------|----------------|
| `GROUND` | Flat terrain | Normal ground collision |
| `RAMP` | Inclined surface | Launches motorcycle upward |
| `GAP` | Empty space | Falling causes game over |

#### Segment Generation

```typescript
interface TerrainSegment {
  x: number;           // Horizontal position
  width: number;       // Segment width (50-200 pixels)
  height: number;      // Height from bottom (ground level)
  type: TerrainType;   // ground | ramp | gap
  hasVine?: boolean;   // Whether vine is present
}
```

**Generation Rules:**
- Segments generated procedurally as player moves right
- Gaps have 20% probability (minimum width: 80px)
- Ramps have 30% probability on ground segments
- Vines appear on 15% of gap segments

### 3.4 Hazards

#### Hazard Types

| Type | Behavior | Visual |
|------|----------|--------|
| `SCORPION` | Static on ground | Animated scorpion sprite |
| `FIRE` | Static, animated flames | Fire particle effect |
| `SNAKE` | Static on ground | Animated snake sprite |
| `LOG` | Static obstacle | Wooden log sprite |

**Spawning Rules:**
- Maximum 10 hazards on screen
- Minimum 100px spacing between hazards
- Only spawn on ground segments (not ramps/gaps)

### 3.5 Treasures

#### Treasure Types

| Type | Score Value | Spawn Rate |
|------|-------------|------------|
| `GOLD` | 100 | 60% |
| `DIAMOND` | 250 | 30% |
| `MONEY_BAG` | 400 | 10% |

**Behavior:**
- Float animation (sine wave, 10px amplitude)
- Collision with motorcycle collects treasure
- Score added to total
- Maximum 5 treasures on screen

### 3.6 Vine Mechanics

**Properties:**
- Attached to terrain segments spanning gaps
- Grab range: 30 pixels from vine end
- Swing physics: pendulum motion

**Vine Swing Physics:**
```typescript
// Pendulum physics
angularAcceleration = (-GRAVITY / vineLength) * Math.sin(swingAngle);
swingVelocity += angularAcceleration * delta;
swingAngle += swingVelocity * delta;

// Position calculation
vineX = anchorX + vineLength * Math.sin(swingAngle);
vineY = anchorY + vineLength * Math.cos(swingAngle);
```

---

## 4. AI Learning System

### 4.1 Neural Network Architecture

```
Input Layer (128 neurons)
    ↓
Hidden Layer (64 neurons, ReLU activation)
    ↓
Output Layer (8 neurons, linear/Q-values)
```

#### Network Parameters

| Parameter | Value | Description |
|-----------|-------|-------------|
| Input Size | 128 | Normalized game state |
| Hidden Size | 64 | Hidden layer neurons |
| Output Size | 8 | Q-values for each action |
| Learning Rate | 0.001 | Gradient descent step size |
| Gamma (γ) | 0.95 | Discount factor for future rewards |
| Tau (τ) | 0.005 | Soft update parameter |

### 4.2 State Representation

The AI receives a 128-dimensional state vector representing the game:

#### Motorcycle State (10 values)

| Index | Value | Normalization |
|-------|-------|---------------|
| 0 | Position X | / 1000 |
| 1 | Position Y | / 600 |
| 2 | Velocity X | / MAX_SPEED |
| 3 | Velocity Y | / 500 |
| 4 | Angle | / 30° |
| 5 | Angular Velocity | / 10 |
| 6 | Heat | / 100 |
| 7 | Grounded | 0 or 1 |
| 8 | On Vine | 0 or 1 |
| 9 | Speed | / MAX_SPEED |

#### Terrain Ahead (100 values: 20 segments × 5 features)

For each of the 20 segments ahead:

| Index | Value | Normalization |
|-------|-------|---------------|
| 0 | Distance to segment | / 1000 |
| 1 | Segment width | / 200 |
| 2 | Segment height | / 300 |
| 3 | Type (encoded) | -1, 0, or 1 |
| 4 | Has vine | 0 or 1 |

#### Hazards Ahead (10 values: 5 hazards × 2 features)

For each of the 5 nearest hazards:

| Index | Value | Normalization |
|-------|-------|---------------|
| 0 | Distance to hazard | / 500 |
| 1 | Relative Y position | / 300 |

#### Treasures Ahead (4 values: 2 treasures × 2 features)

For each of the 2 nearest treasures:

| Index | Value | Normalization |
|-------|-------|---------------|
| 0 | Distance to treasure | / 500 |
| 1 | Relative Y position | / 300 |

#### Padding (4 values)

Remaining indices padded with zeros to reach 128 total.

### 4.3 Action Space

The AI can choose from 8 discrete actions:

| Action ID | Action | Description |
|-----------|--------|-------------|
| 0 | `NOOP` | No operation |
| 1 | `ACCELERATE` | Increase speed |
| 2 | `BRAKE` | Decrease speed |
| 3 | `TILT_FORWARD` | Tilt nose down |
| 4 | `TILT_BACK` | Tilt nose up |
| 5 | `JUMP` | Jump (if grounded) |
| 6 | `TILT_FORWARD_JUMP` | Combined action |
| 7 | `TILT_BACK_JUMP` | Combined action |

### 4.4 Q-Learning Implementation

#### Experience Replay

```typescript
interface Experience {
  state: number[];       // Current state (128 values)
  action: number;        // Action taken (0-7)
  reward: number;        // Reward received
  nextState: number[];   // Resulting state
  done: boolean;         // Whether episode ended
}
```

**Buffer Configuration:**
- Maximum Size: 10,000 experiences
- Sampling: Uniform random batch of 32
- Training Interval: Every 1000ms

#### Training Algorithm

```typescript
// DQN with target network
function trainOnBatch(experiences: Experience[], targetNetwork: NeuralNetwork): number {
  let totalLoss = 0;
  
  for (const exp of experiences) {
    // Current Q-values from main network
    const currentQ = mainNetwork.forward(exp.state);
    
    // Target Q-value using target network
    let targetValue: number;
    if (exp.done) {
      targetValue = exp.reward;
    } else {
      const nextQ = targetNetwork.forward(exp.nextState);
      targetValue = exp.reward + gamma * Math.max(...nextQ);
    }
    
    // Create target Q-values (only update action taken)
    const targetQ = [...currentQ];
    targetQ[exp.action] = targetValue;
    
    // Calculate loss
    totalLoss += Math.pow(targetValue - currentQ[exp.action], 2);
    
    // Train network
    mainNetwork.train(exp.state, targetQ);
  }
  
  return totalLoss / experiences.length;
}

// Soft update target network
targetNetwork.softUpdate(mainNetwork, tau);
```

### 4.5 Reward System

| Event | Reward | Description |
|-------|--------|-------------|
| Distance traveled | +0.1 per pixel | Encourages forward progress |
| Treasure collected | +100 to +400 | Based on treasure type |
| Collision with hazard | -100 | Major penalty |
| Falling into pit | -100 | Major penalty |
| Overheat | -100 | Major penalty |
| High heat (>80%) | -0.1 per frame | Penalty for risky play |
| Survival | +0.01 per frame | Encourages staying alive |

**Reward Calculation:**
```typescript
function calculateReward(gameState: GameState, prevState: GameState): number {
  let reward = 0;
  
  // Distance reward
  reward += (gameState.distance - prevState.distance) * 0.1;
  
  // Survival reward
  reward += 0.01;
  
  // Heat penalty
  if (gameState.heat > 80) {
    reward -= 0.1;
  }
  
  // Treasure collection
  reward += (gameState.score - prevState.score);
  
  // Crash penalty
  if (gameState.phase === 'game_over') {
    reward -= 100;
  }
  
  return reward;
}
```

### 4.6 Exploration Strategy

**Epsilon-Greedy Policy:**

| Parameter | Value | Description |
|-----------|-------|-------------|
| Initial ε | 0.3 | Starting exploration rate |
| Minimum ε | 0.05 | Minimum exploration rate |
| Decay Rate | 0.9995 | Per-step decay multiplier |

```typescript
function getAction(state: number[], explorationRate: number): number {
  if (Math.random() < explorationRate) {
    // Explore: random action
    return Math.floor(Math.random() * 8);
  } else {
    // Exploit: best known action
    const qValues = network.forward(state);
    return qValues.indexOf(Math.max(...qValues));
  }
}
```

### 4.7 Weight Persistence

**LocalStorage Keys:**
- `neural_network_weights`: Main network weights
- `neural_network_target_weights`: Target network weights
- `ai_training_stats`: Training statistics

**Weight Format:**
```typescript
interface SerializedWeights {
  version: number;
  architecture: {
    inputSize: number;
    hiddenSize: number;
    outputSize: number;
  };
  weights: {
    weightsIH: number[][];  // Input to hidden
    weightsHO: number[][];  // Hidden to output
    biasH: number[];        // Hidden biases
    biasO: number[];        // Output biases
  };
  timestamp: number;
  metadata?: {
    score?: number;
    generation?: number;
    trainingSteps?: number;
  };
}
```

### 4.8 AI Statistics

The system tracks comprehensive statistics for monitoring AI performance:

| Statistic | Description |
|-----------|-------------|
| `generation` | Current training generation |
| `bestScore` | Highest score achieved |
| `lastScore` | Most recent score |
| `averageScore` | Rolling average of recent scores |
| `gamesPlayed` | Total games completed |
| `explorationRate` | Current ε value |
| `totalExperiences` | Experiences collected |
| `trainingSteps` | Training iterations completed |
| `averageReward` | Rolling average reward |
| `averageLoss` | Rolling average training loss |
| `survivalRate` | Percentage of games reaching threshold |
| `improvementRate` | Score improvement trend |
| `convergenceScore` | Measure of training stability |
| `actionDistribution` | Frequency of each action taken |

---

## 5. Controls & Input

### 5.1 Keyboard Controls

| Key | Action | Description |
|-----|--------|-------------|
| `↑` / `W` | Accelerate | Increase motorcycle speed |
| `↓` / `S` | Brake | Decrease motorcycle speed |
| `←` / `A` | Tilt Back | Rotate backward (for landing) |
| `→` / `D` | Tilt Forward | Rotate forward (for landing) |
| `Space` | Jump | Jump when grounded |
| `P` | Toggle AI | Enable/disable AI control |
| `R` | Reset AI | Reset AI to initial state |
| `S` | Save Weights | Save AI weights to localStorage |
| `L` | Load Weights | Load AI weights from localStorage |
| `Esc` | Pause | Pause/resume game |

### 5.2 AI Control

When AI is enabled (`P` key):

- AI generates actions every frame
- Human input is ignored
- AI statistics are displayed in real-time
- Game auto-restarts on game over

### 5.3 Input Priority

```typescript
function getInput(): InputState {
  if (aiEnabled) {
    return aiController.getAction(currentState);
  }
  return keyboardController.getInputState();
}
```

---

## 6. Technical Implementation

### 6.1 Phaser.js Integration

**Scene Structure:**
```typescript
class GameScene extends Phaser.Scene {
  // Core systems
  private motorcycle!: Phaser.Physics.Arcade.Sprite;
  private terrain!: Phaser.GameObjects.Group;
  private hazards!: Phaser.GameObjects.Group;
  private treasures!: Phaser.GameObjects.Group;
  private vines!: Phaser.GameObjects.Group;
  
  // AI system
  private aiController!: AIController;
  private experienceReplay!: ExperienceReplay;
  private mainNetwork!: NeuralNetwork;
  private targetNetwork!: NeuralNetwork;
  
  // Game state
  private gameState!: GameState;
  private config!: GameConfig;
  
  create() {
    // Initialize systems
    this.initializePhysics();
    this.createMotorcycle();
    this.initializeAI();
    this.setupInput();
  }
  
  update(time: number, delta: number) {
    // Get input (human or AI)
    const input = this.getInput();
    
    // Update physics
    this.updatePhysics(delta);
    
    // Update terrain generation
    this.updateTerrain();
    
    // Check collisions
    this.checkCollisions();
    
    // Train AI
    if (this.aiEnabled && this.shouldTrain()) {
      this.trainAI();
    }
    
    // Update UI
    this.updateUI();
  }
}
```

### 6.2 Collision Detection

**Bounding Box Collision:**
```typescript
function checkCollision(a: BoundingBox, b: BoundingBox): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}
```

**Terrain Collision (Line Segment):**
```typescript
function checkTerrainCollision(
  motorcycle: Motorcycle,
  segment: TerrainSegment
): CollisionResult | null {
  // Line segment from segment start to end
  const x1 = segment.x;
  const y1 = GROUND_Y - segment.height;
  const x2 = segment.x + segment.width;
  const y2 = segment.type === 'ramp' 
    ? GROUND_Y - segment.height + RAMP_SLOPE * segment.width
    : GROUND_Y - segment.height;
  
  // Check if motorcycle intersects with line
  // ... intersection math
}
```

### 6.3 Camera System

```typescript
// Camera follows motorcycle with offset
camera.startFollow(motorcycle, true, 0.1, 0.1);
camera.setFollowOffset(-200, 0); // Show more terrain ahead

// Bounds
camera.setBounds(
  motorcycle.x - 400,
  0,
  Number.MAX_SAFE_INTEGER,
  GAME_HEIGHT
);
```

### 6.4 Object Pooling

To improve performance, game objects are pooled:

```typescript
class ObjectPool<T extends Phaser.GameObjects.GameObject> {
  private pool: T[] = [];
  private factory: () => T;
  
  constructor(factory: () => T, initialSize: number = 10) {
    this.factory = factory;
    for (let i = 0; i < initialSize; i++) {
      this.pool.push(factory());
    }
  }
  
  get(): T {
    if (this.pool.length > 0) {
      const obj = this.pool.pop()!;
      obj.setActive(true).setVisible(true);
      return obj;
    }
    return this.factory();
  }
  
  release(obj: T): void {
    obj.setActive(false).setVisible(false);
    this.pool.push(obj);
  }
}
```

---

## 7. Configuration

### 7.1 Game Configuration

```typescript
const GAME_CONFIG: GameConfig = {
  // Physics
  gravity: { x: 0, y: 980 },
  maxSpeed: 15,
  brakeForce: 0.4,
  jumpVelocity: -500,
  tiltSpeed: 3,
  maxTiltAngle: 30,
  airResistance: 0.01,
  groundFriction: 0.05,
  
  // Heat system
  heatIncreaseRate: 0.5,
  heatDecreaseRate: 0.2,
  overheatThreshold: 100,
  overheatCooldown: 3000,
  
  // Terrain
  terrainWidth: 800,
  rampHeight: 100,
  gapWidth: 120,
  minSegmentWidth: 50,
  maxSegmentWidth: 200,
  
  // Rendering
  canvasWidth: 800,
  canvasHeight: 600,
  cameraOffsetX: -200,
  cameraOffsetY: 0,
  
  // Scoring
  distanceScoreMultiplier: 0.1,
  treasureBaseScore: 100,
  maxTreasures: 5,
  maxHazards: 10,
};
```

### 7.2 AI Configuration

```typescript
const AI_CONFIG: NetworkArchitecture = {
  inputSize: 128,
  hiddenSize: 64,
  outputSize: 8,
  learningRate: 0.001,
  gamma: 0.95,
  tau: 0.005,
};

const TRAINING_CONFIG: TrainingConfig = {
  batchSize: 32,
  bufferSize: 10000,
  trainingInterval: 1000,
  targetUpdateInterval: 100,
  explorationDecay: 0.9995,
  minExploration: 0.05,
  maxExploration: 0.3,
};
```

---

## 8. Performance & Optimization

### 8.1 Performance Targets

| Metric | Target | Description |
|--------|--------|-------------|
| Frame Rate | 60 FPS | Consistent gameplay |
| AI Inference | < 16ms | Per-frame AI decision |
| Training Batch | < 100ms | Batch processing time |
| Memory Usage | < 500MB | Total application memory |
| Terrain Generation | < 1ms | Per segment generation |

### 8.2 Optimization Techniques

1. **Object Pooling**: Reuse game objects instead of creating/destroying
2. **Spatial Partitioning**: Only check collisions for nearby objects
3. **Lazy Terrain Generation**: Generate terrain only when needed
4. **Efficient State Representation**: Normalize and pad state vector
5. **Batch AI Training**: Train on batches, not individual experiences
6. **Target Network**: Stable training with soft updates
7. **Canvas Culling**: Don't render off-screen objects
8. **Texture Atlases**: Combine sprites into single texture

### 8.3 Memory Management

```typescript
// Cleanup off-screen objects
function cleanupOffscreen(): void {
  const cameraLeft = camera.scrollX - 100;
  
  // Remove terrain segments behind camera
  terrainSegments = terrainSegments.filter(seg => 
    seg.x + seg.width > cameraLeft
  );
  
  // Remove hazards behind camera
  hazards = hazards.filter(h => h.x > cameraLeft);
  
  // Remove treasures behind camera
  treasures = treasures.filter(t => t.x > cameraLeft);
}
```

---

## 9. Troubleshooting

### 9.1 Common Issues

| Issue | Cause | Solution |
|-------|-------|----------|
| Game won't start | Phaser not loaded | Check console for script errors |
| Low frame rate | Too many objects | Reduce max hazards/treasures |
| AI not learning | Insufficient training | Increase training interval |
| NaN in physics | Division by zero | Check for zero velocity/mass |
| Collision not detected | Wrong bounding boxes | Verify sprite dimensions |
| Weights not saving | localStorage full | Clear old data or use compression |

### 9.2 Debug Mode

Enable debug mode by adding `?debug=true` to URL:

```javascript
if (window.location.search.includes('debug=true')) {
  // Show physics debug graphics
  this.physics.world.createDebugGraphic();
  
  // Log AI decisions
  this.aiController.enableLogging();
  
  // Show state vector
  this.showStateVector();
}
```

### 9.3 Console Commands

Available in browser console when game is running:

```javascript
// Get current AI stats
game.aiController.getStats();

// Force save weights
game.aiController.saveWeights();

// Force load weights
game.aiController.loadWeights();

// Reset AI
game.aiController.reset();

// Toggle AI
game.toggleAI();

// Set exploration rate
game.aiController.setExplorationRate(0.5);

// Get experience replay size
game.experienceReplay.size();
```

---

## Appendix A: Type Definitions

See `dashboard/src/game/types/index.ts` for complete type definitions.

## Appendix B: API Reference

See individual source files for detailed API documentation:
- `NeuralNetwork.ts`: Neural network and training utilities
- `types/index.ts`: Core type definitions

## Appendix C: Research References

1. **Deep Q-Network (DQN)**: Mnih et al., "Human-level control through deep reinforcement learning" (2015)
2. **Experience Replay**: Lin, "Self-improving reactive agents based on reinforcement learning" (1992)
3. **Target Network**: van Hasselt et al., "Deep Reinforcement Learning with Double Q-learning" (2015)
4. **Soft Updates**: Lillicrap et al., "Continuous control with deep reinforcement learning" (2015)

---

*Last Updated: 2026-03-09*
*Version: 1.0.0*