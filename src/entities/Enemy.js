/**
 * Enemy - Base class for all enemy types
 * Provides common functionality: health, damage, AI state machine, patrol behavior
 */

import { COMBAT, ENEMY_STATES, COLORS } from '../constants.js';

export default class Enemy extends Phaser.Physics.Arcade.Sprite {
  /**
   * Create a new Enemy
   * @param {Phaser.Scene} scene - The scene this enemy belongs to
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {string} texture - Texture key
   * @param {object} config - Enemy configuration
   */
  constructor(scene, x, y, texture, config = {}) {
    super(scene, x, y, texture);
    
    // Add to scene and enable physics
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Store scene reference
    this.scene = scene;
    
    // Enemy properties
    this.enemyType = config.type || 'generic';
    this.maxHealth = config.health || 50;
    this.health = this.maxHealth;
    this.damage = config.damage || 10;
    this.speed = config.speed || 80;
    this.attackRange = config.attackRange || 40;
    this.attackCooldown = config.attackCooldown || 1000;
    this.detectionRange = config.detectionRange || 200;
    this.patrolDistance = config.patrolDistance || 100;
    
    // State
    this.state = ENEMY_STATES.IDLE;
    this.facing = 'right';
    this.isDead = false;
    this.isAggro = false;
    this.target = null;
    
    // Timers
    this.lastAttackTime = 0;
    this.stateTimer = 0;
    
    // Patrol
    this.patrolStartX = x;
    this.patrolDirection = 1;
    
    // Item drop configuration
    this.canDropItems = config.canDropItems !== false;
    
    // Physics config
    this.setCollideWorldBounds(true);
    this.setBounce(0);
    this.setGravityY(config.gravity !== undefined ? config.gravity : COMBAT.enemies[this.enemyType]?.gravity || 800);
    
    // Hitbox size
    this.body.setSize(config.width || 24, config.height || 28);
    this.body.setOffset(
      config.offsetX || 4,
      config.offsetY || 2
    );
    
    // Create health bar
    this.createHealthBar();
    
    // State machine timer
    this.aiUpdateInterval = 100; // ms
    this.lastAiUpdate = 0;
  }
  
  /**
   * Create health bar above enemy
   */
  createHealthBar() {
    const barWidth = 30;
    const barHeight = 4;
    
    // Background
    this.healthBarBg = this.scene.add.rectangle(
      this.x, this.y - 20,
      barWidth, barHeight,
      0x34495E
    );
    this.healthBarBg.setDepth(50);
    
    // Health fill
    this.healthBar = this.scene.add.rectangle(
      this.x - barWidth / 2, this.y - 20,
      barWidth, barHeight,
      0x2ECC71
    );
    this.healthBar.setOrigin(0, 0.5);
    this.healthBar.setDepth(51);
  }
  
  /**
   * Update health bar position and size
   */
  updateHealthBar() {
    if (!this.healthBarBg || !this.healthBar) return;
    
    const barWidth = 30;
    const healthPercent = this.health / this.maxHealth;
    
    this.healthBarBg.setPosition(this.x, this.y - 20);
    this.healthBar.setPosition(this.x - barWidth / 2, this.y - 20);
    this.healthBar.setScale(healthPercent, 1);
    
    // Change color based on health
    if (healthPercent > 0.5) {
      this.healthBar.setFillStyle(0x2ECC71); // Green
    } else if (healthPercent > 0.25) {
      this.healthBar.setFillStyle(0xF39C12); // Orange
    } else {
      this.healthBar.setFillStyle(0xE74C3C); // Red
    }
  }
  
  /**
   * Main update loop
   * @param {number} time - Current time
   * @param {number} delta - Time since last update
   */
  update(time, delta) {
    if (this.isDead || !this.active) return;
    
    // Update health bar position
    this.updateHealthBar();
    
    // Update facing
    this.updateFacing();
    
    // AI update (throttled)
    if (time - this.lastAiUpdate >= this.aiUpdateInterval) {
      this.lastAiUpdate = time;
      this.updateAI(time);
    }
    
    // Execute state behavior
    this.executeState();
  }
  
