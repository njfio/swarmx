/**
 * BaseEnemy.js
 * Abstract base class for all enemy types
 * Provides common state machine, combat, and detection functionality
 */

import Phaser from 'phaser';

/**
 * Base Enemy Class - Abstract base for all enemy types
 * @extends Phaser.Physics.Arcade.Sprite
 */
export class BaseEnemy extends Phaser.Physics.Arcade.Sprite {
  /**
   * State constants for the enemy state machine
   * @static
   */
  static States = {
    IDLE: 'idle',
    CHASE: 'chase',
    ATTACK: 'attack',
    RETREAT: 'retreat',
    DEAD: 'dead'
  };

  /**
   * Enemy type constants
   * @static
   */
  static Types = {
    MELEE: 'melee',
    RANGED: 'ranged',
    FLYING: 'flying',
    BOSS: 'boss'
  };

  /**
   * @param {Phaser.Scene} scene - The game scene
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @param {string} texture - Texture key for sprite
   * @param {Object} config - Enemy configuration
   * @param {number} config.hp - Health points
   * @param {number} config.damage - Attack damage
   * @param {number} config.speed - Movement speed
   * @param {number} config.attackRange - Attack range in pixels
   * @param {number} config.attackRate - Attack cooldown in ms
   * @param {number} config.detectionRange - Player detection range
   * @param {number} config.scoreValue - Score value on death
   * @param {number} config.contactDamage - Contact damage amount
   * @param {string} config.type - Enemy type identifier
   * @param {number} config.frameWidth - Frame width for animations
   * @param {number} config.frameHeight - Frame height for animations
   */
  constructor(scene, x, y, texture, config = {}) {
    super(scene, x, y, texture);
    
    // Add to scene and enable physics
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Core stats with defaults
    this.hp = config.hp || 50;
    this.maxHP = config.maxHP || this.hp;
    this.damage = config.damage || 10;
    this.speed = config.speed || 80;
    this.attackRange = config.attackRange || 40;
    this.attackRate = config.attackRate || 1000;
    this.detectionRange = config.detectionRange || 250;
    this.scoreValue = config.scoreValue || 10;
    this.contactDamage = config.contactDamage || this.damage;
    this.enemyType = config.type || BaseEnemy.Types.MELEE;
    
    // Animation frame config
    this.frameWidth = config.frameWidth || 32;
    this.frameHeight = config.frameHeight || 48;
    
    // Cooldowns
    this.attackCooldown = 0;
    this.hitStunDuration = 0;
    this.hitStunThreshold = 200; // ms of stun when hit
    
    // AI state machine
    this.state = BaseEnemy.States.IDLE;
    this.previousState = null;
    this.stateTimer = 0;
    
    // Movement direction
    this.facing = 1; // 1 = right, -1 = left
    
    // Patrol behavior
    this.patrolDirection = Math.random() > 0.5 ? 1 : -1;
    this.patrolTimer = 0;
    this.patrolDuration = 2000 + Math.random() * 2000;
    
    // Physics configuration
    if (this.setCollideWorldBounds) this.setCollideWorldBounds(true);
    if (this.setBounce) this.setBounce(0);
    
    // Set data for external systems
    this.setData('type', this.enemyType);
    this.setData('contactDamage', this.contactDamage);
    this.setData('scoreValue', this.scoreValue);
    this.setData('isEnemy', true);
    
    // Create animations (to be implemented by subclasses)
    // Use defensive check to handle mocked environments
    if (typeof this.createAnimations === 'function') {
      this.createAnimations();
    }
    
    // Initial state
    this.playIdleAnimation();
  }

