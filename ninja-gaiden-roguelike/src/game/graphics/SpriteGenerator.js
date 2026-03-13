/**
 * SpriteGenerator.js
 * Procedural sprite generation system for Ninja Gaiden Roguelike
 * Uses Canvas API to generate pixel art sprites and registers them with Phaser
 */

import { ColorPalette, ColorUtils } from './ColorPalette';

export class SpriteGenerator {
  constructor(scene) {
    this.scene = scene;
    this.colors = ColorPalette;
    
    // Texture caching for performance
    this.textureCache = new Map();
    this.lazyTextures = new Map();
    
    // LRU cache management - track access order
    this.accessOrder = new Map(); // key -> last access timestamp
    this.textureSizes = new Map(); // key -> estimated size in bytes
    
    // Cache configuration
    this.maxCacheSize = 50 * 1024 * 1024; // 50MB max cache size
    this.currentCacheSize = 0;
    this.evictionThreshold = 0.9; // Evict when cache reaches 90% capacity
    
    // Performance tracking
    this.generationTime = 0;
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.evictions = 0;
  }

  /**
   * Check if texture exists and is cached
   * Updates access timestamp for LRU tracking
   * @param {string} key - Texture key
   * @returns {boolean} True if texture exists
   */
  hasTexture(key) {
    const exists = this.textureCache.has(key) || this.scene.textures.exists(key);
    if (exists && this.textureCache.has(key)) {
      // Update access order for LRU
      this.accessOrder.set(key, performance.now());
      this.cacheHits++;
    } else if (!exists) {
      this.cacheMisses++;
    }
    return exists;
  }

  /**
   * Cache a texture for reuse
   * @param {string} key - Texture key
   * @param {HTMLCanvasElement} canvas - Canvas element
   */
  cacheTexture(key, canvas) {
    this.textureCache.set(key, canvas);
  }

  /**
   * Get cached texture or generate if needed
   * @param {string} key - Texture key
   * @param {Function} generator - Generator function
   * @returns {HTMLCanvasElement} Canvas element
   */
  getOrGenerateTexture(key, generator) {
    // Check cache first
    if (this.textureCache.has(key)) {
      return this.textureCache.get(key);
    }
    
    // Check if already in Phaser textures
    if (this.scene.textures.exists(key)) {
      const texture = this.scene.textures.get(key);
      const source = texture.getSourceImage();
      this.cacheTexture(key, source);
      return source;
    }
    
    // Generate new texture
    const startTime = performance.now();
    const canvas = generator();
    this.generationTime += performance.now() - startTime;
    
    // Cache and register
    this.cacheTexture(key, canvas);
    return canvas;
  }

  /**
   * Register lazy texture generation
   * @param {string} key - Texture key
   * @param {Function} generator - Generator function
   */
  registerLazyTexture(key, generator) {
    this.lazyTextures.set(key, generator);
  }

  /**
   * Generate texture on demand
   * @param {string} key - Texture key
   */
  generateLazyTexture(key) {
    if (!this.lazyTextures.has(key)) {
      console.warn(`No lazy texture registered for: ${key}`);
      return;
    }
    
    const generator = this.lazyTextures.get(key);
    const canvas = generator();
    
    if (canvas) {
      this.registerTexture(key, canvas);
      this.lazyTextures.delete(key); // Remove from lazy queue
    }
  }

  /**
   * Clear texture cache to free memory
   */
  clearTextureCache() {
    this.textureCache.clear();
    this.lazyTextures.clear();
  }

  // ============================================
  // UTILITY METHODS
  // ============================================

