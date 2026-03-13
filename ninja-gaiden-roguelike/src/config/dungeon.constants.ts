/**
 * Dungeon-specific constants
 * Separated to avoid Phaser initialization in tests
 */

export const DUNGEON_DEFAULTS = {
  minRooms: 5,
  maxRooms: 10,
  roomMinWidth: 6,
  roomMaxWidth: 12,
  roomMinHeight: 5,
  roomMaxHeight: 9,
  tileSize: 32,
  corridorWidth: 2,
  levelDifficultyMultiplier: 0.15,
  enemySpawnChance: 0.7,
  itemSpawnChance: 0.4,
  bossEveryNLevels: 3,
  maxGenerationAttempts: 10,
};
