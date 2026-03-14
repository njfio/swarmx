import Enemy from './Enemy.js';
import { COMBAT, ENEMY_STATES, COLORS, ANIMATIONS } from '../constants.js';

/**
 * Skeleton enemy class - Ranged projectile enemy
 * Throws bone projectiles at the player from a distance.
 * Moves slowly but attacks from range.
 */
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
      width: 24,
      height: 36,
      canDropItems: config.canDropItems !== false,
      ...config
    };
    
    super(scene, x, y, 'skeleton', skeletonConfig);
    
    // Skeleton-specific properties
    this.projectileSpeed = config.projectileSpeed || COMBAT.enemies.skeleton.projectileSpeed;
    this.projectileDamage = config.projectileDamage || COMBAT.enemies.skeleton.projectileDamage;
    this.projectileGroup = null;
    this.retreatDistance = 100; // Distance to maintain from player
    this.strafeTimer = 0;
    this.strafeDirection = 1;
    this.minAttackInterval = 500;
    this.warningDuration = 400; // Time before throwing
    
    // Bone thrower animation timing
    this.isThrowing = false;
    this.throwWindUp = 300;
    this.throwRecovery = 400;
    
    // Setup animations
    this.setupAnimations();
    
    // Create projectile group
    this.createProjectileGroup();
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
      
      // Skeleton body parts with slight animation variation
      const bobOffset = Math.sin(i * Math.PI / 2) * 2;
      const armAngle = (i % 4) * 15;
      
      // Skull head
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      ctx.beginPath();
      ctx.arc(offsetX + 16, 8 + bobOffset, 7, 0, Math.PI * 2);
      ctx.fill();
      
      // Eye sockets
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.eyes);
      ctx.beginPath();
      ctx.arc(offsetX + 13, 7 + bobOffset, 2, 0, Math.PI * 2);
      ctx.arc(offsetX + 19, 7 + bobOffset, 2, 0, Math.PI * 2);
      ctx.fill();
      
      // Jaw
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.secondary);
      ctx.fillRect(offsetX + 12, 13 + bobOffset, 8, 3);
      
      // Spine/ribcage
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      ctx.fillRect(offsetX + 14, 16 + bobOffset, 4, 8);
      
      // Ribs
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.secondary);
      for (let r = 0; r < 3; r++) {
        ctx.fillRect(offsetX + 10, 18 + r * 3 + bobOffset, 12, 1);
      }
      
      // Pelvis
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      ctx.fillRect(offsetX + 12, 24 + bobOffset, 8, 3);
      
      // Left arm
      ctx.save();
      ctx.translate(offsetX + 14, 17 + bobOffset);
      ctx.rotate((-30 + armAngle) * Math.PI / 180);
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      ctx.fillRect(-1, 0, 3, 10);
      ctx.restore();
      
      // Right arm (throwing arm)
      ctx.save();
      ctx.translate(offsetX + 18, 17 + bobOffset);
      ctx.rotate((30 - armAngle) * Math.PI / 180);
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      ctx.fillRect(-2, 0, 3, 10);
      ctx.restore();
      
      // Left leg
      ctx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      const legOffset = Math.sin(i * Math.PI / 2) * 2;
      ctx.fillRect(offsetX + 12 + legOffset, 27, 3, 5);
      
      // Right leg
      ctx.fillRect(offsetX + 17 - legOffset, 27, 3, 5);
    }
    
    scene.textures.addSpriteSheet('skeleton', canvas, {
      frameWidth: size,
      frameHeight: size
    });
    
    // Create bone projectile texture
    const boneCanvas = document.createElement('canvas');
    boneCanvas.width = 16;
    boneCanvas.height = 8;
    const boneCtx = boneCanvas.getContext('2d');
    
    // Draw bone shape
    boneCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.projectile);
    
    // Bone shaft
    boneCtx.fillRect(3, 3, 10, 2);
    
    // Bone ends (knobs)
    boneCtx.beginPath();
    boneCtx.arc(3, 4, 3, 0, Math.PI * 2);
    boneCtx.fill();
    boneCtx.beginPath();
    boneCtx.arc(13, 4, 3, 0, Math.PI * 2);
    boneCtx.fill();
    
    scene.textures.addCanvas('bone', boneCanvas);
    
    // Create throw animation frames (arm raised)
    const throwCanvas = document.createElement('canvas');
    throwCanvas.width = size * 4;
    throwCanvas.height = size;
    const throwCtx = throwCanvas.getContext('2d');
    
    for (let i = 0; i < 4; i++) {
      const offsetX = i * size;
      throwCtx.clearRect(offsetX, 0, size, size);
      
      const bobOffset = 0;
      const armRaise = i * 20; // Arm raises progressively
      
      // Skull head
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.beginPath();
      throwCtx.arc(offsetX + 16, 8 + bobOffset, 7, 0, Math.PI * 2);
      throwCtx.fill();
      
      // Eye sockets
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.eyes);
      throwCtx.beginPath();
      throwCtx.arc(offsetX + 13, 7 + bobOffset, 2, 0, Math.PI * 2);
      throwCtx.arc(offsetX + 19, 7 + bobOffset, 2, 0, Math.PI * 2);
      throwCtx.fill();
      
      // Jaw
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.secondary);
      throwCtx.fillRect(offsetX + 12, 13 + bobOffset, 8, 3);
      
      // Spine/ribcage
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.fillRect(offsetX + 14, 16 + bobOffset, 4, 8);
      
      // Ribs
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.secondary);
      for (let r = 0; r < 3; r++) {
        throwCtx.fillRect(offsetX + 10, 18 + r * 3 + bobOffset, 12, 1);
      }
      
      // Pelvis
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.fillRect(offsetX + 12, 24 + bobOffset, 8, 3);
      
      // Left arm
      throwCtx.save();
      throwCtx.translate(offsetX + 14, 17 + bobOffset);
      throwCtx.rotate((-30) * Math.PI / 180);
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.fillRect(-1, 0, 3, 10);
      throwCtx.restore();
      
      // Right arm (raised for throwing)
      throwCtx.save();
      throwCtx.translate(offsetX + 18, 17 + bobOffset);
      throwCtx.rotate((-60 - armRaise) * Math.PI / 180);
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.fillRect(-2, 0, 3, 10);
      
      // Bone in hand during wind-up
      if (i < 3) {
        throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.projectile);
        throwCtx.fillRect(0, -6, 8, 4);
      }
      throwCtx.restore();
      
      // Legs
      throwCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      throwCtx.fillRect(offsetX + 12, 27, 3, 5);
      throwCtx.fillRect(offsetX + 17, 27, 3, 5);
    }
    
    scene.textures.addSpriteSheet('skeleton_throw', throwCanvas, {
      frameWidth: size,
      frameHeight: size
    });
    
    // Create death animation
    const deathCanvas = document.createElement('canvas');
    deathCanvas.width = size * 5;
    deathCanvas.height = size;
    const deathCtx = deathCanvas.getContext('2d');
    
    for (let i = 0; i < 5; i++) {
      const offsetX = i * size;
      deathCtx.clearRect(offsetX, 0, size, size);
      
      const collapse = i * 5;
      const alpha = 1 - (i * 0.2);
      
      deathCtx.globalAlpha = alpha;
      
      // Collapsing skeleton
      deathCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.primary);
      
      // Skull falls
      deathCtx.beginPath();
      deathCtx.arc(offsetX + 16, 10 + collapse, 7 - i, 0, Math.PI * 2);
      deathCtx.fill();
      
      // Body collapses
      deathCtx.fillRect(offsetX + 12 + i, 18 + collapse, 8 - i, 10);
      
      // Scattered bones
      if (i > 2) {
        deathCtx.fillStyle = Skeleton.colorToHex(COLORS.skeleton.projectile);
        deathCtx.fillRect(offsetX + 8, 28, 6, 3);
        deathCtx.fillRect(offsetX + 18, 26, 6, 3);
        deathCtx.fillRect(offsetX + 14, 30, 4, 2);
      }
      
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
    
    // Throw animation
    if (!anims.exists('skeleton_throw')) {
      anims.create({
        key: 'skeleton_throw',
        frames: anims.generateFrameNumbers('skeleton_throw', { start: 0, end: 3 }),
        frameRate: 10,
        repeat: 0
      });
    }
    
    // Hurt animation (flash)
    if (!anims.exists('skeleton_hurt')) {
      anims.create({
        key: 'skeleton_hurt',
        frames: anims.generateFrameNumbers('skeleton', { start: 0, end: 1 }),
        frameRate: 12,
        repeat: 2
      });
    }
    
    // Death animation
    if (!anims.exists('skeleton_death')) {
      anims.create({
        key: 'skeleton_death',
        frames: anims.generateFrameNumbers('skeleton_death', { start: 0, end: 4 }),
        frameRate: 8,
        repeat: 0
      });
    }
  }
  
  /**
   * Create projectile group for bone throws
   */
  createProjectileGroup() {
    this.projectileGroup = this.scene.physics.add.group({
      defaultKey: 'bone',
      maxSize: 20,
      runChildUpdate: true
    });
    
    // Update function for projectiles
    this.projectileGroup.children.each((bone) => {
      if (bone.active) {
        bone.update = () => {
          // Rotate bone while flying
          bone.angle += 10;
          
          // Deactivate if out of bounds
          if (bone.x < 0 || bone.x > this.scene.physics.world.bounds.width ||
              bone.y < 0 || bone.y > this.scene.physics.world.bounds.height) {
            this.deactivateProjectile(bone);
          }
        };
      }
    });
  }
  
  /**
   * Get projectile group for collision setup
   * @returns {Phaser.Physics.Arcade.Group}
   */
  getProjectileGroup() {
    return this.projectileGroup;
  }
  
  /**
   * Throw a bone projectile at the target
   */
  throwBone() {
    if (!this.target || !this.target.active || this.isThrowing) return;
    if (!this.canAttack()) return;
    
    this.isThrowing = true;
    this.recordAttack();
    
    // Play throw animation wind-up
    this.play('skeleton_throw');
    
    // Create projectile after wind-up
    this.scene.time.delayedCall(this.throwWindUp, () => {
      if (!this.active || this.isDead) {
        this.isThrowing = false;
        return;
      }
      
      // Get or create bone projectile
      let bone = this.projectileGroup.get(this.x, this.y - 5);
      
      if (!bone) {
        this.isThrowing = false;
        return;
      }
      
      // Enable physics
      bone.enableBody(true, this.x, this.y - 5, true, true);
      bone.setActive(true);
      bone.setVisible(true);
      
      // Calculate throw direction
      const angle = Phaser.Math.Angle.Between(
        this.x, this.y,
        this.target.x, this.target.y
      );
      
      // Set velocity
      bone.setVelocity(
        Math.cos(angle) * this.projectileSpeed,
        Math.sin(angle) * this.projectileSpeed
      );
      
      // Set rotation to face direction
      bone.setRotation(angle);
      
      // Set size
      bone.body.setSize(12, 6);
      
      // Store damage
      bone.damage = this.projectileDamage;
      bone.owner = this;
      
      // Auto-destroy after time
      this.scene.time.delayedCall(3000, () => {
        if (bone && bone.active) {
          this.deactivateProjectile(bone);
        }
      });
    });
    
    // Recovery time
    this.scene.time.delayedCall(this.throwWindUp + this.throwRecovery, () => {
      this.isThrowing = false;
    });
  }
  
  /**
   * Deactivate a projectile
   * @param {Phaser.GameObjects.Sprite} projectile 
   */
  deactivateProjectile(projectile) {
    projectile.setActive(false);
    projectile.setVisible(false);
    projectile.body.stop();
    projectile.body.enable = false;
  }
  
  /**
   * Override attack to throw bones instead of melee
   */
  attack() {
    if (this.isThrowing) return;
    
    this.setState(ENEMY_STATES.ATTACK);
    this.throwBone();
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
        // Skeletons maintain distance instead of chasing directly
        if (this.target && this.target.active) {
          const distance = Phaser.Math.Distance.Between(
            this.x, this.y,
            this.target.x, this.target.y
          );
          
          if (distance < this.retreatDistance) {
            // Too close - retreat
            const direction = this.target.x < this.x ? 1 : -1;
            this.setVelocityX(this.speed * direction);
          } else if (distance > this.attackRange * 0.8) {
            // Too far - approach
            this.moveTowardsTarget(this.speed * 0.8);
          } else {
            // Good range - strafe
            this.strafe();
          }
          
          if (this.anims.currentAnim?.key !== 'skeleton_walk') {
            this.play('skeleton_walk');
          }
        }
        break;
        
      case ENEMY_STATES.ATTACK:
        // Stop moving while attacking
        this.setVelocityX(0);
        this.attack();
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
        
      case ENEMY_STATES.DEATH:
        // Handled by die() method
        break;
    }
  }
  
  /**
   * Strafe left and right to avoid player attacks
   */
  strafe() {
    this.strafeTimer++;
    
    // Change direction periodically
    if (this.strafeTimer > 60) {
      this.strafeTimer = 0;
      this.strafeDirection *= -1;
    }
    
    this.setVelocityX(this.speed * 0.5 * this.strafeDirection);
  }
  
  /**
   * Override die to play skeleton death animation
   */
  die() {
    this.isDead = true;
    
    // Stop any ongoing actions
    this.isThrowing = false;
    
    // Disable physics
    this.body.enable = false;
    
    // Play death animation
    this.play('skeleton_death');
    
    // Hide health bar
    if (this.healthBarBg) this.healthBarBg.setVisible(false);
    if (this.healthBar) this.healthBar.setVisible(false);
    
    // Emit event
    this.scene.events.emit('enemyKilled', this);
    
    // Destroy after animation
    this.once('animationcomplete', () => {
      // Deactivate all active projectiles
      if (this.projectileGroup) {
        this.projectileGroup.children.each((bone) => {
          if (bone.active) {
            this.deactivateProjectile(bone);
          }
        });
      }
      this.destroy();
    });
  }
  
  /**
   * Clean up on destroy
   */
  destroy(fromScene) {
    // Clean up projectile group
    if (this.projectileGroup) {
      this.projectileGroup.destroy(true, true);
    }
    
    super.destroy(fromScene);
  }
  
  /**
   * Set the player as target for projectiles
   * @param {Phaser.GameObjects.Sprite} target 
   */
  setTarget(target) {
    super.setTarget(target);
  }
}
