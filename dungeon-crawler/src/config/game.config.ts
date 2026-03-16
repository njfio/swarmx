/**
 * @module GameConfig
 * @description Game constants, configuration values, and AI hyperparameters.
 * 
 * This file contains all configurable game parameters organized into logical groups:
 * - GAME_CONSTANTS: Core gameplay values (player stats, dungeon generation, combat)
 * - AI_CONSTANTS: Reinforcement learning hyperparameters
 * - ENEMY_CONFIGS: Per-enemy-type configurations
 * - ITEM_CONFIGS: Item definitions and effects
 * - DIFFICULTY_SCALING: How difficulty increases with floor level
 * 
 * @example
 * import { GAME_CONSTANTS, AI_CONSTANTS } from './game.config';
 * 
 * // Access player configuration
 * const playerHealth = GAME_CONSTANTS.PLAYER_INITIAL_HEALTH;
 * 
 * // Access AI learning rate
 * const learningRate = AI_CONSTANTS.LEARNING_RATE;
 */

/**
 * @enum AIAction
 * @description Enumeration of all possible AI actions.
 * 
 * These actions represent the decisions the AI agent can make:
 * - Movement actions (4 cardinal directions)
 * - Attack actions (melee and ranged)
 * - Item usage
 * - Wait (no action)
 */
export enum AIAction {
  MOVE_UP = 0,
  MOVE_DOWN = 1,
  MOVE_LEFT = 2,
  MOVE_RIGHT = 3,
  MELEE_ATTACK = 4,
  RANGED_ATTACK = 5,
  USE_ITEM = 6,
  WAIT = 7,
}

/**
 * @constant GAME_CONSTANTS
 * @description Core game configuration values for gameplay mechanics.
 * 
 * These constants control:
 * - Display settings (tile size, canvas dimensions)
 * - Player attributes (health, speed, damage)
 * - Combat mechanics (ranges, cooldowns, critical hits)
 * - Dungeon generation parameters
 * - Enemy base stats (used as templates)
 * - Item effects and durations
 * - Physics simulation
 * - Performance limits
 * 
 * @property {number} TILE_SIZE - Size of each dungeon tile in pixels (default: 32)
 * @property {number} GAME_WIDTH - Canvas width in pixels (default: 800)
 * @property {number} GAME_HEIGHT - Canvas height in pixels (default: 600)
 * @property {number} PLAYER_SPEED - Player movement speed in pixels/second (default: 150)
 * @property {number} PLAYER_INITIAL_HEALTH - Starting health points (default: 100)
 * @property {number} PLAYER_MELEE_DAMAGE - Base melee attack damage (default: 25)
 * @property {number} PLAYER_MELEE_RANGE - Melee attack range in pixels (default: 40)
 * @property {number} PLAYER_MELEE_COOLDOWN - Time between melee attacks in ms (default: 300)
 * @property {number} PLAYER_RANGED_DAMAGE - Base shuriken damage (default: 15)
 * @property {number} PLAYER_RANGED_RANGE - Shuriken max range in pixels (default: 200)
 * @property {number} PLAYER_RANGED_COOLDOWN - Time between ranged attacks in ms (default: 200)
 * @property {number} PLAYER_INITIAL_SHURIKENS - Starting shuriken count (default: 10)
 * @property {number} PLAYER_MAX_INVENTORY - Maximum inventory slots (default: 8)
 * @property {number} PLAYER_INVINCIBILITY_DURATION - Invincibility frames duration in ms (default: 500)
 * @property {number} SHURIKEN_SPEED - Projectile speed in pixels/second (default: 300)
 * @property {number} CRITICAL_CHANCE - Probability of critical hit (default: 0.1 = 10%)
 * @property {number} CRITICAL_MULTIPLIER - Damage multiplier on critical (default: 2.0)
 * @property {number} KNOCKBACK_FORCE - Knockback distance on hit (default: 100)
 * @property {number} MIN_ROOMS - Minimum rooms per dungeon floor (default: 5)
 * @property {number} MAX_ROOMS - Maximum rooms per dungeon floor (default: 10)
 * @property {number} MIN_ROOM_SIZE - Minimum room dimension in tiles (default: 4)
 * @property {number} MAX_ROOM_SIZE - Maximum room dimension in tiles (default: 8)
 * @property {number} TREASURE_ROOM_CHANCE - Probability of treasure room (default: 0.2)
 * @property {number} SECRET_ROOM_CHANCE - Probability of secret room (default: 0.1)
 * @property {number} MAX_PARTICLES - Maximum simultaneous particle effects (default: 100)
 * @property {number} MAX_ENEMIES - Maximum enemies on screen (default: 20)
 * @property {number} OBSERVATION_RADIUS - AI observation radius in tiles (default: 8)
 * @property {number} OBSERVATION_SIZE - Total observation vector size (default: 289)
 */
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

