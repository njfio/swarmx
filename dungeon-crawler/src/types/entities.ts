// Core entity interfaces

export interface BaseEntity {
  id: string;
  type: 'player' | 'enemy' | 'item' | 'projectile';
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  sprite: string;
  isAlive: boolean;
}

export interface Player extends BaseEntity {
  type: 'player';
  inventory: Item[];
  shurikenCount: number;
  score: number;
  isInvincible: boolean;
  invincibleTimer: number;
  moveSpeed: number;
  attackDamage: number;
  attackRange: number;
  rangedDamage: number;
}

export interface Enemy extends BaseEntity {
  type: 'enemy';
  behaviorType: 'patrol' | 'chase' | 'attack' | 'boss' | 'ranged';
  detectionRange: number;
  attackDamage: number;
  attackCooldown: number;
  currentCooldown: number;
  moveSpeed: number;
  lootTable: LootEntry[];
  currentState: 'idle' | 'patrolling' | 'chasing' | 'attacking' | 'stunned' | 'dead' | 'fleeing';
  patrolPath?: { x: number; y: number }[];
  patrolIndex: number;
  stunTimer: number;
}

export interface Boss extends Enemy {
  isBoss: true;
  phase: number;
  specialAttackCooldown: number;
  enrageThreshold: number;
  isEnraged: boolean;
}

export interface Item {
  id: string;
  type: 'healthPotion' | 'shurikenPack' | 'powerUp' | 'speedBoost' | 'shield' | 'key';
  effect: ItemEffect;
  sprite: string;
  quantity: number;
  x?: number;
  y?: number;
  collected: boolean;
}

export interface ItemEffect {
  healAmount?: number;
  shurikenAmount?: number;
  damageBoost?: number;
  speedBoost?: number;
  duration?: number;
}

export interface LootEntry {
  itemType: 'healthPotion' | 'shurikenPack' | 'powerUp' | 'speedBoost' | 'shield' | 'key';
  dropChance: number;
  minQuantity: number;
  maxQuantity: number;
}

export interface Projectile {
  id: string;
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  damage: number;
  owner: 'player' | 'enemy';
  sprite: string;
  active: boolean;
  lifespan: number;
}

// Dungeon structures

export interface Dungeon {
  id: string;
  level: number;
  seed: number;
  rooms: Room[];
  corridors: Corridor[];
  tileSize: number;
  width: number;
  height: number;
  tileMap: number[][];
}

export interface Room {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type: 'start' | 'normal' | 'treasure' | 'boss' | 'shop' | 'secret';
  enemies: Enemy[];
  items: Item[];
  isExplored: boolean;
  isCleared: boolean;
  doors: Door[];
}

export interface Corridor {
  id: string;
  startRoomId: string;
  endRoomId: string;
  tiles: TileCoordinate[];
}

export interface TileCoordinate {
  x: number;
  y: number;
}

export interface Door {
  x: number;
  y: number;
  direction: 'north' | 'south' | 'east' | 'west';
  targetRoomId: string;
  isOpen: boolean;
}

// AI types

export interface AIState {
  observation: Float32Array;
  action: 'moveUp' | 'moveDown' | 'moveLeft' | 'moveRight' | 'meleeAttack' | 'rangedAttack' | 'useItem' | 'wait';
  reward: number;
  done: boolean;
  nextState?: Float32Array;
}

export interface AITrainingSession {
  sessionId: string;
  episodes: Episode[];
  totalReward: number;
  averageSurvivalTime: number;
  bestScore: number;
  currentEpsilon: number;
}

export interface Episode {
  episodeId: number;
  states: AIState[];
  totalReward: number;
  steps: number;
  survived: boolean;
  finalScore: number;
  duration: number;
}

export interface AIConfig {
  learningRate: number;
  discountFactor: number;
  explorationRate: number;
  explorationDecay: number;
  minExplorationRate: number;
  batchSize: number;
  memorySize: number;
  targetUpdateFrequency: number;
}

export interface TrainingResult {
  episodesCompleted: number;
  averageReward: number;
  averageSurvivalTime: number;
  modelLoss: number;
  explorationRate: number;
}

// Combat types

export interface DamageResult {
  target: BaseEntity;
  damage: number;
  killed: boolean;
  critical: boolean;
  knockback?: { x: number; y: number };
}

export interface AttackResult {
  hits: DamageResult[];
  projectileCreated?: Projectile;
  attacker: BaseEntity;
}

// Game state

export interface GameState {
  player: Player;
  enemies: Enemy[];
  items: Item[];
  projectiles: Projectile[];
  dungeon: Dungeon;
  currentRoom: Room | null;
  gameStatus: GameStatus;
  score: number;
  level: number;
  time: number;
}

export interface GameStatus {
  isPlaying: boolean;
  isPaused: boolean;
  isGameOver: boolean;
  isVictory: boolean;
  isTraining: boolean;
}
