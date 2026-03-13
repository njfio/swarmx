/**
 * @jest-environment jsdom
 */

// Test utilities and non-Phaser dependent parts of the animation system

import { AnimationKeys, AnimationPriority, EntityTypes } from '../src/game/graphics/AnimationKeys';
import { AnimationConfig, getAnimationsForEntity, getAnimationConfig, shouldInterrupt } from '../src/game/graphics/AnimationConfig';

describe('Animation System Tests', () => {
  describe('AnimationKeys Constants', () => {
    test('exports all required player animation keys', () => {
      expect(AnimationKeys.PLAYER_IDLE).toBe('player_idle');
      expect(AnimationKeys.PLAYER_RUN).toBe('player_run');
      expect(AnimationKeys.PLAYER_JUMP).toBe('player_jump');
      expect(AnimationKeys.PLAYER_ATTACK).toBe('player_attack');
      expect(AnimationKeys.PLAYER_DEATH).toBe('player_death');
      expect(AnimationKeys.PLAYER_DOUBLE_JUMP_EFFECT).toBe('player_double_jump_effect');
    });

    test('exports all required enemy animation keys', () => {
      expect(AnimationKeys.MELEE_IDLE).toBe('melee_idle');
      expect(AnimationKeys.MELEE_ATTACK).toBe('melee_attack');
      expect(AnimationKeys.RANGED_SHOOT).toBe('ranged_shoot');
      expect(AnimationKeys.FLYING_FLY).toBe('flying_fly');
      expect(AnimationKeys.BOSS_SPECIAL).toBe('boss_special');
    });

    test('all animation keys follow naming convention', () => {
      Object.values(AnimationKeys).forEach(key => {
        expect(key).toMatch(/^[a-z]+(_[a-z0-9]+)*$/);
      });
    });

    test('has no duplicate animation key values', () => {
      const keys = Object.values(AnimationKeys);
      const uniqueKeys = new Set(keys);
      expect(uniqueKeys.size).toBe(keys.length);
    });
  });

  describe('AnimationPriority System', () => {
    test('has correct priority values', () => {
      expect(AnimationPriority.DEATH).toBe(100);
      expect(AnimationPriority.ATTACK).toBe(80);
      expect(AnimationPriority.SPECIAL).toBe(70);
      expect(AnimationPriority.HURT).toBe(60);
      expect(AnimationPriority.JUMP).toBe(50);
      expect(AnimationPriority.MOVE).toBe(40);
      expect(AnimationPriority.IDLE).toBe(10);
    });

    test('priorities are in correct order', () => {
      expect(AnimationPriority.DEATH).toBeGreaterThan(AnimationPriority.ATTACK);
      expect(AnimationPriority.ATTACK).toBeGreaterThan(AnimationPriority.MOVE);
      expect(AnimationPriority.MOVE).toBeGreaterThan(AnimationPriority.IDLE);
    });
  });

  describe('EntityTypes', () => {
    test('has all required entity types', () => {
      expect(EntityTypes.PLAYER).toBe('player');
      expect(EntityTypes.MELEE).toBe('melee');
      expect(EntityTypes.RANGED).toBe('ranged');
      expect(EntityTypes.FLYING).toBe('flying');
      expect(EntityTypes.BOSS).toBe('boss');
    });

    test('has exactly 5 entity types', () => {
      expect(Object.keys(EntityTypes)).toHaveLength(5);
    });
  });

  describe('AnimationConfig', () => {
    test('contains all player animations', () => {
      const playerKeys = [
        AnimationKeys.PLAYER_IDLE,
        AnimationKeys.PLAYER_RUN,
        AnimationKeys.PLAYER_JUMP,
        AnimationKeys.PLAYER_ATTACK,
        AnimationKeys.PLAYER_DEATH
      ];

      playerKeys.forEach(key => {
        expect(AnimationConfig[key]).toBeDefined();
        expect(AnimationConfig[key].entityType).toBe(EntityTypes.PLAYER);
      });
    });

    test('each animation has required properties', () => {
      Object.values(AnimationConfig).forEach(config => {
        expect(config).toHaveProperty('key');
        expect(config).toHaveProperty('entityType');
        expect(config).toHaveProperty('action');
        expect(config).toHaveProperty('frames');
        expect(config).toHaveProperty('frameRate');
        expect(config).toHaveProperty('repeat');
        expect(config).toHaveProperty('priority');
      });
    });

    test('frames property has start and end values', () => {
      Object.values(AnimationConfig).forEach(config => {
        expect(config.frames).toHaveProperty('start');
        expect(config.frames).toHaveProperty('end');
        expect(config.frames.end).toBeGreaterThanOrEqual(config.frames.start);
      });
    });

    test('frameRate is positive number', () => {
      Object.values(AnimationConfig).forEach(config => {
        expect(config.frameRate).toBeGreaterThan(0);
      });
    });
  });

  describe('getAnimationsForEntity()', () => {
    test('returns all player animations', () => {
      const playerAnims = getAnimationsForEntity(EntityTypes.PLAYER);
      expect(playerAnims.length).toBe(6); // 6 player animations
      playerAnims.forEach(config => {
        expect(config.entityType).toBe(EntityTypes.PLAYER);
      });
    });

    test('returns all melee enemy animations', () => {
      const meleeAnims = getAnimationsForEntity(EntityTypes.MELEE);
      expect(meleeAnims.length).toBe(4);
    });

    test('returns empty array for unknown entity type', () => {
      const unknownAnims = getAnimationsForEntity('unknown');
      expect(unknownAnims).toEqual([]);
    });
  });

  describe('getAnimationConfig()', () => {
    test('returns config for valid animation key', () => {
      const config = getAnimationConfig(AnimationKeys.PLAYER_IDLE);
      expect(config).toBeDefined();
      expect(config.key).toBe(AnimationKeys.PLAYER_IDLE);
    });

    test('returns null for invalid animation key', () => {
      const config = getAnimationConfig('invalid_key');
      expect(config).toBeNull();
    });
  });

  describe('shouldInterrupt()', () => {
    test('returns true when new animation has higher priority', () => {
      const result = shouldInterrupt(AnimationKeys.PLAYER_IDLE, AnimationKeys.PLAYER_ATTACK);
      expect(result).toBe(true);
    });

    test('returns false when new animation has lower priority', () => {
      const result = shouldInterrupt(AnimationKeys.PLAYER_DEATH, AnimationKeys.PLAYER_IDLE);
      expect(result).toBe(false);
    });

    test('returns true when current animation does not exist', () => {
      const result = shouldInterrupt('nonexistent', AnimationKeys.PLAYER_IDLE);
      expect(result).toBe(true);
    });

    test('death always interrupts attack', () => {
      const result = shouldInterrupt(AnimationKeys.PLAYER_ATTACK, AnimationKeys.PLAYER_DEATH);
      expect(result).toBe(true);
    });

    test('attack interrupts movement', () => {
      const result = shouldInterrupt(AnimationKeys.PLAYER_RUN, AnimationKeys.PLAYER_ATTACK);
      expect(result).toBe(true);
    });
  });

  describe('Animation timing validation', () => {
    test('idle animations have slower frame rates', () => {
      const idleAnims = Object.values(AnimationConfig).filter(c => c.action === 'idle');
      idleAnims.forEach(config => {
        expect(config.frameRate).toBeLessThanOrEqual(10);
      });
    });

    test('attack animations have faster frame rates', () => {
      const attackAnims = Object.values(AnimationConfig).filter(
        c => c.action === 'attack' || c.action === 'shoot'
      );
      attackAnims.forEach(config => {
        expect(config.frameRate).toBeGreaterThanOrEqual(10);
      });
    });

    test('death animations play once', () => {
      const deathAnims = Object.values(AnimationConfig).filter(c => c.action === 'death');
      deathAnims.forEach(config => {
        expect(config.repeat).toBe(0);
      });
    });

    test('idle animations loop infinitely', () => {
      const idleAnims = Object.values(AnimationConfig).filter(c => c.action === 'idle');
      idleAnims.forEach(config => {
        expect(config.repeat).toBe(-1);
      });
    });
  });
});
