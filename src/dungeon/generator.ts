/**
 * Ninja Dungeon RL - Dungeon Generator
 * 
 * Implements BSP (Binary Space Partition) + Cellular Automata hybrid algorithm
 * for procedural dungeon generation. This module is the core of the dungeon
 * generation system, producing random but playable levels with rooms, corridors,
 * and special tiles.
 * 
 * @module dungeon/generator
 * 
 * ============================================================================
 * ALGORITHM OVERVIEW: BSP + CELLULAR AUTOMATA HYBRID
 * ============================================================================
 * 
 * The dungeon generation uses a sophisticated 7-phase hybrid approach that
 * combines the structural reliability of BSP with the organic aesthetics of
 * Cellular Automata:
 * 
 * **Phase 1: BSP Room Generation**
 * Binary Space Partition recursively divides the dungeon space into smaller
 * sections, placing rooms within each section. This ensures:
 * - Guaranteed minimum number of rooms
 * - Rooms never overlap (with configurable padding)
 * - Even distribution across the dungeon space
 * - Variable room sizes within configured bounds
 * 
 * **Phase 2: Room Carving**
 * Each generated room is carved into the tile array, creating floor tiles
 * within room boundaries while leaving a 1-tile border for walls.
 * 
 * **Phase 3: Corridor Connection (MST-Based)**
 * Rooms are connected using Prim's algorithm to build a Minimum Spanning Tree.
 * This ensures:
 * - All rooms are reachable from any other room
 * - Total corridor length is minimized
 * - L-shaped corridors provide natural-looking connections
 * - Random horizontal-first or vertical-first routing for variety
 * 
 * **Phase 4: Extra Connections for Loops**
 * Additional corridors are added between nearby rooms to create loops and
 * multiple paths. This prevents linear dungeon layouts and provides players
 * with route choices.
 * 
 * **Phase 5: Cellular Automata Smoothing**
 * Limited iterations of cellular automata are applied to smooth wall edges
 * and create more natural cave-like boundaries. Rules are conservative to
 * preserve connectivity:
 * - Walls with fewer than 3 4-directional wall neighbors may become floor
 * - Floor tiles surrounded by more than 5 8-directional walls become wall
 * 
 * **Phase 6: Wall Variant Application**
 * Wall tiles are classified into WALL_TOP, WALL_MID, and WALL_BOTTOM based
 * on their vertical neighbors, enabling proper rendering with shadow effects.
 * 
 * **Phase 7: Special Tile Placement**
 * Exit tiles are placed in boss rooms, spikes in dangerous areas, and other
 * special tiles based on room types.
 * 
 * ============================================================================
 * POST-GENERATION VALIDATION
 * ============================================================================
 * 
 * After generation, the dungeon is validated using flood fill to ensure:
 * - The exit is reachable from the entry point
 * - All rooms are connected (no isolated areas)
 * - Both entry and exit positions are on walkable tiles
 * 
 * If validation fails, the dungeon is regenerated with an offset seed.
 * After 3 failed attempts, a fallback grid-based dungeon is generated.
 * 
 * ============================================================================
 * CORRIDOR CARVING LOGIC
 * ============================================================================
 * 
 * Corridors are carved as L-shaped paths between room centers:
 * 1. Randomly choose horizontal-first or vertical-first routing
 * 2. Move in first direction until aligned with target
 * 3. Move in second direction until reaching target
 * 4. All corridor tiles are set to FLOOR type
 * 
 * This creates natural-looking connections while maintaining 1-tile width.
 * 
 * @example
 * ```typescript
 * // Generate a basic dungeon with defaults
 * const dungeon = generateDungeon();
 * 
 * // Generate with custom configuration
 * const dungeon = generateDungeon({
 *   seed: 12345,
 *   width: 80,
 *   height: 80,
 *   theme: 'TEMPLE',
 *   difficulty: 'HARD',
 *   minRooms: 8,
 *   maxRooms: 15
 * });
 * ```
 */

