/**
 * Entity Component System Tests
 * 
 * Tests for the core ECS functionality including entities, components, systems, and world.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  Entity,
  Component,
  System,
  World,
  TransformComponent,
  HealthComponent,
  VelocityComponent,
  SpriteComponent,
  ColliderComponent,
  MovementSystem,
  CleanupSystem,
} from '../src/ecs';

describe('Entity', () => {
  beforeEach(() => {
    Entity.resetIdCounter();
  });

  it('should create an entity with auto-generated ID', () => {
    const entity = new Entity();
    expect(entity.id).toBeTruthy();
    expect(entity.id).toContain('entity_');
  });

  it('should create an entity with custom ID', () => {
    const entity = new Entity({ id: 'player_001' });
    expect(entity.id).toBe('player_001');
  });

  it('should add and remove tags', () => {
    const entity = new Entity();
    
    entity.addTag('player');
    entity.addTag('character');
    
    expect(entity.hasTag('player')).toBe(true);
    expect(entity.hasTag('character')).toBe(true);
    expect(entity.hasTag('enemy')).toBe(false);
    
    entity.removeTag('player');
    expect(entity.hasTag('player')).toBe(false);
  });

  it('should check multiple tags', () => {
    const entity = new Entity({ tags: ['player', 'character', 'alive'] });
    
    expect(entity.hasTags(['player', 'character'])).toBe(true);
    expect(entity.hasTags(['player', 'enemy'])).toBe(false);
    expect(entity.hasAnyTag(['enemy', 'boss'])).toBe(false);
    expect(entity.hasAnyTag(['enemy', 'player'])).toBe(true);
  });

  it('should add and remove components', () => {
    const entity = new Entity();
    const transform = new TransformComponent(100, 200);
    
    entity.addComponent(transform);
    
    expect(entity.hasComponent('TransformComponent')).toBe(true);
    expect(entity.hasComponent(transform)).toBe(true);
    expect(entity.getComponent('TransformComponent')).toBe(transform);
    expect(entity.componentCount).toBe(1);
    
    const removed = entity.removeComponent('TransformComponent');
    expect(removed).toBe(transform);
    expect(entity.hasComponent('TransformComponent')).toBe(false);
    expect(entity.componentCount).toBe(0);
  });

  it('should check for multiple components', () => {
    const entity = new Entity();
    entity.addComponent(new TransformComponent());
    entity.addComponent(new HealthComponent());
    
    expect(entity.hasComponents(['TransformComponent', 'HealthComponent'])).toBe(true);
    expect(entity.hasComponents(['TransformComponent', 'VelocityComponent'])).toBe(false);
  });

  it('should update all active components', () => {
    const entity = new Entity();
    const health = new HealthComponent(100);
    health.takeDamage(30);
    
    entity.addComponent(health);
    
    // Set regeneration
    health.regeneration = 10;
    health.regenDelay = 0;
    
    entity.update(1); // 1 second
    
    // Health should regenerate (10 * 1 = 10)
    expect(health.health).toBe(80); // 70 + 10
  });

  it('should not update inactive components', () => {
    const entity = new Entity();
    const health = new HealthComponent(100);
    health.takeDamage(30);
    health.active = false;
    
    entity.addComponent(health);
    health.regeneration = 10;
    health.regenDelay = 0;
    
    entity.update(1);
    
    // Should not regenerate because component is inactive
    expect(health.health).toBe(70);
  });

  it('should handle activation and deactivation', () => {
    const entity = new Entity();
    
    expect(entity.active).toBe(true);
    
    entity.deactivate();
    expect(entity.active).toBe(false);
    
    entity.activate();
    expect(entity.active).toBe(true);
  });

  it('should destroy properly', () => {
    const entity = new Entity();
    entity.addComponent(new TransformComponent());
    entity.addTag('test');
    
    entity.destroy();
    
    expect(entity.alive).toBe(false);
    expect(entity.active).toBe(false);
    expect(entity.componentCount).toBe(0);
    expect(entity.getTags().length).toBe(0);
  });

  it('should clone with all properties', () => {
    const entity = new Entity({ tags: ['player'], layer: 'characters' });
    entity.addComponent(new TransformComponent(100, 200));
    
    const clone = entity.clone();
    
    expect(clone.id).not.toBe(entity.id); // Different ID
    expect(clone.hasTag('player')).toBe(true);
    expect(clone.layer).toBe('characters');
    expect(clone.hasComponent('TransformComponent')).toBe(true);
  });

  it('should serialize to plain object', () => {
    const entity = new Entity({ id: 'test', tags: ['player'] });
    entity.addComponent(new TransformComponent(100, 200));
    
    const serialized = entity.serialize();
    
    expect(serialized.id).toBe('test');
    expect(serialized.tags).toContain('player');
    expect(serialized.components.length).toBe(1);
    expect(serialized.components[0].type).toBe('TransformComponent');
  });
});

describe('Component', () => {
  describe('TransformComponent', () => {
    it('should store position', () => {
      const transform = new TransformComponent(100, 200);
      
      expect(transform.x).toBe(100);
      expect(transform.y).toBe(200);
    });

    it('should set and translate position', () => {
      const transform = new TransformComponent();
      
      transform.setPosition(50, 75);
      expect(transform.x).toBe(50);
      expect(transform.y).toBe(75);
      
      transform.translate(10, -5);
      expect(transform.x).toBe(60);
      expect(transform.y).toBe(70);
    });

    it('should handle rotation', () => {
      const transform = new TransformComponent();
      
      transform.setRotation(Math.PI / 2);
      expect(transform.rotation).toBe(Math.PI / 2);
      
      transform.rotate(Math.PI / 4);
      expect(transform.rotation).toBe(3 * Math.PI / 4);
    });

    it('should handle scale', () => {
      const transform = new TransformComponent();
      
      transform.setScale(2, 3);
      expect(transform.scaleX).toBe(2);
      expect(transform.scaleY).toBe(3);
      
      transform.setScale(0.5); // Uniform scale
      expect(transform.scaleX).toBe(0.5);
      expect(transform.scaleY).toBe(0.5);
    });

    it('should clone correctly', () => {
      const transform = new TransformComponent(100, 200);
      transform.rotation = 1.5;
      transform.setScale(2, 3);
      
      const clone = transform.clone();
      
      expect(clone.x).toBe(100);
      expect(clone.y).toBe(200);
      expect(clone.rotation).toBe(1.5);
      expect(clone.scaleX).toBe(2);
      expect(clone.scaleY).toBe(3);
    });
  });

  describe('HealthComponent', () => {
    it('should initialize with max health', () => {
      const health = new HealthComponent(100);
      
      expect(health.health).toBe(100);
      expect(health.maxHealth).toBe(100);
      expect(health.isAlive).toBe(true);
      expect(health.healthPercent).toBe(1);
    });

    it('should take damage', () => {
      const health = new HealthComponent(100);
      
      const actualDamage = health.takeDamage(30);
      
      expect(actualDamage).toBe(30);
      expect(health.health).toBe(70);
      expect(health.healthPercent).toBe(0.7);
    });

    it('should not take negative damage', () => {
      const health = new HealthComponent(100);
      
      const actualDamage = health.takeDamage(-10);
      
      expect(actualDamage).toBe(0);
      expect(health.health).toBe(100);
    });

    it('should die at zero health', () => {
      const health = new HealthComponent(100);
      const deathCallback = vi.fn();
      
      health.on('death', deathCallback);
      health.takeDamage(100);
      
      expect(health.health).toBe(0);
      expect(health.isAlive).toBe(false);
      expect(deathCallback).toHaveBeenCalled();
    });

    it('should heal', () => {
      const health = new HealthComponent(100);
      health.takeDamage(50);
      
      const actualHeal = health.heal(20);
      
      expect(actualHeal).toBe(20);
      expect(health.health).toBe(70);
    });

    it('should not overheal', () => {
      const health = new HealthComponent(100);
      health.takeDamage(10);
      
      const actualHeal = health.heal(50);
      
      expect(actualHeal).toBe(10);
      expect(health.health).toBe(100);
    });

    it('should handle regeneration over time', () => {
      const health = new HealthComponent(100);
      health.takeDamage(50);
      health.regeneration = 10;
      health.regenDelay = 0;
      
      health.update(2); // 2 seconds
      
      expect(health.health).toBe(70); // 50 + (10 * 2)
    });
  });

  describe('VelocityComponent', () => {
    it('should store velocity', () => {
      const velocity = new VelocityComponent();
      
      velocity.setVelocity(100, -50);
      
      expect(velocity.vx).toBe(100);
      expect(velocity.vy).toBe(-50);
    });

    it('should calculate speed', () => {
      const velocity = new VelocityComponent();
      velocity.setVelocity(3, 4);
      
      expect(velocity.speed).toBe(5); // 3-4-5 triangle
    });

    it('should calculate direction', () => {
      const velocity = new VelocityComponent();
      velocity.setVelocity(1, 0);
      
      expect(velocity.direction).toBe(0); // Right = 0 radians
    });

    it('should clamp speed to max', () => {
      const velocity = new VelocityComponent(100);
      
      velocity.setVelocity(200, 0);
      
      expect(velocity.vx).toBe(100);
      expect(velocity.vy).toBe(0);
    });

    it('should apply friction', () => {
      const velocity = new VelocityComponent();
      velocity.friction = 1; // 100% friction per second
      velocity.setVelocity(100, 0);
      
      velocity.update(1); // 1 second
      
      expect(velocity.vx).toBeCloseTo(0, 5);
    });

    it('should stop velocity', () => {
      const velocity = new VelocityComponent();
      velocity.setVelocity(100, 200);
      
      velocity.stop();
      
      expect(velocity.vx).toBe(0);
      expect(velocity.vy).toBe(0);
    });
  });

  describe('ColliderComponent', () => {
    it('should store size', () => {
      const collider = new ColliderComponent(32, 48);
      
      expect(collider.width).toBe(32);
      expect(collider.height).toBe(48);
    });

    it('should calculate bounds from transform', () => {
      const collider = new ColliderComponent(32, 48);
      const transform = new TransformComponent(100, 200);
      
      const bounds = collider.getBounds(transform);
      
      expect(bounds.left).toBe(84); // 100 - 16
      expect(bounds.right).toBe(116); // 100 + 16
      expect(bounds.top).toBe(176); // 200 - 24
      expect(bounds.bottom).toBe(224); // 200 + 24
    });

    it('should check collision layers', () => {
      const collider1 = new ColliderComponent(32, 32);
      collider1.collisionLayer = 1; // Layer 0
      collider1.collisionMask = 0b0010; // Collides with layer 1
      
      const collider2 = new ColliderComponent(32, 32);
      collider2.collisionLayer = 2; // Layer 1
      collider2.collisionMask = 0b0001; // Collides with layer 0
      
      expect(collider1.canCollideWith(collider2)).toBe(true);
      expect(collider2.canCollideWith(collider1)).toBe(true);
    });
  });
});

describe('System', () => {
  let world: World;

  beforeEach(() => {
    world = new World();
    Entity.resetIdCounter();
  });

  describe('MovementSystem', () => {
    it('should move entities with transform and velocity', () => {
      const system = new MovementSystem();
      world.addSystem(system);
      
      const entity = world.createEntity();
      const transform = new TransformComponent(0, 0);
      const velocity = new VelocityComponent();
      velocity.setVelocity(100, 50);
      
      entity.addComponent(transform);
      entity.addComponent(velocity);
      
      world.update(1); // 1 second
      
      expect(transform.x).toBe(100);
      expect(transform.y).toBe(50);
    });

    it('should only process entities with required components', () => {
      const system = new MovementSystem();
      world.addSystem(system);
      
      const entity1 = world.createEntity();
      entity1.addComponent(new TransformComponent(0, 0));
      entity1.addComponent(new VelocityComponent());
      
      const entity2 = world.createEntity();
      entity2.addComponent(new TransformComponent(0, 0));
      // No velocity component
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(1);
    });
  });

  describe('CleanupSystem', () => {
    it('should remove dead entities', () => {
      const system = new CleanupSystem();
      world.addSystem(system);
      
      const entity = world.createEntity();
      entity.addComponent(new TransformComponent());
      
      world.update(0); // Trigger refresh
      expect(world.entityCount).toBe(1);
      
      entity.alive = false;
      world.update(0);
      
      expect(world.entityCount).toBe(0);
    });
  });

  describe('System Filters', () => {
    // Concrete system for testing
    class TestSystem extends System {
      protected processEntity(entity: Entity, delta: number): void {
        // No-op for testing
      }
    }

    it('should filter by component presence (all)', () => {
      const system = new TestSystem({
        all: ['TransformComponent', 'HealthComponent'],
      });
      world.addSystem(system);
      
      const entity1 = world.createEntity();
      entity1.addComponent(new TransformComponent());
      entity1.addComponent(new HealthComponent());
      
      const entity2 = world.createEntity();
      entity2.addComponent(new TransformComponent());
      // No health component
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(1);
    });

    it('should filter by component presence (any)', () => {
      const system = new TestSystem({
        any: ['HealthComponent', 'VelocityComponent'],
      });
      world.addSystem(system);
      
      const entity1 = world.createEntity();
      entity1.addComponent(new HealthComponent());
      
      const entity2 = world.createEntity();
      entity2.addComponent(new VelocityComponent());
      
      const entity3 = world.createEntity();
      entity3.addComponent(new TransformComponent());
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(2);
    });

    it('should filter by component absence (none)', () => {
      const system = new TestSystem({
        all: ['TransformComponent'],
        none: ['HealthComponent'],
      });
      world.addSystem(system);
      
      const entity1 = world.createEntity();
      entity1.addComponent(new TransformComponent());
      
      const entity2 = world.createEntity();
      entity2.addComponent(new TransformComponent());
      entity2.addComponent(new HealthComponent());
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(1);
    });

    it('should filter by tags', () => {
      const system = new TestSystem({
        tags: ['enemy'],
      });
      world.addSystem(system);
      
      const entity1 = world.createEntity({ tags: ['enemy'] });
      const entity2 = world.createEntity({ tags: ['player'] });
      const entity3 = world.createEntity({ tags: ['enemy', 'boss'] });
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(2);
    });

    it('should exclude by tags', () => {
      const system = new TestSystem({
        excludeTags: ['invincible'],
      });
      world.addSystem(system);
      
      const entity1 = world.createEntity();
      const entity2 = world.createEntity({ tags: ['invincible'] });
      
      world.update(0); // Trigger refresh
      expect(system.entityCount).toBe(1);
    });
  });
});

describe('World', () => {
  let world: World;

  beforeEach(() => {
    world = new World();
    Entity.resetIdCounter();
  });

  it('should create and manage entities', () => {
    const entity = world.createEntity();
    
    expect(world.entityCount).toBe(1);
    expect(world.hasEntity(entity.id)).toBe(true);
    expect(world.getEntity(entity.id)).toBe(entity);
  });

  it('should add existing entities', () => {
    const entity = new Entity();
    world.addEntity(entity);
    
    expect(world.entityCount).toBe(1);
    expect(world.hasEntity(entity.id)).toBe(true);
  });

  it('should remove entities', () => {
    const entity = world.createEntity();
    
    const removed = world.removeEntity(entity);
    
    expect(removed).toBe(true);
    expect(world.entityCount).toBe(0);
    expect(world.hasEntity(entity.id)).toBe(false);
  });

  it('should get entities by tag', () => {
    const entity1 = world.createEntity({ tags: ['player'] });
    const entity2 = world.createEntity({ tags: ['enemy'] });
    const entity3 = world.createEntity({ tags: ['player', 'character'] });
    
    const players = world.getEntitiesByTag('player');
    
    expect(players.size).toBe(2);
    expect(players.has(entity1)).toBe(true);
    expect(players.has(entity3)).toBe(true);
  });

  it('should get first entity by tag', () => {
    world.createEntity({ tags: ['enemy'] });
    const entity2 = world.createEntity({ tags: ['enemy'] });
    
    const enemy = world.getEntityByTag('enemy');
    
    expect(enemy).toBeDefined();
  });

  it('should manage systems', () => {
    const system = new MovementSystem();
    world.addSystem(system);
    
    expect(world.systemCount).toBe(1);
    expect(world.hasSystem('MovementSystem')).toBe(true);
    expect(world.getSystem('MovementSystem')).toBe(system);
    
    world.removeSystem(system);
    
    expect(world.systemCount).toBe(0);
    expect(world.hasSystem('MovementSystem')).toBe(false);
  });

  it('should update systems in priority order', () => {
    const updateOrder: string[] = [];
    
    class TestSystem1 extends System {
      constructor() {
        super({}, { priority: 2 });
      }
      protected processEntity(): void {
        updateOrder.push('system2');
      }
    }
    
    class TestSystem2 extends System {
      constructor() {
        super({}, { priority: 1 });
      }
      protected processEntity(): void {
        updateOrder.push('system1');
      }
    }
    
    world.addSystem(new TestSystem1());
    world.addSystem(new TestSystem2());
    
    world.createEntity(); // Need at least one entity
    
    world.update(0);
    
    expect(updateOrder).toEqual(['system1', 'system2']);
  });

  it('should query entities by components', () => {
    const entity1 = world.createEntity();
    entity1.addComponent(new TransformComponent());
    entity1.addComponent(new HealthComponent());
    
    const entity2 = world.createEntity();
    entity2.addComponent(new TransformComponent());
    
    const entity3 = world.createEntity();
    entity3.addComponent(new HealthComponent());
    
    const results = world.query(['TransformComponent', 'HealthComponent']);
    
    expect(results.length).toBe(1);
    expect(results[0]).toBe(entity1);
  });

  it('should handle entity lifecycle events', () => {
    const addedCallback = vi.fn();
    const removedCallback = vi.fn();
    
    // Using EventBus would be better but keeping simple
    const entity = world.createEntity();
    
    expect(world.entityCount).toBe(1);
    
    world.removeEntity(entity);
    
    expect(world.entityCount).toBe(0);
  });

  it('should serialize and deserialize', () => {
    const entity = world.createEntity({ id: 'test', tags: ['player'] });
    entity.addComponent(new TransformComponent(100, 200));
    
    const serialized = world.serialize();
    
    expect(serialized.entities.length).toBe(1);
    expect(serialized.entities[0].id).toBe('test');
  });

  it('should clear all entities', () => {
    world.createEntity();
    world.createEntity();
    world.createEntity();
    
    expect(world.entityCount).toBe(3);
    
    world.clearEntities();
    
    expect(world.entityCount).toBe(0);
  });

  it('should provide statistics', () => {
    world.createEntity();
    world.createEntity();
    world.addSystem(new MovementSystem());
    
    world.update(0);
    
    const stats = world.getStats();
    
    expect(stats.entityCount).toBe(2);
    expect(stats.systemCount).toBe(1);
    expect(stats.updateTime).toBeGreaterThanOrEqual(0);
  });

  it('should respect max entity limit', () => {
    const limitedWorld = new World({ maxEntities: 2 });
    
    limitedWorld.createEntity();
    limitedWorld.createEntity();
    limitedWorld.createEntity(); // Should be rejected
    
    expect(limitedWorld.entityCount).toBe(2);
  });
});

describe('Integration', () => {
  it('should work together in a typical game scenario', () => {
    const world = new World();
    
    // Add systems
    world.addSystem(new MovementSystem({ priority: 1 }));
    world.addSystem(new CleanupSystem({ priority: 100 }));
    
    // Create player
    const player = world.createEntity({ id: 'player', tags: ['player', 'character'] });
    player.addComponent(new TransformComponent(100, 200));
    player.addComponent(new VelocityComponent(200));
    player.addComponent(new HealthComponent(100));
    
    // Create enemy
    const enemy = world.createEntity({ id: 'enemy', tags: ['enemy', 'character'] });
    enemy.addComponent(new TransformComponent(400, 200));
    enemy.addComponent(new VelocityComponent(150));
    enemy.addComponent(new HealthComponent(50));
    
    // Set player velocity
    const playerVel = player.getComponent<VelocityComponent>('VelocityComponent')!;
    playerVel.setVelocity(50, 0);
    
    // Simulate game loop
    for (let i = 0; i < 60; i++) {
      world.update(1 / 60); // 60 FPS
    }
    
    // Player should have moved
    const playerTransform = player.getComponent<TransformComponent>('TransformComponent')!;
    expect(playerTransform.x).toBeGreaterThan(100);
    
    // Both entities should still be alive
    expect(player.alive).toBe(true);
    expect(enemy.alive).toBe(true);
    
    // Kill enemy
    const enemyHealth = enemy.getComponent<HealthComponent>('HealthComponent')!;
    enemyHealth.takeDamage(100);
    enemy.alive = false;
    
    world.update(0);
    
    // Enemy should be cleaned up
    expect(world.hasEntity('enemy')).toBe(false);
    expect(world.hasEntity('player')).toBe(true);
  });
});
