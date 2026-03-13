/**
 * Game Balance Configuration
 * 
 * Central configuration for all tunable gameplay values.
 * These values directly affect game feel, difficulty, and progression.
 * 
 * Use this file to balance the game - tweak values here rather than
 * scattering magic numbers throughout the codebase.
 * 
 * @module config/balance
 */

import { EnemyType, ItemRarity, AttackType } from './constants';

// ============ Player Balance ============

/**
 * Player character statistics and movement parameters
 */
export const PLAYER_BALANCE = {
  // Health and resources
  baseHealth: 100,
  healthPerLevel: 10,
  baseStamina: 100,
  staminaRegenRate: 20,        // Per second
  staminaRegenDelay: 500,      // ms after use before regen starts
  
  // Movement
  moveSpeed: 200,              // pixels/second
  sprintMultiplier: 1.5,
  jumpForce: -400,             // Negative = upward
  doubleJumpForce: -350,
  wallJumpForceX: 250,
  wallJumpForceY: -350,
  wallSlideSpeed: 80,
  coyoteTime: 100,             // ms after leaving platform where jump still works
  jumpBufferTime: 100,         // ms before landing where jump input is buffered
  
  // Dash
  dashSpeed: 500,
  dashDuration: 150,
  dashCooldown: 800,
  dashStaminaCost: 25,
  dashInvincibility: true,
  
  // Invincibility
  hurtInvincibilityDuration: 1000,
  hurtKnockbackX: 150,
  hurtKnockbackY: -100,
  
  // Experience
  baseXpToLevel: 100,
  xpGrowthRate: 1.5,           // Multiplied per level
  maxLevel: 50,
  
  // Stats per level
  attackPerLevel: 2,
  defensePerLevel: 1,
  speedPerLevel: 1,
} as const;

// ============ Combat Balance ============

/**
 * Attack definitions and combo system
 */
export const COMBAT_BALANCE = {
  // Attack damage
  baseMeleeDamage: 25,
  lightAttackDamage: 20,
  heavyAttackDamage: 40,
  specialAttackDamage: 60,
  aerialDamage: 30,
  
  // Attack properties
  lightAttackSpeed: 15,        // Animation frames
  heavyAttackSpeed: 25,
  specialAttackSpeed: 35,
  
  // Range (pixels from player center)
  lightAttackRange: 40,
  heavyAttackRange: 50,
  specialAttackRange: 60,
  
  // Combo system
  comboWindow: 400,            // ms to continue combo
  maxComboLength: 10,
  comboDamageMultiplier: 0.1,  // +10% per hit
  maxComboMultiplier: 2.0,     // Cap at 200% damage
  comboScoreMultiplier: 50,    // Score per combo hit
  
  // Hit effects
  hitstopDuration: 50,         // ms freeze on hit
  hitstopHeavy: 80,
  screenShakeIntensity: 3,
  screenShakeDuration: 100,
  
  // Knockback
  knockbackLight: 100,
  knockbackHeavy: 200,
  knockbackSpecial: 300,
  knockbackUpward: -150,
  
  // Enemy stun
  stunDurationLight: 200,
  stunDurationHeavy: 400,
  stunDurationSpecial: 600,
  
  // Stamina costs
  lightAttackStamina: 10,
  heavyAttackStamina: 25,
  specialAttackStamina: 40,
  dodgeStamina: 20,
} as const;

/**
 * Projectile properties
 */
export const PROJECTILE_BALANCE = {
  // Shuriken
  shurikenDamage: 15,
  shurikenSpeed: 500,
  shurikenRange: 300,
  shurikenLifetime: 2000,
  maxShurikens: 5,
  shurikenCooldown: 300,
  shurikenStaminaCost: 15,
  
  // Kunai
  kunaiDamage: 25,
  kunaiSpeed: 400,
  kunaiRange: 250,
  kunaiLifetime: 1500,
  maxKunai: 3,
  kunaiCooldown: 500,
  
  // Fireball
  fireballDamage: 50,
  fireballSpeed: 300,
  fireballRange: 400,
  fireballLifetime: 3000,
  fireballExplosionRadius: 60,
  fireballCooldown: 2000,
  fireballStaminaCost: 50,
  
  // Enemy projectiles
  enemyArrowDamage: 15,
  enemyArrowSpeed: 350,
  enemyMagicDamage: 25,
  enemyMagicSpeed: 250,
} as const;