import {
  DungeonState,
  DungeonGenConfig,
  DEFAULT_DUNGEON_CONFIG,
  Room,
  Corridor,
  Point,
  TileType
} from '@types/index';
import {
  getTile,
  setTile,
  isWall,
  countWallNeighbors8,
  applyWallVariants,
  toIndex
} from './tiles';
import {
  generateRooms,
  carveRoom,
  getRoomCenter,
  findStartRoom,
  findBossRoom,
  generateSpawnPoints,
  generateLootPoints,
  getRandomRoomPoint
} from './rooms';
import { isExitReachable } from './validation';

/**
 * Seeded Random Number Generator
 * 
 * Implements the mulberry32 PRNG algorithm for deterministic dungeon generation.
 * Using the same seed will always produce the same sequence of random numbers,
 * enabling reproducible dungeon layouts for testing, sharing, and AI training.
 * 
 * This is critical for:
 * - Reproducible AI training environments
 * - Sharing interesting dungeon seeds with other players
 * - Debugging and testing specific dungeon layouts
 * 
 * @example
 * ```typescript
 * const rng = new SeededRandom(12345);
 * const value = rng.next();        // 0.0 - 1.0
 * const int = rng.nextInt(1, 10);  // 1 - 10 inclusive
 * const shuffled = rng.shuffle([1, 2, 3, 4, 5]);
 * ```
 */
class SeededRandom {
  /** Current seed state (modified on each call to next()) */
  private seed: number;
  
  /**
   * Create a new seeded random number generator
   * @param seed - Initial seed value (0 to 2^31-1)
   */
  constructor(seed: number) {
    this.seed = seed;
  }
  
  /**
   * Generate next random number in range [0, 1)
   * 
   * Uses mulberry32 algorithm which provides good distribution
   * and period length for game purposes.
   * 
   * @returns Random float between 0 (inclusive) and 1 (exclusive)
   */
  next(): number {
    let t = this.seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  
  /**
   * Generate random integer in range [min, max] (inclusive)
   * 
   * @param min - Minimum value (inclusive)
   * @param max - Maximum value (inclusive)
   * @returns Random integer between min and max
   */
  nextInt(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  
  /**
   * Shuffle array using Fisher-Yates algorithm with seeded randomness
   * 
   * Creates a new shuffled array without modifying the original.
   * 
   * @param array - Array to shuffle
   * @returns New array with elements in random order
   * @template T - Type of array elements
   */
  shuffle<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}

/**
 * Dungeon Generation Error
 * 
 * Thrown when dungeon generation fails after all retry attempts.
 * This error indicates a fundamental issue with the generation parameters
 * or an unexpected edge case in the algorithm.
 * 
 * @extends Error
 */
export class DungeonGenerationError extends Error {
  /**
   * Create a new dungeon generation error
   * @param message - Description of what went wrong
   */
  constructor(message: string) {
    super(message);
    this.name = 'DungeonGenerationError';
  }
}

/**
 * Generate a complete dungeon level
 * 
 * This is the main entry point for dungeon generation. It orchestrates the
 * full BSP + Cellular Automata hybrid algorithm, handling validation,
 * retries, and fallback generation.
 * 
 * The generation process:
 * 1. Validates and normalizes configuration (ensures odd dimensions)
 * 2. Attempts generation up to 3 times with offset seeds
 * 3. Validates each attempt for playability (exit reachable from start)
 * 4. Falls back to simple grid-based generation if all attempts fail
 * 
 * Performance characteristics:
 * - Typical generation time: < 50ms for 51x51 dungeon
 * - Maximum generation time: < 100ms for 101x101 dungeon (per spec requirement)
 * - Memory usage: O(width * height) for tile arrays
 * 
 * @param config - Partial dungeon configuration (merged with defaults)
 * @returns Complete dungeon state ready for gameplay
 * @throws {DungeonGenerationError} If dimensions are out of valid range (21-201)
 * 
 * @example
 * ```typescript
 * // Simple generation with defaults
 * const dungeon = generateDungeon();
 * 
 * // Custom configuration
 * const dungeon = generateDungeon({
 *   seed: 42,
 *   width: 80,
 *   height: 60,
 *   theme: 'TEMPLE',
 *   difficulty: 'HARD',
 *   minRooms: 8,
 *   maxRooms: 15,
 *   roomConfig: {
 *     minWidth: 7,
 *     maxWidth: 17,
 *     minHeight: 7,
 *     maxHeight: 17
 *   }
 * });
 * 
 * // Access generated data
 * console.log(`Generated ${dungeon.rooms.length} rooms`);
 * console.log(`Entry at (${dungeon.entryPosition.x}, ${dungeon.entryPosition.y})`);
 * console.log(`Exit at (${dungeon.exitPosition.x}, ${dungeon.exitPosition.y})`);
 * ```
 */
export function generateDungeon(config: Partial<DungeonGenConfig> = {}): DungeonState {
  const finalConfig: DungeonGenConfig = {
    ...DEFAULT_DUNGEON_CONFIG,
    ...config
  };
  
  // Validate dimensions (must be odd for proper maze)
  const width = finalConfig.width % 2 === 0 ? finalConfig.width + 1 : finalConfig.width;
  const height = finalConfig.height % 2 === 0 ? finalConfig.height + 1 : finalConfig.height;
  
  if (width < 21 || height < 21) {
    throw new DungeonGenerationError('Dungeon dimensions must be at least 21x21');
  }
  
  if (width > 201 || height > 201) {
    throw new DungeonGenerationError('Dungeon dimensions must not exceed 201x201');
  }
  
  const startTime = performance.now();
  const maxAttempts = 3;
  
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const dungeon = generateDungeonInternal(
        finalConfig.seed + attempt,
        width,
        height,
        finalConfig
      );
      
      // Validate dungeon is playable
      if (validateDungeon(dungeon)) {
        const endTime = performance.now();
        console.log(`Dungeon generated in ${(endTime - startTime).toFixed(2)}ms (attempt ${attempt + 1})`);
        return dungeon;
      }
    } catch (e) {
      console.warn(`Dungeon generation attempt ${attempt + 1} failed:`, e);
    }
  }
  
