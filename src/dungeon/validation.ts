/**
 * Ninja Dungeon RL - Dungeon Validation Module
 * 
 * Comprehensive dungeon validation for ensuring playability. This module
 * validates that generated dungeons are fully playable by checking:
 * - Entry and exit positions are on walkable tiles
 * - Exit is reachable from entry (critical for level completion)
 * - All rooms are connected (no isolated areas)
 * - Spawn points are reachable (enemies can reach player)
 * - Loot points are reachable (items can be collected)
 * - Boss rooms have valid entry/exit paths
 * 
 * ============================================================================
 * VALIDATION PHILOSOPHY
 * ============================================================================
 * 
 * Dungeon validation is critical for ensuring a good player experience.
 * A dungeon where the exit is unreachable or rooms are isolated would
 * create frustration and break the game. This module catches these issues
 * before the dungeon is used for gameplay.
 * 
 * The validation uses flood fill to determine reachability, which is the
 * gold standard for connectivity checking in tile-based games. It's
 * efficient (O(n) where n is the number of walkable tiles) and reliable.
 * 
 * ============================================================================
 * VALIDATION LEVELS
 * ============================================================================
 * 
 * - **Strict**: All checks must pass. Used for production gameplay.
 * - **Lenient**: Only critical checks (entry→exit reachability) must pass.
 *   Used when generating fallback dungeons or during development.
 * 
 * ============================================================================
 * EDGE CASES HANDLED
 * ============================================================================
 * 
 * - Entry/exit on same tile (valid but unusual)
 * - Dungeon with only one room (valid for testing)
 * - Partial connectivity (some rooms reachable, others not)
 * - Spawn points in walls (should not happen but checked anyway)
 * - Very small dungeons (minimum 21x21 per spec)
 * 
 * @module dungeon/validation
 * 
 * @example
 * ```typescript
 * import { validateDungeon, ValidationResult } from '@dungeon/validation';
 * 
 * const dungeon = generateDungeon({ width: 51, height: 51 });
 * const result: ValidationResult = validateDungeon(dungeon);
 * 
 * if (!result.valid) {
 *   console.error('Validation failed:', result.errors);
 *   console.warn('Warnings:', result.warnings);
 * }
 * 
 * console.log('Walkable area:', result.metrics.walkablePercentage.toFixed(1) + '%');
 * console.log('Connected rooms:', result.metrics.connectedRooms);
 * ```
 */

import {
  DungeonState,
  Point,
  TileType
} from '@types/index';
import { getTile, isWall, toIndex, fromIndex } from './tiles';
import { floodFill } from './pathfinding';
import { getRoomCenter } from './rooms';

// ============================================================================
// Types
// ============================================================================

/**
 * Validation error severity
 * - CRITICAL: Dungeon is unplayable
 * - ERROR: Dungeon has significant issues but may be playable
 * - WARNING: Dungeon has minor issues that don't affect playability
 */
export enum ValidationSeverity {
  CRITICAL = 'CRITICAL',
  ERROR = 'ERROR',
  WARNING = 'WARNING'
}

/**
 * Specific validation error codes
 */
export enum ValidationErrorCode {
  ENTRY_ON_WALL = 'ENTRY_ON_WALL',
  EXIT_ON_WALL = 'EXIT_ON_WALL',
  EXIT_UNREACHABLE = 'EXIT_UNREACHABLE',
  ROOM_ISOLATED = 'ROOM_ISOLATED',
  SPAWN_UNREACHABLE = 'SPAWN_UNREACHABLE',
  LOOT_UNREACHABLE = 'LOOT_UNREACHABLE',
  BOSS_ROOM_UNREACHABLE = 'BOSS_ROOM_UNREACHABLE',
  NO_WALKABLE_TILES = 'NO_WALKABLE_TILES',
  ENTRY_EXIT_SAME = 'ENTRY_EXIT_SAME',
  LOW_WALKABLE_AREA = 'LOW_WALKABLE_AREA'
}

/**
 * Individual validation error
 */