// ============ Enemy Balance ============

/**
 * Base enemy statistics by type
 */
export const ENEMY_STATS: Record<EnemyType, {
  health: number;
  damage: number;
  speed: number;
  xpValue: number;
  scoreValue: number;
  attackRange: number;
  attackSpeed: number;
  detectionRange: number;
  knockbackResistance: number;
}> = {
  [EnemyType.GRUNT]: {
    health: 50,
    damage: 10,
    speed: 80,
    xpValue: 25,
    scoreValue: 100,
    attackRange: 40,
    attackSpeed: 1000,
    detectionRange: 200,
    knockbackResistance: 0,
  },
  [EnemyType.RANGED]: {
    health: 40,
    damage: 15,
    speed: 60,
    xpValue: 35,
    scoreValue: 150,
    attackRange: 250,
    attackSpeed: 1500,
    detectionRange: 300,
    knockbackResistance: 0.2,
  },
  [EnemyType.FLYING]: {
    health: 30,
    damage: 8,
    speed: 120,
    xpValue: 30,
    scoreValue: 120,
    attackRange: 50,
    attackSpeed: 800,
    detectionRange: 250,
    knockbackResistance: 0,
  },
  [EnemyType.TANK]: {
    health: 150,
    damage: 25,
    speed: 40,
    xpValue: 75,
    scoreValue: 300,
    attackRange: 60,
    attackSpeed: 2000,
    detectionRange: 150,
    knockbackResistance: 0.8,
  },
  [EnemyType.ASSASSIN]: {
    health: 35,
    damage: 30,
    speed: 180,  // Fast - nearly as fast as player
    xpValue: 50,
    scoreValue: 200,
    attackRange: 35,
    attackSpeed: 600,
    detectionRange: 180,
    knockbackResistance: 0,
  },
  [EnemyType.BOSS]: {
    health: 500,
    damage: 30,
    speed: 60,
    xpValue: 500,
    scoreValue: 2000,
    attackRange: 80,
    attackSpeed: 1200,
    detectionRange: 400,
    knockbackResistance: 1.0,
  },
  [EnemyType.MINI_BOSS]: {
    health: 200,
    damage: 20,
    speed: 50,
    xpValue: 150,
    scoreValue: 500,
    attackRange: 60,
    attackSpeed: 1000,
    detectionRange: 300,
    knockbackResistance: 0.5,
  },
};

/**
 * Enemy scaling per floor level
 */
export const ENEMY_SCALING = {
  healthMultiplier: 0.15,      // +15% health per floor
  damageMultiplier: 0.10,      // +10% damage per floor
  speedMultiplier: 0.05,       // +5% speed per floor
  xpMultiplier: 0.20,          // +20% XP per floor
  maxScalingFloors: 20,        // Scaling caps at floor 20
} as const;

/**
 * Boss phase thresholds (health percentage)
 */
export const BOSS_PHASES = [1.0, 0.7, 0.4, 0.2];

/**
 * Boss attack patterns per phase
 */
export const BOSS_ATTACK_PATTERNS = {
  phase1: ['slash', 'dash', 'jump_slash'],
  phase2: ['slash', 'dash', 'jump_slash', 'ground_pound'],
  phase3: ['slash', 'dash', 'jump_slash', 'ground_pound', 'projectile_barrage'],
  phase4: ['slash', 'dash', 'jump_slash', 'ground_pound', 'projectile_barrage', 'ultimate'],
} as const;

/**
 * Enemy AI behavior timings
 */
