/**
 * World - The central manager for the Entity Component System
 * 
 * The World manages all entities and systems, handles their lifecycle,
 * and orchestrates the update loop.
 * 
 * @module ecs/World
 */

import { Entity, EntityId, SerializedEntity } from './Entity';
import { Component } from './Component';
import { System } from './System';
import { EventBus } from '../utils/EventBus';

// ============ Types ============

export interface WorldOptions {
  autoUpdate?: boolean;
  maxEntities?: number;
  fixedTimeStep?: number;
}

export interface WorldStats {
  entityCount: number;
  systemCount: number;
  updateTime: number;
  fps: number;
}

export interface SerializedWorld {
  entities: SerializedEntity[];
}

// ============ Main Class ============

/**
 * World class that manages the ECS lifecycle.
 * 
 * @example
 * ```typescript
 * const world = new World();
 * 
 * // Add systems
 * world.addSystem(new MovementSystem());
 * world.addSystem(new RenderSystem(scene));
 * 
 * // Create entity
 * const player = world.createEntity({ tags: ['player'] });
 * player.addComponent(new TransformComponent(100, 100));
 * player.addComponent(new VelocityComponent());
 * 
 * // Update loop
 * world.update(delta);
 * ```
 */
export class World {
  /** All entities in the world, indexed by ID */
  private entities: Map<EntityId, Entity> = new Map();
  
  /** Entities indexed by tag for fast lookup */
  private entitiesByTag: Map<string, Set<Entity>> = new Map();
  
  /** All systems in execution order */
  private systems: System[] = [];
  
  /** Systems indexed by type name */
  private systemsByType: Map<string, System> = new Map();
  
  /** Whether systems need to be re-sorted */
  private systemsDirty: boolean = false;
  
  /** Whether the world is currently updating */
  private updating: boolean = false;
  
  /** Entities pending addition */
  private pendingAdditions: Entity[] = [];
  
  /** Entities pending removal */
  private pendingRemovals: Set<EntityId> = new Set();
  
  /** Whether to automatically update systems */
  private autoUpdate: boolean;
  
  /** Maximum number of entities allowed */
  private maxEntities: number;
  
  /** Fixed time step for physics (in seconds) */
  private fixedTimeStep: number;
  
  /** Accumulated time for fixed updates */
  private accumulatedTime: number = 0;
  
  /** Performance tracking */
  private lastUpdateTimeValue: number = 0;
  private frameCount: number = 0;
  private totalFrameTime: number = 0;
  private currentFps: number = 60;
  
  /** Debug mode */
  public debug: boolean = false;
  
  constructor(options: WorldOptions = {}) {
    this.autoUpdate = options.autoUpdate ?? true;
    this.maxEntities = options.maxEntities ?? 10000;
    this.fixedTimeStep = options.fixedTimeStep ?? 1 / 60;
  }
  
  // ============ Entity Management ============
  
  /**
   * Add entity immediately without queuing
   */
  private addEntityImmediate(entity: Entity): void {
    if (this.maxEntities > 0 && this.entities.size >= this.maxEntities) {
      console.warn(`World: Maximum entity count (${this.maxEntities}) reached`);
      return;
    }

    this.entities.set(entity.id, entity);
    entity.world = this;

    // Index by tags
    for (const tag of entity.getTags()) {
      if (!this.entitiesByTag.has(tag)) {
        this.entitiesByTag.set(tag, new Set());
      }
      this.entitiesByTag.get(tag)!.add(entity);
    }

    // Mark all systems as dirty to re-evaluate filters
    for (const system of this.systems) {
      system.markDirty();
    }

    // Notify entity
    entity.onAddedToWorld();

    if (this.debug) {
      console.log(`World: Added entity ${entity.id}`);
    }

    EventBus.emit('world:entityAdded', entity);
  }
  
  /**
   * Remove entity immediately without queuing
   */
  private removeEntityImmediate(entity: Entity): void {
    // Remove from indices
    this.entities.delete(entity.id);
    
    for (const tag of entity.getTags()) {
      this.entitiesByTag.get(tag)?.delete(entity);
    }
    
    // Mark all systems as dirty
    for (const system of this.systems) {
      system.markDirty();
    }
    
    // Notify entity and systems
    entity.onRemovedFromWorld();
    entity.destroy();
    
    if (this.debug) {
      console.log(`World: Removed entity ${entity.id}`);
    }
    
    EventBus.emit('world:entityRemoved', entity);
  }
  
