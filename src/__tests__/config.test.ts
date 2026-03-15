/**
 * Ninja Dungeon RL - Core Configuration Tests
 * 
 * Tests for the core configuration and constants module.
 * Ensures all configuration values are properly defined and typed.
 */

import {
  // Display & Rendering
  TILE_SIZE,
  GAME_WIDTH_TILES,
  GAME_HEIGHT_TILES,
  GAME_WIDTH,
  GAME_HEIGHT,
  CAMERA_FOLLOW_LERP,
  CAMERA_DEADZONE_WIDTH,
  CAMERA_DEADZONE_HEIGHT,
  
  // Physics
  GRAVITY,
  MAX_FALL_VELOCITY,
  PLAYER_SPEED,
  JUMP_VELOCITY,
  WALL_JUMP_VELOCITY_X,
  WALL_JUMP_VELOCITY_Y,
  WALL_SLIDE_VELOCITY,
  COYOTE_TIME,
  JUMP_BUFFER_TIME,
  
  // Combat
  PLAYER_ATTACK_POWER,
  PLAYER_MAX_HEALTH,
  INVINCIBILITY_DURATION,
  COMBO_TIMEOUT,
  PLAYER_ATTACK_RANGE,
  PLAYER_ATTACK_WIDTH,
  PLAYER_ATTACK_HEIGHT,
  
  // Enemy Constants
  ENEMY_CONFIG,
  
  // Item Constants
  ITEM_CONFIG,
  ITEM_DESPAWN_TIME,
  
  // Dungeon Generation
  DUNGEON_MIN_SIZE,
  DUNGEON_MAX_SIZE,
  ROOM_MIN_SIZE,
  ROOM_MAX_SIZE,
  MIN_ROOMS,
  MAX_ROOMS,
  DungeonTheme,
  TileType,
  
  // AI Agent
  OBSERVATION_SIZE,
  ACTION_SPACE_SIZE,
  AIAction,
  AI_CONFIG,
  REWARDS,
  
  // Difficulty
  Difficulty,
  DIFFICULTY_CONFIG,
  
  // Game State Enums
  PlayerState,
  EnemyState,
  Facing,
  RoomType,
  ItemType,
  EnemyType,
  
  // UI Constants
  HEALTH_BAR_WIDTH,
  HEALTH_BAR_HEIGHT,
  HEALTH_BAR_OFFSET_X,
  HEALTH_BAR_OFFSET_Y,
  MINIMAP_SCALE,
  MINIMAP_OFFSET_X,
  MINIMAP_OFFSET_Y,
  MINIMAP_ALPHA,
  UI_COLORS,
  
  // Events
  GameEvent,
  
  // Storage
  STORAGE_KEYS,
  
  // Version
  GAME_VERSION,
  SAVE_VERSION
} from '@core/config';

