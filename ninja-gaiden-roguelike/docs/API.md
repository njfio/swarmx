# AI System API Reference

Detailed API documentation for the AI learning system components.

## AIController

Main orchestrator for the AI agent.

### Constructor

```typescript
constructor(config: AIConfig)
```

### Methods

#### `setEnabled(enabled: boolean): void`
Enable or disable AI control of the player.

#### `isControlEnabled(): boolean`
Check if AI control is currently enabled.

#### `update(gameState: GameState, deltaTime: number): AIAction | null`
Main update method called each frame. Returns the action the AI wants to take.

**Parameters:**
- `gameState: GameState` - Current game state observation
- `deltaTime: number` - Time since last frame in milliseconds

**Returns:** `AIAction | null` - The selected action, or null if AI is disabled

#### `processEvents(events: GameEvents): void`
Process game events and calculate rewards for learning.

**Events Interface:**
```typescript
interface GameEvents {
  enemiesKilled?: number;
  bossKilled?: boolean;
  roomCleared?: boolean;
  levelCompleted?: boolean;
  itemsCollected?: number;
  damageDealt?: number;
  damageTaken?: number;
  comboHits?: number;
  playerDied?: boolean;
  fellInPit?: boolean;
}
```

#### `endEpisode(completed: boolean, finalScore: number): void`
Called when an episode ends (player dies or completes level).

#### `getMetrics(): AIMetrics`
Get current AI metrics for display.

#### `saveModel(): Promise<boolean>`
Save the current model to localStorage.

#### `loadModel(): Promise<boolean>`
Load a previously saved model from localStorage.

#### `reset(): void`
Reset AI to initial state (clear all learning).

---

## QNetwork

Pure JavaScript neural network for Q-Learning.

### Constructor

```typescript
constructor(
  inputSize: number,
  outputSize: number,
  hiddenLayers: number[],
  learningRate: number
)
```

### Methods

#### `forward(input: number[]): number[]`
Forward pass through the network.

#### `train(input: number[], targetQ: number[], actionIndex: number): number`
Train on a single sample. Returns loss value.

#### `predict(state: number[]): number[]`
Predict Q-values for a state.

#### `getBestAction(state: number[]): { action: number; qValue: number }`
Get the action with highest Q-value.

#### `getWeights(): NetworkWeights`
Get network weights for saving.

#### `setWeights(weights: NetworkWeights): void`
Set network weights (for loading).

---

## ExperienceReplay

Circular buffer for storing and sampling experiences.

### Constructor

```typescript
constructor(capacity: number)
```

### Methods

#### `add(experience: Experience): void`
Add an experience to the buffer.

**Experience Interface:**
```typescript
interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}
```

#### `sample(batchSize: number): Experience[]`
Sample a random batch of experiences.

#### `canSample(batchSize: number): boolean`
Check if buffer has enough experiences for sampling.

#### `clear(): void`
Clear all experiences from the buffer.

---

## StateEncoder

Encodes game state into normalized feature vectors.

### Methods

#### `encode(gameState: GameState): number[]`
Encode game state to normalized feature vector (22 elements).

**Features encoded:**
1. Player X position (0-1)
2. Player Y position (0-1)
3. Player health (0-1)
4. Player velocity X (0-1)
5. Player velocity Y (0-1)
6. Is grounded (0 or 1)
7. Is wall sliding (0 or 1)
8. Is attacking (0 or 1)
9. Combo count (0-1)
10. Facing direction (0 or 1)
11. Nearest enemy distance (0-1)
12. Nearest enemy direction X (-1 to 1)
13. Nearest enemy direction Y (-1 to 1)
14. Nearest enemy health (0-1)
15. Nearest item distance (0-1)
16. Nearest item direction X (-1 to 1)
17. Nearest item direction Y (-1 to 1)
18. Room cleared (0 or 1)
19. Exit distance (0-1)
20. Exit direction (-1 to 1)
21. Incoming projectile (0 or 1)
22. Projectile direction (-1 to 1)

#### `getStateSize(): number`
Returns 22 (size of encoded state vector).

---

## RewardSystem

Calculates rewards based on game events and state changes.

### Methods

#### `calculateReward(currentState, previousState, action, events): number`
Calculate reward for current state transition.

