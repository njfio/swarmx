/**
 * CombatSystem - Hit detection, damage calculation, and combat mechanics
 * 
 * Handles all combat interactions between entities including:
 * - Hit detection with collision shapes
 * - Damage calculation with modifiers
 * - Knockback and hit-stun
 * - Invincibility frames
 * - Combo tracking
 * 
 * @module systems/CombatSystem
 */

import Phaser from 'phaser';
import { EventBus } from '../utils/EventBus';
import { DEFAULT_CONFIG, COLORS } from '../config/game.config';

// ============ Types ============

export interface CombatEntity {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  health: number;
  maxHealth: number;
  attack: number;
  defense: number;
  isAlive: boolean;
  isInvincible: boolean;
  invincibleUntil: number;
  team: 'player' | 'enemy';
  onHit?: (hit: HitResult) => void;
  onDeath?: () => void;
}

export interface AttackData {
  attackerId: string;
  damage: number;
  knockbackX: number;
  knockbackY: number;
  hitstunDuration: number;
  attackType: AttackType;
  position: { x: number; y: number };
  size: { width: number; height: number };
  direction: number; // -1 left, 1 right
  piercing: boolean;
}

export interface HitResult {
  hit: boolean;
  damage: number;
  knockback: { x: number; y: number };
  hitstun: number;
  isCritical: boolean;
  targetId: string;
  attackerId: string;
}

export enum AttackType {
  MELEE_LIGHT = 'melee_light',
  MELEE_HEAVY = 'melee_heavy',
  MELEE_SPECIAL = 'melee_special',
  PROJECTILE = 'projectile',
  AOE = 'aoe',
}

// ============ Main Class ============

export class CombatSystem {
  private scene: Phaser.Scene;
  private entities: Map<string, CombatEntity> = new Map();
  private activeAttacks: AttackData[] = [];
  private hitCooldowns: Map<string, number> = new Map();
  private particles: Phaser.GameObjects.Particles.ParticleEmitter | null = null;
  
  // Combo tracking
  private comboCounters: Map<string, ComboData> = new Map();
  
