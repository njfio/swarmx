/**
 * Ninja Dungeon RL - Edge Case Handler
 * 
 * Handles edge cases specified in the dungeon generation requirements:
 * - Unreachable exit detection and forced path carving
 * - Player falling off map handling
 * - AI agent stuck detection
 * - Boss room spawn validation
 * - Multiple enemy overlap resolution
 * 
 * @module dungeon/edge-cases
 */

import { DungeonState, Point, TileType, Room } from '@types/index';
import { getTile, setTile, isWall, toIndex, fromIndex } from './tiles';
import { getRoomCenter } from './rooms';
import { floodFill, findPathAStar } from './pathfinding';
import { isExitReachable, validateDungeon } from './validation';

/**
 * Edge case error for handling generation failures
 */
export class EdgeCaseError extends Error {
  public readonly edgeCase: EdgeCaseType;
  
  constructor(edgeCase: EdgeCaseType, message: string) {
    super(message);
    this.name = 'EdgeCaseError';
    this.edgeCase = edgeCase;
  }
}

/**
 * Types of edge cases that can occur
 */
export enum EdgeCaseType {
  UNREACHABLE_EXIT = 'UNREACHABLE_EXIT',
  UNREACHABLE_BOSS_ROOM = 'UNREACHABLE_BOSS_ROOM',
  PLAYER_FALL = 'PLAYER_FALL',
  AI_STUCK = 'AI_STUCK',
  ENEMY_OVERLAP = 'ENEMY_OVERLAP',
  CORRUPTED_SAVE = 'CORRUPTED_SAVE',
  LOW_PERFORMANCE = 'LOW_PERFORMANCE',
  INVENTORY_FULL = 'INVENTORY_FULL'
}

/**
 * Result of edge case handling
 */
export interface EdgeCaseResult {
  handled: boolean;
  edgeCase: EdgeCaseType;
  action: string;
  details?: string;
  modifiedDungeon?: DungeonState;
}

/**
 * AI stuck detection state
 */
export interface AIStuckDetector {
  lastPositions: Point[];
  stuckFrames: number;
  threshold: number;
  timeoutFrames: number;
}

/**
 * Create a new AI stuck detector
 */
export function createAIStuckDetector(
  threshold: number = 10,
  timeoutFrames: number = 500
): AIStuckDetector {
  return {
    lastPositions: [],
    stuckFrames: 0,
    threshold,
    timeoutFrames
  };
}

/**
 * Update AI stuck detector with new position
 * Returns true if AI is considered stuck
 */
export function updateAIStuckDetector(
  detector: AIStuckDetector,
  position: Point
): boolean {
  detector.lastPositions.push({ ...position });
  
  // Keep only last N positions
  if (detector.lastPositions.length > detector.threshold) {
    detector.lastPositions.shift();
  }
  
  // Check if AI hasn't moved significantly
  if (detector.lastPositions.length >= detector.threshold) {
    const first = detector.lastPositions[0];
    const last = detector.lastPositions[detector.lastPositions.length - 1];
    
    const distance = Math.abs(last.x - first.x) + Math.abs(last.y - first.y);
    
    if (distance < 2) {
      detector.stuckFrames++;
    } else {
      detector.stuckFrames = 0;
    }
  }
  
  return detector.stuckFrames >= detector.timeoutFrames;
}

/**
 * Reset AI stuck detector
 */
export function resetAIStuckDetector(detector: AIStuckDetector): void {
  detector.lastPositions = [];
  detector.stuckFrames = 0;
}

/**
 * Force carve a path between two points in the dungeon
 * Used when normal generation fails to connect areas
 */
