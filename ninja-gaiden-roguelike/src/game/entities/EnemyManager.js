import Phaser from 'phaser';
import { GameConfig } from '../config';
import { MeleeEnemy } from './MeleeEnemy';
import { RangedEnemy } from './RangedEnemy';
import { FlyingEnemy } from './FlyingEnemy';
import { Boss } from './Boss';

export class EnemyManager {
  constructor(scene) {
    this.scene = scene;
    this.enemies = this.scene.physics.add.group();
    this.enemyTypes = ['melee', 'ranged', 'flying'];
    
    // Object pooling for enemies
    this.enemyPools = {
      melee: [],
      ranged: [],
      flying: [],
      boss: []
    };
    this.maxPoolSize = 10;
    
    // Spatial partitioning for collision detection
    this.spatialGrid = new Map();
    this.gridCellSize = 100; // pixels
    
    // Performance tracking
    this.updateTime = 0;
    this.lastUpdateTime = 0;
  }

  /**
   * Get enemy from pool or create new one
   * @param {string} type - Enemy type
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @returns {Enemy} Enemy instance
   */
  getEnemyFromPool(type, x, y) {
    const pool = this.enemyPools[type];
    
    // Try to get from pool
    for (let i = 0; i < pool.length; i++) {
      const enemy = pool[i];
      if (!enemy.active) {
        // Reset and reuse enemy
        enemy.setPosition(x, y);
        enemy.setActive(true);
        enemy.setVisible(true);
        enemy.body.enable = true;
        
        // Reset enemy stats based on type
        this.resetEnemyStats(enemy, type);
        
        // Remove from pool
        pool.splice(i, 1);
        return enemy;
      }
    }
    
    // Create new enemy if pool is empty
    return this.createNewEnemy(type, x, y);
  }

  /**
   * Create a new enemy instance
   * @param {string} type - Enemy type
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @returns {Enemy} New enemy instance
   */
  createNewEnemy(type, x, y) {
    let enemy;
    
    switch (type) {
      case 'melee':
        enemy = new MeleeEnemy(this.scene, x, y);
        break;
      case 'ranged':
        enemy = new RangedEnemy(this.scene, x, y);
        break;
      case 'flying':
        enemy = new FlyingEnemy(this.scene, x, y);
        break;
      case 'boss':
        enemy = new Boss(this.scene, x, y);
        break;
      default:
        enemy = new MeleeEnemy(this.scene, x, y);
    }
    
    return enemy;
  }

  /**
   * Reset enemy stats when reused from pool
   * @param {Enemy} enemy - Enemy to reset
   * @param {string} type - Enemy type
   */
  resetEnemyStats(enemy, type) {
    // Reset health based on type
    const baseHP = {
      melee: 50,
      ranged: 30,
      flying: 25,
      boss: 200
    };
    
    enemy.hp = baseHP[type] || 50;
    enemy.isDead = false;
    enemy.isAttacking = false;
    enemy.attackCooldown = 0;
  }

  /**
   * Return enemy to pool when "destroyed"
   * @param {Enemy} enemy - Enemy to pool
   */
  returnEnemyToPool(enemy) {
    const type = enemy.getData('type');
    const pool = this.enemyPools[type];
    
    if (pool && pool.length < this.maxPoolSize) {
      // Disable enemy but keep in memory
      enemy.setActive(false);
      enemy.setVisible(false);
      enemy.body.enable = false;
      
      // Add to pool
      pool.push(enemy);
    } else {
      // Pool is full, actually destroy
      enemy.destroy();
    }
  }

  /**
   * Update spatial grid for collision detection
   */
  updateSpatialGrid() {
    // Clear grid
    this.spatialGrid.clear();
    
    // Add enemies to grid
    const activeEnemies = this.enemies.getChildren().filter(e => e.active);
    
    activeEnemies.forEach(enemy => {
      const cellX = Math.floor(enemy.x / this.gridCellSize);
      const cellY = Math.floor(enemy.y / this.gridCellSize);
      const cellKey = `${cellX},${cellY}`;
      
      if (!this.spatialGrid.has(cellKey)) {
        this.spatialGrid.set(cellKey, []);
      }
      this.spatialGrid.get(cellKey).push(enemy);
    });
  }

