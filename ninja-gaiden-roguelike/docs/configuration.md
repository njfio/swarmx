# Game Configuration Documentation

This document describes the configuration system for the Ninja Roguelike game. All game constants and balance values are centralized in the `src/config/` directory.

## Configuration Files

### 1. `constants.ts` - Core Game Constants

Contains enums, types, and static identifiers that define the game's structure.

**Key Categories:**
- `TileType` - Types of dungeon tiles
- `RoomType` - Types of rooms in the dungeon
- `EnemyType` - Enemy classifications
- `EnemyState` - Enemy AI states
- `ItemType`, `ItemRarity` - Item system
- `PlayerState`, `AttackType` - Player states and attacks
- `AIAction`, `AIStateFeature` - AI system
- `SFX`, `MUSIC` - Audio identifiers
- `SCENES` - Scene management
- `EVENTS` - Event bus messages

**Important Note:** These values should rarely change as they are used throughout the codebase.

### 2. `balance.ts` - Tunable Balance Values

Contains all gameplay values that can be tuned for game balance.

**Key Sections:**

#### Player Balance (`PLAYER_BALANCE`)
```typescript
{
  baseHealth: 100,
  healthPerLevel: 10,
  baseStamina: 100,
  staminaRegenRate: 20,
  moveSpeed: 200,
  jumpForce: -400,
  // ... more values
}
```

#### Combat Balance (`COMBAT_BALANCE`)
```typescript
{
  baseMeleeDamage: 25,
  comboWindow: 400,
  maxComboLength: 10,
  comboDamageMultiplier: 0.1,
  // ... more values
}
```

#### Enemy Stats (`ENEMY_STATS`)
```typescript
{
  [EnemyType.GRUNT]: {
    health: 50,
    damage: 10,
    speed: 80,
    xpValue: 25,
    // ... more values
  },
  // ... all enemy types
}
```

#### Dungeon Generation (`DUNGEON_BALANCE`)
```typescript
{
  minRooms: 5,
  maxRooms: 12,
  enemySpawnChance: 0.7,
  itemSpawnChance: 0.4,
  // ... more values
}
```

#### AI Training Balance (`AI_TRAINING_BALANCE`)
```typescript
{
  rewardFloorClear: 100,
  rewardEnemyKill: 10,
  rewardDamageTaken: -50,
  rewardDeath: -100,
  // ... more values
}
```

### 3. `game.config.ts` - Phaser Configuration

Contains Phaser-specific configuration and game-wide settings.

**Key Sections:**
- `RenderConfig` - Display settings
- `PhysicsConfig` - Physics engine settings
- `PlayerConfig` - Player movement/physics
- `CombatConfig` - Combat system
- `DungeonConfig` - Dungeon generation
- `EnemyConfig` - Enemy behaviors
- `AIConfig` - Neural network settings
- `AudioConfig` - Audio mixing

### 4. `accessibility.ts` - Accessibility Features

Contains settings for accessibility and quality of life features.

**Key Features:**
- Colorblind modes (protanopia, deuteranopia, tritanopia)
- High contrast mode
- Game speed adjustment (0.5x to 2x)
- Screen reader support
- Reduced motion options
- Screen shake intensity control

## Utility Functions

The `balance.ts` file exports several utility functions:

### `getScaledEnemyStats(baseStats, floorLevel)`
Scales enemy stats based on floor level.

```typescript
const scaledStats = getScaledEnemyStats(ENEMY_STATS[EnemyType.GRUNT], 5);
// Returns grunt stats scaled for floor 5
```

### `getXpForLevel(level)`
Calculates XP needed for a given level.

```typescript
const xpNeeded = getXpForLevel(10);
// Returns XP needed to reach level 10
```

### `getGoldDrop(floorLevel, isBoss)`
Calculates gold drop amount for a floor.

```typescript
const gold = getGoldDrop(5, true);
// Returns boss gold drop for floor 5
```

### `getRandomRarity()`
Returns a weighted random item rarity.

```typescript
const rarity = getRandomRarity();
// Returns ItemRarity based on drop rates
```

## Balance Tuning Guide

### 1. Player Power Level

**Goal:** Player should feel powerful but not invincible.

