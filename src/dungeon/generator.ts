/**
 * Ninja Dungeon RL - Dungeon Generator
 * 
 * Procedural dungeon generation using BSP (Binary Space Partition)
 * combined with cellular automata for organic room shapes.
 */

import { DungeonState, Room, Corridor, TileType, RoomType } from '@types/index';
import { DUNGEON_MIN_SIZE, DUNGEON_MAX_SIZE } from '@core/config';

// ============================================
// Generator Configuration
// ============================================

interface GeneratorConfig {
  seed: number;
  width: number;
  height: number;
  theme: string;
  minRooms: number;
  maxRooms: number;
  minRoomSize: number;
  maxRoomSize: number;
  corridorWidth: number;
  extraConnections: number;
}

const DEFAULT_CONFIG: GeneratorConfig = {
  seed: Date.now(),
  width: 51,
  height: 51,
  theme: 'cave',
  minRooms: 5,
  maxRooms: 12,
  minRoomSize: 5,
  maxRoomSize: 15,
  corridorWidth: 1,
  extraConnections: 2
};

// ============================================
// Seeded Random Number Generator
// ============================================

class SeededRandom {
  private seed: number;
  
  constructor(seed: number) {
    this.seed = seed;
  }
  
  next(): number {
    // Mulberry32 PRNG
    this.seed |= 0;
    this.seed = this.seed + 0x6D2B79F5 | 0;
    let t = Math.imul(this.seed ^ this.seed >>> 15, 1 | this.seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }
  
  boolean(chance: number = 0.5): boolean {
    return this.next() < chance;
  }
  
  shuffle<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}

// ============================================
// Main Generator Function
// ============================================

/**
 * Generate a complete dungeon level
 */
export function generateDungeon(
  seed: number,
  width: number,
  height: number,
  theme: string
): DungeonState {
  // Validate dimensions (must be odd)
  width = width % 2 === 0 ? width + 1 : width;
  height = height % 2 === 0 ? height + 1 : height;
  width = Math.max(DUNGEON_MIN_SIZE, Math.min(DUNGEON_MAX_SIZE, width));
  height = Math.max(DUNGEON_MIN_SIZE, Math.min(DUNGEON_MAX_SIZE, height));
  
  const config: GeneratorConfig = {
    ...DEFAULT_CONFIG,
    seed,
    width,
    height,
    theme
  };
  
  const rng = new SeededRandom(seed);
  
  // Initialize tile array (all walls)
  const tiles = new Uint8Array(width * height);
  tiles.fill(TileType.WALL_MID);
  
  // Generate rooms using BSP
  const rooms = generateRooms(config, rng);
  
  // Carve rooms into tiles
  rooms.forEach(room => {
    carveRoom(tiles, config, room);
  });
  
  // Generate corridors connecting rooms
  const corridors = generateCorridors(rooms, config, rng);
  
  // Carve corridors
  corridors.forEach(corridor => {
    carveCorridor(tiles, config, corridor);
  });
  
  // Add extra connections for loops
  addExtraConnections(tiles, rooms, config, rng);
  
  // Add walls around floors
  addWallTiles(tiles, config);
  
  // Find entry and exit positions
  const entryRoom = rooms.find(r => r.type === RoomType.START) || rooms[0];
  const exitRoom = rooms.find(r => r.type === RoomType.BOSS) || rooms[rooms.length - 1];
  
  const entryPosition = {
    x: entryRoom.x + Math.floor(entryRoom.width / 2),
    y: entryRoom.y + Math.floor(entryRoom.height / 2)
  };
  
  const exitPosition = {
    x: exitRoom.x + Math.floor(exitRoom.width / 2),
    y: exitRoom.y + Math.floor(exitRoom.height / 2)
  };
  
  // Mark exit tile
  tiles[exitPosition.y * width + exitPosition.x] = TileType.EXIT;
  
  // Generate spawn points for enemies
  const spawnPoints = generateSpawnPoints(rooms, rng);
  
  // Generate loot points
  const lootPoints = generateLootPoints(rooms, rng);
  
  // Create collision map
  const collisionMap = createCollisionMap(tiles, config);
  
  // Create explored map (all unexplored initially)
  const explored = new Uint8Array(width * height);
  
  return {
    seed,
    width,
    height,
    theme,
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

// ============================================
// Room Generation (BSP)
// ============================================

interface BSPNode {
  x: number;
  y: number;
  width: number;
  height: number;
  left?: BSPNode;
  right?: BSPNode;
  room?: Room;
}

/**
 * Generate rooms using Binary Space Partition
 */
function generateRooms(config: GeneratorConfig, rng: SeededRandom): Room[] {
  const rooms: Room[] = [];
  
  // Create BSP tree
  const root: BSPNode = {
    x: 1,
    y: 1,
    width: config.width - 2,
    height: config.height - 2
  };
  
  // Split recursively
  splitNode(root, config, rng, 0);
  
  // Create rooms in leaf nodes
  let roomId = 0;
  const createRooms = (node: BSPNode): void => {
    if (node.left || node.right) {
      // Internal node - recurse
      if (node.left) createRooms(node.left);
      if (node.right) createRooms(node.right);
    } else {
      // Leaf node - create room
      const room = createRoomInNode(node, roomId++, config, rng);
      if (room) {
        node.room = room;
        rooms.push(room);
      }
    }
  };
  
  createRooms(root);
  
  // Assign room types
  assignRoomTypes(rooms, rng);
  
  return rooms;
}

/**
 * Split a BSP node
 */
function splitNode(node: BSPNode, config: GeneratorConfig, rng: SeededRandom, depth: number): void {
  const maxDepth = 4;
  const minSize = config.minRoomSize + 2;
  
  if (depth >= maxDepth) return;
  if (node.width < minSize * 2 && node.height < minSize * 2) return;
  
  // Decide split direction
  const splitHorizontally = node.height > node.width 
    ? true 
    : node.width > node.height 
      ? false 
      : rng.boolean();
  
  if (splitHorizontally && node.height >= minSize * 2) {
    // Horizontal split
    const splitY = rng.nextInt(minSize, node.height - minSize);
    
    node.left = {
      x: node.x,
      y: node.y,
      width: node.width,
      height: splitY
    };
    
    node.right = {
      x: node.x,
      y: node.y + splitY,
      width: node.width,
      height: node.height - splitY
    };
    
    splitNode(node.left, config, rng, depth + 1);
    splitNode(node.right, config, rng, depth + 1);
  } else if (node.width >= minSize * 2) {
    // Vertical split
    const splitX = rng.nextInt(minSize, node.width - minSize);
    
    node.left = {
      x: node.x,
      y: node.y,
      width: splitX,
      height: node.height
    };
    
    node.right = {
      x: node.x + splitX,
      y: node.y,
      width: node.width - splitX,
      height: node.height
    };
    
    splitNode(node.left, config, rng, depth + 1);
    splitNode(node.right, config, rng, depth + 1);
  }
}

/**
 * Create a room within a BSP node
 */
function createRoomInNode(
  node: BSPNode,
  id: number,
  config: GeneratorConfig,
  rng: SeededRandom
): Room | null {
  const padding = 1;
  const availableWidth = node.width - padding * 2;
  const availableHeight = node.height - padding * 2;
  
  if (availableWidth < config.minRoomSize || availableHeight < config.minRoomSize) {
    return null;
  }
  
  // Random room size within available space
  const roomWidth = rng.nextInt(
    Math.min(config.minRoomSize, availableWidth),
    Math.min(config.maxRoomSize, availableWidth)
  );
  
  const roomHeight = rng.nextInt(
    Math.min(config.minRoomSize, availableHeight),
    Math.min(config.maxRoomSize, availableHeight)
  );
  
  // Random position within node
  const roomX = node.x + padding + rng.nextInt(0, availableWidth - roomWidth);
  const roomY = node.y + padding + rng.nextInt(0, availableHeight - roomHeight);
  
  return {
    id,
    x: roomX,
    y: roomY,
    width: roomWidth,
    height: roomHeight,
    type: RoomType.NORMAL,
    connected: false
  };
}

/**
 * Assign special room types
 */
function assignRoomTypes(rooms: Room[], rng: SeededRandom): void {
  if (rooms.length === 0) return;
  
  // Sort rooms by distance from center
  const centerX = rooms.reduce((sum, r) => sum + r.x + r.width / 2, 0) / rooms.length;
  const centerY = rooms.reduce((sum, r) => sum + r.y + r.height / 2, 0) / rooms.length;
  
  rooms.sort((a, b) => {
    const distA = Math.hypot(a.x + a.width / 2 - centerX, a.y + a.height / 2 - centerY);
    const distB = Math.hypot(b.x + b.width / 2 - centerX, b.y + b.height / 2 - centerY);
    return distA - distB;
  });
  
  // First room is start
  rooms[0].type = RoomType.START;
  
  // Last room (farthest from center) is boss
  rooms[rooms.length - 1].type = RoomType.BOSS;
  
  // Some rooms are treasure rooms
  const treasureCount = Math.floor(rooms.length * 0.2);
  for (let i = 0; i < treasureCount; i++) {
    const idx = rng.nextInt(2, rooms.length - 2);
    if (rooms[idx].type === RoomType.NORMAL) {
      rooms[idx].type = RoomType.TREASURE;
    }
  }
  
  // Maybe one secret room
  if (rooms.length > 6 && rng.boolean(0.3)) {
    const idx = rng.nextInt(2, rooms.length - 2);
    if (rooms[idx].type === RoomType.NORMAL) {
      rooms[idx].type = RoomType.SECRET;
    }
  }
}

// ============================================
// Corridor Generation
// ============================================

/**
 * Generate corridors connecting rooms
 */
function generateCorridors(rooms: Room[], config: GeneratorConfig, rng: SeededRandom): Corridor[] {
  const corridors: Corridor[] = [];
  
  if (rooms.length < 2) return corridors;
  
  // Connect rooms in sequence (minimum spanning tree approach)
  const connected = new Set<number>([0]);
  const unconnected = new Set<number>(rooms.slice(1).map((_, i) => i + 1));
  
  let corridorId = 0;
  
  while (unconnected.size > 0) {
    let bestDist = Infinity;
    let bestFrom = -1;
    let bestTo = -1;
    
    // Find closest pair between connected and unconnected
    for (const fromIdx of connected) {
      for (const toIdx of unconnected) {
        const dist = getRoomDistance(rooms[fromIdx], rooms[toIdx]);
        if (dist < bestDist) {
          bestDist = dist;
          bestFrom = fromIdx;
          bestTo = toIdx;
        }
      }
    }
    
    if (bestFrom !== -1 && bestTo !== -1) {
      // Create corridor between rooms
      const corridor = createCorridor(
        rooms[bestFrom],
        rooms[bestTo],
        corridorId++,
        rng
      );
      corridors.push(corridor);
      
      // Mark rooms as connected
      rooms[bestFrom].connected = true;
      rooms[bestTo].connected = true;
      connected.add(bestTo);
      unconnected.delete(bestTo);
    } else {
      break;
    }
  }
  
  return corridors;
}

/**
 * Calculate distance between room centers
 */
function getRoomDistance(roomA: Room, roomB: Room): number {
  const ax = roomA.x + roomA.width / 2;
  const ay = roomA.y + roomA.height / 2;
  const bx = roomB.x + roomB.width / 2;
  const by = roomB.y + roomB.height / 2;
  return Math.hypot(bx - ax, by - ay);
}

/**
 * Create an L-shaped corridor between two rooms
 */
function createCorridor(roomA: Room, roomB: Room, id: number, rng: SeededRandom): Corridor {
  // Get center points
  const ax = roomA.x + Math.floor(roomA.width / 2);
  const ay = roomA.y + Math.floor(roomA.height / 2);
  const bx = roomB.x + Math.floor(roomB.width / 2);
  const by = roomB.y + Math.floor(roomB.height / 2);
  
  const tiles: { x: number; y: number }[] = [];
  
  // L-shaped corridor
  if (rng.boolean()) {
    // Horizontal first, then vertical
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) {
      tiles.push({ x, y: ay });
    }
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) {
      tiles.push({ x: bx, y });
    }
  } else {
    // Vertical first, then horizontal
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) {
      tiles.push({ x: ax, y });
    }
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) {
      tiles.push({ x, y: by });
    }
  }
  
  return {
    id,
    startX: ax,
    startY: ay,
    endX: bx,
    endY: by,
    tiles
  };
}

