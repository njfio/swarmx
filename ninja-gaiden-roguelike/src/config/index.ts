/**
 * Configuration Module Index
 * 
 * Central export point for all game configuration files.
 * Import from this module to access all game settings and constants.
 * 
 * @module config
 */

// Game configuration and Phaser setup
export {
  DEFAULT_CONFIG,
  GAME_CONFIG,
  COLORS,
  VISUAL,
  GAMEPLAY,
  GAME_STATES,
  KEYS,
} from './game.config';

export type {
  GameConfig,
  RenderConfig,
  PhysicsConfig,
  PlayerConfig,
  CombatConfig,
  DungeonConfig,
  EnemyConfig,
  EnemyTypeConfig,
  AIConfig,
  AudioConfig,
} from './game.config';

// Game constants (enums, types, identifiers)
export {
  TileType,
  RoomType,
  EnemyType,
  EnemyState,
  ItemCategory,
  ItemType,
  ItemRarity,
  PlayerState,
  AttackType,
  AIAction,
  AIStateFeature,
  AI_STATE_SIZE,
  AI_ACTION_SIZE,
  COLLISION_CATEGORIES,
  RENDER_DEPTH,
  ANIMATION_FPS,
  INPUT_ACTIONS,
  DEFAULT_KEY_BINDINGS,
  SFX,
  MUSIC,
  SCENES,
  EVENTS,
  SAVE_SLOTS,
  SAVE_VERSION,
  LIMITS,
  TILEMAP,
  WALKABLE_TILES,
  BLOCKING_TILES,
  HAZARDOUS_TILES,
  ENEMY_TIERS,
} from './constants';

// Game balance (tunable values)
export {
  PLAYER_BALANCE,
  COMBAT_BALANCE,
  PROJECTILE_BALANCE,
  ENEMY_STATS,
  ENEMY_SCALING,
  BOSS_PHASES,
  BOSS_ATTACK_PATTERNS,
  ENEMY_AI_BALANCE,
  DUNGEON_BALANCE,
  DIFFICULTY_SCALING,
  ITEM_DEFINITIONS,
  DROP_RATES,
  GOLD_DROPS,
  AI_TRAINING_BALANCE,
  AI_SENSOR_BALANCE,
  SCORING_BALANCE,
  HIGH_SCORE_CONFIG,
  VISUAL_BALANCE,
  AUDIO_BALANCE,
  PERFORMANCE_BALANCE,
  getScaledEnemyStats,
  getXpForLevel,
  getGoldDrop,
  getRandomRarity,
} from './balance';

// AI configuration
export {
  ACTION_INDICES,
  REWARDS,
  DEFAULT_AI_CONFIG,
} from './ai.config';

export type {
  AIAction as AIActionType,
  GameState,
  Experience,
  AIMetrics,
  GameEvents,
  NetworkWeights,
  AIConfig as AIConfigType,
} from './ai.config';

export {
  DEFAULT_EXTENDED_AI_CONFIG,
} from './ai.defaults';

export type {
  ExtendedAIConfig,
} from './ai.defaults';

// Accessibility configuration
export {
  ColorblindMode,
  DEFAULT_ACCESSIBILITY_SETTINGS,
  ACCESSIBILITY_CONSTRAINTS,
  SCREEN_READER_MESSAGES,
  DEFAULT_VISUAL_QUALITY,
  QUALITY_PRESETS,
  COLORBLIND_FILTERS,
  DEFAULT_CONTROL_REMAPPING,
  HIGH_CONTRAST_COLORS,
  TEXT_SCALES,
  REDUCED_MOTION_SETTINGS,
} from './accessibility';

export type {
  AccessibilitySettings,
  VisualQualitySettings,
  ControlRemapping,
} from './accessibility';
