/**
 * Player - Player character controller
 * 
 * Handles all player mechanics including:
 * - Movement (run, jump, wall-jump, wall-slide)
 * - Combat (melee attacks, projectiles, combos)
 * - Health, stamina, and ninja power
 * - Item usage and inventory
 * 
 * @module entities/Player
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, COLORS, KEYS, VISUAL } from '../config/game.config';
import { CombatSystem, CombatEntity, AttackType } from '../systems/CombatSystem';

// ============ Types ============

export interface PlayerStats {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  ninjaPower: number;
  maxNinjaPower: number;
  attack: number;
  defense: number;
  speed: number;
  level: number;
  experience: number;
  experienceToNextLevel: number;
}

export interface PlayerState {
  isGrounded: boolean;
  isWallSliding: boolean;
  isWallJumping: boolean;
  isAttacking: boolean;
  isDodging: boolean;
  isInvincible: boolean;
  isDead: boolean;
  facing: number; // -1 left, 1 right
  comboCount: number;
  shurikens: number;
}

// ============ Main Class ============

export class Player extends Phaser.Physics.Arcade.Sprite {
  // Stats
  private stats: PlayerStats;
  
  // Player state
  private playerState: PlayerState;
  
  // Combat system reference
  private combatSystem: CombatSystem;
  
  // Input
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys: Map<string, Phaser.Input.Keyboard.Key>;
  
  // Timers
  private invincibleTimer: Phaser.Time.TimerEvent | null = null;
  private attackTimer: Phaser.Time.TimerEvent | null = null;
  private dodgeTimer: Phaser.Time.TimerEvent | null = null;
  private staminaRegenTimer: Phaser.Time.TimerEvent | null = null;
  
  // Animation state
  private currentAnimation: string = 'idle';
  
  // Wall detection
  private wallCheckDistance: number = 5;
  
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    combatSystem: CombatSystem
  ) {
    super(scene, x, y, 'player');
    
    this.combatSystem = combatSystem;
    
    // Initialize stats
    this.stats = {
      health: DEFAULT_CONFIG.player.maxHealth,
      maxHealth: DEFAULT_CONFIG.player.maxHealth,
      stamina: 100,
      maxStamina: 100,
      ninjaPower: 0,
      maxNinjaPower: 100,
      attack: 10,
      defense: 5,
      speed: DEFAULT_CONFIG.player.moveSpeed,
      level: 1,
      experience: 0,
      experienceToNextLevel: 100,
    };
    
    // Initialize state
    this.playerState = {
      isGrounded: false,
      isWallSliding: false,
      isWallJumping: false,
      isAttacking: false,
      isDodging: false,
      isInvincible: false,
      isDead: false,
      facing: 1,
      comboCount: 0,
      shurikens: DEFAULT_CONFIG.combat.maxShurikens,
    };
    
    // Setup sprite
    this.setupSprite();
    
    // Setup input
    this.setupInput();
    
    // Setup animations
    this.setupAnimations();
    
    // Register with combat system
    this.registerCombatEntity();
    
    // Setup event listeners
    this.setupEventListeners();
    
    // Start stamina regeneration
    this.startStaminaRegen();
  }
  
  /**
   * Setup sprite properties
   */
  private setupSprite(): void {
    // Add to scene
    this.scene.add.existing(this);
    this.scene.physics.add.existing(this);
    
    // Physics settings
    this.setCollideWorldBounds(true);
    this.setBounce(0);
    this.setDragX(600);
    this.setMaxVelocity(DEFAULT_CONFIG.physics.maxVelocity.x, DEFAULT_CONFIG.physics.maxVelocity.y);
    
    // Size and origin
    this.setSize(24, 32);
    this.setOffset(4, 0);
    this.setOrigin(0.5, 1);
    
    // Tint for ninja look
    this.setTint(COLORS.ninjaDark);
  }
  
  /**
   * Setup input handling
   */
  private setupInput(): void {
    // Arrow keys
    this.cursors = this.scene.input.keyboard!.createCursorKeys();
    
    // Custom keys
    this.keys = new Map();
    this.keys.set('left', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A));
    this.keys.set('right', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D));
    this.keys.set('up', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W));
    this.keys.set('down', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S));
    this.keys.set('jump', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE));
    this.keys.set('attack', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.X));
    this.keys.set('shuriken', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z));
    this.keys.set('dodge', this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT));
  }
  
  /**
   * Setup animations
   */
  private setupAnimations(): void {
    // Animations will be created from generated sprites
    // For now, we'll use simple frame-based animations
  }
  
  /**
   * Register with combat system
   */
  private registerCombatEntity(): void {
    const combatEntity: CombatEntity = {
      id: 'player',
      x: this.x,
      y: this.y,
      width: 24,
      height: 32,
      health: this.stats.health,
      maxHealth: this.stats.maxHealth,
      attack: this.stats.attack,
      defense: this.stats.defense,
      isAlive: !this.playerState.isDead,
      isInvincible: this.playerState.isInvincible,
      invincibleUntil: 0,
      team: 'player',
      onHit: (hit) => this.onHit(hit),
      onDeath: () => this.onDeath(),
    };
    
    this.combatSystem.registerEntity(combatEntity);
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    EventBus.on('item:pickup', (data) => this.onItemPickup(data));
  }
  
  /**
   * Start stamina regeneration
   */
  private startStaminaRegen(): void {
    this.staminaRegenTimer = this.scene.time.addEvent({
      delay: 100,
      callback: () => {
        if (!this.playerState.isDodging && this.stats.stamina < this.stats.maxStamina) {
          this.stats.stamina = Math.min(this.stats.maxStamina, this.stats.stamina + 2);
          EventBus.emit('player:statsUpdate', this.stats);
        }
      },
      loop: true,
    });
  }
  
  /**
   * Update loop - called by scene
   */
  update(time: number, delta: number): void {
    if (this.playerState.isDead) return;
    
    // Update combat entity position
    this.updateCombatEntity();
    
    // Handle input
    this.handleMovement();
    this.handleJump();
    this.handleAttack();
    this.handleShuriken();
    this.handleDodge();
    
    // Update state
    this.updateGroundedState();
    this.updateWallSlideState();
    
    // Update animation
    this.updateAnimation();
    
    // Update facing direction
    this.updateFacing();
  }
  
  /**
   * Update combat entity with current position
   */
  private updateCombatEntity(): void {
    const entity = this.combatSystem.getEntity('player');
    if (entity) {
      entity.x = this.x;
      entity.y = this.y;
      entity.health = this.stats.health;
      entity.isInvincible = this.playerState.isInvincible;
    }
  }
  
  /**
   * Handle horizontal movement
   */
  private handleMovement(): void {
    if (this.playerState.isAttacking || this.playerState.isDodging) return;
    
    const leftPressed = this.cursors.left.isDown || this.keys.get('left')!.isDown;
    const rightPressed = this.cursors.right.isDown || this.keys.get('right')!.isDown;
    
    if (leftPressed) {
      this.setVelocityX(-this.stats.speed);
      this.playerState.facing = -1;
    } else if (rightPressed) {
      this.setVelocityX(this.stats.speed);
      this.playerState.facing = 1;
    } else {
      // Apply friction when no input
      this.setVelocityX(this.body!.velocity.x * 0.9);
    }
  }
  
  /**
   * Handle jumping
   */
  private handleJump(): void {
    const jumpPressed = Phaser.Input.Keyboard.JustDown(this.keys.get('jump')!) ||
                        Phaser.Input.Keyboard.JustDown(this.cursors.up);
    
    if (!jumpPressed) return;
    
    if (this.playerState.isGrounded) {
      // Normal jump
      this.setVelocityY(DEFAULT_CONFIG.player.jumpForce);
      EventBus.emit('player:jump', { type: 'normal' });
    } else if (this.playerState.isWallSliding) {
      // Wall jump
      this.performWallJump();
    }
  }
  
  /**
   * Perform wall jump
   */
  private performWallJump(): void {
    const wallDirection = this.playerState.facing * -1; // Jump away from wall
    
    this.setVelocity(
      DEFAULT_CONFIG.player.wallJumpForceX * wallDirection,
      DEFAULT_CONFIG.player.wallJumpForceY
    );
    
    this.playerState.isWallJumping = true;
    this.playerState.isWallSliding = false;
    this.playerState.facing = wallDirection;
    
    // Brief invincibility during wall jump
    this.combatSystem.makeInvincible('player', 100);
    
    EventBus.emit('player:jump', { type: 'wall' });
    
    // Reset wall jump state after a delay
    this.scene.time.delayedCall(200, () => {
      this.playerState.isWallJumping = false;
    });
  }
  
  /**
   * Handle attack input
   */
  private handleAttack(): void {
    if (this.playerState.isDodging) return;
    
    const attackPressed = Phaser.Input.Keyboard.JustDown(this.keys.get('attack')!);
    
    if (attackPressed && !this.playerState.isAttacking) {
      this.performAttack();
    }
  }
  
  /**
   * Perform melee attack
   */
  private performAttack(): void {
    this.playerState.isAttacking = true;
    
    // Determine attack type based on combo count
    let attackType = AttackType.MELEE_LIGHT;
    if (this.playerState.comboCount >= 2) {
      attackType = AttackType.MELEE_HEAVY;
    }
    if (this.playerState.comboCount >= 4) {
      attackType = AttackType.MELEE_SPECIAL;
    }
    
    // Create attack
    const attack = this.combatSystem.createAttack(
      this.combatSystem.getEntity('player')!,
      attackType,
      this.playerState.facing
    );
    
    // Emit attack event
    EventBus.emit('combat:attack', attack);
    
    // Play attack animation
    this.playAttackAnimation(attackType);
    
    // Update combo
    this.playerState.comboCount++;
    
    // Attack duration
    const duration = attackType === AttackType.MELEE_SPECIAL ? 400 : 200;
    
    this.attackTimer = this.scene.time.delayedCall(duration, () => {
      this.playerState.isAttacking = false;
      
      // Reset combo after window expires
      this.scene.time.delayedCall(DEFAULT_CONFIG.combat.comboWindow, () => {
        if (!this.playerState.isAttacking) {
          this.playerState.comboCount = 0;
        }
      });
    });
  }
  
  /**
   * Handle shuriken throw
   */
  private handleShuriken(): void {
    const shurikenPressed = Phaser.Input.Keyboard.JustDown(this.keys.get('shuriken')!);
    
    if (shurikenPressed && this.playerState.shurikens > 0) {
      this.throwShuriken();
    }
  }
  
  /**
   * Throw a shuriken projectile
   */
  private throwShuriken(): void {
    this.playerState.shurikens--;
    
    EventBus.emit('player:throwShuriken', {
      x: this.x + (16 * this.playerState.facing),
      y: this.y - 16,
      velocityX: DEFAULT_CONFIG.combat.shurikenSpeed * this.playerState.facing,
      damage: DEFAULT_CONFIG.combat.shurikenDamage,
    });
    
    EventBus.emit('player:statsUpdate', { shurikens: this.playerState.shurikens });
  }
  
  /**
   * Handle dodge input
   */
  private handleDodge(): void {
    const dodgePressed = Phaser.Input.Keyboard.JustDown(this.keys.get('dodge')!);
    
    if (dodgePressed && !this.playerState.isDodging && this.stats.stamina >= 25) {
      this.performDodge();
    }
  }
  
  /**
   * Perform dodge roll
   */
  private performDodge(): void {
    this.playerState.isDodging = true;
    this.stats.stamina -= 25;
    
    // Make invincible during dodge
    this.playerState.isInvincible = true;
    this.combatSystem.makeInvincible('player', DEFAULT_CONFIG.combat.dodgeInvincibility);
    
    // Dodge velocity
    const dodgeDirection = this.playerState.facing;
    this.setVelocityX(DEFAULT_CONFIG.player.dashSpeedMultiplier * this.stats.speed * dodgeDirection);
    
    // Visual effect
    this.setAlpha(0.5);
    
    EventBus.emit('player:dodge', { direction: dodgeDirection });
    EventBus.emit('player:statsUpdate', this.stats);
    
    // End dodge
    this.dodgeTimer = this.scene.time.delayedCall(DEFAULT_CONFIG.combat.dodgeInvincibility, () => {
      this.playerState.isDodging = false;
      this.playerState.isInvincible = false;
      this.setAlpha(1);
    });
  }
  
  /**
   * Update grounded state
   */
  private updateGroundedState(): void {
    this.playerState.isGrounded = this.body!.blocked.down || this.body!.touching.down;
  }
  
  /**
   * Update wall slide state
   */
  private updateWallSlideState(): void {
    if (this.playerState.isGrounded || this.playerState.isAttacking || this.playerState.isDodging) {
      this.playerState.isWallSliding = false;
      return;
    }
    
    // Check if touching wall
    const touchingWall = this.body!.blocked.left || this.body!.blocked.right;
    const movingTowardWall = (this.body!.blocked.left && this.playerState.facing === -1) ||
                             (this.body!.blocked.right && this.playerState.facing === 1);
    
    const falling = this.body!.velocity.y > 0;
    
    this.playerState.isWallSliding = touchingWall && movingTowardWall && falling;
    
    if (this.playerState.isWallSliding) {
      // Reduce fall speed while wall sliding
      this.setVelocityY(Math.min(this.body!.velocity.y, DEFAULT_CONFIG.player.wallSlideSpeed));
    }
  }
  
  /**
   * Update animation based on state
   */
  private updateAnimation(): void {
    let animKey = 'idle';
    
    if (this.playerState.isDead) {
      animKey = 'death';
    } else if (this.playerState.isDodging) {
      animKey = 'dodge';
    } else if (this.playerState.isAttacking) {
      animKey = 'attack';
    } else if (this.playerState.isWallSliding) {
      animKey = 'wall_slide';
    } else if (!this.playerState.isGrounded) {
      animKey = this.body!.velocity.y < 0 ? 'jump' : 'fall';
    } else if (Math.abs(this.body!.velocity.x) > 10) {
      animKey = 'run';
    }
    
    if (animKey !== this.currentAnimation) {
      this.currentAnimation = animKey;
      // this.play(animKey);
    }
  }
  
  /**
   * Update facing direction
   */
  private updateFacing(): void {
    this.setFlipX(this.playerState.facing === -1);
  }
  
  /**
   * Play attack animation
   */
  private playAttackAnimation(attackType: AttackType): void {
    // Animation would be played here
    // this.play(`attack_${attackType}`);
  }
  
  /**
   * Handle being hit
   */
  private onHit(hit: any): void {
    if (this.playerState.isInvincible || this.playerState.isDodging) return;
    
    // Apply damage
    this.stats.health = Math.max(0, this.stats.health - hit.damage);
    
    // Visual feedback
    this.scene.cameras.main.shake(100, 0.01);
    this.setTint(0xff0000);
    this.scene.time.delayedCall(100, () => {
      this.setTint(COLORS.ninjaDark);
    });
    
    // Make temporarily invincible
    this.playerState.isInvincible = true;
    this.scene.time.delayedCall(DEFAULT_CONFIG.player.invincibilityDuration, () => {
      this.playerState.isInvincible = false;
    });
    
    // Flash effect
    this.scene.tweens.add({
      targets: this,
      alpha: 0.5,
      duration: 100,
      yoyo: true,
      repeat: 5,
      onComplete: () => {
        this.setAlpha(1);
      },
    });
    
    // Emit events
    EventBus.emit('player:damage', {
      amount: hit.damage,
      health: this.stats.health,
      maxHealth: this.stats.maxHealth,
    });
    
    EventBus.emit('player:statsUpdate', this.stats);
    
    // Check for death
    if (this.stats.health <= 0) {
      this.onDeath();
    }
  }
  
  /**
   * Handle death
   */
  private onDeath(): void {
    this.playerState.isDead = true;
    this.setVelocity(0, 0);
    this.setTint(0x888888);
    
    EventBus.emit('player:death', {
      position: { x: this.x, y: this.y },
      stats: this.stats,
    });
  }
  
  /**
   * Handle item pickup
   */
  private onItemPickup(data: any): void {
    switch (data.type) {
      case 'health':
        this.heal(data.amount || DEFAULT_CONFIG.GAMEPLAY.HEALTH_PICKUP_AMOUNT);
        break;
      case 'shuriken':
        this.playerState.shurikens = Math.min(
          DEFAULT_CONFIG.combat.maxShurikens,
          this.playerState.shurikens + (data.amount || 3)
        );
        break;
      case 'ninjaPower':
        this.stats.ninjaPower = Math.min(
          this.stats.maxNinjaPower,
          this.stats.ninjaPower + (data.amount || 25)
        );
        break;
    }
    
    EventBus.emit('player:statsUpdate', this.stats);
  }
  
  /**
   * Heal the player
   */
  public heal(amount: number): void {
    const oldHealth = this.stats.health;
    this.stats.health = Math.min(this.stats.maxHealth, this.stats.health + amount);
    const actualHeal = this.stats.health - oldHealth;
    
    if (actualHeal > 0) {
      EventBus.emit('player:heal', {
        amount: actualHeal,
        health: this.stats.health,
        maxHealth: this.stats.maxHealth,
      });
      EventBus.emit('player:statsUpdate', this.stats);
    }
  }
  
  /**
   * Gain experience
   */
  public gainExperience(amount: number): void {
    this.stats.experience += amount;
    
    // Check for level up
    while (this.stats.experience >= this.stats.experienceToNextLevel) {
      this.levelUp();
    }
    
    EventBus.emit('player:experienceGain', {
      amount,
      total: this.stats.experience,
      toNextLevel: this.stats.experienceToNextLevel,
    });
  }
  
  /**
   * Level up the player
   */
  private levelUp(): void {
    this.stats.level++;
    this.stats.experience -= this.stats.experienceToNextLevel;
    this.stats.experienceToNextLevel = Math.floor(this.stats.experienceToNextLevel * 1.5);
    
    // Increase stats
    this.stats.maxHealth += 10;
    this.stats.health = this.stats.maxHealth;
    this.stats.maxStamina += 5;
    this.stats.stamina = this.stats.maxStamina;
    this.stats.attack += 2;
    this.stats.defense += 1;
    
    EventBus.emit('player:levelUp', {
      level: this.stats.level,
      stats: this.stats,
    });
    EventBus.emit('player:statsUpdate', this.stats);
  }
  
  /**
   * Get current stats
   */
  public getStats(): PlayerStats {
    return { ...this.stats };
  }
  
  /**
   * Get current state
   */
  public getState(): PlayerState {
    return { ...this.playerState };
  }
  
  /**
   * Get position as point
   */
  public getPosition(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }
  
  /**
   * Set position
   */
  public setPosition(x: number, y: number): this {
    super.setPosition(x, y);
    return this;
  }
  
  /**
   * Reset player for new floor
   */
  public resetForNewFloor(x: number, y: number): void {
    this.setPosition(x, y);
    this.setVelocity(0, 0);
    this.playerState.isDead = false;
    this.playerState.isAttacking = false;
    this.playerState.isDodging = false;
    this.playerState.isInvincible = false;
    this.playerState.comboCount = 0;
    this.setAlpha(1);
    this.setTint(COLORS.ninjaDark);
    
    // Partial health recovery between floors
    this.heal(Math.floor(this.stats.maxHealth * 0.25));
    
    // Restore some shurikens
    this.playerState.shurikens = Math.min(
      DEFAULT_CONFIG.combat.maxShurikens,
      this.playerState.shurikens + 2
    );
    
    EventBus.emit('player:statsUpdate', this.stats);
  }
  
  /**
   * Respawn player
   */
  public respawn(x: number, y: number): void {
    this.setPosition(x, y);
    this.setVelocity(0, 0);
    this.stats.health = this.stats.maxHealth;
    this.stats.stamina = this.stats.maxStamina;
    this.stats.ninjaPower = 0;
    this.playerState.isDead = false;
    this.playerState.isAttacking = false;
    this.playerState.isDodging = false;
    this.playerState.isInvincible = false;
    this.playerState.comboCount = 0;
    this.playerState.shurikens = DEFAULT_CONFIG.combat.maxShurikens;
    this.setAlpha(1);
    this.setTint(COLORS.ninjaDark);
    
    EventBus.emit('player:respawn', {
      position: { x, y },
      stats: this.stats,
    });
    EventBus.emit('player:statsUpdate', this.stats);
  }
  
  /**
   * Cleanup
   */
  public destroy(fromScene?: boolean): void {
    // Clean up timers
    this.invincibleTimer?.destroy();
    this.attackTimer?.destroy();
    this.dodgeTimer?.destroy();
    this.staminaRegenTimer?.destroy();
    
    // Unregister from combat system
    this.combatSystem.unregisterEntity('player');
    
    super.destroy(fromScene);
  }
}
