/**
 * Skeleton - Ranged enemy that throws bone projectiles
 * Stays at distance and attacks with thrown bones
 * Has moderate health and slow movement speed
 */

import Enemy from './Enemy.js';
import Bone, { BonePool } from './Bone.js';
import { COMBAT, ENEMY_STATES, COLORS, ANIMATIONS } from '../constants.js';

export default class Skeleton extends Enemy {
  /**
   * Create a new Skeleton
   * @param {Phaser.Scene} scene - The scene this enemy belongs to
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {object} config - Optional configuration overrides
   */
  constructor(scene, x, y, config = {}) {
    // Create texture if it doesn't exist
    if (!scene.textures.exists('skeleton')) {
      Skeleton.createTextures(scene);
    }
    
    const skeletonConfig = {
      type: 'skeleton',
      health: config.health || COMBAT.enemies.skeleton.health,
      damage: config.damage || COMBAT.enemies.skeleton.damage,
      speed: config.speed || COMBAT.enemies.skeleton.speed,
      attackRange: config.attackRange || COMBAT.enemies.skeleton.attackRange,
      attackCooldown: config.attackCooldown || COMBAT.enemies.skeleton.attackCooldown,
      detectionRange: config.detectionRange || 350,
      patrolDistance: config.patrolDistance || 80,
      width: 22,
      height: 32,
      canDropItems: config.canDropItems !== false,
      ...config
    };
    
    super(scene, x, y, 'skeleton', skeletonConfig);
    
    // Skeleton-specific properties
    this.projectileSpeed = config.projectileSpeed || COMBAT.enemies.skeleton.projectileSpeed;
    this.projectileDamage = config.projectileDamage || COMBAT.enemies.skeleton.projectileDamage;
    this.preferredDistance = config.preferredDistance || 150; // Keep this distance from player
    this.retreatThreshold = config.retreatThreshold || 80; // Start retreating if too close
    this.attackWindUp = 400; // ms before throwing
    this.isWindingUp = false;
    this.windUpTimer = null;
    
    // Bone projectile pool
    this.bonePool = new BonePool(scene, 5, {
      damage: this.projectileDamage,
      speed: this.projectileSpeed,
      owner: this
    });
    
    // Attack animation
    this.throwFrameIndex = 0;
    
    // Setup animations
    this.setupAnimations();
  }
  
