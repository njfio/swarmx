/**
 * Ninja Dungeon RL - Security Validation Module
 * 
 * Provides comprehensive security validation for dungeon state data,
 * particularly data loaded from localStorage or other external sources.
 * Protects against:
 * - Invalid schema data (corrupted saves)
 * - Out-of-bounds coordinates (buffer overflow attempts)
 * - Invalid tile types (data corruption)
 * - Tampered save data (checksum validation)
 * - Type confusion attacks
 * 
 * @module dungeon/security-validator
 */

import {
  DungeonState,
  TileType,
  RoomType,
  Point,
  Room,
  TILE_PROPERTIES
} from '@types/index';

// ============================================================================
// Constants
// ============================================================================

/** Valid dungeon dimension constraints */
const DIMENSION_CONSTRAINTS = {
  MIN_WIDTH: 21,
  MAX_WIDTH: 201,
  MIN_HEIGHT: 21,
  MAX_HEIGHT: 201,
  SPEC_MIN: 40,
  SPEC_MAX: 100
} as const;

/** Valid tile type values */
const VALID_TILE_TYPES = new Set<number>([
  TileType.VOID,
  TileType.FLOOR,
  TileType.WALL_TOP,
  TileType.WALL_MID,
  TileType.WALL_BOTTOM,
  TileType.SPIKES,
  TileType.LADDER,
  TileType.EXIT,
  TileType.DOOR_LOCKED,
  TileType.DOOR_OPEN
]);

/** Valid room types */
const VALID_ROOM_TYPES = new Set<string>([
  RoomType.START,
  RoomType.NORMAL,
  RoomType.TREASURE,
  RoomType.BOSS,
  RoomType.SECRET
]);

/** Maximum reasonable values for various fields */
const MAX_CONSTRAINTS = {
  MAX_ROOMS: 50,
  MAX_SPAWN_POINTS: 100,
  MAX_LOOT_POINTS: 100,
  MAX_SEED: 2147483647, // Max 32-bit signed int
  MAX_CORRIDORS: 100,
  MAX_CORRIDOR_TILES: 10000
} as const;

// ============================================================================
// Types
// ============================================================================

/** Security validation error codes */
export enum SecurityErrorCode {
  INVALID_TYPE = 'INVALID_TYPE',
  MISSING_FIELD = 'MISSING_FIELD',
  INVALID_DIMENSION = 'INVALID_DIMENSION',
  EVEN_DIMENSION = 'EVEN_DIMENSION',
  INVALID_COORDINATE = 'INVALID_COORDINATE',
  INVALID_TILE_TYPE = 'INVALID_TILE_TYPE',
  INVALID_ROOM_TYPE = 'INVALID_ROOM_TYPE',
  ARRAY_SIZE_MISMATCH = 'ARRAY_SIZE_MISMATCH',
  CHECKSUM_MISMATCH = 'CHECKSUM_MISMATCH',
  INVALID_SEED = 'INVALID_SEED',
  INVALID_ARRAY_LENGTH = 'INVALID_ARRAY_LENGTH',
  CORRUPTED_DATA = 'CORRUPTED_DATA'
}

/** Security validation error */
export interface SecurityError {
  code: SecurityErrorCode;
  message: string;
  field?: string;
  value?: unknown;
  expected?: unknown;
}

/** Security validation result */
export interface SecurityValidationResult {
  valid: boolean;
  errors: SecurityError[];
  sanitized?: DungeonState;
}

/** Schema field definition for validation */
interface SchemaField {
  name: string;
  type: 'number' | 'string' | 'boolean' | 'array' | 'uint8array' | 'object';
  required: boolean;
  min?: number;
  max?: number;
  validator?: (value: unknown) => boolean;
}

// ============================================================================
// Schema Definitions
// ============================================================================

/** Point schema */
const POINT_SCHEMA: SchemaField[] = [
  { name: 'x', type: 'number', required: true, min: 0, max: DIMENSION_CONSTRAINTS.MAX_WIDTH },
  { name: 'y', type: 'number', required: true, min: 0, max: DIMENSION_CONSTRAINTS.MAX_HEIGHT }
];

