/**
 * Entity Component System (ECS) Module
 * 
 * A lightweight, performant ECS framework for the Ninja Gaiden Roguelike.
 * Provides entity management, component-based architecture, and system processing.
 * 
 * @module ecs
 */

// Core ECS classes
export { Entity, EntityId, EntityOptions, SerializedEntity } from './Entity';
export { 
  Component, 
  ComponentOptions,
  TransformComponent,
  HealthComponent,
  VelocityComponent,
  SpriteComponent,
  ColliderComponent,
  CollisionState,
  Bounds
} from './Component';
export { 
  System, 
  SystemOptions, 
  SystemFilter,
  MovementSystem,
  CleanupSystem,
  RenderSystem
} from './System';
export { 
  World, 
  WorldOptions, 
  WorldStats, 
  SerializedWorld 
} from './World';

// Re-export for convenience
import { Entity } from './Entity';
import { Component } from './Component';
import { System } from './System';
import { World } from './World';

/**
 * Helper function to create a new ECS World
 */
export function createWorld(options?: import('./World').WorldOptions): World {
  return new World(options);
}

/**
 * Helper to create an entity with components
 */
export function createEntityWithComponents(
  world: World,
  components: Component[],
  options?: import('./Entity').EntityOptions
): Entity {
  return world.createEntityWithComponents(components, options);
}
