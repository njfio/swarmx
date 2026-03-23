/**
 * @module EnemyEntity
 * @description Enemy entity class with AI behaviors (patrol, chase, attack).
 * 
 * This module provides the EnemyEntity class that extends Phaser sprite with:
 * - Patrol behavior: Follow predefined waypoint paths
 * - Chase behavior: Pursue player when detected within range
 * - Attack behavior: Deal damage when player is in attack range
 * - State machine: Manage transitions between behaviors
 */

import Phaser from 'phaser';
import { Enemy, LootEntry } from '../types/entities';
import { ENEMY_CONFIGS, GAME_CONSTANTS } from '../config/game.config';

/**
 * Enemy entity class with AI behaviors
 * Handles patrol, chase, and attack states with smooth transitions
 */
export class EnemyEntity extends Phaser.Physics.Arcade.Sprite {
  // Core properties from Enemy interface
  public id: string;
  public enemyType: string;
  public health: number;
  public maxHealth: number;
  public isAlive: boolean;
  
  // AI behavior properties
  public behaviorType: 'patrol' | 'chase' | 'attack' | 'boss' | 'ranged';
  public currentState: 'idle' | 'patrolling' | 'chasing' | 'attacking' | 'fleeing' | 'stunned' | 'dead';
  public detectionRange: number;
  public attackRange: number;
  public attackDamage: number;
  public attackCooldown: number;
  public currentCooldown: number;
  public moveSpeed: number;
  public lootTable: LootEntry[];
  public stunTimer: number;
  
  // Patrol properties
  private patrolPath: { x: number; y: number }[] = [];
  private patrolIndex: number = 0;
  private patrolWaitTimer: number = 0;
  private readonly PATROL_WAIT_DURATION: number = 1000;
  
  // Chase properties
  private lastKnownPlayerPosition: { x: number; y: number } | null = null;
  
  // Animation state
  private isAnimating: boolean = false;
  private hurtTimer: number = 0;
  
  // Scene reference
  private _gameScene: Phaser.Scene;
  
  // Player reference for AI
  private playerSprite: Phaser.Physics.Arcade.Sprite | null = null;
  
  // Callbacks
  private onDeathCallback?: (enemy: EnemyEntity) => void;
  private onDamageCallback?: (enemy: EnemyEntity, damage: number) => void;
  
