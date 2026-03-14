# 📋 Configuration Reference - Ninja Dungeon RL

Complete reference for all game configuration options, their valid ranges, defaults, and explanations.

## Table of Contents

- [Game Configuration](#game-configuration)
- [Dungeon Generation Configuration](#dungeon-generation-configuration)
- [AI Agent Configuration](#ai-agent-configuration)
- [Reward Configuration](#reward-configuration)
- [Physics Configuration](#physics-configuration)
- [Combat Configuration](#combat-configuration)
- [Enemy Configuration](#enemy-configuration)
- [Item Configuration](#item-configuration)
- [UI Configuration](#ui-configuration)
- [Difficulty Settings](#difficulty-settings)
- [Theme Configuration](#theme-configuration)

---

## Game Configuration

Main game configuration object passed to `initGame()` and `GameScene`.

### Interface: `GameConfig`

```typescript
interface GameConfig {
  difficulty: string;      // Difficulty level
  theme: string;           // Dungeon theme
  aiMode: boolean;         // Enable AI agent control
  debugMode: boolean;      // Enable debug overlays
  seed?: number;           // Optional fixed seed for reproducibility
  startingLevel?: number;  // Starting level number
}
```

### Properties

| Property | Type | Default | Valid Values | Description |
|----------|------|---------|--------------|-------------|
| `difficulty` | `string` | `'NORMAL'` | `'EASY'`, `'NORMAL'`, `'HARD'` | Affects enemy damage, health drops, and enemy count multipliers |
| `theme` | `string` | `'CAVE'` | `'CAVE'`, `'TEMPLE'`, `'FORTRESS'` | Visual theme affecting tileset colors and ambient lighting |
| `aiMode` | `boolean` | `false` | `true`, `false` | When true, AI agent controls the player character |
| `debugMode` | `boolean` | `false` | `true`, `false` | Enables collision box visualization, position overlays, and FPS counter |
| `seed` | `number?` | `undefined` | `0` to `2147483647` | Fixed seed for reproducible dungeon generation. If undefined, uses `Date.now()` |
| `startingLevel` | `number?` | `1` | `1` to `1000` | Starting level number for difficulty scaling |

### Default Configuration

```typescript
export const DEFAULT_GAME_CONFIG: GameConfig = {
  difficulty: 'NORMAL',
  theme: 'CAVE',
  aiMode: false,
  debugMode: false
};
```

### Example Usage

```typescript
import { initGame, GameConfig } from '@core/game';

// Custom configuration
const config: GameConfig = {
  difficulty: 'HARD',
  theme: 'TEMPLE',
  aiMode: true,
  debugMode: false,
  seed: 12345,
  startingLevel: 5
};

const session = initGame(config);
```

---

## Dungeon Generation Configuration

Controls procedural dungeon generation algorithm parameters.

### Interface: `DungeonGenConfig`

```typescript
interface DungeonGenConfig {
  seed: number;
  width: number;
  height: number;
  theme: string;
  difficulty: string;
  algorithm: DungeonAlgorithm;
  roomConfig: RoomConfig;
  corridorConfig: CorridorConfig;
  minRooms: number;
  maxRooms: number;
  extraConnections: number;
  enemyDensity: number;
  lootDensity: number;
}
```

### Properties

| Property | Type | Default | Valid Range | Description |
|----------|------|---------|-------------|-------------|
| `seed` | `number` | `Date.now()` | `0` - `2147483647` | Random seed for reproducible generation |
| `width` | `number` | `51` | `21` - `201` (must be odd) | Dungeon width in tiles |
| `height` | `number` | `51` | `21` - `201` (must be odd) | Dungeon height in tiles |
| `theme` | `string` | `'CAVE'` | `'CAVE'`, `'TEMPLE'`, `'FORTRESS'` | Visual theme |
| `difficulty` | `string` | `'NORMAL'` | `'EASY'`, `'NORMAL'`, `'HARD'` | Difficulty affecting enemy density |
| `algorithm` | `DungeonAlgorithm` | `'HYBRID'` | `'BSP'`, `'CELLULAR'`, `'DRUNKARD'`, `'HYBRID'` | Generation algorithm |
| `minRooms` | `number` | `5` | `3` - `20` | Minimum number of rooms to generate |
| `maxRooms` | `number` | `12` | `5` - `30` | Maximum number of rooms |
| `extraConnections` | `number` | `2` | `0` - `5` | Extra corridors for loop creation |
| `enemyDensity` | `number` | `0.5` | `0.0` - `1.0` | Enemy spawn density multiplier |
| `lootDensity` | `number` | `0.4` | `0.0` - `1.0` | Item spawn density multiplier |

### Room Configuration

```typescript
interface RoomConfig {
  minWidth: number;     // Default: 5, Range: 5-20
  maxWidth: number;     // Default: 15, Range: 7-25
  minHeight: number;    // Default: 5, Range: 5-20
  maxHeight: number;    // Default: 15, Range: 7-25
  minDistance: number;  // Default: 3, Range: 2-10
  maxAttempts: number;  // Default: 100, Range: 50-500
}
```

### Corridor Configuration

```typescript
interface CorridorConfig {
  minWidth: number;        // Default: 1, Range: 1-3
  maxWidth: number;        // Default: 3, Range: 1-5
  algorithm: CorridorAlgorithm;  // Default: 'L_SHAPED'
  curveChance: number;     // Default: 0.3, Range: 0.0-1.0
}
```

### Performance Guidelines

| Dungeon Size | Tiles | Generation Time | Recommended Use |
|--------------|-------|-----------------|-----------------|
| 41x41 | 1,681 | < 20ms | Mobile, low-end devices |
| 51x51 | 2,601 | < 50ms | Default (balanced) |
| 81x81 | 6,561 | < 80ms | Desktop standard |
| 101x101 | 10,201 | < 100ms | Large exploration areas |
| 201x201 | 40,401 | < 500ms | Stress testing only |

---

## AI Agent Configuration

Controls the Deep Q-Network (DQN) reinforcement learning agent.

### Interface: `DQNHyperparameters`

```typescript
interface DQNHyperparameters {
  learningRate: number;
  gamma: number;
  epsilon: number;
  epsilonDecay: number;
  epsilonMin: number;
  batchSize: number;
  memorySize: number;
  targetUpdateFreq: number;
  warmupSteps: number;
  doubleDQN: boolean;
  duelingDQN: boolean;
}
```

### Properties

| Property | Type | Default | Valid Range | Description |
|----------|------|---------|-------------|-------------|
| `learningRate` | `number` | `0.001` | `0.0001` - `0.01` | Neural network learning rate (Adam optimizer) |
| `gamma` | `number` | `0.95` | `0.9` - `0.999` | Discount factor for future rewards |
| `epsilon` | `number` | `1.0` | `0.0` - `1.0` | Initial exploration rate (1.0 = always explore) |
| `epsilonDecay` | `number` | `0.995` | `0.99` - `0.9999` | Epsilon decay multiplier per episode |
| `epsilonMin` | `number` | `0.01` | `0.001` - `0.1` | Minimum exploration rate |
| `batchSize` | `number` | `32` | `16` - `128` | Training batch size |
| `memorySize` | `number` | `100000` | `10000` - `1000000` | Experience replay buffer capacity |
| `targetUpdateFreq` | `number` | `1000` | `100` - `10000` | Steps between target network updates |
| `warmupSteps` | `number` | `1000` | `500` - `5000` | Steps before training begins |
| `doubleDQN` | `boolean` | `true` | `true`, `false` | Use Double DQN for reduced overestimation |
| `duelingDQN` | `boolean` | `false` | `true`, `false` | Use Dueling DQN architecture |

### Neural Network Architecture

```typescript
interface NetworkArchitecture {
  inputSize: number;          // Default: 64 (observation vector)
  outputSize: number;         // Default: 7 (action space)
  hiddenLayers: LayerConfig[];
  optimizer: string;          // Default: 'adam'
  lossFunction: string;       // Default: 'meanSquaredError'
}
```

### Default Architecture

```typescript
export const DEFAULT_DQN_ARCHITECTURE: NetworkArchitecture = {
  inputSize: 64,
  outputSize: 7,
  hiddenLayers: [
    { units: 128, activation: 'relu' },
    { units: 64, activation: 'relu' }
  ],
  optimizer: 'adam',
  lossFunction: 'meanSquaredError'
};
```

### Observation Vector (64 dimensions)

| Index Range | Content | Normalization |
|-------------|---------|---------------|
| [0-1] | Player position (x, y) | `/ 1600`, `/ 1200` |
| [2] | Player health | `/ maxHealth` |
| [3-4] | Player velocity (x, y) | `/ 300`, `/ 600` |
| [5] | Player state | Encoded 0.1-0.8 |
| [6] | Player facing | -1 or 1 |
| [7] | Combo count | `/ 3` |
| [8-27] | Enemy info (5 × 4) | Relative positions, health, state |
| [28-36] | Item info (3 × 3) | Relative positions, active status |
| [37-39] | Exit direction & distance | Normalized |
| [40-43] | Level, difficulty, inventory | Various |
| [44-63] | Reserved | Future features |

### Action Space (7 actions)

| Index | Action | Inputs |
|-------|--------|--------|
| 0 | None | - |
| 1 | Move Left | `left: true` |
| 2 | Move Right | `right: true` |
| 3 | Jump | `jump: true` |
| 4 | Attack | `attack: true` |
| 5 | Left + Jump | `left: true, jump: true` |
| 6 | Right + Jump | `right: true, jump: true` |

---

## Reward Configuration

Controls reward shaping for AI training.

### Interface: `RewardConfig`

```typescript
interface RewardConfig {
  stepAlive: number;
  damageTaken: number;
  enemyDefeated: number;
  itemCollected: number;
  levelComplete: number;
  death: number;
  stuckPenalty: number;
  explorationBonus: number;
  distanceToExit: number;
}
```

### Properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `stepAlive` | `number` | `0.1` | Reward per frame survived |
| `damageTaken` | `number` | `-10` | Penalty when taking damage |
| `enemyDefeated` | `number` | `10` | Reward for defeating an enemy |
| `itemCollected` | `number` | `5` | Reward for collecting an item |
| `levelComplete` | `number` | `100` | Reward for reaching the exit |
| `death` | `number` | `-50` | Penalty for dying |
| `stuckPenalty` | `number` | `-5` | Penalty when stuck for 500+ frames |
| `explorationBonus` | `number` | `2` | Reward for visiting new tiles |
| `distanceToExit` | `number` | `0.5` | Reward for moving toward exit |

### Reward Shaping Tips

1. **Sparse vs Dense Rewards**: Balance immediate rewards (stepAlive) with long-term goals (levelComplete)
2. **Penalty Magnitude**: Death penalty should outweigh survival rewards to encourage caution
3. **Exploration Bonus**: Prevents agent from getting stuck in local optima
4. **Stuck Detection**: Automatically penalizes repetitive behavior

---

## Physics Configuration

Controls player movement and physics simulation.

### Constants

| Constant | Type | Default | Description |
|----------|------|---------|-------------|
| `GRAVITY` | `number` | `800` | Gravity acceleration (pixels/s²) |
| `MAX_FALL_VELOCITY` | `number` | `600` | Terminal velocity |
| `PLAYER_SPEED` | `number` | `150` | Horizontal movement speed (pixels/s) |
| `JUMP_VELOCITY` | `number` | `-350` | Initial jump velocity (negative = up) |
| `WALL_JUMP_VELOCITY_X` | `number` | `200` | Wall jump horizontal velocity |
| `WALL_JUMP_VELOCITY_Y` | `number` | `-300` | Wall jump vertical velocity |
| `WALL_SLIDE_VELOCITY` | `number` | `100` | Wall slide fall speed |
| `COYOTE_TIME` | `number` | `100` | Grace period for jumping after leaving edge (ms) |
| `JUMP_BUFFER_TIME` | `number` | `100` | Input buffer before landing (ms) |

### Tuning Guidelines

| Parameter | Too Low | Optimal | Too High |
|-----------|---------|---------|----------|
| `GRAVITY` | Floaty, hard to control | 800 | Sluggish, heavy feel |
| `PLAYER_SPEED` | Slow, boring | 150 | Hard to control precisely |
| `JUMP_VELOCITY` | Can't reach platforms | -350 | Overshoots everything |
| `COYOTE_TIME` | Frustrating misses | 100ms | Feels like cheating |

---

## Combat Configuration

Controls player attack mechanics.

### Constants

| Constant | Type | Default | Description |
|----------|------|---------|-------------|
| `PLAYER_ATTACK_POWER` | `number` | `25` | Base attack damage |
| `PLAYER_MAX_HEALTH` | `number` | `100` | Maximum health points |
| `INVINCIBILITY_DURATION` | `number` | `1000` | Invincibility after taking damage (ms) |
| `COMBO_TIMEOUT` | `number` | `500` | Time window for combo chain (ms) |
| `PLAYER_ATTACK_RANGE` | `number` | `32` | Attack reach distance (pixels) |
| `PLAYER_ATTACK_WIDTH` | `number` | `24` | Attack hitbox width |
| `PLAYER_ATTACK_HEIGHT` | `number` | `16` | Attack hitbox height |

### Combo System

| Attack | Duration | Damage Multiplier |
|--------|----------|-------------------|
| Attack 1 | 100ms | 1.0x |
| Attack 2 | 120ms | 1.0x |
| Attack 3 | 150ms | 1.5x (finisher) |

---

## Enemy Configuration

Controls enemy stats and behaviors.

### Interface: `EnemyConfig`

```typescript
interface EnemyConfig {
  health: number;
  attackPower: number;
  speed: number;
  aggroRange: number;      // tiles
  attackRange: number;     // tiles
  attackCooldown: number;  // ms
}
```

### Enemy Types

#### Soldier (Melee)

```typescript
SOLDIER: {
  health: 50,
  attackPower: 15,
  speed: 80,
  aggroRange: 5,
  attackRange: 1.5,
  attackCooldown: 1000
}
```

#### Archer (Ranged)

```typescript
ARCHER: {
  health: 30,
  attackPower: 20,
  speed: 60,
  aggroRange: 8,
  attackRange: 10,
  attackCooldown: 2000
}
```

#### Boss (Aggressive)

```typescript
BOSS: {
  health: 200,
  attackPower: 30,
  speed: 100,
  aggroRange: 10,
  attackRange: 2,
  attackCooldown: 800
}
```

### Enemy State Machine

```
IDLE → PATROL → CHASE → ATTACK
  ↑       ↓        ↓       ↓
  └───────┴────────┴───────┘
                ↓
              HURT
                ↓
              DEAD
```

---

## Item Configuration

Controls item effects and drop rates.

### Interface: `ItemConfig`

```typescript
interface ItemConfig {
  restoreAmount?: number;
  attackBonus?: number;
  speedBonus?: number;
  duration?: number;
  maxHealthBonus?: number;
  dropRate: number;
}
```

### Item Types

| Item | Effect | Duration | Drop Rate |
|------|--------|----------|-----------|
| `HEALTH_POTION` | +25 HP | Instant | 30% |
| `POWER_UP` | +10 Attack | 30s | 15% |
| `KEY` | Opens doors | Permanent | 10% |
| `SPEED_BOOST` | +30% Speed | 20s | 10% |
| `EXTRA_LIFE` | +50 Max HP | Permanent | 5% |

### Despawn Timer

Items on the ground despawn after `ITEM_DESPAWN_TIME` (default: 30000ms = 30 seconds).

---

## UI Configuration

Controls HUD and overlay elements.

### Health Bar

| Constant | Default | Description |
|----------|---------|-------------|
| `HEALTH_BAR_WIDTH` | `100` | Width in pixels |
| `HEALTH_BAR_HEIGHT` | `10` | Height in pixels |
| `HEALTH_BAR_OFFSET_X` | `10` | X offset from screen edge |
| `HEALTH_BAR_OFFSET_Y` | `10` | Y offset from screen edge |

### Mini-map

| Constant | Default | Description |
|----------|---------|-------------|
| `MINIMAP_SCALE` | `4` | Pixels per tile on minimap |
| `MINIMAP_OFFSET_X` | `10` | X offset from screen edge |
| `MINIMAP_OFFSET_Y` | `30` | Y offset from screen edge |
| `MINIMAP_ALPHA` | `0.7` | Opacity (0.0 - 1.0) |

### UI Colors

```typescript
UI_COLORS = {
  healthBar: 0xe94560,      // Red
  healthBarBg: 0x16213e,    // Dark blue
  healthBarBorder: 0x0f3460, // Navy
  minimapFloor: 0x4a4a4a,   // Gray
  minimapWall: 0x1a1a1a,    // Dark gray
  minimapPlayer: 0x00ff00,  // Green
  minimapEnemy: 0xff0000,   // Red
  minimapExit: 0xffff00,    // Yellow
  minimapFog: 0x000000      // Black
}
```

---

## Difficulty Settings

Controls game difficulty multipliers.

### Difficulty Levels

#### Easy

```typescript
EASY: {
  enemyDamageMultiplier: 0.8,    // -20% enemy damage
  healthDropMultiplier: 1.5,     // +50% health drops
  enemyCountMultiplier: 0.7      // -30% enemy count
}
```

#### Normal

```typescript
NORMAL: {
  enemyDamageMultiplier: 1.0,    // Standard damage
  healthDropMultiplier: 1.0,     // Standard drops
  enemyCountMultiplier: 1.0      // Standard count
}
```

#### Hard

```typescript
HARD: {
  enemyDamageMultiplier: 1.3,    // +30% enemy damage
  healthDropMultiplier: 0.75,    // -25% health drops
  enemyCountMultiplier: 1.3      // +30% enemy count
}
```

---

## Theme Configuration

Controls visual appearance per dungeon theme.

### Interface: `ThemeConfig`

```typescript
interface ThemeConfig {
  name: string;
  floorColors: number[];
  wallColors: number[];
  accentColors: number[];
  backgroundColor: number;
  ambientLight: number;  // 0-1
}
```

### Theme Definitions

#### Cave

```typescript
CAVE: {
  name: 'Cave',
  floorColors: [0x4a4a4a, 0x3a3a3a, 0x5a5a5a],
  wallColors: [0x2a2a2a, 0x1a1a1a, 0x3a3a3a],
  accentColors: [0x00aa88, 0x008866],     // Teal accents
  backgroundColor: 0x0a0a0a,
  ambientLight: 0.4
}
```

#### Temple

```typescript
TEMPLE: {
  name: 'Temple',
  floorColors: [0x8b7355, 0x9b8365, 0x7b6345],
  wallColors: [0x6b5335, 0x5b4325, 0x7b6345],
  accentColors: [0xdaa520, 0xcd853f],     // Gold accents
  backgroundColor: 0x1a1408,
  ambientLight: 0.5
}
```

#### Fortress

```typescript
FORTRESS: {
  name: 'Fortress',
  floorColors: [0x606060, 0x707070, 0x505050],
  wallColors: [0x404040, 0x303030, 0x505050],
  accentColors: [0x8b0000, 0xa52a2a],     // Red accents
  backgroundColor: 0x0a0a0a,
  ambientLight: 0.3
}
```

---

## Storage Keys

All localStorage keys used by the game:

```typescript
STORAGE_KEYS = {
  SAVE_PREFIX: 'ninja_dungeon_save_',    // + slot number
  SETTINGS: 'ninja_dungeon_settings',
  AI_MODEL: 'ninja_dungeon_ai_model',
  AI_METRICS: 'ninja_dungeon_ai_metrics',
  HIGH_SCORES: 'ninja_dungeon_high_scores'
}
```

---

## Version Information

| Component | Version |
|-----------|---------|
| Game | 1.0.0 |
| Save Format | 1 |

---

*For security-related configuration, see [SECURITY.md](SECURITY.md)*
*For save data format details, see [SAVE_DATA.md](SAVE_DATA.md)*