  /**
   * Creates animations for the enemy
   * Should be overridden by subclasses
   * @abstract
   */
  createAnimations() {
    // Base implementation creates placeholder animations
    const anims = this.scene.anims;
    const textureKey = this.texture.key;
    
    // Create basic animations if they don't exist
    if (!anims.exists(`${this.enemyType}_idle`)) {
      anims.create({
        key: `${this.enemyType}_idle`,
        frames: [{ key: textureKey, frame: 0 }],
        frameRate: 8,
        repeat: -1
      });
    }
    
    if (!anims.exists(`${this.enemyType}_walk`)) {
      anims.create({
        key: `${this.enemyType}_walk`,
        frames: [{ key: textureKey, frame: 0 }],
        frameRate: 10,
        repeat: -1
      });
    }
    
    if (!anims.exists(`${this.enemyType}_attack`)) {
      anims.create({
        key: `${this.enemyType}_attack`,
        frames: [{ key: textureKey, frame: 0 }],
        frameRate: 12,
        repeat: 0
      });
    }
    
    if (!anims.exists(`${this.enemyType}_death`)) {
      anims.create({
        key: `${this.enemyType}_death`,
        frames: [{ key: textureKey, frame: 0 }],
        frameRate: 8,
        repeat: 0
      });
    }
  }

  /**
   * Main update loop called each frame
   * @param {number} delta - Time since last frame in ms
   */
  update(delta) {
    if (!this.active || this.state === BaseEnemy.States.DEAD) return;
    
    // Update timers
    this.updateTimers(delta);
    
    // Check for hit stun
    if (this.hitStunDuration > 0) {
      return; // Skip update during hit stun
    }
    
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    const distance = this.calculateDistanceToPlayer();
    
    // Update state machine
    this.updateState();
    
    // Execute current state behavior
    this.executeState(delta, player, distance);
    
    // Update facing direction
    this.updateFacing(player);
  }

  /**
   * Updates all cooldowns and timers
   * @param {number} delta - Time since last frame in ms
   */
  updateTimers(delta) {
    // Attack cooldown
    if (this.attackCooldown > 0) {
      this.attackCooldown -= delta;
    }
    
    // Hit stun duration
    if (this.hitStunDuration > 0) {
      this.hitStunDuration -= delta;
    }
    
    // State timer
    this.stateTimer += delta;
    
    // Patrol timer
    this.patrolTimer += delta;
    if (this.patrolTimer >= this.patrolDuration) {
      this.patrolTimer = 0;
      this.patrolDirection *= -1;
    }
  }

  /**
   * Gets the player reference from the scene
   * @returns {Phaser.GameObjects.Sprite|null} Player sprite or null
   */
  getPlayer() {
    return this.scene?.player || null;
  }

  /**
   * Updates the enemy state based on conditions
   * Can be overridden by subclasses for custom state transitions
   */
  updateState() {
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    const distance = this.calculateDistanceToPlayer();
    
    // Dead state is terminal
    if (this.state === BaseEnemy.States.DEAD) return;
    
    // State transition logic
    if (this.isInAttackRange(distance)) {
      this.transitionToState(BaseEnemy.States.ATTACK);
    } else if (this.isInDetectionRange(distance)) {
      this.transitionToState(BaseEnemy.States.CHASE);
    } else {
      this.transitionToState(BaseEnemy.States.IDLE);
    }
  }

  /**
   * Transitions to a new state
   * @param {string} newState - The state to transition to
   */
  transitionToState(newState) {
    if (this.state === newState) return;
    
    // Exit current state
    this.onExitState(this.state);
    
    // Store previous state
    this.previousState = this.state;
    this.stateTimer = 0;
    
    // Enter new state
    this.state = newState;
    this.onEnterState(newState);
    
    // Play appropriate animation
    this.playStateAnimation(newState);
  }

  /**
   * Called when entering a new state
   * Override for state-specific initialization
   * @param {string} state - The state being entered
   */
  onEnterState(state) {
    switch (state) {
      case BaseEnemy.States.IDLE:
        this.setVelocityX(0);
        break;
      case BaseEnemy.States.ATTACK:
        this.setVelocityX(0);
        break;
      case BaseEnemy.States.CHASE:
        // Reset patrol direction toward player
        const player = this.getPlayer();
        if (player) {
          this.patrolDirection = player.x > this.x ? 1 : -1;
        }
        break;
    }
  }

  /**
   * Called when exiting a state
   * Override for state-specific cleanup
   * @param {string} state - The state being exited
   */
  onExitState(state) {
    // Subclasses can override for custom behavior
  }