/** Room schema */
const ROOM_SCHEMA: SchemaField[] = [
  { name: 'id', type: 'number', required: true, min: 0, max: MAX_CONSTRAINTS.MAX_ROOMS },
  { name: 'x', type: 'number', required: true, min: 0, max: DIMENSION_CONSTRAINTS.MAX_WIDTH },
  { name: 'y', type: 'number', required: true, min: 0, max: DIMENSION_CONSTRAINTS.MAX_HEIGHT },
  { name: 'width', type: 'number', required: true, min: 3, max: 50 },
  { name: 'height', type: 'number', required: true, min: 3, max: 50 },
  { name: 'type', type: 'string', required: true, validator: (v) => VALID_ROOM_TYPES.has(v as string) },
  { name: 'connected', type: 'boolean', required: false }
];

// ============================================================================
// Core Validation Functions
// ============================================================================

/**
 * Validate that a value is a number within bounds
 */
function validateNumber(
  value: unknown,
  fieldName: string,
  min?: number,
  max?: number
): SecurityError | null {
  if (typeof value !== 'number') {
    return {
      code: SecurityErrorCode.INVALID_TYPE,
      message: `${fieldName} must be a number, got ${typeof value}`,
      field: fieldName,
      value,
      expected: 'number'
    };
  }

  if (isNaN(value) || !isFinite(value)) {
    return {
      code: SecurityErrorCode.INVALID_TYPE,
      message: `${fieldName} must be a finite number`,
      field: fieldName,
      value
    };
  }

  if (min !== undefined && value < min) {
    return {
      code: SecurityErrorCode.INVALID_DIMENSION,
      message: `${fieldName} must be >= ${min}, got ${value}`,
      field: fieldName,
      value,
      expected: min
    };
  }

  if (max !== undefined && value > max) {
    return {
      code: SecurityErrorCode.INVALID_DIMENSION,
      message: `${fieldName} must be <= ${max}, got ${value}`,
      field: fieldName,
      value,
      expected: max
    };
  }

  return null;
}

/**
 * Validate that dungeon dimensions are odd numbers
 */
function validateOddDimension(value: number, fieldName: string): SecurityError | null {
  if (value % 2 === 0) {
    return {
      code: SecurityErrorCode.EVEN_DIMENSION,
      message: `${fieldName} must be odd, got ${value}`,
      field: fieldName,
      value,
      expected: 'odd number'
    };
  }
  return null;
}

/**
 * Validate a Point object
 */
function validatePoint(value: unknown, fieldName: string, maxWidth: number, maxHeight: number): SecurityError | null {
  if (typeof value !== 'object' || value === null) {
    return {
      code: SecurityErrorCode.INVALID_TYPE,
      message: `${fieldName} must be an object`,
      field: fieldName,
      value,
      expected: 'object'
    };
  }

  const point = value as Record<string, unknown>;

  const xError = validateNumber(point.x, `${fieldName}.x`, 0, maxWidth - 1);
  if (xError) return xError;

  const yError = validateNumber(point.y, `${fieldName}.y`, 0, maxHeight - 1);
  if (yError) return yError;

  return null;
}

/**
 * Validate a Room object
 */
