/**
 * Configuration Files Tests
 * 
 * Tests for the new constants.ts and balance.ts configuration files.
 * These tests ensure all configuration values are valid and consistent.
 */

import { describe, it, expect } from 'vitest';
import {
  TileType,
  RoomType,
  EnemyType,
  EnemyState,
  ItemCategory,
  ItemType,
  ItemRarity,
  PlayerState,
  AttackType,
  AIAction,
  AI_STATE_SIZE,
  AI_ACTION_SIZE,
  COLLISION_CATEGORIES,
  RENDER_DEPTH,
  SCENES,
  EVENTS,
  SAVE_SLOTS,
  SAVE_VERSION,
  LIMITS,
  TILEMAP,
  WALKABLE_TILES,
  BLOCKING_TILES,
  HAZARDOUS_TILES,
  ENEMY_TIERS,
} from '../src/config/constants';

import {
  PLAYER_BALANCE,
  COMBAT_BALANCE,
  PROJECTILE_BALANCE,
  ENEMY_STATS,
  ENEMY_SCALING,
  BOSS_PHASES,
  ENEMY_AI_BALANCE,
  DUNGEON_BALANCE,
  DIFFICULTY_SCALING,
  ITEM_DEFINITIONS,
  DROP_RATES,
  GOLD_DROPS,
  AI_TRAINING_BALANCE,
  AI_SENSOR_BALANCE,
  SCORING_BALANCE,
  VISUAL_BALANCE,
  AUDIO_BALANCE,
  PERFORMANCE_BALANCE,
  getScaledEnemyStats,
  getXpForLevel,
  getGoldDrop,
  getRandomRarity,
} from '../src/config/balance';