describe('Core Configuration Module', () => {
  // ============================================
  // Display & Rendering Tests
  // ============================================
  
  describe('Display & Rendering Constants', () => {
    test('TILE_SIZE is 16', () => {
      expect(TILE_SIZE).toBe(16);
    });
    
    test('GAME_WIDTH_TILES is 40', () => {
      expect(GAME_WIDTH_TILES).toBe(40);
    });
    
    test('GAME_HEIGHT_TILES is 30', () => {
      expect(GAME_HEIGHT_TILES).toBe(30);
    });
    
    test('GAME_WIDTH is calculated correctly', () => {
      expect(GAME_WIDTH).toBe(GAME_WIDTH_TILES * TILE_SIZE);
      expect(GAME_WIDTH).toBe(640);
    });
    
    test('GAME_HEIGHT is calculated correctly', () => {
      expect(GAME_HEIGHT).toBe(GAME_HEIGHT_TILES * TILE_SIZE);
      expect(GAME_HEIGHT).toBe(480);
    });
    
    test('CAMERA_FOLLOW_LERP is between 0 and 1', () => {
      expect(CAMERA_FOLLOW_LERP).toBeGreaterThan(0);
      expect(CAMERA_FOLLOW_LERP).toBeLessThanOrEqual(1);
    });
    
    test('Camera deadzone dimensions are positive', () => {
      expect(CAMERA_DEADZONE_WIDTH).toBeGreaterThan(0);
      expect(CAMERA_DEADZONE_HEIGHT).toBeGreaterThan(0);
    });
  });
  
  // ============================================
  // Physics Tests
  // ============================================
  
  describe('Physics Constants', () => {
    test('GRAVITY is positive and reasonable', () => {
      expect(GRAVITY).toBeGreaterThan(0);
      expect(GRAVITY).toBeLessThanOrEqual(2000);
      expect(GRAVITY).toBe(800);
    });
    
    test('MAX_FALL_VELOCITY is greater than JUMP_VELOCITY magnitude', () => {
      expect(MAX_FALL_VELOCITY).toBeGreaterThan(Math.abs(JUMP_VELOCITY));
    });
    
    test('PLAYER_SPEED is positive and reasonable', () => {
      expect(PLAYER_SPEED).toBeGreaterThan(0);
      expect(PLAYER_SPEED).toBeLessThanOrEqual(500);
      expect(PLAYER_SPEED).toBe(150);
    });
    
    test('JUMP_VELOCITY is negative (upward)', () => {
      expect(JUMP_VELOCITY).toBeLessThan(0);
      expect(JUMP_VELOCITY).toBe(-350);
    });
    
    test('Wall jump velocities create effective jump', () => {
      expect(WALL_JUMP_VELOCITY_X).toBeGreaterThan(0);
      expect(WALL_JUMP_VELOCITY_Y).toBeLessThan(0);
      // Wall jump should go higher than normal jump
      expect(Math.abs(WALL_JUMP_VELOCITY_Y)).toBeLessThan(Math.abs(JUMP_VELOCITY));
    });
    
    test('WALL_SLIDE_VELOCITY is positive and slower than gravity', () => {
      expect(WALL_SLIDE_VELOCITY).toBeGreaterThan(0);
      expect(WALL_SLIDE_VELOCITY).toBeLessThan(MAX_FALL_VELOCITY);
    });
    
    test('Coyote time and jump buffer are positive', () => {
      expect(COYOTE_TIME).toBeGreaterThan(0);
      expect(JUMP_BUFFER_TIME).toBeGreaterThan(0);
    });
  });
  
  // ============================================
  // Combat Tests
  // ============================================
  
  describe('Combat Constants', () => {
    test('Player attack power is positive', () => {
      expect(PLAYER_ATTACK_POWER).toBeGreaterThan(0);
      expect(PLAYER_ATTACK_POWER).toBe(25);
    });
    
    test('Player max health is positive and reasonable', () => {
      expect(PLAYER_MAX_HEALTH).toBeGreaterThan(0);
      expect(PLAYER_MAX_HEALTH).toBe(100);
    });
    
    test('Invincibility duration is positive', () => {
      expect(INVINCIBILITY_DURATION).toBeGreaterThan(0);
      expect(INVINCIBILITY_DURATION).toBe(1000);
    });
    
    test('Combo timeout is positive', () => {
      expect(COMBO_TIMEOUT).toBeGreaterThan(0);
      expect(COMBO_TIMEOUT).toBe(500);
    });
    
    test('Attack hitbox dimensions are positive', () => {
      expect(PLAYER_ATTACK_RANGE).toBeGreaterThan(0);
      expect(PLAYER_ATTACK_WIDTH).toBeGreaterThan(0);
      expect(PLAYER_ATTACK_HEIGHT).toBeGreaterThan(0);
    });
  });
  
  // ============================================
  // Enemy Configuration Tests
  // ============================================
  
  describe('Enemy Configuration', () => {
    test('All enemy types are defined', () => {
      expect(ENEMY_CONFIG).toHaveProperty('SOLDIER');
      expect(ENEMY_CONFIG).toHaveProperty('ARCHER');
      expect(ENEMY_CONFIG).toHaveProperty('BOSS');
    });
    
    test('Soldier configuration is valid', () => {
      const soldier = ENEMY_CONFIG.SOLDIER;
      expect(soldier.health).toBeGreaterThan(0);
      expect(soldier.attackPower).toBeGreaterThan(0);
      expect(soldier.speed).toBeGreaterThan(0);
      expect(soldier.aggroRange).toBeGreaterThan(0);
      expect(soldier.attackRange).toBeGreaterThan(0);
      expect(soldier.attackCooldown).toBeGreaterThan(0);
    });
    
    test('Archer configuration is valid', () => {
      const archer = ENEMY_CONFIG.ARCHER;
      expect(archer.health).toBeGreaterThan(0);
      expect(archer.attackPower).toBeGreaterThan(0);
      expect(archer.speed).toBeGreaterThan(0);
      expect(archer.aggroRange).toBeGreaterThan(0);
      expect(archer.attackRange).toBeGreaterThan(ENEMY_CONFIG.SOLDIER.attackRange);
      expect(archer.attackCooldown).toBeGreaterThan(0);
    });
    
    test('Boss is stronger than other enemies', () => {
      const boss = ENEMY_CONFIG.BOSS;
      expect(boss.health).toBeGreaterThan(ENEMY_CONFIG.SOLDIER.health);
      expect(boss.health).toBeGreaterThan(ENEMY_CONFIG.ARCHER.health);
      expect(boss.attackPower).toBeGreaterThan(ENEMY_CONFIG.SOLDIER.attackPower);
      expect(boss.aggroRange).toBeGreaterThanOrEqual(ENEMY_CONFIG.SOLDIER.aggroRange);
    });
    
    test('Boss health is 200 as specified', () => {
      expect(ENEMY_CONFIG.BOSS.health).toBe(200);
    });
    
    test('Soldier health is 50 as specified', () => {
      expect(ENEMY_CONFIG.SOLDIER.health).toBe(50);
    });
    
    test('Archer health is 30 as specified', () => {
      expect(ENEMY_CONFIG.ARCHER.health).toBe(30);
    });
  });
  
  // ============================================
  // Item Configuration Tests
  // ============================================
  
  describe('Item Configuration', () => {
    test('All item types are defined', () => {
      expect(ITEM_CONFIG).toHaveProperty('HEALTH_POTION');
      expect(ITEM_CONFIG).toHaveProperty('POWER_UP');
      expect(ITEM_CONFIG).toHaveProperty('KEY');
      expect(ITEM_CONFIG).toHaveProperty('SPEED_BOOST');
      expect(ITEM_CONFIG).toHaveProperty('EXTRA_LIFE');
    });
    
    test('Health potion restores 25 HP', () => {
      expect(ITEM_CONFIG.HEALTH_POTION.restoreAmount).toBe(25);
    });
    
    test('Drop rates are between 0 and 1', () => {
      Object.values(ITEM_CONFIG).forEach(config => {
        expect(config.dropRate).toBeGreaterThanOrEqual(0);
        expect(config.dropRate).toBeLessThanOrEqual(1);
      });
    });
    
    test('Power up duration is reasonable', () => {
      expect(ITEM_CONFIG.POWER_UP.duration).toBeGreaterThan(0);
      expect(ITEM_CONFIG.POWER_UP.duration).toBe(30000); // 30 seconds
    });
    
    test('Speed boost duration is reasonable', () => {
      expect(ITEM_CONFIG.SPEED_BOOST.duration).toBeGreaterThan(0);
      expect(ITEM_CONFIG.SPEED_BOOST.duration).toBe(20000); // 20 seconds
    });
    
    test('Item despawn time is positive', () => {
      expect(ITEM_DESPAWN_TIME).toBeGreaterThan(0);
      expect(ITEM_DESPAWN_TIME).toBe(30000); // 30 seconds
    });
  });
  
  // ============================================
  // Dungeon Generation Tests
  // ============================================
  
  describe('Dungeon Generation Constants', () => {
    test('Dungeon min size is odd and reasonable', () => {
      expect(DUNGEON_MIN_SIZE % 2).toBe(1);
      expect(DUNGEON_MIN_SIZE).toBeGreaterThanOrEqual(21);
    });
    
    test('Dungeon max size is odd and reasonable', () => {
      expect(DUNGEON_MAX_SIZE % 2).toBe(1);
      expect(DUNGEON_MAX_SIZE).toBeLessThanOrEqual(201);
    });
    
    test('Min size is less than max size', () => {
      expect(DUNGEON_MIN_SIZE).toBeLessThan(DUNGEON_MAX_SIZE);
    });
    
    test('Room size constraints are valid', () => {
      expect(ROOM_MIN_SIZE).toBeGreaterThanOrEqual(3);
      expect(ROOM_MAX_SIZE).toBeGreaterThan(ROOM_MIN_SIZE);
    });
    
    test('Room count constraints are valid', () => {
      expect(MIN_ROOMS).toBeGreaterThanOrEqual(2);
      expect(MAX_ROOMS).toBeGreaterThan(MIN_ROOMS);
    });
    
    test('Dungeon themes are defined', () => {
      expect(DungeonTheme.CAVE).toBe('cave');
      expect(DungeonTheme.TEMPLE).toBe('temple');
      expect(DungeonTheme.FORTRESS).toBe('fortress');
    });
    
    test('All tile types are defined', () => {
      expect(TileType.VOID).toBe(0);
      expect(TileType.FLOOR).toBe(1);
      expect(TileType.WALL_TOP).toBe(2);
      expect(TileType.WALL_MID).toBe(3);
      expect(TileType.WALL_BOTTOM).toBe(4);
      expect(TileType.SPIKES).toBe(5);
      expect(TileType.LADDER).toBe(6);
      expect(TileType.EXIT).toBe(7);
      expect(TileType.DOOR_LOCKED).toBe(8);
      expect(TileType.DOOR_OPEN).toBe(9);
    });
  });
  
  // ============================================
  // AI Agent Tests
  // ============================================
  
  describe('AI Agent Constants', () => {
    test('Observation size is 64', () => {
      expect(OBSERVATION_SIZE).toBe(64);
    });
    
    test('Action space size is 7', () => {
      expect(ACTION_SPACE_SIZE).toBe(7);
    });
    
    test('All AI actions are defined', () => {
      expect(AIAction.NONE).toBe(0);
      expect(AIAction.LEFT).toBe(1);
      expect(AIAction.RIGHT).toBe(2);
      expect(AIAction.JUMP).toBe(3);
      expect(AIAction.ATTACK).toBe(4);
      expect(AIAction.LEFT_JUMP).toBe(5);
      expect(AIAction.RIGHT_JUMP).toBe(6);
    });
    
    test('AI configuration hyperparameters are valid', () => {
      expect(AI_CONFIG.learningRate).toBeGreaterThan(0);
      expect(AI_CONFIG.learningRate).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.gamma).toBeGreaterThan(0);
      expect(AI_CONFIG.gamma).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.epsilon).toBeGreaterThanOrEqual(0);
      expect(AI_CONFIG.epsilon).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.epsilonDecay).toBeGreaterThan(0);
      expect(AI_CONFIG.epsilonDecay).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.epsilonMin).toBeGreaterThanOrEqual(0);
      expect(AI_CONFIG.epsilonMin).toBeLessThan(AI_CONFIG.epsilon);
      expect(AI_CONFIG.memorySize).toBeGreaterThan(0);
      expect(AI_CONFIG.batchSize).toBeGreaterThan(0);
      expect(AI_CONFIG.targetUpdateFreq).toBeGreaterThan(0);
    });
    
    test('Hidden layers are defined', () => {
      expect(AI_CONFIG.hiddenLayers).toHaveLength(2);
      expect(AI_CONFIG.hiddenLayers[0]).toBe(128);
      expect(AI_CONFIG.hiddenLayers[1]).toBe(64);
    });
    
    test('Reward values are defined', () => {
      expect(REWARDS.STEP_ALIVE).toBeGreaterThan(0);
      expect(REWARDS.ENEMY_DEFEATED).toBeGreaterThan(0);
      expect(REWARDS.ITEM_COLLECTED).toBeGreaterThan(0);
      expect(REWARDS.DAMAGE_TAKEN).toBeLessThan(0);
      expect(REWARDS.LEVEL_COMPLETE).toBeGreaterThan(0);
      expect(REWARDS.DEATH).toBeLessThan(0);
      expect(REWARDS.STUCK_PENALTY).toBeLessThan(0);
      expect(REWARDS.EXPLORATION_BONUS).toBeGreaterThan(0);
    });
  });
  
  // ============================================
  // Difficulty Configuration Tests
  // ============================================
  
  describe('Difficulty Configuration', () => {
    test('All difficulty levels are defined', () => {
      expect(Difficulty.EASY).toBe('EASY');
      expect(Difficulty.NORMAL).toBe('NORMAL');
      expect(Difficulty.HARD).toBe('HARD');
    });
    
    test('Difficulty configs exist for all levels', () => {
      expect(DIFFICULTY_CONFIG).toHaveProperty(Difficulty.EASY);
      expect(DIFFICULTY_CONFIG).toHaveProperty(Difficulty.NORMAL);
      expect(DIFFICULTY_CONFIG).toHaveProperty(Difficulty.HARD);
    });
    
    test('Easy mode has reduced difficulty', () => {
      const easy = DIFFICULTY_CONFIG[Difficulty.EASY];
      expect(easy.enemyDamageMultiplier).toBeLessThan(1);
      expect(easy.healthDropMultiplier).toBeGreaterThan(1);
    });
    
    test('Normal mode has neutral modifiers', () => {
      const normal = DIFFICULTY_CONFIG[Difficulty.NORMAL];
      expect(normal.enemyDamageMultiplier).toBe(1);
      expect(normal.healthDropMultiplier).toBe(1);
      expect(normal.enemyCountMultiplier).toBe(1);
    });
    
    test('Hard mode has increased difficulty', () => {
      const hard = DIFFICULTY_CONFIG[Difficulty.HARD];
      expect(hard.enemyDamageMultiplier).toBeGreaterThan(1);
      expect(hard.healthDropMultiplier).toBeLessThan(1);
    });
  });
  
  // ============================================
  // Game State Enum Tests
  // ============================================
  
  describe('Game State Enums', () => {
    test('Player states are defined', () => {
      expect(PlayerState.IDLE).toBe('IDLE');
      expect(PlayerState.RUN).toBe('RUN');
      expect(PlayerState.JUMP).toBe('JUMP');
      expect(PlayerState.FALL).toBe('FALL');
      expect(PlayerState.ATTACK).toBe('ATTACK');
      expect(PlayerState.WALL_JUMP).toBe('WALL_JUMP');
      expect(PlayerState.WALL_SLIDE).toBe('WALL_SLIDE');
      expect(PlayerState.DEAD).toBe('DEAD');
    });
    
    test('Enemy states are defined', () => {
      expect(EnemyState.IDLE).toBe('IDLE');
      expect(EnemyState.PATROL).toBe('PATROL');
      expect(EnemyState.CHASE).toBe('CHASE');
      expect(EnemyState.ATTACK).toBe('ATTACK');
      expect(EnemyState.HURT).toBe('HURT');
      expect(EnemyState.DEAD).toBe('DEAD');
    });
    
    test('Facing directions are defined', () => {
      expect(Facing.LEFT).toBe(-1);
      expect(Facing.RIGHT).toBe(1);
    });
    
    test('Room types are defined', () => {
      expect(RoomType.START).toBe('START');
      expect(RoomType.NORMAL).toBe('NORMAL');
      expect(RoomType.TREASURE).toBe('TREASURE');
      expect(RoomType.BOSS).toBe('BOSS');
      expect(RoomType.SECRET).toBe('SECRET');
    });
    
    test('Item types are defined', () => {
      expect(ItemType.HEALTH_POTION).toBe('HEALTH_POTION');
      expect(ItemType.POWER_UP).toBe('POWER_UP');
      expect(ItemType.KEY).toBe('KEY');
      expect(ItemType.SPEED_BOOST).toBe('SPEED_BOOST');
      expect(ItemType.EXTRA_LIFE).toBe('EXTRA_LIFE');
    });
    
    test('Enemy types are defined', () => {
      expect(EnemyType.SOLDIER).toBe('SOLDIER');
      expect(EnemyType.ARCHER).toBe('ARCHER');
      expect(EnemyType.BOSS).toBe('BOSS');
    });
  });
  
  // ============================================
  // UI Constants Tests
  // ============================================
  
  describe('UI Constants', () => {
    test('Health bar dimensions are positive', () => {
      expect(HEALTH_BAR_WIDTH).toBeGreaterThan(0);
      expect(HEALTH_BAR_HEIGHT).toBeGreaterThan(0);
    });
    
    test('Health bar offsets are non-negative', () => {
      expect(HEALTH_BAR_OFFSET_X).toBeGreaterThanOrEqual(0);
      expect(HEALTH_BAR_OFFSET_Y).toBeGreaterThanOrEqual(0);
    });
    
    test('Minimap scale is positive', () => {
      expect(MINIMAP_SCALE).toBeGreaterThan(0);
    });
    
    test('Minimap alpha is between 0 and 1', () => {
      expect(MINIMAP_ALPHA).toBeGreaterThan(0);
      expect(MINIMAP_ALPHA).toBeLessThanOrEqual(1);
    });
    
    test('UI colors are defined', () => {
      expect(typeof UI_COLORS.healthBar).toBe('number');
      expect(typeof UI_COLORS.healthBarBg).toBe('number');
      expect(typeof UI_COLORS.minimapFloor).toBe('number');
      expect(typeof UI_COLORS.minimapWall).toBe('number');
      expect(typeof UI_COLORS.minimapPlayer).toBe('number');
      expect(typeof UI_COLORS.minimapEnemy).toBe('number');
      expect(typeof UI_COLORS.minimapExit).toBe('number');
    });
  });
  
  // ============================================
  // Event Enum Tests
  // ============================================
  
  describe('Game Events', () => {
    test('Player events are defined', () => {
      expect(GameEvent.PLAYER_DAMAGED).toBe('playerDamaged');
      expect(GameEvent.PLAYER_HEALED).toBe('playerHealed');
      expect(GameEvent.PLAYER_DIED).toBe('playerDied');
    });
    
    test('Enemy events are defined', () => {
      expect(GameEvent.ENEMY_DAMAGED).toBe('enemyDamaged');
      expect(GameEvent.ENEMY_DIED).toBe('enemyDied');
    });
    
    test('Item events are defined', () => {
      expect(GameEvent.ITEM_COLLECTED).toBe('itemCollected');
      expect(GameEvent.ITEM_SPAWNED).toBe('itemSpawned');
    });
    
    test('Game flow events are defined', () => {
      expect(GameEvent.LEVEL_START).toBe('levelStart');
      expect(GameEvent.LEVEL_COMPLETE).toBe('levelComplete');
      expect(GameEvent.GAME_OVER).toBe('gameOver');
      expect(GameEvent.GAME_PAUSED).toBe('gamePaused');
      expect(GameEvent.GAME_RESUMED).toBe('gameResumed');
    });
    
    test('AI events are defined', () => {
      expect(GameEvent.AI_EPISODE_START).toBe('aiEpisodeStart');
      expect(GameEvent.AI_EPISODE_END).toBe('aiEpisodeEnd');
      expect(GameEvent.AI_STEP).toBe('aiStep');
      expect(GameEvent.AI_TRAINING_COMPLETE).toBe('aiTrainingComplete');
    });
  });
  
  // ============================================
  // Storage Keys Tests
  // ============================================
  
  describe('Storage Keys', () => {
    test('Storage keys are defined as strings', () => {
      expect(typeof STORAGE_KEYS.SAVE_PREFIX).toBe('string');
      expect(typeof STORAGE_KEYS.SETTINGS).toBe('string');
      expect(typeof STORAGE_KEYS.AI_MODEL).toBe('string');
      expect(typeof STORAGE_KEYS.AI_METRICS).toBe('string');
      expect(typeof STORAGE_KEYS.HIGH_SCORES).toBe('string');
    });
    
    test('Save prefix ends with underscore', () => {
      expect(STORAGE_KEYS.SAVE_PREFIX.endsWith('_')).toBe(true);
    });
  });
  
  // ============================================
  // Version Tests
  // ============================================
  
  describe('Version Information', () => {
    test('Game version is defined', () => {
      expect(GAME_VERSION).toBe('1.0.0');
    });
    
    test('Save version is a positive integer', () => {
      expect(SAVE_VERSION).toBeGreaterThan(0);
      expect(Number.isInteger(SAVE_VERSION)).toBe(true);
      expect(SAVE_VERSION).toBe(1);
    });
  });
  
  // ============================================
  // Control Mapping Tests
  // ============================================
  
  describe('Control Mapping Constants', () => {
    test('Keyboard control bindings are defined', () => {
      // Verify keyboard controls exist in the types module
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      expect(DEFAULT_INPUT_MAPPING).toBeDefined();
      expect(DEFAULT_INPUT_MAPPING.bindings).toBeDefined();
      expect(Array.isArray(DEFAULT_INPUT_MAPPING.bindings)).toBe(true);
    });
    
    test('Movement keys include ArrowLeft and KeyA', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const moveLeftBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'MOVE_LEFT'
      );
      
      expect(moveLeftBinding).toBeDefined();
      expect(moveLeftBinding.keys).toContain('ArrowLeft');
      expect(moveLeftBinding.keys).toContain('KeyA');
    });
    
    test('Movement keys include ArrowRight and KeyD', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const moveRightBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'MOVE_RIGHT'
      );
      
      expect(moveRightBinding).toBeDefined();
      expect(moveRightBinding.keys).toContain('ArrowRight');
      expect(moveRightBinding.keys).toContain('KeyD');
    });
    
    test('Jump keys include ArrowUp, KeyW, and Space', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const jumpBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'JUMP'
      );
      
      expect(jumpBinding).toBeDefined();
      expect(jumpBinding.keys).toContain('ArrowUp');
      expect(jumpBinding.keys).toContain('KeyW');
      expect(jumpBinding.keys).toContain('Space');
    });
    
    test('Attack keys include KeyJ and KeyZ', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const attackBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'ATTACK'
      );
      
      expect(attackBinding).toBeDefined();
      expect(attackBinding.keys).toContain('KeyJ');
      expect(attackBinding.keys).toContain('KeyZ');
    });
    
    test('Special keys include KeyK and KeyX', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const specialBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'SPECIAL'
      );
      
      expect(specialBinding).toBeDefined();
      expect(specialBinding.keys).toContain('KeyK');
      expect(specialBinding.keys).toContain('KeyX');
    });
    
    test('Use item keys include KeyI and KeyC', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const useItemBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'USE_ITEM'
      );
      
      expect(useItemBinding).toBeDefined();
      expect(useItemBinding.keys).toContain('KeyI');
      expect(useItemBinding.keys).toContain('KeyC');
    });
    
    test('Pause keys include Escape and KeyP', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      const pauseBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'PAUSE'
      );
      
      expect(pauseBinding).toBeDefined();
      expect(pauseBinding.keys).toContain('Escape');
      expect(pauseBinding.keys).toContain('KeyP');
    });
    
    test('Gamepad button mappings are defined', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      DEFAULT_INPUT_MAPPING.bindings.forEach((binding: any) => {
        if (binding.gamepadButton !== undefined) {
          expect(typeof binding.gamepadButton).toBe('number');
          expect(binding.gamepadButton).toBeGreaterThanOrEqual(0);
          expect(binding.gamepadButton).toBeLessThanOrEqual(16);
        }
      });
    });
    
    test('Gamepad D-pad left is mapped', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const moveLeftBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'MOVE_LEFT'
      );
      
      expect(moveLeftBinding.gamepadButton).toBe(GamepadButton.DPAD_LEFT);
    });
    
    test('Gamepad D-pad right is mapped', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const moveRightBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'MOVE_RIGHT'
      );
      
      expect(moveRightBinding.gamepadButton).toBe(GamepadButton.DPAD_RIGHT);
    });
    
    test('Gamepad A button is jump', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const jumpBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'JUMP'
      );
      
      expect(jumpBinding.gamepadButton).toBe(GamepadButton.A);
    });
    
    test('Gamepad X button is attack', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const attackBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'ATTACK'
      );
      
      expect(attackBinding.gamepadButton).toBe(GamepadButton.X);
    });
    
    test('Gamepad Y button is special', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const specialBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'SPECIAL'
      );
      
      expect(specialBinding.gamepadButton).toBe(GamepadButton.Y);
    });
    
    test('Gamepad START button is pause', () => {
      const { DEFAULT_INPUT_MAPPING, GamepadButton } = require('@types/input');
      
      const pauseBinding = DEFAULT_INPUT_MAPPING.bindings.find(
        (b: any) => b.action === 'PAUSE'
      );
      
      expect(pauseBinding.gamepadButton).toBe(GamepadButton.START);
    });
    
    test('Control mapping version is positive', () => {
      const { DEFAULT_INPUT_MAPPING } = require('@types/input');
      
      expect(DEFAULT_INPUT_MAPPING.version).toBeGreaterThan(0);
      expect(Number.isInteger(DEFAULT_INPUT_MAPPING.version)).toBe(true);
    });
  });
  
  // ============================================
  // Value Validation Tests
  // ============================================
  
  describe('Value Validation', () => {
    test('All numeric constants are finite', () => {
      const numericConstants = [
        TILE_SIZE, GAME_WIDTH_TILES, GAME_HEIGHT_TILES, GAME_WIDTH, GAME_HEIGHT,
        CAMERA_FOLLOW_LERP, CAMERA_DEADZONE_WIDTH, CAMERA_DEADZONE_HEIGHT,
        GRAVITY, MAX_FALL_VELOCITY, PLAYER_SPEED, JUMP_VELOCITY,
        WALL_JUMP_VELOCITY_X, WALL_JUMP_VELOCITY_Y, WALL_SLIDE_VELOCITY,
        COYOTE_TIME, JUMP_BUFFER_TIME,
        PLAYER_ATTACK_POWER, PLAYER_MAX_HEALTH, INVINCIBILITY_DURATION,
        COMBO_TIMEOUT, PLAYER_ATTACK_RANGE, PLAYER_ATTACK_WIDTH, PLAYER_ATTACK_HEIGHT,
        DUNGEON_MIN_SIZE, DUNGEON_MAX_SIZE, ROOM_MIN_SIZE, ROOM_MAX_SIZE,
        MIN_ROOMS, MAX_ROOMS,
        OBSERVATION_SIZE, ACTION_SPACE_SIZE,
        HEALTH_BAR_WIDTH, HEALTH_BAR_HEIGHT, HEALTH_BAR_OFFSET_X, HEALTH_BAR_OFFSET_Y,
        MINIMAP_SCALE, MINIMAP_OFFSET_X, MINIMAP_OFFSET_Y, MINIMAP_ALPHA,
        ITEM_DESPAWN_TIME, SAVE_VERSION
      ];
      
      numericConstants.forEach(value => {
        expect(Number.isFinite(value)).toBe(true);
      });
    });
    
    test('AI hyperparameters are within valid ranges', () => {
      expect(AI_CONFIG.learningRate).toBeGreaterThan(0);
      expect(AI_CONFIG.learningRate).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.gamma).toBeGreaterThanOrEqual(0);
      expect(AI_CONFIG.gamma).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.epsilonDecay).toBeGreaterThan(0);
      expect(AI_CONFIG.epsilonDecay).toBeLessThanOrEqual(1);
      expect(AI_CONFIG.epsilonMin).toBeGreaterThanOrEqual(0);
      expect(AI_CONFIG.epsilonMin).toBeLessThan(1);
    });
  });
});