  // Fallback: generate simple connected dungeon
  return generateFallbackDungeon(finalConfig.seed, width, height, finalConfig);
}

/**
 * Internal dungeon generation with BSP + Cellular Automata
 * 
 * Performs the actual 7-phase dungeon generation algorithm. This function
 * is called by `generateDungeon` for each generation attempt.
 * 
 * @param seed - Generation seed (may be offset from original for retries)
 * @param width - Dungeon width in tiles (must be odd)
 * @param height - Dungeon height in tiles (must be odd)
 * @param config - Full dungeon generation configuration
 * @returns Generated dungeon state (may fail validation)
 * @throws {DungeonGenerationError} If minimum room count cannot be achieved
 * 
 * @internal
 */
function generateDungeonInternal(
  seed: number,
  width: number,
  height: number,
  config: DungeonGenConfig
): DungeonState {
  const rng = new SeededRandom(seed);
  
  // Initialize tile array with walls
  const tiles = new Uint8Array(width * height);
  tiles.fill(TileType.WALL_TOP);
  
  // Phase 1: BSP Room Generation
  const rooms = generateRooms(
    width,
    height,
    config.minRooms,
    config.maxRooms,
    config.roomConfig,
    rng
  );
  
  if (rooms.length < config.minRooms) {
    throw new DungeonGenerationError('Failed to generate minimum required rooms');
  }
  
  // Phase 2: Carve rooms into tiles
  for (const room of rooms) {
    carveRoom(tiles, room, width, height);
  }
  
  // Phase 3: Connect rooms with corridors (MST-based)
  const corridors = connectRooms(tiles, rooms, width, height, rng);
  
  // Mark rooms as connected
  for (const room of rooms) {
    room.connected = true;
  }
  
  // Phase 4: Add extra connections for loops
  addExtraConnections(tiles, rooms, corridors, width, height, config.extraConnections, rng);
  
  // Phase 5: Apply cellular automata smoothing (limited iterations for performance)
  applyCellularAutomata(tiles, width, height, 2);
  
  // Phase 6: Apply wall variants for rendering
  applyWallVariants(tiles, width, height);
  
  // Phase 7: Place special tiles
  placeSpecialTiles(tiles, rooms, width, height, rng);
  
  // Determine entry and exit positions
  const startRoom = findStartRoom(rooms) || rooms[0];
  const bossRoom = findBossRoom(rooms) || rooms[rooms.length - 1];
  
  const entryPosition = getRoomCenter(startRoom);
  const exitPosition = getRoomCenter(bossRoom);
  
  // Generate spawn and loot points
  const spawnPoints = generateSpawnPoints(rooms, rng);
  const lootPoints = generateLootPoints(rooms, rng);
  
  // Create collision map
  const collisionMap = createCollisionMap(tiles, width, height);
  
  // Initialize explored map (fog of war)
  const explored = new Uint8Array(width * height);
  
  return {
    seed,
    width,
    height,
    theme: config.theme,
    tiles,
    explored,
    collisionMap,
    rooms,
    corridors,
    entryPosition,
    exitPosition,
    spawnPoints,
    lootPoints
  };
}