/**
 * @constant AI_CONSTANTS
 * @description Reinforcement learning hyperparameters for the Q-Learning agent.
 * 
 * These parameters control the AI training behavior:
 * 
 * **Learning Rate** (LEARNING_RATE):
 * - Controls how much the neural network weights update per training step
 * - Higher (0.01): Faster learning but less stable, may overshoot optimal policy
 * - Lower (0.0001): More stable but slower convergence
 * - Recommended range: 0.0001 - 0.01
 * 
 * **Discount Factor** (DISCOUNT_FACTOR):
 * - Determines importance of future rewards vs immediate rewards
 * - Higher (0.99): Agent values long-term rewards more
 * - Lower (0.9): Agent focuses on immediate rewards
 * - Recommended range: 0.9 - 0.999
 * 
 * **Exploration Rate** (EXPLORATION_RATE):
 * - Initial probability of taking random actions (epsilon)
 * - Starts at 1.0 (100% exploration) and decays over time
 * - Critical for discovering good strategies early
 * 
 * **Exploration Decay** (EXPLORATION_DECAY):
 * - Multiplier applied to epsilon after each episode
 * - 0.995 means epsilon reduces by 0.5% per episode
 * - Lower decay = more exploration time
 * - 0.99 - 0.999 recommended
 * 
 * **Min Exploration** (MIN_EXPLORATION):
 * - Floor for epsilon decay (never fully stops exploring)
 * - Prevents agent from getting stuck in local optima
 * - 0.01 - 0.1 recommended
 * 
 * **Batch Size** (BATCH_SIZE):
 * - Number of experiences sampled per training step
 * - Larger batches = more stable gradients but slower training
 * - 32 - 128 recommended
 * 
 * **Memory Size** (MEMORY_SIZE):
 * - Maximum experiences stored in replay buffer
 * - Larger buffer = more diverse training data
 * - 10,000 - 100,000 recommended
 * 
 * **Target Update Frequency** (TARGET_UPDATE_FREQ):
 * - Episodes between target network weight updates
 * - Stabilizes training by reducing moving target problem
 * - 100 - 1000 recommended
 * 
 * **Reward Values**:
 * - Positive rewards encourage desired behaviors
 * - Negative rewards discourage unwanted behaviors
 * - Scale rewards relative to each other for balance
 * 
 * @property {number} LEARNING_RATE - Neural network learning rate (default: 0.001)
 * @property {number} DISCOUNT_FACTOR - Future reward discount factor (default: 0.99)
 * @property {number} EXPLORATION_RATE - Initial exploration probability (default: 1.0)
 * @property {number} EXPLORATION_DECAY - Exploration rate decay per episode (default: 0.995)
 * @property {number} MIN_EXPLORATION - Minimum exploration rate floor (default: 0.01)
 * @property {number} BATCH_SIZE - Training batch size (default: 32)
 * @property {number} MEMORY_SIZE - Experience replay buffer size (default: 10000)
 * @property {number} TARGET_UPDATE_FREQ - Target network update interval (default: 100)
 * @property {number} EPISODE_TIMEOUT - Maximum episode duration in ms (default: 300000)
 * @property {number} STUCK_TIMEOUT - Time before stuck penalty in ms (default: 5000)
 * @property {number} STUCK_PENALTY - Reward penalty for being stuck (default: -0.5)
 * @property {number} REWARD_KILL - Reward for defeating an enemy (default: 0.5)
 * @property {number} REWARD_DAMAGE - Penalty for taking damage (default: -0.1)
 * @property {number} REWARD_ITEM - Reward for collecting an item (default: 0.3)
 * @property {number} REWARD_ROOM - Reward for entering a new room (default: 0.1)
 * @property {number} REWARD_BOSS - Reward for defeating a boss (default: 1.0)
 * @property {number} REWARD_DEATH - Penalty for player death (default: -1.0)
 * @property {number} REWARD_TIME - Penalty per step (encourages efficiency) (default: -0.001)
 * @property {number} REWARD_EXPLORATION - Reward for discovering new area (default: 0.05)
 * @property {number[]} HIDDEN_LAYERS - Neural network hidden layer sizes (default: [128, 64])
 * @property {string} ACTIVATION_FUNCTION - Hidden layer activation (default: 'relu')
 * @property {string} OUTPUT_ACTIVATION - Output layer activation (default: 'linear')
 */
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

/**
 * @constant AI_CONFIG
 * @description Configuration for AI agent (simplified interface for RLAgent).
 */