export const ENEMY_AI_BALANCE = {
  // State transitions
  alertDuration: 500,
  patrolWaitTime: 2000,
  chaseGiveUpDistance: 400,
  chaseGiveUpTime: 5000,
  
  // Pathfinding
  pathfindingUpdateInterval: 500,
  pathfindingMaxDistance: 600,
  
  // Combat
  attackCooldown: 500,
  retreatHealthThreshold: 0.2,  // Flee at 20% health
  groupAlertRadius: 250,
  
  // Detection
  visionAngle: 120,            // Degrees
  visionRange: 200,
  hearingRange: 150,
  detectionDecayTime: 3000,    // ms to lose player
} as const;

// ============ Dungeon Balance ============

/**
 * Dungeon generation parameters
 */
export const DUNGEON_BALANCE = {
  // Room generation
  minRooms: 5,
  maxRooms: 12,
  minRoomWidth: 8,
  maxRoomWidth: 16,
  minRoomHeight: 6,
  maxRoomHeight: 12,
  
  // Corridors
  corridorWidth: 2,
  corridorStraightChance: 0.3,
  
  // Spawn rates
  enemySpawnChance: 0.7,
  itemSpawnChance: 0.4,
  trapChance: 0.15,
  chestChance: 0.2,
  
  // Treasure rooms
  minTreasureRooms: 1,
  maxTreasureRooms: 3,
  treasureItemBonus: 2,        // Extra items in treasure rooms
  
  // Boss floors
  bossFloorInterval: 5,        // Boss every 5 floors
  miniBossFloorInterval: 3,    // Mini-boss every 3 floors
  
  // Floor themes (cycle through)
  themes: ['cave', 'castle', 'forest', 'dungeon', 'temple'],
} as const;

/**
 * Difficulty scaling per floor
 */
export const DIFFICULTY_SCALING = {
  enemyCountMultiplier: 0.2,   // +20% enemies per floor
  enemyHealthMultiplier: 0.15,
  enemyDamageMultiplier: 0.1,
  itemCountMultiplier: 0.05,   // +5% items per floor
  trapCountMultiplier: 0.1,
  maxFloorLevel: 99,
} as const;

// ============ Item Balance ============

/**
 * Item definitions with stats
 */