// ============================================
// Tile Carving
// ============================================

/**
 * Carve a room into the tile array
 */
function carveRoom(tiles: Uint8Array, config: GeneratorConfig, room: Room): void {
  for (let y = room.y; y < room.y + room.height; y++) {
    for (let x = room.x; x < room.x + room.width; x++) {
      if (x > 0 && x < config.width - 1 && y > 0 && y < config.height - 1) {
        tiles[y * config.width + x] = TileType.FLOOR;
      }
    }
  }
}

/**
 * Carve a corridor into the tile array
 */
function carveCorridor(tiles: Uint8Array, config: GeneratorConfig, corridor: Corridor): void {
  corridor.tiles.forEach(({ x, y }) => {
    if (x > 0 && x < config.width - 1 && y > 0 && y < config.height - 1) {
      tiles[y * config.width + x] = TileType.FLOOR;
    }
  });
}

/**
 * Add extra connections to create loops
 */
function addExtraConnections(
  tiles: Uint8Array,
  rooms: Room[],
  config: GeneratorConfig,
  rng: SeededRandom
): void {
  for (let i = 0; i < config.extraConnections; i++) {
    // Pick two random rooms
    const roomA = rooms[rng.nextInt(0, rooms.length - 1)];
    const roomB = rooms[rng.nextInt(0, rooms.length - 1)];
    
    if (roomA === roomB) continue;
    
    // Simple direct corridor
    const ax = roomA.x + Math.floor(roomA.width / 2);
    const ay = roomA.y + Math.floor(roomA.height / 2);
    const bx = roomB.x + Math.floor(roomB.width / 2);
    const by = roomB.y + Math.floor(roomB.height / 2);
    
    // Carve horizontal segment
    for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) {
      if (x > 0 && x < config.width - 1 && ay > 0 && ay < config.height - 1) {
        tiles[ay * config.width + x] = TileType.FLOOR;
      }
    }
    
    // Carve vertical segment
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) {
      if (bx > 0 && bx < config.width - 1 && y > 0 && y < config.height - 1) {
        tiles[y * config.width + bx] = TileType.FLOOR;
      }
    }
  }
}