  /**
   * Create an offscreen canvas
   */
  createCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  /**
   * Get 2D context with pixel-perfect rendering
   */
  getContext(canvas) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }

  /**
   * Draw a filled rectangle
   */
  drawRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
  }

  /**
   * Draw a pixel (1x1 rectangle)
   */
  drawPixel(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), 1, 1);
  }

  /**
   * Draw a line using Bresenham's algorithm
   */
  drawLine(ctx, x0, y0, x1, y1, color) {
    ctx.fillStyle = color;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      ctx.fillRect(Math.floor(x0), Math.floor(y0), 1, 1);
      if (Math.abs(x0 - x1) < 1 && Math.abs(y0 - y1) < 1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  /**
   * Draw a filled circle
   */
  drawCircle(ctx, cx, cy, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(Math.floor(cx), Math.floor(cy), radius, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Draw an ellipse
   */
  drawEllipse(ctx, cx, cy, rx, ry, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(Math.floor(cx), Math.floor(cy), rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * Register a canvas as a texture with Phaser
   */
  registerTexture(key, canvas, frameWidth = null, frameHeight = null) {
    if (frameWidth && frameHeight) {
      // Register as sprite sheet
      this.scene.textures.addSpriteSheet(key, canvas, {
        frameWidth: frameWidth,
        frameHeight: frameHeight
      });
    } else {
      // Register as single image
      this.scene.textures.addCanvas(key, canvas);
    }
  }

  /**
   * Create a sprite sheet canvas from multiple frame canvases
   */
  createSpriteSheetCanvas(frames, frameWidth, frameHeight) {
    const canvas = this.createCanvas(frameWidth * frames.length, frameHeight);
    const ctx = this.getContext(canvas);
    
    frames.forEach((frameCanvas, index) => {
      ctx.drawImage(frameCanvas, index * frameWidth, 0);
    });
    
    return canvas;
  }

  // ============================================
  // MELEE ENEMY SPRITE GENERATION
  // ============================================

  /**
   * Draw a single melee enemy frame
   */
  drawMeleeEnemyFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.meleeEnemy;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    // Clear canvas
    ctx.clearRect(0, 0, frameWidth, frameHeight);

    switch (pose) {
      case 'idle':
        this.drawMeleeEnemyIdle(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'walk':
        this.drawMeleeEnemyWalk(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'attack':
        this.drawMeleeEnemyAttack(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'death':
        this.drawMeleeEnemyDeath(ctx, cx, baseY, frameIndex, colors);
        break;
    }
  }

  /**
   * Draw melee enemy idle pose
   */
  drawMeleeEnemyIdle(ctx, cx, baseY, frame, colors) {
    // Breathing animation offset
    const breathOffset = Math.sin(frame * Math.PI / 2) * 1;

    // Shadow/outline
    this.drawRect(ctx, cx - 8, baseY - 44, 16, 44, colors.outline);

    // Legs
    this.drawRect(ctx, cx - 7, baseY - 16, 5, 16, colors.secondaryDark);
    this.drawRect(ctx, cx + 2, baseY - 16, 5, 16, colors.secondaryDark);
    
    // Legs highlight
    this.drawRect(ctx, cx - 7, baseY - 16, 2, 16, colors.secondary);
    this.drawRect(ctx, cx + 2, baseY - 16, 2, 16, colors.secondary);

    // Boots
    this.drawRect(ctx, cx - 8, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx + 2, baseY - 4, 6, 4, colors.outline);

    // Body/torso
    this.drawRect(ctx, cx - 7, baseY - 32 + breathOffset, 14, 18, colors.primary);
    this.drawRect(ctx, cx - 5, baseY - 30 + breathOffset, 10, 14, colors.primaryLight);

    // Belt
    this.drawRect(ctx, cx - 7, baseY - 18, 14, 3, colors.accent);
    this.drawRect(ctx, cx - 1, baseY - 18, 2, 3, colors.accentLight);

    // Arms
    this.drawRect(ctx, cx - 10, baseY - 30 + breathOffset, 4, 14, colors.skin);
    this.drawRect(ctx, cx + 6, baseY - 30 + breathOffset, 4, 14, colors.skin);

    // Head
    this.drawRect(ctx, cx - 5, baseY - 44 + breathOffset, 10, 12, colors.skin);
    
    // Head highlight
    this.drawRect(ctx, cx - 4, baseY - 43 + breathOffset, 4, 2, colors.skinHighlight);

    // Hair/helmet
    this.drawRect(ctx, cx - 6, baseY - 46 + breathOffset, 12, 5, colors.hair);
    this.drawRect(ctx, cx - 5, baseY - 45 + breathOffset, 10, 2, colors.hairHighlight);

    // Angry eyebrows
    this.drawRect(ctx, cx - 4, baseY - 40 + breathOffset, 3, 1, colors.outline);
    this.drawRect(ctx, cx + 1, baseY - 40 + breathOffset, 3, 1, colors.outline);

    // Eyes (angry red)
    this.drawRect(ctx, cx - 3, baseY - 39 + breathOffset, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 39 + breathOffset, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 3, baseY - 39 + breathOffset, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 39 + breathOffset, 1, 1, colors.pupils);

    // Mouth (grimace)
    this.drawRect(ctx, cx - 2, baseY - 35 + breathOffset, 4, 1, colors.outline);

    // Shoulders/armor
    this.drawRect(ctx, cx - 11, baseY - 32 + breathOffset, 5, 4, colors.secondary);
    this.drawRect(ctx, cx + 6, baseY - 32 + breathOffset, 5, 4, colors.secondary);

    // Weapon (club) in hand
    this.drawRect(ctx, cx + 10, baseY - 38 + breathOffset, 3, 18, colors.weaponHandle);
    this.drawRect(ctx, cx + 9, baseY - 42 + breathOffset, 5, 6, colors.weapon);
    this.drawRect(ctx, cx + 10, baseY - 41 + breathOffset, 3, 4, colors.weaponHighlight);
  }

  /**
   * Draw melee enemy walk pose
   */
  drawMeleeEnemyWalk(ctx, cx, baseY, frame, colors) {
    // Walking cycle - leg positions alternate
    const legPhase = frame % 6;
    const leftLegOffset = Math.sin(legPhase * Math.PI / 3) * 4;
    const rightLegOffset = Math.sin((legPhase + 3) * Math.PI / 3) * 4;
    const bodyBob = Math.abs(Math.sin(legPhase * Math.PI / 3)) * 2;

    // Shadow/outline
    this.drawRect(ctx, cx - 8, baseY - 44, 16, 44, colors.outline);

    // Legs (animated)
    this.drawRect(ctx, cx - 7 + leftLegOffset, baseY - 16, 5, 16, colors.secondaryDark);
    this.drawRect(ctx, cx + 2 + rightLegOffset, baseY - 16, 5, 16, colors.secondaryDark);
    
    // Legs highlight
    this.drawRect(ctx, cx - 7 + leftLegOffset, baseY - 16, 2, 16, colors.secondary);
    this.drawRect(ctx, cx + 2 + rightLegOffset, baseY - 16, 2, 16, colors.secondary);

    // Boots
    this.drawRect(ctx, cx - 8 + leftLegOffset, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx + 2 + rightLegOffset, baseY - 4, 6, 4, colors.outline);

    // Body/torso
    this.drawRect(ctx, cx - 7, baseY - 32 + bodyBob, 14, 18, colors.primary);
    this.drawRect(ctx, cx - 5, baseY - 30 + bodyBob, 10, 14, colors.primaryLight);

    // Belt
    this.drawRect(ctx, cx - 7, baseY - 18, 14, 3, colors.accent);

    // Arms (swinging)
    const armSwing = Math.sin(legPhase * Math.PI / 3) * 3;
    this.drawRect(ctx, cx - 10, baseY - 30 + bodyBob + armSwing, 4, 14, colors.skin);
    this.drawRect(ctx, cx + 6, baseY - 30 + bodyBob - armSwing, 4, 14, colors.skin);

    // Head
    this.drawRect(ctx, cx - 5, baseY - 44 + bodyBob, 10, 12, colors.skin);
    this.drawRect(ctx, cx - 4, baseY - 43 + bodyBob, 4, 2, colors.skinHighlight);

    // Hair/helmet
    this.drawRect(ctx, cx - 6, baseY - 46 + bodyBob, 12, 5, colors.hair);

    // Angry eyes
    this.drawRect(ctx, cx - 3, baseY - 39 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 39 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 3, baseY - 39 + bodyBob, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 39 + bodyBob, 1, 1, colors.pupils);

    // Shoulders
    this.drawRect(ctx, cx - 11, baseY - 32 + bodyBob, 5, 4, colors.secondary);
    this.drawRect(ctx, cx + 6, baseY - 32 + bodyBob, 5, 4, colors.secondary);

    // Weapon (club)
    const weaponSwing = Math.sin(legPhase * Math.PI / 3) * 2;
    this.drawRect(ctx, cx + 10, baseY - 38 + bodyBob + weaponSwing, 3, 18, colors.weaponHandle);
    this.drawRect(ctx, cx + 9, baseY - 42 + bodyBob + weaponSwing, 5, 6, colors.weapon);
  }

  /**
   * Draw melee enemy attack pose
   */
  drawMeleeEnemyAttack(ctx, cx, baseY, frame, colors) {
    // Attack animation - weapon swings down
    const attackProgress = frame / 4; // 0 to 1
    const weaponAngle = -60 + (attackProgress * 120); // -60 to 60 degrees (in pixel offset terms)
    const bodyLean = attackProgress < 0.5 ? attackProgress * 4 : (1 - attackProgress) * 4;

    // Shadow/outline
    this.drawRect(ctx, cx - 8, baseY - 44, 16, 44, colors.outline);

    // Legs (braced)
    this.drawRect(ctx, cx - 9, baseY - 16, 6, 16, colors.secondaryDark);
    this.drawRect(ctx, cx + 3, baseY - 16, 6, 16, colors.secondaryDark);
    this.drawRect(ctx, cx - 9, baseY - 16, 2, 16, colors.secondary);
    this.drawRect(ctx, cx + 3, baseY - 16, 2, 16, colors.secondary);

    // Boots
    this.drawRect(ctx, cx - 10, baseY - 4, 7, 4, colors.outline);
    this.drawRect(ctx, cx + 3, baseY - 4, 7, 4, colors.outline);

    // Body/torso (leaning into attack)
    this.drawRect(ctx, cx - 7 + bodyLean, baseY - 32, 14, 18, colors.primary);
    this.drawRect(ctx, cx - 5 + bodyLean, baseY - 30, 10, 14, colors.primaryLight);

    // Belt
    this.drawRect(ctx, cx - 7, baseY - 18, 14, 3, colors.accent);

    // Arms
    this.drawRect(ctx, cx - 10, baseY - 30, 4, 14, colors.skin);
    // Right arm raised with weapon
    this.drawRect(ctx, cx + 8, baseY - 36, 4, 12, colors.skin);

    // Head
    this.drawRect(ctx, cx - 5 + bodyLean, baseY - 44, 10, 12, colors.skin);

    // Hair/helmet
    this.drawRect(ctx, cx - 6 + bodyLean, baseY - 46, 12, 5, colors.hair);

    // Angry eyes
    this.drawRect(ctx, cx - 3 + bodyLean, baseY - 39, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1 + bodyLean, baseY - 39, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 3 + bodyLean, baseY - 39, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2 + bodyLean, baseY - 39, 1, 1, colors.pupils);

    // Mouth (yelling)
    this.drawRect(ctx, cx - 2 + bodyLean, baseY - 35, 4, 2, colors.outline);
    this.drawRect(ctx, cx - 1 + bodyLean, baseY - 35, 2, 1, colors.skin);

    // Shoulders
    this.drawRect(ctx, cx - 11, baseY - 32, 5, 4, colors.secondary);
    this.drawRect(ctx, cx + 6, baseY - 32, 5, 4, colors.secondary);

    // Weapon (club) - swinging motion
    const weaponX = cx + 6 + (attackProgress * 12);
    const weaponY = baseY - 44 + (attackProgress * 20);
    
    // Weapon handle
    this.drawRect(ctx, weaponX, weaponY, 3, 16, colors.weaponHandle);
    
    // Weapon head (mace)
    this.drawRect(ctx, weaponX - 2, weaponY - 4, 7, 8, colors.weapon);
    this.drawRect(ctx, weaponX - 1, weaponY - 3, 5, 6, colors.weaponHighlight);
    
    // Impact effect on last frame
    if (frame >= 3) {
      // Motion lines
      this.drawRect(ctx, weaponX + 8, weaponY + 4, 6, 1, colors.accent);
      this.drawRect(ctx, weaponX + 10, weaponY + 6, 4, 1, colors.accent);
      this.drawRect(ctx, weaponX + 8, weaponY + 8, 6, 1, colors.accent);
    }
  }

  /**
   * Draw melee enemy death pose
   */
  drawMeleeEnemyDeath(ctx, cx, baseY, frame, colors) {
    // Death animation - falling backwards
    const fallProgress = frame / 5; // 0 to 1
    const rotation = fallProgress * 90; // Degrees (simulated with offsets)
    const fallX = fallProgress * 12;
    const fallY = fallProgress * 8;
    const fadeOut = frame >= 4 ? 1 - ((frame - 4) / 2) : 1;

    // Apply fade effect through lighter colors
    const bodyColor = frame >= 4 ? colors.primaryLight : colors.primary;

    // Shadow/outline (distorted as falling)
    this.drawRect(ctx, cx - 8 + fallX, baseY - 44 + fallY, 16, 44, colors.outline);

    // Legs (crumpling)
    this.drawRect(ctx, cx - 7 + fallX, baseY - 12 + fallY, 5, 12, colors.secondaryDark);
    this.drawRect(ctx, cx + 2 + fallX, baseY - 10 + fallY, 5, 10, colors.secondaryDark);

    // Body/torso (falling back)
    const bodyTilt = Math.floor(fallProgress * 4);
    this.drawRect(ctx, cx - 7 + fallX - bodyTilt, baseY - 28 + fallY, 14 + bodyTilt, 16, bodyColor);

    // Belt
    this.drawRect(ctx, cx - 7 + fallX, baseY - 16 + fallY, 14, 3, colors.accent);

    // Arms (flailing then limp)
    if (frame < 3) {
      // Arms up in defense
      this.drawRect(ctx, cx - 12 + fallX, baseY - 34 + fallY, 4, 10, colors.skin);
      this.drawRect(ctx, cx + 8 + fallX, baseY - 34 + fallY, 4, 10, colors.skin);
    } else {
      // Arms limp
      this.drawRect(ctx, cx - 10 + fallX, baseY - 24 + fallY, 4, 8, colors.skin);
      this.drawRect(ctx, cx + 6 + fallX, baseY - 22 + fallY, 4, 8, colors.skin);
    }

    // Head (tilting back)
    const headTilt = Math.floor(fallProgress * 3);
    this.drawRect(ctx, cx - 5 + fallX + headTilt, baseY - 40 + fallY, 10, 12, colors.skin);

    // Hair/helmet
    this.drawRect(ctx, cx - 6 + fallX + headTilt, baseY - 42 + fallY, 12, 5, colors.hair);

    // Eyes (X eyes on death)
    if (frame >= 2) {
      // X eyes
      this.drawLine(ctx, cx - 4 + fallX + headTilt, baseY - 37 + fallY, 
                    cx - 2 + fallX + headTilt, baseY - 35 + fallY, colors.outline);
      this.drawLine(ctx, cx - 2 + fallX + headTilt, baseY - 37 + fallY, 
                    cx - 4 + fallX + headTilt, baseY - 35 + fallY, colors.outline);
      this.drawLine(ctx, cx + 2 + fallX + headTilt, baseY - 37 + fallY, 
                    cx + 4 + fallX + headTilt, baseY - 35 + fallY, colors.outline);
      this.drawLine(ctx, cx + 4 + fallX + headTilt, baseY - 37 + fallY, 
                    cx + 2 + fallX + headTilt, baseY - 35 + fallY, colors.outline);
    } else {
      // Normal eyes (shocked)
      this.drawRect(ctx, cx - 3 + fallX + headTilt, baseY - 38 + fallY, 2, 3, colors.eyes);
      this.drawRect(ctx, cx + 1 + fallX + headTilt, baseY - 38 + fallY, 2, 3, colors.eyes);
    }

    // Weapon (dropped)
    if (frame >= 2) {
      this.drawRect(ctx, cx + 14 + fallX, baseY - 6 + fallY, 3, 14, colors.weaponHandle);
      this.drawRect(ctx, cx + 13 + fallX, baseY - 10 + fallY, 5, 6, colors.weapon);
    } else {
      // Still holding weapon
      this.drawRect(ctx, cx + 10 + fallX, baseY - 36 + fallY, 3, 16, colors.weaponHandle);
      this.drawRect(ctx, cx + 9 + fallX, baseY - 40 + fallY, 5, 6, colors.weapon);
    }

    // Death effect particles (last frames)
    if (frame >= 4) {
      // Small particles floating up
      this.drawRect(ctx, cx - 10 + fallX, baseY - 48 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx + 8 + fallX, baseY - 50 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx + fallX, baseY - 52 + fallY, 2, 2, colors.primaryLight);
    }
  }

  /**
   * Generate all melee enemy sprite sheets
   */
  generateMeleeEnemySprites() {
    const frameWidth = 32;
    const frameHeight = 48;

    // Idle animation - 4 frames
    const idleFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawMeleeEnemyFrame(frameCtx, i, 'idle', frameWidth, frameHeight);
      idleFrames.push(frameCanvas);
    }
    const idleSheet = this.createSpriteSheetCanvas(idleFrames, frameWidth, frameHeight);
    this.registerTexture('melee_enemy_idle', idleSheet, frameWidth, frameHeight);

    // Walk animation - 6 frames
    const walkFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawMeleeEnemyFrame(frameCtx, i, 'walk', frameWidth, frameHeight);
      walkFrames.push(frameCanvas);
    }
    const walkSheet = this.createSpriteSheetCanvas(walkFrames, frameWidth, frameHeight);
    this.registerTexture('melee_enemy_walk', walkSheet, frameWidth, frameHeight);

    // Attack animation - 5 frames
    const attackFrames = [];
    for (let i = 0; i < 5; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawMeleeEnemyFrame(frameCtx, i, 'attack', frameWidth, frameHeight);
      attackFrames.push(frameCanvas);
    }
    const attackSheet = this.createSpriteSheetCanvas(attackFrames, frameWidth, frameHeight);
    this.registerTexture('melee_enemy_attack', attackSheet, frameWidth, frameHeight);

    // Death animation - 6 frames
    const deathFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawMeleeEnemyFrame(frameCtx, i, 'death', frameWidth, frameHeight);
      deathFrames.push(frameCanvas);
    }
    const deathSheet = this.createSpriteSheetCanvas(deathFrames, frameWidth, frameHeight);
    this.registerTexture('melee_enemy_death', deathSheet, frameWidth, frameHeight);
  }

  // ============================================
  // PLAYER SPRITE GENERATION (Ryu Hayabusa)
  // ============================================

  /**
   * Draw a single player frame
   */
  drawPlayerFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.player;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    // Clear canvas
    ctx.clearRect(0, 0, frameWidth, frameHeight);

    switch (pose) {
      case 'idle':
        this.drawPlayerIdle(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'run':
        this.drawPlayerRun(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'jump':
        this.drawPlayerJump(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'attack':
        this.drawPlayerAttack(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'death':
        this.drawPlayerDeath(ctx, cx, baseY, frameIndex, colors);
        break;
    }
  }

  /**
   * Draw player idle pose - classic ninja stance
   */
  drawPlayerIdle(ctx, cx, baseY, frame, colors) {
    // Breathing animation
    const breathOffset = Math.sin(frame * Math.PI / 2) * 0.5;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 44, 14, 44, colors.outline);

    // Legs (dark ninja pants)
    this.drawRect(ctx, cx - 6, baseY - 16, 5, 16, colors.primaryDark);
    this.drawRect(ctx, cx + 1, baseY - 16, 5, 16, colors.primaryDark);
    
    // Leg wraps
    this.drawRect(ctx, cx - 5, baseY - 10, 3, 2, colors.secondary);
    this.drawRect(ctx, cx + 2, baseY - 10, 3, 2, colors.secondary);

    // Ninja boots
    this.drawRect(ctx, cx - 7, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx - 6, baseY - 3, 4, 2, colors.secondaryDark);
    this.drawRect(ctx, cx + 1, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx + 2, baseY - 3, 4, 2, colors.secondaryDark);

    // Body/torso (ninja suit)
    this.drawRect(ctx, cx - 6, baseY - 32 + breathOffset, 12, 18, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 30 + breathOffset, 8, 14, colors.primaryLight);

    // Belt/sash (red accent)
    this.drawRect(ctx, cx - 6, baseY - 18, 12, 3, colors.accent);
    this.drawRect(ctx, cx - 1, baseY - 19, 2, 4, colors.accentLight);

    // Arms (sleeves)
    this.drawRect(ctx, cx - 9, baseY - 30 + breathOffset, 4, 12, colors.primary);
    this.drawRect(ctx, cx + 5, baseY - 30 + breathOffset, 4, 12, colors.primary);
    
    // Hands (wrapped)
    this.drawRect(ctx, cx - 8, baseY - 20 + breathOffset, 3, 3, colors.skin);
    this.drawRect(ctx, cx + 5, baseY - 20 + breathOffset, 3, 3, colors.skin);

    // Head
    this.drawRect(ctx, cx - 4, baseY - 42 + breathOffset, 8, 10, colors.skin);
    this.drawRect(ctx, cx - 3, baseY - 41 + breathOffset, 6, 2, colors.skinHighlight);

    // Ninja headband (red)
    this.drawRect(ctx, cx - 5, baseY - 44 + breathOffset, 10, 4, colors.accent);
    this.drawRect(ctx, cx - 4, baseY - 43 + breathOffset, 8, 2, colors.accentLight);
    
    // Headband tails
    this.drawRect(ctx, cx + 5, baseY - 44 + breathOffset, 4, 2, colors.accent);
    this.drawRect(ctx, cx + 7, baseY - 42 + breathOffset, 3, 2, colors.accent);
    this.drawRect(ctx, cx + 8, baseY - 40 + breathOffset, 2, 2, colors.accent);

    // Eyes (determined ninja)
    this.drawRect(ctx, cx - 3, baseY - 38 + breathOffset, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 38 + breathOffset, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2, baseY - 38 + breathOffset, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 38 + breathOffset, 1, 1, colors.pupils);

    // Shoulders (padded)
    this.drawRect(ctx, cx - 10, baseY - 32 + breathOffset, 5, 4, colors.primaryDark);
    this.drawRect(ctx, cx + 5, baseY - 32 + breathOffset, 5, 4, colors.primaryDark);

    // Sword on back (sheathed)
    this.drawRect(ctx, cx - 8, baseY - 44 + breathOffset, 2, 30, colors.swordGuard);
    this.drawRect(ctx, cx - 8, baseY - 46 + breathOffset, 2, 4, colors.sword);
    this.drawRect(ctx, cx - 8, baseY - 48 + breathOffset, 2, 2, colors.swordHighlight);
  }

  /**
   * Draw player run pose
   */
  drawPlayerRun(ctx, cx, baseY, frame, colors) {
    // Running cycle
    const legPhase = frame % 8;
    const leftLegOffset = Math.sin(legPhase * Math.PI / 4) * 4;
    const rightLegOffset = Math.sin((legPhase + 4) * Math.PI / 4) * 4;
    const bodyBob = Math.abs(Math.sin(legPhase * Math.PI / 4)) * 1.5;
    const armSwing = Math.sin(legPhase * Math.PI / 4) * 3;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 44, 14, 44, colors.outline);

    // Legs (animated running)
    this.drawRect(ctx, cx - 6 + leftLegOffset, baseY - 16, 5, 16, colors.primaryDark);
    this.drawRect(ctx, cx + 1 + rightLegOffset, baseY - 16, 5, 16, colors.primaryDark);
    
    // Leg wraps
    this.drawRect(ctx, cx - 5 + leftLegOffset, baseY - 10, 3, 2, colors.secondary);
    this.drawRect(ctx, cx + 2 + rightLegOffset, baseY - 10, 3, 2, colors.secondary);

    // Ninja boots
    this.drawRect(ctx, cx - 7 + leftLegOffset, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx + 1 + rightLegOffset, baseY - 4, 6, 4, colors.outline);

    // Body/torso (leaning forward)
    this.drawRect(ctx, cx - 6, baseY - 32 + bodyBob, 12, 18, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 30 + bodyBob, 8, 14, colors.primaryLight);

    // Belt/sash
    this.drawRect(ctx, cx - 6, baseY - 18, 12, 3, colors.accent);

    // Arms (swinging)
    this.drawRect(ctx, cx - 9, baseY - 30 + bodyBob + armSwing, 4, 12, colors.primary);
    this.drawRect(ctx, cx + 5, baseY - 30 + bodyBob - armSwing, 4, 12, colors.primary);
    this.drawRect(ctx, cx - 8, baseY - 20 + bodyBob + armSwing, 3, 3, colors.skin);
    this.drawRect(ctx, cx + 5, baseY - 20 + bodyBob - armSwing, 3, 3, colors.skin);

    // Head
    this.drawRect(ctx, cx - 4, baseY - 42 + bodyBob, 8, 10, colors.skin);

    // Ninja headband (flowing)
    this.drawRect(ctx, cx - 5, baseY - 44 + bodyBob, 10, 4, colors.accent);
    this.drawRect(ctx, cx - 4, baseY - 43 + bodyBob, 8, 2, colors.accentLight);
    
    // Headband tails (flowing back)
    const tailOffset = Math.sin(legPhase * Math.PI / 4) * 2;
    this.drawRect(ctx, cx + 5, baseY - 44 + bodyBob, 4, 2, colors.accent);
    this.drawRect(ctx, cx + 7 + tailOffset, baseY - 42 + bodyBob, 4, 2, colors.accent);
    this.drawRect(ctx, cx + 9 + tailOffset * 1.5, baseY - 40 + bodyBob, 3, 2, colors.accent);

    // Eyes
    this.drawRect(ctx, cx - 3, baseY - 38 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 38 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2, baseY - 38 + bodyBob, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 38 + bodyBob, 1, 1, colors.pupils);

    // Shoulders
    this.drawRect(ctx, cx - 10, baseY - 32 + bodyBob, 5, 4, colors.primaryDark);
    this.drawRect(ctx, cx + 5, baseY - 32 + bodyBob, 5, 4, colors.primaryDark);

    // Sword on back (slight bounce)
    this.drawRect(ctx, cx - 8, baseY - 44 + bodyBob, 2, 30, colors.swordGuard);
    this.drawRect(ctx, cx - 8, baseY - 48 + bodyBob, 2, 6, colors.sword);
  }

  /**
   * Draw player jump pose
   */
  drawPlayerJump(ctx, cx, baseY, frame, colors) {
    // Jump animation - tucked or extended
    const jumpPhase = frame; // 0 = launch, 1 = peak, 2 = falling
    const bodyTuck = jumpPhase === 1 ? 2 : 0;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 44 + bodyTuck, 14, 44 - bodyTuck, colors.outline);

    // Legs (tucked during jump)
    if (jumpPhase === 1) {
      // Tucked legs
      this.drawRect(ctx, cx - 8, baseY - 14, 6, 10, colors.primaryDark);
      this.drawRect(ctx, cx + 2, baseY - 14, 6, 10, colors.primaryDark);
      // Boots
      this.drawRect(ctx, cx - 9, baseY - 8, 5, 4, colors.outline);
      this.drawRect(ctx, cx + 4, baseY - 8, 5, 4, colors.outline);
    } else {
      // Extended legs
      this.drawRect(ctx, cx - 6, baseY - 16, 5, 16, colors.primaryDark);
      this.drawRect(ctx, cx + 1, baseY - 16, 5, 16, colors.primaryDark);
      // Boots
      this.drawRect(ctx, cx - 7, baseY - 4, 6, 4, colors.outline);
      this.drawRect(ctx, cx + 1, baseY - 4, 6, 4, colors.outline);
    }

    // Body/torso
    this.drawRect(ctx, cx - 6, baseY - 32 + bodyTuck, 12, 18, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 30 + bodyTuck, 8, 14, colors.primaryLight);

    // Belt/sash
    this.drawRect(ctx, cx - 6, baseY - 18 + bodyTuck, 12, 3, colors.accent);

    // Arms (raised or spread)
    if (jumpPhase === 0) {
      // Arms up for launch
      this.drawRect(ctx, cx - 10, baseY - 36 + bodyTuck, 4, 10, colors.primary);
      this.drawRect(ctx, cx + 6, baseY - 36 + bodyTuck, 4, 10, colors.primary);
      this.drawRect(ctx, cx - 9, baseY - 38 + bodyTuck, 3, 3, colors.skin);
      this.drawRect(ctx, cx + 6, baseY - 38 + bodyTuck, 3, 3, colors.skin);
    } else {
      // Arms at sides
      this.drawRect(ctx, cx - 9, baseY - 30 + bodyTuck, 4, 12, colors.primary);
      this.drawRect(ctx, cx + 5, baseY - 30 + bodyTuck, 4, 12, colors.primary);
      this.drawRect(ctx, cx - 8, baseY - 20 + bodyTuck, 3, 3, colors.skin);
      this.drawRect(ctx, cx + 5, baseY - 20 + bodyTuck, 3, 3, colors.skin);
    }

    // Head
    this.drawRect(ctx, cx - 4, baseY - 42 + bodyTuck, 8, 10, colors.skin);

    // Ninja headband (flowing upward)
    this.drawRect(ctx, cx - 5, baseY - 44 + bodyTuck, 10, 4, colors.accent);
    this.drawRect(ctx, cx - 4, baseY - 43 + bodyTuck, 8, 2, colors.accentLight);
    
    // Headband tails (blowing up)
    this.drawRect(ctx, cx + 5, baseY - 46 + bodyTuck, 3, 2, colors.accent);
    this.drawRect(ctx, cx + 6, baseY - 48 + bodyTuck, 3, 2, colors.accent);
    this.drawRect(ctx, cx + 7, baseY - 50 + bodyTuck, 2, 2, colors.accent);

    // Eyes (determined)
    this.drawRect(ctx, cx - 3, baseY - 38 + bodyTuck, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 38 + bodyTuck, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2, baseY - 38 + bodyTuck, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 38 + bodyTuck, 1, 1, colors.pupils);

    // Sword on back
    this.drawRect(ctx, cx - 8, baseY - 44 + bodyTuck, 2, 30, colors.swordGuard);
    this.drawRect(ctx, cx - 8, baseY - 48 + bodyTuck, 2, 6, colors.sword);
  }

  /**
   * Draw player attack pose - sword slash
   */
  drawPlayerAttack(ctx, cx, baseY, frame, colors) {
    // Attack animation - 6 frames
    const attackProgress = frame / 5; // 0 to 1
    const bodyLean = attackProgress < 0.5 ? attackProgress * 6 : (1 - attackProgress) * 6;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 44, 14, 44, colors.outline);

    // Legs (braced stance)
    this.drawRect(ctx, cx - 8, baseY - 16, 6, 16, colors.primaryDark);
    this.drawRect(ctx, cx + 2, baseY - 16, 6, 16, colors.primaryDark);
    this.drawRect(ctx, cx - 9, baseY - 4, 6, 4, colors.outline);
    this.drawRect(ctx, cx + 3, baseY - 4, 6, 4, colors.outline);

    // Body/torso (leaning into attack)
    this.drawRect(ctx, cx - 6 + bodyLean, baseY - 32, 12, 18, colors.primary);
    this.drawRect(ctx, cx - 4 + bodyLean, baseY - 30, 8, 14, colors.primaryLight);

    // Belt/sash
    this.drawRect(ctx, cx - 6, baseY - 18, 12, 3, colors.accent);

    // Left arm (supporting sword)
    this.drawRect(ctx, cx - 10 + bodyLean, baseY - 30, 4, 12, colors.primary);
    this.drawRect(ctx, cx - 9 + bodyLean, baseY - 20, 3, 3, colors.skin);

    // Right arm (sword arm - extended during attack)
    const swordArmX = cx + 4 + (attackProgress * 8);
    const swordArmY = baseY - 34 - (attackProgress * 4);
    this.drawRect(ctx, swordArmX, swordArmY, 4, 10, colors.primary);
    this.drawRect(ctx, swordArmX + 1, swordArmY - 2, 3, 3, colors.skin);

    // Head
    this.drawRect(ctx, cx - 4 + bodyLean, baseY - 42, 8, 10, colors.skin);

    // Ninja headband
    this.drawRect(ctx, cx - 5 + bodyLean, baseY - 44, 10, 4, colors.accent);
    this.drawRect(ctx, cx - 4 + bodyLean, baseY - 43, 8, 2, colors.accentLight);

    // Eyes (intense)
    this.drawRect(ctx, cx - 3 + bodyLean, baseY - 38, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1 + bodyLean, baseY - 38, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2 + bodyLean, baseY - 38, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2 + bodyLean, baseY - 38, 1, 1, colors.pupils);

    // Sword (drawn and slashing)
    const swordX = cx + 8 + (attackProgress * 10);
    const swordY = baseY - 40 - (attackProgress * 8);
    
    // Sword blade
    this.drawRect(ctx, swordX, swordY, 2, 20, colors.sword);
    this.drawRect(ctx, swordX + 1, swordY, 1, 20, colors.swordHighlight);
    
    // Sword guard
    this.drawRect(ctx, swordX - 1, swordY + 18, 4, 3, colors.swordGuard);
    
    // Sword handle
    this.drawRect(ctx, swordX, swordY + 20, 2, 5, colors.swordGuard);

    // Slash effect on final frames
    if (frame >= 3) {
      // Slash trail
      const trailX = swordX + 4;
      const trailY = swordY + 10;
      this.drawRect(ctx, trailX, trailY, 8, 2, colors.swordHighlight + '80');
      this.drawRect(ctx, trailX + 4, trailY - 2, 6, 2, colors.swordHighlight + '60');
      this.drawRect(ctx, trailX + 6, trailY + 2, 4, 2, colors.swordHighlight + '40');
    }
  }

  /**
   * Draw player death pose
   */
  drawPlayerDeath(ctx, cx, baseY, frame, colors) {
    // Death animation - falling to knees then collapsing
    const deathProgress = frame / 7;
    const fallX = deathProgress * 8;
    const fallY = deathProgress * 12;
    const rotation = deathProgress * 30;

    // Shadow/outline (distorted)
    this.drawRect(ctx, cx - 7 + fallX, baseY - 44 + fallY, 14, 44, colors.outline);

    // Legs (crumpling)
    if (frame < 4) {
      // Kneeling
      this.drawRect(ctx, cx - 8 + fallX, baseY - 10 + fallY, 6, 10, colors.primaryDark);
      this.drawRect(ctx, cx + 2 + fallX, baseY - 8 + fallY, 6, 8, colors.primaryDark);
    } else {
      // Lying down
      this.drawRect(ctx, cx - 6 + fallX, baseY - 6 + fallY, 12, 6, colors.primaryDark);
    }

    // Body/torso
    const bodyTilt = Math.floor(deathProgress * 4);
    if (frame < 5) {
      this.drawRect(ctx, cx - 6 + fallX - bodyTilt, baseY - 28 + fallY, 12 + bodyTilt, 18, colors.primary);
    } else {
      // Collapsed
      this.drawRect(ctx, cx - 8 + fallX, baseY - 20 + fallY, 16, 14, colors.primary);
    }

    // Belt/sash
    this.drawRect(ctx, cx - 6 + fallX, baseY - 16 + fallY, 12, 3, colors.accent);

    // Arms (limp)
    if (frame < 3) {
      // Arms up defensively
      this.drawRect(ctx, cx - 12 + fallX, baseY - 34 + fallY, 4, 10, colors.primary);
      this.drawRect(ctx, cx + 8 + fallX, baseY - 34 + fallY, 4, 10, colors.primary);
    } else {
      // Arms limp
      this.drawRect(ctx, cx - 10 + fallX, baseY - 22 + fallY, 4, 8, colors.primary);
      this.drawRect(ctx, cx + 6 + fallX, baseY - 20 + fallY, 4, 8, colors.primary);
    }

    // Head (tilting back)
    const headTilt = Math.floor(deathProgress * 3);
    if (frame < 6) {
      this.drawRect(ctx, cx - 4 + fallX + headTilt, baseY - 38 + fallY, 8, 10, colors.skin);
    } else {
      // Head down
      this.drawRect(ctx, cx - 4 + fallX, baseY - 26 + fallY, 8, 10, colors.skin);
    }

    // Ninja headband
    this.drawRect(ctx, cx - 5 + fallX + headTilt, baseY - 40 + fallY, 10, 4, colors.accent);

    // Eyes (closing or X)
    if (frame >= 4) {
      // X eyes
      this.drawLine(ctx, cx - 4 + fallX + headTilt, baseY - 35 + fallY,
                    cx - 2 + fallX + headTilt, baseY - 33 + fallY, colors.outline);
      this.drawLine(ctx, cx - 2 + fallX + headTilt, baseY - 35 + fallY,
                    cx - 4 + fallX + headTilt, baseY - 33 + fallY, colors.outline);
      this.drawLine(ctx, cx + 1 + fallX + headTilt, baseY - 35 + fallY,
                    cx + 3 + fallX + headTilt, baseY - 33 + fallY, colors.outline);
      this.drawLine(ctx, cx + 3 + fallX + headTilt, baseY - 35 + fallY,
                    cx + 1 + fallX + headTilt, baseY - 33 + fallY, colors.outline);
    } else {
      // Eyes closing
      this.drawRect(ctx, cx - 3 + fallX + headTilt, baseY - 36 + fallY, 2, 1, colors.eyes);
      this.drawRect(ctx, cx + 1 + fallX + headTilt, baseY - 36 + fallY, 2, 1, colors.eyes);
    }

    // Sword (dropped)
    if (frame >= 3) {
      this.drawRect(ctx, cx + 14 + fallX, baseY - 8 + fallY, 2, 18, colors.sword);
      this.drawRect(ctx, cx + 13 + fallX, baseY - 10 + fallY, 4, 3, colors.swordGuard);
    }

    // Death particles
    if (frame >= 5) {
      this.drawRect(ctx, cx - 10 + fallX, baseY - 44 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx + 8 + fallX, baseY - 46 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx + fallX, baseY - 48 + fallY, 2, 2, colors.primaryLight);
    }
  }

  /**
   * Generate all player sprite sheets
   */
  generatePlayerSprites() {
    const frameWidth = 32;
    const frameHeight = 48;

    // Idle animation - 4 frames
    const idleFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawPlayerFrame(frameCtx, i, 'idle', frameWidth, frameHeight);
      idleFrames.push(frameCanvas);
    }
    const idleSheet = this.createSpriteSheetCanvas(idleFrames, frameWidth, frameHeight);
    this.registerTexture('player_idle', idleSheet, frameWidth, frameHeight);

    // Run animation - 8 frames
    const runFrames = [];
    for (let i = 0; i < 8; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawPlayerFrame(frameCtx, i, 'run', frameWidth, frameHeight);
      runFrames.push(frameCanvas);
    }
    const runSheet = this.createSpriteSheetCanvas(runFrames, frameWidth, frameHeight);
    this.registerTexture('player_run', runSheet, frameWidth, frameHeight);

    // Jump animation - 3 frames
    const jumpFrames = [];
    for (let i = 0; i < 3; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawPlayerFrame(frameCtx, i, 'jump', frameWidth, frameHeight);
      jumpFrames.push(frameCanvas);
    }
    const jumpSheet = this.createSpriteSheetCanvas(jumpFrames, frameWidth, frameHeight);
    this.registerTexture('player_jump', jumpSheet, frameWidth, frameHeight);

    // Attack animation - 6 frames
    const attackFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawPlayerFrame(frameCtx, i, 'attack', frameWidth, frameHeight);
      attackFrames.push(frameCanvas);
    }
    const attackSheet = this.createSpriteSheetCanvas(attackFrames, frameWidth, frameHeight);
    this.registerTexture('player_attack', attackSheet, frameWidth, frameHeight);

    // Death animation - 8 frames
    const deathFrames = [];
    for (let i = 0; i < 8; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawPlayerFrame(frameCtx, i, 'death', frameWidth, frameHeight);
      deathFrames.push(frameCanvas);
    }
    const deathSheet = this.createSpriteSheetCanvas(deathFrames, frameWidth, frameHeight);
    this.registerTexture('player_death', deathSheet, frameWidth, frameHeight);

    console.log('Player sprites generated');
  }

  // ============================================
  // RANGED ENEMY SPRITE GENERATION
  // ============================================

  /**
   * Draw a single ranged enemy frame
   */
  drawRangedEnemyFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.rangedEnemy;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    // Clear canvas
    ctx.clearRect(0, 0, frameWidth, frameHeight);

    switch (pose) {
      case 'idle':
        this.drawRangedEnemyIdle(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'walk':
        this.drawRangedEnemyWalk(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'shoot':
        this.drawRangedEnemyShoot(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'death':
        this.drawRangedEnemyDeath(ctx, cx, baseY, frameIndex, colors);
        break;
    }
  }

  /**
   * Draw ranged enemy idle pose - mystical mage with staff
   */
  drawRangedEnemyIdle(ctx, cx, baseY, frame, colors) {
    // Magical floating animation
    const floatOffset = Math.sin(frame * Math.PI / 2) * 2;
    const magicPulse = Math.sin(frame * Math.PI) * 0.5 + 0.5;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 46, 14, 46, colors.outline);

    // Robe bottom (long flowing robe)
    this.drawRect(ctx, cx - 8, baseY - 20 + floatOffset, 16, 20, colors.primaryDark);
    this.drawRect(ctx, cx - 6, baseY - 18 + floatOffset, 12, 16, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 16 + floatOffset, 8, 12, colors.primaryLight);

    // Robe belt/sash
    this.drawRect(ctx, cx - 7, baseY - 24 + floatOffset, 14, 3, colors.secondary);
    this.drawRect(ctx, cx - 1, baseY - 24 + floatOffset, 2, 3, colors.accent);

    // Legs (mostly hidden by robe)
    this.drawRect(ctx, cx - 5, baseY - 6 + floatOffset, 4, 6, colors.secondaryDark);
    this.drawRect(ctx, cx + 1, baseY - 6 + floatOffset, 4, 6, colors.secondaryDark);

    // Body/torso
    this.drawRect(ctx, cx - 6, baseY - 36 + floatOffset, 12, 14, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 34 + floatOffset, 8, 10, colors.primaryLight);

    // Arms (flowing sleeves)
    this.drawRect(ctx, cx - 10, baseY - 34 + floatOffset, 5, 12, colors.primaryDark);
    this.drawRect(ctx, cx + 5, baseY - 34 + floatOffset, 5, 12, colors.primaryDark);
    // Hands
    this.drawRect(ctx, cx - 9, baseY - 24 + floatOffset, 3, 3, colors.skin);
    this.drawRect(ctx, cx + 6, baseY - 24 + floatOffset, 3, 3, colors.skin);

    // Hood
    this.drawRect(ctx, cx - 7, baseY - 48 + floatOffset, 14, 14, colors.primaryDark);
    this.drawRect(ctx, cx - 5, baseY - 46 + floatOffset, 10, 10, colors.primary);
    
    // Hood shadow/depth
    this.drawRect(ctx, cx - 4, baseY - 40 + floatOffset, 8, 6, colors.primaryDark);

    // Face (partially shadowed by hood)
    this.drawRect(ctx, cx - 4, baseY - 42 + floatOffset, 8, 8, colors.skin);
    this.drawRect(ctx, cx - 3, baseY - 41 + floatOffset, 6, 4, colors.skinHighlight);

    // Eyes (glowing magical purple)
    this.drawRect(ctx, cx - 3, baseY - 40 + floatOffset, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 40 + floatOffset, 2, 2, colors.eyes);
    // Eye glow effect
    this.drawRect(ctx, cx - 4, baseY - 41 + floatOffset, 4, 4, colors.eyeGlow + '40');
    this.drawRect(ctx, cx, baseY - 41 + floatOffset, 4, 4, colors.eyeGlow + '40');
    // Pupils
    this.drawRect(ctx, cx - 2, baseY - 39 + floatOffset, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 39 + floatOffset, 1, 1, colors.pupils);

    // Staff (left hand)
    this.drawRect(ctx, cx - 12, baseY - 48 + floatOffset, 2, 40, colors.weapon);
    this.drawRect(ctx, cx - 12, baseY - 48 + floatOffset, 1, 40, colors.weaponHighlight);
    // Staff gem (glowing)
    this.drawRect(ctx, cx - 14, baseY - 50 + floatOffset, 6, 6, colors.weaponGem);
    this.drawRect(ctx, cx - 13, baseY - 49 + floatOffset, 4, 4, colors.accent);
    this.drawRect(ctx, cx - 12, baseY - 48 + floatOffset, 2, 2, colors.accentLight);
    // Gem glow
    this.drawRect(ctx, cx - 16, baseY - 52 + floatOffset, 10, 10, colors.accent + '30');

    // Magic aura particles
    if (frame % 2 === 0) {
      this.drawRect(ctx, cx - 16, baseY - 30 + floatOffset, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx + 14, baseY - 36 + floatOffset, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx + 12, baseY - 20 + floatOffset, 2, 2, colors.accent + '60');
    } else {
      this.drawRect(ctx, cx - 14, baseY - 26 + floatOffset, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx + 16, baseY - 32 + floatOffset, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx - 10, baseY - 18 + floatOffset, 2, 2, colors.accent + '60');
    }
  }

  /**
   * Draw ranged enemy walk pose
   */
  drawRangedEnemyWalk(ctx, cx, baseY, frame, colors) {
    // Walking cycle with robe sway
    const legPhase = frame % 6;
    const leftLegOffset = Math.sin(legPhase * Math.PI / 3) * 2;
    const rightLegOffset = Math.sin((legPhase + 3) * Math.PI / 3) * 2;
    const bodyBob = Math.abs(Math.sin(legPhase * Math.PI / 3)) * 1;
    const robeSway = Math.sin(legPhase * Math.PI / 3) * 1;

    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 46, 14, 46, colors.outline);

    // Robe bottom (swaying with movement)
    this.drawRect(ctx, cx - 8 + robeSway, baseY - 20 + bodyBob, 16, 20, colors.primaryDark);
    this.drawRect(ctx, cx - 6 + robeSway, baseY - 18 + bodyBob, 12, 16, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 16 + bodyBob, 8, 12, colors.primaryLight);

    // Robe belt/sash
    this.drawRect(ctx, cx - 7, baseY - 24 + bodyBob, 14, 3, colors.secondary);
    this.drawRect(ctx, cx - 1, baseY - 24 + bodyBob, 2, 3, colors.accent);

    // Legs (animated walking, mostly hidden)
    this.drawRect(ctx, cx - 5 + leftLegOffset, baseY - 6 + bodyBob, 4, 6, colors.secondaryDark);
    this.drawRect(ctx, cx + 1 + rightLegOffset, baseY - 6 + bodyBob, 4, 6, colors.secondaryDark);

    // Body/torso
    this.drawRect(ctx, cx - 6, baseY - 36 + bodyBob, 12, 14, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 34 + bodyBob, 8, 10, colors.primaryLight);

    // Arms (swinging with staff)
    const armSwing = Math.sin(legPhase * Math.PI / 3) * 2;
    this.drawRect(ctx, cx - 10, baseY - 34 + bodyBob + armSwing, 5, 12, colors.primaryDark);
    this.drawRect(ctx, cx + 5, baseY - 34 + bodyBob - armSwing, 5, 12, colors.primaryDark);
    // Hands
    this.drawRect(ctx, cx - 9, baseY - 24 + bodyBob + armSwing, 3, 3, colors.skin);
    this.drawRect(ctx, cx + 6, baseY - 24 + bodyBob - armSwing, 3, 3, colors.skin);

    // Hood
    this.drawRect(ctx, cx - 7, baseY - 48 + bodyBob, 14, 14, colors.primaryDark);
    this.drawRect(ctx, cx - 5, baseY - 46 + bodyBob, 10, 10, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 40 + bodyBob, 8, 6, colors.primaryDark);

    // Face
    this.drawRect(ctx, cx - 4, baseY - 42 + bodyBob, 8, 8, colors.skin);

    // Eyes (glowing)
    this.drawRect(ctx, cx - 3, baseY - 40 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 40 + bodyBob, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2, baseY - 39 + bodyBob, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 39 + bodyBob, 1, 1, colors.pupils);

    // Staff (swinging slightly with walk)
    const staffSwing = Math.sin(legPhase * Math.PI / 3) * 1;
    this.drawRect(ctx, cx - 12 + staffSwing, baseY - 48 + bodyBob, 2, 40, colors.weapon);
    this.drawRect(ctx, cx - 12 + staffSwing, baseY - 48 + bodyBob, 1, 40, colors.weaponHighlight);
    // Staff gem
    this.drawRect(ctx, cx - 14 + staffSwing, baseY - 50 + bodyBob, 6, 6, colors.weaponGem);
    this.drawRect(ctx, cx - 13 + staffSwing, baseY - 49 + bodyBob, 4, 4, colors.accent);
    this.drawRect(ctx, cx - 12 + staffSwing, baseY - 48 + bodyBob, 2, 2, colors.accentLight);
  }

  /**
   * Draw ranged enemy shoot pose - casting spell
   */
  drawRangedEnemyShoot(ctx, cx, baseY, frame, colors) {
    // Shooting animation - hand raised, casting spell
    const castProgress = frame / 4; // 0 to 1
    const handRaise = castProgress * 10;
    const bodyLean = castProgress < 0.5 ? castProgress * 2 : (1 - castProgress) * 2;
    const magicBuild = castProgress;
    
    // Shadow/outline
    this.drawRect(ctx, cx - 7, baseY - 46, 14, 46, colors.outline);

    // Robe bottom
    this.drawRect(ctx, cx - 8, baseY - 20, 16, 20, colors.primaryDark);
    this.drawRect(ctx, cx - 6, baseY - 18, 12, 16, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 16, 8, 12, colors.primaryLight);

    // Robe belt/sash
    this.drawRect(ctx, cx - 7, baseY - 24, 14, 3, colors.secondary);
    this.drawRect(ctx, cx - 1, baseY - 24, 2, 3, colors.accent);

    // Legs (braced)
    this.drawRect(ctx, cx - 6, baseY - 6, 5, 6, colors.secondaryDark);
    this.drawRect(ctx, cx + 1, baseY - 6, 5, 6, colors.secondaryDark);

    // Body/torso (leaning back slightly)
    this.drawRect(ctx, cx - 6 - bodyLean, baseY - 36, 12, 14, colors.primary);
    this.drawRect(ctx, cx - 4 - bodyLean, baseY - 34, 8, 10, colors.primaryLight);

    // Left arm (holding staff)
    this.drawRect(ctx, cx - 10, baseY - 34, 5, 12, colors.primaryDark);
    this.drawRect(ctx, cx - 9, baseY - 24, 3, 3, colors.skin);

    // Right arm (raised, casting)
    const rightArmY = baseY - 34 - handRaise;
    this.drawRect(ctx, cx + 5, rightArmY, 5, 12 + handRaise, colors.primaryDark);
    this.drawRect(ctx, cx + 6, rightArmY - 3, 3, 3, colors.skin);

    // Hood
    this.drawRect(ctx, cx - 7 - bodyLean, baseY - 48, 14, 14, colors.primaryDark);
    this.drawRect(ctx, cx - 5 - bodyLean, baseY - 46, 10, 10, colors.primary);
    this.drawRect(ctx, cx - 4 - bodyLean, baseY - 40, 8, 6, colors.primaryDark);

    // Face (looking up at target)
    this.drawRect(ctx, cx - 4 - bodyLean, baseY - 42, 8, 8, colors.skin);

    // Eyes (intense glow while casting)
    const eyeGlowSize = 2 + Math.floor(magicBuild * 2);
    this.drawRect(ctx, cx - 4 - bodyLean, baseY - 41, eyeGlowSize, eyeGlowSize, colors.eyeGlow);
    this.drawRect(ctx, cx - bodyLean, baseY - 41, eyeGlowSize, eyeGlowSize, colors.eyeGlow);
    this.drawRect(ctx, cx - 3 - bodyLean, baseY - 40, 2, 2, colors.eyes);
    this.drawRect(ctx, cx + 1 - bodyLean, baseY - 40, 2, 2, colors.eyes);
    this.drawRect(ctx, cx - 2 - bodyLean, baseY - 39, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 2 - bodyLean, baseY - 39, 1, 1, colors.pupils);

    // Staff
    this.drawRect(ctx, cx - 12, baseY - 48, 2, 40, colors.weapon);
    this.drawRect(ctx, cx - 12, baseY - 48, 1, 40, colors.weaponHighlight);
    // Staff gem (glowing brighter during cast)
    const gemSize = 6 + Math.floor(magicBuild * 2);
    const gemOffset = Math.floor(magicBuild);
    this.drawRect(ctx, cx - 14 - gemOffset, baseY - 50 - gemOffset, gemSize, gemSize, colors.weaponGem);
    this.drawRect(ctx, cx - 13 - gemOffset, baseY - 49 - gemOffset, 4, 4, colors.accent);
    this.drawRect(ctx, cx - 12 - gemOffset, baseY - 48 - gemOffset, 2, 2, colors.accentLight);
    // Gem glow expanding
    this.drawRect(ctx, cx - 16 - gemOffset * 2, baseY - 52 - gemOffset * 2, 10 + gemOffset * 4, 10 + gemOffset * 4, colors.accent + '20');

    // Magic energy building in raised hand
    if (frame >= 2) {
      const magicX = cx + 7;
      const magicY = rightArmY - 5;
      const magicSize = Math.floor(magicBuild * 6);
      
      // Energy ball forming
      this.drawRect(ctx, magicX - magicSize/2, magicY - magicSize/2, magicSize, magicSize, colors.projectile + '80');
      this.drawRect(ctx, magicX - 2, magicY - 2, 4, 4, colors.projectile);
      this.drawRect(ctx, magicX - 1, magicY - 1, 2, 2, colors.projectileCore);
      
      // Energy particles
      if (frame >= 3) {
        this.drawRect(ctx, magicX - 6, magicY - 3, 2, 2, colors.projectileGlow + '60');
        this.drawRect(ctx, magicX + 4, magicY - 5, 2, 2, colors.projectileGlow + '60');
        this.drawRect(ctx, magicX - 4, magicY + 4, 2, 2, colors.projectileGlow + '60');
        this.drawRect(ctx, magicX + 5, magicY + 3, 2, 2, colors.projectileGlow + '60');
      }
    }

    // Release effect on final frame
    if (frame >= 4) {
      // Motion lines
      this.drawRect(ctx, cx + 14, rightArmY - 8, 8, 1, colors.accent);
      this.drawRect(ctx, cx + 16, rightArmY - 5, 6, 1, colors.accent);
      this.drawRect(ctx, cx + 14, rightArmY - 2, 8, 1, colors.accent);
      this.drawRect(ctx, cx + 18, rightArmY + 1, 4, 1, colors.accent);
    }
  }

  /**
   * Draw ranged enemy death pose - dissolving into magic
   */
  drawRangedEnemyDeath(ctx, cx, baseY, frame, colors) {
    // Death animation - magical dissolution
    const dissolveProgress = frame / 5; // 0 to 1
    const fadeOut = frame >= 4 ? 1 - ((frame - 4) / 2) : 1;
    const sparkleCount = Math.floor(dissolveProgress * 8);
    
    // Apply fade effect
    const bodyAlpha = Math.floor(fadeOut * 255).toString(16).padStart(2, '0');

    // Shadow/outline (fading)
    if (fadeOut > 0.3) {
      this.drawRect(ctx, cx - 7, baseY - 46, 14, 46, colors.outline + bodyAlpha);
    }

    // Robe bottom (dissolving)
    if (fadeOut > 0.4) {
      this.drawRect(ctx, cx - 8, baseY - 20, 16, 20, colors.primaryDark + bodyAlpha);
      this.drawRect(ctx, cx - 6, baseY - 18, 12, 16, colors.primary + bodyAlpha);
    } else if (fadeOut > 0.2) {
      // Partial dissolve
      this.drawRect(ctx, cx - 6, baseY - 18, 8, 12, colors.primary + '80');
      this.drawRect(ctx, cx - 4, baseY - 14, 4, 8, colors.primaryLight + '60');
    }

    // Belt
    if (fadeOut > 0.5) {
      this.drawRect(ctx, cx - 7, baseY - 24, 14, 3, colors.secondary + bodyAlpha);
    }

    // Legs (dissolving first)
    if (fadeOut > 0.6) {
      this.drawRect(ctx, cx - 5, baseY - 6, 4, 6, colors.secondaryDark + bodyAlpha);
      this.drawRect(ctx, cx + 1, baseY - 6, 4, 6, colors.secondaryDark + bodyAlpha);
    }

    // Body/torso (staggering back)
    const staggerX = dissolveProgress * 4;
    if (fadeOut > 0.3) {
      this.drawRect(ctx, cx - 6 + staggerX, baseY - 36, 12, 14, colors.primary + bodyAlpha);
    }

    // Arms (limp/falling)
    if (fadeOut > 0.4) {
      if (frame < 3) {
        // Arms up in defense
        this.drawRect(ctx, cx - 10 + staggerX, baseY - 38, 5, 10, colors.primaryDark + bodyAlpha);
        this.drawRect(ctx, cx + 5 + staggerX, baseY - 38, 5, 10, colors.primaryDark + bodyAlpha);
      } else {
        // Arms falling
        this.drawRect(ctx, cx - 10 + staggerX, baseY - 28, 5, 8, colors.primaryDark + '80');
        this.drawRect(ctx, cx + 5 + staggerX, baseY - 26, 5, 8, colors.primaryDark + '80');
      }
    }

    // Hood (partially intact longer)
    if (fadeOut > 0.5) {
      this.drawRect(ctx, cx - 7 + staggerX, baseY - 48, 14, 14, colors.primaryDark + bodyAlpha);
      this.drawRect(ctx, cx - 5 + staggerX, baseY - 46, 10, 10, colors.primary + bodyAlpha);
    }

    // Face
    if (fadeOut > 0.6) {
      this.drawRect(ctx, cx - 4 + staggerX, baseY - 42, 8, 8, colors.skin + bodyAlpha);
    }

    // Eyes (fading glow)
    if (fadeOut > 0.7) {
      // Dimming eyes
      this.drawRect(ctx, cx - 3 + staggerX, baseY - 40, 2, 2, colors.eyes + '80');
      this.drawRect(ctx, cx + 1 + staggerX, baseY - 40, 2, 2, colors.eyes + '80');
    } else if (fadeOut > 0.4) {
      // X eyes
      this.drawLine(ctx, cx - 4 + staggerX, baseY - 39, cx - 2 + staggerX, baseY - 37, colors.outline);
      this.drawLine(ctx, cx - 2 + staggerX, baseY - 39, cx - 4 + staggerX, baseY - 37, colors.outline);
      this.drawLine(ctx, cx + 1 + staggerX, baseY - 39, cx + 3 + staggerX, baseY - 37, colors.outline);
      this.drawLine(ctx, cx + 3 + staggerX, baseY - 39, cx + 1 + staggerX, baseY - 37, colors.outline);
    }

    // Staff (falling)
    if (frame >= 2) {
      const staffFall = (frame - 2) * 3;
      this.drawRect(ctx, cx + 10 + staffFall, baseY - 20 - staffFall, 2, 30, colors.weapon);
      // Gem dimming
      this.drawRect(ctx, cx + 9 + staffFall, baseY - 22 - staffFall, 4, 4, colors.weaponGem + '80');
    } else {
      // Still holding staff
      this.drawRect(ctx, cx - 12 + staggerX, baseY - 48, 2, 40, colors.weapon);
      this.drawRect(ctx, cx - 14 + staggerX, baseY - 50, 6, 6, colors.weaponGem);
    }

    // Magic dissolution particles (increasing as death progresses)
    for (let i = 0; i < sparkleCount; i++) {
      const angle = (i / sparkleCount) * Math.PI * 2 + frame;
      const distance = 10 + dissolveProgress * 20 + (i % 3) * 5;
      const px = cx + Math.cos(angle) * distance;
      const py = baseY - 30 + Math.sin(angle) * distance * 0.6;
      const particleSize = 2 + (i % 2);
      
      // Purple magic particles
      this.drawRect(ctx, px, py, particleSize, particleSize, colors.accent + '80');
    }

    // Central magic burst on death
    if (frame >= 3) {
      const burstSize = (frame - 2) * 4;
      this.drawRect(ctx, cx - burstSize/2, baseY - 30 - burstSize/2, burstSize, burstSize, colors.accent + '40');
      this.drawRect(ctx, cx - 2, baseY - 32, 4, 4, colors.projectileCore + '60');
    }

    // Final dissipation effect
    if (frame >= 5) {
      // Scattered energy wisps
      this.drawRect(ctx, cx - 15, baseY - 40, 3, 3, colors.accent + '40');
      this.drawRect(ctx, cx + 12, baseY - 35, 3, 3, colors.accent + '40');
      this.drawRect(ctx, cx - 8, baseY - 50, 2, 2, colors.projectile + '30');
      this.drawRect(ctx, cx + 5, baseY - 55, 2, 2, colors.projectile + '30');
      this.drawRect(ctx, cx, baseY - 20, 2, 2, colors.accent + '20');
    }
  }

  /**
   * Generate enemy projectile sprite
   */
  generateProjectileSprite() {
    const colors = this.colors.rangedEnemy;
    const width = 12;
    const height = 12;
    
    const canvas = this.createCanvas(width, height);
    const ctx = this.getContext(canvas);
    
    const cx = width / 2;
    const cy = height / 2;
    
    // Outer glow
    this.drawRect(ctx, 1, 1, 10, 10, colors.projectileGlow + '40');
    
    // Main projectile body
    this.drawRect(ctx, 2, 2, 8, 8, colors.projectile);
    this.drawRect(ctx, 3, 3, 6, 6, colors.projectileGlow);
    
    // Inner core
    this.drawRect(ctx, 4, 4, 4, 4, colors.projectileCore + 'CC');
    this.drawRect(ctx, 5, 5, 2, 2, colors.projectileCore);
    
    // Highlight
    this.drawRect(ctx, 3, 3, 2, 2, colors.accentLight + '80');
    
    this.registerTexture('enemy_projectile', canvas);
  }

  /**
   * Generate all ranged enemy sprite sheets
   */
  generateRangedEnemySprites() {
    const frameWidth = 32;
    const frameHeight = 48;

    // Idle animation - 4 frames
    const idleFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawRangedEnemyFrame(frameCtx, i, 'idle', frameWidth, frameHeight);
      idleFrames.push(frameCanvas);
    }
    const idleSheet = this.createSpriteSheetCanvas(idleFrames, frameWidth, frameHeight);
    this.registerTexture('ranged_enemy_idle', idleSheet, frameWidth, frameHeight);

    // Walk animation - 6 frames
    const walkFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawRangedEnemyFrame(frameCtx, i, 'walk', frameWidth, frameHeight);
      walkFrames.push(frameCanvas);
    }
    const walkSheet = this.createSpriteSheetCanvas(walkFrames, frameWidth, frameHeight);
    this.registerTexture('ranged_enemy_walk', walkSheet, frameWidth, frameHeight);

    // Shoot animation - 5 frames
    const shootFrames = [];
    for (let i = 0; i < 5; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawRangedEnemyFrame(frameCtx, i, 'shoot', frameWidth, frameHeight);
      shootFrames.push(frameCanvas);
    }
    const shootSheet = this.createSpriteSheetCanvas(shootFrames, frameWidth, frameHeight);
    this.registerTexture('ranged_enemy_shoot', shootSheet, frameWidth, frameHeight);

    // Death animation - 6 frames
    const deathFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawRangedEnemyFrame(frameCtx, i, 'death', frameWidth, frameHeight);
      deathFrames.push(frameCanvas);
    }
    const deathSheet = this.createSpriteSheetCanvas(deathFrames, frameWidth, frameHeight);
    this.registerTexture('ranged_enemy_death', deathSheet, frameWidth, frameHeight);

    // Generate projectile sprite
    this.generateProjectileSprite();
  }

  // ============================================
  // FLYING ENEMY SPRITE GENERATION
  // ============================================

  /**
   * Draw a single flying enemy frame - bat/demon creature
   */
  drawFlyingEnemyFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.flyingEnemy;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    // Clear canvas
    ctx.clearRect(0, 0, frameWidth, frameHeight);

    switch (pose) {
      case 'idle':
        this.drawFlyingEnemyIdle(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'fly':
        this.drawFlyingEnemyFly(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'dive':
        this.drawFlyingEnemyDive(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'death':
        this.drawFlyingEnemyDeath(ctx, cx, baseY, frameIndex, colors);
        break;
    }
  }

  /**
   * Draw flying enemy idle pose - hovering
   */
  drawFlyingEnemyIdle(ctx, cx, baseY, frame, colors) {
    // Hovering bob animation
    const hoverOffset = Math.sin(frame * Math.PI / 2) * 3;
    const wingFlap = Math.sin(frame * Math.PI / 2) * 2;

    // Shadow/outline
    this.drawRect(ctx, cx - 10, baseY - 40 + hoverOffset, 20, 36, colors.outline);

    // Wings (spread)
    // Left wing
    this.drawRect(ctx, cx - 18, baseY - 34 + hoverOffset + wingFlap, 10, 16, colors.secondary);
    this.drawRect(ctx, cx - 20, baseY - 30 + hoverOffset + wingFlap, 6, 10, colors.secondaryLight);
    this.drawRect(ctx, cx - 22, baseY - 28 + hoverOffset + wingFlap, 4, 6, colors.secondaryDark);
    // Wing membrane detail
    this.drawRect(ctx, cx - 16, baseY - 32 + hoverOffset + wingFlap, 6, 2, colors.secondaryDark);
    this.drawRect(ctx, cx - 18, baseY - 28 + hoverOffset + wingFlap, 4, 2, colors.secondaryDark);
    
    // Right wing
    this.drawRect(ctx, cx + 8, baseY - 34 + hoverOffset - wingFlap, 10, 16, colors.secondary);
    this.drawRect(ctx, cx + 14, baseY - 30 + hoverOffset - wingFlap, 6, 10, colors.secondaryLight);
    this.drawRect(ctx, cx + 18, baseY - 28 + hoverOffset - wingFlap, 4, 6, colors.secondaryDark);
    // Wing membrane detail
    this.drawRect(ctx, cx + 10, baseY - 32 + hoverOffset - wingFlap, 6, 2, colors.secondaryDark);
    this.drawRect(ctx, cx + 14, baseY - 28 + hoverOffset - wingFlap, 4, 2, colors.secondaryDark);

    // Body (green scaled)
    this.drawRect(ctx, cx - 8, baseY - 32 + hoverOffset, 16, 20, colors.primary);
    this.drawRect(ctx, cx - 6, baseY - 30 + hoverOffset, 12, 16, colors.primaryLight);
    
    // Belly (lighter)
    this.drawRect(ctx, cx - 4, baseY - 24 + hoverOffset, 8, 10, colors.skin);

    // Head
    this.drawRect(ctx, cx - 6, baseY - 40 + hoverOffset, 12, 10, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 38 + hoverOffset, 8, 6, colors.primaryLight);

    // Horns
    this.drawRect(ctx, cx - 6, baseY - 44 + hoverOffset, 3, 6, colors.claws);
    this.drawRect(ctx, cx + 3, baseY - 44 + hoverOffset, 3, 6, colors.claws);
    this.drawRect(ctx, cx - 5, baseY - 43 + hoverOffset, 1, 2, colors.clawsDark);
    this.drawRect(ctx, cx + 4, baseY - 43 + hoverOffset, 1, 2, colors.clawsDark);

    // Eyes (yellow, glowing)
    this.drawRect(ctx, cx - 4, baseY - 36 + hoverOffset, 3, 3, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 36 + hoverOffset, 3, 3, colors.eyes);
    this.drawRect(ctx, cx - 3, baseY - 35 + hoverOffset, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 3, baseY - 35 + hoverOffset, 1, 1, colors.pupils);

    // Mouth/fangs
    this.drawRect(ctx, cx - 2, baseY - 32 + hoverOffset, 4, 2, colors.outline);
    // Fangs
    this.drawRect(ctx, cx - 1, baseY - 32 + hoverOffset, 1, 2, '#ffffff');
    this.drawRect(ctx, cx + 1, baseY - 32 + hoverOffset, 1, 2, '#ffffff');

    // Ears (pointed)
    this.drawRect(ctx, cx - 8, baseY - 42 + hoverOffset, 3, 4, colors.primary);
    this.drawRect(ctx, cx + 5, baseY - 42 + hoverOffset, 3, 4, colors.primary);

    // Claws/talons (feet)
    this.drawRect(ctx, cx - 6, baseY - 14 + hoverOffset, 4, 4, colors.claws);
    this.drawRect(ctx, cx + 2, baseY - 14 + hoverOffset, 4, 4, colors.claws);
    this.drawRect(ctx, cx - 7, baseY - 12 + hoverOffset, 2, 2, colors.clawsDark);
    this.drawRect(ctx, cx + 5, baseY - 12 + hoverOffset, 2, 2, colors.clawsDark);

    // Tail (curved)
    this.drawRect(ctx, cx - 2, baseY - 14 + hoverOffset, 4, 6, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 10 + hoverOffset, 4, 4, colors.primary);
    this.drawRect(ctx, cx - 6, baseY - 8 + hoverOffset, 3, 3, colors.primary);
    // Tail tip (spade shape)
    this.drawRect(ctx, cx - 8, baseY - 6 + hoverOffset, 4, 4, colors.accent);
  }

  /**
   * Draw flying enemy fly pose - active flapping
   */
  drawFlyingEnemyFly(ctx, cx, baseY, frame, colors) {
    // Flapping animation - more pronounced
    const wingPhase = frame % 6;
    const hoverOffset = Math.sin(wingPhase * Math.PI / 3) * 2;
    const leftWingFlap = Math.sin(wingPhase * Math.PI / 3) * 6;
    const rightWingFlap = -Math.sin(wingPhase * Math.PI / 3) * 6;

    // Shadow/outline
    this.drawRect(ctx, cx - 10, baseY - 40 + hoverOffset, 20, 36, colors.outline);

    // Wings (active flapping)
    // Left wing
    const leftWingY = baseY - 34 + hoverOffset + leftWingFlap;
    this.drawRect(ctx, cx - 18, leftWingY, 10, 16, colors.secondary);
    this.drawRect(ctx, cx - 22, leftWingY + 2, 8, 12, colors.secondaryLight);
    this.drawRect(ctx, cx - 24, leftWingY + 4, 4, 8, colors.secondaryDark);
    // Wing membrane
    this.drawRect(ctx, cx - 16, leftWingY + 2, 6, 2, colors.secondaryDark);
    this.drawRect(ctx, cx - 20, leftWingY + 6, 4, 2, colors.secondaryDark);
    
    // Right wing
    const rightWingY = baseY - 34 + hoverOffset + rightWingFlap;
    this.drawRect(ctx, cx + 8, rightWingY, 10, 16, colors.secondary);
    this.drawRect(ctx, cx + 14, rightWingY + 2, 8, 12, colors.secondaryLight);
    this.drawRect(ctx, cx + 20, rightWingY + 4, 4, 8, colors.secondaryDark);
    // Wing membrane
    this.drawRect(ctx, cx + 10, rightWingY + 2, 6, 2, colors.secondaryDark);
    this.drawRect(ctx, cx + 16, rightWingY + 6, 4, 2, colors.secondaryDark);

    // Body
    this.drawRect(ctx, cx - 8, baseY - 32 + hoverOffset, 16, 20, colors.primary);
    this.drawRect(ctx, cx - 6, baseY - 30 + hoverOffset, 12, 16, colors.primaryLight);
    this.drawRect(ctx, cx - 4, baseY - 24 + hoverOffset, 8, 10, colors.skin);

    // Head
    this.drawRect(ctx, cx - 6, baseY - 40 + hoverOffset, 12, 10, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 38 + hoverOffset, 8, 6, colors.primaryLight);

    // Horns
    this.drawRect(ctx, cx - 6, baseY - 44 + hoverOffset, 3, 6, colors.claws);
    this.drawRect(ctx, cx + 3, baseY - 44 + hoverOffset, 3, 6, colors.claws);

    // Eyes (determined while flying)
    this.drawRect(ctx, cx - 4, baseY - 36 + hoverOffset, 3, 3, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 36 + hoverOffset, 3, 3, colors.eyes);
    this.drawRect(ctx, cx - 3, baseY - 35 + hoverOffset, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 3, baseY - 35 + hoverOffset, 1, 1, colors.pupils);

    // Mouth
    this.drawRect(ctx, cx - 2, baseY - 32 + hoverOffset, 4, 2, colors.outline);
    this.drawRect(ctx, cx - 1, baseY - 32 + hoverOffset, 1, 2, '#ffffff');
    this.drawRect(ctx, cx + 1, baseY - 32 + hoverOffset, 1, 2, '#ffffff');

    // Claws/talons (tucked during flight)
    this.drawRect(ctx, cx - 5, baseY - 16 + hoverOffset, 4, 6, colors.claws);
    this.drawRect(ctx, cx + 1, baseY - 16 + hoverOffset, 4, 6, colors.claws);

    // Tail
    const tailSway = Math.sin(wingPhase * Math.PI / 3) * 2;
    this.drawRect(ctx, cx - 2, baseY - 14 + hoverOffset, 4, 6, colors.primary);
    this.drawRect(ctx, cx - 4 + tailSway, baseY - 10 + hoverOffset, 4, 4, colors.primary);
    this.drawRect(ctx, cx - 6 + tailSway * 1.5, baseY - 8 + hoverOffset, 3, 3, colors.primary);
    this.drawRect(ctx, cx - 8 + tailSway * 2, baseY - 6 + hoverOffset, 4, 4, colors.accent);
  }

  /**
   * Draw flying enemy dive pose - diving attack
   */
  drawFlyingEnemyDive(ctx, cx, baseY, frame, colors) {
    // Diving animation - body tilted down, wings back
    const diveProgress = frame / 3;
    const bodyTilt = diveProgress * 15;

    // Shadow/outline (tilted)
    this.drawRect(ctx, cx - 10 + bodyTilt, baseY - 40, 20, 36, colors.outline);

    // Wings (tucked back for dive)
    // Left wing
    this.drawRect(ctx, cx - 14 + bodyTilt, baseY - 30, 6, 12, colors.secondary);
    this.drawRect(ctx, cx - 12 + bodyTilt, baseY - 28, 4, 8, colors.secondaryDark);
    
    // Right wing
    this.drawRect(ctx, cx + 8 + bodyTilt, baseY - 30, 6, 12, colors.secondary);
    this.drawRect(ctx, cx + 8 + bodyTilt, baseY - 28, 4, 8, colors.secondaryDark);

    // Body (tilted forward)
    this.drawRect(ctx, cx - 8 + bodyTilt, baseY - 32, 16, 20, colors.primary);
    this.drawRect(ctx, cx - 6 + bodyTilt, baseY - 30, 12, 16, colors.primaryLight);
    this.drawRect(ctx, cx - 4 + bodyTilt, baseY - 24, 8, 10, colors.skin);

    // Head (tilted down, aggressive)
    this.drawRect(ctx, cx - 6 + bodyTilt * 1.5, baseY - 40, 12, 10, colors.primary);
    this.drawRect(ctx, cx - 4 + bodyTilt * 1.5, baseY - 38, 8, 6, colors.primaryLight);

    // Horns
    this.drawRect(ctx, cx - 6 + bodyTilt * 1.5, baseY - 44, 3, 6, colors.claws);
    this.drawRect(ctx, cx + 3 + bodyTilt * 1.5, baseY - 44, 3, 6, colors.claws);

    // Eyes (fierce)
    this.drawRect(ctx, cx - 4 + bodyTilt * 1.5, baseY - 36, 3, 3, colors.eyes);
    this.drawRect(ctx, cx + 1 + bodyTilt * 1.5, baseY - 36, 3, 3, colors.eyes);
    this.drawRect(ctx, cx - 3 + bodyTilt * 1.5, baseY - 35, 1, 1, colors.pupils);
    this.drawRect(ctx, cx + 3 + bodyTilt * 1.5, baseY - 35, 1, 1, colors.pupils);

    // Mouth (open for attack)
    this.drawRect(ctx, cx - 2 + bodyTilt * 1.5, baseY - 32, 4, 3, colors.outline);
    this.drawRect(ctx, cx - 1 + bodyTilt * 1.5, baseY - 32, 1, 3, '#ffffff');
    this.drawRect(ctx, cx + 1 + bodyTilt * 1.5, baseY - 32, 1, 3, '#ffffff');
    this.drawRect(ctx, cx + bodyTilt * 1.5, baseY - 31, 2, 1, '#ff4444');

    // Claws (extended for attack)
    this.drawRect(ctx, cx - 7 + bodyTilt, baseY - 12, 5, 8, colors.claws);
    this.drawRect(ctx, cx + 2 + bodyTilt, baseY - 12, 5, 8, colors.claws);
    this.drawRect(ctx, cx - 8 + bodyTilt, baseY - 6, 3, 4, colors.clawsDark);
    this.drawRect(ctx, cx + 5 + bodyTilt, baseY - 6, 3, 4, colors.clawsDark);

    // Speed lines
    if (frame >= 2) {
      this.drawRect(ctx, cx - 20, baseY - 20, 8, 1, colors.accent + '60');
      this.drawRect(ctx, cx - 22, baseY - 16, 6, 1, colors.accent + '40');
      this.drawRect(ctx, cx - 18, baseY - 12, 10, 1, colors.accent + '60');
    }

    // Tail (streamlined)
    this.drawRect(ctx, cx - 2 + bodyTilt * 0.5, baseY - 14, 4, 8, colors.primary);
    this.drawRect(ctx, cx - 4 + bodyTilt * 0.5, baseY - 8, 4, 4, colors.accent);
  }

  /**
   * Draw flying enemy death pose
   */
  drawFlyingEnemyDeath(ctx, cx, baseY, frame, colors) {
    // Death animation - falling and tumbling
    const deathProgress = frame / 5;
    const fallY = deathProgress * 20;
    const rotation = deathProgress * 90; // Simulated with offset
    const fadeOut = frame >= 4 ? 1 - ((frame - 4) / 2) : 1;

    // Shadow/outline (falling)
    this.drawRect(ctx, cx - 10, baseY - 40 + fallY, 20, 36, colors.outline);

    // Wings (limp, drooping)
    const wingDroop = deathProgress * 10;
    // Left wing
    this.drawRect(ctx, cx - 18, baseY - 30 + fallY + wingDroop, 10, 16, colors.secondary);
    this.drawRect(ctx, cx - 20, baseY - 26 + fallY + wingDroop, 6, 10, colors.secondaryDark);
    
    // Right wing
    this.drawRect(ctx, cx + 8, baseY - 30 + fallY + wingDroop, 10, 16, colors.secondary);
    this.drawRect(ctx, cx + 14, baseY - 26 + fallY + wingDroop, 6, 10, colors.secondaryDark);

    // Body (tumbling)
    const bodyOffset = Math.sin(deathProgress * Math.PI) * 4;
    this.drawRect(ctx, cx - 8 + bodyOffset, baseY - 32 + fallY, 16, 20, colors.primary);
    this.drawRect(ctx, cx - 6 + bodyOffset, baseY - 30 + fallY, 12, 16, colors.primaryLight);
    this.drawRect(ctx, cx - 4 + bodyOffset, baseY - 24 + fallY, 8, 10, colors.skin);

    // Head (tilted)
    const headTilt = Math.floor(deathProgress * 4);
    this.drawRect(ctx, cx - 6 + headTilt, baseY - 40 + fallY, 12, 10, colors.primary);

    // Horns
    this.drawRect(ctx, cx - 6 + headTilt, baseY - 44 + fallY, 3, 6, colors.claws);
    this.drawRect(ctx, cx + 3 + headTilt, baseY - 44 + fallY, 3, 6, colors.claws);

    // Eyes (X eyes on death)
    if (frame >= 2) {
      this.drawLine(ctx, cx - 5 + headTilt, baseY - 35 + fallY,
                    cx - 2 + headTilt, baseY - 32 + fallY, colors.outline);
      this.drawLine(ctx, cx - 2 + headTilt, baseY - 35 + fallY,
                    cx - 5 + headTilt, baseY - 32 + fallY, colors.outline);
      this.drawLine(ctx, cx + 2 + headTilt, baseY - 35 + fallY,
                    cx + 5 + headTilt, baseY - 32 + fallY, colors.outline);
      this.drawLine(ctx, cx + 5 + headTilt, baseY - 35 + fallY,
                    cx + 2 + headTilt, baseY - 32 + fallY, colors.outline);
    } else {
      this.drawRect(ctx, cx - 4 + headTilt, baseY - 36 + fallY, 3, 3, colors.eyes);
      this.drawRect(ctx, cx + 1 + headTilt, baseY - 36 + fallY, 3, 3, colors.eyes);
    }

    // Claws (limp)
    this.drawRect(ctx, cx - 6 + bodyOffset, baseY - 14 + fallY, 4, 6, colors.claws);
    this.drawRect(ctx, cx + 2 + bodyOffset, baseY - 14 + fallY, 4, 6, colors.claws);

    // Tail (limp)
    this.drawRect(ctx, cx - 2, baseY - 14 + fallY + wingDroop * 0.5, 4, 6, colors.primary);
    this.drawRect(ctx, cx - 4, baseY - 10 + fallY + wingDroop * 0.5, 4, 4, colors.accent);

    // Death particles
    if (frame >= 3) {
      this.drawRect(ctx, cx - 12, baseY - 46 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx + 10, baseY - 48 + fallY, 2, 2, colors.accent);
      this.drawRect(ctx, cx, baseY - 50 + fallY, 2, 2, colors.primaryLight);
    }

    // Impact effect on final frame
    if (frame >= 5) {
      // Dust cloud
      this.drawRect(ctx, cx - 14, baseY - 8, 28, 4, colors.outline + '40');
      this.drawRect(ctx, cx - 10, baseY - 6, 20, 3, colors.secondaryDark + '30');
    }
  }

  /**
   * Generate all flying enemy sprite sheets
   */
  generateFlyingEnemySprites() {
    const frameWidth = 40;
    const frameHeight = 48;

    // Idle animation - 4 frames (hovering)
    const idleFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawFlyingEnemyFrame(frameCtx, i, 'idle', frameWidth, frameHeight);
      idleFrames.push(frameCanvas);
    }
    const idleSheet = this.createSpriteSheetCanvas(idleFrames, frameWidth, frameHeight);
    this.registerTexture('flying_enemy_idle', idleSheet, frameWidth, frameHeight);

    // Fly animation - 6 frames
    const flyFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawFlyingEnemyFrame(frameCtx, i, 'fly', frameWidth, frameHeight);
      flyFrames.push(frameCanvas);
    }
    const flySheet = this.createSpriteSheetCanvas(flyFrames, frameWidth, frameHeight);
    this.registerTexture('flying_enemy_fly', flySheet, frameWidth, frameHeight);

    // Dive animation - 4 frames
    const diveFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawFlyingEnemyFrame(frameCtx, i, 'dive', frameWidth, frameHeight);
      diveFrames.push(frameCanvas);
    }
    const diveSheet = this.createSpriteSheetCanvas(diveFrames, frameWidth, frameHeight);
    this.registerTexture('flying_enemy_dive', diveSheet, frameWidth, frameHeight);

    // Death animation - 6 frames
    const deathFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawFlyingEnemyFrame(frameCtx, i, 'death', frameWidth, frameHeight);
      deathFrames.push(frameCanvas);
    }
    const deathSheet = this.createSpriteSheetCanvas(deathFrames, frameWidth, frameHeight);
    this.registerTexture('flying_enemy_death', deathSheet, frameWidth, frameHeight);

    console.log('Flying enemy sprites generated');
  }

  // ============================================
  // ENEMY SPRITES (Calls all enemy types)
  // ============================================

  generateEnemySprites() {
    this.generateMeleeEnemySprites();
    this.generateRangedEnemySprites();
    this.generateFlyingEnemySprites();
    this.generateBossSprites();
  }

  /**
   * Generate boss enemy sprites
   * Boss sprites are larger (64x80) than regular enemies
   */
  generateBossSprites() {
    // Boss sprites - larger 64x80 pixel sprites
    const frameWidth = 64;
    const frameHeight = 80;

    // Create placeholder boss sprites for each animation
    const animations = ['idle', 'attack', 'hurt', 'death'];
    
    animations.forEach(anim => {
      const frames = [];
      const frameCount = anim === 'death' ? 8 : 4;
      
      for (let i = 0; i < frameCount; i++) {
        const frameCanvas = this.createCanvas(frameWidth, frameHeight);
        const frameCtx = this.getContext(frameCanvas);
        this.drawBossFrame(frameCtx, i, anim, frameWidth, frameHeight);
        frames.push(frameCanvas);
      }
      
      const sheet = this.createSpriteSheetCanvas(frames, frameWidth, frameHeight);
      this.registerTexture(`boss_${anim}`, sheet, frameWidth, frameHeight);
    });

    console.log('Boss sprites generated');
  }

  /**
   * Draw a single boss frame
   */
  drawBossFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.boss;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    ctx.clearRect(0, 0, frameWidth, frameHeight);

    const breathOffset = Math.sin(frameIndex * Math.PI / 2) * 1;

    // Shadow/outline
    this.drawRect(ctx, cx - 20, baseY - 76, 40, 76, colors.outline);

    // Legs (large armored)
    this.drawRect(ctx, cx - 18, baseY - 24, 12, 24, colors.primaryDark);
    this.drawRect(ctx, cx + 6, baseY - 24, 12, 24, colors.primaryDark);
    this.drawRect(ctx, cx - 16, baseY - 22, 8, 20, colors.primary);
    this.drawRect(ctx, cx + 8, baseY - 22, 8, 20, colors.primary);

    // Boots (armored)
    this.drawRect(ctx, cx - 20, baseY - 6, 14, 6, colors.secondary);
    this.drawRect(ctx, cx + 6, baseY - 6, 14, 6, colors.secondary);

    // Body/torso (massive armored)
    this.drawRect(ctx, cx - 18, baseY - 56 + breathOffset, 36, 34, colors.primary);
    this.drawRect(ctx, cx - 14, baseY - 52 + breathOffset, 28, 26, colors.primaryLight);

    // Chest armor plates
    this.drawRect(ctx, cx - 12, baseY - 50 + breathOffset, 24, 20, colors.secondary);
    this.drawRect(ctx, cx - 8, baseY - 46 + breathOffset, 16, 12, colors.secondaryLight);

    // Belt/sash
    this.drawRect(ctx, cx - 18, baseY - 26, 36, 4, colors.accent);
    this.drawRect(ctx, cx - 2, baseY - 27, 4, 6, colors.accentLight);

    // Arms (massive)
    this.drawRect(ctx, cx - 26, baseY - 52 + breathOffset, 10, 28, colors.primary);
    this.drawRect(ctx, cx + 16, baseY - 52 + breathOffset, 10, 28, colors.primary);
    
    // Shoulder armor
    this.drawRect(ctx, cx - 28, baseY - 56 + breathOffset, 14, 8, colors.secondary);
    this.drawRect(ctx, cx + 14, baseY - 56 + breathOffset, 14, 8, colors.secondary);

    // Head (large, menacing)
    this.drawRect(ctx, cx - 14, baseY - 76 + breathOffset, 28, 22, colors.skin);
    this.drawRect(ctx, cx - 10, baseY - 72 + breathOffset, 20, 14, colors.skinHighlight);

    // Helmet/horns
    this.drawRect(ctx, cx - 16, baseY - 80 + breathOffset, 32, 8, colors.horns);
    this.drawRect(ctx, cx - 18, baseY - 84 + breathOffset, 6, 10, colors.horns);
    this.drawRect(ctx, cx + 12, baseY - 84 + breathOffset, 6, 10, colors.horns);
    this.drawRect(ctx, cx - 16, baseY - 82 + breathOffset, 4, 4, colors.hornsHighlight);
    this.drawRect(ctx, cx + 12, baseY - 82 + breathOffset, 4, 4, colors.hornsHighlight);

    // Eyes (glowing red)
    this.drawRect(ctx, cx - 8, baseY - 68 + breathOffset, 5, 4, colors.eyeGlow);
    this.drawRect(ctx, cx + 3, baseY - 68 + breathOffset, 5, 4, colors.eyeGlow);
    this.drawRect(ctx, cx - 7, baseY - 67 + breathOffset, 3, 2, colors.eyes);
    this.drawRect(ctx, cx + 4, baseY - 67 + breathOffset, 3, 2, colors.eyes);
    this.drawRect(ctx, cx - 6, baseY - 67 + breathOffset, 1, 2, colors.pupils);
    this.drawRect(ctx, cx + 6, baseY - 67 + breathOffset, 1, 2, colors.pupils);

    // Mouth (menacing grin)
    this.drawRect(ctx, cx - 6, baseY - 60 + breathOffset, 12, 3, colors.outline);
    this.drawRect(ctx, cx - 4, baseY - 60 + breathOffset, 2, 2, '#ffffff');
    this.drawRect(ctx, cx + 2, baseY - 60 + breathOffset, 2, 2, '#ffffff');

    // Weapon (large sword/axe)
    if (pose === 'attack') {
      const weaponAngle = frameIndex / 3;
      this.drawRect(ctx, cx + 24, baseY - 60 - (weaponAngle * 10), 6, 40, colors.weapon);
      this.drawRect(ctx, cx + 25, baseY - 62 - (weaponAngle * 10), 4, 4, colors.weaponHighlight);
      this.drawRect(ctx, cx + 22, baseY - 64 - (weaponAngle * 10), 10, 8, colors.weaponGlow);
    } else {
      this.drawRect(ctx, cx + 22, baseY - 50, 6, 36, colors.weapon);
      this.drawRect(ctx, cx + 23, baseY - 52, 4, 4, colors.weaponHighlight);
    }
  }

  // ============================================
  // ITEM SPRITE GENERATION
  // ============================================

  /**
   * Generate all item sprites
   * Items are 16x16 pixels as per specification
   */
  generateItemSprites() {
    console.log('Generating item sprites...');
    
    // Generate each item type
    this.generateHealthPotionSprite();
    this.generateEnergyPotionSprite();
    this.generatePowerUpSprite();
    this.generateScoreGemSprite();
    this.generateNinjaStarSprite();
    
    console.log('Item sprites generated successfully');
  }

  /**
   * Create health potion sprite - red bottle with liquid
   * Used for healing the player
   */
  generateHealthPotionSprite() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.items.healthPotion;
    const cx = size / 2;
    
    // Bottle outline/shadow
    this.drawRect(ctx, 4, 4, 8, 11, colors.bottleDark);
    
    // Bottle body (glass)
    this.drawRect(ctx, 5, 6, 6, 8, colors.bottle);
    this.drawRect(ctx, 6, 7, 4, 6, colors.bottleLight);
    
    // Liquid inside (red)
    this.drawRect(ctx, 5, 8, 6, 5, colors.liquid);
    this.drawRect(ctx, 6, 9, 4, 3, colors.liquidHighlight);
    
    // Bottle neck
    this.drawRect(ctx, 6, 3, 4, 3, colors.bottle);
    this.drawRect(ctx, 7, 4, 2, 1, colors.bottleLight);
    
    // Cork
    this.drawRect(ctx, 6, 1, 4, 3, colors.cork);
    this.drawRect(ctx, 7, 2, 2, 1, colors.corkLight);
    
    // Highlight/shine on bottle
    this.drawRect(ctx, 5, 7, 1, 4, colors.bottleLight);
    
    // Cross symbol on bottle (health indicator)
    this.drawRect(ctx, 7, 9, 2, 3, colors.bottleLight);
    this.drawRect(ctx, 6, 10, 4, 1, colors.bottleLight);
    
    this.registerTexture('health_item', canvas);
  }

  /**
   * Create energy potion sprite - cyan bottle with liquid
   * Used for restoring ninja energy
   */
  generateEnergyPotionSprite() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.items.energyPotion;
    const cx = size / 2;
    
    // Bottle outline/shadow
    this.drawRect(ctx, 4, 4, 8, 11, colors.bottleDark);
    
    // Bottle body (glass)
    this.drawRect(ctx, 5, 6, 6, 8, colors.bottle);
    this.drawRect(ctx, 6, 7, 4, 6, colors.bottleLight);
    
    // Liquid inside (cyan)
    this.drawRect(ctx, 5, 8, 6, 5, colors.liquid);
    this.drawRect(ctx, 6, 9, 4, 3, colors.liquidHighlight);
    
    // Bottle neck
    this.drawRect(ctx, 6, 3, 4, 3, colors.bottle);
    this.drawRect(ctx, 7, 4, 2, 1, colors.bottleLight);
    
    // Cork
    this.drawRect(ctx, 6, 1, 4, 3, colors.cork);
    this.drawRect(ctx, 7, 2, 2, 1, colors.corkLight);
    
    // Highlight/shine on bottle
    this.drawRect(ctx, 5, 7, 1, 4, colors.bottleLight);
    
    // Lightning bolt symbol on bottle (energy indicator)
    this.drawRect(ctx, 8, 9, 1, 1, colors.bottleLight);
    this.drawRect(ctx, 7, 10, 2, 1, colors.bottleLight);
    this.drawRect(ctx, 8, 11, 1, 1, colors.bottleLight);
    this.drawRect(ctx, 7, 12, 1, 1, colors.bottleLight);
    
    this.registerTexture('energy_item', canvas);
  }

  /**
   * Create power-up sprite - golden star/orb with aura
   * Used for temporary attack boost
   */
  generatePowerUpSprite() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.items.powerUp;
    const cx = size / 2;
    const cy = size / 2;
    
    // Outer glow/aura
    this.drawRect(ctx, 2, 2, 12, 12, colors.auraLight + '40');
    this.drawRect(ctx, 3, 3, 10, 10, colors.aura + '60');
    
    // Main core body (star shape approximation with pixels)
    this.drawRect(ctx, 6, 2, 4, 2, colors.coreDark);
    this.drawRect(ctx, 4, 4, 8, 2, colors.core);
    this.drawRect(ctx, 3, 6, 10, 4, colors.core);
    this.drawRect(ctx, 4, 10, 8, 2, colors.core);
    this.drawRect(ctx, 6, 12, 4, 2, colors.coreDark);
    
    // Star points (extended parts)
    this.drawRect(ctx, 7, 1, 2, 1, colors.coreLight);
    this.drawRect(ctx, 2, 7, 1, 2, colors.coreLight);
    this.drawRect(ctx, 13, 7, 1, 2, colors.coreLight);
    this.drawRect(ctx, 7, 13, 2, 1, colors.coreLight);
    
    // Inner highlight
    this.drawRect(ctx, 5, 5, 6, 6, colors.coreLight);
    this.drawRect(ctx, 6, 6, 4, 4, colors.sparkle);
    
    // Sparkle points
    this.drawRect(ctx, 7, 4, 2, 1, colors.sparkle);
    this.drawRect(ctx, 4, 7, 1, 2, colors.sparkle);
    this.drawRect(ctx, 11, 7, 1, 2, colors.sparkle);
    this.drawRect(ctx, 7, 11, 2, 1, colors.sparkle);
    
    // Center glow
    this.drawRect(ctx, 7, 7, 2, 2, colors.sparkle);
    
    this.registerTexture('power_item', canvas);
  }

  /**
   * Create score gem sprite - green gem with facets
   * Used for score collection
   */
  generateScoreGemSprite() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.items.scoreGem;
    const cx = size / 2;
    
    // Gem shadow/outline
    this.drawRect(ctx, 5, 3, 6, 10, colors.gemDark);
    
    // Main gem body (diamond shape)
    this.drawRect(ctx, 6, 4, 4, 8, colors.gem);
    this.drawRect(ctx, 5, 5, 6, 6, colors.gem);
    this.drawRect(ctx, 4, 6, 8, 4, colors.gem);
    
    // Top facet (lighter)
    this.drawRect(ctx, 6, 4, 4, 2, colors.gemLight);
    this.drawRect(ctx, 7, 3, 2, 1, colors.gemLight);
    
    // Left facet
    this.drawRect(ctx, 5, 5, 2, 4, colors.gemLight);
    this.drawRect(ctx, 4, 6, 2, 2, colors.gemLight);
    
    // Right facet (darker for depth)
    this.drawRect(ctx, 9, 5, 2, 4, colors.gemDark);
    this.drawRect(ctx, 10, 6, 2, 2, colors.gemDark);
    
    // Bottom point
    this.drawRect(ctx, 7, 11, 2, 1, colors.gemDark);
    this.drawRect(ctx, 7, 12, 2, 1, colors.gemDark);
    
    // Shine/highlight
    this.drawRect(ctx, 6, 5, 1, 2, colors.facet);
    this.drawRect(ctx, 7, 5, 1, 1, colors.facet);
    
    // Sparkle effect
    this.drawRect(ctx, 6, 4, 1, 1, colors.shine);
    
    this.registerTexture('score_item', canvas);
  }

  /**
   * Create ninja star sprite - metallic throwing star
   * Used as player's special ability projectile
   */
  generateNinjaStarSprite() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.items.ninjaStar;
    const cx = size / 2;
    const cy = size / 2;
    
    // Star outline/shadow
    this.drawRect(ctx, 6, 0, 4, 2, colors.metalDark);
    this.drawRect(ctx, 0, 6, 2, 4, colors.metalDark);
    this.drawRect(ctx, 14, 6, 2, 4, colors.metalDark);
    this.drawRect(ctx, 6, 14, 4, 2, colors.metalDark);
    
    // Main star points (4-pointed star)
    // Top point
    this.drawRect(ctx, 7, 1, 2, 5, colors.metal);
    this.drawRect(ctx, 6, 3, 4, 3, colors.metal);
    this.drawRect(ctx, 7, 2, 2, 1, colors.metalLight);
    
    // Bottom point
    this.drawRect(ctx, 7, 10, 2, 5, colors.metal);
    this.drawRect(ctx, 6, 10, 4, 3, colors.metal);
    this.drawRect(ctx, 7, 13, 2, 1, colors.metalDark);
    
    // Left point
    this.drawRect(ctx, 1, 7, 5, 2, colors.metal);
    this.drawRect(ctx, 3, 6, 3, 4, colors.metal);
    this.drawRect(ctx, 2, 7, 1, 2, colors.metalLight);
    
    // Right point
    this.drawRect(ctx, 10, 7, 5, 2, colors.metal);
    this.drawRect(ctx, 10, 6, 3, 4, colors.metal);
    this.drawRect(ctx, 13, 7, 1, 2, colors.metalDark);
    
    // Center hub
    this.drawRect(ctx, 6, 6, 4, 4, colors.metal);
    this.drawRect(ctx, 7, 7, 2, 2, colors.center);
    
    // Edge highlights
    this.drawRect(ctx, 7, 6, 2, 1, colors.edge);
    this.drawRect(ctx, 6, 7, 1, 2, colors.edge);
    this.drawRect(ctx, 9, 7, 1, 2, colors.metalDark);
    this.drawRect(ctx, 7, 9, 2, 1, colors.metalDark);
    
    // Sharp point highlights
    this.drawRect(ctx, 7, 1, 2, 1, colors.edge);
    this.drawRect(ctx, 1, 7, 1, 2, colors.edge);
    this.drawRect(ctx, 14, 7, 1, 2, colors.edge);
    this.drawRect(ctx, 7, 14, 2, 1, colors.edge);
    
    this.registerTexture('ninja_star', canvas);
  }

  // ============================================
  // TILE SPRITE GENERATION
  // ============================================

  /**
   * Generate all tile and environment sprites
   * Includes platforms, walls, spikes, and exit portal
   */
  generateTileSprites() {
    console.log('Generating tile sprites...');
    
    // Generate each tile type
    this.generatePlatformSprite();
    this.generateWallSprite();
    this.generateSpikeSprite();
    this.generateExitPortalSprite();
    
    console.log('Tile sprites generated successfully');
  }

  /**
   * Create platform sprite - stone platform with grass top
   * Used as the main ground/floor tiles in levels
   * Dimensions: 32x20 pixels as per specification
   */
  generatePlatformSprite() {
    const width = 32;
    const height = 20;
    const canvas = this.createCanvas(width, height);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.tiles.platform;
    const grassColors = this.colors.tiles.grass;
    
    // Stone base (bottom 14 pixels)
    this.drawRect(ctx, 0, 6, width, 14, colors.stone);
    
    // Stone texture details
    // Top row of stones
    this.drawRect(ctx, 0, 6, 8, 7, colors.stoneLight);
    this.drawRect(ctx, 8, 6, 8, 7, colors.stone);
    this.drawRect(ctx, 16, 6, 8, 7, colors.stoneLight);
    this.drawRect(ctx, 24, 6, 8, 7, colors.stone);
    
    // Bottom row of stones (offset for brick pattern)
    this.drawRect(ctx, 4, 13, 8, 7, colors.stone);
    this.drawRect(ctx, 12, 13, 8, 7, colors.stoneLight);
    this.drawRect(ctx, 20, 13, 8, 7, colors.stone);
    this.drawRect(ctx, 28, 13, 4, 7, colors.stoneLight);
    
    // Stone shadows/depth
    this.drawRect(ctx, 0, 12, width, 1, colors.shadow);
    this.drawRect(ctx, 0, 19, width, 1, colors.shadow);
    
    // Stone cracks/texture
    this.drawRect(ctx, 8, 8, 1, 4, colors.crack);
    this.drawRect(ctx, 16, 10, 1, 6, colors.crack);
    this.drawRect(ctx, 24, 7, 1, 5, colors.crack);
    this.drawRect(ctx, 4, 15, 1, 4, colors.crack);
    this.drawRect(ctx, 20, 16, 1, 3, colors.crack);
    
    // Highlights on top edges
    this.drawRect(ctx, 0, 6, width, 1, colors.highlight);
    
    // Grass top (top 6 pixels)
    this.drawRect(ctx, 0, 0, width, 6, grassColors.top);
    
    // Grass texture (random grass blades)
    // Left section
    this.drawRect(ctx, 1, 0, 1, 3, grassColors.topLight);
    this.drawRect(ctx, 4, 0, 1, 4, grassColors.topLight);
    this.drawRect(ctx, 7, 0, 1, 2, grassColors.topLight);
    
    // Middle section
    this.drawRect(ctx, 12, 0, 1, 3, grassColors.topLight);
    this.drawRect(ctx, 15, 0, 1, 5, grassColors.topLight);
    this.drawRect(ctx, 18, 0, 1, 2, grassColors.topLight);
    
    // Right section
    this.drawRect(ctx, 23, 0, 1, 4, grassColors.topLight);
    this.drawRect(ctx, 26, 0, 1, 3, grassColors.topLight);
    this.drawRect(ctx, 29, 0, 1, 2, grassColors.topLight);
    
    // Grass shadows (depth)
    this.drawRect(ctx, 2, 4, 2, 2, grassColors.topDark);
    this.drawRect(ctx, 9, 4, 3, 2, grassColors.topDark);
    this.drawRect(ctx, 19, 4, 2, 2, grassColors.topDark);
    this.drawRect(ctx, 27, 4, 3, 2, grassColors.topDark);
    
    // Dirt transition (between grass and stone)
    this.drawRect(ctx, 0, 5, width, 1, grassColors.dirt);
    
    this.registerTexture('platform', canvas);
  }

  /**
   * Create wall sprite - brick wall pattern
   * Used as vertical barriers and walls in levels
   * Dimensions: 32x32 pixels
   */
  generateWallSprite() {
    const size = 32;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.tiles.wall;
    
    // Base mortar color
    this.drawRect(ctx, 0, 0, size, size, colors.mortar);
    
    // Brick pattern (4 rows of bricks, offset pattern)
    const brickHeight = 7;
    const brickWidth = 15;
    const mortarThickness = 1;
    
    for (let row = 0; row < 4; row++) {
      const y = row * (brickHeight + mortarThickness);
      const offset = (row % 2) * 8; // Offset every other row
      
      // Draw bricks in this row
      for (let col = -1; col < 3; col++) {
        const x = col * (brickWidth + mortarThickness) + offset;
        
        if (x >= -brickWidth && x < size) {
          // Brick body
          const drawX = Math.max(0, x);
          const drawWidth = Math.min(brickWidth, size - drawX);
          
          if (drawWidth > 0) {
            // Main brick color
            this.drawRect(ctx, drawX, y, drawWidth, brickHeight, colors.brick);
            
            // Brick highlight (top edge)
            this.drawRect(ctx, drawX, y, drawWidth, 1, colors.brickLight);
            
            // Brick shadow (bottom edge)
            this.drawRect(ctx, drawX, y + brickHeight - 1, drawWidth, 1, colors.brickDark);
            
            // Left edge highlight
            if (drawX === x) {
              this.drawRect(ctx, drawX, y, 1, brickHeight, colors.brickLight);
            }
            
            // Right edge shadow
            if (drawX + drawWidth === x + brickWidth) {
              this.drawRect(ctx, drawX + drawWidth - 1, y, 1, brickHeight, colors.brickDark);
            }
            
            // Brick texture (subtle variations)
            if ((row + col) % 3 === 0) {
              this.drawRect(ctx, drawX + 3, y + 2, 2, 1, colors.mortarDark);
            }
            if ((row + col) % 4 === 1) {
              this.drawRect(ctx, drawX + 8, y + 4, 3, 1, colors.mortarDark);
            }
          }
        }
      }
      
      // Horizontal mortar line
      this.drawRect(ctx, 0, y + brickHeight, size, mortarThickness, colors.mortarLight);
    }
    
    // Add some cracks/damage
    this.drawRect(ctx, 7, 4, 1, 8, colors.crack);
    this.drawRect(ctx, 8, 12, 1, 3, colors.crack);
    this.drawRect(ctx, 22, 15, 1, 10, colors.crack);
    this.drawRect(ctx, 23, 25, 2, 1, colors.crack);
    this.drawRect(ctx, 14, 20, 1, 6, colors.crack);
    
    // Overall shadow (depth effect)
    this.drawRect(ctx, 0, size - 2, size, 2, colors.mortarDark);
    this.drawRect(ctx, size - 2, 0, 2, size, colors.mortarDark);
    
    this.registerTexture('wall', canvas);
  }

  /**
   * Create spike sprite - metallic spikes with danger indicators
   * Used as hazards that damage the player
   * Dimensions: 32x20 pixels
   */
  generateSpikeSprite() {
    const width = 32;
    const height = 20;
    const canvas = this.createCanvas(width, height);
    const ctx = this.getContext(canvas);
    
    const colors = this.colors.tiles.spike;
    
    // Base platform
    this.drawRect(ctx, 0, 14, width, 6, colors.base);
    this.drawRect(ctx, 0, 14, width, 1, colors.metalDark);
    this.drawRect(ctx, 0, 19, width, 1, colors.metalDark);
    
    // Generate 4 spikes across the width
    const spikePositions = [4, 12, 20, 28];
    
    spikePositions.forEach((x, index) => {
      // Spike shadow/outline
      this.drawRect(ctx, x - 3, 6, 6, 10, colors.metalDark);
      
      // Spike body (triangle shape using rectangles)
      // Base of spike
      this.drawRect(ctx, x - 2, 12, 4, 4, colors.metal);
      
      // Middle of spike
      this.drawRect(ctx, x - 1, 8, 2, 4, colors.metal);
      
      // Tip of spike
      this.drawRect(ctx, x, 4, 1, 4, colors.metalLight);
      this.drawRect(ctx, x, 3, 1, 1, colors.tip);
      
      // Spike highlight
      this.drawRect(ctx, x - 2, 13, 1, 3, colors.metalLight);
      this.drawRect(ctx, x - 1, 9, 1, 3, colors.metalLight);
      
      // Spike shadow
      this.drawRect(ctx, x + 2, 13, 1, 3, colors.metalDark);
      this.drawRect(ctx, x + 1, 9, 1, 3, colors.metalDark);
      
      // Rust spots (add character)
      if (index % 2 === 0) {
        this.drawRect(ctx, x - 1, 11, 1, 2, colors.rust);
      }
    });
    
    // Danger glow effect at base
    this.drawRect(ctx, 2, 14, width - 4, 1, colors.glow);
    
    // Warning stripes on base
    for (let i = 0; i < width; i += 4) {
      this.drawRect(ctx, i, 16, 2, 2, colors.metalLight);
    }
    
    // Connection bolts/rivets
    this.drawRect(ctx, 2, 16, 2, 2, colors.metalDark);
    this.drawRect(ctx, width - 4, 16, 2, 2, colors.metalDark);
    
    this.registerTexture('spike', canvas);
  }

  /**
   * Create exit portal sprite - magical portal with energy effects
   * Used as the level exit point
   * Dimensions: 32x48 pixels, 4 frames for animation
   */
  generateExitPortalSprite() {
    const width = 32;
    const height = 48;
    const frameCount = 4;
    
    const frames = [];
    
    for (let frame = 0; frame < frameCount; frame++) {
      const canvas = this.createCanvas(width, height);
      const ctx = this.getContext(canvas);
      
      const colors = this.colors.tiles.portal;
      const cx = width / 2;
      const cy = height / 2;
      
      // Animation offset for energy movement
      const energyOffset = frame * 2;
      const pulseIntensity = Math.sin(frame * Math.PI / 2) * 0.3 + 0.7;
      
      // Outer glow (animated)
      const glowSize = 16 + Math.sin(frame * Math.PI / 2) * 2;
      this.drawRect(ctx, cx - glowSize/2, cy - glowSize/2, glowSize, glowSize, colors.glow);
      
      // Portal frame (stone arch)
      // Left pillar
      this.drawRect(ctx, 4, 8, 6, 36, colors.frameDark);
      this.drawRect(ctx, 5, 9, 4, 34, colors.frame);
      this.drawRect(ctx, 5, 9, 2, 34, colors.frameLight);
      
      // Right pillar
      this.drawRect(ctx, 22, 8, 6, 36, colors.frameDark);
      this.drawRect(ctx, 23, 9, 4, 34, colors.frame);
      this.drawRect(ctx, 25, 9, 2, 34, colors.frameLight);
      
      // Top arch
      this.drawRect(ctx, 4, 4, 24, 6, colors.frameDark);
      this.drawRect(ctx, 5, 5, 22, 4, colors.frame);
      this.drawRect(ctx, 5, 5, 11, 2, colors.frameLight);
      
      // Arch decorations/runes
      // Left rune
      this.drawRect(ctx, 6, 12, 2, 6, colors.rune);
      this.drawRect(ctx, 5, 15, 4, 1, colors.rune);
      
      // Right rune
      this.drawRect(ctx, 24, 12, 2, 6, colors.rune);
      this.drawRect(ctx, 23, 15, 4, 1, colors.rune);
      
      // Top rune
      this.drawRect(ctx, 14, 6, 4, 2, colors.rune);
      this.drawRect(ctx, 15, 5, 2, 1, colors.rune);
      
      // Inner portal energy (animated)
      // Base energy fill
      this.drawRect(ctx, 10, 10, 12, 30, colors.energyDark);
      this.drawRect(ctx, 11, 11, 10, 28, colors.energy);
      
      // Energy swirls (animated based on frame)
      const swirl1Y = 15 + ((energyOffset) % 20);
      const swirl2Y = 25 + ((energyOffset + 10) % 20);
      
      this.drawRect(ctx, 12, swirl1Y, 8, 4, colors.energyLight);
      this.drawRect(ctx, 13, swirl2Y, 6, 3, colors.energyLight);
      
      // Energy core (bright center)
      this.drawRect(ctx, 14, 20, 4, 8, colors.core);
      this.drawRect(ctx, 15, 22, 2, 4, '#ffffff');
      
      // Particle effects (small dots moving)
      const particlePositions = [
        { x: 12, y: 14 + (frame % 4) },
        { x: 18, y: 30 - (frame % 4) },
        { x: 11, y: 22 + (frame % 3) },
        { x: 19, y: 18 - (frame % 3) }
      ];
      
      particlePositions.forEach(pos => {
        this.drawRect(ctx, pos.x, pos.y, 2, 2, colors.energyLight);
      });
      
      // Pulsing border effect
      if (pulseIntensity > 0.8) {
        // Extra bright border on pulse
        this.drawRect(ctx, 10, 10, 1, 30, colors.energyLight);
        this.drawRect(ctx, 21, 10, 1, 30, colors.energyLight);
        this.drawRect(ctx, 10, 10, 12, 1, colors.energyLight);
        this.drawRect(ctx, 10, 39, 12, 1, colors.energyLight);
      }
      
      // Portal opening effect (swirl at center)
      const swirlSize = 3 + Math.sin(frame * Math.PI / 2);
      this.drawRect(ctx, cx - swirlSize/2, cy - swirlSize/2, swirlSize, swirlSize, colors.core);
      
      frames.push(canvas);
    }
    
    // Create sprite sheet from frames
    const spriteSheet = this.createSpriteSheetCanvas(frames, width, height);
    this.registerTexture('exit_portal', spriteSheet, width, height);
    
    console.log('Exit portal sprite generated with', frameCount, 'frames');
  }

  // ============================================
  // PARTICLE TEXTURE GENERATION
  // ============================================

  /**
   * Generate all particle textures for use with ParticleManager
   * These textures are created once during boot and reused throughout the game
   */
  generateParticleTextures() {
    // Check if textures already exist (avoid duplicate generation)
    if (this.scene.textures.exists('particle_spark')) {
      console.log('Particle textures already exist, skipping generation');
      return;
    }

    console.log('Generating particle textures...');
    
    // Generate each particle texture type
    this.generateSparkTexture();
    this.generateSmokeTexture();
    this.generateCircleTexture();
    this.generateStarTexture();
    this.generateRingTexture();
    
    console.log('Particle textures generated successfully');
  }

  /**
   * Create spark particle texture - pointed diamond shape for hit effects
   * Used by: Hit effects, slash trails, energy bursts
   */
  generateSparkTexture() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    // Diamond/spark shape
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);      // Top
    ctx.lineTo(size, size / 2);   // Right
    ctx.lineTo(size / 2, size);   // Bottom
    ctx.lineTo(0, size / 2);      // Left
    ctx.closePath();
    ctx.fill();
    
    // Add inner highlight for glow effect
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    ctx.moveTo(size / 2, size * 0.25);
    ctx.lineTo(size * 0.75, size / 2);
    ctx.lineTo(size / 2, size * 0.75);
    ctx.lineTo(size * 0.25, size / 2);
    ctx.closePath();
    ctx.fill();
    
    this.registerTexture('particle_spark', canvas);
  }

  /**
   * Create smoke particle texture - soft radial gradient circle
   * Used by: Death effects, landing dust, portal effects
   */
  generateSmokeTexture() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    // Radial gradient for soft smoke appearance
    const gradient = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2
    );
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.8)');
    gradient.addColorStop(0.6, 'rgba(255, 255, 255, 0.4)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    
    this.registerTexture('particle_smoke', canvas);
  }

  /**
   * Create circle particle texture - simple filled circle
   * Used by: Energy effects, projectile trails, generic particles
   */
  generateCircleTexture() {
    const size = 8;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    // Filled circle with slight anti-aliasing gradient
    const gradient = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2
    );
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
    gradient.addColorStop(0.7, 'rgba(255, 255, 255, 0.9)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0.7)');
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.fill();
    
    this.registerTexture('particle_circle', canvas);
  }

  /**
   * Create star particle texture - 4-pointed star shape
   * Used by: Item pickup sparkles, special ability effects
   */
  generateStarTexture() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const cx = size / 2;
    const cy = size / 2;
    const spikes = 4;
    const outerRadius = size / 2;
    const innerRadius = size / 4;
    
    // Draw star shape
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    
    for (let i = 0; i < spikes * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (Math.PI / spikes) * i - Math.PI / 2;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    
    ctx.closePath();
    ctx.fill();
    
    // Add center highlight
    this.drawCircle(ctx, cx, cy, 2, 'rgba(255, 255, 255, 0.9)');
    
    this.registerTexture('particle_star', canvas);
  }

  /**
   * Create ring particle texture - hollow circle outline
   * Used by: Double jump effect, expanding ring effects
   */
  generateRingTexture() {
    const size = 16;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 2;
    
    // Outer ring
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    
    // Inner glow effect
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2);
    ctx.stroke();
    
    this.registerTexture('particle_ring', canvas);
  }

  /**
   * Create additional specialized particle textures
   * These are optional enhancements for specific effects
   */
  generateSpecializedParticles() {
    // Flame particle - for fire effects
    this.generateFlameParticle();
    
    // Ice shard - for frost effects
    this.generateIceShardParticle();
    
    // Lightning - for electric effects
    this.generateLightningParticle();
  }

  /**
   * Create flame particle texture - teardrop shape
   */
  generateFlameParticle() {
    const width = 12;
    const height = 16;
    const canvas = this.createCanvas(width, height);
    const ctx = this.getContext(canvas);
    
    const cx = width / 2;
    
    // Flame shape (teardrop)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, 0);                    // Tip
    ctx.quadraticCurveTo(width, height * 0.5, cx, height);  // Right curve
    ctx.quadraticCurveTo(0, height * 0.5, cx, 0);          // Left curve
    ctx.closePath();
    ctx.fill();
    
    // Inner glow
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.moveTo(cx, height * 0.2);
    ctx.quadraticCurveTo(width * 0.7, height * 0.5, cx, height * 0.8);
    ctx.quadraticCurveTo(width * 0.3, height * 0.5, cx, height * 0.2);
    ctx.closePath();
    ctx.fill();
    
    this.registerTexture('particle_flame', canvas);
  }

  /**
   * Create ice shard particle texture - crystal shape
   */
  generateIceShardParticle() {
    const size = 12;
    const canvas = this.createCanvas(size, size);
    const ctx = this.getContext(canvas);
    
    const cx = size / 2;
    
    // Ice crystal shape
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, 0);           // Top
    ctx.lineTo(size, cx);        // Right
    ctx.lineTo(cx, size);        // Bottom
    ctx.lineTo(0, cx);           // Left
    ctx.closePath();
    ctx.fill();
    
    // Facet highlight
    ctx.fillStyle = 'rgba(200, 230, 255, 0.8)';
    ctx.beginPath();
    ctx.moveTo(cx, size * 0.15);
    ctx.lineTo(size * 0.7, cx);
    ctx.lineTo(cx, size * 0.5);
    ctx.closePath();
    ctx.fill();
    
    this.registerTexture('particle_ice', canvas);
  }

  /**
   * Create lightning particle texture - zigzag shape
   */
  generateLightningParticle() {
    const width = 8;
    const height = 16;
    const canvas = this.createCanvas(width, height);
    const ctx = this.getContext(canvas);
    
    // Lightning bolt shape
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    ctx.beginPath();
    ctx.moveTo(width * 0.7, 0);
    ctx.lineTo(width * 0.3, height * 0.35);
    ctx.lineTo(width * 0.6, height * 0.45);
    ctx.lineTo(width * 0.2, height);
    ctx.stroke();
    
    // Glow effect
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(width * 0.7, 0);
    ctx.lineTo(width * 0.3, height * 0.35);
    ctx.lineTo(width * 0.6, height * 0.45);
    ctx.lineTo(width * 0.2, height);
    ctx.stroke();
    
    this.registerTexture('particle_lightning', canvas);
  }

  // ============================================
  // BOSS SPRITE GENERATION
  // ============================================

  /**
   * Draw a single boss frame
   */
  drawBossFrame(ctx, frameIndex, pose, frameWidth, frameHeight) {
    const colors = this.colors.boss;
    const cx = frameWidth / 2;
    const baseY = frameHeight - 4;

    // Clear canvas
    ctx.clearRect(0, 0, frameWidth, frameHeight);

    switch (pose) {
      case 'idle':
        this.drawBossIdle(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'attack':
        this.drawBossAttack(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'special':
        this.drawBossSpecial(ctx, cx, baseY, frameIndex, colors);
        break;
      case 'death':
        this.drawBossDeath(ctx, cx, baseY, frameIndex, colors);
        break;
    }
  }

  /**
   * Draw boss idle pose - menacing stance with glowing effects
   */
  drawBossIdle(ctx, cx, baseY, frame, colors) {
    // Intimidating breathing animation
    const breathOffset = Math.sin(frame * Math.PI / 2) * 1;
    const eyeGlow = Math.sin(frame * Math.PI) * 0.3 + 0.7;

    // Shadow/outline (larger than regular enemies)
    this.drawRect(ctx, cx - 12, baseY - 56, 24, 56, colors.outline);

    // Legs (armored)
    this.drawRect(ctx, cx - 10, baseY - 18, 7, 18, colors.primaryDark);
    this.drawRect(ctx, cx + 3, baseY - 18, 7, 18, colors.primaryDark);
    
    // Leg armor highlights
    this.drawRect(ctx, cx - 9, baseY - 18, 3, 18, colors.primary);
    this.drawRect(ctx, cx + 4, baseY - 18, 3, 18, colors.primary);

    // Armored boots
    this.drawRect(ctx, cx - 11, baseY - 4, 8, 4, colors.secondary);
    this.drawRect(ctx, cx + 3, baseY - 4, 8, 4, colors.secondary);
    this.drawRect(ctx, cx - 10, baseY - 4, 6, 2, colors.secondaryLight);
    this.drawRect(ctx, cx + 4, baseY - 4, 6, 2, colors.secondaryLight);

    // Body/torso (large armored body)
    this.drawRect(ctx, cx - 10, baseY - 38 + breathOffset, 20, 22, colors.primary);
    this.drawRect(ctx, cx - 8, baseY - 36 + breathOffset, 16, 18, colors.primaryLight);
    
    // Chest armor detail
    this.drawRect(ctx, cx - 6, baseY - 34 + breathOffset, 12, 14, colors.secondary);
    this.drawRect(ctx, cx - 4, baseY - 32 + breathOffset, 8, 10, colors.secondaryLight);

    // Belt
    this.drawRect(ctx, cx - 10, baseY - 20, 20, 3, colors.secondary);
    this.drawRect(ctx, cx - 2, baseY - 20, 4, 3, colors.accent);

    // Shoulders (armored pauldrons)
    this.drawRect(ctx, cx - 14, baseY - 38 + breathOffset, 6, 6, colors.secondary);
    this.drawRect(ctx, cx + 8, baseY - 38 + breathOffset, 6, 6, colors.secondary);
    this.drawRect(ctx, cx - 13, baseY - 37 + breathOffset, 4, 4, colors.secondaryLight);
    this.drawRect(ctx, cx + 9, baseY - 37 + breathOffset, 4, 4, colors.secondaryLight);

    // Arms (muscular)
    this.drawRect(ctx, cx - 14, baseY - 32 + breathOffset, 5, 16, colors.skin);
    this.drawRect(ctx, cx + 9, baseY - 32 + breathOffset, 5, 16, colors.skin);
    
    // Arm highlights
    this.drawRect(ctx, cx - 13, baseY - 30 + breathOffset, 2, 12, colors.skinHighlight);
    this.drawRect(ctx, cx + 11, baseY - 30 + breathOffset, 2, 12, colors.skinHighlight);

    // Gauntlets
    this.drawRect(ctx, cx - 15, baseY - 20 + breathOffset, 6, 4, colors.secondary);
    this.drawRect(ctx, cx + 9, baseY - 20 + breathOffset, 6, 4, colors.secondary);

    // Head (large, menacing)
    this.drawRect(ctx, cx - 7, baseY - 52 + breathOffset, 14, 14, colors.skin);
    this.drawRect(ctx, cx - 5, baseY - 50 + breathOffset, 10, 10, colors.skinHighlight);

    // Horns
    this.drawRect(ctx, cx - 9, baseY - 58 + breathOffset, 4, 8, colors.horns);
    this.drawRect(ctx, cx + 5, baseY - 58 + breathOffset, 4, 8, colors.horns);
    this.drawRect(ctx, cx - 8, baseY - 57 + breathOffset, 2, 6, colors.hornsHighlight);
    this.drawRect(ctx, cx + 6, baseY - 57 + breathOffset, 2, 6, colors.hornsHighlight);

    // Crown/helmet
    this.drawRect(ctx, cx - 8, baseY - 54 + breathOffset, 16, 4, colors.secondary);
    this.drawRect(ctx, cx - 6, baseY - 53 + breathOffset, 12, 2, colors.secondaryLight);

    // Eyes (glowing red)
    this.drawRect(ctx, cx - 5, baseY - 48 + breathOffset, 4, 3, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 48 + breathOffset, 4, 3, colors.eyes);
    // Eye glow
    this.drawRect(ctx, cx - 6, baseY - 49 + breathOffset, 6, 5, colors.eyeGlow + Math.floor(eyeGlow * 80).toString(16).padStart(2, '0'));
    this.drawRect(ctx, cx, baseY - 49 + breathOffset, 6, 5, colors.eyeGlow + Math.floor(eyeGlow * 80).toString(16).padStart(2, '0'));
    // Pupils
    this.drawRect(ctx, cx - 4, baseY - 47 + breathOffset, 2, 1, colors.pupils);
    this.drawRect(ctx, cx + 2, baseY - 47 + breathOffset, 2, 1, colors.pupils);

    // Mouth (menacing grin)
    this.drawRect(ctx, cx - 3, baseY - 42 + breathOffset, 6, 2, colors.outline);
    this.drawRect(ctx, cx - 2, baseY - 41 + breathOffset, 1, 1, '#ffffff');
    this.drawRect(ctx, cx, baseY - 41 + breathOffset, 1, 1, '#ffffff');
    this.drawRect(ctx, cx + 2, baseY - 41 + breathOffset, 1, 1, '#ffffff');

    // Weapon (large sword/axe in hand)
    this.drawRect(ctx, cx + 14, baseY - 48 + breathOffset, 3, 24, colors.weapon);
    this.drawRect(ctx, cx + 15, baseY - 48 + breathOffset, 1, 24, colors.weaponHighlight);
    // Weapon glow
    this.drawRect(ctx, cx + 14, baseY - 50 + breathOffset, 3, 4, colors.weaponGlow + '60');
    // Blade
    this.drawRect(ctx, cx + 13, baseY - 52 + breathOffset, 5, 6, colors.weapon);
    this.drawRect(ctx, cx + 14, baseY - 51 + breathOffset, 3, 4, colors.weaponHighlight);

    // Aura effect (subtle pulsing)
    if (frame % 2 === 0) {
      this.drawRect(ctx, cx - 16, baseY - 44 + breathOffset, 2, 2, colors.accent + '40');
      this.drawRect(ctx, cx + 14, baseY - 40 + breathOffset, 2, 2, colors.accent + '40');
    }
  }

  /**
   * Draw boss attack pose - powerful swing
   */
  drawBossAttack(ctx, cx, baseY, frame, colors) {
    // Attack animation - weapon swinging
    const attackProgress = frame / 4;
    const bodyLean = attackProgress < 0.5 ? attackProgress * 6 : (1 - attackProgress) * 6;

    // Shadow/outline
    this.drawRect(ctx, cx - 12, baseY - 56, 24, 56, colors.outline);

    // Legs (braced)
    this.drawRect(ctx, cx - 12, baseY - 18, 8, 18, colors.primaryDark);
    this.drawRect(ctx, cx + 4, baseY - 18, 8, 18, colors.primaryDark);

    // Body/torso (leaning into attack)
    this.drawRect(ctx, cx - 10 + bodyLean, baseY - 38, 20, 22, colors.primary);
    this.drawRect(ctx, cx - 8 + bodyLean, baseY - 36, 16, 18, colors.primaryLight);

    // Chest armor
    this.drawRect(ctx, cx - 6 + bodyLean, baseY - 34, 12, 14, colors.secondary);

    // Belt
    this.drawRect(ctx, cx - 10, baseY - 20, 20, 3, colors.secondary);

    // Shoulders
    this.drawRect(ctx, cx - 14 + bodyLean, baseY - 38, 6, 6, colors.secondary);
    this.drawRect(ctx, cx + 8 + bodyLean, baseY - 38, 6, 6, colors.secondary);

    // Arms (swinging weapon)
    const armSwing = attackProgress * 20;
    this.drawRect(ctx, cx - 14 + bodyLean, baseY - 32, 5, 16, colors.skin);
    this.drawRect(ctx, cx + 9 + bodyLean + armSwing/4, baseY - 32 - armSwing/2, 5, 16, colors.skin);

    // Head
    this.drawRect(ctx, cx - 7 + bodyLean, baseY - 52, 14, 14, colors.skin);

    // Horns
    this.drawRect(ctx, cx - 9 + bodyLean, baseY - 58, 4, 8, colors.horns);
    this.drawRect(ctx, cx + 5 + bodyLean, baseY - 58, 4, 8, colors.horns);

    // Eyes (intense)
    this.drawRect(ctx, cx - 5 + bodyLean, baseY - 48, 4, 3, colors.eyes);
    this.drawRect(ctx, cx + 1 + bodyLean, baseY - 48, 4, 3, colors.eyes);

    // Mouth (yelling)
    this.drawRect(ctx, cx - 4 + bodyLean, baseY - 42, 8, 3, colors.outline);
    this.drawRect(ctx, cx - 2 + bodyLean, baseY - 42, 4, 1, colors.skin);

    // Weapon (swinging down)
    const weaponX = cx + 10 + (attackProgress * 8);
    const weaponY = baseY - 50 + (attackProgress * 24);
    
    this.drawRect(ctx, weaponX, weaponY, 3, 20, colors.weapon);
    this.drawRect(ctx, weaponX + 1, weaponY, 1, 20, colors.weaponHighlight);
    this.drawRect(ctx, weaponX - 1, weaponY - 4, 5, 6, colors.weapon);
    this.drawRect(ctx, weaponX, weaponY - 3, 3, 4, colors.weaponHighlight);

    // Impact effect
    if (frame >= 3) {
      this.drawRect(ctx, weaponX + 6, weaponY + 10, 10, 2, colors.accent);
      this.drawRect(ctx, weaponX + 8, weaponY + 14, 6, 2, colors.accent);
    }
  }

  /**
   * Draw boss special attack pose - energy blast
   */
  drawBossSpecial(ctx, cx, baseY, frame, colors) {
    // Special attack - charging energy
    const chargeProgress = frame / 4;
    const energyBuild = chargeProgress;

    // Shadow/outline
    this.drawRect(ctx, cx - 12, baseY - 56, 24, 56, colors.outline);

    // Legs (wide stance)
    this.drawRect(ctx, cx - 12, baseY - 18, 8, 18, colors.primaryDark);
    this.drawRect(ctx, cx + 4, baseY - 18, 8, 18, colors.primaryDark);

    // Body/torso (leaning back)
    this.drawRect(ctx, cx - 10, baseY - 38, 20, 22, colors.primary);
    this.drawRect(ctx, cx - 8, baseY - 36, 16, 18, colors.primaryLight);

    // Chest armor (glowing)
    const glowIntensity = Math.floor(energyBuild * 128);
    this.drawRect(ctx, cx - 6, baseY - 34, 12, 14, colors.secondary);
    this.drawRect(ctx, cx - 4, baseY - 32, 8, 10, colors.accent + glowIntensity.toString(16).padStart(2, '0'));

    // Belt
    this.drawRect(ctx, cx - 10, baseY - 20, 20, 3, colors.secondary);

    // Shoulders
    this.drawRect(ctx, cx - 14, baseY - 38, 6, 6, colors.secondary);
    this.drawRect(ctx, cx + 8, baseY - 38, 6, 6, colors.secondary);

    // Arms (raised, channeling energy)
    this.drawRect(ctx, cx - 16, baseY - 40, 5, 14, colors.skin);
    this.drawRect(ctx, cx + 11, baseY - 40, 5, 14, colors.skin);

    // Hands (glowing)
    this.drawRect(ctx, cx - 16, baseY - 42, 5, 4, colors.accent);
    this.drawRect(ctx, cx + 11, baseY - 42, 5, 4, colors.accent);

    // Head (looking up)
    this.drawRect(ctx, cx - 7, baseY - 54, 14, 14, colors.skin);

    // Horns
    this.drawRect(ctx, cx - 9, baseY - 60, 4, 8, colors.horns);
    this.drawRect(ctx, cx + 5, baseY - 60, 4, 8, colors.horns);

    // Eyes (blazing)
    this.drawRect(ctx, cx - 5, baseY - 50, 4, 4, colors.eyes);
    this.drawRect(ctx, cx + 1, baseY - 50, 4, 4, colors.eyes);
    this.drawRect(ctx, cx - 6, baseY - 51, 6, 6, colors.eyeGlow);
    this.drawRect(ctx, cx, baseY - 51, 6, 6, colors.eyeGlow);

    // Energy ball forming between hands
    const ballSize = 4 + Math.floor(energyBuild * 8);
    this.drawRect(ctx, cx - ballSize/2, baseY - 46, ballSize, ballSize, colors.accent);
    this.drawRect(ctx, cx - ballSize/4, baseY - 44, ballSize/2, ballSize/2, colors.weaponGlow);

    // Energy particles
    if (frame >= 2) {
      this.drawRect(ctx, cx - 18, baseY - 36, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx + 16, baseY - 38, 2, 2, colors.accent + '80');
      this.drawRect(ctx, cx - 14, baseY - 44, 2, 2, colors.weaponGlow + '60');
      this.drawRect(ctx, cx + 12, baseY - 46, 2, 2, colors.weaponGlow + '60');
    }

    // Aura effect
    this.drawRect(ctx, cx - 20, baseY - 50, 40, 50, colors.accent + '20');
  }

  /**
   * Draw boss death pose - dramatic collapse
   */
  drawBossDeath(ctx, cx, baseY, frame, colors) {
    // Death animation
    const deathProgress = frame / 5;
    const fallX = deathProgress * 10;
    const fallY = deathProgress * 16;

    // Shadow/outline
    this.drawRect(ctx, cx - 12 + fallX, baseY - 56 + fallY, 24, 56, colors.outline);

    // Legs (crumpling)
    if (frame < 3) {
      this.drawRect(ctx, cx - 10 + fallX, baseY - 14 + fallY, 7, 14, colors.primaryDark);
      this.drawRect(ctx, cx + 3 + fallX, baseY - 12 + fallY, 7, 12, colors.primaryDark);
    } else {
      this.drawRect(ctx, cx - 8 + fallX, baseY - 8 + fallY, 16, 8, colors.primaryDark);
    }

    // Body/torso (falling)
    this.drawRect(ctx, cx - 10 + fallX, baseY - 34 + fallY, 20, 20, colors.primary);

    // Arms (limp)
    if (frame < 2) {
      this.drawRect(ctx, cx - 16 + fallX, baseY - 36 + fallY, 5, 12, colors.skin);
      this.drawRect(ctx, cx + 11 + fallX, baseY - 36 + fallY, 5, 12, colors.skin);
    } else {
      this.drawRect(ctx, cx - 14 + fallX, baseY - 26 + fallY, 5, 10, colors.skin);
      this.drawRect(ctx, cx + 9 + fallX, baseY - 24 + fallY, 5, 10, colors.skin);
    }

    // Head (tilting back)
    const headTilt = Math.floor(deathProgress * 3);
    if (frame < 4) {
      this.drawRect(ctx, cx - 7 + fallX + headTilt, baseY - 48 + fallY, 14, 14, colors.skin);
    } else {
      this.drawRect(ctx, cx - 7 + fallX, baseY - 36 + fallY, 14, 14, colors.skin);
    }

    // Horns
    this.drawRect(ctx, cx - 9 + fallX + headTilt, baseY - 54 + fallY, 4, 8, colors.horns);
    this.drawRect(ctx, cx + 5 + fallX + headTilt, baseY - 54 + fallY, 4, 8, colors.horns);

    // Eyes (dimming)
    if (frame >= 3) {
      // X eyes
      this.drawLine(ctx, cx - 6 + fallX + headTilt, baseY - 45 + fallY,
                    cx - 2 + fallX + headTilt, baseY - 41 + fallY, colors.outline);
      this.drawLine(ctx, cx - 2 + fallX + headTilt, baseY - 45 + fallY,
                    cx - 6 + fallX + headTilt, baseY - 41 + fallY, colors.outline);
      this.drawLine(ctx, cx + 2 + fallX + headTilt, baseY - 45 + fallY,
                    cx + 6 + fallX + headTilt, baseY - 41 + fallY, colors.outline);
      this.drawLine(ctx, cx + 6 + fallX + headTilt, baseY - 45 + fallY,
                    cx + 2 + fallX + headTilt, baseY - 41 + fallY, colors.outline);
    } else {
      this.drawRect(ctx, cx - 5 + fallX + headTilt, baseY - 46 + fallY, 4, 3, colors.eyes);
      this.drawRect(ctx, cx + 1 + fallX + headTilt, baseY - 46 + fallY, 4, 3, colors.eyes);
    }

    // Weapon (dropped)
    if (frame >= 2) {
      this.drawRect(ctx, cx + 16 + fallX, baseY - 10 + fallY, 3, 18, colors.weapon);
      this.drawRect(ctx, cx + 15 + fallX, baseY - 14 + fallY, 5, 6, colors.weapon);
    }

    // Death particles
    if (frame >= 3) {
      this.drawRect(ctx, cx - 14 + fallX, baseY - 56 + fallY, 3, 3, colors.accent);
      this.drawRect(ctx, cx + 12 + fallX, baseY - 58 + fallY, 3, 3, colors.accent);
      this.drawRect(ctx, cx + fallX, baseY - 60 + fallY, 3, 3, colors.weaponGlow);
    }

    // Explosion effect on final frame
    if (frame >= 5) {
      this.drawRect(ctx, cx - 20 + fallX, baseY - 50 + fallY, 40, 40, colors.accent + '40');
      this.drawRect(ctx, cx - 12 + fallX, baseY - 44 + fallY, 24, 24, colors.weaponGlow + '60');
    }
  }

  /**
   * Generate all boss sprite sheets
   */
  generateBossSprites() {
    const frameWidth = 48;
    const frameHeight = 64;

    // Idle animation - 4 frames
    const idleFrames = [];
    for (let i = 0; i < 4; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawBossFrame(frameCtx, i, 'idle', frameWidth, frameHeight);
      idleFrames.push(frameCanvas);
    }
    const idleSheet = this.createSpriteSheetCanvas(idleFrames, frameWidth, frameHeight);
    this.registerTexture('boss_idle', idleSheet, frameWidth, frameHeight);

    // Attack animation - 5 frames
    const attackFrames = [];
    for (let i = 0; i < 5; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawBossFrame(frameCtx, i, 'attack', frameWidth, frameHeight);
      attackFrames.push(frameCanvas);
    }
    const attackSheet = this.createSpriteSheetCanvas(attackFrames, frameWidth, frameHeight);
    this.registerTexture('boss_attack', attackSheet, frameWidth, frameHeight);

    // Special attack animation - 5 frames
    const specialFrames = [];
    for (let i = 0; i < 5; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawBossFrame(frameCtx, i, 'special', frameWidth, frameHeight);
      specialFrames.push(frameCanvas);
    }
    const specialSheet = this.createSpriteSheetCanvas(specialFrames, frameWidth, frameHeight);
    this.registerTexture('boss_special', specialSheet, frameWidth, frameHeight);

    // Death animation - 6 frames
    const deathFrames = [];
    for (let i = 0; i < 6; i++) {
      const frameCanvas = this.createCanvas(frameWidth, frameHeight);
      const frameCtx = this.getContext(frameCanvas);
      this.drawBossFrame(frameCtx, i, 'death', frameWidth, frameHeight);
      deathFrames.push(frameCanvas);
    }
    const deathSheet = this.createSpriteSheetCanvas(deathFrames, frameWidth, frameHeight);
    this.registerTexture('boss_death', deathSheet, frameWidth, frameHeight);

    console.log('Boss sprites generated');
  }

  // ============================================
  // UI SPRITE GENERATION
  // ============================================

  /**
   * Generate all UI sprites including HP bar, Energy bar, and other UI elements
   * These sprites are used for the game's HUD (Heads-Up Display)
   */
  generateUISprites() {
    console.log('Generating UI sprites...');
    
    // Generate bar sprites
    this.generateHPBarSprites();
    this.generateEnergyBarSprites();
    
    // Generate additional UI elements
    this.generateButtonSprites();
    this.generatePanelSprites();
    
    console.log('UI sprites generated successfully');
  }

  /**
   * Generate HP bar sprites
   * Creates background, border, and fill textures for the HP bar
   * Dimensions: 100x16 pixels (standard bar size)
   */
  generateHPBarSprites() {
    const colors = this.colors.ui.hpBar;
    const barWidth = 100;
    const barHeight = 16;

    // ============================================
    // HP BAR BACKGROUND (dark background with border)
    // ============================================
    const bgCanvas = this.createCanvas(barWidth, barHeight);
    const bgCtx = this.getContext(bgCanvas);
    
    // Outer border (white)
    this.drawRect(bgCtx, 0, 0, barWidth, barHeight, colors.border);
    
    // Inner background (dark)
    this.drawRect(bgCtx, 2, 2, barWidth - 4, barHeight - 4, colors.background);
    
    // Subtle gradient effect on background
    this.drawRect(bgCtx, 2, 2, barWidth - 4, 2, colors.backgroundLight);
    this.drawRect(bgCtx, 2, barHeight - 4, barWidth - 4, 2, colors.backgroundDark);
    
    this.registerTexture('ui_hp_bar_bg', bgCanvas);

    // ============================================
    // HP BAR FILL (red gradient fill)
    // ============================================
    const fillCanvas = this.createCanvas(barWidth - 6, barHeight - 6);
    const fillCtx = this.getContext(fillCanvas);
    
    // Main fill color
    this.drawRect(fillCtx, 0, 0, fillCanvas.width, fillCanvas.height, colors.fill);
    
    // Highlight on top
    this.drawRect(fillCtx, 0, 0, fillCanvas.width, 2, colors.fillLight);
    
    // Shadow on bottom
    this.drawRect(fillCtx, 0, fillCanvas.height - 2, fillCanvas.width, 2, colors.fillDark);
    
    // Shine effect (top-left corner)
    this.drawRect(fillCtx, 0, 0, fillCanvas.width / 3, 1, colors.fillLight);
    this.drawRect(fillCtx, 0, 1, fillCanvas.width / 4, 1, colors.fillLight + '80');
    
    this.registerTexture('ui_hp_bar_fill', fillCanvas);

    // ============================================
    // HP BAR CRITICAL FILL (flashing red when low)
    // ============================================
    const criticalCanvas = this.createCanvas(barWidth - 6, barHeight - 6);
    const criticalCtx = this.getContext(criticalCanvas);
    
    // Critical state - brighter red with warning effect
    this.drawRect(criticalCtx, 0, 0, criticalCanvas.width, criticalCanvas.height, colors.critical);
    
    // Pulsing highlight
    this.drawRect(criticalCtx, 0, 0, criticalCanvas.width, 3, '#ff8888');
    this.drawRect(criticalCtx, 0, criticalCanvas.height - 2, criticalCanvas.width, 2, '#cc0000');
    
    // Warning stripes effect
    for (let i = 0; i < criticalCanvas.width; i += 8) {
      this.drawRect(criticalCtx, i, 0, 4, criticalCanvas.height, colors.critical + '80');
    }
    
    this.registerTexture('ui_hp_bar_critical', criticalCanvas);

    // ============================================
    // HP ICON (small heart/symbol for label)
    // ============================================
    const iconSize = 12;
    const iconCanvas = this.createCanvas(iconSize, iconSize);
    const iconCtx = this.getContext(iconCanvas);
    
    // Heart shape for HP
    // Top left curve
    this.drawRect(iconCtx, 2, 2, 3, 3, colors.fill);
    this.drawRect(iconCtx, 1, 3, 2, 2, colors.fill);
    // Top right curve
    this.drawRect(iconCtx, 7, 2, 3, 3, colors.fill);
    this.drawRect(iconCtx, 9, 3, 2, 2, colors.fill);
    // Center top
    this.drawRect(iconCtx, 4, 2, 4, 2, colors.fill);
    // Middle
    this.drawRect(iconCtx, 3, 4, 6, 2, colors.fill);
    // Bottom triangle
    this.drawRect(iconCtx, 4, 6, 4, 2, colors.fill);
    this.drawRect(iconCtx, 5, 8, 2, 2, colors.fill);
    this.drawRect(iconCtx, 6, 10, 1, 1, colors.fill);
    
    // Highlight
    this.drawRect(iconCtx, 3, 3, 2, 1, colors.fillLight);
    
    this.registerTexture('ui_hp_icon', iconCanvas);

    console.log('HP bar sprites generated');
  }

  /**
   * Generate Energy bar sprites
   * Creates background, border, and fill textures for the Energy/Ki bar
   * Dimensions: 100x16 pixels (same as HP bar for consistency)
   */
  generateEnergyBarSprites() {
    const colors = this.colors.ui.energyBar;
    const barWidth = 100;
    const barHeight = 16;

    // ============================================
    // ENERGY BAR BACKGROUND (dark background with border)
    // ============================================
    const bgCanvas = this.createCanvas(barWidth, barHeight);
    const bgCtx = this.getContext(bgCanvas);
    
    // Outer border (white)
    this.drawRect(bgCtx, 0, 0, barWidth, barHeight, colors.border);
    
    // Inner background (dark)
    this.drawRect(bgCtx, 2, 2, barWidth - 4, barHeight - 4, colors.background);
    
    // Subtle gradient effect on background
    this.drawRect(bgCtx, 2, 2, barWidth - 4, 2, colors.backgroundLight);
    this.drawRect(bgCtx, 2, barHeight - 4, barWidth - 4, 2, colors.backgroundDark);
    
    this.registerTexture('ui_energy_bar_bg', bgCanvas);

    // ============================================
    // ENERGY BAR FILL (cyan/teal gradient fill)
    // ============================================
    const fillCanvas = this.createCanvas(barWidth - 6, barHeight - 6);
    const fillCtx = this.getContext(fillCanvas);
    
    // Main fill color
    this.drawRect(fillCtx, 0, 0, fillCanvas.width, fillCanvas.height, colors.fill);
    
    // Highlight on top
    this.drawRect(fillCtx, 0, 0, fillCanvas.width, 2, colors.fillLight);
    
    // Shadow on bottom
    this.drawRect(fillCtx, 0, fillCanvas.height - 2, fillCanvas.width, 2, colors.fillDark);
    
    // Shine effect (energy glow)
    this.drawRect(fillCtx, 0, 0, fillCanvas.width / 3, 1, colors.fillLight);
    this.drawRect(fillCtx, 0, 1, fillCanvas.width / 4, 1, colors.fillLight + '80');
    
    // Energy shimmer effect (subtle pattern)
    for (let i = 0; i < fillCanvas.width; i += 10) {
      this.drawRect(fillCtx, i, 2, 2, fillCanvas.height - 4, colors.fillLight + '40');
    }
    
    this.registerTexture('ui_energy_bar_fill', fillCanvas);

    // ============================================
    // ENERGY ICON (lightning bolt symbol)
    // ============================================
    const iconSize = 12;
    const iconCanvas = this.createCanvas(iconSize, iconSize);
    const iconCtx = this.getContext(iconCanvas);
    
    // Lightning bolt shape
    this.drawRect(iconCtx, 6, 0, 3, 2, colors.fill);
    this.drawRect(iconCtx, 5, 2, 3, 2, colors.fill);
    this.drawRect(iconCtx, 4, 4, 4, 2, colors.fill);
    this.drawRect(iconCtx, 3, 6, 5, 2, colors.fill);
    this.drawRect(iconCtx, 5, 8, 3, 2, colors.fill);
    this.drawRect(iconCtx, 6, 10, 3, 2, colors.fill);
    
    // Highlight
    this.drawRect(iconCtx, 6, 1, 1, 1, colors.fillLight);
    this.drawRect(iconCtx, 5, 3, 1, 1, colors.fillLight);
    this.drawRect(iconCtx, 4, 5, 1, 1, colors.fillLight);
    
    this.registerTexture('ui_energy_icon', iconCanvas);

    console.log('Energy bar sprites generated');
  }

  /**
   * Generate button sprites for UI menus
   * Creates normal, hover, and pressed states
   */
  generateButtonSprites() {
    const colors = this.colors.ui.button;
    const buttonWidth = 80;
    const buttonHeight = 24;

    // ============================================
    // BUTTON NORMAL STATE
    // ============================================
    const normalCanvas = this.createCanvas(buttonWidth, buttonHeight);
    const normalCtx = this.getContext(normalCanvas);
    
    // Button border
    this.drawRect(normalCtx, 0, 0, buttonWidth, buttonHeight, colors.border);
    
    // Button background
    this.drawRect(normalCtx, 2, 2, buttonWidth - 4, buttonHeight - 4, colors.normal);
    
    // 3D effect - top highlight
    this.drawRect(normalCtx, 2, 2, buttonWidth - 4, 2, colors.normalLight);
    this.drawRect(normalCtx, 2, 2, 2, buttonHeight - 4, colors.normalLight);
    
    // 3D effect - bottom shadow
    this.drawRect(normalCtx, 2, buttonHeight - 4, buttonWidth - 4, 2, colors.normalDark);
    this.drawRect(normalCtx, buttonWidth - 4, 2, 2, buttonHeight - 4, colors.normalDark);
    
    this.registerTexture('ui_button_normal', normalCanvas);

    // ============================================
    // BUTTON HOVER STATE
    // ============================================
    const hoverCanvas = this.createCanvas(buttonWidth, buttonHeight);
    const hoverCtx = this.getContext(hoverCanvas);
    
    // Button border (brighter)
    this.drawRect(hoverCtx, 0, 0, buttonWidth, buttonHeight, colors.text);
    
    // Button background (lighter)
    this.drawRect(hoverCtx, 2, 2, buttonWidth - 4, buttonHeight - 4, colors.hover);
    
    // 3D effect - top highlight
    this.drawRect(hoverCtx, 2, 2, buttonWidth - 4, 2, colors.hoverLight);
    this.drawRect(hoverCtx, 2, 2, 2, buttonHeight - 4, colors.hoverLight);
    
    // 3D effect - bottom shadow
    this.drawRect(hoverCtx, 2, buttonHeight - 4, buttonWidth - 4, 2, colors.hoverDark);
    this.drawRect(hoverCtx, buttonWidth - 4, 2, 2, buttonHeight - 4, colors.hoverDark);
    
    this.registerTexture('ui_button_hover', hoverCanvas);

    // ============================================
    // BUTTON PRESSED STATE
    // ============================================
    const pressedCanvas = this.createCanvas(buttonWidth, buttonHeight);
    const pressedCtx = this.getContext(pressedCanvas);
    
    // Button border
    this.drawRect(pressedCtx, 0, 0, buttonWidth, buttonHeight, colors.border);
    
    // Button background (darker)
    this.drawRect(pressedCtx, 2, 2, buttonWidth - 4, buttonHeight - 4, colors.pressed);
    
    // Inverted 3D effect - top shadow (pressed in)
    this.drawRect(pressedCtx, 2, 2, buttonWidth - 4, 2, colors.pressedDark);
    this.drawRect(pressedCtx, 2, 2, 2, buttonHeight - 4, colors.pressedDark);
    
    // Inverted 3D effect - bottom highlight
    this.drawRect(pressedCtx, 2, buttonHeight - 4, buttonWidth - 4, 2, colors.pressedLight);
    this.drawRect(pressedCtx, buttonWidth - 4, 2, 2, buttonHeight - 4, colors.pressedLight);
    
    this.registerTexture('ui_button_pressed', pressedCanvas);

    console.log('Button sprites generated');
  }

  /**
   * Generate panel/frame sprites for UI containers
   * Used for menus, dialogs, and info panels
   */
  generatePanelSprites() {
    const colors = this.colors.ui.menu;
    const panelWidth = 200;
    const panelHeight = 150;

    // ============================================
    // PANEL BACKGROUND
    // ============================================
    const panelCanvas = this.createCanvas(panelWidth, panelHeight);
    const panelCtx = this.getContext(panelCanvas);
    
    // Outer border
    this.drawRect(panelCtx, 0, 0, panelWidth, panelHeight, colors.title);
    
    // Inner border
    this.drawRect(panelCtx, 2, 2, panelWidth - 4, panelHeight - 4, colors.text);
    
    // Background
    this.drawRect(panelCtx, 4, 4, panelWidth - 8, panelHeight - 8, colors.background);
    
    // Gradient effect
    this.drawRect(panelCtx, 4, 4, panelWidth - 8, 10, colors.backgroundGradient);
    
    // Corner decorations
    // Top-left
    this.drawRect(panelCtx, 4, 4, 4, 4, colors.title);
    // Top-right
    this.drawRect(panelCtx, panelWidth - 8, 4, 4, 4, colors.title);
    // Bottom-left
    this.drawRect(panelCtx, 4, panelHeight - 8, 4, 4, colors.title);
    // Bottom-right
    this.drawRect(panelCtx, panelWidth - 8, panelHeight - 8, 4, 4, colors.title);
    
    this.registerTexture('ui_panel_bg', panelCanvas);

    // ============================================
    // MENU OVERLAY (semi-transparent background)
    // ============================================
    const overlayWidth = 320;
    const overlayHeight = 240;
    const overlayCanvas = this.createCanvas(overlayWidth, overlayHeight);
    const overlayCtx = overlayCanvas.getContext('2d');
    
    // Semi-transparent black overlay
    overlayCtx.imageSmoothingEnabled = false;
    overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    overlayCtx.fillRect(0, 0, overlayWidth, overlayHeight);
    
    this.registerTexture('ui_menu_overlay', overlayCanvas);

    // ============================================
    // SCORE DISPLAY PANEL (smaller panel for score)
    // ============================================
    const scoreWidth = 120;
    const scoreHeight = 32;
    const scoreCanvas = this.createCanvas(scoreWidth, scoreHeight);
    const scoreCtx = this.getContext(scoreCanvas);
    
    const scoreColors = this.colors.ui.score;
    
    // Panel border
    this.drawRect(scoreCtx, 0, 0, scoreWidth, scoreHeight, colors.text);
    
    // Panel background
    this.drawRect(scoreCtx, 2, 2, scoreWidth - 4, scoreHeight - 4, colors.background);
    
    // Inner highlight
    this.drawRect(scoreCtx, 2, 2, scoreWidth - 4, 2, colors.backgroundGradient);
    
    this.registerTexture('ui_score_panel', scoreCanvas);

    // ============================================
    // LEVEL INDICATOR PANEL
    // ============================================
    const levelWidth = 80;
    const levelHeight = 24;
    const levelCanvas = this.createCanvas(levelWidth, levelHeight);
    const levelCtx = this.getContext(levelCanvas);
    
    const levelColors = this.colors.ui.level;
    
    // Panel border
    this.drawRect(levelCtx, 0, 0, levelWidth, levelHeight, colors.text);
    
    // Panel background
    this.drawRect(levelCtx, 2, 2, levelWidth - 4, levelHeight - 4, colors.background);
    
    // Decorative elements
    this.drawRect(levelCtx, 4, 4, 4, levelHeight - 8, levelColors.number);
    this.drawRect(levelCtx, levelWidth - 8, 4, 4, levelHeight - 8, levelColors.number);
    
    this.registerTexture('ui_level_panel', levelCanvas);

    console.log('Panel sprites generated');
  }
}

export default SpriteGenerator;
