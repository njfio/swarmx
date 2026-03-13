/**
 * Enemy - Base enemy class with AI behavior
 * 
 * Provides common functionality for all enemy types including:
 * - State machine for AI behavior
 * - Pathfinding integration
 * - Combat system integration
 * - Health and damage handling
 * 
 * @module entities/Enemy
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, COLORS } from '../config/game.config';
import { CombatSystem, CombatEntity, AttackType } from '../systems/CombatSystem';

// ============ Types ============

export enum EnemyState {
  IDLE = 'idle',
  PATROL = 'patrol',
  ALERT = 'alert',
  CHASE = 'chase',
  ATTACK = 'attack',
  HURT = 'hurt',
  FLEE = 'flee',
  DEAD = 'dead',
}

export enum EnemyType {
  GRUNT = 'grunt',
  RANGED = 'ranged',
  FLYING = 'flying',
  BOSS = 'boss',
}

export interface EnemyConfig {
  type: EnemyType;
  health: number;
  speed: number;
  damage: number;
  attackRange: number;
  detectionRange: number;
  patrolDistance: number;
  attackCooldown: number;
  scoreValue: number;
  spriteSize: { width: number; height: number };
}

export interface PatrolPoint {
  x: number;
  y: number;
}

// ============ Main Class ============

export class Enemy extends Phaser.Physics.Arcade.Sprite {
  // Configuration
  protected config: EnemyConfig;
  
  // State
  protected currentState: EnemyState = EnemyState.IDLE;
  protected previousState: EnemyState = EnemyState.IDLE;
  protected stateTimer: number = 0;
  
  // Combat
  protected combatSystem: CombatSystem;
  protected lastAttackTime: number = 0;
  protected isInvincible: boolean = false;
  protected invincibleUntil: number = 0;
  
  // Movement
  protected patrolPoints: PatrolPoint[] = [];
  protected currentPatrolIndex: number = 0;
  protected spawnPoint: { x: number; y: number };
  protected facing: number = 1;
  
  // Target tracking
  protected target: Phaser.Physics.Arcade.Sprite | null = null;
  protected lastKnownTargetPosition: { x: number; y: number } | null = null;
  
  // Health
  protected health: number;
  protected maxHealth: number;
  protected isDead: boolean = false;
  
  // Visual
  protected healthBar: Phaser.GameObjects.Graphics | null = null;
  protected alertIndicator: Phaser.GameObjects.Text | null = null;
  
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    config: EnemyConfig,
    combatSystem: CombatSystem
  ) {
    super(scene, x, y, `enemy_${config.type}`);
    
    this.config = config;
    this.combatSystem = combatSystem;
    this.health = config.health;
    this.maxHealth = config.health;
    this.spawnPoint = { x, y };
    
    // Setup sprite
    this.setupSprite();
    
    // Setup visuals
    this.setupVisuals();
    
    // Register with combat system
    this.registerCombatEntity();
    
    // Setup event listeners
    this.setupEventListeners();
    
    // Initialize patrol
    this.initializePatrol();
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
    this.setDragX(400);
    this.setMaxVelocity(this.config.speed * 1.5, 600);
    
    // Size and origin
    this.setSize(this.config.spriteSize.width, this.config.spriteSize.height);
    this.setOrigin(0.5, 1);
    
    // Tint based on enemy type
    this.setTint(this.getEnemyTint());
  }
  
  /**
   * Get tint color based on enemy type
   */
  private getEnemyTint(): number {
    switch (this.config.type) {
      case EnemyType.GRUNT:
        return COLORS.enemyGrunt;
      case EnemyType.RANGED:
        return COLORS.enemyRanged;
      case EnemyType.FLYING:
        return COLORS.enemyFlying;
      case EnemyType.BOSS:
        return COLORS.enemyBoss;
      default:
        return 0xffffff;
    }
  }
  
  /**
   * Setup visual indicators
   */
  private setupVisuals(): void {
    // Health bar
    this.healthBar = this.scene.add.graphics();
    this.updateHealthBar();
    
    // Alert indicator (hidden by default)
    this.alertIndicator = this.scene.add.text(this.x, this.y - this.height - 10, '!', {
      fontSize: '16px',
      color: '#ff0000',
      fontFamily: 'monospace',
    }).setOrigin(0.5).setVisible(false);
  }
  
  /**
   * Register with combat system
   */
  private registerCombatEntity(): void {
    const combatEntity: CombatEntity = {
      id: `enemy_${this.config.type}_${Date.now()}_${Math.random()}`,
      x: this.x,
      y: this.y,
      width: this.config.spriteSize.width,
      height: this.config.spriteSize.height,
      health: this.health,
      maxHealth: this.maxHealth,
      attack: this.config.damage,
      defense: 0,
      isAlive: !this.isDead,
      isInvincible: this.isInvincible,
      invincibleUntil: this.invincibleUntil,
      team: 'enemy',
      onHit: (hit) => this.onHit(hit),
      onDeath: () => this.onDeath(),
    };
    
    this.combatSystem.registerEntity(combatEntity);
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    // Listen for player position updates
    EventBus.on('player:move', (data) => {
      this.updateTargetPosition(data.position);
    });
  }
  
  /**
   * Initialize patrol points around spawn
   */
  private initializePatrol(): void {
    const patrolDist = this.config.patrolDistance;
    
    // Create two patrol points on either side of spawn
    this.patrolPoints = [
      { x: this.spawnPoint.x - patrolDist, y: this.spawnPoint.y },
      { x: this.spawnPoint.x + patrolDist, y: this.spawnPoint.y },
    ];
  }
  
  /**
   * Update loop - called by scene
   */
  update(time: number, delta: number): void {
    if (this.isDead) return;
    
    // Update timers
    this.stateTimer += delta;
    
    // Update invincibility
    if (this.isInvincible && time > this.invincibleUntil) {
      this.isInvincible = false;
    }
    
    // Update combat entity
    this.updateCombatEntity();
    
    // State machine
    this.updateState(time);
    
    // Execute current state behavior
    this.executeStateBehavior(time, delta);
    
    // Update visuals
    this.updateHealthBar();
    this.updateAlertIndicator();
    this.updateFacing();
  }
  
  /**
   * Update combat entity position
   */
  private updateCombatEntity(): void {
    const entity = this.combatSystem.getEntity(this.getEntityId());
    if (entity) {
      entity.x = this.x;
      entity.y = this.y;
      entity.health = this.health;
      entity.isInvincible = this.isInvincible;
      entity.isAlive = !this.isDead;
    }
  }
  
  /**
   * Get entity ID for combat system
   */
  protected getEntityId(): string {
    return `enemy_${this.config.type}_${this.x}_${this.y}`;
  }
  
  /**
   * Update AI state based on conditions
   */
  protected updateState(time: number): void {
    const distanceToTarget = this.getDistanceToTarget();
    const canSeeTarget = this.canSeeTarget();
    
    switch (this.currentState) {
      case EnemyState.IDLE:
        if (canSeeTarget && distanceToTarget < this.config.detectionRange) {
          this.transitionToState(EnemyState.ALERT);
        } else if (this.stateTimer > 2000) {
          this.transitionToState(EnemyState.PATROL);
        }
        break;
        
      case EnemyState.PATROL:
        if (canSeeTarget && distanceToTarget < this.config.detectionRange) {
          this.transitionToState(EnemyState.ALERT);
        } else if (this.stateTimer > 3000) {
          this.transitionToState(EnemyState.IDLE);
        }
        break;
        
      case EnemyState.ALERT:
        if (!canSeeTarget) {
          this.transitionToState(EnemyState.IDLE);
        } else if (distanceToTarget < this.config.attackRange) {
          this.transitionToState(EnemyState.ATTACK);
        } else if (distanceToTarget < this.config.detectionRange) {
          this.transitionToState(EnemyState.CHASE);
        }
        break;
        
      case EnemyState.CHASE:
        if (!canSeeTarget && this.stateTimer > 2000) {
          this.transitionToState(EnemyState.PATROL);
        } else if (distanceToTarget < this.config.attackRange) {
          this.transitionToState(EnemyState.ATTACK);
        }
        break;
        
      case EnemyState.ATTACK:
        if (distanceToTarget > this.config.attackRange * 1.5) {
          this.transitionToState(EnemyState.CHASE);
        }
        break;
        
      case EnemyState.HURT:
        if (this.stateTimer > 500) {
          if (this.health < this.maxHealth * 0.3) {
            this.transitionToState(EnemyState.FLEE);
          } else {
            this.transitionToState(EnemyState.CHASE);
          }
        }
        break;
        
      case EnemyState.FLEE:
        if (distanceToTarget > this.config.detectionRange * 1.5) {
          this.transitionToState(EnemyState.IDLE);
        }
        break;
    }
  }
  
  /**
   * Execute behavior for current state
   */
  protected executeStateBehavior(time: number, delta: number): void {
    switch (this.currentState) {
      case EnemyState.IDLE:
        this.behaviorIdle(time, delta);
        break;
      case EnemyState.PATROL:
        this.behaviorPatrol(time, delta);
        break;
      case EnemyState.ALERT:
        this.behaviorAlert(time, delta);
        break;
      case EnemyState.CHASE:
        this.behaviorChase(time, delta);
        break;
      case EnemyState.ATTACK:
        this.behaviorAttack(time, delta);
        break;
      case EnemyState.HURT:
        this.behaviorHurt(time, delta);
        break;
      case EnemyState.FLEE:
        this.behaviorFlee(time, delta);
        break;
    }
  }
  
  /**
   * Idle behavior - stand still
   */
  protected behaviorIdle(time: number, delta: number): void {
    this.setVelocityX(0);
    // this.play('idle');
  }
  
  /**
   * Patrol behavior - walk between patrol points
   */
  protected behaviorPatrol(time: number, delta: number): void {
    const targetPoint = this.patrolPoints[this.currentPatrolIndex];
    const distance = Phaser.Math.Distance.Between(this.x, this.y, targetPoint.x, targetPoint.y);
    
    if (distance < 10) {
      // Reached patrol point, move to next
      this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolPoints.length;
    } else {
      // Move toward patrol point
      const direction = targetPoint.x > this.x ? 1 : -1;
      this.setVelocityX(this.config.speed * 0.5 * direction);
      this.facing = direction;
    }
    
    // this.play('walk');
  }
  
  /**
   * Alert behavior - notice player
   */
  protected behaviorAlert(time: number, delta: number): void {
    this.setVelocityX(0);
    
    // Face the target
    if (this.target) {
      this.facing = this.target.x > this.x ? 1 : -1;
    }
    
    // Show alert indicator
    if (this.alertIndicator) {
      this.alertIndicator.setVisible(true);
    }
    
    // Alert nearby enemies
    if (this.stateTimer < 100) {
      this.alertNearbyEnemies();
    }
  }
  
  /**
   * Chase behavior - pursue player
   */
  protected behaviorChase(time: number, delta: number): void {
    if (!this.target) return;
    
    const direction = this.target.x > this.x ? 1 : -1;
    this.setVelocityX(this.config.speed * direction);
    this.facing = direction;
    
    // this.play('run');
  }
  
  /**
   * Attack behavior
   */
  protected behaviorAttack(time: number, delta: number): void {
    this.setVelocityX(0);
    
    // Check attack cooldown
    if (time - this.lastAttackTime > this.config.attackCooldown) {
      this.performAttack();
      this.lastAttackTime = time;
    }
  }
  
  /**
   * Hurt behavior - stunned
   */
  protected behaviorHurt(time: number, delta: number): void {
    // Can't move while hurt
    this.setVelocityX(0);
  }
  
  /**
   * Flee behavior - run away from player
   */
  protected behaviorFlee(time: number, delta: number): void {
    if (!this.target) return;
    
    // Run away from target
    const direction = this.target.x > this.x ? -1 : 1;
    this.setVelocityX(this.config.speed * 1.2 * direction);
    this.facing = direction;
  }
  
  /**
   * Perform attack
   */
  protected performAttack(): void {
    // this.play('attack');
    
    const attack = this.combatSystem.createAttack(
      this.combatSystem.getEntity(this.getEntityId())!,
      AttackType.MELEE_LIGHT,
      this.facing
    );
    
    EventBus.emit('combat:attack', attack);
  }
  
  /**
   * Transition to a new state
   */
  protected transitionToState(newState: EnemyState): void {
    if (this.currentState === newState) return;
    
    this.previousState = this.currentState;
    this.currentState = newState;
    this.stateTimer = 0;
    
    // Hide alert indicator when leaving alert state
    if (this.previousState === EnemyState.ALERT && this.alertIndicator) {
      this.alertIndicator.setVisible(false);
    }
    
    // Emit state change event
    EventBus.emit('enemy:stateChange', {
      enemyId: this.getEntityId(),
      from: this.previousState,
      to: newState,
    });
  }
  
  /**
   * Handle being hit
   */
  protected onHit(hit: any): void {
    if (this.isInvincible || this.isDead) return;
    
    // Apply damage
    this.health = Math.max(0, this.health - hit.damage);
    
    // Visual feedback
    this.setTint(0xff0000);
    this.scene.time.delayedCall(100, () => {
      this.setTint(this.getEnemyTint());
    });
    
    // Transition to hurt state
    this.transitionToState(EnemyState.HURT);
    
    // Emit damage event
    EventBus.emit('enemy:damage', {
      enemyId: this.getEntityId(),
      damage: hit.damage,
      health: this.health,
      maxHealth: this.maxHealth,
    });
    
    // Check for death
    if (this.health <= 0) {
      this.onDeath();
    }
  }
  
  /**
   * Handle death
   */
  protected onDeath(): void {
    this.isDead = true;
    this.transitionToState(EnemyState.DEAD);
    
    // Disable physics
    this.setVelocity(0, 0);
    this.body!.enable = false;
    
    // Visual effect
    this.setTint(0x888888);
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      y: this.y - 20,
      duration: 500,
      onComplete: () => {
        this.destroy();
      },
    });
    
    // Emit death event
    EventBus.emit('enemy:death', {
      enemyId: this.getEntityId(),
      enemyType: this.config.type,
      position: { x: this.x, y: this.y },
      scoreValue: this.config.scoreValue,
    });
  }
  
  /**
   * Update target position
   */
  protected updateTargetPosition(position: { x: number; y: number }): void {
    this.lastKnownTargetPosition = position;
  }
  
  /**
   * Set target for chasing
   */
  public setTarget(target: Phaser.Physics.Arcade.Sprite): void {
    this.target = target;
  }
  
  /**
   * Get distance to target
   */
  protected getDistanceToTarget(): number {
    if (!this.target) return Infinity;
    return Phaser.Math.Distance.Between(this.x, this.y, this.target.x, this.target.y);
  }
  
  /**
   * Check if can see target (simple line of sight)
   */
  protected canSeeTarget(): boolean {
    if (!this.target) return false;
    
    // For now, simple distance check
    // Could be enhanced with raycasting
    const distance = this.getDistanceToTarget();
    return distance < this.config.detectionRange;
  }
  
  /**
   * Alert nearby enemies
   */
  protected alertNearbyEnemies(): void {
    EventBus.emit('enemy:alert', {
      sourceId: this.getEntityId(),
      position: { x: this.x, y: this.y },
      targetPosition: this.target ? { x: this.target.x, y: this.target.y } : null,
      detectionRange: this.config.detectionRange,
    });
  }
  
  /**
   * Update health bar visual
   */
  protected updateHealthBar(): void {
    if (!this.healthBar) return;
    
    this.healthBar.clear();
    
    const barWidth = 30;
    const barHeight = 4;
    const barX = this.x - barWidth / 2;
    const barY = this.y - this.height - 5;
    
    // Background
    this.healthBar.fillStyle(0x000000, 0.5);
    this.healthBar.fillRect(barX, barY, barWidth, barHeight);
    
    // Health
    const healthPercent = this.health / this.maxHealth;
    const healthColor = healthPercent > 0.5 ? 0x00ff00 : healthPercent > 0.25 ? 0xffff00 : 0xff0000;
    this.healthBar.fillStyle(healthColor, 1);
    this.healthBar.fillRect(barX, barY, barWidth * healthPercent, barHeight);
  }
  
  /**
   * Update alert indicator position
   */
  protected updateAlertIndicator(): void {
    if (this.alertIndicator) {
      this.alertIndicator.setPosition(this.x, this.y - this.height - 10);
    }
  }
  
  /**
   * Update facing direction
   */
  protected updateFacing(): void {
    this.setFlipX(this.facing === -1);
  }
  
  /**
   * Get current state
   */
  public getState(): EnemyState {
    return this.currentState;
  }
  
  /**
   * Get health percentage
   */
  public getHealthPercent(): number {
    return this.health / this.maxHealth;
  }
  
  /**
   * Check if enemy is alive
   */
  public isAlive(): boolean {
    return !this.isDead && this.health > 0;
  }
  
  /**
   * Force state transition (for AI control)
   */
  public forceState(state: EnemyState): void {
    this.transitionToState(state);
  }
  
  /**
   * Cleanup
   */
  public destroy(fromScene?: boolean): void {
    this.healthBar?.destroy();
    this.alertIndicator?.destroy();
    
    // Unregister from combat system
    this.combatSystem.unregisterEntity(this.getEntityId());
    
    super.destroy(fromScene);
  }
}
