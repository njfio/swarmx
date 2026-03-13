/**
 * Global Game Configuration
 * 
 * Central configuration for all game parameters. This file defines constants
 * used throughout the game including physics, rendering, gameplay, and AI settings.
 * 
 * @module config/game.config
 */

import Phaser from 'phaser';

/**
 * Main game configuration interface
 * All game-wide settings are organized here for easy tuning
 */
export interface GameConfig {
  /** Canvas/rendering settings */
  render: RenderConfig;
  
  /** Physics engine settings */
  physics: PhysicsConfig;
  
  /** Player character settings */
  player: PlayerConfig;
  
  /** Combat system settings */
  combat: CombatConfig;
  
  /** Dungeon generation settings */
  dungeon: DungeonConfig;
  
  /** Enemy configuration */
  enemies: EnemyConfig;
  
  /** AI learning system settings */
  ai: AIConfig;
  
  /** Audio settings */
  audio: AudioConfig;
}

/**
 * Rendering configuration
 * Controls visual output and performance
 */
export interface RenderConfig {
  /** Game canvas width in pixels */
  width: number;
  
  /** Game canvas height in pixels */
  height: number;
  
  /** Pixel scale factor (1 = native, 2 = 2x zoom) */
  pixelScale: number;
  
  /** Target frames per second */
  targetFPS: number;
  
  /** Enable pixel-perfect rendering */
  pixelPerfect: boolean;
  
  /** Background color hex code */
  backgroundColor: string;
}

/**
 * Physics configuration
 * Controls Arcade Physics behavior
 */
export interface PhysicsConfig {
  /** Default gravity vector */
  gravity: { x: number; y: number };
  
  /** Debug mode - shows collision bodies */
  debug: boolean;
  
  /** Default friction values */
  friction: { x: number; y: number };
  
  /** Maximum velocity caps */
  maxVelocity: { x: number; y: number };
}

/**
 * Player character configuration
 * All player-related parameters
 */
export interface PlayerConfig {
  /** Movement speed in pixels/second */
  moveSpeed: number;
  
  /** Jump force (negative = upward) */
  jumpForce: number;
  
  /** Variable jump hold force (applied while holding jump) */
  jumpHoldForce: number;
  
  /** Maximum time jump can be held (ms) */
  jumpHoldDuration: number;
  
  /** Wall jump horizontal force */
  wallJumpForceX: number;
  
  /** Wall jump vertical force */
  wallJumpForceY: number;
  
  /** Wall slide fall speed (reduced gravity) */
  wallSlideSpeed: number;
  
  /** Wall run upward speed */
  wallRunSpeed: number;
  
  /** Maximum wall run duration (ms) */
  wallRunDuration: number;
  
  /** Wall run cooldown (ms) */
  wallRunCooldown: number;
  
  /** Coyote time - grace period after leaving ground (ms) */
  coyoteTime: number;
  
  /** Jump buffer - input buffer before landing (ms) */
  jumpBufferTime: number;
  
  /** Maximum health points */
  maxHealth: number;
  
  /** Starting number of lives */
  startingLives: number;
  
  /** Invincibility duration after taking damage (ms) */
  invincibilityDuration: number;
  
  /** Dash speed multiplier */
  dashSpeedMultiplier: number;
  
  /** Dash duration (ms) */
  dashDuration: number;
  
  /** Dash cooldown (ms) */
  dashCooldown: number;
  
  /** Air control multiplier (0-1) */
  airControl: number;
  
  /** Terminal velocity (max fall speed) */
  maxFallSpeed: number;
  
  /** Sprite dimensions */
  spriteSize: { width: number; height: number };
}

/**
 * Combat system configuration
 * Controls attack properties and combo system
 */
export interface CombatConfig {
  /** Base melee attack damage */
  meleeDamage: number;
  
  /** Melee attack range (pixels from player center) */
  meleeRange: number;
  
  /** Melee attack duration (ms) */
  meleeDuration: number;
  
  /** Shuriken projectile damage */
  shurikenDamage: number;
  
  /** Shuriken throw speed (pixels/second) */
  shurikenSpeed: number;
  
  /** Maximum shurikens player can throw */
  maxShurikens: number;
  
  /** Shuriken cooldown (ms) */
  shurikenCooldown: number;
  
  /** Time window for combo inputs (ms) */
  comboWindow: number;
  
