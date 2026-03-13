/**
 * System - Base system class for the Entity Component System
 * 
 * Systems contain the game logic and operate on entities with specific components.
 * They are processed in priority order by the World.
 * 
 * @module ecs/System
 */

import { Entity } from './Entity';
import { Component } from './Component';
import { World } from './World';

// ============ Types ============

export interface SystemOptions {
  priority?: number;
  enabled?: boolean;
}

export interface SystemFilter {
  all?: (string | (new (...args: any[]) => Component))[];
  any?: (string | (new (...args: any[]) => Component))[];
  none?: (string | (new (...args: any[]) => Component))[];
  tags?: string[];
  excludeTags?: string[];
}

// ============ Main Class ============

/**
 * Base System class for the ECS architecture.
 * 
 * Systems define which entities they operate on via a filter,
 * and implement the update logic for those entities.
 * 
 * @example
 * ```typescript
 * class MovementSystem extends System {
 *   constructor() {
 *     super({ all: ['TransformComponent', 'VelocityComponent'] });
 *   }
 *   
 *   protected processEntity(entity: Entity, delta: number): void {
 *     const transform = entity.getComponent('TransformComponent');
 *     const velocity = entity.getComponent('VelocityComponent');
 *     transform.x += velocity.vx * delta;
 *     transform.y += velocity.vy * delta;
 *   }
 * }
 * ```
 */
export abstract class System {
  /** Reference to the world this system belongs to */
  public world: World | null = null;
  
  /** Priority for execution order (lower = earlier) */
  public priority: number;
  
  /** Whether this system is enabled */
  private _enabled: boolean = true;
  
  /** Filter for determining which entities this system processes */
  protected filter: SystemFilter;
  
  /** Set of entities matching the filter */
  protected entities: Set<Entity> = new Set();
  
  /** Whether the entity list needs to be rebuilt */
  protected dirty: boolean = true;
  
  /** Performance tracking */
  protected lastUpdateTime: number = 0;
  protected totalEntitiesProcessed: number = 0;
  
  constructor(filter: SystemFilter = {}, options: SystemOptions = {}) {
    this.filter = filter;
    this.priority = options.priority ?? 0;
    this._enabled = options.enabled ?? true;
  }
  
  // ============ Properties ============
  
  /**
   * Whether this system is enabled
   */
  get enabled(): boolean {
    return this._enabled;
  }
  
  set enabled(value: boolean) {
    if (this._enabled !== value) {
      this._enabled = value;
      
      if (value) {
        this.onEnable?.();
      } else {
        this.onDisable?.();
      }
    }
  }
  
  /**
   * Get the number of entities this system is processing
   */
  get entityCount(): number {
    return this.entities.size;
  }
  
  /**
   * Get the last update time in milliseconds
   */
  get updateTime(): number {
    return this.lastUpdateTime;
  }
  
  // ============ Lifecycle Hooks ============
  
  /**
   * Called when the system is added to the world
   */
  onAddedToWorld?(): void;
  
  /**
   * Called when the system is removed from the world
   */
  onRemovedFromWorld?(): void;
  
  /**
   * Called when the system becomes enabled
   */
  onEnable?(): void;
  
  /**
   * Called when the system becomes disabled
   */
  onDisable?(): void;
  
  /**
   * Called once per frame before processing entities
   * @param delta Time since last update in seconds
   */
  preUpdate?(delta: number): void;
  
  /**
   * Called once per frame after processing entities
   * @param delta Time since last update in seconds
   */
  postUpdate?(delta: number): void;
  
  /**
   * Called when an entity enters this system's filter
   * @param entity The entity that was added
   */
  onEntityAdded?(entity: Entity): void;
  
  /**
   * Called when an entity leaves this system's filter
   * @param entity The entity that was removed
   */
  onEntityRemoved?(entity: Entity): void;
  
  // ============ Core Methods ============
  
