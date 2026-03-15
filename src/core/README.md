# Core Configuration Module

## Overview

The `src/core/config.ts` module is the central configuration file for the Ninja Dungeon RL game. It defines all game constants, settings, and parameters used throughout the application.

## Module Structure

The configuration is organized into the following sections:

### 1. Display & Rendering Constants
- `TILE_SIZE`: Base tile size in pixels (16x16 pixel art)
- `GAME_WIDTH_TILES`, `GAME_HEIGHT_TILES`: Canvas dimensions in tiles
- `GAME_WIDTH`, `GAME_HEIGHT`: Canvas dimensions in pixels
- `CAMERA_FOLLOW_LERP`: Camera smoothing factor
- `CAMERA_DEADZONE_WIDTH`, `CAMERA_DEADZONE_HEIGHT`: Camera deadzone dimensions

### 2. Physics Constants
- `GRAVITY`: Gravity acceleration (800 pixels/second²)
- `MAX_FALL_VELOCITY`: Terminal velocity limit
- `PLAYER_SPEED`: Horizontal movement speed (150 pixels/second)
- `JUMP_VELOCITY`: Initial jump velocity (-350 pixels/second)
- `WALL_JUMP_VELOCITY_X`, `WALL_JUMP_VELOCITY_Y`: Wall jump velocities
- `WALL_SLIDE_VELOCITY`: Reduced fall speed when wall-sliding
- `COYOTE_TIME`: Grace period for jumping after leaving platform (100ms)
- `JUMP_BUFFER_TIME`: Input buffer for jump before landing (100ms)

### 3. Combat Constants
- `PLAYER_ATTACK_POWER`: Base player damage (25)
- `PLAYER_MAX_HEALTH`: Player maximum health (100)
- `INVINCIBILITY_DURATION`: Invincibility frames after damage (1000ms)
- `COMBO_TIMEOUT`: Time window for combo chain (500ms)
- `PLAYER_ATTACK_RANGE`, `PLAYER_ATTACK_WIDTH`, `PLAYER_ATTACK_HEIGHT`: Attack hitbox dimensions

### 4. Enemy Configuration
```typescript
ENEMY_CONFIG = {
  SOLDIER: { health: 50, attackPower: 15, speed: 80, aggroRange: 5, attackRange: 1.5, attackCooldown: 1000 },
  ARCHER: { health: 30, attackPower: 20, speed: 60, aggroRange: 8, attackRange: 10, attackCooldown: 2000 },
  BOSS: { health: 200, attackPower: 30, speed: 100, aggroRange: 10, attackRange: 2, attackCooldown: 800 }
}
```

### 5. Item Configuration
```typescript
ITEM_CONFIG = {
  HEALTH_POTION: { restoreAmount: 25, dropRate: 0.3 },
  POWER_UP: { attackBonus: 10, duration: 30000, dropRate: 0.15 },
  KEY: { dropRate: 0.1 },
  SPEED_BOOST: { speedBonus: 0.3, duration: 20000, dropRate: 0.1 },
  EXTRA_LIFE: { maxHealthBonus: 50, dropRate: 0.05 }
}
```

### 6. Dungeon Generation Constants
- `DUNGEON_MIN_SIZE`, `DUNGEON_MAX_SIZE`: Dungeon dimension limits (odd numbers)
- `ROOM_MIN_SIZE`, `ROOM_MAX_SIZE`: Room size constraints
- `MIN_ROOMS`, `MAX_ROOMS`: Room count constraints
- `DungeonTheme`: Theme enum (CAVE, TEMPLE, FORTRESS)
- `TileType`: Tile type enum (VOID, FLOOR, WALL_TOP, WALL_MID, WALL_BOTTOM, SPIKES, LADDER, EXIT, DOOR_LOCKED, DOOR_OPEN)

### 7. AI Agent Constants
- `OBSERVATION_SIZE`: Neural network input size (64)
- `ACTION_SPACE_SIZE`: Number of possible actions (7)
- `AIAction`: Action enum (NONE, LEFT, RIGHT, JUMP, ATTACK, LEFT_JUMP, RIGHT_JUMP)
- `AI_CONFIG`: DQN hyperparameters (learningRate, gamma, epsilon, etc.)
- `REWARDS`: Reward values for reinforcement learning

### 8. Difficulty Settings
```typescript
DIFFICULTY_CONFIG = {
  EASY: { enemyDamageMultiplier: 0.8, healthDropMultiplier: 1.5, enemyCountMultiplier: 0.7 },
  NORMAL: { enemyDamageMultiplier: 1.0, healthDropMultiplier: 1.0, enemyCountMultiplier: 1.0 },
  HARD: { enemyDamageMultiplier: 1.3, healthDropMultiplier: 0.75, enemyCountMultiplier: 1.3 }
}
```

### 9. Game State Enums
- `PlayerState`: Player states (IDLE, RUN, JUMP, FALL, ATTACK, WALL_JUMP, WALL_SLIDE, DEAD)
- `EnemyState`: Enemy states (IDLE, PATROL, CHASE, ATTACK, HURT, DEAD)
- `Facing`: Direction enum (LEFT = -1, RIGHT = 1)
- `RoomType`: Room types (START, NORMAL, TREASURE, BOSS, SECRET)
- `ItemType`: Item types (HEALTH_POTION, POWER_UP, KEY, SPEED_BOOST, EXTRA_LIFE)
- `EnemyType`: Enemy types (SOLDIER, ARCHER, BOSS)

### 10. UI Constants
- Health bar dimensions and offsets
- Mini-map scale, offset, and alpha
- UI color palette

### 11. Event Names
- `GameEvent` enum for cross-module communication

### 12. Storage Keys
- `STORAGE_KEYS` for localStorage persistence

### 13. Version Information
- `GAME_VERSION`: Current game version
- `SAVE_VERSION`: Save data schema version

## Usage

Import specific constants as needed:

```typescript
import { TILE_SIZE, GRAVITY, PLAYER_SPEED } from '@core/config';
import { Difficulty, DIFFICULTY_CONFIG } from '@core/config';
import { GameEvent } from '@core/config';
```

## Validation

All constants are validated through unit tests:
- Numeric constants are finite
- AI hyperparameters are within valid ranges
- Difficulty multipliers are properly balanced
- All enums have expected values

## Performance Considerations

- Constants are tree-shakeable (only imported values are bundled)
- Enums are compiled to simple string/number values
- No runtime overhead for configuration access

## Maintenance

When modifying configuration:
1. Update the constant value in `src/core/config.ts`
2. Update corresponding tests in `src/__tests__/config.test.ts`
3. Update documentation if adding new sections
4. Ensure backward compatibility with save data if changing game balance values