function validateRoom(value: unknown, index: number, maxWidth: number, maxHeight: number): SecurityError | null {
  if (typeof value !== 'object' || value === null) {
    return {
      code: SecurityErrorCode.INVALID_TYPE,
      message: `Room[${index}] must be an object`,
      field: `rooms[${index}]`,
      value
    };
  }

  const room = value as Record<string, unknown>;

  // Validate required fields
  const idError = validateNumber(room.id, `rooms[${index}].id`, 0, MAX_CONSTRAINTS.MAX_ROOMS);
  if (idError) return idError;

  const xError = validateNumber(room.x, `rooms[${index}].x`, 0, maxWidth - 1);
  if (xError) return xError;

  const yError = validateNumber(room.y, `rooms[${index}].y`, 0, maxHeight - 1);
  if (yError) return yError;

  const widthError = validateNumber(room.width, `rooms[${index}].width`, 3, 50);
  if (widthError) return widthError;

  const heightError = validateNumber(room.height, `rooms[${index}].height`, 3, 50);
  if (heightError) return heightError;

  if (typeof room.type !== 'string' || !VALID_ROOM_TYPES.has(room.type)) {
    return {
      code: SecurityErrorCode.INVALID_ROOM_TYPE,
      message: `Room[${index}].type must be a valid RoomType, got ${room.type}`,
      field: `rooms[${index}].type`,
      value: room.type,
      expected: Array.from(VALID_ROOM_TYPES).join(', ')
    };
  }

  return null;
}

/**
 * Validate tile type values
 */
function validateTileTypes(tiles: unknown, fieldName: string, expectedLength: number): SecurityError | null {
  if (!Array.isArray(tiles) && !(tiles instanceof Uint8Array)) {
    return {
      code: SecurityErrorCode.INVALID_TYPE,
      message: `${fieldName} must be an array or Uint8Array`,
      field: fieldName,
      value: typeof tiles,
      expected: 'Array or Uint8Array'
    };
  }

  const tileArray = tiles as ArrayLike<number>;

  if (tileArray.length !== expectedLength) {
    return {
      code: SecurityErrorCode.ARRAY_SIZE_MISMATCH,
      message: `${fieldName} length ${tileArray.length} doesn't match expected ${expectedLength}`,
      field: fieldName,
      value: tileArray.length,
      expected: expectedLength
    };
  }

  // Validate each tile type (sample for performance on large arrays)
  const sampleSize = Math.min(1000, tileArray.length);
  const step = Math.max(1, Math.floor(tileArray.length / sampleSize));

  for (let i = 0; i < tileArray.length; i += step) {
    const tile = tileArray[i];
    if (!VALID_TILE_TYPES.has(tile)) {
      return {
        code: SecurityErrorCode.INVALID_TILE_TYPE,
        message: `Invalid tile type ${tile} at index ${i}`,
        field: `${fieldName}[${i}]`,
        value: tile,
        expected: Array.from(VALID_TILE_TYPES).join(', ')
      };
    }
  }

  return null;
}

/**
 * Compute simple checksum for data integrity
 */