  /**
   * Get enemies near a position using spatial grid
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} radius - Search radius
   * @returns {Array} Array of nearby enemies
   */
  getEnemiesNearPosition(x, y, radius) {
    const cellRadius = Math.ceil(radius / this.gridCellSize);
    const centerCellX = Math.floor(x / this.gridCellSize);
    const centerCellY = Math.floor(y / this.gridCellSize);
    
    const nearbyEnemies = [];
    
    // Check cells in radius
    for (let dx = -cellRadius; dx <= cellRadius; dx++) {
      for (let dy = -cellRadius; dy <= cellRadius; dy++) {
        const cellKey = `${centerCellX + dx},${centerCellY + dy}`;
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
   * Optimized update with object pooling and spatial partitioning
   * @param {number} delta - Time since last update
   */
  update(delta) {
    const startTime = performance.now();
    
    // Update spatial grid (every 5 frames for performance)
    if (this.scene.frameCount % 5 === 0) {
      this.updateSpatialGrid();
    }
    
    // Get active enemies
    const activeEnemies = this.enemies.getChildren().filter(e => e.active);
    
    // Update enemies with distance culling
    const player = this.scene.player;
    const maxUpdateDistance = 800; // Don't update enemies far from player
    
    activeEnemies.forEach(enemy => {
      // Distance culling - skip update if too far
      const distance = Phaser.Math.Distance.Between(
        player.x, player.y, enemy.x, enemy.y
      );
      
      if (distance < maxUpdateDistance) {
        enemy.update(delta);
      }
    });
    
    this.updateTime = performance.now() - startTime;
  }

  spawnEnemies(level) {
    // Determine number of enemies based on level
    const baseCount = Math.min(3 + Math.floor(level * 0.5), GameConfig.enemies.maxPerLevel);
    const isBossLevel = level % GameConfig.level.bossInterval === 0;
    
    // Spawn regular enemies
    const enemyCount = isBossLevel ? Math.floor(baseCount * 0.5) : baseCount;
    
    for (let i = 0; i < enemyCount; i++) {
      this.spawnRandomEnemy();
    }
    
    // Spawn boss if it's a boss level
    if (isBossLevel) {
      this.spawnBoss();
    }
  }

  spawnRandomEnemy() {
    const type = this.enemyTypes[Math.floor(Math.random() * this.enemyTypes.length)];
    
    // Find valid spawn position
    const spawnPos = this.findSpawnPosition(type);
    
    if (!spawnPos) return;
    
    // Get enemy from pool or create new one
    let enemy = this.getEnemyFromPool(type, spawnPos.x, spawnPos.y);
    
    if (enemy) {
      this.enemies.add(enemy);
      this.setupEnemyCollisions(enemy);
    }
  }

  spawnBoss() {
    const spawnPos = this.findSpawnPosition('boss');
    
    if (!spawnPos) return;
    
    const boss = new Boss(this.scene, spawnPos.x, spawnPos.y);
    this.enemies.add(boss);
    this.setupEnemyCollisions(boss);
    
    // Boss entrance effect
    this.scene.cameras.main.shake(500, 0.01);
  }

  findSpawnPosition(type) {
    const platforms = this.scene.platforms?.getChildren() || [];
    
    if (platforms.length === 0) return null;
    
    // Find a valid platform for the enemy
    const validPlatforms = platforms.filter(p => {
      // Don't spawn too close to player
      const distToPlayer = Phaser.Math.Distance.Between(
        p.x, p.y,
        this.scene.player.x, this.scene.player.y
      );
      return distToPlayer > 200;
    });
    
    if (validPlatforms.length === 0) return null;
    
    // Pick random platform
    const platform = validPlatforms[Math.floor(Math.random() * validPlatforms.length)];
    
    let x = platform.x + (Math.random() - 0.5) * platform.width * 0.8;
    let y = platform.y - 40;
    
    // Flying enemies spawn higher
    if (type === 'flying') {
      y = platform.y - 100 - Math.random() * 100;
    }
    
    // Boss spawns in center of a larger platform
    if (type === 'boss') {
      const largePlatforms = platforms.filter(p => p.width > 200);
      if (largePlatforms.length > 0) {
        const bossPlatform = largePlatforms[Math.floor(Math.random() * largePlatforms.length)];
        x = bossPlatform.x;
        y = bossPlatform.y - 60;
      }
    }
    
    return { x, y };
  }

  setupEnemyCollisions(enemy) {
    // Collide with platforms
    this.scene.physics.add.collider(enemy, this.scene.platforms);
    
    // Collide with player (damage)
    this.scene.physics.add.overlap(enemy, this.scene.player, this.onEnemyPlayerOverlap, null, this);
  }

  onEnemyPlayerOverlap(enemy, player) {
    if (player.isInvulnerable) return;
    
    // Melee enemies deal contact damage
    if (enemy.getData('contactDamage')) {
      player.takeDamage(enemy.getData('contactDamage'));
    }
  }

  getActiveEnemies() {
    return this.enemies.getChildren().filter(e => e.active);
  }

  getActiveCount() {
    return this.getActiveEnemies().length;
  }

  getEnemyData() {
    return this.getActiveEnemies().map(enemy => ({
      id: enemy.getData('id'),
      type: enemy.getData('type'),
      x: enemy.x,
      y: enemy.y,
      hp: enemy.hp,
      distance: Phaser.Math.Distance.Between(
        enemy.x, enemy.y,
        this.scene.player.x, this.scene.player.y
      )
    }));
  }

  removeEnemy(enemy) {
    // Drop items
    this.scene.itemManager?.dropItem(enemy.x, enemy.y);
    
    // Add score
    this.scene.score += enemy.getData('scoreValue') || 10;
    
    // Remove from group
    this.enemies.remove(enemy, true, true);
  }

  clear() {
    this.enemies.clear(true, true);
  }
}
