/**
 * RangedEnemy.js
 * Ranged combat enemy type
 * Maintains distance and attacks with projectiles
 */

import { BaseEnemy } from './BaseEnemy';

/**
 * Default configuration for Ranged Enemy
 */
const DEFAULT_CONFIG = {
  hp: 35,
  maxHP: 35,
  damage: 12,
  speed: 60,
  attackRange: 300,
  attackRate: 1800,
  detectionRange: 350,
  scoreValue: 20,
  contactDamage: 5,
  frameWidth: 32,
  frameHeight: 48,
  preferredDistance: 180,
  retreatDistance: 100,
  projectileSpeed: 280,
  projectileLifetime: 3000
};

/**
 * Ranged Enemy Class
 * Keeps distance from player and attacks with projectiles
 * @extends BaseEnemy
 */
export class RangedEnemy extends BaseEnemy {
  /**
   * @param {Phaser.Scene} scene - The game scene
   * @param {number} x - Spawn X position
   * @param {number} y - Spawn Y position
   * @param {Object} config - Optional configuration overrides
   */
  constructor(scene, x, y, config = {}) {
    // Merge config with defaults
    const enemyConfig = {
      ...DEFAULT_CONFIG,
      ...config,
      type: BaseEnemy.Types.RANGED
    };
    
    // Generate texture if needed
    const textureKey = RangedEnemy.getTextureKey(scene);
    
    super(scene, x, y, textureKey, enemyConfig);
    
    // Ranged-specific properties
    this.preferredDistance = enemyConfig.preferredDistance;
    this.retreatDistance = enemyConfig.retreatDistance;
    this.projectileSpeed = enemyConfig.projectileSpeed;
    this.projectileLifetime = enemyConfig.projectileLifetime;
    
    // Projectile group
    this.projectiles = scene.physics.add.group();
    this.projectileTextureKey = 'enemy_projectile';
    
    // Generate projectile texture if needed
    RangedEnemy.generateProjectileTexture(scene);
    
    // Aiming
    this.aimAngle = 0;
    this.aimPrediction = 0.3; // Predict player movement
    
    // Configure physics body
    this.body.setSize(22, 38);
    this.body.setOffset(5, 10);
  }

  /**
   * Gets or creates the texture key for ranged enemy
   * @param {Phaser.Scene} scene - The game scene
   * @returns {string} Texture key
   */
  static getTextureKey(scene) {
    const key = 'ranged_enemy';
    
    if (!scene.textures.exists(key)) {
      RangedEnemy.generateTextures(scene);
    }
    
    return key;
  }

  /**
   * Generates projectile texture
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateProjectileTexture(scene) {
    if (scene.textures.exists('enemy_projectile')) return;
    
    const canvas = document.createElement('canvas');
    canvas.width = 12;
    canvas.height = 12;
    const ctx = canvas.getContext('2d');
    
    // Purple energy ball
    const gradient = ctx.createRadialGradient(6, 6, 0, 6, 6, 6);
    gradient.addColorStop(0, '#ff66ff');
    gradient.addColorStop(0.4, '#cc33cc');
    gradient.addColorStop(1, 'rgba(102, 0, 102, 0)');
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(6, 6, 6, 0, Math.PI * 2);
    ctx.fill();
    
    // Core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(6, 6, 2, 0, Math.PI * 2);
    ctx.fill();
    
    scene.textures.addCanvas('enemy_projectile', canvas);
  }

  /**
   * Generates sprite sheet textures for ranged enemy
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateTextures(scene) {
    const frameWidth = 32;
    const frameHeight = 48;
    
    // Generate idle animation (4 frames)
    const idleCanvas = RangedEnemy.createSpriteSheet(scene, 'idle', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('ranged_enemy_idle', idleCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate walk animation (6 frames)
    const walkCanvas = RangedEnemy.createSpriteSheet(scene, 'walk', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('ranged_enemy_walk', walkCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate shoot animation (5 frames)
    const shootCanvas = RangedEnemy.createSpriteSheet(scene, 'shoot', frameWidth, frameHeight, 5);
    scene.textures.addSpriteSheet('ranged_enemy_shoot', shootCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate death animation (6 frames)
    const deathCanvas = RangedEnemy.createSpriteSheet(scene, 'death', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('ranged_enemy_death', deathCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Set default texture
    if (!scene.textures.exists('ranged_enemy')) {
      const defaultCanvas = document.createElement('canvas');
      defaultCanvas.width = frameWidth;
      defaultCanvas.height = frameHeight;
      const ctx = defaultCanvas.getContext('2d');
      RangedEnemy.drawFrame(ctx, 0, 0, frameWidth, frameHeight, 0, 'idle');
      scene.textures.addCanvas('ranged_enemy', defaultCanvas);
    }
  }

  /**
   * Creates a sprite sheet canvas with multiple frames
   * @param {Phaser.Scene} scene - The game scene
   * @param {string} type - Animation type
   * @param {number} frameWidth - Width of each frame
   * @param {number} frameHeight - Height of each frame
   * @param {number} frameCount - Number of frames
   * @returns {HTMLCanvasElement} Canvas with sprite sheet
   */
  static createSpriteSheet(scene, type, frameWidth, frameHeight, frameCount) {
    const canvas = document.createElement('canvas');
    canvas.width = frameWidth * frameCount;
    canvas.height = frameHeight;
    const ctx = canvas.getContext('2d');
    
    // Disable image smoothing for pixel art
    ctx.imageSmoothingEnabled = false;
    
    for (let i = 0; i < frameCount; i++) {
      const offsetX = i * frameWidth;
      RangedEnemy.drawFrame(ctx, offsetX, 0, frameWidth, frameHeight, i, type);
    }
    
    return canvas;
  }