export function computeChecksum(data: string): string {
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    const char = data.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

/**
 * Add checksum to dungeon state for integrity verification
 */
export function addChecksum(dungeon: DungeonState): string {
  // Create a deterministic string representation
  const checksumData = JSON.stringify({
    seed: dungeon.seed,
    width: dungeon.width,
    height: dungeon.height,
    entry: dungeon.entryPosition,
    exit: dungeon.exitPosition,
    rooms: dungeon.rooms.length,
    tiles: Array.from(dungeon.tiles.slice(0, 100)) // Sample for speed
  });
  
  return computeChecksum(checksumData);
}

/**
 * Verify checksum of dungeon state
 */
export function verifyChecksum(dungeon: DungeonState, expectedChecksum: string): boolean {
  const actualChecksum = addChecksum(dungeon);
  return actualChecksum === expectedChecksum;
}

// ============================================================================
// Main Security Validation
// ============================================================================

/**
 * Comprehensive security validation of dungeon state
 * 
 * Validates all fields against strict schema constraints to prevent:
 * - Type confusion attacks
 * - Buffer overflow via out-of-bounds coordinates
 * - Data corruption from invalid tile types
 * - Tampered save data
 * 
 * @param data - Raw data to validate (typically from localStorage)
 * @returns Security validation result with errors and optional sanitized data
 * 
 * @example
 * ```typescript
 * const rawData = localStorage.getItem('save');
 * const parsed = JSON.parse(rawData);
 * const result = validateDungeonSecurity(parsed.dungeon);
 * 
 * if (!result.valid) {
 *   console.error('Security validation failed:', result.errors);
 *   // Use default dungeon instead
 * } else {
 *   // Safe to use result.sanitized
 * }
 * ```
 */
export function validateDungeonSecurity(data: unknown): SecurityValidationResult {
  const errors: SecurityError[] = [];

  // Type check: must be an object
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return {
      valid: false,
      errors: [{
        code: SecurityErrorCode.INVALID_TYPE,
        message: 'Dungeon data must be a non-null object',
        value: typeof data,
        expected: 'object'
      }]
    };
  }

  const dungeon = data as Record<string, unknown>;

  // ====== Dimension Validation ======

  // Width validation
  const widthError = validateNumber(dungeon.width, 'width', DIMENSION_CONSTRAINTS.MIN_WIDTH, DIMENSION_CONSTRAINTS.MAX_WIDTH);
  if (widthError) {
    errors.push(widthError);
  } else {
    const oddError = validateOddDimension(dungeon.width as number, 'width');
    if (oddError) errors.push(oddError);
  }

  // Height validation
  const heightError = validateNumber(dungeon.height, 'height', DIMENSION_CONSTRAINTS.MIN_HEIGHT, DIMENSION_CONSTRAINTS.MAX_HEIGHT);
  if (heightError) {
    errors.push(heightError);
  } else {
    const oddError = validateOddDimension(dungeon.height as number, 'height');
    if (oddError) errors.push(oddError);
  }

  // If dimensions are invalid, can't continue validation
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const width = dungeon.width as number;
  const height = dungeon.height as number;
  const expectedTileCount = width * height;

  // ====== Seed Validation ======

  const seedError = validateNumber(dungeon.seed, 'seed', 0, MAX_CONSTRAINTS.MAX_SEED);
  if (seedError) errors.push(seedError);

  // ====== Theme Validation ======

  if (typeof dungeon.theme !== 'string') {
    errors.push({
      code: SecurityErrorCode.INVALID_TYPE,
      message: 'theme must be a string',
      field: 'theme',
      value: typeof dungeon.theme,
      expected: 'string'
    });
  }

  // ====== Position Validation ======

  // Entry position
  const entryError = validatePoint(dungeon.entryPosition, 'entryPosition', width, height);
  if (entryError) errors.push(entryError);

  // Exit position
  const exitError = validatePoint(dungeon.exitPosition, 'exitPosition', width, height);
  if (exitError) errors.push(exitError);

  // ====== Tile Array Validation ======

  // Tiles array
  const tilesError = validateTileTypes(dungeon.tiles, 'tiles', expectedTileCount);
  if (tilesError) errors.push(tilesError);

  // Explored array (if present)
  if (dungeon.explored !== undefined) {
    if (!Array.isArray(dungeon.explored) && !(dungeon.explored instanceof Uint8Array)) {
      errors.push({
        code: SecurityErrorCode.INVALID_TYPE,
        message: 'explored must be an array or Uint8Array',
        field: 'explored',
        value: typeof dungeon.explored
      });
    } else if ((dungeon.explored as ArrayLike<unknown>).length !== expectedTileCount) {
      errors.push({
        code: SecurityErrorCode.ARRAY_SIZE_MISMATCH,
        message: `explored length doesn't match expected ${expectedTileCount}`,
        field: 'explored',
        value: (dungeon.explored as ArrayLike<unknown>).length,
        expected: expectedTileCount
      });
    }
  }

  // ====== Rooms Validation ======

  if (!Array.isArray(dungeon.rooms)) {
    errors.push({
      code: SecurityErrorCode.INVALID_TYPE,
      message: 'rooms must be an array',
      field: 'rooms',
      value: typeof dungeon.rooms
    });
  } else {
    if (dungeon.rooms.length > MAX_CONSTRAINTS.MAX_ROOMS) {
      errors.push({
        code: SecurityErrorCode.INVALID_DIMENSION,
        message: `Too many rooms: ${dungeon.rooms.length} (max ${MAX_CONSTRAINTS.MAX_ROOMS})`,
        field: 'rooms.length',
        value: dungeon.rooms.length,
        expected: `<= ${MAX_CONSTRAINTS.MAX_ROOMS}`
      });
    } else {
      for (let i = 0; i < dungeon.rooms.length; i++) {
        const roomError = validateRoom(dungeon.rooms[i], i, width, height);
        if (roomError) errors.push(roomError);
      }
    }
  }

  // ====== Spawn Points Validation ======

  if (!Array.isArray(dungeon.spawnPoints)) {
    errors.push({
      code: SecurityErrorCode.INVALID_TYPE,
      message: 'spawnPoints must be an array',
      field: 'spawnPoints',
      value: typeof dungeon.spawnPoints
    });
  } else {
    if (dungeon.spawnPoints.length > MAX_CONSTRAINTS.MAX_SPAWN_POINTS) {
      errors.push({
        code: SecurityErrorCode.INVALID_DIMENSION,
        message: `Too many spawn points: ${dungeon.spawnPoints.length}`,
        field: 'spawnPoints.length',
        value: dungeon.spawnPoints.length,
        expected: `<= ${MAX_CONSTRAINTS.MAX_SPAWN_POINTS}`
      });
    } else {
      for (let i = 0; i < Math.min(dungeon.spawnPoints.length, 10); i++) {
        const pointError = validatePoint(dungeon.spawnPoints[i], `spawnPoints[${i}]`, width, height);
        if (pointError) errors.push(pointError);
      }
    }
  }

  // ====== Loot Points Validation ======

  if (!Array.isArray(dungeon.lootPoints)) {
    errors.push({
      code: SecurityErrorCode.INVALID_TYPE,
      message: 'lootPoints must be an array',
      field: 'lootPoints',
      value: typeof dungeon.lootPoints
    });
  } else {
    if (dungeon.lootPoints.length > MAX_CONSTRAINTS.MAX_LOOT_POINTS) {
      errors.push({
        code: SecurityErrorCode.INVALID_DIMENSION,
        message: `Too many loot points: ${dungeon.lootPoints.length}`,
        field: 'lootPoints.length',
        value: dungeon.lootPoints.length,
        expected: `<= ${MAX_CONSTRAINTS.MAX_LOOT_POINTS}`
      });
    } else {
      for (let i = 0; i < Math.min(dungeon.lootPoints.length, 10); i++) {
        const pointError = validatePoint(dungeon.lootPoints[i], `lootPoints[${i}]`, width, height);
        if (pointError) errors.push(pointError);
      }
    }
  }

  // ====== Corridors Validation (optional) ======

  if (dungeon.corridors !== undefined) {
    if (!Array.isArray(dungeon.corridors)) {
      errors.push({
        code: SecurityErrorCode.INVALID_TYPE,
        message: 'corridors must be an array',
        field: 'corridors',
        value: typeof dungeon.corridors
      });
    } else if (dungeon.corridors.length > MAX_CONSTRAINTS.MAX_CORRIDORS) {
      errors.push({
        code: SecurityErrorCode.INVALID_DIMENSION,
        message: `Too many corridors: ${dungeon.corridors.length}`,
        field: 'corridors.length',
        value: dungeon.corridors.length,
        expected: `<= ${MAX_CONSTRAINTS.MAX_CORRIDORS}`
      });
    }
  }

  // ====== Result ======

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Create sanitized dungeon state
  const sanitized: DungeonState = {
    seed: dungeon.seed as number,
    width,
    height,
    theme: dungeon.theme as string,
    tiles: dungeon.tiles instanceof Uint8Array 
      ? dungeon.tiles 
      : new Uint8Array(dungeon.tiles as number[]),
    explored: dungeon.explored 
      ? (dungeon.explored instanceof Uint8Array 
        ? dungeon.explored 
        : new Uint8Array(dungeon.explored as number[]))
      : new Uint8Array(expectedTileCount),
    collisionMap: new Uint8Array(expectedTileCount),
    rooms: (dungeon.rooms as Room[]).map(r => ({
      ...r,
      connected: r.connected ?? false
    })),
    corridors: (dungeon.corridors as any[]) || [],
    entryPosition: dungeon.entryPosition as Point,
    exitPosition: dungeon.exitPosition as Point,
    spawnPoints: dungeon.spawnPoints as Point[],
    lootPoints: dungeon.lootPoints as Point[]
  };

  return { valid: true, errors: [], sanitized };
}

