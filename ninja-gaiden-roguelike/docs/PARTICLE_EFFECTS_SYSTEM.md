# Particle Effects System - Technical Documentation

## Overview

The Particle Effects System for Ninja Gaiden Roguelike provides a centralized, high-performance particle effects solution for all visual effects including attacks, explosions, magic, and environmental interactions. The system is designed with performance optimization through object pooling and particle budget limits, ensuring smooth gameplay even during intense combat scenarios.

## Core Architecture

### ParticleManager Class
- **Location**: `src/game/graphics/Particles.js`
- **Purpose**: Centralized particle effects manager with object pooling
- **Key Features**:
  - Object pooling for emitters to reduce garbage collection
  - Particle budget system (MAX_PARTICLES = 200) to prevent performance degradation
  - Automatic cleanup and lifecycle management
  - Debouncing system to prevent effect spam
  - Color palette integration for consistent visual style

### Particle Textures
Five procedurally generated particle textures:
1. **SPARK** (`particle_spark`): Pointed star shape for hit effects
2. **SMOKE** (`particle_smoke`): Soft radial gradient for smoke/dust
3. **CIRCLE** (`particle_circle`): Simple filled circle for embers/projectiles
4. **STAR** (`particle_star`): Four-pointed star for sparkles
5. **RING** (`particle_ring`): Hollow circle for shockwave effects

## Particle Effect Categories

### 1. Hit/Impact Effects
- **Hit Spark Effect** (`createHitEffect`):
  - Parameters: `x`, `y`, `options` (intensity, color)
  - Particle count: 5-15 (configurable)
  - Colors: White, yellow, orange sparks
  - Physics: Outward burst with gravity
  - Visual: Flash effect + spark particles
  - Use case: Enemy/player damage feedback

- **Slash Trail Effect** (`createSlashEffect`):
  - Parameters: `x`, `y`, `direction` (1=right, -1=left)
  - Particle count: 12
  - Colors: Cyan blade + white trail
  - Physics: Arc-shaped burst in attack direction
  - Visual: Blade flash + arc particles
  - Use case: Melee attack visual feedback

### 2. Death/Dissolution Effects
- **Death Effect** (`createDeathEffect`):
  - Parameters: `x`, `y`, `palette` (optional)
  - Particle count: 25 (10 smoke + 15 embers)
  - Smoke: Upward drifting gray particles
  - Embers: Outward flying orange/glow particles
  - Physics: Gravity affects embers (down), smoke (up)
  - Visual: Large white flash + dual particle systems
  - Use case: Enemy death, player death

### 3. Movement Effects
- **Double Jump Effect** (`createDoubleJumpEffect`):
  - Parameters: `x`, `y`
  - Particle count: 8
  - Colors: Cyan ring + white particles
  - Physics: Ring expanding outward
  - Visual: Shockwave ring
  - Use case: Double jump activation

- **Landing Dust Effect** (`createLandingEffect`):
  - Parameters: `x`, `y`, `intensity` (0-1 based on fall velocity)
  - Particle count: 3-10 (scaled by intensity)
  - Colors: Light/dark brown dust
  - Physics: Horizontal spread (160-200° angle)
  - Visual: Dust cloud under player
  - Use case: Landing impact feedback

### 4. Energy/Ability Effects
- **Energy Charge Effect** (`createEnergyChargeEffect`):
  - Parameters: `x`, `y`
  - Particle count: Continuous (2 per 50ms)
  - Colors: Cyan glow + light cyan
  - Physics: Particles follow player, spiral inward
  - Visual: Energy gathering around player
  - Use case: Charging special abilities

- **Energy Burst Effect** (`createEnergyBurstEffect`):
  - Parameters: `x`, `y`, `direction` (1=right, -1=left)
  - Particle count: 15
  - Colors: Cyan glow + light cyan
  - Physics: Directional burst in attack direction
  - Visual: Bright flash + directional particles
  - Use case: Special ability release

### 5. Item Effects
- **Item Pickup Effect** (`createItemPickupEffect`):
  - Parameters: `x`, `y`, `itemType` ('health', 'energy', 'powerUp', 'score')
  - Particle count: 10
  - Colors: Based on item type (red/blue/yellow/purple)
  - Physics: Rising particles with anti-gravity
  - Visual: Sparkle burst + flash
  - Use case: Item collection feedback

### 6. Projectile Effects
- **Projectile Trail Effect** (`createProjectileTrail`):
  - Parameters: `projectile`, `color` (optional)
  - Particle count: Continuous (1 per 30ms)
  - Colors: Green projectile + bright green glow
  - Physics: Follows projectile with offset
  - Visual: Trailing particles behind projectile
  - Use case: Ranged enemy attacks, player projectiles

### 7. Portal/Exit Effects
- **Portal Effect** (`createPortalEffect`):
  - Parameters: `x`, `y`
  - Particle count: Continuous (8 per 100ms)
  - Colors: Purple energy + cyan runes
  - Physics: Circular emission zone
  - Visual: Swirling portal particles
  - Use case: Exit portal ambient effect

