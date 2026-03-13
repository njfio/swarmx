/**
 * Game Constants
 * 
 * Central repository for all game constants, enums, and type definitions.
 * These values define the game's structure and should rarely change.
 * 
 * For gameplay balance values that need tuning, see balance.ts
 * 
 * @module config/constants
 */

// ============ Tile Types ============

/**
 * Types of tiles that can exist in the dungeon
 */
export enum TileType {
  VOID = 0,       // Empty space (unexplored)
  FLOOR = 1,      // Walkable floor
  WALL = 2,       // Solid wall
  DOOR = 3,       // Openable door
  STAIRS_DOWN = 4,// Exit to next floor
  STAIRS_UP = 5,  // Entrance from previous floor
  CORRIDOR = 6,   // Corridor floor
  CHEST = 7,      // Treasure chest
  TRAP = 8,       // Hidden trap
  LAVA = 9,       // Damaging lava
  WATER = 10,     // Water tile
  SPIKE = 11,     // Spike trap
}

/**
 * Whether a tile type is walkable
 */
export const WALKABLE_TILES = new Set([
  TileType.FLOOR,
  TileType.CORRIDOR,
  TileType.DOOR,
  TileType.STAIRS_DOWN,
  TileType.STAIRS_UP,
  TileType.WATER,  // Can walk in water (slowed)
]);

/**
 * Whether a tile type blocks movement
 */
export const BLOCKING_TILES = new Set([
  TileType.VOID,
  TileType.WALL,
]);

/**
 * Whether a tile type causes damage
 */
export const HAZARDOUS_TILES = new Set([
  TileType.TRAP,
  TileType.LAVA,
  TileType.SPIKE,
]);

// ============ Room Types ============

/**
 * Types of rooms in the dungeon
 */
export enum RoomType {
  NORMAL = 'normal',      // Standard room with enemies/items
  START = 'start',        // Player spawn room
  EXIT = 'exit',          // Stairs to next floor
  TREASURE = 'treasure',  // Extra loot
  BOSS = 'boss',          // Boss encounter
  TRAP = 'trap',          // Room with traps
  SHOP = 'shop',          // Merchant room (future)
  SHRINE = 'shrine',      // Buff/debuff room (future)
}

// ============ Enemy Types ============

/**
 * Enemy type definitions
 */
export enum EnemyType {
  GRUNT = 'grunt',        // Basic melee enemy
  RANGED = 'ranged',      // Projectile enemy
  FLYING = 'flying',      // Flying enemy
  TANK = 'tank',          // Slow, high health
  ASSASSIN = 'assassin',  // Fast, low health
  BOSS = 'boss',          // Boss enemy
  MINI_BOSS = 'mini_boss',// Mid-boss
}

/**
 * Enemy AI states
 */
export enum EnemyState {
  IDLE = 'idle',
  PATROL = 'patrol',
  ALERT = 'alert',
  CHASE = 'chase',
  ATTACK = 'attack',
  FLEE = 'flee',
  STUNNED = 'stunned',
  DEAD = 'dead',
}

/**
 * Enemy difficulty tiers based on floor level
 */
export const ENEMY_TIERS: Record<number, EnemyType[]> = {
  1: [EnemyType.GRUNT],
  2: [EnemyType.GRUNT, EnemyType.RANGED],
  3: [EnemyType.GRUNT, EnemyType.RANGED, EnemyType.FLYING],
  4: [EnemyType.GRUNT, EnemyType.RANGED, EnemyType.FLYING, EnemyType.TANK],
  5: [EnemyType.GRUNT, EnemyType.RANGED, EnemyType.FLYING, EnemyType.TANK, EnemyType.ASSASSIN],
};

// ============ Item Types ============

/**
 * Item categories
 */
export enum ItemCategory {
  WEAPON = 'weapon',
  ARMOR = 'armor',
  CONSUMABLE = 'consumable',
  KEY = 'key',
  QUEST = 'quest',
  GOLD = 'gold',
}

/**
 * Specific item types
 */
export enum ItemType {
  // Weapons
  KATANA = 'katana',
  SHURIKEN = 'shuriken',
  KUNAI = 'kunai',
  FIRE_SCROLL = 'fire_scroll',
  
  // Armor
  LIGHT_ARMOR = 'light_armor',
  HEAVY_ARMOR = 'heavy_armor',
  NINJA_GARB = 'ninja_garb',
  
  // Consumables
  HEALTH_POTION = 'health_potion',
  STAMINA_POTION = 'stamina_potion',
  POWER_PILL = 'power_pill',
  SPEED_SCROLL = 'speed_scroll',
  INVINCIBILITY_STAR = 'invincibility_star',
  