  /**
   * Check if an entity matches this system's filter
   * @param entity The entity to check
   * @returns True if the entity matches the filter
   */
  matchesFilter(entity: Entity): boolean {
    // Check 'all' components
    if (this.filter.all && this.filter.all.length > 0) {
      if (!entity.hasComponents(this.filter.all)) {
        return false;
      }
    }
    
    // Check 'any' components
    if (this.filter.any && this.filter.any.length > 0) {
      if (!this.filter.any.some(type => entity.hasComponent(type))) {
        return false;
      }
    }
    
    // Check 'none' components
    if (this.filter.none && this.filter.none.length > 0) {
      if (this.filter.none.some(type => entity.hasComponent(type))) {
        return false;
      }
    }
    
    // Check required tags
    if (this.filter.tags && this.filter.tags.length > 0) {
      if (!entity.hasTags(this.filter.tags)) {
        return false;
      }
    }
    
    // Check excluded tags
    if (this.filter.excludeTags && this.filter.excludeTags.length > 0) {
      if (entity.hasAnyTag(this.filter.excludeTags)) {
        return false;
      }
    }
    
    return true;
  }
  
  /**
   * Update the entity list based on the filter
   */
  refreshEntities(): void {
    if (!this.world) return;
    
    const oldEntities = new Set(this.entities);
    this.entities.clear();
    
    for (const entity of this.world.getEntities()) {
      if (this.matchesFilter(entity)) {
        this.entities.add(entity);
        
        if (!oldEntities.has(entity)) {
          this.onEntityAdded?.(entity);
        }
      }
    }
    
    // Check for removed entities
    for (const entity of oldEntities) {
      if (!this.entities.has(entity)) {
        this.onEntityRemoved?.(entity);
      }
    }
    
    this.dirty = false;
  }
  
  /**
   * Check if an entity is tracked by this system
   * @param entity The entity to check
   */
  hasEntity(entity: Entity): boolean {
    return this.entities.has(entity);
  }
  
  /**
   * Get all entities tracked by this system
   */
  getEntities(): IterableIterator<Entity> {
    return this.entities.values();
  }
  
  /**
   * Get entities as an array
   */
  getEntitiesArray(): Entity[] {
    return Array.from(this.entities);
  }
  
  /**
   * Mark the entity list as needing refresh
   */
  markDirty(): void {
    this.dirty = true;
  }
  
  // ============ Update Logic ============
  
  /**
   * Main update method called by the world
   * @param delta Time since last update in seconds
   */
  update(delta: number): void {
    if (!this._enabled) return;
    
    const startTime = performance.now();
    
    // Refresh entity list if needed
    if (this.dirty) {
      this.refreshEntities();
    }
    
    // Pre-update hook
    this.preUpdate?.(delta);
    
    // Process each entity
    this.totalEntitiesProcessed = 0;
    for (const entity of this.entities) {
      // Only check active by default - systems can check alive in processEntity if needed
      if (entity.active) {
        this.processEntity(entity, delta);
        this.totalEntitiesProcessed++;
      }
    }
    
    // Post-update hook
    this.postUpdate?.(delta);
    
    // Track performance
    this.lastUpdateTime = performance.now() - startTime;
  }
  
  /**
   * Process a single entity - override in subclasses
   * @param entity The entity to process
   * @param delta Time since last update in seconds
   */
  protected abstract processEntity(entity: Entity, delta: number): void;
  
  // ============ Utility Methods ============
  
  /**
   * Get the system's type name
   */
  get typeName(): string {
    return this.constructor.name;
  }
  
  /**
   * String representation for debugging
   */
  toString(): string {
    return `${this.typeName}(priority=${this.priority}, entities=${this.entities.size}, enabled=${this._enabled})`;
  }
}

// ============ Example Concrete Systems ============

/**
 * System that updates transform positions based on velocity
 */
