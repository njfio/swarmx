/**
 * Particles.js
 * Centralized particle effects system for Ninja Gaiden Roguelike
 * Provides all visual particle effects with object pooling and color palette integration
 */

import Phaser from 'phaser';
import { ColorPalette, withAlpha } from './ColorPalette';

// Particle texture keys
const ParticleTextures = {
  SPARK: 'particle_spark',
  SMOKE: 'particle_smoke',
  CIRCLE: 'particle_circle',
  STAR: 'particle_star',
  RING: 'particle_ring'
};

// Particle budget for performance
const MAX_PARTICLES = 200;
const PARTICLE_POOL_SIZE = 10;
const EMITTER_POOL_SIZE = 20;

/**
 * ParticleManager - Central particle effects system
 * Manages all particle effects with object pooling for performance
 */
export class ParticleManager {
  /**
   * @param {Phaser.Scene} scene - The Phaser scene to create particles in
   */
  constructor(scene) {
    this.scene = scene;
    this.activeEmitters = [];
    this.emitterPool = [];
    this.particleCount = 0;
    this.effectCooldowns = new Map();
    
    // Performance tracking
    this.frameSkipCounter = 0;
    this.frameSkipRate = 2; // Update every 2nd frame
    
    // Object pools for particle emitters
    this.emitterPools = {
      spark: [],
      smoke: [],
      circle: [],
      star: [],
      ring: []
    };
    
    // Verify particle textures exist (generated in BootScene)
    this.verifyTextures();
  }

  /**
   * Verify particle textures exist (should be generated in BootScene)
   * If textures don't exist, generate them as fallback
   */
  verifyTextures() {
    // Check if textures already exist (generated in BootScene)
    if (this.scene.textures.exists(ParticleTextures.SPARK)) {
      console.log('Particle textures loaded from BootScene');
      return;
    }

    // Fallback: generate textures if not found (shouldn't happen normally)
    console.warn('Particle textures not found in BootScene, generating fallback textures');
    this.generateTextures();
  }

  /**
   * Generate particle textures using Canvas API (fallback only)
   * Normally textures are generated in BootScene via SpriteGenerator
   */
  generateTextures() {
    // Create spark texture (pointed star shape)
    this.createSparkTexture();
    
    // Create smoke texture (soft circle)
    this.createSmokeTexture();
    
    // Create circle texture
    this.createCircleTexture();
    
    // Create star texture
    this.createStarTexture();
    
    // Create ring texture
    this.createRingTexture();
  }

  createSparkTexture() {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size, size / 2);
    ctx.lineTo(size / 2, size);
    ctx.lineTo(0, size / 2);
    ctx.closePath();
    ctx.fill();
    