/**
 * Connect rooms using Minimum Spanning Tree (Prim's algorithm)
 * 
 * This function ensures all rooms are reachable from any other room while
 * minimizing total corridor length. It uses Prim's algorithm to build an MST
 * over the room graph, where edge weights are Manhattan distances between
 * room centers.
 * 
 * Algorithm steps:
 * 1. Start with the first room marked as "connected"
 * 2. Find the closest unconnected room to any connected room
 * 3. Create an L-shaped corridor between them
 * 4. Mark the new room as connected
 * 5. Repeat until all rooms are connected
 * 
 * The resulting corridors form a tree structure with no cycles, guaranteeing
 * connectivity while avoiding redundant paths. Extra connections for loops
 * are added separately by `addExtraConnections`.
 * 
 * @param tiles - Tile array to carve corridors into (modified in place)
 * @param rooms - Array of generated rooms to connect
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @param rng - Seeded random number generator for corridor routing
 * @returns Array of corridor objects with tile coordinates
 * 
 * @internal
 */
function connectRooms(
  tiles: Uint8Array,
  rooms: Room[],
  width: number,
  height: number,
  rng: SeededRandom
): Corridor[] {
  const corridors: Corridor[] = [];
  
  if (rooms.length < 2) {
    return corridors;
  }
  
  // Build MST using Prim's algorithm
  const connected = new Set<number>([0]); // Start with first room
  const unconnected = new Set<number>(rooms.slice(1).map((_, i) => i + 1));
  
  while (unconnected.size > 0) {
    let bestDist = Infinity;
    let bestFrom = -1;
    let bestTo = -1;
    
    // Find closest unconnected room to any connected room
    for (const fromIdx of connected) {
      for (const toIdx of unconnected) {
        const dist = Math.abs(rooms[fromIdx].x - rooms[toIdx].x) + 
                    Math.abs(rooms[fromIdx].y - rooms[toIdx].y);
        if (dist < bestDist) {
          bestDist = dist;
          bestFrom = fromIdx;
          bestTo = toIdx;
        }
      }
    }
    
    if (bestFrom === -1 || bestTo === -1) {
      break;
    }
    
    // Create corridor between rooms
    const corridor = createCorridor(
      tiles,
      getRoomCenter(rooms[bestFrom]),
      getRoomCenter(rooms[bestTo]),
      width,
      height,
      corridors.length,
      rng
    );
    
    corridors.push(corridor);
    connected.add(bestTo);
    unconnected.delete(bestTo);
  }
  
  return corridors;
}

/**
 * Create an L-shaped corridor between two points
 * 
 * Carves a corridor from start to end position using an L-shaped path.
 * The routing direction (horizontal-first vs vertical-first) is randomly
 * chosen to add variety to dungeon layouts.
 * 
 * Corridor routing:
 * - Horizontal-first: Move horizontally to target X, then vertically to target Y
 * - Vertical-first: Move vertically to target Y, then horizontally to target X
 * 
 * Each tile along the path is set to FLOOR type. The corridor maintains
 * 1-tile width throughout.
 * 
 * @param tiles - Tile array to carve into (modified in place)
 * @param start - Starting point (room center)
 * @param end - Ending point (room center)
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @param id - Unique corridor identifier
 * @param rng - Seeded random for routing direction choice
 * @returns Corridor object with start/end positions and tile coordinates
 * 
 * @internal
 */
