# Architecture Documentation

This document describes the internal architecture of the Ninja Gaiden Roguelike game.

## Table of Contents

- [System Overview](#system-overview)
- [Scene Management](#scene-management)
- [Entity System](#entity-system)
- [Dungeon Generation](#dungeon-generation)
- [Combat System](#combat-system)
- [AI Learning System](#ai-learning-system)
- [Data Flow](#data-flow)

## System Overview

The game uses a modular architecture with clear separation of concerns:

```
┌─────────────────────────────────────────────────────────────┐
│                        Phaser Game                          │
├─────────────────────────────────────────────────────────────┤
│  Scene Layer                                                │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐   │
│  │   Boot   │→│  Preload │→│   Menu   │→│   Game   │   │
│  │  Scene   │  │  Scene   │  │  Scene   │  │  Scene   │   │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘   │
├─────────────────────────────────────────────────────────────┤
│  Systems Layer                                              │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐           │
│  │  Dungeon   │  │   Combat   │  │   Audio    │           │
│  │ Generator  │  │   System   │  │  Manager   │           │
│  └────────────┘  └────────────┘  └────────────┘           │
├─────────────────────────────────────────────────────────────┤
│  Entity Layer                                               │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐           │
│  │   Player   │  │  Enemies   │  │   Items    │           │
│  └────────────┘  └────────────┘  └────────────┘           │
├─────────────────────────────────────────────────────────────┤
│  AI Layer                                                   │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐           │
│  │  AI        │  │ Q-Network  │  │ Experience │           │
│  │ Controller │  │            │  │   Replay   │           │
│  └────────────┘  └────────────┘  └────────────┘           │
└─────────────────────────────────────────────────────────────┘
```

## Scene Management

### Scene Flow

```
BootScene → PreloadScene → MenuScene → GameScene
                                        ↓
                                   GameOverScene
                                        ↓
                                    MenuScene
```

### Scene Responsibilities

| Scene | Purpose |
|-------|---------|
| **BootScene** | Generate procedural assets |
| **PreloadScene** | Display loading progress |
| **MenuScene** | Main menu, mode selection |
| **GameScene** | Core gameplay loop |
| **GameOverScene** | End screen, restart option |
| **AIDashboardScene** | AI metrics visualization |

### Data Transfer

Data is passed between scenes using Phaser's registry:

```typescript
// Setting data
this.registry.set('score', 1000);
this.registry.set('useAI', true);

// Getting data in next scene
const score = this.registry.get('score');
```

## Entity System

### Entity Hierarchy

```
Entity (Base)
├── Player
│   ├── Health system
│   ├── Combo tracking
│   └── Input handling
├── Enemy (Base)
│   ├── GruntEnemy (Melee)
│   ├── RangedEnemy (Projectile)
│   ├── FlyingEnemy (Aerial)
│   └── BossEnemy (Multi-phase)
└── Item (Base)
    ├── HealthPickup
    ├── PowerUp
    └── WeaponUpgrade
```

### State Machine

All entities use a state machine for behavior:

```
      ┌──────┐    ┌──────┐    ┌──────┐
      │ Idle │───→│ Walk │───→│ Jump │
      └──────┘    └──────┘    └──────┘
          │           │           │
          ▼           ▼           ▼
      ┌──────┐    ┌──────┐    ┌──────┐
      │Attack│    │ Dash │    │ Wall │
      └──────┘    └──────┘    │ Slide│
                              └──────┘
```

### Update Loop

```typescript
update(delta: number) {
  this.processInput();        // Human or AI input
  this.stateMachine.update(); // State transitions
  this.applyPhysics();        // Velocity, collisions
  this.updateAnimation();     // Visual updates
}
```

## Dungeon Generation

### BSP Algorithm

Binary Space Partition creates unique dungeon layouts:

1. **Initialize** root node with dungeon bounds
2. **Split** nodes recursively until minimum size
3. **Create rooms** within leaf nodes
4. **Connect rooms** with corridors
5. **Validate** connectivity
6. **Populate** with enemies and items

### Room Types

| Type | Contents | Purpose |
|------|----------|---------|
| **Start** | Player spawn | Entry point |
| **Combat** | Enemies | Challenge rooms |
| **Treasure** | Items | Reward rooms |
| **Boss** | Boss enemy | Level climax |
| **Exit** | Stairs/portal | Progression |

### Tilemap Structure

```typescript
interface Tilemap {
  layers: {
    ground: number[][];      // Floor tiles
    walls: number[][];       // Wall tiles
    collision: boolean[][];  // Physics collision
  };
}
```

## Combat System

### Hitbox/Hurtbox

```
Player Entity:
┌─────────────────────────────┐
│         Hurtbox             │  ← Receives damage
│  ┌───────────────────────┐  │
│  │                       │  │
│  │      Player           │  │
│  │                       │  │
│  └───────────────────────┘  │
│           │                 │
│           ▼                 │
│      Attack Hitbox          │  ← Deals damage
└─────────────────────────────┘
```

### Combat Flow

```
Input → Attack State → Startup → Active → Recovery
                           │          │
                           ▼          ▼
                      Create     Check Collisions
                      Hitbox          │
                                      ▼
                                Apply Damage
                                      │
                                      ▼
                                Knockback + Effects
```

### Combo System

- 3-hit combo chain (Light → Light → Heavy)
- Combo window: 500ms between inputs
- Multiplier: 10% bonus per combo hit

## AI Learning System

### Architecture

```
Game State → State Encoder → Q-Network → Q-Values → Action
                              ↑
                    Experience Replay Buffer
                              ↑
                    Reward Calculation
```

### State Representation (22 features)

- **Player**: position (2), health (1), velocity (2), state flags (4)
- **Enemies**: distance (1), direction (2), health (1) per enemy
- **Items**: distance (1), direction (2)
- **Room**: cleared (1), exit distance (1), exit direction (1)
- **Danger**: projectile (1), direction (1)

### Action Space (14 discrete actions)

| Index | Action | Description |
|-------|--------|-------------|
| 0 | IDLE | Stand still |
| 1 | MOVE_LEFT | Run left |
| 2 | MOVE_RIGHT | Run right |
| 3 | JUMP | Jump |
| 4-5 | JUMP_LEFT/RIGHT | Jump with direction |
| 6-8 | ATTACK variants | Sword attack |
| 9-11 | SPECIAL variants | Shuriken throw |
| 12-13 | JUMP_ATTACK/SPECIAL | Aerial attacks |

### Reward Function

```typescript
REWARDS = {
  ENEMY_KILL: 10,
  BOSS_KILL: 50,
  ROOM_CLEAR: 20,
  LEVEL_COMPLETE: 100,
  ITEM_PICKUP: 5,
  DAMAGE_DEALT: 1,
  COMBO_BONUS: 2,
  TAKE_DAMAGE: -5,
  DEATH: -50,
  TIME_PENALTY: -0.01
}
```

### Training Loop

1. **Observe** game state (22 features)
2. **Select action** (ε-greedy: explore random, exploit best Q-value)
3. **Execute** action in game
4. **Calculate reward** based on events
5. **Store experience** in replay buffer
6. **Train network** every 4 frames on batch of 32
7. **Update target network** every 1000 steps

## Data Flow

### Game Loop

```
┌──────────────────────────────────────────────────────────────┐
│                       GAME LOOP (60 FPS)                     │
├──────────────────────────────────────────────────────────────┤
│  1. INPUT                                                    │
│     ├── Human: Keyboard/Gamepad → InputManager              │
│     └── AI: GameState → AIController → Actions              │
│                                                              │
│  2. UPDATE                                                   │
│     ├── Player.update(input)                                │
│     ├── Enemies.update()                                    │
│     └── Items.update()                                      │
│                                                              │
│  3. COLLISION                                                │
│     ├── Player vs Enemies                                   │
│     ├── Attacks vs Enemies                                  │
│     └── Player vs Items                                     │
│                                                              │
│  4. AI TRAINING (if enabled)                                 │
│     ├── Capture state → Calculate reward                    │
│     ├── Store experience                                    │
│     └── Train network                                       │
│                                                              │
│  5. RENDER                                                   │
│     ├── Update camera                                       │
│     ├── Render tilemap, entities, particles                 │
│     └── Render UI                                           │
└──────────────────────────────────────────────────────────────┘
```

## Performance Considerations

### Optimizations

- **Object Pooling**: Reuse projectiles and particles
- **Spatial Partitioning**: Only check nearby collisions
- **Lazy Evaluation**: Generate room tiles on-demand
- **Efficient Collisions**: Use Phaser physics
- **Minimal Allocations**: Reuse arrays in AI training

### Target Metrics

| Metric | Target |
|--------|--------|
| Frame Rate | 60 FPS |
| Load Time | < 5 seconds |
| Memory | < 512MB |
| AI Inference | < 16ms per frame |
