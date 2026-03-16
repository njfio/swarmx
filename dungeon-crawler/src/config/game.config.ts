// Game constants and configuration

export const GAME_CONSTANTS = {
  // Display
  TILE_SIZE: 32,
  GAME_WIDTH: 800,
  GAME_HEIGHT: 600,
  
  // Player
  PLAYER_SPEED: 150,
  PLAYER_INITIAL_HEALTH: 100,
  PLAYER_MELEE_DAMAGE: 25,
  PLAYER_MELEE_RANGE: 40,
  PLAYER_MELEE_COOLDOWN: 300,
  PLAYER_RANGED_DAMAGE: 15,
  PLAYER_RANGED_RANGE: 200,
  PLAYER_RANGED_COOLDOWN: 200,
  PLAYER_INITIAL_SHURIKENS: 10,
  PLAYER_MAX_INVENTORY: 8,
  PLAYER_INVINCIBILITY_DURATION: 500,
  
  // Projectiles
  SHURIKEN_SPEED: 300,
  FIREBALL_SPEED: 200,
  MAX_PROJECTILES: 50,
  
  // Combat
  CRITICAL_CHANCE: 0.1,
  CRITICAL_MULTIPLIER: 2.0,
  KNOCKBACK_FORCE: 100,
  
  // Dungeon
  MIN_ROOMS: 5,
  MAX_ROOMS: 10,
  MIN_ROOM_SIZE: 4,
  MAX_ROOM_SIZE: 8,
  CORRIDOR_WIDTH: 1,
  TREASURE_ROOM_CHANCE: 0.2,
  SECRET_ROOM_CHANCE: 0.1,
  
  // Enemies
  SLIME_HEALTH: 30,
  SLIME_DAMAGE: 10,
  SLIME_SPEED: 60,
  SLIME_DETECTION_RANGE: 150,
  SLIME_ATTACK_RANGE: 30,
  
  SKELETON_HEALTH: 50,
  SKELETON_DAMAGE: 15,
  SKELETON_SPEED: 80,
  SKELETON_DETECTION_RANGE: 200,
  SKELETON_ATTACK_RANGE: 40,
  
  DEMON_HEALTH: 80,
  DEMON_DAMAGE: 25,
  DEMON_SPEED: 100,
  DEMON_DETECTION_RANGE: 250,
  DEMON_ATTACK_RANGE: 50,
  
  BOSS_HEALTH: 300,
  BOSS_DAMAGE: 40,
  BOSS_SPEED: 70,
  BOSS_DETECTION_RANGE: 300,
  BOSS_ATTACK_RANGE: 60,
  
  // Items
  HEALTH_POTION_HEAL: 30,
  SHURIKEN_PACK_AMOUNT: 5,
  POWER_UP_DURATION: 10000,
  SPEED_BOOST_MULTIPLIER: 1.5,
  
  // Physics
  GRAVITY: 0, // Top-down game
  FRICTION: 0.85,
  
  // Performance
  MAX_PARTICLES: 100,
  MAX_ENEMIES: 20,
  
  // AI Observation
  OBSERVATION_RADIUS: 8, // tiles
  OBSERVATION_SIZE: 289, // (radius * 2 + 1)^2 + additional features
} as const;

export const AI_CONSTANTS = {
  LEARNING_RATE: 0.001,
  DISCOUNT_FACTOR: 0.99,
  EXPLORATION_RATE: 1.0,
  EXPLORATION_DECAY: 0.995,
  MIN_EXPLORATION: 0.01,
  BATCH_SIZE: 32,
  MEMORY_SIZE: 10000,
  TARGET_UPDATE_FREQ: 100,
  EPISODE_TIMEOUT: 300000, // 5 minutes
  STUCK_TIMEOUT: 5000, // 5 seconds
  STUCK_PENALTY: -0.5,
  
  // Rewards
  REWARD_KILL: 0.5,
  REWARD_DAMAGE: -0.1,
  REWARD_ITEM: 0.3,
  REWARD_ROOM: 0.1,
  REWARD_BOSS: 1.0,
  REWARD_DEATH: -1.0,
  REWARD_TIME: -0.001,
  REWARD_EXPLORATION: 0.05,
  
  // Neural Network
  HIDDEN_LAYERS: [128, 64],
  ACTIVATION_FUNCTION: 'relu',
  OUTPUT_ACTIVATION: 'linear',
} as const;

