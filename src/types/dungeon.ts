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

/** Room generation configuration */
export interface RoomConfig {
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  minDistance: number; // Min distance from other rooms
  maxAttempts: number; // Max placement attempts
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

/** Dungeon generation configuration */
export interface DungeonGenConfig {
  seed: number;
  width: number;
  height: number;
  theme: string;
  difficulty: string;
  algorithm: DungeonAlgorithm;
  roomConfig: RoomConfig;
  corridorConfig: CorridorConfig;
  minRooms: number;
  maxRooms: number;
  extraConnections: number; // Extra corridors for loops
  enemyDensity: number;     // 0-1
  lootDensity: number;      // 0-1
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
