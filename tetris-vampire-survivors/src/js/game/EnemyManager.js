/**
 * EnemyManager - Handles enemy spawning, wave management, and enemy lifecycle
 */

import { CONFIG } from '../config.js';
import { Enemy } from './Enemy.js';
import { ObjectPool } from './ObjectPool.js';

export class EnemyManager {
  constructor(gridX, gridY, gridWidth, gridHeight) {
    this.gridX = gridX;
    this.gridY = gridY;
    this.gridWidth = gridWidth;
    this.gridHeight = gridHeight;
    
    // Initialize enemy pool
    this.enemyPool = new ObjectPool(
      () => new Enemy(),
      (enemy) => enemy.reset(),
      CONFIG.POOL.ENEMY_INITIAL,
      CONFIG.POOL.ENEMY_MAX
    );
    
    this.enemies = [];
    this.projectiles = [];
    this.wave = 1;
    this.spawnTimer = 0;
    this.enemiesSpawnedThisWave = 0;
    this.enemiesKilledThisWave = 0;
    this.totalEnemiesKilled = 0;
    this.waveActive = false;
    this.bossSpawned = false;
    
    // XP orb pool
    this.xpOrbs = [];
  }

  /**
   * Reset the enemy manager
   */
  reset() {
    // Release all enemies back to pool
    for (const enemy of this.enemies) {
      this.enemyPool.release(enemy);
    }
    
    this.enemies = [];
    this.projectiles = [];
    this.xpOrbs = [];
    this.wave = 1;
    this.spawnTimer = 0;
    this.enemiesSpawnedThisWave = 0;
    this.enemiesKilledThisWave = 0;
    this.totalEnemiesKilled = 0;
    this.waveActive = false;
    this.bossSpawned = false;
  }

  /**
   * Start a new wave
   * @param {number} waveNumber - Wave number to start
   */
  startWave(waveNumber = this.wave) {
    this.wave = waveNumber;
    this.enemiesSpawnedThisWave = 0;
    this.enemiesKilledThisWave = 0;
    this.waveActive = true;
    this.bossSpawned = false;
    this.spawnTimer = 0;
  }

  /**
   * Update all enemies and spawning
   * @param {number} delta - Time since last update (ms)
   * @param {number} playerX - Player/grid X position
   * @param {number} playerY - Player/grid Y position
   * @returns {Object} Update results (projectiles fired, damage dealt to player, etc.)
   */
  update(delta, playerX, playerY) {
    const results = {
      projectiles: [],
      playerDamage: 0,
      enemiesKilled: [],
      xpOrbsCollected: 0
    };

    if (!this.waveActive) return results;

    // Update spawning
    this.updateSpawning(delta);

    // Update enemies
    this.updateEnemies(delta, playerX, playerY, results);

    // Update projectiles
    this.updateProjectiles(delta, playerX, playerY, results);

    // Update XP orbs
    this.updateXPOrbs(delta, playerX, playerY, results);

    // Check wave completion
    this.checkWaveCompletion();

    return results;
  }

  /**
   * Update enemy spawning
   * @param {number} delta - Time delta
   */
  updateSpawning(delta) {
    const maxEnemiesThisWave = this.getMaxEnemiesForWave();
    
    if (this.enemiesSpawnedThisWave >= maxEnemiesThisWave) {
      // Check if we need to spawn a boss
      if (this.shouldSpawnBoss() && !this.bossSpawned) {
        this.spawnEnemy('boss');
        this.bossSpawned = true;
      }
      return;
    }

    this.spawnTimer -= delta;
    
    if (this.spawnTimer <= 0 && this.enemies.length < CONFIG.ENEMY.MAX_ACTIVE) {
      const enemyType = this.selectEnemyType();
      this.spawnEnemy(enemyType);
      this.spawnTimer = this.getSpawnInterval();
    }
  }