  // Keys
  BRONZE_KEY = 'bronze_key',
  SILVER_KEY = 'silver_key',
  GOLD_KEY = 'gold_key',
  
  // Quest items
  ANCIENT_SCROLL = 'ancient_scroll',
  BOSS_TOKEN = 'boss_token',
  
  // Currency
  GOLD_COIN = 'gold_coin',
  GOLD_PILE = 'gold_pile',
  TREASURE_CHEST = 'treasure_chest',
}

/**
 * Item rarity levels
 */
export enum ItemRarity {
  COMMON = 'common',
  UNCOMMON = 'uncommon',
  RARE = 'rare',
  EPIC = 'epic',
  LEGENDARY = 'legendary',
}

// ============ Player States ============

/**
 * Player animation states
 */
export enum PlayerState {
  IDLE = 'idle',
  RUNNING = 'running',
  JUMPING = 'jumping',
  FALLING = 'falling',
  WALL_SLIDING = 'wall_sliding',
  WALL_JUMPING = 'wall_jumping',
  ATTACKING = 'attacking',
  ATTACKING_AIR = 'attacking_air',
  SHURIKEN_THROW = 'shuriken_throw',
  DODGING = 'dodging',
  HURT = 'hurt',
  DEAD = 'dead',
  CLIMBING = 'climbing',
  DASHING = 'dashing',
}

/**
 * Attack combo types
 */
export enum AttackType {
  LIGHT = 'light',
  HEAVY = 'heavy',
  SPECIAL = 'special',
  AERIAL = 'aerial',
  SHURIKEN = 'shuriken',
  KUNAI = 'kunai',
  FIREBALL = 'fireball',
  ULTIMATE = 'ultimate',
}

// ============ AI System ============

/**
 * Actions available to the AI agent
 */
export enum AIAction {
  IDLE = 0,
  MOVE_LEFT = 1,
  MOVE_RIGHT = 2,
  JUMP = 3,
  JUMP_LEFT = 4,
  JUMP_RIGHT = 5,
  ATTACK_LIGHT = 6,
  ATTACK_HEAVY = 7,
  ATTACK_SPECIAL = 8,
  DODGE = 9,
  USE_ITEM = 10,
  SHURIKEN = 11,
}

/**
 * State features for AI observation
 */
export enum AIStateFeature {
  PLAYER_X = 0,
  PLAYER_Y = 1,
  PLAYER_VEL_X = 2,
  PLAYER_VEL_Y = 3,
  PLAYER_HEALTH = 4,
  PLAYER_STAMINA = 5,
  IS_GROUNDED = 6,
  IS_WALL_SLIDING = 7,
  NEAREST_ENEMY_X = 8,
  NEAREST_ENEMY_Y = 9,
  NEAREST_ENEMY_DIST = 10,
  NEAREST_ENEMY_HEALTH = 11,
  NEAREST_ITEM_X = 12,
  NEAREST_ITEM_Y = 13,
  NEAREST_ITEM_DIST = 14,
  ROOMS_CLEARED = 15,
  CURRENT_FLOOR = 16,
  FACING_DIRECTION = 17,
  COMBO_COUNT = 18,
}

/**
 * Total number of state features
 */
export const AI_STATE_SIZE = Object.keys(AIStateFeature).length / 2;

/**
 * Total number of possible actions
 */
export const AI_ACTION_SIZE = Object.keys(AIAction).length / 2;

// ============ Physics Constants ============

/**
 * Physics body categories for collision detection
 */
export const COLLISION_CATEGORIES = {
  PLAYER: 0x0001,
  ENEMY: 0x0002,
  PROJECTILE_PLAYER: 0x0004,
  PROJECTILE_ENEMY: 0x0008,
  WALL: 0x0010,
  FLOOR: 0x0020,
  ITEM: 0x0040,
  TRIGGER: 0x0080,
} as const;

// ============ Rendering ============

/**
 * Sprite layer depths for rendering order
 */
export const RENDER_DEPTH = {
  BACKGROUND: 0,
  FLOOR: 10,
  WALLS: 20,
  ITEMS: 30,
  ENEMIES: 40,
  PLAYER: 50,
  PROJECTILES: 60,
  EFFECTS: 70,
  UI_BACKGROUND: 80,
  UI: 90,
  UI_FOREGROUND: 100,
  DEBUG: 999,
} as const;

/**
 * Animation frame rates
 */
