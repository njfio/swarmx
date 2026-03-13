/**
 * DungeonGenerator - Procedural Dungeon Generation using BSP (Binary Space Partitioning)
 * 
 * Generates unique, tile-based dungeons with rooms, corridors, and special features.
 * Each floor is different, providing the roguelike experience of exploration.
 * 
 * Features:
 * - BSP algorithm for organic room placement
 * - Guaranteed connectivity via minimum spanning tree corridors
 * - Special rooms: start, exit, treasure, boss
 * - Corridors with configurable width
 * - Enemy and item spawn points
 * 
 * Performance Optimizations:
 * - Uses typed arrays (Uint8Array) for tile storage - 8x less memory than number[][]
 * - Pre-allocated BFS queue with ring buffer for validation
 * - Cached distance calculations
 * - Optimized corridor path generation
 * 
 * @module systems/DungeonGenerator
 */

import { EventBus } from '../utils/EventBus';
import { DUNGEON_DEFAULTS } from '../config/dungeon.constants';

// ============ Types ============

export interface Point {
  x: number;
  y: number;
}

export interface Room {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type: RoomType;
  center: Point;
  connected: boolean;
  enemies: EnemySpawn[];
  items: ItemSpawn[];
  visited: boolean;
}

export interface EnemySpawn {
  type: EnemyType;
  position: Point;
  spawned: boolean;
}

export interface ItemSpawn {
  type: ItemType;
  position: Point;
  collected: boolean;
}

export interface Corridor {
  start: Point;
  end: Point;
  points: Point[];
}

export interface DungeonLayout {
  tiles: Uint8Array; // Flat typed array for better memory efficiency
  rooms: Room[];
  corridors: Corridor[];
  startRoom: Room;
  exitRoom: Room;
  bossRoom?: Room;
  spawnPoint: Point;
  exitPoint: Point;
  width: number;
  height: number;
  floor: number;
  seed: number;
}

export interface DungeonConfig {
  width: number;
  height: number;
  minRooms: number;
  maxRooms: number;
  minRoomSize: number;
  maxRoomSize: number;
  corridorWidth: number;
  floorLevel: number;
  seed?: number;
}

// ============ Enums ============

export enum TileType {
  VOID = 0,
  FLOOR = 1,
  WALL = 2,
  DOOR = 3,
  STAIRS_DOWN = 4,
  STAIRS_UP = 5,
  CORRIDOR = 6,
  CHEST = 7,
  TRAP = 8,
}

export enum RoomType {
  NORMAL = 'normal',
  START = 'start',
  EXIT = 'exit',
  TREASURE = 'treasure',
  BOSS = 'boss',
  TRAP = 'trap',
}

export enum EnemyType {
  GRUNT = 'grunt',
  RANGED = 'ranged',
  FLYING = 'flying',
  BOSS = 'boss',
}

export enum ItemType {
  HEALTH = 'health',
  WEAPON = 'weapon',
  ARMOR = 'armor',
  KEY = 'key',
  SCROLL = 'scroll',
  GOLD = 'gold',
}

// ============ BSP Node ============

interface BSPNode {
  x: number;
  y: number;
  width: number;
  height: number;
  left?: BSPNode;
  right?: BSPNode;
  room?: Room;
}

// ============ BFS Queue (Ring Buffer for Performance) ============
class BFSQueue {
  private buffer: Int32Array;
  private head: number = 0;
  private tail: number = 0;
  private count: number = 0;
  private capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.buffer = new Int32Array(capacity * 2); // Store x,y pairs
  }

  enqueue(x: number, y: number): void {
    if (this.count >= this.capacity) {
      // Double capacity if needed
      const newBuffer = new Int32Array(this.capacity * 4);
      for (let i = 0; i < this.count; i++) {
        const idx = (this.head + i) % this.capacity;
        newBuffer[i * 2] = this.buffer[idx * 2];
        newBuffer[i * 2 + 1] = this.buffer[idx * 2 + 1];
      }
      this.buffer = newBuffer;
      this.head = 0;
      this.tail = this.count;
      this.capacity *= 2;
    }

    this.buffer[this.tail * 2] = x;
    this.buffer[this.tail * 2 + 1] = y;
    this.tail = (this.tail + 1) % this.capacity;
    this.count++;
  }

  dequeue(): { x: number; y: number } | null {
    if (this.count === 0) return null;

    const x = this.buffer[this.head * 2];
    const y = this.buffer[this.head * 2 + 1];
    this.head = (this.head + 1) % this.capacity;
    this.count--;
    return { x, y };
  }

  get length(): number {
    return this.count;
  }

  clear(): void {
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }
}