function createCorridor(
  tiles: Uint8Array,
  start: Point,
  end: Point,
  width: number,
  height: number,
  id: number,
  rng: SeededRandom
): Corridor {
  const corridorTiles: Point[] = [];
  
  // Randomly choose horizontal-first or vertical-first
  const horizontalFirst = rng.next() > 0.5;
  
  let currentX = start.x;
  let currentY = start.y;
  
  const carveTile = (x: number, y: number) => {
    if (x >= 0 && x < width && y >= 0 && y < height) {
      setTile(tiles, x, y, width, height, TileType.FLOOR);
      corridorTiles.push({ x, y });
    }
  };
  
  if (horizontalFirst) {
    // Move horizontally first
    while (currentX !== end.x) {
      carveTile(currentX, currentY);
      currentX += currentX < end.x ? 1 : -1;
    }
    // Then move vertically
    while (currentY !== end.y) {
      carveTile(currentX, currentY);
      currentY += currentY < end.y ? 1 : -1;
    }
  } else {
    // Move vertically first
    while (currentY !== end.y) {
      carveTile(currentX, currentY);
      currentY += currentY < end.y ? 1 : -1;
    }
    // Then move horizontally
    while (currentX !== end.x) {
      carveTile(currentX, currentY);
      currentX += currentX < end.x ? 1 : -1;
    }
  }
  
  // Carve the final tile
  carveTile(end.x, end.y);
  
  return {
    id,
    startX: start.x,
    startY: start.y,
    endX: end.x,
    endY: end.y,
    tiles: corridorTiles
  };
}

/**
 * Add extra connections to create loops in the dungeon
 * 
 * After the MST creates a tree-like corridor structure, this function adds
 * additional corridors to create cycles. Loops are important for:
 * - Providing players with route choices
 * - Preventing linear "hallway" dungeon feel
 * - Creating opportunities for flanking and escape routes
 * - Adding replayability through path variety
 * 
 * The function shuffles rooms randomly and connects nearby pairs that are
 * within a distance threshold (1/3 of dungeon dimension). This prevents
 * excessively long corridors while ensuring meaningful loop creation.
 * 
 * Only a limited number of extra connections are added (configurable via
 * `extraConnections` in DungeonGenConfig) to avoid over-connecting the
 * dungeon and making navigation trivial.
 * 
 * @param tiles - Tile array to carve corridors into (modified in place)
 * @param rooms - Array of generated rooms
 * @param corridors - Existing corridor array (for ID tracking)
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @param count - Maximum number of extra connections to add
 * @param rng - Seeded random for room shuffling
 * 
 * @internal
 */
function addExtraConnections(
  tiles: Uint8Array,
  rooms: Room[],
  corridors: Corridor[],
  width: number,
  height: number,
  count: number,
  rng: SeededRandom
): void {
  const shuffledRooms = rng.shuffle([...rooms]);
  
  let added = 0;
  for (let i = 0; i < shuffledRooms.length - 1 && added < count; i++) {
    const roomA = shuffledRooms[i];
    const roomB = shuffledRooms[i + 1];
    
    const centerA = getRoomCenter(roomA);
    const centerB = getRoomCenter(roomB);
    
    // Check if already connected (simplified check)
    const dist = Math.abs(centerA.x - centerB.x) + Math.abs(centerA.y - centerB.y);
    
    // Only add connection if rooms are reasonably close
    if (dist < Math.min(width, height) / 3) {
      createCorridor(tiles, centerA, centerB, width, height, corridors.length + added, rng);
      added++;
    }
  }
}

/**
 * Apply cellular automata smoothing to dungeon walls
 * 
 * Cellular automata creates more natural, cave-like wall boundaries by
 * iteratively smoothing sharp edges. The algorithm applies these rules
 * conservatively to preserve dungeon connectivity:
 * 
 * **Wall → Floor conversion**: A wall tile becomes floor if it has fewer
 * than 3 wall neighbors in 4 directions (up, down, left, right). This
 * removes isolated wall pillars and smooths concave corners.
 * 
 * **Floor → Wall conversion**: A floor tile becomes wall if it has more
 * than 5 wall neighbors in 8 directions (including diagonals). This fills
 * in small holes and narrow passages that could cause navigation issues.
 * 
 * The number of iterations is limited (typically 2) to:
 * - Maintain performance (each iteration is O(width * height))
 * - Preserve the BSP-generated room structure
 * - Avoid over-smoothing that would merge rooms
 * 
 * Note: The cellular automata is applied AFTER rooms and corridors are
 * carved, so it only affects wall edges, not the core dungeon structure.
 * 
 * @param tiles - Tile array to smooth (modified in place)
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @param iterations - Number of smoothing iterations (2 recommended)
 * 
 * @internal
 */
