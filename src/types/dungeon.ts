/**
 * Ninja Dungeon RL - Dungeon Type Definitions
 * 
 * Types related to dungeon generation, tiles, and room layouts.
 */

import { Point } from './index';

// ============================================
// Tile Types
// ============================================

/** Tile type enumeration */
export enum TileType {
  VOID = 0,
  FLOOR = 1,
  WALL_TOP = 2,
  WALL_MID = 3,
  WALL_BOTTOM = 4,
  SPIKES = 5,
  LADDER = 6,
  EXIT = 7,
  DOOR_LOCKED = 8,
  DOOR_OPEN = 9
}

/** Tile properties */
export interface TileProperties {
  type: TileType;
  walkable: boolean;
  climbable: boolean;
  deadly: boolean;
  blocksVision: boolean;
  spriteIndex: number;
  collisionFlags: number;
}

/** Tile property lookup */
export const TILE_PROPERTIES: Record<TileType, TileProperties> = {
  [TileType.VOID]: {
    type: TileType.VOID,
    walkable: false,
    climbable: false,
    deadly: false,
    blocksVision: true,
    spriteIndex: 0,
    collisionFlags: 0
  },
  [TileType.FLOOR]: {
    type: TileType.FLOOR,
    walkable: true,
    climbable: false,
    deadly: false,
    blocksVision: false,
    spriteIndex: 1,
    collisionFlags: 0
  },
  [TileType.WALL_TOP]: {
    type: TileType.WALL_TOP,
    walkable: false,
    climbable: false,
    deadly: false,
    blocksVision: true,
    spriteIndex: 2,
    collisionFlags: 1
  },
  [TileType.WALL_MID]: {
    type: TileType.WALL_MID,
    walkable: false,
    climbable: false,
    deadly: false,
    blocksVision: true,
    spriteIndex: 3,
    collisionFlags: 1
  },
  [TileType.WALL_BOTTOM]: {
    type: TileType.WALL_BOTTOM,
    walkable: false,
    climbable: false,
    deadly: false,
    blocksVision: true,
    spriteIndex: 4,
    collisionFlags: 1
  },
  [TileType.SPIKES]: {
    type: TileType.SPIKES,
    walkable: true,
    climbable: false,
    deadly: true,
    blocksVision: false,
    spriteIndex: 5,
    collisionFlags: 2
  },
  [TileType.LADDER]: {
    type: TileType.LADDER,
    walkable: true,
    climbable: true,
    deadly: false,
    blocksVision: false,
    spriteIndex: 6,
    collisionFlags: 0
  },
  [TileType.EXIT]: {
    type: TileType.EXIT,
    walkable: true,
    climbable: false,
    deadly: false,
    blocksVision: false,
    spriteIndex: 7,
    collisionFlags: 4
  },
  [TileType.DOOR_LOCKED]: {
    type: TileType.DOOR_LOCKED,
    walkable: false,
    climbable: false,
    deadly: false,
    blocksVision: true,
    spriteIndex: 8,
    collisionFlags: 8
  },
  [TileType.DOOR_OPEN]: {
    type: TileType.DOOR_OPEN,
    walkable: true,
    climbable: false,
    deadly: false,
    blocksVision: false,
    spriteIndex: 9,
    collisionFlags: 0
  }
};

// ============================================
// Room Types
// ============================================

/** Room classification */
export enum RoomType {
  START = 'START',
  NORMAL = 'NORMAL',
  TREASURE = 'TREASURE',
  BOSS = 'BOSS',
  SECRET = 'SECRET'
}

