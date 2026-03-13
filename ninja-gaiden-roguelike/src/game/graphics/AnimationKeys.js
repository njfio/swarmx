/**
 * AnimationKeys.js
 * Centralized animation key constants for consistent naming across the game.
 * All animation keys follow the pattern: {entity}_{action}
 */

export const AnimationKeys = {
  // ============================================
  // PLAYER ANIMATIONS (Ryu Hayabusa)
  // ============================================
  PLAYER_IDLE: 'player_idle',
  PLAYER_RUN: 'player_run',
  PLAYER_JUMP: 'player_jump',
  PLAYER_ATTACK: 'player_attack',
  PLAYER_DEATH: 'player_death',
  PLAYER_DOUBLE_JUMP_EFFECT: 'player_double_jump_effect',
  
  // ============================================
  // MELEE ENEMY ANIMATIONS
  // ============================================
  MELEE_IDLE: 'melee_idle',
  MELEE_WALK: 'melee_walk',
  MELEE_ATTACK: 'melee_attack',
  MELEE_DEATH: 'melee_death',
  
  // ============================================
  // RANGED ENEMY ANIMATIONS
  // ============================================
  RANGED_IDLE: 'ranged_idle',
  RANGED_WALK: 'ranged_walk',
  RANGED_SHOOT: 'ranged_shoot',
  RANGED_DEATH: 'ranged_death',
  
  // ============================================
  // FLYING ENEMY ANIMATIONS
  // ============================================
  FLYING_IDLE: 'flying_idle',
  FLYING_FLY: 'flying_fly',
  FLYING_DIVE: 'flying_dive',
  FLYING_DEATH: 'flying_death',
  
  // ============================================
  // BOSS ANIMATIONS
  // ============================================
  BOSS_IDLE: 'boss_idle',
  BOSS_WALK: 'boss_walk',
  BOSS_ATTACK1: 'boss_attack1',
  BOSS_ATTACK2: 'boss_attack2',
  BOSS_SPECIAL: 'boss_special',
  BOSS_HURT: 'boss_hurt',
  BOSS_DEATH: 'boss_death',
  
  // ============================================
  // EFFECT ANIMATIONS
  // ============================================
  SLASH_EFFECT: 'slash_effect',
  HIT_EFFECT: 'hit_effect',
  DEATH_EFFECT: 'death_effect',
  
  // ============================================
  // ITEM ANIMATIONS
  // ============================================
  HEALTH_POTION_IDLE: 'health_potion_idle',
  ENERGY_POTION_IDLE: 'energy_potion_idle',
  POWER_UP_IDLE: 'power_up_idle',
  SCORE_GEM_IDLE: 'score_gem_idle',
  NINJA_STAR_SPIN: 'ninja_star_spin',
  
  // ============================================
  // ENVIRONMENT ANIMATIONS
  // ============================================
  EXIT_PORTAL: 'exit_portal_anim'
};

/**
 * Animation priorities (higher = higher priority)
 * Used to determine which animation takes precedence
 */
export const AnimationPriority = {
  DEATH: 100,
  ATTACK: 80,
  SPECIAL: 70,
  HURT: 60,
  EFFECT: 55,
  JUMP: 50,
  MOVE: 40,
  IDLE: 10
};

/**
 * Entity types for animation grouping
 */
export const EntityTypes = {
  PLAYER: 'player',
  MELEE: 'melee',
  RANGED: 'ranged',
  FLYING: 'flying',
  BOSS: 'boss'
};

export default AnimationKeys;
