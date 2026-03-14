/**
 * Core shared types for Ninja Dungeon RL
 */

// ===== Core Types =====
export interface Point {
  x: number;
  y: number;
}

export interface Hitbox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ===== Game Configuration =====
export interface GameConfig {
  width: number;
  height: number;
  pixelArt: boolean;
  antialias: boolean;
  backgroundColor: string;
  physics: {
    default: string;
    arcade: {
      gravity: { x: number; y: number };
      debug: boolean;
    };
  };
}

// ===== Enums =====
export enum Difficulty {
  EASY = 'EASY',
  NORMAL = 'NORMAL',
  HARD = 'HARD'
}

export enum Facing {
  LEFT = -1,
  RIGHT = 1
}

export enum PlayerStateEnum {
  IDLE = 'IDLE',
  RUN = 'RUN',
  JUMP = 'JUMP',
  FALL = 'FALL',
  ATTACK = 'ATTACK',
  WALL_JUMP = 'WALL_JUMP',
  WALL_SLIDE = 'WALL_SLIDE',
  DEAD = 'DEAD'
}

export enum EnemyType {
  SOLDIER = 'SOLDIER',
  ARCHER = 'ARCHER',
  BOSS = 'BOSS'
}

export enum EnemyStateEnum {
  IDLE = 'IDLE',
  PATROL = 'PATROL',
  CHASE = 'CHASE',
  ATTACK = 'ATTACK',
  HURT = 'HURT',
  DEAD = 'DEAD'
}

export enum DungeonTheme {
  CAVE = 'CAVE',
  TEMPLE = 'TEMPLE',
  FORTRESS = 'FORTRESS'
}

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

export enum ItemType {
  HEALTH_POTION = 'HEALTH_POTION',
  POWER_UP = 'POWER_UP',
  KEY = 'KEY',
  SPEED_BOOST = 'SPEED_BOOST',
  EXTRA_LIFE = 'EXTRA_LIFE'
}

export enum RoomType {
  START = 'START',
  NORMAL = 'NORMAL',
  TREASURE = 'TREASURE',
  BOSS = 'BOSS',
  SECRET = 'SECRET'
}

export enum GameEvent {
  PLAYER_DAMAGED = 'playerDamaged',
  PLAYER_HEALED = 'playerHealed',
  PLAYER_DIED = 'playerDied',
  ENEMY_DAMAGED = 'enemyDamaged',
  ENEMY_DIED = 'enemyDied',
  ITEM_COLLECTED = 'itemCollected',
  LEVEL_COMPLETE = 'levelComplete',
  GAME_OVER = 'gameOver',
  AI_EPISODE_END = 'aiEpisodeEnd',
  AI_STEP = 'aiStep'
}

// ===== Entity Types =====
export interface InventorySlot {
  type: ItemType;
  quantity: number;
  maxStack: number;
}

export interface PlayerState {
  id: 'player';
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  health: number;
  maxHealth: number;
  attackPower: number;
  velocityX: number;
  velocityY: number;
  facing: Facing;
  state: PlayerStateEnum;
  comboCount: number;
  comboTimer: number;
  invincibleTimer: number;
  inventory: InventorySlot[];
  keys: number;
}

export interface EnemyState {
  id: string;
  type: EnemyType;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  health: number;
  maxHealth: number;
  attackPower: number;
  state: EnemyStateEnum;
  facing: Facing;
  velocityX: number;
  velocityY: number;
  patrolPath: Point[];
  patrolIndex: number;
  stateTimer: number;
  lastAttackTime: number;
  attackCooldown: number;
  aggroRange: number;
  attackRange: number;
}

export interface ItemState {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  active: boolean;
  despawnTimer: number;
}

// ===== Dungeon Types =====
export interface Room {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  type: RoomType;
  connected: boolean;
}

export interface Corridor {
  points: Point[];
  roomA: number;
  roomB: number;
}

export interface DungeonState {
  seed: number;
  width: number;
  height: number;
  theme: DungeonTheme;
  tiles: Uint8Array;
  explored: Uint8Array;
  collisionMap: Uint8Array;
  rooms: Room[];
  corridors: Corridor[];
  entryPosition: Point;
  exitPosition: Point;
  spawnPoints: Point[];
  lootPoints: Point[];
}

