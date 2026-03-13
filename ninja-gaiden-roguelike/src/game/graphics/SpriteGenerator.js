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
  // ENEMY SPRITES (Calls both melee and ranged)
  // ============================================

  generateEnemySprites() {
    this.generateMeleeEnemySprites();
    this.generateRangedEnemySprites();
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
  // TILE SPRITE GENERATION (Placeholder)
  // ============================================

  generateTileSprites() {
    // TODO: Implement tile sprite generation
    console.log('Tile sprites - placeholder');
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
  // UI SPRITE GENERATION (Placeholder)
  // ============================================

  generateUISprites() {
    // TODO: Implement UI sprite generation
    console.log('UI sprites - placeholder');
  }
}

export default SpriteGenerator;
