// Game configuration constants
export const GAME_CONFIG = {
  width: 800,
  height: 600,
  tileSize: 32,
  physics: 'arcade'
};

// Physics constants
export const PHYSICS = {
  gravity: 980,
  player: {
    speed: 200,
    jumpForce: -400,
    maxVelocityX: 300,
    maxVelocityY: 600,
    wallSlideSpeed: 100,
    wallJumpForce: { x: 250, y: -350 }
  },
  enemies: {
    gravity: 980
  }
};

// Combat constants
export const COMBAT = {
  player: {
    meleeDamage: 25,
    meleeRange: 40,
    meleeCooldown: 300,
    shurikenDamage: 15,
    shurikenSpeed: 400,
    maxShurikens: 10,
    invincibilityDuration: 1000,
    maxHealth: 100
  },
  enemies: {
    goblin: {
      health: 50,
      damage: 10,
      speed: 100,
      attackRange: 35,
      attackCooldown: 1000
    },
    bat: {
      health: 30,
      damage: 8,
      speed: 150,
      swoopSpeed: 250,
      swoopRange: 150
    },
    skeleton: {
      health: 40,
      damage: 12,
      speed: 80,
      attackRange: 300,
      attackCooldown: 2000,
      projectileSpeed: 250,
      projectileDamage: 15
    }
  }
};

// Dungeon generation constants
export const DUNGEON = {
  minWidth: 80,
  minHeight: 60,
  minRoomSize: 8,
  maxRoomSize: 16,
  minRooms: 5,
  maxRooms: 12,
  corridorWidth: 3,
  maxIterations: 100
};

// Item constants
export const ITEMS = {
  healthPotion: {
    healAmount: 25,
    spawnChance: 0.15
  },
  shuriken: {
    ammoAmount: 5,
    spawnChance: 0.2
  },
  powerUps: {
    speedBoost: {
      duration: 10000,
      multiplier: 1.5,
      spawnChance: 0.05
    },
    damageBoost: {
      duration: 10000,
      multiplier: 2.0,
      spawnChance: 0.05
    },
    invincibility: {
      duration: 5000,
      spawnChance: 0.03
    }
  }
};

// AI constants
export const AI = {
  populationSize: 15,
  mutationRate: 0.08,
  crossoverRate: 0.7,
  eliteCount: 3,
  observationRadius: 300,
  decisionInterval: 5, // frames
  fitnessWeights: {
    distanceTraveled: 0.01,
    enemiesKilled: 10,
    itemsCollected: 5,
    levelsCompleted: 100,
    healthRemaining: 0.5,
    damageTaken: -2
  },
  genomeSize: 50 // weights for simple neural network
};

// Enemy states
export const ENEMY_STATES = {
  IDLE: 'idle',
  PATROL: 'patrol',
  CHASE: 'chase',
  ATTACK: 'attack',
  HURT: 'hurt',
  DEATH: 'death',
  FLY: 'fly',
  SWOOP: 'swoop'
};

// Player states
export const PLAYER_STATES = {
  IDLE: 'idle',
  RUN: 'run',
  JUMP: 'jump',
  FALL: 'fall',
  ATTACK: 'attack',
  WALL_SLIDE: 'wallSlide',
  WALL_JUMP: 'wallJump',
  HURT: 'hurt',
  DEATH: 'death'
};

// Colors (for procedural sprite generation)
export const COLORS = {
  ninja: {
    primary: 0x2D2D2D, // Dark gray/black
    secondary: 0x8B0000, // Dark red
    skin: 0xFFDBB4, // Skin tone
    eyes: 0xFFFFFF
  },
  goblin: {
    primary: 0x228B22, // Forest green
    secondary: 0x32CD32, // Lime green
    eyes: 0xFF0000
  },
  bat: {
    primary: 0x4B0082, // Indigo
    secondary: 0x8B008B, // Dark magenta
    eyes: 0xFFFF00
  },
  skeleton: {
    primary: 0xFFF8DC, // Cornsilk (bone white)
    secondary: 0xD2B48C, // Tan
    eyes: 0x000000,
    projectile: 0x8B4513 // Saddle brown (bone projectile)
  },
  dungeon: {
    floor: 0x4A4A4A,
    wall: 0x2F2F2F,
    wallHighlight: 0x3A3A3A,
    ceiling: 0x1A1A1A
  },
  items: {
    healthPotion: 0xFF0000,
    shuriken: 0xC0C0C0,
    speedBoost: 0x00FF00,
    damageBoost: 0xFF4500,
    invincibility: 0xFFD700
  },
  ui: {
    healthBar: 0x00FF00,
    healthBarBg: 0x333333,
    text: 0xFFFFFF,
    background: 0x000000
  }
};

// Animation frame counts
export const ANIMATIONS = {
  idle: 4,
  run: 6,
  jump: 2,
  attack: 4,
  death: 5,
  wallSlide: 2,
  patrol: 4,
  fly: 4,
  swoop: 2,
  hurt: 2
};

// Tile types
export const TILES = {
  EMPTY: 0,
  FLOOR: 1,
  WALL: 2,
  CEILING: 3,
  PLATFORM: 4,
  SPIKE: 5
};

// Scene keys
export const SCENES = {
  BOOT: 'BootScene',
  MENU: 'MenuScene',
  GAME: 'GameScene',
  UI: 'UIScene'
};

// Event names
export const EVENTS = {
  PLAYER_HURT: 'playerHurt',
  PLAYER_DEATH: 'playerDeath',
  ENEMY_KILLED: 'enemyKilled',
  ITEM_COLLECTED: 'itemCollected',
  LEVEL_COMPLETE: 'levelComplete',
  GAME_OVER: 'gameOver',
  AI_GENERATION_COMPLETE: 'aiGenerationComplete',
  AI_STATS_UPDATE: 'aiStatsUpdate'
};