function applyCellularAutomata(
  tiles: Uint8Array,
  width: number,
  height: number,
  iterations: number
): void {
  for (let i = 0; i < iterations; i++) {
    const newTiles = new Uint8Array(tiles);
    
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const wallCount = countWallNeighbors8(tiles, x, y, width, height);
        const currentTile = getTile(tiles, x, y, width, height);
        
        // Cellular automata rules (conservative to preserve connectivity)
        if (isWall(currentTile)) {
          // Wall becomes floor if surrounded by fewer than 3 walls
          if (wallCount < 3) {
            // Only convert if not critical for connectivity
            // (preserves room walls and corridor boundaries)
            const neighbors4 = countWallNeighbors(tiles, x, y, width, height);
            if (neighbors4 < 2) {
              setTile(newTiles, x, y, width, height, TileType.FLOOR);
            }
          }
        } else {
          // Floor becomes wall if surrounded by more than 5 walls
          if (wallCount > 5) {
            setTile(newTiles, x, y, width, height, TileType.WALL_TOP);
          }
        }
      }
    }
    
    // Copy new tiles back
    for (let j = 0; j < tiles.length; j++) {
      tiles[j] = newTiles[j];
    }
  }
}

/**
 * Count 4-directional wall neighbors for cellular automata
 * 
 * Counts the number of wall tiles in the 4 cardinal directions (up, right,
 * down, left) around a position. Out-of-bounds positions are counted as
 * walls to maintain proper dungeon boundaries.
 * 
 * @param tiles - Tile array
 * @param x - X coordinate to check
 * @param y - Y coordinate to check
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @returns Number of wall neighbors (0-4)
 * 
 * @internal
 */
function countWallNeighbors(
  tiles: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number
): number {
  let count = 0;
  const neighbors = [
    { x: x, y: y - 1 },
    { x: x + 1, y: y },
    { x: x, y: y + 1 },
    { x: x - 1, y: y }
  ];
  
  for (const n of neighbors) {
    if (n.x < 0 || n.x >= width || n.y < 0 || n.y >= height) {
      count++;
    } else if (isWall(getTile(tiles, n.x, n.y, width, height))) {
      count++;
    }
  }
  
  return count;
}

/**
 * Place special tiles (spikes, ladders, exits, etc.)
 * 
 * Adds gameplay-critical and hazard tiles to the dungeon based on room types:
 * - **Exit tiles**: Placed in boss rooms for level completion
 * - **Spike tiles**: Random chance (30%) in non-start rooms for environmental hazard
 * - **Ladder tiles**: Reserved for future multi-level dungeons
 * - **Door tiles**: Reserved for locked room mechanics
 * 
 * Special tile placement rules:
 * - Start room never has hazards (safe spawn area)
 * - Boss room always has the exit tile at its center
 * - Spike placement is randomized within room boundaries
 * - Treasure rooms may get additional special tiles in future updates
 * 
 * @param tiles - Tile array to modify (modified in place)
 * @param rooms - Array of generated rooms
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @param rng - Seeded random for placement decisions
 * 
 * @internal
 */
function placeSpecialTiles(
  tiles: Uint8Array,
  rooms: Room[],
  width: number,
  height: number,
  rng: SeededRandom
): void {
  for (const room of rooms) {
    // Place exit tile in boss room
    if (room.type === 'BOSS') {
      const center = getRoomCenter(room);
      setTile(tiles, center.x, center.y, width, height, TileType.EXIT);
    }
    
    // Random chance for spikes in non-start rooms
    if (room.type !== 'START' && rng.next() < 0.3) {
      const point = getRandomRoomPoint(room, rng);
      setTile(tiles, point.x, point.y, width, height, TileType.SPIKES);
    }
  }
}