  /** Maximum combo chain length */
  maxComboLength: number;
  
  /** Damage multiplier per combo hit */
  comboDamageMultiplier: number;
  
  /** Knockback force applied to enemies */
  knockbackForce: number;
  
  /** Invincibility frames during dodge (ms) */
  dodgeInvincibility: number;
}

/**
 * Dungeon generation configuration
 * Controls procedural level generation
 */
export interface DungeonConfig {
  /** Minimum number of rooms per level */
  minRooms: number;
  
  /** Maximum number of rooms per level */
  maxRooms: number;
  
  /** Minimum room width in tiles */
  roomMinWidth: number;
  
  /** Maximum room width in tiles */
  roomMaxWidth: number;
  
  /** Minimum room height in tiles */
  roomMinHeight: number;
  
  /** Maximum room height in tiles */
  roomMaxHeight: number;
  
  /** Tile size in pixels */
  tileSize: number;
  
  /** Corridor width in tiles */
  corridorWidth: number;
  
  /** View radius for fog of war (in tiles) */
  viewRadius: number;
  
  /** Difficulty multiplier per level */
  levelDifficultyMultiplier: number;
  
  /** Enemy spawn chance per room (0-1) */
  enemySpawnChance: number;
  
  /** Item spawn chance per room (0-1) */
  itemSpawnChance: number;
  
  /** Boss room guaranteed after N levels */
  bossEveryNLevels: number;
  
  /** Maximum dungeon attempts before fallback */
  maxGenerationAttempts: number;
}

/**
 * Enemy configuration
 * Controls enemy types and behaviors
 */
export interface EnemyConfig {
  /** Grunt enemy settings */
  grunt: EnemyTypeConfig;
  
  /** Ranged enemy settings */
  ranged: EnemyTypeConfig;
  
  /** Flying enemy settings */
  flying: EnemyTypeConfig;
  
  /** Boss enemy settings */
  boss: EnemyTypeConfig;
  
  /** Detection range for AI (pixels) */
  detectionRange: number;
  
  /** Attack range (pixels) */
  attackRange: number;
  
  /** Patrol speed multiplier */
  patrolSpeedMultiplier: number;
  
  /** Chase speed multiplier */
  chaseSpeedMultiplier: number;
}

/**
 * Configuration for a specific enemy type
 */
export interface EnemyTypeConfig {
  /** Health points */
  health: number;
  
  /** Movement speed */
  speed: number;
  
  /** Attack damage */
  damage: number;
  
  /** Score value when defeated */
  scoreValue: number;
  
  /** Sprite dimensions */
  spriteSize: { width: number; height: number };
}

/**
 * AI Learning System Configuration
 * 
 * Controls the reinforcement learning agent that can play the game.
 * These parameters directly affect how the AI learns and behaves.
 */
export interface AIConfig {
  // ==================== Neural Network Settings ====================
  
  /** 
   * Number of neurons in each hidden layer
   * Larger networks can learn more complex patterns but are slower to train
   * Recommended: [64, 32] for fast learning, [128, 64, 32] for complex behaviors
   */
  hiddenLayers: number[];
  
  /** 
   * Learning rate for gradient descent
   * Higher = faster learning but may overshoot optimal policy
   * Lower = more stable but slower convergence
   * Range: 0.0001 - 0.1, Recommended: 0.001
   */
  learningRate: number;
  
  // ==================== Q-Learning Parameters ====================
  
  /** 
   * Discount factor (gamma) for future rewards
   * How much the AI values future rewards vs immediate rewards
   * 0 = only cares about immediate reward
   * 1 = values all future rewards equally
   * Range: 0.9 - 0.99, Recommended: 0.95
   */
  discountFactor: number;
  
  /** 
   * Initial exploration rate (epsilon)
   * Probability of taking a random action instead of the learned best action
   * Higher = more exploration, Lower = more exploitation
   * Range: 0.1 - 1.0, Recommended: 1.0 (starts fully random)
   */
  explorationRate: number;
  
  /** 
   * Exploration rate decay per episode
   * How quickly the AI shifts from exploration to exploitation
   * Higher = faster decay (learns faster but may miss better strategies)
   * Range: 0.99 - 0.9999, Recommended: 0.995
   */
  explorationDecay: number;
  
