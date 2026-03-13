/**
 * TilesetGenerator - Procedural dungeon tile generation
 * 
 * Creates all tilemap tiles programmatically for dungeon rendering.
 * Generates walls, floors, platforms, decorative elements, and environmental effects.
 * 
 * Supports multiple dungeon themes: cave, castle, forest, dungeon, temple
 */

import Phaser from 'phaser';
import { DUNGEON_BALANCE } from '../config/balance';

// Tile size constant
const TILE_SIZE = 32;

// Theme color palettes
const THEME_COLORS = {
  cave: {
    wallPrimary: 0x4a4a5a,
    wallSecondary: 0x3a3a4a,
    wallHighlight: 0x5a5a6a,
    floorPrimary: 0x2a2a3a,
    floorSecondary: 0x252530,
    accent: 0x6a8090,
    hazard: 0xff6644,
  },
  castle: {
    wallPrimary: 0x5a5a6a,
    wallSecondary: 0x4a4a5a,
    wallHighlight: 0x6a6a7a,
    floorPrimary: 0x3a3a4a,
    floorSecondary: 0x353545,
    accent: 0x8a6a4a,
    hazard: 0x880000,
  },
  forest: {
    wallPrimary: 0x3a5a3a,
    wallSecondary: 0x2a4a2a,
    wallHighlight: 0x4a6a4a,
    floorPrimary: 0x2a3a2a,
    floorSecondary: 0x253525,
    accent: 0x5a8a3a,
    hazard: 0x44aa22,
  },
  dungeon: {
    wallPrimary: 0x3a3a4a,
    wallSecondary: 0x2a2a3a,
    wallHighlight: 0x4a4a5a,
    floorPrimary: 0x1a1a2a,
    floorSecondary: 0x151520,
    accent: 0x5a5a7a,
    hazard: 0x8844aa,
  },
  temple: {
    wallPrimary: 0x6a6a5a,
    wallSecondary: 0x5a5a4a,
    wallHighlight: 0x7a7a6a,
    floorPrimary: 0x4a4a3a,
    floorSecondary: 0x454535,
    accent: 0xaa8844,
    hazard: 0xffaa00,
  },
} as const;

type ThemeName = keyof typeof THEME_COLORS;

export class TilesetGenerator {
  private scene: Phaser.Scene;
  private tileSize = TILE_SIZE;
  private currentTheme: ThemeName = 'dungeon';

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /**
   * Generate all tileset tiles for a specific theme
   */
  generateTiles(theme: ThemeName = 'dungeon'): void {
    this.currentTheme = theme;
    const colors = THEME_COLORS[theme];
    
    this.generateWallTiles(colors);
    this.generateFloorTiles(colors);
    this.generatePlatformTiles(colors);
    this.generateDecorativeTiles(colors);
    this.generateDoorTiles(colors);
    this.generateHazardTiles(colors);
    this.generateWaterTiles(colors);
    this.generateLavaTiles(colors);
    this.generateAnimatedTiles(colors);
    this.generateStairTiles(colors);
    this.generateChestTiles(colors);
    
    console.log(`✓ Tileset generated for theme: ${theme}`);
  }

  /**
   * Generate all themes at once for theme switching
   */
  generateAllThemes(): void {
    const themes: ThemeName[] = ['cave', 'castle', 'forest', 'dungeon', 'temple'];
    themes.forEach(theme => {
      this.generateTiles(theme);
    });
  }