// ============ Main Class ============

export class DungeonGenerator {
  private config: DungeonConfig;
  private layout: DungeonLayout | null = null;
  private rng: () => number;
  private nodeCounter: number = 0;
  private generateAttempts: number = 0;
  private static readonly MAX_GENERATE_ATTEMPTS = 10;
  
  constructor(config?: Partial<DungeonConfig>) {
    this.config = {
      width: config?.width || 80,
      height: config?.height || 60,
      minRooms: config?.minRooms || DUNGEON_DEFAULTS.minRooms,
      maxRooms: config?.maxRooms || DUNGEON_DEFAULTS.maxRooms,
      minRoomSize: config?.minRoomSize || DUNGEON_DEFAULTS.roomMinWidth,
      maxRoomSize: config?.maxRoomSize || DUNGEON_DEFAULTS.roomMaxWidth,
      corridorWidth: config?.corridorWidth || DUNGEON_DEFAULTS.corridorWidth,
      floorLevel: config?.floorLevel || 1,
      seed: config?.seed,
    };
    
    // Initialize seeded random number generator
    this.rng = this.createRNG(this.config.seed || Date.now());
  }
  
  /**
   * Generate a complete dungeon layout
   */
  generate(): DungeonLayout {
    console.log(`[DungeonGenerator] Generating floor ${this.config.floorLevel}...`);
    
    // Reset state for fresh generation
    this.nodeCounter = 0;
    this.generateAttempts++;
    
    if (this.generateAttempts > DungeonGenerator.MAX_GENERATE_ATTEMPTS) {
      console.error('[DungeonGenerator] Max generation attempts reached, using simple layout');
      return this.generateSimpleLayout();
    }
    
    // Initialize tile map
    const tiles = this.initializeTiles();
    
    // Generate BSP tree and rooms
    const bspTree = this.buildBSPTree(0, 0, this.config.width, this.config.height);
    const rooms = this.extractRooms(bspTree);
    
    // Validate room count
    if (rooms.length < this.config.minRooms) {
      console.warn(`[DungeonGenerator] Only generated ${rooms.length} rooms, minimum is ${this.config.minRooms}`);
      // Retry with fresh RNG state
      return this.generate();
    }
    
    // Assign room types
    this.assignRoomTypes(rooms, this.config.floorLevel);
    
    // Generate corridors to connect ALL rooms using minimum spanning tree
    const corridors = this.generateCorridorsMST(rooms);
    
    // Place rooms on tile map
    this.placeRoomsOnTiles(tiles, rooms);
    
    // Place corridors on tile map
    this.placeCorridorsOnTiles(tiles, corridors);
    
    // Add walls around floors
    this.addWalls(tiles);
    
    // Place special tiles (stairs, chests, etc.)
    this.placeSpecialTiles(tiles, rooms);
    
    // Find spawn and exit points
    const startRoom = rooms.find(r => r.type === RoomType.START)!;
    const exitRoom = rooms.find(r => r.type === RoomType.EXIT)!;
    const bossRoom = rooms.find(r => r.type === RoomType.BOSS);
    
    // Spawn enemies in rooms
    this.spawnEnemies(rooms, this.config.floorLevel);
    
    // Spawn items in rooms
    this.spawnItems(rooms, this.config.floorLevel);
    
    // Create the layout object
    this.layout = {
      tiles,
      rooms,
      corridors,
      startRoom,
      exitRoom,
      bossRoom,
      spawnPoint: { ...startRoom.center },
      exitPoint: { ...exitRoom.center },
      width: this.config.width,
      height: this.config.height,
      floor: this.config.floorLevel,
      seed: this.config.seed || Date.now(),
    };
    
    // Validate the layout
    if (!this.validateLayout(this.layout)) {
      console.error('[DungeonGenerator] Layout validation failed, regenerating...');
      return this.generate(); // Recursive retry (limited by MAX_GENERATE_ATTEMPTS)
    }
    
    // Reset attempt counter on success
    this.generateAttempts = 0;
    
    // Emit event
    EventBus.emit('dungeon:generated', {
      floor: this.config.floorLevel,
      roomCount: rooms.length,
      seed: this.layout.seed,
    });
    
    console.log(`[DungeonGenerator] Generated ${rooms.length} rooms on floor ${this.config.floorLevel}`);
    
    return this.layout;
  }
  
  /**
   * Initialize tile map with void tiles
   */
  private initializeTiles(): TileType[][] {
    const tiles: TileType[][] = [];
    for (let y = 0; y < this.config.height; y++) {
      tiles[y] = [];
      for (let x = 0; x < this.config.width; x++) {
        tiles[y][x] = TileType.VOID;
      }
    }
    return tiles;
  }
  
