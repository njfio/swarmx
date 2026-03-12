// Game Constants
export const GAME_WIDTH = 800;
export const GAME_HEIGHT = 600;

// Physics
export const GRAVITY = 600;
export const PLAYER_SPEED = 200;
export const PLAYER_JUMP_VELOCITY = -400;
export const PLAYER_CLIMB_SPEED = 100;
export const BUBBLE_SPEED = 300;
export const BUBBLE_LIFETIME = 5000; // ms

// Game Settings
export const STARTING_LIVES = 3;
export const INVINCIBILITY_TIME = 2000; // ms

// Enemy Types
export const ENEMY_TYPES = {
  SCORPION: 'scorpion',
  CROCODILE: 'crocodile',
  GHOST: 'ghost'
};

// Enemy Settings
export const ENEMY_SPEED = {
  SCORPION: 80,
  CROCODILE: 50,
  GHOST: 120
};

// Points
export const POINTS = {
  TREASURE: 500,
  DIAMOND: 1000,
  FOOD: 200,
  POWERUP: 300,
  ENEMY_DEFEATED: 100,
  ENEMY_TRAPPED: 50
};

// Colors (for retro palette)
export const COLORS = {
  BACKGROUND: 0x0f380f,
  PLATFORM: 0x306230,
  PLAYER: 0x9bbc0f,
  ENEMY: 0x8bac0f,
  BUBBLE: 0x9bbc0f,
  VINE: 0x306230,
  TEXT: 0x9bbc0f
};

// AI Configuration
export const AI_CONFIG = {
  LEARNING_RATE: 0.1,
  DISCOUNT_FACTOR: 0.95,
  EXPLORATION_RATE: 1.0,
  EXPLORATION_DECAY: 0.995,
  MIN_EXPLORATION_RATE: 0.01,
  STATE_BINS: {
    POSITION_X: 10,
    POSITION_Y: 10,
    VELOCITY_X: 5,
    VELOCITY_Y: 5,
    ENEMY_DISTANCE: 6,
    ITEM_DISTANCE: 6
  }
};

// AI Actions
export const AI_ACTIONS = {
  IDLE: 'idle',
  MOVE_LEFT: 'move_left',
  MOVE_RIGHT: 'move_right',
  JUMP: 'jump',
  BUBBLE: 'bubble',
  CLIMB_UP: 'climb_up',
  CLIMB_DOWN: 'climb_down'
};

// AI Rewards
export const AI_REWARDS = {
  SCORE_GAIN: 0.01,         // Per point scored
  ENEMY_DEFEATED: 50,       // Popping trapped enemy
  ITEM_COLLECTED: 20,       // Collecting any item
  PROGRESS_RIGHT: 0.1,      // Moving right (Pitfall progress)
  DAMAGE_TAKEN: -100,       // Taking damage
  DEATH: -200,              // Dying
  TIME_PENALTY: -0.1,       // Per frame to encourage progress
  STUCK_PENALTY: -1,        // Not moving for too long
  VINE_SWING_BONUS: 5       // Using vine mechanics
};