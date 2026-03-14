# 💾 Save Data Format - Ninja Dungeon RL

Complete documentation of the save data format, localStorage schema, and migration strategy.

## Table of Contents

- [Overview](#overview)
- [Storage Schema](#storage-schema)
- [Save Data Structure](#save-data-structure)
- [Save Slot Management](#save-slot-management)
- [Migration Strategy](#migration-strategy)
- [Corruption Recovery](#corruption-recovery)
- [Security Considerations](#security-considerations)
- [API Reference](#api-reference)

---

## Overview

Ninja Dungeon RL stores all game progress in the browser's localStorage. Save data includes:

- **Game Session**: Complete game state including player, dungeon, enemies, and items
- **Settings**: User preferences for audio, controls, and display
- **AI Model**: Trained neural network weights (optional)
- **Training Metrics**: AI training history (optional)

### Storage Limits

| Browser | Typical Limit | Notes |
|---------|---------------|-------|
| Chrome | 10 MB | Per origin |
| Firefox | 10 MB | Per origin |
| Safari | 5-10 MB | May prompt user |
| Edge | 10 MB | Per origin |

### Data Persistence

- **Persistent**: Across browser sessions
- **Not Persistent**: Across different browsers or devices
- **Clearable**: User can clear via browser settings
- **Private Mode**: May be cleared when session ends

---

## Storage Schema

### Storage Keys

All keys are prefixed to avoid collisions with other applications:

```typescript
const STORAGE_KEYS = {
  SAVE_PREFIX: 'ninja_dungeon_save_',    // + slot number (1-3)
  SETTINGS: 'ninja_dungeon_settings',
  AI_MODEL: 'ninja_dungeon_ai_model',
  AI_METRICS: 'ninja_dungeon_ai_metrics',
  HIGH_SCORES: 'ninja_dungeon_high_scores'
} as const;
```

### Key Examples

| Key | Content |
|-----|---------|
| `ninja_dungeon_save_1` | Save slot 1 game data |
| `ninja_dungeon_save_2` | Save slot 2 game data |
| `ninja_dungeon_save_3` | Save slot 3 game data |
| `ninja_dungeon_settings` | User settings |
| `ninja_dungeon_ai_model` | Trained AI model weights |
| `ninja_dungeon_ai_metrics` | AI training history |
| `ninja_dungeon_high_scores` | High score records |

---

## Save Data Structure

### Root Save Data

```typescript
interface SaveData {
  version: number;          // Schema version (current: 1)
  session: GameSession;     // Complete game state
  settings: GameSettings;   // User preferences
  playTime: number;         // Total play time in seconds
  timestamp: number;        // Unix timestamp of save
}
```

### Game Session

```typescript
interface GameSession {
  id: string;               // UUID v4
  seed: number;             // Procedural generation seed
  currentLevel: number;     // Current level (1-indexed)
  player: PlayerState;      // Player state
  dungeon: DungeonState;    // Current dungeon
  enemies: EnemyState[];    // Active enemies
  items: ItemState[];       // Active items
  difficulty: string;       // 'EASY' | 'NORMAL' | 'HARD'
  theme: string;            // 'CAVE' | 'TEMPLE' | 'FORTRESS'
  timestamp: number;        // Last update timestamp
  paused: boolean;          // Is game paused
  gameOver: boolean;        // Is game over
}
```

### Player State

```typescript
interface PlayerState {
  id: 'player';             // Always 'player'
  x: number;                // World X position (pixels)
  y: number;                // World Y position (pixels)
  tileX: number;            // Tile X coordinate
  tileY: number;            // Tile Y coordinate
  health: number;           // Current health (0-100)
  maxHealth: number;        // Maximum health
  attackPower: number;      // Current attack power
  velocityX: number;        // Horizontal velocity
  velocityY: number;        // Vertical velocity
  facing: number;           // -1 left, 1 right
  state: string;            // Player state enum
  comboCount: number;       // Current combo (0-3)
  comboTimer: number;       // Combo timer (ms)
  invincibleTimer: number;  // Invincibility timer (ms)
  inventory: InventorySlot[]; // Inventory items
  keys: number;             // Keys collected
}
```

### Inventory Slot

```typescript
interface InventorySlot {
  type: string;             // 'HEALTH_POTION' | 'POWER_UP' | etc.
  quantity: number;         // Item count
  maxStack: number;         // Maximum stack size
}
```

### Dungeon State

```typescript
interface DungeonState {
  seed: number;             // Generation seed
  width: number;            // Width in tiles
  height: number;           // Height in tiles
  theme: string;            // Visual theme
  tiles: number[];          // Flattened tile array
  explored: number[];       // Fog of war data
  rooms: Room[];            // Generated rooms
  corridors: Corridor[];    // Generated corridors
  entryPosition: Point;     // Entry tile coordinates
  exitPosition: Point;      // Exit tile coordinates
  spawnPoints: Point[];     // Enemy spawn locations
  lootPoints: Point[];      // Item spawn locations
}
```

### Room

```typescript
interface Room {
  id: number;               // Room identifier
  x: number;                // Left tile coordinate
  y: number;                // Top tile coordinate
  width: number;            // Width in tiles
  height: number;           // Height in tiles
  type: string;             // 'START' | 'NORMAL' | 'TREASURE' | 'BOSS' | 'SECRET'
  connected: boolean;       // Is connected to corridor network
}
```

### Enemy State

```typescript
interface EnemyState {
  id: string;               // UUID
  type: string;             // 'SOLDIER' | 'ARCHER' | 'BOSS'
  x: number;                // World X position
  y: number;                // World Y position
  tileX: number;            // Tile X coordinate
  tileY: number;            // Tile Y coordinate
  health: number;           // Current health
  maxHealth: number;        // Maximum health
  attackPower: number;      // Attack damage
  state: string;            // Enemy state enum
  facing: number;           // -1 left, 1 right
  velocityX: number;        // Horizontal velocity
  velocityY: number;        // Vertical velocity
  patrolPath: Point[];      // Patrol waypoints
  patrolIndex: number;      // Current patrol point
  stateTimer: number;       // State timer (ms)
  lastAttackTime: number;   // Last attack timestamp
  attackCooldown: number;   // Attack cooldown (ms)
  aggroRange: number;       // Detection range (tiles)
  attackRange: number;      // Attack range (tiles)
}
```

### Item State

```typescript
interface ItemState {
  id: string;               // UUID
  type: string;             // Item type enum
  x: number;                // World X position
  y: number;                // World Y position
  active: boolean;          // Is item active
  despawnTimer: number;     // Time until despawn (ms)
}
```

### Point

```typescript
interface Point {
  x: number;
  y: number;
}
```

---

## User Settings

### Game Settings

```typescript
interface GameSettings {
  musicVolume: number;      // 0.0 - 1.0
  sfxVolume: number;        // 0.0 - 1.0
  showFPS: boolean;         // Show FPS counter
  showDebug: boolean;       // Show debug overlay
  difficulty: string;       // Default difficulty
  theme: string;            // Default theme
  aiMode: boolean;          // Default AI mode
  controls: ControlMapping; // Custom control bindings
}
```

### Control Mapping

```typescript
interface ControlMapping {
  keyboard: {
    left: string[];         // ['ArrowLeft', 'KeyA']
    right: string[];
    jump: string[];
    attack: string[];
    special: string[];
    useItem: string[];
    pause: string[];
  };
  gamepad: {
    left: number;           // Button/axis index
    right: number;
    jump: number;
    attack: number;
    special: number;
  };
}
```

### Default Settings

```typescript
export const DEFAULT_SETTINGS: GameSettings = {
  musicVolume: 0.5,
  sfxVolume: 0.7,
  showFPS: false,
  showDebug: false,
  difficulty: 'NORMAL',
  theme: 'CAVE',
  aiMode: false,
  controls: {
    keyboard: {
      left: ['ArrowLeft', 'KeyA'],
      right: ['ArrowRight', 'KeyD'],
      jump: ['ArrowUp', 'KeyW', 'Space'],
      attack: ['KeyJ', 'KeyZ'],
      special: ['KeyK', 'KeyX'],
      useItem: ['KeyI', 'KeyC'],
      pause: ['Escape', 'KeyP']
    },
    gamepad: {
      left: 14,
      right: 15,
      jump: 0,
      attack: 2,
      special: 3
    }
  }
};
```

---

## AI Model Data

### Serialized Model

```typescript
interface SerializedModel {
  version: number;              // Model format version
  architecture: NetworkArchitecture;
  weights: number[][];          // Serialized weight arrays
  hyperparameters: DQNHyperparameters;
  trainingMetrics: TrainingMetrics;
  metadata: {
    createdAt: number;          // Unix timestamp
    trainedAt: number;          // Last training timestamp
    episodeCount: number;       // Total training episodes
    totalSteps: number;         // Total training steps
  };
}
```

### Training Metrics History

```typescript
interface TrainingMetricRecord {
  episode: number;
  totalReward: number;
  stepsSurvived: number;
  enemiesDefeated: number;
  levelCompleted: boolean;
  timestamp: number;
}
```

### Storage Size Estimates

| Component | Typical Size | Notes |
|-----------|--------------|-------|
| Single save slot | 50-200 KB | Depends on dungeon size |
| AI model | 100-500 KB | Depends on network architecture |
| Training history (1000 episodes) | 50-100 KB | |
| Settings | 1-5 KB | |
| **Total maximum** | **~1 MB** | Well within browser limits |

---

## Save Slot Management

### Available Slots

The game supports **3 save slots** for game progress:

| Slot | Key | Description |
|------|-----|-------------|
| 1 | `ninja_dungeon_save_1` | Primary save slot |
| 2 | `ninja_dungeon_save_2` | Secondary save slot |
| 3 | `ninja_dungeon_save_3` | Tertiary save slot |

### Save Slot Metadata

```typescript
interface SaveSlotInfo {
  slot: number;             // Slot number (1-3)
  timestamp: number;        // Last save timestamp
  level: number;            // Current level
  playerHealth: number;     // Player health at save
  playTime: number;         // Total play time (seconds)
  exists: boolean;          // Does save exist
}
```

### Quick Save/Load

- **Quick Save**: `F5` - Saves to slot 1
- **Quick Load**: `F9` - Loads from slot 1
- **Save Menu**: `Escape` → Save - Choose slot
- **Load Menu**: Main Menu → Load Game

---

## Migration Strategy

### Version-Based Migration

Save data includes a `version` field for safe schema evolution:

```typescript
const CURRENT_SAVE_VERSION = 1;

function migrateSaveData(data: SaveData): SaveData {
  let migrated = { ...data };
  
  while (migrated.version < CURRENT_SAVE_VERSION) {
    migrated = applyMigration(migrated, migrated.version);
    migrated.version++;
  }
  
  return migrated;
}
```

### Migration Functions

```typescript
const MIGRATIONS: Record<number, (data: SaveData) => SaveData> = {
  // Version 0 → 1: Add theme field
  0: (data) => ({
    ...data,
    session: {
      ...data.session,
      theme: data.session.theme || 'CAVE'
    }
  })
  // Future migrations go here
};

function applyMigration(data: SaveData, fromVersion: number): SaveData {
  const migration = MIGRATIONS[fromVersion];
  if (!migration) {
    throw new Error(`No migration defined for version ${fromVersion}`);
  }
  return migration(data);
}
```

### Forward Compatibility

Unknown fields are preserved during save/load:

```typescript
// JSON.parse with reviver preserves unknown fields
const data = JSON.parse(json, (key, value) => {
  // Only validate known fields
  if (KNOWN_FIELDS.has(key)) {
    return validateField(key, value);
  }
  // Preserve unknown fields as-is
  return value;
});
```

### Breaking Changes

When a breaking change is required:

1. Increment `SAVE_VERSION` constant
2. Add migration function for old version
3. Show warning if loading very old save
4. Offer to reset or attempt migration

---

## Corruption Recovery

### Detection

Save data is validated on load:

```typescript
function isValidSaveData(data: unknown): data is SaveData {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  
  const obj = data as Record<string, unknown>;
  
  // Check required fields
  return (
    typeof obj.version === 'number' &&
    typeof obj.session === 'object' &&
    obj.session !== null &&
    typeof obj.timestamp === 'number' &&
    isValidSession(obj.session)
  );
}

function isValidSession(session: unknown): boolean {
  // Validate session structure
  // ... detailed validation
}
```

### Recovery Process

```typescript
function loadGame(slot: number): GameSession | null {
  const key = `${STORAGE_KEYS.SAVE_PREFIX}${slot}`;
  
  try {
    const json = localStorage.getItem(key);
    if (!json) {
      return null;
    }
    
    // Parse with validation
    const saveData = deserializeSaveData(json);
    if (!saveData) {
      console.warn(`Save slot ${slot} is corrupted, clearing...`);
      localStorage.removeItem(key);
      return null;
    }
    
    // Check version compatibility
    if (saveData.version > CURRENT_SAVE_VERSION) {
      console.warn(`Save slot ${slot} is from a newer version`);
      return null;
    }
    
    // Migrate if needed
    if (saveData.version < CURRENT_SAVE_VERSION) {
      return migrateSaveData(saveData).session;
    }
    
    return saveData.session;
  } catch (error) {
    console.error(`Failed to load save slot ${slot}:`, error);
    localStorage.removeItem(key);
    return null;
  }
}
```

### Backup Slot

The game maintains a backup of the most recent successful save:

```typescript
async function saveGame(session: GameSession, slot: number): Promise<void> {
  const saveData: SaveData = {
    version: CURRENT_SAVE_VERSION,
    session,
    settings: getSettings(),
    playTime: calculatePlayTime(),
    timestamp: Date.now()
  };
  
  const json = JSON.stringify(saveData);
  
  // Save to primary slot
  localStorage.setItem(`${STORAGE_KEYS.SAVE_PREFIX}${slot}`, json);
  
  // Save backup
  localStorage.setItem(`${STORAGE_KEYS.SAVE_PREFIX}backup`, json);
}
```

---

## Security Considerations

### Input Sanitization

All save data is sanitized before storage:

```typescript
function sanitizePlayerState(player: PlayerState): PlayerState {
  return {
    ...player,
    health: sanitizeNumber(player.health, 0, player.maxHealth),
    maxHealth: sanitizeNumber(player.maxHealth, 1, 10000),
    x: sanitizeNumber(player.x, -10000, 10000),
    y: sanitizeNumber(player.y, -10000, 10000),
    inventory: sanitizeArray(player.inventory, sanitizeInventorySlot, 20)
  };
}

function sanitizeNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}
```

### JSON Escaping

String values are escaped to prevent injection:

```typescript
function sanitizeString(value: string): string {
  // JSON.stringify escapes special characters
  return JSON.stringify(value).slice(1, -1);
}
```

### No eval() or Function()

Save data is **never** evaluated as code:

```typescript
// ✅ SAFE - JSON.parse only
const data = JSON.parse(json, reviverFunction);

// ❌ NEVER DO THIS
// eval("(" + json + ")");
// new Function("return " + json)();
```

---

## API Reference

### Save Game

```typescript
/**
 * Save game state to specified slot
 * @param session - Game session to save
 * @param slot - Save slot number (1-3)
 * @throws Error if save fails
 */
async function saveGame(session: GameSession, slot: number): Promise<void>;
```

### Load Game

```typescript
/**
 * Load game state from specified slot
 * @param slot - Save slot number (1-3)
 * @returns Game session or null if slot is empty/corrupted
 */
function loadGame(slot: number): GameSession | null;
```

### Get Save Slots

```typescript
/**
 * Get information about all save slots
 * @returns Array of save slot metadata
 */
function getSaveSlots(): SaveSlotInfo[];
```

### Delete Save

```typescript
/**
 * Delete save data from specified slot
 * @param slot - Save slot number (1-3)
 */
function deleteSave(slot: number): void;
```

### Export Save

```typescript
/**
 * Export save data as JSON string for backup
 * @param slot - Save slot number (1-3)
 * @returns JSON string or null if slot is empty
 */
function exportSave(slot: number): string | null;
```

### Import Save

```typescript
/**
 * Import save data from JSON string
 * @param json - JSON string from exportSave
 * @param slot - Target save slot number (1-3)
 * @returns true if import succeeded
 */
function importSave(json: string, slot: number): boolean;
```

### Settings Management

```typescript
/**
 * Save user settings
 * @param settings - Settings to save
 */
function saveSettings(settings: GameSettings): void;

/**
 * Load user settings
 * @returns Current settings or defaults
 */
function loadSettings(): GameSettings;
```

---

## Example: Complete Save Data

```json
{
  "version": 1,
  "timestamp": 1704067200000,
  "playTime": 3600,
  "session": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "seed": 1234567890,
    "currentLevel": 3,
    "difficulty": "NORMAL",
    "theme": "CAVE",
    "paused": false,
    "gameOver": false,
    "timestamp": 1704067200000,
    "player": {
      "id": "player",
      "x": 450,
      "y": 320,
      "tileX": 28,
      "tileY": 20,
      "health": 75,
      "maxHealth": 100,
      "attackPower": 25,
      "velocityX": 0,
      "velocityY": 0,
      "facing": 1,
      "state": "IDLE",
      "comboCount": 0,
      "comboTimer": 0,
      "invincibleTimer": 0,
      "inventory": [
        {"type": "HEALTH_POTION", "quantity": 2, "maxStack": 5},
        {"type": "KEY", "quantity": 1, "maxStack": 99}
      ],
      "keys": 1
    },
    "dungeon": {
      "seed": 1234567890,
      "width": 51,
      "height": 51,
      "theme": "CAVE",
      "tiles": [1, 1, 2, 2, 2, 1, 1, "..."],
      "explored": [0, 0, 1, 1, 1, 0, 0, "..."],
      "rooms": [
        {
          "id": 0,
          "x": 2,
          "y": 2,
          "width": 9,
          "height": 7,
          "type": "START",
          "connected": true
        }
      ],
      "corridors": [],
      "entryPosition": {"x": 6, "y": 5},
      "exitPosition": {"x": 44, "y": 44},
      "spawnPoints": [{"x": 20, "y": 15}],
      "lootPoints": [{"x": 30, "y": 25}]
    },
    "enemies": [
      {
        "id": "enemy-1",
        "type": "SOLDIER",
        "x": 320,
        "y": 240,
        "tileX": 20,
        "tileY": 15,
        "health": 50,
        "maxHealth": 50,
        "attackPower": 15,
        "state": "PATROL",
        "facing": -1,
        "velocityX": -80,
        "velocityY": 0,
        "patrolPath": [{"x": 20, "y": 15}, {"x": 25, "y": 15}],
        "patrolIndex": 0,
        "stateTimer": 0,
        "lastAttackTime": 0,
        "attackCooldown": 1000,
        "aggroRange": 5,
        "attackRange": 1.5
      }
    ],
    "items": [
      {
        "id": "item-1",
        "type": "HEALTH_POTION",
        "x": 400,
        "y": 300,
        "active": true,
        "despawnTimer": 25000
      }
    ]
  },
  "settings": {
    "musicVolume": 0.5,
    "sfxVolume": 0.7,
    "showFPS": false,
    "showDebug": false,
    "difficulty": "NORMAL",
    "theme": "CAVE",
    "aiMode": false,
    "controls": {
      "keyboard": {
        "left": ["ArrowLeft", "KeyA"],
        "right": ["ArrowRight", "KeyD"],
        "jump": ["ArrowUp", "KeyW", "Space"],
        "attack": ["KeyJ", "KeyZ"],
        "special": ["KeyK", "KeyX"],
        "useItem": ["KeyI", "KeyC"],
        "pause": ["Escape", "KeyP"]
      },
      "gamepad": {
        "left": 14,
        "right": 15,
        "jump": 0,
        "attack": 2,
        "special": 3
      }
    }
  }
}
```

---

*For security details, see [SECURITY.md](SECURITY.md)*
*For configuration options, see [CONFIG.md](CONFIG.md)*