  /** 
   * Minimum exploration rate
   * The AI will always explore at least this much to maintain adaptability
   * Range: 0.01 - 0.1, Recommended: 0.05
   */
  minExploration: number;
  
  // ==================== Training Settings ====================
  
  /** 
   * Size of the experience replay buffer
   * Stores past experiences for training
   * Larger = more diverse training data but more memory
   * Range: 1000 - 100000, Recommended: 10000
   */
  replayBufferSize: number;
  
  /** 
   * Number of experiences to sample for each training step
   * Larger batches = more stable gradients but slower updates
   * Range: 32 - 256, Recommended: 64
   */
  batchSize: number;
  
  /** 
   * How often to train the network (in frames)
   * Lower = more frequent updates, Higher = more stable
   * Range: 1 - 100, Recommended: 4
   */
  trainingInterval: number;
  
  /** 
   * Target network update frequency (in training steps)
   * The target network provides stable Q-value targets
   * Range: 100 - 10000, Recommended: 1000
   */
  targetUpdateFrequency: number;
  
  // ==================== State Representation ====================
  
  /** 
   * Number of rays used for spatial sensing
   * More rays = better environmental awareness but larger state space
   * Range: 4 - 16, Recommended: 8
   */
  sensorRays: number;
  
  /** 
   * Maximum distance for sensor rays (in pixels)
   * How far the AI can "see"
   * Range: 100 - 500, Recommended: 200
   */
  sensorRange: number;
  
  /** 
   * Number of discrete health levels to encode
   * Simplifies health into discrete buckets for the state space
   * Range: 3 - 10, Recommended: 5
   */
  healthLevels: number;
  
  // ==================== Reward Function Weights ====================
  
  /** Reward for defeating an enemy */
  rewardEnemyKill: number;
  
  /** Penalty for taking damage */
  rewardDamageTaken: number;
  
  /** Reward for collecting items */
  rewardItemCollect: number;
  
  /** Reward for clearing a room */
  rewardRoomClear: number;
  
  /** Reward for reaching the exit */
  rewardReachExit: number;
  
  /** Penalty for dying */
  rewardDeath: number;
  
  /** Small reward per frame survived (encourages survival) */
  rewardSurvival: number;
  
  /** Reward for successful combo hits */
  rewardComboHit: number;
  
  /** Penalty per second (encourages progress) */
  rewardTimePenalty: number;
  
  // ==================== Persistence ====================
  
  /** 
   * Auto-save interval (in episodes)
   * How often to save the model to IndexedDB
   * Range: 1 - 100, Recommended: 10
   */
  autoSaveInterval: number;
  
  /** 
   * Key for storing model in IndexedDB
   */
  storageKey: string;
}

/**
 * Audio configuration
 */
export interface AudioConfig {
  /** Master volume (0-1) */
  masterVolume: number;
  
  /** Music volume (0-1) */
  musicVolume: number;
  
  /** Sound effects volume (0-1) */
  sfxVolume: number;
  
  /** Enable audio (can be toggled at runtime) */
  enabled: boolean;
}

// ==================== Default Configuration ====================

/**
 * Default game configuration
 * These values can be overridden at runtime
 */