  /**
   * Generate wall tiles (solid, non-passable)
   */
  private generateWallTiles(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_wall_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Main wall tile (stone brick pattern)
    graphics.fillStyle(colors.wallPrimary, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Brick pattern
    graphics.fillStyle(colors.wallSecondary, 1);
    // Horizontal lines
    graphics.fillRect(0, 3, ts, 1);
    graphics.fillRect(0, 7, ts, 1);
    graphics.fillRect(0, 11, ts, 1);
    graphics.fillRect(0, 15, ts, 1);
    graphics.fillRect(0, 19, ts, 1);
    graphics.fillRect(0, 23, ts, 1);
    graphics.fillRect(0, 27, ts, 1);
    // Vertical lines (offset pattern)
    graphics.fillRect(4, 0, 1, 4);
    graphics.fillRect(12, 0, 1, 4);
    graphics.fillRect(0, 4, 1, 4);
    graphics.fillRect(8, 4, 1, 4);
    graphics.fillRect(4, 8, 1, 4);
    graphics.fillRect(12, 8, 1, 4);
    graphics.fillRect(0, 12, 1, 4);
    graphics.fillRect(8, 12, 1, 4);
    graphics.fillRect(4, 16, 1, 4);
    graphics.fillRect(12, 16, 1, 4);
    graphics.fillRect(0, 20, 1, 4);
    graphics.fillRect(8, 20, 1, 4);
    graphics.fillRect(4, 24, 1, 4);
    graphics.fillRect(12, 24, 1, 4);
    graphics.fillRect(0, 28, 1, 4);
    graphics.fillRect(8, 28, 1, 4);
    
    // Highlight (top-left edge)
    graphics.fillStyle(colors.wallHighlight, 1);
    graphics.fillRect(0, 0, ts, 1);
    graphics.fillRect(0, 0, 1, ts);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Wall top edge
    this.generateWallTopTile(colors);
    
    // Wall corner variants
    this.generateWallCornerTiles(colors);
  }

  private generateWallTopTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_wall_top_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Wall top (darker, with edge detail)
    graphics.fillStyle(colors.wallSecondary, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Top edge highlight
    graphics.fillStyle(colors.wallHighlight, 1);
    graphics.fillRect(0, 0, ts, 2);
    
    // Brick texture
    graphics.fillStyle(colors.wallSecondary, 1);
    graphics.fillRect(0, 4, ts, 1);
    graphics.fillRect(0, 8, ts, 1);
    graphics.fillRect(0, 12, ts, 1);
    graphics.fillRect(0, 16, ts, 1);
    graphics.fillRect(0, 20, ts, 1);
    graphics.fillRect(0, 24, ts, 1);
    graphics.fillRect(0, 28, ts, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  private generateWallCornerTiles(colors: typeof THEME_COLORS.cave): void {
    // Wall corner left
    const keyLeft = `tile_wall_corner_left_${this.currentTheme}`;
    if (!this.scene.textures.exists(keyLeft)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(colors.wallPrimary, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Right edge shadow
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(ts - 2, 0, 2, ts);
      
      // Highlight
      graphics.fillStyle(colors.wallHighlight, 1);
      graphics.fillRect(0, 0, 1, ts);
      
      graphics.generateTexture(keyLeft, ts, ts);
      graphics.destroy();
    }
    
    // Wall corner right
    const keyRight = `tile_wall_corner_right_${this.currentTheme}`;
    if (!this.scene.textures.exists(keyRight)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(colors.wallPrimary, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Left edge shadow
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(0, 0, 2, ts);
      
      // Highlight
      graphics.fillStyle(colors.wallHighlight, 1);
      graphics.fillRect(ts - 1, 0, 1, ts);
      
      graphics.generateTexture(keyRight, ts, ts);
      graphics.destroy();
    }
  }

  /**
   * Generate floor tiles
   */
  private generateFloorTiles(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_floor_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Base floor color
    graphics.fillStyle(colors.floorPrimary, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Floor pattern (subtle variation)
    graphics.fillStyle(colors.floorSecondary, 1);
    graphics.fillRect(2, 2, 3, 3);
    graphics.fillRect(10, 8, 4, 4);
    graphics.fillRect(5, 12, 3, 3);
    graphics.fillRect(18, 4, 3, 3);
    graphics.fillRect(24, 16, 4, 4);
    graphics.fillRect(8, 24, 3, 3);
    graphics.fillRect(20, 22, 4, 4);
    
    // Edge highlight
    graphics.fillStyle(colors.wallHighlight, 1);
    graphics.fillRect(0, 0, ts, 1);
    
    // Add theme-specific details
    this.addFloorDetails(graphics, colors, ts);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Floor variation tiles
    this.generateFloorVariationTiles(colors);
  }

  private addFloorDetails(graphics: Phaser.GameObjects.Graphics, colors: typeof THEME_COLORS.cave, ts: number): void {
    switch (this.currentTheme) {
      case 'cave':
        // Stalactite shadows
        graphics.fillStyle(colors.wallSecondary, 0.3);
        graphics.fillCircle(8, 4, 2);
        graphics.fillCircle(24, 6, 3);
        break;
      case 'castle':
        // Tile grout lines
        graphics.fillStyle(colors.wallSecondary, 0.5);
        graphics.fillRect(0, ts/2, ts, 1);
        graphics.fillRect(ts/2, 0, 1, ts);
        break;
      case 'forest':
        // Leaf debris
        graphics.fillStyle(colors.accent, 0.4);
        graphics.fillRect(6, 14, 4, 2);
        graphics.fillRect(22, 8, 3, 2);
        graphics.fillRect(12, 26, 5, 2);
        break;
      case 'dungeon':
        // Blood stains
        graphics.fillStyle(0x660000, 0.2);
        graphics.fillCircle(16, 20, 4);
        graphics.fillCircle(8, 8, 2);
        break;
      case 'temple':
        // Gold inlay
        graphics.fillStyle(colors.accent, 0.3);
        graphics.fillRect(0, ts/2 - 1, ts, 2);
        graphics.fillRect(ts/2 - 1, 0, 2, ts);
        break;
    }
  }

  private generateFloorVariationTiles(colors: typeof THEME_COLORS.cave): void {
    // Floor variant 1 (crack)
    const key1 = `tile_floor_crack_${this.currentTheme}`;
    if (!this.scene.textures.exists(key1)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(colors.floorPrimary, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Crack pattern
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(4, 0, 1, 8);
      graphics.fillRect(4, 8, 4, 1);
      graphics.fillRect(8, 8, 1, 4);
      graphics.fillRect(12, 10, 1, 6);
      graphics.fillRect(16, 20, 1, 8);
      graphics.fillRect(16, 28, 4, 1);
      graphics.fillRect(20, 20, 1, 8);
      
      graphics.generateTexture(key1, ts, ts);
      graphics.destroy();
    }
    
    // Floor variant 2 (stain)
    const key2 = `tile_floor_stain_${this.currentTheme}`;
    if (!this.scene.textures.exists(key2)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(colors.floorPrimary, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Dark stain
      graphics.fillStyle(colors.floorSecondary, 1);
      graphics.fillCircle(8, 10, 4);
      graphics.fillCircle(12, 6, 2);
      graphics.fillCircle(20, 18, 3);
      graphics.fillCircle(24, 28, 5);
      
      graphics.generateTexture(key2, ts, ts);
      graphics.destroy();
    }
    
    // Floor variant 3 (moss/debris)
    const key3 = `tile_floor_debris_${this.currentTheme}`;
    if (!this.scene.textures.exists(key3)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(colors.floorPrimary, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Debris based on theme
      graphics.fillStyle(colors.accent, 0.4);
      if (this.currentTheme === 'forest') {
        // Leaves
        graphics.fillRect(4, 8, 6, 2);
        graphics.fillRect(18, 14, 4, 2);
        graphics.fillRect(10, 24, 8, 2);
      } else if (this.currentTheme === 'cave') {
        // Rocks
        graphics.fillRect(6, 12, 4, 4);
        graphics.fillRect(20, 6, 3, 3);
        graphics.fillRect(14, 22, 5, 3);
      } else {
        // Generic debris
        graphics.fillRect(8, 8, 3, 3);
        graphics.fillRect(20, 16, 4, 2);
        graphics.fillRect(12, 26, 3, 4);
      }
      
      graphics.generateTexture(key3, ts, ts);
      graphics.destroy();
    }
  }

  /**
   * Generate platform tiles (one-way platforms)
   */
  private generatePlatformTiles(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_platform_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Platform top surface
    graphics.fillStyle(colors.accent, 1);
    graphics.fillRect(0, 0, ts, 6);
    
    // Wood grain / texture
    graphics.fillStyle(colors.wallSecondary, 1);
    graphics.fillRect(0, 2, ts, 1);
    graphics.fillRect(0, 4, ts, 1);
    
    // Support beam below
    graphics.fillStyle(colors.wallPrimary, 1);
    graphics.fillRect(2, 6, 3, ts - 6);
    graphics.fillRect(ts - 5, 6, 3, ts - 6);
    
    // Highlight
    graphics.fillStyle(colors.wallHighlight, 1);
    graphics.fillRect(0, 0, ts, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Platform middle segment
    const keyMid = `tile_platform_mid_${this.currentTheme}`;
    if (!this.scene.textures.exists(keyMid)) {
      const g = this.scene.add.graphics();
      g.fillStyle(colors.accent, 1);
      g.fillRect(0, 0, ts, 4);
      g.fillStyle(colors.wallSecondary, 1);
      g.fillRect(0, 1, ts, 1);
      g.fillRect(0, 3, ts, 1);
      g.generateTexture(keyMid, ts, 4);
      g.destroy();
    }
  }

  /**
   * Generate decorative tiles
   */
  private generateDecorativeTiles(colors: typeof THEME_COLORS.cave): void {
    // Torch
    this.generateTorchTile(colors);
    
    // Skull decoration
    this.generateSkullTile(colors);
    
    // Chain
    this.generateChainTile(colors);
    
    // Barrel
    this.generateBarrelTile(colors);
    
    // Theme-specific decorations
    this.generateThemeDecorations(colors);
  }

  private generateThemeDecorations(colors: typeof THEME_COLORS.cave): void {
    switch (this.currentTheme) {
      case 'cave':
        this.generateCrystalTile(colors);
        this.generateMushroomTile(colors);
        break;
      case 'castle':
        this.generateBannerTile(colors);
        this.generateArmorStandTile(colors);
        break;
      case 'forest':
        this.generateVineTile(colors);
        this.generateFlowerTile(colors);
        break;
      case 'dungeon':
        this.generateManacleTile(colors);
        this.generateRackTile(colors);
        break;
      case 'temple':
        this.generateStatueTile(colors);
        this.generateIncenseTile(colors);
        break;
    }
  }

  private generateCrystalTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_crystal_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const glow = Math.sin(i * Math.PI / 2) * 0.3 + 0.7;
      
      // Crystal base
      graphics.fillStyle(0x4488aa, 1);
      graphics.fillRect(ox + 8, 12, 4, 8);
      graphics.fillRect(ox + 4, 20, 12, 4);
      
      // Crystal tip
      graphics.fillStyle(0x66bbdd, glow);
      graphics.fillRect(ox + 9, 4, 2, 8);
      graphics.fillRect(ox + 7, 8, 6, 4);
      
      // Glow effect
      graphics.fillStyle(0x88ddff, glow * 0.3);
      graphics.fillCircle(ox + 12, 12, 6);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `crystal_glow_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private generateMushroomTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_mushroom_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Stem
    graphics.fillStyle(0xddccbb, 1);
    graphics.fillRect(10, 18, 4, 10);
    
    // Cap
    graphics.fillStyle(0x884422, 1);
    graphics.fillRect(6, 12, 12, 6);
    graphics.fillRect(8, 10, 8, 2);
    
    // Spots
    graphics.fillStyle(0xffeedd, 1);
    graphics.fillRect(8, 14, 2, 2);
    graphics.fillRect(14, 14, 2, 2);
    
    // Glow (bioluminescent)
    graphics.fillStyle(0x44ff88, 0.2);
    graphics.fillCircle(12, 14, 8);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  private generateBannerTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_banner_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts * 2;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const sway = Math.sin(i * Math.PI / 2) * 2;
      
      // Pole
      graphics.fillStyle(0x888888, 1);
      graphics.fillRect(ox + 6, 0, 2, frameHeight);
      
      // Banner (red with gold trim)
      graphics.fillStyle(0xcc2222, 1);
      graphics.fillRect(ox + 8, 8, 16 + sway, 32);
      
      // Gold trim
      graphics.fillStyle(0xffcc00, 1);
      graphics.fillRect(ox + 8, 8, 16 + sway, 2);
      graphics.fillRect(ox + 8, 38, 16 + sway, 2);
      
      // Crest
      graphics.fillStyle(0xffcc00, 1);
      graphics.fillRect(ox + 12, 16, 8, 8);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `banner_sway_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 4,
      repeat: -1,
    });
  }

  private generateArmorStandTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_armor_stand_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Stand base
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(8, height - 8, width - 16, 8);
    
    // Pole
    graphics.fillStyle(0x888888, 1);
    graphics.fillRect(width/2 - 2, 16, 4, height - 24);
    
    // Helmet
    graphics.fillStyle(0xaaaaaa, 1);
    graphics.fillRect(width/2 - 8, 8, 16, 12);
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(width/2 - 4, 14, 8, 4);
    
    // Shoulder pads
    graphics.fillStyle(0x999999, 1);
    graphics.fillRect(width/2 - 16, 24, 12, 8);
    graphics.fillRect(width/2 + 4, 24, 12, 8);
    
    // Chest plate
    graphics.fillStyle(0xaaaaaa, 1);
    graphics.fillRect(width/2 - 10, 32, 20, 24);
    
    // Details
    graphics.fillStyle(0xffcc00, 1);
    graphics.fillRect(width/2 - 2, 36, 4, 4);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  private generateVineTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_vine_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Vine stem
    graphics.fillStyle(0x228822, 1);
    graphics.fillRect(12, 0, 4, height);
    
    // Leaves
    graphics.fillStyle(0x33aa33, 1);
    graphics.fillRect(8, 8, 8, 4);
    graphics.fillRect(4, 20, 8, 4);
    graphics.fillRect(12, 36, 8, 4);
    graphics.fillRect(8, 52, 8, 4);
    graphics.fillRect(4, 68, 8, 4);
    
    // Tendrils
    graphics.fillStyle(0x44bb44, 1);
    graphics.fillRect(16, 12, 4, 2);
    graphics.fillRect(0, 24, 4, 2);
    graphics.fillRect(16, 40, 4, 2);
    graphics.fillRect(0, 56, 4, 2);
    
    graphics.generateTexture(key, ts, height);
    graphics.destroy();
  }

  private generateFlowerTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_flower_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const sway = Math.sin(i * Math.PI / 2);
      
      // Stem
      graphics.fillStyle(0x228822, 1);
      graphics.fillRect(ox + 14, 16, 4, 16);
      
      // Petals
      graphics.fillStyle(0xff66aa, 1);
      graphics.fillRect(ox + 8 + sway, 8, 6, 6);
      graphics.fillRect(ox + 18 - sway, 8, 6, 6);
      graphics.fillRect(ox + 8 + sway, 14, 6, 6);
      graphics.fillRect(ox + 18 - sway, 14, 6, 6);
      
      // Center
      graphics.fillStyle(0xffcc00, 1);
      graphics.fillRect(ox + 12, 10, 8, 8);
      
      // Leaves
      graphics.fillStyle(0x33aa33, 1);
      graphics.fillRect(ox + 6, 20, 6, 4);
      graphics.fillRect(ox + 20, 22, 6, 4);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `flower_sway_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private generateManacleTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_manacle_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const height = ts * 2;
    const graphics = this.scene.add.graphics();
    
    // Chain
    graphics.fillStyle(0x666666, 1);
    for (let i = 0; i < 4; i++) {
      const y = i * 8;
      graphics.fillRect(14, y + 2, 4, 4);
      graphics.fillRect(13, y + 1, 6, 1);
      graphics.fillRect(13, y + 6, 6, 1);
    }
    
    // Manacle
    graphics.fillStyle(0x888888, 1);
    graphics.fillRect(8, 32, 16, 6);
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(10, 34, 12, 2);
    
    // Blood stains
    graphics.fillStyle(0x660000, 0.5);
    graphics.fillRect(12, 36, 2, 2);
    graphics.fillRect(18, 38, 2, 2);
    
    graphics.generateTexture(key, ts, height);
    graphics.destroy();
  }

  private generateRackTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_rack_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 3;
    const height = ts * 2;
    const graphics = this.scene.add.graphics();
    
    // Frame
    graphics.fillStyle(0x555555, 1);
    graphics.fillRect(0, 0, 8, height);
    graphics.fillRect(width - 8, 0, 8, height);
    graphics.fillRect(0, 0, width, 8);
    
    // Rack surface
    graphics.fillStyle(0x444444, 1);
    graphics.fillRect(8, height - 8, width - 16, 8);
    
    // Chains
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(16, 8, 4, 24);
    graphics.fillRect(width - 20, 8, 4, 24);
    
    // Wheel mechanism
    graphics.fillStyle(0x888888, 1);
    graphics.fillCircle(width/2, 8, 8);
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(width/2 - 2, 0, 4, 16);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  private generateStatueTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_statue_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Pedestal
    graphics.fillStyle(0x666655, 1);
    graphics.fillRect(8, height - 16, width - 16, 16);
    
    // Body
    graphics.fillStyle(0x888877, 1);
    graphics.fillRect(width/2 - 12, 32, 24, 48);
    
    // Head
    graphics.fillStyle(0x999988, 1);
    graphics.fillRect(width/2 - 8, 16, 16, 16);
    
    // Crown/halo
    graphics.fillStyle(0xffcc00, 1);
    graphics.fillRect(width/2 - 10, 12, 20, 4);
    graphics.fillRect(width/2 - 12, 8, 4, 8);
    graphics.fillRect(width/2 + 8, 8, 4, 8);
    
    // Eyes (glowing)
    graphics.fillStyle(0xff8800, 1);
    graphics.fillRect(width/2 - 4, 22, 2, 2);
    graphics.fillRect(width/2 + 2, 22, 2, 2);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  private generateIncenseTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_incense_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const flicker = i % 2;
      
      // Bowl
      graphics.fillStyle(0x886644, 1);
      graphics.fillRect(ox + 4, 20, 24, 8);
      graphics.fillRect(ox + 8, 28, 16, 4);
      
      // Incense sticks
      graphics.fillStyle(0x665544, 1);
      graphics.fillRect(ox + 10, 8, 2, 12);
      graphics.fillRect(ox + 16, 6, 2, 14);
      graphics.fillRect(ox + 22, 10, 2, 10);
      
      // Smoke
      graphics.fillStyle(0xaaaaaa, 0.3 + flicker * 0.1);
      graphics.fillRect(ox + 10, 2, 4, 6);
      graphics.fillRect(ox + 16, 0, 4, 6);
      graphics.fillRect(ox + 22, 4, 4, 6);
      
      // Embers
      graphics.fillStyle(0xff6600, 0.8);
      graphics.fillRect(ox + 10, 8, 2, 2);
      graphics.fillRect(ox + 16, 6, 2, 2);
      graphics.fillRect(ox + 22, 10, 2, 2);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `incense_smoke_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private generateTorchTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_torch_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts * 2;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const flicker = i % 2;
      
      // Bracket
      graphics.fillStyle(0x4a4a4a, 1);
      graphics.fillRect(ox + 6, 10, 4, 22);
      graphics.fillRect(ox + 4, 28, 8, 4);
      
      // Flame (animated)
      graphics.fillStyle(0xff6600, 1);
      graphics.fillRect(ox + 5, 4 + flicker, 6, 8);
      graphics.fillStyle(0xffcc00, 1);
      graphics.fillRect(ox + 6, 5 + flicker, 4, 5);
      graphics.fillStyle(0xffffcc, 1);
      graphics.fillRect(ox + 7, 6 + flicker, 2, 3);
      
      // Light glow
      graphics.fillStyle(0xff8800, 0.2 + flicker * 0.1);
      graphics.fillCircle(ox + 8, 8, 12);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `torch_flicker_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  private generateSkullTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_skull_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Skull
    graphics.fillStyle(0xccccaa, 1);
    graphics.fillRect(4, 4, 8, 8);
    graphics.fillRect(5, 2, 6, 2);
    
    // Eye sockets
    graphics.fillStyle(0x222222, 1);
    graphics.fillRect(5, 5, 2, 3);
    graphics.fillRect(9, 5, 2, 3);
    
    // Nose
    graphics.fillRect(7, 8, 2, 2);
    
    // Jaw
    graphics.fillStyle(0xccccaa, 1);
    graphics.fillRect(5, 12, 6, 2);
    graphics.fillStyle(0x222222, 1);
    graphics.fillRect(6, 12, 1, 1);
    graphics.fillRect(9, 12, 1, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  private generateChainTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_chain_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Chain links
    graphics.fillStyle(0x666666, 1);
    for (let i = 0; i < 6; i++) {
      const y = i * 8;
      if (i % 2 === 0) {
        graphics.fillRect(5, y + 2, 6, 4);
        graphics.fillRect(6, y + 1, 4, 1);
        graphics.fillRect(6, y + 6, 4, 1);
      } else {
        graphics.fillRect(6, y + 2, 4, 4);
        graphics.fillRect(7, y + 1, 2, 1);
        graphics.fillRect(7, y + 6, 2, 1);
      }
    }
    
    graphics.generateTexture(key, ts, height);
    graphics.destroy();
  }

  private generateBarrelTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_barrel_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Barrel body
    graphics.fillStyle(0x6a4a2a, 1);
    graphics.fillRect(3, 2, 10, 12);
    
    // Barrel bands
    graphics.fillStyle(0x4a4a4a, 1);
    graphics.fillRect(2, 4, 12, 2);
    graphics.fillRect(2, 10, 12, 2);
    
    // Wood grain
    graphics.fillStyle(0x5a3a1a, 1);
    graphics.fillRect(5, 2, 1, 12);
    graphics.fillRect(10, 2, 1, 12);
    
    // Top
    graphics.fillStyle(0x7a5a3a, 1);
    graphics.fillRect(3, 0, 10, 3);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  private generateSpikeTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_spike_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Base
    graphics.fillStyle(colors.wallPrimary, 1);
    graphics.fillRect(0, 12, ts, 4);
    
    // Spikes
    graphics.fillStyle(colors.wallHighlight, 1);
    graphics.fillRect(1, 8, 2, 4);
    graphics.fillRect(5, 6, 2, 6);
    graphics.fillRect(9, 8, 2, 4);
    graphics.fillRect(13, 6, 2, 6);
    graphics.fillRect(17, 8, 2, 4);
    graphics.fillRect(21, 6, 2, 6);
    graphics.fillRect(25, 8, 2, 4);
    graphics.fillRect(29, 6, 2, 6);
    
    // Spike tips
    graphics.fillStyle(0xaaaaaa, 1);
    graphics.fillRect(1, 8, 2, 1);
    graphics.fillRect(5, 6, 2, 1);
    graphics.fillRect(9, 8, 2, 1);
    graphics.fillRect(13, 6, 2, 1);
    graphics.fillRect(17, 8, 2, 1);
    graphics.fillRect(21, 6, 2, 1);
    graphics.fillRect(25, 8, 2, 1);
    graphics.fillRect(29, 6, 2, 1);
    
    // Blood on spikes
    graphics.fillStyle(colors.hazard, 0.5);
    graphics.fillRect(5, 8, 1, 2);
    graphics.fillRect(13, 8, 1, 2);
    graphics.fillRect(21, 8, 1, 2);
    graphics.fillRect(29, 8, 1, 2);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  /**
   * Generate hazard tiles (spikes, etc.)
   */
  private generateHazardTiles(colors: typeof THEME_COLORS.cave): void {
    // Spike hazard
    this.generateSpikeTile(colors);
    
    // Thorns (forest theme)
    if (this.currentTheme === 'forest') {
      this.generateThornTile(colors);
    }
    
    // Electric (temple theme)
    if (this.currentTheme === 'temple') {
      this.generateElectricTile(colors);
    }
  }

  private generateThornTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_thorn_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const extend = i * 2;
      
      // Vine base
      graphics.fillStyle(0x228822, 1);
      graphics.fillRect(ox + 4, 16, 24, 4);
      
      // Thorns
      graphics.fillStyle(0x444433, 1);
      graphics.fillRect(ox + 8, 12 - extend, 2, 4 + extend);
      graphics.fillRect(ox + 16, 10 - extend, 2, 6 + extend);
      graphics.fillRect(ox + 24, 14 - extend, 2, 2 + extend);
      
      // Thorn tips
      graphics.fillStyle(0x666655, 1);
      graphics.fillRect(ox + 8, 12 - extend, 2, 1);
      graphics.fillRect(ox + 16, 10 - extend, 2, 1);
      graphics.fillRect(ox + 24, 14 - extend, 2, 1);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `thorn_extend_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: 0,
    });
  }

  private generateElectricTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_electric_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const zap = i % 2;
      
      // Base plate
      graphics.fillStyle(0x666666, 1);
      graphics.fillRect(ox + 4, 24, 24, 8);
      
      // Lightning bolts
      if (zap) {
        graphics.fillStyle(0x88ffff, 1);
        graphics.fillRect(ox + 12, 4, 4, 8);
        graphics.fillRect(ox + 8, 12, 8, 4);
        graphics.fillRect(ox + 16, 16, 4, 8);
        
        // Glow
        graphics.fillStyle(0x44ffff, 0.3);
        graphics.fillCircle(ox + 16, 16, 12);
      }
      
      // Conductors
      graphics.fillStyle(0x888888, 1);
      graphics.fillRect(ox + 8, 20, 4, 4);
      graphics.fillRect(ox + 20, 20, 4, 4);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `electric_zap_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 12,
      repeat: -1,
    });
  }

  /**
   * Generate door/transition tiles
   */
  private generateDoorTiles(colors: typeof THEME_COLORS.cave): void {
    // Exit door
    this.generateExitDoorTile(colors);
    
    // Locked door
    this.generateLockedDoorTile(colors);
  }

  private generateExitDoorTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_exit_door_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts * 2;
    const frameHeight = ts * 3;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const glow = Math.sin(i * Math.PI / 2) * 0.3 + 0.7;
      
      // Door frame
      graphics.fillStyle(colors.wallPrimary, 1);
      graphics.fillRect(ox + 0, 0, frameWidth, frameHeight);
      
      // Inner glow
      graphics.fillStyle(0x00ff88, glow);
      graphics.fillRect(ox + 4, 4, frameWidth - 8, frameHeight - 8);
      
      // Arch
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(ox + 2, 0, frameWidth - 4, 8);
      
      // Portal swirl effect
      graphics.fillStyle(0x00ffaa, glow * 0.5);
      graphics.fillRect(ox + 8, 12 + i * 2, 8, 4);
      graphics.fillRect(ox + 8, 32 - i * 2, 8, 4);
      
      // Particle effects
      graphics.fillStyle(0x88ffcc, glow * 0.3);
      for (let j = 0; j < 3; j++) {
        const px = ox + 8 + (j * 8) + (i * 2);
        const py = 20 + Math.sin(i + j) * 8;
        graphics.fillRect(px, py, 2, 2);
      }
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `exit_door_glow_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private generateLockedDoorTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_locked_door_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Door frame
    graphics.fillStyle(colors.accent, 1);
    graphics.fillRect(0, 0, width, height);
    
    // Door panels
    graphics.fillStyle(colors.wallPrimary, 1);
    graphics.fillRect(4, 8, width - 8, 16);
    graphics.fillRect(4, 28, width - 8, 16);
    
    // Metal bands
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(0, 24, width, 4);
    
    // Lock
    graphics.fillStyle(0xffd700, 1);
    graphics.fillRect(12, 28, 8, 8);
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(14, 32, 4, 2);
    
    // Keyhole
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(15, 30, 2, 2);
    
    // Theme-specific details
    if (this.currentTheme === 'castle') {
      // Castle emblem
      graphics.fillStyle(colors.wallHighlight, 1);
      graphics.fillRect(8, 12, 8, 8);
      graphics.fillRect(6, 14, 2, 4);
      graphics.fillRect(18, 14, 2, 4);
    } else if (this.currentTheme === 'temple') {
      // Temple rune
      graphics.fillStyle(0xffaa00, 1);
      graphics.fillRect(10, 12, 4, 4);
      graphics.fillRect(12, 10, 4, 8);
    }
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Generate water tiles
   */
  private generateWaterTiles(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_water_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const wave = Math.sin(i * Math.PI / 2) * 2;
      
      // Water base
      graphics.fillStyle(0x2266aa, 0.7);
      graphics.fillRect(ox + 0, 0, ts, ts);
      
      // Waves
      graphics.fillStyle(0x4488cc, 0.5);
      graphics.fillRect(ox + 0, 4 + wave, ts, 2);
      graphics.fillRect(ox + 0, 12 - wave, ts, 2);
      graphics.fillRect(ox + 0, 20 + wave, ts, 2);
      graphics.fillRect(ox + 0, 28 - wave, ts, 2);
      
      // Highlights
      graphics.fillStyle(0x66aaee, 0.3);
      graphics.fillRect(ox + 4, 6 + wave, 8, 1);
      graphics.fillRect(ox + 16, 14 - wave, 10, 1);
      graphics.fillRect(ox + 8, 22 + wave, 6, 1);
      
      // Sparkles
      if (i % 2 === 0) {
        graphics.fillStyle(0xffffff, 0.6);
        graphics.fillRect(ox + 10, 8 + wave, 2, 2);
        graphics.fillRect(ox + 22, 16 - wave, 2, 2);
      }
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `water_flow_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
    
    // Water surface tile
    this.generateWaterSurfaceTile(colors);
  }

  private generateWaterSurfaceTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_water_surface_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const wave = Math.sin(i * Math.PI / 2) * 2;
      
      // Surface highlight
      graphics.fillStyle(0x66bbff, 0.6);
      graphics.fillRect(ox + 0, 0, ts, 4 + wave);
      
      // Ripple effect
      graphics.fillStyle(0x88ccff, 0.4);
      graphics.fillRect(ox + 2, 2 + wave, 6, 2);
      graphics.fillRect(ox + 12, 1 - wave, 8, 2);
      graphics.fillRect(ox + 24, 3 + wave, 6, 2);
      
      // Below surface
      graphics.fillStyle(0x2266aa, 0.7);
      graphics.fillRect(ox + 0, 4 + wave, ts, ts - 4 - wave);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `water_surface_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  /**
   * Generate lava tiles
   */
  private generateLavaTiles(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_lava_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const bubble = Math.sin(i * Math.PI / 2);
      
      // Lava base
      graphics.fillStyle(0xff4400, 1);
      graphics.fillRect(ox + 0, 0, ts, ts);
      
      // Lava flow pattern
      graphics.fillStyle(0xff6600, 0.8);
      graphics.fillRect(ox + 4, 4, 8, 8);
      graphics.fillRect(ox + 18, 12, 10, 6);
      graphics.fillRect(ox + 8, 22, 6, 6);
      
      // Bubbles
      graphics.fillStyle(0xff8800, 1);
      graphics.fillCircle(ox + 10, 8 + bubble * 2, 3);
      graphics.fillCircle(ox + 24, 16 - bubble * 2, 4);
      graphics.fillCircle(ox + 14, 26 + bubble * 2, 2);
      
      // Bright spots
      graphics.fillStyle(0xffaa00, 0.7);
      graphics.fillRect(ox + 6, 6 + bubble, 4, 2);
      graphics.fillRect(ox + 20, 14 - bubble, 4, 2);
      graphics.fillRect(ox + 10, 24 + bubble, 4, 2);
      
      // Glow effect
      graphics.fillStyle(0xff6600, 0.2);
      graphics.fillCircle(ox + 16, 16, 14);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `lava_flow_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
    
    // Lava surface tile
    this.generateLavaSurfaceTile(colors);
  }

  private generateLavaSurfaceTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_lava_surface_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const wave = Math.sin(i * Math.PI / 2) * 2;
      
      // Surface glow
      graphics.fillStyle(0xffaa00, 0.8);
      graphics.fillRect(ox + 0, 0, ts, 4 + wave);
      
      // Bright surface
      graphics.fillStyle(0xffcc44, 0.6);
      graphics.fillRect(ox + 2, 1 + wave, 8, 2);
      graphics.fillRect(ox + 14, 0 - wave, 10, 2);
      graphics.fillRect(ox + 26, 2 + wave, 4, 2);
      
      // Below surface
      graphics.fillStyle(0xff4400, 1);
      graphics.fillRect(ox + 0, 4 + wave, ts, ts - 4 - wave);
      
      // Surface bubbles
      graphics.fillStyle(0xff8800, 1);
      graphics.fillCircle(ox + 8, 2 + wave, 2);
      graphics.fillCircle(ox + 22, 1 - wave, 3);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `lava_surface_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  /**
   * Generate animated tiles (torches, etc.)
   */
  private generateAnimatedTiles(colors: typeof THEME_COLORS.cave): void {
    // Animated torch (already generated in decorative)
    // Animated water drops
    this.generateWaterDropTile(colors);
    
    // Animated dust particles
    this.generateDustTile(colors);
  }

  private generateWaterDropTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_water_drop_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const dropY = (i / frames) * ts;
      
      // Drop
      graphics.fillStyle(0x4488ff, 0.8);
      graphics.fillEllipse(ox + 16, dropY + 8, 4, 6);
      
      // Trail
      graphics.fillStyle(0x4488ff, 0.3);
      graphics.fillRect(ox + 15, 0, 2, dropY);
      
      // Splash at bottom
      if (i === frames - 1) {
        graphics.fillStyle(0x4488ff, 0.5);
        graphics.fillRect(ox + 8, 28, 16, 2);
        graphics.fillStyle(0x66aaff, 0.3);
        graphics.fillRect(ox + 10, 26, 4, 2);
        graphics.fillRect(ox + 18, 26, 4, 2);
      }
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `water_drop_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  private generateDustTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_dust_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const frameWidth = ts;
    const frameHeight = ts;
    const frames = 4;
    
    const graphics = this.scene.add.graphics();
    
    for (let i = 0; i < frames; i++) {
      const ox = i * frameWidth;
      const float = Math.sin(i * Math.PI / 2) * 2;
      
      // Dust particles
      graphics.fillStyle(colors.wallHighlight, 0.4);
      graphics.fillRect(ox + 4, 8 + float, 2, 2);
      graphics.fillRect(ox + 12, 12 - float, 2, 2);
      graphics.fillRect(ox + 20, 6 + float, 2, 2);
      graphics.fillRect(ox + 8, 20 - float, 2, 2);
      graphics.fillRect(ox + 24, 18 + float, 2, 2);
      
      // Light rays
      graphics.fillStyle(colors.wallHighlight, 0.1);
      graphics.fillRect(ox + 6, 0, 4, ts);
      graphics.fillRect(ox + 18, 0, 4, ts);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: `dust_float_${this.currentTheme}`,
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  /**
   * Generate stair tiles
   */
  private generateStairTiles(colors: typeof THEME_COLORS.cave): void {
    // Stairs down
    this.generateStairsDownTile(colors);
    
    // Stairs up
    this.generateStairsUpTile(colors);
  }

  private generateStairsDownTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_stairs_down_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 2;
    const graphics = this.scene.add.graphics();
    
    // Base
    graphics.fillStyle(colors.floorPrimary, 1);
    graphics.fillRect(0, 0, width, height);
    
    // Stair steps (descending)
    const stepHeight = 8;
    const stepWidth = width / 4;
    
    for (let i = 0; i < 4; i++) {
      const y = i * stepHeight;
      const x = i * stepWidth;
      
      // Step top
      graphics.fillStyle(colors.accent, 1);
      graphics.fillRect(x, y, stepWidth, stepHeight);
      
      // Step edge
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(x, y, stepWidth, 2);
      
      // Step shadow
      graphics.fillStyle(colors.wallPrimary, 0.5);
      graphics.fillRect(x, y + stepHeight - 2, stepWidth, 2);
    }
    
    // Arrow indicator
    graphics.fillStyle(0x00ff88, 0.8);
    graphics.fillRect(width/2 - 4, height - 8, 8, 4);
    graphics.fillRect(width/2 - 2, height - 12, 4, 4);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  private generateStairsUpTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_stairs_up_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 2;
    const graphics = this.scene.add.graphics();
    
    // Base
    graphics.fillStyle(colors.floorPrimary, 1);
    graphics.fillRect(0, 0, width, height);
    
    // Stair steps (ascending)
    const stepHeight = 8;
    const stepWidth = width / 4;
    
    for (let i = 0; i < 4; i++) {
      const y = height - (i + 1) * stepHeight;
      const x = i * stepWidth;
      
      // Step top
      graphics.fillStyle(colors.accent, 1);
      graphics.fillRect(x, y, stepWidth, stepHeight);
      
      // Step edge
      graphics.fillStyle(colors.wallSecondary, 1);
      graphics.fillRect(x, y, stepWidth, 2);
      
      // Step shadow
      graphics.fillStyle(colors.wallPrimary, 0.5);
      graphics.fillRect(x, y + stepHeight - 2, stepWidth, 2);
    }
    
    // Arrow indicator
    graphics.fillStyle(0xffaa00, 0.8);
    graphics.fillRect(width/2 - 4, 4, 8, 4);
    graphics.fillRect(width/2 - 2, 8, 4, 4);
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }

  /**
   * Generate chest tiles
   */
  private generateChestTiles(colors: typeof THEME_COLORS.cave): void {
    // Closed chest
    this.generateChestClosedTile(colors);
    
    // Open chest
    this.generateChestOpenTile(colors);
  }

  private generateChestClosedTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_chest_closed_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Chest body
    graphics.fillStyle(0x8b4513, 1);
    graphics.fillRect(4, 12, 24, 16);
    
    // Chest lid
    graphics.fillStyle(0x6b3503, 1);
    graphics.fillRect(4, 8, 24, 6);
    
    // Metal bands
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(4, 10, 24, 2);
    graphics.fillRect(4, 20, 24, 2);
    
    // Lock
    graphics.fillStyle(0xffd700, 1);
    graphics.fillRect(12, 14, 8, 8);
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(14, 18, 4, 2);
    
    // Keyhole
    graphics.fillStyle(0x333333, 1);
    graphics.fillRect(15, 16, 2, 2);
    
    // Wood grain
    graphics.fillStyle(0x7b4513, 0.5);
    graphics.fillRect(6, 12, 1, 16);
    graphics.fillRect(10, 12, 1, 16);
    graphics.fillRect(20, 12, 1, 16);
    graphics.fillRect(26, 12, 1, 16);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  private generateChestOpenTile(colors: typeof THEME_COLORS.cave): void {
    const key = `tile_chest_open_${this.currentTheme}`;
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Chest body
    graphics.fillStyle(0x8b4513, 1);
    graphics.fillRect(4, 16, 24, 12);
    
    // Open lid (tilted back)
    graphics.fillStyle(0x6b3503, 1);
    graphics.fillRect(4, 4, 24, 10);
    graphics.fillRect(2, 8, 4, 6);
    
    // Metal bands
    graphics.fillStyle(0x666666, 1);
    graphics.fillRect(4, 6, 24, 2);
    graphics.fillRect(4, 20, 24, 2);
    
    // Empty inside
    graphics.fillStyle(0x3b2503, 1);
    graphics.fillRect(6, 18, 20, 8);
    
    // Lock (open)
    graphics.fillStyle(0xffd700, 1);
    graphics.fillRect(12, 22, 8, 4);
    
    // Sparkle effect
    graphics.fillStyle(0xffff00, 0.5);
    graphics.fillRect(8, 20, 2, 2);
    graphics.fillRect(22, 18, 2, 2);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  // ============ Utility Methods ============

  /**
   * Get tile key for current theme
   */
  getTileKey(baseKey: string): string {
    return `${baseKey}_${this.currentTheme}`;
  }

  /**
   * Get available themes
   */
  getAvailableThemes(): ThemeName[] {
    return ['cave', 'castle', 'forest', 'dungeon', 'temple'];
  }

  /**
   * Set current theme
   */
  setTheme(theme: ThemeName): void {
    this.currentTheme = theme;
  }

  /**
   * Get current theme
   */
  getTheme(): ThemeName {
    return this.currentTheme;
  }
}