export const ITEM_DEFINITIONS = {
  // Weapons
  rustyKatana: {
    name: 'Rusty Katana',
    category: 'weapon',
    rarity: ItemRarity.COMMON,
    damage: 20,
    attackSpeed: 1.0,
    description: 'An old but serviceable blade.',
  },
  steelKatana: {
    name: 'Steel Katana',
    category: 'weapon',
    rarity: ItemRarity.UNCOMMON,
    damage: 35,
    attackSpeed: 1.1,
    description: 'A well-crafted steel katana.',
  },
  demonSlayer: {
    name: 'Demon Slayer',
    category: 'weapon',
    rarity: ItemRarity.RARE,
    damage: 50,
    attackSpeed: 1.2,
    critChance: 0.15,
    description: 'Forged to slay demons.',
  },
  dragonFang: {
    name: 'Dragon Fang',
    category: 'weapon',
    rarity: ItemRarity.EPIC,
    damage: 70,
    attackSpeed: 1.3,
    critChance: 0.2,
    fireDamage: 15,
    description: 'Blade of the dragon lords.',
  },
  celestialBlade: {
    name: 'Celestial Blade',
    category: 'weapon',
    rarity: ItemRarity.LEGENDARY,
    damage: 100,
    attackSpeed: 1.5,
    critChance: 0.25,
    lifeSteal: 0.1,
    description: 'A blade blessed by the heavens.',
  },
  
  // Armor
  clothGarb: {
    name: 'Cloth Garb',
    category: 'armor',
    rarity: ItemRarity.COMMON,
    defense: 5,
    speed: 0,
    description: 'Simple cloth clothing.',
  },
  leatherArmor: {
    name: 'Leather Armor',
    category: 'armor',
    rarity: ItemRarity.UNCOMMON,
    defense: 15,
    speed: -10,
    description: 'Tough leather protection.',
  },
  chainMail: {
    name: 'Chain Mail',
    category: 'armor',
    rarity: ItemRarity.RARE,
    defense: 30,
    speed: -20,
    description: 'Interlocking metal rings.',
  },
  shadowGarb: {
    name: 'Shadow Garb',
    category: 'armor',
    rarity: ItemRarity.EPIC,
    defense: 25,
    speed: 20,
    stealthBonus: 0.2,
    description: 'Garments of the shadow clan.',
  },
  divineRobe: {
    name: 'Divine Robe',
    category: 'armor',
    rarity: ItemRarity.LEGENDARY,
    defense: 40,
    speed: 10,
    healthRegen: 5,
    description: 'Robes blessed by celestial beings.',
  },
  
  // Consumables
  healthPotion: {
    name: 'Health Potion',
    category: 'consumable',
    rarity: ItemRarity.COMMON,
    healAmount: 50,
    description: 'Restores 50 health.',
  },
  greaterHealthPotion: {
    name: 'Greater Health Potion',
    category: 'consumable',
    rarity: ItemRarity.UNCOMMON,
    healAmount: 100,
    description: 'Restores 100 health.',
  },
  staminaElixir: {
    name: 'Stamina Elixir',
    category: 'consumable',
    rarity: ItemRarity.COMMON,
    staminaAmount: 50,
    description: 'Restores 50 stamina.',
  },
  powerPill: {
    name: 'Power Pill',
    category: 'consumable',
    rarity: ItemRarity.RARE,
    damageBoost: 1.5,
    duration: 30000,
    description: '+50% damage for 30 seconds.',
  },
  speedScroll: {
    name: 'Speed Scroll',
    category: 'consumable',
    rarity: ItemRarity.UNCOMMON,
    speedBoost: 1.3,
    duration: 20000,
    description: '+30% movement speed for 20 seconds.',
  },
  antidote: {
    name: 'Antidote',
    category: 'consumable',
    rarity: ItemRarity.COMMON,
    curePoison: true,
    description: 'Cures poison status.',
  },
  
  // Keys
  bronzeKey: {
    name: 'Bronze Key',
    category: 'key',
    rarity: ItemRarity.COMMON,
    keyLevel: 1,
    description: 'Opens bronze locks.',
  },
  silverKey: {
    name: 'Silver Key',
    category: 'key',
    rarity: ItemRarity.UNCOMMON,
    keyLevel: 2,
    description: 'Opens silver locks.',
  },
  goldKey: {
    name: 'Gold Key',
    category: 'key',
    rarity: ItemRarity.RARE,
    keyLevel: 3,
    description: 'Opens gold locks.',
  },
} as const;

/**
 * Drop rates by rarity
 */
export const DROP_RATES = {
  [ItemRarity.COMMON]: 0.50,
  [ItemRarity.UNCOMMON]: 0.30,
  [ItemRarity.RARE]: 0.15,
  [ItemRarity.EPIC]: 0.04,
  [ItemRarity.LEGENDARY]: 0.01,
} as const;

/**
 * Gold drop amounts
 */
export const GOLD_DROPS = {
  enemyMin: 5,
  enemyMax: 20,
  chestMin: 50,
  chestMax: 150,
  bossMin: 200,
  bossMax: 500,
  floorMultiplier: 0.2,        // +20% per floor
} as const;

// ============ AI Balance ============

/**
 * AI training parameters
 */