export const DEFAULT_CONFIG: GameConfig = {
  render: {
    width: 800,
    height: 600,
    pixelScale: 2,
    targetFPS: 60,
    pixelPerfect: true,
    backgroundColor: '#1a1a2e',
  },
  
  physics: {
    gravity: { x: 0, y: 800 },
    debug: false,
    friction: { x: 0.9, y: 0 },
    maxVelocity: { x: 400, y: 600 },
  },
  
  player: {
    moveSpeed: 200,
    jumpForce: -400,
    jumpHoldForce: -800,
    jumpHoldDuration: 200,
    wallJumpForceX: 250,
    wallJumpForceY: -350,
    wallSlideSpeed: 100,
    wallRunSpeed: 150,
    wallRunDuration: 500,
    wallRunCooldown: 300,
    coyoteTime: 100,
    jumpBufferTime: 100,
    maxHealth: 100,
    startingLives: 3,
    invincibilityDuration: 1000,
    dashSpeedMultiplier: 2.5,
    dashDuration: 150,
    dashCooldown: 500,
    airControl: 0.7,
    maxFallSpeed: 500,
    spriteSize: { width: 32, height: 32 },
  },
  
  combat: {
    meleeDamage: 25,
    meleeRange: 40,
    meleeDuration: 200,
    shurikenDamage: 15,
    shurikenSpeed: 500,
    maxShurikens: 5,
    shurikenCooldown: 300,
    comboWindow: 500,
    maxComboLength: 5,
    comboDamageMultiplier: 0.2,
    knockbackForce: 200,
    dodgeInvincibility: 200,
  },
  
  dungeon: {
    minRooms: 5,
    maxRooms: 10,
    roomMinWidth: 6,
    roomMaxWidth: 12,
    roomMinHeight: 5,
    roomMaxHeight: 9,
    tileSize: 32,
    corridorWidth: 2,
    viewRadius: 8,
    levelDifficultyMultiplier: 0.15,
    enemySpawnChance: 0.7,
    itemSpawnChance: 0.4,
    bossEveryNLevels: 3,
    maxGenerationAttempts: 10,
  },
  
  enemies: {
    grunt: {
      health: 50,
      speed: 80,
      damage: 10,
      scoreValue: 100,
      spriteSize: { width: 28, height: 28 },
    },
    ranged: {
      health: 40,
      speed: 60,
      damage: 15,
      scoreValue: 150,
      spriteSize: { width: 28, height: 28 },
    },
    flying: {
      health: 30,
      speed: 100,
      damage: 8,
      scoreValue: 120,
      spriteSize: { width: 24, height: 24 },
    },
    boss: {
      health: 500,
      speed: 50,
      damage: 25,
      scoreValue: 1000,
      spriteSize: { width: 64, height: 64 },
    },
    detectionRange: 200,
    attackRange: 50,
    patrolSpeedMultiplier: 0.5,
    chaseSpeedMultiplier: 1.2,
  },
  
  ai: {
    // Network architecture
    hiddenLayers: [64, 32],
    learningRate: 0.001,
    
    // Q-Learning
    discountFactor: 0.95,
    explorationRate: 1.0,
    explorationDecay: 0.995,
    minExploration: 0.05,
    
    // Training
    replayBufferSize: 10000,
    batchSize: 64,
    trainingInterval: 4,
    targetUpdateFrequency: 1000,
    
    // State representation
    sensorRays: 8,
    sensorRange: 200,
    healthLevels: 5,
    
    // Rewards
    rewardEnemyKill: 100,
    rewardDamageTaken: -20,
    rewardItemCollect: 50,
    rewardRoomClear: 200,
    rewardReachExit: 500,
    rewardDeath: -500,
    rewardSurvival: 0.1,
    rewardComboHit: 25,
    rewardTimePenalty: -0.01,
    
    // Persistence
    autoSaveInterval: 10,
    storageKey: 'ninja-gaiden-ai-model',
  },
  
  audio: {
    masterVolume: 0.7,
    musicVolume: 0.5,
    sfxVolume: 0.8,
    enabled: true,
  },
};

/**
 * Color palette for consistent pixel art styling
 * Based on a retro ninja/samurai aesthetic
 */
export const COLORS = {
  // Primary palette
  black: 0x0a0a0a,
  darkGray: 0x1a1a2e,
  midGray: 0x4a4a6a,
  lightGray: 0x8a8aaa,
  white: 0xf0f0f0,
  
  // Ninja colors
  ninjaDark: 0x1a1a1a,
  ninjaMid: 0x2a2a3a,
  ninjaHighlight: 0x4a4a5a,
  
  // Accent colors
  red: 0xc0392b,
  darkRed: 0x8b0000,
  blood: 0x8b0000,
  
  blue: 0x2980b9,
  darkBlue: 0x1a1a5a,
  skyBlue: 0x5dade2,
  
  green: 0x27ae60,
  darkGreen: 0x1e5631,
  
  gold: 0xf1c40f,
  orange: 0xe67e22,
  purple: 0x9b59b6,
  
  // UI colors
  healthBar: 0x27ae60,
  healthBarBg: 0x1a1a1a,
  manaBar: 0x2980b9,
  
  // Enemy colors
  enemyGrunt: 0x8b4513,
  enemyRanged: 0x4a0080,
  enemyFlying: 0x006400,
  enemyBoss: 0x8b0000,
  
  // Environment
  floorDark: 0x2a2a2a,
  floorLight: 0x3a3a3a,
  wallDark: 0x1a1a1a,
  wallLight: 0x2a2a2a,
  platform: 0x4a4a4a,
} as const;

