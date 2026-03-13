/**
 * AI Configuration Module
 * 
 * This module provides types and constants for the reinforcement learning
 * AI system that can learn to play the game.
 * 
 * @module AIConfig
 */

// ============ AI Action Types ============
export interface AIAction {
  moveX: -1 | 0 | 1;
  moveY: -1 | 0 | 1;
  jump: boolean;
  attack: boolean;
  special: boolean;
}

// ============ Game State Interface ============
export interface GameState {
  playerX: number;
  playerY: number;
  playerVelX: number;
  playerVelY: number;
  playerHealth: number;
  playerMaxHealth: number;
  isGrounded: boolean;
  isWallSliding: boolean;
  isAttacking: boolean;
  facingDirection: -1 | 1;
  nearestEnemyX: number;
  nearestEnemyY: number;
  nearestEnemyHealth: number;
  nearestItemX: number;
  nearestItemY: number;
  roomCleared: boolean;
  currentCombo: number;
  shurikenCooldown: number;
  dodgeCooldown: number;
}

// ============ Experience Tuple ============
export interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

// ============ Action Indices ============
export const ACTION_INDICES = {
  IDLE: 0,
  MOVE_LEFT: 1,
  MOVE_RIGHT: 2,
  JUMP: 3,
  JUMP_LEFT: 4,
  JUMP_RIGHT: 5,
  ATTACK: 6,
  ATTACK_LEFT: 7,
  ATTACK_RIGHT: 8,
  SPECIAL: 9,
  SPECIAL_LEFT: 10,
  SPECIAL_RIGHT: 11,
  JUMP_ATTACK: 12,
  JUMP_SPECIAL: 13,
} as const;

// ============ Reward Constants ============
export const REWARDS = {
  ENEMY_KILL: 100,
  DAMAGE_TAKEN: -20,
  ITEM_COLLECT: 50,
  ROOM_CLEAR: 200,
  REACH_EXIT: 500,
  DEATH: -500,
  SURVIVAL: 0.1,
  COMBO_HIT: 25,
  TIME_PENALTY: -0.01,
} as const;

// ============ AI Metrics ============
export interface AIMetrics {
  episode: number;
  totalReward: number;
  averageReward: number;
  explorationRate: number;
  loss: number;
  qValueMax: number;
  qValueMin: number;
  actionsDistribution: Record<string, number>;
  survivalTime: number;
  roomsCleared: number;
  enemiesKilled: number;
  score: number;
  bestScore?: number;
  totalEpisodes?: number;
}

// ============ Game Events ============
export interface GameEvents {
  playerDied?: boolean;
  levelCompleted?: boolean;
  enemyKilled?: boolean;
  itemCollected?: boolean;
  damageDealt?: number;
  damageTaken?: number;
  comboHit?: boolean;
}

// ============ Network Types ============
export type NetworkWeights = number[][];

// ============ AI Config Interface ============
export interface AIConfig {
  hiddenLayers: number[];
  learningRate: number;
  discountFactor: number;
  explorationRate: number;
  explorationDecay: number;
  minExploration: number;
  memorySize: number;
  batchSize: number;
  trainingInterval: number;
  sensorRays: number;
  sensorRange: number;
  healthLevels: number;
  rewardEnemyKill: number;
  rewardDamageTaken: number;
  rewardItemCollect: number;
  rewardRoomClear: number;
  rewardReachExit: number;
  rewardDeath: number;
  rewardSurvival: number;
  rewardComboHit: number;
  rewardTimePenalty: number;
  autoSaveInterval: number;
  storageKey: string;
}