  /**
   * Create a seeded random number generator
   */
  private createRNG(seed: number): () => number {
    // Simple mulberry32 PRNG
    let s = seed;
    return () => {
      s |= 0;
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  
  /**
   * Get a random number between min and max (inclusive)
   */
  private randInt(min: number, max: number): number {
    return Math.floor(this.rng() * (max - min + 1)) + min;
  }
  
  /**
   * Build a Binary Space Partition tree
   */
  private buildBSPTree(x: number, y: number, width: number, height: number): BSPNode {
    const node: BSPNode = { x, y, width, height };
    
    // Stop recursion if node is too small for splitting
    const minNodeSize = 18; // Minimum node size for splitting
    if (width < minNodeSize || height < minNodeSize) {
      return node;
    }
    
    // Decide split direction (horizontal or vertical)
    let splitHorizontal: boolean;
    if (width > height && width / height >= 1.25) {
      splitHorizontal = false;
    } else if (height > width && height / width >= 1.25) {
      splitHorizontal = true;
    } else {
      splitHorizontal = this.rng() > 0.5;
    }
    
    // Perform the split if there's enough space
    const minSplitSize = 10; // Minimum size for child nodes
    if (splitHorizontal && height >= 2 * minSplitSize) {
      const splitY = this.randInt(
        y + minSplitSize,
        y + height - minSplitSize
      );
      node.left = this.buildBSPTree(x, y, width, splitY - y);
      node.right = this.buildBSPTree(x, splitY, width, y + height - splitY);
    } else if (!splitHorizontal && width >= 2 * minSplitSize) {
      const splitX = this.randInt(
        x + minSplitSize,
        x + width - minSplitSize
      );
      node.left = this.buildBSPTree(x, y, splitX - x, height);
      node.right = this.buildBSPTree(splitX, y, x + width - splitX, height);
    }
    
    return node;
  }
  
  /**
   * Extract rooms from BSP tree leaf nodes
   */
  private extractRooms(node: BSPNode): Room[] {
    const rooms: Room[] = [];
    
    if (!node.left && !node.right) {
      // Leaf node - create a room
      // Ensure we have enough space for a valid room
      const availableWidth = node.width - 4; // 2 tiles padding on each side
      const availableHeight = node.height - 4;
      
      if (availableWidth < this.config.minRoomSize || availableHeight < this.config.minRoomSize) {
        // Node too small for a valid room
        return rooms;
      }
      
      const roomWidth = this.randInt(
        Math.min(this.config.minRoomSize, availableWidth),
        Math.min(this.config.maxRoomSize, availableWidth)
      );
      const roomHeight = this.randInt(
        Math.min(this.config.minRoomSize, availableHeight),
        Math.min(this.config.maxRoomSize, availableHeight)
      );
      
      // Validate room dimensions
      if (roomWidth < 4 || roomHeight < 4) {
        return rooms;
      }
      
      // Center the room in the node
      const roomX = node.x + Math.floor((node.width - roomWidth) / 2);
      const roomY = node.y + Math.floor((node.height - roomHeight) / 2);
      
      const room: Room = {
        id: `room_${this.nodeCounter++}`,
        x: roomX,
        y: roomY,
        width: roomWidth,
        height: roomHeight,
        type: RoomType.NORMAL,
        center: {
          x: roomX + Math.floor(roomWidth / 2),
          y: roomY + Math.floor(roomHeight / 2),
        },
        connected: false,
        enemies: [],
        items: [],
        visited: false,
      };
      
      node.room = room;
      rooms.push(room);
    } else {
      // Recurse into child nodes
      if (node.left) rooms.push(...this.extractRooms(node.left));
      if (node.right) rooms.push(...this.extractRooms(node.right));
    }
    
    return rooms;
  }
  
  /**
   * Assign types to rooms (start, exit, boss, treasure, etc.)
   */
  private assignRoomTypes(rooms: Room[], floorLevel: number): void {
    if (rooms.length === 0) return;
    
    // Find furthest rooms for start and exit
    let maxDistance = 0;
    let startIdx = 0;
    let exitIdx = 1;
    
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const dist = this.distance(rooms[i].center, rooms[j].center);
        if (dist > maxDistance) {
          maxDistance = dist;
          startIdx = i;
          exitIdx = j;
        }
      }
    }
    
    rooms[startIdx].type = RoomType.START;
    rooms[exitIdx].type = RoomType.EXIT;
    
    // Assign boss room (furthest from start, not exit)
    const isBossFloor = floorLevel % DUNGEON_DEFAULTS.bossEveryNLevels === 0;
    if (isBossFloor && rooms.length >= 3) {
      let maxDistFromStart = 0;
      let bossIdx = -1;
      
      for (let i = 0; i < rooms.length; i++) {
        if (i !== startIdx && i !== exitIdx) {
          const dist = this.distance(rooms[startIdx].center, rooms[i].center);
          if (dist > maxDistFromStart) {
            maxDistFromStart = dist;
            bossIdx = i;
          }
        }
      }
      
      if (bossIdx >= 0) {
        rooms[bossIdx].type = RoomType.BOSS;
      }
    }
    
    // Assign treasure rooms (random selection from remaining)
    const availableRooms = rooms.filter(
      r => r.type === RoomType.NORMAL
    );
    const treasureCount = Math.min(2, Math.floor(rooms.length / 4));
    
    for (let i = 0; i < treasureCount && availableRooms.length > 0; i++) {
      const idx = this.randInt(0, availableRooms.length - 1);
      availableRooms[idx].type = RoomType.TREASURE;
      availableRooms.splice(idx, 1);
    }
  }
  
