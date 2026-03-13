/**
 * Component - Base component class for the Entity Component System
 * 
 * Components are the data and behavior containers for entities.
 * They should be focused on a single responsibility.
 * 
 * @module ecs/Component
 */

import { Entity } from './Entity';

// ============ Types ============

export interface ComponentOptions {
  active?: boolean;
}

// ============ Main Class ============

/**
 * Base Component class for the ECS architecture.
 * 
 * Components hold data and logic for a specific aspect of an entity.
 * They should be small, focused, and reusable across different entity types.
 * 
 * @example
 * ```typescript
 * class HealthComponent extends Component {
 *   public health: number;
 *   public maxHealth: number;
 *   
 *   constructor(maxHealth: number) {
 *     super();
 *     this.maxHealth = maxHealth;
 *     this.health = maxHealth;
 *   }
 *   
 *   takeDamage(amount: number): void {
 *     this.health = Math.max(0, this.health - amount);
 *     if (this.health <= 0) {
 *       this.emit('death');
 *     }
 *   }
 * }
 * ```
 */
export abstract class Component {
  /** Reference to the owning entity */
  public entity!: Entity;
  
  /** Whether this component is active and should be updated */
  private _active: boolean = true;
  
  /** Whether this component has been initialized */
  private _initialized: boolean = false;
  
  /** Event listeners for this component */
  private listeners: Map<string, Set<Function>> = new Map();
  
  constructor(options: ComponentOptions = {}) {
    this._active = options.active ?? true;
  }
  
  // ============ Properties ============
  
  /**
   * Whether this component is active
   */
  get active(): boolean {
    return this._active;
  }
  
  set active(value: boolean) {
    if (this._active !== value) {
      this._active = value;
      
      if (value) {
        this.onActivate?.();
      } else {
        this.onDeactivate?.();
      }
    }
  }
  
  /**
   * Whether this component has been initialized
   */
  get initialized(): boolean {
    return this._initialized;
  }
  
  // ============ Lifecycle Hooks ============
  
  /**
   * Called when the component is attached to an entity
   */
  onAttach?(): void;
  
  /**
   * Called when the component is detached from an entity
   */
  onDetach?(): void;
  
  /**
   * Called when the owning entity is added to the world
   */
  onEntityAddedToWorld?(): void;
  
  /**
   * Called when the owning entity is removed from the world
   */
  onEntityRemovedFromWorld?(): void;
  
  /**
   * Called when the component becomes active
   */
  onActivate?(): void;
  
  /**
   * Called when the component becomes inactive
   */
  onDeactivate?(): void;
  
  /**
   * Called when the component is destroyed
   */
  onDestroy?(): void;
  
  /**
   * Called each frame when active
   * @param delta Time since last update in seconds
   */
  update?(delta: number): void;
  
  // ============ Event System ============
  
  /**
   * Add an event listener
   * @param event Event name
   * @param callback Callback function
   */
  on(event: string, callback: Function): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }
  
  /**
   * Remove an event listener
   * @param event Event name
   * @param callback Callback function to remove
   */
  off(event: string, callback: Function): void {
    this.listeners.get(event)?.delete(callback);
  }
  
  /**
   * Emit an event
   * @param event Event name
   * @param data Event data
   */
  protected emit(event: string, data?: any): void {
    this.listeners.get(event)?.forEach(callback => {
      try {
        callback(data);
      } catch (error) {
        console.error(`Error in component event handler for ${event}:`, error);
      }
    });
  }
  
  /**
   * Remove all event listeners
   */
  protected clearListeners(): void {
    this.listeners.clear();
  }
  
  // ============ Serialization ============
  
  /**
   * Serialize this component's data
   * Override in subclasses to provide serialization
   */
  serialize?(): Record<string, any>;
  
  /**
   * Deserialize data into this component
   * Override in subclasses to provide deserialization
   */
  deserialize?(data: Record<string, any>): void;
  
  /**
   * Clone this component
   * Override in subclasses to provide deep cloning
   */
  clone?(): Component;
  
  // ============ Utilities ============
  
  /**
   * Get the component's type name
   */
  get typeName(): string {
    return this.constructor.name;
  }
  
  /**
   * String representation for debugging
   */
  toString(): string {
    return `${this.typeName}(${this._active ? 'active' : 'inactive'})`;
  }
}

// ============ Concrete Component Types ============

/**
 * Transform component for position, rotation, and scale
 */
export class TransformComponent extends Component {
  public x: number = 0;
  public y: number = 0;
  public rotation: number = 0;
  public scaleX: number = 1;
  public scaleY: number = 1;
  
  constructor(x: number = 0, y: number = 0) {
    super();
    this.x = x;
    this.y = y;
  }
  
