/**
 * Tests for EnemyManager - Enemy spawning, wave management, and enemy lifecycle
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { EnemyManager } from '../../src/js/game/EnemyManager.js';
import { CONFIG } from '../../src/js/config.js';

describe('EnemyManager', () => {
  let manager;
  const GRID_X = 100;
  const GRID_Y = 50;
  const GRID_WIDTH = 300;
  const GRID_HEIGHT = 600;

  beforeEach(() => {
    manager = new EnemyManager(GRID_X, GRID_Y, GRID_WIDTH, GRID_HEIGHT);
  });

  describe('initialization', () => {
    it('should initialize with correct grid bounds', () => {
      expect(manager.gridX).toBe(GRID_X);
      expect(manager.gridY).toBe(GRID_Y);
      expect(manager.gridWidth).toBe(GRID_WIDTH);
      expect(manager.gridHeight).toBe(GRID_HEIGHT);
    });

    it('should start at wave 1', () => {
      expect(manager.wave).toBe(1);
    });

    it('should have no enemies initially', () => {
      expect(manager.enemies).toHaveLength(0);
    });

    it('should have empty projectiles array', () => {
      expect(manager.projectiles).toHaveLength(0);
    });

    it('should have enemy pool initialized', () => {
      expect(manager.enemyPool).toBeDefined();
      expect(manager.enemyPool.getStats().available).toBeGreaterThan(0);
    });
  });

  describe('reset', () => {
    it('should release all enemies back to pool', () => {
      manager.startWave();
      manager.spawnEnemy('basic');
      manager.spawnEnemy('basic');
      
      manager.reset();
      
      expect(manager.enemies).toHaveLength(0);
    });

    it('should reset wave counter', () => {
      manager.wave = 5;
      manager.reset();
      
      expect(manager.wave).toBe(1);
    });

    it('should clear projectiles', () => {
      manager.projectiles.push({ x: 0, y: 0, vx: 0, vy: 0 });
      manager.reset();
      
      expect(manager.projectiles).toHaveLength(0);
    });

    it('should clear XP orbs', () => {
      manager.xpOrbs.push({ x: 0, y: 0, value: 10 });
      manager.reset();
      
      expect(manager.xpOrbs).toHaveLength(0);
    });
  });

  describe('wave management', () => {
    it('should start a wave', () => {
      manager.startWave();
      
      expect(manager.waveActive).toBe(true);
      expect(manager.enemiesSpawnedThisWave).toBe(0);
      expect(manager.enemiesKilledThisWave).toBe(0);
    });

    it('should start specific wave number', () => {
      manager.startWave(5);
      
      expect(manager.wave).toBe(5);
    });

    it('should calculate max enemies for wave', () => {
      manager.startWave(1);
      const maxWave1 = manager.getMaxEnemiesForWave();
      
      manager.startWave(5);
      const maxWave5 = manager.getMaxEnemiesForWave();
      
      expect(maxWave5).toBeGreaterThan(maxWave1);
    });

    it('should have decreasing spawn interval with higher waves', () => {
      manager.startWave(1);
      const interval1 = manager.getSpawnInterval();
      
      manager.startWave(10);
      const interval10 = manager.getSpawnInterval();
      
      expect(interval10).toBeLessThan(interval1);
    });

    it('should have minimum spawn interval', () => {
      manager.startWave(100);
      const interval = manager.getSpawnInterval();
      
      expect(interval).toBeGreaterThanOrEqual(CONFIG.ENEMY.SPAWN_INTERVAL_MIN);
    });
  });

  describe('enemy spawning', () => {
    beforeEach(() => {
      manager.startWave();
    });

    it('should spawn an enemy', () => {
      const enemy = manager.spawnEnemy('basic');
      
      expect(enemy).toBeDefined();
      expect(enemy.active).toBe(true);
      expect(manager.enemies).toContain(enemy);
    });

    it('should spawn at screen edge', () => {
      const enemy = manager.spawnEnemy('basic');
      
      // Enemy should be spawned outside grid bounds
      const outsideLeft = enemy.x < GRID_X;
      const outsideRight = enemy.x > GRID_X + GRID_WIDTH;
      const outsideTop = enemy.y < GRID_Y;
      const outsideBottom = enemy.y > GRID_Y + GRID_HEIGHT;
      
      expect(outsideLeft || outsideRight || outsideTop || outsideBottom).toBe(true);
    });

    it('should increment spawned counter', () => {
      manager.spawnEnemy('basic');
      manager.spawnEnemy('basic');
      
      expect(manager.enemiesSpawnedThisWave).toBe(2);
    });

    it('should return null when pool exhausted', () => {
      // Exhaust the pool
      for (let i = 0; i < CONFIG.POOL.ENEMY_MAX + 10; i++) {
        manager.spawnEnemy('basic');
      }
      
      const enemy = manager.spawnEnemy('basic');
      expect(enemy).toBeNull();
    });

    it('should spawn different enemy types', () => {
      const types = ['basic', 'fast', 'tank', 'ranged', 'boss'];
      
      for (const type of types) {
        const enemy = manager.spawnEnemy(type);
        expect(enemy.type).toBe(type);
      }
    });
  });

  describe('enemy type selection', () => {
    it('should only spawn basic enemies on wave 1', () => {
      manager.startWave(1);
      
      for (let i = 0; i < 20; i++) {
        const type = manager.selectEnemyType();
        expect(type).toBe('basic');
      }
    });

    it('should spawn fast enemies on wave 3+', () => {
      manager.startWave(3);
      
      const types = new Set();
      for (let i = 0; i < 100; i++) {
        types.add(manager.selectEnemyType());
      }
      
      expect(types.has('fast')).toBe(true);
    });

    it('should spawn tank enemies on wave 5+', () => {
      manager.startWave(5);
      
      const types = new Set();
      for (let i = 0; i < 100; i++) {
        types.add(manager.selectEnemyType());
      }
      
      expect(types.has('tank')).toBe(true);
    });

    it('should spawn ranged enemies on wave 7+', () => {
      manager.startWave(7);
      
      const types = new Set();
      for (let i = 0; i < 100; i++) {
        types.add(manager.selectEnemyType());
      }
      
      expect(types.has('ranged')).toBe(true);
    });
  });

  describe('boss spawning', () => {
    it('should spawn boss every N waves', () => {
      manager.startWave(10);
      expect(manager.shouldSpawnBoss()).toBe(true);
      
      manager.startWave(20);
      expect(manager.shouldSpawnBoss()).toBe(true);
    });

    it('should not spawn boss on non-boss waves', () => {
      manager.startWave(5);
      expect(manager.shouldSpawnBoss()).toBe(false);
      
      manager.startWave(11);
      expect(manager.shouldSpawnBoss()).toBe(false);
    });
  });

  describe('update loop', () => {
    beforeEach(() => {
      manager.startWave();
    });

    it('should update enemy positions', () => {
      const enemy = manager.spawnEnemy('basic');
      const initialX = enemy.x;
      
      manager.update(1000, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      // Enemy should have moved toward center
      // (exact direction depends on spawn position)
    });

    it('should deal damage when enemies reach grid', () => {
      // Place enemy inside grid
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + 50;
      enemy.y = GRID_Y + 50;
      
      const results = manager.update(1000, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(results.playerDamage).toBeGreaterThan(0);
    });

    it('should track killed enemies', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.takeDamage(enemy.health); // Kill enemy
      
      const results = manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(results.enemiesKilled).toHaveLength(1);
      expect(manager.enemiesKilledThisWave).toBe(1);
      expect(manager.totalEnemiesKilled).toBe(1);
    });

    it('should spawn XP orbs on enemy death', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.takeDamage(enemy.health);
      
      manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.xpOrbs.length).toBeGreaterThan(0);
    });

    it('should collect XP orbs near player', () => {
      manager.spawnXPOrb(GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2, 10);
      
      const results = manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(results.xpOrbsCollected).toBe(10);
    });

    it('should spawn enemies based on timer', () => {
      vi.useFakeTimers();
      
      manager.spawnTimer = 0;
      manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.enemies.length).toBeGreaterThan(0);
      
      vi.useRealTimers();
    });

    it('should not spawn beyond max enemies', () => {
      manager.enemiesSpawnedThisWave = manager.getMaxEnemiesForWave();
      
      const initialCount = manager.enemies.length;
      manager.update(1000, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.enemies.length).toBe(initialCount);
    });
  });

  describe('wave completion', () => {
    it('should complete wave when all enemies dead', () => {
      manager.startWave(1);
      
      // Spawn and kill all enemies
      const maxEnemies = manager.getMaxEnemiesForWave();
      for (let i = 0; i < maxEnemies; i++) {
        const enemy = manager.spawnEnemy('basic');
        if (enemy) enemy.takeDamage(enemy.health);
      }
      
      manager.enemiesSpawnedThisWave = maxEnemies;
      manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.waveActive).toBe(false);
      expect(manager.wave).toBe(2);
    });

    it('should not complete wave with enemies alive', () => {
      manager.startWave();
      manager.enemiesSpawnedThisWave = manager.getMaxEnemiesForWave();
      
      // Spawn some enemies (keep them alive)
      manager.spawnEnemy('basic');
      manager.spawnEnemy('basic');
      
      // Don't kill enemies
      manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.waveActive).toBe(true);
    });
  });

  describe('damage dealing', () => {
    it('should deal area damage', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + GRID_WIDTH / 2;
      enemy.y = GRID_Y + GRID_HEIGHT / 2;
      
      const hitCount = manager.dealAreaDamage(
        GRID_X + GRID_WIDTH / 2,
        GRID_Y + GRID_HEIGHT / 2,
        100,
        50
      );
      
      expect(hitCount).toBe(1);
      expect(enemy.health).toBeLessThan(enemy.maxHealth);
    });

    it('should deal line damage', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + GRID_WIDTH / 2;
      enemy.y = GRID_Y + GRID_HEIGHT / 2;
      
      const hitCount = manager.dealLineDamage(
        GRID_X,
        GRID_Y + GRID_HEIGHT / 2,
        GRID_X + GRID_WIDTH,
        GRID_Y + GRID_HEIGHT / 2,
        20,
        50
      );
      
      expect(hitCount).toBe(1);
    });

    it('should apply freeze effect', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + GRID_WIDTH / 2;
      enemy.y = GRID_Y + GRID_HEIGHT / 2;
      
      manager.dealAreaDamage(
        GRID_X + GRID_WIDTH / 2,
        GRID_Y + GRID_HEIGHT / 2,
        100,
        10,
        { freeze: 1000 }
      );
      
      expect(enemy.frozen).toBe(true);
    });

    it('should apply poison effect', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + GRID_WIDTH / 2;
      enemy.y = GRID_Y + GRID_HEIGHT / 2;
      
      manager.dealAreaDamage(
        GRID_X + GRID_WIDTH / 2,
        GRID_Y + GRID_HEIGHT / 2,
        100,
        10,
        { poison: { duration: 1000, damage: 5 } }
      );
      
      expect(enemy.poisoned).toBe(true);
    });

    it('should apply burn effect', () => {
      const enemy = manager.spawnEnemy('basic');
      enemy.x = GRID_X + GRID_WIDTH / 2;
      enemy.y = GRID_Y + GRID_HEIGHT / 2;
      
      manager.dealAreaDamage(
        GRID_X + GRID_WIDTH / 2,
        GRID_Y + GRID_HEIGHT / 2,
        100,
        10,
        { burn: { duration: 1000, damage: 5 } }
      );
      
      expect(enemy.burning).toBe(true);
    });
  });

  describe('enemy queries', () => {
    beforeEach(() => {
      manager.startWave();
      manager.spawnEnemy('basic');
      manager.spawnEnemy('fast');
      manager.spawnEnemy('tank');
    });

    it('should get nearest enemy', () => {
      // Place enemies at different distances
      manager.enemies[0].x = GRID_X + 50;
      manager.enemies[0].y = GRID_Y + 50;
      manager.enemies[1].x = GRID_X + 100;
      manager.enemies[1].y = GRID_Y + 100;
      manager.enemies[2].x = GRID_X + 200;
      manager.enemies[2].y = GRID_Y + 200;
      
      const nearest = manager.getNearestEnemy(GRID_X + 50, GRID_Y + 50);
      
      expect(nearest).toBe(manager.enemies[0]);
    });

    it('should get nearest N enemies', () => {
      const nearest = manager.getNearestEnemies(GRID_X, GRID_Y, 2);
      
      expect(nearest).toHaveLength(2);
    });

    it('should return null when no enemies', () => {
      manager.enemies = [];
      
      const nearest = manager.getNearestEnemy(0, 0);
      
      expect(nearest).toBeNull();
    });
  });

  describe('XP orbs', () => {
    it('should spawn XP orb', () => {
      manager.spawnXPOrb(100, 100, 50);
      
      expect(manager.xpOrbs).toHaveLength(1);
      expect(manager.xpOrbs[0].value).toBe(50);
    });

    it('should remove expired XP orbs', () => {
      manager.startWave(); // Start wave so orbs are processed
      manager.spawnXPOrb(100, 100, 50);
      manager.xpOrbs[0].lifetime = -1;
      
      // Update with a larger delta to ensure orb is removed
      manager.update(200, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      expect(manager.xpOrbs).toHaveLength(0);
    });

    it('should attract orbs to player when close', () => {
      manager.startWave(); // Start wave so orbs are processed
      // Spawn orb within attraction range (2x collect radius = 100)
      manager.spawnXPOrb(GRID_X + GRID_WIDTH / 2 + 80, GRID_Y + GRID_HEIGHT / 2, 50);
      
      const initialX = manager.xpOrbs[0].x;
      // Run multiple updates to see movement
      for (let i = 0; i < 10; i++) {
        manager.update(50, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      }
      
      // Orb should move toward player (or be collected)
      if (manager.xpOrbs.length > 0) {
        expect(manager.xpOrbs[0].x).toBeLessThan(initialX);
      }
    });
  });

  describe('getState', () => {
    it('should return complete state', () => {
      manager.startWave();
      manager.spawnEnemy('basic');
      
      const state = manager.getState();
      
      expect(state.wave).toBe(1);
      expect(state.waveActive).toBe(true);
      expect(state.enemyCount).toBe(1);
      expect(state.enemies).toBeDefined();
      expect(state.xpOrbs).toBeDefined();
      expect(state.projectiles).toBeDefined();
    });
  });

  describe('pool statistics', () => {
    it('should track pool usage', () => {
      manager.spawnEnemy('basic');
      manager.spawnEnemy('basic');
      
      const stats = manager.enemyPool.getStats();
      
      expect(stats.inUse).toBe(2);
    });

    it('should reuse released enemies', () => {
      const enemy1 = manager.spawnEnemy('basic');
      const poolId1 = enemy1._poolId;
      
      // Kill and release the enemy
      enemy1.takeDamage(enemy1.health);
      manager.update(100, GRID_X + GRID_WIDTH / 2, GRID_Y + GRID_HEIGHT / 2);
      
      // Spawn another enemy - should reuse from pool
      const enemy2 = manager.spawnEnemy('basic');
      
      // The pool should have reused an object (pool ID should be same or lower than max created)
      expect(enemy2._poolId).toBeLessThan(manager.enemyPool.getStats().totalCreated);
    });
  });
});
