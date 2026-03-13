/**
 * MeleeEnemy.js
 * Close-range combat enemy type
 * Rushes at player and attacks with melee strikes
 */

import { BaseEnemy } from './BaseEnemy';

/**
 * Default configuration for Melee Enemy
 */
const DEFAULT_CONFIG = {
  hp: 50,
  maxHP: 50,
  damage: 10,
  speed: 100,
  attackRange: 45,
  attackRate: 800,
  detectionRange: 200,
  scoreValue: 15,
  contactDamage: 8,
  frameWidth: 32,
  frameHeight: 48,
  rushSpeedMultiplier: 1.5,
  chargeUpTime: 300 // ms before rushing attack
};

/**
 * Melee Enemy Class
 * Aggressive enemy that charges at the player and attacks in melee range
 * @extends BaseEnemy
 */
export class MeleeEnemy extends BaseEnemy {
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
      type: BaseEnemy.Types.MELEE
    };
    
    // Generate texture if needed
    const textureKey = MeleeEnemy.getTextureKey(scene);
    
    super(scene, x, y, textureKey, enemyConfig);
    
    // Melee-specific properties
    this.rushSpeed = this.speed * enemyConfig.rushSpeedMultiplier;
    this.chargeUpTime = enemyConfig.chargeUpTime;
    this.isCharging = false;
    this.chargeTimer = 0;
    
    // Combo attack system
    this.comboCount = 0;
    this.maxCombo = 3;
    this.comboTimer = 0;
    this.comboWindow = 1000; // ms to continue combo
    
    // Rush attack
    this.isRushing = false;
    this.rushDirection = 0;
    this.rushDuration = 400;
    this.rushTimer = 0;
    
    // Configure physics body
    this.body.setSize(24, 40);
    this.body.setOffset(4, 8);
  }

  /**
   * Gets or creates the texture key for melee enemy
   * @param {Phaser.Scene} scene - The game scene
   * @returns {string} Texture key
   */
  static getTextureKey(scene) {
    const key = 'melee_enemy';
    
    if (!scene.textures.exists(key)) {
      MeleeEnemy.generateTextures(scene);
    }
    
    return key;
  }

  /**
   * Generates sprite sheet textures for melee enemy
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateTextures(scene) {
    const frameWidth = 32;
    const frameHeight = 48;
    
    // Generate idle animation (4 frames)
    const idleCanvas = MeleeEnemy.createSpriteSheet(scene, 'idle', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('melee_enemy_idle', idleCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate walk animation (6 frames)
    const walkCanvas = MeleeEnemy.createSpriteSheet(scene, 'walk', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('melee_enemy_walk', walkCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate attack animation (5 frames)
    const attackCanvas = MeleeEnemy.createSpriteSheet(scene, 'attack', frameWidth, frameHeight, 5);
    scene.textures.addSpriteSheet('melee_enemy_attack', attackCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate death animation (6 frames)
    const deathCanvas = MeleeEnemy.createSpriteSheet(scene, 'death', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('melee_enemy_death', deathCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Set default texture
    if (!scene.textures.exists('melee_enemy')) {
      const defaultCanvas = document.createElement('canvas');
      defaultCanvas.width = frameWidth;
      defaultCanvas.height = frameHeight;
      const ctx = defaultCanvas.getContext('2d');
      MeleeEnemy.drawFrame(ctx, 0, 0, frameWidth, frameHeight, 0, 'idle');
      scene.textures.addCanvas('melee_enemy', defaultCanvas);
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
      MeleeEnemy.drawFrame(ctx, offsetX, 0, frameWidth, frameHeight, i, type);
    }
    
    return canvas;
  }

  /**
   * Draws a single frame of the melee enemy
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
    
    // Colors
    const armorColor = '#4a4a4a'; // Dark gray armor
    const armorHighlight = '#6a6a6a';
    const skinColor = '#d4a574';
    const eyeColor = '#ff3333'; // Red eyes
    const weaponColor = '#8b4513'; // Brown handle
    const bladeColor = '#c0c0c0'; // Silver blade
    
    // Animation offsets
    let bodyBobY = 0;
    let armAngle = 0;
    let legOffset = 0;
    
    switch (type) {
      case 'idle':
        bodyBobY = Math.sin(frame * Math.PI / 2) * 2;
        break;
      case 'walk':
        legOffset = Math.sin(frame * Math.PI / 3) * 4;
        bodyBobY = Math.abs(Math.sin(frame * Math.PI / 3)) * 2;
        break;
      case 'attack':
        armAngle = -frame * 15;
        if (frame >= 3) armAngle = (frame - 3) * 30;
        break;
      case 'death':
        bodyBobY = frame * 3;
        break;
    }
    
    // Body position with animation
    const bodyY = cy + bodyBobY;
    
    // Draw shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, y + height - 4, 10, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw legs
    ctx.fillStyle = armorColor;
    // Left leg
    ctx.fillRect(cx - 8 - legOffset, bodyY + 12, 6, 16);
    // Right leg
    ctx.fillRect(cx + 2 + legOffset, bodyY + 12, 6, 16);
    
    // Draw boots
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(cx - 10 - legOffset, bodyY + 26, 8, 4);
    ctx.fillRect(cx + 2 + legOffset, bodyY + 26, 8, 4);
    
    // Draw torso (armor)
    ctx.fillStyle = armorColor;
    ctx.fillRect(cx - 10, bodyY - 8, 20, 22);
    
    // Armor details
    ctx.fillStyle = armorHighlight;
    ctx.fillRect(cx - 8, bodyY - 6, 4, 4);
    ctx.fillRect(cx + 4, bodyY - 6, 4, 4);
    
    // Draw belt
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(cx - 10, bodyY + 10, 20, 3);
    
    // Draw arms
    ctx.fillStyle = armorColor;
    // Left arm (back)
    ctx.fillRect(cx - 14, bodyY - 6, 5, 14);
    // Right arm (with weapon)
    ctx.save();
    ctx.translate(cx + 10, bodyY - 4);
    ctx.rotate(armAngle * Math.PI / 180);
    ctx.fillRect(0, 0, 5, 14);
    
    // Draw weapon (katana)
    if (type === 'attack' && frame >= 2) {
      ctx.fillStyle = bladeColor;
      ctx.fillRect(2, 10, 3, 18);
      ctx.fillStyle = weaponColor;
      ctx.fillRect(1, 8, 5, 4);
    }
    ctx.restore();
    
    // Draw head
    ctx.fillStyle = armorColor;
    ctx.fillRect(cx - 8, bodyY - 20, 16, 14);
    
    // Draw mask (lower face)
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(cx - 6, bodyY - 10, 12, 6);
    
    // Draw eyes (glowing red)
    ctx.fillStyle = eyeColor;
    ctx.fillRect(cx - 5, bodyY - 16, 3, 3);
    ctx.fillRect(cx + 2, bodyY - 16, 3, 3);
    
    // Eye glow effect
    ctx.fillStyle = 'rgba(255, 50, 50, 0.3)';
    ctx.beginPath();
    ctx.arc(cx - 3.5, bodyY - 14.5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 3.5, bodyY - 14.5, 4, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw headband/scarf tail
    ctx.fillStyle = '#8b0000';
    const scarfWave = Math.sin(frame * Math.PI / 2) * 3;
    ctx.beginPath();
    ctx.moveTo(cx - 8, bodyY - 18);
    ctx.quadraticCurveTo(cx - 16, bodyY - 16 + scarfWave, cx - 20, bodyY - 12 + scarfWave);
    ctx.quadraticCurveTo(cx - 16, bodyY - 14 + scarfWave, cx - 8, bodyY - 16);
    ctx.fill();
    
    // Death animation effects
    if (type === 'death' && frame >= 3) {
      ctx.fillStyle = `rgba(255, 255, 255, ${1 - (frame - 3) / 3})`;
      ctx.fillRect(x, y, width, height);
    }
  }

  /**
   * Creates animations for the melee enemy
   */
  createAnimations() {
    const anims = this.scene.anims;
    
    // Idle animation
    if (!anims.exists('melee_idle')) {
      anims.create({
        key: 'melee_idle',
        frames: anims.generateFrameNumbers('melee_enemy_idle', { start: 0, end: 3 }),
        frameRate: 8,
        repeat: -1
      });
    }
    
    // Walk animation
    if (!anims.exists('melee_walk')) {
      anims.create({
        key: 'melee_walk',
        frames: anims.generateFrameNumbers('melee_enemy_walk', { start: 0, end: 5 }),
        frameRate: 10,
        repeat: -1
      });
    }
    
    // Attack animation
    if (!anims.exists('melee_attack')) {
      anims.create({
        key: 'melee_attack',
        frames: anims.generateFrameNumbers('melee_enemy_attack', { start: 0, end: 4 }),
        frameRate: 14,
        repeat: 0
      });
    }
    
    // Death animation
    if (!anims.exists('melee_death')) {
      anims.create({
        key: 'melee_death',
        frames: anims.generateFrameNumbers('melee_enemy_death', { start: 0, end: 5 }),
        frameRate: 10,
        repeat: 0
      });
    }
  }

  /**
   * Override update for melee-specific behavior
   * @param {number} delta - Time since last frame in ms
   */
  update(delta) {
    // Update rush attack
    if (this.isRushing) {
      this.updateRush(delta);
      return;
    }
    
    // Update charge up
    if (this.isCharging) {
      this.updateCharge(delta);
      return;
    }
    
    // Update combo timer
    if (this.comboTimer > 0) {
      this.comboTimer -= delta;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
      }
    }
    
    // Call parent update
    super.update(delta);
  }

  /**
   * IDLE state with patrol
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateIdle(delta, player, distance) {
    // Patrol behavior
    if (this.body.touching.down) {
      const patrolSpeed = this.speed * 0.4;
      this.setVelocityX(this.patrolDirection * patrolSpeed);
    }
  }

  /**
   * CHASE state - rush toward player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateChase(delta, player, distance) {
    // Rush toward player at increased speed
    const direction = player.x < this.x ? -1 : 1;
    this.setVelocityX(direction * this.rushSpeed);
    
    // Play walk animation
    if (this.anims.currentAnim?.key !== 'melee_walk') {
      this.play('melee_walk');
    }
  }

  /**
   * ATTACK state - melee attack with combo system
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateAttack(delta, player, distance) {
    // Stop movement during attack
    this.setVelocityX(0);
    
    // Start charge if not already charging
    if (!this.isCharging && this.attackCooldown <= 0) {
      this.startCharge();
    }
  }

  /**
   * Starts charging up an attack
   */
  startCharge() {
    this.isCharging = true;
    this.chargeTimer = 0;
    
    // Visual feedback - slight tint
    this.setTint(0xffcccc);
  }

  /**
   * Updates charge timer
   * @param {number} delta - Time since last frame
   */
  updateCharge(delta) {
    this.chargeTimer += delta;
    
    if (this.chargeTimer >= this.chargeUpTime) {
      this.executeMeleeAttack();
      this.isCharging = false;
      this.clearTint();
    }
  }

  /**
   * Executes the melee attack
   */
  executeMeleeAttack() {
    this.attackCooldown = this.attackRate;
    this.play('melee_attack');
    
    // Deal damage on attack frame
    this.scene.time.delayedCall(150, () => {
      const player = this.getPlayer();
      if (player && this.isInAttackRange()) {
        // Combo damage multiplier
        const comboMultiplier = 1 + (this.comboCount * 0.2);
        const damage = Math.floor(this.damage * comboMultiplier);
        
        this.dealDamageToPlayer(player, damage);
        
        // Increment combo
        this.comboCount++;
        this.comboTimer = this.comboWindow;
        
        // Cap combo
        if (this.comboCount >= this.maxCombo) {
          this.comboCount = 0;
        }
        
        // Create slash effect
        this.createSlashEffect();
      }
    });
    
    // Return to chase after attack
    this.once('animationcomplete', (animation) => {
      if (animation.key === 'melee_attack') {
        if (this.state !== BaseEnemy.States.DEAD) {
          this.transitionToState(BaseEnemy.States.CHASE);
        }
      }
    });
  }

  /**
   * Creates a slash visual effect
   */
  createSlashEffect() {
    const slashX = this.x + (this.facing * 20);
    const slashY = this.y;
    
    if (this.scene.particleManager) {
      this.scene.particleManager.createSlashEffect(slashX, slashY, this.facing);
    }
  }

  /**
   * Starts a rush attack toward player
   */
  startRush() {
    const player = this.getPlayer();
    if (!player) return;
    
    this.isRushing = true;
    this.rushDirection = player.x < this.x ? -1 : 1;
    this.rushTimer = 0;
    
    this.setVelocityX(this.rushDirection * this.rushSpeed * 2);
  }

  /**
   * Updates rush attack
   * @param {number} delta - Time since last frame
   */
  updateRush(delta) {
    this.rushTimer += delta;
    
    if (this.rushTimer >= this.rushDuration) {
      this.isRushing = false;
      this.setVelocityX(0);
    }
  }

  /**
   * Take damage with combo interrupt
   * @param {number} amount - Damage amount
   * @returns {boolean} True if damage was applied
   */
  takeDamage(amount) {
    // Interrupt charge/rush when hit
    this.isCharging = false;
    this.isRushing = false;
    this.chargeTimer = 0;
    this.comboCount = 0;
    
    return super.takeDamage(amount);
  }

  /**
   * Gets melee enemy info
   * @returns {Object} Enemy info with melee-specific data
   */
  getInfo() {
    const baseInfo = super.getInfo();
    return {
      ...baseInfo,
      isCharging: this.isCharging,
      isRushing: this.isRushing,
      comboCount: this.comboCount,
      rushSpeed: this.rushSpeed
    };
  }
}

export default MeleeEnemy;