/**
 * Room Generation Configuration
 * 
 * Controls the size, placement, and behavior of individual rooms during
 * dungeon generation. Room dimensions directly impact gameplay feel:
 * larger rooms support more combat, smaller rooms create tense encounters.
 * 
 * ============================================================================
 * DIMENSION GUIDELINES
 * ============================================================================
 * 
 * **Odd vs Even Dimensions:**
 * - Odd dimensions are recommended for centered doorways and corridors
 * - Even dimensions will have asymmetric wall placement
 * - Generator auto-corrects even values by adding 1
 * 
 * **Size Impact on Gameplay:**
 * - 5x5 to 7x7: Intimate encounter rooms, claustrophobic feel
 * - 9x9 to 13x9: Standard rooms, balanced combat and navigation
 * - 15x15+: Arena-style rooms, suitable for boss encounters
 * 
 * **Min Distance (minDistance):**
 * - Padding between rooms in tiles
 * - 0: Rooms can be adjacent (touching walls)
 * - 1-2: Tight corridors, dense dungeon
 * - 3+: Spacious corridors, more navigation space
 * - Too high may prevent minimum room count achievement
 * 
 * **Max Attempts (maxAttempts):**
 * - Per-room placement retry limit
 * - Higher values allow more room packing attempts
 * - Lower values prioritize generation speed
 * - If all attempts fail, relaxed placement is used
 * 
 * @example
 * ```typescript
 * // Compact rooms for fast-paced gameplay
 * const compactConfig: RoomConfig = {
 *   minWidth: 5,
 *   maxWidth: 9,
 *   minHeight: 5,
 *   maxHeight: 9,
 *   minDistance: 2,
 *   maxAttempts: 50
 * };
 * 
 * // Large rooms for boss arenas
 * const arenaConfig: RoomConfig = {
 *   minWidth: 15,
 *   maxWidth: 25,
 *   minHeight: 15,
 *   maxHeight: 25,
 *   minDistance: 5,
 *   maxAttempts: 30
 * };
 * ```
 */
export interface RoomConfig {
  /** 
   * Minimum room width in tiles
   * - Range: 3 to maxWidth
   * - Recommended: 5 (allows 3 interior tiles)
   * - Values below 5 may feel cramped
   * - Default: 5
   */
  minWidth: number;
  
  /** 
   * Maximum room width in tiles
   * - Range: minWidth to ~dungeonWidth/3
   * - Larger values = more spacious rooms
   * - Too large relative to dungeon size reduces room count
   * - Default: 15
   */
  maxWidth: number;
  
  /** 
   * Minimum room height in tiles
   * - Range: 3 to maxHeight
   * - Recommended: 5 (allows 3 interior tiles)
   * - Values below 5 may feel cramped
   * - Default: 5
   */
  minHeight: number;
  
  /** 
   * Maximum room height in tiles
   * - Range: minHeight to ~dungeonHeight/3
   * - Larger values = more spacious rooms
   * - Too large relative to dungeon size reduces room count
   * - Default: 15
   */
  maxHeight: number;
  
  /** 
   * Minimum distance (padding) between rooms in tiles
   * - Range: 0 to 10
   * - 0: Rooms can be immediately adjacent
   * - 3: Standard spacing for corridor routing
   * - Higher values create more spacious but less populated dungeons
   * - Default: 3
   */
  minDistance: number;
  
  /** 
   * Maximum placement attempts per room before giving up
   * - Range: 10 to 500
   * - Higher values = better room placement but slower generation
   * - Lower values = faster generation but may reduce room count
   * - If room cannot be placed, relaxed generation is attempted
   * - Default: 100
   */
  maxAttempts: number;
}

/** Default room configuration */
export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  minWidth: 5,
  maxWidth: 15,
  minHeight: 5,
  maxHeight: 15,
  minDistance: 3,
  maxAttempts: 100
};

/** Room template for specific room types */
export interface RoomTemplate {
  type: RoomType;
  width: number;
  height: number;
  requiredEntities?: string[];
  requiredTiles?: Array<{ x: number; y: number; type: TileType }>;
}

// ============================================
// Corridor Types
// ============================================

/** Corridor generation algorithm type */
export enum CorridorAlgorithm {
  L_SHAPED = 'L_SHAPED',
  STRAIGHT = 'STRAIGHT',
  ZIGZAG = 'ZIGZAG'
}

/** Corridor configuration */
export interface CorridorConfig {
  minWidth: number;
  maxWidth: number;
  algorithm: CorridorAlgorithm;
  curveChance: number; // 0-1, chance of adding curves
}

/** Default corridor configuration */
export const DEFAULT_CORRIDOR_CONFIG: CorridorConfig = {
  minWidth: 1,
  maxWidth: 3,
  algorithm: CorridorAlgorithm.L_SHAPED,
  curveChance: 0.3
};

// ============================================
// Dungeon Generation Types
// ============================================

