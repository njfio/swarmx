/**
 * Game Configuration - All tuneable parameters centralized here
 */

export const CONFIG = {
  // Grid settings
  GRID: {
    WIDTH: 10,
    HEIGHT: 20,
    CELL_SIZE: 30,
    EMPTY: 0,
    COLORS: {
      0: 0x1a1a2e, // Empty - dark blue/black
      1: 0x00f5ff, // I - cyan
      2: 0xffd700, // O - yellow
      3: 0x9932cc, // T - purple
      4: 0x00ff00, // S - green
      5: 0xff0000, // Z - red
      6: 0x0000ff, // J - blue
      7: 0xff8c00  // L - orange
    }
  },

  // Tetromino definitions
  TETROMINOES: {
    I: {
      shape: [[0,0,0,0], [1,1,1,1], [0,0,0,0], [0,0,0,0]],
      color: 1,
      weapon: 'laser'
    },
    O: {
      shape: [[2,2], [2,2]],
      color: 2,
      weapon: 'shield'
    },
    T: {
      shape: [[0,3,0], [3,3,3], [0,0,0]],
      color: 3,
      weapon: 'explosion'
    },
    S: {
      shape: [[0,4,4], [4,4,0], [0,0,0]],
      color: 4,
      weapon: 'poison'
    },
    Z: {
      shape: [[5,5,0], [0,5,5], [0,0,0]],
      color: 5,
      weapon: 'fire'
    },
    J: {
      shape: [[6,0,0], [6,6,6], [0,0,0]],
      color: 6,
      weapon: 'ice'
    },
    L: {
      shape: [[0,0,7], [7,7,7], [0,0,0]],
      color: 7,
      weapon: 'lightning'
    }
  },

  // Piece settings
  PIECE: {
    LOCK_DELAY: 500,        // ms before piece locks
    DAS_DELAY: 170,         // Delayed Auto Shift initial delay
    DAS_REPEAT: 50,         // DAS repeat rate
    SOFT_DROP_MULTIPLIER: 2,
    GRAVITY_BASE: 1000       // ms per cell drop at level 1
  },

  // Line clear rewards
  LINE_CLEAR: {
    SCORES: [0, 100, 300, 500, 800], // 0, 1, 2, 3, 4 lines
    COMBO_MULTIPLIER: 0.5,
    WEAPON_DAMAGE_BASE: 10
  },

  // Enemy settings
  ENEMY: {
    MAX_ACTIVE: 150,
    SPAWN_INTERVAL_BASE: 2000,  // ms between spawns at wave 1
    SPAWN_INTERVAL_MIN: 200,    // minimum spawn interval
    TYPES: {
      basic: {
        health: 20,
        speed: 50,
        damage: 5,
        xp: 10,
        color: 0xff4444
      },
      fast: {
        health: 10,
        speed: 120,
        damage: 3,
        xp: 15,
        color: 0xffff44
      },
      tank: {
        health: 80,
        speed: 25,
        damage: 15,
        xp: 30,
        color: 0x4444ff
      },
      ranged: {
        health: 15,
        speed: 40,
        damage: 8,
        xp: 20,
        color: 0xff44ff,
        shootsProjectile: true
      },
      boss: {
        health: 500,
        speed: 20,
        damage: 25,
        xp: 100,
        color: 0xff0000,
        isBoss: true
      }
    },
    SIZE: 20
  },

  // Wave settings
  WAVES: {
    BOSS_EVERY: 10,         // Boss appears every N waves
    DIFFICULTY_SCALE: 1.2,  // Health/speed multiplier per wave
    ENEMY_COUNT_BASE: 5,    // Enemies in wave 1
    ENEMY_COUNT_SCALE: 1.5  // Multiplier per wave
  },

  // Player settings
  PLAYER: {
    MAX_HEALTH: 100,
    HEALTH_REGEN: 0,        // Per second
    INVULNERABILITY_TIME: 1000, // ms after taking damage
    XP_PER_LEVEL: [100, 150, 225, 340, 500, 750, 1125, 1690, 2535, 3800],
    MAX_LEVEL: 10
  },

  // Weapon effects
  WEAPONS: {
    laser: {
      damage: 15,
      range: 'full_width',
      aoe: false
    },
    shield: {
      damage: 5,
      range: 'adjacent',
      aoe: true,
      shieldDuration: 3000
    },
    explosion: {
      damage: 25,
      range: 'large_aoe',
      aoe: true
    },
    poison: {
      damage: 8,
      range: 'medium_aoe',
      aoe: true,
      dotDuration: 3000,
      dotDamage: 3
    },
    fire: {
      damage: 12,
      range: 'line',
      aoe: false,
      burnDuration: 2000
    },
    ice: {
      damage: 10,
      range: 'medium_aoe',
      aoe: true,
      freezeDuration: 2000
    },
    lightning: {
      damage: 20,
      range: 'chain',
      aoe: true,
      chainCount: 3
    }
  },

  // AI settings
  AI: {
    STATE_SIZE: 231,         // Flattened observation vector size
    ACTION_SIZE: 8,          // Number of discrete actions
    HIDDEN_LAYERS: [256, 128, 64],
    LEARNING_RATE: 0.001,
    GAMMA: 0.99,             // Discount factor
    EPSILON_START: 1.0,
    EPSILON_END: 0.01,
    EPSILON_DECAY: 0.995,
    BATCH_SIZE: 64,
    REPLAY_BUFFER_SIZE: 50000,
    TARGET_UPDATE_FREQ: 1000, // Steps between target network updates
    DECISION_INTERVAL: 100,  // Base ms between AI decisions (dynamic based on speed)
    DECISION_INTERVAL_MS: 100, // Legacy reference for GameScene
    // Reward shaping constants
    REWARD_LINE_CLEAR: 1.0,
    REWARD_MULTI_LINE: 0.5,
    REWARD_TETRIS: 2.0,
    REWARD_SURVIVAL: 0.01,
    REWARD_ENEMY_KILL: 0.5,
    REWARD_BOSS_KILL: 5.0,
    REWARD_LEVEL_UP: 2.0,
    REWARD_PENALTY_DAMAGE: -0.1,
    REWARD_PENALTY_DEATH: -10.0,
    // State encoding flags
    GRID_FEATURES: true,
    PIECE_FEATURES: true,
    ENEMY_FEATURES: true,
    PLAYER_FEATURES: true
  },

  // Actions
  ACTIONS: {
    NONE: 0,
    MOVE_LEFT: 1,
    MOVE_RIGHT: 2,
    ROTATE_CW: 3,
    ROTATE_CCW: 4,
    SOFT_DROP: 5,
    HARD_DROP: 6,
    HOLD: 7
  },

  // Game modes
  MODES: {
    TRAIN: 'train',     // AI training at high speed
    WATCH: 'watch',     // AI playing at normal speed
    PLAY: 'play'        // Human control
  },

  // Object pooling
  POOL: {
    ENEMY_INITIAL: 50,
    ENEMY_MAX: 200,
    PROJECTILE_INITIAL: 30,
    PROJECTILE_MAX: 100,
    XP_ORB_INITIAL: 50,
    XP_ORB_MAX: 150,
    PARTICLE_INITIAL: 100,
    PARTICLE_MAX: 300
  },

  // Performance
  PERFORMANCE: {
    TARGET_FPS: 60,
    AI_THROTTLE_MS: 100,
    MAX_DELTA_MS: 100       // Cap delta to prevent spiral of death
  },

  // Canvas dimensions
  CANVAS_WIDTH: 1200,
  CANVAS_HEIGHT: 800,

  // Grid positioning
  GRID_WIDTH: 10,
  GRID_HEIGHT: 20,
  CELL_SIZE: 30,
  GRID_OFFSET_X: 50,
  GRID_OFFSET_Y: 100,

  // Player state aliases (for convenience)
  PLAYER_STARTING_HEALTH: 100,
  PLAYER_MAX_HEALTH: 100,

  // XP system
  BASE_XP_PER_LEVEL: 100,
  XP_GROWTH_RATE: 1.5,

  // Wave timing
  WAVE_DURATION_MS: 30000,
  BOSS_INTERVAL: 10,
  ENEMY_SPAWN_INTERVAL_MS: 2000,
  BASE_ENEMIES_PER_WAVE: 5,
  ENEMIES_PER_WAVE_INCREASE: 2,
  MAX_ENEMIES: 150,

  // Scoring
  SCORE_SINGLE: 100,
  SCORE_DOUBLE: 300,
  SCORE_TRIPLE: 500,
  SCORE_TETRIS: 800,
  SCORE_COMBO_MULTIPLIER: 0.5,

  // Line clear combat
  LINE_CLEAR_DAMAGE: 10,
  LINE_CLEAR_RADIUS: 200
};

