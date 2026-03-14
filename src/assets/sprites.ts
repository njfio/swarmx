/**
 * Ninja Dungeon RL - Procedural Sprite Generation
 * 
 * Generates all game sprites programmatically using Canvas API.
 * No external assets required - everything is pixel art created at runtime.
 * 
 * @module assets/sprites
 */

import { TILE_SIZE } from '@core/config';

// Sprite dimensions
export const SPRITE_DIMENSIONS = {
  PLAYER: { width: 16, height: 24, frames: 10 },
  ENEMY: { width: 16, height: 16, frames: 8 },
  TILE: { width: 16, height: 16, frames: 10 },
  ITEM: { width: 16, height: 16, frames: 5 },
  UI: { width: 200, height: 50, frames: 1 }
};

/**
 * Sprite sheet configuration
 */
export interface SpriteConfig {
  key: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  generate: (ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number) => void;
}

/**
 * Generate a sprite sheet and add it to Phaser textures
 */
export function generateSpriteSheet(
  scene: Phaser.Scene,
  config: SpriteConfig
): void {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  
  canvas.width = config.frameWidth * config.frames;
  canvas.height = config.frameHeight;
  
  config.generate(ctx, config.frameWidth, config.frameHeight);
  
  scene.textures.addCanvas(config.key, canvas);
}

/**
 * Generate player ninja sprite sheet
 */
export function generatePlayerSprites(ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number): void {
  const drawNinja = (offsetX: number, animFrame: number): void => {
    ctx.save();
    ctx.translate(offsetX, 0);
    
    // Body (dark blue/black)
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(4, 6, 8, 12);
    
    // Head
    ctx.fillStyle = '#2a2a4e';
    ctx.fillRect(4, 0, 8, 6);
    
    // Mask (red accent)
    ctx.fillStyle = '#e94560';
    ctx.fillRect(5, 2, 6, 2);
    
    // Eyes
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(5, 2, 1, 1);
    ctx.fillRect(10, 2, 1, 1);
    
    // Legs (animated)
    ctx.fillStyle = '#1a1a2e';
    const legOffset = animFrame % 2 === 0 ? 0 : 2;
    ctx.fillRect(4 + legOffset, 18, 3, 6);
    ctx.fillRect(9 - legOffset, 18, 3, 6);
    
    // Belt
    ctx.fillStyle = '#e94560';
    ctx.fillRect(4, 16, 8, 2);
    
    ctx.restore();
  };
  
  for (let i = 0; i < 10; i++) {
    drawNinja(i * frameWidth, i);
  }
}

/**
 * Generate enemy sprite sheet
 */
export function generateEnemySprites(ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number): void {
  // Soldier (red)
  const drawSoldier = (x: number, y: number): void => {
    ctx.fillStyle = '#8b0000';
    ctx.fillRect(x + 4, y + 4, 8, 8);
    ctx.fillStyle = '#660000';
    ctx.fillRect(x + 4, y, 8, 4);
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(x + 5, y + 1, 2, 1);
    ctx.fillRect(x + 9, y + 1, 2, 1);
  };
  
  // Archer (green)
  const drawArcher = (x: number, y: number): void => {
    ctx.fillStyle = '#006400';
    ctx.fillRect(x + 4, y + 4, 8, 8);
    ctx.fillStyle = '#004400';
    ctx.fillRect(x + 4, y, 8, 4);
    ctx.fillStyle = '#ffff00';
    ctx.fillRect(x + 5, y + 1, 2, 1);
    ctx.fillRect(x + 9, y + 1, 2, 1);
    // Bow
    ctx.fillStyle = '#8b4513';
    ctx.fillRect(x + 13, y + 2, 1, 10);
  };
  
  // Boss (purple)
  const drawBoss = (x: number, y: number): void => {
    ctx.fillStyle = '#4b0082';
    ctx.fillRect(x + 2, y + 4, 12, 10);
    ctx.fillStyle = '#2e0050';
    ctx.fillRect(x + 2, y, 12, 4);
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(x + 4, y + 1, 2, 2);
    ctx.fillRect(x + 10, y + 1, 2, 2);
    // Crown
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(x + 4, y - 2, 8, 2);
    ctx.fillRect(x + 5, y - 4, 2, 2);
    ctx.fillRect(x + 9, y - 4, 2, 2);
  };
  
  drawSoldier(0, 0);
  drawSoldier(frameWidth, 0);
  drawArcher(frameWidth * 2, 0);
  drawArcher(frameWidth * 3, 0);
  drawBoss(frameWidth * 4, 0);
  drawBoss(frameWidth * 5, 0);
}

