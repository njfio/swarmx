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

export {
  EdgeCaseType,
  EdgeCaseError,
  EdgeCaseResult,
  AIStuckDetector,
  PerformanceConfig,
  createAIStuckDetector,
  updateAIStuckDetector,
  resetAIStuckDetector,
  forceCarvePath,
  handleUnreachableExit,
  validateBossRoomAccess,
  findSafeRespawnPosition,
  handlePlayerFall,
  resolveEnemyOverlap,
  handleCorruptedSave,
  createPerformanceConfig,
  adjustPerformanceSettings,
  getRecommendedDungeonSize,
  validateAllEdgeCases
} from './edge-cases';

export {
  validateRuleset,
  validateCritical,
  getValidationReport,
  formatRulesetJSON,
  RuleSeverity,
  RuleResult,
  RulesetResult
} from './validation-rules';

export {
  benchmarkFloodFill,
  benchmarkValidation,
  benchmarkGenerationPipeline,
  testReachabilityAcrossSeeds,
  stressTest,
  runFullBenchmarkSuite,
  demoValidation,
  BenchmarkResult,
  BenchmarkSuite,
  ReachabilityTestResult
} from './validation-benchmark';

export {
  PathCache,
  getPathCache,
  resetPathCache,
  DEFAULT_PATH_CACHE_CONFIG,
  PathCacheConfig,
  CacheStats
} from './path-cache';

export {
  SpatialHashGrid,
  TileSpatialGrid,
  getSpatialGrid,
  resetSpatialGrid,
  DEFAULT_SPATIAL_HASH_CONFIG,
  SpatialHashConfig,
  SpatialHashStats,
  SpatialEntity
} from './spatial-hash';

export {
  ValidationCache,
  getValidationCache,
  resetValidationCache,
  validateDungeonCached,
  DEFAULT_VALIDATION_CACHE_CONFIG,
  ValidationCacheConfig,
  ValidationCacheStats
} from './validation-cache';

export {
  validateDungeonSecurity,
  computeChecksum,
  addChecksum,
  verifyChecksum,
  isValidCoordinate,
  getTileSafe,
  sanitizeTileArray,
  createSafeDefaultDungeon,
  safeLocalStorageGet,
  safeLocalStorageSet,
  loadDungeonSecurely,
  DIMENSION_CONSTRAINTS,
  MAX_CONSTRAINTS,
  VALID_TILE_TYPES,
  VALID_ROOM_TYPES,
  SecurityErrorCode,
  SecurityError,
  SecurityValidationResult
} from './security-validator';