  /**
   * Get spawn interval for current wave
   * @returns {number} Spawn interval in ms
   */
  getSpawnInterval() {
    const baseInterval = CONFIG.ENEMY.SPAWN_INTERVAL_BASE;
    const minInterval = CONFIG.ENEMY.SPAWN_INTERVAL_MIN;
    const interval = baseInterval / Math.pow(1.1, this.wave - 1);
    return Math.max(interval, minInterval);
  }

  /**
   * Get max enemies for current wave
   * @returns {number} Max enemies
   */
  getMaxEnemiesForWave() {
    return Math.floor(
      CONFIG.WAVES.ENEMY_COUNT_BASE * Math.pow(CONFIG.WAVES.ENEMY_COUNT_SCALE, this.wave - 1)
    );
  }

  /**
   * Check if boss should spawn
   * @returns {boolean} True if boss should spawn
   */
  shouldSpawnBoss() {
    return this.wave % CONFIG.WAVES.BOSS_EVERY === 0;
  }

  /**
   * Select enemy type based on wave
   * @returns {string} Enemy type
   */
  selectEnemyType() {
    const types = ['basic'];
    
    if (this.wave >= 3) types.push('fast');
    if (this.wave >= 5) types.push('tank');
    if (this.wave >= 7) types.push('ranged');
    
    // Weight toward basic enemies early on
    const weights = types.map((type, i) => Math.pow(0.5, i));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let random = Math.random() * totalWeight;
    
    for (let i = 0; i < types.length; i++) {
      random -= weights[i];
      if (random <= 0) return types[i];
    }
    
    return types[0];
  }

  /**
   * Spawn an enemy
   * @param {string} type - Enemy type
   * @returns {Enemy|null} The spawned enemy
   */
  spawnEnemy(type) {
    const enemy = this.enemyPool.acquire();
    if (!enemy) return null;

    const { x, y } = this.getSpawnPosition();
    enemy.init(type, this.wave, x, y);
    
    this.enemies.push(enemy);
    this.enemiesSpawnedThisWave++;
    
    return enemy;
  }

  /**
   * Get a spawn position at screen edge
   * @returns {Object} {x, y} spawn position
   */
  getSpawnPosition() {
    const margin = 50;
    const side = Math.floor(Math.random() * 4);
    
    let x, y;
    
    switch (side) {
      case 0: // Top
        x = this.gridX + Math.random() * this.gridWidth;
        y = this.gridY - margin;
        break;
      case 1: // Right
        x = this.gridX + this.gridWidth + margin;
        y = this.gridY + Math.random() * this.gridHeight;
        break;
      case 2: // Bottom
        x = this.gridX + Math.random() * this.gridWidth;
        y = this.gridY + this.gridHeight + margin;
        break;
      case 3: // Left
        x = this.gridX - margin;
        y = this.gridY + Math.random() * this.gridHeight;
        break;
    }
    
    return { x, y };
  }