/**
 * Generate tile sprite sheet
 */
export function generateTileSprites(ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number): void {
  const tileSize = frameWidth;
  
  // Void (black) - index 0
  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, tileSize, tileSize);
  
  // Floor (gray stone) - index 1
  ctx.fillStyle = '#4a4a4a';
  ctx.fillRect(tileSize, 0, tileSize, tileSize);
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(tileSize + 2, tileSize - 4, 4, 2);
  ctx.fillRect(tileSize + 10, 4, 4, 2);
  
  // Wall top - index 2
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(tileSize * 2, 0, tileSize, tileSize);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(tileSize * 2, tileSize - 4, tileSize, 4);
  
  // Wall mid - index 3
  ctx.fillStyle = '#333333';
  ctx.fillRect(tileSize * 3, 0, tileSize, tileSize);
  
  // Wall bottom - index 4
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(tileSize * 4, 0, tileSize, tileSize);
  ctx.fillStyle = '#444444';
  ctx.fillRect(tileSize * 4, 0, tileSize, 4);
  
  // Spikes - index 5
  ctx.fillStyle = '#4a4a4a';
  ctx.fillRect(tileSize * 5, 0, tileSize, tileSize);
  ctx.fillStyle = '#c0c0c0';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(tileSize * 5 + i * 4, tileSize);
    ctx.lineTo(tileSize * 5 + i * 4 + 2, 4);
    ctx.lineTo(tileSize * 5 + i * 4 + 4, tileSize);
    ctx.fill();
  }
  
  // Ladder - index 6
  ctx.fillStyle = '#8b4513';
  ctx.fillRect(tileSize * 6 + 2, 0, 2, tileSize);
  ctx.fillRect(tileSize * 6 + 12, 0, 2, tileSize);
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(tileSize * 6 + 2, i * 4 + 2, 12, 2);
  }
  
  // Exit (glowing green) - index 7
  ctx.fillStyle = '#00ff00';
  ctx.fillRect(tileSize * 7, 0, tileSize, tileSize);
  ctx.fillStyle = '#00aa00';
  ctx.fillRect(tileSize * 7 + 4, 4, 8, 8);
  
  // Locked door - index 8
  ctx.fillStyle = '#8b4513';
  ctx.fillRect(tileSize * 8, 0, tileSize, tileSize);
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(tileSize * 8 + 6, 6, 4, 4);
  
  // Open door - index 9
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(tileSize * 9, 0, tileSize, tileSize);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(tileSize * 9 + 2, 2, 12, 12);
}

/**
 * Generate item sprite sheet
 */
export function generateItemSprites(ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number): void {
  // Health potion (red)
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(2, 4, 12, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(6, 2, 4, 2);
  
  // Power up (yellow star)
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(18, 2, 12, 12);
  ctx.fillStyle = '#ff8c00';
  ctx.fillRect(22, 6, 4, 4);
  
  // Key (gold)
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(36, 4, 4, 8);
  ctx.fillRect(38, 4, 6, 4);
  ctx.fillRect(42, 4, 2, 2);
  
  // Speed boost (blue lightning)
  ctx.fillStyle = '#00bfff';
  ctx.fillRect(52, 6, 8, 6);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(54, 8);
  ctx.lineTo(58, 12);
  ctx.lineTo(56, 12);
  ctx.lineTo(58, 8);
  ctx.fill();
  
  // Extra life (heart)
  ctx.fillStyle = '#ff1493';
  ctx.fillRect(68, 4, 4, 4);
  ctx.fillRect(76, 4, 4, 4);
  ctx.fillRect(68, 6, 12, 4);
  ctx.fillRect(70, 10, 8, 2);
  ctx.fillRect(72, 12, 4, 2);
}

/**
 * Generate UI elements
 */
export function generateUISprites(ctx: CanvasRenderingContext2D, frameWidth: number, frameHeight: number): void {
  // Health bar background
  ctx.fillStyle = '#16213e';
  ctx.fillRect(0, 0, 100, 10);
  
  // Health bar fill
  ctx.fillStyle = '#e94560';
  ctx.fillRect(2, 2, 96, 6);
  
  // Border
  ctx.strokeStyle = '#0f3460';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 100, 10);
}

// Export all generators
export const spriteGenerators = {
  player: generatePlayerSprites,
  enemies: generateEnemySprites,
  tiles: generateTileSprites,
  items: generateItemSprites,
  ui: generateUISprites
};