  /**
   * Create a new entity and add it to the world
   * @param options Entity creation options
   * @returns The created entity
   */
  createEntity(options?: { id?: EntityId; tags?: string[]; layer?: string }): Entity {
    const entity = new Entity(options);
    
    if (this.updating) {
      this.pendingAdditions.push(entity);
    } else {
      this.addEntityImmediate(entity);
    }
    
    return entity;
  }
  
  /**
   * Create an entity with pre-configured components
   * @param components Array of components to add
   * @param options Entity options
   * @returns The new entity
   */
  createEntityWithComponents(
    components: Component[],
    options?: { id?: EntityId; tags?: string[]; layer?: string }
  ): Entity {
    const entity = this.createEntity(options);
    
    for (const component of components) {
      entity.addComponent(component);
    }
    
    return entity;
  }
  
  /**
   * Add an existing entity to the world
   * @param entity The entity to add
   * @returns This world for chaining
   */
  addEntity(entity: Entity): this {
    if (this.entities.has(entity.id)) {
      console.warn(`Entity ${entity.id} already exists in world`);
      return this;
    }
    
    if (this.entities.size >= this.maxEntities) {
      console.warn(`World has reached maximum entity limit of ${this.maxEntities}`);
      return this;
    }
    
    if (this.updating) {
      this.pendingAdditions.push(entity);
    } else {
      this.addEntityImmediate(entity);
    }
    
    return this;
  }
  
  /**
   * Remove an entity from the world
   * @param entityOrId The entity or entity ID to remove
   * @returns True if the entity was found and removed
   */
  removeEntity(entityOrId: Entity | EntityId): boolean {
    const id = typeof entityOrId === 'string' ? entityOrId : entityOrId.id;
    const entity = this.entities.get(id);
    
    if (!entity) {
      return false;
    }
    
    if (this.updating) {
      this.pendingRemovals.add(id);
    } else {
      this.removeEntityImmediate(entity);
    }
    
    return true;
  }
  
  /**
   * Get an entity by ID
   * @param id The entity ID
   * @returns The entity, or undefined if not found
   */
  getEntity(id: EntityId): Entity | undefined {
    return this.entities.get(id);
  }
  
  /**
   * Get all entities in the world
   * @returns Iterator of all entities
   */
  getEntities(): IterableIterator<Entity> {
    return this.entities.values();
  }
  
  /**
   * Get entities as an array
   */
  getEntitiesArray(): Entity[] {
    return Array.from(this.entities.values());
  }
  
  /**
   * Get entities by tag
   * @param tag The tag to filter by
   * @returns Set of entities with the tag
   */
  getEntitiesByTag(tag: string): Set<Entity> {
    return this.entitiesByTag.get(tag) ?? new Set();
  }
  
  /**
   * Get first entity with tag
   * @param tag The tag to search for
   * @returns The first entity with the tag, or undefined
   */
  getEntityByTag(tag: string): Entity | undefined {
    return this.getEntitiesByTag(tag).values().next().value;
  }
  
  /**
   * Get entities that have all specified tags
   * @param tags The tags to filter by
   * @returns Array of matching entities
   */
  getEntitiesByTags(tags: string[]): Entity[] {
    return this.getEntitiesArray().filter(entity => entity.hasTags(tags));
  }
  
  /**
   * Check if an entity exists in the world
   * @param id The entity ID
   * @returns True if the entity exists
   */
  hasEntity(id: EntityId): boolean {
    return this.entities.has(id);
  }
  
  /**
   * Get the number of entities in the world
   */
  get entityCount(): number {
    return this.entities.size;
  }
  
  /**
   * Remove all entities from the world
   */
  clearEntities(): void {
    for (const entity of this.entities.values()) {
      entity.onRemovedFromWorld();
      entity.destroy();
    }
    
    this.entities.clear();
    this.entitiesByTag.clear();
    this.pendingAdditions = [];
    this.pendingRemovals.clear();
    
    // Mark all systems as dirty
    for (const system of this.systems) {
      system.markDirty();
    }
    
    EventBus.emit('world:cleared');
  }
  
