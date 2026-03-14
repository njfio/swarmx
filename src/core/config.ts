/**
 * Ninja Dungeon RL - Core Game Configuration
 * 
 * Central configuration file for all game constants, settings, and parameters.
 * These values are used throughout the game for consistency.
 * 
 * @module core/config
 * @description This module defines all game constants organized by category:
 * - Display & Rendering: Tile sizes, canvas dimensions, camera settings
 * - Physics: Gravity, velocities, movement parameters
 * - Combat: Player/enemy attack properties, health values
 * - Dungeon Generation: Room sizes, connectivity parameters
 * - AI Agent: Neural network architecture, hyperparameters, rewards
 * - UI: Health bar dimensions, minimap settings, colors
 * 
 * @usage All values are exported as constants for tree-shaking optimization.
 * Import only what you need: `import { TILE_SIZE, GRAVITY } from '@core/config'`
 */

// ============================================
// Display & Rendering Constants
// ============================================

/** 
 * Base tile size in pixels (16x16 pixel art) 
 * @description All game assets are designed for this resolution.
 * Phaser scales the canvas while maintaining pixel-perfect rendering.
 */
export const TILE_SIZE = 16;

/** Game canvas dimensions in tiles */
export const GAME_WIDTH_TILES = 40;
export const GAME_HEIGHT_TILES = 30;

/** Game canvas dimensions in pixels */
export const GAME_WIDTH = GAME_WIDTH_TILES * TILE_SIZE;
export const GAME_HEIGHT = GAME_HEIGHT_TILES * TILE_SIZE;

/** Camera settings */
export const CAMERA_FOLLOW_LERP = 0.1;
export const CAMERA_DEADZONE_WIDTH = 64;
export const CAMERA_DEADZONE_HEIGHT = 64;

// ============================================
// Physics Constants
// ============================================

/** 
 * Gravity in pixels/second^2 
 * @description Applied to all entities with physics bodies.
 * Tuned for responsive platformer feel.
 */
export const GRAVITY = 800;

/** Maximum fall velocity */
export const MAX_FALL_VELOCITY = 600;

/** 
 * Player movement speed in pixels/second 
 * @description Horizontal movement velocity when moving left/right.
 */
export const PLAYER_SPEED = 150;

/** 
 * Player jump velocity (negative = up) 
 * @description Initial vertical velocity when jumping.
 * Negative because Y-axis is inverted in Phaser.
 */
export const JUMP_VELOCITY = -350;

/** Wall jump horizontal velocity */
export const WALL_JUMP_VELOCITY_X = 200;

/** Wall jump vertical velocity */
export const WALL_JUMP_VELOCITY_Y = -300;

/** 
 * Wall slide fall speed (reduced gravity) 
 * @description When player slides down a wall, fall speed is reduced.
 */
export const WALL_SLIDE_VELOCITY = 100;

/** 
 * Coyote time in milliseconds (grace period for jumping after leaving platform) 
 * @description Allows player to jump briefly after walking off a platform.
 * Improves game feel and reduces frustration.
 */
export const COYOTE_TIME = 100;

/** 
 * Jump buffer time in milliseconds 
 * @description If player presses jump slightly before landing,
 * the jump will execute automatically upon landing.
 */
export const JUMP_BUFFER_TIME = 100;

// ============================================
// Combat Constants
// ============================================

/** Base player attack power */
export const PLAYER_ATTACK_POWER = 25;

/** Player maximum health */
export const PLAYER_MAX_HEALTH = 100;

/** Invincibility duration after taking damage (ms) */
export const INVINCIBILITY_DURATION = 1000;

/** Combo chain timeout (ms) */
export const COMBO_TIMEOUT = 500;

/** Player attack hitbox dimensions */
export const PLAYER_ATTACK_RANGE = 32;
export const PLAYER_ATTACK_WIDTH = 24;
export const PLAYER_ATTACK_HEIGHT = 16;

// ============================================
// Enemy Constants
// ============================================

