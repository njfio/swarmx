/**
 * Entity - Base entity class for the Entity Component System
 * 
 * Entities are containers for components. They have no behavior of their own -
 * all behavior comes from the components attached to them.
 * 
 * @module ecs/Entity
 */

import { Component } from './Component';

// ============ Types ============

export type EntityId = string;

export interface EntityOptions {
  id?: EntityId;
  tags?: string[];
  layer?: string;
}

// ============ Main Class ============

/**
 * Base Entity class for the ECS architecture.
 * 
 * Entities are identified by a unique ID and contain a map of components.
 * They can also have tags for easy grouping/filtering.
 * 
 * @example
 * ```typescript
 * const player = new Entity({ id: 'player', tags: ['player', 'character'] });
 * player.addComponent(new TransformComponent());
 * player.addComponent(new HealthComponent(100));
 * ```
 */
export class Entity {
  /** Unique identifier for this entity */
  public readonly id: EntityId;
  
  /** Map of component type to component instance */
  private components: Map<string, Component> = new Map();
  
  /** Set of tags for grouping/filtering */
  private tags: Set<string> = new Set();
  
  /** Layer for rendering/physics ordering */
  public layer: string = 'default';
  
  /** Whether this entity is active (updateable) */
  private _active: boolean = true;
  
  /** Whether this entity is alive (not destroyed) */
  private _alive: boolean = true;
  
  /** Reference to the World this entity belongs to */
  public world: any = null;
  
  /** Phaser game object reference (if any) */
  public gameObject: Phaser.GameObjects.GameObject | null = null;
  
  constructor(options: EntityOptions = {}) {
    this.id = options.id ?? Entity.generateId();
    
    if (options.tags) {
      options.tags.forEach(tag => this.tags.add(tag));
    }
    
    if (options.layer) {
      this.layer = options.layer;
    }
  }
  
  // ============ ID Generation ============
  
  private static nextId: number = 0;
  
  /**
   * Generate a unique entity ID
   */
  private static generateId(): EntityId {
    return `entity_${++Entity.nextId}_${Date.now().toString(36)}`;
  }
  
  /**
   * Reset the ID counter (for testing)
   */
  static resetIdCounter(): void {
    Entity.nextId = 0;
  }
  
  // ============ Component Management ============
  
  /**
   * Add a component to this entity
   * @param component The component to add
   * @returns This entity for chaining
   */
  addComponent<T extends Component>(component: T): this {
    const typeName = component.constructor.name;
    
    if (this.components.has(typeName)) {
      console.warn(`Entity ${this.id} already has component ${typeName}. Replacing.`);
      this.removeComponent(typeName);
    }
    
    component.entity = this;
    this.components.set(typeName, component);
    
    // Call onAttach lifecycle hook
    component.onAttach?.();
    
    // Notify world if attached
    this.world?.onComponentAdded?.(this, component);
    
    return this;
  }
  
  /**
   * Remove a component from this entity
   * @param typeOrInstance Component type name or instance
   * @returns The removed component, or undefined if not found
   */
  removeComponent<T extends Component>(typeOrInstance: string | (new (...args: any[]) => T)): T | undefined {
    const typeName = typeof typeOrInstance === 'string' 
      ? typeOrInstance 
      : typeOrInstance.name;
    
    const component = this.components.get(typeName) as T | undefined;
    
    if (component) {
      // Call onDetach lifecycle hook
      component.onDetach?.();
      
      this.components.delete(typeName);
      component.entity = null as any;
      
      // Notify world if attached
      this.world?.onComponentRemoved?.(this, component);
    }
    
    return component;
  }
  
  /**
   * Get a component by type
   * @param type Component type name or constructor
   * @returns The component instance, or undefined if not found
   */
  getComponent<T extends Component>(type: string | (new (...args: any[]) => T)): T | undefined {
    const typeName = typeof type === 'string' ? type : type.name;
    return this.components.get(typeName) as T | undefined;
  }
  
  /**
   * Check if entity has a component
   * @param type Component type name, constructor, or instance
   * @returns True if entity has the component
   */
  hasComponent(type: string | (new (...args: any[]) => Component) | Component): boolean {
    let typeName: string;
    if (typeof type === 'string') {
      typeName = type;
    } else if (typeof type === 'function') {
      typeName = type.name;
    } else {
      // It's an instance
      typeName = type.constructor.name;
    }
    return this.components.has(typeName);
  }
  
  /**
   * Check if entity has all specified components
   * @param types Array of component type names or constructors
   * @returns True if entity has all components
   */
  hasComponents(types: (string | (new (...args: any[]) => Component))[]): boolean {
    return types.every(type => this.hasComponent(type));
  }
  
  /**
   * Get all components on this entity
   * @returns Iterator of component instances
   */
  getComponents(): IterableIterator<Component> {
    return this.components.values();
  }
  
  /**
   * Get all component type names on this entity
   * @returns Array of component type names
   */
  getComponentTypes(): string[] {
    return Array.from(this.components.keys());
  }
  
