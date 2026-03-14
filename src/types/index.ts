/**
 * Ninja Dungeon RL - Shared Type Definitions
 * 
 * This file contains all shared interfaces and types used across modules.
 * Import from '@types/index' for consistency.
 */

// Re-export all module types
export * from './entities';
export * from './dungeon';
export * from './ai';
export * from './input';

// ============================================
// Core Utility Types
// ============================================

/** 2D point coordinates */
export interface Point {
  x: number;
  y: number;
}

/** Axis-aligned bounding box */
export interface Hitbox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Rectangle definition */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Size dimensions */
export interface Size {
  width: number;
  height: number;
}

/** Generic state with timestamp */
export interface Timestamped {
  timestamp: number;
}

// ============================================
// Save Data Types
// ============================================

/** Save game metadata */
export interface SaveSlotInfo {
  slot: number;
  timestamp: number;
  level: number;
  playerHealth: number;
  playTime: number;
}

/** Complete save data structure */
export interface SaveData {
  version: number;
  session: GameSession;
  settings: GameSettings;
  playTime: number;
}

// ============================================
// Game Settings
// ============================================

/** User-configurable game settings */
export interface GameSettings {
  musicVolume: number;        // 0-1
  sfxVolume: number;          // 0-1
  showFPS: boolean;
  showDebug: boolean;
  difficulty: string;         // Difficulty enum value
  theme: string;              // DungeonTheme enum value
  aiMode: boolean;
  controls: ControlMapping;
}

/** Default settings */
export const DEFAULT_SETTINGS: GameSettings = {
  musicVolume: 0.5,
  sfxVolume: 0.7,
  showFPS: false,
  showDebug: false,
  difficulty: 'NORMAL',
  theme: 'CAVE',
  aiMode: false,
  controls: {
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
  }
};

// ============================================
// Game Session (Central State)
// ============================================

/** Complete game session state */
export interface GameSession {
  id: string;
  seed: number;
  currentLevel: number;
  player: PlayerState;
  dungeon: DungeonState;
  enemies: Map<string, EnemyState>;
  items: Map<string, ItemState>;
  aiAgent: AIAgentState | null;
  difficulty: string;
  theme: string;
  timestamp: number;
  paused: boolean;
  gameOver: boolean;
}

// ============================================
// Scene Data Types
// ============================================

/** Data passed to BootScene */
export interface BootSceneData {
  config?: Partial<GameConfig>;
}

/** Data passed to MenuScene */
export interface MenuSceneData {
  fromGame?: boolean;
}

/** Data passed to GameScene */
export interface GameSceneData {
  session?: GameSession;
  config: GameConfig;
  newGame?: boolean;
  saveSlot?: number;
}

/** Data passed to TrainingScene */
export interface TrainingSceneData {
  agent?: AIAgentState;
  resumeTraining?: boolean;
}

/** Game configuration */
export interface GameConfig {
  difficulty: string;
  theme: string;
  aiMode: boolean;
  debugMode: boolean;
  seed?: number;
  startingLevel?: number;
}

/** Default game config */
export const DEFAULT_GAME_CONFIG: GameConfig = {
  difficulty: 'NORMAL',
  theme: 'CAVE',
  aiMode: false,
  debugMode: false
};

// ============================================
// Input Types
// ============================================

/** Current input state */
export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  attack: boolean;
  special: boolean;
  useItem: boolean;
  pause: boolean;
}

/** Empty input state */
export const EMPTY_INPUT: InputState = {
  left: false,
  right: false,
  jump: false,
  attack: false,
  special: false,
  useItem: false,
  pause: false
};

/** Control mapping for keyboard and gamepad */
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

// ============================================
// Entity Types
// ============================================

/** Base entity interface */
export interface Entity {
  id: string;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  facing: number;
  active: boolean;
}

/** Player state */
export interface PlayerState extends Entity {
  id: 'player';
  tileX: number;
  tileY: number;
  health: number;
  maxHealth: number;
  attackPower: number;
  state: string;
  comboCount: number;
  comboTimer: number;
  invincibleTimer: number;
  inventory: InventorySlot[];
  keys: number;
}

/** Inventory slot */
export interface InventorySlot {
  type: string;
  quantity: number;
  maxStack: number;
}

/** Enemy state */
export interface EnemyState extends Entity {
  type: string;
  tileX: number;
  tileY: number;
  health: number;
  maxHealth: number;
  attackPower: number;
  state: string;
  patrolPath: Point[];
  patrolIndex: number;
  stateTimer: number;
  lastAttackTime: number;
  attackCooldown: number;
  aggroRange: number;
  attackRange: number;
}

/** Item state */
export interface ItemState extends Entity {
  type: string;
  active: boolean;
  despawnTimer: number;
}

// ============================================
// Dungeon Types
// ============================================

/** Complete dungeon state */
export interface DungeonState {
  seed: number;
  width: number;
  height: number;
  theme: string;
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

/** Room definition */
export interface Room {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
  connected: boolean;
}

/** Corridor definition */
export interface Corridor {
  id: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  tiles: Point[];
}

// ============================================
// AI Agent Types
// ============================================

/** AI agent internal state */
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

/** Experience tuple for replay buffer */
export interface Experience {
  state: ObservationVector;
  action: number;
  reward: number;
  nextState: ObservationVector;
  done: boolean;
}

/** Observation vector (fixed-size float array) */
export type ObservationVector = Float32Array;

/** Agent metrics for display */
export interface AgentMetrics {
  totalEpisodes: number;
  totalSteps: number;
  currentEpsilon: number;
  averageReward: number;
  bestReward: number;
  trainingLoss: number;
  memoryUsage: number;
  episodesPerSecond: number;
}

/** Training metric record */
export interface TrainingMetric {
  episode: number;
  totalReward: number;
  stepsSurvived: number;
  enemiesDefeated: number;
  levelCompleted: boolean;
  timestamp: number;
}

// ============================================
// Event Types
// ============================================

/** Event payload base */
export interface EventPayload {
  type: string;
  timestamp: number;
}

/** Player damaged event */
export interface PlayerDamagedEvent extends EventPayload {
  type: 'playerDamaged';
  damage: number;
  source: string;
  newHealth: number;
}

/** Enemy defeated event */
export interface EnemyDefeatedEvent extends EventPayload {
  type: 'enemyDied';
  enemyId: string;
  enemyType: string;
  position: Point;
}

/** Item collected event */
export interface ItemCollectedEvent extends EventPayload {
  type: 'itemCollected';
  itemId: string;
  itemType: string;
  position: Point;
}

/** Level complete event */
export interface LevelCompleteEvent extends EventPayload {
  type: 'levelComplete';
  level: number;
  timeElapsed: number;
}

// ============================================
// Phaser Scene Types
// ============================================

/** Extended Phaser scene with game session */
export interface GameSceneContext extends Phaser.Scene {
  gameSession: GameSession;
  aiAgent: import('@ai/agent').DQNAgent | null;
}