/** Enemy type definitions */
export const ENEMY_CONFIG = {
  SOLDIER: {
    health: 50,
    attackPower: 15,
    speed: 80,
    aggroRange: 5,      // tiles
    attackRange: 1.5,   // tiles
    attackCooldown: 1000 // ms
  },
  ARCHER: {
    health: 30,
    attackPower: 20,
    speed: 60,
    aggroRange: 8,      // tiles
    attackRange: 10,    // tiles
    attackCooldown: 2000 // ms
  },
  BOSS: {
    health: 200,
    attackPower: 30,
    speed: 100,
    aggroRange: 10,     // tiles
    attackRange: 2,     // tiles
    attackCooldown: 800  // ms
  }
} as const;

// ============================================
// Item Constants
// ============================================

/** Item definitions */
export const ITEM_CONFIG = {
  HEALTH_POTION: {
    restoreAmount: 25,
    dropRate: 0.3     // 30% chance
  },
  POWER_UP: {
    attackBonus: 10,
    duration: 30000,   // 30 seconds
    dropRate: 0.15
  },
  KEY: {
    dropRate: 0.1
  },
  SPEED_BOOST: {
    speedBonus: 0.3,   // 30% increase
    duration: 20000,   // 20 seconds
    dropRate: 0.1
  },
  EXTRA_LIFE: {
    maxHealthBonus: 50,
    dropRate: 0.05
  }
} as const;

/** Item despawn timer (ms) */
export const ITEM_DESPAWN_TIME = 30000;

// ============================================
// Dungeon Generation Constants
// ============================================

/** Minimum and maximum dungeon dimensions (must be odd) */
export const DUNGEON_MIN_SIZE = 41;  // +1 to ensure odd
export const DUNGEON_MAX_SIZE = 101;

/** Room generation parameters */
export const ROOM_MIN_SIZE = 5;
export const ROOM_MAX_SIZE = 15;
export const MIN_ROOMS = 5;
export const MAX_ROOMS = 12;

/** Dungeon themes */
export enum DungeonTheme {
  CAVE = 'cave',
  TEMPLE = 'temple',
  FORTRESS = 'fortress'
}

/** Tile type definitions */
export enum TileType {
  VOID = 0,
  FLOOR = 1,
  WALL_TOP = 2,
  WALL_MID = 3,
  WALL_BOTTOM = 4,
  SPIKES = 5,
  LADDER = 6,
  EXIT = 7,
  DOOR_LOCKED = 8,
  DOOR_OPEN = 9
}

// ============================================
// AI Agent Constants
// ============================================

/** Observation vector size (8x8 grid around player + metadata) */
export const OBSERVATION_SIZE = 64;

/** Number of possible actions */
export const ACTION_SPACE_SIZE = 7;

/** Action indices */
export enum AIAction {
  NONE = 0,
  LEFT = 1,
  RIGHT = 2,
  JUMP = 3,
  ATTACK = 4,
  LEFT_JUMP = 5,
  RIGHT_JUMP = 6
}

/** DQN hyperparameters */
export const AI_CONFIG = {
  hiddenLayers: [128, 64],
  learningRate: 0.001,
  gamma: 0.95,
  epsilon: 1.0,
  epsilonDecay: 0.995,
  epsilonMin: 0.01,
  memorySize: 100000,
  batchSize: 32,
  targetUpdateFreq: 1000
} as const;

/** Reward values for AI training */
export const REWARDS = {
  STEP_ALIVE: 0.1,
  ENEMY_DEFEATED: 10,
  ITEM_COLLECTED: 5,
  DAMAGE_TAKEN: -10,
  LEVEL_COMPLETE: 100,
  DEATH: -50,
  STUCK_PENALTY: -5,
  EXPLORATION_BONUS: 2
} as const;

// ============================================
// Difficulty Settings
// ============================================

export enum Difficulty {
  EASY = 'EASY',
  NORMAL = 'NORMAL',
  HARD = 'HARD'
}

export const DIFFICULTY_CONFIG = {
  [Difficulty.EASY]: {
    enemyDamageMultiplier: 0.8,
    healthDropMultiplier: 1.5,
    enemyCountMultiplier: 0.7
  },
  [Difficulty.NORMAL]: {
    enemyDamageMultiplier: 1.0,
    healthDropMultiplier: 1.0,
    enemyCountMultiplier: 1.0
  },
  [Difficulty.HARD]: {
    enemyDamageMultiplier: 1.3,
    healthDropMultiplier: 0.75,
    enemyCountMultiplier: 1.3
  }
} as const;