/**
 * Visual constants for easy reference
 */
export const VISUAL = {
  COLORS: {
    PLAYER: 0x2a2a3a,
    PLAYER_ACCENT: 0x1a1a2a,
    ENEMY_GRUNT: 0x8b4513,
    ENEMY_RANGED: 0x4a0080,
    ENEMY_FLYING: 0x006400,
    BOSS: 0x8b0000,
    HEALTH_BAR_BG: 0x1a1a1a,
    HEALTH_BAR_FG: 0x27ae60,
    HEALTH_BAR_LOW: 0xc0392b,
  },
  TILE_SIZE: 32,
} as const;

/**
 * Gameplay constants
 * These values control the feel and balance of the game
 */
export const GAMEPLAY = {
  // Player movement
  PLAYER_SPEED: 200,              // Horizontal movement speed (pixels/second)
  PLAYER_JUMP_FORCE: -400,        // Upward velocity when jumping (negative = up)
  PLAYER_MAX_FALL_SPEED: 500,     // Terminal velocity
  PLAYER_WALL_SLIDE_SPEED: 50,    // Speed when sliding down a wall
  PLAYER_WALL_JUMP_FORCE: {       // Velocity when wall jumping
    x: 250,
    y: -350,
  },
  
  // Combat
  PLAYER_MAX_HEALTH: 100,
  PLAYER_INVINCIBILITY_DURATION: 1000,  // ms of invincibility after taking damage
  PLAYER_INVINCIBILITY_FLASH_RATE: 100, // ms between visibility toggles during invincibility
  
  // Combo system
  COMBO_WINDOW: 500,              // ms window to continue a combo
  MAX_COMBO_MULTIPLIER: 5,        // Maximum damage multiplier from combos
  COMBO_SCORE_MULTIPLIER: 100,    // Score per combo hit
  
  // Projectiles
  SHURIKEN_SPEED: 400,
  SHURIKEN_LIFETIME: 2000,        // ms before shuriken despawns
  MAX_SHURIKENS: 5,               // Max shurikens on screen at once
  
  // Enemy defaults
  ENEMY_PATROL_SPEED: 50,
  ENEMY_CHASE_SPEED: 120,
  ENEMY_DETECTION_RANGE: 200,     // pixels
  ENEMY_ATTACK_RANGE: 40,         // pixels
  
  // Items
  HEALTH_PICKUP_AMOUNT: 25,
  POWER_UP_DURATION: 10000,       // ms duration of power-ups
  SPEED_BOOST_MULTIPLIER: 1.5,
  DAMAGE_BOOST_MULTIPLIER: 2,
  
  // Scoring
  ENEMY_KILL_SCORE: 100,
  BOSS_KILL_SCORE: 1000,
  TREASURE_SCORE: 250,
  ROOM_CLEAR_BONUS: 500,
  LEVEL_COMPLETE_BONUS: 2000,
} as const;

/**
 * Phaser game configuration export
 */
export const GAME_CONFIG: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  width: DEFAULT_CONFIG.render.width,
  height: DEFAULT_CONFIG.render.height,
  pixelArt: DEFAULT_CONFIG.render.pixelPerfect,
  backgroundColor: DEFAULT_CONFIG.render.backgroundColor,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: DEFAULT_CONFIG.physics.gravity,
      debug: DEFAULT_CONFIG.physics.debug,
    },
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
};

/**
 * Game states for scene management
 */
export const GAME_STATES = {
  BOOT: 'BootScene',
  PRELOAD: 'PreloadScene',
  MENU: 'MenuScene',
  GAME: 'GameScene',
  GAME_OVER: 'GameOverScene',
  AI_DASHBOARD: 'AIDashboardScene',
} as const;

/**
 * Input key mappings
 */
export const KEYS = {
  LEFT: ['LEFT', 'A'],
  RIGHT: ['RIGHT', 'D'],
  UP: ['UP', 'W'],
  DOWN: ['DOWN', 'S'],
  JUMP: ['SPACE', 'W', 'UP'],
  ATTACK: ['X', 'J'],
  SHURIKEN: ['Z', 'K'],
  DODGE: ['SHIFT'],
  PAUSE: ['ESC', 'P'],
  AI_TOGGLE: ['F1'],
} as const;