  setPosition(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }
  
  translate(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
  }
  
  setRotation(radians: number): void {
    this.rotation = radians;
  }
  
  rotate(deltaRadians: number): void {
    this.rotation += deltaRadians;
  }
  
  setScale(x: number, y: number = x): void {
    this.scaleX = x;
    this.scaleY = y;
  }
  
  serialize(): Record<string, any> {
    return {
      x: this.x,
      y: this.y,
      rotation: this.rotation,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
    };
  }
  
  clone(): TransformComponent {
    const clone = new TransformComponent(this.x, this.y);
    clone.rotation = this.rotation;
    clone.scaleX = this.scaleX;
    clone.scaleY = this.scaleY;
    return clone;
  }
}

/**
 * Health component for damage and healing
 */
export class HealthComponent extends Component {
  public health: number;
  public maxHealth: number;
  public regeneration: number = 0;
  public regenDelay: number = 5; // seconds
  private timeSinceDamage: number = 0;
  
  constructor(maxHealth: number = 100) {
    super();
    this.maxHealth = maxHealth;
    this.health = maxHealth;
  }
  
  get isAlive(): boolean {
    return this.health > 0;
  }
  
  get healthPercent(): number {
    return this.maxHealth > 0 ? this.health / this.maxHealth : 0;
  }
  
  takeDamage(amount: number): number {
    const actualDamage = Math.min(this.health, Math.max(0, amount));
    this.health -= actualDamage;
    this.timeSinceDamage = 0;
    
    this.emit('damage', { amount: actualDamage, health: this.health });
    
    if (this.health <= 0) {
      this.emit('death');
    }
    
    return actualDamage;
  }
  
  heal(amount: number): number {
    const actualHeal = Math.min(this.maxHealth - this.health, Math.max(0, amount));
    this.health += actualHeal;
    
    this.emit('heal', { amount: actualHeal, health: this.health });
    
    return actualHeal;
  }
  
  setMaxHealth(maxHealth: number, healToMax: boolean = false): void {
    this.maxHealth = maxHealth;
    if (healToMax) {
      this.health = maxHealth;
    } else {
      this.health = Math.min(this.health, maxHealth);
    }
  }
  
  update(delta: number): void {
    this.timeSinceDamage += delta;
    
    if (this.regeneration > 0 && this.timeSinceDamage >= this.regenDelay && this.health < this.maxHealth) {
      this.heal(this.regeneration * delta);
    }
  }
  
  serialize(): Record<string, any> {
    return {
      health: this.health,
      maxHealth: this.maxHealth,
      regeneration: this.regeneration,
      regenDelay: this.regenDelay,
    };
  }
  
  clone(): HealthComponent {
    const clone = new HealthComponent(this.maxHealth);
    clone.health = this.health;
    clone.regeneration = this.regeneration;
    clone.regenDelay = this.regenDelay;
    return clone;
  }
}

/**
 * Velocity component for movement
 */
export class VelocityComponent extends Component {
  public vx: number = 0;
  public vy: number = 0;
  public maxSpeed: number = 300;
  public friction: number = 0;
  
  constructor(maxSpeed: number = 300) {
    super();
    this.maxSpeed = maxSpeed;
  }
  
  get speed(): number {
    return Math.sqrt(this.vx * this.vx + this.vy * this.vy);
  }
  
  get direction(): number {
    return Math.atan2(this.vy, this.vx);
  }
  
  setVelocity(vx: number, vy: number): void {
    this.vx = vx;
    this.vy = vy;
    this.clampSpeed();
  }
  
  addVelocity(dvx: number, dvy: number): void {
    this.vx += dvx;
    this.vy += dvy;
    this.clampSpeed();
  }
  
  applyForce(fx: number, fy: number, mass: number = 1): void {
    this.vx += fx / mass;
    this.vy += fy / mass;
    this.clampSpeed();
  }
  
  stop(): void {
    this.vx = 0;
    this.vy = 0;
  }
  
  private clampSpeed(): void {
    if (this.maxSpeed > 0) {
      const currentSpeed = this.speed;
      if (currentSpeed > this.maxSpeed) {
        const scale = this.maxSpeed / currentSpeed;
        this.vx *= scale;
        this.vy *= scale;
      }
    }
  }
  
  update(delta: number): void {
    if (this.friction > 0) {
      const frictionFactor = Math.max(0, 1 - this.friction * delta);
      this.vx *= frictionFactor;
      this.vy *= frictionFactor;
    }
  }
  
  serialize(): Record<string, any> {
    return {
      vx: this.vx,
      vy: this.vy,
      maxSpeed: this.maxSpeed,
      friction: this.friction,
    };
  }
  