// ============================================
// Game State Enums
// ============================================

/** Player states */
export enum PlayerState {
  IDLE = 'IDLE',
  RUN = 'RUN',
  JUMP = 'JUMP',
  FALL = 'FALL',
  ATTACK = 'ATTACK',
  WALL_JUMP = 'WALL_JUMP',
  WALL_SLIDE = 'WALL_SLIDE',
  DEAD = 'DEAD'
}

/** Enemy states */
export enum EnemyState {
  IDLE = 'IDLE',
  PATROL = 'PATROL',
  CHASE = 'CHASE',
  ATTACK = 'ATTACK',
  HURT = 'HURT',
  DEAD = 'DEAD'
}

/** Facing direction */
export enum Facing {
  LEFT = -1,
  RIGHT = 1
}

/** Room types */
export enum RoomType {
  START = 'START',
  NORMAL = 'NORMAL',
  TREASURE = 'TREASURE',
  BOSS = 'BOSS',
  SECRET = 'SECRET'
}

/** Item types */
export enum ItemType {
  HEALTH_POTION = 'HEALTH_POTION',
  POWER_UP = 'POWER_UP',
  KEY = 'KEY',
  SPEED_BOOST = 'SPEED_BOOST',
  EXTRA_LIFE = 'EXTRA_LIFE'
}

/** Enemy types */
export enum EnemyType {
  SOLDIER = 'SOLDIER',
  ARCHER = 'ARCHER',
  BOSS = 'BOSS'
}

// ============================================
// UI Constants
// ============================================

/** Health bar dimensions */
export const HEALTH_BAR_WIDTH = 100;
export const HEALTH_BAR_HEIGHT = 10;
export const HEALTH_BAR_OFFSET_X = 10;
export const HEALTH_BAR_OFFSET_Y = 10;

/** Mini-map dimensions */
export const MINIMAP_SCALE = 4;  // 1 tile = 4 pixels on minimap
export const MINIMAP_OFFSET_X = 10;
export const MINIMAP_OFFSET_Y = 30;
export const MINIMAP_ALPHA = 0.7;

/** UI Colors */
export const UI_COLORS = {
  healthBar: 0xe94560,
  healthBarBg: 0x16213e,
  healthBarBorder: 0x0f3460,
  minimapFloor: 0x4a4a4a,
  minimapWall: 0x1a1a1a,
  minimapPlayer: 0x00ff00,
  minimapEnemy: 0xff0000,
  minimapExit: 0xffff00,
  minimapFog: 0x000000
} as const;

// ============================================
// Event Names (for event bus)
// ============================================

export enum GameEvent {
  // Player events
  PLAYER_DAMAGED = 'playerDamaged',
  PLAYER_HEALED = 'playerHealed',
  PLAYER_DIED = 'playerDied',
  
  // Enemy events
  ENEMY_DAMAGED = 'enemyDamaged',
  ENEMY_DIED = 'enemyDied',
  
  // Item events
  ITEM_COLLECTED = 'itemCollected',
  ITEM_SPAWNED = 'itemSpawned',
  
  // Game flow events
  LEVEL_START = 'levelStart',
  LEVEL_COMPLETE = 'levelComplete',
  GAME_OVER = 'gameOver',
  GAME_PAUSED = 'gamePaused',
  GAME_RESUMED = 'gameResumed',
  
  // AI events
  AI_EPISODE_START = 'aiEpisodeStart',
  AI_EPISODE_END = 'aiEpisodeEnd',
  AI_STEP = 'aiStep',
  AI_TRAINING_COMPLETE = 'aiTrainingComplete'
}

// ============================================
// Storage Keys
// ============================================

export const STORAGE_KEYS = {
  SAVE_PREFIX: 'ninja_dungeon_save_',
  SETTINGS: 'ninja_dungeon_settings',
  AI_MODEL: 'ninja_dungeon_ai_model',
  AI_METRICS: 'ninja_dungeon_ai_metrics',
  HIGH_SCORES: 'ninja_dungeon_high_scores'
} as const;

// ============================================
// Version Information
// ============================================

export const GAME_VERSION = '1.0.0';
export const SAVE_VERSION = 1;