export function forceCarvePath(
  dungeon: DungeonState,
  from: Point,
  to: Point
): EdgeCaseResult {
  const { tiles, width, height } = dungeon;
  let carved = 0;
  
  // Simple line carving using Bresenham's algorithm
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  
  while (true) {
    // Carve current position
    if (x0 >= 0 && x0 < width && y0 >= 0 && y0 < height) {
      if (isWall(getTile(tiles, x0, y0, width, height))) {
        setTile(tiles, x0, y0, width, height, TileType.FLOOR);
        carved++;
      }
    }
    
    // Reached destination
    if (x0 === x1 && y0 === y1) break;
    
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  
  // Verify path was carved
  const exitReachable = isExitReachable(dungeon);
  
  return {
    handled: exitReachable,
    edgeCase: EdgeCaseType.UNREACHABLE_EXIT,
    action: 'force_carve_path',
    details: `Carved ${carved} tiles from (${from.x}, ${from.y}) to (${to.x}, ${to.y})`,
    modifiedDungeon: dungeon
  };
}

/**
 * Handle unreachable exit by attempting to force-connect
 * Tries up to maxAttempts times before failing
 */
export function handleUnreachableExit(
  dungeon: DungeonState,
  maxAttempts: number = 10
): EdgeCaseResult {
  const { entryPosition, exitPosition } = dungeon;
  
  // Check if already reachable
  if (isExitReachable(dungeon)) {
    return {
      handled: true,
      edgeCase: EdgeCaseType.UNREACHABLE_EXIT,
      action: 'already_reachable',
      details: 'Exit is already reachable from entry'
    };
  }
  
  console.warn('Exit unreachable, attempting forced path carving...');
  
  // Try to carve direct path
  const result = forceCarvePath(dungeon, entryPosition, exitPosition);
  
  if (result.handled) {
    console.log('Successfully carved path to exit');
    return result;
  }
  
  // If direct path didn't work, try connecting through rooms
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Find nearest reachable room to exit
    const reachableTiles = floodFill(dungeon, entryPosition);
    const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
    
    if (bossRoom) {
      const bossCenter = getRoomCenter(bossRoom);
      const bossKey = `${bossCenter.x},${bossCenter.y}`;
      
      if (!reachableTiles.has(bossKey)) {
        // Try connecting from a reachable point to boss room
        const reachablePoints = Array.from(reachableTiles).map(key => {
          const [x, y] = key.split(',').map(Number);
          return { x, y };
        });
        
        // Find closest reachable point to boss room
        let closestPoint = reachablePoints[0];
        let closestDist = Infinity;
        
        for (const point of reachablePoints) {
          const dist = Math.abs(point.x - bossCenter.x) + Math.abs(point.y - bossCenter.y);
          if (dist < closestDist) {
            closestDist = dist;
            closestPoint = point;
          }
        }
        
        const carveResult = forceCarvePath(dungeon, closestPoint, bossCenter);
        if (carveResult.handled) {
          return carveResult;
        }
      }
    }
    
    // Update entry position slightly for next attempt
    if (attempt < maxAttempts - 1) {
      console.log(`Attempt ${attempt + 1} failed, trying alternate route...`);
    }
  }
  
  return {
    handled: false,
    edgeCase: EdgeCaseType.UNREACHABLE_EXIT,
    action: 'failed_after_max_attempts',
    details: `Failed to reach exit after ${maxAttempts} attempts`
  };
}

/**
 * Validate boss room is reachable and has valid entry/exit
 */
export function validateBossRoomAccess(dungeon: DungeonState): EdgeCaseResult {
  const bossRoom = dungeon.rooms.find(r => r.type === 'BOSS');
  
  if (!bossRoom) {
    return {
      handled: false,
      edgeCase: EdgeCaseType.UNREACHABLE_BOSS_ROOM,
      action: 'no_boss_room',
      details: 'No boss room found in dungeon'
    };
  }
  
  const bossCenter = getRoomCenter(bossRoom);
  const bossTile = getTile(
    dungeon.tiles,
    bossCenter.x,
    bossCenter.y,
    dungeon.width,
    dungeon.height
  );
  
  // Boss room center should be walkable
  if (isWall(bossTile)) {
    // Force make it walkable
    setTile(
      dungeon.tiles,
      bossCenter.x,
      bossCenter.y,
      dungeon.width,
      dungeon.height,
      TileType.FLOOR
    );
    
    return {
      handled: true,
      edgeCase: EdgeCaseType.UNREACHABLE_BOSS_ROOM,
      action: 'fixed_boss_center',
      details: 'Boss room center was a wall, converted to floor',
      modifiedDungeon: dungeon
    };
  }
  
  // Check boss room is reachable from entry
  const reachableTiles = floodFill(dungeon, dungeon.entryPosition);
  const bossKey = `${bossCenter.x},${bossCenter.y}`;
  
  if (!reachableTiles.has(bossKey)) {
    return handleUnreachableBossRoom(dungeon, bossRoom);
  }
  
  return {
    handled: true,
    edgeCase: EdgeCaseType.UNREACHABLE_BOSS_ROOM,
    action: 'validated',
    details: 'Boss room is accessible'
  };
}