  /**
   * Create skeleton textures using Canvas API
   * @param {Phaser.Scene} scene - The scene to create textures in
   */
  static createTextures(scene) {
    const size = 32;
    const frames = 8;
    
    // Create sprite sheet
    const canvas = document.createElement('canvas');
    canvas.width = size * frames;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    // Draw different animation frames
    for (let i = 0; i < frames; i++) {
      const offsetX = i * size;
      ctx.clearRect(offsetX, 0, size, size);
      
      const bobOffset = Math.sin(i * Math.PI / 2) * 1;
      const colors = COLORS.skeleton;
      
      // Skull (head)
      ctx.fillStyle = Skeleton.colorToHex(colors.primary);
      ctx.beginPath();
      ctx.arc(offsetX + 16, 8 + bobOffset, 6, 0, Math.PI * 2);
      ctx.fill();
      
      // Eye sockets
      ctx.fillStyle = Skeleton.colorToHex(colors.eyes);
      ctx.fillRect(offsetX + 12, 7 + bobOffset, 3, 3);
      ctx.fillRect(offsetX + 17, 7 + bobOffset, 3, 3);
      
      // Jaw
      ctx.fillStyle = Skeleton.colorToHex(colors.secondary);
      ctx.fillRect(offsetX + 13, 12 + bobOffset, 6, 2);
      
      // Spine/ribcage
      ctx.fillStyle = Skeleton.colorToHex(colors.primary);
      // Vertical spine
      ctx.fillRect(offsetX + 15, 14 + bobOffset, 2, 12);
      // Ribs
      for (let r = 0; r < 3; r++) {
        ctx.fillRect(offsetX + 10, 16 + (r * 3) + bobOffset, 12, 1);
      }
      
      // Arms with animation
      const armSwing = Math.sin(i * Math.PI / 2) * 3;
      
      // Left arm
      ctx.fillStyle = Skeleton.colorToHex(colors.primary);
      ctx.save();
      ctx.translate(offsetX + 10, 16 + bobOffset);
      ctx.rotate((-20 + armSwing) * Math.PI / 180);
      ctx.fillRect(0, 0, 2, 8);
      ctx.fillRect(-1, 7, 4, 3); // Hand
      ctx.restore();
      
      // Right arm (holding bone or throwing)
      const throwAngle = i < 4 ? 0 : (i - 4) * -15; // Arm raises during throw frames
      ctx.save();
      ctx.translate(offsetX + 22, 16 + bobOffset);
      ctx.rotate((20 - armSwing + throwAngle) * Math.PI / 180);
      ctx.fillRect(-2, 0, 2, 8);
      ctx.fillRect(-3, 7, 4, 3); // Hand
      
      // Bone in hand (visible in certain frames)
      if (i >= 2 && i <= 5) {
        ctx.fillStyle = Skeleton.colorToHex(colors.bone);
        ctx.fillRect(-4, 0, 6, 2);
      }
      ctx.restore();
      
      // Pelvis
      ctx.fillStyle = Skeleton.colorToHex(colors.secondary);
      ctx.fillRect(offsetX + 12, 26 + bobOffset, 8, 2);
      
      // Legs with walking animation
      const legSwing = Math.sin(i * Math.PI / 2) * 2;
      ctx.fillStyle = Skeleton.colorToHex(colors.primary);
      
      // Left leg
      ctx.save();
      ctx.translate(offsetX + 13, 28 + bobOffset);
      ctx.rotate((legSwing) * Math.PI / 180);
      ctx.fillRect(0, 0, 2, 4);
      ctx.restore();
      
      // Right leg
      ctx.save();
      ctx.translate(offsetX + 19, 28 + bobOffset);
      ctx.rotate((-legSwing) * Math.PI / 180);
      ctx.fillRect(-2, 0, 2, 4);
      ctx.restore();
    }
    
    scene.textures.addSpriteSheet('skeleton', canvas, {
      frameWidth: size,
      frameHeight: size
    });
    
    // Create death animation
    const deathCanvas = document.createElement('canvas');
    deathCanvas.width = size * 6;
    deathCanvas.height = size;
    const deathCtx = deathCanvas.getContext('2d');
    
    for (let i = 0; i < 6; i++) {
      const offsetX = i * size;
      deathCtx.clearRect(offsetX, 0, size, size);
      
      const collapse = i * 3;
      const scatter = i * 2;
      const alpha = 1 - (i * 0.15);
      deathCtx.globalAlpha = alpha;
      
      const colors = COLORS.skeleton;
      
      // Scattering bones
      deathCtx.fillStyle = Skeleton.colorToHex(colors.primary);
      
      // Skull falling
      deathCtx.beginPath();
      deathCtx.arc(offsetX + 16 + (scatter * 0.5), 10 + collapse, 6 - (i * 0.5), 0, Math.PI * 2);
      deathCtx.fill();
      
      // Ribs scattering
      for (let r = 0; r < 3 - Math.floor(i / 2); r++) {
        deathCtx.fillRect(
          offsetX + 8 - scatter + (r * 2),
          18 + collapse + (r * 2),
          8 - i,
          1
        );
      }
      
      // Legs
      deathCtx.fillRect(offsetX + 10 - scatter, 26 + collapse, 2, 4);
      deathCtx.fillRect(offsetX + 20 + scatter, 28 + collapse, 2, 4);
      
      // Arms
      deathCtx.fillRect(offsetX + 6 - scatter, 20 + collapse, 2, 6);
      deathCtx.fillRect(offsetX + 24 + scatter, 22 + collapse, 2, 6);
      
      deathCtx.globalAlpha = 1;
    }
    
    scene.textures.addSpriteSheet('skeleton_death', deathCanvas, {
      frameWidth: size,
      frameHeight: size
    });
  }
  
  /**
   * Convert color number to hex string
   * @param {number} color - Color as number
   * @returns {string} - Hex color string
   */
  static colorToHex(color) {
    return '#' + color.toString(16).padStart(6, '0');
  }
  