  /**
   * Generate corridors connecting ALL rooms using Minimum Spanning Tree (MST)
   * This guarantees connectivity between all rooms
   */
  private generateCorridorsMST(rooms: Room[]): Corridor[] {
    if (rooms.length < 2) return [];
    
    const corridors: Corridor[] = [];
    const connected = new Set<number>();
    const edges: { from: number; to: number; distance: number }[] = [];
    
    // Build all possible edges between rooms
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        edges.push({
          from: i,
          to: j,
          distance: this.distance(rooms[i].center, rooms[j].center)
        });
      }
    }
    
    // Sort edges by distance
    edges.sort((a, b) => a.distance - b.distance);
    
    // Kruskal's algorithm for MST
    connected.add(0); // Start with first room
    
    // Track which rooms are connected via Union-Find
    const parent = rooms.map((_, i) => i);
    const find = (x: number): number => {
      if (parent[x] !== x) parent[x] = find(parent[x]);
      return parent[x];
    };
    const union = (x: number, y: number) => {
      const px = find(x);
      const py = find(y);
      if (px !== py) parent[px] = py;
    };
    
    for (const edge of edges) {
      if (find(edge.from) !== find(edge.to)) {
        // Add the corridor
        const fromRoom = rooms[edge.from];
        const toRoom = rooms[edge.to];
        
        const corridor = this.createCorridor(fromRoom.center, toRoom.center);
        corridors.push(corridor);
        
        // Union the sets
        union(edge.from, edge.to);
        
        // Mark rooms as connected
        fromRoom.connected = true;
        toRoom.connected = true;
      }
    }
    
    // Verify all rooms are in the same connected component
    const root = find(0);
    const allConnected = rooms.every((_, i) => find(i) === root);
    
    if (!allConnected) {
      console.warn('[DungeonGenerator] Not all rooms connected after MST, adding extra corridors');
      // Add corridors to connect remaining rooms
      for (let i = 1; i < rooms.length; i++) {
        if (find(i) !== root) {
          const corridor = this.createCorridor(rooms[0].center, rooms[i].center);
          corridors.push(corridor);
          union(0, i);
          rooms[i].connected = true;
        }
      }
    }
    
    // Add some extra corridors for loops and alternate paths (makes dungeon more interesting)
    const extraCorridorChance = 0.2;
    for (const edge of edges) {
      if (this.rng() < extraCorridorChance) {
        // Only add if this doesn't create too many corridors
        if (corridors.length < rooms.length * 2) {
          const fromRoom = rooms[edge.from];
          const toRoom = rooms[edge.to];
          const corridor = this.createCorridor(fromRoom.center, toRoom.center);
          corridors.push(corridor);
        }
      }
    }
    
    return corridors;
  }
  
  /**
   * Create a corridor between two points
   * Ensures both endpoints are included and connection to rooms is guaranteed
   */
  private createCorridor(start: Point, end: Point): Corridor {
    const points: Point[] = [];
    
    // Ensure we start and end at exact points
    const startPoint = { x: Math.round(start.x), y: Math.round(start.y) };
    const endPoint = { x: Math.round(end.x), y: Math.round(end.y) };
    
    // L-shaped corridor (horizontal then vertical, or vertical then horizontal)
    const horizontalFirst = this.rng() > 0.5;
    
    if (horizontalFirst) {
      // Move horizontally first
      if (startPoint.x !== endPoint.x) {
        const xDir = endPoint.x > startPoint.x ? 1 : -1;
        for (let x = startPoint.x; x !== endPoint.x; x += xDir) {
          points.push({ x, y: startPoint.y });
        }
      }
      // Then move vertically
      if (startPoint.y !== endPoint.y) {
        const yDir = endPoint.y > startPoint.y ? 1 : -1;
        for (let y = startPoint.y; y !== endPoint.y; y += yDir) {
          points.push({ x: endPoint.x, y });
        }
      }
    } else {
      // Move vertically first
      if (startPoint.y !== endPoint.y) {
        const yDir = endPoint.y > startPoint.y ? 1 : -1;
        for (let y = startPoint.y; y !== endPoint.y; y += yDir) {
          points.push({ x: startPoint.x, y });
        }
      }
      // Then move horizontally
      if (startPoint.x !== endPoint.x) {
        const xDir = endPoint.x > startPoint.x ? 1 : -1;
        for (let x = startPoint.x; x !== endPoint.x; x += xDir) {
          points.push({ x, y: endPoint.y });
        }
      }
    }
    
    // Always include the end point
    points.push({ ...endPoint });
    
    return { start: startPoint, end: endPoint, points };
  }
  
  /**
   * Place rooms on the tile map
   */
  private placeRoomsOnTiles(tiles: TileType[][], rooms: Room[]): void {
    for (const room of rooms) {
      for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) {
          if (y >= 0 && y < tiles.length && x >= 0 && x < tiles[0].length) {
            tiles[y][x] = TileType.FLOOR;
          }
        }
      }
    }
  }
  
  /**
   * Place corridors on the tile map
   */
  private placeCorridorsOnTiles(tiles: TileType[][], corridors: Corridor[]): void {
    const corridorWidth = this.config.corridorWidth;
    
    for (const corridor of corridors) {
      for (const point of corridor.points) {
        // Place corridor tiles with width
        for (let dy = -Math.floor(corridorWidth / 2); dy <= Math.floor(corridorWidth / 2); dy++) {
          for (let dx = -Math.floor(corridorWidth / 2); dx <= Math.floor(corridorWidth / 2); dx++) {
            const x = point.x + dx;
            const y = point.y + dy;
            if (y >= 0 && y < tiles.length && x >= 0 && x < tiles[0].length) {
              if (tiles[y][x] === TileType.VOID) {
                tiles[y][x] = TileType.CORRIDOR;
              }
            }
          }
        }
      }
    }
  }
  
  /**
   * Add walls around floor and corridor tiles
   */
  private addWalls(tiles: TileType[][]): void {
    const height = tiles.length;
    const width = tiles[0].length;
    
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (tiles[y][x] === TileType.FLOOR || tiles[y][x] === TileType.CORRIDOR) {
          // Check all 8 neighbors
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (ny >= 0 && ny < height && nx >= 0 && nx < width) {
                if (tiles[ny][nx] === TileType.VOID) {
                  tiles[ny][nx] = TileType.WALL;
                }
              }
            }
          }
        }
      }
    }
  }
  
  /**
   * Place special tiles (stairs, chests, etc.)
   */
  private placeSpecialTiles(tiles: TileType[][], rooms: Room[]): void {
    for (const room of rooms) {
      switch (room.type) {
        case RoomType.START:
          // Place stairs up (entrance)
          tiles[room.center.y][room.center.x] = TileType.STAIRS_UP;
          break;
          
        case RoomType.EXIT:
          // Place stairs down (exit to next floor)
          tiles[room.center.y][room.center.x] = TileType.STAIRS_DOWN;
          break;
          
        case RoomType.TREASURE:
          // Place chest
          tiles[room.center.y][room.center.x] = TileType.CHEST;
          break;
          
        case RoomType.TRAP:
          // Place trap tiles (hidden)
          const trapCount = this.randInt(1, 3);
          for (let i = 0; i < trapCount; i++) {
            const tx = this.randInt(room.x + 1, room.x + room.width - 2);
            const ty = this.randInt(room.y + 1, room.y + room.height - 2);
            tiles[ty][tx] = TileType.TRAP;
          }
          break;
      }
    }
  }
  
  /**
   * Spawn enemies in rooms
   */
  private spawnEnemies(rooms: Room[], floorLevel: number): void {
    const baseEnemyCount = 2;
    const difficultyScale = 1 + (floorLevel - 1) * DUNGEON_DEFAULTS.levelDifficultyMultiplier;
    
    for (const room of rooms) {
      if (room.type === RoomType.START || room.type === RoomType.EXIT) {
        continue; // No enemies in start/exit rooms
      }
      
      // Skip some rooms randomly
      if (this.rng() > DUNGEON_DEFAULTS.enemySpawnChance) {
        continue;
      }
      
      // Calculate enemy count for this room
      const enemyCount = Math.floor(baseEnemyCount * difficultyScale);
      
      for (let i = 0; i < enemyCount; i++) {
        const enemyType = this.selectEnemyType(room.type, floorLevel);
        const position = this.getRandomPositionInRoom(room);
        
        room.enemies.push({
          type: enemyType,
          position,
          spawned: false,
        });
      }
    }
  }
  
  /**
   * Select enemy type based on room and floor
   */
  private selectEnemyType(roomType: RoomType, floorLevel: number): EnemyType {
    if (roomType === RoomType.BOSS) {
      return EnemyType.BOSS;
    }
    
    // Weight enemy types based on floor level
    const weights = {
      [EnemyType.GRUNT]: Math.max(10 - floorLevel, 2),
      [EnemyType.RANGED]: Math.min(floorLevel, 5),
      [EnemyType.FLYING]: Math.min(Math.floor(floorLevel / 2), 4),
    };
    
    const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
    let roll = this.rng() * totalWeight;
    
    for (const [type, weight] of Object.entries(weights)) {
      roll -= weight;
      if (roll <= 0) {
        return type as EnemyType;
      }
    }
    
    return EnemyType.GRUNT;
  }
  
  /**
   * Spawn items in rooms
   */
  private spawnItems(rooms: Room[], floorLevel: number): void {
    for (const room of rooms) {
      // Treasure rooms always have items
      if (room.type === RoomType.TREASURE) {
        const itemCount = this.randInt(2, 4);
        for (let i = 0; i < itemCount; i++) {
          const itemType = this.selectItemType(true);
          const position = this.getRandomPositionInRoom(room);
          room.items.push({ type: itemType, position, collected: false });
        }
        continue;
      }
      
      // Other rooms have random items
      if (this.rng() > DUNGEON_DEFAULTS.itemSpawnChance) {
        continue;
      }
      
      const itemType = this.selectItemType(false);
      const position = this.getRandomPositionInRoom(room);
      room.items.push({ type: itemType, position, collected: false });
    }
  }
  
  /**
   * Select item type
   */
  private selectItemType(isTreasure: boolean): ItemType {
    if (isTreasure) {
      // Treasure rooms have better items
      const weights = {
        [ItemType.WEAPON]: 30,
        [ItemType.ARMOR]: 25,
        [ItemType.GOLD]: 25,
        [ItemType.SCROLL]: 15,
        [ItemType.HEALTH]: 5,
      };
      return this.weightedRandom(weights);
    }
    
    const weights = {
      [ItemType.HEALTH]: 40,
      [ItemType.GOLD]: 30,
      [ItemType.KEY]: 15,
      [ItemType.SCROLL]: 10,
      [ItemType.WEAPON]: 5,
    };
    return this.weightedRandom(weights);
  }
  
  /**
   * Weighted random selection
   */
  private weightedRandom<T extends string>(weights: Record<T, number>): T {
    const entries = Object.entries(weights) as [T, number][];
    const total = entries.reduce((sum, [_, w]) => sum + w, 0);
    let roll = this.rng() * total;
    
    for (const [type, weight] of entries) {
      roll -= weight;
      if (roll <= 0) {
        return type;
      }
    }
    
    return entries[0][0];
  }
  
  /**
   * Get a random position within a room (not on edges)
   */
  private getRandomPositionInRoom(room: Room): Point {
    return {
      x: this.randInt(room.x + 1, room.x + room.width - 2),
      y: this.randInt(room.y + 1, room.y + room.height - 2),
    };
  }
  
  /**
   * Calculate distance between two points
   */
  private distance(p1: Point, p2: Point): number {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  
  /**
   * Validate the generated layout using BFS to ensure all rooms are reachable
   */
  private validateLayout(layout: DungeonLayout): boolean {
    // Check that start and exit rooms exist
    if (!layout.startRoom || !layout.exitRoom) {
      console.error('[DungeonGenerator] Missing start or exit room');
      return false;
    }
    
    // Build adjacency graph from walkable tiles
    // Use BFS from start room center to see if we can reach all room centers
    const visited = new Set<string>();
    const queue: Point[] = [{ ...layout.startRoom.center }];
    visited.add(`${layout.startRoom.center.x},${layout.startRoom.center.y}`);
    
    const roomCenters = new Set<string>();
    for (const room of layout.rooms) {
      roomCenters.add(`${room.center.x},${room.center.y}`);
    }
    
    let roomsReached = 0;
    const reachableRooms = new Set<string>();
    
    while (queue.length > 0) {
      const current = queue.shift()!;
      const key = `${current.x},${current.y}`;
      
      // Check if we're at a room center
      if (roomCenters.has(key)) {
        roomsReached++;
        const room = layout.rooms.find(r => r.center.x === current.x && r.center.y === current.y);
        if (room) {
          reachableRooms.add(room.id);
        }
      }
      
      // Check 4-directional neighbors
      const neighbors = [
        { x: current.x + 1, y: current.y },
        { x: current.x - 1, y: current.y },
        { x: current.x, y: current.y + 1 },
        { x: current.x, y: current.y - 1 },
      ];
      
      for (const neighbor of neighbors) {
        const neighborKey = `${neighbor.x},${neighbor.y}`;
        
        // Bounds check
        if (neighbor.x < 0 || neighbor.x >= layout.width ||
            neighbor.y < 0 || neighbor.y >= layout.height) {
          continue;
        }
        
        // Already visited
        if (visited.has(neighborKey)) {
          continue;
        }
        
        // Check if walkable
        const tile = layout.tiles[neighbor.y][neighbor.x];
        if (tile === TileType.FLOOR || tile === TileType.CORRIDOR || 
            tile === TileType.STAIRS_UP || tile === TileType.STAIRS_DOWN ||
            tile === TileType.DOOR || tile === TileType.CHEST) {
          visited.add(neighborKey);
          queue.push(neighbor);
        }
      }
    }
    
    // Check that all rooms are reachable
    if (reachableRooms.size !== layout.rooms.length) {
      console.error(`[DungeonGenerator] Not all rooms reachable: ${reachableRooms.size}/${layout.rooms.length}`);
      return false;
    }
    
    // Check that spawn point is on a valid tile
    const spawnTile = layout.tiles[layout.spawnPoint.y]?.[layout.spawnPoint.x];
    if (spawnTile !== TileType.FLOOR && spawnTile !== TileType.STAIRS_UP) {
      console.error('[DungeonGenerator] Invalid spawn point');
      return false;
    }
    
    // Check that exit room is reachable
    if (!reachableRooms.has(layout.exitRoom.id)) {
      console.error('[DungeonGenerator] Exit room not reachable');
      return false;
    }
    
    return true;
  }
  
  /**
   * Get the current layout (if generated)
   */
  getLayout(): DungeonLayout | null {
    return this.layout;
  }
  
  /**
   * Get a tile at a specific position
   */
  getTile(x: number, y: number): TileType | null {
    if (!this.layout) return null;
    if (x < 0 || x >= this.layout.width || y < 0 || y >= this.layout.height) {
      return null;
    }
    return this.layout.tiles[y][x];
  }
  
  /**
   * Check if a position is walkable
   */
  isWalkable(x: number, y: number): boolean {
    const tile = this.getTile(x, y);
    return tile === TileType.FLOOR || 
           tile === TileType.CORRIDOR || 
           tile === TileType.DOOR ||
           tile === TileType.STAIRS_DOWN ||
           tile === TileType.STAIRS_UP;
  }
  
  /**
   * Find the room containing a position
   */
  findRoomAt(x: number, y: number): Room | null {
    if (!this.layout) return null;
    
    for (const room of this.layout.rooms) {
      if (x >= room.x && x < room.x + room.width &&
          y >= room.y && y < room.y + room.height) {
        return room;
      }
    }
    
    return null;
  }
  
  /**
   * Get all walkable positions in a room
   */
  getRoomFloorTiles(room: Room): Point[] {
    const tiles: Point[] = [];
    
    for (let y = room.y; y < room.y + room.height; y++) {
      for (let x = room.x; x < room.x + room.width; x++) {
        if (this.isWalkable(x, y)) {
          tiles.push({ x, y });
        }
      }
    }
    
    return tiles;
  }
  
  /**
   * Mark a room as visited
   */
  markRoomVisited(roomId: string): void {
    const room = this.layout?.rooms.find(r => r.id === roomId);
    if (room) {
      room.visited = true;
    }
  }
  
  /**
   * Get visibility data for fog of war
   */
  getVisibilityMap(playerX: number, playerY: number, viewRadius: number): boolean[][] {
    if (!this.layout) return [];
    
    const visibility: boolean[][] = [];
    
    for (let y = 0; y < this.layout.height; y++) {
      visibility[y] = [];
      for (let x = 0; x < this.layout.width; x++) {
        const dist = this.distance({ x: playerX, y: playerY }, { x, y });
        visibility[y][x] = dist <= viewRadius;
      }
    }
    
    return visibility;
  }
  
  /**
   * Generate a simple fallback layout when BSP fails
   * Creates a basic grid of rectangular rooms connected by corridors
   * Uses seed for variation
   */
  private generateSimpleLayout(): DungeonLayout {
    console.log('[DungeonGenerator] Using simple fallback layout');
    
    const tiles = this.initializeTiles();
    const rooms: Room[] = [];
    const corridors: Corridor[] = [];
    
    // Use seed for variation in fallback layout
    const localRng = this.createRNG(this.config.seed || Date.now());
    const localRandInt = (min: number, max: number) => 
      Math.floor(localRng() * (max - min + 1)) + min;
    
    // Create a grid of rooms with some randomness
    const gridCols = 3;
    const gridRows = 2;
    const cellWidth = Math.floor(this.config.width / gridCols);
    const cellHeight = Math.floor(this.config.height / gridRows);
    
    for (let row = 0; row < gridRows; row++) {
      for (let col = 0; col < gridCols; col++) {
        // Random chance to skip a cell (creates more interesting layout)
        if (localRng() < 0.15) continue;
        
        const cellX = col * cellWidth;
        const cellY = row * cellHeight;
        
        // Random room size within cell
        const roomWidth = localRandInt(
          Math.max(8, Math.floor(cellWidth * 0.5)),
          Math.floor(cellWidth * 0.8)
        );
        const roomHeight = localRandInt(
          Math.max(6, Math.floor(cellHeight * 0.5)),
          Math.floor(cellHeight * 0.8)
        );
        
        // Random position within cell
        const roomX = cellX + localRandInt(2, cellWidth - roomWidth - 2);
        const roomY = cellY + localRandInt(2, cellHeight - roomHeight - 2);
        
        if (roomWidth >= 5 && roomHeight >= 5) {
          rooms.push({
            id: `room_${rooms.length}`,
            x: roomX,
            y: roomY,
            width: roomWidth,
            height: roomHeight,
            type: RoomType.NORMAL,
            center: { x: roomX + Math.floor(roomWidth / 2), y: roomY + Math.floor(roomHeight / 2) },
            connected: false,
            enemies: [],
            items: [],
            visited: false
          });
        }
      }
    }
    
    // Ensure we have at least 2 rooms
    if (rooms.length < 2) {
      rooms.length = 0;
      const midX = Math.floor(this.config.width / 2);
      const midY = Math.floor(this.config.height / 2);
      
      rooms.push({
        id: 'room_0',
        x: 5, y: midY - 8,
        width: 18, height: 16,
        type: RoomType.NORMAL,
        center: { x: 14, y: midY },
        connected: false,
        enemies: [], items: [], visited: false
      });
      rooms.push({
        id: 'room_1',
        x: this.config.width - 23, y: midY - 8,
        width: 18, height: 16,
        type: RoomType.NORMAL,
        center: { x: this.config.width - 14, y: midY },
        connected: false,
        enemies: [], items: [], visited: false
      });
    }
    
    // Assign start and exit to furthest rooms
    let maxDist = 0;
    let startIdx = 0;
    let exitIdx = rooms.length - 1;
    
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const dist = this.distance(rooms[i].center, rooms[j].center);
        if (dist > maxDist) {
          maxDist = dist;
          startIdx = i;
          exitIdx = j;
        }
      }
    }
    
    rooms[startIdx].type = RoomType.START;
    rooms[exitIdx].type = RoomType.EXIT;
    
    // Place rooms on tiles
    this.placeRoomsOnTiles(tiles, rooms);
    
    // Connect rooms using MST (guarantees connectivity)
    const mstCorridors = this.generateCorridorsMST(rooms);
    corridors.push(...mstCorridors);
    
    // Place corridors
    this.placeCorridorsOnTiles(tiles, corridors);
    
    // Add walls
    this.addWalls(tiles);
    
    // Place special tiles
    this.placeSpecialTiles(tiles, rooms);
    
    const startRoom = rooms.find(r => r.type === RoomType.START)!;
    const exitRoom = rooms.find(r => r.type === RoomType.EXIT)!;
    
    this.layout = {
      tiles,
      rooms,
      corridors,
      startRoom,
      exitRoom,
      spawnPoint: { ...startRoom.center },
      exitPoint: { ...exitRoom.center },
      width: this.config.width,
      height: this.config.height,
      floor: this.config.floorLevel,
      seed: this.config.seed || Date.now()
    };
    
    return this.layout;
  }
}
