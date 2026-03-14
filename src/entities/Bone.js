/**
 * Bone - Ranged projectile thrown by Skeleton enemies
 * Similar to Shuriken but with different visual and owned by enemies
 */

import Projectile from './Projectile.js';
import { COMBAT, COLORS } from '../constants.js';

/**
 * Bone projectile class
 * Ranged projectile thrown by Skeleton enemies
 */
export default class Bone extends Projectile {
  /**
   * Create a new Bone
   * @param {Phaser.Scene} scene - The scene
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {object} config - Configuration
   */
  constructor(scene, x, y, config = {}) {
    // Create texture if it doesn't exist
    if (!scene.textures.exists('bone')) {
      Bone.createTexture(scene);
    }
    
    super(scene, x, y, 'bone', {
      damage: config.damage || COMBAT.enemies.skeleton.projectileDamage,
      speed: config.speed || COMBAT.enemies.skeleton.projectileSpeed,
      ownerType: 'enemy',
      rotationSpeed: 360, // Moderate rotation for bone
      maxLifetime: 3000,
      width: 14,
      height: 6,
      ...config
    });
    
    this.projectileType = 'bone';
    
    // Bone-specific properties
    this.gravityEnabled = config.gravityEnabled !== undefined ? config.gravityEnabled : true;
    
    // Enable slight gravity for arc trajectory
    if (this.gravityEnabled) {
      this.body.setAllowGravity(true);
      this.body.setGravityY(200); // Light gravity for arc
    }
  }
  
  /**
   * Create bone texture using Canvas API
   * @param {Phaser.Scene} scene - The scene to create texture in
   */
  static createTexture(scene) {
    const width = 20;
    const height = 8;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    
    // Clear
    ctx.clearRect(0, 0, width, height);
    
    const boneColor = COLORS.skeleton.bone;
    const darkBone = 0xD2B48C; // Darker tan for shading
    
    // Main bone shaft
    ctx.fillStyle = Bone.colorToHex(boneColor);
    ctx.fillRect(4, 2, 12, 4);
    
    // Left knob (rounded end)
    ctx.beginPath();
    ctx.arc(4, 4, 3, 0, Math.PI * 2);
    ctx.fill();
    
    // Right knob (rounded end)
    ctx.beginPath();
    ctx.arc(16, 4, 3, 0, Math.PI * 2);
    ctx.fill();
    
    // Add shading
    ctx.fillStyle = Bone.colorToHex(darkBone);
    ctx.fillRect(4, 4, 12, 2);
    
    // Add highlights
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.4;
    ctx.fillRect(5, 2, 10, 1);
    ctx.beginPath();
    ctx.arc(4, 3, 1, 0, Math.PI * 2);
    ctx.arc(16, 3, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    
    scene.textures.addCanvas('bone', canvas);
  }
  
  /**
   * Convert color number to hex string
   * @param {number} color - Color as number
   * @returns {string} - Hex color string
   */
  static colorToHex(color) {
    return '#' + color.toString(16).padStart(6, '0');
  }
  
  /**
   * Fire the bone with optional arc
   * @param {number} angle - Angle in radians
   * @param {number} speed - Optional speed override
   */
  fire(angle, speed = this.speed) {
    super.fire(angle, speed);
    
    // Add slight upward velocity for arc if gravity is enabled
    if (this.gravityEnabled) {
      this.setVelocityY(this.body.velocity.y - 50);
    }
  }
  
  /**
   * Fire at target with prediction for moving targets
   * @param {number} targetX - Target X position
   * @param {number} targetY - Target Y position
   * @param {object} targetVelocity - Target velocity {x, y}
   * @param {number} speed - Optional speed override
   */
  fireAtMoving(targetX, targetY, targetVelocity = { x: 0, y: 0 }, speed = this.speed) {
    // Simple prediction: aim slightly ahead of moving target
    const distance = Phaser.Math.Distance.Between(this.x, this.y, targetX, targetY);
    const timeToReach = distance / speed;
    
    // Predict target position
    const predictedX = targetX + (targetVelocity.x * timeToReach * 0.5);
    const predictedY = targetY + (targetVelocity.y * timeToReach * 0.3);
    
    this.fireAt(predictedX, predictedY, speed);
  }
  
  /**
   * Create hit effect specific to bone
   */
  createHitEffect() {
    if (!this.scene || !this.active) return;
    
    // Bone fragments effect
    const numFragments = 4;
    for (let i = 0; i < numFragments; i++) {
      const fragment = this.scene.add.rectangle(
        this.x + Phaser.Math.Between(-5, 5),
        this.y + Phaser.Math.Between(-5, 5),
        Phaser.Math.Between(2, 4),
        Phaser.Math.Between(2, 4),
        COLORS.skeleton.bone
      );
      fragment.setDepth(100);
      
      // Random direction for fragments
      const angle = (Math.PI * 2 * i) / numFragments + Math.random() * 0.5;
      const distance = Phaser.Math.Between(15, 30);
      
      this.scene.tweens.add({
        targets: fragment,
        x: fragment.x + Math.cos(angle) * distance,
        y: fragment.y + Math.sin(angle) * distance,
        alpha: 0,
        angle: Phaser.Math.Between(-180, 180),
        duration: 300,
        onComplete: () => fragment.destroy()
      });
    }
    
    // Small dust cloud
    const dust = this.scene.add.circle(this.x, this.y, 6, 0xECF0F1, 0.5);
    dust.setDepth(99);
    
    this.scene.tweens.add({
      targets: dust,
      alpha: 0,
      scale: 2,
      duration: 200,
      onComplete: () => dust.destroy()
    });
  }
}

/**
 * BonePool - Object pool for bone projectiles
 * Efficient management of skeleton bone projectiles
 */
export class BonePool {
  /**
   * Create a new BonePool
   * @param {Phaser.Scene} scene - The scene
   * @param {number} maxSize - Maximum pool size
   * @param {object} config - Default bone config
   */
  constructor(scene, maxSize = 15, config = {}) {
    this.scene = scene;
    this.maxSize = maxSize;
    this.config = config;
    this.bones = [];
    
    // Pre-create bones
    this.initialize();
  }
  
