/**
 * Ninja Dungeon RL - Room Generation
 * 
 * Handles room creation, placement, and connection logic.
 */

import { 
  Room, 
  RoomType, 
  RoomConfig, 
  DEFAULT_ROOM_CONFIG,
  Point,
  TileType 
} from '@types/index';
import { fillRect, setTile } from './tiles';

/**
 * Seeded Random Number Generator interface
 */
interface SeededRNG {
  next(): number;
  nextInt(min: number, max: number): number;
  shuffle<T>(array: T[]): T[];
}

/**
 * Create a default seeded RNG for test compatibility
 * Uses a fixed seed for deterministic behavior
 */
function createDefaultRNG(): SeededRNG {
  let seed = 12345;
  return {
    next(): number {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    nextInt(min: number, max: number): number {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    shuffle<T>(array: T[]): T[] {
      const result = [...array];
      for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
      }
      return result;
    }
  };
}

/**
 * Room rectangle for collision detection during placement
 */
interface RoomRect {
  x: number;
  y: number;
  width: number;
  height: number;
  padding: number;
}

/**
 * Check if two room rectangles overlap
 */
function roomsOverlap(a: RoomRect, b: RoomRect): boolean {
  const aLeft = a.x - a.padding;
  const aRight = a.x + a.width + a.padding;
  const aTop = a.y - a.padding;
  const aBottom = a.y + a.height + a.padding;
  
  const bLeft = b.x - b.padding;
  const bRight = b.x + b.width + b.padding;
  const bTop = b.y - b.padding;
  const bBottom = b.y + b.height + b.padding;
  
  return !(aRight <= bLeft || aLeft >= bRight || aBottom <= bTop || aTop >= bBottom);
}

/**
 * Generate random room dimensions within config bounds
 */
function randomRoomSize(config: RoomConfig, rng: SeededRNG): { width: number; height: number } {
  // Ensure odd dimensions for proper maze alignment
  const width = rng.nextInt(config.minWidth, config.maxWidth);
  const height = rng.nextInt(config.minHeight, config.maxHeight);
  
  return {
    width: width % 2 === 0 ? width + 1 : width,
    height: height % 2 === 0 ? height + 1 : height
  };
}

/**
 * Determine room type based on position and count
 */
function determineRoomType(
  index: number,
  totalRooms: number,
  isStart: boolean,
  rng: SeededRNG
): RoomType {
  if (isStart || index === 0) {
    return RoomType.START;
  }
  
  if (index === totalRooms - 1) {
    return RoomType.BOSS;
  }
  
  // 15% chance for treasure room
  if (rng.next() < 0.15) {
    return RoomType.TREASURE;
  }
  
  // 10% chance for secret room (not for first or last)
  if (index > 1 && index < totalRooms - 2 && rng.next() < 0.1) {
    return RoomType.SECRET;
  }
  
  return RoomType.NORMAL;
}

/**
 * Generate rooms for the dungeon
 */
export function generateRooms(
  width: number,
  height: number,
  minRooms: number,
  maxRooms: number,
  config: RoomConfig = DEFAULT_ROOM_CONFIG,
  rng?: SeededRNG
): Room[] {
  // Create a default RNG if not provided (for test compatibility)
  const actualRng = rng ?? createDefaultRNG();
  
  const rooms: Room[] = [];
  const roomRects: RoomRect[] = [];
  
  // Calculate target room count
  const targetRooms = actualRng.nextInt(minRooms, maxRooms);
  
  // Bounds for room placement (avoid edges)
  const margin = 3;
  const minX = margin;
  const maxX = width - margin - config.minWidth;
  const minY = margin;
  const maxY = height - margin - config.minHeight;
  
  let attempts = 0;
  const maxTotalAttempts = targetRooms * config.maxAttempts;
  
  while (rooms.length < targetRooms && attempts < maxTotalAttempts) {
    attempts++;
    
    const size = randomRoomSize(config, actualRng);
    const x = actualRng.nextInt(minX, Math.max(minX, maxX));
    const y = actualRng.nextInt(minY, Math.max(minY, maxY));
    
    // Ensure room fits within bounds
    if (x + size.width >= width - margin || y + size.height >= height - margin) {
      continue;
    }
    
    const newRect: RoomRect = {
      x,
      y,
      width: size.width,
      height: size.height,
      padding: config.minDistance
    };
    
    // Check for overlaps with existing rooms
    let overlaps = false;
    for (const existing of roomRects) {
      if (roomsOverlap(newRect, existing)) {
        overlaps = true;
        break;
      }
    }
    
    if (!overlaps) {
      const roomType = determineRoomType(rooms.length, targetRooms, rooms.length === 0, actualRng);
      
      const room: Room = {
        id: rooms.length,
        x,
        y,
        width: size.width,
        height: size.height,
        type: roomType,
        connected: false
      };
      
      rooms.push(room);
      roomRects.push(newRect);
    }
  }
  
  // If we couldn't generate enough rooms, reduce spacing requirements
  if (rooms.length < minRooms) {
    return generateRoomsRelaxed(width, height, minRooms, config, actualRng);
  }
  
  return rooms;
}

/**
 * Generate rooms with relaxed constraints (fallback)
 */
function generateRoomsRelaxed(
  width: number,
  height: number,
  targetRooms: number,
  config: RoomConfig,
  rng: SeededRNG
): Room[] {
  const rooms: Room[] = [];
  const margin = 2;
  
  // Calculate grid-based placement
  const cols = Math.ceil(Math.sqrt(targetRooms * (width / height)));
  const rows = Math.ceil(targetRooms / cols);
  
  const cellWidth = Math.floor((width - 2 * margin) / cols);
  const cellHeight = Math.floor((height - 2 * margin) / rows);
  
  let roomIndex = 0;
  
  for (let row = 0; row < rows && roomIndex < targetRooms; row++) {
    for (let col = 0; col < cols && roomIndex < targetRooms; col++) {
      const maxRoomWidth = Math.min(config.maxWidth, cellWidth - 2);
      const maxRoomHeight = Math.min(config.maxHeight, cellHeight - 2);
      
      if (maxRoomWidth < config.minWidth || maxRoomHeight < config.minHeight) {
        continue;
      }
      
      const roomWidth = rng.nextInt(config.minWidth, maxRoomWidth);
      const roomHeight = rng.nextInt(config.minHeight, maxRoomHeight);
      
      const cellX = margin + col * cellWidth;
      const cellY = margin + row * cellHeight;
      
      // Center room in cell with some randomness
      const maxOffsetX = Math.max(1, cellWidth - roomWidth);
      const maxOffsetY = Math.max(1, cellHeight - roomHeight);
      const offsetX = rng.nextInt(0, maxOffsetX - 1);
      const offsetY = rng.nextInt(0, maxOffsetY - 1);
      
      const x = cellX + offsetX;
      const y = cellY + offsetY;
      
      const roomType = determineRoomType(roomIndex, targetRooms, roomIndex === 0, rng);
      
      rooms.push({
        id: roomIndex,
        x,
        y,
        width: roomWidth % 2 === 0 ? roomWidth + 1 : roomWidth,
        height: roomHeight % 2 === 0 ? roomHeight + 1 : roomHeight,
        type: roomType,
        connected: false
      });
      
      roomIndex++;
    }
  }
  
  return rooms;
}

/**
 * Carve room into tile array
 */
export function carveRoom(
  tiles: Uint8Array,
  room: Room,
  dungeonWidth: number,
  dungeonHeight: number
): void {
  // Carve floor in room interior (leaving 1-tile border for walls)
  for (let y = room.y + 1; y < room.y + room.height - 1; y++) {
    for (let x = room.x + 1; x < room.x + room.width - 1; x++) {
      setTile(tiles, x, y, dungeonWidth, dungeonHeight, TileType.FLOOR);
    }
  }
}

/**
 * Get center point of a room
 */
export function getRoomCenter(room: Room): Point {
  return {
    x: Math.floor(room.x + room.width / 2),
    y: Math.floor(room.y + room.height / 2)
  };
}

/**
 * Get random point inside a room (floor tiles only)
 */
export function getRandomRoomPoint(room: Room, rng?: SeededRNG): Point {
  const randX = rng ? rng.next() : Math.random();
  const randY = rng ? rng.next() : Math.random();
  
  return {
    x: room.x + 1 + Math.floor(randX * (room.width - 2)),
    y: room.y + 1 + Math.floor(randY * (room.height - 2))
  };
}

/**
 * Calculate distance between room centers
 */
export function roomDistance(a: Room, b: Room): number {
  const centerA = getRoomCenter(a);
  const centerB = getRoomCenter(b);
  
  return Math.sqrt(
    Math.pow(centerB.x - centerA.x, 2) + 
    Math.pow(centerB.y - centerA.y, 2)
  );
}

/**
 * Find the start room
 */
export function findStartRoom(rooms: Room[]): Room | undefined {
  return rooms.find(r => r.type === RoomType.START);
}

/**
 * Find the boss/exit room
 */
export function findBossRoom(rooms: Room[]): Room | undefined {
  return rooms.find(r => r.type === RoomType.BOSS);
}

/**
 * Get rooms sorted by distance from a point
 */
export function getRoomsByDistance(rooms: Room[], point: Point): Room[] {
  return [...rooms].sort((a, b) => {
    const centerA = getRoomCenter(a);
    const centerB = getRoomCenter(b);
    
    const distA = Math.sqrt(Math.pow(centerA.x - point.x, 2) + Math.pow(centerA.y - point.y, 2));
    const distB = Math.sqrt(Math.pow(centerB.x - point.x, 2) + Math.pow(centerB.y - point.y, 2));
    
    return distA - distB;
  });
}

/**
 * Generate spawn points within rooms (for enemies and items)
 */
export function generateSpawnPoints(rooms: Room[], rng?: SeededRNG): Point[] {
  const points: Point[] = [];
  
  for (const room of rooms) {
    // Skip start room for enemy spawns
    if (room.type === RoomType.START) {
      continue;
    }
    
    // Generate 1-3 spawn points per room based on size
    const area = room.width * room.height;
    const numPoints = Math.max(1, Math.min(3, Math.floor(area / 20)));
    
    for (let i = 0; i < numPoints; i++) {
      points.push(getRandomRoomPoint(room, rng));
    }
  }
  
  return points;
}

/**
 * Generate loot points within rooms
 */
export function generateLootPoints(rooms: Room[], rng?: SeededRNG): Point[] {
  const points: Point[] = [];
  
  for (const room of rooms) {
    // Treasure rooms get more loot
    const numPoints = room.type === RoomType.TREASURE ? 3 : 
                     room.type === RoomType.BOSS ? 2 : 1;
    
    // 60% chance to spawn loot in normal rooms
    const randVal = rng ? rng.next() : Math.random();
    if (room.type === RoomType.NORMAL && randVal > 0.6) {
      continue;
    }
    
    for (let i = 0; i < numPoints; i++) {
      points.push(getRandomRoomPoint(room, rng));
    }
  }
  
  return points;
}
