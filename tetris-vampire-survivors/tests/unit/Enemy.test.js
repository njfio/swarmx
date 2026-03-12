/**
 * Tests for Enemy - Individual enemy entity with behavior
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Enemy } from '../../src/js/game/Enemy.js';
import { CONFIG } from '../../src/js/config.js';

describe('Enemy', () => {
  let enemy;

  beforeEach(() => {
    enemy = new Enemy();
  });

  describe('initialization', () => {
    it('should start inactive', () => {
      expect(enemy.active).toBe(false);
    });

    it('should have default values', () => {
      expect(enemy.health).toBe(0);
      expect(enemy.x).toBe(0);
      expect(enemy.y).toBe(0);
    });

    it('should have pool ID', () => {
      expect(enemy._poolId).toBe(-1);
    });
  });

  describe('reset', () => {
    it('should clear all state', () => {
      enemy.active = true;
      enemy.health = 100;
      enemy.x = 50;
      enemy.y = 50;
      
      enemy.reset();
      
      expect(enemy.active).toBe(false);
      expect(enemy.health).toBe(0);
      expect(enemy.x).toBe(0);
      expect(enemy.y).toBe(0);
    });

    it('should clear status effects', () => {
      enemy.frozen = true;
      enemy.poisoned = true;
      enemy.burning = true;
      
      enemy.reset();
      
      expect(enemy.frozen).toBe(false);
      expect(enemy.poisoned).toBe(false);
      expect(enemy.burning).toBe(false);
    });
  });

  describe('init', () => {
    it('should initialize basic enemy correctly', () => {
      enemy.init('basic', 1, 100, 100);
      
      expect(enemy.active).toBe(true);
      expect(enemy.type).toBe('basic');
      expect(enemy.x).toBe(100);
      expect(enemy.y).toBe(100);
      expect(enemy.health).toBe(CONFIG.ENEMY.TYPES.basic.health);
      expect(enemy.speed).toBe(CONFIG.ENEMY.TYPES.basic.speed);
    });

    it('should scale health with wave', () => {
      enemy.init('basic', 1, 0, 0);
      const healthWave1 = enemy.health;
      
      enemy.reset();
      enemy.init('basic', 5, 0, 0);
      const healthWave5 = enemy.health;
      
      expect(healthWave5).toBeGreaterThan(healthWave1);
    });

    it('should scale damage with wave', () => {
      enemy.init('basic', 1, 0, 0);
      const damageWave1 = enemy.damage;
      
      enemy.reset();
      enemy.init('basic', 5, 0, 0);
      const damageWave5 = enemy.damage;
      
      expect(damageWave5).toBeGreaterThan(damageWave1);
    });

    it('should scale XP reward with wave', () => {
      enemy.init('basic', 1, 0, 0);
      const xpWave1 = enemy.getXPReward();
      
      enemy.reset();
      enemy.init('basic', 5, 0, 0);
      const xpWave5 = enemy.getXPReward();
      
      expect(xpWave5).toBeGreaterThan(xpWave1);
    });

    it('should initialize boss with larger size', () => {
      enemy.init('boss', 10, 0, 0);
      
      expect(enemy.isBoss).toBe(true);
      expect(enemy.width).toBe(CONFIG.ENEMY.SIZE * 2);
      expect(enemy.height).toBe(CONFIG.ENEMY.SIZE * 2);
    });

    it('should initialize ranged enemy with shoot ability', () => {
      enemy.init('ranged', 7, 0, 0);
      
      expect(enemy.shootsProjectile).toBe(true);
    });

    it('should warn on unknown type', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      
      enemy.init('unknown', 1, 0, 0);
      
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe('movement', () => {
    beforeEach(() => {
      enemy.init('basic', 1, 100, 100);
    });

    it('should move toward target', () => {
      enemy.update(1000, 200, 100); // Move right
      
      expect(enemy.x).toBeGreaterThan(100);
      expect(enemy.y).toBe(100); // No vertical movement
    });

    it('should move diagonally', () => {
      enemy.update(1000, 200, 200);
      
      expect(enemy.x).toBeGreaterThan(100);
      expect(enemy.y).toBeGreaterThan(100);
    });

    it('should not move when frozen', () => {
      enemy.frozen = true;
      enemy.frozenTimer = 1000;
      
      const initialX = enemy.x;
      enemy.update(100, 200, 100);
      
      expect(enemy.x).toBe(initialX);
    });

    it('should move slower when frozen (reduced speed)', () => {
      // Freeze effect stops movement when frozen
      enemy.applyFreeze(1000);
      
      const initialX = enemy.x;
      enemy.update(500, 200, 100); // Update with delta less than freeze duration
      
      // When frozen, movement should be zero (enemy doesn't move)
      const movement = enemy.x - initialX;
      expect(movement).toBe(0);
    });
  });

  describe('damage', () => {
    beforeEach(() => {
      enemy.init('basic', 1, 0, 0);
    });

    it('should take damage', () => {
      const initialHealth = enemy.health;
      enemy.takeDamage(10);
      
      expect(enemy.health).toBe(initialHealth - 10);
    });

    it('should die when health reaches zero', () => {
      const died = enemy.takeDamage(enemy.health);
      
      expect(died).toBe(true);
      expect(enemy.active).toBe(false);
    });

    it('should return false when not dying', () => {
      const died = enemy.takeDamage(1);
      
      expect(died).toBe(false);
      expect(enemy.active).toBe(true);
    });

    it('should not take damage when inactive', () => {
      enemy.active = false;
      const initialHealth = enemy.health;
      
      enemy.takeDamage(100);
      
      expect(enemy.health).toBe(initialHealth);
    });
  });

  describe('status effects', () => {
    beforeEach(() => {
      enemy.init('basic', 1, 0, 0);
    });

    describe('freeze', () => {
      it('should apply freeze', () => {
        enemy.applyFreeze(1000);
        
        expect(enemy.frozen).toBe(true);
        expect(enemy.frozenTimer).toBe(1000);
      });

      it('should expire freeze', () => {
        enemy.applyFreeze(100);
        enemy.updateStatusEffects(150);
        
        expect(enemy.frozen).toBe(false);
      });
    });

    describe('poison', () => {
      it('should apply poison', () => {
        enemy.applyPoison(1000, 5);
        
        expect(enemy.poisoned).toBe(true);
        expect(enemy.poisonTimer).toBe(1000);
      });

      it('should deal poison damage over time', () => {
        const initialHealth = enemy.health;
        enemy.applyPoison(1000, 10); // 10 DPS
        
        enemy.updateStatusEffects(500); // Half second
        
        expect(enemy.health).toBeLessThan(initialHealth);
      });

      it('should expire poison', () => {
        enemy.applyPoison(100, 5);
        enemy.updateStatusEffects(150);
        
        expect(enemy.poisoned).toBe(false);
      });
    });

    describe('burn', () => {
      it('should apply burn', () => {
        enemy.applyBurn(1000, 8);
        
        expect(enemy.burning).toBe(true);
        expect(enemy.burnTimer).toBe(1000);
      });

      it('should deal burn damage over time', () => {
        const initialHealth = enemy.health;
        enemy.applyBurn(1000, 10); // 10 DPS
        
        enemy.updateStatusEffects(500); // Half second
        
        expect(enemy.health).toBeLessThan(initialHealth);
      });

      it('should expire burn', () => {
        enemy.applyBurn(100, 5);
        enemy.updateStatusEffects(150);
        
        expect(enemy.burning).toBe(false);
      });
    });
  });

  describe('projectile shooting', () => {
    beforeEach(() => {
      enemy.init('ranged', 7, 100, 100);
    });

    it('should shoot projectile on timer', () => {
      enemy.shootTimer = 0;
      
      const projectile = enemy.tryShoot(100, 200, 100);
      
      expect(projectile).toBeDefined();
      expect(projectile.x).toBe(enemy.x);
      expect(projectile.y).toBe(enemy.y);
    });

    it('should not shoot before cooldown', () => {
      enemy.shootTimer = 1000;
      
      const projectile = enemy.tryShoot(100, 200, 100);
      
      expect(projectile).toBeNull();
    });

    it('should shoot toward player', () => {
      enemy.shootTimer = 0;
      
      const projectile = enemy.tryShoot(100, 300, 100); // Player to the right
      
      expect(projectile.vx).toBeGreaterThan(0); // Moving right
    });

    it('should reset cooldown after shooting', () => {
      enemy.shootTimer = 0;
      enemy.tryShoot(100, 200, 100);
      
      expect(enemy.shootTimer).toBeGreaterThan(0);
    });
  });

  describe('collision detection', () => {
    beforeEach(() => {
      enemy.init('basic', 1, 100, 100);
    });

    it('should detect range', () => {
      expect(enemy.isInRange(120, 100, 50)).toBe(true);
      expect(enemy.isInRange(200, 100, 50)).toBe(false);
    });

    it('should detect rect collision', () => {
      expect(enemy.collidesWithRect(90, 90, 30, 30)).toBe(true);
      expect(enemy.collidesWithRect(200, 200, 30, 30)).toBe(false);
    });

    it('should account for enemy size in collision', () => {
      // Enemy at 100,100 with size 20
      expect(enemy.collidesWithRect(110, 100, 20, 20)).toBe(true);
    });
  });

  describe('health percentage', () => {
    it('should return 1 when full health', () => {
      enemy.init('basic', 1, 0, 0);
      expect(enemy.getHealthPercent()).toBe(1);
    });

    it('should return 0 when dead', () => {
      enemy.init('basic', 1, 0, 0);
      enemy.takeDamage(enemy.health);
      expect(enemy.getHealthPercent()).toBe(0);
    });

    it('should return correct percentage', () => {
      enemy.init('basic', 1, 0, 0);
      enemy.takeDamage(enemy.health / 2);
      expect(enemy.getHealthPercent()).toBeCloseTo(0.5);
    });
  });

  describe('enemy types', () => {
    it('basic enemy should have standard stats', () => {
      enemy.init('basic', 1, 0, 0);
      
      expect(enemy.health).toBe(CONFIG.ENEMY.TYPES.basic.health);
      expect(enemy.speed).toBe(CONFIG.ENEMY.TYPES.basic.speed);
    });

    it('fast enemy should be faster', () => {
      enemy.init('fast', 1, 0, 0);
      
      expect(enemy.speed).toBeGreaterThan(CONFIG.ENEMY.TYPES.basic.speed);
    });

    it('tank enemy should have more health', () => {
      enemy.init('tank', 1, 0, 0);
      
      expect(enemy.health).toBeGreaterThan(CONFIG.ENEMY.TYPES.basic.health);
    });

    it('boss should have most health', () => {
      enemy.init('boss', 1, 0, 0);
      
      expect(enemy.health).toBeGreaterThan(CONFIG.ENEMY.TYPES.tank.health);
    });
  });
});
