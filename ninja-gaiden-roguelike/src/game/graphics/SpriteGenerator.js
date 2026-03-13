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
  // PLAYER SPRITE GENERATION (Placeholder)
  // ============================================

  generatePlayerSprites() {
    // TODO: Implement player sprite generation
    console.log('Player sprites - placeholder');
  }

  // ============================================
  // RANGED ENEMY SPRITE GENERATION (Placeholder)
  // ============================================

  generateRangedEnemySprites() {
    // TODO: Implement ranged enemy sprite generation
    console.log('Ranged enemy sprites - placeholder');
  }

  // ============================================
  // ENEMY SPRITES (Calls both melee and ranged)
  // ============================================

  generateEnemySprites() {
    this.generateMeleeEnemySprites();
    this.generateRangedEnemySprites();
  }

  // ============================================
  // ITEM SPRITE GENERATION (Placeholder)
  // ============================================

  generateItemSprites() {
    // TODO: Implement item sprite generation
    console.log('Item sprites - placeholder');
  }

  // ============================================
  // TILE SPRITE GENERATION (Placeholder)
  // ============================================

  generateTileSprites() {
    // TODO: Implement tile sprite generation
    console.log('Tile sprites - placeholder');
  }

  // ============================================
  // PARTICLE TEXTURE GENERATION (Placeholder)
  // ============================================

  generateParticleTextures() {
    // TODO: Implement particle texture generation
    console.log('Particle textures - placeholder');
  }

  // ============================================
  // UI SPRITE GENERATION (Placeholder)
  // ============================================

  generateUISprites() {
    // TODO: Implement UI sprite generation
    console.log('UI sprites - placeholder');
  }
}

export default SpriteGenerator;