export const AI_TRAINING_BALANCE = {
  // Rewards
  rewardEnemyKill: 100,
  rewardDamageTaken: -20,
  rewardItemCollect: 50,
  rewardRoomClear: 200,
  rewardReachExit: 500,
  rewardDeath: -500,
  rewardSurvival: 0.1,         // Per frame
  rewardComboHit: 25,
  rewardTimePenalty: -0.01,    // Per frame (encourages speed)
  
  // Penalties
  penaltyStuck: -5,            // Not moving
  penaltyBacktrack: -1,        // Going backwards
  penaltyDamageDealt: 15,      // Reward for dealing damage
  
  // State normalization
  positionNormalization: 100,  // Divide position by this
  healthNormalization: 100,    // Divide health by this
  distanceNormalization: 300,  // Divide distances by this
  
  // Training parameters
  episodesPerSave: 10,
  targetEpisodes: 1000,
  convergenceThreshold: 0.05,  // Stop if variance below this
} as const;

/**
 * AI sensor configuration
 */
export const AI_SENSOR_BALANCE = {
  sensorRays: 8,
  sensorRange: 200,
  enemyDetectionRadius: 150,
  itemDetectionRadius: 200,
  hazardDetectionRadius: 100,
  
  // What the AI can "see"
  includePlayerHealth: true,
  includePlayerStamina: true,
  includeEnemyHealth: true,
  includeNearestItem: true,
  includeNearestEnemy: true,
  includeFloorLevel: true,
  includeRoomStatus: true,
  includeComboState: true,
  includeCooldowns: true,
} as const;

// ============ Scoring Balance ============

/**
 * Score values for various actions
 */
export const SCORING_BALANCE = {
  // Enemies
  enemyKill: 100,
  bossKill: 2000,
  miniBossKill: 500,
  perfectKill: 50,             // No damage taken
  
  // Items
  itemCollect: 25,
  chestOpen: 100,
  
  // Progression
  floorClear: 500,
  roomClear: 100,
  gameComplete: 10000,
  
  // Combat
  comboHit: 50,
  maxCombo: 1000,
  perfectDodge: 75,
  projectileHit: 25,
  
  // Speed bonuses
  speedBonusThreshold: 60000,  // ms
  speedBonusPoints: 2000,
  
  // Multipliers
  noHitMultiplier: 2.0,        // Double score if no hits taken
  difficultyMultiplier: 0.1,   // +10% per floor
} as const;

/**
 * High score table configuration
 */
export const HIGH_SCORE_CONFIG = {
  maxEntries: 10,
  defaultScores: [
    { name: 'HAYABUSA', score: 50000 },
    { name: 'RYU', score: 30000 },
    { name: 'NINJA', score: 15000 },
    { name: 'SAMURAI', score: 10000 },
    { name: 'SHADOW', score: 5000 },
  ],
} as const;

// ============ Visual Balance ============

/**
 * Visual effects parameters
 */
export const VISUAL_BALANCE = {
  // Screen shake
  screenShakeLight: 2,
  screenShakeMedium: 5,
  screenShakeHeavy: 10,
  screenShakeDuration: 150,
  
  // Hit effects
  hitFlashDuration: 50,
  hitFlashColor: 0xffffff,
  critFlashColor: 0xff0000,
  
  // Particle counts
  particlesOnHit: 5,
  particlesOnDeath: 15,
  particlesOnDash: 3,
  particlesOnLand: 5,
  
  // Trail effects
  dashTrailLength: 5,
  attackTrailLength: 3,
  
  // Animation speeds
  idleBobSpeed: 2,
  idleBobAmount: 2,
  
  // Camera
  cameraFollowSpeed: 0.1,
  cameraLookAhead: 50,
  cameraDeadzone: 20,
  
  // UI animations
  healthBarSpeed: 0.1,
  comboFadeTime: 2000,
  damageNumberDuration: 1000,
  damageNumberRise: 50,
} as const;

// ============ Audio Balance ============

/**
 * Audio mixing values
 */
export const AUDIO_BALANCE = {
  // Volume levels (0-1)
  masterVolume: 0.7,
  musicVolume: 0.5,
  sfxVolume: 0.8,
  uiVolume: 0.6,
  
  // Sound limits
  maxSimultaneousSounds: 16,
  
  // Fade times
  musicFadeIn: 1000,
  musicFadeOut: 500,
  sfxFadeOut: 200,
  
  // Pitch variation
  pitchVariation: 0.1,
  
  // Spatial audio
  spatialAudioEnabled: true,
  spatialAudioMaxDistance: 500,
  spatialAudioRolloff: 1,
} as const;

