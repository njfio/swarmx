/**
 * EnemyManager.js
 * Manages enemy spawning, pooling, and lifecycle
 */

import Phaser from 'phaser';
import { BaseEnemy } from './BaseEnemy';
import { MeleeEnemy } from './MeleeEnemy';
import { RangedEnemy } from './RangedEnemy';
import { FlyingEnemy } from './FlyingEnemy';
import { Boss } from './Boss';

/**
 * Enemy types mapping
 */
const EnemyTypes = {
  melee: MeleeEnemy,
  ranged: RangedEnemy,
  flying: FlyingEnemy,
  boss: Boss
};

/**
 * EnemyManager Class
 * Handles enemy spawning, pooling, and management
 */
export class EnemyManager {
  /**
   * @param {Phaser.Scene} scene - The game scene
   * @param {Object} config - Optional configuration
   */
  constructor(scene, config = {}) {
    this.scene = scene;
    
    // Configuration
    this.config = {
      maxPerLevel: config.maxPerLevel || 15,
      bossInterval: config.bossInterval || 5,
      spawnMinDistance: config.spawnMinDistance || 200,
      maxPoolSize: config.maxPoolSize || 10,
      maxUpdateDistance: config.maxUpdateDistance || 800,
      spatialGridCellSize: config.spatialGridCellSize || 100,
      spatialUpdateInterval: config.spatialUpdateInterval || 5,
      ...config
    };
    
    // Enemy groups by type
    this.enemyGroups = {
      melee: scene.physics.add.group(),
      ranged: scene.physics.add.group(),
      flying: scene.physics.add.group(),
      boss: scene.physics.add.group()
    };
    
    // All enemies group (for queries)
    this.enemies = scene.physics.add.group();
    
    // Object pools by type
    this.enemyPools = new Map();
    Object.keys(EnemyTypes).forEach(type => {
      this.enemyPools.set(type, []);
    });
    
    // Spatial partitioning grid
    this.spatialGrid = new Map();
    this.frameCount = 0;
    
    // Spawn tracking
    this.spawnedCount = 0;
    this.bossSpawned = false;
    
    // Performance tracking
    this.updateTime = 0;
    this.lastSpatialUpdate = 0;
    
    // Enemy type weights (for random spawning)
    this.typeWeights = {
      melee: 50,
      ranged: 30,
      flying: 20
    };
    
    // Level scaling
    this.currentLevel = 1;
    this.levelScaling = {
      hpMultiplier: 1,
      damageMultiplier: 1,
      speedMultiplier: 1
    };
  }

  /**
   * Updates the manager each frame
   * @param {number} delta - Time since last frame in ms
   */
  update(delta) {
    const startTime = performance.now();
    this.frameCount++;
    
    // Update spatial grid periodically
    if (this.frameCount % this.config.spatialUpdateInterval === 0) {
      this.updateSpatialGrid();
    }
    
    // Get active enemies
    const activeEnemies = this.getActiveEnemies();
    
    // Get player reference
    const player = this.scene.player;
    if (!player || !player.active) {
      this.updateTime = performance.now() - startTime;
      return;
    }
    
    // Update enemies with distance culling
    activeEnemies.forEach(enemy => {
      const distance = Phaser.Math.Distance.Between(
        player.x, player.y, enemy.x, enemy.y
      );
      
      // Only update if within range
      if (distance < this.config.maxUpdateDistance) {
        enemy.update(delta);
      }
    });
    
    this.updateTime = performance.now() - startTime;
  }

  /**
   * Spawns enemies for a level
   * @param {number} level - Current level number
   */
  spawnEnemies(level) {
    this.currentLevel = level;
    this.updateLevelScaling(level);
    
    // Determine enemy count
    const baseCount = Math.min(
      3 + Math.floor(level * 0.5),
      this.config.maxPerLevel
    );
    
    const isBossLevel = level % this.config.bossInterval === 0;
    
    // Spawn regular enemies
    const enemyCount = isBossLevel ? Math.floor(baseCount * 0.5) : baseCount;
    
    for (let i = 0; i < enemyCount; i++) {
      this.spawnRandomEnemy();
    }
    
    // Spawn boss if boss level
    if (isBossLevel) {
      this.spawnBoss();
    }
  }

  /**
   * Updates level-based scaling
   * @param {number} level - Current level
   */
  updateLevelScaling(level) {
    this.levelScaling = {
      hpMultiplier: 1 + (level - 1) * 0.1,
      damageMultiplier: 1 + (level - 1) * 0.05,
      speedMultiplier: 1 + (level - 1) * 0.02
    };
  }

