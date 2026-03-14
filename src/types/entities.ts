/**
 * Ninja Dungeon RL - Entity Type Definitions
 * 
 * Types related to player, enemies, items, and game entities.
 */

import { Point } from './index';

// ============================================
// Player Types
// ============================================

/** Player facing direction */
export enum PlayerFacing {
  LEFT = -1,
  RIGHT = 1
}

/** Player animation states */
export enum PlayerAnimState {
  IDLE = 'idle',
  RUN = 'run',
  JUMP = 'jump',
  FALL = 'fall',
  ATTACK_1 = 'attack_1',
  ATTACK_2 = 'attack_2',
  ATTACK_3 = 'attack_3',
  WALL_SLIDE = 'wall_slide',
  WALL_JUMP = 'wall_jump',
  HURT = 'hurt',
  DEATH = 'death'
}

/** Player physics body configuration */
export interface PlayerBodyConfig {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  dragX: number;
  maxVelocityX: number;
  maxVelocityY: number;
}

/** Default player body config */
export const DEFAULT_PLAYER_BODY: PlayerBodyConfig = {
  width: 12,
  height: 24,
  offsetX: 2,
  offsetY: 0,
  dragX: 800,
  maxVelocityX: 300,
  maxVelocityY: 600
};

// ============================================
// Enemy Types
// ============================================

/** Enemy facing direction */
export enum EnemyFacing {
  LEFT = -1,
  RIGHT = 1
}

/** Enemy type classification */
export enum EnemyType {
  SOLDIER = 'SOLDIER',
  ARCHER = 'ARCHER',
  BOSS = 'BOSS'
}

/** Enemy behavior state machine states */
export enum EnemyBehaviorState {
  IDLE = 'IDLE',
  PATROL = 'PATROL',
  ALERT = 'ALERT',
  CHASE = 'CHASE',
  ATTACK = 'ATTACK',
  RETREAT = 'RETREAT',
  HURT = 'HURT',
  DEAD = 'DEAD'
}

/** Enemy animation states */
export enum EnemyAnimState {
  IDLE = 'idle',
  WALK = 'walk',
  RUN = 'run',
  ATTACK = 'attack',
  SHOOT = 'shoot',
  HURT = 'hurt',
  DEATH = 'death'
}

/** Enemy spawn configuration */
export interface EnemySpawnConfig {
  type: EnemyType;
  position: Point;
  patrolPath?: Point[];
  facing?: EnemyFacing;
}

/** Enemy behavior transition */
export interface BehaviorTransition {
  from: EnemyBehaviorState;
  to: EnemyBehaviorState;
  condition: string;
}

// ============================================
// Item Types
// ============================================

/** Item classification */
export enum ItemType {
  HEALTH_POTION = 'HEALTH_POTION',
  POWER_UP = 'POWER_UP',
  KEY = 'KEY',
  SPEED_BOOST = 'SPEED_BOOST',
  EXTRA_LIFE = 'EXTRA_LIFE'
}

/** Item animation states */
export enum ItemAnimState {
  IDLE = 'idle',
  COLLECTED = 'collected',
  DESPAWNING = 'despawning'
}

/** Item spawn configuration */
export interface ItemSpawnConfig {
  type: ItemType;
  position: Point;
  despawnTimer?: number;
}

// ============================================
// Physics Types
// ============================================

/** Collision result */
export interface CollisionResult {
  collided: boolean;
  overlapX: number;
  overlapY: number;
  normal: Point;
  entityA: string;
  entityB: string;
}

/** Physics body interface */
export interface PhysicsBody {
  x: number;
  y: number;
  width: number;
  height: number;
  velocityX: number;
  velocityY: number;
  accelerationX: number;
  accelerationY: number;
  onGround: boolean;
  onWall: number; // -1 left, 0 none, 1 right
  blocked: {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
  };
}

/** Hitbox definition with damage info */
export interface AttackHitbox {
  x: number;
  y: number;
  width: number;
  height: number;
  damage: number;
  knockbackX: number;
  knockbackY: number;
  owner: string;
}

// ============================================
// State Machine Types
// ============================================

/** Generic state machine state */
export interface StateMachineState<T extends string> {
  name: T;
  enter: () => void;
  update: (dt: number) => void;
  exit: () => void;
}

/** State machine configuration */
export interface StateMachineConfig<T extends string> {
  initialState: T;
  states: Map<T, StateMachineState<T>>;
  transitions: Array<{
    from: T;
    to: T;
    condition: () => boolean;
  }>;
}

// ============================================
// Animation Types
// ============================================

/** Animation frame data */
export interface AnimFrame {
  key: string;
  frame: number;
  duration: number;
}

/** Animation configuration */
export interface AnimConfig {
  key: string;
  frames: AnimFrame[];
  frameRate: number;
  repeat: number; // -1 for infinite
  yoyo?: boolean;
}

/** Animation event callbacks */
export interface AnimEvents {
  onStart?: (anim: Phaser.Animations.Animation) => void;
  onComplete?: (anim: Phaser.Animations.Animation) => void;
  onRepeat?: (anim: Phaser.Animations.Animation) => void;
}