// ============ Performance Balance ============

/**
 * Performance limits and optimization values
 */
export const PERFORMANCE_BALANCE = {
  // Entity limits
  maxEnemies: 50,
  maxProjectiles: 20,
  maxParticles: 200,
  maxItems: 30,
  
  // Update intervals
  pathfindingInterval: 500,
  aiUpdateInterval: 100,
  minimapUpdateInterval: 250,
  
  // Object pool sizes
  enemyPoolSize: 60,
  projectilePoolSize: 30,
  particlePoolSize: 300,
  effectPoolSize: 50,
  
  // Rendering
  maxRenderDistance: 800,
  cullMargin: 100,
  
  // Physics
  physicsStepSize: 16.67,      // ms (60 FPS)
  maxPhysicsSteps: 3,
} as const;

// ============ Utility Functions ============

/**
 * Calculate scaled enemy stats for a given floor
 */
export function getScaledEnemyStats(
  baseStats: typeof ENEMY_STATS[EnemyType],
  floorLevel: number
): typeof ENEMY_STATS[EnemyType] {
  const floors = Math.min(floorLevel - 1, ENEMY_SCALING.maxScalingFloors);
  return {
    ...baseStats,
    health: Math.floor(baseStats.health * (1 + floors * ENEMY_SCALING.healthMultiplier)),
    damage: Math.floor(baseStats.damage * (1 + floors * ENEMY_SCALING.damageMultiplier)),
    speed: Math.floor(baseStats.speed * (1 + floors * ENEMY_SCALING.speedMultiplier)),
    xpValue: Math.floor(baseStats.xpValue * (1 + floors * ENEMY_SCALING.xpMultiplier)),
  };
}

/**
 * Calculate XP needed for a level
 */
export function getXpForLevel(level: number): number {
  return Math.floor(PLAYER_BALANCE.baseXpToLevel * Math.pow(PLAYER_BALANCE.xpGrowthRate, level - 1));
}

/**
 * Calculate gold drop for a floor
 */
export function getGoldDrop(floorLevel: number, isBoss: boolean = false): number {
  const multiplier = 1 + (floorLevel - 1) * GOLD_DROPS.floorMultiplier;
  const min = (isBoss ? GOLD_DROPS.bossMin : GOLD_DROPS.enemyMin) * multiplier;
  const max = (isBoss ? GOLD_DROPS.bossMax : GOLD_DROPS.enemyMax) * multiplier;
  return Math.floor(Math.random() * (max - min) + min);
}

/**
 * Get weighted random item rarity
 */
export function getRandomRarity(): ItemRarity {
  const roll = Math.random();
  let cumulative = 0;
  
  for (const [rarity, rate] of Object.entries(DROP_RATES)) {
    cumulative += rate;
    if (roll <= cumulative) {
      return rarity as ItemRarity;
    }
  }
  
  return ItemRarity.COMMON;
}

// ============ Default Export ============

export default {
  PLAYER_BALANCE,
  COMBAT_BALANCE,
  PROJECTILE_BALANCE,
  ENEMY_STATS,
  ENEMY_SCALING,
  BOSS_PHASES,
  BOSS_ATTACK_PATTERNS,
  ENEMY_AI_BALANCE,
  DUNGEON_BALANCE,
  DIFFICULTY_SCALING,
  ITEM_DEFINITIONS,
  DROP_RATES,
  GOLD_DROPS,
  AI_TRAINING_BALANCE,
  AI_SENSOR_BALANCE,
  SCORING_BALANCE,
  HIGH_SCORE_CONFIG,
  VISUAL_BALANCE,
  AUDIO_BALANCE,
  PERFORMANCE_BALANCE,
  getScaledEnemyStats,
  getXpForLevel,
  getGoldDrop,
  getRandomRarity,
};