  // ============ System Management ============
  
  /**
   * Add a system to the world
   * @param system The system to add
   * @returns This world for chaining
   */
  addSystem<T extends System>(system: T): this {
    if (this.systemsByType.has(system.typeName)) {
      console.warn(`System ${system.typeName} already exists in world`);
      return this;
    }
    
    system.world = this;
    this.systems.push(system);
    this.systemsByType.set(system.typeName, system);
    this.systemsDirty = true;
    
    // Notify system
    system.onAddedToWorld?.();
    
    // Mark system as dirty to refresh entities
    system.markDirty();
    
    if (this.debug) {
      console.log(`World: Added system ${system.typeName} (priority: ${system.priority})`);
    }
    
    EventBus.emit('world:systemAdded', system);
    
    return this;
  }
  
  /**
   * Remove a system from the world
   * @param systemOrType The system instance or type name
   * @returns True if the system was found and removed
   */
  removeSystem(systemOrType: System | string): boolean {
    const typeName = typeof systemOrType === 'string' ? systemOrType : systemOrType.typeName;
    const system = this.systemsByType.get(typeName);
    
    if (!system) {
      return false;
    }
    
    // Remove from arrays/maps
    const index = this.systems.indexOf(system);
    if (index >= 0) {
      this.systems.splice(index, 1);
    }
    this.systemsByType.delete(typeName);
    
    // Notify system
    system.onRemovedFromWorld?.();
    system.world = null;
    
    if (this.debug) {
      console.log(`World: Removed system ${typeName}`);
    }
    
    EventBus.emit('world:systemRemoved', system);
    
    return true;
  }
  
  /**
   * Get a system by type
   * @param type The system type name or constructor
   * @returns The system instance, or undefined if not found
   */
  getSystem<T extends System>(type: string | (new (...args: any[]) => T)): T | undefined {
    const typeName = typeof type === 'string' ? type : type.name;
    return this.systemsByType.get(typeName) as T | undefined;
  }
  
  /**
   * Check if a system exists
   * @param type The system type name or constructor
   * @returns True if the system exists
   */
  hasSystem(type: string | (new (...args: any[]) => System)): boolean {
    const typeName = typeof type === 'string' ? type : type.name;
    return this.systemsByType.has(typeName);
  }
  
  /**
   * Get all systems
   * @returns Array of systems in execution order
   */
  getSystems(): System[] {
    return [...this.systems];
  }
  
  /**
   * Get the number of systems in the world
   */
  get systemCount(): number {
    return this.systems.length;
  }
  
  /**
   * Sort systems by priority
   */
  private sortSystems(): void {
    this.systems.sort((a, b) => a.priority - b.priority);
    this.systemsDirty = false;
    
    if (this.debug) {
      console.log('World: Systems sorted by priority:', 
        this.systems.map(s => `${s.typeName}(${s.priority})`).join(', '));
    }
  }
  
  /**
   * Remove all systems from the world
   */
  clearSystems(): void {
    for (const system of this.systems) {
      system.onRemovedFromWorld?.();
      system.world = null;
    }
    
    this.systems = [];
    this.systemsByType.clear();
    
    EventBus.emit('world:systemsCleared');
  }
  
  // ============ Component Notifications ============
  
  /**
   * Called when a component is added to an entity
   * Updates system filters accordingly
   */
  onComponentAdded(entity: Entity, component: Component): void {
    for (const system of this.systems) {
      if (!system.hasEntity(entity) && system.matchesFilter(entity)) {
        system.markDirty();
      }
    }
  }
  
  /**
   * Called when a component is removed from an entity
   * Updates system filters accordingly
   */
  onComponentRemoved(entity: Entity, component: Component): void {
    for (const system of this.systems) {
      if (system.hasEntity(entity) && !system.matchesFilter(entity)) {
        system.markDirty();
      }
    }
  }
  
  /**
   * Called when an entity is destroyed
   */
  onEntityDestroyed(entity: Entity): void {
    // Entity already handled in removeEntityImmediate
  }
  
  // ============ Update Loop ============
  
