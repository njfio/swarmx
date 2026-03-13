/**
 * DungeonGenerator - Procedural Dungeon Generation using BSP (Binary Space Partitioning)
 * 
 * Generates unique, tile-based dungeons with rooms, corridors, and special features.
 * Each floor is different, providing the roguelike experience of exploration.
 * 
 * Features:
 * - BSP algorithm for organic room placement
 * - Guaranteed connectivity (no unreachable areas)
 * - Special rooms: start, exit, treasure, boss
 * - Corridors with configurable width
 * - Enemy and item spawn points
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
  tiles: TileType[][];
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
      return this.generate();
    }
    
    // Assign room types
    this.assignRoomTypes(rooms, this.config.floorLevel);
    
    // Generate corridors to connect rooms
    const corridors = this.generateCorridors(bspTree);
    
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
    const minNodeSize = 15; // Minimum node size for splitting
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
    const minSplitSize = 8; // Minimum size for child nodes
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
      if (roomWidth < 3 || roomHeight < 3) {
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
   * Generate corridors connecting rooms through BSP tree
   */
  private generateCorridors(bspTree: BSPNode): Corridor[] {
    const corridors: Corridor[] = [];
    this.connectNodes(bspTree, corridors);
    return corridors;
  }
  
  /**
   * Recursively connect BSP nodes
   */
  private connectNodes(node: BSPNode, corridors: Corridor[]): void {
    if (!node.left || !node.right) return;
    
    // Connect child nodes
    this.connectNodes(node.left, corridors);
    this.connectNodes(node.right, corridors);
    
    // Get rooms from child nodes
    const leftRoom = this.findRoom(node.left);
    const rightRoom = this.findRoom(node.right);
    
    if (leftRoom && rightRoom) {
      const corridor = this.createCorridor(leftRoom.center, rightRoom.center);
      corridors.push(corridor);
      leftRoom.connected = true;
      rightRoom.connected = true;
    }
  }
  
  /**
   * Find a room in a BSP subtree
   */
  private findRoom(node: BSPNode): Room | null {
    if (node.room) return node.room;
    if (node.left) {
      const room = this.findRoom(node.left);
      if (room) return room;
    }
    if (node.right) {
      const room = this.findRoom(node.right);
      if (room) return room;
    }
    return null;
  }
  
  /**
   * Create a corridor between two points
   */
  private createCorridor(start: Point, end: Point): Corridor {
    const points: Point[] = [];
    
    // L-shaped corridor (horizontal then vertical, or vertical then horizontal)
    const horizontalFirst = this.rng() > 0.5;
    
    if (horizontalFirst) {
      // Move horizontally first
      const xDir = end.x > start.x ? 1 : -1;
      for (let x = start.x; x !== end.x; x += xDir) {
        points.push({ x, y: start.y });
      }
      // Then move vertically
      const yDir = end.y > start.y ? 1 : -1;
      for (let y = start.y; y !== end.y; y += yDir) {
        points.push({ x: end.x, y });
      }
    } else {
      // Move vertically first
      const yDir = end.y > start.y ? 1 : -1;
      for (let y = start.y; y !== end.y; y += yDir) {
        points.push({ x: start.x, y });
      }
      // Then move horizontally
      const xDir = end.x > start.x ? 1 : -1;
      for (let x = start.x; x !== end.x; x += xDir) {
        points.push({ x, y: end.y });
      }
    }
    
    points.push({ ...end });
    
    return { start, end, points };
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
   * Validate the generated layout
   */
  private validateLayout(layout: DungeonLayout): boolean {
    // Check that start and exit rooms exist
    if (!layout.startRoom || !layout.exitRoom) {
      console.error('[DungeonGenerator] Missing start or exit room');
      return false;
    }
    
    // Check that all rooms are connected
    const visited = new Set<string>();
    const queue = [layout.startRoom];
    visited.add(layout.startRoom.id);
    
    while (queue.length > 0) {
      const room = queue.shift()!;
      
      // Find connected rooms via corridors
      for (const corridor of layout.corridors) {
        const connectedRoom = layout.rooms.find(r => 
          (Math.abs(r.center.x - corridor.start.x) < 2 && Math.abs(r.center.y - corridor.start.y) < 2) ||
          (Math.abs(r.center.x - corridor.end.x) < 2 && Math.abs(r.center.y - corridor.end.y) < 2)
        );
        
        if (connectedRoom && !visited.has(connectedRoom.id)) {
          visited.add(connectedRoom.id);
          queue.push(connectedRoom);
        }
      }
    }
    
    // Check that all rooms are reachable
    if (visited.size !== layout.rooms.length) {
      console.error(`[DungeonGenerator] Not all rooms reachable: ${visited.size}/${layout.rooms.length}`);
      return false;
    }
    
    // Check that spawn point is on a valid tile
    const spawnTile = layout.tiles[layout.spawnPoint.y]?.[layout.spawnPoint.x];
    if (spawnTile !== TileType.FLOOR && spawnTile !== TileType.STAIRS_UP) {
      console.error('[DungeonGenerator] Invalid spawn point');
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
   */
  private generateSimpleLayout(): DungeonLayout {
    console.log('[DungeonGenerator] Using simple fallback layout');
    
    const tiles = this.initializeTiles();
    const rooms: Room[] = [];
    const corridors: Corridor[] = [];
    
    // Create a simple 2x2 grid of rooms
    const roomWidth = Math.floor(this.config.width / 3);
    const roomHeight = Math.floor(this.config.height / 3);
    const positions = [
      { gx: 0, gy: 0 }, { gx: 1, gy: 0 },
      { gx: 0, gy: 1 }, { gx: 1, gy: 1 }
    ];
    
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const roomX = pos.gx * roomWidth + 5;
      const roomY = pos.gy * roomHeight + 5;
      const rw = roomWidth - 10;
      const rh = roomHeight - 10;
      
      if (rw >= 5 && rh >= 5) {
        const room: Room = {
          id: `room_${i}`,
          x: roomX,
          y: roomY,
          width: rw,
          height: rh,
          type: RoomType.NORMAL,
          center: { x: roomX + Math.floor(rw / 2), y: roomY + Math.floor(rh / 2) },
          connected: false,
          enemies: [],
          items: [],
          visited: false
        };
        rooms.push(room);
      }
    }
    
    // Must have at least 2 rooms
    if (rooms.length < 2) {
      // Create 2 rooms in the middle
      const midX = Math.floor(this.config.width / 2);
      const midY = Math.floor(this.config.height / 2);
      
      rooms.length = 0;
      rooms.push({
        id: 'room_0',
        x: 5, y: midY - 10,
        width: 20, height: 20,
        type: RoomType.NORMAL,
        center: { x: 15, y: midY },
        connected: false,
        enemies: [], items: [], visited: false
      });
      rooms.push({
        id: 'room_1',
        x: this.config.width - 25, y: midY - 10,
        width: 20, height: 20,
        type: RoomType.NORMAL,
        center: { x: this.config.width - 15, y: midY },
        connected: false,
        enemies: [], items: [], visited: false
      });
    }
    
    // Assign start and exit
    rooms[0].type = RoomType.START;
    rooms[rooms.length - 1].type = RoomType.EXIT;
    
    // Place rooms on tiles
    this.placeRoomsOnTiles(tiles, rooms);
    
    // Connect rooms with simple corridors
    for (let i = 0; i < rooms.length - 1; i++) {
      const corridor = this.createCorridor(rooms[i].center, rooms[i + 1].center);
      corridors.push(corridor);
      rooms[i].connected = true;
      rooms[i + 1].connected = true;
    }
    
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