export const AI_CONFIG = {
  LEARNING_RATE: AI_CONSTANTS.LEARNING_RATE,
  DISCOUNT_FACTOR: AI_CONSTANTS.DISCOUNT_FACTOR,
  EXPLORATION_RATE: AI_CONSTANTS.EXPLORATION_RATE,
  EXPLORATION_DECAY: AI_CONSTANTS.EXPLORATION_DECAY,
  MIN_EXPLORATION_RATE: AI_CONSTANTS.MIN_EXPLORATION,
  BATCH_SIZE: AI_CONSTANTS.BATCH_SIZE,
  MEMORY_SIZE: AI_CONSTANTS.MEMORY_SIZE,
  TARGET_UPDATE_FREQUENCY: AI_CONSTANTS.TARGET_UPDATE_FREQ,
} as const;

/**
 * @constant ENEMY_CONFIGS
 * @description Configuration objects for each enemy type.
 * 
 * Each enemy type has unique characteristics:
 * 
 * **Slime** (Common, Easy):
 * - Low health and damage, slow movement
 * - Simple chase behavior when player is detected
 * - Drops health potions occasionally
 * - Good for AI training due to predictable behavior
 * 
 * **Skeleton** (Common, Medium):
 * - Moderate stats, medium speed
 * - Patrol and chase behavior
 * - Drops shuriken packs and health potions
 * - More challenging due to patrol patterns
 * 
 * **Demon** (Uncommon, Hard):
 * - High health and damage, fast movement
 * - Aggressive chase behavior
 * - Drops power-ups and health potions
 * - Dangerous in groups
 * 
 * **Boss** (Rare, Very Hard):
 * - Very high health and damage
 * - Multi-phase attack patterns
 * - Guaranteed loot drops
 * - Appears on boss floors only
 * 
 * @property {Object} slime - Slime enemy configuration
 * @property {Object} skeleton - Skeleton enemy configuration
 * @property {Object} demon - Demon enemy configuration
 * @property {Object} boss - Boss enemy configuration
 */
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

/**
 * @constant ITEM_CONFIGS
 * @description Configuration for collectible items.
 * 
 * Item types and their effects:
 * 
 * **Health Potion**:
 * - Instantly restores health
 * - Stackable up to 5
 * - Common drop from all enemies
 * 
 * **Shuriken Pack**:
 * - Adds ammunition for ranged attacks
 * - Stackable up to 10
 * - Common drop from skeletons
 * 
 * **Power Up**:
 * - Temporarily increases damage (1.5x multiplier)
 * - Duration: 10 seconds
 * - Rare drop from demons and bosses
 * - Not stackable
 * 
 * **Speed Boost**:
 * - Temporarily increases movement speed (1.5x multiplier)
 * - Duration: 5 seconds
 * - Very rare drop
 * - Not stackable
 * 
 * @property {Object} healthPotion - Health restoration item
 * @property {Object} shurikenPack - Ammunition refilling item
 * @property {Object} powerUp - Damage boost item
 * @property {Object} speedBoost - Movement speed boost item
 */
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

/**
 * @constant DIFFICULTY_SCALING
 * @description Multipliers for scaling difficulty with dungeon floor level.
 * 
 * These multipliers are applied per floor level to increase challenge:
 * - Floor 1: Base values (multiplier = 0)
 * - Floor 2: Base + 1x multiplier
 * - Floor 5: Base + 4x multiplier
 * - Floor 10: Base + 9x multiplier
 * 
 * **Enemy Scaling**:
 * - Health increases by 10% per level
 * - Damage increases by 5% per level
 * - Speed increases by 2% per level
 * - Enemy count increases by 15% per level
 * 
 * **Item Scaling**:
 * - Item spawn rate decreases by 5% per level
 * - Makes deeper floors more resource-scarce
 * 
 * @property {number} HEALTH_MULTIPLIER_PER_LEVEL - Enemy health scaling (default: 0.1)
 * @property {number} DAMAGE_MULTIPLIER_PER_LEVEL - Enemy damage scaling (default: 0.05)
 * @property {number} SPEED_MULTIPLIER_PER_LEVEL - Enemy speed scaling (default: 0.02)
 * @property {number} ENEMY_COUNT_MULTIPLIER_PER_LEVEL - Enemy count scaling (default: 0.15)
 * @property {number} ITEM_SPAWN_MULTIPLIER_PER_LEVEL - Item spawn reduction (default: -0.05)
 */
export const DIFFICULTY_SCALING = {
  HEALTH_MULTIPLIER_PER_LEVEL: 0.1,
  DAMAGE_MULTIPLIER_PER_LEVEL: 0.05,
  SPEED_MULTIPLIER_PER_LEVEL: 0.02,
  ENEMY_COUNT_MULTIPLIER_PER_LEVEL: 0.15,
  ITEM_SPAWN_MULTIPLIER_PER_LEVEL: -0.05,
} as const;