/** Dungeon generation algorithm type */
export enum DungeonAlgorithm {
  BSP = 'BSP',           // Binary Space Partition
  CELLULAR = 'CELLULAR', // Cellular Automata
  DRUNKARD = 'DRUNKARD', // Drunkard's Walk
  HYBRID = 'HYBRID'      // BSP + Cellular
}

/**
 * Dungeon Generation Configuration
 * 
 * Complete configuration object for dungeon generation. This interface
 * controls all aspects of the BSP + Cellular Automata hybrid algorithm,
 * from high-level dimensions to fine-tuned room and corridor parameters.
 * 
 * ============================================================================
 * CONFIGURATION IMPACT GUIDE
 * ============================================================================
 * 
 * **Dimensions (width, height):**
 * - Must be odd numbers for proper maze generation (auto-corrected if even)
 * - Minimum: 21x21 tiles (enough for 2-3 rooms)
 * - Maximum: 201x201 tiles (performance limit)
 * - Recommended: 51x51 for standard gameplay, 81-101 for exploration focus
 * - Larger dimensions = more rooms, longer corridors, higher memory usage
 * 
 * **Room Count (minRooms, maxRooms):**
 * - Controls how many rooms the BSP algorithm attempts to place
 * - More rooms = more complex dungeon, more exploration options
 * - Fewer rooms = larger individual rooms, simpler navigation
 * - Actual room count varies based on available space and placement attempts
 * - If minRooms cannot be achieved, relaxed placement is attempted
 * 
 * **Room Size (roomConfig):**
 * - Controls individual room dimensions via RoomConfig
 * - Larger rooms = more combat space, fewer corridors needed
 * - Smaller rooms = more intimate, more corridor connections
 * - Room width/height should be odd for centered doorways
 * 
 * **Extra Connections (extraConnections):**
 * - Adds additional corridors beyond the minimum spanning tree
 * - Creates loops and alternate paths in the dungeon
 * - 0 = tree structure (one path between any two rooms)
 * - 2-3 = balanced with some loops
 * - 5+ = highly connected, maze-like feel
 * 
 * **Theme (theme):**
 * - Affects visual rendering only, not generation algorithm
 * - Available themes: 'CAVE', 'TEMPLE', 'FORTRESS'
 * - Each theme has distinct color palettes and ambient lighting
 * 
 * **Difficulty (difficulty):**
 * - Affects enemy density and behavior, not dungeon structure
 * - 'EASY': Fewer enemies, more health drops
 * - 'NORMAL': Balanced gameplay
 * - 'HARD': More enemies, fewer resources
 * 
 * **Algorithm Selection (algorithm):**
 * - 'BSP': Pure binary space partition, rectangular rooms only
 * - 'CELLULAR': Pure cellular automata, organic cave-like shapes
 * - 'DRUNKARD': Drunkard's walk, winding corridors
 * - 'HYBRID': BSP rooms + cellular automata smoothing (recommended)
 * 
 * **Enemy and Loot Density (enemyDensity, lootDensity):**
 * - Values from 0.0 to 1.0
 * - Scales spawn point and loot point generation
 * - Higher enemyDensity = more combat encounters
 * - Higher lootDensity = more resources available
 * 
 * ============================================================================
 * PRESET CONFIGURATIONS
 * ============================================================================
 * 
 * ```typescript
 * // Quick exploration run
 * const quickConfig: DungeonGenConfig = {
 *   ...DEFAULT_DUNGEON_CONFIG,
 *   width: 41,
 *   height: 41,
 *   minRooms: 4,
 *   maxRooms: 6,
 *   extraConnections: 1
 * };
 * 
 * // Large exploration dungeon
 * const explorationConfig: DungeonGenConfig = {
 *   ...DEFAULT_DUNGEON_CONFIG,
 *   width: 101,
 *   height: 101,
 *   minRooms: 15,
 *   maxRooms: 25,
 *   extraConnections: 5,
 *   enemyDensity: 0.3,
 *   lootDensity: 0.6
 * };
 * 
 * // Combat-focused arena
 * const combatConfig: DungeonGenConfig = {
 *   ...DEFAULT_DUNGEON_CONFIG,
 *   width: 61,
 *   height: 61,
 *   minRooms: 3,
 *   maxRooms: 5,
 *   roomConfig: {
 *     minWidth: 15,
 *     maxWidth: 25,
 *     minHeight: 15,
 *     maxHeight: 25,
 *     minDistance: 5,
 *     maxAttempts: 50
 *   },
 *   enemyDensity: 0.9,
 *   lootDensity: 0.3
 * };
 * ```
 * 
 * @example
 * ```typescript
 * // Generate with custom configuration
 * const dungeon = generateDungeon({
 *   seed: 42,
 *   width: 81,
 *   height: 61,
 *   theme: 'TEMPLE',
 *   difficulty: 'HARD',
 *   minRooms: 8,
 *   maxRooms: 15,
 *   extraConnections: 3,
 *   enemyDensity: 0.7,
 *   lootDensity: 0.4,
 *   roomConfig: {
 *     minWidth: 7,
 *     maxWidth: 17,
 *     minHeight: 7,
 *     maxHeight: 17,
 *     minDistance: 3,
 *     maxAttempts: 100
 *   }
 * });
 * ```
 */