/**
 * Handle unreachable boss room by carving path
 */
function handleUnreachableBossRoom(
  dungeon: DungeonState,
  bossRoom: Room
): EdgeCaseResult {
  const bossCenter = getRoomCenter(bossRoom);
  const entryPosition = dungeon.entryPosition;
  
  console.warn('Boss room unreachable, carving path...');
  
  const result = forceCarvePath(dungeon, entryPosition, bossCenter);
  
  return {
    handled: result.handled,
    edgeCase: EdgeCaseType.UNREACHABLE_BOSS_ROOM,
    action: result.handled ? 'carved_path' : 'failed',
    details: result.details,
    modifiedDungeon: dungeon
  };
}

/**
 * Find safe respawn position near a point
 * Used when player falls off map or gets stuck
 */
export function findSafeRespawnPosition(
  dungeon: DungeonState,
  nearPoint: Point,
  searchRadius: number = 10
): Point | null {
  const { tiles, width, height } = dungeon;
  
  // First try the exact point
  const tile = getTile(tiles, nearPoint.x, nearPoint.y, width, height);
  if (!isWall(tile)) {
    return nearPoint;
  }
  
  // Search in expanding rings
  for (let radius = 1; radius <= searchRadius; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        // Only check ring boundary
        if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
        
        const x = nearPoint.x + dx;
        const y = nearPoint.y + dy;
        
        if (x >= 0 && x < width && y >= 0 && y < height) {
          const checkTile = getTile(tiles, x, y, width, height);
          if (!isWall(checkTile)) {
            return { x, y };
          }
        }
      }
    }
  }
  
  // Fall back to entry position
  return dungeon.entryPosition;
}

/**
 * Handle player falling off map
 */
export function handlePlayerFall(
  dungeon: DungeonState,
  currentPosition: Point
): EdgeCaseResult {
  const { width, height } = dungeon;
  
  // Check if position is out of bounds
  const outOfBounds = 
    currentPosition.x < 0 || 
    currentPosition.x >= width ||
    currentPosition.y < 0 || 
    currentPosition.y >= height;
  
  if (outOfBounds) {
    const respawnPos = findSafeRespawnPosition(dungeon, dungeon.entryPosition);
    
    return {
      handled: true,
      edgeCase: EdgeCaseType.PLAYER_FALL,
      action: 'respawn_at_entry',
      details: `Player fell off map at (${currentPosition.x}, ${currentPosition.y}), respawned at (${respawnPos?.x}, ${respawnPos?.y})`,
      modifiedDungeon: dungeon
    };
  }
  
  return {
    handled: true,
    edgeCase: EdgeCaseType.PLAYER_FALL,
    action: 'no_action_needed',
    details: 'Player position is within bounds'
  };
}

/**
 * Check for overlapping enemy positions and resolve
 */
export function resolveEnemyOverlap(
  enemyPositions: Point[],
  minDistance: number = 1
): { positions: Point[]; resolved: number } {
  if (enemyPositions.length === 0) {
    return { positions: [], resolved: 0 };
  }
  
  const resolved = enemyPositions.map(p => ({ ...p }));
  let overlapCount = 0;
  const maxIterations = 100; // Prevent infinite loops
  let iterations = 0;
  
  while (iterations < maxIterations) {
    iterations++;
    let hadOverlap = false;
    
    for (let i = 0; i < resolved.length; i++) {
      for (let j = i + 1; j < resolved.length; j++) {
        const dist = Math.abs(resolved[i].x - resolved[j].x) + 
                     Math.abs(resolved[i].y - resolved[j].y);
        
        if (dist < minDistance) {
          hadOverlap = true;
          overlapCount++;
          
          // Calculate direction to push
          let dx = resolved[j].x - resolved[i].x;
          let dy = resolved[j].y - resolved[i].y;
          
          // If exactly overlapping, use random direction
          if (dx === 0 && dy === 0) {
            dx = iterations % 2 === 0 ? 1 : -1;
            dy = iterations % 4 < 2 ? 1 : -1;
          }
          
          // Normalize and push by minDistance
          const len = Math.sqrt(dx * dx + dy * dy) || 1;
          const pushX = Math.round((dx / len) * minDistance);
          const pushY = Math.round((dy / len) * minDistance);
          
          // Push both enemies apart
          resolved[i].x -= Math.round(pushX / 2);
          resolved[i].y -= Math.round(pushY / 2);
          resolved[j].x += Math.round(pushX / 2);
          resolved[j].y += Math.round(pushY / 2);
          
          // Ensure minimum separation
          if (pushX === 0 && pushY === 0) {
            resolved[j].x += minDistance;
          }
        }
      }
    }
    
    if (!hadOverlap) {
      break;
    }
  }
  
  return { positions: resolved, resolved: overlapCount };
}