**Key Values to Tune:**
- `PLAYER_BALANCE.baseHealth` - Starting health
- `PLAYER_BALANCE.moveSpeed` - Movement speed
- `COMBAT_BALANCE.baseMeleeDamage` - Attack damage
- `COMBAT_BALANCE.comboDamageMultiplier` - Combo scaling

**Testing Tips:**
- A skilled player should be able to clear floor 1 without taking damage
- By floor 5, player should need to use combos and dodges effectively
- By floor 10, mistakes should be punishing

### 2. Enemy Difficulty

**Goal:** Enemies should provide appropriate challenge for floor level.

**Key Values to Tune:**
- `ENEMY_STATS[type].health` - Enemy durability
- `ENEMY_STATS[type].damage` - Enemy threat
- `ENEMY_STATS[type].speed` - Enemy mobility
- `ENEMY_SCALING.*Multiplier` - Scaling per floor

**Testing Tips:**
- Grunts should die in 2-3 hits on floor 1
- Assassins should be threatening but avoidable
- Bosses should require multiple strategies

### 3. AI Training Rewards

**Goal:** AI should learn to play effectively.

**Key Values to Tune:**
- `AI_TRAINING_BALANCE.rewardFloorClear` - Should be highest reward
- `AI_TRAINING_BALANCE.rewardDeath` - Should be highest penalty
- `AI_TRAINING_BALANCE.rewardSurvival` - Small positive to encourage staying alive

**Testing Tips:**
- AI should prioritize survival over risky actions
- AI should learn to avoid traps and hazards
- AI should seek out enemies for XP

### 4. Item Economy

**Goal:** Items should feel valuable and worth seeking out.

**Key Values to Tune:**
- `DROP_RATES` - Rarity distribution
- `ITEM_DEFINITIONS.*.damage` - Weapon power
- `ITEM_DEFINITIONS.*.defense` - Armor effectiveness
- `GOLD_DROPS` - Economy balance

**Testing Tips:**
- Common items should be useful early game
- Legendary items should feel game-changing
- Gold should be scarce enough to make choices meaningful

## Configuration Consistency

When modifying balance values, ensure consistency across related systems:

1. **Health/Damage Ratios:**
   - Player health should survive 3-5 hits from floor 1 enemies
   - Player should kill floor 1 enemies in 2-3 hits

2. **Speed Comparisons:**
   - Player should be faster than most enemies
   - Assassins should be almost as fast as player
   - Tanks should be noticeably slower

3. **Range Relationships:**
   - Melee range < Ranged attack range < Detection range
   - Projectile speed should allow dodging

4. **AI Rewards:**
   - Death penalty should be worse than damage taken
   - Floor clear reward should be better than room clear
   - Survival reward should be very small (per frame)

## Performance Considerations

The `PERFORMANCE_BALANCE` section defines limits for performance:

```typescript
{
  maxEnemies: 50,
  maxProjectiles: 20,
  maxParticles: 200,
  // ... pool sizes should be >= max values
}
```

**Important:** Object pool sizes should always be >= their corresponding max values to prevent runtime allocations.

## Audio Balance

The `AUDIO_BALANCE` section controls audio mixing:

```typescript
{
  masterVolume: 0.7,
  musicVolume: 0.5,
  sfxVolume: 0.8,
  uiVolume: 0.6,
}
```

**Note:** These are defaults that can be overridden by user settings.

## Visual Balance

The `VISUAL_BALANCE` section controls visual effects:

```typescript
{
  screenShakeLight: 2,
  screenShakeMedium: 5,
  screenShakeHeavy: 10,
  particlesOnHit: 5,
  particlesOnDeath: 15,
}
```

These values should be tested for "game feel" - too much screen shake can be disorienting, too little feels flat.

## Testing Balance Changes

1. **Unit Tests:** Run `npm test -- --run tests/configuration.test.ts` to verify all values are valid
2. **Integration Tests:** Run full test suite to ensure no breaking changes
3. **Manual Testing:** Play through the game with new values
4. **AI Training:** Run AI training to verify learning still works

## Adding New Configuration

When adding new configuration values:

1. **Add to appropriate section** in `constants.ts` or `balance.ts`
2. **Add to export** in `index.ts`
3. **Add to tests** in `tests/configuration.test.ts`
4. **Document** in this file
5. **Ensure consistency** with related values

## Version History

- `1.0.0` - Initial configuration with all core systems