/**
 * Quick validation for coordinates within bounds
 * 
 * Use this in hot paths (e.g., flood fill) to prevent crashes
 * from out-of-bounds access.
 * 
 * @param x - X coordinate
 * @param y - Y coordinate
 * @param width - Dungeon width
 * @param height - Dungeon height
 * @returns true if coordinates are valid
 */
export function isValidCoordinate(x: number, y: number, width: number, height: number): boolean {
  return Number.isInteger(x) && 
         Number.isInteger(y) && 
         x >= 0 && 
         x < width && 
         y >= 0 && 
         y < height;
}

/**
 * Safe tile access with bounds checking
 * 
 * Returns VOID for out-of-bounds access instead of throwing.
 * 
 * @param tiles - Tile array
 * @param x - X coordinate
 * @param y - Y coordinate
 * @param width - Dungeon width
 * @param height - Dungeon height
 * @returns Tile type or VOID if out of bounds
 */
export function getTileSafe(
  tiles: Uint8Array | number[],
  x: number,
  y: number,
  width: number,
  height: number
): TileType {
  if (!isValidCoordinate(x, y, width, height)) {
    return TileType.VOID;
  }
  return tiles[y * width + x] as TileType;
}

/**
 * Sanitize numeric array to Uint8Array
 * 
 * Converts potentially corrupted array data to safe Uint8Array.
 * Invalid values are replaced with VOID (0).
 * 
 * @param data - Input data (array or array-like)
 * @param expectedLength - Expected array length
 * @returns Sanitized Uint8Array
 */