**Default Rewards:**
```typescript
REWARDS = {
  ENEMY_KILL: 10,
  BOSS_KILL: 50,
  ROOM_CLEAR: 20,
  LEVEL_COMPLETE: 100,
  ITEM_PICKUP: 5,
  DAMAGE_DEALT: 1,
  COMBO_BONUS: 2,
  PROGRESS: 0.1,
  TAKE_DAMAGE: -5,
  DEATH: -50,
  FALL_IN_PIT: -10,
  IDLE_TOO_LONG: -0.1,
  TIME_PENALTY: -0.01,
}
```

---

## Configuration Interfaces

### AIConfig

```typescript
interface AIConfig {
  learningRate: number;        // Default: 0.001
  discountFactor: number;      // Default: 0.95
  explorationRate: number;     // Default: 1.0
  explorationDecay: number;    // Default: 0.995
  minExploration: number;      // Default: 0.01
  hiddenLayers: number[];      // Default: [64, 32]
  trainingInterval: number;    // Default: 4
  batchSize: number;           // Default: 32
  memorySize: number;          // Default: 10000
}
```

### GameState

```typescript
interface GameState {
  playerX: number;
  playerY: number;
  playerHealth: number;
  playerVelocityX: number;
  playerVelocityY: number;
  isGrounded: boolean;
  isWallSliding: boolean;
  isAttacking: boolean;
  comboCount: number;
  facingDirection: number;
  nearestEnemyX: number;
  nearestEnemyY: number;
  nearestEnemyHealth: number;
  nearestEnemyDistance: number;
  nearestItemX: number;
  nearestItemY: number;
  nearestItemDistance: number;
  roomCleared: boolean;
  exitDistance: number;
  exitDirection: number;
  incomingProjectile: boolean;
  projectileDirection: number;
}
```

### AIAction

```typescript
interface AIAction {
  moveX: -1 | 0 | 1;    // Left, None, Right
  moveY: -1 | 0 | 1;    // Up, None, Down
  jump: boolean;
  attack: boolean;
  special: boolean;     // Shuriken throw
}
```

### Action Indices

```typescript
const ACTION_INDICES = {
  IDLE: 0,
  MOVE_LEFT: 1,
  MOVE_RIGHT: 2,
  JUMP: 3,
  JUMP_LEFT: 4,
  JUMP_RIGHT: 5,
  ATTACK: 6,
  ATTACK_LEFT: 7,
  ATTACK_RIGHT: 8,
  SPECIAL: 9,
  SPECIAL_LEFT: 10,
  SPECIAL_RIGHT: 11,
  JUMP_ATTACK: 12,
  JUMP_SPECIAL: 13,
};
```

---

## Usage Example

```typescript
import { AIController } from './ai';

// Initialize AI
const ai = new AIController({
  learningRate: 0.001,
  discountFactor: 0.95,
  explorationRate: 1.0,
  explorationDecay: 0.995,
  minExploration: 0.01,
  hiddenLayers: [64, 32],
  trainingInterval: 4,
  batchSize: 32,
  memorySize: 10000
});

// Load saved model if available
await ai.loadModel();

// Enable AI control
ai.setEnabled(true);

// In game loop
function update(deltaTime: number) {
  const gameState = getCurrentGameState();
  const action = ai.update(gameState, deltaTime);
  
  if (action) {
    if (action.moveX !== 0) player.move(action.moveX);
    if (action.jump) player.jump();
    if (action.attack) player.attack();
    if (action.special) player.throwShuriken();
  }
  
  // Process events that occurred
  ai.processEvents(getGameEvents());
}

// On episode end
function onGameOver(score: number) {
  ai.endEpisode(false, score);
  await ai.saveModel();
}
```

---

## Tuning Tips

### Learning Rate
- **Too high (0.01+)**: Unstable learning
- **Too low (0.0001)**: Very slow learning
- **Recommended**: 0.001 - 0.005

### Exploration Decay
- **Too fast (0.9)**: Stops exploring too early
- **Too slow (0.999)**: Never exploits learned knowledge
- **Recommended**: 0.995 - 0.999

### Batch Size
- **Too small (8)**: Noisy gradients
- **Too large (128)**: Slow training
- **Recommended**: 32 - 64