export const ENEMY_CONFIGS = {
  slime: {
    type: 'slime',
    health: GAME_CONSTANTS.SLIME_HEALTH,
    damage: GAME_CONSTANTS.SLIME_DAMAGE,
    moveSpeed: GAME_CONSTANTS.SLIME_SPEED,
    detectionRange: GAME_CONSTANTS.SLIME_DETECTION_RANGE,
    attackRange: GAME_CONSTANTS.SLIME_ATTACK_RANGE,
    attackCooldown: 1000,
    spawnWeight: 0.5,
    sprite: 'enemy_slime',
    lootTable: [
      { itemType: 'healthPotion', dropChance: 0.3, minQuantity: 1, maxQuantity: 1 },
    ],
  },
  skeleton: {
    type: 'skeleton',
    health: GAME_CONSTANTS.SKELETON_HEALTH,
    damage: GAME_CONSTANTS.SKELETON_DAMAGE,
    moveSpeed: GAME_CONSTANTS.SKELETON_SPEED,
    detectionRange: GAME_CONSTANTS.SKELETON_DETECTION_RANGE,
    attackRange: GAME_CONSTANTS.SKELETON_ATTACK_RANGE,
    attackCooldown: 800,
    spawnWeight: 0.35,
    sprite: 'enemy_skeleton',
    lootTable: [
      { itemType: 'shurikenPack', dropChance: 0.4, minQuantity: 2, maxQuantity: 5 },
      { itemType: 'healthPotion', dropChance: 0.2, minQuantity: 1, maxQuantity: 1 },
    ],
  },
  demon: {
    type: 'demon',
    health: GAME_CONSTANTS.DEMON_HEALTH,
    damage: GAME_CONSTANTS.DEMON_DAMAGE,
    moveSpeed: GAME_CONSTANTS.DEMON_SPEED,
    detectionRange: GAME_CONSTANTS.DEMON_DETECTION_RANGE,
    attackRange: GAME_CONSTANTS.DEMON_ATTACK_RANGE,
    attackCooldown: 600,
    spawnWeight: 0.15,
    sprite: 'enemy_demon',
    lootTable: [
      { itemType: 'powerUp', dropChance: 0.3, minQuantity: 1, maxQuantity: 1 },
      { itemType: 'healthPotion', dropChance: 0.4, minQuantity: 1, maxQuantity: 2 },
    ],
  },
  boss: {
    type: 'boss',
    health: GAME_CONSTANTS.BOSS_HEALTH,
    damage: GAME_CONSTANTS.BOSS_DAMAGE,
    moveSpeed: GAME_CONSTANTS.BOSS_SPEED,
    detectionRange: GAME_CONSTANTS.BOSS_DETECTION_RANGE,
    attackRange: GAME_CONSTANTS.BOSS_ATTACK_RANGE,
    attackCooldown: 500,
    spawnWeight: 0,
    sprite: 'enemy_boss',
    lootTable: [
      { itemType: 'powerUp', dropChance: 1.0, minQuantity: 1, maxQuantity: 1 },
      { itemType: 'healthPotion', dropChance: 1.0, minQuantity: 3, maxQuantity: 5 },
      { itemType: 'shurikenPack', dropChance: 1.0, minQuantity: 10, maxQuantity: 20 },
    ],
  },
} as const;

export const ITEM_CONFIGS = {
  healthPotion: {
    type: 'healthPotion',
    sprite: 'item_health_potion',
    effect: { healAmount: GAME_CONSTANTS.HEALTH_POTION_HEAL },
    stackable: true,
    maxStack: 5,
  },
  shurikenPack: {
    type: 'shurikenPack',
    sprite: 'item_shuriken_pack',
    effect: { shurikenAmount: GAME_CONSTANTS.SHURIKEN_PACK_AMOUNT },
    stackable: true,
    maxStack: 10,
  },
  powerUp: {
    type: 'powerUp',
    sprite: 'item_power_up',
    effect: { damageBoost: 1.5, duration: GAME_CONSTANTS.POWER_UP_DURATION },
    stackable: false,
    maxStack: 1,
  },
  speedBoost: {
    type: 'speedBoost',
    sprite: 'item_speed_boost',
    effect: { speedBoost: GAME_CONSTANTS.SPEED_BOOST_MULTIPLIER, duration: 5000 },
    stackable: false,
    maxStack: 1,
  },
} as const;

export const DIFFICULTY_SCALING = {
  HEALTH_MULTIPLIER_PER_LEVEL: 0.1,
  DAMAGE_MULTIPLIER_PER_LEVEL: 0.05,
  SPEED_MULTIPLIER_PER_LEVEL: 0.02,
  ENEMY_COUNT_MULTIPLIER_PER_LEVEL: 0.15,
  ITEM_SPAWN_MULTIPLIER_PER_LEVEL: -0.05,
} as const;