/**
 * Add wall tiles around floor tiles
 */
function addWallTiles(tiles: Uint8Array, config: GeneratorConfig): void {
  const width = config.width;
  const height = config.height;
  
  // First pass: mark walls adjacent to floors
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      
      if (tiles[idx] !== TileType.WALL_MID) continue;
      
      // Check if adjacent to floor
      const hasFloorBelow = y < height - 1 && tiles[(y + 1) * width + x] === TileType.FLOOR;
      const hasFloorAbove = y > 0 && tiles[(y - 1) * width + x] === TileType.FLOOR;
      
      if (hasFloorBelow) {
        tiles[idx] = TileType.WALL_TOP;
      } else if (hasFloorAbove) {
        tiles[idx] = TileType.WALL_BOTTOM;
      }
    }
  }
}

// ============================================
// Spawn Point Generation
// ============================================

/**
 * Generate enemy spawn points
 */
function generateSpawnPoints(rooms: Room[], rng: SeededRandom): { x: number; y: number }[] {
  const spawnPoints: { x: number; y: number }[] = [];
  
  rooms.forEach(room => {
    // Skip start room
    if (room.type === RoomType.START) return;
    
    // Number of spawns based on room size
    const roomArea = room.width * room.height;
    const spawnCount = Math.floor(roomArea / 30);
    
    for (let i = 0; i < spawnCount; i++) {
      const x = room.x + rng.nextInt(1, room.width - 2);
      const y = room.y + rng.nextInt(1, room.height - 2);
      spawnPoints.push({ x, y });
    }
  });
  
  return spawnPoints;
}

