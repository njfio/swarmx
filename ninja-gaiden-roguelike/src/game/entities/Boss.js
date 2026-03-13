/**
 * Boss.js
 * Boss enemy type - appears every 5 levels
 * Large, powerful enemy with multiple attack phases
 */

import { BaseEnemy } from './BaseEnemy';

/**
 * Default configuration for Boss Enemy
 */
const DEFAULT_CONFIG = {
  hp: 500,
  maxHP: 500,
  damage: 25,
  speed: 50,
  attackRange: 80,
  attackRate: 1200,
  detectionRange: 500,
  scoreValue: 500,
  contactDamage: 20,
  frameWidth: 48,
  frameHeight: 64,
  phaseTransitionHP: [0.6, 0.3], // HP percentages for phase transitions
  specialAttackCooldown: 3000,
  summonCooldown: 8000,
  maxSummons: 3
};

/**
 * Boss Attack Types
 */
const AttackType = {
  MELEE_SWIPE: 'melee_swipe',
  GROUND_SLAM: 'ground_slam',
  CHARGE: 'charge',
  SUMMON: 'summon',
  SPECIAL: 'special'
};

/**
 * Boss Enemy Class
 * Powerful boss with multiple attack phases and special abilities
 * @extends BaseEnemy
 */
export class Boss extends BaseEnemy {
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
      type: BaseEnemy.Types.BOSS
    };
    
    // Generate texture if needed
    const textureKey = Boss.getTextureKey(scene);
    
    super(scene, x, y, textureKey, enemyConfig);
    
    // Boss-specific properties
    this.phase = 1;
    this.maxPhases = 3;
    this.phaseTransitionHP = enemyConfig.phaseTransitionHP;
    this.specialAttackCooldown = enemyConfig.specialAttackCooldown;
    this.summonCooldown = enemyConfig.summonCooldown;
    this.maxSummons = enemyConfig.maxSummons;
    
    // Attack tracking
    this.currentAttack = null;
    this.attackPhase = 0;
    this.specialAttackTimer = 0;
    this.summonTimer = 0;
    this.summonedEnemies = [];
    
    // Charge attack
    this.isCharging = false;
    this.chargeDirection = 0;
    this.chargeSpeed = 300;
    this.chargeDuration = 600;
    this.chargeTimer = 0;
    
    // Ground slam
    this.slamRadius = 120;
    this.slamDamage = this.damage * 1.5;
    
    // Phase-specific stat multipliers
    this.phaseSpeedMultiplier = [1, 1.2, 1.5];
    this.phaseDamageMultiplier = [1, 1.3, 1.6];
    this.phaseAttackRateMultiplier = [1, 0.85, 0.7];
    
    // Configure physics body - larger hitbox
    this.body.setSize(40, 56);
    this.body.setOffset(4, 8);
    
    // Initial animation
    this.play('boss_idle');
  }

  /**
   * Gets or creates the texture key for boss
   * @param {Phaser.Scene} scene - The game scene
   * @returns {string} Texture key
   */
  static getTextureKey(scene) {
    const key = 'boss';
    
    if (!scene.textures.exists(key)) {
      Boss.generateTextures(scene);
    }
    
    return key;
  }

  /**
   * Generates sprite sheet textures for boss
   * @param {Phaser.Scene} scene - The game scene
   */
  static generateTextures(scene) {
    const frameWidth = 48;
    const frameHeight = 64;
    
    // Generate idle animation (4 frames)
    const idleCanvas = Boss.createSpriteSheet(scene, 'idle', frameWidth, frameHeight, 4);
    scene.textures.addSpriteSheet('boss_idle', idleCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate walk animation (6 frames)
    const walkCanvas = Boss.createSpriteSheet(scene, 'walk', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('boss_walk', walkCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate attack animation (6 frames)
    const attackCanvas = Boss.createSpriteSheet(scene, 'attack', frameWidth, frameHeight, 6);
    scene.textures.addSpriteSheet('boss_attack', attackCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate special attack animation (8 frames)
    const specialCanvas = Boss.createSpriteSheet(scene, 'special', frameWidth, frameHeight, 8);
    scene.textures.addSpriteSheet('boss_special', specialCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate hurt animation (2 frames)
    const hurtCanvas = Boss.createSpriteSheet(scene, 'hurt', frameWidth, frameHeight, 2);
    scene.textures.addSpriteSheet('boss_hurt', hurtCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Generate death animation (8 frames)
    const deathCanvas = Boss.createSpriteSheet(scene, 'death', frameWidth, frameHeight, 8);
    scene.textures.addSpriteSheet('boss_death', deathCanvas, { 
      frameWidth, 
      frameHeight 
    });
    
    // Set default texture
    if (!scene.textures.exists('boss_default')) {
      const defaultCanvas = document.createElement('canvas');
      defaultCanvas.width = frameWidth;
      defaultCanvas.height = frameHeight;
      const ctx = defaultCanvas.getContext('2d');
      Boss.drawFrame(ctx, 0, 0, frameWidth, frameHeight, 0, 'idle', 1);
      scene.textures.addCanvas('boss_default', defaultCanvas);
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
      Boss.drawFrame(ctx, offsetX, 0, frameWidth, frameHeight, i, type, 1);
    }
    
    return canvas;
  }

  /**
   * Draws a single frame of the boss (large demon warrior)
   * @param {CanvasRenderingContext2D} ctx - Canvas context
   * @param {number} x - X offset
   * @param {number} y - Y offset
   * @param {number} width - Frame width
   * @param {number} height - Frame height
   * @param {number} frame - Frame number
   * @param {string} type - Animation type
   * @param {number} phase - Boss phase (affects coloring)
   */
  static drawFrame(ctx, x, y, width, height, frame, type, phase = 1) {
    const cx = x + width / 2;
    const cy = y + height / 2;
    
    // Colors based on phase
    let armorColor, armorHighlight, skinColor, eyeColor, weaponColor, auraColor;
    
    switch (phase) {
      case 1:
        armorColor = '#4a0000'; // Dark red
        armorHighlight = '#8b0000';
        skinColor = '#8b4513';
        eyeColor = '#ff6600';
        weaponColor = '#666666';
        auraColor = 'rgba(255, 100, 0, 0.3)';
        break;
      case 2:
        armorColor = '#4a004a'; // Dark purple
        armorHighlight = '#8b008b';
        skinColor = '#6b3570';
        eyeColor = '#ff00ff';
        weaponColor = '#888888';
        auraColor = 'rgba(255, 0, 255, 0.3)';
        break;
      case 3:
        armorColor = '#000000'; // Black
        armorHighlight = '#333333';
        skinColor = '#4a0000';
        eyeColor = '#ff0000';
        weaponColor = '#aaaaaa';
        auraColor = 'rgba(255, 0, 0, 0.5)';
        break;
      default:
        armorColor = '#4a0000';
        armorHighlight = '#8b0000';
        skinColor = '#8b4513';
        eyeColor = '#ff6600';
        weaponColor = '#666666';
        auraColor = 'rgba(255, 100, 0, 0.3)';
    }
    
    // Animation offsets
    let bodyBobY = 0;
    let armAngle = 0;
    let legOffset = 0;
    let weaponAngle = 0;
    let auraSize = 0;
    
    switch (type) {
      case 'idle':
        bodyBobY = Math.sin(frame * Math.PI / 2) * 2;
        auraSize = 30 + Math.sin(frame * Math.PI / 2) * 5;
        break;
      case 'walk':
        legOffset = Math.sin(frame * Math.PI / 3) * 5;
        bodyBobY = Math.abs(Math.sin(frame * Math.PI / 3)) * 3;
        break;
      case 'attack':
        weaponAngle = -frame * 20;
        if (frame >= 3) weaponAngle = (frame - 3) * 40 - 60;
        armAngle = frame * 8;
        break;
      case 'special':
        auraSize = 40 + frame * 5;
        bodyBobY = Math.sin(frame * Math.PI / 4) * 4;
        if (frame >= 4) {
          weaponAngle = (frame - 4) * 30;
        }
        break;
      case 'hurt':
        bodyBobY = frame * 3;
        break;
      case 'death':
        bodyBobY = frame * 5;
        if (frame >= 4) {
          auraSize = (frame - 4) * 10;
        }
        break;
    }
    
    const bodyY = cy + bodyBobY;
    
    // Draw aura/glow effect (phase 2+)
    if (phase >= 2 && type !== 'death') {
      ctx.fillStyle = auraColor;
      ctx.beginPath();
      ctx.arc(cx, bodyY, auraSize, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Draw shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, y + height - 4, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw legs
    ctx.fillStyle = armorColor;
    // Left leg
    ctx.fillRect(cx - 14 - legOffset, bodyY + 16, 10, 24);
    // Right leg
    ctx.fillRect(cx + 4 + legOffset, bodyY + 16, 10, 24);
    
    // Draw boots
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(cx - 16 - legOffset, bodyY + 36, 14, 6);
    ctx.fillRect(cx + 2 + legOffset, bodyY + 36, 14, 6);
    
    // Boot spikes
    ctx.fillStyle = weaponColor;
    ctx.beginPath();
    ctx.moveTo(cx - 14 - legOffset, bodyY + 36);
    ctx.lineTo(cx - 10 - legOffset, bodyY + 30);
    ctx.lineTo(cx - 6 - legOffset, bodyY + 36);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 14 + legOffset, bodyY + 36);
    ctx.lineTo(cx + 10 + legOffset, bodyY + 30);
    ctx.lineTo(cx + 6 + legOffset, bodyY + 36);
    ctx.fill();
    
    // Draw torso (heavy armor)
    ctx.fillStyle = armorColor;
    ctx.fillRect(cx - 16, bodyY - 12, 32, 30);
    
    // Chest plate
    ctx.fillStyle = armorHighlight;
    ctx.fillRect(cx - 12, bodyY - 8, 24, 20);
    
    // Shoulder pads
    ctx.fillStyle = armorColor;
    ctx.beginPath();
    ctx.arc(cx - 16, bodyY - 8, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 16, bodyY - 8, 8, 0, Math.PI * 2);
    ctx.fill();
    
    // Shoulder spikes
    ctx.fillStyle = weaponColor;
    ctx.beginPath();
    ctx.moveTo(cx - 20, bodyY - 10);
    ctx.lineTo(cx - 28, bodyY - 20);
    ctx.lineTo(cx - 16, bodyY - 6);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 20, bodyY - 10);
    ctx.lineTo(cx + 28, bodyY - 20);
    ctx.lineTo(cx + 16, bodyY - 6);
    ctx.fill();
    
    // Belt
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(cx - 16, bodyY + 14, 32, 4);
    
    // Belt buckle
    ctx.fillStyle = eyeColor;
    ctx.fillRect(cx - 4, bodyY + 13, 8, 6);
    
    // Draw arms
    ctx.fillStyle = armorColor;
    // Left arm (back)
    ctx.save();
    ctx.translate(cx - 18, bodyY - 6);
    ctx.rotate(-armAngle * Math.PI / 180);
    ctx.fillRect(-4, 0, 8, 18);
    // Left gauntlet
    ctx.fillStyle = weaponColor;
    ctx.fillRect(-5, 14, 10, 6);
    ctx.restore();
    
    // Right arm (weapon arm)
    ctx.save();
    ctx.translate(cx + 18, bodyY - 6);
    ctx.rotate(armAngle * Math.PI / 180);
    ctx.fillStyle = armorColor;
    ctx.fillRect(-4, 0, 8, 18);
    // Right gauntlet
    ctx.fillStyle = weaponColor;
    ctx.fillRect(-5, 14, 10, 6);
    ctx.restore();
    
    // Draw weapon (large sword/axe)
    ctx.save();
    ctx.translate(cx + 22, bodyY + 8);
    ctx.rotate(weaponAngle * Math.PI / 180);
    
    // Handle
    ctx.fillStyle = '#4a3020';
    ctx.fillRect(-2, 0, 4, 16);
    
    // Guard
    ctx.fillStyle = weaponColor;
    ctx.fillRect(-6, -2, 12, 4);
    
    // Blade
    ctx.fillStyle = '#cccccc';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(4, -30);
    ctx.lineTo(0, -36);
    ctx.lineTo(-4, -30);
    ctx.closePath();
    ctx.fill();
    
    // Blade edge highlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(2, -30);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();
    
    // Draw head
    ctx.fillStyle = armorColor;
    ctx.beginPath();
    ctx.arc(cx, bodyY - 22, 14, 0, Math.PI * 2);
    ctx.fill();
    
    // Helmet
    ctx.fillStyle = armorHighlight;
    ctx.beginPath();
    ctx.arc(cx, bodyY - 24, 12, Math.PI, 0);
    ctx.fill();
    
    // Horns
    ctx.fillStyle = weaponColor;
    // Left horn
    ctx.beginPath();
    ctx.moveTo(cx - 12, bodyY - 28);
    ctx.quadraticCurveTo(cx - 20, bodyY - 40, cx - 16, bodyY - 48);
    ctx.quadraticCurveTo(cx - 14, bodyY - 40, cx - 8, bodyY - 28);
    ctx.closePath();
    ctx.fill();
    
    // Right horn
    ctx.beginPath();
    ctx.moveTo(cx + 12, bodyY - 28);
    ctx.quadraticCurveTo(cx + 20, bodyY - 40, cx + 16, bodyY - 48);
    ctx.quadraticCurveTo(cx + 14, bodyY - 40, cx + 8, bodyY - 28);
    ctx.closePath();
    ctx.fill();
    
    // Face plate
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(cx, bodyY - 20, 10, 0, Math.PI);
    ctx.fill();
    
    // Eyes (glowing)
    ctx.fillStyle = eyeColor;
    ctx.fillRect(cx - 7, bodyY - 24, 5, 4);
    ctx.fillRect(cx + 2, bodyY - 24, 5, 4);
    
    // Eye glow effect
    ctx.fillStyle = auraColor;
    ctx.beginPath();
    ctx.arc(cx - 4.5, bodyY - 22, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx + 4.5, bodyY - 22, 6, 0, Math.PI * 2);
    ctx.fill();
    
    // Mouth/jaw
    ctx.fillStyle = '#000000';
    ctx.fillRect(cx - 6, bodyY - 16, 12, 4);
    
    // Fangs
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 4, bodyY - 16);
    ctx.lineTo(cx - 2, bodyY - 12);
    ctx.lineTo(cx, bodyY - 16);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 4, bodyY - 16);
    ctx.lineTo(cx + 2, bodyY - 12);
    ctx.lineTo(cx, bodyY - 16);
    ctx.fill();
    
    // Cape/tattered cloth
    ctx.fillStyle = '#2a0000';
    ctx.beginPath();
    ctx.moveTo(cx - 14, bodyY - 8);
    ctx.quadraticCurveTo(cx - 24, bodyY + 10 + Math.sin(frame) * 3, cx - 20, bodyY + 30);
    ctx.lineTo(cx - 14, bodyY + 28);
    ctx.quadraticCurveTo(cx - 18, bodyY + 8, cx - 14, bodyY - 8);
    ctx.fill();
    
    ctx.beginPath();
    ctx.moveTo(cx + 14, bodyY - 8);
    ctx.quadraticCurveTo(cx + 24, bodyY + 10 + Math.sin(frame + 1) * 3, cx + 20, bodyY + 30);
    ctx.lineTo(cx + 14, bodyY + 28);
    ctx.quadraticCurveTo(cx + 18, bodyY + 8, cx + 14, bodyY - 8);
    ctx.fill();
    
    // Attack effects
    if (type === 'attack' && frame >= 4) {
      // Slash effect
      ctx.strokeStyle = eyeColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx + 22, bodyY + 8, 30, -Math.PI * 0.7, -Math.PI * 0.3);
      ctx.stroke();
    }
    
    // Special attack effects
    if (type === 'special' && frame >= 4) {
      const specialGradient = ctx.createRadialGradient(
        cx, bodyY + 20, 0,
        cx, bodyY + 20, auraSize
      );
      specialGradient.addColorStop(0, auraColor.replace('0.3', '0.8').replace('0.5', '0.9'));
      specialGradient.addColorStop(0.5, auraColor);
      specialGradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = specialGradient;
      ctx.beginPath();
      ctx.arc(cx, bodyY + 20, auraSize, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Death animation effects
    if (type === 'death') {
      if (frame >= 3) {
        // Explosion particles
        ctx.fillStyle = eyeColor;
        for (let i = 0; i < frame * 5; i++) {
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.random() * (frame * 10);
          const px = cx + Math.cos(angle) * dist;
          const py = bodyY + Math.sin(angle) * dist;
          ctx.fillRect(px, py, 3, 3);
        }
      }
      
      if (frame >= 5) {
        // Fade out
        const alpha = Math.max(0, 1 - (frame - 5) / 3);
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        ctx.fillRect(x, y, width, height);
      }
    }
  }

  /**
   * Creates animations for the boss
   */
  createAnimations() {
    const anims = this.scene.anims;
    
    // Idle animation
    if (!anims.exists('boss_idle')) {
      anims.create({
        key: 'boss_idle',
        frames: anims.generateFrameNumbers('boss_idle', { start: 0, end: 3 }),
        frameRate: 6,
        repeat: -1
      });
    }
    
    // Walk animation
    if (!anims.exists('boss_walk')) {
      anims.create({
        key: 'boss_walk',
        frames: anims.generateFrameNumbers('boss_walk', { start: 0, end: 5 }),
        frameRate: 8,
        repeat: -1
      });
    }
    
    // Attack animation
    if (!anims.exists('boss_attack')) {
      anims.create({
        key: 'boss_attack',
        frames: anims.generateFrameNumbers('boss_attack', { start: 0, end: 5 }),
        frameRate: 10,
        repeat: 0
      });
    }
    
    // Special attack animation
    if (!anims.exists('boss_special')) {
      anims.create({
        key: 'boss_special',
        frames: anims.generateFrameNumbers('boss_special', { start: 0, end: 7 }),
        frameRate: 8,
        repeat: 0
      });
    }
    
    // Hurt animation
    if (!anims.exists('boss_hurt')) {
      anims.create({
        key: 'boss_hurt',
        frames: anims.generateFrameNumbers('boss_hurt', { start: 0, end: 1 }),
        frameRate: 8,
        repeat: 0
      });
    }
    
    // Death animation
    if (!anims.exists('boss_death')) {
      anims.create({
        key: 'boss_death',
        frames: anims.generateFrameNumbers('boss_death', { start: 0, end: 7 }),
        frameRate: 10,
        repeat: 0
      });
    }
  }

  /**
   * Main update loop with boss-specific behavior
   * @param {number} delta - Time since last frame in ms
   */
  update(delta) {
    if (!this.active || this.state === BaseEnemy.States.DEAD) return;
    
    // Update cooldowns
    this.updateTimers(delta);
    this.specialAttackTimer -= delta;
    this.summonTimer -= delta;
    
    // Check for phase transitions
    this.checkPhaseTransition();
    
    // Check for hit stun
    if (this.hitStunDuration > 0) {
      return;
    }
    
    // Update charge attack
    if (this.isCharging) {
      this.updateCharge(delta);
      return;
    }
    
    const player = this.getPlayer();
    if (!player || !player.active) return;
    
    const distance = this.calculateDistanceToPlayer();
    
    // Update state machine
    this.updateBossState(distance);
    
    // Execute current state behavior
    this.executeBossState(delta, player, distance);
    
    // Update facing direction
    this.updateFacing(player);
  }

  /**
   * Checks if boss should transition to next phase
   */
  checkPhaseTransition() {
    const hpPercent = this.hp / this.maxHP;
    
    for (let i = 0; i < this.phaseTransitionHP.length; i++) {
      const threshold = this.phaseTransitionHP[i];
      const targetPhase = i + 2; // Phase 2 or 3
      
      if (hpPercent <= threshold && this.phase < targetPhase) {
        this.transitionToPhase(targetPhase);
        break;
      }
    }
  }

  /**
   * Transitions to a new phase
   * @param {number} newPhase - The phase to transition to
   */
  transitionToPhase(newPhase) {
    this.phase = newPhase;
    
    // Visual feedback
    this.scene.cameras.main.shake(300, 0.02);
    this.flashWhite();
    
    // Emit phase transition event
    this.emit('phaseTransition', this.phase);
    
    // Play special animation
    this.play('boss_special');
    
    // Temporarily increase damage resistance
    const originalHP = this.hp;
    this.once('animationcomplete', () => {
      // Ensure boss doesn't lose HP during transition
      this.hp = Math.max(this.hp, originalHP);
    });
  }

  /**
   * Updates boss state machine
   * @param {number} distance - Distance to player
   */
  updateBossState(distance) {
    if (this.state === BaseEnemy.States.DEAD) return;
    
    // State transitions
    if (distance < this.attackRange) {
      this.transitionToState(BaseEnemy.States.ATTACK);
    } else if (distance < this.detectionRange) {
      this.transitionToState(BaseEnemy.States.CHASE);
    } else {
      this.transitionToState(BaseEnemy.States.IDLE);
    }
  }

  /**
   * Executes boss state behavior
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  executeBossState(delta, player, distance) {
    switch (this.state) {
      case BaseEnemy.States.IDLE:
        this.updateBossIdle(delta, player, distance);
        break;
      case BaseEnemy.States.CHASE:
        this.updateBossChase(delta, player, distance);
        break;
      case BaseEnemy.States.ATTACK:
        this.updateBossAttack(delta, player, distance);
        break;
    }
  }

  /**
   * IDLE state - menacing stance
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateBossIdle(delta, player, distance) {
    // Slow, menacing movement
    if (this.body.touching.down) {
      this.setVelocityX(this.patrolDirection * this.speed * 0.3);
    }
    
    if (this.anims.currentAnim?.key !== 'boss_idle') {
      this.play('boss_idle');
    }
  }

  /**
   * CHASE state - pursue player
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateBossChase(delta, player, distance) {
    // Check for charge attack opportunity
    if (this.phase >= 2 && distance > this.attackRange * 2 && 
        this.specialAttackTimer <= 0 && Math.random() < 0.02) {
      this.startCharge(player);
      return;
    }
    
    // Move toward player with phase-based speed
    const speedMult = this.phaseSpeedMultiplier[this.phase - 1] || 1;
    const direction = player.x < this.x ? -1 : 1;
    this.setVelocityX(direction * this.speed * speedMult);
    
    if (this.anims.currentAnim?.key !== 'boss_walk') {
      this.play('boss_walk');
    }
  }

  /**
   * ATTACK state - choose and execute attacks
   * @param {number} delta - Time since last frame
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   * @param {number} distance - Distance to player
   */
  updateBossAttack(delta, player, distance) {
    // Stop moving during attack
    this.setVelocityX(0);
    
    // Choose attack based on conditions
    if (this.attackCooldown <= 0 && !this.currentAttack) {
      this.chooseAttack(distance);
    }
    
    // Check for summon opportunity (phase 3)
    if (this.phase >= 3 && this.summonTimer <= 0 && 
        this.summonedEnemies.length < this.maxSummons) {
      this.summonMinions();
    }
  }

  /**
   * Chooses an attack based on current conditions
   * @param {number} distance - Distance to player
   */
  chooseAttack(distance) {
    const attacks = [AttackType.MELEE_SWIPE];
    
    // Add attacks based on phase
    if (this.phase >= 2) {
      attacks.push(AttackType.GROUND_SLAM);
      if (this.specialAttackTimer <= 0) {
        attacks.push(AttackType.SPECIAL);
      }
    }
    
    // Choose random attack
    const attack = attacks[Math.floor(Math.random() * attacks.length)];
    this.executeAttack(attack);
  }

  /**
   * Executes a specific attack
   * @param {string} attackType - Type of attack to execute
   */
  executeAttack(attackType) {
    this.currentAttack = attackType;
    
    const rateMult = this.phaseAttackRateMultiplier[this.phase - 1] || 1;
    this.attackCooldown = this.attackRate * rateMult;
    
    switch (attackType) {
      case AttackType.MELEE_SWIPE:
        this.meleeSwipe();
        break;
      case AttackType.GROUND_SLAM:
        this.groundSlam();
        break;
      case AttackType.SPECIAL:
        this.specialAttack();
        break;
    }
  }

  /**
   * Melee swipe attack
   */
  meleeSwipe() {
    this.play('boss_attack');
    
    // Deal damage on attack frame
    this.scene.time.delayedCall(300, () => {
      const player = this.getPlayer();
      if (player && this.isInAttackRange()) {
        const dmgMult = this.phaseDamageMultiplier[this.phase - 1] || 1;
        this.dealDamageToPlayer(player, Math.floor(this.damage * dmgMult));
      }
    });
    
    this.once('animationcomplete', () => {
      this.currentAttack = null;
    });
  }

  /**
   * Ground slam attack - area damage
   */
  groundSlam() {
    this.play('boss_attack');
    
    // Ground slam effect
    this.scene.time.delayedCall(400, () => {
      // Screen shake
      this.scene.cameras.main.shake(200, 0.015);
      
      // Check for player in slam radius
      const player = this.getPlayer();
      if (player) {
        const distance = Phaser.Math.Distance.Between(
          this.x, this.y, player.x, player.y
        );
        
        if (distance < this.slamRadius) {
          const dmgMult = this.phaseDamageMultiplier[this.phase - 1] || 1;
          player.takeDamage(Math.floor(this.slamDamage * dmgMult));
          
          // Knockback
          const knockDir = player.x < this.x ? -1 : 1;
          player.setVelocity(knockDir * 200, -150);
        }
      }
      
      // Visual effect
      this.createSlamEffect();
    });
    
    this.once('animationcomplete', () => {
      this.currentAttack = null;
    });
  }

  /**
   * Creates ground slam visual effect
   */
  createSlamEffect() {
    if (this.scene.particleManager) {
      this.scene.particleManager.createExplosion(this.x, this.y + 20, {
        intensity: 20,
        color: this.phase >= 3 ? 0xff0000 : (this.phase >= 2 ? 0xff00ff : 0xff6600)
      });
    }
  }

  /**
   * Special attack - powerful area attack
   */
  specialAttack() {
    this.specialAttackTimer = this.specialAttackCooldown;
    this.play('boss_special');
    
    // Damage on last frame
    this.scene.time.delayedCall(600, () => {
      const player = this.getPlayer();
      if (player) {
        const distance = Phaser.Math.Distance.Between(
          this.x, this.y, player.x, player.y
        );
        
        if (distance < this.slamRadius * 1.5) {
          const dmgMult = this.phaseDamageMultiplier[this.phase - 1] || 1;
          player.takeDamage(Math.floor(this.damage * 2 * dmgMult));
        }
      }
      
      // Big visual effect
      this.scene.cameras.main.shake(400, 0.025);
      this.createSpecialEffect();
    });
    
    this.once('animationcomplete', () => {
      this.currentAttack = null;
    });
  }

  /**
   * Creates special attack visual effect
   */
  createSpecialEffect() {
    const color = this.phase >= 3 ? 0xff0000 : (this.phase >= 2 ? 0xff00ff : 0xff6600);
    
    if (this.scene.particleManager) {
      this.scene.particleManager.createExplosion(this.x, this.y, {
        intensity: 30,
        color: color
      });
    }
  }

  /**
   * Starts a charge attack
   * @param {Phaser.GameObjects.Sprite} player - Player reference
   */
  startCharge(player) {
    this.isCharging = true;
    this.chargeDirection = player.x < this.x ? -1 : 1;
    this.chargeTimer = 0;
    this.specialAttackTimer = this.specialAttackCooldown;
    
    this.setFlipX(this.chargeDirection < 0);
  }

  /**
   * Updates charge attack
   * @param {number} delta - Time since last frame
   */
  updateCharge(delta) {
    this.chargeTimer += delta;
    
    // Move at charge speed
    this.setVelocityX(this.chargeDirection * this.chargeSpeed);
    
    // Check for wall collision or timeout
    if (this.chargeTimer >= this.chargeDuration || 
        this.body.blocked.left || this.body.blocked.right) {
      this.endCharge();
    }
    
    // Check for player collision
    const player = this.getPlayer();
    if (player) {
      const distance = Phaser.Math.Distance.Between(
        this.x, this.y, player.x, player.y
      );
      
      if (distance < this.attackRange) {
        const dmgMult = this.phaseDamageMultiplier[this.phase - 1] || 1;
        player.takeDamage(Math.floor(this.damage * 1.5 * dmgMult));
        
        // Knockback
        player.setVelocity(this.chargeDirection * 300, -100);
        
        this.endCharge();
      }
    }
  }

  /**
   * Ends the charge attack
   */
  endCharge() {
    this.isCharging = false;
    this.setVelocityX(0);
    this.attackCooldown = this.attackRate * 2; // Longer cooldown after charge
  }

  /**
   * Summons minion enemies
   */
  summonMinions() {
    this.summonTimer = this.summonCooldown;
    
    // Play summon animation
    this.play('boss_special');
    
    // Spawn minions after animation
    this.scene.time.delayedCall(500, () => {
      if (!this.active) return;
      
      // Spawn 1-2 minions
      const count = Math.min(2, this.maxSummons - this.summonedEnemies.length);
      
      for (let i = 0; i < count; i++) {
        const offsetX = (i === 0 ? -1 : 1) * 60;
        const spawnX = this.x + offsetX;
        const spawnY = this.y;
        
        if (this.scene.enemyManager) {
          const minion = this.scene.enemyManager.spawnEnemy('melee', spawnX, spawnY);
          if (minion) {
            this.summonedEnemies.push(minion);
            
            // Remove from list when minion dies
            minion.once('death', () => {
              const index = this.summonedEnemies.indexOf(minion);
              if (index > -1) {
                this.summonedEnemies.splice(index, 1);
              }
            });
          }
        }
      }
      
      // Visual effect
      this.scene.cameras.main.shake(200, 0.01);
    });
  }

  /**
   * Take damage with phase-specific behavior
   * @param {number} amount - Damage amount
   * @returns {boolean} True if damage was applied
   */
  takeDamage(amount) {
    // Reduce damage during phase transitions
    if (this.anims.currentAnim?.key === 'boss_special' && 
        this.anims.currentFrame?.index < 4) {
      amount = Math.floor(amount * 0.5);
    }
    
    const result = super.takeDamage(amount);
    
    // Interrupt current attack when hit (except during special)
    if (result && this.currentAttack && this.currentAttack !== AttackType.SPECIAL) {
      this.currentAttack = null;
    }
    
    return result;
  }

  /**
   * Flash white effect with phase color
   */
  flashWhite() {
    // Phase-specific tint
    const tints = [0xffffff, 0xffccff, 0xff0000];
    const tint = tints[this.phase - 1] || 0xffffff;
    
    this.setTint(tint);
    this.scene.time.delayedCall(150, () => {
      if (this.active && this.state !== BaseEnemy.States.DEAD) {
        this.clearTint();
      }
    });
  }

  /**
   * Override death with special boss death sequence
   */
  die() {
    if (this.state === BaseEnemy.States.DEAD) return;
    
    this.state = BaseEnemy.States.DEAD;
    this.body.enable = false;
    
    // Clear summons
    this.summonedEnemies.forEach(minion => {
      if (minion.active) {
        minion.takeDamage(9999);
      }
    });
    this.summonedEnemies = [];
    
    // Boss death sequence
    this.play('boss_death');
    
    // Emit boss defeated event
    this.emit('bossDefeated', this);
    this.scene.events?.emit('bossDefeated', this.getData('scoreValue'));
    
    // Screen effects
    this.scene.cameras.main.shake(1000, 0.03);
    this.scene.cameras.main.flash(500, 255, 0, 0);
    
    // Remove after animation
    this.once('animationcomplete', (animation) => {
      if (animation.key === 'boss_death') {
        this.onDeathComplete();
      }
    });
    
    // Fallback removal
    this.scene.time.delayedCall(2000, () => {
      if (this.active) {
        this.onDeathComplete();
      }
    });
  }

  /**
   * Gets boss-specific info
   * @returns {Object} Boss info
   */
  getInfo() {
    const baseInfo = super.getInfo();
    return {
      ...baseInfo,
      phase: this.phase,
      currentAttack: this.currentAttack,
      isCharging: this.isCharging,
      specialAttackCooldown: Math.max(0, this.specialAttackTimer),
      summonCooldown: Math.max(0, this.summonTimer),
      activeSummons: this.summonedEnemies.length
    };
  }
}

export default Boss;