  /**
   * Setup animations for skeleton
   */
  setupAnimations() {
    const anims = this.scene.anims;
    
    // Idle animation
    if (!anims.exists('skeleton_idle')) {
      anims.create({
        key: 'skeleton_idle',
        frames: anims.generateFrameNumbers('skeleton', { start: 0, end: 3 }),
        frameRate: 6,
        repeat: -1
      });
    }
    
    // Walk animation
    if (!anims.exists('skeleton_walk')) {
      anims.create({
        key: 'skeleton_walk',
        frames: anims.generateFrameNumbers('skeleton', { start: 0, end: 7 }),
        frameRate: 8,
        repeat: -1
      });
    }
    
    // Attack/throw animation
    if (!anims.exists('skeleton_attack')) {
      anims.create({
        key: 'skeleton_attack',
        frames: anims.generateFrameNumbers('skeleton', { start: 2, end: 7 }),
        frameRate: 12,
        repeat: 0
      });
    }
    
    // Hurt animation
    if (!anims.exists('skeleton_hurt')) {
      anims.create({
        key: 'skeleton_hurt',
        frames: anims.generateFrameNumbers('skeleton', { start: 0, end: 2 }),
        frameRate: 12,
        repeat: 2
      });
    }
    
    // Death animation
    if (!anims.exists('skeleton_death')) {
      anims.create({
        key: 'skeleton_death',
        frames: anims.generateFrameNumbers('skeleton_death', { start: 0, end: 5 }),
        frameRate: 10,
        repeat: 0
      });
    }
  }
  
  /**
   * Override updateAI for skeleton-specific behavior
   * @param {number} time - Current time
   */
  updateAI(time) {
    // Update bone pool
    this.bonePool.update(time, 0);
    
    // Find target
    this.target = this.findTarget();
    
    if (this.target && this.canDetectPlayer(this.target)) {
      this.isAggro = true;
      
      const distance = Phaser.Math.Distance.Between(
        this.x, this.y,
        this.target.x, this.target.y
      );
      
      // State logic based on distance
      if (this.canAttack() && !this.isWindingUp) {
        this.setState(ENEMY_STATES.ATTACK);
      } else if (distance < this.retreatThreshold) {
        // Too close, retreat
        this.setState(ENEMY_STATES.CHASE); // Will move away in executeState
      } else if (distance > this.preferredDistance) {
        // Too far, approach
        this.setState(ENEMY_STATES.CHASE);
      } else {
        // At good distance, attack or idle
        if (this.canAttack()) {
          this.setState(ENEMY_STATES.ATTACK);
        } else {
          this.setState(ENEMY_STATES.IDLE);
        }
      }
    } else {
      this.isAggro = false;
      this.setState(ENEMY_STATES.PATROL);
    }
  }
  
  /**
   * Override executeState for skeleton-specific behavior
   */
  executeState() {
    switch (this.state) {
      case ENEMY_STATES.IDLE:
        this.setVelocityX(0);
        if (this.anims.currentAnim?.key !== 'skeleton_idle') {
          this.play('skeleton_idle');
        }
        break;
        
      case ENEMY_STATES.PATROL:
        this.patrol();
        if (this.anims.currentAnim?.key !== 'skeleton_walk') {
          this.play('skeleton_walk');
        }
        break;
        
      case ENEMY_STATES.CHASE:
        this.handleChase();
        if (this.anims.currentAnim?.key !== 'skeleton_walk') {
          this.play('skeleton_walk');
        }
        break;
        
      case ENEMY_STATES.ATTACK:
        this.setVelocityX(0);
        this.performRangedAttack();
        break;
        
      case ENEMY_STATES.HURT:
        this.setVelocityX(0);
        if (this.anims.currentAnim?.key !== 'skeleton_hurt') {
          this.play('skeleton_hurt');
        }
        this.scene.time.delayedCall(300, () => {
          if (this.active && !this.isDead) {
            this.setState(ENEMY_STATES.IDLE);
          }
        });
        break;
    }
  }
  
  /**
   * Handle chase behavior with distance management
   */
  handleChase() {
    if (!this.target || !this.target.active) return;
    
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      this.target.x, this.target.y
    );
    