describe('Constants Configuration', () => {
  describe('TileType', () => {
    it('should have all required tile types', () => {
      expect(TileType.VOID).toBeDefined();
      expect(TileType.FLOOR).toBeDefined();
      expect(TileType.WALL).toBeDefined();
      expect(TileType.DOOR).toBeDefined();
      expect(TileType.STAIRS_DOWN).toBeDefined();
      expect(TileType.STAIRS_UP).toBeDefined();
      expect(TileType.CORRIDOR).toBeDefined();
      expect(TileType.CHEST).toBeDefined();
      expect(TileType.TRAP).toBeDefined();
    });

    it('should have unique tile type values', () => {
      const values = Object.values(TileType).filter(v => typeof v === 'number');
      const uniqueValues = new Set(values);
      expect(uniqueValues.size).toBe(values.length);
    });

    it('should properly categorize walkable tiles', () => {
      expect(WALKABLE_TILES.has(TileType.FLOOR)).toBe(true);
      expect(WALKABLE_TILES.has(TileType.CORRIDOR)).toBe(true);
      expect(WALKABLE_TILES.has(TileType.DOOR)).toBe(true);
      expect(WALKABLE_TILES.has(TileType.STAIRS_DOWN)).toBe(true);
      expect(WALKABLE_TILES.has(TileType.WALL)).toBe(false);
    });

    it('should properly categorize blocking tiles', () => {
      expect(BLOCKING_TILES.has(TileType.VOID)).toBe(true);
      expect(BLOCKING_TILES.has(TileType.WALL)).toBe(true);
      expect(BLOCKING_TILES.has(TileType.FLOOR)).toBe(false);
    });

    it('should properly categorize hazardous tiles', () => {
      expect(HAZARDOUS_TILES.has(TileType.TRAP)).toBe(true);
      expect(HAZARDOUS_TILES.has(TileType.LAVA)).toBe(true);
      expect(HAZARDOUS_TILES.has(TileType.SPIKE)).toBe(true);
      expect(HAZARDOUS_TILES.has(TileType.FLOOR)).toBe(false);
    });
  });

  describe('RoomType', () => {
    it('should have all required room types', () => {
      expect(RoomType.NORMAL).toBeDefined();
      expect(RoomType.START).toBeDefined();
      expect(RoomType.EXIT).toBeDefined();
      expect(RoomType.TREASURE).toBeDefined();
      expect(RoomType.BOSS).toBeDefined();
    });

    it('should have string values', () => {
      Object.values(RoomType).forEach(value => {
        expect(typeof value).toBe('string');
      });
    });
  });

  describe('EnemyType', () => {
    it('should have all required enemy types', () => {
      expect(EnemyType.GRUNT).toBeDefined();
      expect(EnemyType.RANGED).toBeDefined();
      expect(EnemyType.FLYING).toBeDefined();
      expect(EnemyType.TANK).toBeDefined();
      expect(EnemyType.ASSASSIN).toBeDefined();
      expect(EnemyType.BOSS).toBeDefined();
      expect(EnemyType.MINI_BOSS).toBeDefined();
    });

    it('should have tier definitions for floor progression', () => {
      expect(ENEMY_TIERS[1]).toBeDefined();
      expect(ENEMY_TIERS[1]).toContain(EnemyType.GRUNT);
      
      // Higher floors should have more enemy types
      expect(ENEMY_TIERS[5].length).toBeGreaterThan(ENEMY_TIERS[1].length);
    });
  });

  describe('EnemyState', () => {
    it('should have all required AI states', () => {
      expect(EnemyState.IDLE).toBeDefined();
      expect(EnemyState.PATROL).toBeDefined();
      expect(EnemyState.ALERT).toBeDefined();
      expect(EnemyState.CHASE).toBeDefined();
      expect(EnemyState.ATTACK).toBeDefined();
      expect(EnemyState.FLEE).toBeDefined();
      expect(EnemyState.DEAD).toBeDefined();
    });
  });

  describe('ItemType and ItemCategory', () => {
    it('should have weapon items', () => {
      expect(ItemType.KATANA).toBeDefined();
      expect(ItemType.SHURIKEN).toBeDefined();
      expect(ItemType.KUNAI).toBeDefined();
    });

    it('should have armor items', () => {
      expect(ItemType.LIGHT_ARMOR).toBeDefined();
      expect(ItemType.HEAVY_ARMOR).toBeDefined();
    });

    it('should have consumable items', () => {
      expect(ItemType.HEALTH_POTION).toBeDefined();
      expect(ItemType.STAMINA_POTION).toBeDefined();
      expect(ItemType.POWER_PILL).toBeDefined();
    });

    it('should have key items', () => {
      expect(ItemType.BRONZE_KEY).toBeDefined();
      expect(ItemType.SILVER_KEY).toBeDefined();
      expect(ItemType.GOLD_KEY).toBeDefined();
    });

    it('should have rarity levels', () => {
      expect(ItemRarity.COMMON).toBeDefined();
      expect(ItemRarity.UNCOMMON).toBeDefined();
      expect(ItemRarity.RARE).toBeDefined();
      expect(ItemRarity.EPIC).toBeDefined();
      expect(ItemRarity.LEGENDARY).toBeDefined();
    });
  });

  describe('PlayerState', () => {
    it('should have all required player states', () => {
      expect(PlayerState.IDLE).toBeDefined();
      expect(PlayerState.RUNNING).toBeDefined();
      expect(PlayerState.JUMPING).toBeDefined();
      expect(PlayerState.ATTACKING).toBeDefined();
      expect(PlayerState.DODGING).toBeDefined();
      expect(PlayerState.HURT).toBeDefined();
      expect(PlayerState.DEAD).toBeDefined();
    });
  });

  describe('AttackType', () => {
    it('should have all required attack types', () => {
      expect(AttackType.LIGHT).toBeDefined();
      expect(AttackType.HEAVY).toBeDefined();
      expect(AttackType.SPECIAL).toBeDefined();
      expect(AttackType.AERIAL).toBeDefined();
      expect(AttackType.SHURIKEN).toBeDefined();
    });
  });

  describe('AI System Constants', () => {
    it('should have all required AI actions', () => {
      expect(AIAction.IDLE).toBeDefined();
      expect(AIAction.MOVE_LEFT).toBeDefined();
      expect(AIAction.MOVE_RIGHT).toBeDefined();
      expect(AIAction.JUMP).toBeDefined();
      expect(AIAction.ATTACK_LIGHT).toBeDefined();
      expect(AIAction.DODGE).toBeDefined();
    });

    it('should have correct action count', () => {
      expect(AI_ACTION_SIZE).toBeGreaterThan(10);
    });

    it('should have state size defined', () => {
      expect(AI_STATE_SIZE).toBeGreaterThan(15);
    });
  });

  describe('Collision Categories', () => {
    it('should have all required collision categories', () => {
      expect(COLLISION_CATEGORIES.PLAYER).toBeDefined();
      expect(COLLISION_CATEGORIES.ENEMY).toBeDefined();
      expect(COLLISION_CATEGORIES.PROJECTILE_PLAYER).toBeDefined();
      expect(COLLISION_CATEGORIES.WALL).toBeDefined();
      expect(COLLISION_CATEGORIES.ITEM).toBeDefined();
    });

    it('should have unique bitmask values', () => {
      const values = Object.values(COLLISION_CATEGORIES);
      const uniqueValues = new Set(values);
      expect(uniqueValues.size).toBe(values.length);
    });
  });

  describe('Render Depth', () => {
    it('should have correct layer ordering', () => {
      expect(RENDER_DEPTH.BACKGROUND).toBeLessThan(RENDER_DEPTH.FLOOR);
      expect(RENDER_DEPTH.FLOOR).toBeLessThan(RENDER_DEPTH.WALLS);
      expect(RENDER_DEPTH.WALLS).toBeLessThan(RENDER_DEPTH.ITEMS);
      expect(RENDER_DEPTH.ITEMS).toBeLessThan(RENDER_DEPTH.ENEMIES);
      expect(RENDER_DEPTH.ENEMIES).toBeLessThan(RENDER_DEPTH.PLAYER);
      expect(RENDER_DEPTH.PLAYER).toBeLessThan(RENDER_DEPTH.UI);
    });
  });

  describe('Scene Names', () => {
    it('should have all required scenes', () => {
      expect(SCENES.BOOT).toBeDefined();
      expect(SCENES.PRELOAD).toBeDefined();
      expect(SCENES.MENU).toBeDefined();
      expect(SCENES.GAME).toBeDefined();
      expect(SCENES.GAME_OVER).toBeDefined();
      expect(SCENES.AI_DASHBOARD).toBeDefined();
    });
  });

  describe('Event Names', () => {
    it('should have player events', () => {
      expect(EVENTS.PLAYER_SPAWN).toBeDefined();
      expect(EVENTS.PLAYER_DEATH).toBeDefined();
      expect(EVENTS.PLAYER_HURT).toBeDefined();
      expect(EVENTS.PLAYER_ATTACK).toBeDefined();
    });

    it('should have enemy events', () => {
      expect(EVENTS.ENEMY_SPAWN).toBeDefined();
      expect(EVENTS.ENEMY_DEATH).toBeDefined();
      expect(EVENTS.BOSS_SPAWN).toBeDefined();
    });

    it('should have AI events', () => {
      expect(EVENTS.AI_TOGGLE).toBeDefined();
      expect(EVENTS.AI_ACTION).toBeDefined();
      expect(EVENTS.AI_REWARD).toBeDefined();
    });
  });

  describe('Save System', () => {
    it('should have save slots', () => {
      expect(SAVE_SLOTS.SLOT_1).toBeDefined();
      expect(SAVE_SLOTS.SLOT_2).toBeDefined();
      expect(SAVE_SLOTS.SLOT_3).toBeDefined();
      expect(SAVE_SLOTS.AUTO_SAVE).toBeDefined();
      expect(SAVE_SLOTS.AI_SAVE).toBeDefined();
    });

    it('should have save version', () => {
      expect(SAVE_VERSION).toBeDefined();
      expect(typeof SAVE_VERSION).toBe('string');
      expect(SAVE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    });
  });

  describe('Limits', () => {
    it('should have reasonable max values', () => {
      expect(LIMITS.MAX_FLOOR_LEVEL).toBeGreaterThan(0);
      expect(LIMITS.MAX_PLAYER_LEVEL).toBeGreaterThan(0);
      expect(LIMITS.MAX_INVENTORY_SLOTS).toBeGreaterThan(0);
      expect(LIMITS.MAX_ENEMIES_PER_ROOM).toBeGreaterThan(0);
    });
  });

  describe('Tilemap', () => {
    it('should have correct tile dimensions', () => {
      expect(TILEMAP.TILE_WIDTH).toBe(32);
      expect(TILEMAP.TILE_HEIGHT).toBe(32);
    });

    it('should have reasonable dungeon size bounds', () => {
      expect(TILEMAP.MIN_DUNGEON_WIDTH).toBeLessThan(TILEMAP.MAX_DUNGEON_WIDTH);
      expect(TILEMAP.MIN_DUNGEON_HEIGHT).toBeLessThan(TILEMAP.MAX_DUNGEON_HEIGHT);
    });
  });
});

describe('Balance Configuration', () => {
  describe('Player Balance', () => {
    it('should have positive health values', () => {
      expect(PLAYER_BALANCE.baseHealth).toBeGreaterThan(0);
      expect(PLAYER_BALANCE.healthPerLevel).toBeGreaterThan(0);
    });

    it('should have valid movement values', () => {
      expect(PLAYER_BALANCE.moveSpeed).toBeGreaterThan(0);
      expect(PLAYER_BALANCE.jumpForce).toBeLessThan(0); // Negative = up
      expect(PLAYER_BALANCE.wallJumpForceY).toBeLessThan(0);
    });

    it('should have valid stamina values', () => {
      expect(PLAYER_BALANCE.baseStamina).toBeGreaterThan(0);
      expect(PLAYER_BALANCE.staminaRegenRate).toBeGreaterThan(0);
    });

    it('should have valid dash values', () => {
      expect(PLAYER_BALANCE.dashSpeed).toBeGreaterThan(PLAYER_BALANCE.moveSpeed);
      expect(PLAYER_BALANCE.dashDuration).toBeGreaterThan(0);
      expect(PLAYER_BALANCE.dashCooldown).toBeGreaterThan(PLAYER_BALANCE.dashDuration);
    });

    it('should have valid experience curve', () => {
      expect(PLAYER_BALANCE.baseXpToLevel).toBeGreaterThan(0);
      expect(PLAYER_BALANCE.xpGrowthRate).toBeGreaterThan(1);
      expect(PLAYER_BALANCE.maxLevel).toBeGreaterThan(0);
    });
  });

  describe('Combat Balance', () => {
    it('should have valid attack damage values', () => {
      expect(COMBAT_BALANCE.baseMeleeDamage).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.heavyAttackDamage).toBeGreaterThan(COMBAT_BALANCE.lightAttackDamage);
      expect(COMBAT_BALANCE.specialAttackDamage).toBeGreaterThan(COMBAT_BALANCE.heavyAttackDamage);
    });

    it('should have valid attack ranges', () => {
      expect(COMBAT_BALANCE.lightAttackRange).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.heavyAttackRange).toBeGreaterThanOrEqual(COMBAT_BALANCE.lightAttackRange);
    });

    it('should have valid combo system values', () => {
      expect(COMBAT_BALANCE.comboWindow).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.maxComboLength).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.comboDamageMultiplier).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.maxComboMultiplier).toBeGreaterThan(1);
    });

    it('should have valid stamina costs', () => {
      expect(COMBAT_BALANCE.lightAttackStamina).toBeGreaterThan(0);
      expect(COMBAT_BALANCE.heavyAttackStamina).toBeGreaterThan(COMBAT_BALANCE.lightAttackStamina);
      expect(COMBAT_BALANCE.specialAttackStamina).toBeGreaterThan(COMBAT_BALANCE.heavyAttackStamina);
    });
  });

  describe('Projectile Balance', () => {
    it('should have valid shuriken values', () => {
      expect(PROJECTILE_BALANCE.shurikenDamage).toBeGreaterThan(0);
      expect(PROJECTILE_BALANCE.shurikenSpeed).toBeGreaterThan(0);
      expect(PROJECTILE_BALANCE.shurikenRange).toBeGreaterThan(0);
      expect(PROJECTILE_BALANCE.maxShurikens).toBeGreaterThan(0);
    });

    it('should have valid fireball values', () => {
      expect(PROJECTILE_BALANCE.fireballDamage).toBeGreaterThan(PROJECTILE_BALANCE.shurikenDamage);
      expect(PROJECTILE_BALANCE.fireballCooldown).toBeGreaterThan(PROJECTILE_BALANCE.shurikenCooldown);
    });
  });

  describe('Enemy Stats', () => {
    it('should have stats for all enemy types', () => {
      Object.values(EnemyType).forEach(type => {
        expect(ENEMY_STATS[type]).toBeDefined();
      });
    });

    it('should have valid grunt stats', () => {
      const grunt = ENEMY_STATS[EnemyType.GRUNT];
      expect(grunt.health).toBeGreaterThan(0);
      expect(grunt.damage).toBeGreaterThan(0);
      expect(grunt.speed).toBeGreaterThan(0);
      expect(grunt.xpValue).toBeGreaterThan(0);
    });

    it('should have boss stronger than regular enemies', () => {
      const boss = ENEMY_STATS[EnemyType.BOSS];
      const grunt = ENEMY_STATS[EnemyType.GRUNT];
      
      expect(boss.health).toBeGreaterThan(grunt.health * 5);
      expect(boss.damage).toBeGreaterThan(grunt.damage);
      expect(boss.scoreValue).toBeGreaterThan(grunt.scoreValue);
    });

    it('should have tank slower but tankier than grunt', () => {
      const tank = ENEMY_STATS[EnemyType.TANK];
      const grunt = ENEMY_STATS[EnemyType.GRUNT];
      
      expect(tank.health).toBeGreaterThan(grunt.health);
      expect(tank.speed).toBeLessThan(grunt.speed);
      expect(tank.knockbackResistance).toBeGreaterThan(grunt.knockbackResistance);
    });
  });

  describe('Enemy Scaling', () => {
    it('should have valid scaling multipliers', () => {
      expect(ENEMY_SCALING.healthMultiplier).toBeGreaterThan(0);
      expect(ENEMY_SCALING.damageMultiplier).toBeGreaterThan(0);
      expect(ENEMY_SCALING.speedMultiplier).toBeGreaterThan(0);
      expect(ENEMY_SCALING.xpMultiplier).toBeGreaterThan(0);
    });

    it('should have reasonable scaling limits', () => {
      expect(ENEMY_SCALING.maxScalingFloors).toBeGreaterThan(0);
      expect(ENEMY_SCALING.maxScalingFloors).toBeLessThanOrEqual(99);
    });
  });

  describe('Boss Phases', () => {
    it('should have valid phase thresholds', () => {
      expect(BOSS_PHASES[0]).toBe(1.0);
      expect(BOSS_PHASES[BOSS_PHASES.length - 1]).toBeLessThan(0.5);
      
      // Thresholds should be in descending order
      for (let i = 1; i < BOSS_PHASES.length; i++) {
        expect(BOSS_PHASES[i]).toBeLessThan(BOSS_PHASES[i - 1]);
      }
    });
  });

  describe('Enemy AI Balance', () => {
    it('should have valid timing values', () => {
      expect(ENEMY_AI_BALANCE.alertDuration).toBeGreaterThan(0);
      expect(ENEMY_AI_BALANCE.patrolWaitTime).toBeGreaterThan(0);
      expect(ENEMY_AI_BALANCE.pathfindingUpdateInterval).toBeGreaterThan(0);
    });

    it('should have valid detection values', () => {
      expect(ENEMY_AI_BALANCE.visionAngle).toBeGreaterThan(0);
      expect(ENEMY_AI_BALANCE.visionAngle).toBeLessThanOrEqual(360);
      expect(ENEMY_AI_BALANCE.visionRange).toBeGreaterThan(0);
    });

    it('should have valid retreat threshold', () => {
      expect(ENEMY_AI_BALANCE.retreatHealthThreshold).toBeGreaterThan(0);
      expect(ENEMY_AI_BALANCE.retreatHealthThreshold).toBeLessThan(1);
    });
  });

  describe('Dungeon Balance', () => {
    it('should have valid room generation values', () => {
      expect(DUNGEON_BALANCE.minRooms).toBeGreaterThan(0);
      expect(DUNGEON_BALANCE.maxRooms).toBeGreaterThan(DUNGEON_BALANCE.minRooms);
      expect(DUNGEON_BALANCE.minRoomWidth).toBeGreaterThan(0);
      expect(DUNGEON_BALANCE.maxRoomWidth).toBeGreaterThan(DUNGEON_BALANCE.minRoomWidth);
    });

    it('should have valid spawn chances', () => {
      expect(DUNGEON_BALANCE.enemySpawnChance).toBeGreaterThanOrEqual(0);
      expect(DUNGEON_BALANCE.enemySpawnChance).toBeLessThanOrEqual(1);
      expect(DUNGEON_BALANCE.itemSpawnChance).toBeGreaterThanOrEqual(0);
      expect(DUNGEON_BALANCE.itemSpawnChance).toBeLessThanOrEqual(1);
    });

    it('should have valid boss floor interval', () => {
      expect(DUNGEON_BALANCE.bossFloorInterval).toBeGreaterThan(0);
      expect(DUNGEON_BALANCE.miniBossFloorInterval).toBeGreaterThan(0);
      expect(DUNGEON_BALANCE.miniBossFloorInterval).toBeLessThan(DUNGEON_BALANCE.bossFloorInterval);
    });
  });

  describe('Difficulty Scaling', () => {
    it('should have valid scaling multipliers', () => {
      expect(DIFFICULTY_SCALING.enemyCountMultiplier).toBeGreaterThan(0);
      expect(DIFFICULTY_SCALING.enemyHealthMultiplier).toBeGreaterThan(0);
      expect(DIFFICULTY_SCALING.maxFloorLevel).toBeGreaterThan(0);
    });
  });

  describe('Item Definitions', () => {
    it('should have weapon definitions', () => {
      expect(ITEM_DEFINITIONS.rustyKatana).toBeDefined();
      expect(ITEM_DEFINITIONS.steelKatana).toBeDefined();
      expect(ITEM_DEFINITIONS.demonSlayer).toBeDefined();
    });

    it('should have armor definitions', () => {
      expect(ITEM_DEFINITIONS.clothGarb).toBeDefined();
      expect(ITEM_DEFINITIONS.leatherArmor).toBeDefined();
      expect(ITEM_DEFINITIONS.chainMail).toBeDefined();
    });

    it('should have consumable definitions', () => {
      expect(ITEM_DEFINITIONS.healthPotion).toBeDefined();
      expect(ITEM_DEFINITIONS.staminaElixir).toBeDefined();
      expect(ITEM_DEFINITIONS.powerPill).toBeDefined();
    });

    it('should have valid rarity progression', () => {
      // Higher rarity items should have better stats
      expect(ITEM_DEFINITIONS.steelKatana.damage).toBeGreaterThan(
        ITEM_DEFINITIONS.rustyKatana.damage
      );
      expect(ITEM_DEFINITIONS.demonSlayer.damage).toBeGreaterThan(
        ITEM_DEFINITIONS.steelKatana.damage
      );
    });
  });

  describe('Drop Rates', () => {
    it('should have valid drop rate values', () => {
      Object.values(DROP_RATES).forEach(rate => {
        expect(rate).toBeGreaterThan(0);
        expect(rate).toBeLessThanOrEqual(1);
      });
    });

    it('should sum to approximately 1', () => {
      const sum = Object.values(DROP_RATES).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 2);
    });
  });

  describe('Gold Drops', () => {
    it('should have valid min/max ranges', () => {
      expect(GOLD_DROPS.enemyMin).toBeGreaterThan(0);
      expect(GOLD_DROPS.enemyMax).toBeGreaterThan(GOLD_DROPS.enemyMin);
      expect(GOLD_DROPS.bossMin).toBeGreaterThan(GOLD_DROPS.enemyMin);
      expect(GOLD_DROPS.bossMax).toBeGreaterThan(GOLD_DROPS.bossMin);
    });
  });

  describe('AI Training Balance', () => {
    it('should have valid reward values', () => {
      expect(AI_TRAINING_BALANCE.rewardEnemyKill).toBeGreaterThan(0);
      expect(AI_TRAINING_BALANCE.rewardDamageTaken).toBeLessThan(0);
      expect(AI_TRAINING_BALANCE.rewardRoomClear).toBeGreaterThan(0);
      expect(AI_TRAINING_BALANCE.rewardDeath).toBeLessThan(AI_TRAINING_BALANCE.rewardDamageTaken);
    });

    it('should have valid normalization values', () => {
      expect(AI_TRAINING_BALANCE.positionNormalization).toBeGreaterThan(0);
      expect(AI_TRAINING_BALANCE.healthNormalization).toBeGreaterThan(0);
      expect(AI_TRAINING_BALANCE.distanceNormalization).toBeGreaterThan(0);
    });
  });

  describe('AI Sensor Balance', () => {
    it('should have valid sensor configuration', () => {
      expect(AI_SENSOR_BALANCE.sensorRays).toBeGreaterThan(0);
      expect(AI_SENSOR_BALANCE.sensorRange).toBeGreaterThan(0);
      expect(AI_SENSOR_BALANCE.enemyDetectionRadius).toBeGreaterThan(0);
    });
  });

  describe('Scoring Balance', () => {
    it('should have valid score values', () => {
      expect(SCORING_BALANCE.enemyKill).toBeGreaterThan(0);
      expect(SCORING_BALANCE.bossKill).toBeGreaterThan(SCORING_BALANCE.enemyKill);
      expect(SCORING_BALANCE.floorClear).toBeGreaterThan(0);
      expect(SCORING_BALANCE.comboHit).toBeGreaterThan(0);
    });

    it('should have valid multiplier', () => {
      expect(SCORING_BALANCE.noHitMultiplier).toBeGreaterThan(1);
      expect(SCORING_BALANCE.difficultyMultiplier).toBeGreaterThan(0);
    });
  });

  describe('Visual Balance', () => {
    it('should have valid screen shake values', () => {
      expect(VISUAL_BALANCE.screenShakeLight).toBeGreaterThan(0);
      expect(VISUAL_BALANCE.screenShakeMedium).toBeGreaterThan(VISUAL_BALANCE.screenShakeLight);
      expect(VISUAL_BALANCE.screenShakeHeavy).toBeGreaterThan(VISUAL_BALANCE.screenShakeMedium);
    });

    it('should have valid particle counts', () => {
      expect(VISUAL_BALANCE.particlesOnHit).toBeGreaterThan(0);
      expect(VISUAL_BALANCE.particlesOnDeath).toBeGreaterThan(VISUAL_BALANCE.particlesOnHit);
    });
  });

  describe('Audio Balance', () => {
    it('should have valid volume levels', () => {
      expect(AUDIO_BALANCE.masterVolume).toBeGreaterThan(0);
      expect(AUDIO_BALANCE.masterVolume).toBeLessThanOrEqual(1);
      expect(AUDIO_BALANCE.musicVolume).toBeGreaterThan(0);
      expect(AUDIO_BALANCE.musicVolume).toBeLessThanOrEqual(1);
      expect(AUDIO_BALANCE.sfxVolume).toBeGreaterThan(0);
      expect(AUDIO_BALANCE.sfxVolume).toBeLessThanOrEqual(1);
    });
  });

  describe('Performance Balance', () => {
    it('should have valid entity limits', () => {
      expect(PERFORMANCE_BALANCE.maxEnemies).toBeGreaterThan(0);
      expect(PERFORMANCE_BALANCE.maxProjectiles).toBeGreaterThan(0);
      expect(PERFORMANCE_BALANCE.maxParticles).toBeGreaterThan(0);
    });

    it('should have valid pool sizes', () => {
      expect(PERFORMANCE_BALANCE.enemyPoolSize).toBeGreaterThanOrEqual(PERFORMANCE_BALANCE.maxEnemies);
      expect(PERFORMANCE_BALANCE.projectilePoolSize).toBeGreaterThanOrEqual(PERFORMANCE_BALANCE.maxProjectiles);
      expect(PERFORMANCE_BALANCE.particlePoolSize).toBeGreaterThanOrEqual(PERFORMANCE_BALANCE.maxParticles);
    });
  });
});