  /**
   * Spawns a random enemy type
   */
  spawnRandomEnemy() {
    const type = this.selectRandomType();
    const spawnPos = this.findSpawnPosition(type);
    
    if (!spawnPos) return;
    
    const enemy = this.spawnEnemy(type, spawnPos.x, spawnPos.y);
    return enemy;
  }

  /**
   * Selects a random enemy type based on weights
   * @returns {string} Enemy type
   */
  selectRandomType() {
    const types = Object.keys(this.typeWeights);
    const weights = Object.values(this.typeWeights);
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    
    let random = Math.random() * totalWeight;
    
    for (let i = 0; i < types.length; i++) {
      random -= weights[i];
      if (random <= 0) {
        return types[i];
      }
    }
    
    return types[0];
  }

  /**
   * Spawns a specific enemy type
   * @param {string} type - Enemy type
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @returns {BaseEnemy} Spawned enemy
   */
  spawnEnemy(type, x, y) {
    // Try to get from pool first
    let enemy = this.getEnemyFromPool(type, x, y);
    
    if (!enemy) {
      // Create new enemy
      enemy = this.createNewEnemy(type, x, y);
    }
    
    if (enemy) {
      // Apply level scaling
      this.applyLevelScaling(enemy);
      
      // Add to appropriate group
      const group = this.enemyGroups[type];
      if (group) {
        group.add(enemy);
      }
      this.enemies.add(enemy);
      
      // Setup collisions
      this.setupEnemyCollisions(enemy);
      
      this.spawnedCount++;
    }
    
    return enemy;
  }

  /**
   * Gets an enemy from the object pool
   * @param {string} type - Enemy type
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @returns {BaseEnemy|null} Pooled enemy or null
   */
  getEnemyFromPool(type, x, y) {
    const pool = this.enemyPools.get(type);
    
    if (!pool || pool.length === 0) return null;
    
    // Find inactive enemy in pool
    for (let i = 0; i < pool.length; i++) {
      const enemy = pool[i];
      if (!enemy.active) {
        // Reset and reuse
        enemy.reset(x, y);
        pool.splice(i, 1);
        return enemy;
      }
    }
    
    return null;
  }

  /**
   * Creates a new enemy instance
   * @param {string} type - Enemy type
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @returns {BaseEnemy} New enemy instance
   */
  createNewEnemy(type, x, y) {
    const EnemyClass = EnemyTypes[type];
    
    if (!EnemyClass) {
      console.warn(`Unknown enemy type: ${type}`);
      return null;
    }
    
    return new EnemyClass(this.scene, x, y);
  }

  /**
   * Applies level-based scaling to an enemy
   * @param {BaseEnemy} enemy - Enemy to scale
   */
  applyLevelScaling(enemy) {
    enemy.hp = Math.floor(enemy.hp * this.levelScaling.hpMultiplier);
    enemy.maxHP = enemy.hp;
    enemy.damage = Math.floor(enemy.damage * this.levelScaling.damageMultiplier);
    enemy.speed = Math.floor(enemy.speed * this.levelScaling.speedMultiplier);
  }

  /**
   * Finds a valid spawn position
   * @param {string} type - Enemy type
   * @returns {Object|null} Spawn position {x, y} or null
   */
  findSpawnPosition(type) {
    const platforms = this.scene.platforms?.getChildren() || [];
    
    if (platforms.length === 0) {
      // Fallback to random position
      return {
        x: Phaser.Math.Between(100, this.scene.scale.width - 100),
        y: 200
      };
    }
    
    const player = this.scene.player;
    
    // Filter valid platforms
    const validPlatforms = platforms.filter(p => {
      // Check distance from player
      if (player) {
        const distToPlayer = Phaser.Math.Distance.Between(
          p.x, p.y, player.x, player.y
        );
        if (distToPlayer < this.config.spawnMinDistance) {
          return false;
        }
      }
      
      // Check platform width
      if (p.width < 40) {
        return false;
      }
      
      return true;
    });
    
    if (validPlatforms.length === 0) {
      // Use any platform if none are valid
      if (platforms.length > 0) {
        const platform = platforms[0];
        return {
          x: platform.x,
          y: platform.y - 50
        };
      }
      return null;
    }
    
    // Select random platform
    const platform = validPlatforms[Math.floor(Math.random() * validPlatforms.length)];
    
    // Calculate spawn position
    let x = platform.x + (Math.random() - 0.5) * platform.width * 0.6;
    let y = platform.y - 50;
    
    // Adjust for enemy type
    switch (type) {
      case 'flying':
        y = platform.y - 100 - Math.random() * 80;
        break;
      case 'boss':
        // Boss needs larger platform
        const largePlatforms = validPlatforms.filter(p => p.width > 150);
        if (largePlatforms.length > 0) {
          const bossPlatform = largePlatforms[Math.floor(Math.random() * largePlatforms.length)];
          x = bossPlatform.x;
          y = bossPlatform.y - 70;
        }
        break;
    }
    
    return { x, y };
  }

