/**
 * Ninja Dungeon RL - Utilities Module
 * 
 * Utility functions and performance optimizations for the game.
 */

// Quadtree spatial partitioning
export {
  Quadtree,
  Bounds,
  QuadtreeObject,
  QuadtreeConfig,
  QuadtreeStats,
  createDungeonQuadtree,
  checkCollision,
  getDistance,
  getManhattanDistance
} from './quadtree';

// Object pooling
export {
  ObjectPool,
  Poolable,
  PoolConfig,
  PoolStats,
  Projectile,
  Particle,
  DamageNumber,
  PoolManager,
  poolManager,
  initializeDefaultPools
} from './object-pool';

// Performance management
export {
  PerformanceManager,
  QualityLevel,
  QualitySettings,
  SystemBudget,
  PerformanceMetrics,
  PerformanceConfig,
  performanceManager,
  initializePerformanceMonitoring,
  trackPerformance,
  withPerformanceTracking
} from './performance-manager';

// Edge case handlers
export {
  AIStuckDetector,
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
} from './edge-case-handlers';