export interface DungeonGenConfig {
  /** 
   * Generation seed for reproducible dungeons
   * - Range: 0 to 2^31-1
   * - Same seed always produces identical dungeon layout
   * - Critical for AI training reproducibility
   * - Default: Date.now() (random each time)
   */
  seed: number;
  
  /** 
   * Dungeon width in tiles (should be odd number)
   * - Range: 21 to 201
   * - Auto-corrected to odd if even provided
   * - Larger = more rooms, more memory usage
   * - Default: 51
   */
  width: number;
  
  /** 
   * Dungeon height in tiles (should be odd number)
   * - Range: 21 to 201
   * - Auto-corrected to odd if even provided
   * - Larger = more rooms, more memory usage
   * - Default: 51
   */
  height: number;
  
  /** 
   * Visual theme for tileset rendering
   * - 'CAVE': Dark, organic cave environment
   * - 'TEMPLE': Warm stone temple with golden accents
   * - 'FORTRESS': Cold, industrial fortress aesthetic
   * - Default: 'CAVE'
   */
  theme: string;
  
  /** 
   * Gameplay difficulty affecting enemy behavior and resources
   * - 'EASY': -20% enemy damage, +50% health drops
   * - 'NORMAL': Standard balance
   * - 'HARD': +30% enemy damage, -25% health drops
   * - Default: 'NORMAL'
   */
  difficulty: string;
  
  /** 
   * Generation algorithm to use
   * - 'BSP': Pure binary space partition
   * - 'CELLULAR': Pure cellular automata
   * - 'DRUNKARD': Drunkard's walk
   * - 'HYBRID': BSP + Cellular (recommended)
   * - Default: HYBRID
   */
  algorithm: DungeonAlgorithm;
  
  /** 
   * Room generation parameters
   * Controls individual room sizes and placement behavior
   * @see RoomConfig for detailed parameter descriptions
   */
  roomConfig: RoomConfig;
  
  /** 
   * Corridor generation parameters
   * Controls corridor width, shape, and routing
   * @see CorridorConfig for detailed parameter descriptions
   */
  corridorConfig: CorridorConfig;
  
  /** 
   * Minimum number of rooms to generate
   * - Range: 2 to maxRooms
   * - Generation retries with relaxed constraints if not achievable
   * - Lower values allow simpler dungeons
   * - Default: 5
   */
  minRooms: number;
  
  /** 
   * Maximum number of rooms to generate
   * - Range: minRooms to ~30 (limited by dungeon size)
   * - Actual count may be lower if space is insufficient
   * - Higher values create more complex dungeons
   * - Default: 12
   */
  maxRooms: number;
  
  /** 
   * Number of extra corridor connections beyond MST
   * - 0: Tree structure, no loops
   * - 1-3: Balanced, some alternate paths
   * - 4-6: Well-connected, many route choices
   * - 7+: Dense connections, maze-like
   * - Default: 2
   */
  extraConnections: number;
  
  /** 
   * Enemy spawn density (0.0 to 1.0)
   * - 0.0: No enemies
   * - 0.5: Standard enemy count
   * - 1.0: Maximum enemies
   * - Scales with dungeon size
   * - Default: 0.5
   */
  enemyDensity: number;
  