  /**
   * Spawns a boss enemy
   * @returns {Boss|null} Spawned boss
   */
  spawnBoss() {
    if (this.bossSpawned) return null;
    
    const spawnPos = this.findSpawnPosition('boss');
    if (!spawnPos) return null;
    
    const boss = this.spawnEnemy('boss', spawnPos.x, spawnPos.y);
    
    if (boss) {
      this.bossSpawned = true;
      
      // Boss entrance effects
      this.scene.cameras.main.shake(500, 0.02);
      this.scene.cameras.main.flash(300, 255, 0, 0);
      
      // Emit boss spawn event
      this.scene.events?.emit('bossSpawned', boss);
    }
    
    return boss;
  }

  /**
   * Sets up collision for an enemy
   * @param {BaseEnemy} enemy - Enemy to setup
   */
  setupEnemyCollisions(enemy) {
    // Collide with platforms
    if (this.scene.platforms) {
      this.scene.physics.add.collider(enemy, this.scene.platforms);
    }
    
    // Collide with player (for contact damage)
    if (this.scene.player) {
      this.scene.physics.add.overlap(
        enemy,
        this.scene.player,
        this.onEnemyPlayerOverlap,
        null,
        this
      );
    }
    
    // Collide with player attacks
    if (this.scene.playerAttackGroup) {
      this.scene.physics.add.overlap(
        enemy,
        this.scene.playerAttackGroup,
        this.onEnemyHitByPlayer,
        null,
        this
      );
    }
  }

  /**
   * Called when enemy overlaps player
   * @param {BaseEnemy} enemy - The enemy
   * @param {Phaser.GameObjects.Sprite} player - The player
   */
  onEnemyPlayerOverlap(enemy, player) {
    if (!enemy.active || !player.active) return;
    if (player.isInvulnerable) return;
    
    // Apply contact damage
    const contactDamage = enemy.getData('contactDamage');
    if (contactDamage && typeof player.takeDamage === 'function') {
      player.takeDamage(contactDamage);
    }
  }

  /**
   * Called when enemy is hit by player attack
   * @param {BaseEnemy} enemy - The enemy
   * @param {Phaser.GameObjects.Sprite} attack - The attack hitbox
   */
  onEnemyHitByPlayer(enemy, attack) {
    if (!enemy.active) return;
    
    const damage = attack.getData('damage') || 10;
    enemy.takeDamage(damage);
    
    // Create hit effect
    if (this.scene.particleManager) {
      this.scene.particleManager.createHitEffect(enemy.x, enemy.y);
    }
  }

  /**
   * Updates the spatial partitioning grid
   */
  updateSpatialGrid() {
    this.spatialGrid.clear();
    
    const activeEnemies = this.getActiveEnemies();
    const cellSize = this.config.spatialGridCellSize;
    
    activeEnemies.forEach(enemy => {
      const cellX = Math.floor(enemy.x / cellSize);
      const cellY = Math.floor(enemy.y / cellSize);
      const cellKey = `${cellX},${cellY}`;
      
      if (!this.spatialGrid.has(cellKey)) {
        this.spatialGrid.set(cellKey, []);
      }
      this.spatialGrid.get(cellKey).push(enemy);
    });
  }

