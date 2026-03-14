import { COMBAT, PHYSICS, ENEMY_STATES, COLORS } from '../constants.js';

/**
 * Base Enemy class that all enemy types extend from.
 * Provides common functionality for health, movement, and state management.
 */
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
    
    // Enemy stats
    this.enemyType = config.type || 'generic';
    this.maxHealth = config.health || COMBAT.enemies.goblin.health;
    this.health = this.maxHealth;
    this.damage = config.damage || COMBAT.enemies.goblin.damage;
    this.speed = config.speed || COMBAT.enemies.goblin.speed;
    this.attackRange = config.attackRange || COMBAT.enemies.goblin.attackRange;
    this.attackCooldown = config.attackCooldown || COMBAT.enemies.goblin.attackCooldown;
    
    // State
    this.state = ENEMY_STATES.IDLE;
    this.facing = 'left';
    this.lastAttackTime = 0;
    this.isInvulnerable = false;
    this.invulnerabilityDuration = 500;
    this.lastHurtTime = 0;
    
    // Patrol
    this.patrolStartX = x;
    this.patrolDistance = config.patrolDistance || 100;
    this.patrolDirection = 1;
    
    // Physics config
    this.setCollideWorldBounds(true);
    this.setBounce(0);
    this.setGravityY(PHYSICS.enemies.gravity);
    
    // Hitbox size
    this.body.setSize(config.width || 24, config.height || 32);
    
    // Detection
    this.detectionRange = config.detectionRange || 200;
    this.target = null;
    this.isAggro = false;
    
    // Death
    this.isDead = false;
    this.deathAnimationPlayed = false;
    
    // Item drop
    this.canDropItems = config.canDropItems !== false;
    
    // Health bar
    this.createHealthBar();
  }
  
  /**
   * Create health bar graphics
   */
  createHealthBar() {
    this.healthBarBg = this.scene.add.rectangle(
      this.x, this.y - this.body.height / 2 - 10,
      30, 4, 0x333333
    );
    this.healthBarBg.setOrigin(0.5, 0.5);
    this.healthBarBg.setDepth(10);
    
    this.healthBar = this.scene.add.rectangle(
      this.x, this.y - this.body.height / 2 - 10,
      30, 4, 0xFF0000
    );
    this.healthBar.setOrigin(0, 0.5);
    this.healthBar.setDepth(11);
    this.healthBar.x = this.healthBarBg.x - 15;
    
    this.healthBarVisible = true;
  }
  
  /**
   * Update health bar position and size
   */
  updateHealthBar() {
    if (!this.healthBarBg || !this.healthBar) return;
    
    const yPos = this.y - this.body.height / 2 - 10;
    this.healthBarBg.setPosition(this.x, yPos);
    
    const healthPercent = this.health / this.maxHealth;
    this.healthBar.setPosition(this.x - 15, yPos);
    this.healthBar.setScale(healthPercent, 1);
    
    // Hide if full health
    this.healthBarBg.setVisible(this.health < this.maxHealth);
    this.healthBar.setVisible(this.health < this.maxHealth);
  }
  
  /**
   * Take damage from player attack
   * @param {number} damage - Amount of damage
   * @param {object} knockback - Knockback force {x, y}
   * @returns {boolean} - True if enemy died
   */
  takeDamage(damage, knockback = { x: 0, y: 0 }) {
    if (this.isInvulnerable || this.isDead) return false;
    
    const now = Date.now();
    if (now - this.lastHurtTime < this.invulnerabilityDuration) return false;
    
    this.lastHurtTime = now;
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
    
    // Update health bar
    this.updateHealthBar();
    
    // Check for death
    if (this.health <= 0) {
      this.die();
      return true;
    }
    
    // Enter hurt state
    this.setState(ENEMY_STATES.HURT);
    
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
    
    // Emit event
    this.scene.events.emit('enemyKilled', this);
    
    // Hide health bar
    if (this.healthBarBg) this.healthBarBg.setVisible(false);
    if (this.healthBar) this.healthBar.setVisible(false);
    
    // Play death animation and destroy
    if (this.anims && this.anims.exists('death')) {
      this.play('death');
      this.once('animationcomplete', () => {
        this.destroy();
      });
    } else {
      // Fade out if no death animation
      this.scene.tweens.add({
        targets: this,
        alpha: 0,
        duration: 300,
        onComplete: () => {
          this.destroy();
        }
      });
    }
  }
  
  /**
   * Set enemy state
   * @param {string} newState - New state
   */
  setState(newState) {
    if (this.state === newState) return;
    this.state = newState;
  }
  
  /**
   * Check if player is in detection range
   * @param {Phaser.GameObjects.Sprite} player - Player sprite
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
   * Check if player is in attack range
   * @param {Phaser.GameObjects.Sprite} player - Player sprite
   * @returns {boolean}
   */
  canAttackPlayer(player) {
    if (!player || !player.active) return false;
    
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      player.x, player.y
    );
    
    return distance <= this.attackRange;
  }
  
  /**
   * Check if attack is off cooldown
   * @returns {boolean}
   */
  canAttack() {
    const now = Date.now();
    return now - this.lastAttackTime >= this.attackCooldown;
  }
  
  /**
   * Record attack time
   */
  recordAttack() {
    this.lastAttackTime = Date.now();
  }
  
  /**
   * Set target (player)
   * @param {Phaser.GameObjects.Sprite} target 
   */
  setTarget(target) {
    this.target = target;
  }
  
  /**
   * Update facing direction based on target or velocity
   */
  updateFacing() {
    if (this.target && this.target.active) {
      this.facing = this.target.x < this.x ? 'left' : 'right';
    } else if (this.body.velocity.x < -10) {
      this.facing = 'left';
    } else if (this.body.velocity.x > 10) {
      this.facing = 'right';
    }
    
    this.setFlipX(this.facing === 'left');
  }
  
  /**
   * Basic patrol behavior
   */
  patrol() {
    const distFromStart = this.x - this.patrolStartX;
    
    if (Math.abs(distFromStart) >= this.patrolDistance) {
      this.patrolDirection *= -1;
    }
    
    this.setVelocityX(this.speed * this.patrolDirection);
  }
  
  /**
   * Move towards target
   * @param {number} speed - Movement speed
   */
  moveTowardsTarget(speed = this.speed) {
    if (!this.target || !this.target.active) return;
    
    const direction = this.target.x < this.x ? -1 : 1;
    this.setVelocityX(speed * direction);
  }
  
  /**
   * Main update loop - called by scene
   * @param {number} time - Current time
   * @param {number} delta - Time since last update
   */
  update(time, delta) {
    if (this.isDead || !this.active) return;
    
    // Update health bar position
    this.updateHealthBar();
    
    // Update facing
    this.updateFacing();
    
    // Basic AI state machine
    if (this.target && this.canDetectPlayer(this.target)) {
      this.isAggro = true;
      
      if (this.canAttackPlayer(this.target)) {
        if (this.canAttack()) {
          this.setState(ENEMY_STATES.ATTACK);
        } else {
          this.setState(ENEMY_STATES.IDLE);
        }
      } else {
        this.setState(ENEMY_STATES.CHASE);
      }
    } else {
      this.isAggro = false;
      this.setState(ENEMY_STATES.PATROL);
    }
    
    // Execute state behavior
    this.executeState();
  }
  
  /**
   * Execute behavior based on current state
   * Override in subclasses for specific behaviors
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
        this.setVelocityX(0);
        this.attack();
        break;
      case ENEMY_STATES.HURT:
        // Brief stun
        this.setVelocityX(0);
        this.scene.time.delayedCall(300, () => {
          if (this.active && !this.isDead) {
            this.setState(ENEMY_STATES.IDLE);
          }
        });
        break;
    }
  }
  
  /**
   * Perform attack - override in subclasses
   */
  attack() {
    this.recordAttack();
  }
  
  /**
   * Clean up on destroy
   */
  destroy(fromScene) {
    if (this.healthBarBg) this.healthBarBg.destroy();
    if (this.healthBar) this.healthBar.destroy();
    
    super.destroy(fromScene);
  }
}
