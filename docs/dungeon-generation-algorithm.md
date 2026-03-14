# Dungeon Generation Algorithm Documentation

## Overview

This document provides a comprehensive explanation of the BSP (Binary Space Partition) + Cellular Automata hybrid algorithm used for procedural dungeon generation in Ninja Dungeon RL.

## Table of Contents

1. [Algorithm Architecture](#algorithm-architecture)
2. [Phase 1: BSP Room Generation](#phase-1-bsp-room-generation)
3. [Phase 2: Room Carving](#phase-2-room-carving)
4. [Phase 3: Corridor Connection (MST)](#phase-3-corridor-connection-mst)
5. [Phase 4: Extra Connections for Loops](#phase-4-extra-connections-for-loops)
6. [Phase 5: Cellular Automata Smoothing](#phase-5-cellular-automata-smoothing)
7. [Phase 6: Wall Variant Application](#phase-6-wall-variant-application)
8. [Phase 7: Special Tile Placement](#phase-7-special-tile-placement)
9. [Post-Generation Validation](#post-generation-validation)
10. [Configuration Reference](#configuration-reference)
11. [Performance Characteristics](#performance-characteristics)

---

## Algorithm Architecture

The dungeon generation uses a 7-phase hybrid approach that combines the structural reliability of BSP with the organic aesthetics of Cellular Automata:

```
┌─────────────────────────────────────────────────────────────────────┐
│                    DUNGEON GENERATION PIPELINE                       │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐          │
│  │  Phase 1:    │───▶│  Phase 2:    │───▶│  Phase 3:    │          │
│  │  BSP Room    │    │  Room        │    │  Corridor    │          │
│  │  Generation  │    │  Carving     │    │  Connection  │          │
│  └──────────────┘    └──────────────┘    └──────────────┘          │
│         │                   │                   │                    │
│         ▼                   ▼                   ▼                    │
│  Isolated rooms     Floor tiles          MST connects               │
│  in BSP leaves      carved into          all rooms                  │
│                     tile array                                       │
│                                                                      │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐          │
│  │  Phase 4:    │───▶│  Phase 5:    │───▶│  Phase 6:    │          │
│  │  Extra       │    │  Cellular    │    │  Wall        │          │
│  │  Connections │    │  Automata    │    │  Variants    │          │
│  └──────────────┘    └──────────────┘    └──────────────┘          │
│         │                   │                   │                    │
│         ▼                   ▼                   ▼                    │
│  Loop paths for     Smooth wall           WALL_TOP,                 │
│  route variety      edges                 WALL_MID,                 │
│                                           WALL_BOTTOM               │
│                                                                      │
│  ┌──────────────┐    ┌──────────────────────────────────┐          │
│  │  Phase 7:    │───▶│  POST-GENERATION VALIDATION      │          │
│  │  Special     │    │  - Flood fill reachability       │          │
│  │  Tiles       │    │  - Exit reachable check          │          │
│  └──────────────┘    │  - Room connectivity             │          │
│         │            └──────────────────────────────────┘          │
│         ▼                                                          │
│  Exit, spikes,      If validation fails:                           │
│  ladders, doors     Regenerate with offset seed                   │
│                                                                      │
└─────────────────────────────────────────────────────────────────────┘
```

### Why Hybrid?

| Approach | Strengths | Weaknesses |
|----------|-----------|------------|
| Pure BSP | Structured, guaranteed connectivity | Rectangular, mechanical feel |
| Pure Cellular Automata | Organic, natural caves | Unpredictable, may create isolated areas |
| **Hybrid (BSP + CA)** | **Structured rooms + organic walls** | **Slightly more complex** |

The hybrid approach gives us:
- BSP ensures structural integrity and connectivity
- Cellular automata adds visual organic feel to wall boundaries
- Core navigation paths remain predictable and playable

---

## Phase 1: BSP Room Generation

Binary Space Partition (BSP) is a space partitioning technique that recursively divides the dungeon area into smaller sections.

### How BSP Works

```
┌─────────────────────────────────────────┐
│              INITIAL DUNGEON             │
│                                         │
│  Step 1: Random vertical split          │
│                                         │
│  ┌─────────────────┬─────────────────┐  │
│  │                 │                 │  │
│  │     Left        │     Right       │  │
│  │                 │                 │  │
│  └─────────────────┴─────────────────┘  │
│                                         │
│  Step 2: Split each half horizontally   │
│                                         │
│  ┌──────────┬──────┬────────┬────────┐  │
│  │          │      │        │        │  │
│  │   A      │  B   │   C    │   D    │  │
│  │          │      │        │        │  │
│  └──────────┴──────┴────────┴────────┘  │
│                                         │
│  Step 3: Place rooms within leaves      │
│                                         │
│  ┌──────────┬──────┬────────┬────────┐  │
│  │ ┌──────┐ │      │┌─────┐ │        │  │
│  │ │ Room │ │┌────┐││Room │ │┌──────┐│  │
│  │ │  1   │ ││Room│││  3  │ ││ Room ││  │
│  │ └──────┘ ││ 2  ││└─────┘ ││  4   ││  │
│  │          │└────┘│        │└──────┘│  │
│  └──────────┴──────┴────────┴────────┘  │
└─────────────────────────────────────────┘
```

### BSP Algorithm Steps

1. **Start**: Begin with entire dungeon as one "leaf"
2. **Split**: Randomly choose horizontal or vertical split
3. **Divide**: Split the leaf into two child leaves at random position
4. **Recurse**: Repeat until reaching desired number of leaves (room spaces)
5. **Place Rooms**: Within each leaf, place a room respecting padding

### Room Placement Rules

- Rooms are placed randomly within their BSP leaf boundaries
- Minimum padding (configurable, default: 3 tiles) prevents rooms from touching
- If placement fails after `maxAttempts`, relaxed placement is used
- Room types are assigned based on position:
  - First room → START
  - Last room → BOSS
  - Others → NORMAL, TREASURE (15%), SECRET (10%)

---

## Phase 2: Room Carving

Each generated room is carved into the tile array:

```
Room Carving Process:
┌──────────────────────────────────────────────────────────┐
│  Before Carving          After Carving                   │
│  ┌──────────────┐        ┌──────────────┐               │
│  │██████████████│        │██████████████│  ← WALL_TOP   │
│  │██████████████│        │█            █│               │
│  │██████████████│   ──▶  │█   FLOOR    █│  ← FLOOR      │
│  │██████████████│        │█   TILES    █│               │
│  │██████████████│        │█            █│               │
│  │██████████████│        │██████████████│  ← WALL_TOP   │
│  └──────────────┘        └──────────────┘               │
│                                                          │
│  █ = Wall (uncarved)    (space) = Floor (carved)        │
└──────────────────────────────────────────────────────────┘
```

### Carving Logic

```typescript
for (let y = room.y + 1; y < room.y + room.height - 1; y++) {
  for (let x = room.x + 1; x < room.x + room.width - 1; x++) {
    setTile(tiles, x, y, width, height, TileType.FLOOR);
  }
}
```

Key points:
- 1-tile border is left as walls (for structural integrity)
- Interior tiles are set to FLOOR type
- Room corners are preserved as walls

---

## Phase 3: Corridor Connection (MST)

Rooms are connected using Prim's algorithm to build a Minimum Spanning Tree (MST).

### Why MST?

- **Guarantees**: All rooms are reachable from any other room
- **Efficiency**: Minimizes total corridor length
- **Predictability**: Tree structure with no cycles

### Prim's Algorithm

```
Step 1: Start with Room 0 as "connected"

    ┌────┐
    │ R0 │ ● connected
    └────┘
    
    ┌────┐  ┌────┐  ┌────┐
    │ R1 │  │ R2 │  │ R3 │
    └────┘  └────┘  └────┘

Step 2: Find closest unconnected room to any connected room
        Connect with L-shaped corridor

    ┌────┐───┐
    │ R0 │   │ ● connected
    └────┘   │
             │
    ┌────┐   │
    │ R1 │───┘ ● connected (closest to R0)
    └────┘
    
    ┌────┐  ┌────┐
    │ R2 │  │ R3 │
    └────┘  └────┘

Step 3: Repeat until all rooms connected

    ┌────┐───┐
    │ R0 │   │
    └────┘   │
             │
    ┌────┐   │
    │ R1 │───┘───────┐
    └────┘           │
                     │
    ┌────┐───────────┤
    │ R2 │           │
    └────┘           │
                     │
    ┌────┐───────────┘
    │ R3 │
    └────┘
```

### L-Shaped Corridor Routing

Each corridor is carved as an L-shaped path:

```
Horizontal-First:          Vertical-First:
                           
    ┌────┐                     ┌────┐
    │ R1 │                     │ R1 │
    └────┘                     └────┘
        │                         │
        │                         │
        └──────────┐              │
                   │              │
    ┌────┐         │              └──────────┐
    │ R2 │─────────┘                         │
    └────┘                     ┌────┐        │
                               │ R2 │────────┘
                               └────┘
```

The routing direction (horizontal-first vs vertical-first) is randomly chosen to add variety.

---

## Phase 4: Extra Connections for Loops

After MST creates a tree structure, additional corridors add loops.

### Why Loops Matter

- Provide players with route choices
- Create opportunities for flanking and escape routes
- Add replayability through path variety
- Prevent navigation frustration from dead-ends

### Loop Creation Logic

```
Before Extra Connections (Tree):    After Extra Connections (Loops):

    ┌────┐                              ┌────┐───┐
    │ R0 │                              │ R0 │   │
    └────┘                              └────┘   │
        │                                  │      │
        │                                  │      │
    ┌────┘                              ┌────┘   │
    │ R1 │                              │ R1 │───┘
    └────┘                              └────┘
        │                                  │    ╲
        │                                  │     ╲
    ┌────┘                              ┌────┘    │
    │ R2 │                              │ R2 │────┘
    └────┘                              └────┘

No alternate paths!                   Multiple paths available!
```

### Configuration

The `extraConnections` parameter controls how many extra corridors are added:
- 0: Tree structure (no loops)
- 1-3: Balanced (some alternate paths)
- 4-6: Well-connected (many route choices)
- 7+: Dense (maze-like)

---

## Phase 5: Cellular Automata Smoothing

Cellular automata creates more natural, cave-like wall boundaries.

### Cellular Automata Rules

#### Rule 1: Wall Smoothing (4-directional)
```
If current tile is WALL and has fewer than 2 wall neighbors (cardinal):
  Convert to FLOOR

Example:
┌─────────────────┐         ┌─────────────────┐
│ █   █   █   █   │         │     █   █       │
│     █   █       │   ──▶   │     █   █       │
│ █   █   █   █   │         │     █   █       │
└─────────────────┘         └─────────────────┘
  Isolated pillar removed     Smoother wall
```

#### Rule 2: Hole Filling (8-directional)
```
If current tile is FLOOR and has more than 5 wall neighbors (including diagonals):
  Convert to WALL

Example:
┌─────────────────┐         ┌─────────────────┐
│ █   █   █   █   │         │ █   █   █   █   │
│ █       █   █   │   ──▶   │ █   █   █   █   │
│ █   █   █   █   │         │ █   █   █   █   │
└─────────────────┘         └─────────────────┘
  Small hole                  Hole filled
```

### Integration with BSP

The cellular automata is applied AFTER rooms and corridors are carved:

```
Order of Operations:

1. BSP creates rooms         ┌────┐   ┌────┐
                             │    │   │    │
                             └────┘   └────┘

2. Corridors connect them    ┌────┐───┌────┐
                             │    │   │    │
                             └────┘───└────┘

3. CA smooths edges          ┌────┐───┌────┐
                             │    │╲ ╱│    │
                             └────┘───└────┘
                                    ↑
                             Smoother wall edges
```

This ensures:
- Room interiors remain untouched (preserved from Phase 2)
- Corridor paths remain intact (preserved from Phase 3)
- Only wall edges get smoothed

### Iteration Count

| Iterations | Effect | Performance |
|------------|--------|-------------|
| 1 | Minimal smoothing | Fastest |
| 2 | Balanced (recommended) | Fast |
| 3+ | Heavy smoothing, may merge rooms | Slower |

---

## Phase 6: Wall Variant Application

Wall tiles are classified for proper rendering with shadow effects:

```
Wall Variant Classification:

    ┌─────────────────────────────────────────┐
    │                                         │
    │  FLOOR (above)                          │
    │  ═══════════════                        │
    │  WALL_TOP ←── Ceiling junction          │
    │  WALL_MID ←── Middle section            │
    │  WALL_MID                               │
    │  WALL_BOTTOM ←── Floor junction         │
    │  ═══════════════                        │
    │  FLOOR (below)                          │
    │                                         │
    └─────────────────────────────────────────┘

Classification Logic:
┌─────────────────┬─────────────────┬─────────────────┐
│   WALL_TOP      │   WALL_MID      │   WALL_BOTTOM   │
├─────────────────┼─────────────────┼─────────────────┤
│ Floor above     │ Wall above      │ Wall above      │
│ Wall below      │ Wall below      │ Floor below     │
└─────────────────┴─────────────────┴─────────────────┘
```

This enables:
- Proper shadow rendering at wall-floor junctions
- Visual depth perception
- Cohesive dungeon aesthetics

---

## Phase 7: Special Tile Placement

Gameplay-critical tiles are placed based on room types:

### Tile Placement Rules

| Room Type | Special Tiles | Notes |
|-----------|---------------|-------|
| START | None | Safe spawn area |
| NORMAL | Random spikes (30% chance) | Environmental hazards |
| TREASURE | Extra loot points | More resources |
| BOSS | EXIT tile at center | Level completion |
| SECRET | Hidden access | Bonus rewards |

### Special Tile Types

```
┌─────────────────────────────────────────────────────────────┐
│  EXIT (7)      │  SPIKES (5)     │  LADDER (6)             │
├────────────────┼─────────────────┼─────────────────────────┤
│ Level complete │ Deadly hazard   │ Vertical traversal      │
│ Walkable       │ Walkable        │ Walkable + climbable    │
│ Glow effect    │ Damage on touch │ Future: multi-level     │
└────────────────┴─────────────────┴─────────────────────────┘
```

---

## Post-Generation Validation

After generation, the dungeon is validated using flood fill:

### Validation Process

```
1. Start at entry position
   ┌─────────────────────────────────────────┐
   │  S ← Entry                              │
   │                                         │
   │              ┌────┐                     │
   │              │    │                     │
   │              └────┘                     │
   │                                         │
   │                     ┌────┐              │
   │                     │ E  │ ← Exit       │
   │                     └────┘              │
   └─────────────────────────────────────────┘

2. Flood fill from entry
   ┌─────────────────────────────────────────┐
   │  S ████████████████████                 │
   │  ██████████████████████                 │
   │  ████████████┌────┐████                 │
   │  ████████████│ R1 │████                 │
   │  ████████████└────┘████                 │
   │  ██████████████████████                 │
   │  █████████████┌────┐███                 │
   │  █████████████│ R2 │███                 │
   │  █████████████│ E  │███                 │
   │  █████████████└────┘███                 │
   └─────────────────────────────────────────┘
   █ = Reachable tiles

3. Check if exit is in reachable set
   Exit found ✓ → Valid dungeon
   Exit not found ✗ → Invalid, regenerate
```

### Retry Strategy

If validation fails:
1. Regenerate with offset seed (seed + attempt number)
2. Try up to 3 times
3. If all fail, use fallback grid-based generation

---

## Configuration Reference

### DungeonGenConfig

| Parameter | Range | Default | Description |
|-----------|-------|---------|-------------|
| `seed` | 0 to 2^31-1 | Date.now() | Generation seed for reproducibility |
| `width` | 21 to 201 | 51 | Dungeon width in tiles (odd recommended) |
| `height` | 21 to 201 | 51 | Dungeon height in tiles (odd recommended) |
| `theme` | CAVE, TEMPLE, FORTRESS | CAVE | Visual theme (rendering only) |
| `difficulty` | EASY, NORMAL, HARD | NORMAL | Gameplay difficulty |
| `algorithm` | BSP, CELLULAR, DRUNKARD, HYBRID | HYBRID | Generation algorithm |
| `minRooms` | 2 to maxRooms | 5 | Minimum rooms to generate |
| `maxRooms` | minRooms to ~30 | 12 | Maximum rooms to generate |
| `extraConnections` | 0 to 10 | 2 | Extra corridors for loops |
| `enemyDensity` | 0.0 to 1.0 | 0.5 | Enemy spawn rate |
| `lootDensity` | 0.0 to 1.0 | 0.4 | Loot spawn rate |

### RoomConfig

| Parameter | Range | Default | Description |
|-----------|-------|---------|-------------|
| `minWidth` | 3 to maxWidth | 5 | Minimum room width |
| `maxWidth` | minWidth to ~dungeonWidth/3 | 15 | Maximum room width |
| `minHeight` | 3 to maxHeight | 5 | Minimum room height |
| `maxHeight` | minHeight to ~dungeonHeight/3 | 15 | Maximum room height |
| `minDistance` | 0 to 10 | 3 | Padding between rooms |
| `maxAttempts` | 10 to 500 | 100 | Placement retry limit |

---

## Performance Characteristics

### Generation Time by Dungeon Size

| Size | Rooms | Time | Memory |
|------|-------|------|--------|
| 41×41 | 5-8 | ~10ms | ~17KB |
| 51×51 | 5-12 | ~15ms | ~26KB |
| 81×81 | 8-20 | ~35ms | ~66KB |
| 101×101 | 10-25 | ~55ms | ~102KB |

### Performance Breakdown by Phase

| Phase | % of Total Time | Complexity |
|-------|-----------------|------------|
| BSP Room Generation | 5% | O(rooms) |
| Room Carving | 10% | O(rooms × avg_size²) |
| Corridor Connection | 15% | O(rooms²) |
| Extra Connections | 5% | O(rooms) |
| Cellular Automata | 40% | O(width × height × iterations) |
| Wall Variants | 10% | O(width × height) |
| Validation | 15% | O(width × height) |

### Optimization Tips

1. **Reduce CA iterations**: Going from 2 to 1 iteration saves ~20% time
2. **Limit extra connections**: Fewer connections = faster generation
3. **Smaller room sizes**: Reduces carving time
4. **Skip validation**: For non-critical use cases (testing, visualization)

---

## API Usage Examples

### Basic Generation

```typescript
import { generateDungeon } from '@dungeon/generator';

// Generate with defaults
const dungeon = generateDungeon();

// Access results
console.log(`Generated ${dungeon.rooms.length} rooms`);
console.log(`Entry: (${dungeon.entryPosition.x}, ${dungeon.entryPosition.y})`);
console.log(`Exit: (${dungeon.exitPosition.x}, ${dungeon.exitPosition.y})`);
```

### Custom Configuration

```typescript
const dungeon = generateDungeon({
  seed: 12345,           // Reproducible
  width: 81,
  height: 61,
  theme: 'TEMPLE',
  difficulty: 'HARD',
  minRooms: 8,
  maxRooms: 15,
  extraConnections: 3,
  enemyDensity: 0.7,
  lootDensity: 0.4,
  roomConfig: {
    minWidth: 7,
    maxWidth: 17,
    minHeight: 7,
    maxHeight: 17,
    minDistance: 3,
    maxAttempts: 100
  }
});
```

### Querying Tiles

```typescript
import { getTileAt, isWalkableAt, findPath } from '@dungeon/generator';

// Check tile type
const tile = getTileAt(dungeon, playerX, playerY);

// Check walkability
if (isWalkableAt(dungeon, targetX, targetY)) {
  // Move player
}

// Find path for enemy AI
const path = findPath(dungeon, enemyPos, playerPos);
if (path) {
  // Follow path
}
```

### Validation

```typescript
import { validateDungeon, isExitReachable } from '@dungeon/validation';

// Quick check
if (isExitReachable(dungeon)) {
  // Dungeon is playable
}

// Full validation
const result = validateDungeon(dungeon);
if (!result.valid) {
  console.error('Validation errors:', result.errors);
  console.log('Metrics:', result.metrics);
}
```

---

## See Also

- [API Reference](./API.md)
- [TypeScript Types](../src/types/dungeon.ts)
- [Generator Source](../src/dungeon/generator.ts)
- [Test Suite](../tests/dungeon/generator.test.ts)
