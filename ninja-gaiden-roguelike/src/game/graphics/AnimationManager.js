/**
 * AnimationManager.js
 * Centralized animation management system for the Ninja Gaiden Roguelike.
 * Provides a singleton service for registering and managing all game animations.
 * 
 * Features:
 * - Single point of animation registration during BootScene
 * - Priority-based animation playback
 * - Fallback behavior for missing animations
 * - Entity type grouping for easy retrieval
 * - Global access via Phaser scene registry
 */

import Phaser from 'phaser';
import { AnimationConfig, getAnimationsForEntity, shouldInterrupt } from './AnimationConfig';
import { AnimationKeys, AnimationPriority, EntityTypes } from './AnimationKeys';

/**
 * AnimationManager - Centralized animation management service
 * Registered in Phaser's scene registry for global access
 */
export class AnimationManager {
  /**
   * Create a new AnimationManager instance
   * @param {Phaser.Scene} scene - The scene this manager belongs to
   */
  constructor(scene) {
    this.scene = scene;
    this.registeredAnimations = new Map();
    this.entityAnimations = new Map();
    
    // Initialize entity animation maps
    Object.values(EntityTypes).forEach(type => {
      this.entityAnimations.set(type, []);
    });
  }

  /**
   * Register all animations from AnimationConfig
   * Called once during BootScene initialization
   * @param {Phaser.Animations.AnimationManager} anims - Phaser's animation manager
   */
  registerAllAnimations(anims) {
    // Clear any existing animations with same keys
    this.clearRegisteredAnimations(anims);
    
    // Register all animations from config
    Object.values(AnimationConfig).forEach(config => {
      this.registerAnimation(anims, config);
    });

    console.log(`AnimationManager: Registered ${this.registeredAnimations.size} animations`);
  }

  /**
   * Register a single animation
   * @param {Phaser.Animations.AnimationManager} anims - Phaser's animation manager
   * @param {AnimationConfig} config - Animation configuration
   */
  registerAnimation(anims, config) {
    // Check if animation already exists
    if (anims.exists(config.key)) {
      console.warn(`AnimationManager: Animation '${config.key}' already exists, skipping`);
      return;
    }

    // Get texture key based on entity type
    const textureKey = this.getTextureKey(config.entityType, config.action);
    
    // Verify texture exists
    if (!this.scene.textures.exists(textureKey)) {
      console.warn(`AnimationManager: Texture '${textureKey}' not found for animation '${config.key}'`);
      return;
    }

    try {
      // Create the animation
      anims.create({
        key: config.key,
        frames: anims.generateFrameNumbers(textureKey, config.frames),
        frameRate: config.frameRate,
        repeat: config.repeat
      });

      // Track registered animation
      this.registeredAnimations.set(config.key, config);
      
      // Add to entity type group
      const entityAnims = this.entityAnimations.get(config.entityType) || [];
      entityAnims.push(config.key);
      this.entityAnimations.set(config.entityType, entityAnims);
    } catch (error) {
      console.error(`AnimationManager: Failed to create animation '${config.key}':`, error);
    }
  }

  /**
   * Get texture key based on entity type and action
   * @param {string} entityType - Entity type
   * @param {string} action - Action name
   * @returns {string} Texture key
   */
  getTextureKey(entityType, action) {
    // Map entity types to texture naming conventions
    const textureMap = {
      [EntityTypes.PLAYER]: `player_${action}`,
      [EntityTypes.MELEE]: `melee_enemy_${action}`,
      [EntityTypes.RANGED]: `ranged_enemy_${action}`,
      [EntityTypes.FLYING]: `flying_enemy_${action}`,
      [EntityTypes.BOSS]: `boss_${action}`,
      'effect': `${action}_effect`,
      'item': `${action}_item`
    };

    return textureMap[entityType] || `${entityType}_${action}`;
  }