  /**
   * Gets enemies near a position using spatial grid
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} radius - Search radius
   * @returns {Array<BaseEnemy>} Nearby enemies
   */
  getEnemiesNearPosition(x, y, radius) {
    const cellSize = this.config.spatialGridCellSize;
    const cellRadius = Math.ceil(radius / cellSize);
    const centerCellX = Math.floor(x / cellSize);
    const centerCellY = Math.floor(y / cellSize);
    
    const nearbyEnemies = [];
    const checkedCells = new Set();
    
    // Check cells in radius
    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dy = -cellRadius; dy <= cellRadius; dy++) {
        const cellKey = `${centerCellX + dx},${centerCellY + dy}`;
        
        if (checkedCells.has(cellKey)) continue;
        checkedCells.add(cellKey);
        
        const cellEnemies = this.spatialGrid.get(cellKey);
        if (cellEnemies) {
          cellEnemies.forEach(enemy => {
            const distance = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
            if (distance <= radius) {
              nearbyEnemies.push(enemy);
            }
          });
        }
      }
    }
    
    return nearbyEnemies;
  }

  /**
   * Gets all active enemies
   * @returns {Array<BaseEnemy>} Active enemies
   */
  getActiveEnemies() {
    return this.enemies.getChildren().filter(e => e.active);
  }

  /**
   * Gets count of active enemies
   * @returns {number} Active enemy count
   */
  getActiveCount() {
    return this.getActiveEnemies().length;
  }

  /**
   * Gets enemy data for AI observation
   * @returns {Array<Object>} Enemy data
   */
  getEnemyData() {
    const player = this.scene.player;
    
    return this.getActiveEnemies().map(enemy => ({
      type: enemy.getData('type'),
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
      maxHP: enemy.maxHP,
      state: enemy.getState ? enemy.getState() : 'unknown',
      distance: player ? Phaser.Math.Distance.Between(
        enemy.x, enemy.y, player.x, player.y
      ) : Infinity,
      isAlive: enemy.isAlive ? enemy.isAlive() : enemy.hp > 0
    }));
  }

  /**
   * Removes an enemy from the game
   * @param {BaseEnemy} enemy - Enemy to remove
   */
  removeEnemy(enemy) {
    if (!enemy || !enemy.active) return;
    
    const type = enemy.getData('type');
    const scoreValue = enemy.getData('scoreValue') || 10;
    
    // Drop item
    if (this.scene.itemManager) {
      this.scene.itemManager.dropItem(enemy.x, enemy.y);
    }
    
    // Add score
    if (this.scene.score !== undefined) {
      this.scene.score += scoreValue;
    }
    
    // Emit score event
    this.scene.events?.emit('enemyDefeated', scoreValue);
    
    // Return to pool or destroy
    this.returnEnemyToPool(enemy);
  }

  /**
   * Returns an enemy to the object pool
   * @param {BaseEnemy} enemy - Enemy to pool
   */
  returnEnemyToPool(enemy) {
    const type = enemy.getData('type');
    const pool = this.enemyPools.get(type);
    
    if (pool && pool.length < this.config.maxPoolSize) {
      // Disable and add to pool
      enemy.setActive(false);
      enemy.setVisible(false);
      if (enemy.body) {
        enemy.body.enable = false;
      }
      pool.push(enemy);
    } else {
      // Pool full, destroy
      enemy.destroy();
    }
    
    // Remove from groups
    this.enemies.remove(enemy);
    const typeGroup = this.enemyGroups[type];
    if (typeGroup) {
      typeGroup.remove(enemy);
    }
  }

  /**
   * Clears all enemies
   */
  clear() {
    // Destroy all enemies
    this.enemies.clear(true, true);
    
    // Clear type-specific groups
    Object.values(this.enemyGroups).forEach(group => {
      group.clear(true, true);
    });
    
    // Clear pools
    this.enemyPools.forEach(pool => {
      pool.forEach(enemy => {
        if (enemy.active) {
          enemy.destroy();
        }
      });
      pool.length = 0;
    });
    
    // Reset state
    this.spawnedCount = 0;
    this.bossSpawned = false;
    this.spatialGrid.clear();
  }

  /**
   * Resets for a new level
   */
  reset() {
    this.clear();
    this.bossSpawned = false;
  }

  /**
   * Gets manager statistics
   * @returns {Object} Statistics
   */
  getStats() {
    return {
      activeEnemies: this.getActiveCount(),
      totalSpawned: this.spawnedCount,
      bossSpawned: this.bossSpawned,
      updateTime: this.updateTime,
      poolSizes: Object.fromEntries(
        Array.from(this.enemyPools.entries()).map(([type, pool]) => [type, pool.length])
      ),
      spatialGridCells: this.spatialGrid.size
    };
  }

  /**
   * Sets enemy type spawn weights
   * @param {Object} weights - Weights by type
   */
  setTypeWeights(weights) {
    this.typeWeights = { ...this.typeWeights, ...weights };
  }

  /**
   * Gets enemies of a specific type
   * @param {string} type - Enemy type
   * @returns {Array<BaseEnemy>} Enemies of that type
   */
  getEnemiesByType(type) {
    const group = this.enemyGroups[type];
    if (!group) return [];
    return group.getChildren().filter(e => e.active);
  }

  /**
   * Gets the boss if active
   * @returns {Boss|null} Active boss or null
   */
  getBoss() {
    const bosses = this.getEnemiesByType('boss');
    return bosses.length > 0 ? bosses[0] : null;
  }
}

export default EnemyManager;
