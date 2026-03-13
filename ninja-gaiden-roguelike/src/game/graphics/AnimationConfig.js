/**
 * AnimationConfig.js
 * Declarative animation definitions for all game entities.
 * Centralizes animation frame data, timing, and priority.
 */

import { AnimationKeys, AnimationPriority, EntityTypes } from './AnimationKeys';

/**
 * Animation configuration object
 * @typedef {Object} AnimationConfig
 * @property {string} key - Animation key (from AnimationKeys)
 * @property {string} entityType - Entity type (from EntityTypes)
 * @property {string} action - Action name (idle, run, attack, etc.)
 * @property {Object} frames - Frame range { start, end }
 * @property {number} frameRate - Frames per second
 * @property {number} repeat - Repeat count (-1 = infinite, 0 = once)
 * @property {number} priority - Animation priority (higher = takes precedence)
 */

/**
 * All animation configurations
 * Organized by entity type for easy reference
 */
export const AnimationConfig = {
  // ============================================
  // PLAYER ANIMATIONS
  // ============================================
  [AnimationKeys.PLAYER_IDLE]: {
    key: AnimationKeys.PLAYER_IDLE,
    entityType: EntityTypes.PLAYER,
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.PLAYER_RUN]: {
    key: AnimationKeys.PLAYER_RUN,
    entityType: EntityTypes.PLAYER,
    action: 'run',
    frames: { start: 0, end: 7 },
    frameRate: 12,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  [AnimationKeys.PLAYER_JUMP]: {
    key: AnimationKeys.PLAYER_JUMP,
    entityType: EntityTypes.PLAYER,
    action: 'jump',
    frames: { start: 0, end: 2 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.JUMP
  },
  
  [AnimationKeys.PLAYER_ATTACK]: {
    key: AnimationKeys.PLAYER_ATTACK,
    entityType: EntityTypes.PLAYER,
    action: 'attack',
    frames: { start: 0, end: 5 },
    frameRate: 15,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.PLAYER_DEATH]: {
    key: AnimationKeys.PLAYER_DEATH,
    entityType: EntityTypes.PLAYER,
    action: 'death',
    frames: { start: 0, end: 7 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.DEATH
  },
  
  [AnimationKeys.PLAYER_DOUBLE_JUMP_EFFECT]: {
    key: AnimationKeys.PLAYER_DOUBLE_JUMP_EFFECT,
    entityType: EntityTypes.PLAYER,
    action: 'double_jump_effect',
    frames: { start: 0, end: 3 },
    frameRate: 12,
    repeat: 0,
    priority: AnimationPriority.SPECIAL
  },
  
  // ============================================
  // MELEE ENEMY ANIMATIONS
  // ============================================
  [AnimationKeys.MELEE_IDLE]: {
    key: AnimationKeys.MELEE_IDLE,
    entityType: EntityTypes.MELEE,
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.MELEE_WALK]: {
    key: AnimationKeys.MELEE_WALK,
    entityType: EntityTypes.MELEE,
    action: 'walk',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  [AnimationKeys.MELEE_ATTACK]: {
    key: AnimationKeys.MELEE_ATTACK,
    entityType: EntityTypes.MELEE,
    action: 'attack',
    frames: { start: 0, end: 4 },
    frameRate: 12,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.MELEE_DEATH]: {
    key: AnimationKeys.MELEE_DEATH,
    entityType: EntityTypes.MELEE,
    action: 'death',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.DEATH
  },
  
  // ============================================
  // RANGED ENEMY ANIMATIONS
  // ============================================
  [AnimationKeys.RANGED_IDLE]: {
    key: AnimationKeys.RANGED_IDLE,
    entityType: EntityTypes.RANGED,
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.RANGED_WALK]: {
    key: AnimationKeys.RANGED_WALK,
    entityType: EntityTypes.RANGED,
    action: 'walk',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  [AnimationKeys.RANGED_SHOOT]: {
    key: AnimationKeys.RANGED_SHOOT,
    entityType: EntityTypes.RANGED,
    action: 'shoot',
    frames: { start: 0, end: 4 },
    frameRate: 12,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.RANGED_DEATH]: {
    key: AnimationKeys.RANGED_DEATH,
    entityType: EntityTypes.RANGED,
    action: 'death',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.DEATH
  },
  
  // ============================================
  // FLYING ENEMY ANIMATIONS
  // ============================================
  [AnimationKeys.FLYING_IDLE]: {
    key: AnimationKeys.FLYING_IDLE,
    entityType: EntityTypes.FLYING,
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.FLYING_FLY]: {
    key: AnimationKeys.FLYING_FLY,
    entityType: EntityTypes.FLYING,
    action: 'fly',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  [AnimationKeys.FLYING_DIVE]: {
    key: AnimationKeys.FLYING_DIVE,
    entityType: EntityTypes.FLYING,
    action: 'dive',
    frames: { start: 0, end: 3 },
    frameRate: 14,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.FLYING_DEATH]: {
    key: AnimationKeys.FLYING_DEATH,
    entityType: EntityTypes.FLYING,
    action: 'death',
    frames: { start: 0, end: 5 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.DEATH
  },
  
  // ============================================
  // BOSS ANIMATIONS
  // ============================================
  [AnimationKeys.BOSS_IDLE]: {
    key: AnimationKeys.BOSS_IDLE,
    entityType: EntityTypes.BOSS,
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 6,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.BOSS_WALK]: {
    key: AnimationKeys.BOSS_WALK,
    entityType: EntityTypes.BOSS,
    action: 'walk',
    frames: { start: 0, end: 5 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  [AnimationKeys.BOSS_ATTACK1]: {
    key: AnimationKeys.BOSS_ATTACK1,
    entityType: EntityTypes.BOSS,
    action: 'attack1',
    frames: { start: 0, end: 7 },
    frameRate: 12,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.BOSS_ATTACK2]: {
    key: AnimationKeys.BOSS_ATTACK2,
    entityType: EntityTypes.BOSS,
    action: 'attack2',
    frames: { start: 0, end: 7 },
    frameRate: 14,
    repeat: 0,
    priority: AnimationPriority.ATTACK
  },
  
  [AnimationKeys.BOSS_SPECIAL]: {
    key: AnimationKeys.BOSS_SPECIAL,
    entityType: EntityTypes.BOSS,
    action: 'special',
    frames: { start: 0, end: 9 },
    frameRate: 10,
    repeat: 0,
    priority: AnimationPriority.SPECIAL
  },
  
  [AnimationKeys.BOSS_HURT]: {
    key: AnimationKeys.BOSS_HURT,
    entityType: EntityTypes.BOSS,
    action: 'hurt',
    frames: { start: 0, end: 2 },
    frameRate: 8,
    repeat: 0,
    priority: AnimationPriority.HURT
  },
  
  [AnimationKeys.BOSS_DEATH]: {
    key: AnimationKeys.BOSS_DEATH,
    entityType: EntityTypes.BOSS,
    action: 'death',
    frames: { start: 0, end: 11 },
    frameRate: 8,
    repeat: 0,
    priority: AnimationPriority.DEATH
  },
  
  // ============================================
  // EFFECT ANIMATIONS
  // ============================================
  [AnimationKeys.SLASH_EFFECT]: {
    key: AnimationKeys.SLASH_EFFECT,
    entityType: 'effect',
    action: 'slash',
    frames: { start: 0, end: 3 },
    frameRate: 20,
    repeat: 0,
    priority: AnimationPriority.EFFECT
  },
  
  [AnimationKeys.HIT_EFFECT]: {
    key: AnimationKeys.HIT_EFFECT,
    entityType: 'effect',
    action: 'hit',
    frames: { start: 0, end: 3 },
    frameRate: 20,
    repeat: 0,
    priority: AnimationPriority.EFFECT
  },
  
  [AnimationKeys.DEATH_EFFECT]: {
    key: AnimationKeys.DEATH_EFFECT,
    entityType: 'effect',
    action: 'death',
    frames: { start: 0, end: 5 },
    frameRate: 15,
    repeat: 0,
    priority: AnimationPriority.EFFECT
  },
  
  // ============================================
  // ITEM ANIMATIONS
  // ============================================
  [AnimationKeys.HEALTH_POTION_IDLE]: {
    key: AnimationKeys.HEALTH_POTION_IDLE,
    entityType: 'item',
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 6,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.ENERGY_POTION_IDLE]: {
    key: AnimationKeys.ENERGY_POTION_IDLE,
    entityType: 'item',
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 6,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.POWER_UP_IDLE]: {
    key: AnimationKeys.POWER_UP_IDLE,
    entityType: 'item',
    action: 'idle',
    frames: { start: 0, end: 5 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.SCORE_GEM_IDLE]: {
    key: AnimationKeys.SCORE_GEM_IDLE,
    entityType: 'item',
    action: 'idle',
    frames: { start: 0, end: 3 },
    frameRate: 6,
    repeat: -1,
    priority: AnimationPriority.IDLE
  },
  
  [AnimationKeys.NINJA_STAR_SPIN]: {
    key: AnimationKeys.NINJA_STAR_SPIN,
    entityType: 'item',
    action: 'spin',
    frames: { start: 0, end: 7 },
    frameRate: 24,
    repeat: -1,
    priority: AnimationPriority.MOVE
  },
  
  // ============================================
  // ENVIRONMENT ANIMATIONS
  // ============================================
  [AnimationKeys.EXIT_PORTAL]: {
    key: AnimationKeys.EXIT_PORTAL,
    entityType: 'environment',
    action: 'portal',
    frames: { start: 0, end: 3 },
    frameRate: 8,
    repeat: -1,
    priority: AnimationPriority.IDLE
  }
};

/**
 * Get all animation configs for a specific entity type
 * @param {string} entityType - Entity type from EntityTypes
 * @returns {AnimationConfig[]} Array of animation configs
 */
export const getAnimationsForEntity = (entityType) => {
  return Object.values(AnimationConfig).filter(config => config.entityType === entityType);
};

/**
 * Get animation config by key
 * @param {string} key - Animation key
 * @returns {AnimationConfig|null} Animation config or null if not found
 */
export const getAnimationConfig = (key) => {
  return AnimationConfig[key] || null;
};

/**
 * Check if an animation should interrupt the current animation
 * @param {string} currentKey - Current animation key
 * @param {string} newKey - New animation key to play
 * @returns {boolean} True if new animation should interrupt
 */
export const shouldInterrupt = (currentKey, newKey) => {
  const currentConfig = AnimationConfig[currentKey];
  const newConfig = AnimationConfig[newKey];
  
  if (!currentConfig || !newConfig) return true;
  
  // Higher priority always interrupts
  return newConfig.priority > currentConfig.priority;
};

export default AnimationConfig;
