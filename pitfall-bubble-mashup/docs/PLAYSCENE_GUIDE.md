# PlayScene User Guide

## Overview

PlayScene is the main gameplay scene that combines Pitfall-style platforming with Bubble Bobble-style arena combat. It supports both manual player control and AI-driven gameplay.

## Game Controls

### Manual Play Mode
| Key | Action |
|-----|--------|
| ← → | Move left/right |
| Space | Jump (on ground) / Jump off vine |
| Z | Shoot bubble projectile |
| ↑ ↓ | Climb vine up/down (when on vine) |
| P / ESC | Pause game |

### AI Play Mode
When AI mode is enabled (via menu):
- AI controls the player automatically
- Player can still take manual control at any time
- AI statistics displayed in top-right corner

## Game Mechanics

### Movement
- **Running**: Move at 200 pixels/second
- **Jumping**: -400 velocity upward when on ground
- **Vine Climbing**: 100 pixels/second up/down

### Bubble Blowing
- **Cooldown**: 500ms between shots
- **Speed**: 300 pixels/second forward, -100 upward arc
- **Lifetime**: 5 seconds before auto-destroy
- **Effect**: Traps enemies on contact

### Enemies
1. **Scorpion** (Speed: 80)
   - Patrols platforms left-right
   - Standard enemy, easiest to trap

2. **Crocodile** (Speed: 50)
   - Slower but more dangerous
   - Patrols wider area

3. **Ghost** (Speed: 120)
   - Fastest enemy
   - More aggressive patrol pattern

### Trapped Enemies
- Float upward at 50 pixels/second
- Pop at top of screen for bonus points
- Drop items: food, treasure, or power-up

### Items
| Item | Points | Description |
|------|--------|-------------|
| Treasure | 500 | Gold bars |
| Diamond | 1000 | Rare collectible |
| Food | 200 | Common drop from enemies |
| Power-up | 300 | Special bonus |
| Enemy Trapped | 50 | Per trap |
| Enemy Defeated | 100 | Per pop |

## AI Training Mode

### What Happens
1. AI plays the game automatically
2. Each episode lasts 30 seconds or until death
3. AI learns from rewards/penalties
4. Q-Table updates after each action
5. Exploration rate decays over time

### AI Statistics Display
```
AI: 100 eps | Explore: 25.3% | Reward: 145.2
```
- **eps**: Episode count (games played)
- **Explore**: Chance of random action vs best known
- **Reward**: Average reward per episode

### Reward System
| Event | Reward |
|-------|--------|
| Score points | +0.01 per point |
| Defeat enemy | +50 |
| Collect item | +20 |
| Move right | +0.1 |
| Take damage | -100 |
| Die | -200 |
| Per frame | -0.1 (time penalty) |
| Stuck >1s | -1 per frame |
| Use vine | +5 |

## Pause Menu
Press P or ESC to pause:
- Game freezes
- "PAUSED" text appears
- Press P/ESC again to resume

## Level Layout

### Arena (800x600)
- Walls on left/right edges
- Floor at bottom (with spikes)
- Ceiling at top

### Platforms (11 total)
- Bottom row: 3 platforms at y=480
- Second row: 3 platforms at y=380
- Third row: 2 platforms at y=280
- Top row: 3 platforms at y=180

### Vines (3 total)
- (250, 200) - Left side, mid-height
- (550, 150) - Center-right, high
- (700, 300) - Right side, mid-height

### Hazards
- Spikes along bottom (instant damage)

## Lives System
- Start with 3 lives
- Invincibility: 2 seconds after hit (flashing effect)
- Knockback on damage
- Game over at 0 lives

## Tips for Manual Play
1. Use vines to reach high platforms
2. Trap enemies then wait for them to float to top
3. Collect items quickly - they don't last forever
4. Watch for spike hazards at bottom
5. Use bubble cooldown time to position

## Tips for AI Training
1. Let it run 100+ episodes to see improvement
2. Model auto-saves every 10 episodes
3. Exploration decreases over time (more exploitation)
4. Best strategies emerge after 500+ episodes