/**
 * Generate loot spawn points
 */
function generateLootPoints(rooms: Room[], rng: SeededRandom): { x: number; y: number }[] {
  const lootPoints: { x: number; y: number }[] = [];
  
  rooms.forEach(room => {
    // Treasure rooms have more loot
    const isTreasure = room.type === RoomType.TREASURE;
    const lootCount = isTreasure ? rng.nextInt(2, 4) : rng.nextInt(0, 1);
    
    for (let i = 0; i < lootCount; i++) {
      const x = room.x + rng.nextInt(1, room.width - 2);
      const y = room.y + rng.nextInt(1, room.height - 2);
      lootPoints.push({ x, y });
    }
  });
  
  return lootPoints;
}

/**
 * Create collision map from tiles
 */
function createCollisionMap(tiles: Uint8Array, config: GeneratorConfig): Uint8Array {
  const collisionMap = new Uint8Array(tiles.length);
  
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    // 1 = solid, 0 = passable
    collisionMap[i] = (tile === TileType.WALL_TOP || 
                       tile === TileType.WALL_MID || 
                       tile === TileType.WALL_BOTTOM ||
                       tile === TileType.VOID) ? 1 : 0;
  }
  
  return collisionMap;
}

// ============================================
// Utility Functions
// ============================================

/**
 * Get tile at position
 */