// ===== AI Types =====
export interface Experience {
  state: Float32Array;
  action: number;
  reward: number;
  nextState: Float32Array;
  done: boolean;
}

export interface AIAgentState {
  modelWeights: Float32Array[];
  targetWeights: Float32Array[];
  epsilon: number;
  epsilonDecay: number;
  epsilonMin: number;
  gamma: number;
  learningRate: number;
  batchSize: number;
  memoryBuffer: Experience[];
  memorySize: number;
  totalEpisodes: number;
  totalSteps: number;
  episodeReward: number;
  averageReward100: number;
  bestReward: number;
  trainingLoss: number;
}

export interface AgentMetrics {
  totalEpisodes: number;
  totalSteps: number;
  currentEpsilon: number;
  averageReward: number;
  bestReward: number;
  trainingLoss: number;
  memoryUsage: number;
}

export interface AgentConfig {
  inputSize: number;
  outputSize: number;
  hiddenLayers: number[];
  learningRate: number;
  gamma: number;
  epsilon: number;
  epsilonDecay: number;
  epsilonMin: number;
  memorySize: number;
  batchSize: number;
  targetUpdateFreq: number;
}

// ===== Game Session Types =====
export interface GameSession {
  id: string;
  seed: number;
  currentLevel: number;
  player: PlayerState;
  dungeon: DungeonState;
  enemies: Map<string, EnemyState>;
  items: Map<string, ItemState>;
  aiAgent: AIAgentState | null;
  difficulty: Difficulty;
  timestamp: number;
  paused: boolean;
  gameOver: boolean;
}

// ===== Input Types =====
export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  attack: boolean;
  special: boolean;
  useItem: boolean;
  pause: boolean;
}

export interface ControlMapping {
  keyboard: {
    left: string[];
    right: string[];
    jump: string[];
    attack: string[];
    special: string[];
    useItem: string[];
    pause: string[];
  };
  gamepad: {
    left: number;
    right: number;
    jump: number;
    attack: number;
    special: number;
  };
}

// ===== Save/Load Types =====
export interface SaveSlotInfo {
  slot: number;
  timestamp: number;
  level: number;
  difficulty: Difficulty;
}

export interface GameSettings {
  musicVolume: number;
  sfxVolume: number;
  showFPS: boolean;
  showDebug: boolean;
  difficulty: Difficulty;
  controls: ControlMapping;
}

export interface SaveData {
  version: number;
  session: GameSession;
  aiMetrics: TrainingMetric[];
  settings: GameSettings;
}

export interface TrainingMetric {
  episode: number;
  totalReward: number;
  stepsSurvived: number;
  enemiesDefeated: number;
  levelCompleted: boolean;
  timestamp: number;
}

// ===== Constants =====
export const TILE_SIZE = 16;
export const GRAVITY = 800;
export const PLAYER_SPEED = 150;
export const JUMP_VELOCITY = -350;
export const WALL_JUMP_VELOCITY_X = 200;
export const WALL_JUMP_VELOCITY_Y = -300;
export const OBSERVATION_SIZE = 64;
export const ACTION_SPACE_SIZE = 7;

// ===== Default Controls =====
export const DEFAULT_CONTROLS: ControlMapping = {
  keyboard: {
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    jump: ['ArrowUp', 'KeyW', 'Space'],
    attack: ['KeyJ', 'KeyZ'],
    special: ['KeyK', 'KeyX'],
    useItem: ['KeyI', 'KeyC'],
    pause: ['Escape', 'KeyP']
  },
  gamepad: {
    left: 14,
    right: 15,
    jump: 0,
    attack: 2,
    special: 3
  }
};

// ===== Type Guards =====
export function isPlayerState(obj: any): obj is PlayerState {
  return obj && obj.id === 'player';
}

export function isEnemyState(obj: any): obj is EnemyState {
  return obj && typeof obj.id === 'string' && obj.id !== 'player';
}

export function isItemState(obj: any): obj is ItemState {
  return obj && obj.type in ItemType;
}