describe('Balance Utility Functions', () => {
  describe('getScaledEnemyStats', () => {
    it('should scale enemy stats based on floor level', () => {
      const baseStats = ENEMY_STATS[EnemyType.GRUNT];
      const floor1Stats = getScaledEnemyStats(baseStats, 1);
      const floor5Stats = getScaledEnemyStats(baseStats, 5);
      
      // Floor 1 should be base stats
      expect(floor1Stats.health).toBe(baseStats.health);
      
      // Floor 5 should be scaled up
      expect(floor5Stats.health).toBeGreaterThan(baseStats.health);
      expect(floor5Stats.damage).toBeGreaterThan(baseStats.damage);
    });

    it('should cap scaling at max floors', () => {
      const baseStats = ENEMY_STATS[EnemyType.GRUNT];
      const floor100Stats = getScaledEnemyStats(baseStats, 100);
      const floorMaxStats = getScaledEnemyStats(baseStats, ENEMY_SCALING.maxScalingFloors + 1);
      
      // Should be the same as max scaling floor
      expect(floor100Stats.health).toBe(floorMaxStats.health);
    });
  });

  describe('getXpForLevel', () => {
    it('should return increasing XP requirements', () => {
      const xp1 = getXpForLevel(1);
      const xp2 = getXpForLevel(2);
      const xp5 = getXpForLevel(5);
      
      expect(xp2).toBeGreaterThan(xp1);
      expect(xp5).toBeGreaterThan(xp2);
    });
  });

  describe('getGoldDrop', () => {
    it('should return gold within expected range', () => {
      const gold = getGoldDrop(1);
      
      expect(gold).toBeGreaterThanOrEqual(GOLD_DROPS.enemyMin);
      expect(gold).toBeLessThanOrEqual(GOLD_DROPS.enemyMax);
    });

    it('should scale with floor level', () => {
      // Run multiple times to account for randomness
      let floor1Total = 0;
      let floor10Total = 0;
      
      for (let i = 0; i < 100; i++) {
        floor1Total += getGoldDrop(1);
        floor10Total += getGoldDrop(10);
      }
      
      // Floor 10 should average more gold
      expect(floor10Total / 100).toBeGreaterThan(floor1Total / 100);
    });

    it('should return more gold for bosses', () => {
      const normalGold = getGoldDrop(5, false);
      const bossGold = getGoldDrop(5, true);
      
      expect(bossGold).toBeGreaterThan(normalGold);
    });
  });

  describe('getRandomRarity', () => {
    it('should return valid rarity values', () => {
      for (let i = 0; i < 100; i++) {
        const rarity = getRandomRarity();
        expect(Object.values(ItemRarity)).toContain(rarity);
      }
    });

    it('should mostly return common items', () => {
      let commonCount = 0;
      const iterations = 1000;
      
      for (let i = 0; i < iterations; i++) {
        if (getRandomRarity() === ItemRarity.COMMON) {
          commonCount++;
        }
      }
      
      // Common should be the most frequent (50% drop rate)
      expect(commonCount / iterations).toBeGreaterThan(0.3);
      expect(commonCount / iterations).toBeLessThan(0.7);
    });
  });
});