export function getTile(dungeon: DungeonState, x: number, y: number): TileType {
  if (x < 0 || x >= dungeon.width || y < 0 || y >= dungeon.height) {
    return TileType.VOID;
  }
  return dungeon.tiles[y * dungeon.width + x];
}

/**
 * Check if tile is walkable
 */
export function isWalkable(dungeon: DungeonState, x: number, y: number): boolean {
  const tile = getTile(dungeon, x, y);
  return tile === TileType.FLOOR || tile === TileType.EXIT || tile === TileType.LADDER;
}

/**
 * Get neighboring tiles (4-directional)
 */
export function getNeighbors(dungeon: DungeonState, x: number, y: number): TileType[] {
  return [
    getTile(dungeon, x, y - 1),  // North
    getTile(dungeon, x + 1, y),  // East
    getTile(dungeon, x, y + 1),  // South
    getTile(dungeon, x - 1, y)   // West
  ];
}

/**
 * Find path between two points using A*
 */
export function findPath(
  dungeon: DungeonState,
  start: { x: number; y: number },
  end: { x: number; y: number }
): { x: number; y: number }[] | null {
  // Simple A* implementation
  const openSet: { x: number; y: number; g: number; h: number; f: number; parent: any }[] = [];
  const closedSet = new Set<string>();
  
  const heuristic = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  };
  
  openSet.push({
    x: start.x,
    y: start.y,
    g: 0,
    h: heuristic(start, end),
    f: heuristic(start, end),
    parent: null
  });
  
  while (openSet.length > 0) {
    // Find node with lowest f
    openSet.sort((a, b) => a.f - b.f);
    const current = openSet.shift()!;
    
    // Check if reached goal
    if (current.x === end.x && current.y === end.y) {
      // Reconstruct path
      const path: { x: number; y: number }[] = [];
      let node: any = current;
      while (node) {
        path.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      return path;
    }
    
    closedSet.add(`${current.x},${current.y}`);
    
    // Check neighbors
    const directions = [
      { dx: 0, dy: -1 },
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: -1, dy: 0 }
    ];
    
    for (const dir of directions) {
      const nx = current.x + dir.dx;
      const ny = current.y + dir.dy;
      const key = `${nx},${ny}`;
      
      if (closedSet.has(key)) continue;
      if (!isWalkable(dungeon, nx, ny)) continue;
      
      const g = current.g + 1;
      const h = heuristic({ x: nx, y: ny }, end);
      const f = g + h;
      
      const existing = openSet.find(n => n.x === nx && n.y === ny);
      if (existing) {
        if (g < existing.g) {
          existing.g = g;
          existing.f = f;
          existing.parent = current;
        }
      } else {
        openSet.push({ x: nx, y: ny, g, h, f, parent: current });
      }
    }
  }
  
  // No path found
  return null;
}
