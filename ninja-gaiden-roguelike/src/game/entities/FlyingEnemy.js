/**
 * FlyingEnemy.js
 * Flying enemy type - aerial combat enemy with swooping attacks
 */

import { BaseEnemy } from './BaseEnemy';

/**
 * Default configuration for Flying Enemy
 */
const DEFAULT_CONFIG = {
  hp: 30,
  maxHP: 30,
  damage: 8,
  speed: 120,
  attackRange: 60,
  attackRate: 1500,
  detectionRange: 280,
  scoreValue: 25,
  contactDamage: 8,
  frameWidth: 40,
  frameHeight: 48,
  hoverHeight: 80,
  swoopSpeed: 220,
  floatAmplitude: 10,
  floatSpeed: 0.05,
  projectileSpeed: 200,
  projectileLifetime: 2500,
  shootCooldown: 2000
};

/**
 * Flying Enemy Class
 * Aerial enemy that hovers and attacks with swoops or projectiles
 * @extends BaseEnemy
 */
export class FlyingEnemy extends BaseEnemy {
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
      type: BaseEnemy.Types.FLYING
    };
    
    // Generate texture if needed
    const textureKey = FlyingEnemy.getTextureKey(scene);
    
    super(scene, x, y, textureKey, enemyConfig);
    
    // Flying-specific properties
    this.hoverHeight = enemyConfig.hoverHeight;
    this.swoopSpeed = enemyConfig.swoopSpeed;
    this.floatAmplitude = enemyConfig.floatAmplitude;
    this.floatSpeed = enemyConfig.floatSpeed;
    this.projectileSpeed = enemyConfig.projectileSpeed;
    this.projectileLifetime = enemyConfig.projectileLifetime;
    this.shootCooldown = enemyConfig.shootCooldown;
    
    // Floating animation
    this.floatOffset = Math.random() * Math.PI * 2;
    this.baseY = y;
    
    // Swoop attack state
    this.swoopPhase = null; // 'approach', 'dive', 'ascend'
    this.swoopTarget = null;
    this.originalY = y;
    this.diveThreshold = 40;
    this.ascendThreshold = 40;
    
    // Projectile system
    this.projectiles = scene.physics.add.group();
    this.projectileTextureKey = 'flying_enemy_projectile';
    this.lastShootTime = 0;
    
    // Generate projectile texture if needed
    FlyingEnemy.generateProjectileTexture(scene);
    
    // Configure physics body - disable gravity for flying
    this.body.setSize(32, 30);
    this.body.setOffset(4, 10);
    this.body.setAllowGravity(false);
    
    // Initial hover state
    this.setVelocityY(-20); // Initial upward movement
  }

  /**
   * Gets or creates the texture key for flying enemy
   * @param {Phaser.Scene} scene - The game scene
   * @returns {string} Texture key
   */
  static getTextureKey(scene) {
    const key = 'flying_enemy';
    
    if (!scene.textures.exists(key)) {
      FlyingEnemy.generateTextures(scene);
    }
    
    return key;
  }

  /**
   * Generates projectile texture for flying enemy
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateProjectileTexture(scene) {
    if (scene.textures.exists('flying_enemy_projectile')) return;
    
    const canvas = document.createElement('canvas');
    canvas.width = 10;
    canvas.height = 10;
    const ctx = canvas.getContext('2d');
    
    // Green energy bolt
    const gradient = ctx.createRadialGradient(5, 5, 0, 5, 5, 5);
    gradient.addColorStop(0, '#66ff66');
    gradient.addColorStop(0.5, '#33cc33');
    gradient.addColorStop(1, 'rgba(0, 102, 0, 0)');
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(5, 5, 5, 0, Math.PI * 2);
    ctx.fill();
    
    // Core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(5, 5, 2, 0, Math.PI * 2);
    ctx.fill();
    
    scene.textures.addCanvas('flying_enemy_projectile', canvas);
  }

  /**
   * Generates sprite sheet textures for flying enemy
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateTextures(scene) {
    const frameWidth = 40;
    const frameHeight = 48;
    
    // Generate idle/fly animation (4 frames)
    const idleCanvas = FlyingEnemy.createSpriteSheet(scene, 'idle', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('flying_enemy_idle', idleCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate chase animation (4 frames - faster wing flap)
    const chaseCanvas = FlyingEnemy.createSpriteSheet(scene, 'chase', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('flying_enemy_chase', chaseCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate swoop animation (3 frames)
    const swoopCanvas = FlyingEnemy.createSpriteSheet(scene, 'swoop', frameWidth, frameHeight, 3);
    scene.textures.addSpriteSheet('flying_enemy_swoop', swoopCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate shoot animation (4 frames)
    const shootCanvas = FlyingEnemy.createSpriteSheet(scene, 'shoot', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('flying_enemy_shoot', shootCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate hurt animation (2 frames)
    const hurtCanvas = FlyingEnemy.createSpriteSheet(scene, 'hurt', frameWidth, frameHeight, 2);
    scene.textures.addSpriteSheet('flying_enemy_hurt', hurtCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate death animation (6 frames)
    const deathCanvas = FlyingEnemy.createSpriteSheet(scene, 'death', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('flying_enemy_death', deathCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Set default texture
    if (!scene.textures.exists('flying_enemy')) {
      const defaultCanvas = document.createElement('canvas');
      defaultCanvas.width = frameWidth;
      defaultCanvas.height = frameHeight;
      const ctx = defaultCanvas.getContext('2d');
      FlyingEnemy.drawFrame(ctx, 0, 0, frameWidth, frameHeight, 0, 'idle');
      scene.textures.addCanvas('flying_enemy', defaultCanvas);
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
      FlyingEnemy.drawFrame(ctx, offsetX, 0, frameWidth, frameHeight, i, type);
    }
    
    return canvas;
  }

  /**
   * Draws a single frame of the flying enemy (bat-like demon)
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
    
    // Colors - Demon bat appearance
    const bodyColor = '#1a3d16'; // Dark green
    const bodyHighlight = '#2d5a27';
    const wingColor = '#4a8a42'; // Lighter green for wings
    const eyeColor = '#ffff00'; // Yellow glowing eyes
    const fangColor = '#ffffff';
    
    // Animation offsets
    let wingOffset = 0;
    let bodyBobY = 0;
    let tailWag = 0;
    let glowSize = 0;
    
    switch (type) {
      case 'idle':
        wingOffset = Math.sin(frame * Math.PI / 2) * 4;
        bodyBobY = Math.sin(frame * Math.PI / 2) * 2;
        tailWag = Math.sin(frame * Math.PI / 2) * 3;
        break;
      case 'chase':
        wingOffset = Math.sin(frame * Math.PI / 2) * 6;
        bodyBobY = Math.sin(frame * Math.PI / 2) * 1;
        tailWag = Math.sin(frame * Math.PI / 2) * 4;
        break;
      case 'swoop':
        wingOffset = -2 - frame; // Wings back for diving
        bodyBobY = frame * 2;
        break;
      case 'shoot':
        wingOffset = Math.sin(frame * Math.PI / 2) * 3;
        if (frame >= 2) glowSize = (frame - 2) * 3;
        break;
      case 'hurt':
        wingOffset = -5;
        bodyBobY = frame * 2;
        break;
      case 'death':
        wingOffset = -frame * 2;
        bodyBobY = frame * 4;
        break;
    }
    
    const bodyY = cy + bodyBobY;
    
    // Draw shadow (when not dying)
    if (type !== 'death') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.beginPath();
      ctx.ellipse(cx, y + height - 4, 12, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Draw tail
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, bodyY + 10);
    ctx.quadraticCurveTo(cx + tailWag, bodyY + 16, cx + tailWag * 2, bodyY + 22);
    ctx.stroke();
    
    // Tail tip
    ctx.fillStyle = wingColor;
    ctx.beginPath();
    ctx.moveTo(cx + tailWag * 2 - 3, bodyY + 20);
    ctx.lineTo(cx + tailWag * 2, bodyY + 26);
    ctx.lineTo(cx + tailWag * 2 + 3, bodyY + 20);
    ctx.closePath();
    ctx.fill();
    
    // Draw wings (flapping animation)
    ctx.fillStyle = wingColor;
    
    // Left wing
    ctx.beginPath();
    ctx.moveTo(cx - 8, bodyY - 2);
    ctx.quadraticCurveTo(cx - 18, bodyY - 12 - wingOffset, cx - 20, bodyY - 4 - wingOffset);
    ctx.quadraticCurveTo(cx - 18, bodyY + 6 + wingOffset, cx - 8, bodyY + 4);
    ctx.closePath();
    ctx.fill();
    
    // Left wing membrane detail
    ctx.fillStyle = bodyHighlight;
    ctx.beginPath();
    ctx.moveTo(cx - 10, bodyY - 1);
    ctx.quadraticCurveTo(cx - 16, bodyY - 8 - wingOffset * 0.8, cx - 17, bodyY - 2 - wingOffset * 0.8);
    ctx.quadraticCurveTo(cx - 15, bodyY + 4 + wingOffset * 0.8, cx - 10, bodyY + 3);
    ctx.closePath();
    ctx.fill();
    
    // Right wing
    ctx.fillStyle = wingColor;
    ctx.beginPath();
    ctx.moveTo(cx + 8, bodyY - 2);
    ctx.quadraticCurveTo(cx + 18, bodyY - 12 - wingOffset, cx + 20, bodyY - 4 - wingOffset);
    ctx.quadraticCurveTo(cx + 18, bodyY + 6 + wingOffset, cx + 8, bodyY + 4);
    ctx.closePath();
    ctx.fill();
    
    // Right wing membrane detail
    ctx.fillStyle = bodyHighlight;
    ctx.beginPath();
    ctx.moveTo(cx + 10, bodyY - 1);
    ctx.quadraticCurveTo(cx + 16, bodyY - 8 - wingOffset * 0.8, cx + 17, bodyY - 2 - wingOffset * 0.8);
    ctx.quadraticCurveTo(cx + 15, bodyY + 4 + wingOffset * 0.8, cx + 10, bodyY + 3);
    ctx.closePath();
    ctx.fill();
    
    // Draw body (oval shape)
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.ellipse(cx, bodyY, 10, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    
    // Body highlight
    ctx.fillStyle = bodyHighlight;
    ctx.beginPath();
    ctx.ellipse(cx - 2, bodyY - 4, 4, 6, -0.3, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw head
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(cx, bodyY - 12, 9, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw ears (pointed)
    ctx.fillStyle = bodyColor;
    // Left ear
    ctx.beginPath();
    ctx.moveTo(cx - 7, bodyY - 18);
    ctx.lineTo(cx - 4, bodyY - 26);
    ctx.lineTo(cx - 1, bodyY - 18);
    ctx.closePath();
    ctx.fill();
    
    // Right ear
    ctx.beginPath();
    ctx.moveTo(cx + 7, bodyY - 18);
    ctx.lineTo(cx + 4, bodyY - 26);
    ctx.lineTo(cx + 1, bodyY - 18);
    ctx.closePath();
    ctx.fill();
    
    // Inner ear
    ctx.fillStyle = '#ff6666';
    ctx.beginPath();
    ctx.moveTo(cx - 6, bodyY - 19);
    ctx.lineTo(cx - 4, bodyY - 23);
    ctx.lineTo(cx - 2, bodyY - 19);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 6, bodyY - 19);
    ctx.lineTo(cx + 4, bodyY - 23);
    ctx.lineTo(cx + 2, bodyY - 19);
    ctx.closePath();
    ctx.fill();
    
    // Draw eyes (glowing yellow)
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(cx - 4, bodyY - 14, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 4, bodyY - 14, 3, 0, Math.PI * 2);
    ctx.fill();
    
    // Eye pupils
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(cx - 4, bodyY - 14, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 4, bodyY - 14, 1.5, 0, Math.PI * 2);
    ctx.fill();
    
    // Eye glow effect
    ctx.fillStyle = 'rgba(255, 255, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(cx - 4, bodyY - 14, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 4, bodyY - 14, 5, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw mouth with fangs
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(cx, bodyY - 7, 4, 2, 0, 0, Math.PI);
    ctx.fill();
    
    // Fangs
    ctx.fillStyle = fangColor;
    ctx.beginPath();
    ctx.moveTo(cx - 3, bodyY - 7);
    ctx.lineTo(cx - 2, bodyY - 4);
    ctx.lineTo(cx - 1, bodyY - 7);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 3, bodyY - 7);
    ctx.lineTo(cx + 2, bodyY - 4);
    ctx.lineTo(cx + 1, bodyY - 7);
    ctx.closePath();
    ctx.fill();
    
    // Draw claws on wings
    ctx.fillStyle = '#333333';
    // Left wing claws
    ctx.beginPath();
    ctx.moveTo(cx - 18, bodyY - 6 - wingOffset);
    ctx.lineTo(cx - 22, bodyY - 10 - wingOffset);
    ctx.lineTo(cx - 17, bodyY - 4 - wingOffset);
    ctx.closePath();
    ctx.fill();
    // Right wing claws
    ctx.beginPath();
    ctx.moveTo(cx + 18, bodyY - 6 - wingOffset);
    ctx.lineTo(cx + 22, bodyY - 10 - wingOffset);
    ctx.lineTo(cx + 17, bodyY - 4 - wingOffset);
    ctx.closePath();
    ctx.fill();
    
    // Shoot animation glow
    if (type === 'shoot' && glowSize > 0) {
      const shootGradient = ctx.createRadialGradient(
        cx, bodyY + 12, 0,
        cx, bodyY + 12, glowSize + 4
      );
      shootGradient.addColorStop(0, 'rgba(102, 255, 102, 0.8)');
      shootGradient.addColorStop(0.5, 'rgba(51, 204, 51, 0.4)');
      shootGradient.addColorStop(1, 'rgba(51, 204, 51, 0)');
      ctx.fillStyle = shootGradient;
      ctx.beginPath();
      ctx.arc(cx, bodyY + 12, glowSize + 4, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Hurt flash
    if (type === 'hurt') {
      ctx.fillStyle = 'rgba(255, 100, 100, 0.5)';
      ctx.beginPath();
      ctx.ellipse(cx, bodyY, 15, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Death animation effects
    if (type === 'death') {
      // Fade out
      const alpha = Math.max(0, 1 - frame / 5);
      ctx.fillStyle = `rgba(26, 61, 22, ${alpha})`;
      ctx.fillRect(x, y, width, height);
      
      // Particle dissipation
      if (frame >= 2) {
        ctx.fillStyle = '#ffff00';
        for (let i = 0; i < frame * 3; i++) {
          const px = cx + (Math.random() - 0.5) * 40;
          const py = cy + (Math.random() - 0.5) * 40;
          ctx.fillRect(px, py, 2, 2);
        }
      }
    }
  }

  /**
   * Creates animations for the flying enemy
   */
  createAnimations() {
    const anims = this.scene.anims;
    
    // Idle animation (wing flap)
    if (!anims.exists('flying_idle')) {
      anims.create({
        key: 'flying_idle',
        frames: anims.generateFrameNumbers('flying_enemy_idle', { start: 0, end: 3 }),
        frameRate: 10,
        repeat: -1
      });
    }
    
    // Chase animation (faster wing flap)
    if (!anims.exists('flying_chase')) {
      anims.create({
        key: 'flying_chase',
        frames: anims.generateFrameNumbers('flying_enemy_chase', { start: 0, end: 3 }),
        frameRate: 14,
        repeat: -1
      });
    }
    
    // Swoop animation
    if (!anims.exists('flying_swoop')) {
      anims.create({
        key: 'flying_swoop',
        frames: anims.generateFrameNumbers('flying_enemy_swoop', { start: 0, end: 2 }),
        frameRate: 12,
        repeat: 0
      });
    }
    
    // Shoot animation
    if (!anims.exists('flying_shoot')) {
      anims.create({
        key: 'flying_shoot',
        frames: anims.generateFrameNumbers('flying_enemy_shoot', { start: 0, end: 3 }),
        frameRate: 10,
        repeat: 0
      });
    }
    
    // Hurt animation
    if (!anims.exists('flying_hurt')) {
      anims.create({
        key: 'flying_hurt',
        frames: anims.generateFrameNumbers('flying_enemy_hurt', { start: 0, end: 1 }),
        frameRate: 8,
        repeat: 0
      });
    }
    
    // Death animation
    if (!anims.exists('flying_death')) {
      anims.create({
        key: 'flying_death',
        frames: anims.generateFrameNumbers('flying_enemy_death', { start: 0, end: 5 }),
        frameRate: 10,
        repeat: 0
      });
    }
  }

  /**
   * Main update loop with flying-specific behavior
   * @param {number} delta - Time since last frame in ms
   */
  update(delta) {
    if (!this.active || this.state === BaseEnemy.States.DEAD) return;
    
    // Update floating animation
    this.updateFloating();
    
    // Update cooldowns
    this.updateTimers(delta);
    
    // Update shoot cooldown tracking
    const now = this.scene.time.now;
    const canShoot = (now - this.lastShootTime) >= this.shootCooldown;
    
    // Check for hit stun
    if (this.hitStunDuration > 0) {
      return;
    }
    
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    const distance = this.calculateDistanceToPlayer();
    
    // Update state machine
    this.updateFlyingState(distance, canShoot);
    
    // Execute current state behavior
    this.executeFlyingState(delta, player, distance, canShoot);
    
    // Update facing direction
    this.updateFacing(player);
  }

  /**
   * Updates the floating/hovering animation
   */
  updateFloating() {
    this.floatOffset += this.floatSpeed;
    
    // Smooth floating motion (only when not swooping)
    if (this.state !== 'swoop' && this.swoopPhase !== 'dive') {
      const targetY = this.baseY + Math.sin(this.floatOffset) * this.floatAmplitude;
      this.y = Phaser.Math.Linear(this.y, targetY, 0.1);
    }
  }

  /**
   * Updates state machine with flying-specific logic
   * @param {number} distance - Distance to player
   * @param {boolean} canShoot - Whether shooting cooldown has elapsed
   */
  updateFlyingState(distance, canShoot) {
    // Dead state is terminal
    if (this.state === BaseEnemy.States.DEAD) return;
    
    // In swoop state, maintain until complete
    if (this.state === 'swoop') return;
    
    // State transition logic
    if (distance < this.attackRange && canShoot) {
      // Choose between swoop and shoot based on position
      if (this.y < this.getPlayer()?.y - 40 && Math.random() < 0.4) {
        this.transitionToState('swoop');
      } else {
        this.transitionToState(BaseEnemy.States.ATTACK);
      }
    } else if (distance < this.detectionRange) {
      this.transitionToState(BaseEnemy.States.CHASE);
    } else {
      this.transitionToState(BaseEnemy.States.IDLE);
    }
  }

  /**
   * Executes the current state's behavior for flying enemy
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   * @param {boolean} canShoot - Whether shooting is available
   */
  executeFlyingState(delta, player, distance, canShoot) {
    switch (this.state) {
      case BaseEnemy.States.IDLE:
        this.updateFlyingIdle(delta, player, distance);
        break;
      case BaseEnemy.States.CHASE:
        this.updateFlyingChase(delta, player, distance);
        break;
      case BaseEnemy.States.ATTACK:
        this.updateFlyingAttack(delta, player, distance, canShoot);
        break;
      case 'swoop':
        this.updateSwoop(delta, player, distance);
        break;
      case BaseEnemy.States.RETREAT:
        this.updateFlyingRetreat(delta, player, distance);
        break;
    }
  }

  /**
   * IDLE state - gentle hovering patrol
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateFlyingIdle(delta, player, distance) {
    // Gentle horizontal drift
    if (Math.random() < 0.02) {
      this.setVelocityX((Math.random() - 0.5) * this.speed * 0.4);
    }
    
    // Slow down gradually
    this.setVelocityX(this.body.velocity.x * 0.98);
    
    // Play idle animation
    if (this.anims.currentAnim?.key !== 'flying_idle') {
      this.play('flying_idle');
    }
  }

  /**
   * CHASE state - pursue player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateFlyingChase(delta, player, distance) {
    // Move toward player horizontally
    const direction = player.x < this.x ? -1 : 1;
    this.setVelocityX(direction * this.speed);
    
    // Adjust height to hover above player
    const targetY = player.y - this.hoverHeight;
    const yDiff = targetY - this.y;
    this.setVelocityY(yDiff * 0.5);
    
    // Update base Y for floating animation
    this.baseY = this.y;
    
    // Play chase animation
    if (this.anims.currentAnim?.key !== 'flying_chase') {
      this.play('flying_chase');
    }
  }

  /**
   * ATTACK state - ranged projectile attack
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   * @param {boolean} canShoot - Whether shooting is available
   */
  updateFlyingAttack(delta, player, distance, canShoot) {
    // Slow horizontal movement while attacking
    this.setVelocityX(this.body.velocity.x * 0.95);
    
    // Shoot if ready
    if (canShoot && this.attackCooldown <= 0) {
      this.shoot();
    }
    
    // Return to chase after shooting
    if (this.anims.currentAnim?.key === 'flying_shoot' && 
        this.anims.currentFrame?.index >= 3) {
      this.transitionToState(BaseEnemy.States.CHASE);
    }
  }

  /**
   * Swoop attack behavior
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateSwoop(delta, player, distance) {
    if (!this.swoopPhase) {
      // Initialize swoop
      this.swoopPhase = 'approach';
      this.swoopTarget = { x: player.x, y: player.y };
      this.originalY = this.y;
      this.play('flying_swoop');
    }
    
    switch (this.swoopPhase) {
      case 'approach':
        // Move to position above target
        const aboveTargetY = this.swoopTarget.y - 80;
        
        this.setVelocityX((this.swoopTarget.x - this.x) * 3);
        this.setVelocityY((aboveTargetY - this.y) * 3);
        
        // Check if in position to dive
        if (Math.abs(this.x - this.swoopTarget.x) < 20 && 
            Math.abs(this.y - aboveTargetY) < 20) {
          this.swoopPhase = 'dive';
        }
        break;
        
      case 'dive':
        // Dive down rapidly
        this.setVelocityY(this.swoopSpeed);
        this.setVelocityX(0);
        
        // Check for collision with player or ground
        if (distance < this.attackRange || this.body.touching.down) {
          // Deal damage if close to player
          if (distance < this.attackRange) {
            this.dealDamageToPlayer(player);
          }
          this.swoopPhase = 'ascend';
        }
        
        // Also ascend if passed the target
        if (this.y > this.swoopTarget.y + 30) {
          this.swoopPhase = 'ascend';
        }
        break;
        
      case 'ascend':
        // Fly back up
        this.setVelocityY(-this.swoopSpeed * 0.6);
        this.setVelocityX((this.x < player.x ? 1 : -1) * this.speed * 0.5);
        
        // Check if returned to safe height
        if (this.y <= this.originalY - 40 || this.y <= this.baseY - 40) {
          this.completeSwoop();
        }
        break;
    }
  }

  /**
   * Completes the swoop attack
   */
  completeSwoop() {
    this.swoopPhase = null;
    this.swoopTarget = null;
    this.baseY = this.y;
    this.attackCooldown = this.attackRate;
    this.transitionToState(BaseEnemy.States.CHASE);
  }

  /**
   * RETREAT state - back away from player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateFlyingRetreat(delta, player, distance) {
    // Move away from player
    const direction = player.x < this.x ? 1 : -1;
    this.setVelocityX(direction * this.speed);
    
    // Rise up while retreating
    this.setVelocityY(-this.speed * 0.5);
    
    // Update base Y
    this.baseY = this.y;
    
    // Return to chase when far enough
    if (distance > this.detectionRange * 0.8) {
      this.transitionToState(BaseEnemy.States.CHASE);
    }
  }

  /**
   * Shoots a projectile at the player
   */
  shoot() {
    if (this.attackCooldown > 0) return;
    
    const now = this.scene.time.now;
    if (now - this.lastShootTime < this.shootCooldown) return;
    
    this.lastShootTime = now;
    this.attackCooldown = this.attackRate;
    this.play('flying_shoot');
    
    // Create projectile on shoot frame
    this.scene.time.delayedCall(200, () => {
      if (!this.active || this.state === BaseEnemy.States.DEAD) return;
      this.createProjectile();
    });
  }

  /**
   * Creates a projectile aimed at the player
   */
  createProjectile() {
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    // Create projectile
    const projectile = this.projectiles.create(
      this.x,
      this.y + 8,
      this.projectileTextureKey
    );
    
    if (!projectile) return;
    
    // Calculate angle to player with prediction
    const playerVelocity = player.body?.velocity || { x: 0, y: 0 };
    const prediction = 0.2;
    const targetX = player.x + playerVelocity.x * prediction;
    const targetY = player.y + playerVelocity.y * prediction;
    
    const angle = Phaser.Math.Angle.Between(this.x, this.y, targetX, targetY);
    
    // Set velocity
    projectile.setVelocity(
      Math.cos(angle) * this.projectileSpeed,
      Math.sin(angle) * this.projectileSpeed
    );
    
    // Set rotation
    projectile.setRotation(angle);
    
    // Configure physics
    projectile.body.setAllowGravity(false);
    projectile.body.setSize(8, 8);
    
    // Store damage
    projectile.setData('damage', this.damage);
    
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
    
    // Auto-destroy
    this.scene.time.delayedCall(this.projectileLifetime, () => {
      if (projectile && projectile.active) {
        this.destroyProjectile(projectile);
      }
    });
  }

  /**
   * Called when projectile hits player
   */
  onProjectileHitPlayer(projectile, player) {
    if (!projectile.active) return;
    
    const damage = projectile.getData('damage') || this.damage;
    
    if (typeof player.takeDamage === 'function') {
      player.takeDamage(damage);
    }
    
    this.createHitEffect(projectile.x, projectile.y);
    this.destroyProjectile(projectile);
  }

  /**
   * Called when projectile hits wall
   */
  onProjectileHitWall(projectile, wall) {
    if (!projectile.active) return;
    
    this.createHitEffect(projectile.x, projectile.y);
    this.destroyProjectile(projectile);
  }

  /**
   * Destroys a projectile
   */
  destroyProjectile(projectile) {
    if (projectile && projectile.active) {
      this.projectiles.remove(projectile, true, true);
    }
  }

  /**
   * Creates a hit effect
   */
  createHitEffect(x, y) {
    if (this.scene.particleManager) {
      this.scene.particleManager.createHitEffect(x, y, { 
        intensity: 5,
        color: 0x33cc33 
      });
    } else {
      // Fallback particles
      const particles = this.scene.add.particles(x, y, 'particle_circle', {
        speed: { min: 20, max: 60 },
        scale: { start: 0.4, end: 0 },
        lifespan: 200,
        quantity: 6,
        tint: 0x33cc33,
        emitting: false
      });
      
      particles.explode();
      this.scene.time.delayedCall(250, () => {
        if (particles && particles.active) {
          particles.destroy();
        }
      });
    }
  }

  /**
   * Take damage with retreat behavior
   * @param {number} amount - Damage amount
   * @returns {boolean} True if damage was applied
   */
  takeDamage(amount) {
    const result = super.takeDamage(amount);
    
    // Interrupt swoop and retreat when hit
    if (result && this.state === 'swoop') {
      this.swoopPhase = null;
      this.swoopTarget = null;
      this.setVelocityY(-this.speed);
      this.baseY = this.y;
    }
    
    // Retreat after taking damage if not dead
    if (result && this.state !== BaseEnemy.States.DEAD && this.hp > 0) {
      this.transitionToState(BaseEnemy.States.RETREAT);
    }
    
    return result;
  }

  /**
   * Override death to clean up projectiles
   */
  die() {
    // Clear projectiles
    this.projectiles.clear(true, true);
    
    super.die();
  }

  /**
   * Clean up when destroyed
   */
  destroy() {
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
    this.projectiles.clear(true, true);
    this.swoopPhase = null;
    this.swoopTarget = null;
    this.baseY = y;
    this.lastShootTime = 0;
    
    super.reset(x, y);
    
    // Re-disable gravity
    this.body.setAllowGravity(false);
  }

  /**
   * Gets flying enemy info
   * @returns {Object} Enemy info with flying-specific data
   */
  getInfo() {
    const baseInfo = super.getInfo();
    return {
      ...baseInfo,
      baseY: this.baseY,
      swoopPhase: this.swoopPhase,
      activeProjectiles: this.projectiles.getLength(),
      canShoot: (this.scene.time.now - this.lastShootTime) >= this.shootCooldown
    };
  }
}

export default FlyingEnemy;
