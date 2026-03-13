# Fog of War System Implementation

## Overview

The Fog of War system has been fully implemented and tested for the Ninja Gaiden Roguelike game. This system manages tile visibility and exploration tracking as the player navigates through procedurally generated dungeons.

## Features Implemented

### 1. Three Visibility States
- **UNEXPLORED (0)**: Never seen by player - completely dark
- **EXPLORED (1)**: Previously seen but not currently visible - dimmed memory
- **VISIBLE (2)**: Currently in player's line of sight - fully visible

### 2. Raycasting Line-of-Sight
- Uses Bresenham's line algorithm for efficient raycasting
- Wall occlusion blocks vision
- Wall tiles themselves are visible when adjacent
- Configurable line-of-sight toggle

### 3. Performance Optimizations
- Raycast result caching (up to 10,000 entries)
- Configurable update intervals
- Dirty region tracking
- Efficient tile queries using Sets

### 4. Visual Features
- Circular view radius with distance calculations
- Configurable fog colors and alpha values
- Smooth transitions support
- Integration with Phaser graphics layer

### 5. Integration Points
- **EventBus Integration**:
  - Listens to `dungeon:generated` for initialization
  - Listens to `player:move` for position updates
  - Emits `fog:update` for visibility changes
- **MinimapSystem Integration**:
  - Provides visibility data for minimap rendering
  - Shares tile exploration state
- **Save System Support**:
  - Save/load fog state between sessions
  - Persistent exploration memory

## Configuration Options

```typescript
interface FogOfWarConfig {
  viewRadius: number;           // Base view radius in tiles (default: 8)
  useLineOfSight: boolean;      // Enable raycasting (default: true)
  unexploredAlpha: number;      // Alpha for unexplored tiles (default: 1.0)
  exploredAlpha: number;        // Alpha for explored tiles (default: 0.5)
  fogColor: number;             // Hex color of fog (default: 0x000000)
  smoothTransitions: boolean;   // Enable smooth transitions (default: true)
  transitionSpeed: number;      // Transition speed (default: 5)
  updateInterval: number;       // Update frequency in ms (default: 0)
  maxRayDistance: number;       // Maximum raycast distance (default: 20)
}
```

## API Summary

### Core Methods
- `initialize(layout: DungeonLayout)`: Initialize with dungeon layout
- `updatePlayerPosition(worldX, worldY)`: Update player and recalculate visibility
- `updateVisibility()`: Force visibility recalculation
- `getTileState(x, y)`: Get visibility state of a tile
- `isTileVisible(x, y)`: Check if tile is currently visible
- `isTileExplored(x, y)`: Check if tile has been explored

### Utility Methods
- `revealTile(x, y, permanent?)`: Manually reveal a tile
- `revealRoom(x, y, width, height)`: Reveal an entire room
- `setViewRadius(radius)`: Change view radius
- `getExplorationPercentage()`: Get percentage of dungeon explored
- `getVisibleTiles()`: Get array of currently visible tiles
- `getExploredTiles()`: Get array of explored tiles

### State Management
- `saveState()`: Save fog state for persistence
- `loadState(state)`: Load fog state from save
- `reset()`: Reset all visibility
- `destroy()`: Cleanup and destroy

## Test Coverage

All 51 tests pass successfully:

- **Initialization**: 4 tests
- **Visibility States**: 4 tests
- **Line-of-Sight Raycasting**: 5 tests
- **Player Position Updates**: 4 tests
- **View Radius**: 5 tests
- **Tile Queries**: 4 tests
- **Manual Revelation**: 4 tests
- **Exploration Tracking**: 4 tests
- **Reset and State Management**: 6 tests
- **Configuration**: 3 tests
- **Cache Management**: 2 tests
- **Cleanup**: 2 tests
- **Edge Cases**: 4 tests

## Performance Characteristics

- Raycast cache hits improve performance on repeated queries
- Update interval can be configured for performance tuning
- Memory usage bounded by cache size limit (10,000 entries)
- Efficient Set-based tile tracking

## Files

- **Implementation**: `src/systems/FogOfWar.ts`
- **Tests**: `tests/FogOfWar.test.ts`
- **Integration**: `src/scenes/GameScene.ts`, `src/systems/MinimapSystem.ts`

## Usage Example

```typescript
// Create fog of war system
const fogOfWar = new FogOfWar(scene, {
  viewRadius: 8,
  useLineOfSight: true,
  fogColor: 0x000000,
}, 32);

// Initialize with dungeon layout
fogOfWar.initialize(dungeonLayout);

// Update on player movement
fogOfWar.updatePlayerPosition(player.x, player.y);

// Check visibility
if (fogOfWar.isTileVisible(tileX, tileY)) {
  // Render tile
}

// Save state
const state = fogOfWar.saveState();
```

## Dependencies

- Phaser 3.x (Graphics, Scene)
- EventBus (Custom event system)
- DungeonGenerator (Layout types)