export interface ValidationError {
  code: ValidationErrorCode;
  severity: ValidationSeverity;
  message: string;
  position?: Point;  // Location of the issue, if applicable
  roomId?: number;   // Room ID if issue is room-specific
}

/**
 * Validation metrics for analysis and debugging
 */
export interface ValidationMetrics {
  /** Total number of walkable tiles */
  walkableTiles: number;
  
  /** Percentage of dungeon that is walkable (0-100) */
  walkablePercentage: number;
  
  /** Total number of rooms */
  totalRooms: number;
  
  /** Number of rooms reachable from entry */
  connectedRooms: number;
  
  /** Percentage of rooms that are connected (0-100) */
  connectedRoomPercentage: number;
  
  /** Number of spawn points reachable from entry */
  reachableSpawnPoints: number;
  
  /** Total number of spawn points */
  totalSpawnPoints: number;
  
  /** Number of loot points reachable from entry */
  reachableLootPoints: number;
  
  /** Total number of loot points */
  totalLootPoints: number;
  
  /** Manhattan distance from entry to exit */
  entryToExitDistance: number;
  
  /** Number of tiles in flood fill from entry */
  floodFillSize: number;
  
  /** Validation time in milliseconds */
  validationTimeMs: number;
}

/**
 * Complete validation result
 */
export interface ValidationResult {
  /** Whether the dungeon is valid for gameplay */
  valid: boolean;
  
  /** Whether the dungeon is strictly valid (all checks pass) */
  strictValid: boolean;
  
  /** List of validation errors and warnings */
  errors: ValidationError[];
  
  /** List of non-critical warnings */
  warnings: ValidationError[];
  
  /** Validation metrics */
  metrics: ValidationMetrics;
}

/**
 * Validation configuration options
 */
export interface ValidationConfig {
  /** Require all rooms to be connected (strict mode) */
  requireAllRoomsConnected: boolean;
  
  /** Require all spawn points to be reachable */
  requireSpawnPointsReachable: boolean;
  
  /** Require all loot points to be reachable */
  requireLootPointsReachable: boolean;
  
  /** Minimum walkable area percentage (0-100) */
  minWalkablePercentage: number;
  
  /** Warn if entry and exit are on same tile */
  warnOnSameEntryExit: boolean;
}

/**
 * Default validation configuration
 */
export const DEFAULT_VALIDATION_CONFIG: ValidationConfig = {
  requireAllRoomsConnected: true,
  requireSpawnPointsReachable: true,
  requireLootPointsReachable: false,  // Loot in unreachable areas is acceptable
  minWalkablePercentage: 15,          // At least 15% walkable
  warnOnSameEntryExit: true
};

// ============================================================================
// Core Validation Functions
// ============================================================================

/**
 * Validate a dungeon for playability
 * 
 * Performs comprehensive validation of a generated dungeon to ensure it's
 * fully playable. This is the main entry point for dungeon validation.
 * 
 * Validation checks (in order):
 * 1. Entry position is on a walkable tile
 * 2. Exit position is on a walkable tile
 * 3. Exit is reachable from entry via flood fill
 * 4. All rooms are reachable from entry (if configured)
 * 5. Spawn points are reachable (if configured)
 * 6. Loot points are reachable (if configured)
 * 7. Walkable area percentage meets minimum threshold
 * 
 * Performance: Typically < 5ms for 100x100 dungeon
 * 
 * @param dungeon - The dungeon state to validate
 * @param config - Validation configuration (optional, uses defaults)
 * @returns Complete validation result with errors, warnings, and metrics
 * 
 * @example
 * ```typescript
 * const dungeon = generateDungeon({ width: 51, height: 51 });
 * const result = validateDungeon(dungeon);
 * 
 * if (!result.valid) {
 *   // Dungeon is not playable
 *   for (const error of result.errors) {
 *     console.error(`[${error.severity}] ${error.code}: ${error.message}`);
 *   }
 * }
 * ```
 */