  /**
   * Update all systems
   * @param delta Time since last update in seconds
   */
  update(delta: number): void {
    if (this.systemsDirty) {
      this.sortSystems();
    }
    
    this.updating = true;
    const startTime = performance.now();
    
    // Update all systems
    for (const system of this.systems) {
      if (system.enabled) {
        system.update(delta);
      }
    }
    
    this.updating = false;
    
    // Process pending additions
    for (const entity of this.pendingAdditions) {
      this.addEntityImmediate(entity);
    }
    this.pendingAdditions = [];
    
    // Process pending removals
    for (const id of this.pendingRemovals) {
      const entity = this.entities.get(id);
      if (entity) {
        this.removeEntityImmediate(entity);
      }
    }
    this.pendingRemovals.clear();
    
    // Track update time
    this.lastUpdateTimeValue = performance.now() - startTime;
    this.frameCount++;
    
    // Calculate FPS
    this.totalFrameTime += delta;
    if (this.totalFrameTime >= 1) {
      this.currentFps = this.frameCount;
      this.frameCount = 0;
      this.totalFrameTime = 0;
    }
  }
  
  // ============ Query Methods ============
  
  /**
   * Query entities by component types
   * @param allComponents Required component types
   * @param anyComponents Optional: at least one of these component types
   * @param noneComponents Optional: none of these component types
   * @returns Array of matching entities
   */
  query(
    allComponents: (string | (new (...args: any[]) => Component))[] = [],
    anyComponents: (string | (new (...args: any[]) => Component))[] = [],
    noneComponents: (string | (new (...args: any[]) => Component))[] = []
  ): Entity[] {
    return this.getEntitiesArray().filter(entity => {
      // Check 'all'
      if (allComponents.length > 0 && !entity.hasComponents(allComponents)) {
        return false;
      }
      
      // Check 'any'
      if (anyComponents.length > 0 && !anyComponents.some(type => entity.hasComponent(type))) {
        return false;
      }
      
      // Check 'none'
      if (noneComponents.length > 0 && noneComponents.some(type => entity.hasComponent(type))) {
        return false;
      }
      
      return true;
    });
  }
  
  /**
   * Get a single entity by component
   * @param componentType The component type
   * @returns The first entity with the component, or undefined
   */
  getEntityByComponent(componentType: string | (new (...args: any[]) => Component)): Entity | undefined {
    return this.getEntitiesArray().find(entity => entity.hasComponent(componentType));
  }
  
  // ============ Serialization ============
  
  /**
   * Serialize the world state
   */
  serialize(): SerializedWorld {
    return {
      entities: this.getEntitiesArray().map(entity => entity.serialize()),
    };
  }
  
  /**
   * Load world state from serialized data
   */
  deserialize(data: SerializedWorld): void {
    // Clear existing entities
    this.clearEntities();
    
    // Recreate entities
    for (const entityData of data.entities) {
      const entity = Entity.deserialize(entityData, new Map());
      this.addEntityImmediate(entity);
    }
  }
  
  // ============ Statistics ============
  
  /**
   * Get world statistics
   */
  getStats(): WorldStats {
    return {
      entityCount: this.entities.size,
      systemCount: this.systems.length,
      updateTime: this.lastUpdateTimeValue,
      fps: this.currentFps,
    };
  }
  
  // ============ Debug ============
  
  /**
   * Enable or disable debug logging
   */
  setDebug(enabled: boolean): void {
    this.debug = enabled;
  }
  
  /**
   * Log world state to console
   */
  debugLog(): void {
    console.group('World Debug Info');
    console.log('Entities:', this.entities.size);
    console.log('Systems:', this.systems.length);
    console.log('FPS:', this.currentFps);
    console.log('Update Time:', this.lastUpdateTimeValue.toFixed(2), 'ms');
    
    console.group('Systems:');
    for (const system of this.systems) {
      console.log(system.toString());
    }
    console.groupEnd();
    
    console.group('Entities:');
    for (const entity of this.entities.values()) {
      console.log(entity.toString());
    }
    console.groupEnd();
    
    console.groupEnd();
  }
  
  // ============ Cleanup ============
  
  /**
   * Destroy the world and all its contents
   */
  destroy(): void {
    this.clearEntities();
    this.clearSystems();
    
    EventBus.emit('world:destroyed');
  }
}