- **Portal Enter Effect** (`createPortalEnterEffect`):
  - Parameters: `x`, `y`
  - Particle count: 20
  - Colors: Purple energy + pink core
  - Physics: Outward burst
  - Visual: Bright flash + burst particles
  - Use case: Player entering portal

## Color Palette Integration

All particle effects use colors from `ColorPalette.js` ensuring visual consistency:

### Effect Color Categories:
- **Hit Effects**: White, yellow, orange sparks
- **Slash Effects**: Cyan blade, white trail
- **Death Effects**: Gray smoke, orange embers
- **Double Jump**: Cyan ring, white particles
- **Energy Effects**: Cyan glow, light cyan
- **Item Effects**: Item-specific colors (health=red, energy=blue, etc.)
- **Portal Effects**: Purple energy, cyan runes

## Performance Optimizations

### 1. Object Pooling
- Emitters are tracked in `activeEmitters` array
- Automatic cleanup after duration expires
- Memory leak prevention through proper destroy() calls

### 2. Particle Budget System
- Maximum 200 particles on screen simultaneously
- `checkParticleBudget()` prevents exceeding limit
- `removeOldestEmitter()` frees space when needed

### 3. Debouncing System
- `shouldDebounce()` prevents effect spam
- Effect-specific cooldowns (50ms default)
- Position-based debouncing (10px grid)

### 4. Frame Skipping
- Optional frame skipping for non-critical effects
- `frameSkipCounter` and `frameSkipRate` for optimization

## Integration Points

### Game Systems Using ParticleManager:
1. **Player.js**:
   - Double jump ring effect
   - Landing dust effect
   - Damage hit effect
   - Death dissolution effect

2. **CombatSystem.js**:
   - Hit spark effects on attacks
   - Slash trail effects
   - Critical hit effects

3. **Enemy.js/Boss.js**:
   - Death effects
   - Hit reactions
   - Special ability effects

4. **ItemManager.js**:
   - Item pickup sparkles
   - Item spawn effects

5. **RangedEnemy.js**:
   - Projectile trails
   - Projectile impact effects

6. **GameScene.js**:
   - Portal effects
   - Ambient effects

## API Usage Examples

```javascript
// Hit effect on enemy damage
this.scene.particleManager.createHitEffect(enemy.x, enemy.y, { intensity: 8 });

// Slash trail during attack
this.scene.particleManager.createSlashEffect(this.x, this.y, this.facing);

// Death effect when enemy dies
this.scene.particleManager.createDeathEffect(enemy.x, enemy.y);

// Double jump ring
this.scene.particleManager.createDoubleJumpEffect(this.x, this.y);

// Landing dust based on fall velocity
const intensity = Math.min(1, Math.abs(this.body.velocity.y) / 400);
this.scene.particleManager.createLandingEffect(this.x, this.y + 16, intensity);

// Item pickup sparkle
this.scene.particleManager.createItemPickupEffect(item.x, item.y, 'health');

// Projectile trail
this.scene.particleManager.createProjectileTrail(projectile);
```

## Testing Coverage

See `tests/ParticleEffects.test.js` for comprehensive test coverage including:
- Unit tests for particle generation (attack, explosion, magic)
- Performance metrics and memory cleanup tests
- Integration tests for combat system compatibility
- Edge case tests for particle limits and browser compatibility

## Edge Cases Handled

1. **Missing Textures**: Fallback texture generation
2. **Particle Budget Exceeded**: Oldest emitter removal
3. **Rapid Effect Creation**: Debouncing system
4. **Scene Transitions**: Proper cleanup on shutdown
5. **Memory Leaks**: Automatic emitter destruction
6. **Performance Drops**: Particle budget limiting

## Configuration Options

### Adjustable Parameters:
- `MAX_PARTICLES`: Global particle limit (default: 200)
- `PARTICLE_POOL_SIZE`: Emitter pool size (default: 10)
- `EMITTER_POOL_SIZE`: Emitter pool size (default: 20)
- `frameSkipRate`: Frame skipping for optimization (default: 2)

### Effect-Specific Parameters:
- Particle count per effect
- Color variations
- Physics parameters (speed, gravity, lifespan)
- Visual parameters (scale, alpha, blend mode)

## Future Enhancements

1. **Additional Effects**:
   - Wall slide dust
   - Sprint dust trail
   - Water splash effects
   - Charge-up effects for special attacks

2. **Performance Improvements**:
   - GPU-based particle system
   - Spatial partitioning for effect culling
   - Level-of-detail system for distant effects

3. **Visual Enhancements**:
   - Animated particle textures
   - Custom shader effects
   - 3D particle positioning

## Conclusion

The Particle Effects System provides a comprehensive, performant solution for all visual effects in Ninja Gaiden Roguelike. Its modular architecture, performance optimizations, and extensive effect library ensure both visual appeal and smooth gameplay. The system is fully integrated with the game's color palette and provides consistent visual feedback for all player actions, enemy behaviors, and environmental interactions.