  /**
   * Get number of components on this entity
   */
  get componentCount(): number {
    return this.components.size;
  }
  
  // ============ Tag Management ============
  
  /**
   * Add a tag to this entity
   * @param tag Tag to add
   * @returns This entity for chaining
   */
  addTag(tag: string): this {
    this.tags.add(tag);
    return this;
  }
  
  /**
   * Remove a tag from this entity
   * @param tag Tag to remove
   * @returns True if tag was removed
   */
  removeTag(tag: string): boolean {
    return this.tags.delete(tag);
  }
  
  /**
   * Check if entity has a tag
   * @param tag Tag to check
   * @returns True if entity has the tag
   */
  hasTag(tag: string): boolean {
    return this.tags.has(tag);
  }
  
  /**
   * Check if entity has all specified tags
   * @param tags Array of tags to check
   * @returns True if entity has all tags
   */
  hasTags(tags: string[]): boolean {
    return tags.every(tag => this.tags.has(tag));
  }
  
  /**
   * Check if entity has any of the specified tags
   * @param tags Array of tags to check
   * @returns True if entity has at least one tag
   */
  hasAnyTag(tags: string[]): boolean {
    return tags.some(tag => this.tags.has(tag));
  }
  
  /**
   * Get all tags on this entity
   * @returns Array of tags
   */
  getTags(): string[] {
    return Array.from(this.tags);
  }
  
  // ============ State Management ============
  
  /**
   * Whether this entity is active (will be updated by systems)
   */
  get active(): boolean {
    return this._active;
  }
  
  set active(value: boolean) {
    this._active = value;
  }
  
  /**
   * Whether this entity is alive (not destroyed)
   */
  get alive(): boolean {
    return this._alive;
  }
  
  set alive(value: boolean) {
    this._alive = value;
  }
  
  /**
   * Activate this entity
   */
  activate(): void {
    this._active = true;
  }
  
  /**
   * Deactivate this entity (stops updates but keeps alive)
   */
  deactivate(): void {
    this._active = false;
  }
  
  // ============ Lifecycle ============
  
  /**
   * Called when entity is added to the world
   */
  onAddedToWorld(): void {
    // Notify all components
    for (const component of this.components.values()) {
      component.onEntityAddedToWorld?.();
    }
  }
  
  /**
   * Called when entity is removed from the world
   */
  onRemovedFromWorld(): void {
    // Notify all components
    for (const component of this.components.values()) {
      component.onEntityRemovedFromWorld?.();
    }
  }
  
  /**
   * Update all components on this entity
   * @param delta Time since last update in seconds
   */
  update(delta: number): void {
    if (!this._active || !this._alive) return;
    
    for (const component of this.components.values()) {
      if (component.active) {
        component.update(delta);
      }
    }
  }
  
  /**
   * Destroy this entity and all its components
   */
  destroy(): void {
    if (!this._alive) return;
    
    this._alive = false;
    this._active = false;
    
    // Destroy all components
    for (const component of this.components.values()) {
      component.onDestroy?.();
      component.entity = null as any;
    }
    
    this.components.clear();
    this.tags.clear();
    
    // Destroy associated game object
    this.gameObject?.destroy();
    this.gameObject = null;
    
    // Notify world
    this.world?.onEntityDestroyed?.(this);
  }
  
  // ============ Serialization ============
  
  /**
   * Serialize this entity to a plain object
   */
  serialize(): SerializedEntity {
    return {
      id: this.id,
      tags: this.getTags(),
      layer: this.layer,
      active: this._active,
      components: Array.from(this.components.entries()).map(([type, component]) => ({
        type,
        data: component.serialize?.() ?? {},
      })),
    };
  }
  
  /**
   * Create an entity from serialized data
   */
  static deserialize(data: SerializedEntity, componentRegistry: Map<string, (data: any) => Component>): Entity {
    const entity = new Entity({
      id: data.id,
      tags: data.tags,
      layer: data.layer,
    });
    
    entity._active = data.active;
    
    // Components would need to be recreated using a registry
    // This is a simplified version - full implementation would need
    // a component factory registry
    
    return entity;
  }
  
  // ============ Utilities ============
  
  /**
   * Clone this entity (deep copy)
   * Note: Components must implement clone() for this to work properly
   */
  clone(): Entity {
    const cloned = new Entity({
      tags: this.getTags(),
      layer: this.layer,
    });
    
    // Clone components
    for (const [type, component] of this.components) {
      const clonedComponent = component.clone?.();
      if (clonedComponent) {
        cloned.addComponent(clonedComponent);
      }
    }
    
    return cloned;
  }
  
  /**
   * String representation for debugging
   */
  toString(): string {
    return `Entity(${this.id})[tags=${this.getTags().join(',')}, components=${this.getComponentTypes().join(',')}]`;
  }
}

// ============ Supporting Types ============

export interface SerializedEntity {
  id: EntityId;
  tags: string[];
  layer: string;
  active: boolean;
  components: Array<{
    type: string;
    data: any;
  }>;
}
