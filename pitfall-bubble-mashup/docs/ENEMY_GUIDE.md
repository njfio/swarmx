# Enemy Types and Behaviors Guide

## Overview

The game features 3 enemy types with distinct behaviors, speeds, and patrol patterns. Enemies can be trapped in bubbles (Bubble Bobble mechanic) and defeated for bonus points.

## Enemy Types

### 1. Scorpion

**Sprite**: `scorpion`
**Speed**: 80 pixels/second
**Patrol Range**: ±100 pixels from spawn
**Spawn Locations**: Bottom and middle platforms

#### Behavior
- **Pattern**: Simple left-right patrol
- **Reversal**: Turns around at patrol boundaries
- **Sprite Flip**: Faces movement direction
- **Platform**: Stays on current platform (uses collision)

#### Combat
- **Contact Damage**: Yes (if player not invincible)
- **Stompable**: Yes (jump on head for 50 points)
- **Bubble Trap**: Yes (becomes trapped enemy)
- **Difficulty**: Easy

#### AI Notes
- Predictable movement
- Good target for bubble trapping
- Easiest enemy to avoid

### 2. Crocodile

**Sprite**: `croc`
**Speed**: 50 pixels/second
**Patrol Range**: ±150 pixels from spawn
**Spawn Locations**: Middle platforms

#### Behavior
- **Pattern**: Wider patrol area than scorpion
- **Speed**: Slower but covers more ground
- **Reversal**: Same as scorpion
- **Platform**: Stays on current platform

#### Combat
- **Contact Damage**: Yes
- **Stompable**: Yes
- **Bubble Trap**: Yes
- **Difficulty**: Medium

#### AI Notes
- Wider patrol makes timing harder
- Slower speed easier to predict
- Good for practicing bubble timing

### 3. Ghost

**Sprite**: `ghost`
**Speed**: 120 pixels/second
**Patrol Range**: ±80 pixels from spawn
**Spawn Locations**: Top platforms

#### Behavior
- **Pattern**: Fast, tight patrol
- **Speed**: Fastest enemy type
- **Reversal**: Quick direction changes
- **Platform**: Stays on current platform

#### Combat
- **Contact Damage**: Yes
- **Stompable**: Yes
- **Bubble Trap**: Yes
- **Difficulty**: Hard

#### AI Notes
- Fast movement requires quick reactions
- Tight patrol means frequent direction changes
- Best avoided until skilled with bubbles

## Trapped Enemy State

When hit by a bubble, enemies enter trapped state:

### Visual Changes
- Texture changes to `trapped`
- No longer walks on platform
- Floats upward

### Physics
- Gravity disabled
- Vertical velocity: -50 px/s (upward)
- Horizontal velocity: 0

### Pop Condition
- When enemy.y < 50 (near ceiling)
- Awards ENEMY_DEFEATED points (100)
- Spawns random item

### Item Drops
Equal chance (33% each):
- **Food**: 200 points
- **Treasure**: 500 points
- **Power-up**: 300 points

## Enemy AI Algorithm

### Patrol Behavior (Normal State)

```javascript
// Pseudo-code for enemy patrol
if (enemy.x <= enemy.patrolStart) {
    enemy.direction = 1;  // Move right
    enemy.setFlipX(false);
} else if (enemy.x >= enemy.patrolEnd) {
    enemy.direction = -1; // Move left
    enemy.setFlipX(true);
}

enemy.body.setVelocityX(enemy.speed * enemy.direction);
```

### Trapped Behavior

```javascript
// Pseudo-code for trapped enemy
if (enemy.isTrapped) {
    enemy.body.setVelocityY(-50);  // Float up
    
    if (enemy.y < 50) {  // Near ceiling
        popTrappedEnemy(enemy);  // Defeat and drop item
    }
}
```

## Player Interaction

### Collision Detection

Player-Enemy collision uses overlap detection:
- Checks `player.body.touching` and `enemy.body.touching`
- Determines collision direction for stomp detection

### Stomp Mechanic

```javascript
// Stomp detection logic
if (player.body.touching.down && enemy.body.touching.up) {
    // Player landed on enemy head
    enemy.body.setVelocityX(0);  // Stun enemy
    player.body.setVelocityY(-200);  // Bounce player
    score += 50;  // Stomp bonus
} else {
    // Side/bottom collision - player takes damage
    playerHit();
}
```

### Damage Response

When player takes damage:
1. Lives decrement
2. Invincibility enabled (2 seconds)
3. Flash effect (alpha oscillation)
4. Knockback upward (-200 velocity)

## Enemy Configuration

### Initial Spawn Configuration

```javascript
const enemyConfigs = [
    { type: 'scorpion', x: 300, y: 350, speed: 80, patrolRange: 100 },
    { type: 'scorpion', x: 500, y: 450, speed: 80, patrolRange: 100 },
    { type: 'croc', x: 600, y: 250, speed: 50, patrolRange: 150 },
    { type: 'ghost', x: 400, y: 150, speed: 120, patrolRange: 80 }
];
```

### Property Reference

| Property | Type | Description |
|----------|------|-------------|
| `enemyType` | string | 'scorpion', 'croc', or 'ghost' |
| `speed` | number | Movement speed in px/s |
| `direction` | number | 1 (right) or -1 (left) |
| `isTrapped` | boolean | Whether in bubble |
| `patrolStart` | number | Left boundary X |
| `patrolEnd` | number | Right boundary X |

## Strategic Considerations

### For Manual Players

1. **Scorpions**: Easy targets for practice
   - Predictable movement
   - Good for learning bubble timing

2. **Crocodiles**: Patience required
   - Wider patrol means waiting for right moment
   - Slower but covers more area

3. **Ghosts**: Quick reflexes needed
   - Fast movement requires anticipation
   - Best trapped from distance

### For AI Training

The AI learns to:
1. Identify nearest enemy
2. Calculate threat level (0-3)
3. Decide: avoid, bubble, or stomp
4. Execute action with proper timing

## Difficulty Scaling

Currently, difficulty is static per enemy type. Future enhancements could include:
- Increased speed at higher levels
- Additional enemies per level
- New enemy types
- Smarter patrol patterns (chase player)

## Edge Cases

### Enemy Spawning
- Enemies spawn at fixed positions
- No dynamic spawning (prevents overlap issues)
- All enemies present at level start

### Multiple Enemies
- Each enemy updates independently
- No collision between enemies
- Can be trapped simultaneously

### Player Death
- Enemies continue patrolling
- Trapped enemies continue floating
- No state reset until scene restart

### Scene Restart
- All enemies recreated fresh
- Trapped state resets
- Positions reset to spawn points
