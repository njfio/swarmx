// Event definitions for game systems

export enum GameEvents {
  // Player events
  PLAYER_DAMAGED = 'player:damaged',
  PLAYER_HEALED = 'player:healed',
  PLAYER_DIED = 'player:died',
  PLAYER_LEVEL_UP = 'player:levelup',
  PLAYER_ATTACK = 'player:attack',
  PLAYER_MOVE = 'player:move',
  
  // Enemy events
  ENEMY_DAMAGED = 'enemy:damaged',
  ENEMY_DIED = 'enemy:died',
  ENEMY_ALERTED = 'enemy:alerted',
  ENEMY_ATTACK = 'enemy:attack',
  ENEMY_SPAWNED = 'enemy:spawned',
  
  // Item events
  ITEM_COLLECTED = 'item:collected',
  ITEM_USED = 'item:used',
  ITEM_SPAWNED = 'item:spawned',
  ITEM_DROPPED = 'item:dropped',
  
  // Dungeon events
  ROOM_ENTERED = 'room:entered',
  ROOM_CLEARED = 'room:cleared',
  BOSS_DEFEATED = 'boss:defeated',
  LEVEL_COMPLETE = 'level:complete',
  LEVEL_STARTED = 'level:started',
  DOOR_OPENED = 'door:opened',
  
  // Combat events
  ATTACK_HIT = 'combat:hit',
  ATTACK_MISS = 'combat:miss',
  CRITICAL_HIT = 'combat:critical',
  PROJECTILE_CREATED = 'combat:projectile_created',
  PROJECTILE_DESTROYED = 'combat:projectile_destroyed',
  
  // AI events
  AI_ACTION = 'ai:action',
  AI_REWARD = 'ai:reward',
  AI_EPISODE_START = 'ai:episode:start',
  AI_EPISODE_END = 'ai:episode:end',
  AI_TRAINING_START = 'ai:training:start',
  AI_TRAINING_END = 'ai:training:end',
  AI_MODEL_SAVED = 'ai:model:saved',
  AI_MODEL_LOADED = 'ai:model:loaded',
  
  // Game state events
  GAME_START = 'game:start',
  GAME_PAUSE = 'game:pause',
  GAME_RESUME = 'game:resume',
  GAME_OVER = 'game:over',
  GAME_VICTORY = 'game:victory',
  GAME_RESTART = 'game:restart',
  
  // UI events
  UI_HEALTH_UPDATE = 'ui:health:update',
  UI_SCORE_UPDATE = 'ui:score:update',
  UI_INVENTORY_UPDATE = 'ui:inventory:update',
  UI_MINIMAP_UPDATE = 'ui:minimap:update',
  UI_MESSAGE = 'ui:message',
  
  // System events
  ASSETS_LOADED = 'system:assets_loaded',
  SCENE_TRANSITION = 'system:scene_transition',
  PERFORMANCE_WARNING = 'system:performance_warning',
  ERROR = 'system:error',
}

// Event payload interfaces

export interface PlayerDamagedEvent {
  playerId: string;
  damage: number;
  source: string;
  currentHealth: number;
  maxHealth: number;
  isCritical: boolean;
}

export interface PlayerHealedEvent {
  playerId: string;
  amount: number;
  currentHealth: number;
  maxHealth: number;
}

export interface EnemyDamagedEvent {
  enemyId: string;
  damage: number;
  source: string;
  currentHealth: number;
  maxHealth: number;
  isCritical: boolean;
}

export interface EnemyDiedEvent {
  enemyId: string;
  enemyType: string;
  x: number;
  y: number;
  experience: number;
  loot: ItemCollectedEvent[];
}

export interface ItemCollectedEvent {
  itemId: string;
  itemType: string;
  quantity: number;
  collectorId: string;
}

export interface RoomEnteredEvent {
  roomId: string;
  roomType: string;
  isFirstVisit: boolean;
  enemyCount: number;
  itemCount: number;
}

export interface AIActionEvent {
  episodeId: number;
  step: number;
  action: string;
  observation: Float32Array;
  reward: number;
  epsilon: number;
}

export interface AIEpisodeEndEvent {
  episodeId: number;
  totalReward: number;
  steps: number;
  survived: boolean;
  finalScore: number;
  duration: number;
}

export interface UIMessageEvent {
  text: string;
  type: 'info' | 'warning' | 'error' | 'success';
  duration: number;
  position?: { x: number; y: number };
}

export interface PerformanceWarningEvent {
  fps: number;
  entityCount: number;
  memoryUsage: number;
  timestamp: number;
}

// Event emitter type helper
export type EventPayloadMap = {
  [GameEvents.PLAYER_DAMAGED]: PlayerDamagedEvent;
  [GameEvents.PLAYER_HEALED]: PlayerHealedEvent;
  [GameEvents.ENEMY_DAMAGED]: EnemyDamagedEvent;
  [GameEvents.ENEMY_DIED]: EnemyDiedEvent;
  [GameEvents.ITEM_COLLECTED]: ItemCollectedEvent;
  [GameEvents.ROOM_ENTERED]: RoomEnteredEvent;
  [GameEvents.AI_ACTION]: AIActionEvent;
  [GameEvents.AI_EPISODE_END]: AIEpisodeEndEvent;
  [GameEvents.UI_MESSAGE]: UIMessageEvent;
  [GameEvents.PERFORMANCE_WARNING]: PerformanceWarningEvent;
};