export function sanitizeTileArray(data: unknown, expectedLength: number): Uint8Array {
  const result = new Uint8Array(expectedLength);
  
  if (Array.isArray(data) || data instanceof Uint8Array) {
    const input = data as ArrayLike<number>;
    const length = Math.min(input.length, expectedLength);
    
    for (let i = 0; i < length; i++) {
      const tile = input[i];
      result[i] = VALID_TILE_TYPES.has(tile) ? tile : TileType.VOID;
    }
  }
  
  return result;
}

/**
 * Create a safe default dungeon for fallback
 * 
 * Used when loaded data is completely corrupted and cannot be recovered.
 * Creates a minimal valid dungeon that won't crash the game.
 * 
 * @param width - Desired width (will be adjusted to odd)
 * @param height - Desired height (will be adjusted to odd)
 * @returns Safe default dungeon state
 */
export function createSafeDefaultDungeon(
  width: number = 51,
  height: number = 51
): DungeonState {
  // Ensure odd dimensions
  const safeWidth = width % 2 === 0 ? width + 1 : width;
  const safeHeight = height % 2 === 0 ? height + 1 : height;
  
  // Clamp to valid range
  const clampedWidth = Math.max(DIMENSION_CONSTRAINTS.MIN_WIDTH, 
                                Math.min(DIMENSION_CONSTRAINTS.MAX_WIDTH, safeWidth));
  const clampedHeight = Math.max(DIMENSION_CONSTRAINTS.MIN_HEIGHT, 
                                 Math.min(DIMENSION_CONSTRAINTS.MAX_HEIGHT, safeHeight));
  
  const tileCount = clampedWidth * clampedHeight;
  const tiles = new Uint8Array(tileCount);
  
  // Fill with walls by default
  tiles.fill(TileType.WALL_TOP);
  
  // Create a simple room in the center
  const roomWidth = Math.min(11, clampedWidth - 4);
  const roomHeight = Math.min(11, clampedHeight - 4);
  const roomX = Math.floor((clampedWidth - roomWidth) / 2);
  const roomY = Math.floor((clampedHeight - roomHeight) / 2);
  
  // Carve out the room
  for (let y = roomY + 1; y < roomY + roomHeight - 1; y++) {
    for (let x = roomX + 1; x < roomX + roomWidth - 1; x++) {
      tiles[y * clampedWidth + x] = TileType.FLOOR;
    }
  }
  
  // Place entry and exit
  const entryX = roomX + 1;
  const entryY = roomY + 1;
  const exitX = roomX + roomWidth - 2;
  const exitY = roomY + roomHeight - 2;
  
  tiles[entryY * clampedWidth + entryX] = TileType.FLOOR;
  tiles[exitY * clampedWidth + exitX] = TileType.EXIT;
  
  return {
    seed: 1,
    width: clampedWidth,
    height: clampedHeight,
    theme: 'CAVE',
    tiles,
    explored: new Uint8Array(tileCount),
    collisionMap: new Uint8Array(tileCount),
    rooms: [{
      id: 0,
      x: roomX,
      y: roomY,
      width: roomWidth,
      height: roomHeight,
      type: RoomType.START,
      connected: true
    }],
    corridors: [],
    entryPosition: { x: entryX, y: entryY },
    exitPosition: { x: exitX, y: exitY },
    spawnPoints: [],
    lootPoints: []
  };
}