  clone(): VelocityComponent {
    const clone = new VelocityComponent(this.maxSpeed);
    clone.vx = this.vx;
    clone.vy = this.vy;
    clone.friction = this.friction;
    return clone;
  }
}

/**
 * Sprite component for rendering
 */
export class SpriteComponent extends Component {
  public texture: string;
  public frame: string | number = 0;
  public tint: number = 0xffffff;
  public alpha: number = 1;
  public visible: boolean = true;
  public originX: number = 0.5;
  public originY: number = 0.5;
  public depth: number = 0;
  
  constructor(texture: string) {
    super();
    this.texture = texture;
  }
  
  setTint(color: number): void {
    this.tint = color;
    this.emit('tintChanged', color);
  }
  
  setAlpha(alpha: number): void {
    this.alpha = Math.max(0, Math.min(1, alpha));
    this.emit('alphaChanged', this.alpha);
  }
  
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.emit('visibilityChanged', visible);
  }
  
  setOrigin(x: number, y: number = x): void {
    this.originX = x;
    this.originY = y;
    this.emit('originChanged', { x, y });
  }
  
  setDepth(depth: number): void {
    this.depth = depth;
    this.emit('depthChanged', depth);
  }
  
  playAnimation(key: string, ignoreIfPlaying: boolean = true): void {
    this.emit('playAnimation', { key, ignoreIfPlaying });
  }
  
  stopAnimation(): void {
    this.emit('stopAnimation');
  }
  
  serialize(): Record<string, any> {
    return {
      texture: this.texture,
      frame: this.frame,
      tint: this.tint,
      alpha: this.alpha,
      visible: this.visible,
      originX: this.originX,
      originY: this.originY,
      depth: this.depth,
    };
  }
  
  clone(): SpriteComponent {
    const clone = new SpriteComponent(this.texture);
    clone.frame = this.frame;
    clone.tint = this.tint;
    clone.alpha = this.alpha;
    clone.visible = this.visible;
    clone.originX = this.originX;
    clone.originY = this.originY;
    clone.depth = this.depth;
    return clone;
  }
}

/**
 * Collider component for collision detection
 */
export class ColliderComponent extends Component {
  public width: number;
  public height: number;
  public offsetX: number = 0;
  public offsetY: number = 0;
  public isStatic: boolean = false;
  public isTrigger: boolean = false;
  public collisionLayer: number = 0;
  public collisionMask: number = 0xFFFF; // Collide with everything by default
  
  // Physics properties
  public bounce: number = 0;
  public friction: number = 0;
  public gravity: number = 1;
  public allowGravity: boolean = true;
  
  // State
  public touching: CollisionState = { up: false, down: false, left: false, right: false };
  public blocked: CollisionState = { up: false, down: false, left: false, right: false };
  
  constructor(width: number, height: number) {
    super();
    this.width = width;
    this.height = height;
  }
  
  getBounds(transform: TransformComponent): Bounds {
    return {
      left: transform.x - (this.width / 2) + this.offsetX,
      right: transform.x + (this.width / 2) + this.offsetX,
      top: transform.y - (this.height / 2) + this.offsetY,
      bottom: transform.y + (this.height / 2) + this.offsetY,
    };
  }
  
  canCollideWith(other: ColliderComponent): boolean {
    return (this.collisionMask & other.collisionLayer) !== 0;
  }
  
  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.emit('sizeChanged', { width, height });
  }
  
  setOffset(x: number, y: number): void {
    this.offsetX = x;
    this.offsetY = y;
    this.emit('offsetChanged', { x, y });
  }
  
  resetCollisionState(): void {
    this.touching = { up: false, down: false, left: false, right: false };
    this.blocked = { up: false, down: false, left: false, right: false };
  }
  
  serialize(): Record<string, any> {
    return {
      width: this.width,
      height: this.height,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      isStatic: this.isStatic,
      isTrigger: this.isTrigger,
      collisionLayer: this.collisionLayer,
      collisionMask: this.collisionMask,
      bounce: this.bounce,
      friction: this.friction,
      gravity: this.gravity,
      allowGravity: this.allowGravity,
    };
  }
  
  clone(): ColliderComponent {
    const clone = new ColliderComponent(this.width, this.height);
    clone.offsetX = this.offsetX;
    clone.offsetY = this.offsetY;
    clone.isStatic = this.isStatic;
    clone.isTrigger = this.isTrigger;
    clone.collisionLayer = this.collisionLayer;
    clone.collisionMask = this.collisionMask;
    clone.bounce = this.bounce;
    clone.friction = this.friction;
    clone.gravity = this.gravity;
    clone.allowGravity = this.allowGravity;
    return clone;
  }
}

// ============ Supporting Types ============

export interface CollisionState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