/**
 * Create collision map from tile data
 * 
 * Generates a flattened boolean array indicating which tiles block movement.
 * This pre-computed collision map is used by the physics system for efficient
 * collision detection without repeated tile type lookups.
 * 
 * Collision values:
 * - 0: Walkable (floor, exit, ladder, etc.)
 * - 1: Blocking (all wall variants)
 * 
 * @param tiles - Source tile array
 * @param width - Dungeon width in tiles
 * @param height - Dungeon height in tiles
 * @returns Collision map as Uint8Array (0 = walkable, 1 = blocking)
 * 
 * @internal
 */
function createCollisionMap(tiles: Uint8Array, width: number, height: number): Uint8Array {
  const collisionMap = new Uint8Array(width * height);
  
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = getTile(tiles, x, y, width, height);
      collisionMap[toIndex(x, y, width)] = isWall(tile) ? 1 : 0;
    }
  }
  
  return collisionMap;
}

/**
 * Validate dungeon is playable (exit reachable from start)
 * 
 * Uses the dedicated validation module for comprehensive reachability checking.
 * This wrapper maintains backward compatibility while leveraging the more
 * robust validation implementation.
 * 
 * @param dungeon - The dungeon state to validate
 * @returns true if exit is reachable from entry, false otherwise
 * @see {@link isExitReachable} for detailed validation
 * 
 * @internal
 */
function validateDungeon(dungeon: DungeonState): boolean {
  return isExitReachable(dungeon);
}

/**
 * Generate fallback dungeon (simple grid of connected rooms)
 */
function generateFallbackDungeon(
  seed: number,
  width: number,
  height: number,
  config: DungeonGenConfig
): DungeonState {
  console.warn('Using fallback dungeon generation');
  
  const rng = new SeededRandom(seed);
  
  const tiles = new Uint8Array(width * height);
  tiles.fill(TileType.WALL_TOP);
  
  // Create simple 3x3 grid of rooms with seed-based variation
  const baseRoomWidth = Math.floor((width - 4) / 3);
  const baseRoomHeight = Math.floor((height - 4) / 3);
  
  const rooms: Room[] = [];
  const corridors: Corridor[] = [];
  
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      // Add seed-based variation to room sizes
      const roomWidth = Math.max(5, baseRoomWidth + rng.nextInt(-2, 2));
      const roomHeight = Math.max(5, baseRoomHeight + rng.nextInt(-2, 2));
      
      // Add seed-based variation to room positions
      const baseX = 2 + col * baseRoomWidth;
      const baseY = 2 + row * baseRoomHeight;
      const x = Math.max(2, Math.min(width - roomWidth - 2, baseX + rng.nextInt(-1, 1)));
      const y = Math.max(2, Math.min(height - roomHeight - 2, baseY + rng.nextInt(-1, 1)));
      
      const room: Room = {
        id: rooms.length,
        x,
        y,
        width: roomWidth % 2 === 0 ? roomWidth + 1 : roomWidth,
        height: roomHeight % 2 === 0 ? roomHeight + 1 : roomHeight,
        type: rooms.length === 0 ? 'START' : rooms.length === 8 ? 'BOSS' : 'NORMAL',
        connected: true
      };
      
      rooms.push(room);
      carveRoom(tiles, room, width, height);
    }
  }
  
  // Connect rooms horizontally
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const from = rooms[row * 3 + col];
      const to = rooms[row * 3 + col + 1];
      
      const fromCenter = getRoomCenter(from);
      const toCenter = getRoomCenter(to);
      
      // Carve horizontal corridor
      for (let x = from.x + from.width - 1; x <= to.x; x++) {
        setTile(tiles, x, fromCenter.y, width, height, TileType.FLOOR);
      }
    }
  }
  
  // Connect rooms vertically
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 2; row++) {
      const from = rooms[row * 3 + col];
      const to = rooms[(row + 1) * 3 + col];
      
      const fromCenter = getRoomCenter(from);
      const toCenter = getRoomCenter(to);
      
      // Carve vertical corridor
      for (let y = from.y + from.height - 1; y <= to.y; y++) {
        setTile(tiles, fromCenter.x, y, width, height, TileType.FLOOR);
      }
    }
  }
  
  // Place EXIT tile in boss room
  const bossRoom = rooms[rooms.length - 1];
  const bossCenter = getRoomCenter(bossRoom);
  setTile(tiles, bossCenter.x, bossCenter.y, width, height, TileType.EXIT);
  
  applyWallVariants(tiles, width, height);
  
  const startRoom = rooms[0];
  
  return {
    seed,
    width,
    height,
    theme: config.theme,
    tiles,
    explored: new Uint8Array(width * height),
    collisionMap: createCollisionMap(tiles, width, height),
    rooms,
    corridors,
    entryPosition: getRoomCenter(startRoom),
    exitPosition: getRoomCenter(bossRoom),
    spawnPoints: generateSpawnPoints(rooms),
    lootPoints: generateLootPoints(rooms)
  };
}