  /**
   * Create a new enemy entity
   */
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    enemyTypeName: 'slime' | 'skeleton' | 'demon' | 'boss'
  ) {
    // Get sprite texture based on enemy type
    const config = ENEMY_CONFIGS[enemyTypeName];
    const spriteKey = config.sprite;
    
    // Call parent constructor
    super(scene, x, y, spriteKey);
    
    this._gameScene = scene;
    this.enemyType = enemyTypeName;
    
    // Generate unique ID
    this.id = `enemy_${enemyTypeName}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Initialize from config
    this.maxHealth = config.health;
    this.health = this.maxHealth;
    this.attackDamage = config.damage;
    this.moveSpeed = config.moveSpeed;
    this.detectionRange = config.detectionRange;
    this.attackRange = config.attackRange;
    this.attackCooldown = config.attackCooldown;
    this.currentCooldown = 0;
    this.behaviorType = enemyTypeName === 'boss' ? 'boss' : 
                        enemyTypeName === 'demon' ? 'chase' : 'patrol';
    
    // Convert readonly lootTable to mutable
    this.lootTable = config.lootTable.map(entry => ({ ...entry }));
    
    // Initialize AI state
    this.currentState = 'idle';
    this.isAlive = true;
    this.stunTimer = 0;
    
    // Set physics properties
    scene.physics.add.existing(this);
    if (this.body) {
      this.body.setSize(24, 24);
      this.body.setOffset(4, 8);
    }
    
    // Set up animations
    this.setupAnimations();
    
    console.log(`[EnemyEntity] Created ${enemyTypeName} at (${x}, ${y})`);
  }
  
  /**
   * Set up enemy animations based on type
   */
  private setupAnimations(): void {
    const frameConfig = { frameWidth: 32, frameHeight: 32 };
    
    const enemySprite = ENEMY_CONFIGS[this.enemyType as keyof typeof ENEMY_CONFIGS]?.sprite || 'enemy_slime';
    
    // Idle animation
    if (!this.scene.anims.exists(`${this.enemyType}_idle`)) {
      this.scene.anims.create({
        key: `${this.enemyType}_idle`,
        frames: this.scene.anims.generateFrameNumbers(enemySprite, frameConfig as Phaser.Types.Animations.GenerateFrameNumbers),
        frameRate: 4,
        repeat: -1
      });
    }
    
    // Walk/move animation
    if (!this.scene.anims.exists(`${this.enemyType}_walk`)) {
      this.scene.anims.create({
        key: `${this.enemyType}_walk`,
        frames: this.scene.anims.generateFrameNumbers(enemySprite, frameConfig as Phaser.Types.Animations.GenerateFrameNumbers),
        frameRate: 8,
        repeat: -1
      });
    }
    
    // Attack animation
    if (!this.scene.anims.exists(`${this.enemyType}_attack`)) {
      this.scene.anims.create({
        key: `${this.enemyType}_attack`,
        frames: this.scene.anims.generateFrameNumbers(enemySprite, { frameWidth: 32, frameHeight: 32, start: 4, end: 7 } as Phaser.Types.Animations.GenerateFrameNumbers),
        frameRate: 10,
        repeat: 0
      });
    }
    
    // Hurt animation
    if (!this.scene.anims.exists(`${this.enemyType}_hurt`)) {
      this.scene.anims.create({
        key: `${this.enemyType}_hurt`,
        frames: [{ key: this.texture.key, frame: 0 }],
        frameRate: 1,
        repeat: 0
      });
    }
    
    // Death animation
    if (!this.scene.anims.exists(`${this.enemyType}_death`)) {
      this.scene.anims.create({
        key: `${this.enemyType}_death`,
        frames: [{ key: this.texture.key, frame: 0 }],
        frameRate: 1,
        repeat: 0
      });
    }
    
    // Play idle animation by default
    this.play(`${this.enemyType}_idle`);
  }
  
  /**
   * Set the patrol path for this enemy
   */
  public setPatrolPath(path: { x: number; y: number }[]): void {
    this.patrolPath = path;
    this.patrolIndex = 0;
    console.log(`[EnemyEntity] ${this.id} patrol path set with ${path.length} waypoints`);
  }
  
  /**
   * Start patrol behavior
   */
  public startPatrol(): void {
    if (this.patrolPath.length === 0) {
      // Generate default patrol path around current position
      this.patrolPath = [
        { x: this.x - 50, y: this.y },
        { x: this.x + 50, y: this.y }
      ];
      this.patrolIndex = 0;
    }
    this.currentState = 'patrolling';
    this.moveToPatrolWaypoint();
    console.log(`[EnemyEntity] ${this.id} started patrol`);
  }
  
  /**
   * Move to current patrol waypoint
   */
  private moveToPatrolWaypoint(): void {
    if (this.patrolIndex >= this.patrolPath.length) {
      this.patrolIndex = 0;
    }
    
    const waypoint = this.patrolPath[this.patrolIndex];
    this.moveToPosition(waypoint.x, waypoint.y);
  }
  
  /**
   * Move to a specific position
   */
  public moveToPosition(targetX: number, targetY: number): void {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance < 5) {
      // Reached destination
      (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
      this.play(`${this.enemyType}_idle`);
      return;
    }
    
    // Normalize and apply speed
    const vx = (dx / distance) * this.moveSpeed;
    const vy = (dy / distance) * this.moveSpeed;
    
    (this.body as Phaser.Physics.Arcade.Body).setVelocity(vx, vy);
    
    // Face movement direction
    this.setFlipX(vx < 0);
    
    // Play walk animation
    if (!this.isAnimating) {
      this.play(`${this.enemyType}_walk`);
    }
  }
  
  /**
   * Chase the player
   */
  public chasePlayer(playerX: number, playerY: number): void {
    this.currentState = 'chasing';
    this.lastKnownPlayerPosition = { x: playerX, y: playerY };
    this.moveToPosition(playerX, playerY);
  }
  
  /**
   * Attack the player
   * @returns true if attack was executed
   */
  public attackPlayer(player: Phaser.Physics.Arcade.Sprite): boolean {
    if (this.currentCooldown > 0 || !this.isAlive) {
      return false;
    }
    
    // Check if player is in range
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      player.x, player.y
    );
    
    if (distance > this.attackRange) {
      return false;
    }
    
    // Execute attack
    this.currentState = 'attacking';
    this.currentCooldown = this.attackCooldown;
    
    // Play attack animation
    this.play(`${this.enemyType}_attack`);
    this.isAnimating = true;
    
    // Face player
    this.setFlipX(player.x < this.x);
    
    // Deal damage after animation delay
    this._gameScene.time.delayedCall(200, () => {
      if (this.isAlive && player.active) {
        this.onDamageCallback?.(this, this.attackDamage);
      }
      this.isAnimating = false;
      
      // Return to appropriate state
      if (this.isAlive) {
        this.currentState = 'idle';
        this.play(`${this.enemyType}_idle`);
      }
    });
    
    console.log(`[EnemyEntity] ${this.id} attacked player for ${this.attackDamage} damage`);
    return true;
  }
  
  /**
   * Check if player is within detection range
   */
  public canDetectPlayer(playerX: number, playerY: number): boolean {
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      playerX, playerY
    );
    return distance <= this.detectionRange;
  }
  
  /**
   * Check if player is within attack range
   */
  public canAttackPlayer(playerX: number, playerY: number): boolean {
    const distance = Phaser.Math.Distance.Between(
      this.x, this.y,
      playerX, playerY
    );
    return distance <= this.attackRange;
  }
  
  /**
   * Take damage from an attack
   */
  public takeDamage(damage: number, knockbackX: number = 0, knockbackY: number = 0): void {
    if (!this.isAlive) return;
    
    // Apply damage
    this.health -= damage;
    
    // Apply knockback
    if (knockbackX !== 0 || knockbackY !== 0) {
      const knockbackForce = GAME_CONSTANTS.KNOCKBACK_FORCE;
      (this.body as Phaser.Physics.Arcade.Body).setVelocity(
        knockbackX * knockbackForce,
        knockbackY * knockbackForce
      );
    }
    
    // Play hurt animation
    this.play(`${this.enemyType}_hurt`);
    this.isAnimating = true;
    this.hurtTimer = 200;
    
    // Flash red
    this.setTint(0xff4444);
    
    // Callback for damage
    this.onDamageCallback?.(this, damage);
    
    console.log(`[EnemyEntity] ${this.id} took ${damage} damage, health: ${this.health}/${this.maxHealth}`);
    
    // Check for death
    if (this.health <= 0) {
      this.die();
    }
    
    // Reset tint after delay
    this._gameScene.time.delayedCall(100, () => {
      if (this.isAlive) {
        this.clearTint();
      }
    });
  }
  
  /**
   * Kill this enemy
   */
  public die(): void {
    if (!this.isAlive) return;
    
    this.isAlive = false;
    this.currentState = 'dead';
    
    // Play death animation
    this.play(`${this.enemyType}_death`);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setVelocity(0, 0);
    body.setEnable(false);
    
    // Fade out and destroy
    this._gameScene.tweens.add({
      targets: this,
      alpha: 0,
      duration: 500,
      ease: 'Power2',
      onComplete: () => {
        this.destroy();
      }
    });
    
    // Callback for death
    this.onDeathCallback?.(this);
    
    console.log(`[EnemyEntity] ${this.id} was defeated`);
  }
  
  /**
   * Set stun state
   */
  public stun(duration: number): void {
    this.stunTimer = duration;
    this.currentState = 'stunned';
    (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
    
    // Visual indicator for stun (flash)
    this._gameScene.tweens.add({
      targets: this,
      alpha: 0.5,
      duration: 100,
      yoyo: true,
      repeat: Math.floor(duration / 200)
    });
    
    console.log(`[EnemyEntity] ${this.id} stunned for ${duration}ms`);
  }
  
  /**
   * Set callbacks for enemy events
   */
  public setCallbacks(
    onDeath?: (enemy: EnemyEntity) => void,
    onDamage?: (enemy: EnemyEntity, damage: number) => void
  ): void {
    this.onDeathCallback = onDeath;
    this.onDamageCallback = onDamage;
  }
  
  /**
   * Set player reference for AI
   */
  public setPlayer(player: Phaser.Physics.Arcade.Sprite | null): void {
    this.playerSprite = player;
  }
  
  /**
   * Main update loop - called every frame
   */
  public update(_time: number, delta: number): void {
    if (!this.isAlive) return;
    
    // Update cooldowns
    this.currentCooldown = Math.max(0, this.currentCooldown - delta);
    this.stunTimer = Math.max(0, this.stunTimer - delta);
    
    // Update hurt timer
    if (this.hurtTimer > 0) {
      this.hurtTimer -= delta;
      if (this.hurtTimer <= 0) {
        this.isAnimating = false;
        if (this.isAlive) {
          this.clearTint();
        }
      }
    }
    
    // Skip AI update if stunned or animating
    if (this.stunTimer > 0 || this.isAnimating) return;
    
    // Check for player
    if (this.playerSprite && this.playerSprite.active) {
      const playerX = this.playerSprite.x;
      const playerY = this.playerSprite.y;
      
      // Check for player detection
      if (this.canDetectPlayer(playerX, playerY)) {
        // Player detected - chase!
        this.chasePlayer(playerX, playerY);
        
        // Check for attack opportunity
        if (this.canAttackPlayer(playerX, playerY)) {
          this.attackPlayer(this.playerSprite);
        }
      } else {
        // Player not detected - patrol or idle
        this.performPatrolBehavior();
      }
    } else {
      // No player reference - patrol or idle
      this.performPatrolBehavior();
    }
  }
  
  /**
   * Perform patrol behavior (called when player not detected)
   */
  private performPatrolBehavior(): void {
    switch (this.behaviorType) {
      case 'patrol':
        // Follow patrol path
        if (this.currentState === 'patrolling') {
          const waypoint = this.patrolPath[this.patrolIndex];
          if (!waypoint) break;
          
          const distance = Phaser.Math.Distance.Between(this.x, this.y, waypoint.x, waypoint.y);
          
          if (distance < 10) {
            // Reached waypoint - wait then move to next
            (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
            this.play(`${this.enemyType}_idle`);
            
            if (this.patrolWaitTimer <= 0) {
              this.patrolWaitTimer = this.PATROL_WAIT_DURATION;
            } else {
              this.patrolWaitTimer -= 16;
              if (this.patrolWaitTimer <= 0) {
                this.patrolIndex = (this.patrolIndex + 1) % this.patrolPath.length;
                this.moveToPatrolWaypoint();
              }
            }
          }
        } else {
          this.startPatrol();
        }
        break;
        
      case 'chase':
        // Chase last known position, then idle
        if (this.lastKnownPlayerPosition) {
          const distance = Phaser.Math.Distance.Between(
            this.x, this.y,
            this.lastKnownPlayerPosition.x,
            this.lastKnownPlayerPosition.y
          );
          
          if (distance < 10) {
            this.lastKnownPlayerPosition = null;
            this.currentState = 'idle';
            (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
            this.play(`${this.enemyType}_idle`);
          } else {
            this.moveToPosition(
              this.lastKnownPlayerPosition.x,
              this.lastKnownPlayerPosition.y
            );
          }
        } else {
          this.currentState = 'idle';
          (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
          this.play(`${this.enemyType}_idle`);
        }
        break;
        
      case 'attack':
      case 'boss':
      case 'ranged':
      default:
        // Stand idle
        this.currentState = 'idle';
        (this.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0);
        this.play(`${this.enemyType}_idle`);
        break;
    }
  }
  
  /**
   * Get loot drops for this enemy
   */
  public getLoot(): LootEntry[] {
    return this.lootTable.filter(() => Math.random() < 0.3);
  }
  
  /**
   * Scale enemy stats based on dungeon floor
   */
  public scaleWithFloor(floorLevel: number): void {
    const healthMultiplier = 1 + (floorLevel - 1) * 0.1;
    const damageMultiplier = 1 + (floorLevel - 1) * 0.05;
    const speedMultiplier = 1 + (floorLevel - 1) * 0.02;
    
    this.maxHealth = Math.floor(this.maxHealth * healthMultiplier);
    this.health = this.maxHealth;
    this.attackDamage = Math.floor(this.attackDamage * damageMultiplier);
    this.moveSpeed = Math.floor(this.moveSpeed * speedMultiplier);
    
    console.log(`[EnemyEntity] ${this.id} scaled to floor ${floorLevel}: HP=${this.maxHealth}, DMG=${this.attackDamage}, SPD=${this.moveSpeed}`);
  }
  
  /**
   * Get enemy state as plain object
   */
  public getState(): Enemy {
    return {
      id: this.id,
      type: 'enemy',
      x: this.x,
      y: this.y,
      health: this.health,
      maxHealth: this.maxHealth,
      sprite: this.texture.key,
      isAlive: this.isAlive,
      behaviorType: this.behaviorType,
      detectionRange: this.detectionRange,
      attackDamage: this.attackDamage,
      attackCooldown: this.attackCooldown,
      currentCooldown: this.currentCooldown,
      moveSpeed: this.moveSpeed,
      lootTable: this.lootTable,
      currentState: this.currentState,
      patrolPath: this.patrolPath,
      patrolIndex: this.patrolIndex,
      stunTimer: this.stunTimer
    };
  }
}

export default EnemyEntity;
