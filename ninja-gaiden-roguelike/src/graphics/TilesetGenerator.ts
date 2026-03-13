/**
 * TilesetGenerator - Procedural dungeon tile generation
 * 
 * Creates all tilemap tiles programmatically for dungeon rendering.
 * Generates walls, floors, platforms, and decorative elements.
 */

import Phaser from 'phaser';

// Tile size constant
const TILE_SIZE = 32;

export class TilesetGenerator {
  private scene: Phaser.Scene;
  private tileSize = TILE_SIZE;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  /**
   * Generate all tileset tiles
   */
  generateTiles(): void {
    this.generateWallTiles();
    this.generateFloorTiles();
    this.generatePlatformTiles();
    this.generateDecorativeTiles();
    this.generateDoorTiles();
    
    console.log('✓ Tileset generated');
  }

  /**
   * Generate wall tiles (solid, non-passable)
   */
  private generateWallTiles(): void {
    const key = 'tile_wall';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Main wall tile (stone brick pattern)
    graphics.fillStyle(0x4a4a5a, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Brick pattern
    graphics.fillStyle(0x3a3a4a, 1);
    // Horizontal lines
    graphics.fillRect(0, 3, ts, 1);
    graphics.fillRect(0, 7, ts, 1);
    graphics.fillRect(0, 11, ts, 1);
    // Vertical lines (offset pattern)
    graphics.fillRect(4, 0, 1, 4);
    graphics.fillRect(12, 0, 1, 4);
    graphics.fillRect(0, 4, 1, 4);
    graphics.fillRect(8, 4, 1, 4);
    graphics.fillRect(4, 8, 1, 4);
    graphics.fillRect(12, 8, 1, 4);
    graphics.fillRect(0, 12, 1, 4);
    graphics.fillRect(8, 12, 1, 4);
    
    // Highlight (top-left edge)
    graphics.fillStyle(0x5a5a6a, 1);
    graphics.fillRect(0, 0, ts, 1);
    graphics.fillRect(0, 0, 1, ts);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Wall top edge
    this.generateWallTopTile();
  }

  private generateWallTopTile(): void {
    const key = 'tile_wall_top';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Wall top (darker, with edge detail)
    graphics.fillStyle(0x3a3a4a, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Top edge highlight
    graphics.fillStyle(0x6a6a7a, 1);
    graphics.fillRect(0, 0, ts, 2);
    
    // Brick texture
    graphics.fillStyle(0x2a2a3a, 1);
    graphics.fillRect(0, 4, ts, 1);
    graphics.fillRect(0, 8, ts, 1);
    graphics.fillRect(0, 12, ts, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  /**
   * Generate floor tiles
   */
  private generateFloorTiles(): void {
    const key = 'tile_floor';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Base floor color
    graphics.fillStyle(0x2a2a3a, 1);
    graphics.fillRect(0, 0, ts, ts);
    
    // Floor pattern (subtle variation)
    graphics.fillStyle(0x252530, 1);
    graphics.fillRect(2, 2, 3, 3);
    graphics.fillRect(10, 8, 4, 4);
    graphics.fillRect(5, 12, 3, 3);
    
    // Edge highlight
    graphics.fillStyle(0x353545, 1);
    graphics.fillRect(0, 0, ts, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Floor variation tiles
    this.generateFloorVariationTiles();
  }

  private generateFloorVariationTiles(): void {
    // Floor variant 1 (crack)
    const key1 = 'tile_floor_crack';
    if (!this.scene.textures.exists(key1)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(0x2a2a3a, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Crack pattern
      graphics.fillStyle(0x1a1a2a, 1);
      graphics.fillRect(4, 0, 1, 8);
      graphics.fillRect(4, 8, 4, 1);
      graphics.fillRect(8, 8, 1, 4);
      graphics.fillRect(12, 10, 1, 6);
      
      graphics.generateTexture(key1, ts, ts);
      graphics.destroy();
    }
    
    // Floor variant 2 (stain)
    const key2 = 'tile_floor_stain';
    if (!this.scene.textures.exists(key2)) {
      const ts = this.tileSize;
      const graphics = this.scene.add.graphics();
      
      graphics.fillStyle(0x2a2a3a, 1);
      graphics.fillRect(0, 0, ts, ts);
      
      // Dark stain
      graphics.fillStyle(0x202028, 1);
      graphics.fillCircle(8, 10, 4);
      graphics.fillCircle(12, 6, 2);
      
      graphics.generateTexture(key2, ts, ts);
      graphics.destroy();
    }
  }

  /**
   * Generate platform tiles (one-way platforms)
   */
  private generatePlatformTiles(): void {
    const key = 'tile_platform';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Platform top surface
    graphics.fillStyle(0x6a5a4a, 1);
    graphics.fillRect(0, 0, ts, 6);
    
    // Wood grain
    graphics.fillStyle(0x5a4a3a, 1);
    graphics.fillRect(0, 2, ts, 1);
    graphics.fillRect(0, 4, ts, 1);
    
    // Support beam below
    graphics.fillStyle(0x4a3a2a, 1);
    graphics.fillRect(2, 6, 3, ts - 6);
    graphics.fillRect(ts - 5, 6, 3, ts - 6);
    
    // Highlight
    graphics.fillStyle(0x7a6a5a, 1);
    graphics.fillRect(0, 0, ts, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
    
    // Platform middle segment
    const keyMid = 'tile_platform_mid';
    if (!this.scene.textures.exists(keyMid)) {
      const g = this.scene.add.graphics();
      g.fillStyle(0x6a5a4a, 1);
      g.fillRect(0, 0, ts, 4);
      g.fillStyle(0x5a4a3a, 1);
      g.fillRect(0, 1, ts, 1);
      g.fillRect(0, 3, ts, 1);
      g.generateTexture(keyMid, ts, 4);
      g.destroy();
    }
  }

  /**
   * Generate decorative tiles
   */
  private generateDecorativeTiles(): void {
    // Torch
    this.generateTorchTile();
    
    // Skull decoration
    this.generateSkullTile();
    
    // Chain
    this.generateChainTile();
    
    // Barrel
    this.generateBarrelTile();
    
    // Spike hazard
    this.generateSpikeTile();
  }

  private generateTorchTile(): void {
    const key = 'tile_torch';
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
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'torch_flicker',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 8,
      repeat: -1,
    });
  }

  private generateSkullTile(): void {
    const key = 'tile_skull';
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

  private generateChainTile(): void {
    const key = 'tile_chain';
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

  private generateBarrelTile(): void {
    const key = 'tile_barrel';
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

  private generateSpikeTile(): void {
    const key = 'tile_spike';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const graphics = this.scene.add.graphics();
    
    // Base
    graphics.fillStyle(0x4a4a4a, 1);
    graphics.fillRect(0, 12, ts, 4);
    
    // Spikes
    graphics.fillStyle(0x888888, 1);
    graphics.fillRect(1, 8, 2, 4);
    graphics.fillRect(5, 6, 2, 6);
    graphics.fillRect(9, 8, 2, 4);
    graphics.fillRect(13, 6, 2, 6);
    
    // Spike tips
    graphics.fillStyle(0xaaaaaa, 1);
    graphics.fillRect(1, 8, 2, 1);
    graphics.fillRect(5, 6, 2, 1);
    graphics.fillRect(9, 8, 2, 1);
    graphics.fillRect(13, 6, 2, 1);
    
    graphics.generateTexture(key, ts, ts);
    graphics.destroy();
  }

  /**
   * Generate door/transition tiles
   */
  private generateDoorTiles(): void {
    // Exit door
    this.generateExitDoorTile();
    
    // Locked door
    this.generateLockedDoorTile();
  }

  private generateExitDoorTile(): void {
    const key = 'tile_exit_door';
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
      graphics.fillStyle(0x4a4a6a, 1);
      graphics.fillRect(ox + 0, 0, frameWidth, frameHeight);
      
      // Inner glow
      graphics.fillStyle(0x00ff88, glow);
      graphics.fillRect(ox + 4, 4, frameWidth - 8, frameHeight - 8);
      
      // Arch
      graphics.fillStyle(0x3a3a5a, 1);
      graphics.fillRect(ox + 2, 0, frameWidth - 4, 8);
      
      // Portal swirl effect
      graphics.fillStyle(0x00ffaa, glow * 0.5);
      graphics.fillRect(ox + 8, 12 + i * 2, 8, 4);
      graphics.fillRect(ox + 8, 32 - i * 2, 8, 4);
    }
    
    graphics.generateTexture(key, frameWidth * frames, frameHeight);
    graphics.destroy();
    
    this.scene.anims.create({
      key: 'exit_door_glow',
      frames: this.scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1,
    });
  }

  private generateLockedDoorTile(): void {
    const key = 'tile_locked_door';
    if (this.scene.textures.exists(key)) return;
    
    const ts = this.tileSize;
    const width = ts * 2;
    const height = ts * 3;
    const graphics = this.scene.add.graphics();
    
    // Door frame
    graphics.fillStyle(0x5a4a3a, 1);
    graphics.fillRect(0, 0, width, height);
    
    // Door panels
    graphics.fillStyle(0x4a3a2a, 1);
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
    
    graphics.generateTexture(key, width, height);
    graphics.destroy();
  }
}