    this.scene.textures.addCanvas(ParticleTextures.SPARK, canvas);
  }

  createSmokeTexture() {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.5)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    
    this.scene.textures.addCanvas(ParticleTextures.SMOKE, canvas);
  }

  createCircleTexture() {
    const size = 8;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.fill();
    
    this.scene.textures.addCanvas(ParticleTextures.CIRCLE, canvas);
  }

  createStarTexture() {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const spikes = 4;
    const outerRadius = size / 2;
    const innerRadius = size / 4;
    
    for (let i = 0; i < spikes * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (Math.PI / spikes) * i - Math.PI / 2;
      const x = size / 2 + Math.cos(angle) * radius;
      const y = size / 2 + Math.sin(angle) * radius;
      
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    
    ctx.closePath();
    ctx.fill();
    
    this.scene.textures.addCanvas(ParticleTextures.STAR, canvas);
  }

  createRingTexture() {
    const size = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
    
    this.scene.textures.addCanvas(ParticleTextures.RING, canvas);
  }

  /**
   * Check if effect should be debounced
   * @param {string} key - Effect identifier
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} cooldownMs - Cooldown in milliseconds
   * @returns {boolean} True if effect should be skipped
   */
  shouldDebounce(key, x, y, cooldownMs = 50) {
    // Implement more efficient debouncing
    const effectKey = `${key}_${Math.round(x / 10)}_${Math.round(y / 10)}`;
    const lastTime = this.effectCooldowns.get(effectKey) || 0;
    const now = Date.now();
    
    if (now - lastTime < cooldownMs) {
      return true;
    }
    
    // Clean up old entries to prevent memory leaks
    if (this.effectCooldowns.size > 100) {
      const oldestKey = this.effectCooldowns.keys().next().value;
      this.effectCooldowns.delete(oldestKey);
    }
    
    this.effectCooldowns.set(effectKey, now);
    return false;
  }

  /**
   * Check particle budget
   * @param {number} count - Number of particles to emit
   * @returns {boolean} True if within budget
   */
  checkParticleBudget(count) {
    if (this.particleCount + count > MAX_PARTICLES) {
      // Try to free up space by removing oldest emitter
      this.removeOldestEmitter();
      return this.particleCount + count <= MAX_PARTICLES;
    }
    return true;
  }

  /**
   * Remove oldest emitter to free particles
   */
  removeOldestEmitter() {
    if (this.activeEmitters.length > 0) {
      const oldest = this.activeEmitters.shift();
      if (oldest && oldest.active) {
        oldest.stop();
        oldest.destroy();
      }
    }
  }

  /**
   * Track emitter and handle cleanup
   * @param {Phaser.GameObjects.Particles.ParticleEmitter} emitter - The emitter to track
   * @param {number} duration - Duration in ms before auto-destroy
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The tracked emitter
   */
  trackEmitter(emitter, duration = 1000) {
    this.activeEmitters.push(emitter);
    this.particleCount += emitter.getParticleCount();
    
    // Auto-destroy after duration
    this.scene.time.delayedCall(duration, () => {
      if (emitter && emitter.active) {
        this.particleCount -= emitter.getParticleCount();
        emitter.stop();
        
        // Wait for remaining particles to fade
        this.scene.time.delayedCall(500, () => {
          if (emitter && emitter.active) {
            emitter.destroy();
          }
          const index = this.activeEmitters.indexOf(emitter);
          if (index !== -1) {
            this.activeEmitters.splice(index, 1);
          }
        });
      }
    });
    
    return emitter;
  }

  // ============================================
  // HIT/IMPACT EFFECTS
  // ============================================

  /**
   * Create hit spark effect on enemy/player hit
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {object} options - Effect options
   * @param {number} options.intensity - Particle count (5-15, default 8)
   * @param {number} options.color - Optional override color
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createHitEffect(x, y, options = {}) {
    const { intensity = 8, color } = options;
    const quantity = Math.min(15, Math.max(5, intensity));
    
    if (this.shouldDebounce('hit', x, y)) return null;
    if (!this.checkParticleBudget(quantity)) return null;
    
    const colors = [
      color || Phaser.Display.Color.HexStringToColor(ColorPalette.effects.hit.spark).color,
      Phaser.Display.Color.HexStringToColor(ColorPalette.effects.hit.sparkYellow).color,
      Phaser.Display.Color.HexStringToColor(ColorPalette.effects.hit.sparkOrange).color
    ];
    
    const emitter = this.scene.add.particles(x, y, ParticleTextures.SPARK, {
      speed: { min: 80, max: 200 },
      scale: { start: 0.8, end: 0 },
      lifespan: { min: 200, max: 400 },
      quantity: quantity,
      emitting: false,
      angle: { min: 0, max: 360 },
      tint: colors,
      blendMode: 'ADD',
      gravityY: 100
    });
    
    emitter.explode(quantity);
    
    // White flash
    this.createFlash(x, y, 50);
    
    return this.trackEmitter(emitter, 400);
  }

  /**
   * Create slash trail effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} direction - 1 for right, -1 for left
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createSlashEffect(x, y, direction = 1) {
    if (this.shouldDebounce('slash', x, y)) return null;
    if (!this.checkParticleBudget(12)) return null;
    
    const bladeColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.slash.blade).color;
    const trailColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.slash.trail).color;
    
    // Arc-shaped slash trail
    const emitter = this.scene.add.particles(x, y, ParticleTextures.SPARK, {
      speed: { min: 50, max: 150 },
      scale: { start: 0.6, end: 0 },
      lifespan: 150,
      quantity: 12,
      emitting: false,
      angle: { min: direction === 1 ? -45 : 135, max: direction === 1 ? 45 : 225 },
      tint: [bladeColor, trailColor],
      blendMode: 'ADD'
    });
    
    emitter.explode(12);
    
    // Impact flash
    this.createFlash(x, y, 80, ColorPalette.effects.slash.blade);
    
    return this.trackEmitter(emitter, 200);
  }

  // ============================================
  // DEATH/DISSOLUTION EFFECT
  // ============================================

  /**
   * Create death effect with smoke and embers
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {object} palette - Optional color palette override
   * @returns {object} Object with smoke and embers emitters
   */
  createDeathEffect(x, y, palette = null) {
    if (this.shouldDebounce('death', x, y, 100)) return null;
    if (!this.checkParticleBudget(25)) return null;
    
    const smokeColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.death.smoke).color;
    const smokeDark = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.death.smokeDark).color;
    const emberColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.death.ember).color;
    const emberGlow = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.death.emberGlow).color;
    
    // Smoke particles (upward drift)
    const smoke = this.scene.add.particles(x, y, ParticleTextures.SMOKE, {
      speed: { min: 20, max: 60 },
      scale: { start: 0.8, end: 1.5 },
      lifespan: { min: 500, max: 800 },
      quantity: 10,
      emitting: false,
      angle: { min: 250, max: 290 },
      tint: [smokeColor, smokeDark],
      alpha: { start: 0.8, end: 0 },
      gravityY: -30
    });
    
    // Ember particles (outward flying)
    const embers = this.scene.add.particles(x, y, ParticleTextures.CIRCLE, {
      speed: { min: 100, max: 250 },
      scale: { start: 0.4, end: 0 },
      lifespan: { min: 300, max: 600 },
      quantity: 15,
      emitting: false,
      angle: { min: 0, max: 360 },
      tint: [emberColor, emberGlow],
      blendMode: 'ADD',
      gravityY: 50
    });
    
    smoke.explode(10);
    embers.explode(15);
    
    // Death flash
    this.createFlash(x, y, 150, ColorPalette.effects.death.flash);
    
    const smokeEmitter = this.trackEmitter(smoke, 800);
    const embersEmitter = this.trackEmitter(embers, 600);
    
    return { smoke: smokeEmitter, embers: embersEmitter };
  }

  // ============================================
  // DOUBLE JUMP EFFECT
  // ============================================

  /**
   * Create double jump ring effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createDoubleJumpEffect(x, y) {
    if (this.shouldDebounce('doubleJump', x, y)) return null;
    if (!this.checkParticleBudget(10)) return null;
    
    const ringColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.doubleJump.ring).color;
    const particleColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.doubleJump.particles).color;
    
    // Ring of particles expanding outward
    const emitter = this.scene.add.particles(x, y, ParticleTextures.RING, {
      speed: { min: 80, max: 120 },
      scale: { start: 0.5, end: 0 },
      lifespan: 300,
      quantity: 8,
      emitting: false,
      angle: { min: 0, max: 360 },
      tint: [ringColor, particleColor],
      blendMode: 'ADD',
      gravityY: 100
    });
    
    emitter.explode(8);
    
    return this.trackEmitter(emitter, 300);
  }

  // ============================================
  // LANDING DUST EFFECT
  // ============================================

  /**
   * Create landing dust effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} intensity - Scales with fall velocity (0-1)
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createLandingEffect(x, y, intensity = 0.5) {
    if (this.shouldDebounce('landing', x, y)) return null;
    
    const quantity = Math.floor(3 + intensity * 7);
    if (!this.checkParticleBudget(quantity)) return null;
    
    const dustColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.particle.dust).color;
    const dustDark = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.particle.dustDark).color;
    
    // Dust particles spreading horizontally
    const emitter = this.scene.add.particles(x, y + 16, ParticleTextures.SMOKE, {
      speed: { min: 30, max: 80 + intensity * 50 },
      scale: { start: 0.3 + intensity * 0.3, end: 0 },
      lifespan: 200,
      quantity: quantity,
      emitting: false,
      angle: { min: 160, max: 200 },
      tint: [dustColor, dustDark],
      alpha: { start: 0.6, end: 0 }
    });
    
    emitter.explode(quantity);
    
    return this.trackEmitter(emitter, 200);
  }

  // ============================================
  // ENERGY/ABILITY EFFECTS
  // ============================================

  /**
   * Create energy charge effect (particles spiral inward)
   * @param {number} x - X position
   * @param {number} y - Y position
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createEnergyChargeEffect(x, y) {
    if (!this.checkParticleBudget(8)) return null;
    
    const glowColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.energy.glow).color;
    const glowLight = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.energy.glowLight).color;
    
    const emitter = this.scene.add.particles(x, y, ParticleTextures.CIRCLE, {
      speed: { min: 50, max: 100 },
      scale: { start: 0.2, end: 0.5 },
      lifespan: 500,
      quantity: 2,
      frequency: 50,
      angle: { min: 0, max: 360 },
      tint: [glowColor, glowLight],
      blendMode: 'ADD',
      follow: this.scene.player
    });
    
    return this.trackEmitter(emitter, 1000);
  }

  /**
   * Create energy burst effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} direction - 1 for right, -1 for left
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createEnergyBurstEffect(x, y, direction = 1) {
    if (this.shouldDebounce('energyBurst', x, y)) return null;
    if (!this.checkParticleBudget(15)) return null;
    
    const glowColor = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.energy.glow).color;
    const glowLight = Phaser.Display.Color.HexStringToColor(ColorPalette.effects.energy.glowLight).color;
    
    const emitter = this.scene.add.particles(x, y, ParticleTextures.SPARK, {
      speed: { min: 150, max: 300 },
      scale: { start: 0.6, end: 0 },
      lifespan: 400,
      quantity: 15,
      emitting: false,
      angle: { min: direction === 1 ? -30 : 150, max: direction === 1 ? 30 : 210 },
      tint: [glowColor, glowLight],
      blendMode: 'ADD'
    });
    
    emitter.explode(15);
    
    // Bright flash
    this.createFlash(x, y, 100, ColorPalette.effects.energy.glowLight);
    
    return this.trackEmitter(emitter, 400);
  }

  // ============================================
  // ITEM PICKUP EFFECT
  // ============================================

  /**
   * Create item pickup sparkle effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {string} itemType - Type of item ('health', 'energy', 'powerUp', 'score')
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createItemPickupEffect(x, y, itemType = 'score') {
    if (this.shouldDebounce('itemPickup', x, y)) return null;
    if (!this.checkParticleBudget(10)) return null;
    
    // Get color based on item type
    let colors;
    switch (itemType) {
      case 'health':
        colors = [
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.healthPotion.liquid).color,
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.healthPotion.bottleLight).color
        ];
        break;
      case 'energy':
        colors = [
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.energyPotion.liquid).color,
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.energyPotion.bottleLight).color
        ];
        break;
      case 'powerUp':
        colors = [
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.powerUp.core).color,
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.powerUp.aura).color
        ];
        break;
      default: // score gem
        colors = [
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.scoreGem.gem).color,
          Phaser.Display.Color.HexStringToColor(ColorPalette.items.scoreGem.facet).color
        ];
    }
    
    // Rising sparkle particles
    const emitter = this.scene.add.particles(x, y, ParticleTextures.STAR, {
      speed: { min: 30, max: 80 },
      scale: { start: 0.5, end: 0 },
      lifespan: 500,
      quantity: 10,
      emitting: false,
      angle: { min: 250, max: 290 },
      tint: colors,
      blendMode: 'ADD',
      gravityY: -50
    });
    
    emitter.explode(10);
    
    // Flash at pickup location
    this.createFlash(x, y, 60);
    
    return this.trackEmitter(emitter, 500);
  }

  // ============================================
  // PROJECTILE TRAIL EFFECT
  // ============================================

  /**
   * Create projectile trail effect
   * @param {Phaser.GameObjects.Sprite} projectile - The projectile to follow
   * @param {number} color - Trail color
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createProjectileTrail(projectile, color = null) {
    if (!projectile || !projectile.active) return null;
    
    const trailColor = color || Phaser.Display.Color.HexStringToColor(ColorPalette.rangedEnemy.projectile).color;
    const glowColor = Phaser.Display.Color.HexStringToColor(ColorPalette.rangedEnemy.projectileGlow).color;
    
    const emitter = this.scene.add.particles(0, 0, ParticleTextures.CIRCLE, {
      speed: { min: 10, max: 30 },
      scale: { start: 0.4, end: 0 },
      lifespan: 200,
      frequency: 30,
      tint: [trailColor, glowColor],
      blendMode: 'ADD',
      follow: projectile,
      followOffset: { x: -projectile.facing * 10, y: 0 }
    });
    
    // Auto-cleanup when projectile is destroyed
    projectile.once('destroy', () => {
      if (emitter && emitter.active) {
        emitter.stop();
        this.scene.time.delayedCall(200, () => {
          if (emitter && emitter.active) {
            emitter.destroy();
          }
        });
      }
    });
    
    return emitter;
  }

  // ============================================
  // PORTAL/EXIT EFFECT
  // ============================================

  /**
   * Create ambient portal effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createPortalEffect(x, y) {
    const energyColor = Phaser.Display.Color.HexStringToColor(ColorPalette.tiles.portal.energy).color;
    const runeColor = Phaser.Display.Color.HexStringToColor(ColorPalette.tiles.portal.rune).color;
    
    const emitter = this.scene.add.particles(x, y, ParticleTextures.CIRCLE, {
      speed: { min: 20, max: 50 },
      scale: { start: 0.3, end: 0 },
      lifespan: 1000,
      frequency: 100,
      angle: { min: 0, max: 360 },
      tint: [energyColor, runeColor],
      blendMode: 'ADD',
      emitZone: {
        type: 'edge',
        source: new Phaser.Geom.Circle(0, 0, 25),
        quantity: 8
      }
    });
    
    return emitter;
  }

  /**
   * Create portal enter burst effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @returns {Phaser.GameObjects.Particles.ParticleEmitter} The emitter
   */
  createPortalEnterEffect(x, y) {
    if (this.shouldDebounce('portalEnter', x, y)) return null;
    if (!this.checkParticleBudget(20)) return null;
    
    const energyColor = Phaser.Display.Color.HexStringToColor(ColorPalette.tiles.portal.energy).color;
    const coreColor = Phaser.Display.Color.HexStringToColor(ColorPalette.tiles.portal.core).color;
    
    const emitter = this.scene.add.particles(x, y, ParticleTextures.SPARK, {
      speed: { min: 100, max: 200 },
      scale: { start: 0.8, end: 0 },
      lifespan: 600,
      quantity: 20,
      emitting: false,
      angle: { min: 0, max: 360 },
      tint: [energyColor, coreColor],
      blendMode: 'ADD'
    });
    
    emitter.explode(20);
    
    // Bright flash
    this.createFlash(x, y, 200, ColorPalette.tiles.portal.core);
    
    return this.trackEmitter(emitter, 600);
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  /**
   * Create a brief flash effect
   * @param {number} x - X position
   * @param {number} y - Y position
   * @param {number} size - Flash size
   * @param {string} color - Flash color (hex string)
   */
  createFlash(x, y, size = 80, color = '#ffffff') {
    const flash = this.scene.add.circle(x, y, size, Phaser.Display.Color.HexStringToColor(color).color, 0.8);
    flash.setBlendMode('ADD');
    
    this.scene.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 1.5,
      duration: 100,
      onComplete: () => flash.destroy()
    });
  }

  /**
   * Clean up all active emitters (call on scene shutdown)
   */
  cleanup() {
    this.activeEmitters.forEach(emitter => {
      if (emitter && emitter.active) {
        emitter.stop();
        emitter.destroy();
      }
    });
    this.activeEmitters = [];
    this.particleCount = 0;
    this.effectCooldowns.clear();
  }

  /**
   * Destroy the particle manager
   */
  destroy() {
    this.cleanup();
  }

  /**
   * Get current particle count
   * @returns {number} Active particle count
   */
  getParticleCount() {
    return this.particleCount;
  }

  /**
   * Get active emitter count
   * @returns {number} Active emitter count
   */
  getEmitterCount() {
    return this.activeEmitters.length;
  }
}

// Export texture keys for external use
export { ParticleTextures };

export default ParticleManager;