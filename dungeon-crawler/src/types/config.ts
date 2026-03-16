// Configuration interfaces

export interface GameConfig {
  width: number;
  height: number;
  tileSize: number;
  dungeonLevel: number;
  aiEnabled: boolean;
  trainingMode: boolean;
  debugMode: boolean;
  soundEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
}

export interface DungeonConfig {
  minRooms: number;
  maxRooms: number;
  minRoomWidth: number;
  maxRoomWidth: number;
  minRoomHeight: number;
  maxRoomHeight: number;
  corridorWidth: number;
  treasureRoomChance: number;
  secretRoomChance: number;
  maxRetries: number;
}

export interface EnemyConfig {
  type: string;
  health: number;
  damage: number;
  moveSpeed: number;
  detectionRange: number;
  attackRange: number;
  attackCooldown: number;
  spawnWeight: number;
  lootTable: LootConfig[];
}

export interface LootConfig {
  itemType: string;
  dropChance: number;
  minQuantity: number;
  maxQuantity: number;
}

export interface PlayerConfig {
  initialHealth: number;
  moveSpeed: number;
  meleeDamage: number;
  meleeRange: number;
  meleeCooldown: number;
  rangedDamage: number;
  rangedRange: number;
  rangedCooldown: number;
  initialShurikens: number;
  maxInventorySize: number;
  invincibilityDuration: number;
}

export interface CombatConfig {
  criticalChance: number;
  criticalMultiplier: number;
  knockbackForce: number;
  projectileSpeed: number;
  maxProjectiles: number;
}

export interface AIConfig {
  learningRate: number;
  discountFactor: number;
  explorationRate: number;
  explorationDecay: number;
  minExplorationRate: number;
  batchSize: number;
  memorySize: number;
  targetUpdateFrequency: number;
  hiddenLayers: number[];
  observationRadius: number;
  episodeTimeout: number;
  stuckTimeout: number;
}

export interface RewardConfig {
  killReward: number;
  damageReward: number;
  itemReward: number;
  roomReward: number;
  bossReward: number;
  deathReward: number;
  timePenalty: number;
  stuckPenalty: number;
  explorationReward: number;
}

export interface DifficultyConfig {
  level: number;
  enemyHealthMultiplier: number;
  enemyDamageMultiplier: number;
  enemySpeedMultiplier: number;
  enemyCountMultiplier: number;
  itemSpawnMultiplier: number;
  bossHealthMultiplier: number;
}

// Default configurations

export const DEFAULT_GAME_CONFIG: GameConfig = {
  width: 800,
  height: 600,
  tileSize: 32,
  dungeonLevel: 1,
  aiEnabled: false,
  trainingMode: false,
  debugMode: false,
  soundEnabled: true,
  musicVolume: 0.5,
  sfxVolume: 0.7,
};

export const DEFAULT_DUNGEON_CONFIG: DungeonConfig = {
  minRooms: 5,
  maxRooms: 10,
  minRoomWidth: 4,
  maxRoomWidth: 8,
  minRoomHeight: 4,
  maxRoomHeight: 8,
  corridorWidth: 1,
  treasureRoomChance: 0.2,
  secretRoomChance: 0.1,
  maxRetries: 10,
};

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  initialHealth: 100,
  moveSpeed: 150,
  meleeDamage: 25,
  meleeRange: 40,
  meleeCooldown: 300,
  rangedDamage: 15,
  rangedRange: 200,
  rangedCooldown: 200,
  initialShurikens: 10,
  maxInventorySize: 8,
  invincibilityDuration: 500,
};

export const DEFAULT_AI_CONFIG: AIConfig = {
  learningRate: 0.001,
  discountFactor: 0.99,
  explorationRate: 1.0,
  explorationDecay: 0.995,
  minExplorationRate: 0.01,
  batchSize: 32,
  memorySize: 10000,
  targetUpdateFrequency: 100,
  hiddenLayers: [128, 64],
  observationRadius: 8,
  episodeTimeout: 300000,
  stuckTimeout: 5000,
};

export const DEFAULT_REWARD_CONFIG: RewardConfig = {
  killReward: 0.5,
  damageReward: -0.1,
  itemReward: 0.3,
  roomReward: 0.1,
  bossReward: 1.0,
  deathReward: -1.0,
  timePenalty: -0.001,
  stuckPenalty: -0.5,
  explorationReward: 0.05,
};