  /**
   * Clear previously registered animations
   * @param {Phaser.Animations.AnimationManager} anims - Phaser's animation manager
   */
  clearRegisteredAnimations(anims) {
    this.registeredAnimations.forEach((config, key) => {
      if (anims.exists(key)) {
        anims.remove(key);
      }
    });
    this.registeredAnimations.clear();
    this.entityAnimations.forEach((_, key) => {
      this.entityAnimations.set(key, []);
    });
  }

  /**
   * Check if an animation is registered
   * @param {string} key - Animation key
   * @returns {boolean} True if animation exists
   */
  hasAnimation(key) {
    return this.registeredAnimations.has(key);
  }

  /**
   * Get animation configuration by key
   * @param {string} key - Animation key
   * @returns {AnimationConfig|null} Animation config or null if not found
   */
  getAnimationConfig(key) {
    return this.registeredAnimations.get(key) || null;
  }

  /**
   * Get all animation keys for an entity type
   * @param {string} entityType - Entity type from EntityTypes
   * @returns {string[]} Array of animation keys
   */
  getEntityAnimationKeys(entityType) {
    return this.entityAnimations.get(entityType) || [];
  }

  /**
   * Play an animation on a sprite with priority checking
   * @param {Phaser.GameObjects.Sprite} sprite - Sprite to animate
   * @param {string} key - Animation key to play
   * @param {boolean} [ignoreIfPlaying=false] - Don't restart if already playing
   * @returns {boolean} True if animation was played
   */
  playAnimation(sprite, key, ignoreIfPlaying = false) {
    // Check if animation exists
    if (!this.hasAnimation(key)) {
      console.warn(`AnimationManager: Animation '${key}' not found, falling back to idle`);
      
      // Try to fall back to idle animation for this entity type
      const config = this.getAnimationConfig(key);
      if (config) {
        const idleKey = `${config.entityType}_idle`;
        if (this.hasAnimation(idleKey)) {
          return this.playAnimation(sprite, idleKey, ignoreIfPlaying);
        }
      }
      return false;
    }

    // Check priority if sprite has current animation
    if (sprite.anims.currentAnim) {
      const currentKey = sprite.anims.currentAnim.key;
      
      // Don't interrupt if ignoreIfPlaying and same animation
      if (ignoreIfPlaying && currentKey === key) {
        return false;
      }

      // Check priority
      if (!shouldInterrupt(currentKey, key)) {
        return false;
      }
    }

    // Play the animation
    sprite.play(key, ignoreIfPlaying);
    return true;
  }

  /**
   * Stop current animation on a sprite
   * @param {Phaser.GameObjects.Sprite} sprite - Sprite to stop animation
   */
  stopAnimation(sprite) {
    if (sprite.anims.isPlaying) {
      sprite.anims.stop();
    }
  }

  /**
   * Get the current animation key on a sprite
   * @param {Phaser.GameObjects.Sprite} sprite - Sprite to check
   * @returns {string|null} Current animation key or null
   */
  getCurrentAnimation(sprite) {
    return sprite.anims.currentAnim?.key || null;
  }

  /**
   * Check if a sprite is playing a specific animation
   * @param {Phaser.GameObjects.Sprite} sprite - Sprite to check
   * @param {string} key - Animation key to check
   * @returns {boolean} True if playing the specified animation
   */
  isPlaying(sprite, key) {
    return sprite.anims.currentAnim?.key === key && sprite.anims.isPlaying;
  }

  /**
   * Destroy the animation manager and clean up
   */
  destroy() {
    this.registeredAnimations.clear();
    this.entityAnimations.clear();
  }
}

/**
 * Register AnimationManager in Phaser's scene registry
 * Call this in BootScene before creating animations
 * @param {Phaser.Scene} scene - Scene to register in
 * @returns {AnimationManager} The created animation manager
 */
export const registerAnimationManager = (scene) => {
  const manager = new AnimationManager(scene);
  scene.registry.set('animationManager', manager);
  return manager;
};

/**
 * Get AnimationManager from scene registry
 * @param {Phaser.Scene} scene - Scene to get manager from
 * @returns {AnimationManager|null} The animation manager or null
 */
export const getAnimationManager = (scene) => {
  return scene.registry.get('animationManager') || null;
};

export default AnimationManager;