  /** 
   * Loot spawn density (0.0 to 1.0)
   * - 0.0: No loot
   * - 0.4: Standard loot count
   * - 1.0: Abundant loot
   * - Treasure rooms always get bonus loot
   * - Default: 0.4
   */
  lootDensity: number;
}

/** Default dungeon generation config */
export const DEFAULT_DUNGEON_CONFIG: DungeonGenConfig = {
  seed: Date.now(),
  width: 51,
  height: 51,
  theme: 'CAVE',
  difficulty: 'NORMAL',
  algorithm: DungeonAlgorithm.HYBRID,
  roomConfig: DEFAULT_ROOM_CONFIG,
  corridorConfig: DEFAULT_CORRIDOR_CONFIG,
  minRooms: 5,
  maxRooms: 12,
  extraConnections: 2,
  enemyDensity: 0.5,
  lootDensity: 0.4
};

// ============================================
// Dungeon Theme Types
// ============================================

/** Tileset theme configuration */
export interface ThemeConfig {
  name: string;
  floorColors: number[];
  wallColors: number[];
  accentColors: number[];
  backgroundColor: number;
  ambientLight: number; // 0-1
}

/** Theme definitions */
export const THEME_CONFIGS: Record<string, ThemeConfig> = {
  CAVE: {
    name: 'Cave',
    floorColors: [0x4a4a4a, 0x3a3a3a, 0x5a5a5a],
    wallColors: [0x2a2a2a, 0x1a1a1a, 0x3a3a3a],
    accentColors: [0x00aa88, 0x008866],
    backgroundColor: 0x0a0a0a,
    ambientLight: 0.4
  },
  TEMPLE: {
    name: 'Temple',
    floorColors: [0x8b7355, 0x9b8365, 0x7b6345],
    wallColors: [0x6b5335, 0x5b4325, 0x7b6345],
    accentColors: [0xdaa520, 0xcd853f],
    backgroundColor: 0x1a1408,
    ambientLight: 0.5
  },
  FORTRESS: {
    name: 'Fortress',
    floorColors: [0x606060, 0x707070, 0x505050],
    wallColors: [0x404040, 0x303030, 0x505050],
    accentColors: [0x8b0000, 0xa52a2a],
    backgroundColor: 0x0a0a0a,
    ambientLight: 0.3
  }
};

// ============================================
// Fog of War Types
// ============================================

/** Visibility state for tiles */
export enum VisibilityState {
  HIDDEN = 0,     // Never seen
  SEEN = 1,       // Seen before, but not currently visible
  VISIBLE = 2     // Currently visible
}

/** Fog of war configuration */
export interface FogConfig {
  viewRadius: number;      // Tiles
  fadeSpeed: number;       // Opacity change per frame
  memoryAlpha: number;     // Opacity for seen but not visible tiles
  enabled: boolean;
}

/** Default fog config */
export const DEFAULT_FOG_CONFIG: FogConfig = {
  viewRadius: 8,
  fadeSpeed: 0.1,
  memoryAlpha: 0.4,
  enabled: true
};

// ============================================
// Minimap Types
// ============================================

/** Minimap configuration */
export interface MinimapConfig {
  scale: number;           // Pixels per tile
  offsetX: number;
  offsetY: number;
  alpha: number;
  showEnemies: boolean;
  showItems: boolean;
  showPlayer: boolean;
  fogEnabled: boolean;
}

/** Default minimap config */
export const DEFAULT_MINIMAP_CONFIG: MinimapConfig = {
  scale: 4,
  offsetX: 10,
  offsetY: 30,
  alpha: 0.7,
  showEnemies: true,
  showItems: true,
  showPlayer: true,
  fogEnabled: true
};

// ============================================
// Pathfinding Types
// ============================================

/** A* node for pathfinding */
export interface PathNode {
  x: number;
  y: number;
  g: number;      // Cost from start
  h: number;      // Heuristic to end
  f: number;      // g + h
  parent: PathNode | null;
}

/** Pathfinding result */
export interface PathfindingResult {
  path: Point[];
  cost: number;
  nodesExplored: number;
  success: boolean;
}

/** Pathfinding configuration */
export interface PathfindingConfig {
  allowDiagonal: boolean;
  cutCorners: boolean;
  maxIterations: number;
  weight: number; // Heuristic weight (1 = A*, >1 = greedy)
}
