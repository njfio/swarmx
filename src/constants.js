/**
 * Game Constants
 * All configurable values for the game in one place
 */

// Game Configuration
export const GAME_CONFIG = {
  width: 800,
  height: 600,
  tileSize: 32,
  gravity: 800,
  fps: 60,
  backgroundColor: '#1a1a2e'
};

// Scene Keys
export const SCENES = {
  BOOT: 'BootScene',
  MENU: 'MenuScene',
  GAME: 'GameScene',
  UI: 'UIScene'
};

// Physics Constants
export const PHYSICS = {
  gravity: 800,
  player: {
    speed: 200,
    jumpForce: -400,
    maxVelocityX: 400,
    maxVelocityY: 600,
    wallSlideSpeed: 100,
    wallJumpForce: { x: 250, y: -400 }
  }
};

// Combat Constants
export const COMBAT = {
  player: {
    maxHealth: 100,
    meleeDamage: 25,
    meleeRange: 40,
    meleeCooldown: 300,
    shurikenDamage: 15,
    shurikenSpeed: 400,
    maxShurikens: 10,
    invincibilityDuration: 1000
  },
  enemies: {
    goblin: {
      health: 50,
      damage: 10,
      speed: 80,
      attackRange: 40,
      attackCooldown: 1000
    },
    bat: {
      health: 30,
      damage: 8,
      speed: 120,
      swoopRange: 150,
      swoopSpeed: 300
    },
    skeleton: {
      health: 40,
      damage: 12,
      speed: 60,
      attackRange: 300,
      attackCooldown: 2000,
      projectileSpeed: 200,
      projectileDamage: 15
    }
  }
};

// Enemy States
export const ENEMY_STATES = {
  IDLE: 'idle',
  PATROL: 'patrol',
  CHASE: 'chase',
  ATTACK: 'attack',
  FLY: 'fly',
  SWOOP: 'swoop',
  HURT: 'hurt',
  DEATH: 'death'
};

// Player States
export const PLAYER_STATES = {
  IDLE: 'idle',
  RUN: 'run',
  JUMP: 'jump',
  FALL: 'fall',
  WALL_SLIDE: 'wallSlide',
  WALL_JUMP: 'wallJump',
  ATTACK: 'attack',
  HURT: 'hurt',
  DEATH: 'death'
};

// Item Types and Constants
export const ITEMS = {
  healthPotion: {
    healAmount: 25,
    rarity: 0.3
  },
  shurikenAmmo: {
    amount: 5,
    rarity: 0.4
  },
  speedBoost: {
    multiplier: 1.5,
    duration: 5000,
    rarity: 0.15
  },
  damageBoost: {
    multiplier: 2,
    duration: 5000,
    rarity: 0.1
  },
  invincibility: {
    duration: 3000,
    rarity: 0.05
  }
};

// Dungeon Generation
export const DUNGEON = {
  minRooms: 5,
  maxRooms: 12,
  minRoomSize: 5,
  maxRoomSize: 12,
  corridorWidth: 2,
  mapWidth: 50,
  mapHeight: 40
};

// Tile Types
export const TILES = {
  EMPTY: 0,
  WALL: 1,
  FLOOR: 2,
  PLATFORM: 3,
  CORRIDOR: 4
};

// Colors (as hex numbers)
export const COLORS = {
  ninja: {
    primary: 0x2C3E50,
    secondary: 0x1A252F,
    accent: 0xE74C3C,
    eyes: 0xFFFFFF
  },
  goblin: {
    primary: 0x27AE60,
    secondary: 0x1E8449,
    eyes: 0xE74C3C
  },
  bat: {
    primary: 0x8E44AD,
    secondary: 0x6C3483,
    eyes: 0xF1C40F
  },
  skeleton: {
    primary: 0xECF0F1,
    secondary: 0xBDC3C7,
    eyes: 0xE74C3C,
    bone: 0xF5DEB3
  },
  items: {
    healthPotion: 0xE74C3C,
    shuriken: 0xC0C0C0,
    speedBoost: 0x3498DB,
    damageBoost: 0xE67E22,
    invincibility: 0xF1C40F
  },
  dungeon: {
    wall: 0x2C3E50,
    floor: 0x34495E,
    platform: 0x5D6D7E,
    background: 0x1A1A2E
  },
  ui: {
    healthBar: 0x2ECC71,
    healthBarBg: 0x34495E,
    text: 0xFFFFFF,
    textShadow: 0x000000
  }
};

// Animation Keys
export const ANIMATIONS = {
  ninja: {
    idle: 'ninja_idle',
    run: 'ninja_run',
    jump: 'ninja_jump',
    fall: 'ninja_fall',
    wallSlide: 'ninja_wallSlide',
    wallJump: 'ninja_wallJump',
    attack: 'ninja_attack',
    death: 'ninja_death'
  },
  goblin: {
    idle: 'goblin_idle',
    walk: 'goblin_walk',
    attack: 'goblin_attack',
    hurt: 'goblin_hurt',
    death: 'goblin_death'
  },
  bat: {
    fly: 'bat_fly',
    swoop: 'bat_swoop',
    hurt: 'bat_hurt',
    death: 'bat_death'
  },
  skeleton: {
    idle: 'skeleton_idle',
    walk: 'skeleton_walk',
    attack: 'skeleton_attack',
    hurt: 'skeleton_hurt',
    death: 'skeleton_death'
  }
};

// Game Events
export const EVENTS = {
  PLAYER_HURT: 'playerHurt',
  PLAYER_HEAL: 'playerHeal',
  PLAYER_DEATH: 'playerDeath',
  PLAYER_ATTACK: 'playerAttack',
  PLAYER_ATTACK_END: 'playerAttackEnd',
  PLAYER_SHURIKEN: 'playerShuriken',
  ENEMY_KILLED: 'enemyKilled',
  ENEMY_ATTACK: 'enemyAttack',
  ENEMY_ATTACK_END: 'enemyAttackEnd',
  ITEM_COLLECTED: 'itemCollected',
  LEVEL_COMPLETE: 'levelComplete',
  GAME_OVER: 'gameOver',
  AI_GENERATION: 'aiGeneration',
  AI_FITNESS_UPDATE: 'aiFitnessUpdate'
};

// AI Configuration
export const AI_CONFIG = {
  populationSize: 10,
  mutationRate: 0.1,
  crossoverRate: 0.7,
  elitismCount: 2,
  stateSize: 10,  // Number of state variables
  actionSize: 5,  // Number of possible actions
  decisionInterval: 100,  // ms between AI decisions
  maxGenerations: 100,
  fitnessWeights: {
    distance: 0.1,
    enemiesKilled: 50,
    itemsCollected: 10,
    levelsCompleted: 200,
    healthRemaining: 0.5,
    survivalTime: 0.01
  }
};

// AI Actions
export const AI_ACTIONS = {
  NONE: 0,
  MOVE_LEFT: 1,
  MOVE_RIGHT: 2,
  JUMP: 3,
  ATTACK: 4,
  THROW_SHURIKEN: 5
};

// Difficulty Scaling
export const DIFFICULTY = {
  baseEnemyCount: 3,
  enemiesPerLevel: 1,
  enemyHealthMultiplier: 0.1,
  enemyDamageMultiplier: 0.05,
  maxEnemyCount: 15
};

// Performance Limits
export const PERFORMANCE = {
  maxEntities: 50,
  maxParticles: 100,
  aiUpdateInterval: 5,  // Update AI every N frames
  dungeonGenerationTimeout: 100  // ms
};