export const ANIMATION_FPS = {
  IDLE: 8,
  RUN: 12,
  JUMP: 10,
  ATTACK: 15,
  EFFECT: 20,
  UI: 10,
} as const;

// ============ Input ============

/**
 * Input action mappings
 */
export const INPUT_ACTIONS = {
  MOVE_LEFT: 'move_left',
  MOVE_RIGHT: 'move_right',
  MOVE_UP: 'move_up',
  MOVE_DOWN: 'move_down',
  JUMP: 'jump',
  ATTACK: 'attack',
  SHURIKEN: 'shuriken',
  DODGE: 'dodge',
  PAUSE: 'pause',
  INVENTORY: 'inventory',
  MAP: 'map',
  AI_TOGGLE: 'ai_toggle',
} as const;

/**
 * Default keyboard bindings
 */
export const DEFAULT_KEY_BINDINGS: Record<string, string[]> = {
  [INPUT_ACTIONS.MOVE_LEFT]: ['LEFT', 'A'],
  [INPUT_ACTIONS.MOVE_RIGHT]: ['RIGHT', 'D'],
  [INPUT_ACTIONS.MOVE_UP]: ['UP', 'W'],
  [INPUT_ACTIONS.MOVE_DOWN]: ['DOWN', 'S'],
  [INPUT_ACTIONS.JUMP]: ['SPACE'],
  [INPUT_ACTIONS.ATTACK]: ['X', 'J'],
  [INPUT_ACTIONS.SHURIKEN]: ['Z', 'K'],
  [INPUT_ACTIONS.DODGE]: ['SHIFT'],
  [INPUT_ACTIONS.PAUSE]: ['ESC', 'P'],
  [INPUT_ACTIONS.INVENTORY]: ['I', 'TAB'],
  [INPUT_ACTIONS.MAP]: ['M'],
  [INPUT_ACTIONS.AI_TOGGLE]: ['F1'],
} as const;

// ============ Audio ============

/**
 * Sound effect identifiers
 */
export const SFX = {
  // Player
  PLAYER_JUMP: 'player_jump',
  PLAYER_LAND: 'player_land',
  PLAYER_ATTACK_1: 'player_attack_1',
  PLAYER_ATTACK_2: 'player_attack_2',
  PLAYER_ATTACK_3: 'player_attack_3',
  PLAYER_HURT: 'player_hurt',
  PLAYER_DEATH: 'player_death',
  PLAYER_DODGE: 'player_dodge',
  PLAYER_WALL_SLIDE: 'player_wall_slide',
  
  // Projectiles
  SHURIKEN_THROW: 'shuriken_throw',
  SHURIKEN_HIT: 'shuriken_hit',
  FIREBALL_CAST: 'fireball_cast',
  FIREBALL_EXPLODE: 'fireball_explode',
  
  // Enemies
  ENEMY_HURT: 'enemy_hurt',
  ENEMY_DEATH: 'enemy_death',
  ENEMY_ALERT: 'enemy_alert',
  BOSS_ROAR: 'boss_roar',
  
  // Items
  ITEM_PICKUP: 'item_pickup',
  CHEST_OPEN: 'chest_open',
  KEY_USE: 'key_use',
  POTION_DRINK: 'potion_drink',
  
  // Environment
  DOOR_OPEN: 'door_open',
  DOOR_CLOSE: 'door_close',
  STAIRS_USE: 'stairs_use',
  TRAP_ACTIVATE: 'trap_activate',
  
  // UI
  MENU_SELECT: 'menu_select',
  MENU_BACK: 'menu_back',
  MENU_MOVE: 'menu_move',
  LEVEL_UP: 'level_up',
  ACHIEVEMENT: 'achievement',
} as const;

/**
 * Music track identifiers
 */
export const MUSIC = {
  MENU: 'music_menu',
  DUNGEON_CAVE: 'music_dungeon_cave',
  DUNGEON_CASTLE: 'music_dungeon_castle',
  DUNGEON_FOREST: 'music_dungeon_forest',
  BOSS_BATTLE: 'music_boss_battle',
  VICTORY: 'music_victory',
  GAME_OVER: 'music_game_over',
  AMBIENT: 'music_ambient',
} as const;

// ============ Scenes ============

/**
 * Scene names for scene management
 */
export const SCENES = {
  BOOT: 'BootScene',
  PRELOAD: 'PreloadScene',
  MENU: 'MenuScene',
  GAME: 'GameScene',
  GAME_OVER: 'GameOverScene',
  PAUSE: 'PauseScene',
  INVENTORY: 'InventoryScene',
  AI_DASHBOARD: 'AIDashboardScene',
  SETTINGS: 'SettingsScene',
} as const;