export class MovementSystem extends System {
  constructor(options?: SystemOptions) {
    super(
      {
        all: ['TransformComponent', 'VelocityComponent'],
      },
      { priority: 10, ...options }
    );
  }
  
  protected processEntity(entity: Entity, delta: number): void {
    if (!entity.alive) return; // Skip dead entities
    
    const transform = entity.getComponent<TransformComponent>('TransformComponent')!;
    const velocity = entity.getComponent<VelocityComponent>('VelocityComponent')!;
    
    transform.x += velocity.vx * delta;
    transform.y += velocity.vy * delta;
  }
}

/**
 * System that cleans up dead entities
 */
export class CleanupSystem extends System {
  constructor(options?: SystemOptions) {
    super(
      {
        none: [], // Process all entities
      },
      { priority: 1000, ...options } // Run last
    );
  }
  
  protected processEntity(entity: Entity, delta: number): void {
    // Check if entity should be destroyed
    if (!entity.alive) {
      this.world?.removeEntity(entity);
    }
  }
}

/**
 * System that renders entities with sprites
 */
export class RenderSystem extends System {
  private scene: Phaser.Scene;
  private gameObjects: Map<string, Phaser.GameObjects.Sprite> = new Map();
  
  constructor(scene: Phaser.Scene, options?: SystemOptions) {
    super(
      {
        all: ['TransformComponent', 'SpriteComponent'],
      },
      { priority: 100, ...options }
    );
    this.scene = scene;
  }
  
  onEntityAdded(entity: Entity): void {
    const transform = entity.getComponent<TransformComponent>('TransformComponent')!;
    const sprite = entity.getComponent<SpriteComponent>('SpriteComponent')!;
    
    // Create Phaser sprite
    const gameObject = this.scene.add.sprite(
      transform.x,
      transform.y,
      sprite.texture,
      sprite.frame
    );
    
    gameObject.setTint(sprite.tint);
    gameObject.setAlpha(sprite.alpha);
    gameObject.setVisible(sprite.visible);
    gameObject.setOrigin(sprite.originX, sprite.originY);
    gameObject.setDepth(sprite.depth);
    
    // Store reference
    this.gameObjects.set(entity.id, gameObject);
    entity.gameObject = gameObject;
    
    // Listen for component changes
    sprite.on('tintChanged', (color: number) => gameObject.setTint(color));
    sprite.on('alphaChanged', (alpha: number) => gameObject.setAlpha(alpha));
    sprite.on('visibilityChanged', (visible: boolean) => gameObject.setVisible(visible));
    sprite.on('originChanged', ({ x, y }: { x: number; y: number }) => gameObject.setOrigin(x, y));
    sprite.on('depthChanged', (depth: number) => gameObject.setDepth(depth));
    sprite.on('playAnimation', ({ key, ignoreIfPlaying }: { key: string; ignoreIfPlaying: boolean }) => 
      gameObject.play(key, ignoreIfPlaying));
    sprite.on('stopAnimation', () => gameObject.stop());
  }
  
  onEntityRemoved(entity: Entity): void {
    const gameObject = this.gameObjects.get(entity.id);
    if (gameObject) {
      gameObject.destroy();
      this.gameObjects.delete(entity.id);
    }
    entity.gameObject = null;
  }
  
  protected processEntity(entity: Entity, delta: number): void {
    const transform = entity.getComponent<TransformComponent>('TransformComponent')!;
    const gameObject = this.gameObjects.get(entity.id);
    
    if (gameObject) {
      gameObject.setPosition(transform.x, transform.y);
      gameObject.setRotation(transform.rotation);
      gameObject.setScale(transform.scaleX, transform.scaleY);
    }
  }
  
  onRemovedFromWorld(): void {
    // Clean up all game objects
    for (const gameObject of this.gameObjects.values()) {
      gameObject.destroy();
    }
    this.gameObjects.clear();
  }
}

// ============ Helper to import component types ============

import { TransformComponent, VelocityComponent, SpriteComponent } from './Component';