    if (distance < this.retreatThreshold) {
      // Retreat - move away from player
      const direction = this.target.x < this.x ? 1 : -1;
      this.setVelocityX(this.speed * direction);
    } else if (distance > this.preferredDistance) {
      // Approach - move towards player
      const direction = this.target.x < this.x ? -1 : 1;
      this.setVelocityX(this.speed * direction);
    } else {
      // At good distance, stop
      this.setVelocityX(0);
    }
  }
  
  /**
   * Perform ranged attack (throw bone)
   */
  performRangedAttack() {
    if (this.isWindingUp || !this.canAttack()) return;
    
    this.isWindingUp = true;
    this.recordAttack();
    
    // Play wind-up animation
    this.play('skeleton_attack');
    
    // Throw bone after wind-up
    this.windUpTimer = this.scene.time.delayedCall(this.attackWindUp, () => {
      if (!this.active || this.isDead) {
        this.isWindingUp = false;
        return;
      }
      
      this.throwBone();
      
      // Recovery time
      this.scene.time.delayedCall(300, () => {
        this.isWindingUp = false;
      });
    });
  }
  
  /**
   * Throw a bone projectile
   */
  throwBone() {
    if (!this.target || !this.target.active) return;
    
    // Calculate throw position (from hand height)
    const throwX = this.facing === 'right' ? this.x + 15 : this.x - 15;
    const throwY = this.y - 5;
    
    // Get target velocity for prediction
    const targetVelocity = {
      x: this.target.body ? this.target.body.velocity.x : 0,
      y: this.target.body ? this.target.body.velocity.y : 0
    };
    
    // Fire bone towards player with prediction
    const bone = this.bonePool.get();
    if (bone) {
      bone.setPosition(throwX, throwY);
      bone.damage = this.projectileDamage;
      bone.owner = this;
      bone.fireAtMoving(
        this.target.x,
        this.target.y,
        targetVelocity,
        this.projectileSpeed
      );
      
      // Emit event for collision system
      this.scene.events.emit('enemyProjectile', bone);
    }
  }
  
  /**
   * Override attack to use ranged attack
   */
  attack() {
    this.performRangedAttack();
  }
  
  /**
   * Override createAttackHitbox - skeleton doesn't use melee hitbox
   */
  createAttackHitbox() {
    // Skeleton uses projectiles, not melee hitboxes
  }
  
  /**
   * Override destroyAttackHitbox - skeleton doesn't use melee hitbox
   */
  destroyAttackHitbox() {
    // Skeleton uses projectiles, not melee hitboxes
  }
  
  /**
   * Override takeDamage for skeleton-specific behavior
   */
  takeDamage(damage, knockback = { x: 0, y: 0 }) {
    // Interrupt wind-up when taking damage
    if (this.windUpTimer) {
      this.windUpTimer.remove();
      this.windUpTimer = null;
    }
    this.isWindingUp = false;
    
    return super.takeDamage(damage, knockback);
  }
  
  /**
   * Override die to play skeleton death animation
   */
  die() {
    this.isDead = true;
    
    // Stop any ongoing actions
    if (this.windUpTimer) {
      this.windUpTimer.remove();
      this.windUpTimer = null;
    }
    this.isWindingUp = false;
    
    // Deactivate all bone projectiles
    this.bonePool.deactivateAll();
    
    // Disable physics
    this.body.enable = false;
    
    // Play death animation
    this.play('skeleton_death');
    
    // Hide health bar
    if (this.healthBarBg) this.healthBarBg.setVisible(false);
    if (this.healthBar) this.healthBar.setVisible(false);
    
    // Emit event
    this.scene.events.emit('enemyKilled', this);
    
    // Drop items
    if (this.canDropItems) {
      this.dropItem();
    }
    
    // Destroy after animation
    this.once('animationcomplete', () => {
      this.destroy();
    });
  }
  
  /**
   * Get bone group for collision setup
   * @returns {Bone[]}
   */
  getBoneProjectiles() {
    return this.bonePool.getActive();
  }
  
  /**
   * Clean up on destroy
   */
  destroy(fromScene) {
    if (this.windUpTimer) {
      this.windUpTimer.remove();
    }
    
    if (this.bonePool) {
      this.bonePool.destroy();
    }
    
    super.destroy(fromScene);
  }
}
