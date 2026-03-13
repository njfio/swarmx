/**
 * SpriteGenerator - Procedural sprite generation system
 * 
 * Creates all character and item sprites programmatically using Phaser's
 * Graphics object. This eliminates the need for external image files
 * while maintaining a consistent pixel art aesthetic.
 */

import Phaser from 'phaser';

// Color palette constants
const COLORS = {
  PLAYER: 0x2a2a3a,
  PLAYER_ACCENT: 0x1a1a2a,
  ENEMY_GRUNT: 0x8b4513,
  ENEMY_RANGED: 0x4a0080,
  ENEMY_FLYING: 0x006400,
  BOSS: 0x8b0000,
};

export class SpriteGenerator {
  private scene: Phaser.Scene;
  private colors = COLORS;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /**
   * Generate all player character sprites and animations
   */
  generatePlayerSprites(): void {
    // Idle sprite (4 frames for breathing animation)
    this.createPlayerIdleSprite();
    
    // Running sprite (6 frames)
    this.createPlayerRunSprite();
    
    // Jumping sprite (2 frames - ascent and descent)
    this.createPlayerJumpSprite();
    
    // Attack sprites (melee combo: 3 hits)
    this.createPlayerAttackSprites();
    
    // Wall slide sprite
    this.createPlayerWallSlideSprite();
    
    // Death sprite
    this.createPlayerDeathSprite();
    
    console.log('✓ Player sprites generated');
  }

  /**
   * Generate enemy sprites for all enemy types
   */
  generateEnemySprites(): void {
    // Grunt enemy (basic melee)
    this.createGruntEnemySprites();
    
    // Ranged enemy
    this.createRangedEnemySprites();
    
    // Flying enemy
    this.createFlyingEnemySprites();
    
    // Boss enemy
    this.createBossEnemySprites();
    
    console.log('✓ Enemy sprites generated');
  }

  /**
   * Generate item sprites (pickups, power-ups)
   */
  generateItemSprites(): void {
    // Health pickup
    this.createHealthPickupSprite();
    
    // Damage boost
    this.createDamageBoostSprite();
    
    // Speed boost
    this.createSpeedBoostSprite();
    
    // Score treasure
    this.createTreasureSprite();
    
    // Weapon upgrade
    this.createWeaponUpgradeSprite();
    
    console.log('✓ Item sprites generated');
  }

  /**
   * Generate projectile sprites
   */
  generateProjectileSprites(): void {
    // Shuriken
    this.createShurikenSprite();
    
    // Enemy projectile
    this.createEnemyProjectileSprite();
    
    console.log('✓ Projectile sprites generated');
  }

  // ============ Player Sprite Creation Methods ============