  /**
   * Update all active enemies
   * @param {number} delta - Time delta
   * @param {number} playerX - Player X
   * @param {number} playerY - Player Y
   * @param {Object} results - Results object to update
   */
  updateEnemies(delta, playerX, playerY, results) {
    const centerX = this.gridX + this.gridWidth / 2;
    const centerY = this.gridY + this.gridHeight / 2;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      
      // Update enemy
      const projectile = enemy.update(delta, centerX, centerY);
      if (projectile) {
        this.projectiles.push(projectile);
        results.projectiles.push(projectile);
      }

      // Check collision with player grid
      if (enemy.collidesWithRect(this.gridX, this.gridY, this.gridWidth, this.gridHeight)) {
        results.playerDamage += enemy.damage * delta / 1000;
      }

      // Remove dead enemies
      if (!enemy.active) {
        this.onEnemyKilled(enemy, results);
        this.enemies.splice(i, 1);
        this.enemyPool.release(enemy);
      }
    }
  }

  /**
   * Handle enemy killed
   * @param {Enemy} enemy - The killed enemy
   * @param {Object} results - Results object
   */
  onEnemyKilled(enemy, results) {
    this.enemiesKilledThisWave++;
    this.totalEnemiesKilled++;
    
    results.enemiesKilled.push({
      type: enemy.type,
      xp: enemy.getXPReward(),
      x: enemy.x,
      y: enemy.y
    });

    // Spawn XP orb
    this.spawnXPOrb(enemy.x, enemy.y, enemy.getXPReward());
  }

  /**
   * Update projectiles
   * @param {number} delta - Time delta
   * @param {number} playerX - Player X
   * @param {number} playerY - Player Y
   * @param {Object} results - Results object
   */
  updateProjectiles(delta, playerX, playerY, results) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      
      // Move projectile
      proj.x += proj.vx * delta / 1000;
      proj.y += proj.vy * delta / 1000;

      // Check collision with player
      const dx = proj.x - (this.gridX + this.gridWidth / 2);
      const dy = proj.y - (this.gridY + this.gridHeight / 2);
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < 30) {
        results.playerDamage += proj.damage;
        this.projectiles.splice(i, 1);
        continue;
      }

      // Remove if out of bounds
      if (
        proj.x < this.gridX - 100 ||
        proj.x > this.gridX + this.gridWidth + 100 ||
        proj.y < this.gridY - 100 ||
        proj.y > this.gridY + this.gridHeight + 100
      ) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  /**
   * Spawn an XP orb
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} value - XP value
   */
  spawnXPOrb(x, y, value) {
    this.xpOrbs.push({
      x,
      y,
      value,
      vx: (Math.random() - 0.5) * 100,
      vy: (Math.random() - 0.5) * 100,
      lifetime: 10000,
      collected: false
    });
  }

  /**
   * Update XP orbs
   * @param {number} delta - Time delta
   * @param {number} playerX - Player X
   * @param {number} playerY - Player Y
   * @param {Object} results - Results object
   */
  updateXPOrbs(delta, playerX, playerY, results) {
    const centerX = this.gridX + this.gridWidth / 2;
    const centerY = this.gridY + this.gridHeight / 2;
    const collectRadius = 50;

    for (let i = this.xpOrbs.length - 1; i >= 0; i--) {
      const orb = this.xpOrbs[i];
      
      // Update lifetime
      orb.lifetime -= delta;
      if (orb.lifetime <= 0) {
        this.xpOrbs.splice(i, 1);
        continue;
      }

      // Slow down velocity
      orb.vx *= 0.95;
      orb.vy *= 0.95;
      
      // Move slightly
      orb.x += orb.vx * delta / 1000;
      orb.y += orb.vy * delta / 1000;

      // Attract to player when close
      const dx = centerX - orb.x;
      const dy = centerY - orb.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < collectRadius * 2) {
        orb.x += (dx / dist) * 200 * delta / 1000;
        orb.y += (dy / dist) * 200 * delta / 1000;
      }

      // Collect when touching player
      if (dist < collectRadius) {
        results.xpOrbsCollected += orb.value;
        this.xpOrbs.splice(i, 1);
      }
    }
  }

  /**
   * Check if wave is complete
   */
  checkWaveCompletion() {
    if (!this.waveActive) return;
    
    const maxEnemies = this.getMaxEnemiesForWave();
    const allSpawned = this.enemiesSpawnedThisWave >= maxEnemies;
    const allDead = this.enemies.length === 0;
    const bossDead = !this.shouldSpawnBoss() || (this.bossSpawned && !this.enemies.some(e => e.isBoss));
    
    if (allSpawned && allDead && bossDead) {
      this.waveActive = false;
      this.wave++;
    }
  }

  /**
   * Deal damage to enemies in an area
   * @param {number} x - Center X
   * @param {number} y - Center Y
   * @param {number} radius - Area radius
   * @param {number} damage - Damage amount
   * @param {Object} effects - Optional status effects
   * @returns {number} Number of enemies hit
   */
  dealAreaDamage(x, y, radius, damage, effects = {}) {
    let hitCount = 0;
    
    for (const enemy of this.enemies) {
      if (enemy.isInRange(x, y, radius)) {
        enemy.takeDamage(damage);
        
        if (effects.freeze) {
          enemy.applyFreeze(effects.freeze);
        }
        if (effects.poison) {
          enemy.applyPoison(effects.poison.duration, effects.poison.damage);
        }
        if (effects.burn) {
          enemy.applyBurn(effects.burn.duration, effects.burn.damage);
        }
        
        hitCount++;
      }
    }
    
    return hitCount;
  }

  /**
   * Deal damage to enemies in a line
   * @param {number} x1 - Start X
   * @param {number} y1 - Start Y
   * @param {number} x2 - End X
   * @param {number} y2 - End Y
   * @param {number} width - Line width
   * @param {number} damage - Damage amount
   * @returns {number} Number of enemies hit
   */
  dealLineDamage(x1, y1, x2, y2, width, damage) {
    let hitCount = 0;
    
    for (const enemy of this.enemies) {
      // Simple line collision check
      const dist = this.pointToLineDistance(enemy.x, enemy.y, x1, y1, x2, y2);
      if (dist < width + enemy.width / 2) {
        enemy.takeDamage(damage);
        hitCount++;
      }
    }
    
    return hitCount;
  }

  /**
   * Calculate distance from point to line segment
   * @param {number} px - Point X
   * @param {number} py - Point Y
   * @param {number} x1 - Line start X
   * @param {number} y1 - Line start Y
   * @param {number} x2 - Line end X
   * @param {number} y2 - Line end Y
   * @returns {number} Distance
   */
  pointToLineDistance(px, py, x1, y1, x2, y2) {
    const A = px - x1;
    const B = py - y1;
    const C = x2 - x1;
    const D = y2 - y1;

    const dot = A * C + B * D;
    const lenSq = C * C + D * D;
    let param = -1;

    if (lenSq !== 0) param = dot / lenSq;

    let xx, yy;

    if (param < 0) {
      xx = x1;
      yy = y1;
    } else if (param > 1) {
      xx = x2;
      yy = y2;
    } else {
      xx = x1 + param * C;
      yy = y1 + param * D;
    }

    const dx = px - xx;
    const dy = py - yy;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Get nearest enemy to a point
   * @param {number} x - Point X
   * @param {number} y - Point Y
   * @returns {Enemy|null} Nearest enemy or null
   */
  getNearestEnemy(x, y) {
    let nearest = null;
    let minDist = Infinity;

    for (const enemy of this.enemies) {
      const dx = enemy.x - x;
      const dy = enemy.y - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < minDist) {
        minDist = dist;
        nearest = enemy;
      }
    }

    return nearest;
  }

  /**
   * Get enemies sorted by distance to point
   * @param {number} x - Point X
   * @param {number} y - Point Y
   * @param {number} count - Max number to return
   * @returns {Enemy[]} Array of enemies
   */
  getNearestEnemies(x, y, count = 10) {
    return this.enemies
      .map(enemy => {
        const dx = enemy.x - x;
        const dy = enemy.y - y;
        return { enemy, dist: Math.sqrt(dx * dx + dy * dy) };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, count)
      .map(e => e.enemy);
  }

  /**
   * Get current state for AI
   * @returns {Object} Manager state
   */
  getState() {
    return {
      wave: this.wave,
      waveActive: this.waveActive,
      enemyCount: this.enemies.length,
      enemiesSpawned: this.enemiesSpawnedThisWave,
      enemiesKilled: this.enemiesKilledThisWave,
      totalKilled: this.totalEnemiesKilled,
      enemies: this.enemies.map(e => ({
        type: e.type,
        x: e.x,
        y: e.y,
        health: e.health,
        maxHealth: e.maxHealth,
        isBoss: e.isBoss
      })),
      xpOrbs: this.xpOrbs.length,
      projectiles: this.projectiles.length
    };
  }
}