export function validateDungeon(
  dungeon: DungeonState,
  config: Partial<ValidationConfig> = {}
): ValidationResult {
  const startTime = performance.now();
  const finalConfig: ValidationConfig = { ...DEFAULT_VALIDATION_CONFIG, ...config };
  
  const errors: ValidationError[] = [];
  const warnings: ValidationError[] = [];
  
  // Calculate walkable area and perform flood fill from entry
  const walkableTiles = countWalkableTiles(dungeon);
  const walkablePercentage = (walkableTiles / (dungeon.width * dungeon.height)) * 100;
  
  // Perform flood fill from entry position
  const reachableTiles = floodFill(dungeon, dungeon.entryPosition);
  const floodFillSize = reachableTiles.size;
  
  // Check 1: Entry position is walkable
  const entryTile = getTile(
    dungeon.tiles,
    dungeon.entryPosition.x,
    dungeon.entryPosition.y,
    dungeon.width,
    dungeon.height
  );
  
  if (isWall(entryTile)) {
    errors.push({
      code: ValidationErrorCode.ENTRY_ON_WALL,
      severity: ValidationSeverity.CRITICAL,
      message: `Entry position (${dungeon.entryPosition.x}, ${dungeon.entryPosition.y}) is on a wall tile`,
      position: dungeon.entryPosition
    });
  }
  
  // Check 2: Exit position is walkable
  const exitTile = getTile(
    dungeon.tiles,
    dungeon.exitPosition.x,
    dungeon.exitPosition.y,
    dungeon.width,
    dungeon.height
  );
  
  if (isWall(exitTile)) {
    errors.push({
      code: ValidationErrorCode.EXIT_ON_WALL,
      severity: ValidationSeverity.CRITICAL,
      message: `Exit position (${dungeon.exitPosition.x}, ${dungeon.exitPosition.y}) is on a wall tile`,
      position: dungeon.exitPosition
    });
  }
  
  // Check 3: Exit is reachable from entry
  const exitKey = `${dungeon.exitPosition.x},${dungeon.exitPosition.y}`;
  const exitReachable = reachableTiles.has(exitKey);
  
  if (!exitReachable) {
    errors.push({
      code: ValidationErrorCode.EXIT_UNREACHABLE,
      severity: ValidationSeverity.CRITICAL,
      message: `Exit at (${dungeon.exitPosition.x}, ${dungeon.exitPosition.y}) is not reachable from entry at (${dungeon.entryPosition.x}, ${dungeon.entryPosition.y})`,
      position: dungeon.exitPosition
    });
  }
  
  // Check 4: All rooms are connected (if configured)
  let connectedRooms = 0;
  const roomReachability = new Map<number, boolean>();
  
  for (const room of dungeon.rooms) {
    const center = getRoomCenter(room);
    const centerKey = `${center.x},${center.y}`;
    const isReachable = reachableTiles.has(centerKey);
    
    roomReachability.set(room.id, isReachable);
    
    if (isReachable) {
      connectedRooms++;
    } else if (finalConfig.requireAllRoomsConnected) {
      errors.push({
        code: ValidationErrorCode.ROOM_ISOLATED,
        severity: ValidationSeverity.ERROR,
        message: `Room ${room.id} (${room.type}) at (${room.x}, ${room.y}) is not reachable from entry`,
        roomId: room.id
      });
    }
  }
  
  // Check 5: Boss room is specifically reachable (critical for level completion)
  const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
  if (bossRoom && !roomReachability.get(bossRoom.id)) {
    errors.push({
      code: ValidationErrorCode.BOSS_ROOM_UNREACHABLE,
      severity: ValidationSeverity.CRITICAL,
      message: `Boss room at (${bossRoom.x}, ${bossRoom.y}) is not reachable - level cannot be completed`,
      roomId: bossRoom.id
    });
  }
  
  // Check 6: Spawn points reachability
  let reachableSpawnPoints = 0;
  const unreachableSpawnPoints: Point[] = [];
  
  for (const spawn of dungeon.spawnPoints) {
    const spawnKey = `${spawn.x},${spawn.y}`;
    if (reachableTiles.has(spawnKey)) {
      reachableSpawnPoints++;
    } else {
      unreachableSpawnPoints.push(spawn);
      if (finalConfig.requireSpawnPointsReachable) {
        warnings.push({
          code: ValidationErrorCode.SPAWN_UNREACHABLE,
          severity: ValidationSeverity.WARNING,
          message: `Spawn point at (${spawn.x}, ${spawn.y}) is not reachable from entry`,
          position: spawn
        });
      }
    }
  }
  
  // Check 7: Loot points reachability
  let reachableLootPoints = 0;
  
  for (const loot of dungeon.lootPoints) {
    const lootKey = `${loot.x},${loot.y}`;
    if (reachableTiles.has(lootKey)) {
      reachableLootPoints++;
    } else if (finalConfig.requireLootPointsReachable) {
      warnings.push({
        code: ValidationErrorCode.LOOT_UNREACHABLE,
        severity: ValidationSeverity.WARNING,
        message: `Loot point at (${loot.x}, ${loot.y}) is not reachable from entry`,
        position: loot
      });
    }
  }
  
  // Check 8: Walkable area percentage
  if (walkablePercentage < finalConfig.minWalkablePercentage) {
    warnings.push({
      code: ValidationErrorCode.LOW_WALKABLE_AREA,
      severity: ValidationSeverity.WARNING,
      message: `Walkable area (${walkablePercentage.toFixed(1)}%) is below minimum (${finalConfig.minWalkablePercentage}%)`
    });
  }
  
  // Check 9: Entry and exit on same tile (unusual but not invalid)
  if (finalConfig.warnOnSameEntryExit &&
      dungeon.entryPosition.x === dungeon.exitPosition.x &&
      dungeon.entryPosition.y === dungeon.exitPosition.y) {
    warnings.push({
      code: ValidationErrorCode.ENTRY_EXIT_SAME,
      severity: ValidationSeverity.WARNING,
      message: 'Entry and exit positions are on the same tile',
      position: dungeon.entryPosition
    });
  }
  
  // Calculate entry to exit distance
  const entryToExitDistance = Math.abs(dungeon.exitPosition.x - dungeon.entryPosition.x) +
                              Math.abs(dungeon.exitPosition.y - dungeon.entryPosition.y);
  
  const endTime = performance.now();
  
  // Determine overall validity
  const hasCriticalErrors = errors.some(e => e.severity === ValidationSeverity.CRITICAL);
  const hasErrors = errors.length > 0;
  
  return {
    valid: !hasCriticalErrors,
    strictValid: !hasErrors && warnings.length === 0,
    errors,
    warnings,
    metrics: {
      walkableTiles,
      walkablePercentage,
      totalRooms: dungeon.rooms.length,
      connectedRooms,
      connectedRoomPercentage: dungeon.rooms.length > 0 
        ? (connectedRooms / dungeon.rooms.length) * 100 
        : 100,
      reachableSpawnPoints,
      totalSpawnPoints: dungeon.spawnPoints.length,
      reachableLootPoints,
      totalLootPoints: dungeon.lootPoints.length,
      entryToExitDistance,
      floodFillSize,
      validationTimeMs: endTime - startTime
    }
  };
}