// ============ Events ============

/**
 * Game event names for the event bus
 */
export const EVENTS = {
  // Player events
  PLAYER_SPAWN: 'player:spawn',
  PLAYER_DEATH: 'player:death',
  PLAYER_HURT: 'player:hurt',
  PLAYER_HEAL: 'player:heal',
  PLAYER_LEVEL_UP: 'player:levelup',
  PLAYER_ATTACK: 'player:attack',
  PLAYER_DODGE: 'player:dodge',
  PLAYER_JUMP: 'player:jump',
  
  // Enemy events
  ENEMY_SPAWN: 'enemy:spawn',
  ENEMY_DEATH: 'enemy:death',
  ENEMY_HURT: 'enemy:hurt',
  ENEMY_ALERT: 'enemy:alert',
  BOSS_SPAWN: 'boss:spawn',
  BOSS_DEATH: 'boss:death',
  BOSS_PHASE_CHANGE: 'boss:phase_change',
  
  // Combat events
  COMBO_START: 'combo:start',
  COMBO_HIT: 'combo:hit',
  COMBO_END: 'combo:end',
  PROJECTILE_FIRE: 'projectile:fire',
  PROJECTILE_HIT: 'projectile:hit',
  
  // Item events
  ITEM_SPAWN: 'item:spawn',
  ITEM_COLLECT: 'item:collect',
  ITEM_USE: 'item:use',
  CHEST_OPEN: 'chest:open',
  
  // Dungeon events
  DUNGEON_GENERATED: 'dungeon:generated',
  FLOOR_ENTER: 'floor:enter',
  FLOOR_COMPLETE: 'floor:complete',
  ROOM_ENTER: 'room:enter',
  ROOM_CLEAR: 'room:clear',
  
  // Game events
  GAME_START: 'game:start',
  GAME_PAUSE: 'game:pause',
  GAME_RESUME: 'game:resume',
  GAME_OVER: 'game:over',
  GAME_WIN: 'game:win',
  
  // AI events
  AI_TOGGLE: 'ai:toggle',
  AI_ACTION: 'ai:action',
  AI_REWARD: 'ai:reward',
  AI_EPISODE_START: 'ai:episode_start',
  AI_EPISODE_END: 'ai:episode_end',
  AI_TRAIN_STEP: 'ai:train_step',
  AI_MODEL_SAVE: 'ai:model_save',
  AI_MODEL_LOAD: 'ai:model_load',
  
  // UI events
  UI_HEALTH_UPDATE: 'ui:health_update',
  UI_STAMINA_UPDATE: 'ui:stamina_update',
  UI_SCORE_UPDATE: 'ui:score_update',
  UI_COMBO_UPDATE: 'ui:combo_update',
  UI_MINIMAP_UPDATE: 'ui:minimap_update',
  
  // System events
  SAVE_GAME: 'system:save',
  LOAD_GAME: 'system:load',
  SETTINGS_UPDATE: 'system:settings_update',
} as const;

// ============ Save System ============

/**
 * Save slot identifiers
 */
export const SAVE_SLOTS = {
  SLOT_1: 'save_slot_1',
  SLOT_2: 'save_slot_2',
  SLOT_3: 'save_slot_3',
  AUTO_SAVE: 'auto_save',
  AI_SAVE: 'ai_model_save',
} as const;

/**
 * Current save data version (for migration)
 */
export const SAVE_VERSION = '1.0.0';

// ============ Game Limits ============

/**
 * Maximum values for various game elements
 */
export const LIMITS = {
  MAX_FLOOR_LEVEL: 99,
  MAX_PLAYER_LEVEL: 50,
  MAX_INVENTORY_SLOTS: 20,
  MAX_COMBO_COUNTER: 999,
  MAX_SHURIKENS_ON_SCREEN: 5,
  MAX_ENEMIES_PER_ROOM: 10,
  MAX_PARTICLES: 200,
  MAX_SOUNDS_SIMULTANEOUS: 16,
  SAVE_FILE_SIZE_KB: 512,
} as const;

// ============ Tilemap ============

/**
 * Tilemap dimensions
 */
export const TILEMAP = {
  TILE_WIDTH: 32,
  TILE_HEIGHT: 32,
  MIN_DUNGEON_WIDTH: 60,
  MAX_DUNGEON_WIDTH: 120,
  MIN_DUNGEON_HEIGHT: 45,
  MAX_DUNGEON_HEIGHT: 90,
} as const;

// ============ Default Export ============

export default {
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
};