/**
 * Handle corrupted save data
 */
export function handleCorruptedSave(
  saveData: string | null
): { recovered: boolean; data: object | null; warning: string } {
  if (!saveData) {
    return {
      recovered: false,
      data: null,
      warning: 'No save data found'
    };
  }
  
  try {
    const parsed = JSON.parse(saveData);
    
    // Basic validation
    if (!parsed.version || !parsed.session) {
      return {
        recovered: false,
        data: null,
        warning: 'Save data missing required fields'
      };
    }
    
    return {
      recovered: true,
      data: parsed,
      warning: ''
    };
  } catch (e) {
    return {
      recovered: false,
      data: null,
      warning: `Save data corrupted: ${(e as Error).message}`
    };
  }
}

/**
 * Performance optimization for low-end devices
 */
export interface PerformanceConfig {
  targetFPS: number;
  currentFPS: number;
  reducedQuality: boolean;
  maxEntities: number;
  particleEffects: boolean;
  shadowEffects: boolean;
}

/**
 * Create default performance config
 */
export function createPerformanceConfig(): PerformanceConfig {
  return {
    targetFPS: 60,
    currentFPS: 60,
    reducedQuality: false,
    maxEntities: 50,
    particleEffects: true,
    shadowEffects: true
  };
}

/**
 * Adjust performance settings based on current FPS
 */
export function adjustPerformanceSettings(
  config: PerformanceConfig,
  currentFPS: number
): PerformanceConfig {
  config.currentFPS = currentFPS;
  
  // If FPS drops below 30, reduce quality
  if (currentFPS < 30 && !config.reducedQuality) {
    config.reducedQuality = true;
    config.maxEntities = 25;
    config.particleEffects = false;
    config.shadowEffects = false;
    console.warn('Low FPS detected, reducing visual quality');
  }
  
  // If FPS recovers above 45, restore quality
  if (currentFPS > 45 && config.reducedQuality) {
    config.reducedQuality = false;
    config.maxEntities = 50;
    config.particleEffects = true;
    config.shadowEffects = true;
    console.log('FPS recovered, restoring visual quality');
  }
  
  return config;
}

/**
 * Get recommended dungeon size based on device performance
 */
export function getRecommendedDungeonSize(
  config: PerformanceConfig
): { width: number; height: number } {
  if (config.reducedQuality || config.currentFPS < 40) {
    return { width: 41, height: 41 }; // Minimum playable size
  }
  
  if (config.currentFPS >= 55) {
    return { width: 81, height: 81 }; // Large dungeons for good hardware
  }
  
  return { width: 51, height: 51 }; // Standard size
}

/**
 * Comprehensive edge case validation
 * Runs all edge case checks on a dungeon
 */
export function validateAllEdgeCases(dungeon: DungeonState): EdgeCaseResult[] {
  const results: EdgeCaseResult[] = [];
  
  // Check exit reachability
  if (!isExitReachable(dungeon)) {
    const exitResult = handleUnreachableExit(dungeon);
    results.push(exitResult);
  }
  
  // Check boss room access
  const bossResult = validateBossRoomAccess(dungeon);
  if (!bossResult.handled || bossResult.action !== 'validated') {
    results.push(bossResult);
  }
  
  // Check for isolated rooms
  const validationResult = validateDungeon(dungeon);
  if (validationResult.errors.some(e => e.message.includes('not reachable'))) {
    results.push({
      handled: false,
      edgeCase: EdgeCaseType.UNREACHABLE_EXIT,
      action: 'isolated_rooms_detected',
      details: `${validationResult.errors.filter(e => e.message.includes('not reachable')).length} unreachable areas found`
    });
  }
  
  return results;
}