  private createPlayerIdleSprite(): void {
    const key = 'player_idle';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 16;
    const frameHeight = 24;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const breathOffset = Math.sin(i * Math.PI / 2) * 0.5;
      
      // Body
      graphics.fillStyle(this.colors.PLAYER, 1);
      graphics.fillRect(offsetX + 4, 8 + breathOffset, 8, 12);
      
      // Head
      graphics.fillStyle(0xffcc99, 1);
      graphics.fillRect(offsetX + 5, 2 + breathOffset, 6, 6);
      
      // Mask/bandana
      graphics.fillStyle(0x333333, 1);
      graphics.fillRect(offsetX + 5, 4 + breathOffset, 6, 2);
      
      // Eyes
      graphics.fillStyle(0xffffff, 1);
      graphics.fillRect(offsetX + 6, 4 + breathOffset, 1, 1);
      graphics.fillRect(offsetX + 9, 4 + breathOffset, 1, 1);
      
      // Legs
      graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
      graphics.fillRect(offsetX + 5, 20, 2, 4);
      graphics.fillRect(offsetX + 9, 20, 2, 4);
      
      // Sword handle
      graphics.fillStyle(0x8b4513, 1);
      graphics.fillRect(offsetX + 1, 10 + breathOffset, 3, 1);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    // Create animation
    this.scene.anims.create({
      key: 'player_idle',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  private createPlayerRunSprite(): void {
    const key = 'player_run';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 16;
    const frameHeight = 24;
    const frames = 6;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const legOffset = Math.sin(i * Math.PI / 3) * 2;
      
      // Body
      graphics.fillStyle(this.colors.PLAYER, 1);
      graphics.fillRect(offsetX + 4, 8, 8, 10);
      
      // Head
      graphics.fillStyle(0xffcc99, 1);
      graphics.fillRect(offsetX + 5, 2, 6, 6);
      
      // Bandana flowing
      graphics.fillStyle(0x333333, 1);
      graphics.fillRect(offsetX + 5, 4, 6, 2);
      graphics.fillRect(offsetX + 10, 5, 2 + (i % 2), 1);
      
      // Legs in motion
      graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
      graphics.fillRect(offsetX + 4 + legOffset, 18, 3, 6);
      graphics.fillRect(offsetX + 9 - legOffset, 18, 3, 6);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'player_run',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 5 }),
      frameRate: 12,
      repeat: -1,
    });
  }

  private createPlayerJumpSprite(): void {
    const key = 'player_jump';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 16;
    const frameHeight = 24;
    
    const graphics = this.scene.add.graphics();
    
    // Frame 1: Rising
    graphics.fillStyle(this.colors.PLAYER, 1);
    graphics.fillRect(4, 6, 8, 10);
    graphics.fillStyle(0xffcc99, 1);
    graphics.fillRect(5, 0, 6, 6);
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(5, 2, 6, 2);
    // Legs tucked
    graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
    graphics.fillRect(5, 16, 2, 3);
    graphics.fillRect(9, 16, 2, 3);
    
    // Frame 2: Falling
    const ox = frameWidth;
    graphics.fillStyle(this.colors.PLAYER, 1);
    graphics.fillRect(ox + 4, 8, 8, 10);
    graphics.fillStyle(0xffcc99, 1);
    graphics.fillRect(ox + 5, 2, 6, 6);
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(ox + 5, 4, 6, 2);
    // Legs extended
    graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
    graphics.fillRect(ox + 4, 18, 2, 5);
    graphics.fillRect(ox + 10, 18, 2, 5);
    
    graphics.generateTexture(key, frameWidth * 2, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'player_jump_up',
      frames: [{ key, frame: 0 }],
      frameRate: 1,
    });
    
    this.scene.anims.create({
      key: 'player_jump_down',
      frames: [{ key, frame: 1 }],
      frameRate: 1,
    });
  }

  private createPlayerAttackSprites(): void {
    // Attack 1 (fast horizontal slash)
    this.createSingleAttackSprite('player_attack_1', 0);
    // Attack 2 (diagonal slash)
    this.createSingleAttackSprite('player_attack_2', 1);
    // Attack 3 (powerful uppercut slash)
    this.createSingleAttackSprite('player_attack_3', 2);
  }

  private createSingleAttackSprite(key: string, variant: number): void {
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 24; // Wider to accommodate sword swing
    const frameHeight = 24;
    const frames = 3; // startup, active, recovery
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      
      // Body
      graphics.fillStyle(this.colors.PLAYER, 1);
      graphics.fillRect(offsetX + 8, 8, 8, 12);
      
      // Head
      graphics.fillStyle(0xffcc99, 1);
      graphics.fillRect(offsetX + 9, 2, 6, 6);
      
      // Legs
      graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
      graphics.fillRect(offsetX + 9, 20, 2, 4);
      graphics.fillRect(offsetX + 13, 20, 2, 4);
      
      // Sword arc (different for each variant)
      graphics.fillStyle(0xcccccc, 1);
      graphics.lineStyle(2, 0xcccccc, 1);
      
      if (variant === 0) {
        // Horizontal slash
        graphics.fillRect(offsetX + 16 + i * 2, 10, 6, 2);
      } else if (variant === 1) {
        // Diagonal
        graphics.fillRect(offsetX + 16 + i, 8 + i * 2, 6, 2);
      } else {
        // Uppercut
        graphics.fillRect(offsetX + 14, 6 - i * 2, 2, 8);
      }
      
      // Attack effect
      if (i === 1) {
        graphics.fillStyle(0xffffff, 0.5);
        if (variant === 0) {
          graphics.fillRect(offsetX + 18, 8, 4, 6);
        } else if (variant === 1) {
          graphics.fillRect(offsetX + 17, 6, 4, 6);
        } else {
          graphics.fillRect(offsetX + 12, 2, 6, 8);
        }
      }
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 2 }),
      frameRate: 15,
      repeat: 0,
    });
  }

  private createPlayerWallSlideSprite(): void {
    const key = 'player_wall_slide';
    if (this.scene.textures.exists(key)) return;
    
    const width = 16;
    const height = 24;
    
    const graphics = this.scene.add.graphics();
    
    // Body pressed against wall
    graphics.fillStyle(this.colors.PLAYER, 1);
    graphics.fillRect(6, 8, 8, 12);
    
    // Head
    graphics.fillStyle(0xffcc99, 1);
    graphics.fillRect(7, 2, 6, 6);
    
    // Bandana
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(7, 4, 6, 2);
    
    // Legs (one on wall, one extended)
    graphics.fillStyle(this.colors.PLAYER_ACCENT, 1);
    graphics.fillRect(6, 20, 3, 4); // On wall
    graphics.fillRect(11, 18, 3, 6); // Extended
    
    // Claws/climbing marks
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(2, 10, 2, 1);
    graphics.fillRect(2, 13, 2, 1);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'player_wall_slide',
      frames: [{ key, frame: 0 }],
      frameRate: 1,
    });
  }

  private createPlayerDeathSprite(): void {
    const key = 'player_death';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 24;
    const frameHeight = 24;
    const frames = 5;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const fallAmount = Math.min(i * 2, 8);
      const rotateAmount = i * 10;
      
      // Simplified death animation (falling and fading)
      graphics.fillStyle(this.colors.PLAYER, 1 - i * 0.15);
      
      // Body falling
      graphics.fillRect(offsetX + 4 + fallAmount, 8 + fallAmount, 8, 10);
      
      // Head
      graphics.fillStyle(0xffcc99, 1 - i * 0.15);
      graphics.fillRect(offsetX + 5 + fallAmount, 2 + fallAmount, 6, 6);
      
      // Stars/effects on death
      if (i > 1) {
        graphics.fillStyle(0xffff00, 0.5);
        for (let j = 0; j < i; j++) {
          graphics.fillRect(offsetX + 4 + j * 4, 4 - j, 2, 2);
        }
      }
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'player_death',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 4 }),
      frameRate: 8,
      repeat: 0,
    });
  }

  // ============ Enemy Sprite Creation Methods ============

  private createGruntEnemySprites(): void {
    const key = 'enemy_grunt';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 16;
    const frameHeight = 20;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const walkOffset = Math.sin(i * Math.PI / 2);
      
      // Body
      graphics.fillStyle(this.colors.ENEMY_GRUNT, 1);
      graphics.fillRect(offsetX + 4, 6 + walkOffset, 8, 10);
      
      // Head
      graphics.fillStyle(0x8b0000, 1);
      graphics.fillRect(offsetX + 5, 0 + walkOffset, 6, 6);
      
      // Eyes (angry)
      graphics.fillStyle(0xffff00, 1);
      graphics.fillRect(offsetX + 6, 2 + walkOffset, 1, 1);
      graphics.fillRect(offsetX + 9, 2 + walkOffset, 1, 1);
      
      // Legs
      graphics.fillStyle(0x4a0000, 1);
      graphics.fillRect(offsetX + 5, 16, 2, 4);
      graphics.fillRect(offsetX + 9, 16, 2, 4);
      
      // Weapon (club)
      graphics.fillStyle(0x8b4513, 1);
      graphics.fillRect(offsetX + 12, 8 + walkOffset, 3, 6);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'enemy_grunt_walk',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  private createRangedEnemySprites(): void {
    const key = 'enemy_ranged';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 16;
    const frameHeight = 20;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      
      // Body (robed figure)
      graphics.fillStyle(this.colors.ENEMY_RANGED, 1);
      graphics.fillRect(offsetX + 3, 4, 10, 12);
      
      // Hood
      graphics.fillStyle(0x6b3a7a, 1);
      graphics.fillRect(offsetX + 4, 0, 8, 6);
      
      // Eyes (glowing)
      graphics.fillStyle(0xff00ff, 1);
      graphics.fillRect(offsetX + 6, 2, 2, 1);
      graphics.fillRect(offsetX + 9, 2, 2, 1);
      
      // Staff
      graphics.fillStyle(0x8b4513, 1);
      graphics.fillRect(offsetX + 13, 2, 2, 16);
      
      // Magic orb
      graphics.fillStyle(0xff00ff, 0.8);
      graphics.fillCircle(offsetX + 14, 3, 2);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'enemy_ranged_walk',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private createFlyingEnemySprites(): void {
    const key = 'enemy_flying';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 20;
    const frameHeight = 16;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const wingOffset = Math.sin(i * Math.PI / 2) * 2;
      
      // Wings
      graphics.fillStyle(this.colors.ENEMY_FLYING, 1);
      graphics.fillRect(offsetX + 0, 4 - wingOffset, 6, 4);
      graphics.fillRect(offsetX + 14, 4 - wingOffset, 6, 4);
      
      // Body
      graphics.fillStyle(0x1a8a4a, 1);
      graphics.fillRect(offsetX + 6, 4, 8, 8);
      
      // Eyes
      graphics.fillStyle(0xffffff, 1);
      graphics.fillRect(offsetX + 8, 6, 2, 2);
      graphics.fillRect(offsetX + 11, 6, 2, 2);
      graphics.fillStyle(0x000000, 1);
      graphics.fillRect(offsetX + 9, 7, 1, 1);
      graphics.fillRect(offsetX + 12, 7, 1, 1);
      
      // Tail
      graphics.fillStyle(0x1a8a4a, 1);
      graphics.fillRect(offsetX + 10, 12, 4, 3);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'enemy_flying_fly',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 10,
      repeat: -1,
    });
  }

  private createBossEnemySprites(): void {
    const key = 'enemy_boss';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 32;
    const frameHeight = 40;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const breathe = Math.sin(i * Math.PI / 2);
      
      // Body (large, armored)
      graphics.fillStyle(this.colors.BOSS, 1);
      graphics.fillRect(offsetX + 6, 10 + breathe, 20, 24);
      
      // Head
      graphics.fillStyle(0x8b0000, 1);
      graphics.fillRect(offsetX + 8, 2 + breathe, 16, 10);
      
      // Horns
      graphics.fillStyle(0x333333, 1);
      graphics.fillRect(offsetX + 8, 0, 3, 4);
      graphics.fillRect(offsetX + 21, 0, 3, 4);
      
      // Eyes (menacing)
      graphics.fillStyle(0xffff00, 1);
      graphics.fillRect(offsetX + 11, 5 + breathe, 3, 2);
      graphics.fillRect(offsetX + 18, 5 + breathe, 3, 2);
      
      // Armor details
      graphics.fillStyle(0x666666, 1);
      graphics.fillRect(offsetX + 10, 14 + breathe, 12, 2);
      graphics.fillRect(offsetX + 10, 20 + breathe, 12, 2);
      
      // Legs
      graphics.fillStyle(0x4a0000, 1);
      graphics.fillRect(offsetX + 8, 34, 6, 6);
      graphics.fillRect(offsetX + 18, 34, 6, 6);
      
      // Weapon (large sword)
      graphics.fillStyle(0x999999, 1);
      graphics.fillRect(offsetX + 26, 8 + breathe, 4, 20);
      graphics.fillStyle(0x8b4513, 1);
      graphics.fillRect(offsetX + 24, 16 + breathe, 8, 3);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'enemy_boss_idle',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  // ============ Item Sprite Creation Methods ============

  private createHealthPickupSprite(): void {
    const key = 'item_health';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Health pack (red cross)
    graphics.fillStyle(0xffffff, 1);
    graphics.fillRect(2, 2, 12, 12);
    graphics.fillStyle(0xff0000, 1);
    graphics.fillRect(6, 3, 4, 10);
    graphics.fillRect(3, 6, 10, 4);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'item_health_bob',
      frames: [{ key, frame: 0 }],
      frameRate: 1,
    });
  }

  private createDamageBoostSprite(): void {
    const key = 'item_damage';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Sword icon
    graphics.fillStyle(0xcccccc, 1);
    graphics.fillRect(7, 2, 2, 10);
    graphics.fillStyle(0xffd700, 1);
    graphics.fillRect(5, 10, 6, 2);
    graphics.fillRect(6, 12, 4, 2);
    
    // Glow effect
    graphics.fillStyle(0xffff00, 0.3);
    graphics.fillCircle(8, 8, 7);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
  }

  private createSpeedBoostSprite(): void {
    const key = 'item_speed';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Lightning bolt
    graphics.fillStyle(0x00ffff, 1);
    graphics.fillRect(8, 2, 4, 4);
    graphics.fillRect(6, 6, 4, 4);
    graphics.fillRect(10, 6, 4, 4);
    graphics.fillRect(8, 10, 4, 4);
    
    // Glow
    graphics.fillStyle(0x00ffff, 0.3);
    graphics.fillCircle(8, 8, 7);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
  }

  private createTreasureSprite(): void {
    const key = 'item_treasure';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Coin
    graphics.fillStyle(0xffd700, 1);
    graphics.fillCircle(8, 8, 6);
    graphics.fillStyle(0xffa500, 1);
    graphics.fillCircle(8, 8, 4);
    graphics.fillStyle(0xffd700, 1);
    graphics.fillRect(7, 4, 2, 8);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
  }

  private createWeaponUpgradeSprite(): void {
    const key = 'item_weapon';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Shuriken
    graphics.fillStyle(0xcccccc, 1);
    // Star shape
    graphics.fillRect(7, 2, 2, 12);
    graphics.fillRect(2, 7, 12, 2);
    graphics.fillRect(4, 4, 2, 2);
    graphics.fillRect(10, 4, 2, 2);
    graphics.fillRect(4, 10, 2, 2);
    graphics.fillRect(10, 10, 2, 2);
    
    // Glow
    graphics.fillStyle(0x88ccff, 0.3);
    graphics.fillCircle(8, 8, 7);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
  }

  // ============ Projectile Sprite Creation Methods ============

  private createShurikenSprite(): void {
    const key = 'projectile_shuriken';
    if (this.scene.textures.exists(key)) return;
    
    const frameWidth = 12;
    const frameHeight = 12;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const offsetX = i * frameWidth;
      const rotation = i * 45;
      
      // Shuriken (simplified rotating star)
      graphics.fillStyle(0xcccccc, 1);
      
      if (i % 2 === 0) {
        // Plus shape
        graphics.fillRect(offsetX + 5, 1, 2, 10);
        graphics.fillRect(offsetX + 1, 5, 10, 2);
      } else {
        // X shape
        graphics.fillRect(offsetX + 3, 3, 2, 2);
        graphics.fillRect(offsetX + 5, 5, 2, 2);
        graphics.fillRect(offsetX + 7, 7, 2, 2);
        graphics.fillRect(offsetX + 7, 3, 2, 2);
        graphics.fillRect(offsetX + 5, 5, 2, 2);
        graphics.fillRect(offsetX + 3, 7, 2, 2);
      }
      
      // Center
      graphics.fillStyle(0x666666, 1);
      graphics.fillRect(offsetX + 5, 5, 2, 2);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'shuriken_spin',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 20,
      repeat: -1,
    });
  }

  private createEnemyProjectileSprite(): void {
    const key = 'projectile_enemy';
    if (this.scene.textures.exists(key)) return;
    
    const graphics = this.scene.add.graphics();
    
    // Magic projectile
    graphics.fillStyle(0xff00ff, 1);
    graphics.fillCircle(6, 6, 5);
    graphics.fillStyle(0xffffff, 0.8);
    graphics.fillCircle(6, 6, 3);
    graphics.fillStyle(0xff00ff, 0.5);
    graphics.fillCircle(6, 6, 8);
    
    graphics.generateTexture(key, 16, 16);
    graphics.destroy();
  }
}