  /**
   * Draws a single frame of the ranged enemy
   * @param {CanvasRenderingContext2D} ctx - Canvas context
   * @param {number} x - X offset
   * @param {number} y - Y offset
   * @param {number} width - Frame width
   * @param {number} height - Frame height
   * @param {number} frame - Frame number
   * @param {string} type - Animation type
   */
  static drawFrame(ctx, x, y, width, height, frame, type) {
    const cx = x + width / 2;
    const cy = y + height / 2;
    
    // Colors - Robed cultist/mage appearance
    const robeColor = '#3d2b5a'; // Dark purple robe
    const robeHighlight = '#5a3d8a';
    const skinColor = '#c4a070';
    const eyeColor = '#00ffff'; // Cyan glowing eyes
    const staffColor = '#4a3020'; // Brown staff
    const orbColor = '#9933ff'; // Purple magic orb
    
    // Animation offsets
    let bodyBobY = 0;
    let armAngle = 0;
    let legOffset = 0;
    let orbGlow = 0;
    
    switch (type) {
      case 'idle':
        bodyBobY = Math.sin(frame * Math.PI / 2) * 1;
        orbGlow = 3 + Math.sin(frame * Math.PI / 2) * 1;
        break;
      case 'walk':
        legOffset = Math.sin(frame * Math.PI / 3) * 3;
        bodyBobY = Math.abs(Math.sin(frame * Math.PI / 3)) * 1;
        break;
      case 'shoot':
        armAngle = frame * 10;
        if (frame >= 2) {
          orbGlow = 5 + (frame - 2) * 2;
        }
        break;
      case 'death':
        bodyBobY = frame * 4;
        break;
    }
    
    // Body position with animation
    const bodyY = cy + bodyBobY;
    
    // Draw shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, y + height - 4, 9, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw robe bottom / legs
    ctx.fillStyle = robeColor;
    ctx.beginPath();
    ctx.moveTo(cx - 10, bodyY + 10);
    ctx.lineTo(cx - 12 - legOffset, y + height - 6);
    ctx.lineTo(cx + 12 + legOffset, y + height - 6);
    ctx.lineTo(cx + 10, bodyY + 10);
    ctx.closePath();
    ctx.fill();
    
    // Draw feet
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(cx - 10 - legOffset, y + height - 8, 6, 4);
    ctx.fillRect(cx + 4 + legOffset, y + height - 8, 6, 4);
    
    // Draw robe body
    ctx.fillStyle = robeColor;
    ctx.fillRect(cx - 10, bodyY - 10, 20, 22);
    
    // Robe pattern/details
    ctx.fillStyle = robeHighlight;
    ctx.fillRect(cx - 2, bodyY - 8, 4, 18);
    
    // Draw hood
    ctx.fillStyle = robeColor;
    ctx.beginPath();
    ctx.arc(cx, bodyY - 16, 12, Math.PI, 0);
    ctx.fill();
    
    // Hood shadow
    ctx.fillStyle = '#2a1a3a';
    ctx.beginPath();
    ctx.arc(cx, bodyY - 14, 10, Math.PI, 0);
    ctx.fill();
    
    // Draw face (partially hidden in hood)
    ctx.fillStyle = skinColor;
    ctx.fillRect(cx - 6, bodyY - 18, 12, 8);
    
    // Draw eyes (glowing cyan)
    ctx.fillStyle = eyeColor;
    ctx.fillRect(cx - 5, bodyY - 15, 3, 2);
    ctx.fillRect(cx + 2, bodyY - 15, 3, 2);
    
    // Eye glow effect
    ctx.fillStyle = 'rgba(0, 255, 255, 0.3)';
    ctx.beginPath();
    ctx.arc(cx - 3.5, bodyY - 14, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 3.5, bodyY - 14, 3, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw staff arm (right)
    ctx.save();
    ctx.translate(cx + 12, bodyY - 6);
    ctx.rotate(armAngle * Math.PI / 180);
    ctx.fillStyle = skinColor;
    ctx.fillRect(0, 0, 4, 12);
    ctx.restore();
    
    // Draw staff
    ctx.fillStyle = staffColor;
    ctx.fillRect(cx + 14, bodyY - 20, 3, 32);
    
    // Staff details
    ctx.fillStyle = '#3a2010';
    ctx.fillRect(cx + 14, bodyY - 18, 3, 2);
    ctx.fillRect(cx + 14, bodyY - 8, 3, 2);
    ctx.fillRect(cx + 14, bodyY + 2, 3, 2);
    
    // Draw magic orb on staff
    ctx.fillStyle = orbColor;
    ctx.beginPath();
    ctx.arc(cx + 15.5, bodyY - 22, 4 + orbGlow * 0.3, 0, Math.PI * 2);
    ctx.fill();
    
    // Orb glow effect
    const orbGradient = ctx.createRadialGradient(
      cx + 15.5, bodyY - 22, 0,
      cx + 15.5, bodyY - 22, 6 + orbGlow
    );
    orbGradient.addColorStop(0, 'rgba(153, 51, 255, 0.8)');
    orbGradient.addColorStop(0.5, 'rgba(153, 51, 255, 0.3)');
    orbGradient.addColorStop(1, 'rgba(153, 51, 255, 0)');
    ctx.fillStyle = orbGradient;
    ctx.beginPath();
    ctx.arc(cx + 15.5, bodyY - 22, 6 + orbGlow, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw left arm (holding robe)
    ctx.fillStyle = skinColor;
    ctx.fillRect(cx - 14, bodyY - 4, 4, 10);
    
    // Shoot animation - energy gathering
    if (type === 'shoot' && frame >= 3) {
      const shootGradient = ctx.createRadialGradient(
        cx + 15.5, bodyY - 22, 0,
        cx + 15.5, bodyY - 22, 12
      );
      shootGradient.addColorStop(0, 'rgba(255, 102, 255, 0.9)');
      shootGradient.addColorStop(0.5, 'rgba(204, 51, 204, 0.5)');
      shootGradient.addColorStop(1, 'rgba(204, 51, 204, 0)');
      ctx.fillStyle = shootGradient;
      ctx.beginPath();
      ctx.arc(cx + 15.5, bodyY - 22, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Death animation effects
    if (type === 'death') {
      if (frame >= 2) {
        ctx.fillStyle = `rgba(153, 51, 255, ${0.5 - (frame - 2) / 8})`;
        ctx.fillRect(x, y, width, height);
      }
      
      // Particle dissipation
      if (frame >= 3) {
        ctx.fillStyle = '#9933ff';
        for (let i = 0; i < frame * 2; i++) {
          const px = cx + (Math.random() - 0.5) * 30;
          const py = cy + (Math.random() - 0.5) * 40;
          ctx.fillRect(px, py, 2, 2);
        }
      }
    }
  }

  /**
   * Creates animations for the ranged enemy
   */
  createAnimations() {
    const anims = this.scene.anims;
    
    // Idle animation
    if (!anims.exists('ranged_idle')) {
      anims.create({
        key: 'ranged_idle',
        frames: anims.generateFrameNumbers('ranged_enemy_idle', { start: 0, end: 3 }),
        frameRate: 6,
        repeat: -1
      });
    }
    
    // Walk animation
    if (!anims.exists('ranged_walk')) {
      anims.create({
        key: 'ranged_walk',
        frames: anims.generateFrameNumbers('ranged_enemy_walk', { start: 0, end: 5 }),
        frameRate: 8,
        repeat: -1
      });
    }
    
    // Shoot animation
    if (!anims.exists('ranged_shoot')) {
      anims.create({
        key: 'ranged_shoot',
        frames: anims.generateFrameNumbers('ranged_enemy_shoot', { start: 0, end: 4 }),
        frameRate: 10,
        repeat: 0
      });
    }
    
    // Death animation
    if (!anims.exists('ranged_death')) {
      anims.create({
        key: 'ranged_death',
        frames: anims.generateFrameNumbers('ranged_enemy_death', { start: 0, end: 5 }),
        frameRate: 8,
        repeat: 0
      });
    }
  }

  /**
   * Update state machine to include retreat state
   */
  updateState() {
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    const distance = this.calculateDistanceToPlayer();
    
    // Dead state is terminal
    if (this.state === BaseEnemy.States.DEAD) return;
    
    // State transition logic with retreat
    if (distance < this.retreatDistance) {
      this.transitionToState(BaseEnemy.States.RETREAT);
    } else if (distance < this.attackRange) {
      this.transitionToState(BaseEnemy.States.ATTACK);
    } else if (distance < this.detectionRange) {
      this.transitionToState(BaseEnemy.States.CHASE);
    } else {
      this.transitionToState(BaseEnemy.States.IDLE);
    }
  }

  /**
   * IDLE state with cautious patrol
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateIdle(delta, player, distance) {
    // Slow, cautious patrol
    if (this.body.touching.down) {
      const patrolSpeed = this.speed * 0.3;
      this.setVelocityX(this.patrolDirection * patrolSpeed);
    }
  }

  /**
   * CHASE state - approach to preferred distance
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateChase(delta, player, distance) {
    // Move toward preferred distance
    const direction = player.x < this.x ? -1 : 1;
    
    if (distance > this.preferredDistance * 1.2) {
      this.setVelocityX(direction * this.speed);
    } else {
      // Slow down when approaching preferred distance
      this.setVelocityX(direction * this.speed * 0.5);
    }
    
    // Play walk animation
    if (this.anims.currentAnim?.key !== 'ranged_walk') {
      this.play('ranged_walk');
    }
  }

  /**
   * ATTACK state - maintain distance and shoot
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateAttack(delta, player, distance) {
    // Strafe to maintain preferred distance
    const distDiff = distance - this.preferredDistance;
    
    if (Math.abs(distDiff) > 20) {
      const strafeDir = distDiff > 0 ? 1 : -1;
      const playerDir = player.x < this.x ? -1 : 1;
      this.setVelocityX(playerDir * strafeDir * this.speed * 0.5);
    } else {
      this.setVelocityX(0);
    }
    
    // Shoot if cooldown ready
    if (this.attackCooldown <= 0) {
      this.shoot();
    }
    
    // Idle animation while not shooting
    if (this.anims.currentAnim?.key !== 'ranged_shoot' && 
        this.anims.currentAnim?.key !== 'ranged_idle') {
      this.play('ranged_idle');
    }
  }

  /**
   * RETREAT state - back away from player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateRetreat(delta, player, distance) {
    // Move away from player quickly
    const direction = player.x < this.x ? 1 : -1;
    this.setVelocityX(direction * this.speed * 1.2);
    
    // Walk animation
    if (this.anims.currentAnim?.key !== 'ranged_walk') {
      this.play('ranged_walk');
    }
  }

  /**
   * Shoots a projectile at the player
   */
  shoot() {
    if (this.attackCooldown > 0) return;
    
    this.attackCooldown = this.attackRate;
    this.play('ranged_shoot');
    
    // Create projectile on shoot frame
    this.scene.time.delayedCall(200, () => {
      if (!this.active || this.state === BaseEnemy.States.DEAD) return;
      this.createProjectile();
    });
    
    // Return to idle after shoot animation
    this.once('animationcomplete', (animation) => {
      if (animation.key === 'ranged_shoot' && this.state !== BaseEnemy.States.DEAD) {
        this.play('ranged_idle');
      }
    });
  }

  /**
   * Creates a projectile aimed at the player
   */
  createProjectile() {
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    // Create projectile sprite
    const projectile = this.projectiles.create(
      this.x + (this.facing * 10),
      this.y - 8,
      this.projectileTextureKey
    );
    
    if (!projectile) return;
    
    // Calculate aim with prediction
    const playerVelocity = player.body?.velocity || { x: 0, y: 0 };
    const predictedX = player.x + playerVelocity.x * this.aimPrediction;
    const predictedY = player.y + playerVelocity.y * this.aimPrediction;
    
    // Calculate angle to predicted position
    this.aimAngle = Phaser.Math.Angle.Between(
      this.x, this.y - 8,
      predictedX, predictedY
    );
    
    // Set projectile velocity
    projectile.setVelocity(
      Math.cos(this.aimAngle) * this.projectileSpeed,
      Math.sin(this.aimAngle) * this.projectileSpeed
    );
    
    // Set rotation
    projectile.setRotation(this.aimAngle);
    
    // Configure physics
    projectile.body.setAllowGravity(false);
    projectile.body.setSize(10, 10);
    
    // Store damage value
    projectile.setData('damage', this.damage);
    projectile.setData('owner', this);
    
    // Setup collision with player
    this.scene.physics.add.overlap(
      projectile, 
      player, 
      this.onProjectileHitPlayer, 
      null, 
      this
    );
    
    // Setup collision with platforms
    if (this.scene.platforms) {
      this.scene.physics.add.collider(
        projectile,
        this.scene.platforms,
        this.onProjectileHitWall,
        null,
        this
      );
    }
    
    // Auto-destroy after lifetime
    this.scene.time.delayedCall(this.projectileLifetime, () => {
      if (projectile && projectile.active) {
        this.destroyProjectile(projectile);
      }
    });
  }

  /**
   * Called when projectile hits player
   * @param {Phaser.GameObjects.Sprite} projectile - The projectile
   * @param {Phaser.GameObjects.Sprite} player - The player
   */
  onProjectileHitPlayer(projectile, player) {
    if (!projectile.active) return;
    
    const damage = projectile.getData('damage') || this.damage;
    
    // Deal damage
    if (typeof player.takeDamage === 'function') {
      player.takeDamage(damage);
    }
    
    // Create hit effect
    this.createHitEffect(projectile.x, projectile.y);
    
    // Destroy projectile
    this.destroyProjectile(projectile);
  }

  /**
   * Called when projectile hits a wall
   * @param {Phaser.GameObjects.Sprite} projectile - The projectile
   * @param {Phaser.GameObjects.Sprite} wall - The wall/platform
   */
  onProjectileHitWall(projectile, wall) {
    if (!projectile.active) return;
    
    // Create hit effect
    this.createHitEffect(projectile.x, projectile.y);
    
    // Destroy projectile
    this.destroyProjectile(projectile);
  }

  /**
   * Destroys a projectile safely
   * @param {Phaser.GameObjects.Sprite} projectile - The projectile to destroy
   */
  destroyProjectile(projectile) {
    if (projectile && projectile.active) {
      this.projectiles.remove(projectile, true, true);
    }
  }

  /**
   * Creates a hit effect at position
   * @param {number} x - X position
   * @param {number} y - Y position
   */
  createHitEffect(x, y) {
    if (this.scene.particleManager) {
      this.scene.particleManager.createHitEffect(x, y, { 
        intensity: 6,
        color: 0xcc33cc 
      });
    } else {
      // Fallback particle effect
      const particles = this.scene.add.particles(x, y, 'particle_circle', {
        speed: { min: 30, max: 80 },
        scale: { start: 0.6, end: 0 },
        lifespan: 250,
        quantity: 8,
        tint: 0xcc33cc,
        emitting: false
      });
      
      particles.explode();
      this.scene.time.delayedCall(300, () => {
        if (particles && particles.active) {
          particles.destroy();
        }
      });
    }
  }

  /**
   * Take damage with interrupt chance
   * @param {number} amount - Damage amount
   * @returns {boolean} True if damage was applied
   */
  takeDamage(amount) {
    const result = super.takeDamage(amount);
    
    // Interrupt shooting when hit
    if (result && this.state === BaseEnemy.States.ATTACK) {
      this.attackCooldown = Math.max(this.attackCooldown, 500);
    }
    
    return result;
  }

  /**
   * Override death to clean up projectiles
   */
  die() {
    // Clear all active projectiles
    this.projectiles.clear(true, true);
    
    super.die();
  }

  /**
   * Clean up when destroyed
   */
  destroy() {
    // Clean up projectiles
    if (this.projectiles) {
      this.projectiles.clear(true, true);
    }
    
    super.destroy();
  }

  /**
   * Reset for object pooling
   * @param {number} x - New X position
   * @param {number} y - New Y position
   */
  reset(x, y) {
    // Clear projectiles
    this.projectiles.clear(true, true);
    
    super.reset(x, y);
  }

  /**
   * Gets ranged enemy info
   * @returns {Object} Enemy info with ranged-specific data
   */
  getInfo() {
    const baseInfo = super.getInfo();
    return {
      ...baseInfo,
      preferredDistance: this.preferredDistance,
      aimAngle: this.aimAngle,
      activeProjectiles: this.projectiles.getLength()
    };
  }
}

export default RangedEnemy;