  /**
   * Update AI state machine
   * @param {number} time - Current time
   */
  updateAI(time) {
    // Check for player target
    this.target = this.findTarget();
    
    // State transitions
    if (this.target && this.canDetectPlayer(this.target)) {
      this.isAggro = true;
      
      if (this.canAttack()) {
        this.setState(ENEMY_STATES.ATTACK);
      } else {
        this.setState(ENEMY_STATES.CHASE);
      }
    } else {
      this.isAggro = false;
      this.setState(ENEMY_STATES.PATROL);
    }
  }
  
  /**
   * Find player target
   * @returns {Phaser.GameObjects.Sprite|null}
   */
  findTarget() {
    // Look for player in scene
    if (this.scene.player && this.scene.player.active && !this.scene.player.isDead) {
      return this.scene.player;
    }
    return null;
  }
  
  /**
   * Check if enemy can detect player
   * @param {Phaser.GameObjects.Sprite} player - Player object
   * @returns {boolean}
   */
  canDetectPlayer(player) {
    if (!player || !player.active) return false;
    
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      player.x, player.y
    );
    
    return distance <= this.detectionRange;
  }
  
  /**
   * Check if enemy can attack
   * @returns {boolean}
   */
  canAttack() {
    const now = Date.now();
    if (now - this.lastAttackTime < this.attackCooldown) return false;
    if (!this.target || !this.target.active) return false;
    
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      this.target.x, this.target.y
    );
    
    return distance <= this.attackRange;
  }
  
  /**
   * Record attack time
   */
  recordAttack() {
    this.lastAttackTime = Date.now();
  }
  
  /**
   * Set current state
   * @param {string} newState - New state
   */
  setState(newState) {
    if (this.state !== newState) {
      this.state = newState;
      this.onStateChange(newState);
    }
  }
  
  /**
   * Called when state changes
   * @param {string} newState - New state
   */
  onStateChange(newState) {
    // Override in subclasses for state-specific behavior
  }
  
  /**
   * Execute current state behavior
   * Override in subclasses for specific enemy behavior
   */
  executeState() {
    switch (this.state) {
      case ENEMY_STATES.IDLE:
        this.setVelocityX(0);
        break;
        
      case ENEMY_STATES.PATROL:
        this.patrol();
        break;
        
      case ENEMY_STATES.CHASE:
        this.moveTowardsTarget();
        break;
        
      case ENEMY_STATES.ATTACK:
        this.attack();
        break;
        
      case ENEMY_STATES.HURT:
        // Brief stun
        this.setVelocityX(0);
        break;
    }
  }
  
  /**
   * Patrol behavior - move back and forth
   */
  patrol() {
    const distFromStart = this.x - this.patrolStartX;
    
    if (Math.abs(distFromStart) >= this.patrolDistance) {
      this.patrolDirection *= -1;
    }
    
    this.setVelocityX(this.speed * this.patrolDirection);
  }
  
  /**
   * Move towards target (player)
   */
  moveTowardsTarget() {
    if (!this.target || !this.target.active) return;
    
    const direction = this.target.x < this.x ? -1 : 1;
    this.setVelocityX(this.speed * direction);
  }
  
  /**
   * Attack behavior - override in subclasses
   */
  attack() {
    // Base implementation: melee attack
    if (!this.canAttack()) return;
    
    this.recordAttack();
    
    // Create melee hitbox
    this.createAttackHitbox();
  }
  
  /**
   * Create attack hitbox - override in subclasses
   */
  createAttackHitbox() {
    const hitboxX = this.facing === 'right' ? this.x + 20 : this.x - 20;
    const hitboxY = this.y;
    
    this.attackHitbox = this.scene.add.rectangle(
      hitboxX, hitboxY,
      25, 25,
      0xff0000, 0.3
    );
    
    this.scene.physics.add.existing(this.attackHitbox);
    this.attackHitbox.body.setAllowGravity(false);
    
    // Store damage info
    this.attackHitbox.damage = this.damage;
    this.attackHitbox.knockback = { x: this.facing === 'right' ? 100 : -100, y: -50 };
    this.attackHitbox.owner = this;
    
    // Emit event for collision system
    this.scene.events.emit('enemyAttack', this.attackHitbox);
    
    // Auto destroy after short time
    this.scene.time.delayedCall(100, () => {
      this.destroyAttackHitbox();
    });
  }
  
  /**
   * Destroy attack hitbox
   */
  destroyAttackHitbox() {
    if (this.attackHitbox) {
      this.scene.events.emit('enemyAttackEnd', this.attackHitbox);
      this.attackHitbox.destroy();
      this.attackHitbox = null;
    }
  }
  
  /**
   * Update facing direction based on target or velocity
   */
  updateFacing() {
    if (this.target && this.isAggro) {
      this.facing = this.target.x < this.x ? 'left' : 'right';
    } else if (this.body.velocity.x !== 0) {
      this.facing = this.body.velocity.x > 0 ? 'right' : 'left';
    }
    
    this.setFlipX(this.facing === 'left');
  }
  
  /**
   * Take damage from player attack
   * @param {number} damage - Amount of damage
   * @param {object} knockback - Knockback force {x, y}
   * @returns {boolean} - True if enemy died
   */
  takeDamage(damage, knockback = { x: 0, y: 0 }) {
    if (this.isDead) return false;
    
    this.health -= damage;
    
    // Apply knockback
    if (knockback.x !== 0 || knockback.y !== 0) {
      this.setVelocity(knockback.x, knockback.y);
    }
    
    // Flash effect
    this.setTintFill(0xFFFFFF);
    this.scene.time.delayedCall(100, () => {
      if (this.active) {
        this.clearTint();
      }
    });
    
    // Check for death
    if (this.health <= 0) {
      this.die();
      return true;
    }
    
    // Enter hurt state
    this.setState(ENEMY_STATES.HURT);
    this.scene.time.delayedCall(300, () => {
      if (this.active && !this.isDead) {
        this.setState(ENEMY_STATES.IDLE);
      }
    });
    
    return false;
  }
  
  /**
   * Enemy death
   */
  die() {
    this.isDead = true;
    this.setState(ENEMY_STATES.DEATH);
    
    // Disable physics
    this.body.enable = false;
    
    // Hide health bar
    if (this.healthBarBg) this.healthBarBg.setVisible(false);
    if (this.healthBar) this.healthBar.setVisible(false);
    
    // Emit event
    this.scene.events.emit('enemyKilled', this);
    
    // Drop items
    if (this.canDropItems) {
      this.dropItem();
    }
    
    // Destroy after short delay
    this.scene.time.delayedCall(500, () => {
      this.destroy();
    });
  }
  
  /**
   * Drop an item on death
   */
  dropItem() {
    // 50% chance to drop something
    if (Math.random() > 0.5) return;
    
    const itemTypes = ['healthPotion', 'shurikenAmmo'];
    const randomType = itemTypes[Math.floor(Math.random() * itemTypes.length)];
    
    // Emit event for item system to handle
    this.scene.events.emit('enemyDropItem', this.x, this.y, randomType);
  }
  
  /**
   * Get state for AI observation
   * @returns {object} - Enemy state
   */
  getState() {
    return {
      type: this.enemyType,
      x: this.x,
      y: this.y,
      health: this.health,
      maxHealth: this.maxHealth,
      state: this.state,
      facing: this.facing,
      isAggro: this.isAggro,
      distanceToTarget: this.target ? Phaser.Math.Distance.Between(
        this.x, this.y,
        this.target.x, this.target.y
      ) : Infinity
    };
  }
  
  /**
   * Clean up on destroy
   */
  destroy(fromScene) {
    if (this.healthBarBg) {
      this.healthBarBg.destroy();
    }
    if (this.healthBar) {
      this.healthBar.destroy();
    }
    if (this.attackHitbox) {
      this.attackHitbox.destroy();
    }
    
    super.destroy(fromScene);
  }
  
  /**
   * Convert color number to hex string (utility)
   * @param {number} color - Color as number
   * @returns {string} - Hex color string
   */
  static colorToHex(color) {
    return '#' + color.toString(16).padStart(6, '0');
  }
}