  /**
   * Executes the current state's behavior
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  executeState(delta, player, distance) {
    switch (this.state) {
      case BaseEnemy.States.IDLE:
        this.updateIdle(delta, player, distance);
        break;
      case BaseEnemy.States.CHASE:
        this.updateChase(delta, player, distance);
        break;
      case BaseEnemy.States.ATTACK:
        this.updateAttack(delta, player, distance);
        break;
      case BaseEnemy.States.RETREAT:
        this.updateRetreat(delta, player, distance);
        break;
      case BaseEnemy.States.DEAD:
        // Dead state - no updates
        break;
    }
  }

  /**
   * IDLE state behavior - patrol and wait for player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateIdle(delta, player, distance) {
    // Simple patrol behavior when idle
    if (this.body.touching.down) {
      const patrolSpeed = this.speed * 0.3;
      this.setVelocityX(this.patrolDirection * patrolSpeed);
    }
  }

  /**
   * CHASE state behavior - pursue player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateChase(delta, player, distance) {
    // Move towards player
    const direction = player.x < this.x ? -1 : 1;
    this.setVelocityX(direction * this.speed);
  }

  /**
   * ATTACK state behavior - attack player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateAttack(delta, player, distance) {
    // Stop moving while attacking
    this.setVelocityX(0);
    
    // Attack if cooldown is ready
    if (this.attackCooldown <= 0) {
      this.attack();
    }
  }

  /**
   * RETREAT state behavior - back away from player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateRetreat(delta, player, distance) {
    // Move away from player
    const direction = player.x < this.x ? 1 : -1;
    this.setVelocityX(direction * this.speed);
  }

  /**
   * Plays the appropriate animation for the current state
   * @param {string} state - The current state
   */
  playStateAnimation(state) {
    const animationKey = `${this.enemyType}_${this.getAnimationSuffix(state)}`;
    
    if (this.anims && this.anims.exists(animationKey)) {
      this.play(animationKey);
    }
  }

  /**
   * Gets the animation suffix for a state
   * @param {string} state - The state
   * @returns {string} Animation suffix
   */
  getAnimationSuffix(state) {
    const suffixMap = {
      [BaseEnemy.States.IDLE]: 'idle',
      [BaseEnemy.States.CHASE]: 'walk',
      [BaseEnemy.States.ATTACK]: 'attack',
      [BaseEnemy.States.RETREAT]: 'walk',
      [BaseEnemy.States.DEAD]: 'death'
    };
    return suffixMap[state] || 'idle';
  }

  /**
   * Plays the idle animation
   */
  playIdleAnimation() {
    this.playStateAnimation(BaseEnemy.States.IDLE);
  }

  /**
   * Calculates distance to the player
   * @returns {number} Distance in pixels
   */
  calculateDistanceToPlayer() {
    const player = this.getPlayer();
    if (!player) return Infinity;
    
    return Phaser.Math.Distance.Between(this.x, this.y, player.x, player.y);
  }

  /**
   * Checks if player is within detection range
   * @param {number} distance - Distance to player (optional, will calculate if not provided)
   * @returns {boolean} True if player is in detection range
   */
  isInDetectionRange(distance = null) {
    if (distance === null) {
      distance = this.calculateDistanceToPlayer();
    }
    return distance < this.detectionRange;
  }

  /**
   * Checks if player is within attack range
   * @param {number} distance - Distance to player (optional, will calculate if not provided)
   * @returns {boolean} True if player is in attack range
   */
  isInAttackRange(distance = null) {
    if (distance === null) {
      distance = this.calculateDistanceToPlayer();
    }
    return distance < this.attackRange;
  }

  /**
   * Updates the facing direction toward the player
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   */
  updateFacing(player) {
    if (!player) return;
    
    if (player.x < this.x) {
      this.setFlipX(true);
      this.facing = -1;
    } else {
      this.setFlipX(false);
      this.facing = 1;
    }
  }

  /**
   * Executes an attack
   * Can be overridden by subclasses for custom attack behavior
   */
  attack() {
    if (this.attackCooldown > 0) return;
    
    this.attackCooldown = this.attackRate;
    
    const player = this.getPlayer();
    if (!player) return;
    
    // Check if player is in range
    if (this.isInAttackRange()) {
      this.dealDamageToPlayer(player);
    }
  }