/**
 * Quick validation check - only verifies exit reachability
 * 
 * A faster validation that only checks the critical requirement:
 * can the player reach the exit from the entry point?
 * 
 * This is used during dungeon generation retry loops where we need
 * fast validation to avoid performance issues.
 * 
 * @param dungeon - The dungeon state to validate
 * @returns true if exit is reachable from entry
 * 
 * @example
 * ```typescript
 * // In generation retry loop
 * for (let attempt = 0; attempt < maxAttempts; attempt++) {
 *   const dungeon = generateDungeonInternal(...);
 *   if (isExitReachable(dungeon)) {
 *     return dungeon;
 *   }
 * }
 * ```
 */
export function isExitReachable(dungeon: DungeonState): boolean {
  const { entryPosition, exitPosition, tiles, width, height } = dungeon;
  
  // Quick check: both positions should be walkable
  const startTile = getTile(tiles, entryPosition.x, entryPosition.y, width, height);
  const exitTile = getTile(tiles, exitPosition.x, exitPosition.y, width, height);
  
  if (isWall(startTile) || isWall(exitTile)) {
    return false;
  }
  
  // Flood fill from start to check reachability
  const reachableTiles = floodFill(dungeon, entryPosition);
  const exitKey = `${exitPosition.x},${exitPosition.y}`;
  
  return reachableTiles.has(exitKey);
}