// Freeze nested objects to prevent accidental mutation
Object.freeze(CONFIG.GRID);
Object.freeze(CONFIG.GRID.COLORS);
Object.freeze(CONFIG.TETROMINOES);
Object.freeze(CONFIG.TETROMINOES.I);
Object.freeze(CONFIG.TETROMINOES.O);
Object.freeze(CONFIG.TETROMINOES.T);
Object.freeze(CONFIG.TETROMINOES.S);
Object.freeze(CONFIG.TETROMINOES.Z);
Object.freeze(CONFIG.TETROMINOES.J);
Object.freeze(CONFIG.TETROMINOES.L);
Object.freeze(CONFIG.PIECE);
Object.freeze(CONFIG.LINE_CLEAR);
Object.freeze(CONFIG.LINE_CLEAR.SCORES);
Object.freeze(CONFIG.ENEMY);
Object.freeze(CONFIG.ENEMY.TYPES);
Object.freeze(CONFIG.ENEMY.TYPES.basic);
Object.freeze(CONFIG.ENEMY.TYPES.fast);
Object.freeze(CONFIG.ENEMY.TYPES.tank);
Object.freeze(CONFIG.ENEMY.TYPES.ranged);
Object.freeze(CONFIG.ENEMY.TYPES.boss);
Object.freeze(CONFIG.WAVES);
Object.freeze(CONFIG.PLAYER);
Object.freeze(CONFIG.PLAYER.XP_PER_LEVEL);
Object.freeze(CONFIG.WEAPONS);
Object.freeze(CONFIG.WEAPONS.laser);
Object.freeze(CONFIG.WEAPONS.shield);
Object.freeze(CONFIG.WEAPONS.explosion);
Object.freeze(CONFIG.WEAPONS.poison);
Object.freeze(CONFIG.WEAPONS.fire);
Object.freeze(CONFIG.WEAPONS.ice);
Object.freeze(CONFIG.WEAPONS.lightning);
Object.freeze(CONFIG.AI);
Object.freeze(CONFIG.AI.HIDDEN_LAYERS);
Object.freeze(CONFIG.ACTIONS);
Object.freeze(CONFIG.MODES);
Object.freeze(CONFIG.POOL);
Object.freeze(CONFIG.PERFORMANCE);