describe('Configuration Consistency', () => {
  it('should have consistent health values across configs', () => {
    // Player base health should match in different configs
    expect(PLAYER_BALANCE.baseHealth).toBe(100);
  });

  it('should have consistent damage values', () => {
    // Combat damage should be reasonable compared to health
    expect(COMBAT_BALANCE.baseMeleeDamage).toBeLessThan(PLAYER_BALANCE.baseHealth);
    expect(ENEMY_STATS[EnemyType.GRUNT].damage).toBeLessThan(PLAYER_BALANCE.baseHealth);
  });

  it('should have consistent speed values', () => {
    // Player should be faster than most enemies
    expect(PLAYER_BALANCE.moveSpeed).toBeGreaterThan(ENEMY_STATS[EnemyType.GRUNT].speed);
    
    // Except assassins, who should be fast
    expect(ENEMY_STATS[EnemyType.ASSASSIN].speed).toBeGreaterThan(PLAYER_BALANCE.moveSpeed * 0.8);
  });

  it('should have consistent range values', () => {
    // Melee range should be less than detection range
    expect(COMBAT_BALANCE.lightAttackRange).toBeLessThan(ENEMY_AI_BALANCE.visionRange);
    
    // Ranged enemies should have longer attack range than melee
    expect(ENEMY_STATS[EnemyType.RANGED].attackRange).toBeGreaterThan(
      ENEMY_STATS[EnemyType.GRUNT].attackRange
    );
  });

  it('should have consistent AI reward structure', () => {
    // Death should be the worst outcome
    expect(AI_TRAINING_BALANCE.rewardDeath).toBeLessThan(AI_TRAINING_BALANCE.rewardDamageTaken);
    
    // Clearing a floor should be better than killing an enemy
    expect(AI_TRAINING_BALANCE.rewardFloorClear).toBeGreaterThan(AI_TRAINING_BALANCE.rewardEnemyKill);
    
    // Clearing a floor should be better than clearing a room
    expect(AI_TRAINING_BALANCE.rewardFloorClear).toBeGreaterThan(AI_TRAINING_BALANCE.rewardRoomClear);
  });
});