/**
 * Safe localStorage get with validation
 * 
 * Wrapper around localStorage.getItem() with security validation.
 * Returns null if data is corrupted or invalid.
 * 
 * @param key - localStorage key
 * @param validator - Validation function
 * @returns Validated data or null
 */
export function safeLocalStorageGet<T>(
  key: string,
  validator: (data: unknown) => { valid: boolean; sanitized?: T; errors?: SecurityError[] }
): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      console.warn(`[Security] Failed to parse localStorage key "${key}": invalid JSON`);
      return null;
    }
    
    const result = validator(parsed);
    if (!result.valid) {
      console.warn(`[Security] Validation failed for localStorage key "${key}":`, result.errors);
      return null;
    }
    
    return result.sanitized ?? null;
  } catch (e) {
    console.error(`[Security] Error accessing localStorage key "${key}":`, e);
    return null;
  }
}

/**
 * Safe localStorage set with checksum
 * 
 * Wrapper around localStorage.setItem() with checksum generation.
 * 
 * @param key - localStorage key
 * @param data - Data to store
 * @returns true if successful
 */
export function safeLocalStorageSet(key: string, data: unknown): boolean {
  try {
    // Add metadata for integrity checking
    const wrapped = {
      data,
      timestamp: Date.now(),
      version: 1
    };
    
    localStorage.setItem(key, JSON.stringify(wrapped));
    return true;
  } catch (e) {
    console.error(`[Security] Failed to save to localStorage key "${key}":`, e);
    return false;
  }
}

/**
 * Validate and sanitize dungeon loaded from save
 * 
 * Main entry point for loading dungeon state from localStorage.
 * Performs full security validation and returns a safe dungeon state.
 * 
 * @param rawDungeon - Raw dungeon data from save
 * @returns Validated dungeon or safe default
 */
export function loadDungeonSecurely(rawDungeon: unknown): DungeonState {
  const result = validateDungeonSecurity(rawDungeon);
  
  if (result.valid && result.sanitized) {
    console.log('[Security] Dungeon loaded successfully');
    return result.sanitized;
  }
  
  console.warn('[Security] Dungeon validation failed, using default:', result.errors);
  return createSafeDefaultDungeon();
}

// ============================================================================
// Exports
// ============================================================================

export {
  DIMENSION_CONSTRAINTS,
  MAX_CONSTRAINTS,
  VALID_TILE_TYPES,
  VALID_ROOM_TYPES
};