  /**
   * Initialize pool with bones
   */
  initialize() {
    for (let i = 0; i < this.maxSize; i++) {
      const bone = new Bone(this.scene, -100, -100, this.config);
      bone.deactivate();
      this.bones.push(bone);
    }
  }
  
  /**
   * Get an inactive bone from the pool
   * @returns {Bone|null}
   */
  get() {
    for (const bone of this.bones) {
      if (!bone.isActive) {
        return bone;
      }
    }
    
    console.warn('BonePool: No available bones');
    return null;
  }
  
  /**
   * Fire a bone from the pool
   * @param {number} x - Start X position
   * @param {number} y - Start Y position
   * @param {number} angle - Fire angle in radians
   * @param {object} config - Optional config override
   * @returns {Bone|null}
   */
  fire(x, y, angle, config = {}) {
    const bone = this.get();
    if (!bone) return null;
    
    // Reset position
    bone.setPosition(x, y);
    
    // Apply config overrides
    if (config.damage) bone.damage = config.damage;
    if (config.owner) bone.owner = config.owner;
    
    // Fire
    bone.fire(angle, config.speed || this.config.speed);
    
    return bone;
  }
  
  /**
   * Fire at a target
   * @param {number} x - Start X position
   * @param {number} y - Start Y position
   * @param {number} targetX - Target X position
   * @param {number} targetY - Target Y position
   * @param {object} config - Optional config override
   * @returns {Bone|null}
   */
  fireAt(x, y, targetX, targetY, config = {}) {
    const bone = this.get();
    if (!bone) return null;
    
    bone.setPosition(x, y);
    
    if (config.damage) bone.damage = config.damage;
    if (config.owner) bone.owner = config.owner;
    
    bone.fireAt(targetX, targetY, config.speed || this.config.speed);
    
    return bone;
  }
  
  /**
   * Update all bones in pool
   * @param {number} time - Current time
   * @param {number} delta - Delta time
   */
  update(time, delta) {
    for (const bone of this.bones) {
      if (bone.isActive) {
        bone.update(time, delta);
      }
    }
  }
  
  /**
   * Get all active bones
   * @returns {Bone[]}
   */
  getActive() {
    return this.bones.filter(b => b.isActive);
  }
  
  /**
   * Deactivate all bones
   */
  deactivateAll() {
    for (const bone of this.bones) {
      bone.deactivate();
    }
  }
  
  /**
   * Clean up pool
   */
  destroy() {
    for (const bone of this.bones) {
      bone.destroy();
    }
    this.bones = [];
  }
}