  /**
   * Deals damage to the player
   * @param {Phaser.GameObjects.Sprite} player - Player to damage
   * @param {number} damage - Damage amount (defaults to this.damage)
   */
  dealDamageToPlayer(player, damage = null) {
    const damageAmount = damage !== null ? damage : this.damage;
    
    if (player && typeof player.takeDamage === 'function') {
      player.takeDamage(damageAmount);
    }
  }

  /**
   * Handles taking damage
   * @param {number} amount - Damage amount
   * @returns {boolean} True if damage was applied
   */
  takeDamage(amount) {
    if (this.state === BaseEnemy.States.DEAD) return false;
    
    // Validate damage amount
    if (amount <= 0) return false;
    
    this.hp -= amount;
    
    // Apply hit stun
    this.hitStunDuration = this.hitStunThreshold;
    
    // Flash white effect
    this.flashWhite();
    
    // Check for death
    if (this.hp <= 0) {
      this.die();
    }
    
    return true;
  }

  /**
   * Creates a white flash effect when taking damage
   */
  flashWhite() {
    this.setTint(0xffffff);
    this.scene.time.delayedCall(100, () => {
      if (this.active && this.state !== BaseEnemy.States.DEAD) {
        this.clearTint();
      }
    });
  }

  /**
   * Handles enemy death
   */
  die() {
    if (this.state === BaseEnemy.States.DEAD) return;
    
    this.transitionToState(BaseEnemy.States.DEAD);
    
    // Disable physics
    if (this.body) {
      this.body.enable = false;
    }
    
    // Emit death event
    this.emit('death', this);
    
    // Play death animation
    this.playStateAnimation(BaseEnemy.States.DEAD);
    
    // Remove after animation or delay
    this.once('animationcomplete', (animation) => {
      if (animation.key === `${this.enemyType}_death`) {
        this.onDeathComplete();
      }
    });
    
    // Fallback removal after delay
    this.scene.time.delayedCall(1000, () => {
      if (this.active) {
        this.onDeathComplete();
      }
    });
  }

  /**
   * Called when death animation completes
   */
  onDeathComplete() {
    if (this.scene && this.scene.enemyManager) {
      this.scene.enemyManager.removeEnemy(this);
    } else if (this.scene) {
      // Fallback: emit score event and destroy
      this.scene.events?.emit('enemyDefeated', this.getData('scoreValue') || 10);
      this.destroy();
    }
  }

  /**
   * Resets the enemy for reuse from object pool
   * @param {number} x - New X position
   * @param {number} y - New Y position
   */
  reset(x, y) {
    this.setPosition(x, y);
    this.setActive(true);
    this.setVisible(true);
    
    if (this.body) {
      this.body.enable = true;
      this.body.setVelocity(0, 0);
    }
    
    // Reset stats
    this.hp = this.maxHP;
    this.attackCooldown = 0;
    this.hitStunDuration = 0;
    this.state = BaseEnemy.States.IDLE;
    this.previousState = null;
    this.stateTimer = 0;
    this.patrolTimer = 0;
    this.patrolDirection = Math.random() > 0.5 ? 1 : -1;
    
    // Clear any active effects
    this.clearTint();
    
    // Play idle animation
    this.playIdleAnimation();
  }

  /**
   * Clean up when destroyed
   */
  destroy() {
    // Remove any pending timers
    if (this.scene && this.scene.time) {
      this.scene.time.removeAllEvents(this);
    }
    
    super.destroy();
  }

  /**
   * Gets the current state
   * @returns {string} Current state
   */
  getState() {
    return this.state;
  }

  /**
   * Gets the health percentage
   * @returns {number} Health percentage (0-1)
   */
  getHealthPercent() {
    return this.hp / this.maxHP;
  }

  /**
   * Checks if the enemy is alive
   * @returns {boolean} True if alive
   */
  isAlive() {
    return this.state !== BaseEnemy.States.DEAD && this.hp > 0;
  }

  /**
   * Gets enemy info for AI/observation
   * @returns {Object} Enemy info
   */
  getInfo() {
    return {
      type: this.enemyType,
      x: this.x,
      y: this.y,
      hp: this.hp,
      maxHP: this.maxHP,
      state: this.state,
      facing: this.facing,
      distance: this.calculateDistanceToPlayer(),
      attackCooldown: this.attackCooldown,
      isAlive: this.isAlive()
    };
  }
}

export default BaseEnemy;
