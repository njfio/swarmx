/**
 * Ninja Dungeon RL - Dungeon Module
 * 
 * Main exports for dungeon generation and utilities.
 */

export {
  generateDungeon,
  getTileAt,
  isWalkableAt,
  getTileNeighbors,
  findPath,
  DungeonGenerationError
} from './generator';

export {
  generateRooms,
  carveRoom,
  getRoomCenter,
  getRandomRoomPoint,
  roomDistance,
  findStartRoom,
  findBossRoom,
  getRoomsByDistance,
  generateSpawnPoints,
  generateLootPoints
} from './rooms';

export {
  getTileProperties,
  isWalkable,
  blocksVision,
  isDeadly,
  isClimbable,
  isWall,
  getSpriteIndex,
  getCollisionFlags,
  toIndex,
  fromIndex,
  getTile,
  setTile,
  fillRect,
  getNeighbors,
  getNeighbors8,
  countWallNeighbors,
  countWallNeighbors8,
  applyWallVariants
} from './tiles';

export {
  findPathAStar,
  hasLineOfSight,
  getRandomNearbyWalkable,
  floodFill,
  DEFAULT_PATHFINDING_CONFIG,
  PathfindingResult,
  PathfindingConfig
} from './pathfinding';

export {
  validateDungeon,
  isExitReachable,
  isPointReachable,
  getUnreachableRooms,
  getReachabilityStats,
  formatValidationResult,
  ValidationSeverity,
  ValidationErrorCode,
  DEFAULT_VALIDATION_CONFIG,
  ValidationResult,
  ValidationError,
  ValidationMetrics,
  ValidationConfig
} from './validation';