  // Visual effects pool
  private hitEffects: Phaser.GameObjects.Group | null = null;
  
  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.setupParticles();
    this.setupEventListeners();
  }
  
  /**
   * Setup particle effects
   */
  private setupParticles(): void {
    // Hit effect particles will be created on demand
  }
  
  /**
   * Setup event listeners
   */
  private setupEventListeners(): void {
    EventBus.on('combat:attack', (data: AttackData) => {
      this.processAttack(data);
    });
  }
  
  /**
   * Register an entity with the combat system
   */
  registerEntity(entity: CombatEntity): void {
    this.entities.set(entity.id, entity);
  }
  
  /**
   * Unregister an entity
   */
  unregisterEntity(entityId: string): void {
    this.entities.delete(entityId);
    this.comboCounters.delete(entityId);
  }
  
  /**
   * Update combat system (call in scene update)
   */
  update(time: number, delta: number): void {
    // Clean up expired attacks
    this.activeAttacks = this.activeAttacks.filter(attack => {
      // Attacks are processed immediately, so we can clear them
      return false;
    });
    
    // Update entity invincibility
    for (const entity of this.entities.values()) {
      if (entity.isInvincible && time > entity.invincibleUntil) {
        entity.isInvincible = false;
      }
    }
    
    // Clean up old hit cooldowns
    const now = Date.now();
    for (const [key, timestamp] of this.hitCooldowns) {
      if (now - timestamp > 100) { // 100ms cooldown
        this.hitCooldowns.delete(key);
      }
    }
    
    // Update combo timers
    for (const [entityId, combo] of this.comboCounters) {
      if (now - combo.lastHitTime > DEFAULT_CONFIG.combat.comboWindow) {
        // Combo expired
        if (combo.count > 1) {
          EventBus.emit('combat:comboEnd', {
            entityId,
            comboCount: combo.count,
            totalDamage: combo.totalDamage,
          });
        }
        this.comboCounters.delete(entityId);
      }
    }
  }
  
  /**
   * Process an attack and check for hits
   */
  processAttack(attack: AttackData): HitResult[] {
    const results: HitResult[] = [];
    const attacker = this.entities.get(attack.attackerId);
    
    if (!attacker || !attacker.isAlive) {
      return results;
    }
    
    // Get all potential targets
    for (const target of this.entities.values()) {
      // Skip self
      if (target.id === attack.attackerId) continue;
      
      // Skip same team
      if (target.team === attacker.team) continue;
      
      // Skip dead entities
      if (!target.isAlive) continue;
      
      // Skip invincible entities
      if (target.isInvincible) continue;
      
      // Check hit cooldown
      const cooldownKey = `${attack.attackerId}-${target.id}`;
      if (this.hitCooldowns.has(cooldownKey)) continue;
      
      // Check collision
      if (this.checkCollision(attack, target)) {
        // Calculate damage
        const hitResult = this.calculateHit(attack, attacker, target);
        results.push(hitResult);
        
        // Apply damage
        this.applyDamage(target, hitResult);
        
        // Apply knockback
        this.applyKnockback(target, hitResult.knockback);
        
        // Apply hitstun
        this.applyHitstun(target, hitResult.hitstun);
        
        // Set hit cooldown
        this.hitCooldowns.set(cooldownKey, Date.now());
        
        // Update combo
        this.updateCombo(attack.attackerId, hitResult);
        
        // Visual effects
        this.spawnHitEffect(attack.position, hitResult);
        
        // Emit event
        EventBus.emit('combat:hit', {
          attacker: attack.attackerId,
          target: target.id,
          damage: hitResult.damage,
          position: attack.position,
          attackType: attack.attackType,
          isCritical: hitResult.isCritical,
        });
        
        // Call target's onHit callback
        target.onHit?.(hitResult);
        
        // Check for death
        if (target.health <= 0) {
          this.handleDeath(target, attacker);
        }
        
        // Stop if not piercing
        if (!attack.piercing) {
          break;
        }
      }
    }
    
    return results;
  }
  
  /**
   * Check collision between attack and target
   */
  private checkCollision(attack: AttackData, target: CombatEntity): boolean {
    const attackLeft = attack.position.x - attack.size.width / 2;
    const attackRight = attack.position.x + attack.size.width / 2;
    const attackTop = attack.position.y - attack.size.height / 2;
    const attackBottom = attack.position.y + attack.size.height / 2;
    
    const targetLeft = target.x - target.width / 2;
    const targetRight = target.x + target.width / 2;
    const targetTop = target.y - target.height / 2;
    const targetBottom = target.y + target.height / 2;
    
    return !(attackRight < targetLeft ||
             attackLeft > targetRight ||
             attackBottom < targetTop ||
             attackTop > targetBottom);
  }
  
  /**
   * Calculate hit result with damage modifiers
   */
  private calculateHit(attack: AttackData, attacker: CombatEntity, target: CombatEntity): HitResult {
    // Base damage
    let damage = attack.damage + attacker.attack;
    
    // Apply defense
    damage = Math.max(1, damage - target.defense);
    
    // Critical hit chance (10% base)
    let isCritical = false;
    if (Math.random() < 0.1) {
      damage *= 1.5;
      isCritical = true;
    }
    
    // Combo damage bonus
    const combo = this.comboCounters.get(attack.attackerId);
    if (combo) {
      const comboMultiplier = 1 + (combo.count * DEFAULT_CONFIG.combat.comboDamageMultiplier);
      damage *= comboMultiplier;
    }
    
    // Round damage
    damage = Math.round(damage);
    
    return {
      hit: true,
      damage,
      knockback: {
        x: attack.knockbackX * attack.direction,
        y: attack.knockbackY,
      },
      hitstun: attack.hitstunDuration,
      isCritical,
      targetId: target.id,
      attackerId: attack.attackerId,
    };
  }
  
  /**
   * Apply damage to target
   */
  private applyDamage(target: CombatEntity, hit: HitResult): void {
    target.health = Math.max(0, target.health - hit.damage);
  }
  
  /**
   * Apply knockback to target
   */
  private applyKnockback(target: CombatEntity, knockback: { x: number; y: number }): void {
    // This would be implemented with the physics system
    // For now, just emit the event
    EventBus.emit('combat:knockback', {
      entityId: target.id,
      velocity: knockback,
    });
  }
  
  /**
   * Apply hitstun to target
   */
  private applyHitstun(target: CombatEntity, duration: number): void {
    EventBus.emit('combat:hitstun', {
      entityId: target.id,
      duration,
    });
  }
  
  /**
   * Update combo counter
   */
  private updateCombo(attackerId: string, hit: HitResult): void {
    let combo = this.comboCounters.get(attackerId);
    
    if (!combo) {
      combo = {
        count: 0,
        totalDamage: 0,
        lastHitTime: 0,
      };
      this.comboCounters.set(attackerId, combo);
    }
    
    combo.count++;
    combo.totalDamage += hit.damage;
    combo.lastHitTime = Date.now();
    
    // Emit combo update
    EventBus.emit('combat:comboUpdate', {
      entityId: attackerId,
      comboCount: combo.count,
      totalDamage: combo.totalDamage,
    });
    
    // Check for combo milestones
    if (combo.count === 5 || combo.count === 10 || combo.count === 20) {
      EventBus.emit('combat:comboMilestone', {
        entityId: attackerId,
        comboCount: combo.count,
      });
    }
  }
  
  /**
   * Handle entity death
   */
  private handleDeath(target: CombatEntity, killer: CombatEntity): void {
    target.isAlive = false;
    target.health = 0;
    
    // Emit death event
    EventBus.emit(target.team === 'player' ? 'player:death' : 'enemy:death', {
      entityId: target.id,
      killerId: killer.id,
      position: { x: target.x, y: target.y },
    });
    
    // Call death callback
    target.onDeath?.();
    
    // Unregister entity
    this.unregisterEntity(target.id);
  }
  
  /**
   * Spawn hit visual effect
   */
  private spawnHitEffect(position: { x: number; y: number }, hit: HitResult): void {
    // Emit particle effect event
    EventBus.emit('vfx:hitEffect', {
      position,
      damage: hit.damage,
      isCritical: hit.isCritical,
    });
    
    // Spawn damage number
    EventBus.emit('vfx:damageNumber', {
      position: {
        x: position.x,
        y: position.y - 20,
      },
      damage: hit.damage,
      isCritical: hit.isCritical,
      isHeal: false,
    });
  }
  
  /**
   * Create an attack data object
   */
  createAttack(
    attacker: CombatEntity,
    attackType: AttackType,
    direction: number
  ): AttackData {
    const config = this.getAttackConfig(attackType);
    
    return {
      attackerId: attacker.id,
      damage: config.damage,
      knockbackX: config.knockbackX,
      knockbackY: config.knockbackY,
      hitstunDuration: config.hitstunDuration,
      attackType,
      position: {
        x: attacker.x + (config.range * direction),
        y: attacker.y,
      },
      size: config.size,
      direction,
      piercing: config.piercing,
    };
  }
  
  /**
   * Get attack configuration by type
   */
  private getAttackConfig(attackType: AttackType): AttackConfig {
    switch (attackType) {
      case AttackType.MELEE_LIGHT:
        return {
          damage: DEFAULT_CONFIG.combat.meleeDamage,
          range: DEFAULT_CONFIG.combat.meleeRange,
          size: { width: 40, height: 30 },
          knockbackX: 150,
          knockbackY: -50,
          hitstunDuration: 200,
          piercing: false,
        };
      case AttackType.MELEE_HEAVY:
        return {
          damage: DEFAULT_CONFIG.combat.meleeDamage * 1.5,
          range: DEFAULT_CONFIG.combat.meleeRange * 0.8,
          size: { width: 50, height: 40 },
          knockbackX: 250,
          knockbackY: -100,
          hitstunDuration: 400,
          piercing: false,
        };
      case AttackType.MELEE_SPECIAL:
        return {
          damage: DEFAULT_CONFIG.combat.meleeDamage * 2,
          range: DEFAULT_CONFIG.combat.meleeRange * 1.2,
          size: { width: 60, height: 50 },
          knockbackX: 300,
          knockbackY: -150,
          hitstunDuration: 500,
          piercing: true,
        };
      case AttackType.PROJECTILE:
        return {
          damage: DEFAULT_CONFIG.combat.shurikenDamage,
          range: 0, // Projectile handles its own movement
          size: { width: 16, height: 16 },
          knockbackX: 100,
          knockbackY: 0,
          hitstunDuration: 150,
          piercing: false,
        };
      case AttackType.AOE:
        return {
          damage: DEFAULT_CONFIG.combat.meleeDamage * 1.2,
          range: 80,
          size: { width: 160, height: 160 },
          knockbackX: 200,
          knockbackY: -100,
          hitstunDuration: 300,
          piercing: true,
        };
      default:
        return {
          damage: DEFAULT_CONFIG.combat.meleeDamage,
          range: DEFAULT_CONFIG.combat.meleeRange,
          size: { width: 40, height: 30 },
          knockbackX: 150,
          knockbackY: -50,
          hitstunDuration: 200,
          piercing: false,
        };
    }
  }
  
  /**
   * Check if an entity can be hit
   */
  canHit(entityId: string, attackerId: string): boolean {
    const entity = this.entities.get(entityId);
    if (!entity || !entity.isAlive || entity.isInvincible) {
      return false;
    }
    
    const cooldownKey = `${attackerId}-${entityId}`;
    return !this.hitCooldowns.has(cooldownKey);
  }
  
  /**
   * Make an entity invincible for a duration
   */
  makeInvincible(entityId: string, duration: number): void {
    const entity = this.entities.get(entityId);
    if (entity) {
      entity.isInvincible = true;
      entity.invincibleUntil = Date.now() + duration;
    }
  }
  
  /**
   * Heal an entity
   */
  heal(entityId: string, amount: number): void {
    const entity = this.entities.get(entityId);
    if (entity && entity.isAlive) {
      const oldHealth = entity.health;
      entity.health = Math.min(entity.maxHealth, entity.health + amount);
      const actualHeal = entity.health - oldHealth;
      
      if (actualHeal > 0) {
        EventBus.emit('combat:heal', {
          entityId,
          amount: actualHeal,
          position: { x: entity.x, y: entity.y },
        });
      }
    }
  }
  
  /**
   * Get entity by ID
   */
  getEntity(entityId: string): CombatEntity | undefined {
    return this.entities.get(entityId);
  }
  
  /**
   * Get all entities of a team
   */
  getEntitiesByTeam(team: 'player' | 'enemy'): CombatEntity[] {
    return Array.from(this.entities.values()).filter(e => e.team === team);
  }
  
  /**
   * Get nearby entities within radius
   */
  getNearbyEntities(x: number, y: number, radius: number, team?: 'player' | 'enemy'): CombatEntity[] {
    const result: CombatEntity[] = [];
    const radiusSquared = radius * radius;
    
    for (const entity of this.entities.values()) {
      if (team && entity.team !== team) continue;
      
      const dx = entity.x - x;
      const dy = entity.y - y;
      const distSquared = dx * dx + dy * dy;
      
      if (distSquared <= radiusSquared) {
        result.push(entity);
      }
    }
    
    return result;
  }
  
  /**
   * Clear all entities and reset system
   */
  clear(): void {
    this.entities.clear();
    this.activeAttacks = [];
    this.hitCooldowns.clear();
    this.comboCounters.clear();
  }
}

// ============ Supporting Types ============

interface AttackConfig {
  damage: number;
  range: number;
  size: { width: number; height: number };
  knockbackX: number;
  knockbackY: number;
  hitstunDuration: number;
  piercing: boolean;
}

interface ComboData {
  count: number;
  totalDamage: number;
  lastHitTime: number;
}