/**
 * Check if a specific point is reachable from entry
 * 
 * Useful for checking if a specific tile (spawn point, loot point, etc.)
 * is reachable from the dungeon entry.
 * 
 * @param dungeon - The dungeon state
 * @param point - The point to check reachability for
 * @param reachableTiles - Pre-computed flood fill result (optional, computed if not provided)
 * @returns true if the point is reachable from entry
 * 
 * @example
 * ```typescript
 * const dungeon = generateDungeon();
 * const bossCenter = getRoomCenter(bossRoom);
 * 
 * if (isPointReachable(dungeon, bossCenter)) {
 *   console.log('Boss room is reachable!');
 * }
 * ```
 */
export function isPointReachable(
  dungeon: DungeonState,
  point: Point,
  reachableTiles?: Set<string>
): boolean {
  // If no pre-computed flood fill, compute it
  const tiles = reachableTiles || floodFill(dungeon, dungeon.entryPosition);
  const key = `${point.x},${point.y}`;
  
  return tiles.has(key);
}

/**
 * Get all unreachable rooms from entry
 * 
 * Returns a list of rooms that cannot be reached from the entry point.
 * This is useful for debugging dungeon generation issues.
 * 
 * @param dungeon - The dungeon state
 * @param reachableTiles - Pre-computed flood fill result (optional)
 * @returns Array of unreachable rooms
 * 
 * @example
 * ```typescript
 * const dungeon = generateDungeon();
 * const unreachable = getUnreachableRooms(dungeon);
 * 
 * if (unreachable.length > 0) {
 *   console.warn(`${unreachable.length} rooms are unreachable!`);
 *   for (const room of unreachable) {
 *     console.log(`  Room ${room.id} (${room.type})`);
 *   }
 * }
 * ```
 */
export function getUnreachableRooms(
  dungeon: DungeonState,
  reachableTiles?: Set<string>
): Array<{ room: typeof dungeon.rooms[0]; center: Point }> {
  const tiles = reachableTiles || floodFill(dungeon, dungeon.entryPosition);
  const unreachable: Array<{ room: typeof dungeon.rooms[0]; center: Point }> = [];
  
  for (const room of dungeon.rooms) {
    const center = getRoomCenter(room);
    const centerKey = `${center.x},${center.y}`;
    
    if (!tiles.has(centerKey)) {
      unreachable.push({ room, center });
    }
  }
  
  return unreachable;
}

/**
 * Get reachability statistics for a dungeon
 * 
 * Returns detailed statistics about what percentage of the dungeon
 * is reachable from the entry point.
 * 
 * @param dungeon - The dungeon state
 * @returns Reachability statistics
 * 
 * @example
 * ```typescript
 * const stats = getReachabilityStats(dungeon);
 * console.log(`${stats.reachablePercentage.toFixed(1)}% of dungeon is reachable`);
 * console.log(`${stats.connectedRooms}/${stats.totalRooms} rooms connected`);
 * ```
 */