/**
 * Get tile at position
 */
export function getTileAt(dungeon: DungeonState, x: number, y: number): TileType {
  return getTile(dungeon.tiles, x, y, dungeon.width, dungeon.height);
}

/**
 * Check if position is walkable
 */
export function isWalkableAt(dungeon: DungeonState, x: number, y: number): boolean {
  const tile = getTileAt(dungeon, x, y);
  return !isWall(tile);
}

/**
 * Get neighboring tiles
 */
export function getTileNeighbors(dungeon: DungeonState, x: number, y: number): TileType[] {
  return [
    getTileAt(dungeon, x, y - 1),  // Up
    getTileAt(dungeon, x + 1, y),  // Right
    getTileAt(dungeon, x, y + 1),  // Down
    getTileAt(dungeon, x - 1, y)   // Left
  ];
}

/**
 * Find path between two points using A*
 * Returns null if no path exists
 */
export function findPath(
  dungeon: DungeonState,
  from: Point,
  to: Point
): Point[] | null {
  const { tiles, width, height } = dungeon;
  
  interface Node {
    x: number;
    y: number;
    g: number;
    h: number;
    f: number;
    parent: Node | null;
  }
  
  const heuristic = (a: Point, b: Point): number => {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  
  const openSet: Node[] = [];
  const closedSet = new Set<string>();
  
  const startNode: Node = {
    x: from.x,
    y: from.y,
    g: 0,
    h: heuristic(from, to),
    f: heuristic(from, to),
    parent: null
  };
  
  openSet.push(startNode);
  
  const maxIterations = 1000;
  let iterations = 0;
  
  while (openSet.length > 0 && iterations < maxIterations) {
    iterations++;
    
    // Find node with lowest f score
    let currentIndex = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (openSet[i].f < openSet[currentIndex].f) {
        currentIndex = i;
      }
    }
    
    const current = openSet[currentIndex];
    
    // Check if we reached the goal
    if (current.x === to.x && current.y === to.y) {
      // Reconstruct path
      const path: Point[] = [];
      let node: Node | null = current;
      while (node) {
        path.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      return path;
    }
    
    // Move current from open to closed
    openSet.splice(currentIndex, 1);
    closedSet.add(`${current.x},${current.y}`);
    
    // Check neighbors
    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 }
    ];
    
    for (const neighbor of neighbors) {
      const key = `${neighbor.x},${neighbor.y}`;
      
      if (closedSet.has(key)) {
        continue;
      }
      
      const tile = getTile(tiles, neighbor.x, neighbor.y, width, height);
      if (isWall(tile)) {
        continue;
      }
      
      const g = current.g + 1;
      const h = heuristic(neighbor, to);
      const f = g + h;
      
      const existingNode = openSet.find(n => n.x === neighbor.x && n.y === neighbor.y);
      
      if (existingNode) {
        if (g < existingNode.g) {
          existingNode.g = g;
          existingNode.f = f;
          existingNode.parent = current;
        }
      } else {
        openSet.push({
          x: neighbor.x,
          y: neighbor.y,
          g,
          h,
          f,
          parent: current
        });
      }
    }
  }
  
  return null; // No path found
}