export function getReachabilityStats(dungeon: DungeonState): {
  reachableTiles: number;
  totalWalkableTiles: number;
  reachablePercentage: number;
  connectedRooms: number;
  totalRooms: number;
  connectedRoomPercentage: number;
  reachableSpawnPoints: number;
  totalSpawnPoints: number;
  reachableLootPoints: number;
  totalLootPoints: number;
} {
  const walkableTiles = countWalkableTiles(dungeon);
  const reachableTiles = floodFill(dungeon, dungeon.entryPosition);
  const reachableCount = reachableTiles.size;
  
  let connectedRooms = 0;
  for (const room of dungeon.rooms) {
    const center = getRoomCenter(room);
    const centerKey = `${center.x},${center.y}`;
    if (reachableTiles.has(centerKey)) {
      connectedRooms++;
    }
  }
  
  let reachableSpawnPoints = 0;
  for (const spawn of dungeon.spawnPoints) {
    const spawnKey = `${spawn.x},${spawn.y}`;
    if (reachableTiles.has(spawnKey)) {
      reachableSpawnPoints++;
    }
  }
  
  let reachableLootPoints = 0;
  for (const loot of dungeon.lootPoints) {
    const lootKey = `${loot.x},${loot.y}`;
    if (reachableTiles.has(lootKey)) {
      reachableLootPoints++;
    }
  }
  
  return {
    reachableTiles: reachableCount,
    totalWalkableTiles: walkableTiles,
    reachablePercentage: walkableTiles > 0 ? (reachableCount / walkableTiles) * 100 : 0,
    connectedRooms,
    totalRooms: dungeon.rooms.length,
    connectedRoomPercentage: dungeon.rooms.length > 0 
      ? (connectedRooms / dungeon.rooms.length) * 100 
      : 100,
    reachableSpawnPoints,
    totalSpawnPoints: dungeon.spawnPoints.length,
    reachableLootPoints,
    totalLootPoints: dungeon.lootPoints.length
  };
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Count the total number of walkable tiles in a dungeon
 * 
 * @param dungeon - The dungeon state
 * @returns Number of walkable tiles
 * @internal
 */
function countWalkableTiles(dungeon: DungeonState): number {
  let count = 0;
  const { tiles, width, height } = dungeon;
  
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = getTile(tiles, x, y, width, height);
      if (!isWall(tile)) {
        count++;
      }
    }
  }
  
  return count;
}

/**
 * Format validation result as a human-readable string
 * 
 * Useful for logging and debugging.
 * 
 * @param result - The validation result to format
 * @returns Formatted string representation
 * 
 * @example
 * ```typescript
 * const result = validateDungeon(dungeon);
 * console.log(formatValidationResult(result));
 * ```
 */
export function formatValidationResult(result: ValidationResult): string {
  const lines: string[] = [];
  
  lines.push('=== Dungeon Validation Result ===');
  lines.push(`Status: ${result.valid ? 'VALID' : 'INVALID'} (Strict: ${result.strictValid ? 'PASS' : 'FAIL'})`);
  lines.push('');
  
  lines.push('--- Metrics ---');
  lines.push(`Walkable tiles: ${result.metrics.walkableTiles} (${result.metrics.walkablePercentage.toFixed(1)}%)`);
  lines.push(`Connected rooms: ${result.metrics.connectedRooms}/${result.metrics.totalRooms} (${result.metrics.connectedRoomPercentage.toFixed(1)}%)`);
  lines.push(`Reachable spawn points: ${result.metrics.reachableSpawnPoints}/${result.metrics.totalSpawnPoints}`);
  lines.push(`Reachable loot points: ${result.metrics.reachableLootPoints}/${result.metrics.totalLootPoints}`);
  lines.push(`Entry to exit distance: ${result.metrics.entryToExitDistance} tiles`);
  lines.push(`Flood fill size: ${result.metrics.floodFillSize} tiles`);
  lines.push(`Validation time: ${result.metrics.validationTimeMs.toFixed(2)}ms`);
  
  if (result.errors.length > 0) {
    lines.push('');
    lines.push('--- Errors ---');
    for (const error of result.errors) {
      const posStr = error.position ? ` at (${error.position.x}, ${error.position.y})` : '';
      const roomStr = error.roomId !== undefined ? ` [Room ${error.roomId}]` : '';
      lines.push(`[${error.severity}] ${error.code}${posStr}${roomStr}: ${error.message}`);
    }
  }
  
  if (result.warnings.length > 0) {
    lines.push('');
    lines.push('--- Warnings ---');
    for (const warning of result.warnings) {
      const posStr = warning.position ? ` at (${warning.position.x}, ${warning.position.y})` : '';
      lines.push(`[${warning.severity}] ${warning.code}${posStr}: ${warning.message}`);
    }
  }
  
  return lines.join('\n');
}
